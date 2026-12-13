/**
 * 知作坊自建后端（第一阶段）
 *
 * 部署形态：Cloudflare Pages 高级模式 `_worker.js`。
 * 存储：Cloudflare KV，绑定名 `ZHZ_KV`。
 * 前端通过同源 POST `/api/zhz-rpc` 调用，不再依赖 WorkBuddy 门卫域 iframe。
 */

const KV_BINDING = 'ZHZ_KV';
const SESSION_TTL = 1000 * 60 * 60 * 12;
const RECORD_DAY_LIMIT = 2000;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function zhzHealth(env) {
  return {
    ok: true,
    service: 'zhz-self-hosted',
    kv: !!(env && env[KV_BINDING]),
    adminConfigured: !!(env && env.ADMIN_USER && env.ADMIN_INIT_PASS),
    time: new Date().toISOString(),
  };
}

export async function handleZhzRequest(request, env) {
  const kv = env && env[KV_BINDING];
  if (!kv) return json({ ok: false, reason: 'configured', message: 'KV 未绑定：ZHZ_KV' }, 503);

  if (request.method !== 'POST') return json({ ok: false, reason: 'method' }, 405);

  const sameOrigin = sameOriginOk(request);
  if (!sameOrigin) return json({ ok: false, reason: 'origin', message: '跨域请求被拒绝' }, 403);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, reason: 'bad_json', message: '请求体不是合法 JSON' }, 400);
  }

  const fn = String((body && body.fn) || '');
  const args = (body && body.args && typeof body.args === 'object') ? body.args : {};
  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'unknown';

  const handler = HANDLERS[fn];
  if (!handler || !isAllowed(fn)) return json({ ok: false, reason: 'not_allowed', message: '该函数不在白名单内' }, 403);

  try {
    const data = await handler({ kv, args, ip, request, env });
    return json({ ok: true, data });
  } catch (err) {
    const reason = err && err.reason ? err.reason : 'error';
    return json({ ok: false, reason, message: (err && err.message) || '服务内部错误' }, err && err.status ? err.status : 500);
  }
}

const HANDLERS = {
  /* ---------------- 匿名统计 / 留言 ---------------- */
  visit_log: visitLog,
  visit_stay: visitStay,
  visit_ip: visitIp,
  msg_list: msgList,
  msg_post: msgPost,

  /* ---------------- 管理员 ---------------- */
  admin_login: adminLogin,
  admin_logout: adminLogout,
  admin_check: adminCheck,
  admin_overview: adminOverview,
  admin_visitor: adminVisitor,
  admin_ips: adminIps,
  admin_visits: adminVisits,
  admin_messages: adminMessages,
  admin_msg_action: adminMsgAction,
  admin_codes: adminCodes,
  admin_code_new: adminCodeNew,
  admin_profiles: adminProfiles,
  admin_grant: adminGrant,
  admin_ip_rules: adminIpRules,
  admin_log: adminLog,
  admin_ip_set: adminIpSet,
  admin_setpass: adminSetPass,
  admin_purge: adminPurge,
  admin_track: adminTrack,
};

function isAllowed(fn) {
  return /^(visit_(log|stay|ip)|msg_(list|post)|admin_[a-z0-9_]+)$/.test(fn);
}

/* ================= 认证与配置 ================= */

async function getConfig(kv) {
  return (await kv.get('admin:config', 'json')) || null;
}

async function ensureConfig(kv, env) {
  let cfg = await getConfig(kv);
  if (cfg) return cfg;
  const user = String(env && env.ADMIN_USER || '').trim();
  const pass = String(env && env.ADMIN_INIT_PASS || '');
  if (!user || !pass) {
    const e = new Error('管理员账号未配置：请在 Cloudflare Pages 环境变量设置 ADMIN_USER 和 ADMIN_INIT_PASS');
    e.reason = 'configured'; e.status = 503; throw e;
  }
  const salt = randomHex(16);
  const passHash = await hashPassword(pass, salt);
  cfg = {
    username: user,
    salt,
    passHash,
    track: 'on',
    createdAt: Date.now(),
  };
  await kv.put('admin:config', JSON.stringify(cfg));
  return cfg;
}

async function authAdmin(kv, token) {
  if (!token) throw authError();
  const row = await kv.get('session:' + await sha256Hex(String(token)), 'json');
  if (!row || row.expiresAt < Date.now()) throw authError();
  return row.user;
}

