/**
 * 钻井工程师现场工具箱 · 云同步 API
 * 部署为 Cloudflare Worker，绑定 D1 数据库 drilling-tools-db
 *
 * 安全设计：
 *  - 密码 PBKDF2-SHA256 + 每用户随机盐，绝不存明文
 *  - 会话令牌 crypto.getRandomValues 生成，服务端存哈希，7 天过期
 *  - CORS 仅放行站点自身 Origin，防止跨站盗用
 *  - 全部 SQL 参数化查询，防注入
 *  - 数据按 user_id 严格隔离，用户只能读写自己的井档案
 */

const CORS_ORIGINS = [
  'https://dq7866.online',
  'https://www.dq7866.online',
  'https://dq7866-git.pages.dev',
];
const PBKDF2_ITERS = 150000;
const SESSION_DAYS = 7;
const MAX_BODY = 8 * 1024 * 1024; // 8MB，井档案 JSON 上限

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allow = CORS_ORIGINS.includes(origin) ? origin : CORS_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function json(obj, status, request) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(request) },
  });
}

function err(msg, status, request) {
  return json({ ok: false, error: msg }, status || 400, request);
}

// ---- Web Crypto 工具 ----
function toHex(buf) {
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}
async function hashPassword(password, saltHex) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: fromHex(saltHex), iterations: PBKDF2_ITERS, hash: 'SHA-256' },
    key, 256
  );
  return toHex(bits);
}
function newSalt() {
  return toHex(crypto.getRandomValues(new Uint8Array(16)));
}
function newToken() {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}
function constantEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---- 会话 ----
async function userIdFromRequest(request, env) {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const tokenHash = await hashPassword(token, 'sync-session-salt-v1');
  const row = await env.DB.prepare(
    'SELECT user_id FROM sessions WHERE token_hash=? AND expires_at>?'
  ).bind(tokenHash, Date.now()).first();
  return row ? row.user_id : null;
}

async function issueSession(env, userId) {
  const token = newToken();
  const tokenHash = await hashPassword(token, 'sync-session-salt-v1');
  await env.DB.prepare(
    'INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)'
  ).bind(tokenHash, userId, Date.now() + SESSION_DAYS * 86400000).run();
  // 清理过期会话
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at<?').bind(Date.now()).run();
  return token;
}

async function readBody(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_BODY) throw new Error('数据过大');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new Error('数据过大');
  try { return JSON.parse(text); } catch (e) { throw new Error('请求格式错误'); }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const path = url.pathname;

    try {
      // ---- 健康检查 ----
      if (path === '/' || path === '/api/health') {
        return json({ ok: true, service: 'drilling-sync', version: '1.0' }, 200, request);
      }

      // ---- 注册 ----
      if (path === '/api/register' && request.method === 'POST') {
        const body = await readBody(request);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        if (!/^[a-zA-Z0-9_]{3,32}$/.test(username)) return err('账号需 3-32 位字母数字下划线', 400, request);
        if (password.length < 8) return err('密码至少 8 位', 400, request);
        const exists = await env.DB.prepare('SELECT 1 FROM users WHERE username=?').bind(username).first();
        if (exists) return err('账号已存在', 409, request);
        const salt = newSalt();
        const hash = await hashPassword(password, salt);
        await env.DB.prepare(
          'INSERT INTO users(username,pass_hash,salt,created_at) VALUES(?,?,?,?)'
        ).bind(username, hash, salt, Date.now()).run();
        // 用 username 反查 id：lastInsertRowid 在部分 D1 运行时返回 undefined
        const created = await env.DB.prepare('SELECT id FROM users WHERE username=?').bind(username).first();
        const token = await issueSession(env, created.id);
        return json({ ok: true, token, username }, 200, request);
      }

      // ---- 登录 ----
      if (path === '/api/login' && request.method === 'POST') {
        const body = await readBody(request);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        const row = await env.DB.prepare(
          'SELECT id,pass_hash,salt FROM users WHERE username=?'
        ).bind(username).first();
        if (!row) return err('账号或密码错误', 401, request);
        const hash = await hashPassword(password, row.salt);
        if (!constantEqual(hash, row.pass_hash)) return err('账号或密码错误', 401, request);
        const token = await issueSession(env, row.id);
        return json({ ok: true, token, username }, 200, request);
      }

      // ---- 校验令牌 ----
      if (path === '/api/me' && request.method === 'GET') {
        const uid = await userIdFromRequest(request, env);
        if (!uid) return err('未登录或已过期', 401, request);
        const row = await env.DB.prepare('SELECT username FROM users WHERE id=?').bind(uid).first();
        return json({ ok: true, username: row ? row.username : '' }, 200, request);
      }

      // ---- 读取井档案 ----
      if (path === '/api/data' && request.method === 'GET') {
        const uid = await userIdFromRequest(request, env);
        if (!uid) return err('未登录或已过期', 401, request);
        const row = await env.DB.prepare('SELECT data,updated_at FROM wells WHERE user_id=?').bind(uid).first();
        return json({ ok: true, data: row ? JSON.parse(row.data) : null, updated_at: row ? row.updated_at : 0 }, 200, request);
      }

      // ---- 保存井档案 ----
      if (path === '/api/data' && request.method === 'POST') {
        const uid = await userIdFromRequest(request, env);
        if (!uid) return err('未登录或已过期', 401, request);
        const body = await readBody(request);
        if (!body || !Array.isArray(body.wells)) return err('数据格式错误', 400, request);
        const dataStr = JSON.stringify(body);
        if (dataStr.length > MAX_BODY) return err('数据过大', 413, request);
        const now = Date.now();
        await env.DB.prepare(
          'INSERT INTO wells(user_id,data,updated_at) VALUES(?,?,?) ' +
          'ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at'
        ).bind(uid, dataStr, now).run();
        return json({ ok: true, updated_at: now }, 200, request);
      }

      // ---- 登出（令牌作废）----
      if (path === '/api/logout' && request.method === 'POST') {
        const auth = request.headers.get('Authorization') || '';
        if (auth.startsWith('Bearer ')) {
          const token = auth.slice(7).trim();
          const tokenHash = await hashPassword(token, 'sync-session-salt-v1');
          await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(tokenHash).run();
        }
        return json({ ok: true }, 200, request);
      }

      return err('接口不存在', 404, request);
    } catch (e) {
      return err(e.message || '服务器错误', 500, request);
    }
  },
};