function authError() {
  const e = new Error('登录已过期，请重新登录');
  e.reason = 'auth'; e.status = 401; return e;
}

async function createSession(kv, user) {
  const token = randomToken();
  await kv.put('session:' + await sha256Hex(token), JSON.stringify({ user, expiresAt: Date.now() + SESSION_TTL }), { expirationTtl: Math.ceil(SESSION_TTL / 1000) });
  return token;
}

async function audit(kv, user, action, detail, ip) {
  const list = await kv.get('audit:all', 'json') || [];
  list.push({ id: 'a' + Date.now() + Math.floor(Math.random() * 1e6), tm: fmtTime(Date.now()), username: user || 'admin', action, detail: String(detail || '').slice(0, 300), ip: String(ip || 'unknown') });
  while (list.length > 500) list.shift();
  await kv.put('audit:all', JSON.stringify(list));
}

/* ================= 统计读写 ================= */

async function visitLog({ kv, args, ip, env }) {
  const cfg = await getConfig(kv);
  if (!cfg || cfg.track !== 'on') return { id: '', ip_known: false };

  const rules = await loadRules(kv);
  if (matchesRule(rules, ip, 'trust')) return { ok: true, id: '', ip_known: false, skipped: 'trust' };
  if (matchesRule(rules, ip, 'block')) return { ok: true, id: '', ip_known: false, skipped: 'block' };

  const p = args.p && typeof args.p === 'object' ? args.p : args;
  const visitor = sanitize(p.visitor, 64) || 'anon';
  const sess = sanitize(p.sess, 64) || 'anon';
  const now = Date.now();
  const record = {
    id: 'v' + now.toString(36) + Math.floor(Math.random() * 1e6).toString(36),
    visitor_id: visitor,
    sess,
    path: sanitize(p.path || '/', 300),
    site: sanitize(p.site || 'home', 32),
    ref: sanitize(p.ref || '', 300),
    ref_host: refHost(p.ref),
    ua: sanitize(p.ua || '', 300),
    screen: sanitize(p.scr || '', 24),
    lang: sanitize(p.lang || '', 24),
    ip: '',
    region: '',
    stay: 0,
    landed: 'back',
    created_at: now,
    updated_at: now,
    srv_ip: ip,
  };
  const ua = uaInfo(record.ua);
  Object.assign(record, ua);

  const vKey = 'visitor:' + visitor;
  const vs = await kv.get(vKey, 'json') || { visitor_id: visitor, pv: 0, sessions: 0, first: now, last: now, stays: [] };
  const isNew = !vs.first || dayKey(vs.first) !== dayKey(now);
  record.landed = isNew ? 'new' : 'back';
  vs.pv = (vs.pv || 0) + 1;
  vs.sessions = (vs.sessions || 0) + 1;
  vs.first = vs.first || now;
  vs.last = now;
  vs.device = record.device; vs.os = record.os; vs.browser = record.browser;
  await kv.put(vKey, JSON.stringify(vs));

  const key = 'visit:day:' + dayKey(now);
  const list = await kv.get(key, 'json') || [];
  list.push(record);
  while (list.length > RECORD_DAY_LIMIT) list.shift();
  await kv.put(key, JSON.stringify(list));

  return { ok: true, id: record.id, ip_known: false };
}

async function visitStay({ kv, args }) {
  const id = sanitize(args.p_id, 80);
  const sec = Math.max(0, Math.min(7200, Number(args.p_sec) || 0));
  const key = 'visit:day:' + dayKey(Date.now());
  const list = await kv.get(key, 'json') || [];
  const row = list.find(x => x.id === id);
  if (row) {
    row.stay = Math.max(row.stay || 0, sec);
    row.updated_at = Date.now();
    await kv.put(key, JSON.stringify(list));
  }
  return { ok: true, stay: row ? row.stay : 0 };
}

async function visitIp({ kv, args }) {
  const id = sanitize(args.p_id, 80);
  const ip = sanitize(args.p_ip, 64);
  const region = sanitize(args.p_region, 120);
  const key = 'visit:day:' + dayKey(Date.now());
  const list = await kv.get(key, 'json') || [];
  const row = list.find(x => x.id === id);
  if (row) {
    row.ip = ip; row.region = region;
    await kv.put(key, JSON.stringify(list));
    if (row.visitor_id) {
      const vKey = 'visitor:' + row.visitor_id;
      const vs = await kv.get(vKey, 'json') || { visitor_id: row.visitor_id };
      vs.ip = ip; vs.region = region;
      await kv.put(vKey, JSON.stringify(vs));
    }
  }
  return { ok: true };
}

/* ================= 留言 ================= */

async function msgList({ kv, args }) {
  const list = await loadMessages(kv);
  const rows = list.filter(m => !m.is_hidden).slice(0, Math.max(1, Number(args.limit) || 50));
  return { ok: true, rows };
}

async function msgPost({ kv, args, ip }) {
  const rlKey = 'rl:msg:' + ip;
  if (await kv.get(rlKey)) throw err('rate_limited', '留言太频繁，请稍后再试', 429);
  await kv.put(rlKey, '1', { expirationTtl: 60 });

  const nickname = sanitize(args.nickname || args.p_nickname || '', 24) || '匿名';
  const content = sanitize(args.content || args.p_content || '', 300);
  if (!content) throw err('empty', '留言内容不能为空', 400);
  const device = sanitize(args.device || args.p_device || '', 32);
  const list = await loadMessages(kv);
  const msg = {
    id: Date.now(),
    tm: fmtTime(Date.now()),
    nickname, content, device,
    is_hidden: false,
    ip,
  };
  list.unshift(msg);
  while (list.length > 500) list.pop();
  await kv.put('messages:all', JSON.stringify(list));
  return { ok: true, id: msg.id };
}

async function adminMessages({ kv, args }) {
  await authAdmin(kv, args.p_token);
  const kw = String(args.p_kw || '').trim().toLowerCase();
  const all = await loadMessages(kv);
  const rows = all.filter(m => !kw || (m.nickname + ' ' + m.content).toLowerCase().includes(kw));
  const page = Math.max(1, Number(args.p_page) || 1);
  const size = Math.max(1, Number(args.p_size) || 50);
  const paged = paginate(rows, page, size);
  const today = dayKey(Date.now());
  return {
    rows: paged,
    total: rows.length,
    page, size,
    stat: { all: all.length, hidden: all.filter(m => m.is_hidden).length, today: all.filter(m => dayKey(new Date(m.tm.replace(' ', 'T') + '+08:00').getTime()) === today).length },
  };
}

async function adminMsgAction({ kv, args, ip }) {
  const user = await authAdmin(kv, args.p_token);
  const id = Number(args.p_id);
  const action = String(args.p_action || '');
  const list = await loadMessages(kv);
  const row = list.find(m => m.id === id);
  if (!row) throw err('not_found', '留言不存在', 404);
  if (action === 'hide') row.is_hidden = true;
  else if (action === 'show') row.is_hidden = false;
  else if (action === 'delete') {
    await kv.put('messages:all', JSON.stringify(list.filter(m => m.id !== id)));
    await audit(kv, user, 'delete_message', '留言 #' + id, ip);
    return { ok: true };
  } else throw err('bad_action', '操作类型无效', 400);
  await kv.put('messages:all', JSON.stringify(list));
  await audit(kv, user, action + '_message', '留言 #' + id, ip);
  return { ok: true };
}

/* ================= 兑换码 ================= */

async function adminCodes({ kv, args }) {
  await authAdmin(kv, args.p_token);
  const all = await loadCodes(kv);
  const state = String(args.p_state || '');
  const batch = String(args.p_batch || '');
  const rows = all.filter(c => (!state || (c.used_by ? 'used' : 'unused') === state) && (!batch || c.batch === batch));
  const page = Math.max(1, Number(args.p_page) || 1);
  const size = Math.max(1, Number(args.p_size) || 100);
  const batches = Object.values(all.reduce((acc, c) => {
    acc[c.batch] = acc[c.batch] || { batch: c.batch, n: 0, unused: 0 };
    acc[c.batch].n += 1; if (!c.used_by) acc[c.batch].unused += 1;
    return acc;
  }, {}));
  return {
    rows: paginate(rows, page, size),
    total: rows.length, page, size, batches,
    stat: { all: all.length, unused: all.filter(c => !c.used_by).length, used: all.filter(c => c.used_by).length },
  };
}

async function adminCodeNew({ kv, args, ip }) {
  const user = await authAdmin(kv, args.p_token);
  const n = Math.max(1, Math.min(500, Number(args.p_n) || 20));
  const batch = sanitize(args.p_batch, 40) || 'batch-' + dayKey(Date.now());
  const all = await loadCodes(kv);
  const codes = [];
  for (let i = 0; i < n; i++) {
    const code = randomCode();
    const row = { code, batch, used_by: '', used_at: '', created: fmtTime(Date.now()) };
    all.push(row); codes.push(code);
  }
  await kv.put('codes:all', JSON.stringify(all));
  await audit(kv, user, 'create_codes', batch + ' × ' + n, ip);
  return { ok: true, n, batch, codes };
}

/* ================= 用户额度（第一阶段保留结构） ================= */

async function adminProfiles({ kv, args }) {
  await authAdmin(kv, args.p_token);
  const all = await loadProfiles(kv);
  const kw = String(args.p_kw || '').trim().toLowerCase();
  const rows = all.filter(p => !kw || (p.owner_id + ' ' + (p.owner_name || '') + ' ' + p.scope).toLowerCase().includes(kw));
  const page = Math.max(1, Number(args.p_page) || 1);
  const size = Math.max(1, Number(args.p_size) || 50);
  return {
    rows: paginate(rows, page, size),
    total: rows.length, page, size,
    scopes: [...new Set(rows.map(r => r.scope))],
    stat: { all: all.length, bonus: all.reduce((s, p) => s + (Number(p.bonus) || 0), 0), active7: all.filter(p => Date.now() - Number(p.last_use_at || 0) < 7 * 86400000).length },
  };
}

async function adminGrant({ kv, args, ip }) {
  const user = await authAdmin(kv, args.p_token);
  const owner = sanitize(args.p_owner, 80);
  const scope = sanitize(args.p_scope, 32);
  const field = sanitize(args.p_field, 24);
  const delta = Number(args.p_delta) || 10;
  if (!owner || !scope) throw err('bad_target', '目标用户或分区无效', 400);
  if (!['bonus', 'free', 'grace'].includes(field)) throw err('bad_field', '调整字段无效', 400);
  const key = 'profile:' + owner + ':' + scope;
  const row = await kv.get(key, 'json') || { owner_id: owner, owner_name: '', scope, free_used: 0, grace_used: 0, bonus: 0, total_redeemed: 0, last_use_date: '', last_use_at: 0 };
  if (field === 'bonus') row.bonus = Math.max(0, Number(row.bonus || 0) + delta);
  if (field === 'free') row.free_used = 0;
  if (field === 'grace') row.grace_used = 0;
  row.last_use_at = Date.now(); row.last_use_date = dayKey(Date.now());
  await kv.put(key, JSON.stringify(row));
  await audit(kv, user, 'grant', owner + '/' + scope + ' ' + field + ' ' + delta, ip);
  return { ok: true };
}

/* ================= 管理员页面 ================= */

async function adminLogin({ kv, args, ip, env }) {
  const cfg = await ensureConfig(kv, env);
  const u = String(args.p_user || '').trim();
  const p = String(args.p_pass || '');
  if (u !== cfg.username || !(await verifyPassword(p, cfg.salt, cfg.passHash))) {
    await audit(kv, 'unknown', 'login_failed', u, ip);
    throw err('bad_cred', '用户名或密码不正确', 401);
  }
  const token = await createSession(kv, cfg.username);
  await audit(kv, cfg.username, 'login', '管理员登录', ip);
  return { ok: true, token, user: cfg.username };
}

async function adminLogout({ kv, args }) {
  const token = String(args.p_token || '');
  if (token) await kv.delete('session:' + await sha256Hex(token));
  return { ok: true };
}

async function adminCheck({ kv, args }) {
  const user = await authAdmin(kv, args.p_token);
  return { ok: true, user };
}

async function adminTrack({ kv, args, ip }) {
  const user = await authAdmin(kv, args.p_token);
  const next = String(args.p_on || '') === 'on' ? 'on' : 'off';
  const cfg = await getConfig(kv);
  cfg.track = next;
  await kv.put('admin:config', JSON.stringify(cfg));
  await audit(kv, user, 'track', next, ip);
  return { ok: true, track: next };
}

async function adminSetPass({ kv, args, ip }) {
  const user = await authAdmin(kv, args.p_token);
  const oldPass = String(args.p_old || '');
  const newPass = String(args.p_new || '');
  if (newPass.length < 8) throw err('short', '新密码至少 8 位', 400);
  const cfg = await getConfig(kv);
  if (!(await verifyPassword(oldPass, cfg.salt, cfg.passHash))) throw err('bad_old', '原密码不正确', 400);
  cfg.salt = randomHex(16);
  cfg.passHash = await hashPassword(newPass, cfg.salt);
  await kv.put('admin:config', JSON.stringify(cfg));
  await audit(kv, user, 'setpass', '修改管理员密码', ip);
  return { ok: true };
}

async function adminPurge({ kv, args, ip }) {
  const user = await authAdmin(kv, args.p_token);
  const days = Math.max(1, Number(args.p_days) || 180);
  const cutoff = Date.now() - days * 86400000;
  const list = await kv.list({ prefix: 'visit:day:' });
  let deleted = 0;
  for (const k of list.keys) {
    const raw = String(k.name);
    const day = raw.replace('visit:day:', '');
    const t = new Date(day + 'T12:00:00+08:00').getTime();
    if (t < cutoff) { await kv.delete(k.name); deleted += 1; }
  }
  await audit(kv, user, 'purge', '清理 ' + days + ' 天前明细 ' + deleted + ' 天', ip);
  return { ok: true, deleted };
}

async function adminIpRules({ kv, args }) {
  await authAdmin(kv, args.p_token);
  return { ok: true, rows: await loadRules(kv) };
}

async function adminIpSet({ kv, args, ip }) {
  const user = await authAdmin(kv, args.p_token);
  const ruleIp = sanitize(args.p_ip, 64);
  const kind = sanitize(args.p_kind, 16);
  const note = sanitize(args.p_note, 120);
  if (!ruleIp) throw err('bad_ip', 'IP 地址无效', 400);
  if (kind === 'none') {
    await kv.delete('iprule:' + ruleIp);
  } else if (kind === 'block' || kind === 'trust') {
    await kv.put('iprule:' + ruleIp, JSON.stringify({ ip: ruleIp, kind, note, ts: fmtTime(Date.now()) }));
  } else throw err('bad_kind', '规则类型无效', 400);
  await audit(kv, user, 'ip_rule:' + kind, ruleIp + ' ' + note, ip);
  return { ok: true };
}

async function adminLog({ kv, args }) {
  await authAdmin(kv, args.p_token);
  const all = await kv.get('audit:all', 'json') || [];
  const page = Math.max(1, Number(args.p_page) || 1);
  const size = Math.max(1, Number(args.p_size) || 30);
  return { rows: paginate([...all].reverse(), page, size), total: all.length, page, size };
}

/* ================= 汇总查询 ================= */

async function loadRecentRecords(kv, days) {
  const cutoff = Date.now() - Math.max(1, days) * 86400000;
  const list = await kv.list({ prefix: 'visit:day:' });
  const out = [];
  for (const k of list.keys) {
    const arr = await kv.get(k.name, 'json') || [];
    for (const r of arr) if (r.created_at >= cutoff) out.push(r);
  }
  return out.sort((a, b) => b.created_at - a.created_at);
}

async function adminOverview({ kv, args }) {
  await authAdmin(kv, args.p_token);
  const days = Math.max(1, Math.min(90, Number(args.p_days) || 7));
  const records = await loadRecentRecords(kv, days);
  const cfg = await getConfig(kv);
  const now = Date.now();
  const today = dayKey(now);
  const yest = dayKey(now - 86400000);
  const byDay = group(records, r => dayKey(r.created_at));
  const uv = arr => new Set(arr.map(r => r.visitor_id)).size;
  const ipUv = arr => new Set(arr.filter(r => r.ip && r.ip !== '-').map(r => r.ip)).size;
  const stayAvg = arr => arr.length ? Math.round(arr.reduce((s, r) => s + (r.stay || 0), 0) / arr.length) : 0;
  const todayRows = byDay[today] || [];
  const yestRows = byDay[yest] || [];

  const summary = {
    today_pv: todayRows.length, today_uv: uv(todayRows), today_ip: ipUv(todayRows),
    yest_pv: yestRows.length, yest_uv: uv(yestRows), yest_ip: ipUv(yestRows),
    pv: records.length, uv: uv(records), ip: ipUv(records),
    today_stay: stayAvg(todayRows), all_pv: records.length, stay: stayAvg(records),
    sess: new Set(records.map(r => r.sess)).size,
  };

  const trend = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = dayKey(now - i * 86400000);
    const arr = byDay[d] || [];
    trend.push({ d, pv: arr.length, uv: uv(arr) });
  }
  const hours = Array.from({ length: 24 }, (_, h) => {
    const arr = records.filter(r => new Date(r.created_at + 8 * 3600 * 1000).getUTCHours() === h);
    return { h, pv: arr.length, uv: uv(arr) };
  });
  const sites = topGroup(records, r => r.site || 'home');
  const pages = topGroup(records, r => r.path || '/');
  const regions = topGroup(records, r => r.region || '未知');
  const refs = topGroup(records, r => r.ref_host || '直接访问');
  const devices = topGroup(records, r => r.device || 'desktop');
  const os = topGroup(records, r => r.os || '未知');
  const browsers = topGroup(records, r => r.browser || '未知');
  const landed = records.reduce((acc, r) => { acc[r.landed === 'new' ? 'new' : 'back'] += 1; return acc; }, { new: 0, back: 0 });
  const stay = records.reduce((acc, r) => {
    const s = Number(r.stay || 0); const k = s < 10 ? 'b0' : s < 30 ? 'b1' : s < 60 ? 'b2' : s < 180 ? 'b3' : s < 600 ? 'b4' : 'b5'; acc[k] += 1; return acc;
  }, { b0: 0, b1: 0, b2: 0, b3: 0, b4: 0, b5: 0 });
  const online = records.filter(r => now - Number(r.updated_at || r.created_at) < 300000).length;

  return {
    ok: true, server_time: new Date(now + 8 * 3600 * 1000).toISOString(),
    track: cfg.track || 'on', online, summary, trend, hours, sites, pages, regions, refs,
    devices, os, browsers, landed, stay, recent: records.slice(0, 20).map(publicVisitRow),
  };
}

async function adminVisitor({ kv, args }) {
  await authAdmin(kv, args.p_token);
  const vid = sanitize(args.p_visitor, 64);
  const vs = await kv.get('visitor:' + vid, 'json') || {};
  const records = await loadRecentRecords(kv, 90);
  const rows = records.filter(r => r.visitor_id === vid).slice(0, 100);
  return {
    info: {
      ip: vs.ip || '-', region: vs.region || '', device: vs.device || 'desktop', os: vs.os || '', browser: vs.browser || '',
      pv: vs.pv || rows.length, days: new Set(rows.map(r => dayKey(r.created_at))).size,
      first: vs.first ? fmtTime(vs.first) : '-', last: vs.last ? fmtTime(vs.last) : '-',
      avg_stay: rows.length ? Math.round(rows.reduce((s, r) => s + (r.stay || 0), 0) / rows.length) : 0,
    },
    rows: rows.map(r => ({ tm: fmtTime(r.created_at), site: r.site, path: r.path, ip: r.ip || '-', stay: r.stay || 0 })),
  };
}

async function adminIps({ kv, args }) {
  await authAdmin(kv, args.p_token);
  const records = await loadRecentRecords(kv, Math.max(1, Number(args.p_days) || 7));
  const kw = String(args.p_kw || '').toLowerCase();
  const byIp = group(records.filter(r => r.ip), r => r.ip);
  const rows = Object.values(byIp).map(arr => {
    const r = arr[arr.length - 1];
    return {
      ip: r.ip, region: r.region || '', pv: arr.length, uv: new Set(arr.map(x => x.visitor_id)).size,
      sessions: new Set(arr.map(x => x.sess)).size, avg_stay: Math.round(arr.reduce((s, x) => s + (x.stay || 0), 0) / arr.length),
      device: r.device, os: r.os, sites: [...new Set(arr.map(x => x.site))].join(','), last_seen: fmtTime(r.updated_at || r.created_at),
    };
  }).filter(r => !kw || (r.ip + ' ' + r.region).toLowerCase().includes(kw));
  rows.sort((a, b) => b.last_seen.localeCompare(a.last_seen));
  const page = Math.max(1, Number(args.p_page) || 1); const size = Math.max(1, Number(args.p_size) || 50);
  return { rows: paginate(rows, page, size), total: rows.length, page, size };
}

async function adminVisits({ kv, args }) {
  await authAdmin(kv, args.p_token);
  const records = await loadRecentRecords(kv, Math.max(1, Number(args.p_days) || 7));
  const kw = String(args.p_kw || '').toLowerCase();
  const site = String(args.p_site || '');
  const rows = records.filter(r => (!site || r.site === site) && (!kw || [r.ip, r.path, r.visitor_id, r.region].join(' ').toLowerCase().includes(kw)));
  const page = Math.max(1, Number(args.p_page) || 1); const size = Math.max(1, Number(args.p_size) || 50);
  return { rows: paginate(rows, page, size).map(publicVisitRow), total: rows.length, page, size };
}

/* ================= KV 小工具 ================= */

async function loadMessages(kv) { return (await kv.get('messages:all', 'json')) || []; }
async function loadCodes(kv) { return (await kv.get('codes:all', 'json')) || []; }
async function loadProfiles(kv) {
  const list = await kv.list({ prefix: 'profile:' });
  const out = [];
  for (const k of list.keys) out.push(await kv.get(k.name, 'json'));
  return out.filter(Boolean);
}
async function loadRules(kv) {
  const list = await kv.list({ prefix: 'iprule:' });
  const out = [];
  for (const k of list.keys) out.push(await kv.get(k.name, 'json'));
  return out.filter(Boolean);
}

function matchesRule(rules, ip, kind) {
  return rules.some(r => r.kind === kind && (ip === r.ip || String(ip).startsWith(r.ip)));
}

function topGroup(records, keyFn) {
  const g = group(records, keyFn);
  return Object.entries(g).map(([k, arr]) => ({ k: String(k || '未知'), pv: arr.length, uv: new Set(arr.map(r => r.visitor_id)).size }))
    .sort((a, b) => b.pv - a.pv).slice(0, 12);
}

function group(arr, fn) {
  return arr.reduce((acc, x) => { const k = fn(x); (acc[k] = acc[k] || []).push(x); return acc; }, {});
}

function paginate(arr, page, size) { return arr.slice((page - 1) * size, page * size); }

function publicVisitRow(r) {
  return {
    tm: fmtTime(r.created_at), ip: r.ip || '-', region: r.region || '', site: r.site, path: r.path,
    device: r.device, os: r.os, browser: r.browser, ref_host: r.ref_host, stay: r.stay || 0,
    visitor_id: r.visitor_id, screen: r.screen, landed: r.landed, srv_ip: r.srv_ip,
  };
}

/* ================= 基础工具 ================= */

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function err(reason, message, status = 400) {
  const e = new Error(message); e.reason = reason; e.status = status; return e;
}

function sameOriginOk(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const host = request.headers.get('host');
  return origin === 'https://' + host || origin === 'http://' + host;
}

function sanitize(s, max = 100) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max);
}

function dayKey(ts) {
  const d = new Date(ts + 8 * 3600 * 1000);
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}

function fmtTime(ts) {
  const d = new Date(ts + 8 * 3600 * 1000);
  return dayKey(ts) + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds());
}

function pad(n) { return n < 10 ? '0' + n : String(n); }

function randomToken() { return randomHex(32); }
function randomHex(n) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}
function randomCode() {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return [...b].map(x => CODE_CHARS[x % CODE_CHARS.length]).join('');
}

async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), { name: 'PBKDF2' }, false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 100000, hash: 'SHA-256' }, key, 256);
  return [...new Uint8Array(bits)].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function verifyPassword(password, salt, hash) {
  return (await hashPassword(password, salt)) === hash;
}

function uaInfo(ua) {
  const u = String(ua || '');
  const device = /iPad|Tablet|Android(?!.*Mobile)/i.test(u) ? 'tablet' : /Mobile|Android|iPhone/i.test(u) ? 'phone' : 'desktop';
  let os = '未知';
  if (/Windows/i.test(u)) os = 'Windows'; else if (/Mac OS X|Macintosh/i.test(u)) os = 'macOS'; else if (/Android/i.test(u)) os = 'Android'; else if (/iPhone|iPad|iOS/i.test(u)) os = 'iOS'; else if (/Linux/i.test(u)) os = 'Linux';
  let browser = '未知';
  if (/Edg\//i.test(u)) browser = 'Edge'; else if (/Chrome\//i.test(u)) browser = 'Chrome'; else if (/Safari\//i.test(u)) browser = 'Safari'; else if (/Firefox\//i.test(u)) browser = 'Firefox'; else if (/Opera|OPR\//i.test(u)) browser = 'Opera';
  return { device, os, browser };
}

function refHost(ref) {
  try { return ref ? new URL(ref).hostname : ''; } catch { return ''; }
}
