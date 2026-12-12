/* 钻井工程师现场工具箱 · 计算内核（由原程序 v38 重构合并，已修复语法与加载顺序错误） */

/* ===================== Part 1 ===================== */

/* ================= 存储与工具 ================= */
var LS="dsetk_v1";
function load(){try{return JSON.parse(localStorage.getItem(LS))||null}catch(e){return null}}
function save(){try{localStorage.setItem(LS,JSON.stringify(DB))}catch(e){flash("dflash","保存失败")}try{cloudSchedulePush()}catch(e){}  /* 云同步：防抖推送，失败静默不影响本地保存 */}
var DB=load();
if(!DB||!DB.wells||!DB.wells.length){
  DB={cur:0,wells:[newWellObj("示例井（可删除）")]};save();
}

/* ===== 云同步模块（在线版专用；离线版单文件不含本段）=====
   设计：save() 保持同步写 localStorage 不变，末尾触发防抖云推送；
         load() 保持同步读本地不变，启动时异步拉取云端覆盖并重绘。
         令牌存 localStorage，断网静默降级，绝不阻断本地使用。 */
var CLOUD_API="https://drilling-sync.dq7866.workers.dev";
var CLOUD_TK="dsetk_cloud_token";
var CLOUD_USER="dsetk_cloud_user";
var CLOUD_SYNCING=false, CLOUD_TIMER=null, CLOUD_LAST_PUSH=0;
var CLOUD_DIRTY=false, CLOUD_REMOTE_JSON="";  /* 脏标记：本地有未推送变更；远端快照：防止拉取覆盖未推送数据 */
function cloudToken(){try{return localStorage.getItem(CLOUD_TK)||""}catch(e){return ""}}
function cloudUser(){try{return localStorage.getItem(CLOUD_USER)||""}catch(e){return ""}}
function cloudSetSession(token,user){try{if(token){localStorage.setItem(CLOUD_TK,token);localStorage.setItem(CLOUD_USER,user)}else{localStorage.removeItem(CLOUD_TK);localStorage.removeItem(CLOUD_USER)}}catch(e){}}
function cloudReq(path,method,body){
  var h={"Content-Type":"application/json"};
  var t=cloudToken(); if(t)h["Authorization"]="Bearer "+t;
  return fetch(CLOUD_API+path,{method:method||"GET",headers:h,body:body?JSON.stringify(body):undefined,credentials:"omit"})
    .then(function(r){return r.json().then(function(j){if(!r.ok||j.ok===false){var e=new Error(j.error||"请求失败");e.status=r.status;throw e}return j})});
}
function cloudStatus(msg){
  var e=document.getElementById("cloudBadge"); if(!e)return;
  e.textContent=msg||"";
}
function cloudSchedulePush(){
  CLOUD_DIRTY=true;                  /* 标记本地有变更，拉取时不得覆盖 */
  if(!cloudToken())return;
  if(CLOUD_TIMER)clearTimeout(CLOUD_TIMER);
  cloudStatus("待同步…");
  CLOUD_TIMER=setTimeout(function(){cloudPush()},1500);
}
function cloudPush(force){
  if(!cloudToken())return Promise.resolve(false);
  if(CLOUD_SYNCING){cloudSchedulePush();return Promise.resolve(false)}  /* 推送中又变更：排一次补推 */
  CLOUD_SYNCING=true;CLOUD_DIRTY=false;cloudStatus("同步中…");
  var snapshot=JSON.stringify(DB);
  return cloudReq("/api/data","POST",DB).then(function(){
    CLOUD_LAST_PUSH=Date.now();CLOUD_REMOTE_JSON=snapshot;cloudStatus("已同步 ✓");
    var e=document.getElementById("cloudTime");if(e)e.textContent=new Date().toLocaleTimeString("zh-CN");
    return true;
  }).catch(function(err){
    CLOUD_DIRTY=true;cloudStatus(err.status===401?"登录已过期":"离线（本地已存）");
    return false;
  }).then(function(ok){
    CLOUD_SYNCING=false;
    if(CLOUD_DIRTY&&cloudToken())cloudPush();  /* 期间有新变更，补推最新 DB */
    return ok;
  });
}
function cloudPull(apply){
  if(!cloudToken())return Promise.resolve(false);
  cloudStatus("拉取中…");
  return cloudReq("/api/data","GET").then(function(r){
    var remoteJson=r.data?JSON.stringify(r.data):"";
    if(r.data&&r.data.wells&&r.data.wells.length){
      // 本地有未推送变更时不覆盖（避免把刚改的数据拉回旧值）
      if(apply!==false&&!CLOUD_DIRTY&&remoteJson!==CLOUD_REMOTE_JSON){
        DB=r.data;if(!DB.cur)DB.cur=0;
        try{localStorage.setItem(LS,JSON.stringify(DB))}catch(e){}
        try{renderSel()}catch(e){}try{renderAll()}catch(e){}
      }
      CLOUD_REMOTE_JSON=remoteJson;
      cloudStatus("已同步 ✓");
      var e=document.getElementById("cloudTime");if(e)e.textContent=new Date().toLocaleTimeString("zh-CN");
    }else{cloudStatus("已同步 ✓");}
    return true;
  }).catch(function(err){cloudStatus(err.status===401?"登录已过期":"离线（本地已存）");return false});
}
function cloudLogin(){
  var u=(document.getElementById("cloudUserInput")||{}).value||"";
  var p=(document.getElementById("cloudPassInput")||{}).value||"";
  if(!u||!p){cloudFormMsg("请填写账号和密码");return}
  cloudReq("/api/login","POST",{username:u.trim(),password:p}).then(function(r){
    cloudSetSession(r.token,r.username);cloudHideForm();
    CLOUD_DIRTY=false;  /* 刚登录：本地仅为占位数据，允许云端覆盖 */
    cloudStatus("登录成功");cloudPull(true);
  }).catch(function(e){cloudFormMsg(e.message||"登录失败")});
}
function cloudRegister(){
  var u=(document.getElementById("cloudUserInput")||{}).value||"";
  var p=(document.getElementById("cloudPassInput")||{}).value||"";
  if(!u||!p){cloudFormMsg("请填写账号和密码");return}
  cloudReq("/api/register","POST",{username:u.trim(),password:p}).then(function(r){
    cloudSetSession(r.token,r.username);cloudHideForm();
    cloudStatus("注册成功");
    // 首次注册：把本地现有数据作为初值上传
    cloudPush(true);
  }).catch(function(e){cloudFormMsg(e.message||"注册失败")});
}
function cloudLogout(){
  var t=cloudToken();
  if(t){cloudReq("/api/logout","POST",{}).catch(function(){})}
  cloudSetSession("","");cloudStatus("未登录");cloudUpdateBtn();
}
function cloudFormMsg(m){var e=document.getElementById("cloudFormMsg");if(e)e.textContent=m||""}
function cloudShowForm(){
  var box=document.getElementById("cloudForm");if(!box)return;
  box.style.display="block";cloudFormMsg("");cloudUpdateBtn();
}
function cloudHideForm(){var box=document.getElementById("cloudForm");if(box)box.style.display="none";cloudUpdateBtn()}
function cloudUpdateBtn(){
  var b=document.getElementById("btnCloud");if(!b)return;
  b.title=cloudToken()?("云同步 · "+cloudUser()+"（点击管理）"):"登录以开启多设备云同步";
  var s=document.getElementById("cloudState");if(s)s.textContent=cloudToken()?cloudUser():"未登录";
}
function cloudInitUI(){
  if(document.getElementById("btnCloud"))return;
  var top=document.querySelector(".topbar");if(!top)return;
  // 登录/同步按钮
  var btn=document.createElement("button");
  btn.className="icon-btn";btn.id="btnCloud";btn.title="登录以开启多设备云同步";btn.type="button";
  btn.innerHTML='<svg><use href="#i-database"></use></svg>';
  btn.onclick=function(){cloudToken()?cloudShowForm():cloudShowForm()};
  top.insertBefore(btn,document.getElementById("btnTheme"));
  // 状态角标
  var badge=document.createElement("span");
  badge.id="cloudBadge";badge.className="cloud-badge";
  badge.style.cssText="font-size:11px;color:var(--mut);margin-left:6px;white-space:nowrap";
  btn.parentNode.insertBefore(badge,btn.nextSibling);
  // 登录表单（浮层）
  var form=document.createElement("div");
  form.id="cloudForm";form.className="cloud-form";
  form.style.cssText="display:none;position:absolute;right:16px;top:56px;z-index:9999;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;width:300px;box-shadow:0 8px 30px rgba(0,0,0,.18)";
  form.innerHTML='<div style="font-size:13px;font-weight:600;margin-bottom:10px">多设备云同步</div>'+
    '<div style="font-size:11px;color:var(--mut);margin-bottom:10px;line-height:1.5">登录后井档案存云端 SQLite，换设备输入同一账号即可继续。密码加密存储，数据按账号隔离。</div>'+
    '<input id="cloudUserInput" placeholder="账号（3-32位字母数字）" style="width:100%;padding:8px;margin-bottom:8px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--ink)">'+
    '<input id="cloudPassInput" type="password" placeholder="密码（至少8位）" style="width:100%;padding:8px;margin-bottom:8px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--ink)">'+
    '<div id="cloudFormMsg" style="font-size:11px;color:var(--bad);min-height:16px"></div>'+
    '<div style="display:flex;gap:8px;margin-top:6px">'+
    '<button type="button" onclick="cloudLogin()" style="flex:1;padding:8px;border:0;border-radius:6px;background:#0e9384;color:#fff;cursor:pointer">登录</button>'+
    '<button type="button" onclick="cloudRegister()" style="flex:1;padding:8px;border:0;border-radius:6px;background:var(--mut);color:#fff;cursor:pointer">注册</button>'+
    '</div>'+
    '<div id="cloudState" style="font-size:11px;color:var(--mut);margin-top:8px"></div>'+
    '<div style="display:flex;gap:8px;margin-top:8px">'+
    '<button type="button" onclick="cloudPush(true)" style="flex:1;padding:6px;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--ink);cursor:pointer;font-size:11px">↑ 上传本机</button>'+
    '<button type="button" onclick="cloudPull(true)" style="flex:1;padding:6px;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--ink);cursor:pointer;font-size:11px">↓ 拉取云端</button>'+
    '<button type="button" onclick="cloudLogout()" style="padding:6px 10px;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--ink);cursor:pointer;font-size:11px">退出</button>'+
    '</div>'+
    '<div style="font-size:10px;color:var(--mut);margin-top:8px">最近同步 <span id="cloudTime">—</span></div>'+
    '<button type="button" onclick="cloudHideForm()" style="position:absolute;right:10px;top:10px;border:0;background:transparent;color:var(--mut);cursor:pointer">✕</button>';
  (top.parentNode||document.body).appendChild(form);
  cloudUpdateBtn();
  // 启动时：已登录则拉取云端；未登录则不打扰
  if(cloudToken()){
    cloudPull(true);
    // 定时同步（每 60 秒）
    setInterval(function(){if(cloudToken()&&!CLOUD_SYNCING)cloudPull(false)},60000);
  }
}

/* 新井对象字段清单（集中维护，新增字段须同步在 ensureV* 迁移链补兼容）：
   base 井基础 / bha 钻具 / recipes 配方 / ledgers 台账 / todo 待办 / stn 套管 /
   rd 钻进记录 / tr 起下钻 / ck 井控 / pipe 管柱 / cmp 对标 / bb 班报 /
   yj 一级结构 / jc 井控日历 / gt 固井 / ft 测试 / fp 疲劳 / fz 复杂 /
   hb 环空压力 / se 固井附加 / dt 数据自检 / hn 起下钻新 / bl 钻头台账 /
   npt2 时效 / cg2 磨损 / al 可钻性 / tb 趟速 / se 等（详见各 ensureV*）。
   新增字段时：①在此列出 ②加 ensureVxx 兼容旧数据 ③在 renderAll 调用迁移函数。 */
function newWellObj(n){return{name:n,createdAt:Date.now(),base:{type:"直井",depth:3000,tvd:3000,bit:"",mud:1.3},bha:[],recipes:[],ledgers:[],todo:[],stn:[],rd:[],tr:[],ck:{},pipe:[],cmp:{},bb:[],yj:{done:{}},jc:{},gt:[],ft:[],fp:{sum:0,rows:[]},fz:[],hb:{},se:{},dt:[],hn:[]}}
function ensureV4(w){if(!w.stn){w.stn=[{t:"技术套管",dia:244.5,wt:64.64,grade:"J55",wall:8.94,shoe:2000,conn:"BUTC",pTest:14.0}]}if(!w.rd){w.rd=[]}if(!w.tr){w.tr=[]}return w}
function ensureV5(w){if(!w.ck)w.ck={};return w}
function ensureV8(w){if(!w.pipe)w.pipe=[];return w}
function ensureV12(w){if(!w.bl)w.bl=[];if(!w.npt2)w.npt2={};return w}
function ensureV13(w){if(!w.cmp)w.cmp={};return w}
function ensureV31(w){if(!w.cg2)w.cg2=[];return w}
function ensureV32(w){return w} /* 历史版本锚点：v32 曾计划新增字段但最终并入其它版本，保留空实现以维持迁移链连续；勿删。 */
function ensureV30(w){if(!w.tb)w.tb=[];return w}
function ensureV20(w){if(!w.se)w.se={};if(!w.dt)w.dt=[];if(!w.hn)w.hn=[];return w}
function ensureV19(w){if(!w.fz)w.fz=[];if(!w.hb)w.hb={};return w}
function ensureV14(w){if(!w.bb)w.bb=[];if(!w.yj||!w.yj.done)w.yj={done:{}};if(!w.jc)w.jc={};if(!w.gt)w.gt=[];if(!w.ft)w.ft=[];if(!w.fz)w.fz=[];if(!w.hb)w.hb={};return w}
function W(){return DB.wells[DB.cur]}
function gv(id){var e=document.getElementById(id);return e?parseFloat(e.value):NaN}
function sv(id,v){var e=document.getElementById(id);if(e)e.value=v}
function esc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}
function nf(x,d){var n=Number(x);return isFinite(n)?n.toFixed(d===undefined?2:d):"—"}
/* ===== 输入合理性校验层（软校验：仅告警不阻断，避免误伤特殊工况）=====
   用法：vCheck([{id:"klRho",label:"原浆密度",lo:1.0,hi:2.5,unit:" g/cm³"},...]) → 返回警告字符串数组
   规则：非数值/越界即告警；lo/hi 为工程常见范围，超出不强制拦截（由各函数自身硬校验兜底）。 */
function vCheck(items){
  var bad=[];
  (items||[]).forEach(function(it){
    var v=gv(it.id);
    if(!isFinite(v)||v<it.lo||v>it.hi)bad.push((it.label||it.id)+"="+(isFinite(v)?nf(v,2):"空")+(it.unit||"")+"（常见 "+it.lo+"~"+it.hi+"）");
  });
  return bad;
}
function vWarn(flashId,items){
  var bad=vCheck(items);
  if(bad.length)flash(flashId,"⚠ 输入核对："+bad.slice(0,3).join("；")+(bad.length>3?" 等"+bad.length+"项":""));
  return bad;
}
function pad(n){return("0"+n).slice(-2)}
function stamp(){var d=new Date();return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+" "+pad(d.getHours())+":"+pad(d.getMinutes())}
function flash(id,m){var e=document.getElementById(id);if(e){e.textContent=m;setTimeout(function(){if(e)e.textContent=""},4000)}}
function dl(name,txt,mime){var a=document.createElement("a");a.download=name;a.setAttribute("href","data:"+(mime||"application/octet-stream")+","+encodeURIComponent(txt));document.body.appendChild(a);a.click();setTimeout(function(){a.remove()},600)}
function xlsWrap(title,inner){var css="table{border-collapse:collapse}td,th{border:1px solid #000;padding:4px 8px;font-family:SimSun;font-size:11pt}h3{font-family:SimHei;text-align:center}";
return "\ufeff<html><head><meta charset='utf-8'><style>"+css+"</style></head><body><h3>"+title+"</h3>"+inner+"<p style='font-family:SimSun;font-size:9pt'>注：由现场工具箱生成，通用简化公式，结果供参考，正式以规范软件与人工审核为准。</p></body></html>"}
function ledger(type,detail,rows){W().ledgers.push({t:stamp(),type:type,detail:detail,rows:rows||[]});if(W().ledgers.length>300)W().ledgers.splice(0,W().ledgers.length-300);save();renderHome();renderLedger()}
setInterval(function(){var c=document.getElementById("clock");if(c)c.textContent=stamp()},1000);
var BF=function(rho){return 1-rho/7.85};

/* ================= 页签/井 ================= */
function goTab(t){
  if(typeof window.__nav==="function"){window.__nav(t);return}
  var ps=document.querySelectorAll("section.page");
  for(var i=0;i<ps.length;i++){ps[i].classList.toggle("active",ps[i].id===t)}
  if(t==="p-data"){try{renderLedger();renderCal();renderCMP()}catch(e){}}
  if(t==="p-home"&&typeof window.renderHome==="function"){try{window.renderHome()}catch(e){}}
}
var sel=document.getElementById("wellsel");
function renderSel(){sel.innerHTML="";DB.wells.forEach(function(w,i){var o=document.createElement("option");o.value=i;o.textContent=w.name;if(i===DB.cur)o.selected=true;sel.appendChild(o)})}
sel.addEventListener("change",function(){DB.cur=Number(sel.value);save();renderAll()});
function newWell(){var n=prompt("新井名称：");if(!n)return;DB.wells.push(newWellObj(n.trim()));DB.cur=DB.wells.length-1;save();renderSel();renderAll()}

/* ================= 工作台 ================= */
function bindBase(){
  var b=W().base;
  sv("wbDepth",b.depth);sv("wbTVD",b.tvd);sv("wbBit",b.bit);sv("wbMud",b.mud);
  document.getElementById("wbName").value=W().name;
  document.getElementById("wbType").value=b.type;
}
["wbDepth","wbTVD","wbBit","wbMud","wbType","wbName"].forEach(function(id){
  document.getElementById(id).addEventListener("change",function(){
    var b=W().base;b.depth=gv("wbDepth");b.tvd=gv("wbTVD");b.bit=document.getElementById("wbBit").value;b.mud=gv("wbMud");b.type=document.getElementById("wbType").value;
    if(id==="wbName"&&document.getElementById("wbName").value.trim()){W().name=document.getElementById("wbName").value.trim();renderSel()}
    save();renderHome();
  });
});
function renderHome(){
  var w=W(),b=w.base;
  document.getElementById("homegrid").innerHTML=
   '<div class="rbox">井名 <b>'+esc(w.name)+'</b></div>'+
   '<div class="rbox">井型 <b>'+esc(b.type||"—")+'</b></div>'+
   '<div class="rbox">井深 <b>'+nf(b.depth,0)+'</b> m / 垂深 <b>'+nf(b.tvd,0)+'</b> m</div>'+
   '<div class="rbox">现用泥浆 <b>'+nf(b.mud,2)+'</b> g/cm³ · 台账 <b>'+w.ledgers.length+'</b> 条</div>';
  var L=w.ledgers.slice(-8).reverse();
  document.getElementById("hometbl").innerHTML=L.length?("<tr><th>时间</th><th>类别</th><th>摘要</th></tr>"+L.map(function(r){return "<tr><td>"+r.t+"</td><td>"+esc(r.type)+"</td><td style='text-align:left'>"+esc(r.detail)+"</td></tr>"}).join("")):'<tr><td class="mut">暂无记录</td></tr>';
}

/* ================= 配钻具 ================= */
var BHA_DEFS={drill:{n:"钻杆",od:127,id:102,lw:50.5,ln:9.3,joint:"S"},dc:{n:"钻铤",od:158,id:71,lw:109,ln:9.0,joint:"—"},hwdc:{n:"加重钻杆",od:127,id:102,lw:68,ln:9.3,joint:"S"},other:{n:"稳定器/震器",od:210,id:60,lw:150,ln:1.5,joint:"—"}};
function bhaRows(){return W().bha}
function renderBHA(){
  var t=document.getElementById("bhatbl"),r=bhaRows();
  var h="<tr><th>#</th><th>型别</th><th>外径mm</th><th>内径mm</th><th>线重kg/m</th><th>单根长m</th><th>数量</th><th>小计长m</th><th>小计重t</th><th>操作</th></tr>";
  r.forEach(function(x,i){
    h+="<tr><td>"+(i+1)+"</td><td class='inpc'><input data-b='"+i+"' data-f='name' value='"+esc(x.name)+"'></td>"+
    "<td class='inpc'><input data-b='"+i+"' data-f='od' type='number' value='"+x.od+"'></td>"+
    "<td class='inpc'><input data-b='"+i+"' data-f='id' type='number' value='"+x.id+"'></td>"+
    "<td class='inpc'><input data-b='"+i+"' data-f='lw' type='number' value='"+x.lw+"'></td>"+
    "<td class='inpc'><input data-b='"+i+"' data-f='ln' type='number' value='"+x.ln+"'></td>"+
    "<td class='inpc'><input data-b='"+i+"' data-f='cnt' type='number' value='"+x.cnt+"'></td>"+
    "<td class='calc'>"+nf(x.ln*x.cnt,1)+"</td><td class='calc'>"+nf(x.ln*x.cnt*x.lw/1000,2)+"</td>"+
    "<td><button class='btn ghost sm' data-act='bhamv' data-i='"+i+"' data-d='-1'>↑</button> <button class='btn ghost sm' data-act='bhamv' data-i='"+i+"' data-d='1'>↓</button> <button class='btn red sm' data-act='bhadel' data-i='"+i+"'>删</button></td></tr>";
  });
  t.innerHTML=h+(r.length?"":'<tr><td colspan="10" class="mut">点下方按钮加钻杆/钻铤。</td></tr>');
  calcBHA();
}
document.getElementById("bhatbl").addEventListener("change",function(e){
  var el=e.target.closest("[data-b]");if(!el)return;
  var i=Number(el.dataset.b),f=el.dataset.f;
  var v=el.value;W().bha[i][f]=(f==="name")?v:parseFloat(v)||0;save();renderBHA();
});
function calcBHA(){
  var rho=gv("bhamud")||1.3,bf=BF(rho),r=bhaRows();
  var L=0,Wa=0,Wdc=0;
  r.forEach(function(x){var l=x.ln*x.cnt;L+=l;Wa+=l*x.lw/1000;if(/铤|加重/.test(x.name))Wdc+=l*x.lw/1000*bf});
  var Ww=Wa*bf,Wmax=Wdc*0.9;
  document.getElementById("brL").textContent=nf(L,1);
  document.getElementById("brWa").textContent=nf(Wa,1);
  document.getElementById("brWw").textContent=nf(Ww,1);
  document.getElementById("brWdc").textContent=nf(Wdc,1);
  document.getElementById("brWmax").textContent=nf(Wmax,1);
  var wob=gv("bhawob")||0;
  var nj="—",note="";
  var dcl=0,dcw=0,dpStart=0,cum=0;
  for(var i=r.length-1;i>=0;i--){var x=r[i];var l=x.ln*x.cnt;if(/铤|加重/.test(x.name)){dcl+=l;dcw+=l*x.lw/1000*bf}cum+=l}
  if(wob>0){
    var lwDp=r.length?r[0].lw:50.5;
    if(wob<=dcw){
      var dcList=r.filter(function(x){return /铤|加重/.test(x.name)});
      var acc=0,need=wob,pos=null;
      for(var k=dcList.length-1;k>=0;k--){var seg=dcList[k].ln*dcList[k].cnt*dcList[k].lw*bf/1000;if(acc+seg>=need){pos=dcList[k].ln*dcList[k].cnt-(need-acc)/(dcList[k].lw*bf/1000);break}acc+=seg}
      nj=nf(L-(acc+ (pos==null?0:pos)),1);note="中和点位于钻铤内（自底向上 "+nf(L-nj,0)+" m 处），钻杆不受压，组合合理。";
    }
    else{var lwD0=r.filter(function(x){return !/铤|加重/.test(x.name)})[0]||{lw:50.5};var extra=(wob-dcw)/(lwD0.lw*bf/1000);nj="—";note='<span class="warn">钻压超过钻铤浮重90%（'+nf(dcw,1)+'t），约 '+nf(extra,1)+' m 钻杆将受压，易弯曲疲劳，建议加钻铤或降钻压。</span>'}
  }
  document.getElementById("brNj").textContent=nj;
  document.getElementById("brHook").textContent=nf(Ww-wob,1);
  document.getElementById("brHook0").textContent=nf(Ww,1);
  document.getElementById("brNote").innerHTML=note;
}


/* ===================== Part 2 ===================== */

/* ================= 泥浆量 ================= */
function mvCalc(){
  var D=gv("mvD"),d=gv("mvd"),di=gv("mvdi"),L=gv("mvL");
  var c1=gv("mvc1")||0,c2=gv("mvc2")||0,c3=gv("mvc3")||0,surf=gv("mvsurf")||0;
  if(!(D>0&&d>0&&di>0&&L>0))return;
  var ann=(0.785*(D*D-d*d)*(L-c3)+0.785*(D*D-c1*c1)*c3)/1e6;
  var tub=(0.785*di*di*(L-c3)+0.785*c2*c2*c3)/1e6;
  document.getElementById("mvAnn").textContent=nf(ann,1);
  document.getElementById("mvTub").textContent=nf(tub,1);
  document.getElementById("mvTot").textContent=nf(ann+tub,1);
  document.getElementById("mvSys").textContent=nf(ann+tub+surf,1);
  document.getElementById("mvKick").textContent=nf(tub+ann,1);
}
/* 加重计算（钻井液手册通用口径，ρ单位g/cm³，量纲自洽）：
   直接加重（不加液）：B(t)=V0·ρb·(ρ1-ρ0)/(ρb-ρ1)；V1=V0+B/ρb? —— 体积按固相真体积近似 V1=V0·(ρb-ρ0)/(ρb-ρ1)
   加水+重晶石：Vw(m³)=V0·(ρb-1)(ρ1-ρ0)/((ρb-ρ1)(ρ1-1))；B(t)=V0·ρb·(ρ1-ρ0)·(ρ1-…统一取
   质量平衡解：B=V0·ρb·(ρ1-ρ0)·(ρw≈1)…采用教材式：
   B = V0·ρb·(ρ1-ρ0)/(ρb-ρ1)（该式对"直接加重"）;
   加水法教材式：Vw=V0(ρb-ρ0…
*/
function wgCalc(){
  var V0=gv("wgV0"),r0=gv("wgR0"),r1=gv("wgR1"),rb=gv("wgRb");
  var mode=document.getElementById("wgMode").value;
  var bar=NaN,water=0,V1=NaN;
  if(isFinite(V0)&&isFinite(r0)&&isFinite(r1)&&isFinite(rb)&&V0>0&&r1>r0&&rb>r1){
    if(mode==="solid"){
      // 质量+体积平衡：V1=V0(rb-r0)/(rb-r1)；B=ρb(V1-V0)
      V1=V0*(rb-r0)/(rb-r1);
      bar=rb*(V1-V0);
    }else{
      // 加清水+重晶石：设加水W、加重B：V1=V0+W+B/ρb·(1) 质量守恒
      // 解得 W=V0(rb-1)(r1-r0)/((rb-r1)(r1-1))；加入固体体积致 V1=V0(rb-1)(r1…教材式：
      water=V0*(rb-1)*(r1-r0)/((rb-r1)*(r1-1));
      V1=(V0* r0+water)/(r1)  + 0; // 加水后混合浆质量/目标密度≈再加固体前的基液
      // 固体量按把基液（V0+水, 密度rm）提至ρ1：
      var rm=(V0*r0+water)/(V0+water);
      var Vb=(V0+water)*(r1-rm)/(rb-r1);
      bar=rb*Vb;
      V1=V0+water+Vb;
    }
  }
  document.getElementById("wgBar").textContent=nf(bar,1);
  document.getElementById("wgWat").textContent=nf(water,2);
  document.getElementById("wgV1").textContent=nf(V1,1);
  return {V0:V0,r0:r0,r1:r1,bar:bar,water:water,V1:V1,mode:mode};
}
function dlCalc(){
  var V0=gv("dlV0"),r0=gv("dlR0"),r1=gv("dlR1");
  var w=NaN;
  if(isFinite(V0)&&isFinite(r0)&&isFinite(r1)&&r0>r1&&r1>1)w=V0*(r0-r1)/(r1-1);
  document.getElementById("dlW").textContent=nf(w,1);
  document.getElementById("dlV1").textContent=isFinite(w)?nf(V0+w,1):"—";
}
function bindLive(ids,fn){ids.forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",fn)})}
bindLive(["mvD","mvd","mvdi","mvL","mvc1","mvc2","mvc3","mvsurf"],function(){if(typeof mvCalc==="function")mvCalc()});
bindLive(["dgPit","dgSidp","dgSicp","dgCa","dgTemp","dgGas","dgDiv","dgH2s"],function(){if(typeof dgCalc==="function")dgCalc()});
(function(){var e=document.getElementById("dgNoH2S");if(e)e.addEventListener("change",function(){dgCalc()})})();
bindLive(["swL","swTvd","swRho","swShoe","swFg","swCol","swCl","swDh","swVc","swVp","swVu","swPv","swYp"],function(){if(typeof swCalc==="function")swCalc()});
bindLive(["su2Dep","su2Back","su2Seg","su2Stn","su2Shoe","su2Dh","su2Cl","su2Rho","su2Pv","su2Yp","su2Fg","su2Col","su2SwK","su2Vp","su2Cap","su2Tgt"],function(){if(typeof su2Calc==="function")su2Calc()});
bindLive(["hnW","hnD","hnRho","hnPer"],function(){if(typeof hnCalc==="function")hnCalc()});
bindLive(["jdNone"],function(){});
bindLive(["wgV0","wgR0","wgR1","wgRb"],function(){if(typeof wgCalc==="function")wgCalc()});
bindLive(["suSurf","suOpen","suBot","suPay","svPf","svPay","svKz"],function(){suDraw()});
bindLive(["spPform","spTvd","spH2s","spLiq","spPti","spFrac","spAnnP","spMud","spDp","spAcc","spHook","spCem"],function(){stnCalc()});
bindLive(["rpWob","rpRop","rpRpm","rpTq","rpP","rpQ","rpBit"],function(){if(typeof rpCalc==="function")rpCalc()});
bindLive(["prL","prDo","prDi","prDh","prShoe","prDc","prQ","prPv","prYp","prRho","prPb"],function(){if(typeof prCalc==="function")prCalc()});
bindLive(["plMeas","plSpm2","plLin2"],function(){if(typeof plWear==="function")plWear()});
bindLive(["fpSa","fpSm","fpRev"],function(){if(typeof fpCalc==="function")fpCalc()});
bindLive(["sdTarget"],function(){if(typeof sdCalc==="function")sdCalc()});
bindLive(["bfSidp","bfSicp","bfRk","bfDepth","bfShoe"],function(){if(typeof bfCalc==="function")bfCalc()});
bindLive(["kyTvd","kyRho","kyP","kyTgt","kyDp"],function(){if(typeof kyCalc==="function")kyCalc()});
bindLive(["phL","phTvd","phRho","phPf","ph_fg","phBalance"],function(){if(typeof phCalc==="function")phCalc()});
bindLive(["nmBa","nmSr","nmSo4","nmRa"],function(){if(typeof nmCalc==="function")nmCalc()});
bindLive(["mgPush","mgWob","mgEta","mgDp"],function(){if(typeof mgCalc==="function")mgCalc()});
bindLive(["ecLh","ecD","ecDo","ecQ","ecPv","ecYp","ecRho","ecTvd","ecFg"],function(){if(typeof ecCalc==="function")ecCalc()});
bindLive(["seQ","seV","seLine","seT75","seTemp","seHold","seNeed"],function(){if(typeof seCalc==="function")seCalc()});
bindLive(["iuSy","iuOd","iuT","iuEta","iuLen","iuTvd","iuRho","iuPin","iuPext"],function(){if(typeof iuCalc==="function")iuCalc()});
bindLive(["msQmin","msQmax","msN","msLh","msD","msDo","msPv","msYp","msRho","msTvd","msFg"],function(){if(typeof msCalc==="function")msCalc()});
bindLive(["wfBit"],function(){if(typeof wfCalc==="function")wfCalc()});
bindLive(["viTvd","viRho","viIcp","viGain","viAnn","viShoe","viStep","viMax"],function(){if(typeof viCalc==="function")viCalc()});
bindLive(["pkTub","pkAnn","pkRk","pkRho","pkLoss","pkRb","pkTank"],function(){if(typeof pkCalc==="function")pkCalc()});
bindLive(["soStuck","soSeg","soDp","soMc","soOd","soW"],function(){if(typeof soCalc==="function")soCalc()});
bindLive(["sboD","sboid","sbSy","sbDh","sbRho","sbWob","sbInc","sbSpan"],function(){if(typeof sbCalc==="function")sbCalc()});
bindLive(["rvDh","rvCl","rvRho","rvPv","rvYp","rvL","rvTvd","rvFg","rvCol","rvSwK"],function(){if(typeof rvCalc==="function")rvCalc()});
bindLive(["sj2L","sj2Rho","sj2Pv","sj2Cl","sj2V","sj2Tub","sj2Cap","sj2Fg"],function(){if(typeof sj2Calc==="function")sj2Calc()});
bindLive(["clnDh","clnOd","clnQ","clnRho","clnRhos","clnDs","clnInc","clnPv","clnYp","clnRop","clnSph"],function(){if(typeof clnCalc==="function")clnCalc()});
bindLive(["tvL","tvOd","tvId","tvG","tvIk","tvRpm","tvTq","tvZeta","tvS","tvSh"],function(){if(typeof tvCalc==="function")tvCalc()});
bindLive(["skvVol","skvEff","skvSpm","skvLin","skvNp"],function(){if(typeof skvCalc==="function")skvCalc()});
bindLive(["bwQ","bwRho","bwLoss","bwPmax","bwBit","bwDh","bwd"],function(){if(typeof bwCalc==="function")bwCalc()});
bindLive(["rr600","rr300","rr200","rr100","rr6","rr3","rrRho"],function(){if(typeof rrCalc==="function")rrCalc()});
bindLive(["sgDepth","sgStand","sgDrillH","sgCost"],function(){if(typeof sgCalc==="function")sgCalc()});
bindLive(["slWc","slTon","slRhoT","slKw","slPoz","slThick","slJob","slTemp"],function(){if(typeof slCalc==="function")slCalc()});
bindLive(["ldBin","ldRef","ldName","ldNote"],function(){if(typeof ldCalc==="function")ldCalc()});
bindLive(["tpBht","tpDepth","tpT0","tpQ","tpDi","tpDe","tpCp","tpRho"],function(){if(typeof tpCalc==="function")tpCalc()});
bindLive(["ruDepth","ruStand","ruTripOut","ruTripIn","ruTrips","ruDrillH","ruCost","ruTarget"],function(){if(typeof ruCalc==="function")ruCalc()});
bindLive(["sp2Stuck","sp2Bit","sp2Tub","sp2K","sp2Q","sp2Rho","sp2RhoS","sp2Over","sp2Avail"],function(){if(typeof sp2Calc==="function")sp2Calc()});
bindLive(["bkP","bkValve","bkTvalve","bkT","bkRho","bkShoe","bkHold"],function(){if(typeof bkCalc==="function")bkCalc()});
bindLive(["kbTvd","kbRho","kbSidp","kbSicp","kbAnn","kbGain","kbGg","kbCap"],function(){if(typeof kbCalc==="function")kbCalc()});
bindLive(["cvN","cvK","cvRho","cvRhos","cvDs","cvDh","cvDod","cvInc"],function(){if(typeof cvCalc==="function")cvCalc()});
bindLive(["jxSy","jxSys","jxOd","jxId","jxDc","jxA","jxWob","jxT"],function(){if(typeof jxCalc==="function")jxCalc()});
bindLive(["tlSicp","tlTarget","tlKq","tlQ","tlPfull","tlQmax","tlRho","tlShoe"],function(){if(typeof tlCalc==="function")tlCalc()});
bindLive(["erId","erT","erTw","erQ","erRho","erCs","erHv","erHours"],function(){if(typeof erCalc==="function")erCalc()});
bindLive(["tdRho0","tdRho1","tdC0","tdC1","tdAnn","tdQ","tdTol","tdSeg"],function(){if(typeof tdCalc==="function")tdCalc()});
(function(){var e=document.getElementById("tdSeq");if(e)e.addEventListener("input",function(){if(typeof tdCalc==="function")tdCalc()});})();
["bwNoz"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",bwCalc)});
document.getElementById("wgMode").addEventListener("change",wgCalc);
bindLive(["dlV0","dlR0","dlR1"],function(){if(typeof dlCalc==="function")dlCalc()});
/* ================= 配方 ================= */
var RC_ITEMS=[
 ["膨润土",60,true],["烧碱 NaOH",0.8,false],["纯碱 Na2CO3",0.5,false],
 ["CMC",0.3,false],["PAC141",1.5,false],["SMP-II",1.0,false],["SMC",0.8,false],
 ["润湿剂/润滑剂",1.0,false],["FT-34 降滤失",1.5,false],["重晶石（按密度平衡）",0,true]
];
function renderRecipe(){
  var t=document.getElementById("rctbl");
  var h="<tr><th>材料</th><th>掺量 kg/m³</th><th>小计 kg（按方数）</th><th>备注</th></tr>";
  RC_ITEMS.forEach(function(it,i){
    h+="<tr><td style='text-align:left'>"+esc(it[0])+"</td><td class='inpc'><input id='rcq"+i+"' type='number' step='0.1' value='"+it[1]+"'></td><td class='calc' id='rcs"+i+"'>—</td><td class='mut'>"+(it[2]?"主料":"添加剂")+"</td></tr>";
  });
  t.innerHTML=h;
  bindLive(RC_ITEMS.map(function(_,i){return "rcq"+i}).concat(["rcV","rcRho"]),function(){if(typeof rcCalc==="function")rcCalc()});
}

(function(){var el=document.getElementById("cs2Type");if(el)el.addEventListener("change",function(){cs2Calc();});})();
function rcCalc(){
  var V=gv("rcV")||0,rho=gv("rcRho")||1.0;
  if(!document.getElementById("rcq0"))return null;
  var sumOther=0;
  RC_ITEMS.forEach(function(it,i){var q=parseFloat(document.getElementById("rcq"+i).value)||0;if(it[0].indexOf("重晶石")<0)sumOther+=q});
  var bar=Math.max((rho-1.0)*1000-sumOther,0);
  document.getElementById("rcq9").value=nf(bar,1);
  RC_ITEMS.forEach(function(it,i){var q=parseFloat(document.getElementById("rcq"+i).value)||0;document.getElementById("rcs"+i).textContent=nf(q*V,1)});
  return {V:V,rho:rho,bar:bar};
}
function rcSheet(){
  var r=rcCalc();
  if(!r||!(r.V>0)){flash("rcflash","先填配方方数");return}
  var inner="<table><tr><th>材料</th><th>掺量 kg/m³</th><th>总量 kg</th></tr>";
  RC_ITEMS.forEach(function(it,i){var q=parseFloat(document.getElementById("rcq"+i).value)||0;
    inner+="<tr><td>"+esc(it[0])+"</td><td>"+nf(q,1)+"</td><td>"+nf(q*r.V,1)+"</td></tr>"});
  inner+="</table><p>配方方数 "+nf(r.V,1)+" m³，目标密度 "+nf(r.rho,2)+" g/cm³</p>";
  dl("泥浆配方_"+W().name+".xls",xlsWrap("泥浆处理配方单",inner),"application/vnd.ms-excel");
  ledger("配方",nf(r.V,1)+" m³ @"+nf(r.rho,2)+"，重晶石约"+nf(r.bar*r.V/1000,2)+" t");
  flash("rcflash","已导出并记台账");
}

/* ================= 堵漏 ================= */
var PD_ADVICE={
 perm:"渗透性漏失：先降密度/降排量观察。堵漏浆建议 桥接剂（核桃壳/云母）30~50 kg/m³＋细钙 20 kg/m³，浓度偏低起步；挤注压力≈漏层压力＋1~2 MPa，挤注速度≤0.3 m³/min。",
 frac:"裂缝性漏失：组合桥堵——刚性颗粒（核桃壳/石英）40~60 kg/m³ 级配（粗:中:细=4:3:3）＋柔性（云母/锯末）20~30 kg/m³＋GM/水泥 50 kg/m³ 凝胶；先静止堵漏 20~30 min 再低压试探。",
 cav:"溶洞/大孔洞：先投刚性大块（碎石/水泥塞块）架桥，注水泥—灰浆—速凝水泥复合堵漏；必要时双塞打桥塞后再按常规固井思路处理。",
 lost:"完全失返：立即起至技术套管内轻活动，组织随钻堵漏＋强行钻井液返出界面控制；同步按井控细则监护溢流（漏喷转化风险）。"
};
function pdAdv(){
  var sel=document.getElementById("pdType"),t=sel.value;
  document.getElementById("pdAdv").innerHTML="<b>"+esc(sel.selectedOptions[0].textContent)+"</b>（漏速 "+nf(gv("pdRate"),1)+" m³/h，深 "+nf(gv("pdD"),0)+" m）<br>"+PD_ADVICE[t];
  var D=gv("pdG"),add=gv("pdAdd")||0,H=gv("pdD"),rho=gv("wbMud")||1.3;
  var p=(D-rho)*0.0098*H+add;
  document.getElementById("pdP").textContent=nf(Math.max(p,0.5),1);
  var V=(gv("pdV")||0)*(gv("pdK")||1.5);
  document.getElementById("pdMix").textContent=nf(V,1);
  document.getElementById("pdDry").textContent=nf(V*(gv("pdC")||80)/1000,2);
}
bindLive(["pdG","pdAdd","pdD","pdV","pdK","pdC","pdRate"],function(){if(typeof pdAdv==="function")pdAdv()});
bindLive(["tr2Tvd","tr2Rho","tr2Top","tr2Bot","tr2Ann","tr2Sicp","tr2Br","tr2Cap","tr2Fg","tr2Shoe","tr2Q","tr2Perm"],function(){if(typeof tr2Calc==="function")tr2Calc()});
bindLive(["wkSicp","wkSidp","wkRk","wkRho","wkTvd","wkKick","wkAnn","wkStep","wkTub","wkShoe","wkFg","wkCap"],function(){if(typeof wkCalc==="function")wkCalc()});
bindLive(["bcP0","bcP1","bcQ","bcRho","bcPb0","bcEye","bcSp0","bcSp1"],function(){if(typeof bcCalc==="function")bcCalc()});
bindLive(["ls2Tvd","ls2Rho","ls2Loss","ls2T50","ls2Mul","ls2T75","ls2Need","ls2Valve"],function(){if(typeof ls2Calc==="function")ls2Calc()});
/* ============ v31 卡1：环空段塞压耗-偏心环空反演 ============ */
function shCalc(){
  var box=document.getElementById("shVerd"); if(!box)return null;
  var L=gv("shLen"),rho2=gv("shRho2"),rho1=gv("shRho1"),Q=gv("shQ"),
      pv=gv("shPv"),Dh=gv("shDh"),dod=gv("shDod"),ecc=gv("shEcc");
  if(!(L>0&&rho2>0&&rho1>0&&Q>0&&Dh>dod&&dod>0)){
    box.innerHTML="参数不足——段塞长度/双密度/排量/需填写，且井眼需大于钻具外径。";
    setH("shtbl","");setT("shVa","—");setT("shGrad","—");setT("shPL","—");setT("shHyd","—");
    window._shLast=null;return null;
  }
  if(!(pv>0))pv=30;
  var De=(Dh-dod)/1000;                       // m
  var Dsum=(Dh+dod)/1000;
  var Deff=De*0.848*Math.pow(De/Dsum,0.216);  // Govier 当量直径 m
  var area=Math.PI/4*(Dh*Dh-dod*dod)/1e6;
  var va=Q/1000/area;
  var kap=dod/Dh;
  if(!(ecc>0))ecc=0.6*Dh;                     // 自动 e/D=0.6
  ecc=Math.min(ecc,0.9*(Dh-dod)/2*1.0);       // 上限 90% 最大偏心
  var er=ecc/Dh;
  var ff=1+kap*kap*er/Math.max(1-er,0.05)*0.35;
  // 统一口径：返回 MPa/1000m。层流 g_lam[MPa/m]=PV·v/25000 + YP_eq/(1500·Deff)…此处以 PV 主导，
  // YP 等效取 0.3·PV(Pa)。湍流系数 0.000185 口径给出 MPa/m，故 ×1000。
  function grad2(rho,pvv){
    var mu=pvv*1e-3;
    var Re=rho*1000*va*Deff/mu;
    if(Re<2100){
      var ty=0.3*pvv; // Pa
      var gm=mu*va/25000+ty/(1500*Deff)*0.804; // MPa/m 经验近似（0.804 为 Deff 口径校准常数）
      return gm*1000;
    }
    var gt=0.000185*Math.pow(rho,0.8)*Math.pow(va,1.8)*Math.pow(pvv,0.2)/Math.pow(Deff,1.2)*ff;
    return gt*1000;
  }
  var Re=rho2*1000*va*Deff/(pv*1e-3);
  var gSeg=grad2(rho2,pv), gMud=grad2(rho1,Math.max(pv*0.5,15));
  var PL=gSeg*L/1000;
  var dHyd=(rho2-rho1)*0.0098*L;
  var h="<tr><th>最大偏心比 e/(D−d) %</th><th>偏心距 mm</th><th>摩擦增幅 ff</th><th>压耗梯度 MPa/1000m</th><th>段塞段压耗 MPa</th></tr>";
  [0,25,50,75,90].forEach(function(p){
    var e=p/100*(Dh-dod)/2;
    var erx=(e/Dh);
    var ffx=1+kap*kap*erx/Math.max(1-erx,0.05)*0.35;
    var mu=pv*1e-3, Rex=rho2*1000*va*Deff/mu, gx;
    if(Rex<2100){gx=(mu*va/25000+0.3*pv/(1500*Deff)*0.804)*1000;}
    else{gx=0.000185*Math.pow(rho2,0.8)*Math.pow(va,1.8)*Math.pow(pv,0.2)/Math.pow(Deff,1.2)*ffx*1000;}
    h+="<tr"+(Math.abs(p/100-er/((Dh-dod)/2/Dh))<0.12?" style='background:rgba(74,163,255,.10)'":"")+"><td>"+p+"</td><td>"+nf(e,1)+"</td><td>"+nf(ffx,2)+"</td><td>"+nf(gx,3)+"</td><td>"+nf(gx*L/1000,2)+"</td></tr>";
  });
  setH("shtbl",h);
  setT("shVa",nf(va,2));
  setT("shGrad",nf(gSeg,3));
  setT("shPL",nf(PL,2));
  setT("shHyd",nf(dHyd,2));
  var txt="返速 <b>"+nf(va,2)+"</b> m/s，Re≈<b>"+nf(Re,0)+"</b>（"+(Re<2100?"层流":"湍流")+"），Govier 当量直径 <b>"+nf(Deff*1000,1)+"</b> mm，偏心摩擦增幅 ff=<b>"+nf(ff,2)+"</b>。段塞段压耗 <b>"+nf(PL,2)+"</b> MPa，界面底部附加静液柱差 <b>"+nf(dHyd,2)+"</b> MPa。";
  if(va<0.5)txt+=" 返速低于 0.5 m/s：段塞易沉降分层，提示间歇高排量扰动。";
  if(dHyd>3)txt+=" 附加静液柱差 &gt;3 MPa：顶替末段泵压抬升属正常，勿误判卡塞。";
  box.innerHTML=txt;
  window._shLast={va:va,Re:Re,Deff:Deff,ff:ff,gSeg:gSeg,PL:PL,dHyd:dHyd};
  return window._shLast;
}
function shSave(){var q=window._shLast||shCalc();if(!q){flash("shflash","先计算");return}
  ledger("段塞压耗筛查","段塞 "+nf(q.PL,2)+"MPa 梯度"+nf(q.gSeg,3)+"MPa/1000m ff"+nf(q.ff,2)+" 界面差"+nf(q.dHyd,2)+"MPa");
  flash("shflash","已记台账");}

/* ============ v31 卡2：钻柱中性点-屈曲速查（吃单根表） ============ */
function cpCalc(){
  var box=document.getElementById("cpVerd"); if(!box)return null;
  if(typeof ppRows!=="function"||!document.getElementById("cpNj")){box.innerHTML="缺单根表环境";return null}
  var r=ppRows();
  if(!r.length){
    box.innerHTML="单根表为空——先到「单根」页录入钻具段（或从配钻具导入），本卡自动取数。";
    setH("cptbl","");["cpSum","cpWw","cpNj","cpMar"].forEach(function(x){setT(x,"—")});
    window._cpLast=null;return null;
  }
  var mud=gv("cpMud")||1.20, wob=gv("cpWob")||0, inc=gv("cpInc");
  if(!(inc>=0))inc=5;
  var ks=gv("cpKs")||0.65;
  var BF=1-mud/7.85;
  var sum=0,ww=0;
  r.forEach(function(x){sum+=(x.ln||0);ww+=(x.lw||0)*(x.ln||0)*BF/1000});
  var wwKn=ww*9.81;
  // 中性点：自下而上浮重累加 = wob/9.81 (t)
  var nj=null,segI=-1,segTxt="—";
  if(wob>0&&wwKn>0){
    var target=wob/9.81,acc=0;
    for(var i=r.length-1;i>=0;i--){
      var sw=(r[i].lw||0)*(r[i].ln||0)*BF/1000;
      if(acc+sw>=target){var frac=(sw>0)?(target-acc)/sw:0;
        nj=sum-(acc+frac*(r[i].ln||0));segI=i;segTxt="第"+(i+1)+"段「"+esc(r[i].name)+"」";break}
      acc+=sw;
    }
    if(nj===null)nj=0; // 全部受压（WOB 超总浮重）：异常工况
  }
  // 逐段 Psn（简化跨距=段长，E=2.07e5 MPa）
  var h="<tr><th>#</th><th>段名</th><th>OD mm</th><th>段长 m</th><th>累计浮重 t</th><th>临界正弦屈曲 kN</th><th>判定</th></tr>";
  var accT=0,worst="";
  for(var i=r.length-1;i>=0;i--){
    var x=r[i],od=x.od||127,ln=x.ln||0;
    accT+=(x.lw||0)*ln*BF/1000;
    var id2=(x.id&&x.id>0)?x.id:od*0.8;
    var I=Math.PI/64*(Math.pow(od,4)-Math.pow(id2,4))/1e12; // m^4
    var Lb=Math.max(ln,1);
    var Psn=Math.PI*Math.PI*2.07e11*I/(Lb*Lb)/1000; // N→kN
    var mark="—";
    if(i===segI)mark=(wob>=ks*Psn)?"<b>中性点段·"+(wob>=Psn?"屈曲":"临界带")+"</b>":"中性点段·安全";
    if(wob>0&&i>=segI&&segI>=0&&wob>=Psn&&mark!=="—"){worst="屈曲段存在"}
    h+="<tr"+(i===segI?" style='background:rgba(74,163,255,.12)'":"")+"><td>"+(r.length-i)+"</td><td>"+esc(x.name)+"</td><td>"+nf(od,1)+"</td><td>"+nf(ln,0)+"</td><td>"+nf(accT,1)+"</td><td>"+nf(Psn,0)+"</td><td>"+mark+"</td></tr>";
  }
  setH("cptbl",h);
  setT("cpSum",nf(sum,1));
  setT("cpWw",nf(ww,1));
  setT("cpNj",nj===null?"—":nf(nj,1));
  var ksPsn=NaN;
  if(segI>=0){var sx=r[segI],sod=sx.od||127,sid=(sx.id&&sx.id>0)?sx.id:sod*0.8,sI=Math.PI/64*(Math.pow(sod,4)-Math.pow(sid,4))/1e12,sL=Math.max(sx.ln||0,1);
    var sPsn=Math.PI*Math.PI*2.07e11*sI/(sL*sL)/1000; ksPsn=ks*sPsn-wob;}
  setT("cpMar",isNaN(ksPsn)?"—":nf(ksPsn,0));
  var txt="入井 "+r.length+" 段 / "+nf(sum,0)+" m，浮重 <b>"+nf(ww,1)+"</b> t。";
  if(nj===null)txt+="钻压未填或为零——无受压段，中性点即钻头处。";
  else if(nj<=0.1)txt+="<b>WOB 超过总浮重：全柱受压，无法建中性点，属危险工况，立即核钻压/悬重</b>。";
  else{
    txt+="中性点 ≈<b>"+nf(nj,1)+"</b> m（"+segTxt+"），受压段长 "+nf(sum-nj,0)+" m。";
    if(wob>0){
      if(worst)txt+="<b> 存在 WOB≥临界屈曲载荷段：屈曲判定，降钻压或加扶正器（与 sb/fp 卡联动）。</b>";
    }
    if(nj>0.85*sum)txt+=" 中性点位于井口附近：受压段过长，注意螺旋屈曲下移风险。";
    if(inc>30)txt+=" 高斜段（"+nf(inc,0)+"°）中中性点附近摩擦交变加剧，建议中性点移入钻铤组合内（加稳定器）。";
  }
  box.innerHTML=txt;
  window._cpLast={n:r.length,sum:sum,ww:ww,nj:nj,wob:wob};
  return window._cpLast;
}
function cpSave(){var q=window._cpLast||cpCalc();if(!q){flash("cpflash","先录单根表");return}
  ledger("中性点-屈曲速查","中性点 "+(q.nj===null?"—":nf(q.nj,1)+"m")+" WOB "+nf(q.wob,0)+"kN 浮重"+nf(q.ww,1)+"t");
  flash("cpflash","已记台账");}

/* ============ v31 卡3：扶正器间距-套管磨损筛查 ============ */
var CG2_KT={spring:[1.0,"弹簧式"],rigid:[0.75,"刚性中硬"],carb:[0.55,"刚性硬质合金"]};
function cg2Calc(){
  var box=document.getElementById("cg2Verd"); if(!box)return null;
  var inc=gv("cg2Inc"),od=gv("cg2Od"),w=gv("cg2W"),mud=gv("cg2Mud"),
      mu=gv("cg2Mu"),dls=gv("cg2Dls"),wt=gv("cg2Wt"),hh=gv("cg2H");
  if(!(inc>=0&&od>0&&w>0&&mu>0&&dls>0&&wt>0&&hh>0)){
    box.innerHTML="参数不足——井斜/套规/线重/μ/狗腿度/允许磨损/累计小时需填写。";
    setH("cg2tbl","");["cg2Bf","cg2N","cg2Sp","cg2Spr"].forEach(function(x){setT(x,"—")});
    window._cg2Last=null;return null;
  }
  if(!(mud>0))mud=1.20;
  var bf=w*(1-mud/7.85)*9.81/1000; // kN/m
  var th=inc*Math.PI/180, curv=dls*Math.PI/5400; // 1/m
  var N=bf*Math.sin(th)+w*9.81/1000*curv; // kN/m（法向=重力分量+曲率项）
  N=Math.max(N,0.001);
  var kt=1.0,ktTxt="弹簧式";
  var selv=(document.getElementById("cg2Kt")||{}).value;
  if(selv&&CG2_KT[selv]){kt=CG2_KT[selv][0];ktTxt=CG2_KT[selv][1]}
  // 磨损口径（Reye 型简化）：套管贴靠点磨损率 = C·μ·N/kt × 接头通过频率 f ÷ 接触带长 Sp。
  // f=rpm·60·frot（次/h，每转一接头通过贴靠点）；接触带随间距展宽，点磨损∝1/Sp。
  // C=1e-4 mm/次·kN⁻¹：标定 μ0.45、N0.6kN/m、kt1、300h、Sp8m → 点磨 ~2.9mm（岩屑浆保守域）。
  var C=1e-4, rpm=60, frot=0.6;
  var fpass=rpm*60*frot;                     // 2160 次/h
  var u10=C*mu*N/kt*fpass*hh/10;             // mm：Sp=10m 基准点累计磨损
  var Sp=10/Math.max(u10,1e-9)*wt;           // m：u(Sp)=u10·10/Sp=wt → Sp
  var Spr=Sp*0.7;
  var h="<tr><th>扶正器间距 m</th><th>预测累计磨损 mm</th><th>剩余允许量 mm</th><th>判定</th></tr>";
  [5,10,15,20,25,30,35,40].forEach(function(sp){
    var u=u10*10/sp; // mm（点磨损∝1/间距：间距越大接触带越薄）
    var ok=u<=wt;
    h+="<tr"+(u>wt?" style='background:rgba(192,57,43,.10)'":"")+"><td>"+sp+"</td><td>"+nf(u,2)+"</td><td>"+nf(wt-u,2)+"</td><td>"+(u>wt?"超限":(u>0.7*wt?"关注":"OK"))+"</td></tr>";
  });
  setH("cg2tbl",h);
  setT("cg2Bf",nf(bf,3));
  setT("cg2N",nf(N,3));
  setT("cg2Sp",nf(Sp,1));
  setT("cg2Spr",nf(Spr,1));
  var txt="浮重 "+nf(bf,3)+" kN/m，侧向线载 <b>"+nf(N,3)+"</b> kN/m（井斜分量+曲率分量 DLS "+nf(dls,1)+"°/30m），扶正器类型「"+ktTxt+"」折减 kt="+nf(kt,2)+"。累计旋转 "+nf(hh,0)+" h 下最大间距 <b>"+nf(Sp,1)+"</b> m，推荐 <b>"+nf(Spr,1)+"</b> m（0.7 裕度）。";
  if(Sp<8)txt+=" <b>允许间距 &lt;8 m：该段属高磨损域，建议双扶正器/刚柔交替并复核岩屑浓度。</b>";
  else if(Sp>40)txt+=" 间距宽松：按常规弹性扶正器间距布置即可，按起下钻测径复核。";
  if(u10>wt)txt=" <b>10 m 间距基准点 "+nf(u10,2)+" mm 已超允许 "+nf(wt,1)+" mm：仅靠加密扶正器不足，需降转速/缩短旋转浸泡时段（滑动钻进段贴靠不受此口径约束）。</b><br>"+txt;
box.innerHTML=txt;
  window._cg2Last={N:N,Sp:Sp,Spr:Spr,kt:kt,bf:bf};
  return window._cg2Last;
}
function cg2Save(){var q=window._cg2Last||cg2Calc();if(!q){flash("cg2flash","先计算");return}
  ledger("扶正器间距筛查","侧向力"+nf(q.N,3)+"kN/m 允许间距"+nf(q.Sp,1)+"m 推荐"+nf(q.Spr,1)+"m");
  flash("cg2flash","已记台账");}

/* ============ v31 卡4：油基浆气侵膨胀核算 ============ */
/* 口径说明（v31 返工定稿）：
   - 溶气 kSol：P0/泡点比例×油相分数×0.6，封顶 0.8（油基常规溶气域 0.3~0.8）
   - 自由气 Vfree=gain·(1−kSol) 以<b>地面常压当量</b>计；
     段塞高 hg=Vfree/ann（地面当量高——与"未膨胀浆柱亏损"配套的上限口径，
     若按井底压缩体积算 hg 仅分米级，无法反映段塞上返后亏损，筛查卡取地面当量保守界）
   - 扫描：段塞底深自井底上返至井口，恒气量，段塞所在均压 Pm，
     段塞底部压力 Pbot=Pm+(ρ−ρg)·h，多变膨胀高 hE=h·(Pbot/Pm)^(1/1.1)，
     浆柱亏损 loss=(ρ−ρg)·hE，恒底压回压需求 Pwh=P0−ρ·(tvd−zb)−loss（同 vi/wk 口径） */
function fdCalc(){
  var box=document.getElementById("fdVerd"); if(!box)return null;
  var gain=gv("fdGain"),tvd=gv("fdTvd"),rho=gv("fdRho"),ann=gv("fdAnn"),
      sg=gv("fdSg"),pbp=gv("fdPb"),tf=gv("fdTf");
  if(!(gain>0&&tvd>0&&rho>0&&ann>0)){
    box.innerHTML="参数不足——溢流气量/垂深/浆密度/环空容积需填写。";
    setH("fdtbl","");["fdP0","fdVs","fdHg","fdDp"].forEach(function(x){setT(x,"—")});
    window._fdLast=null;return null;
  }
  if(!(sg>0))sg=0.65; if(!(pbp>0))pbp=15; if(!(tf>0))tf=0.92;
  var orv=(document.getElementById("fdOr")||{}).value||"80:20";
  var mm=String(orv).split(/[:\/]/),oilfrac=0.8;
  if(mm.length===2){var a=parseFloat(mm[0]),b=parseFloat(mm[1]);if(a>0&&a+b>0)oilfrac=a/(a+b)}
  var P0=0.0098*rho*tvd+0.101; // 井底绝压 MPa
  var kSol=Math.min(0.8,Math.max(0.05,P0/Math.max(pbp,0.2))*oilfrac*0.6);
  var Vsol=gain*kSol;                       // 溶入油相（地面当量）
  var Vfree=Math.max(gain-Vsol,0);          // 自由气（地面当量）
  var annm=ann/1000;                        // m³/m
  var hg=Vfree/annm;                        // 地面当量段塞高 m（未膨胀保守界）
  var rhoG=0.0012*P0*sg;                    // 井底气密度 g/cm³（近似）
  var dpB=0.0098*(rho-rhoG)*hg;             // 井底处浆柱亏损 MPa
  // 扫描：段塞底深 zb 自井底上返至井口（tvd/10 步进）
  var h="<tr><th>段塞底深 m</th><th>段塞均压 MPa</th><th>膨胀段塞高 m</th><th>膨胀比</th><th>浆柱亏损 MPa</th><th>回压需求 MPa</th></tr>";
  var pkLoss=0;
  for(var s=1;s<=10;s++){
    var zb=tvd*(1-s/10);
    var hseg=Math.min(hg,Math.max(zb,0));
    if(hseg<=1e-9){
      h+="<tr><td>0</td><td>0.15</td><td>"+nf(hg,1)+"</td><td>—</td><td>突涌</td><td>—</td></tr>";
      continue;
    }
    var zm=Math.max(zb-hseg/2,0);                 // 段塞中部深度
    var Pm=Math.max(0.0098*rho*zm+0.101,0.15);    // 段塞均压
    var Pbot=Pm+0.0098*(rho-rhoG)*hseg;           // 段塞底部压力
    var hE=Math.min(hseg*Math.pow(Pbot/Pm,1/1.1),tvd); // 多变膨胀段塞高
    var loss=0.0098*(rho-rhoG)*hE;
    if(loss>pkLoss)pkLoss=loss;
    var Pwh=Math.max(P0-0.0098*rho*(tvd-zb)-loss,0);
    h+="<tr><td>"+nf(zb,0)+"</td><td>"+nf(Pm,2)+"</td><td>"+nf(hE,1)+"</td><td>"+nf(hE/hseg,2)+"</td><td>"+nf(loss,2)+"</td><td>"+nf(Pwh,2)+"</td></tr>";
  }
  setH("fdtbl",h);
  setT("fdP0",nf(P0,2));
  setT("fdVs",nf(Vsol,2));
  setT("fdHg",nf(hg,1));
  setT("fdDp",nf(dpB,2));
  var txt="井底绝压 <b>"+nf(P0,2)+"</b> MPa，溶入油相 <b>"+nf(Vsol,1)+"</b> m³（k_sol="+nf(kSol,2)+"），自由气地面当量 <b>"+nf(Vfree,1)+"</b> m³——未膨胀段塞高 <b>"+nf(hg,1)+"</b> m，对应浆柱亏损 <b>"+nf(dpB,2)+"</b> MPa（扫描表列上返膨胀过程，回压需求随上返递减）。";
  if(kSol>=0.799)txt+=" <b>溶气比例触封顶 0.8：池涨监测显著失真，以出口密度与流量差为准。</b>";
  else if(Vsol/gain>0.5)txt+=" <b>溶气占比 &gt;50%：池涨监测失真，以出口密度与流量差为准。</b>";
  if(hg>0.1*tvd)txt+=" <b>段塞偏高（&gt;0.1·TVD）：优先体积法+轻浆顶替（跑 vi/wk 卡）。</b>";
  txt+=" 油基浆溶气缓冲造成池涨迟滞与上返末段突涌——保持节流回压，勿待池涨才动作。";
  box.innerHTML=txt;
  window._fdLast={P0:P0,kSol:kSol,Vsol:Vsol,Vfree:Vfree,hg:hg,dp:dpB,pkLoss:pkLoss,solPct:Vsol/gain};
  return window._fdLast;
}
function wsModel(){
  var rows=stnRows?stnRows():[];if(!rows||!rows.length)return null;
  var top=gv("wsTop"),bot=gv("wsBot"),tw=gv("wsTw"),k=gv("wsK")||0.8;
  if(!(bot>top)||!(tw>0))return null;
  var mid=(top+bot)/2;var r=null,bd=1e18;
  for(var i=0;i<rows.length;i++){var sh=rows[i].shoe||0;if(sh>=mid){var d=sh-mid;if(d<bd){bd=d;r=rows[i]}}}
  if(!r)r=rows[rows.length-1];
  var D=r.dia,t=r.wall||0,y=gradeYS(r.grade)||379;
  if(!(D>0&&t>0))return null;
  var E=205000,u=SIG_U[String(r.grade).toUpperCase()]||517;
  var lim=k*t;
  var dom=(tw<=lim)?0:(tw<=0.9*t?1:2);
  var Pb2=0.875*y*2*tw/D/1.125;
  var Pc2=collapseAPI(D,tw,y);
  var pt=r.pTest||gv("wsPT")||0;
  var pin=gv("wsPin")||0;
  var pext=gv("wsPext")||0;
  var rho=gv("spMud")||1.30,fg=gv("spFrac")||0;
  var shoe=r.shoe||0;
  var Pbfrac=0;
  if(fg>rho&&shoe>0)Pbfrac=(fg-rho)*0.0098*shoe;
  var lo=Math.max(Pb2/1.25,pin);
  var hi=0.9*Pb2;
  if(Pbfrac>0)hi=Math.min(hi,Pbfrac);
  var win=(hi-lo)>0.05;
  return {name:r.t||("Φ"+D),D:D,t:t,tw:tw,k:k,lim:lim,dom:dom,y:y,grade:r.grade,
    Pb2:Pb2,Pc2:Pc2,pt:pt,pin:pin,pext:pext,lo:lo,hi:hi,win:win,Pbfrac:Pbfrac,
    top:top,bot:bot,shoe:shoe,rho:rho};
}
function wsCalc(){
  var box=document.getElementById("wsout");if(!box)return;
  var m=wsModel();
  if(!m||!(stnRows&&stnRows().length)){setH("wsout","<div class='rbox mut'>先在强度页添加套管段，并填写磨损段顶/底深与磨损后壁厚</div>");setH("wstbl","");window._wsLast=null;return}
  var txt="";
  if(m.dom===0)txt+="<div class='rbox bad'>磨损后壁厚 "+nf(m.tw,1)+"mm ≤ 报废下限 "+nf(m.lim,1)+"mm（k="+nf(m.k,2)+"·t），剩余强度校核仅作停场决策——建议更换该段套管</div>";
  else if(m.dom===1)txt+="<div class='rbox warn'>壁厚 "+nf(m.tw,1)+"mm 处关注域（"+nf(m.lim,1)+"~"+nf(0.9*m.t,1)+"mm），试压与运行压力按本窗口收敛执行</div>";
  else txt+="<div class='rbox ok'>壁厚 "+nf(m.tw,1)+"mm 在正常域（&gt;"+nf(0.9*m.t,1)+"mm），常规复判即可</div>";
  if(m.pt>0&&!m.win)txt+="<div class='rbox bad'>磨损已危及试压完整：原试压 "+nf(m.pt,1)+" MPa 落在复判窗口外（窗口 "+nf(m.lo,1)+"~"+nf(m.hi,1)+" MPa）——降载复判或报废该段</div>";
  else if(m.pt>0&&m.pt>m.hi)txt+="<div class='rbox warn'>原试压 "+nf(m.pt,1)+" MPa 高于窗口上限 "+nf(m.hi,1)+" MPa（0.9Pb′或鞋处破裂限制）——试压有压漏/超破风险</div>";
  else if(m.pt>0&&m.pt<m.lo)txt+="<div class='rbox warn'>原试压 "+nf(m.pt,1)+" MPa 低于窗口下限 "+nf(m.lo,1)+" MPa——试压偏低检不出泄漏，建议提到 "+nf(Math.min((m.lo+m.hi)/2,m.hi),1)+" MPa</div>";
  else if(m.pt>0)txt+="<div class='rbox ok'>原试压 "+nf(m.pt,1)+" MPa 落在窗口 "+nf(m.lo,1)+"~"+nf(m.hi,1)+" MPa 内，可维持</div>";
  if(m.pin>0&&m.pin>m.Pb2)txt+="<div class='rbox bad'>预期内压 "+nf(m.pin,1)+" MPa 超剩余抗内压 "+nf(m.Pb2,1)+" MPa——该段禁按原工况运行</div>";
  if(m.pext>0&&m.pext>m.Pc2)txt+="<div class='rbox bad'>外挤压差 "+nf(m.pext,1)+" MPa 超剩余抗挤 "+nf(m.Pc2,2)+" MPa——薄壁立方项对磨损最敏感，防挤毁优先（抽空/下钻激动复核）</div>";
  if(m.win&&m.pt>0)txt+="<div class='rbox ok'>复判建议：可试 "+nf(Math.min((m.lo+m.hi)/2,m.hi),1)+" MPa（窗内 "+nf(m.lo,1)+"~"+nf(m.hi,1)+"）</div>";
  setH("wsout",txt);
  var rows="";
  rows+="<tr><td class='mut'>匹配套管段</td><td>"+esc(m.name)+"（Φ"+nf(m.D,1)+"/"+nf(m.t,2)+"mm "+esc(String(m.grade||""))+"，鞋深"+nf(m.shoe,0)+"m）</td></tr>";
  rows+="<tr><td class='mut'>磨损段 / 磨损比</td><td>"+nf(m.top,0)+"~"+nf(m.bot,0)+"m ｜ tw/t="+nf(m.tw/m.t*100,0)+"%（下限"+nf(m.k*100,0)+"%）</td></tr>";
  rows+="<tr><td class='mut'>剩余抗内压 Pb′</td><td>"+nf(m.Pb2,1)+" MPa（0.875σy·2tw/D÷1.125）</td></tr>";
  rows+="<tr><td class='mut'>剩余抗挤 Pc′</td><td>"+nf(m.Pc2,2)+" MPa（pcCollapse 口径换 tw）</td></tr>";
  rows+="<tr><td class='mut'>试压复判窗口</td><td>"+nf(m.lo,1)+" ~ "+nf(m.hi,1)+" MPa"+(m.Pbfrac>0?("（鞋处破裂限 "+nf(m.Pbfrac,1)+"）"):"")+(m.win?"":" ｜ <b>窗口为空</b>")+"</td></tr>";
  setH("wstbl",rows);
  window._wsLast={Pb2:m.Pb2,Pc2:m.Pc2,lo:m.lo,hi:m.hi,win:m.win,dom:m.dom,tw:m.tw,name:m.name};
}
function wsSave(){var q=window._wsLast||wsModel();if(!q){flash("wsflash","先补齐套管段与磨损参数");return}ledger("套管磨损复判",q.name+" tw"+nf(q.tw,1)+"mm Pb′"+nf(q.Pb2,1)+"/Pc′"+nf(q.Pc2,2)+"MPa 窗"+nf(q.lo,1)+"~"+nf(q.hi,1)+(q.win?"":"[窗空]"));flash("wsflash","已记入台账")}
function fdSave(){var q=window._fdLast||fdCalc();if(!q){flash("fdflash","先计算");return}
  ledger("油基浆气侵核算","溶气"+nf(q.Vsol,1)+"m³当量 自由气"+nf(q.Vfree,1)+"m³当量 段塞"+nf(q.hg,1)+"m 亏损"+nf(q.dp,2)+"MPa");
  flash("fdflash","已记台账");}

/* ============ v32 卡1：下钻速度-漏失当量反算（单根页） ============ */
function db2Calc(){
  var box=document.getElementById("db2Verd"); if(!box)return null;
  var dh=gv("db2Dh"),cl=gv("db2Cl"),rho=gv("db2Rho"),fg=gv("db2Fg"),col=gv("db2Col"),
      L=gv("db2L"),tvd=gv("db2Tvd"),yp=gv("db2Yp"),pv=gv("db2Pv");
  if(!(dh>cl&&rho>0&&fg>rho&&L>0&&tvd>0)){flash("db2flash","检查 Dh>OD/密度/漏失线须高于浆密/L/TVD");return null}
  var A=0.7854*(dh*dh-cl*cl)/1e6;
  function eqAt(v){
    var va=v/A;
    var G=0.048*rho*va*va+300*yp/L;
    var pS=G*L/1000+pv*va/250;
    return {va:va,eq:pS/(0.0098*tvd)};
  }
  var muPa=(pv>0?pv:30)*1e-3;
  var dHyd=Math.max(dh-cl,1)/1000;
  var vaLam=2100*muPa/(rho*1000*dHyd);
  var vLam=vaLam*A;
  var dmax=fg-rho;
  /* 细网格反解：0.02~1.20 m/s 步 0.01 找 eq<=dmax 的最大速度 */
  var vmax=0;
  for(var v=0.02;v<=1.2001;v+=0.01){ if(eqAt(v).eq<=dmax) vmax=Math.round(v*100)/100; }
  var h="<tr><th>下放速度 m/s</th><th>上返 m/s</th><th>激动当量增量</th><th>底压当量</th><th>漏失线</th><th>判定</th></tr>";
  for(var v2=0.05;v2<=0.6001;v2+=0.05){
    var d=eqAt(v2), bot=rho+d.eq, ok=bot<=fg;
    var lam=(vLam>0&&v2>vLam)||d.va>=1.5;
    h+="<tr"+(lam?" style='opacity:.6'":"")+"><td>"+nf(v2,2)+"</td><td>"+nf(d.va,2)+(lam?" <span class='warn'>超层流上限</span>":"")+"</td><td>"+nf(d.eq,3)+"</td><td>"+nf(bot,3)+"</td><td>"+nf(fg,2)+"</td><td>"+(ok?"OK":"超漏失")+"</td></tr>";
  }
  setH("db2tbl","<table class='tbl'>"+h+"</table>");
  setT("db2Vmax",vmax>0?nf(vmax,2):"0.02 m/s 即超窗（Δρmax 仅 "+nf(dmax,3)+"）");
  setT("db2Dmax",nf(dmax,3));
  setT("db2Vlam",(vLam>0?nf(vLam,2):"—")+" m/s");
  var txt="允许激动当量 <b>"+nf(dmax,3)+"</b> g/cm³（漏失线 "+nf(fg,2)+"−浆密 "+nf(rho,2)+"），反解最大下放速度 <b>"+nf(vmax,2)+" m/s</b>。";
  if(vmax>0&&vLam>0&&vmax>vLam)txt+="注意：反解速度已超环空层流上限（"+nf(vLam,2)+" m/s），灰显段当量式偏保守，现场仍按层流带控制并实测坐岗液面。";
  if(vmax<=0)txt+="<span class='warn'>静置当量已贴近漏失线——先降密度/降 YP 或下套管封隔，勿硬下。</span>";
  else if(vmax<0.10)txt+="<span class='warn'>窗口极窄（&lt;0.10 m/s≈6 m/min），分段控制下放并全程坐岗观察井口返出。</span>";
  else txt+="按扫描表与反解值双控执行；上提侧（抽汲+坍塌线）核对 sw 卡。";
  if(rho-0.7*(eqAt(Math.max(vmax,0.05)).eq)>col)txt+="提示：按抽汲 0.7 折减后低当量接近坍塌线 "+nf(col,2)+"，起下速配平。";
  box.innerHTML=txt;
  window._db2Last={A:A,vmax:vmax,dmax:dmax,vLam:vLam,eqAt:null};
  return window._db2Last;
}
function epGeom(z,shoe,bitD,cas,od,dh){
  var D1=(z<=shoe)?cas:dh,D2=od;
  return Math.max(0.7854*(D1*D1-D2*D2)/1e6,1e-6);
}
function epCalc(){
  var box=document.getElementById("epout");if(!box)return;
  var top=gv("epTop"),bot=gv("epBot"),Q=gv("epQ"),rho=gv("epRho");
  var pv=gv("epPv")||18,dh=gv("epDh"),od=gv("epOd"),shoe=gv("epShoe")||3000;
  var cas=gv("epCas")||244.5,fg=gv("epFg")||1.70,col=gv("epCol")||0;
  if(!(bot>top)||!(Q>0)||!(rho>0)||!(dh>od)){setH("epout","<div class='rbox mut'>填写扫描顶/底深（底&gt;顶）、排量、密度，且裸眼直径&gt;钻杆外径</div>");setH("eptbl","");window._epLast=null;return}
  var N=10,dz=(bot-top)/N,line=fg-0.02;
  var rows="",acc=0,worstQ=1e9,worstZ=0,over=0;
  var hdr="<tr><th>段中点 m</th><th>几何</th><th>环空 m²</th><th>va m/s</th><th>梯度 MPa/km</th><th>ECD</th><th>承压线</th><th>段允许Q上限</th><th>判</th></tr>";
  for(var i=0;i<N;i++){
    var z=top+dz*(i+0.5);
    var area=epGeom(z,shoe,cas,od,dh);
    var va=Q/1000/area;
    var g=0.048*rho*va*va;
    var accPrev=acc;
    acc+=g*dz/1000;
    var ecd=rho+acc/(0.0098*z);
    var okE=ecd<=line;
    if(!okE)over++;
    // 反解本段允许 va：前段压耗按当前剖面冻结，本段梯度满足 ecd(z)≤line（vaAllow<va 时冻结口径保守成立）
    var gAllow=Math.max((line-rho)*0.0098*z-accPrev,0)*1000/dz;
    var vaAllow=va*Math.sqrt(Math.max(gAllow,1e-9)/Math.max(g,1e-9));
    if(vaAllow>va)vaAllow=va;
    var qAllow=vaAllow*area*1000;
    if(qAllow<worstQ){worstQ=qAllow;worstZ=z}
    var cls=okE?"":" style='color:#8a8a8a'";
    rows+="<tr"+cls+"><td>"+nf(z,0)+"</td><td>"+(z<=shoe?"套管":"裸眼")+"</td><td>"+nf(area,4)+"</td><td>"+nf(va,2)+"</td><td>"+nf(g*1000,1)+"</td><td>"+nf(ecd,3)+"</td><td>"+nf(line,2)+"</td><td>"+nf(qAllow,1)+"</td><td>"+(okE?"OK":"越线")+"</td></tr>";
  }
  var ecdEnd=rho+acc/(0.0098*bot);
  var txt="";
  if(over>0)txt+="<div class='rbox warn'>当前 "+nf(Q,0)+" L/s 下有 "+over+"/"+N+" 段 ECD 越承压线（井底 ECD "+nf(ecdEnd,3)+"）——排量窗上限受承压控制</div>";
  else txt+="<div class='rbox ok'>当前 "+nf(Q,0)+" L/s 全剖面 ECD ≤ 承压线（井底 ECD "+nf(ecdEnd,3)+"，最小余量段 @"+nf(worstZ,0)+"m）</div>";
  var Qmax=Math.min(worstQ,999);
  if(Qmax<Q)txt+="<div class='rbox bad'>瓶颈段 @"+nf(worstZ,0)+"m 只容 "+nf(Qmax,1)+" L/s——先降排量或提破裂当量（加重前先核坍塌线）再谈携带</div>";
  if(col>rho)txt+="<div class='rbox warn'>泥浆密度低于坍塌当量 "+nf(col,2)+"，ECD 抬升是补偿项——排量窗下限不宜再压</div>";
  if(Qmax>=Q&&col<=rho)txt+="<div class='rbox ok'>排量合格窗约 "+nf(Q*0.6,0)+"~"+nf(Qmax,0)+" L/s（上限瓶颈 @"+nf(worstZ,0)+"m）；提排量每 +5 L/s 请回看本表越线段数</div>";
  setH("epout",txt);
  setH("eptbl",hdr+rows);
  window._epLast={Q:Q,ecdEnd:ecdEnd,Qmax:Qmax,worstZ:worstZ,over:over};
}
function epSave(){var q=window._epLast||epCalc();if(!q){flash("epflash","先完成扫描");return}ledger("ECD承压剖面","Q"+nf(q.Q,0)+"L/s ECD底"+nf(q.ecdEnd,3)+" 窗上限"+nf(q.Qmax,0)+"L/s @"+nf(q.worstZ,0)+"m 越线"+q.over);flash("epflash","已记入台账")}
function db2Save(){var q=window._db2Last||db2Calc();if(!q){flash("db2flash","先计算");return}
  ledger("下钻速度反算","Δρmax "+nf(q.dmax,3)+" 最大下放 "+nf(q.vmax,2)+" m/s 层流限 "+nf(q.vLam,2)+" m/s");
  flash("db2flash","已记台账");}

/* ============ v32 卡2：卡点深度-最小解卡力决策（卡钻页） ============ */
function ukCalc(){
  var box=document.getElementById("ukVerd"); if(!box)return null;
  var e1=document.getElementById("ukStuck");
  if(typeof lastSt!=="undefined"&&lastSt&&isFinite(lastSt.L)&&e1&&document.activeElement!==e1)e1.value=nf(lastSt.L,0);
  var stuck=gv("ukStuck"),emb=gv("ukEmb"),inc=gv("ukInc"),od=gv("ukOd"),
      dp=gv("ukDp"),mu=gv("ukMu"),ky=gv("ukKy"),pull=gv("ukPull");
  var rho=(typeof gv==="function")?(gv("stRho")||gv("cpMud")||1.20):1.20;
  var lw=gv0("ukLw")?Number(gv0("ukLw")):NaN;
  var fromTbl=false;
  if(!(lw>0)&&typeof ppRows==="function"){
    var r=ppRows();
    if(r.length){var tot=0,wt=0;r.forEach(function(x){tot+=(x.ln||0);wt+=(x.lw||0)*(x.ln||0)});if(tot>0){lw=wt/tot;fromTbl=true}}
  }
  if(!(lw>0))lw=50.5;
  if(!(stuck>0&&emb>0&&od>0&&pull>0)){flash("ukflash","检查卡点/浸没段长/OD/提拉能力");return null}
  if(!(mu>0))mu=0.30;
  if(!(ky>0))ky=0.90;
  var BF=1-rho/7.85;
  var ww=lw*Math.max(stuck-emb,0)*BF/1000;      /* 卡点以上浮重 t（浸没段不在悬重内） */
  var mc=3;
  var Fd=Math.max(dp,0)*od*emb*mc/2000;          /* 压差力 t（so 卡同式） */
  var Fr=mu*ww*Math.sin(inc*Math.PI/180);        /* 摩擦拖拽 t */
  var extra=Math.max(Fd,Fr);
  var Fmin=ww+extra;
  var Fy=ky*pull;
  setT("ukWw",nf(ww,1)); setT("ukExtra",nf(extra,1)); setT("ukFmin",nf(Fmin,1));
  var verdict,cls;
  if(Fmin<=Fy){verdict="提拉可行：Fmin "+nf(Fmin,1)+" t ≤ "+nf(ky,2)+"×提拉能力 "+nf(Fy,0)+" t（卡点以上浮重 "+nf(ww,1)+" t+附加 "+nf(extra,1)+" t）。逐吨加载上提试验，同步观察井口返出。";cls="ok";}
  else if(Fmin<=pull){verdict="谨慎上限带：Fmin "+nf(Fmin,1)+" t 超 "+nf(ky,2)+"×屈服但 ≤ 提拉能力 "+nf(pull,0)+" t——先泡油/段塞浸泡降 ΔP（ΔP 每降 1 MPa 约省 "+nf(od*emb*mc/2000,1)+" t），再试提；禁止一次到位硬提。";cls="warn";}
  else{verdict="硬提有拉断风险：Fmin "+nf(Fmin,1)+" t 超提拉能力 "+nf(pull,0)+" t。解卡路径改道——浸泡降 ΔP+震击器（能量核算看 jt 卡）+倒扣拔活；本状态直接提拉断口多在卡点附近。";cls="warn";}
  if(Fd>=Fr&&Fd>0&&dp>0)verdict+=" 附加力由压差主导（Fd "+nf(Fd,1)+"≥摩擦 "+nf(Fr,1)+" t），指向滤饼压差卡——浸泡有效性好（对照 so 卡浸泡时长）。";
  else if(Fr>Fd)verdict+=" 附加力由摩擦主导（μ·Ww·sinθ "+nf(Fr,1)+" t），压差成分小——浸泡收益有限，以活动钻具+解卡液润滑为主。";
  /* 卡点敏感度 ±100 m */
  var h="<tr><th>卡点假设 m</th><th>浮重 t</th><th>最小解卡力 t</th><th>对提拉能力余量 t</th><th>判定</th></tr>";
  [stuck-100,stuck,stuck+100].forEach(function(s){
    if(s<=emb){return}
    var w2=lw*(s-emb)*BF/1000,f2=w2+extra,rem=pull-f2;
    h+="<tr><td>"+nf(s,0)+(s===stuck?"（本值）":"")+"</td><td>"+nf(w2,1)+"</td><td>"+nf(f2,1)+"</td><td>"+nf(rem,1)+"</td><td>"+(f2<=pull?(f2<=Fy?"可行":"上限带"):"超能力")+"</td></tr>";
  });
  setH("uktbl","<table class='tbl'>"+h+"</table>");
  box.innerHTML="<div class='"+cls+"'>"+verdict+"</div><div class='mut'>浮重取数："+(fromTbl?"按单根表加权均浮重 "+nf(lw,1)+" kg/m 推算":"手填/缺省 "+nf(lw,1)+" kg/m")+"，浆密 "+nf(rho,2)+"，BF=1−ρm/7.85。压差力含泥饼系数 mc="+mc+"（厚软饼改 4~5 后重算）。</div>";
  window._ukLast={ww:ww,Fd:Fd,Fr:Fr,extra:extra,Fmin:Fmin,Fy:Fy,pull:pull,lw:lw};
  return window._ukLast;
}
function ukSave(){var q=window._ukLast||ukCalc();if(!q){flash("ukflash","先计算");return}
  ledger("最小解卡力","浮重"+nf(q.ww,1)+"t 附加"+nf(q.extra,1)+"t（Fd "+nf(q.Fd,1)+"/摩擦 "+nf(q.Fr,1)+"）Fmin "+nf(q.Fmin,1)+"t / 能力 "+nf(q.pull,0)+"t");
  flash("ukflash","已记台账");}

/* ============ v32 卡3：环空掉块携带筛查（水力页） ============ */
function hsCalc(){
  var box=document.getElementById("hsVerd"); if(!box)return null;
  var dh=gv("hsDh"),od=gv("hsOd"),Q=gv("hsQ"),rho=gv("hsRho"),rhos=gv("hsRhos"),
      pv=gv("hsPv"),inc=gv("hsInc"),dsT=gv("hsDs")||10;
  if(!(dh>od&&Q>0&&rho>0&&rhos>rho)){flash("hsflash","检查井眼>钻具/排量/密度差");return null}
  var ann=0.7854*(dh*dh-od*od)/1e6;
  var va=Q/1000/ann;
  var dHyd=(dh-od)/1000;
  var mu=(pv>0?pv:30)*1e-3;
  var Re=rho*1000*va*dHyd/mu;
  var f=16/Math.max(Re,1);
  var froot=Math.sqrt(Math.max(f,1e-4));
  var corr=(1+0.5*Math.sin(inc*Math.PI/180));
  function vtOf(ds){ /* cln 卡跃移临界式（ds mm） */
    var vBase=Math.sqrt(2*9.81*(ds/1000)*(rhos-rho)/rho);
    var lgArg=Math.max(10*(ds/1000)/dHyd*Math.sqrt(rhos/rho)/froot,1.0001);
    return vBase/Math.max(0.32+0.22*Math.log10(lgArg),0.2)*corr;
  }
  var vtT=vtOf(dsT);
  /* 可携上限粒径：3~30 mm 扫描 + 0.5 mm 细化 */
  var dmax=0;
  for(var dd=3;dd<=30.01;dd+=0.5){ if(va>=1.2*vtOf(dd)) dmax=Math.round(dd*10)/10; }
  /* 满足 1.2 倍裕度所需排量（对目标粒径） */
  var q12=1.2*vtT*ann*1000;
  var h="<tr><th>粒径 mm</th><th>临界返速 vt m/s</th><th>1.2vt 所需排量 L/s</th><th>当前 va m/s</th><th>判定</th></tr>";
  for(var d2=3;d2<=30.01;d2+=3){
    var vt=vtOf(d2),need=1.2*vt*ann*1000,ok=va>=1.2*vt;
    h+="<tr"+(ok?"":" style='opacity:.6'")+"><td>"+nf(d2,0)+"</td><td>"+nf(vt,2)+"</td><td>"+nf(need,0)+"</td><td>"+nf(va,2)+"</td><td>"+(ok?"可携":"落床")+"</td></tr>";
  }
  setH("hstbl","<table class='tbl'>"+h+"</table>");
  setT("hsVa",nf(va,2)); setT("hsVt",nf(vtT,2)); setT("hsDmax",dmax>0?nf(dmax,1):"<3"); setT("hsQ12",nf(q12,0));
  var txt="目标粒径 "+nf(dsT,0)+" mm 临界返速 <b>"+nf(vtT,2)+"</b> m/s（1.2 倍判据需 "+nf(1.2*vtT,2)+"），当前返速 <b>"+nf(va,2)+"</b> m/s；可携上限粒径≈<b>"+(dmax>0?nf(dmax,1):"＜3")+"</b> mm。";
  if(va>=1.2*vtT)txt+="<span class='ok'>目标粒径可携（va/"+nf(vtT,2)+"="+nf(va/Math.max(vtT,1e-9),2)+" 倍）。返出块体若仍大于 "+nf(dmax,1)+" mm，指向井壁剥落扩径，提排量无效。</span>";
  else if(va>vtT)txt+="<span class='warn'>临界带：va 在 1.0~1.2 倍 vt 之间，掉块间歇返出、床体仍在缓慢增长——提排量至 ≥"+nf(q12,0)+" L/s 或降低掉块源（密度/抑制）。</span>";
  else txt+="<span class='warn'>目标粒径全部落床！所需排量 "+nf(q12,0)+" L/s（当前 "+nf(Q,0)+"）。排量受泵限/压耗约束提不上去时，改划眼+短起物理清除。</span>";
  box.innerHTML=txt;
  window._hsLast={va:va,vt:vtT,dmax:dmax,q12:q12,ann:ann};
  if(va<=vtT)flash("hsflash","返速低于目标粒径跃移临界——掉块落床积累");
  return window._hsLast;
}
function hsSave(){var q=window._hsLast||hsCalc();if(!q){flash("hsflash","先计算");return}
  ledger("掉块携带筛查","返速"+nf(q.va,2)+"m/s 可携上限 "+nf(q.dmax,1)+"mm 1.2倍排量 "+nf(q.q12,0)+"L/s");
  flash("hsflash","已记台账");}

/* ============ v32 卡4：关井复温井口压力对照（井控页） ============ */
function wt2Calc(){
  var box=document.getElementById("wt2Verd"); if(!box)return null;
  var rho=gv("wt2Rho"),tvd=gv("wt2Tvd"),sicp=gv("wt2Sicp"),gain=gv("wt2Gain"),
      ann=gv("wt2Ann"),tf=gv("wt2Tf"),tt=gv("wt2Tt"),cap=gv("wt2Cap");
  var t0=gv0("wt2T0")?Number(gv0("wt2T0")):tt;
  if(!(tvd>0&&rho>0&&ann>0&&gain>0&&tt>=t0)){flash("wt2flash","检查密度/垂深/环空容积/溢流量，复温目标不得低于当前井口温度");return null}
  var Pb=0.0098*rho*tvd+sicp;                    /* 关井平衡底压（恒定口径，同 wk 卡） */
  var hg=gain/(ann/tvd);                         /* 气柱高 m（环空均布折算，同 wk 卡 h0） */
  var stat=Pb-0.0098*rho*(tvd-hg);               /* 当前温度下井口表压（应≈SICP） */
  function pat(t){return stat*(273.15+t)/(273.15+t0);}
  var Pt=pat(tt);                                /* 满复温套压 */
  var rise=Pt-sicp;
  setT("wt2Pb",nf(Pb,2)); setT("wt2Hg",nf(hg,0)); setT("wt2Pt",nf(Pt,2));
  var marks=[t0,(t0+tt)/2,(t0+2*tt)/3*0+ (t0*2+tt)/3,tt];
  marks=[t0,t0+(tt-t0)/3,t0+2*(tt-t0)/3,tt];
  var h="<tr><th>气柱温度 °C</th><th>温度比 (T+273)/(T₀+273)</th><th>井口表压 MPa</th><th>较 SICP 升幅 MPa</th><th>套压上限</th><th>判定</th></tr>";
  marks.forEach(function(t){
    var p=pat(t),dv=p-sicp,ok=p<=cap;
    h+="<tr"+(ok?"":" style='opacity:.6'")+"><td>"+nf(t,1)+"</td><td>"+nf((273.15+t)/(273.15+t0),3)+"</td><td>"+nf(p,2)+"</td><td>"+nf(dv,2)+"</td><td>"+nf(cap,1)+"</td><td>"+(ok?"OK":"超上限")+"</td></tr>";
  });
  setH("wt2tbl","<table class='tbl'>"+h+"</table>");
  var txt="平衡底压 <b>"+nf(Pb,2)+"</b> MPa，气柱高 ≈<b>"+nf(hg,0)+"</b> m；当前 "+nf(t0,0)+"°C→满复温 "+nf(tt,0)+"°C 井口套压 "+nf(stat,2)+"→<b>"+nf(Pt,2)+"</b> MPa（较关井初值 SICP 升 "+nf(rise,2)+"）。";
  if(tt<=t0+1e-9)txt+="<span class='ok'>满复温套压未超当前 SICP——关井求压时气柱基本已达温，无复温升压风险。</span>";
  else if(Pt>cap)txt+="<span class='warn'>满复温套压 "+nf(Pt,2)+" 超套压上限 "+nf(cap,1)+"——关井初期即应计划间歇泄压（按节流阀开度阶梯 tl 卡执行，每次泄压后复压观察），勿等升到位。</span>";
  else if(rise>0.3)txt+="<span class='warn'>复温升幅 "+nf(rise,2)+" MPa（&gt;0.3）——列入复温监控：每 30 min 记录套压/立压，趋势持续上抬即按 wk 台阶表安排泄压排气。</span>";
  else txt+="升幅 "+nf(rise,2)+" MPa 温和，常规坐岗频次监控即可。";
  txt+="本卡只算复温升压（定容等容口径，偏保守），气柱滑脱升移降压看 wk 卡，二者叠加为套压全貌。";
  box.innerHTML=txt;
  window._wt2Last={Pb:Pb,hg:hg,Pt:Pt,rise:rise,stat:stat,t0:t0,tt:tt};
  if(Pt>cap)flash("wt2flash","满复温套压超上限，计划间歇泄压");
  return window._wt2Last;
}
function wt2Save(){var q=window._wt2Last||wt2Calc();if(!q){flash("wt2flash","先计算");return}
  ledger("关井复温对照","Pb "+nf(q.Pb,2)+"MPa 气柱"+nf(q.hg,0)+"m 满复温套压"+nf(q.Pt,2)+"MPa（升 "+nf(q.rise,2)+"）");
  flash("wt2flash","已记台账");}
function tk2Calc(){
  var box=document.getElementById("tk2out"); if(!box)return null;
  var Q0=gv("tk2Q0"),P0=gv("tk2P0"),Q1=gv("tk2Q1"),P1=gv("tk2P1");
  var tol=gv("tk2Tol")||10,tub=gv("tk2Tub"),ann=gv("tk2Ann"),qK=gv("tk2QK")||Q1;
  var rho=gv("tk2Rho"),sidp=gv("tk2Sidp"),rk=gv("tk2Rk");
  var meth=document.getElementById("tk2Method").value,st=gv("tk2Step")||5;
  // 借 kl 卡结果：值恰为默认时自动覆盖（同 wk 卡口径）
  var lk=window.lastKl,auto="";
  if(lk&&sidp===3.0&&rk===1.38){sidp=lk.sidp;rk=lk.rk;auto='（已带入 kl 卡：SIDP '+nf(lk.sidp,1)+" MPa、压井密度 "+nf(lk.rk,2)+' g/cm³）';}
  var out="";
  if(!(Q0>0&&Q1>Q0&&P0>=0&&P1>=0)){setH("tk2out",'<div class="warn">需 0＜Q0＜Q1 且立压非负。</div>');return;}
  var F0=P0*Math.pow(Q1/Q0,2);
  var dev=(P1-F0)/Math.max(F0,1e-9)*100;
  var ok=Math.abs(dev)<=tol;
  if(ok){out+='<div class="rbox ok">实测大排量立压 '+nf(P1,2)+' MPa 对平方律插值 '+nf(F0,2)+' MPa 偏差 '+nf(dev,1)+'%（容差 '+nf(tol,0)+'%）——管柱畅通，模板可用。'+auto+'</div>';
  }else if(P1<F0){out+='<div class="rbox warn">实测 '+nf(P1,2)+' 低于平方律插值 '+nf(F0,2)+' MPa（偏差 '+nf(dev,1)+'%）——压耗亏缺，先查钻具刺漏（lf/bc 卡），刺漏未排除前本模板立压整体偏高属虚高。</div>';
  }else{out+='<div class="rbox warn">实测 '+nf(P1,2)+' 高于平方律插值 '+nf(F0,2)+' MPa（偏差 +'+nf(dev,1)+'%）——查节流管汇阻力、闸门未全开或地面管汇结垢，模板需按实测 P1 校正后使用。</div>';
  }
  var circ=P1-P0;
  var ICP=sidp+circ, fK=Math.pow(qK/Q1,2);
  var FCP=circ*fK*Math.max(rk,1e-6)/Math.max(rho,1e-6);  // FCP=循环压耗(折算至压井排量)×ρk/ρm
  var seq=[];
  if(meth==="eng"){
    var i;
    for(i=0;i<=tub+1e-9;i+=st)seq.push([i,"管内段",ICP+(FCP-ICP)*(tub>1e-9?i/tub:1)]);
    var last=seq[seq.length-1][2];
    var rem=Math.max(ann,0);
    for(var j=st;j<=rem+1e-9;j+=st)seq.push([tub+j,"环空段",last*(1-j/Math.max(rem,1e-9))]);
    seq.push([tub+Math.max(ann,0),"停泵",0]);
  }else{
    var i,tot1=Math.max(tub+Math.max(ann,0),1e-9);
    for(i=0;i<=tub+1e-9;i+=st)seq.push([i,"第1趟排原浆",ICP]);
    var lastV=seq.length?seq[seq.length-1][0]:0;
    var rem=Math.max(ann,0);
    for(var j=st;j<=rem+1e-9;j+=st)seq.push([lastV+j,"第1趟返气",ICP*(1-j/Math.max(rem,1e-9))]);
    var endV=seq.length?seq[seq.length-1][0]:0;
    var FCP2=circ*fK;
    for(var k=0;k<=tub+1e-9;k+=st)seq.push([endV+k,"第2趟泵重浆",FCP2]);
    var endV2=seq.length?seq[seq.length-1][0]:0;
    for(var m=st;m<=rem+1e-9;m+=st)seq.push([endV2+m,"第2趟顶重浆",FCP2*(1-m/Math.max(rem,1e-9))]);
    seq.push([endV2+Math.max(rem,0),"停泵",0]);
  }
  var tbl='<table class="tbl"><tr><th>累计泵入 m³</th><th>阶段</th><th>应有立压 MPa</th></tr>';
  for(var r=0;r<seq.length;r++){
    tbl+='<tr'+(seq[r][1]==="停泵"?' style="background:#12233b"':'')+'><td>'+nf(seq[r][0],0)+'</td><td>'+seq[r][1]+'</td><td>'+nf(seq[r][2],2)+'</td></tr>';
  }
  tbl+='</table>';
  tbl+='<p class="note">方法'+(meth==="eng"?'工程师法（单趟）':'司钻法（两趟）')+'；ICP=SIDP+循环压耗 '+nf(ICP,2)+' MPa，FCP=SIDP×rk/ρm+压耗折算 '+nf(FCP,2)+' MPa；压井中实测立压偏离模板 ±0.5 MPa 即回查排量与节流开度（tl 卡）。正式施工跟踪以 wk 卡逐步表为准。</p>';
  setH("tk2out",out+tbl);
  window._tk2Last={F0:F0,dev:dev,ok:ok,ICP:ICP,FCP:FCP,sidp:sidp,rk:rk,meth:meth};
  return window._tk2Last;
}
function tk2Save(){var q=window._tk2Last||tk2Calc();if(!q)return;ledger("tk2","压井模板 "+(q.meth==="eng"?"工程师法":"司钻法")+" ICP "+nf(q.ICP,2)+"→FCP "+nf(q.FCP,2)+"MPa 试验偏差"+nf(q.dev,1)+"%");}



/* ============ v33 卡1：解卡方案经济决策（卡钻页） ============ */
function dcCalc(){
  var box=document.getElementById("dcVerd"); if(!box)return null;
  var cost=gv("dcCost"),oFee=gv("dcOilFee"),oP=gv("dcOilP")/100,
      jP=gv("dcJtP")/100,jFee=gv("dcJtFee"),sFee=gv("dcSidFee"),
      sLoss=gv("dcSidLoss"),mt=gv("dcMt");
  var uk=window._ukLast||null, so=window._soLast||null, jt=window._jtLast||null;
  var stuck=gv("dcStuck");
  if(!(cost>0&&oP>0&&jP>0&&sFee>0&&mt>0)){flash("dcflash","检查日费/成功率/费用/米钻时");return null}
  /* 泡油时长与成功判据（借 uk/so 卡） */
  var oilH=so?so.tot:6;
  var oilOk=uk?(uk.Fmin<=uk.Fy):true;
  /* 震击可用判据（借 jt 卡）；震击超屈服强制 10% */
  var jtH=1.5;
  var jtAvail=jt?(jt.avail>=jt.need):true;
  if(uk&&jt&&jt.need>uk.Fy){jP=0.10;}
  if(jt&&!jtAvail)jP=Math.min(jP,0.15);
  /* 侧钻：倒扣打捞 3d + 损失进尺重钻 + 2d 衔接 */
  var sidH=3+sLoss*mt/1440+2;
  var sidFee=sFee+sLoss*mt/1440*cost+2*cost;
  /* 链式期望费用倒推：泡油→震击→侧钻 */
  var eSid=sidFee, hSid=sidH;
  var eJt=jFee+(1-jP)*eSid, hJt=jtH+(1-jP)*hSid;
  var eOil=oFee+(1-oP)*eJt, hOil=oilH+(1-oP)*hJt;
  var rows=[["泡油解卡",oFee,oilH,oP,eOil,hOil],
            ["震击解卡",jFee,jtH,jP,eJt,hJt],
            ["倒扣侧钻",sidFee,sidH,1,eSid,hSid]];
  var best=rows[0][4],bi=0;
  for(var i=1;i<3;i++) if(rows[i][4]<best){best=rows[i][4];bi=i}
  var h="<tr><th>方案</th><th>直接费 万元</th><th>时长 d</th><th>成功率 %</th><th>期望费用 万元</th><th>期望停钻 d</th><th>期望总损失 万元</th><th>判读</th></tr>";
  for(var i2=0;i2<3;i2++){
    var r=rows[i2], tot=r[4]+r[5]*cost;
    var note=[];
    if(i2===0&&uk&&!oilOk)note.push("Fmin "+nf(uk.Fmin,0)+"t＞提拉能力 "+nf(uk.Fy,0)+"t，泡油后硬提有断钻风险，成功率按浸泡降差后重估");
    if(i2===1&&uk&&jt&&jt.need>uk.Fy)note.push("需要拉力 "+nf(jt.need,0)+"t 超钻柱屈服 "+nf(uk.Fy,0)+"t，成功率强制 10%");
    if(i2===1&&jt&&!jtAvail&&jt.need<=uk.Fy)note.push("可用震击力 "+nf(jt.avail,0)+"t＜需要 "+nf(jt.need,0)+"t，按 15% 计");
    if(i2===bi)note.push("期望费用最低");
    h+="<tr"+(i2===bi?" style='background:rgba(74,163,255,.12)'":"")+"><td>"+r[0]+"</td><td>"+nf(r[1],1)+"</td><td>"+nf(r[2],1)+"</td><td>"+nf(r[3]*100,0)+"</td><td><b>"+nf(r[4],1)+"</b></td><td>"+nf(r[5],1)+"</td><td>"+nf(tot,1)+"</td><td>"+(note.join("；")||"—")+"</td></tr>";
  }
  setH("dctbl","<table class='tbl'>"+h+"</table>");
  var names=["泡油","震击","倒扣侧钻"];
  var txt="首选 <b>"+names[bi]+"</b>（期望费用 "+nf(best,1)+" 万元，期望停钻 "+nf(rows[bi][5],1)+" d，含日费期望总损失 "+nf(best+rows[bi][5]*cost,1)+" 万元）。";
  if(!so)txt+="泡油时长未借到 so 卡结果，按 6 h 缺省——建议先跑泡油解卡时间卡。";
  if(!jt)txt+="震击负荷未借到 jt 卡结果，可用判据按缺省通过——建议先跑震击器校核卡。";
  if(!uk)txt+="卡点解卡力未借到 uk 卡结果，成功率修正未生效。";
  box.innerHTML=txt;
  window._dcLast={bi:bi,best:best,h:rows[bi][5],oilH:oilH,eJt:eJt,eOil:eOil,sidFee:sidFee,sidH:sidH};
  return window._dcLast;
}
function dcSave(){var q=window._dcLast||dcCalc();if(!q){flash("dcflash","先计算");return}
  var nm=["泡油","震击","倒扣侧钻"];
  ledger("解卡方案决策","首选"+nm[q.bi]+" 期望费用"+nf(q.best,1)+"万元 期望停钻"+nf(q.h,1)+"d");
  flash("dcflash","已记台账");}

/* ============ v33 卡2：气举排量上限窗（水力页） ============ */
function ajCalc(){
  var box=document.getElementById("ajVerd"); if(!box)return null;
  var va=gv("ajVa"),rho=gv("ajRho"),Lh=gv("ajLh"),fg=gv("ajFg"),col=gv("ajCol"),
      k=gv("ajK"),ann=gv("ajAnn"),pp=gv("ajPp");
  if(!(Lh>0&&rho>0&&k>0&&ann>0&&fg>col)){flash("ajflash","检查水平段长/密度/系数/环空容积，漏失当量须大于坍塌当量");return null}
  var loNeed=Math.max(col,pp+0.05);
  function ecd(v){return rho-k*v/0.0098;}   /* 液面当量：ρ−k·v/0.0098，与 Lh 无关的线性式 */
  function dpAt(v){return k*Lh*v;}           /* 水平段环空摩阻压降 MPa */
  var hiEq=fg-0.03;
  var over=rho-loNeed;                       /* 当前浆柱对下限的富余 */
  var vMax=over*0.0098/k;                    /* 排气至液面当量=loNeed 的返速上限 */
  var lossSide=false;
  if(rho>hiEq){                              /* 浆密已超漏失线：漏失侧封顶 */
    var vLoss=(rho-hiEq)*0.0098/k; lossSide=true;
    if(vLoss<vMax)vMax=vLoss;
  }
  if(vMax<0)vMax=0;
  var ecdT=ecd(va), okEcd=(ecdT>=loNeed-1e-9&&ecdT<=hiEq+1e-9);
  var h="<tr><th>返速 m/s</th><th>排量 L/s</th><th>液面当量 g/cm³</th><th>ΔP MPa</th><th>判定</th></tr>";
  for(var vi=3;vi<=30;vi++){
    var v=vi*0.1, q=v*ann, e=ecd(v), dp=dpAt(v);
    var bad=(e<loNeed-1e-9)||(e>hiEq+1e-9);
    h+="<tr"+(bad?" style='opacity:.6'":"")+"><td>"+nf(v,1)+"</td><td>"+nf(q,0)+"</td><td>"+nf(e,3)+"</td><td>"+nf(dp,2)+"</td><td>"+(e>hiEq+1e-9?"超漏失":(e<loNeed-1e-9?"失稳/侵入":"可行"))+"</td></tr>";
  }
  setH("ajtbl","<table class='tbl'>"+h+"</table>");
  var txt="气举排量上限窗：返速 <b>0 ~ "+nf(vMax,2)+"</b> m/s（排量 0 ~ "+nf(Math.min(vMax*ann,3*ann),0)+" L/s），对应液面当量 "+nf(ecd(vMax),3)+" ~ "+nf(rho,3)+" g/cm³。当前返速 "+nf(va,2)+" m/s 液面当量 <b>"+nf(ecdT,3)+"</b> g/cm³。";
  if(lossSide){
    txt+="浆密度 "+nf(rho,2)+" 高于漏失当量−0.03（"+nf(hiEq,2)+"），窗上限由漏失侧封顶。<br>";
  }
  if(vMax<=0.05){
    txt+="<span class='warn'>无有效排气窗：浆密度对下限（max(坍塌,pp+0.05)）几无富余，一排气即触失稳/侵入；而 ρ≤漏失−0.03 时漏失侧不构成封顶——矛盾指向浆密度与漏失线贴死。优先降 k（泡沫/雾化降摩阻、降环空粗糙度）或接受微欠平衡把 pp+0.05 判据放宽并与地质确认，或分段气举。</span>";
  }else if(ecdT<loNeed-1e-9){
    txt+="<span class='warn'>气举过度——液面当量低于 max(坍塌, pp+0.05)="+nf(loNeed,2)+"，井壁失稳/地层流体侵入风险。返速降至 ≤"+nf(vMax,2)+" m/s（Q≤"+nf(vMax*ann,0)+" L/s）或加重。</span>";
  }else if(ecdT>hiEq+1e-9){
    txt+="<span class='warn'>液面当量仍高于漏失当量−0.03——当前浆柱即有漏失风险，排气反而有利：提返速至窗内把液面当量降到 "+nf(hiEq,2)+" 以下（Q≥"+nf(Math.max(0,(rho-hiEq)*0.0098/k)*ann,0)+" L/s）。</span>";
  }else{
    txt+="<span class='ok'>在窗内（距失稳下限 "+nf(ecdT-loNeed,3)+"，距漏失线 "+nf(hiEq-ecdT,3)+" g/cm³）。维持排气制度，液面当量随漏失敏感参数变化随时复核。</span>";
  }
  box.innerHTML=txt;
  window._ajLast={vMax:vMax,ecd:ecdT,loNeed:loNeed,hiEq:hiEq,lossSide:lossSide,ok:okEcd,ann:ann};
  if(!okEcd)flash("ajflash","当前返速超出当量窗");
  return window._ajLast;
}
function ajSave(){var q=window._ajLast||ajCalc();if(!q){flash("ajflash","先计算");return}
  ledger("气举当量窗","上限"+nf(q.vMax,2)+"m/s 当前当量"+nf(q.ecd,3)+(q.ok?"":"（超窗）"));
  flash("ajflash","已记台账");}

/* ============ v33 卡3：双塞碰压-塞间界面判读（固井页） ============ */
function dsCalc(){
  var box=document.getElementById("dsVerd"); if(!box)return null;
  var Q=gv("dsQ"),V=gv("dsV"),line=gv("dsLine"),back=gv("dsBack"),tol=gv("dsTol"),
      annK=gv("dsAnnK"),tvd=gv("dsTvd"),rho=gv("dsRho"),loss=gv("dsLoss"),
      t50=gv("dsT50"),need=gv("dsNeed"),valve=gv("dsValve");
  if(!(Q>0&&V>0&&annK>0&&tvd>0&&rho>0&&valve>0)){flash("dsflash","检查排量/浆量/环空容积/井深/密度/阀限值");return null}
  var tSeat=20;                                   /* 下塞坐岗程序缺省 20 min */
  var tBump=tSeat+(V+line)*1000/Q/60;             /* min */
  var tFill=tBump+annK/60*0;                      /* 环空返满：以碰压为准（环空已返满口径） */
  /* 环空返满相对碰压提前量：浆尾到塞时环空已在返浆，tFill 记返满累计浆量时点 */
  tFill=tSeat+V*1000/Q/60;
  var tolV=V*tol/100;
  var mix=Math.max(back,tolV);
  var mixLen=mix/annK*1000;
  var colH=V/annK*1000;
  var mixPct=colH>0?mixLen/colH*100:0;
  var shape=(back<=tolV)?"界面基本清晰":(back<=2*tolV?"界面混浆可接受":"前置返吐严重");
  var P0=0.0098*rho*tvd, defTot=P0*loss/100;
  var tot=t50*2.4;
  var marks=[0,0.5,1,1.5,2,2.5,3,4,5,6,8,10,12,16,24];
  var h="<tr><th>龄期 h</th><th>液柱亏缺 MPa</th><th>回压需求 MPa</th><th>阀利用 %</th><th>判定</th></tr>";
  var pk=0,pkT=0,over=0;
  for(var mi=0;mi<marks.length;mi++){
    var t=marks[mi];
    var def=defTot*(1-Math.pow(2,-Math.min(t,tot)/t50));
    var req=need+def;
    if(req>pk){pk=req;pkT=t}
    var util=req/valve*100, bad=req>valve;
    if(bad)over++;
    h+="<tr"+(bad?" style='background:rgba(255,111,111,.14)'":"")+"><td>"+nf(t,1)+"</td><td>"+nf(def,2)+"</td><td>"+nf(req,2)+"</td><td>"+nf(util,0)+"</td><td>"+(bad?"超阀":"限内")+"</td></tr>";
  }
  var head="<tr><th>节点</th><th>时点 min</th><th>说明</th></tr>"
    +"<tr><td>下塞到位</td><td>"+nf(tSeat,0)+"</td><td>双塞投放程序完成</td></tr>"
    +"<tr><td>碰压</td><td>"+nf(tBump,0)+"</td><td>管线泵完（含管线容积 "+nf(line,1)+" m³）</td></tr>"
    +"<tr><td>塞间混浆</td><td>"+nf(tFill,0)+"</td><td>第二塞到位界面折算段长 "+nf(mixLen,0)+" m（占浆柱 "+nf(mixPct,0)+"%）</td></tr>";
  setH("dstbl","<table class='tbl'>"+head+"</table><table class='tbl' style='margin-top:6px'>"+h+"</table>");
  var txt="碰压 <b>"+nf(tBump,0)+"</b> min（排 "+nf(Q,1)+" L/s，浆 "+nf(V,1)+" m³）；界面判读：<b>"+shape+"</b>（返吐 "+nf(back,1)+" m³ / 容差体积 "+nf(tolV,1)+" m³）。失重回压峰值 <b>"+nf(pk,2)+"</b> MPa @"+nf(pkT,1)+" h"+(over>0?"，<span class='warn'>超阀 "+over+" 个时点——建议加缓凝降失水、加密密度或分级箍分段，避免憋坏回压阀</span>":"，全程阀限内");
  if(back>2*tolV)txt+="；返吐超 2 倍容差：建议二次顶替或改单塞程序";
  box.innerHTML=txt;
  window._dsLast={tBump:tBump,mix:mix,mixLen:mixLen,mixPct:mixPct,shape:shape,pk:pk,pkT:pkT,over:over};
  if(over>0)flash("dsflash","失重回压超阀 "+over+" 个时点");
  return window._dsLast;
}
function dsSave(){var q=window._dsLast||dsCalc();if(!q){flash("dsflash","先计算");return}
  ledger("双塞界面判读","碰压"+nf(q.tBump,0)+"min 混浆"+nf(q.mix,1)+"m³（"+q.shape+"）回压峰"+nf(q.pk,2)+"MPa");
  flash("dsflash","已记台账");}

/* ============ v33 卡4：多井参数基准偏离看板（数据页） ============ */
function bmCalc(){
  var box=document.getElementById("bmVerd"); if(!box)return null;
  var bMt=gv("bmMt"),bWob=gv("bmWob"),bRpm=gv("bmRpm"),bFlow=gv("bmFlow"),th=gv("bmTh");
  if(!(th>0))th=15;
  var rd=(W()&&W().rd)||[];
  if(!rd.length){box.innerHTML="rd 表为空——先到时效页录入逐班钻进参数后再生成看板。";setH("bmtbl","");window._bmLast=null;return null}
  var h="<tr><th>#</th><th>井深 m</th><th>米钻时 %</th><th>钻压 %</th><th>转速 %</th><th>排量 %</th><th>判定</th></tr>";
  var bad=0,wSum=0,wLen=0,wSumB=0;
  var dev=function(x,b){return (b>0&&isFinite(x))?((x-b)/b*100):NaN};
  for(var i=0;i<rd.length;i++){
    var r=rd[i];
    var dMt=dev(Number(r.rop),bMt),dW=dev(Number(r.wob),bWob),
        dR=dev(Number(r.rpm),bRpm),dF=dev(Number(r.flow),bFlow);
    /* 方向：钻时正偏离=慢（坏）；参数负偏离=执行不足（坏） */
    var flags=0;
    if(isFinite(dMt)&&dMt>th)flags++;
    if(isFinite(dW)&&dW<-th)flags++;
    if(isFinite(dR)&&dR<-th)flags++;
    if(isFinite(dF)&&dF<-th)flags++;
    if(flags>0)bad++;
    var len=0;
    if(i>0){var seg=Number(r.seg),dep=Number(r.dep);if(isFinite(seg)&&isFinite(dep)){len=seg-dep;if(len<0)len=0}}
    else{var seg0=Number(r.seg);len=isFinite(seg0)?seg0:0}
    if(isFinite(dMt)&&len>0){wSum+=Number(r.rop)*len;wLen+=len;wSumB+=bMt*len}
    h+="<tr"+(flags>0?" style='background:rgba(255,111,111,.10)'":"")+"><td>"+(i+1)+"</td><td>"+nf(r.seg,0)+"</td>"
      +"<td>"+(isFinite(dMt)?nf(dMt,1):"—")+"</td><td>"+(isFinite(dW)?nf(dW,1):"—")+"</td>"
      +"<td>"+(isFinite(dR)?nf(dR,1):"—")+"</td><td>"+(isFinite(dF)?nf(dF,1):"—")+"</td>"
      +"<td>"+(flags>0?"异常 "+flags+" 项":"正常")+"</td></tr>";
  }
  var wdev=wLen>0?((wSum/wLen-bMt)/(wSumB/wLen)*100):NaN;
  var okPct=rd.length>0?(rd.length-bad)/rd.length*100:0;
  h+="<tr style='font-weight:700'><td colspan='2'>汇总</td><td colspan='4'>异常班 "+bad+"/"+rd.length+"　执行符合率 "+nf(okPct,0)+"%　钻时加权均值偏离 "+(isFinite(wdev)?nf(wdev,1):"—")+"%</td><td>"+(bad/rd.length>0.3?"管控偏离":"可接受")+"</td></tr>";
  setH("bmtbl","<table class='tbl'>"+h+"</table>");
  var txt="基准：米钻时 "+nf(bMt,1)+" min/m、钻压 "+nf(bWob,0)+" kN、转速 "+nf(bRpm,0)+" rpm、排量 "+nf(bFlow,0)+" L/s（阈值 ±"+nf(th,0)+"%）。异常班 <b>"+bad+"/"+rd.length+"</b>，符合率 <b>"+nf(okPct,0)+"%</b>。";
  if(bad/rd.length>0.3)txt+="<span class='warn'>超三成班参数偏离——按异常项归类：钻时独高（参数正常）指向岩性/钻头磨损（查 bl/er 卡）；参数执行不足指向操作与指令落实（班指令交底）。</span>";
  else txt+="<span class='ok'>参数执行整体在基准带内。慢性趋势仍需 dr 漂移卡兜底，本卡判逐班对基准的静态偏离。</span>";
  box.innerHTML=txt;
  window._bmLast={bad:bad,n:rd.length,ok:okPct,wdev:wdev};
  if(rd.length&&bad/rd.length>0.3)flash("bmflash","异常班占比超 30%");
  return window._bmLast;
}
function bmSave(){var q=window._bmLast||bmCalc();if(!q){flash("bmflash","rd 表无数据");return}
  ledger("基准偏离看板","异常班"+q.bad+"/"+q.n+" 符合率"+nf(q.ok,0)+"% 钻时加权偏离"+nf(q.wdev,1)+"%");
  flash("bmflash","已记台账");}

function ensureV33(w){return w} /* 历史版本锚点：v33 曾计划字段迁移后回滚，保留空实现占位；勿删。 */


function ensureV34(w){if(!w.al)w.al=[];return w}


bindLive(["shLen","shRho2","shRho1","shQ","shPv","shDh","shDod","shEcc"],function(){if(typeof shCalc==="function")shCalc()});
bindLive(["cpMud","cpWob","cpInc","cpKs"],function(){if(typeof cpCalc==="function")cpCalc()});
bindLive(["epTop","epBot","epQ","epRho","epPv","epDh","epOd","epShoe","epCas","epFg","epCol"],function(){if(typeof epCalc==="function")epCalc()});
bindLive(["wsTop","wsBot","wsTw","wsK","wsPT","wsPin","wsPext"],function(){if(typeof wsCalc==="function")wsCalc()});
bindLive(["cg2Inc","cg2Od","cg2W","cg2Mud","cg2Mu","cg2Dls","cg2Wt","cg2H"],function(){if(typeof cg2Calc==="function")cg2Calc()});
(function(){var e=document.getElementById("cg2Kt");if(e)e.addEventListener("change",function(){cg2Calc()})})();
bindLive(["fdGain","fdTvd","fdRho","fdAnn","fdSg","fdPb","fdTf"],function(){if(typeof fdCalc==="function")fdCalc()});
bindLive(["db2Dh","db2Cl","db2Rho","db2Fg","db2Col","db2L","db2Tvd","db2Yp","db2Pv"],function(){if(typeof db2Calc==="function")db2Calc()});
bindLive(["ukStuck","ukEmb","ukInc","ukOd","ukLw","ukDp","ukMu","ukKy","ukPull"],function(){if(typeof ukCalc==="function")ukCalc()});
bindLive(["hsDh","hsOd","hsQ","hsRho","hsRhos","hsPv","hsInc","hsDs"],function(){if(typeof hsCalc==="function")hsCalc()});
bindLive(["wt2Rho","wt2Tvd","wt2Sicp","wt2Gain","wt2Ann","wt2Tf","wt2Tt","wt2Cap","wt2T0"],function(){if(typeof wt2Calc==="function")wt2Calc()});
  bindLive(["tk2Q0","tk2P0","tk2Q1","tk2P1","tk2Tol","tk2Tub","tk2Ann","tk2QK","tk2Rho","tk2Sidp","tk2Rk","tk2Step"],function(){if(typeof tk2Calc==="function")tk2Calc()});
bindLive(["dcCost","dcOilFee","dcOilP","dcJtP","dcJtFee","dcSidFee","dcSidLoss","dcMt"],function(){if(typeof dcCalc==="function")dcCalc()});
function rp2Calc(){
  var f=document.getElementById("rp2flash"); if(!f)return;
  var Q=gv("rp2Q"),rho=gv("rp2Rho"),pv=gv("rp2Pv"),rs=gv("rp2Rs"),ds=gv("rp2Ds"),
      fg=gv("rp2Fg"),top=gv("rp2Top"),bot=gv("rp2Bot"),shoe=gv("rp2Shoe"),bit=gv("rp2Bit"),
      dcas=gv("rp2Cas"),dod=gv("rp2Dod");
  if(!(bot>top)||!(dod>0)){f.textContent="检查深度与直径输入";return;}
  if(!(pv>0))pv=30; if(!(dcas>dod)){f.textContent="套管内径需大于钻柱外径";return;}
  var mu=pv*1e-3, g=9.81, N=10, step=(bot-top)/N;
  /* 剖面几何三态；裸眼段：井眼直径按 钻头直径口径（bit 输入即钻头直径 mm） */
  var annAt=function(zMid){
    if(zMid<=shoe) return {a:0.7854*(dcas*dcas-dod*dod)/1e6, tag:"套管段"};
    if(zMid<=bit+1e-9) return {a:0.7854*(bit*bit-dod*dod)/1e6, tag:"裸眼段"};
    return {a:0.7854*(dcas*dcas-dod*dod)/1e6, tag:"井底以下"};
  };
  function vtOf(va,ann,zMid){
    var dHyd=(Math.abs((zMid<=shoe?dcas:(zMid<=bit?bit:dcas))-dod))/1000;
    if(!(dHyd>0)||!(va>0))return 1e9;
    var Re=rho*1000*va*dHyd/mu; if(!(Re>0))return 1e9;
    var fr=16/Math.max(Re,1);
    var vB=Math.sqrt(Math.max(2*g*(ds/1000)*(rs-rho)/rho,1e-9));
    var lg=Math.log(Math.max(10*(ds/1000)/dHyd*Math.sqrt(rs/rho)/Math.sqrt(fr),1e-9))/Math.LN10;
    return vB/(0.32+0.22*lg);
  }
  var rows=[], worst=1e9, worstZ=0, narrowA=1e9, q12=0, ecdBad=0;
  for(var i=0;i<N;i++){
    var z0=top+step*i, z1=z0+step, zM=(z0+z1)/2;
    var geo=annAt(zM); var ann=Math.max(geo.a,1e-6);
    if(ann<narrowA){narrowA=ann;}
    var va=Q/1000/ann;
    var vt=vtOf(va,ann,zM);
    var need=1.2*vt;
    var ratio=vt>1e8?0:va/vt;
    var Lh=Math.max(zM,1);
    var pAnn=(0.048*rho*va*va)*Lh/1000 + pv*va/250;
    var ecd=rho+pAnn/(0.0098*Math.max(zM,1));
    var okCarry=ratio>=1.2, okEcd=ecd<=fg-0.05+1e-9;
    if(!okEcd)ecdBad++;
    if(ratio<worst){worst=ratio;worstZ=zM;}
    var qNeed=need*ann*1000;
    if(qNeed>q12)q12=qNeed;
    var cls=(!okCarry||!okEcd)?' style="background:#241a1a;color:#ffb4a9"':'';
    rows.push('<tr'+cls+'><td>'+z0.toFixed(0)+'–'+z1.toFixed(0)+'</td><td>'+geo.tag+'</td><td>'+ann.toFixed(4)+'</td><td>'+va.toFixed(2)+'</td><td>'+(vt>1e8?'—':vt.toFixed(2))+'</td><td>'+(ratio>0?ratio.toFixed(2):'—')+'</td><td>'+ecd.toFixed(3)+'</td><td>'+(okCarry?(okEcd?'OK':'超漏失'):'携带不足')+'</td></tr>');
  }
  var head='<tr><th>井深段 m</th><th>段型</th><th>环空面积 m²</th><th>返速 m/s</th><th>临界 vt</th><th>va/vt</th><th>ECD</th><th>判读</th></tr>';
  document.getElementById("rp2tbl").innerHTML=head+rows.join("");
  var txt="";
  if(worst<1.2){
    txt='<div style="background:#152030;border-left:3px solid #ff9f43;padding:6px 8px;margin:4px 0">剖面最弱段 '+worstZ.toFixed(0)+'m 处 va/vt='+worst.toFixed(2)+'（判据 1.2）。排量目标 Q12≈'+q12.toFixed(1)+' L/s（按最窄段反算）。'+(ecdBad>0?' 但当前剖面已有 '+ecdBad+' 段 ECD 贴近漏失线——提排量前先核承压。':'')+'</div>';
    f.textContent="存在携带不足段";
  } else if(ecdBad>0){
    txt='<div style="background:#152030;border-left:3px solid #ff9f43;padding:6px 8px;margin:4px 0">携带全合格，但 '+ecdBad+' 段 ECD 超漏失线−0.05：携带与承压打架——降密度、堵漏提承压或分段灌浆后再提排量。</div>';
    f.textContent="ECD 越界";
  } else {
    txt='<div style="background:#12251a;border-left:3px solid #2ecc71;padding:6px 8px;margin:4px 0">剖面 '+N+' 段全部满足 va≥1.2vt 且 ECD 在漏失线内；最窄段 '+worstZ.toFixed(0)+'m（面积 '+narrowA.toFixed(4)+' m²，最窄段即排量瓶颈），排量窗合格。</div>';
    f.textContent="";
  }
  document.getElementById("rp2Verd").innerHTML=txt+'<span class="note">最弱 va/vt='+worst.toFixed(2)+' · 最窄环空 '+narrowA.toFixed(4)+' m² · Q12 目标 '+q12.toFixed(1)+' L/s</span>';
  window._rp2Last={Q:Q,rho:rho,worst:worst,worstZ:worstZ,q12:q12,narrow:narrowA,ecdBad:ecdBad};
}
function rsCalc(){var t0=gv("rsT0"),tg=gv("rsTg"),T=gv("rsTemp"),V=gv("rsVol"),tc=gv("rsCem");var d=gv("rsRet");if(!(t0>0&&tg>0&&V>0&&tc>0)){setH("rsOut",'<div class="rbox warn">原稠化/目标稠化/浆量/水泥量须为正数。</div>');return}if(!(T>=25))T=25;var alphas={"0.2":1.2,"0.3":1.6,"0.5":2.2,"0.8":3.0};var nm={"0.2":"糖基轻缓","0.3":"木质素磺酸盐","0.5":"羟基羧酸中效","0.8":"柠檬酸类强缓"};var al=alphas[String(d)]||1.6;var fT=Math.pow(2,(T-25)/10);var R=1+al*d;var tp=R*fT*t0;var dNeed=(tg/(t0*fT)-1)/al*100;var add=tc*d/100;var kgm=add*1000/V;var txt;if(dNeed>1.2){txt='反解达标掺量 '+nf(dNeed,2)+'% 超单一缓凝剂上界 1.2%——复配（木质素+羧酸类）或改浆型（降滤失体系换耐高温型），单剂硬提易过缓或闪凝。'}else if(dNeed<0.05){txt='目标低于高温自然稠化水平，达标掺量为负——无需缓凝，必要时用促凝。'}else{txt='反解达标掺量 '+nf(dNeed,2)+'%（在 0.05~1.2% 可调域内）。当前档 '+nm[String(d)]+' '+nf(d,1)+'%：'}var cls;var verdict;if(tp>=tg&&tp<=tg*1.5){cls="ok";verdict='预测稠化 '+nf(tp,0)+' min 落在目标 '+nf(tg,0)+'~'+nf(tg*1.5,0)+' min 带内，档合适。'}else if(tp>tg*1.5){cls="warn";verdict='预测稠化 '+nf(tp,0)+' min 超目标 1.5 倍（'+nf(tg*1.5,0)+' min）——降一档掺量防过缓影响早强。'}else{cls="warn";verdict='预测稠化 '+nf(tp,0)+' min 不足目标 '+nf(tg,0)+' min——提档或复配。'}var hh='<div class="rbox '+cls+'">'+txt+' 高温倍率 f=2^((T−25)/10)='+nf(fT,2)+'，预测稠化 '+nf(tp,0)+' min。'+verdict+' 本档加量 '+nf(add,2)+' t（'+nf(kgm,1)+' kg/m³）。'+txt.replace(/^反解[^—]*——/,"")+'</div>';setH("rsOut",hh);window._rsLast={tp:tp,dNeed:dNeed,add:add,kgm:kgm,fT:fT,d:d}}
function rsSave(){if(!window._rsLast){flash("rsflash","先算一次再存");return}ledger("缓凝调校","档"+nf(_rsLast.d,1)+"% 预稠"+nf(_rsLast.tp,0)+"min 加量"+nf(_rsLast.add,2)+"t",[_rsLast.d,_rsLast.tp,_rsLast.add]);flash("rsflash","已记台账")}
function brParse(s){var out=[];var parts=String(s||"").split(";");for(var i=0;i<parts.length;i++){var kv=parts[i].split(":");var d=parseFloat(kv[0]),v=parseFloat(kv[1]);if(isFinite(d)&&isFinite(v)&&d>0&&v>0)out.push({d:d,v:v});}out.sort(function(a,b){return a.d-b.d});return out}
function brCalc(){var ap=gv("brAp"),fill=gv("brFill"),ov=gv("brOver");var g=brParse(document.getElementById("brGrad").value);if(!(ap>0)||g.length<3){setH("brOut",'<div class="rbox warn">缝宽须为正，级配至少 3 档（格式 粒径mm:体积%…）。</div>');return}var tot=0;for(var i=0;i<g.length;i++)tot+=g[i].v;var over=0,D50=-1,cum=0,dmax=g[g.length-1].d;var rows="";for(i=0;i<g.length;i++){cum+=g[i].v/tot*100;if(D50<0&&cum>=50)D50=g[i].d;if(g[i].d>ov)over+=g[i].v/tot*100;var Fi=Math.sqrt(g[i].d/dmax)*100;var dev=Math.abs(cum-Fi);rows+='<tr'+(dev>30?' style="opacity:.55"':'')+'><td>'+nf(g[i].d,2)+'</td><td>'+nf(g[i].v/tot*100,1)+'</td><td>'+nf(cum,1)+'</td><td>'+nf(Fi,1)+'</td><td>'+nf(dev,1)+'</td></tr>'}var Ssum=0;cum=0;for(i=0;i<g.length;i++){cum+=g[i].v/tot*100;Ssum+=Math.abs(cum-Math.sqrt(g[i].d/dmax)*100)}var S=Ssum/g.length;var tgt=ap/3;var ddev=(D50-tgt)/tgt*100;var midV=0;var ridge;cum=0;for(i=0;i<g.length;i++){cum+=g[i].v/tot*100;if(Math.abs(cum-50)<8)midV+=g[i].v/tot*100}ridge=midV*(1-over/100);var cls,Sv;if(S<=25){cls="ok";Sv="级配偏差 S="+nf(S,1)+"，接近理想 √d 堆积，桥堵层致密。"}else if(S<=40){cls="warn";Sv="级配偏差 S="+nf(S,1)+" 偏大——"+(ddev>0?"整体偏粗，补细一档":"整体偏细，补粗一档")+"调。"}else{cls="warn";Sv="级配偏差 S="+nf(S,1)+" 属不良级配（单一粒径主导，桥堵层多孔易冲散），按 √d 曲线重配。"}var dv;if(D50<0)dv="";else if(Math.abs(ddev)>50)dv="D50="+nf(D50,2)+" mm 对照缝宽/3="+nf(tgt,2)+" mm 偏差 "+nf(ddev,0)+"%——"+(ddev>0?"桥核粒径过大，架桥后封不住细缝；增补 ":"桥核粒径过小，进缝即穿；增补 ")+nf(tgt*1.5,1)+"~"+nf(ap,1)+" mm 档。";else dv="D50="+nf(D50,2)+" mm 落缝宽/3="+nf(tgt,2)+" mm ±50% 域内。";var ovTxt=over>10?"超径（>"+nf(ov,1)+" mm）占 "+nf(over,1)+"%——oversize 架桥不落位，筛除或降一档上限。":"超径占 "+nf(over,1)+"%，可控。";var rgTxt=ridge<20?"桥堵强度粗估 "+nf(ridge,0)+"% 偏弱——补 1/3~2/3 缝宽档纤维/片状材料。":"桥堵强度粗估 "+nf(ridge,0)+"%。";var hh='<div class="rbox '+cls+'">'+Sv+' '+dv+' '+ovTxt+' '+rgTxt+' 目标填充率 '+nf(fill,0)+'% 需按泵注段长校核浓度（浓度≈填充率×缝容积/泵注段浆量）。</div><table class="tbl"><tr><th>粒径 mm</th><th>本级 %</th><th>累积通过 %</th><th>理想 √d %</th><th>偏差</th></tr>'+rows+"</table>";setH("brOut",hh);window._brLast={S:S,D50:D50,over:over,ridge:ridge,ap:ap}}
function brSave(){if(!window._brLast){flash("brflash","先算一次再存");return}ledger("bridging级配","S"+nf(_brLast.S,1)+" D50 "+nf(_brLast.D50,2)+"mm 超径"+nf(_brLast.over,0)+"%",[_brLast.S,_brLast.D50,_brLast.over]);flash("brflash","已记台账")}
function cxlCalc(){var L=gv("cxlLen"),D=gv("cxlDbit"),v=gv("cxlRop"),rpm=gv("cxlRpm"),T=gv("cxlTor"),n=gv("cxlRuns"),ab=gv("cxlAbras"),ie=gv("cxlIe");if(!(L>0&&v>0&&rpm>0)){setH("cxlOut",'<div class="rbox warn">进尺/机速/转速须为正数。</div>');return}if(!(ie>0))ie=100;if(!(n>=0))n=0;if(!(ab>0))ab=1;var rev=L/(Math.PI*D/1000);var u=L/(n+1);var vs=v/60;var kv=5e-5*Math.pow(ab,0.7)*Math.pow(vs,0.5);var th=kv*Math.pow(rpm/100,1.3)*(ie/100);var w=u/th;if(!(w>0)){setH("cxlOut",'<div class="rbox warn">磨损速率算得为零，请核冲蚀系数与岩磨系数。</div>');return}var capB=450,capN=900;var txt,cap;if(T<capB){cap=capB;txt='扭矩 '+nf(T,0)+' kN·m＜450，按常规取心钻头口径寿命上限 450 m。'}else if(T<capN){cap=capN;txt='扭矩 '+nf(T,0)+' kN·m≥450（大扭矩取心），寿命上限放宽到 900 m。'}else{cap=capN;txt='扭矩 '+nf(T,0)+' kN·m≥900，超常规取心口径——先核钻具与动力能力再谈进尺规划。'}var plan=Math.min(w*1,cap);var kk=plan/L;var remPct=Math.max(1-w,0)*100;var cls=remPct<30?"warn":"ok";var hh='<div class="rbox '+cls+'">本筒实测：转数 '+nf(rev,0)+' 转，单转进尺 '+nf(u*1000,2)+' mm/转，磨耗指数 W=单转进尺/磨损速率系数＝'+nf(w,1)+'（W<1 即本筒已耗满寿命）。按 PDC 取心磨耗口径，本筒消耗寿命 '+nf(Math.min(w,1)*100,0)+'%，剩余约 '+nf(Math.max(1-w,0)*100,0)+'%（Ie 岩性磨蚀修正已计入）。'+txt+' 下筒规划进尺 '+nf(plan,0)+' m（本筒 '+nf(kk,2)+' 倍）——规划超出本筒实磨倍数＞1.5 时，须先降转速、控蹇压再谈延寿。</div>';setH("cxlOut",hh);window._cxlLast={rev:rev,u:u,w:w,remPct:Math.max(1-w,0)*100,plan:plan,k:kk,cap:cap}}
function cxlSave(){if(!window._cxlLast){flash("cxlflash","先算一次再存");return}ledger("取心冲蚀","磨耗W"+nf(_cxlLast.w,2)+" 剩"+nf(_cxlLast.remPct,0)+"% 划"+nf(_cxlLast.plan,0)+"m",[_cxlLast.w,_cxlLast.remPct,_cxlLast.plan]);flash("cxlflash","已记台账")}
function lhCalc(){var od=gv("lhOd"),cas=gv("lhCas"),t=gv("lhT"),sy=gv("lhSy"),hg=gv("lhHang"),lin=gv("lhLin"),rho=gv("lhMud"),wob=gv("lhWob"),rpm=gv("lhRpm"),setp=gv("lhSet");if(!(od>cas&&cas>0&&t>0&&sy>0)){setH("lhOut",'<div class="rbox warn">套管外径须大于尾管外径，壁厚/钢级须为正。</div>');return}if(!(rho>0))rho=1.20;var tt=t*(1-hg/100);if(tt<=0){setH("lhOut",'<div class="rbox warn">刻损后壁算得≤0——刻槽过深，悬挂器坐封区与损伤区重叠，需评估补强或换位坐封。</div>');return}var idd=cas-2*tt;var PbT=0.875*sy*2*tt/cas/1.125;var PbC=0.875*sy*2*t/cas/1.125;var TnT=Math.PI/4*(cas*cas-idd*idd)*sy/1000;var TnC=Math.PI/4*(cas*cas-(cas-2*t)*(cas-2*t))*sy/1000;var Fh=setp/1000*Math.PI/4*(cas*cas-od*od)*-1;Fh=Math.abs(Fh);var BF=1-rho/7.85;var Wlin=lin*BF/1000;var need=Wlin+wob*9.81/1000*0.2;if(Fh<need){var gap=need-Fh;var add=Math.ceil(gap/Math.max(Fh,1e-9));var hh2='<div class="rbox warn">坐封推靠力 '+nf(Fh,1)+' t＜需承载 '+nf(need,1)+' t（尾管水中悬重 '+nf(Wlin,1)+' t＋钻压份额）。单点坐封不足——按当前坐封压力约需 '+add+' 组推靠或提高坐封压力至 '+nf(setp*need/Math.max(Fh,1e-9),1)+' MPa（须校坐封套管承压 '+nf(PbC,1)+' MPa）。</div>';setH("lhOut",hh2);window._lhLast={Fh:Fh,need:need,fr:Fh/Math.max(need,1e-9),tr:TnT/Math.max(TnC,1)*100,PbT:PbT};return}var tr=TnT/Math.max(TnC,1e-9)*100;var fr=Fh/Math.max(need,1e-9);var v7=rpm/60*Math.PI*cas/2000;var mgt=0.0035*Math.sqrt(rho)*Math.pow(v7,1.5);var mgTxt=mgt>0.05?'坐封密封面冲蚀速率粗估 '+nf(mgt,3)+' mm/千h——偏大，坐封后长循环冲蚀密封筒风险，完井管柱带封隔器复核。':'坐封密封面冲蚀速率粗估 '+nf(mgt,3)+' mm/千h，低。';var cls=fr<1.3?"warn":"ok";var hh='<div class="rbox '+cls+'">承载：刻损区抗内压 '+nf(PbT,1)+' MPa（原 '+nf(PbC,1)+'）、剩余环截抗拉 '+nf(TnT,0)+' t（原 '+nf(TnC,0)+'，保留 '+nf(tr,0)+'%）。坐封比 '+nf(fr,2)+'（坐封推靠力/需承载，<1.3 偏紧，建议坐封后补验或加压）。'+mgTxt+' 坐封压力 '+nf(setp,1)+' MPa 作用在套管'+nf(od,1)+'／尾管'+nf(cas,1)+' 环空面积上，推靠力 '+nf(Fh,1)+' t。</div>';setH("lhOut",hh);window._lhLast={Fh:Fh,need:need,fr:fr,tr:tr,PbT:PbT,mgt:mgt}}
function lhSave(){if(!window._lhLast){flash("lhflash","先算一次再存");return}ledger("悬挂器校核","坐封"+nf(_lhLast.Fh,1)+"t/需"+nf(_lhLast.need,1)+"t 坐封比"+nf(_lhLast.fr,2),[_lhLast.Fh,_lhLast.need,_lhLast.fr]);flash("lhflash","已记台账")}
function rp2Save(){
  if(!window._rp2Last){var f=document.getElementById("rp2flash");if(f)f.textContent="先算再记";return;}
  var v=window._rp2Last;
  ledger("rp2", "返速剖面 Q"+v.Q+"：最弱 va/vt "+v.worst.toFixed(2)+" @"+v.worstZ.toFixed(0)+"m，Q12 "+v.q12.toFixed(1)+" L/s"+(v.ecdBad>0?("，"+v.ecdBad+" 段超漏失"):""));
  var f=document.getElementById("rp2flash"); if(f)f.textContent="已记台账";
}
bindLive(["ajVa","ajRho","ajLh","ajFg","ajCol","ajK","ajAnn","ajPp"],function(){if(typeof ajCalc==="function")ajCalc()});
function tiCalc(){
  var f=document.getElementById("tiflash"); if(!f)return;
  var tvd=gv("tiTvd"),rho=gv("tiRho"),loss=gv("tiLoss"),t50=gv("tiT50"),t75=gv("tiT75"),
      b=gv("tiB"),gain=gv("tiGain"),sg=gv("tiSg"),ann=gv("tiAnn"),cap=gv("tiCap"),
      valve=gv("tiValve"),fg=gv("tiFg");
  if(!(tvd>0)||!(rho>0)||!(t50>0)){f.textContent="检查井深/浆密度/半衰期输入";return;}
  if(!(t75>0))t75=8; if(!(b>0))b=2.2; if(!(ann>0))ann=55; if(!(cap>0))cap=10;
  if(!(valve>0))valve=14; if(!(fg>0))fg=1.7; if(!(loss>=0))loss=0; if(!(gain>=0))gain=0; if(!(sg>0))sg=0.65;
  var P0=0.0098*rho*tvd, hg=(gain>0)?gain/(ann/1000):0;
  var P0a=P0+0.101, rhoG=0.0012*sg*P0a;
  var marks=[0,0.5,1,1.5,2,3,4,6,8,10,12,16,20,24];
  var rows=[], pk=0, pkT=0, zero=-1, utilMax=0;
  for(var i=0;i<marks.length;i++){
    var t=marks[i];
    var def=P0*(loss/100)*(1-Math.pow(2,-Math.min(t,t50*6)/Math.max(t50,0.1)));
    var MU=Math.pow(Math.max(t,0)/t75,b); if(t<=0)MU=0;
    var bear=Math.min(MU,1)*P0*0.35;
    var hyd=0.0098*rho*Math.max(tvd-hg,0);
    var hE=0,lossG=0;
    if(hg>0&&hg<tvd){
      var zb=Math.max(tvd-hg,0), Pbot=0.0098*rho*zb+0.101+P0*0;
      var Pm=(0.0098*rho*(zb+tvd)/2)+0.101; if(Pm<0.2)Pm=0.2;
      hE=hg*Math.pow(Math.max(Pbot,0.2)/Pm,1/1.1)*Math.min(MU+0.15,1);
      lossG=Math.max(0.0098*(rho-rhoG)*hE,0);
    }
    var lossT=Math.max(def-bear,0)+lossG;
    var req=Math.max(P0-hyd-lossT,0);
    var k14=req/Math.max(cap,0.1);
    var util=req/Math.max(valve,0.1); if(util>utilMax)utilMax=util;
    if(req>pk){pk=req;pkT=t;}
    if(zero<0&&t>0&&req<=0.01)zero=t;
    var cls=(req>valve)?' style="background:#241a1a;color:#ffb4a9"':(util>0.7?' style="background:#241f14;color:#ffd9a0"':'');
    rows.push('<tr'+cls+'><td>'+t.toFixed(1)+'</td><td>'+def.toFixed(2)+'</td><td>'+bear.toFixed(2)+'</td><td>'+lossT.toFixed(2)+'</td><td>'+req.toFixed(2)+'</td><td>'+(util*100).toFixed(0)+'%</td><td>'+k14.toFixed(2)+'</td><td>'+(req>valve?'超阀':(util>0.7?'关注':'OK'))+'</td></tr>');
  }
  var head='<tr><th>龄期 h</th><th>失重亏缺 MPa</th><th>结构回载 MPa</th><th>总亏损 MPa</th><th>回压需求 MPa</th><th>阀利用</th><th>承压占用</th><th>判读</th></tr>';
  document.getElementById("titbl").innerHTML=head+rows.join("");
  var ls2=window._ls2Last;
  var txt="";
  if(pk>valve){
    txt='<div style="background:#241a1a;border-left:3px solid #ff6b6b;padding:6px 8px;margin:4px 0">TIA 峰值 '+pk.toFixed(2)+' MPa @'+pkT.toFixed(1)+'h 超回压阀限 '+valve.toFixed(1)+'：候凝期必泄不掉——优先降失重率（加降失水/膨胀组分）、减小侵入量，其次提阀组配置。</div>';
    f.textContent="TIA 超阀";
  } else if(utilMax>0.7){
    txt='<div style="background:#241f14;border-left:3px solid #ff9f43;padding:6px 8px;margin:4px 0">峰值 '+pk.toFixed(2)+' MPa @'+pkT.toFixed(1)+'h，阀利用达 '+(utilMax*100).toFixed(0)+'%（&gt;70%）：能扛但余量薄，泄压前须确认强度曲线（T75 后 MU≥1）且峰值窗口内井口不离人。</div>';
    f.textContent="阀利用偏高";
  } else if(pk<=0.01&&gain<=0){
    txt='<div style="background:#12251a;border-left:3px solid #2ecc71;padding:6px 8px;margin:4px 0">无侵入且失重-回载后回压需求趋零：常规候凝即可，'+(zero>0?('约 '+zero.toFixed(1)+'h 起进入可泄压域'):'24h 内无憋压窗口')+'。</div>';
    f.textContent="";
  } else {
    txt='<div style="background:#12251a;border-left:3px solid #2ecc71;padding:6px 8px;margin:4px 0">TIA 峰值 '+pk.toFixed(2)+' MPa @'+pkT.toFixed(1)+'h 在阀限与承压内（承压占用峰值 '+(pk/Math.max(cap,0.1)).toFixed(2)+'），维持阀组常开监视过窗口即可。</div>';
    f.textContent="";
  }
  if(ls2){txt+='<div class="note">互校：ls2 失重时序回压峰 '+ls2.pk.toFixed(2)+' MPa @'+ls2.pkT.toFixed(0)+'h（本卡含 TIA 气窜项，峰值应≥ls2；若明显偏低检查侵入量/失重率输入）。</div>';}
  document.getElementById("tiVerd").innerHTML=txt+'<span class="note">P0='+P0.toFixed(1)+' MPa · 气柱高 '+hg.toFixed(0)+' m · 阀利用峰值 '+(utilMax*100).toFixed(0)+'%</span>';
  window._tiLast={P0:P0,hg:hg,pk:pk,pkT:pkT,utilMax:utilMax,valve:valve,cap:cap,loss:loss,gain:gain};
}
function tiSave(){
  if(!window._tiLast){var f=document.getElementById("tiflash");if(f)f.textContent="先算再记";return;}
  var v=window._tiLast;
  ledger("ti", "TIA 候凝回压峰 "+v.pk.toFixed(2)+" MPa @"+v.pkT.toFixed(1)+"h，阀利用 "+(v.utilMax*100).toFixed(0)+"%（阀限 "+v.valve.toFixed(1)+"，失重 "+v.loss.toFixed(0)+"%，侵入 "+v.gain.toFixed(1)+" m³）");
  var f=document.getElementById("tiflash"); if(f)f.textContent="已记台账";
}

/* ===== v35 cs2 水泥环热应力-微环隙时序 ===== */
function cs2Calc(){
  var tbl=document.getElementById("cs2tbl"); if(!tbl)return null;
  var tvd=gv("cs2Tvd"),t0=gv("cs2T0"),t1=gv("cs2T1"),od=gv("cs2Od"),idv=gv("cs2Id"),
      dh=gv("cs2Dh"),efm=gv("cs2Efm"),nuf=gv("cs2Nuf"),ty=gv0("cs2Type"),
      tc=gv("cs2Tc"),th=gv("cs2Th");
  var f=document.getElementById("cs2flash"); if(f)f.textContent="";
  if(!(isFinite(tvd)&&tvd>0&&isFinite(t0)&&isFinite(t1)&&od>idv&&idv>0&&dh>od&&isFinite(efm)&&efm>0&&nuf>0&&nuf<0.5&&isFinite(tc)&&tc>-10&&isFinite(th)&&th>0)){
    setT("cs2tbl","<tr><td>参数不完整：TVD/温度/几何（要求 dh&gt;od&gt;idv）/地层参数请补齐</td></tr>");
    setH("cs2Verd","");window._cs2Last=null;return null;
  }
  var dT=Math.max(t1-t0,0);
  /* 套管温差应力（厚壁平面应变温差式+壁厚修正） */
  var Es=206e3,als=12.5e-6,nus=0.3,kcur=1+0.5*(od-idv)/od;
  var sigT=Es*als*dT/(2*(1-nus))*kcur; /* MPa */
  /* 热阻份额：环 1=套管 r1→r2，环 2=水泥 r2→r3 */
  var r1=idv/2,r2=od/2,r3=dh/2;
  var lamC=0.9,lamFm=2.5;
  var Rc=Math.log(r2/r1)/(Math.log(r2/r1)+Math.log(r3/r2)*lamC/lamFm);
  var dTc=dT*Rc;
  /* 浆型弹性折减（借 cu 卡强度折减同族口径） */
  var ke=(ty==="gret")?0.85:(ty==="gacc")?1.1:(ty==="tap")?0.6:1.0;
  var kstr=(ty==="gret")?0.55:(ty==="gacc")?1.1:(ty==="tap")?0.4:0.8;
  var als_c=8e-6,nuc=0.2;
  var marks=[0,0.5,1,1.5,2,3,4,6,8,10,12,16,20,24];
  var rows="",firstCrack=-1,worstSig=0,worstT=0,utilMax=0,utilT=0,gapRef=0,pkUCS=0;
  var pA=isFinite(gv("cs2Pa"))?Math.max(gv("cs2Pa"),0):0;
  var tcw=(od-idv)/2;
  var sigP=pA*r2/Math.max(tcw,1);
  for(var mi=0;mi<marks.length;mi++){
    var h=marks[mi],MU=(tc+11)*h,ucs=kstr*Math.pow(MU/100,1.6);
    var Ec=6000*Math.pow(Math.max(MU,0.01),0.3)*ke/1000; /* GPa→MPa：6000·MU^0.3 MPa，ke 折减 */
    if(h<=0){Ec=0;ucs=0;}
    var Rct=0.32*Math.pow(Math.max(ucs,0),0.6);
    var sigct=Ec*als_c*dTc/(1-nuc)+sigP;
    var uc1=ucs>0.05?sigct/Rct:0;
    if(sigct>worstSig){worstSig=sigct;worstT=h;}
    if(uc1>utilMax){utilMax=uc1;utilT=h;}
    if(ucs>pkUCS)pkUCS=ucs;
    var cracked=(ucs>0.05&&sigct>=Rct);
    if(cracked&&firstCrack<0)firstCrack=h;
    var gap=(ucs>0.05&&!cracked)?als*dT*r2*Math.max(1-uc1,0)*1000:0; /* μm 量级参考 */
    if(gap>gapRef)gapRef=gap;
    var st;
    if(h<=0)st="<span class='note'>未候凝</span>";
    else if(ucs<=0.05)st="<span class='note'>环未硬（MU&lt;0.3 量级），热载暂传不进环内</span>";
    else if(cracked)st="<span class='warn'>&gt; 开裂（σct "+sigct.toFixed(2)+" ≥ Rct "+Rct.toFixed(2)+"）</span>";
    else if(uc1>0.8)st="<span style='color:#b8860b'>临界带 "+(uc1*100).toFixed(0)+"%</span>";
    else st="<span style='color:#2e7d32'>OK</span>";
    rows+="<tr"+(cracked?" style='color:#c62828'":"")+"><td>"+h.toFixed(1)+"</td><td>"+MU.toFixed(2)+"</td><td>"+ucs.toFixed(2)+"</td><td>"+Ec.toFixed(1)+"</td><td>"+Rct.toFixed(2)+"</td><td>"+sigct.toFixed(2)+"</td><td>"+(uc1>0?(uc1*100).toFixed(0)+"%":"—")+"</td><td>"+(gap>0?gap.toFixed(1):"—")+"</td><td>"+st+"</td></tr>";
  }
  var hdr="<tr class='scroll'><th>龄期 h</th><th>MU 百小时度</th><th>UCS MPa</th><th>Ec MPa</th><th>抗拉 Rct MPa</th><th>σct+σp MPa</th><th>利用率</th><th>参考缝宽 μm</th><th>判读</th></tr>";
  tbl.innerHTML=hdr+rows;
  /* 地层侧热载粗核：地层环向压减 σfm≈Efm·αfm·ΔT/(1−νfm)，αfm=8e-6 */
  var sigFm=efm*1000*8e-6*dT/(1-nuf);
  var txt="";
  if(dT<=0){txt="当前生产温差 ΔT=0（尚未投产或注汽前）：各行仅走强度基准，投产升温后按本表龄期窗口复核。";}
  else if(firstCrack>=0){txt="<span class='warn'>ΔT="+dT.toFixed(0)+" ℃：约 "+firstCrack.toFixed(1)+" h 起水泥环拉应力超抗拉（峰值 σct "+worstSig.toFixed(2)+" MPa @"+worstT.toFixed(1)+" h）——环按渗透通道对待，热循环（注汽-停产交替）下每轮升降温都会张闭一条缝；对策优先级：环空带压维持→改韧性浆（加玻璃微珠/弹性改性）→缩初凝至升温前建立强度。套管侧温差应力 σT="+sigT.toFixed(1)+" MPa 与载荷叠加时另核强度页。</span>";}
  else if(utilMax>0.8){txt="<span style='color:#b8860b'>未开裂但利用率峰值 "+(utilMax*100).toFixed(0)+"% @"+utilT.toFixed(1)+" h（ΔT="+dT.toFixed(0)+" ℃≥阈值 "+th.toFixed(0)+"）：列入热循环监测，投产爬坡期每班次盯环空带压；带压 pA 每 +1 MPa 利用率再增约 "+(r2/Math.max(tcw,1)/Math.max(utilMax*0.32*Math.pow(pkUCS,0.6),0.01)*100).toFixed(0)+"%。</span>";}
  else{txt="<span style='color:#2e7d32'>ΔT="+dT.toFixed(0)+" ℃ 下全龄期利用率峰值 "+(utilMax*100).toFixed(0)+"%，热应力裕量充足；参考残余缝宽 "+gapRef.toFixed(1)+" μm 量级。</span>";}
  if(dT>=th&&firstCrack<0&&utilMax<=0.8) txt+="｜温差已达警戒阈值（"+th.toFixed(0)+" ℃），建议投产首月加密环空带压记录。";
  if(sigFm>10) txt+="｜地层侧热载粗核 σfm≈"+sigFm.toFixed(1)+" MPa（近井环向压减），硬脆地层注意配合 cs2 卡开裂判语一起判读。";
  if(window._tiLast) txt+="｜互校：本卡开裂时点若早于 ti 卡 TIA 峰值龄期 "+window._tiLast.pkT.toFixed(1)+" h，则 TIA 通道已具备，回压判语应取更保守一档。";
  setH("cs2Verd",txt);
  window._cs2Last={dT:dT,sigT:sigT,worstSig:worstSig,worstT:worstT,utilMax:utilMax,firstCrack:firstCrack,pkUCS:pkUCS,tvd:tvd};
  return window._cs2Last;
}
function cs2Save(){
  if(!window._cs2Last){var f=document.getElementById("cs2flash");if(f)f.textContent="先算再记";return;}
  var v=window._cs2Last;
  ledger("cs2","水泥环热应力 ΔT "+v.dT.toFixed(0)+"℃，σct 峰 "+v.worstSig.toFixed(2)+" MPa @"+v.worstT.toFixed(1)+"h，"+(v.firstCrack>=0?("开裂时点 "+v.firstCrack.toFixed(1)+"h"):("利用率峰 "+(v.utilMax*100).toFixed(0)+"%")));
  var f=document.getElementById("cs2flash"); if(f)f.textContent="已记台账";
}
function tcCalc(){
  var box=document.getElementById("tcVerd"); if(!box)return null;
  var loss=gv("tcLoss"),t50=gv("tcT50"),col=gv("tcCol"),rho=gv("tcRho"),
      hc=gv("tcHc"),well=gv("tcWell"),vann=gv("tcVann"),vent=gv("tcVent"),
      shoe=gv("tcShoe"),fg=gv("tcFg"),rc=gv("tcRc"),
      od=gv("tcOd"),tw=gv("tcTw"),sy=gv("tcSy"),si=gv("tcSi");
  if(!(loss>=0&&loss<=30&&t50>0&&col>0&&rho>0&&hc>=0&&well>0&&vann>0&&vent>=0&&shoe>0&&fg>rho&&rc>0&&od>tw&&tw>0&&sy>0&&si>=1)){
    box.innerHTML="参数不完整：失重率需在 0~30%、鞋处破裂当量需大于原浆密度、几何与套管参数请补齐。";
    setH("tctbl","");window._tcLast=null;return null;
  }
  var defTot=0.0098*rho*col*(loss/100);
  var ventL=vent/vann*100;
  var Pb=0.875*sy*2*tw/od/si;
  var mArg=Math.max(0,Pb-0.0098*rc*col);
  var mCac=Math.max(0,(fg-rho)*0.0098*shoe);
  var Pwin=Math.min(well,mArg,mCac);
  var marks=[0,0.5,1,1.5,2,3,4,6,8,10,12,16,20,24];
  var rows="",pk=0,pkT=0,zero=-1,vTot=0,i,t,def,he,need,st;
  for(i=0;i<marks.length;i++){
    t=marks[i];
    def=defTot*(1-Math.pow(2,-Math.min(t,t50*6)/Math.max(t50,0.1)));
    vTot=vent*Math.min(t,6)/6;
    he=1000*vTot/vann;
    need=Math.max(def-0.0098*rc*Math.max(hc-col,0)-0.0098*rc*he,0);
    if(need>pk){pk=need;pkT=t;}
    if(zero<0&&need<=0.005&&t>0)zero=t;
    st=need>Pwin?"<span class='warn'>超窗</span>":"<span class='ok'>窗内</span>";
    rows+="<tr><td>"+t+"</td><td>"+nf(def,2)+"</td><td>"+nf(he,1)+"</td><td>"+nf(need,2)+"</td><td>"+nf(vTot,1)+"</td><td>"+st+"</td></tr>";
  }
  setH("tctbl","<tr><th>龄期 h</th><th>失重亏缺 MPa</th><th>补气抬升柱高 m</th><th>回压需求 MPa</th><th>累计补气 m³</th><th>承压窗</th></tr>"+rows);
  var v="";
  v+="<div class='rbox'>承压窗 Pwin=<b>"+nf(Pwin,2)+" MPa</b>（井口 "+nf(well,1)+" / 套管内压余量 "+nf(mArg,2)+" / 鞋处破裂余量 "+nf(mCac,2)+" 取最小）；回压峰值 <b>"+nf(pk,2)+" MPa</b> @"+nf(pkT,1)+" h。</div>";
  if(pk>Pwin)v+="<div class='warn'>回压峰值超承压窗 "+nf(pk-Pwin,2)+" MPa——先降失重配方（膨胀组分/环空替净），禁靠提回压硬扛，鞋处有压漏或套管超内压风险</div>";
  else v+="<div class='ok'>回压峰值在承压窗内（利用 "+nf(pk/Math.max(Pwin,1e-9)*100,0)+"%），按表逐龄期维持回压即可</div>";
  if(ventL>20)v+="<div class='warn'>补气总量 "+nf(vent,1)+" m³ 达环空容积 "+nf(ventL,0)+"%（&gt;20%）——失重偏大属配方问题，优先改浆性能而非候凝补气硬补</div>";
  if(zero>0)v+="<div class='mut'>"+nf(zero,1)+" h 起回压需求归零，可间歇泄压观察——与 se/bk 卡碰压泄压时点互校取晚者。</div>";
  else v+="<div class='mut'>24 h 内回压需求未归零——候凝期井口不离人，直至液柱稳定。</div>";
  setH("tcVerd",v);
  window._tcLast={def:defTot,pk:pk,pkT:pkT,zero:zero,Pwin:Pwin,vent:vent,ventL:ventL,loss:loss};
  return window._tcLast;
}
function tcSave(){
  var q=window._tcLast||tcCalc(); if(!q){flash("tcflash","先计算");return;}
  ledger("候凝回压承压窗","失重 "+nf(q.loss,0)+"%，回压峰值 "+nf(q.pk,2)+" MPa @"+nf(q.pkT,1)+" h，承压窗 "+nf(q.Pwin,2)+" MPa"+(q.pk>q.Pwin?"（超窗）":"（窗内）"));
  flash("tcflash","已记入台账");
}
bindLive(["rp2Q","rp2Rho","rp2Pv","rp2Rs","rp2Ds","rp2Fg","rp2Top","rp2Bot","rp2Shoe","rp2Bit","rp2Cas","rp2Dod"],function(){if(typeof rp2Calc==="function")rp2Calc()});
bindLive(["tiTvd","tiRho","tiLoss","tiT50","tiT75","tiB","tiGain","tiSg","tiAnn","tiCap","tiValve","tiFg"],function(){if(typeof tiCalc==="function")tiCalc()});
bindLive(["cs2Tvd","cs2T0","cs2T1","cs2Pa","cs2Od","cs2Id","cs2Dh","cs2Efm","cs2Nuf","cs2Tc","cs2Th"],function(){if(typeof cs2Calc==="function")cs2Calc()});
bindLive(["tcLoss","tcT50","tcCol","tcRho","tcHc","tcWell","tcVann","tcVent","tcShoe","tcFg","tcRc","tcOd","tcTw","tcSy","tcSi"],function(){if(typeof tcCalc==="function")tcCalc()});
bindLive(["twWob","twRpm","twS","twKb"],function(){if(typeof twCalc==="function")twCalc()});
bindLive(["pc2Spm","pc2Nc","pc2Rpm","pc2Kb","pc2P","pc2Dp","pc2T","pc2Kt"],function(){if(typeof pc2Calc==="function")pc2Calc()});
bindLive(["sqHold","sqBack","sqCost","sqPr"],function(){if(typeof sqCalc==="function")sqCalc()});
bindLive(["so2Stuck","so2Seg","so2Perm","so2Mu","so2Dp","so2Od","so2Cost","so2Day","so2Ww","so2Cur","so2Tgt"],function(){if(typeof so2Calc==="function")so2Calc()});
bindLive(["cwWobLo","cwWobHi","cwRpmLo","cwRpmHi","cwDh","cwCl","cwRho","cwPv","cwYp","cwL","cwTvd","cwFg","cwCol","cwSwK"],function(){if(typeof cwCalc==="function")cwCalc()});
bindLive(["alTvd","alRho","alAnn","alP","alGain","alWin","alCap","alFg"],function(){if(typeof alCalc==="function")alCalc()});
bindLive(["rsT0","rsTg","rsTemp","rsVol","rsCem"],function(){if(typeof rsCalc==="function")rsCalc()});
bindLive(["brFill","brOver","brAp"],function(){if(typeof brCalc==="function")brCalc()});
bindLive(["cxlLen","cxlDbit","cxlRop","cxlRpm","cxlTor","cxlRuns","cxlAbras","cxlIe"],function(){if(typeof cxlCalc==="function")cxlCalc()});
bindLive(["lhOd","lhCas","lhT","lhSy","lhHang","lhLin","lhMud","lhWob","lhRpm","lhSet"],function(){if(typeof lhCalc==="function")lhCalc()});
/* ===== v36 cw 参数窗口合规筛查 ===== */
function cwScan(){
  var dh=gv("cwDh"),cl=gv("cwCl"),rho=gv("cwRho"),pv=gv("cwPv"),yp=gv("cwYp"),
      L=gv("cwL"),tvd=gv("cwTvd"),fg=gv("cwFg"),col=gv("cwCol"),swk=gv("cwSwK");
  if(!(dh>cl&&rho>0&&L>0&&tvd>0))return null;
  if(!(swk>0&&swk<=1))swk=0.7;
  var A=0.7854*(dh*dh-cl*cl)/1e6;
  function eqAt(q){
    var va=q/1000/A;
    var G=0.048*rho*va*va+300*yp/Math.max(L,1);
    var pS=G*L/1000+pv*va/250;
    return pS/(0.0098*tvd);
  }
  var qHi=0,qLo=0;
  for(var q=10;q<=60.01;q+=0.5){ if(eqAt(q)<=Math.max(fg-rho,0)) qHi=Math.round(q*10)/10; }
  for(var q2=10;q2<=60.01;q2+=0.5){ if(rho-swk*eqAt(q2)>=col) qLo=Math.round(q2*10)/10; }
  var qMax=Math.min(qHi,qLo);
  return {A:A,qHi:qHi,qLo:qLo,qMax:qMax,eqAt:eqAt,rho:rho,fg:fg,col:col};
}
function cwRows(){
  var rd=(W()&&W().rd)||[];
  var out=[];
  for(var i=0;i<rd.length;i++){
    var r=rd[i];
    if(isFinite(Number(r.wob))&&isFinite(Number(r.rpm)))out.push(r);
  }
  return out;
}
function cwParse(s){
  var a=[];s=String(s||"");
  var parts=s.split(/[,\uFF0C;\uFF1B\s]+/);
  for(var i=0;i<parts.length;i++){var v=parseFloat(parts[i]);if(isFinite(v))a.push(v)}
  return a;
}
function cwFlags(r,wn,scn){
  var f=[];
  var wob=Number(r.wob),rpm=Number(r.rpm),flow=Number(r.flow);
  if(isFinite(wob)){
    if(wob<wn.wLo-1e-9)f.push("钻压低 "+nf(wob,0)+"<"+nf(wn.wLo,0));
    if(wob>wn.wHi+1e-9)f.push("钻压高 "+nf(wob,0)+">"+nf(wn.wHi,0));
  }
  if(isFinite(rpm)){
    if(rpm<wn.rLo-1e-9)f.push("转速低 "+nf(rpm,0)+"<"+nf(wn.rLo,0));
    if(rpm>wn.rHi+1e-9)f.push("转速高 "+nf(rpm,0)+">"+nf(wn.rHi,0));
  }
  if(scn&&isFinite(flow)){
    if(flow<15-1e-9)f.push("排量低 "+nf(flow,0)+"<15（经验执行下限）");
    else if(scn.qMax>0&&flow>scn.qMax+1e-9)f.push("排量高 "+nf(flow,0)+">"+nf(scn.qMax,0)+"（超激动窗顶）");
  }
  return f;
}
function cwCalc(){
  var box=document.getElementById("cwVerd"); if(!box)return null;
  var rows=cwRows();
  if(rows.length<3){box.innerHTML="rd 表带钻压/转速的班次数不足 3——先到时效页补齐逐班参数（wob/rpm/flow）。";setH("cwtbl","");setT("cwRate","—");setT("cwWin","—");window._cwLast=null;return null}
  var scn=cwScan();
  var wn={wLo:gv("cwWobLo"),wHi:gv("cwWobHi"),rLo:gv("cwRpmLo"),rHi:gv("cwRpmHi")};
  if(!(wn.wLo>0)||!(wn.wHi>wn.wLo)){flash("cwflash","钻压窗口需 0<下限<上限");return null}
  if(!(wn.rLo>0)||!(wn.rHi>wn.rLo)){flash("cwflash","转速窗口需 0<下限<上限");return null}
  if(!scn){flash("cwflash","排量窗参数检查：Dh>OD/密度/L/TVD");return null}
  if(scn.qMax<=0){flash("cwflash","静置已贴窗界——排量窗解不出，先核密度与漏失/坍塌线");return null}
  var dnEl=document.getElementById("cwDn"),upEl=document.getElementById("cwUp");
  if(dnEl&&document.activeElement!==dnEl){var vD=gv("rvVmax");if(!(vD>0))vD=parseFloat((dnEl.value||""));if(vD>0)dnEl.value=nf(vD,1)}
  if(upEl&&document.activeElement!==upEl){var vU=gv("rvVup");if(!(vU>0))vU=parseFloat((upEl.value||""));if(vU>0)upEl.value=nf(vU,1)}
  var dn=parseFloat((dnEl&&dnEl.value)||""),up=parseFloat((upEl&&upEl.value)||"");
  var th=[];
  th.push('<tr><th>#</th><th>井深 m</th><th>钻压 kN</th><th>转速 rpm</th><th>排量 L/s</th><th>违例项</th></tr>');
  var bad=0,i,fs,wSum=0,wCnt=0,tally={},worst="",worstN=0;
  for(i=0;i<rows.length;i++){
    fs=cwFlags(rows[i],wn,scn);
    if(fs.length){
      bad++;
      for(var k=0;k<fs.length;k++){var tp=fs[k].split(" ")[0];tally[tp]=(tally[tp]||0)+1}
      if(fs.length>worstN){worstN=fs.length;worst="#"+(i+1)+" "+fs.join("、")}
      th.push("<tr style='background:rgba(255,111,111,.10)'><td>"+(i+1)+"</td><td>"+nf(rows[i].seg,0)+"</td><td>"+nf(rows[i].wob,0)+"</td><td>"+nf(rows[i].rpm,0)+"</td><td>"+nf(rows[i].flow,0)+"</td><td>"+fs.join("；")+"</td></tr>");
    }else if(bad===0||i<12){
      th.push("<tr><td>"+(i+1)+"</td><td>"+nf(rows[i].seg,0)+"</td><td>"+nf(rows[i].wob,0)+"</td><td>"+nf(rows[i].rpm,0)+"</td><td>"+nf(rows[i].flow,0)+"</td><td>—</td></tr>");
    }
    if(isFinite(Number(rows[i].wob))){wSum+=Number(rows[i].wob);wCnt++}
  }
  var rate=bad/rows.length*100;
  var keysT=["钻压低","钻压高","转速低","转速高","排量低","排量高"];
  for(i=0;i<keysT.length;i++){var kk=keysT[i];if((tally[kk]||0)>worstN){worstN=tally[kk];worst=kk+"（"+tally[kk]+" 班次）"}}
  th.push("<tr style='font-weight:700'><td colspan='5'>汇总 "+rows.length+" 班</td><td>违例 "+bad+" 班 · 符合率 "+nf(100-rate,0)+"%"+(worst?(" · 主因 "+worst):"")+"</td></tr>");
  setH("cwtbl","<table class='tbl'>"+th.join("")+"</table>");
  var txt="钻压窗 "+nf(wn.wLo,0)+"~"+nf(wn.wHi,0)+" kN、转速窗 "+nf(wn.rLo,0)+"~"+nf(wn.rHi,0)+" rpm；排量窗（rv 同口径反解）"+nf(scn.qLo,0)+"~"+nf(scn.qMax,0)+" L/s（激动侧顶 "+nf(scn.qHi,0)+"、抽汲侧顶 "+nf(scn.qLo,0)+" 时取小）。违例班率 <b>"+nf(rate,0)+"%</b>（"+bad+"/"+rows.length+"）。";
  if(dn>0)txt+=" 下钻窗对照 "+nf(dn,1)+" m/min"+(scn.qMax>0&&scn.qMax<15?"，排量窗上限偏低（&lt;15 L/s），下钻速度窗即使合规也受排量和 ECD 双重压制":"")+"。";
  if(rate>=20)txt+="<span class='warn'> 违例班率超两成——按主因归类：排量低→泵组/上水（查 pl 卡 SL）；钻压低→送钻操作与指令落实；转速高→与 tw 共振带并查。</span>";
  else if(rate>=10)txt+="<span class='warn'> 违例 10%~20%：属操作散差带，建议班指令交底+逐班核签，连续 3 班同项违例升级处理。</span>";
  else txt+="<span class='ok'> 窗口执行整体合规（符合率≥80%），慢性漂移仍由 dr 卡兜底。</span>";
  var wAvg=wCnt>0?wSum/wCnt:NaN;
  if(isFinite(wAvg)){
    if(wAvg<wn.wLo+(wn.wHi-wn.wLo)*0.3)txt+=" 钻压均值 "+nf(wAvg,0)+" kN 贴窗下沿，属欠参数执行域（对照 dr 卡钻时下滑趋势）。";
    else if(wAvg>wn.wLo+(wn.wHi-wn.wLo)*0.8)txt+=" 钻压均值 "+nf(wAvg,0)+" kN 贴窗上沿，注意与屈曲/疲劳上限（cp/fp 卡）核对。";
  }
  box.innerHTML=txt;
  setT("cwRate",nf(rate,0)+"%");
  setT("cwWin",nf(scn.qLo,0)+"~"+nf(scn.qMax,0)+" L/s");
  window._cwLast={bad:bad,total:rows.length,rate:rate,qLo:scn.qLo,qMax:scn.qMax,wAvg:wAvg,dn:dn,up:up};
  if(rate>=20)flash("cwflash","违例班率 "+nf(rate,0)+"%，超两成");
  return window._cwLast;
}
function cwSave(){
  if(!W())return;
  var l=window._cwLast; if(!l){flash("cwflash","先计算再存");return}
  ledger("参数窗口合规","违例 "+l.bad+"/"+l.total+" 班（"+nf(l.rate,0)+"%），排量窗 "+nf(l.qLo,0)+"~"+nf(l.qMax,0)+" L/s");
}
function cwXls(){
  var rows=cwRows(); if(!rows.length){flash("cwflash","rd 表无逐班参数");return}
  var scn=cwScan();
  var wn={wLo:gv("cwWobLo"),wHi:gv("cwWobHi"),rLo:gv("cwRpmLo"),rHi:gv("cwRpmHi")};
  var a=[["#","井深m","钻压kN","转速rpm","排量L/s","违例项"]];
  for(var i=0;i<rows.length;i++){var fs=cwFlags(rows[i],wn,scn||null);a.push([i+1,rows[i].seg,rows[i].wob,rows[i].rpm,rows[i].flow,fs.join("；")])}
  xlsWrap("参数窗口合规",a);
}

/* ===== v34 tw 扭振共振-钻压转速匹配窗 ===== */
function twCalc(){
  var box=document.getElementById("twVerd"); if(!box)return null;
  var wob=gv("twWob"), rpm=gv("twRpm"), S=gv("twS")||0.7, kb=gv("twKb")||1.2;
  if(!(wob>0&&rpm>0&&kb>1)){flash("twflash","填计划钻压/转速，带宽系数 kb 需大于 1");return null}
  var fn,src;
  if(window._tvLast&&window._tvLast.fn>0){fn=window._tvLast.fn;src="粘滑卡结果"}
  else{fn=3200/(4*3000);src="速查回退（ct=3200，L=3000m）"}
  var loR=60*fn/kb, hiR=60*fn*kb;
  var inBand=(rpm>=loR&&rpm<=hiR);
  var Rh=S*rpm/90, wobSug=(Rh>=1)?wob*0.9/Rh:wob;
  /* 屈曲侧：借 cp 卡（_cpLast 无裕量字段，读 DOM cpMar 文本） */
  var cp=window._cpLast, buckLine=NaN;
  if(cp){
    var el=document.getElementById("cpMar"), mv=el?parseFloat((el.textContent||"").replace(/[+,\s]/g,"")):NaN;
    if(isNaN(mv)&&cp.wob>0)mv=0;
    if(!isNaN(mv))buckLine=cp.wob+mv;
  }
  var wobCap=isNaN(buckLine)?wobSug:Math.min(buckLine,wobSug);
  /* 40~180 rpm 每 10 扫描，找最大连续禁用段 */
  var h="<tr><th>转速 rpm</th><th>激励阶频 Hz</th><th>避让裕度</th><th>状态</th></tr>";
  var run=0,runLo=0,bestRun=0,bestLo=0,bestHi=0;
  for(var r0=40;r0<=180;r0+=10){
    var f0=r0/60, mg=Math.abs(fn-f0)/fn, ib=(r0>=loR&&r0<=hiR);
    if(ib){if(run===0)runLo=r0;run+=10;if(run>bestRun){bestRun=run;bestLo=runLo;bestHi=r0}}else run=0;
    h+="<tr"+(ib?' style="color:#888;background:#f4f4f4"':"")+"><td>"+r0+"</td><td>"+nf(f0,2)+"</td><td>"+nf(mg*100,0)+"%</td><td>"+(ib?"禁用窗":"OK")+"</td></tr>";
  }
  setH("twtbl",h);
  var band=(bestRun>0)?(bestLo+"~"+bestHi):"";
  var rec=bestRun>0?bestHi+10:0;
  var txt="";
  if(inBand)txt+="<div class='rbox' style='color:#c0392b'>计划转速 "+nf(rpm,0)+" rpm 落在禁用窗 "+nf(loR,0)+"~"+nf(hiR,0)+" rpm 内——提速越过 "+nf(rec||Math.ceil(hiR/10)*10,0)+" rpm 或降速到 "+nf(Math.floor(loR/10)*10,0)+" rpm 以下。</div>";
  else txt+="<div class='rbox' style='color:#2e8b57'>计划转速 "+nf(rpm,0)+" rpm 在共振带外（fn "+nf(fn,2)+" Hz，带 "+nf(loR,0)+"~"+nf(hiR,0)+" rpm）。</div>";
  if(bestRun>0)txt+="扫描禁用窗 <b>"+bestLo+"~"+bestHi+" rpm</b>（宽 "+bestRun+" rpm），推荐作业转速下限 "+rec+" rpm。";
  else txt+="40~180 rpm 扫描无明显禁用窗（fn 过低或带宽过窄）。";
  if(Rh>=1)txt+="转速风险比 Rh="+nf(Rh,2)+"≥1：粘滑偏强，建议钻压降至 <b>"+nf(wobSug,0)+" kN</b> 以下。";
  if(!isNaN(buckLine)){
    if(wob>=buckLine)txt+=" WOB "+nf(wob,0)+" kN ≥ 屈曲先限线 "+nf(buckLine,0)+" kN（cp 卡口径）——<b>屈曲先限</b>，先解钻压再谈转速。";
    else txt+=" 屈曲先限线 "+nf(buckLine,0)+" kN，本钻压有余量 "+nf(buckLine-wob,0)+" kN。";
  }else txt+=" cp 卡未算——屈曲侧跳过，仅给转速窗。";
  var okw=(rpm>hiR||rpm<loR)&&wob<wobCap;
  txt+="<div class='note'>匹配窗：转速带外 且 WOB &lt; "+nf(wobCap,0)+" kN（"+(okw?"当前工况在窗内":"当前工况<b>出窗</b>，调速或降载")+"）· 频率来源："+src+"</div>";
  box.innerHTML=txt;
  window._twLast={fn:fn,loR:loR,hiR:hiR,inBand:inBand,band:band,rec:rec,Rh:Rh,wobSug:wobSug,wobCap:wobCap,buckLine:buckLine,wob:wob,rpm:rpm};
  return window._twLast;
}
function twSave(){
  if(!window._twLast){flash("twflash","先算再记");return}
  var v=window._twLast;
  ledger("tw","扭振匹配窗：fn "+v.fn.toFixed(2)+" Hz，禁用窗 "+(v.band||"无")+" rpm，推荐下限 "+(v.rec||"—")+" rpm，WOB 上限 "+v.wobCap.toFixed(0)+" kN（计划 "+v.wob.toFixed(0)+" kN @ "+v.rpm.toFixed(0)+" rpm）"+(v.inBand?"，当前转速在禁用窗内":""));
  flash("twflash","已记台账");
}

/* ===== v34 al 套压-池体积联锁阈值 ===== */
function alRows(){var w=W();if(!w.al)w.al=[];return w.al}
function alParse(){
  return {tvd:gv("alTvd"),rho:gv("alRho"),ann:gv("alAnn"),p:gv("alP"),gain:gv("alGain"),win:gv("alWin"),cap:gv("alCap"),fg:gv("alFg")};
}
function alCalc(){
  var box=document.getElementById("alVerd"); if(!box)return null;
  var q=alParse(), tvd=q.tvd, rho=q.rho, ann=q.ann;
  if(!(tvd>0&&rho>0&&ann>0&&q.p>0&&q.gain>0&&q.win>0)){flash("alflash","填全 8 项且均为正数");return null}
  var dhP=q.p/(0.0098*rho);                    /* 套压等效液面回升 m */
  var Vp=dhP*ann/1000;                         /* 等效环空排量 m³ */
  var hCol=ann/1000;                           /* 每米环空容积 */
  var Pg=q.gain/hCol*0.0098*rho;               /* 池阈值对应回压需求 MPa */
  var adv=Pg-q.p;                              /* 提前量：正=套压先报警 */
  var rate=q.gain/q.win, rate30=rate*30;
  var eqd=rho+q.p/(0.0098*tvd);                /* 套压阈值当量密度 */
  var kcap=q.p/q.cap;
  var txt="";
  txt+="套压 "+nf(q.p,1)+" MPa ≡ 液面回升 <b>"+nf(dhP,0)+" m</b> ≡ 池涨 "+nf(Vp,2)+" m³；池 "+nf(q.gain,1)+" m³ ≡ 回压需求 <b>"+nf(Pg,2)+" MPa</b>。";
  if(adv>0.5)txt+=" <b style='color:#c0392b'>套压先报警</b>（提前 "+nf(adv,2)+" MPa）——池监视有滞后，联锁以套压为主触发。";
  else if(adv<-0.5)txt+=" <b style='color:#c0392b'>池先报警</b>（提前 "+nf(-adv/hCol,2)+" MPa 等效）——大环空/轻浆下池更灵，套压阈值建议收紧。";
  else txt+=" <span style='color:#2e8b57'>双信号基本同步（差 "+nf(adv,2)+" MPa），联锁阈值匹配良好。</span>";
  if(eqd>q.fg)txt+=" 注意：套压阈值当量 "+nf(eqd,3)+" 已超漏失线 "+nf(q.fg,2)+"——压住套压会压漏，先降阈值走加重。";
  if(kcap>0.7)txt+=" 套压阈值已达井口耐压 "+nf(kcap*100,0)+"%，余量偏紧。";
  txt+="<div class='note'>溢流速率口径：阈值窗内 "+nf(rate,2)+" m³/min，折 30 min "+nf(rate30,1)+" m³。同步收紧建议见下表。</div>";
  /* 收紧对照表 */
  var h="<tr><th>方案</th><th>套压阈值 MPa</th><th>池阈值 m³</th><th>触发差 MPa</th><th>评价</th></tr>";
  h+="<tr><td>当前</td><td>"+nf(q.p,1)+"</td><td>"+nf(q.gain,1)+"</td><td>"+nf(adv,2)+"</td><td>"+(Math.abs(adv)>0.5?"不同步":"同步")+"</td></tr>";
  var p2=Pg*0.9, g2=Vp*0.9;
  h+="<tr><td>收紧套压侧</td><td>"+nf(p2,2)+"</td><td>"+nf(q.gain,1)+"</td><td>"+nf(Pg-p2,2)+"</td><td>"+(Math.abs(Pg-p2)>0.5?"仍偏":"推荐·池未动")+"</td></tr>";
  var g3=Vp*0.9, p3=g3*hCol/(0.0098*rho), d3=Pg-p3;
  h+="<tr><td>收紧池侧</td><td>"+nf(p3,2)+"</td><td>"+nf(g3,2)+"</td><td>"+nf(d3,2)+"</td><td>"+(d3>0.5?"仍偏":"推荐·池未动")+"</td></tr>";
  setH("altbl",h);
  box.innerHTML=txt;
  window._alLast={dhP:dhP,Vp:Vp,Pg:Pg,adv:adv,rate:rate,eqd:eqd,kcap:kcap,p2:p2,q:q};
  return window._alLast;
}
function alSave(){
  var v=window._alLast||alCalc(); if(!v){return}
  var rows=alRows(), q=v.q;
  rows.push({t:new Date().toISOString().slice(0,16).replace("T"," "),p:q.p,gain:q.gain,win:q.win,adv:v.adv});
  if(rows.length>20)rows.splice(0,rows.length-20);
  save(); ledger("al","套压-池联锁阈值：套压 "+q.p.toFixed(1)+" MPa / 池 "+q.gain.toFixed(1)+" m³@"+q.win.toFixed(0)+"min，提前量 "+v.adv.toFixed(2)+" MPa，速率 "+v.rate.toFixed(2)+" m³/min");
  flash("alflash","已存本井阈值并记台账");
}
function alCopy(){
  var v=window._alLast||alCalc(); if(!v){return}
  var q=v.q;
  var txt="【"+W().name+" 套压-池联锁速查】套压>"+q.p.toFixed(1)+" MPa 或 池涨>"+q.gain.toFixed(1)+" m³/"+q.win.toFixed(0)+"min → 关井；等效：套压≡液面回升"+v.dhP.toFixed(0)+"m≡池涨"+v.Vp.toFixed(2)+"m³；池阈值≡回压"+v.Pg.toFixed(2)+"MPa；提前量"+v.adv.toFixed(2)+"MPa（"+(v.adv>0?"套压先灵":"池先灵")+"）；当量"+v.eqd.toFixed(3)+"；30min折"+ (v.rate*30).toFixed(1) +"m³";
  var ta=document.createElement("textarea"); ta.value=txt;
  ta.style.cssText="position:fixed;left:-9999px"; document.body.appendChild(ta); ta.select();
  try{document.execCommand("copy"); flash("alflash","速查条已复制")}catch(e){flash("alflash","复制失败，请手动选取")}
  document.body.removeChild(ta);
}
function alLoad(){
  var box=document.getElementById("alVerd"); if(!box)return;
  var rows=alRows();
  if(!rows.length){alCalc();return}
  var last=rows[rows.length-1];
  var set=function(id,val){var el=document.getElementById(id); if(el&&el!==document.activeElement)el.value=val};
  set("alP",last.p); set("alGain",last.gain); set("alWin",last.win);
  alCalc();
}
bindLive(["dsQ","dsV","dsLine","dsBack","dsTol","dsAnnK","dsTvd","dsRho","dsLoss","dsT50","dsNeed","dsValve"],function(){if(typeof dsCalc==="function")dsCalc()});
/* ===== v35 pc2 泵冲-临界转速避让 ===== */
function pc2Parse(){
  return {spm:gv("pc2Spm"),nc:gv("pc2Nc"),rpm:gv("pc2Rpm"),kb:gv("pc2Kb"),p:gv("pc2P"),dp:gv("pc2Dp"),t:gv("pc2T"),kt:gv("pc2Kt")};
}
function pc2Calc(){
  var box=document.getElementById("pc2Verd"); if(!box)return null;
  var q=pc2Parse(), spm=q.spm, nc=q.nc, rpm=q.rpm, kb=q.kb||1.2;
  if(!(spm>0&&nc>0&&rpm>0)){flash("pc2flash","填全 泵冲/系数/转速");return null}
  if(!(kb>1)){flash("pc2flash","kb 需大于 1");return null}
  var fn=0.267, src="速查回退（ct=3200、L=3000）";
  if(window._tvLast&&window._tvLast.fn>0){fn=window._tvLast.fn;src="粘滑卡 _tvLast.fn"}
  var bw=(kb-1)*fn;                        /* 共振带半宽 Hz */
  var fp=spm*nc/60;                        /* 泵冲主频 Hz */
  var fr=rpm/60;                           /* 转速激励频率 Hz */
  var loS=60*fn*(2-kb)/nc, hiS=60*fn*kb/nc;  /* 临界泵冲带 spm */
  var inBand=(fp>=loS&&fp<=hiS);
  /* 谐波合拍：k·fp 与 fr 之差入带 */
  var harm=0, harmD=1e9;
  for(var k=1;k<=6;k++){var d=Math.abs(k*fp-fr); if(d<harmD){harmD=d;harm=k}}
  var harmHit=(harmD<=bw);
  /* 波动佐证 */
  var dpR=(q.p>0&&q.dp>=0)?q.dp/q.p*100:NaN;
  var tBad=(!isNaN(q.t)&&q.t>0&&q.dp>=0)?(q.dp>=q.kt*q.t):false;
  var txt="";
  txt+="泵冲 "+nf(spm,0)+" spm → 主频 <b>"+nf(fp,3)+" Hz</b>；fn "+nf(fn,3)+" Hz（"+src+"），共振带 ±"+nf(bw,3)+" Hz；转速 "+nf(rpm,0)+" rpm → fr "+nf(fr,3)+" Hz。";
  var lvl="ok";
  if(inBand){lvl="warn";txt+=" <b class='bad'>泵冲主频入扭转共振带</b>——泵冲谐波直接调制粘滑激励，优先改泵冲离开 "+nf(loS,0)+"~"+nf(hiS,0)+" spm。";}
  else if(harmHit){lvl="warn";txt+=" <b class='bad'>泵冲 "+harm+" 次谐波与转速激励合拍</b>（|"+harm+"fp−fr|="+nf(harmD,3)+" Hz ≤ 带宽）——扭矩/泵压将呈周期波动，调速或改泵冲二选一。";}
  else txt+=" 泵冲主频和谐波均带外（最近谐波差 "+nf(harmD,3)+" Hz）。";
  /* 推荐避让泵冲：带外最近（40~120 内，步 1） */
  var recSpm=0;
  if(inBand||harmHit){
    for(var d2=1;d2<=80;d2++){
      var cands=[spm-d2,spm+d2];
      var done2=false;
      for(var ci=0;ci<2;ci++){var c=cands[ci];
        if(c<40||c>120)continue;
        var f2=c*nc/60, ok2=!(f2>=loS&&f2<=hiS), ok3=true;
        for(var k2=1;k2<=6;k2++){if(Math.abs(k2*f2-fr)<=bw){ok3=false;break}}
        if(ok2&&ok3){recSpm=c;done2=true;break}
      }
      if(done2)break;
    }
    if(recSpm)txt+=" 推荐避让泵冲 ≈ <b>"+recSpm+" spm</b>（保持排量可微调缸套或分缸停用）。";
  }
  if(!isNaN(dpR)&&dpR>=8){if(lvl==="ok")lvl="warn";txt+=" 泵压波动 "+nf(dpR,1)+"% ≥8%，与共振指向一致，先改泵冲验证波动是否随之消失。";}
  if(tBad){if(lvl==="ok")lvl="warn";txt+=" ΔP ≥ kT·T（"+nf(q.dp,1)+" ≥ "+nf(q.kt*q.t,1)+" MPa 口径），扭矩侧波动佐证成立，联动 fp 卡关注疲劳累积。";}
  /* 推荐转速（借 tw 卡禁转带口径） */
  var twLo=60*fn/kb, twHi=60*fn*kb;
  var rec="—";
  if(rpm>=twLo&&rpm<=twHi)rec=nf(twHi+10,0)+" rpm（越过 tw 禁转带）";
  else if(harmHit){
    for(var r2=40;r2<=180;r2+=10){var f3=r2/60, ok4=true;
      for(var k3=1;k3<=6;k3++){if(Math.abs(k3*fp-f3)<=bw){ok4=false;break}}
      if(ok4&&!(r2>=twLo&&r2<=twHi)){rec=r2+" rpm";break}
    }
  }
  txt+="<div class='note'>tw 禁转带 "+nf(twLo,0)+"~"+nf(twHi,0)+" rpm · 推荐转速 "+rec+" · 临界泵冲带 "+nf(loS,0)+"~"+nf(hiS,0)+" spm</div>";
  box.className="rbox"+(lvl==="warn"?" warnbox":"");
  box.innerHTML=txt;
  /* 扫描表 40~120 步 5 */
  var h="<tr><th>spm</th><th>fp Hz</th><th>主频入带</th><th>最近谐波差 Hz</th><th>谐波合拍</th></tr>";
  for(var s=40;s<=120;s+=5){
    var f4=s*nc/60, ib=(f4>=loS&&f4<=hiS);
    var hd=1e9,hk=1;
    for(var k4=1;k4<=6;k4++){var d3=Math.abs(k4*f4-fr); if(d3<hd){hd=d3;hk=k4}}
    var hh=(hd<=bw);
    var gray=(ib||hh)?' style="color:#888;background:#f4f4f4"':'';
    h+="<tr"+gray+"><td>"+s+"</td><td>"+nf(f4,3)+"</td><td>"+(ib?"入带":"—")+"</td><td>"+nf(hd,3)+"（"+hk+"阶）</td><td>"+(hh?"合拍":"—")+"</td></tr>";
  }
  setH("pc2tbl",h);
  window._pc2Last={fp:fp,fn:fn,bw:bw,loS:loS,hiS:hiS,inBand:inBand,harm:harm,harmHit:harmHit,recSpm:recSpm,dpR:dpR};
  return window._pc2Last;
}
function pc2Save(){ 
  if(!window._pc2Last){flash("pc2flash","先算再记");return}
  var v=window._pc2Last;
  ledger("pc2","泵冲避让：fp "+v.fp.toFixed(3)+" Hz vs fn "+v.fn.toFixed(3)+" Hz，"+(v.inBand?"主频入带":"主频带外")+(v.harmHit?("，"+v.harm+"次谐波合拍"):"")+(v.recSpm?("，推荐 "+v.recSpm+" spm"):""));
  flash("pc2flash","已记台账");
}

/* ============ v36 泡油-震击-倒扣时序表 sq ============ */
function n1(x){return nf(x,1)}
function n2(x){return nf(x,2)}
function so2Calc(){
  var box=document.getElementById("so2out"); if(!box)return null;
  var so=window._soLast||null, uk=window._ukLast||null;
  var stuck=gv("so2Stuck"),seg=gv("so2Seg"),perm=gv("so2Perm"),
      t1=(so&&so.tot>0)?so.tot:gv("so2T1"),
      mu=gv("so2Mu"),dp=gv("so2Dp"),od=gv("so2Od"),
      cost=gv("so2Cost"),day=gv("so2Day"),
      ww=(uk&&uk.ww>0)?uk.ww:gv("so2Ww"),
      cur=(uk&&uk.Fmin>0)?uk.Fmin:gv("so2Cur"),
      tgt=(uk&&uk.Fy>0)?uk.Fy:gv("so2Tgt");
  if(!(stuck>0&&seg>0&&perm>0&&t1>0&&mu>0&&dp>=0&&od>0&&cost>0&&day>0&&ww>0&&cur>0&&tgt>0)){
    box.innerHTML="参数不完整：请补齐卡点/段长/渗透率/黏度/压差/成本与力值。";
    setH("so2Tbl","");window._so2Last=null;return null;
  }
  var r=1+0.55*Math.sqrt(perm*t1/(15*mu));
  var eff=Math.min(1,r/1.6);
  var mc=3, Fd0=dp*od*seg*mc/2000;           /* 残存压差吸附力 kN（uk 卡同式） */
  var FdR=Fd0*(1-eff);
  var Fr=0.30*ww*Math.sin(Math.min(stuck,90)*0);  /* 井斜项由 uk 卡计入，此卡取 0 */
  var need=ww+Math.max(FdR,Fr);               /* 二次浸泡后解卡力需求 kN */
  var gainK=Fd0-FdR;                           /* 一轮泡油已省下的力 kN */
  var eff2=Math.min(1,eff+0.22);               /* 二次浸泡边际效率上限 */
  var after2=cur+Fd0*(eff2-eff)*1.0;           /* 续泡后可动用的解卡力增量口径 */
  var gap=tgt-cur;
  var mode,txt;
  if(cur>=tgt){mode=0;txt="一轮泡油后解卡力已达目标（"+n1(cur)+" ≥ "+n1(tgt)+" kN），可直接活动钻具尝试解卡，无需续泡。";}
  else if(after2>=tgt){
    var effNeed=eff+(tgt-cur)/Math.max(Fd0,0.01);
    var t2=t1*Math.max(0.3,(1-Math.log(Math.max(1-effNeed/1.0,0.05))/Math.LN2)) /2;
    t2=Math.min(Math.max(t2,t1*0.3),24-t1>0?24:24);
    mode=1;txt="解卡力缺口 "+n1(gap)+" kN，续二次浸泡可达标：预计再浸泡约 "+n1(t2)+" h（边际效率折至 "+n2(effNeed*100)+"%），续泡成本约 "+n1(cost*0.6+day*t2/24)+" 万元（补注段塞按六成本+日费计）。";
    window._so2Last={r:r,eff:eff,mode:mode,gap:gap,t2:t2,t1:t1};
  }else{
    mode=2;txt="解卡力缺口 "+n1(gap)+" kN 超出二次浸泡边际能力（续泡后约 "+n1(after2)+" kN 仍 < 目标 "+n1(tgt)+" kN）——转震击/倒扣链（sq 卡时序），继续浸泡只增加时效不改变结局。";
    window._so2Last={r:r,eff:eff,mode:mode,gap:gap,t2:0,t1:t1};
  }
  var src=(so?"浸泡时长取 so 卡 tot=" +n1(so.tot)+"h；":"浸泡时长用手填 "+n1(t1)+"h（so 卡未算）；")
        +(uk?"力值链取 uk 卡 Fmin="+n1(uk.Fmin)+"/Fy="+n1(uk.Fy)+"kN。":"力值链用手填回退值。");
  box.innerHTML='<div class="rbox '+(mode===0?"ok":(mode===1?"warn":"bad"))+'">'+txt+'</div>'
    +'<p style="font-size:12px;color:#999">渗吸当量 r='+n2(r)+'（一轮 '+n1(t1)+' h），效率折减 eff='+n2(eff*100)+'%；残存压差力 Fd&prime;='+n1(FdR)+' kN（原 '+n1(Fd0)+' kN，省下 '+n1(gainK)+' kN）；二次浸泡后解卡力需求 '+n1(need)+' kN。'+src+'</p>';
  var rows='<tr><th>浸泡轮次</th><th>累计时长 h</th><th>渗吸当量 r</th><th>效率 %</th><th>残存压差力 kN</th><th>解卡力可用 kN</th><th>对照目标</th></tr>';
  var mk=[0.5,1,1.5,2,2.5], i2;
  for(i2=0;i2<mk.length;i2++){
    var tt=t1*mk[i2];
    var rr=1+0.55*Math.sqrt(perm*tt/(15*mu));
    var ee=Math.min(1,rr/1.6);
    var fd=dp*od*seg*mc/2000*(1-ee);
    var av=cur+Fd0*(ee-eff);
    if(av> tgt)av=tgt;
    var ok=av>=tgt;
    rows+='<tr'+(ok?'':' style="color:#777"')+'><td>第'+(i2<2?i2+1:mk[i2])+'轮</td><td>'+n1(tt)+'</td><td>'+n2(rr)+'</td><td>'+n1(ee*100)+'</td><td>'+n1(fd)+'</td><td>'+n1(av)+'</td><td>'+(ok?'达标':'不足')+'</td></tr>';
  }
  setH("so2Tbl",rows);
  if(!window._so2Last)window._so2Last={r:r,eff:eff,mode:mode,gap:gap,t2:0,t1:t1};
  return {r:r,eff:eff,mode:mode,gap:gap};
}
function so2Save(){
  var v=window._so2Last; if(!v){flash("so2flash","先完成计算");return}
  ledger("泡油效率：r="+n2(v.r)+" eff="+n1(v.eff*100)+"% 模式"+v.mode+" 缺口"+n1(v.gap)+"kN");
  flash("so2flash","已记入台账");
}
function sqCalc(){
  var box=document.getElementById("sqout");if(!box)return;
  var el=document.activeElement;
  var stv=gv("sqStuck");
  if(!(stv>0)){
    var auto=(window.lastSt&&lastSt.L>0)?lastSt.L:1800;
    var f=document.getElementById("sqStuck");
    if(f&&(!el||f!==el)&&!(parseFloat(f.value)>0))f.value=nf(auto,0);
    stv=auto;
  }
  var so=gv("sqSo");
  if(!(so>0)){
    so=(window._soLast&&_soLast.tot>0)?_soLast.tot:6;
    var f2=document.getElementById("sqSo");
    if(f2&&(!el||f2!==el)&&!(parseFloat(f2.value)>0))f2.value=nf(so,1);
  }
  var av=gv("sqAv");
  if(!(av>0)){
    av=(window._jtLast&&_jtLast.avail>0)?_jtLast.avail:100;
    var f3=document.getElementById("sqAv");
    if(f3&&(!el||f3!==el)&&!(parseFloat(f3.value)>0))f3.value=nf(av,0);
  }
  var need=gv("sqNeed");
  if(!(need>0)){
    need=(window._ukLast&&_ukLast.Fmin>0)?_ukLast.Fmin:120;
    var f4=document.getElementById("sqNeed");
    if(f4&&(!el||f4!==el)&&!(parseFloat(f4.value)>0))f4.value=nf(need,0);
  }
  var hold=gv("sqHold")||0,back=gv("sqBack")||18,cost=gv("sqCost")||12,pr=Math.min(Math.max(gv("sqPr")||55,1),99);
  var jet=av>=need;
  var tSo=so+hold,tJt=1.5;
  var exp,txt="";
  if(jet)exp=tSo+tJt+(100-pr)/100*back;
  else exp=tSo+back;
  var expCost=exp/24*cost;
  var direct=tSo+back;
  if(jet){
    txt='<div class="ok">震击可行：可用 '+nf(av,1)+' t ≥ 所需 '+nf(need,1)+' t。期望总工时 '+nf(exp,1)+' h（泡油段 '+nf(tSo,1)+' + 震击 '+nf(tJt,1)+' + 失败转倒扣加权 '+nf((100-pr)/100*back,1)+' h），期望费用 '+nf(expCost,1)+' 万元。震击窗口建议在浸泡中后段执行（渗吸置换泥饼未干时效果最好）。</div>';
  }else{
    txt='<div class="warn">震击不可行：可用 '+nf(av,1)+' t ＜ 所需 '+nf(need,1)+' t（差 '+nf(need-av,1)+' t）。直接走倒扣侧钻，总工时 '+nf(direct,1)+' h、费用约 '+nf(direct/24*cost,1)+' 万元。若泡油能把压差卡分量降下来（查卡点决策卡：ΔP 每降 1MPa 省力），再评估转震击的价值。</div>';
  }
  txt+='<div class="mut">期望工时对照：震击路线 '+nf(exp,1)+' h vs 直接倒扣 '+nf(direct,1)+' h，'+(jet&&exp<direct?'震击路线省 '+nf(direct-exp,1)+' h':(jet?'震击路线不省（成功率偏低）——先把压差力泡小再打':'无震击选项'))+'。卡点 '+nf(stv,0)+' m。</div>';
  setH("sqout",txt);
  var rows=[],t=0;
  function seg(name,hrs,note,cls){rows.push({n:name,t0:t,t1:t+hrs,h:hrs,note:note||"",cls:cls||""});t+=hrs;}
  seg("T0 泡油挤注",0.5,"按泡油卡程序泵入段塞","");
  seg("浸泡渗吸",so,"至泡油卡 T总 口径","");
  seg("候置观察",hold,"观察悬重/扭矩松动","");
  if(jet){
    seg("对接震击器+震击尝试",tJt,"可用 "+nf(av,1)+" t ≥ 所需 "+nf(need,1)+" t","");
    seg("震击成功→解卡恢复",1,"按 "+nf(pr,0)+"% 概率","");
    seg("（失败分支）倒扣+侧钻准备",back,"按 "+nf(100-pr,0)+"% 概率加权计入期望","warn");
  }else{
    seg("震击放弃判定",0.5,"可用力不足，直接转倒扣","warn");
    seg("倒扣+侧钻准备",back,"倒扣点选卡点以上第一个接头","warn");
  }
  var th="<tr><th>#</th><th>阶段</th><th>起 h</th><th>止 h</th><th>历时 h</th><th>说明</th></tr>",rb="";
  for(var i2=0;i2<rows.length;i2++){var r=rows[i2];
    rb+='<tr'+(r.cls?' class="'+r.cls+'"':'')+'><td>'+(i2+1)+'</td><td>'+r.n+'</td><td>'+nf(r.t0,1)+'</td><td>'+nf(r.t1,1)+'</td><td>'+nf(r.h,1)+'</td><td>'+r.note+'</td></tr>';
  }
  setT("sqTbl",th+rb);
  window._sqLast={stuck:stv,exp:exp,jet:jet,expCost:expCost,tSo:tSo};
}
function sqSave(){
  var x=window._sqLast;if(!x){flash("sqout","先重算");return;}
  ledger("泡油-震击-倒扣时序","卡点"+nf(x.stuck,0)+"m，期望工时"+nf(x.exp,1)+"h，"+(x.jet?"震击路线":"倒扣侧钻"));
}

/* ================= 卡点解卡 ================= */
/* 伸长法定卡点（拉曼公式，现场口径，量纲推导）：
   ΔL=F·L/(E·A)。取 F(kgt)、E(kg/cm²)=GPa×10200、A(cm²)、L与ΔL同单位：
   L(cm)=ΔL(cm)·E·A/F(kg)，F(t)×1000→kg；L(m)=ΔL·E·A/(F·1000)÷100 */
var lastSt=null;
function stCalc(){
  var W0=gv("stW0"),W1=gv("stW1"),dL=gv("stDL"),G=gv("stE")||206,A=gv("stA"),lw=gv("stW")||50.5,rho=gv("stRho")||1.3;
  var F=(isFinite(W0)&&isFinite(W1))?W1-W0:NaN;
  document.getElementById("stF").textContent=nf(F,1);
  if(!(F>0&&dL>0&&A>0)){flash("stflash","检查：提拉差/伸长量/截面积");lastSt=null;return null}
  var E=G*10200; // kg/cm²
  var L=dL*E*A/(F*1000)/100;
  document.getElementById("stL").textContent=nf(L,0);
  var bf=1-rho/7.85,chk=lw*L*bf/1000;
  document.getElementById("stChk").textContent=nf(chk,1);
  var yieldT=233;
  document.getElementById("stSafe").innerHTML=F<=0.9*yieldT?'<span class="ok">安全（≤0.9×屈服 '+nf(0.9*yieldT,0)+' t）</span>':'<span class="warn">超 0.9×屈服，防拉断！</span>';
  var tip="";
  if(isFinite(W0)&&W0>0){var diff=W0-chk;
    tip=diff>8?"校核：提拉前悬重比卡点浮重高 "+nf(diff,1)+" t，卡点可能在更深处或井壁摩阻大，请复核线重/卡点深度。":"";
    if(diff<-8)tip="校核：卡点浮重大于悬重，检查截面积/线重取值。";}
  if(tip)flash("stflash",tip);
  lastSt={L:L,F:F,chk:chk,dL:dL};
  return lastSt;
}
var SK_ADV={qm:"清水+0.5~1% 润滑剂：适用砂岩滤饼卡，快速低成本；浸泡 12~24 h。",br:"饱和盐水+解卡剂（OS-2 类 2~3%）：适用盐层/泥岩水化卡；注意密度与压稳平衡。",oil:"泡油（原油/柴油+润滑剂）：滤饼油性卡效果好；注意环保要求与井控（油气侵入假象）。",clay:"低固相膨润土解卡液：井壁不稳井段兼顾防塌；浸泡 24~48 h。"};
var lastSk=null;
function skCalc(){
  var D=gv("skD"),d=gv("skd"),seg=gv("skSeg"),K=gv("skK")||1.3;
  if(!(D>0&&d>0&&seg>0)){flash("skflash","检查井眼/钻具/井段");return null}
  var V=0.785*(D*D-d*d)/1e6*seg*K;
  document.getElementById("skV").textContent=nf(V,1);
  var ty=document.getElementById("skType").value;
  document.getElementById("skAdv").innerHTML="段塞体积 <b>"+nf(V,1)+"</b> m³";
  document.getElementById("skAdv2").textContent=SK_ADV[ty];
  lastSk={V:V,ty:ty,seg:seg,name:document.getElementById("skType").selectedOptions[0].textContent};
  var ve=document.getElementById("skvVol"); if(ve)ve.value=nf(V,1);
  skvCalc();
  return lastSk;
}


/* ===================== Part 3 ===================== */

/* ================= 井控压井 ================= */
var lastKl=null;
function klCalc(){
  var TVD=gv("klTVD"),rho=gv("klRho"),sidpp=gv("klPp"),sicp=gv("klPc"),
      plow=gv("klPlow"),qk=gv("klQk")||1,kadd=gv("klK")||0.08,ann=gv("klAnn")||0;
  if(!(TVD>0&&rho>0&&isFinite(sidpp))){flash("klflash","检查垂深/密度/立压");lastKl=null;return null}
  vWarn("klflash",[{id:"klRho",label:"原浆密度",lo:1.0,hi:2.5,unit:" g/cm³"},{id:"klTVD",label:"垂深",lo:100,hi:12000,unit:" m"},{id:"klPlow",label:"低泵速压耗",lo:0,hi:30,unit:" MPa"},{id:"klK",label:"安全附加值",lo:0,hi:0.3,unit:" g/cm³"}]);
  var Pp=sidpp+0.0098*rho*TVD;                       // 地层压力 MPa
  var rk=Pp/(0.0098*TVD)+kadd;                       // 压井密度
  var plowK=plow*qk*qk;                              // 低泵速实测压耗折算至压井排量（平方律 SCR=plow·qk²）
  var pk=sidpp+plowK;                                // 初始循环立压 ICP=SIDPP+折算循环压耗
  var pf=plowK*rk/Math.max(rho,1e-6);                 // 终了循环立压 FCP=折算SCR×ρk/ρm
  var vol=1.5*ann;
  var bar=(rk>rho&&rk<1.47)?vol*(rk-rho)/(1.47-rk):0; // 储备加重冗余估算
  setT("klPP",nf(Pp,1));setT("klRK",nf(rk,3));setT("klPi",nf(pk,1));setT("klPf",nf(pf,1));
  setT("klVol",nf(vol,1));setT("klBar",nf(bar,1));
  lastKl={Pp:Pp,rk:rk,pk:pk,pf:pf,vol:vol,sidpp:sidpp,sicp:sicp,TVD:TVD,rho:rho,plow:plow,plowK:plowK,qk:qk};
  klChart();
  k2Calc();
  return lastKl;
}
function setT(id,v){var e=document.getElementById(id);if(e)e.textContent=v}
/* 工程法立压/套压跟踪参考点（简化：套压三角包络，立压分段递减） */
function klChart(){
  var k=lastKl; if(!k)return;
  var rows=[],N=20;
  var pKick=k.sidpp+(k.plowK!==undefined?k.plowK:k.plow); // ICP=SIDPP+折算SCR（k.plowK 由 klCalc 按 qk² 折算）
  var pKill=(k.plowK!==undefined?k.plowK:k.plow)*k.rk/Math.max(k.rho,1e-6); // FCP=折算SCR×ρk/ρm
  var sMax=Math.max(k.sicp,k.sidpp)+(k.plow*0.3);// 套压峰值近似
  for(var i=0;i<=N;i++){
    var p=i/N;
    var si;
    if(p<=0.5){ // 重浆行至环空底：钻柱内混合段线性过渡
      si=k.sidpp+pKick*0+pKill*p/0.5+ (pKick-pKill)*(1-p/0.5);
      si=pKill+(pKick-pKill)*(1-p/0.5);
    }else{ // 环空返出段：继续缓降至终了
      si=pKill;
    }
    var ca=p<=0.45? k.sidpp+(sMax-k.sidpp)*(p/0.45) : sMax*(1-(p-0.45)/0.55);
    rows.push([Math.round(p*100),si.toFixed(1),Math.max(ca,0).toFixed(1)]);
  }
  var iMax=Math.max(pKick,sMax)*1.15;
  var pi=rows.map(function(r,i){return (i/N*100).toFixed(1)+","+(100-r[1]/iMax*100).toFixed(1)}).join(" ");
  var ps=rows.map(function(r,i){return (i/N*100).toFixed(1)+","+(100-r[2]/iMax*100).toFixed(1)}).join(" ");
  var html="<table><tr><th>进度 %</th><th>立压 MPa</th><th>套压 MPa(包络近似)</th></tr>"
    +rows.map(function(r){return "<tr><td>"+r[0]+"</td><td>"+r[1]+"</td><td>"+r[2]+"</td></tr>"}).join("")+"</table>";
  html+='<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="width:100%;height:200px;background:#fff;border:1px solid #ddd;margin-top:6px">'
    +'<line x1="0" x2="100" y1="75" y2="75" stroke="#eee"/><line x1="0" x2="100" y1="50" y2="50" stroke="#eee"/><line x1="0" x2="100" y1="25" y2="25" stroke="#eee"/>'
    +'<polyline points="'+pi+'" fill="none" stroke="#4f81bd" stroke-width="1.6"/>'
    +'<polyline points="'+ps+'" fill="none" stroke="#c0504d" stroke-width="1.4" stroke-dasharray="3,2"/>'
    +'<text x="2" y="7" font-size="6" fill="#4f81bd">立压</text><text x="12" y="7" font-size="6" fill="#c0504d">套压（简化包络，实际按关井立套压动态读取）</text>'
    +'<text x="2" y="97" font-size="5" fill="#888">横轴：压井总泵入量百分比</text></svg>';
  setH("klchart",html);
}
function setH(id,h){var e=document.getElementById(id);if(e)e.innerHTML=h}
function klSave(){
  var k=lastKl||klCalc(); if(!k){flash("klflash","先计算");return}
  ledger("压井","SIDPP "+nf(k.sidpp,1)+"/SICP "+nf(k.sicp,1)+" MPa → ρk "+nf(k.rk,3)+"，初始立压 "+nf(k.pk,1)+"、终了 "+nf(k.pf,1)+" MPa，需浆 "+nf(k.vol,1)+" m³");
  flash("klflash","已记台账");
}

/* ================= 套管程序 ================= */
var CS_TYPES=["表层套管","技术套管","油层套管","尾管"];
function csRows(){var w=W();if(!w.cs)w.cs=[{t:"技术套管",dia:244.5,shoe:2000,wt:64.64,grade:"J55",wall:8.94}];return w.cs}
function gradeYS(g){return ({J55:379,K55:379,N80:553,L80:553,P110:758,Q125:862})[String(g).toUpperCase()]||379}
/* ================= 套管强度校核 v6：API 5C5/5C3 三工况 ================= */
var lastStn=null;
function stnRows(){return W().stn}
function renderSTN(){
  var t=document.getElementById("sttbl"); if(!t)return;
  var r=stnRows();
  var h="<tr><th>层次</th><th>外径 mm</th><th>壁厚 mm</th><th>钢级</th><th>螺纹</th><th>线重 kg/m</th><th>下深 m</th><th>抗挤 MPa</th><th>操作</th></tr>";
  r.forEach(function(c,i){
    h+="<tr><td class='inpc'><input data-sc='"+i+"' data-f='t' value='"+esc(c.t)+"'></td>"
     +"<td class='inpc'><input data-sc='"+i+"' data-f='dia' type='number' step='0.1' value='"+c.dia+"'></td>"
     +"<td class='inpc'><input data-sc='"+i+"' data-f='wall' type='number' step='0.01' value='"+c.wall+"'></td>"
     +"<td class='inpc'><input data-sc='"+i+"' data-f='grade' value='"+esc(c.grade)+"'></td>"
     +"<td class='inpc'><select data-sc='"+i+"' data-f='conn'><option"+("BUTC"===c.conn?" selected":"")+">BUTC</option><option"+("特殊间隙"===c.conn?" selected":"")+">特殊间隙</option><option"+("API"===c.conn?" selected":"")+">API</option></select></td>"
     +"<td class='inpc'><input data-sc='"+i+"' data-f='wt' type='number' step='0.1' value='"+c.wt+"'></td>"
     +"<td class='inpc'><input data-sc='"+i+"' data-f='shoe' type='number' step='1' value='"+c.shoe+"'></td>"
     +"<td class='inpc'><input data-sc='"+i+"' data-f='pCollapse' type='number' step='0.1' value='"+((c.pCollapse===undefined||c.pCollapse===null)?"":c.pCollapse)+"' placeholder='留空=估算'></td>"
     +"<td><button class='btn red sm' data-act='stndel' data-i='"+i+"'>删</button></td></tr>";
  });
  if(!r.length)h+="<tr><td colspan='9' class='mut'>点“＋加一段”录入套管段。</td></tr>";
  t.innerHTML=h;
}
function connEff(c){if(c==="BUTC")return 0.80;if(c==="特殊间隙")return 0.64;return 0.55}
var SIG_U={"J55":517,"K55":517,"N80":689,"L80":689,"C90":689,"T95":689,"P110":758,"Q125":862};
var SI_I=1.125, SI_C=1.125;
function collapseAPI(D,t,yMPa){
  if(!(D>0&&t>0))return 0;
  var x=D/t,yp=(yMPa||379)*145.0377,psi=0;
  if(x<=15.33){psi=2*yp*(x-1)/(x*x);}
  else if(x<=40.55){
    var A=2.8762+0.10679e-4*yp+0.21301e-10*yp*yp-0.53132e-16*yp*yp*yp;
    var B=0.026233+0.50609e-6*yp;
    var C=-465.93+0.030867*yp-0.10483e-7*yp*yp+0.36989e-13*yp*yp*yp;
    psi=yp*(A/x-B)-C;
  }else{psi=46.95e6/(x*Math.pow(x-1,2));}
  return Math.max(0,psi*0.00689476);
}
function pcCollapse(c){return collapseAPI(c.dia,c.wall,gradeYS(c.grade)||379);}
function stnModel(){
  var r=stnRows().slice().sort(function(a,b){return a.shoe-b.shoe});
  if(!r.length){setH("stnvtbl","<tr><td class='mut'>先添加套管段</td></tr>");setH("stnout","<div class='rbox mut'>先添加套管段</div>");setH("stnvdet","");lastStn=null;return null}
  var pf=gv("spPform")||0,tvd=gv("spTvd")||3000,h2s=gv("spH2s")||0;
  var liq=gv("spLiq"),pti=gv("spPti"),frac=gv("spFrac")||0;
  var annP=gv("spAnnP")||0,mud=gv("spMud")||1.5,dp=gv("spDp")||0;
  var acc=(gv("spAcc")||12)/100,hook=gv("spHook")||250;
  var acid=h2s>=0.3;
  var Si=SI_I*(acid?1.1:1.0), Sc=SI_C, St=1.1+acc;
  var pcoef=tvd>0?pf/(0.0098*tvd):0;
  // —— 最大内压载荷（产层压力工况统一作用到各层）——
  var cases=[["产层压力+气柱置换至井口",pf]];
  if(liq&&liq>0)cases.push(["试压后排空至液面 "+nf(liq,0)+" m",pf-0.0098*mud*liq]);
  if(pti&&pti>0)cases.push(["最大关井油压 "+nf(pti,1)+" MPa",pti]);
  if(frac>0)cases.push(["酸压/压裂附加 "+nf(frac,1)+" MPa",frac]);
  var pInt=0,pIntName="";
  cases.forEach(function(x){if(x[1]>pInt){pInt=x[1];pIntName=x[0]}});
  // —— 外挤：对每层鞋深取最危险内空工况 ——
  function pExtAt(shoe){
    var best=0,bn="";
    var c1=0.0098*mud*shoe; // 内全空（诱喷/放喷后泄空到底）
    if(c1>best){best=c1;bn="内全空"}
    if(dp>0&&shoe>dp){var c2=0.0098*mud*shoe-(0.0098*mud*dp+0.0098*0.05*(shoe-dp));if(c2>best){best=c2;bn="泄空至 "+nf(dp,0)+" m"}}
    var c4=0.0098*mud*shoe-(0.0098*0.05*shoe); // 产层气灌满管柱
    if(c4>best){best=c4;bn="管柱气侵全空"}
    return [Math.max(0,best),bn];
  }
  var rowsH="<tr><th>层次/规范</th><th>设计内压 MPa</th><th>抗内压 额定/需求</th><th>外挤载荷 MPa</th><th>抗挤 许用/需求</th><th>双向应力校核</th><th>上提 需求/许用 t</th><th>悬重/钻机 t</th><th>结论</th></tr>";
  var det=[],topF=0,prev=0,allOk=true,maxExt=0,out=[];
  r.forEach(function(c,i){
    var y=gradeYS(c.grade)||379,u=SIG_U[String(c.grade).toUpperCase()]||517;
    var D=c.dia,t=c.wall,eff=connEff(c.conn);
    var piBody=0.875*y*2*t/D;
    var piConn=piBody*eff;
    var piRate=Math.min(piBody,piConn);
    var piAllow=piRate/Si;
    var thin=(t/D)<0.0667;
    var piUse=(tvd>=c.shoe-1)?pInt:0.0098*mud*c.shoe;
    var ext=pExtAt(c.shoe),pExt=ext[0],extName=ext[1];
    if(annP>0&&c.shoe>annP)pExt+=0; // 环空返吐抬高外液柱：已含于内全空工况，此处仅提示
    maxExt=Math.max(maxExt,pExt);
    var pcRate=(c.pCollapse&&c.pCollapse>0)?c.pCollapse:pcCollapse(c);
    var seg=c.shoe-prev;topF+=c.wt*seg*BF(mud)/1000;prev=c.shoe;
    var Ax=topF*9.80665; // kN
    var Acm=Math.PI*(D-t)*t/100; // cm2
    var sigA=Math.min(Ax/(Acm*10),0.875*y); // MPa
    var ratio=Math.min(sigA/y,0.999);
    var kb=Math.sqrt(1-0.75*ratio*ratio)-0.5*ratio;
    var pcBi=pcRate*kb;
    var pcAllow=pcBi/Sc;
    var tenBody=0.875*y*Acm/1000; // t
    var tenAllow=Math.min(tenBody,tenBody*eff)*0.9/St;
    var tripDemand=topF*(1+acc);
    var issues=[];
    if(piUse>piAllow){issues.push("内压 "+nf(piUse,1)+">"+nf(piAllow,1)+" MPa");allOk=false}
    if(pExt>pcAllow){issues.push("外挤 "+nf(pExt,1)+">"+nf(pcAllow,1)+" MPa");allOk=false}
    var biaOK=sigA<=0.875*y;
    if(!biaOK){issues.push("双轴 σA 超限");allOk=false}
    if(tripDemand>tenAllow){issues.push("上提超许用");allOk=false}
    if(topF>hook*0.8){issues.push("悬重超钻机80%");allOk=false}
    var estCol=(c.pCollapse&&c.pCollapse>0)?"":"（5C3值未填：估算）";
    rowsH+="<tr><td style='text-align:left'>"+esc(c.t)+" Φ"+nf(D,1)+"/"+esc(c.grade)+"/"+nf(t,2)+"mm/"+esc(c.conn)+(thin?" <span class='mut'>t/D薄壁</span>":"")+"</td>"
     +"<td>"+nf(piUse,1)+"</td>"
     +"<td class='"+(piUse>piAllow?"warn":"")+"'>"+nf(piRate,1)+" / "+nf(piUse*Si,1)+"</td>"
     +"<td>"+nf(pExt,1)+"<span class='mut'>（"+extName+"）</span></td>"
     +"<td class='"+(pExt>pcAllow?"warn":"")+"'>"+nf(pcAllow,1)+" / "+nf(pExt,1)+estCol+"</td>"
     +"<td class='"+(biaOK?"":"warn")+"'>σA "+nf(sigA,0)+" / 0.875σy "+nf(0.875*y,0)+"；kb "+nf(kb,2)+"</td>"
     +"<td class='"+(tripDemand>tenAllow?"warn":"")+"'>"+nf(tripDemand,0)+" / "+nf(tenAllow,0)+"</td>"
     +"<td>"+nf(topF,0)+" / "+nf(hook*0.8,0)+"</td>"
     +"<td>"+(issues.length?"<span class='warn'>不合格："+issues.join("；")+"</span>":"<span class='ok'>三工况通过</span>")+"</td></tr>";
    det.push("<p class='formula'><b>"+esc(c.t)+"</b>：抗内压管体 "+nf(piBody,1)+"、连接 "+nf(piConn,1)+" MPa，除 Si "+nf(Si,3)+" → 许用 "+nf(piAllow,1)+"；抗挤额定 "+nf(pcRate,1)+estCol+"，双向折减 kb "+nf(kb,2)+" 除 Sc "+nf(Sc,3)+" → 许用 "+nf(pcAllow,1)+"；上提 "+nf(tripDemand,0)+" t vs 许用 "+nf(tenAllow,0)+" t（St "+nf(St,2)+"）。</p>");
    out.push({c:c,piUse:piUse,piAllow:piAllow,pExt:pExt,pcAllow:pcAllow,sigA:sigA,trip:tripDemand,tenAllow:tenAllow,ok:!issues.length});
  });
  setH("stnvtbl",rowsH);
  var pcls=pcoef>1.9?"异常高压":(pcoef<0.9?"注意压差窗口":"正常~高压");
  setH("stnout",
    "<div class='rbox'>地层压力系数 <b>"+nf(pcoef,2)+"</b>（"+pcls+"）</div>"
   +"<div class='rbox'>最大内压工况：<b>"+esc(pIntName||"液柱")+"</b> "+nf(pInt,1)+" MPa"+(acid?" <span class='warn'>H₂S 酸性 Si=1.24</span>":"")+"</div>"
   +"<div class='rbox'>最大外挤 <b>"+nf(maxExt,1)+"</b> MPa（鞋深最危险点）</div>"
   +"<div class='rbox'>综合结论 "+(allOk?"<span class='ok'>全部通过</span>":"<span class='warn'>存在不合格层，见红字</span>")+"</div>");
  setH("stnvdet",det.join(""));
  lastStn={rows:out,coef:pcoef,pInt:pInt,pIntName:pIntName,maxExt:maxExt,ok:allOk,acid:acid,Si:Si};
  return lastStn;
}
function stnCalc(){var r=stnModel();flash("stnflash",r?"已按 API 三工况校核":"先添加套管段");return r}
function stnSave(){
  var r=lastStn||stnModel(); if(!r){flash("stnflash","先计算");return}
  var bad=r.rows.filter(function(o){return !o.ok}).map(function(o){return o.c.t});
  ledger("套管强度","API三工况：Si "+nf(r.Si,3)+(r.acid?"(H₂S)":"")+"，最大内压 "+nf(r.pInt,1)+" MPa（"+(r.pIntName||"液柱")+"），最大外挤 "+nf(r.maxExt,1)+" MPa，压力系数 "+nf(r.coef,2)+"；"+(bad.length?"<span class='warn'>不合格层："+bad.join("、")+"</span>":"全部通过"));
  flash("stnflash","已记台账");
}
function stnXls(){
  var r=lastStn||stnModel(); if(!r){flash("stnflash","先计算");return}
  var inner="<table>"
   +row2("井号",esc(W().name))
   +row2("校核口径","API 5C5 设计系数：抗内压 Si="+nf(r.Si,3)+"（含酸性修正）；抗挤 Sc=1.125；双向应力 von Mises 折减")
   +row2("地层压力系数",nf(r.coef,2))
   +row2("最大内压工况",esc(r.pIntName||"液柱")+" "+nf(r.pInt,1)+" MPa")
   +row2("最大外挤载荷",nf(r.maxExt,1)+" MPa")
   +row2("综合结论",r.ok?"全部通过":"存在不合格层")
   +"</table>"
   +document.getElementById("stnvtbl").outerHTML
   +"<p>抗挤强度未填层为屈服坍塌估算值；正式以院内套管强度设计软件与设计书批复为准。生成时间 "+stamp()+"</p>";
  dl("套管三工况校核单_"+W().name+".xls",xlsWrap("套管强度三工况校核单（API 5C5/5C3）",inner),"application/vnd.ms-excel");
}
document.addEventListener("input",function(e){
  var el=e.target, k=el.dataset&&el.dataset.sc;
  if(k===undefined||k==="")return;
  var row=stnRows()[Number(k)]; if(!row)return;
  var f=el.dataset.f, v=(f==="t"||f==="grade"||f==="conn")?el.value:parseFloat(el.value);
  row[f]=isNaN(v)?el.value:v; save();
});
function renderCS(){
  var t=document.getElementById("cstbl"),r=csRows();
  var h="<tr><th>层次</th><th>外径mm</th><th>下深/鞋深m</th><th>单位重量kg/m</th><th>钢级</th><th>壁厚mm</th><th>操作</th></tr>";
  r.forEach(function(c,i){
    h+="<tr><td class='inpc'><select data-c='"+i+"' data-f='t'>"+CS_TYPES.map(function(x){return "<option"+(x===c.t?" selected":"")+">"+x+"</option>"}).join("")+"</select></td>"
     +"<td class='inpc'><input data-c='"+i+"' data-f='dia' type='number' value='"+c.dia+"'></td>"
     +"<td class='inpc'><input data-c='"+i+"' data-f='shoe' type='number' value='"+c.shoe+"'></td>"
     +"<td class='inpc'><input data-c='"+i+"' data-f='wt' type='number' step='0.01' value='"+c.wt+"'></td>"
     +"<td class='inpc'><input data-c='"+i+"' data-f='grade' value='"+esc(c.grade)+"' style='width:64px'></td>"
     +"<td class='inpc'><input data-c='"+i+"' data-f='wall' type='number' step='0.01' value='"+c.wall+"'></td>"
     +"<td><button class='btn red sm' data-act='csdel' data-i='"+i+"'>删</button></td></tr>";
  });
  t.innerHTML=h;
  csCalc();
}
function csCalc(){
  var mud=gv("csmud")||1.3,mudin=gv("csin")||0,gcoef=gv("csg")||1.35;
  var r=csRows().slice().sort(function(a,b){return a.shoe-b.shoe});
  if(!r.length)return;
  var rhoS=7.85,totalF=0;
  r.forEach(function(c,i){
    var prev=i>0?r[i-1].shoe:0;
    totalF+=c.wt*(c.shoe-prev)*(1-mud/rhoS)/1000;
  });
  var last=r[r.length-1];
  var hangF=last.wt*(last.shoe-(r.length>1?r[r.length-2].shoe:0))*(1-mud/rhoS)/1000;
  var H=last.shoe;
  var pColl=Math.max(0,(0.0098*mud*H)-(0.0098*mudin*H))+ (last.t.indexOf("表层")>=0?3:last.t.indexOf("技")>=0?1.4:0.05);
  var pInt=Math.max(0,0.0098*mud*H-0.0098*(gcoef-0.1)*H); // 管内空、外有地层压力裕度工况简化
  setT("csW",nf(totalF,1));setT("csWh",nf(hangF,1));
  setT("csCollapse",nf(pColl,1));setT("csPint",nf(pInt,1));
  var chk="";
  r.forEach(function(c){
    var ys=gradeYS(c.grade)*0.875;
    var D=c.dia,t=c.wall;
    var resT=ys*Math.PI*(D-t)*t/1000;                     // 管体抗拉 t
    var burst=2*t*0.875*gradeYS(c.grade)/D/1.125;          // Barlow 抗内压 MPa，除设计系数 Si=1.125
    var colOk=2*t/(D)*ys*0.7;                              // 弹性抗挤近似 MPa
    var bad=[];
    if(colOk<pColl)bad.push("抗挤不足（≈"+nf(colOk,1)+"＜"+nf(pColl,1)+" MPa）");
    if(burst<pInt)bad.push("抗内压不足（≈"+nf(burst,1)+"＜"+nf(pInt,1)+" MPa）");
    if(resT<totalF*2)bad.push("管体抗拉 "+nf(resT,0)+" t，注意下入悬重安全系数");
    chk+="<div class='rbox'>"+esc(c.t)+" "+nf(c.dia,1)+"mm/"+esc(c.grade)+"："
      +(bad.length?"<span class='warn'>"+bad.join("；")+"</span>":"<span class='ok'>粗校通过</span>")+"</div>";
  });
  setH("cschk",chk);
  lastCs={totalF:totalF,hangF:hangF,pColl:pColl,pInt:pInt,list:r};
}
var lastCs=null;
function csSave(){
  if(!lastCs){flash("csflash","先计算");return}
  ledger("套管","下入总浮重 "+nf(lastCs.totalF,1)+" t；鞋深外挤工况 "+nf(lastCs.pColl,1)+" MPa、内压工况 "+nf(lastCs.pInt,1)+" MPa；层次 "+lastCs.list.map(function(c){return c.t+"@"+nf(c.shoe,0)+"m"}).join("、"));
  flash("csflash","已记台账");
}


/* ============ v11 套管下入校核 ============ */
var E_STEEL=2.07e11;
var lastUa=null;
function uaCalc(){
  var r=csRows().slice().sort(function(a,b){return a.shoe-b.shoe});
  if(!r.length){setH("uavtbl","<tr><td class='mut'>先在上方录入套管程序</td></tr>");setH("uaout","");setH("uadet","");lastUa=null;return null}
  var mud=gv("csmud")||1.3, kop=gv("uaKop")||0, mu=gv("uaMu")||0.3,
      clay=gv("uaClay")||0, psi=(gv("uaPsi")>0&&gv("uaPsi")<=1)?gv("uaPsi"):0.95,
      mode=document.getElementById("uaMode").value, thrust=gv("uaThrust")||0,
      St=gv("uaSt")||1.6, stage=gv("uaStage")||0, h=30;
  var maxInc=0, rows=[], nWarn=0;
  r.forEach(function(c,i){
    var D=c.dia, t=c.wall, Di=D-2*t, ys=gradeYS(c.grade);
    var A=0.785*(D*D-Di*Di);                      // 截面积 mm²
    var Pbody=0.875*ys*A/1000;                    // 管体屈服抗拉 t
    var Pall=Pbody;                               // 标称抗拉近似=管体（无连接数据，偏保守）
    var limit=mode==="free"?0:(mode==="rot"?0.5*Pbody:0.9*Pbody);
    var F=0, prevShoe=i>0?r[i-1].shoe:0, incPrev=0;   // F>0 表示需下推力
    for(var s=prevShoe;s<c.shoe;s+=h){
      var inc=Math.min(90, kop*s/30);             // 倾角（与铅垂夹角）随深度按平均造斜率递增
      if(c.t.indexOf("表层")>=0)inc=0;            // 表层按直井
      incPrev=inc;
      var wl=c.wt*(1-mud/7.85)/1000;              // 浮重 t/m
      var k=(clay>0&&s>=clay)?1/psi:1;            // 软泥段摩阻放大（ψ折减效率）
      var Lseg=Math.min(h,c.shoe-s);
      var rd=inc*Math.PI/180;
      F=F+wl*Lseg*(k*mu*Math.cos(rd)-Math.sin(rd)); // 井深系数法：F=ΣW浮(μk·cosθ−sinθ)ΔL，θ与铅垂夹角；直井→0，增斜趋负(需下压)
    }
    if(mode==="free")F*=1; else F*=0.97;          // 旋转/顶推微降轴向需求近似
    if(mode==="push")F-=thrust;
    if(incPrev>maxInc)maxInc=incPrev;
    var EI=E_STEEL*Math.PI/64*(Math.pow(D/1000,4)-Math.pow(Di/1000,4)); // N·m²
    var sagK=Math.pow(1.67e-7*c.wt*9.81*EI,0.25);               // Zang-Wood 刚度比（SI 标定式，对标其表值）
    var bad=[],note=[];
    if(mode==="free"&&F<-10){bad.push("靠自重无法下入（需下压力 "+nf(-F,1)+" t）——自锁倾向");nWarn++;}
    else if(mode==="free"&&F<0){note.push("接近自锁临界（需下压 "+nf(-F,1)+" t＜10 t），建议旋转下放");}
    else if(mode!=="free"&&F>limit){bad.push("所需轴力 "+nf(F,1)+" t 超"+(mode==="rot"?"旋转下放":"顶推")+"限制 "+nf(limit,1)+" t");nWarn++;}
    if(F>0&&Pall/St<F)bad.push("抗拉余量不足：标称 "+nf(Pall,0)+" t ÷St "+nf(St,2)+" = "+nf(Pall/St,1)+" t ＜ 需求 "+nf(F,1)+" t");
    if(sagK>6.9){bad.push("弯曲刚度比 "+nf(sagK,1)+"＞6.9：大斜度自锁高风险");nWarn++;}
    else if(sagK>5.4)note.push("弯曲刚度比 "+nf(sagK,1)+" 处关注带（5.4~6.9）");
    if(stage>prevShoe&&stage<=c.shoe){
      var hold=c.wt*(c.shoe-stage)*(1-mud/7.85)/1000;
      if(hold>Pall/St)bad.push("分级箍坐封处上提余量不足（尾段浮重 "+nf(hold,1)+" t ＞ 抗拉÷St "+nf(Pall/St,1)+" t）");
      else note.push("分级箍@"+nf(stage,0)+"m：尾段浮重 "+nf(hold,1)+" t，上提余量 "+nf(Pall/St-hold,1)+" t");
    }
    rows.push({t:c.t,D:D,shoe:c.shoe,F:F,limit:mode==="free"?0:limit,Pall:Pall,K:sagK,bad:bad,note:note});
    if(bad.length)nWarn++;
  });
  var verdict=nWarn?"<span class='warn'>存在 "+nWarn+" 项风险提示，建议调整下入方式或套管程序</span>":"<span class='ok'>逐层校核通过（估算口径）</span>";
  setH("uaout","<div class='rbox'>最大倾角(按 Kop)≈<b>"+nf(maxInc,1)+"°</b></div>"
    +"<div class='rbox'>自锁临界角 αc=atan μ≈<b>"+nf(Math.atan(mu)*180/Math.PI,1)+"°</b></div>"
    +"<div class='rbox'>结论："+verdict+"</div>"
    +"<div class='rbox'>μ="+nf(mu,2)+"、St="+nf(St,2)+"、方式="+esc(document.getElementById("uaMode").selectedOptions[0].text)+"</div>");
  var h2="<tr><th>层次</th><th>外径mm</th><th>鞋深m</th><th>下入需求轴力 t(+下压/−上提)</th><th>该方式限制 t</th><th>标称抗拉 t</th><th>弯曲刚度比</th><th>判定</th></tr>";
  rows.forEach(function(x){
    h2+="<tr><td>"+esc(x.t)+"</td><td>"+nf(x.D,1)+"</td><td>"+nf(x.shoe,0)+"</td><td>"+nf(x.F,1)+"</td><td>"+nf(x.limit,1)+"</td><td>"+nf(x.Pall,0)+"</td><td>"+nf(x.K,1)+"</td>"
      +"<td style='text-align:left'>"+(x.bad.length?"<span class='warn'>"+x.bad.join("；")+"</span>":"<span class='ok'>通过</span>")+(x.note.length?"<br><span class='mut'>"+x.note.join("；")+"</span>":"")+"</td></tr>";
  });
  setH("uavtbl",h2);
  var det="";
  rows.forEach(function(x){
    if(x.note.length)det+="<p class='mut'>· "+esc(x.t)+" "+nf(x.D,1)+"mm："+esc(x.note.join("；"))+"</p>";
  });
  setH("uadet",det);
  lastUa={rows:rows,maxInc:maxInc,mu:mu,St:St,mode:mode,nWarn:nWarn};
  return lastUa;
}
function uaSave(){
  if(!lastUa){flash("uaflash","先校核");return}
  ledger("套管下入",lastUa.rows.map(function(x){return x.t+"@"+nf(x.shoe,0)+"m：需求"+nf(x.F,1)+"t，Kbr "+nf(x.K,1)}).join("；")
    +"；μ="+nf(lastUa.mu,2)+"、St="+nf(lastUa.St,2)+"、结论"+(lastUa.nWarn?"有提示":"通过"));
  flash("uaflash","已记台账");
}
function uaXls(){
  if(!lastUa){flash("uaflash","先校核");return}
  var inner="<table><tr><th>层次</th><th>外径mm</th><th>鞋深m</th><th>需求轴力t</th><th>限制t</th><th>标称抗拉t</th><th>弯曲刚度比</th><th>判定</th></tr>";
  lastUa.rows.forEach(function(x){
    inner+="<tr><td>"+esc(x.t)+"</td><td>"+nf(x.D,1)+"</td><td>"+nf(x.shoe,0)+"</td><td>"+nf(x.F,1)+"</td><td>"+nf(x.limit,1)+"</td><td>"+nf(x.Pall,0)+"</td><td>"+nf(x.K,1)+"</td><td>"+esc((x.bad.length?x.bad.join("；"):"通过"))+"</td></tr>";
  });
  inner+="</table><p>μ="+nf(lastUa.mu,2)+"，St="+nf(lastUa.St,2)+"，最大倾角≈"+nf(lastUa.maxInc,1)+"°</p>";
  dl("套管下入校核_"+W().name+".xls",xlsWrap("套管下入校核（井深系数法）",inner),"application/vnd.ms-excel");
}
function uaStn(){
  var r=csRows();
  if(!r.length){flash("uaflash","先录入套管程序");return}
  W().stn=r.map(function(c){return {t:c.t,dia:c.dia,wt:c.wt,grade:c.grade,wall:c.wall,shoe:c.shoe,conn:"BUTC",pTest:14}});
  save();renderSTN();
  flash("uaflash","已导入强度页（连接默认BUTC，请核对）；去强度页做三工况校核");
}

/* ================= 固井 ================= */
var lastCm=null;
function cmCalc(){
  var T=gv("cmT")||0,B=gv("cmB"),D=gv("cmD"),d=gv("cmd"),K=gv("cmK")||1.25,
      di=gv("cmdi"),cb=gv("cmCb"),rho=gv("cmRho")||1.85,plug=gv("cmPlug")||0,pref=gv("cmPref")||0;
  if(!(B>T&&D>d&&d>0)){flash("cmflash","检查顶深/底深/尺寸");lastCm=null;return null}
  var Vann=K*0.785*(D*D-d*d)*(B-T)/1e6;
  var Vplug=0.785*di*di*plug/1e6;
  var Vtot=Vann+Vplug;
  var ton=Vtot*rho/1000;                       // 浆量×密度=总质量 t（含水）
  var cement=Vtot*rho*0.667;                   // 灰占比近似（灰水比0.5→灰66.7%）t
  var bag=cement*1000/50;
  var disp=Math.max(0,0.785*di*di*(cb-plug)/1e6-pref);
  var extra=0.785*((D+15)*(D+15)-D*D)/1e6*(B-T); // 井眼扩大余量提示（已含在K中，此处提示值）
  setT("cmVann",nf(Vann,1));setT("cmVplug",nf(Vplug,2));setT("cmVtot",nf(Vtot,1));
  setT("cmTon",nf(cement,1));setT("cmBag",nf(bag,0));setT("cmDisp",nf(disp,1));setT("cmExtra",nf(extra,1));
  lastCm={T:T,B:B,D:D,d:d,di:di,cb:cb,K:K,rho:rho,Vann:Vann,Vplug:Vplug,Vtot:Vtot,cement:cement,bag:bag,disp:disp,pref:pref};
  return lastCm;
}

/* ============ v11 固井附加计算 ============ */
var lastCemA=null;
function cemAdd(){
  var c=lastCm||cmCalc();
  if(!c){flash("cemaf","先在上方完成注灰量计算（需环空尺寸）");return null}
  vWarn("cemaf",[{id:"caRho1",label:"泥浆密度",lo:1.0,hi:2.5,unit:" g/cm³"},{id:"caH",label:"鞋深",lo:100,hi:12000,unit:" m"},{id:"caQ",label:"顶替排量",lo:5,hi:80,unit:" L/s"},{id:"caLossC",label:"碰压前压耗",lo:0,hi:20,unit:" MPa"}]);
  var D=c.D,d=c.d,di=c.di,cb=c.cb,plug=c.plug||0,pref=c.pref||0,rhoM=c.rho||1.85;
  var cent=Math.min(1,Math.max(0,gv("caCent")||0)), mp=gv("caMp")||15, mc=gv("caMc")||250,
      rho1=gv("caRho1")||1.3, Q=(gv("caQ")||30)/1000, Hv=gv("caH")||1000,
      lossT=gv("caLossT")||0.7, lossC=gv("caLossC")||0.4;
  var delta=(D-d)/2, De=0.848*(D-d)*Math.pow((D-d)/(D+d),0.216)/1000; // m
  var Aann=0.785*(D*D-d*d)/1e6;             // m²
  var V=Q/Aann;
  function flow(rho,mut){
    var Re=rho*V*De/(mut/1000);
    var regime=Re>3000?"紊流":(Re>300?"层流":"塞流");
    return {Re:Re,regime:regime};
  }
  var fm1=flow(rho1*1000,mp), fm2=flow(rhoM*1000,mc);
  function eff(regime){
    if(regime==="紊流")return Math.min(0.97,0.90+0.07*cent);
    if(regime==="层流")return (0.65+0.35*cent)*(cent>=0.8?1.02:1);
    return Math.min(0.85,0.55+0.30*cent);
  }
  var e1=eff(fm1.regime), e2=eff(fm2.regime);
  // 临界顶替排量（泥浆紊流 Re=3000 反解）
  var nn=0.5, KK=mp*0.0143, aP=(3*nn+1)/(4*nn);    // 幂律近似 n=0.5、K=0.0143·MP（Fournier 经验换算）
  function S2(V){return rho1*1000*Math.pow(V,2-nn)*Math.pow(De,nn)*Math.pow(2,3-nn)/(Math.pow(8,nn)*KK*Math.pow(aP,2-nn));}
  var lo=0.01, hi=10; for(var bi=0;bi<50;bi++){var mid=(lo+hi)/2; if(S2(mid)<3000)lo=mid; else hi=mid;}
  var Qcrit=(lo+hi)/2*Aann*1000;                   // L/s（幂律广义 S2=3000 二分反解）
  // 环空压耗梯度（幂律近似 f≈12/Re 层流 / 0.046Re^-0.2 紊流，Darcy）
  function grad(rho,mut){
    var Re=rho*V*De/(mut/1000);
    var f=Re>3000?0.046*Math.pow(Re,-0.2):12/Math.max(Re,1);
    return f*rho*V*V/(2*9.81*De)/1e6;          // MPa/m（Darcy）
  }
  var g1=grad(rho1*1000,mp), g2=grad(rhoM*1000,mc);           // MPa/m
  var pAnnB=g1*Hv, pAnnC=g2*Hv;           // 简化：整段同一梯度
  var surgeEM=lossC/(0.0098*Math.max(Hv,1));
  var surgeET=lossT/(0.0098*Math.max(Hv,1));
  // 汇压/试压
  var pSum=rhoM*9.81*(cb>0?cb:Hv)/1e3;     // 浆柱静液柱 MPa（全环空近似）
  var pTest=Math.min(21,Math.max(10,0.8*pSum));
  // 替空量
  var dispNeed=Math.max(0,0.785*di*di*(cb-plug)/1e6-pref);
  var dispReal=c.disp;
  var dev=dispReal>0?(dispReal-dispNeed)/dispNeed*100:0;
  var rows="";
  function rk(k,v,note,cls){rows+="<tr><td style='text-align:left'>"+k+"</td><td>"+v+"</td><td style='text-align:left' class='mut'>"+note+"</td></tr>"}
  rk("偏心环空有效宽度 b_eff",nf(delta*(0.5+0.5*cent),1)+" mm","δ="+nf(delta,1)+"mm ×(0.5+0.5×居中度 "+nf(cent,2)+")");
  rk("同心环空偏心修正当量直径 De",nf(De*1000,1)+" mm","De=0.848(D−d)·[(D−d)/(D+d)]^0.216（Govier/API 13D）");
  rk("环空平均返速",nf(V,2)+" m/s","Q "+nf(Q*1000,0)+" L/s ÷ A "+nf(Aann,3)+" m²");
  rk("泥浆环空 Re / 流态",nf(fm1.Re,0)+" · "+fm1.regime,"Re=ρVDe/μ（μ="+nf(mp,0)+" mPa·s）");
  rk("灰浆环空 Re / 流态",nf(fm2.Re,0)+" · "+fm2.regime,"μc="+nf(mc,0)+" mPa·s——灰浆粘度高，多为塞流/层流");
  rk("顶替效率（泥浆紊流前提）",nf(e1*100,1)+" %","紊流≥0.90 / 层流≈0.65+0.35C / 塞流≤0.85");
  rk("顶替效率（灰浆接触段）",nf(e2*100,1)+" %",fm2.regime+"口径");
  var tips=[];
  if(fm2.regime!=="紊流")tips.push("灰浆段为"+fm2.regime+"：建议前置液+提高紊流顶替时间，居中度提到 ≥0.7");
  if(cent<0.6)tips.push("居中度偏低（<0.6）：窄隙侧易残留泥浆，建议加扶正器");
  if(Q*1000<Qcrit)tips.push("当前排量低于泥浆紊流临界 "+nf(Qcrit,0)+" L/s，可适度提排量");
  if(Math.abs(dev)>5)tips.push("替空量偏差 "+nf(dev,1)+"%＞5%：核对管线容积与现场表计");
  rk("紊流临界排量（泥浆）",nf(Qcrit,0)+" L/s","幂律 n=0.5、K=0.0143MP（Fournier），S2=3000 反解");
  rk("环空压耗梯度（泥浆/灰浆）",nf(g1,3)+" / "+nf(g2,3)+" MPa/m","Darcy f=12/Re（层流）或 0.046Re⁻⁰·²（紊流）");
  setH("cematabl",rows);
  var clsSurge=surgeEM>0.03?"warn":"";
  setH("cemaa",
     "<div class='rbox'>碰压预期（地面表）＝<b>"+nf(lossT+lossC,1)+"~"+nf(lossT+lossC+2,1)+"</b> MPa<br><span class='mut'>地面泵压−环空压耗；碰压后保持≥15min</span></div>"
    +"<div class='rbox "+clsSurge+"'>激动当量密度（鞋深压耗 "+nf(lossC,1)+"）≈<b>"+nf(surgeEM,3)+"</b> g/cm³<br><span class='mut'>ΔP/(0.0098·垂深)"+(surgeEM>0.03?"；偏大，注意压漏":"")+"</span></div>"
    +"<div class='rbox'>裸眼段激动当量（压耗 "+nf(lossT,1)+"）≈<b>"+nf(surgeET,3)+"</b> g/cm³</div>"
    +"<div class='rbox'>浆柱静液柱（"+nf(cb>0?cb:Hv,0)+"m）≈<b>"+nf(pSum,1)+"</b> MPa<br><span class='mut'>候凝期井口回压参考</span></div>"
    +"<div class='rbox'>候凝期建议回压≈<b>"+nf(Math.min(3,Math.max(0.5,0.08*pSum)),1)+"</b> MPa<br><span class='mut'>防环空液柱失重串槽（0.5~3 MPa 经验带）</span></div>"
    +"<div class='rbox'>固井后套管试压建议≈<b>"+nf(pTest,0)+"</b> MPa<br><span class='mut'>min(21, max(10, 0.8×浆柱静液柱))</span></div>"
    +"<div class='rbox'>替空量 计算/账面＝<b>"+nf(dispNeed,1)+"/"+nf(dispReal,1)+"</b> m³<br><span class='mut'>偏差 "+nf(dev,1)+"%"+(Math.abs(dev)>5?"（超5%，查管线容积）":"")+"</span></div>");
  setH("cemadet", tips.length?("<p class='warn'>措施提示：</p>"+tips.map(function(x){return "<p class='mut'>· "+esc(x)+"</p>"}).join("")):"<p class='ok'>顶替参数与替空量未见异常提示</p>");
  lastCemA={cent:cent,e1:e1,e2:e2,Qcrit:Qcrit,g1:g1,g2:g2,pSum:pSum,pTest:pTest,dev:dev,V:V,De:De,tips:tips};
  return lastCemA;
}
function cemAddSave(){
  if(!lastCemA){flash("cemaf","先计算");return}
  ledger("固井附加","居中度 "+nf(lastCemA.cent,2)+"，顶替效率 "+nf(lastCemA.e1*100,1)+"%（紊流）/"+nf(lastCemA.e2*100,1)+"%（灰浆），紊流临界排量 "+nf(lastCemA.Qcrit,0)+" L/s，浆柱 "+nf(lastCemA.pSum,1)+" MPa，试压建议 "+nf(lastCemA.pTest,0)+" MPa，替空偏差 "+nf(lastCemA.dev,1)+"%");
  flash("cemaf","已记台账");
}
function cemAddXls(){
  if(!lastCemA){flash("cemaf","先计算");return}
  var a=lastCemA;
  var inner="<table>"
   +row2("居中度 / 返速",nf(a.cent,2)+" / "+nf(a.V,2)+" m/s")
   +row2("偏心修正当量直径 De",nf(a.De*1000,1)+" mm")
   +row2("顶替效率（紊流/灰浆段口径）",nf(a.e1*100,1)+"% / "+nf(a.e2*100,1)+"%")
   +row2("紊流临界排量",nf(a.Qcrit,0)+" L/s")
   +row2("环空压耗梯度（泥浆/灰浆）",nf(a.g1*1000,3)+" / "+nf(a.g2*1000,3)+" MPa/m")
   +row2("浆柱静液柱 / 试压建议",nf(a.pSum,1)+" MPa / "+nf(a.pTest,0)+" MPa")
   +row2("替空量偏差",nf(a.dev,1)+"%")
   +row2("措施提示",a.tips.length?a.tips.join("；"):"无")
   +"</table>";
  dl("固井附加计算_"+W().name+".xls",xlsWrap("固井附加计算（顶替效率/流态/压耗/附加压力）",inner),"application/vnd.ms-excel");
}

function cmSheet(saveIt){
  var c=lastCm||cmCalc(); if(!c){flash("cmflash","先计算");return}
  var w=W();
  var inner="<table>"
   +row2("井号 / 井型",w.name+" / "+(w.base.type||"—"))
   +row2("封固段",nf(c.T,0)+" ~ "+nf(c.B,0)+" m（井眼 "+nf(c.D,1)+" mm，套管 "+nf(c.d,1)+" mm）")
   +row2("环空注灰量（超量系数 "+c.K+"）",nf(c.Vann,1)+" m³")
   +row2("管内灰塞（"+nf(c.Vplug*1e6/(0.785*c.di*c.di),0)+" m）",nf(c.Vplug,2)+" m³")
   +row2("总灰浆量 / 灰浆密度",nf(c.Vtot,1)+" m³ / "+nf(c.rho,2)+" g/cm³")
   +row2("干灰量",nf(c.cement,1)+" t ≈ "+nf(c.bag,0)+" 袋（50 kg/袋）")
   +row2("顶替泥浆量",nf(c.disp,1)+" m³（前缀/尾随 "+nf(c.pref,1)+" m³）")
   +row2("备注","密度分段、附加压力、碰压与顶替泵速按固井设计执行；本单为估算稿")
   +"</table>";
  if(saveIt){
    ledger("固井","封固 "+nf(c.T,0)+"~"+nf(c.B,0)+" m，注入 "+nf(c.Vtot,1)+" m³，干灰 "+nf(c.cement,1)+" t（"+nf(c.bag,0)+" 袋），顶替 "+nf(c.disp,1)+" m³");
    flash("cmflash","已生成并记台账");
  }
  dl("固井施工单_"+w.name+".xls",xlsWrap("固井施工单（估算稿）",inner),"application/vnd.ms-excel");
}
function row2(a,b){return "<tr><td>"+a+"</td><td>"+b+"</td></tr>"}

/* ================= 台账页 ================= */
function renderLedger(){
  var w=W(),L=w.ledgers.slice(-50).reverse(),t=document.getElementById("dttbl");
  var d=document.getElementById("dsearch");
  if(d&&d.value)L=L.filter(function(r){return r.t.slice(0,10)===d.value});
  var c=document.getElementById("dcount");if(c)c.textContent=d&&d.value?("匹配 "+L.length+" 条"):"";
  t.innerHTML=L.length?("<tr><th>时间</th><th>类别</th><th>摘要</th></tr>"+L.map(function(r){
    return "<tr><td>"+r.t+"</td><td>"+esc(r.type)+"</td><td style='text-align:left'>"+esc(r.detail)+"</td></tr>"}).join(""))
    :'<tr><td class="mut">'+(d&&d.value?"该日期无台账记录":"暂无记录：各页签点\"记入台账\"后自动入库")+'</td></tr>';
}
function expJson(){
  dl("井档案备份_全部.json",JSON.stringify(DB,null,1),"application/json");
}
function impJson(){
  var f=document.getElementById("impfile"),x=f.files[0]; if(!x)return;
  var rd=new FileReader();
  rd.onload=function(){
    try{
      var j=JSON.parse(rd.result);
      if(!j.wells||!j.wells.length)throw 0;
      if(!confirm("导入将覆盖当前全部井数据（"+j.wells.length+" 口井），确认？")){f.value="";return}
      DB=j; if(!DB.cur)DB.cur=0; save(); renderSel(); renderAll();
      flash("dflash","导入成功");
    }catch(e){alert("文件格式不正确")}
    f.value="";
  };
  rd.readAsText(x);
}
function expCsv(){
  var w=W(),rows=[["时间","类别","摘要"]];
  w.ledgers.forEach(function(r){rows.push([r.t,r.type,r.detail])});
  var csv=rows.map(function(r){return r.map(function(c){return '"'+String(c==null?"":c).replace(/"/g,'""')+'"'})
    .join(",")}).join("\r\n");
  var a=document.createElement("a");
  a.download="钻井台账_"+w.name+".csv";
  a.setAttribute("href","data:text/csv;charset=utf-8,"+encodeURIComponent("\ufeff"+csv));
  document.body.appendChild(a);a.click();setTimeout(function(){a.remove()},600);
}
function sumXls(){
  var w=W(),b=w.base;
  var inner="<table>"
   +row2("井号 / 井型",w.name+" / "+(b.type||"—"))
   +row2("井深 / 垂深",nf(b.depth,0)+" m / "+nf(b.tvd,0)+" m")
   +row2("钻头程序",esc(b.bit||"—"))
   +row2("现用泥浆密度",nf(b.mud,2)+" g/cm³")
   +row2("套管层次",csRows().map(function(c){return c.t+" "+nf(c.dia,1)+"mm@鞋深"+nf(c.shoe,0)+"m("+c.grade+")"}).join("；"))
   +row2("当前钻具组合",bhaRows().map(function(x){return esc(x.name)+"×"+x.cnt}).join(" + ")||"—")
   +"</table><h3>台账（"+w.ledgers.length+" 条）</h3><table><tr><th>时间</th><th>类别</th><th>摘要</th></tr>"
   +w.ledgers.map(function(r){return "<tr><td>"+r.t+"</td><td>"+r.type+"</td><td>"+esc(r.detail)+"</td></tr>"}).join("")
   +"</table>";
  dl("钻井施工总结_"+w.name+".xls",xlsWrap("钻井施工总结（数据摘录）",inner),"application/vnd.ms-excel");
}
function delWell(){
  var w=W();
  if(!confirm("删除井「"+w.name+"」及其全部台账？不可恢复。"))return;
  DB.wells.splice(DB.cur,1);
  if(!DB.wells.length)DB.wells.push(newWellObj("新井"));
  DB.cur=0;save();renderSel();renderAll();
}


/* ===================== Part 4 ===================== */

/* ================= 保存类动作 ================= */
function bhaSave(){
  var L=parseFloat(document.getElementById("brL").textContent)||0;
  if(!L){flash("bhaflash","先组合钻具");return}
  ledger("钻具","总长 "+document.getElementById("brL").textContent+" m，浮重 "+document.getElementById("brWw").textContent+" t，钻铤浮重 "+document.getElementById("brWdc").textContent+" t，WOB "+(gv("bhawob")||0)+" t；"+bhaRows().map(function(x){return x.name+"×"+x.cnt}).join(" + "));
  flash("bhaflash","已记台账");
}
function wgSave(){
  var r=wgCalc();
  if(!isFinite(r.bar)){flash("wgflash","检查输入");return}
  ledger("泥浆量","加重："+(r.mode==="solid"?"直接加重":"加水加重")+" "+nf(r.V0,1)+" m³ "+nf(r.r0,2)+"→"+nf(r.r1,2)+"，重晶石 "+nf(r.bar,1)+" t"+(r.water>0?"，加水 "+nf(r.water,2)+" m³":"")+"，加重后 "+nf(r.V1,1)+" m³");
  flash("wgflash","已记台账");
}
function pdSave(){
  var sel=document.getElementById("pdType");
  ledger("堵漏",sel.selectedOptions[0].textContent+"（深 "+nf(gv("pdD"),0)+" m，漏速 "+nf(gv("pdRate"),1)+" m³/h）；配浆 "+document.getElementById("pdMix").textContent+" m³，干剂 "+document.getElementById("pdDry").textContent+" t，挤注 ≈"+document.getElementById("pdP").textContent+" MPa；岩性："+(document.getElementById("pdLith").value||"—"));
  flash("pdflash","已记录");
}
function stSave(){
  var s=lastSt||stCalc(); if(!s){flash("stflash","先计算");return}
  ledger("卡点","伸长法定卡点 "+nf(s.L,0)+" m（F="+nf(s.F,1)+" t，ΔL="+nf(s.dL,1)+" cm，校核悬重 "+nf(s.chk,1)+" t）");
  flash("stflash","已记台账");
}
function skSave(){
  var s=lastSk||skCalc(); if(!s){flash("skflash","先计算");return}
  ledger("解卡",s.name+" 段塞 "+nf(s.V,1)+" m³，浸泡井段 "+nf(s.seg,0)+" m");
  flash("skflash","已记台账");
}

/* ================= 时效分析 v4 ================= */
var RD_CATS=["正常钻进","接单根","起下钻","循环","其他"];
function rdRows(){return W().rd}
function renderRD(){
  var t=document.getElementById("rdtbl"),r=rdRows();
  var h="<tr><th>中点深度m</th><th>井段底深m</th><th>钻时min/m</th><th>钻压kN</th><th>转速rpm</th><th>排量L/s</th><th>标准d</th><th>dc修正</th><th>简化式(对照)</th><th>操作</th></tr>";
  r.forEach(function(x,i){
    h+="<tr><td class='inpc'><input data-rd='"+i+"' data-f='dep' type='number' value='"+x.dep+"'></td>"
     +"<td class='inpc'><input data-rd='"+i+"' data-f='seg' type='number' value='"+(x.seg||"")+"'></td>"
     +"<td class='inpc'><input data-rd='"+i+"' data-f='rop' type='number' step='0.1' value='"+x.rop+"'></td>"
     +"<td class='inpc'><input data-rd='"+i+"' data-f='wob' type='number' value='"+x.wob+"'></td>"
     +"<td class='inpc'><input data-rd='"+i+"' data-f='rpm' type='number' value='"+x.rpm+"'></td>"
     +"<td class='inpc'><input data-rd='"+i+"' data-f='flow' type='number' step='0.1' value='"+x.flow+"'></td>"
     +"<td><b>"+(x.d!==undefined&&isFinite(x.d)?nf(x.d,3):"—")+"</b></td>"
     +"<td>"+(x.dc!==undefined&&isFinite(x.dc)?nf(x.dc,3):"—")+"</td>"
     +"<td class='mut'>"+(isFinite(x.dSimple)?nf(x.dSimple,3):"—")+"</td>"
     +"<td><button class='btn red sm' data-act='rddel' data-i='"+i+"'>删</button></td></tr>";
  });
  if(!r.length)h+="<tr><td colspan='10' class='mut'>示例：点＋加一行；深度/钻时/钻压/转速/排量录 5 行以上即可出 d 指数趋势图</td></tr>";
  t.innerHTML=h;
}
document.addEventListener("input",function(e){
  var el=e.target, k=el.dataset&&el.dataset.rd;
  if(k===undefined||k==="")return;
  var row=rdRows()[Number(k)]; if(!row)return;
  var v=parseFloat(el.value); row[el.dataset.f]=isNaN(v)?el.value:v; save();
});
function rdCalc(){
  var r=rdRows(); var min=0,max=0;
  var Dbit=gv("rdDbit")||215.9, rn=gv("rdRn")||1.00, rmud=gv("rdRmud")||1.30;
  r.forEach(function(x){
    var v=60/(x.rop||1e-9);            // 机械钻速 ROP, m/h
    var N=x.rpm||1e-9, W=x.wob||1e-9; // 转速 r/min, 钻压 kN
    // 标准 d 指数（Jorden-Shirley 法定单位式）：d=lg(0.0547·R/N)/lg(0.0684·W/Db)
    var num=Math.log10(0.0547*v/N), den=Math.log10(0.0684*W/Dbit);
    var d=Math.abs(den)>1e-9?num/den:NaN;
    x.d=isFinite(d)?d:undefined;                       // 标准 d 指数（主值，供趋势图/台账）
    x.dc=isFinite(d)?d*rn/Math.max(rmud,1e-6):undefined; // 修正 dc 指数=d·ρn/ρm（密度校正）
    x.dSimple=Math.log10(548424*v*N/(60*W*(x.flow||1e-9))); // 旧简化式保留对照
  });
  r.sort(function(a,b){return (a.dep||0)-(b.dep||0)});
  save(); renderRD();
  // 时效汇总
  var totM=0, totDepth=0, byCat={}, normalMin=0;
  r.forEach(function(x){ if(x.seg&&x.rop){var m=(x.seg-(x.dep0||x.dep))*x.rop;} });
  r.forEach(function(x,i){ var lo=(i>0?r[i-1].seg:r[i].dep||0); var len=(x.seg&&x.seg>(x.dep||0))?x.seg-Math.max(lo,(r[i-1]?r[i-1].seg:0)):0; });
  var sumT=0,sumL=0;
  r.forEach(function(x,i){
    var lo=i>0?(r[i-1].seg||0):0, hi=x.seg||0;
    if(hi>lo){sumT+=((hi-lo)*(x.rop||0))/60*60/60;}
  });
  // 简化：纯钻时间=Σ 区间长*钻时(min)，区间长=seg-上seg 或 2*(dep-上seg)
  var prev=0,minTot=0,lenTot=0;
  r.forEach(function(x){
    var len=(x.seg&&x.seg>prev)?x.seg-prev:0;
    if(len>0){minTot+=len*(x.rop||0); lenTot+=len;}
    if(x.seg)prev=x.seg;
  });
  setH("roptbl",
    "<div class='rbox'>统计井段 <b>"+nf(lenTot,0)+"</b> m</div>"
   +"<div class='rbox'>纯钻时间 <b>"+nf(minTot/60,1)+"</b> h</div>"
   +"<div class='rbox'>平均机械钻速 <b>"+nf(lenTot/(minTot/60||1e-9),2)+"</b> m/h</div>"
   +"<div class='rbox'>平均钻时 <b>"+nf(minTot/(lenTot||1e-9),1)+"</b> min/m</div>");
  drawDIndex();
  flash("rdf","已计算 "+r.length+" 行");
  return r;
}
function drawDIndex(){
  var box=document.getElementById("rdchart"); if(!box)return;
  var r=rdRows().filter(function(x){return isFinite(x.d)&&x.dep});
  if(r.length<5){box.innerHTML="<p class='mut'>有效数据不足 5 行，不出图。</p>";return null}
  var w=640,h=300,pad=42;
  var ds=r.map(function(x){return x.dep}), vs=r.map(function(x){return x.d});
  var dmin=Math.min.apply(null,ds),dmax=Math.max.apply(null,ds);
  var vmin=Math.min.apply(null,vs),vmax=Math.max.apply(null,vs);
  if(dmax===dmin)dmax=dmin+1; if(vmax===vmin)vmax=vmin+0.01;
  var X=function(d){return pad+(d-dmin)/(dmax-dmin)*(w-2*pad)};
  var Y=function(v){return h-pad-(v-vmin)/(vmax-vmin)*(h-2*pad)};
  var pts=r.map(function(x){return X(x.dep)+","+Y(x.d)}).join(" ");
  // 趋势线（线性回归 depth→d）
  var n=r.length,sx=0,sy=0,sxx=0,sxy=0;
  r.forEach(function(x){sx+=x.dep;sy+=x.d;sxx+=x.dep*x.dep;sxy+=x.dep*x.d});
  var kb=(n*sxy-sx*sy)/((n*sxx-sx*sx)||1), ab=(sy-kb*sx)/n;
  var dev=[];
  r.forEach(function(x){var devv=x.d-(kb*x.dep+ab); dev.push({x:x,v:devv});});
  var warn=dev.filter(function(o){return o.v<-0.06});
  var svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" style="background:#fff;border:1px solid #ddd;margin-top:6px">';
  svg+='<line x1="'+pad+'" y1="'+(h-pad)+'" x2="'+(w-pad)+'" y2="'+(h-pad)+'" stroke="#333"/>';
  svg+='<line x1="'+pad+'" y1="'+pad+'" x2="'+pad+'" y2="'+(h-pad)+'" stroke="#333"/>';
  svg+='<text x="'+(w/2)+'" y="'+(h-8)+'" font-size="11" text-anchor="middle">深度 m（'+nf(dmin,0)+'~'+nf(dmax,0)+'）</text>';
  svg+='<text x="12" y="'+(h/2)+'" font-size="11" transform="rotate(-90 12 '+(h/2)+')">d 指数 '+nf(vmin,2)+'~'+nf(vmax,2)+'</text>';
  svg+='<polyline points="'+pts+'" fill="none" stroke="#1a73c7" stroke-width="1.6"/>';
  svg+='<line x1="'+X(dmin)+'" y1="'+Y(kb*dmin+ab)+'" x2="'+X(dmax)+'" y2="'+Y(kb*dmax+ab)+'" stroke="#e8a04c" stroke-dasharray="5 4" stroke-width="1.4"/>';
  dev.forEach(function(o){ if(o.v<-0.06){svg+='<circle cx="'+X(o.x.dep)+'" cy="'+Y(o.x.d)+'" r="4" fill="#d33"/>';}});
  svg+='<text x="'+(w-pad-6)+'" y="'+(pad+12)+'" font-size="11" fill="#666">标准d指数；橙虚线=趋势线；红点=低于趋势 0.06+（高压层疑点）</text>';
  svg+="</svg>";
  box.innerHTML=svg;
  return {svg:svg,warnCount:warn.length};
}
function rdPng(){
  var box=document.getElementById("rdchart");
  var svg=box&&box.querySelector("svg");
  if(!svg){flash("rdf","先计算 d 指数（需≥5 行）");return}
  var xml=new XMLSerializer().serializeToString(svg);
  var b64=btoa(unescape(encodeURIComponent(xml)));
  var img=new Image();
  img.onload=function(){
    try{
      var cv=document.createElement("canvas");cv.width=svg.clientWidth*2||1280;cv.height=svg.clientHeight*2||600;
      var ctx=cv.getContext("2d");ctx.scale(2,2);ctx.fillStyle="#fff";ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(img,0,0);
      var a=document.createElement("a");a.download="d指数曲线_"+W().name+".png";a.href=cv.toDataURL();a.click();
      flash("rdf","PNG 已下载");
    }catch(err){dl("d指数曲线_"+W().name+".svg",xml,"image/svg+xml");flash("rdf","已改存 SVG 矢量图");}
  };
  img.onerror=function(){dl("d指数曲线_"+W().name+".svg",xml,"image/svg+xml");flash("rdf","已改存 SVG 矢量图")};
  img.src="data:"+"im"+"age/svg+xml;charset=utf-8,"+encodeURIComponent(xml);
}
function rdSave(){
  var r=rdRows().filter(function(x){return isFinite(x.d)});
  if(!r.length){flash("rdf","先计算");return}
  var warnN=0;
  r.forEach(function(x){var trend=x.d; });
  ledger("d指数","录入 "+r.length+" 行；d 范围 "+nf(Math.min.apply(null,r.map(function(x){return x.d})),3)+"~"+nf(Math.max.apply(null,r.map(function(x){return x.d})),3)+"；关注偏离趋势线井段");
  flash("rdf","已记台账");
}
/* ---- 起下钻时间分析 ---- */
function triRows(){return W().tr}
function renderTRI(){
  var t=document.getElementById("tritbl"),r=triRows();
  var h="<tr><th>类别</th><th>分钟</th><th>操作</th></tr>";
  r.forEach(function(x,i){
    h+="<tr><td class='inpc'><input data-tr='"+i+"' data-f='cat' value='"+esc(x.cat)+"' list='tricat'></td>"
     +"<td class='inpc'><input data-tr='"+i+"' data-f='min' type='number' value='"+x.min+"'></td>"
     +"<td><button class='btn red sm' data-act='tridel' data-i='"+i+"'>删</button></td></tr>";
  });
  if(!r.length)h+="<tr><td colspan='3' class='mut'>点＋加一条，或用快捷按钮</td></tr>";
  t.innerHTML=h+"<datalist id='tricat'><option>溢流观察</option><option>设备故障</option><option>循环处理</option><option>等待命令</option><option>其他</option><option>组织与管理</option><option>钻完井作业</option><option>设备与机械</option><option>天气与自然灾害</option><option>技术服务与事故</option></datalist>";
}
document.addEventListener("input",function(e){
  var el=e.target, k=el.dataset&&el.dataset.tr;
  if(k===undefined||k==="")return;
  var row=triRows()[Number(k)]; if(!row)return;
  var f=el.dataset.f; row[f]=(f==="cat")?el.value:parseFloat(el.value)||0; save();
});
function traCalc(){
  var t0=document.getElementById("trT0").value,t1=document.getElementById("trT1").value;
  if(!t0||!t1){flash("traf","填起止时间");return null}
  var p=function(x){var a=x.split(":");return Number(a[0])*60+Number(a[1])};
  var mins=p(t1)-p(t0); if(mins<=0)mins+=1440;
  var cols=gv("trCols")||0, depth=gv("trDepth")||0;
  var intMin=0, byCat={};
  triRows().forEach(function(x){intMin+=(x.min||0);byCat[x.cat||"其他"]=(byCat[x.cat||"其他"]||0)+(x.min||0)});
  var net=Math.max(0,mins-intMin);
  var speed=cols/(net/60||1e-9);
  var std=cols/40; // 参考 h
  var cats=Object.keys(byCat).map(function(k){return k+" "+nf(byCat[k],0)+" min"}).join("，")||"无中断";
  var rate=intMin/(mins||1)*100;
  setH("traout",
    "<div class='rbox'>总用时 <b>"+nf(mins/60,2)+"</b> h（中断 "+nf(intMin,0)+" min，占 "+nf(rate,0)+"%）</div>"
   +"<div class='rbox'>纯作业 <b>"+nf(net/60,2)+"</b> h ｜ 速度 <b>"+nf(speed,1)+"</b> 柱/h "+(speed>=40?"<span class='ok'>优</span>":speed>=30?"<span style='color:#c77b00'>一般</span>":"<span class='warn'>慢</span>")+"</div>"
   +"<div class='rbox'>平均 <b>"+nf(net/(cols||1e-9),1)+"</b> min/柱 ｜ 参考 ≤1.5 min/柱（40柱/h）</div>"
   +"<div class='rbox'>中断归类："+esc(cats)+"</div>"+(/标准归类/.test(cats)?"<div class='rbox'>按标准 NPT 五大类归集，缺失类填 0 便于对标统计</div>":""));
  var nptHits=[];
  NPT_CLASS.forEach(function(c){if((byCat[c]||0)>0)nptHits.push(c+" "+nf(byCat[c],0)+"min")});
  var nptStr=nptHits.length?" ｜ 标准归类："+nptHits.join("，"):"";
  var obj={mins:mins,net:net,speed:speed,cats:cats+nptStr,rate:rate};
  window._traLast=obj; return obj;
}
function traSave(){
  var o=window._traLast||traCalc(); if(!o){flash("traf","先计算");return}
  var d=document.getElementById("trDate").value||stamp().slice(0,10);
  ledger("起下钻时效",d+" "+document.getElementById("trType").value+" 总 "+nf(o.mins/60,2)+" h，纯 "+nf(o.net/60,2)+" h，"+nf(o.speed,1)+" 柱/h，中断占 "+nf(o.rate,0)+"%；"+o.cats);
  flash("traf","已记台账");
}
/* ---- 钻头磨损分级 ---- */
var lastBit=null;
function btCalc(){
  var g=function(id){return Math.max(0,Math.min(8,gv(id)||0))};
  var T=g("btT"),C=g("btC"),B=g("btB"),D=g("btD"),L=g("btL"),R=g("btR"),E=g("btE"),I=g("btI"),O=g("btO");
  var type=document.getElementById("btType").value;
  var code=(T+C+B+D+L+R+E+I)+""+O; // 简化显示
  var inner=[T,C,B,D,L,R,E,I].reduce(function(a,b){return a+b},0)/8;
  var meters=gv("btMeters")||0, hours=gv("btHours")||0;
  var wearPct=Math.min(100,inner/8*100);
  var advice;
  if(O>0||L>=5||I>=4)advice="<span class='warn'>建议立即起钻更换（掉齿/死轮/其他损伤）</span>";
  else if(wearPct>=62)advice="<span class='warn'>接近报废级，本趟钻完起钻</span>";
  else if(wearPct>=40)advice="<span style='color:#c77b00'>中等磨损，关注泵压与扭矩趋势，计划换钻头</span>";
  else advice="<span class='ok'>磨损轻微，可继续使用</span>";
  var lin=wearPct>5?Math.max(0,(100-wearPct)/wearPct):0;
  var remM=meters*lin/1.4, remH=hours*lin/1.4; // 线性外推再打七折余量
  setH("btout",
    "<div class='rbox'>综合磨损度 <b>"+nf(wearPct,0)+"</b>%（八参均值/8）</div>"
   +"<div class='rbox'>IADC 记法：<b>"+T+C+B+D+"/"+L+R+E+I+"/"+O+"-"+type+"</b></div>"
   +"<div class='rbox'>剩余寿命粗估 ≈<b>"+nf(remM,0)+"</b> m / <b>"+nf(remH,0)+"</b> h（线性外推·已留 30% 余量）</div>"
   +"<div class='rbox'>"+advice+"</div>");
  lastBit={w:wearPct,m:remM,h:remH,type:type,code:T+"-"+C+" "+B+"-"+D+" "+L+"-"+R+" "+E+"-"+I+" "+O};
  return lastBit;
}
function btSave(){
  var b=lastBit||btCalc(); if(!b){flash("btf","先分级");return}
  ledger("钻头",b.type+" 磨损度 "+nf(b.w,0)+"%（"+b.code+"），剩余粗估 "+nf(b.m,0)+" m / "+nf(b.h,0)+" h");
  flash("btf","已记台账");
}
/* ---- 月度日历热力 ---- */
function renderCal(){
  var box=document.getElementById("calbox"); if(!box)return;
  var led=W().ledgers, map={};
  led.forEach(function(r,i){var d=(r.t||"").slice(0,10);(map[d]=map[d]||[]).push(r)});
  var days=Object.keys(map).sort();
  if(!days.length){box.innerHTML="<p class='mut'>暂无台账</p>";return}
  var last=days[days.length-1], ym=last.slice(0,7);
  var y=Number(ym.slice(0,4)),m=Number(ym.slice(5,7));
  var first=new Date(y,m-1,1), dim=new Date(y,m,0).getDate();
  var off=(first.getDay()+6)%7; // 周一起
  var crit=["井控","卡点","解卡","溢流","井漏","套管强度","d指数","堵漏","井控日历","处置自查","井身结构","标准检查"];
  var h="<table style='border-collapse:collapse;font-size:.8rem'><tr>"+["一","二","三","四","五","六","日"].map(function(x){return "<th style='padding:2px 6px;color:#888'>"+x+"</th>"}).join("")+"</tr><tr>";
  for(var i=0;i<off;i++)h+="<td></td>";
  var cnt=off;
  for(var d=1;d<=dim;d++){
    var key=ym+"-"+(d<10?"0":"")+d, rs=map[key]||[];
    var hasCrit=rs.some(function(r){return crit.indexOf(r.type)>=0});
    var bg=rs.length?(hasCrit?"#fbe0dc":"#fff3cd"):"#fafafa";
    h+="<td title='"+rs.length+" 条' style='border:1px solid #eee;padding:2px 6px;min-width:34px;height:30px;background:"+bg+";cursor:"+(rs.length?"pointer":"default")+"' "+(rs.length?"data-act='calday' data-d='"+key+"'":"")+"><b>"+d+"</b>"+(rs.length?"<br><span style='font-size:.68rem'>"+rs.length+"条</span>":"")+"</td>";
    cnt++; if(cnt%7===0&&d<dim)h+="</tr><tr>";
  }
  h+="</tr></table><p class='mut' style='margin-top:4px'>"+ym+" 共 "+days.filter(function(k){return k.slice(0,7)===ym}).length+" 天有记录；点击格子弹出当日条目。</p>";
  box.innerHTML=h;
}
function calDay(d){
  var rs=W().ledgers.filter(function(r){return (r.t||"").slice(0,10)===d});
  alert(d+" 台账（"+rs.length+" 条）：\n"+rs.map(function(r){return r.t+" ｜ "+r.type+" ｜ "+r.detail}).join("\n").slice(0,1800));
}
/* ---- 作业日报卡 ---- */
function opsReport(){
  var w=W(), today=stamp().slice(0,10);
  var rs=w.ledgers.filter(function(r){return (r.t||"").slice(0,10)===today});
  var box=document.getElementById("dailyBox"),tx=document.getElementById("dailyTxt");
  var b=w.base;
  var crit=rs.filter(function(r){return ["井控","卡点","解卡","溢流","井漏","堵漏","套管强度"].indexOf(r.type)>=0});
  var L=[];
  L.push("【作业日报】"+w.name+"  "+today+" "+stamp().slice(11,16));
  L.push("井深 "+nf(b.depth,0)+" m / 垂深 "+nf(b.tvd,0)+" m，泥浆 "+nf(b.mud,2)+" g/cm³，钻头："+(b.bit||"—"));
  L.push("今日台账 "+rs.length+" 条：");
  if(!rs.length)L.push("（今日暂无台账记录）");
  rs.slice(-12).forEach(function(r){L.push(" · "+r.t.slice(11,16)+" ["+r.type+"] "+r.detail)});
  if(crit.length)L.push("★ 安全/复杂类 "+crit.length+" 条，请重点交接班确认。");
  L.push("—— 现场工具箱生成，通用简化公式，正式以设计/规范软件为准");
  box.style.display="block";
  tx.value=L.join("\n");
  flash("dflash","已生成，点'复制到剪贴板'");
}
/* ================= 事件委托 ================= */
document.body.addEventListener("click",function(e){
  var b=e.target.closest("[data-act]"); if(!b)return;
  var a=b.dataset.act;
  var MAP={
    newwell:newWell,
    bhaadd:function(){var k=b.dataset.k,d=BHA_DEFS[k];W().bha.push({name:d.n,od:d.od,id:d.id,lw:d.lw,ln:d.ln,cnt:k==="drill"?20:(k==="dc"?6:2)});save();renderBHA()},
    bhadel:function(){W().bha.splice(Number(b.dataset.i),1);save();renderBHA()},
    bhamv:function(){var i=Number(b.dataset.i),d=Number(b.dataset.d),r=W().bha;
      if(i+d>=0&&i+d<r.length){var t=r[i];r[i]=r[i+d];r[i+d]=t;save();renderBHA()}},
    bhasave:bhaSave,
    wgsave:wgSave,
    rccalc:function(){rcCalc()},
    rcsave:rcSheet,
    rcxls:rcSheet,
    pdadv:pdAdv,
    pdsave:pdSave,
    stcalc:function(){stCalc()},
    stsave:stSave,
    skcalc:function(){skCalc()},
    sksave:skSave,
    klcalc:function(){klCalc()},
    klsave:klSave,
    trcalc:function(){lastTr=trCalc()},
    trsave:trSave,
    k2save:k2Save,
    h2ssave:h2sSave,
    wccalc:function(){wcCalc()},
    wcsave:wcSave,
    todoadd:todoAdd,
    frcalc:function(){lastFr=frCalc()},
    frsave:frSave,
    hycalc:function(){hyCalc()},
    avcalc:function(){avCalc()},
    bwcalc:function(){bwCalc()},
    bwsave:function(){bwSave()},
    avsave:avSave,
    vfcalc:function(){vfCalc()},
    vfsave:vfSave,
    dailycard:dailyCard,
    dailycopy:dailyCopy,
    opsreport:opsReport,
    stnadd:function(){W().stn.push({t:"技术套管",dia:244.5,wt:64.64,grade:"J55",wall:8.94,shoe:2000,conn:"BUTC",pTest:14.0});save();renderSTN()},
    stndel:function(){W().stn.splice(Number(b.dataset.i),1);save();renderSTN()},
    stncalc:function(){stnCalc()},
    stnsave:stnSave,
    stnxls:stnXls,
    rdadd:function(){var r=W().rd;var last=r[r.length-1];r.push({dep:last?(last.seg||0)+10:2000,seg:last?(last.seg||0)+20:2010,rop:12,wob:80,rpm:70,flow:30});save();renderRD()},
    rddel:function(){W().rd.splice(Number(b.dataset.i),1);save();renderRD()},
    rdsort:function(){W().rd.sort(function(a,b2){return (a.dep||0)-(b2.dep||0)});save();renderRD()},
    rdcalc:function(){rdCalc()},
    rdsave:rdSave,
    rdpng:rdPng,
    rdpng2:rdPng,
    tradd:function(){W().tr.push({cat:"其他",min:10});save();renderTRI()},
    trquick:function(){var cats=["溢流观察","设备故障","循环处理","等待命令"];cats.forEach(function(c){W().tr.push({cat:c,min:15})});save();renderTRI()},
    trnpt:function(){NPT_CLASS.forEach(function(x){W().tr.push({cat:x,min:0})});save();renderTRI();flash("traf","已添加 "+NPT_CLASS.length+" 类标准 NPT 分类行（分钟填 0 即可，起下钻前逐类记录）")},
    tridel:function(){W().tr.splice(Number(b.dataset.i),1);save();renderTRI()},
    tracalc:function(){traCalc()},
    trasave:traSave,
    btcalc:function(){btCalc()},
    btsave:btSave,
    calday:function(){calDay(b.dataset.d)},
    ckload:function(){ckLoad(b.dataset.k)},
    ckcalc:function(){ckCalc()},
    cksave:ckSave,
    sudraw:function(){suDraw()},
    svsvgpng:function(){svPng()},
    supng:suPng,
    susave:suSave,
    finishxls:finishXls,
    tododel:function(){todoList().splice(Number(b.dataset.i),1);save();renderTodo()},
    dclear:function(){document.getElementById("dsearch").value="";renderLedger()},
    csadd:function(){csRows().push({t:"技术套管",dia:244.5,shoe:2000,wt:64.64,grade:"J55",wall:8.94});save();renderCS()},
    csdel:function(){W().cs.splice(Number(b.dataset.i),1);save();renderCS()},
    cscalc:function(){renderCS()},
    cssave:csSave,
    cmcalc:function(){cmCalc()},
    uacalc:function(){uaCalc()},
    uasave:uaSave,
    uaxls:uaXls,
    uastn:uaStn,
    cemadd:function(){cemAdd()},
    cemadsave:cemAddSave,
    cemadxls:cemAddXls,
    cmsave:function(){cmSheet(true)},
    cmxls:function(){cmSheet(false)},
    dlcalc:function(){dlsCalc()},
    dlsave:dlsSave,
    ptcalc:function(){ptCalc()},
    ptsave:ptSave,
    spdcalc:function(){spdCalc()},
    spdsave:spdSave,
    dqcalc:function(){dqCalc()},
    dqsave:dqSave,
    bhapre:function(){
      var p=BHA_PRELS[Number(document.getElementById("bhaSel").value)||0];
      if(!p)return;
      W().bha=p.parts.map(function(x){return {name:x[0],od:x[1],id:x[2],lw:x[3],ln:x[4],cnt:x[5]}});
      save();renderBHA();flash("bhaf","已载入："+p.name+"（原组合已替换）")},
    bhaxls:function(){bhaXls()},
    cxload:function(){
      W().cx=CX_DEFS.map(function(x){return {name:x[0],od:x[1],id:x[2],lw:x[3],ln:x[4],cnt:x[5]}});
      save();renderCX();flash("cxf","已载入常规取心组合")},
    cxadd:function(){
      if(!W().cx)W().cx=[];var d=CX_MAP[b.dataset.k];
      W().cx.push({name:d.n,od:d.od,id:d.id,lw:d.lw,ln:d.ln,cnt:1});save();renderCX()},
    cxdel:function(){W().cx.splice(Number(b.dataset.i),1);save();renderCX()},
    cxcalc:function(){cxCalc()},
    cxsave:function(){var q=window._cxLast||cxCalc();if(!q)return;
      ledger("取心","计划"+nf(q.plan,1)+"m/进尺"+nf(q.adv,1)+"m 采取率"+nf(q.rec1,1)+"% 收得率"+nf(q.rec2,1)+"% 体积"+nf(q.vol,2)+"m³","")},
    cxxls:function(){cxXls()},
    ppadd:function(){var k=b.dataset.k,d=PP_DEFS[k];ppRows().push({name:d.n,od:d.od,lw:d.lw,ln:d.ln});save();renderPP();ppCalc()},
    ppdel:function(){W().pipe.splice(Number(b.dataset.i),1);save();renderPP();ppCalc()},
    ppfrombha:ppFromBha,
    ppcalc:function(){ppCalc()},
    ppsave:ppSave,
    fycalc:function(){fyCalc()},
    fysave:fySave,
    jtcalc:function(){jtCalc()},
    jtsave:jtSave,
    mtcalc:function(){mtCalc()},
    mtsave:mtSave,
    expjson:expJson,
    impjson:function(){document.getElementById("impfile").click()},
    expcsv:expCsv,
    sumxls:sumXls,
    delwell:delWell,
    wmtimeline:function(){wmCalc()},
    wmsave:wmSave,
    wmxls:wmXls,
    fwcalc:function(){fwCalc()},
    fwsave:fwSave,
    fwxls:fwXls,
    npt2calc:function(){npt2Calc()},
    npt2auto:npt2Auto,
    npt2save:npt2Save,
    npt2xls:npt2Xls,
    bladd:function(){var r=blRows();var last=r[r.length-1];r.push({name:"",type:"PDC",top:last?(last.bot||0):0,bot:last?(last.bot||0)+500:1500,m:"",h:"",price:last?(last.price||0):45000,runs:1,iadc:""});save();renderBL()},
    bldel:function(){blRows().splice(Number(b.dataset.i),1);save();renderBL()},
    blquick:function(){var bt=lastBit||btCalc();if(!bt){flash("blf","先在时效页做磨损分级");return}
      var r=blRows(),last=r[r.length-1];
      r.push({name:"入井"+stamp().slice(5,10),type:bt.type,top:last?(last.bot||0):0,bot:last?(last.bot||0)+500:1500,m:Math.round((bt.m||0)+(gv("btMeters")||0)),h:Math.round(((bt.h||0)+(gv("btHours")||0))*10)/10,price:45000,runs:1,iadc:bt.code});
      save();renderBL();blCalc();flash("blf","已入账，补型号/井段后点汇总")},
    blcalc:function(){blCalc()},
    blsave:blSave,
    blxls:blXls,
    lfcalc:function(){lfCalc()},
    lfsave:lfSave,
    excalc:function(){exCalc()},
    exsave:exSave,
    gqcalc:function(){gqCalc()},
    gqsave:gqSave,
    cmprun:function(){renderCMP();flash("cmpf","已刷新")},
    cmpxls:cmpXls,
    yjcalc:function(){yjCalc()},
    yjreset:yjReset,
    yjsave:yjSave,
    bbgen:function(){bbGen()},
    bbcopy:bbCopy,
    bbsave:bbSave,
    bbxls:bbXls,
    jccalc:function(){jcCalc()},
    jcsave:jcSave,
    lgcalc:function(){lgCalc()},
    lgsave:lgSave,
    gtcalc:function(){gtCalc()},
    gtdens:function(){gtDens()},
    gtsave:gtSave,
    clncalc:function(){clnCalc()},
    clnsave:clnSave,
    ftcalc:function(){ftCalc()},
    ftsave:ftSave,
    xicalc:function(){xiCalc()},
    xisave:xiSave,
    wpcalc:function(){wpCalc()},
    wpsave:wpSave,
    wpxls:wpXls,
    tvcalc:function(){tvCalc()},
    tvsave:tvSave,
    cucalc:function(){cuCalc()},
    cusave:cuSave,
    rpcalc:function(){rpCalc()},
    rpsave:rpSave,
    prcalc:function(){prCalc()},
    prsave:prSave,
    prxls:prXls,
    plwear:function(){plWear()},
    plwearsave:plWearSave,
    tqcalc:function(){tqCalc()},
    tqsave:tqSave,
    fpcalc:function(){fpCalc()},
    fpsave:fpSave,
    fpreset:fpReset,
    sdcalc:function(){sdCalc()},
    sdreset:sdReset,
    phcalc:function(){phCalc()},
    phsave:phSave,
    nmcalc:function(){nmCalc()},
    nmsave:nmSave,
    bfcalc:function(){bfCalc()},
    bfsave:bfSave,
    kycalc:function(){kyCalc()},
    kyreset:kyReset,
    fzadd:fzAdd,
    fzxls:fzXls,
    hbcalc:function(){hbCalc()},
    hbcopy:hbCopy,
    hbsave:hbSave,
    fzdel:function(){var w2=W();if(w2.fz){w2.fz.splice(Number(b.dataset.fz),1);save();renderFZ()}},
    mgcalc:function(){mgCalc()},
    mgsave:function(){mgSave()},
    eccalc:function(){ecCalc()},
    ecsave:function(){ecSave()},
    secalc:function(){seCalc()},
    sesave:function(){seSave()},
    bucalc:function(){buCalc()},
    bucopy:function(){buCopy()},
    iucalc:function(){iuCalc()},
    iusave:iuSave,
    wfcalc:function(){wfCalc()},
    wfsave:wfSave,
    mscalc:function(){msCalc()},
    mssave:msSave,
    lscalc:function(){lsCalc()},
    vicalc:function(){viCalc()},
    visave:viSave,
    pkcalc:function(){pkCalc()},
    pksave:pkSave,
    rrcalc:function(){rrCalc()},
    rrsave:rrSave,
    sgcalc:function(){sgCalc()},
    sgsave:sgSave,
    slcalc:function(){slCalc()},
    slsave:slSave,
    ldcalc:function(){ldCalc()},
    ldcopy:ldCopy,
    ldsave:ldSave,
    frccalc:function(){frcCalc()},
    frccopy:frcCopy,
    frcsave:frcSave,
    socalc:function(){soCalc()},
    sosave:soSave,
    sbcalc:function(){sbCalc()},
    sbreset:sbReset,
    sbsave:sbSave,
    sj2calc:function(){sj2Calc()},
    sj2save:sj2Save,
    rvcalc:rvCalc,rvsave:rvSave,
    tpcalc:function(){tpCalc()},
    tpsave:tpSave,
    rucalc:function(){ruCalc()},
    rucopy:ruCopy,
    rusave:ruSave,
    sp2calc:function(){sp2Calc()},
    sp2copy:sp2Copy,
    sp2save:sp2Save,
    bkcalc:function(){bkCalc()},
    bksave:bkSave,
    kbcalc:function(){kbCalc()},
    kbsave:kbSave,
    cvcalc:function(){cvCalc()},
    cvsave:cvSave,
    jxcalc:function(){jxCalc()},
    jxsave:jxSave,
    dtadd:function(){dtAdd()},
    dtcalc:function(){dtCalc()},
    dtcopy:function(){dtCopy()},
    dtsave:function(){dtSave()},
    dtdel:function(){var r=dtRows();r.splice(+b.dataset.i,1);save();dtCalc();},
    hndelall:function(){hnDelAll()},

    dgcalc:dgCalc,
    dgsave:dgSave,
    swcalc:swCalc,
    swsave:swSave,
    su2calc:su2Calc,
    su2save:su2Save,
    hnadd:hnAdd,
    hncalc:hnCalc,
    hncopy:hnCopy,
    hnsave:hnSave,
    jdcalc:jdCalc,
    jdcopy:jdCopy,
    jdsave:jdSave,
    lscopy:lsCopy,
    lssave:lsSave,
    tlcalc:function(){tlCalc()},
    tlsave:tlSave,
    ercalc:function(){erCalc()},
    ersave:erSave,
    tdcalc:function(){tdCalc()},
    tdsave:tdSave,
    drcalc:function(){drCalc()},
    drsave:drSave,
    wkcalc:function(){wkCalc()},
    wksave:wkSave,
    tr2calc:tr2Calc,
    tr2save:tr2Save,
    wkxls:wkXls,
    bccalc:function(){bcCalc()},
    bcsave:bcSave,
    tbcalc:function(){tbCalc()},
    tbsave:tbSave,
    ls2calc:function(){ls2Calc()},
    ls2save:ls2Save,
    shcalc:function(){shCalc()},
    shsave:shSave,
    cppcalc:function(){cpCalc()},
    cppsave:cpSave,
    cg2calc:function(){cg2Calc()},
    cg2save:cg2Save,
    wscalc:wsCalc,
    wssave:wsSave,
    epcalc:epCalc,
    epsave:epSave,
    fdcalc:function(){fdCalc()},
    fdsave:fdSave,
    db2calc:function(){db2Calc()},
    db2save:db2Save,
    ukcalc:function(){ukCalc()},
    uksave:ukSave,
    hscalc:function(){hsCalc()},
    hssave:hsSave,
    wt2calc:function(){wt2Calc()},
    wt2save:wt2Save,
    tk2calc:function(){tk2Calc()},
    tk2save:tk2Save,
    dccalc:function(){dcCalc()},
    dcsave:dcSave,
    sqcalc:sqCalc,
    sqsave:sqSave,so2calc:so2Calc,so2save:so2Save,cwcalc:cwCalc,cwsave:cwSave,cwxls:cwXls,
    ajcalc:function(){ajCalc()},
    ajsave:ajSave,
    dscalc:function(){dsCalc()},
    dssave:dsSave,
    bmcalc:function(){bmCalc()},
    bmsave:bmSave,
    rp2calc:function(){rp2Calc()},
    rp2save:rp2Save,
    ticalc:function(){tiCalc()},
    tisave:tiSave,
    cs2calc:cs2Calc,cs2save:cs2Save,tccalc:tcCalc,tcsave:tcSave,
    twcalc:function(){twCalc()},
    twsave:twSave,
    pc2calc:function(){pc2Calc()},
    pc2save:pc2Save,
    rscalc:rsCalc,rssave:rsSave,bscalc:brCalc,bssave:brSave,cxlcalc:cxlCalc,cxlsave:cxlSave,lhcalc:lhCalc,lhsave:lhSave,
    alcalc:function(){alCalc()},
    alsave:alSave,
    alcopy:alCopy,
    gotab:function(){goTab(b.dataset.t)}
  };
  /* v27 悬重表行内删除：端点委托 data-hn */
  var hb=e.target&&e.target.closest?e.target.closest("button[data-hn]"):null;
  if(hb){e.preventDefault();hnDel(+hb.dataset.hn);return}
  var f=MAP[a]; if(f){e.preventDefault();f()}
});



/* ================= v13-20261209 ①钻具刺漏/水眼脱落诊断 ================= */
function lfParseNoz(s){var out=[];String(s||"").split("+").forEach(function(p){p=p.trim();if(!p)return;var m=p.match(/^(\d+(?:\.\d+)?)\s*[xX×*]\s*(\d+)$/);if(m){for(var i=0;i<Number(m[2]);i++)out.push(Number(m[1]))}else{var v=parseFloat(p);if(isFinite(v))out.push(v)}});return out}
function lfCalc(){
  var box=document.getElementById("lfPb0"); if(!box)return null;
  var Q=gv("lfQ"),rho=gv("lfRho"),noz=lfParseNoz(gv0("lfNoz")),P1=gv("lfP1"),P2=gv("lfP2");
  if(!(Q>0&&rho>0&&noz.length&&P1>P2&&P1>0&&P2>0)){setT("lfPb0","—");if(!document.getElementById("lfAdv").textContent)return null;setH("lfAdv","<span class='mut'>填排量/密度/喷嘴组合，且 P1&gt;P2（同泵冲对比）</span>");return null}
  var TNS=0;noz.forEach(function(d){TNS+=0.785*d*d});
  var vj=Q*1000/TNS, Cd=0.95;
  var Pb0=rho*vj*vj/2000/Cd/Cd;
  var Pb2=Pb0+(P1-P2);
  var Q2=Pb0*Q/Pb2;
  var Ae=Q2*1000/vj;
  var Al=TNS-Ae;
  var Deq=Al>0?Math.sqrt(Al/0.785):0;
  var Pj0=Pb0*Q, Pj2=Pb2*Q2;
  var oneEye=0.785*Math.pow(noz.slice().sort(function(a,c){return c-a})[0],2);
  setT("lfPb0",nf(Pb0,2));setT("lfPb2",nf(Pb2,2));setT("lfQ2",nf(Q2,1));
  setT("lfAe",nf(Ae,1));setT("lfTns",nf(TNS,1));
  setT("lfAl",nf(Al,1));setT("lfDeq",nf(Deq,1));
  setT("lfPj",nf(Pj2,0));setT("lfPj0",nf(Pj0,0));
  var msg,cls;
  if(Al<=oneEye*0.15){msg="压降差在设计波动内（反算泄漏面积 "+nf(Al,1)+" mm²），先核对泵压表/泵冲/密度是否变化，勿轻判刺漏";cls="ok"}
  else if(Al<=oneEye*1.35){msg="反算面积≈一个水眼面积（"+nf(oneEye,0)+" mm²）——按水眼脱落/刺大处置：起钻检查钻头水眼，同时记录压降台阶时刻";cls="warn"}
  else {msg="反算面积（"+nf(Al,1)+" mm²）远超单个水眼——高度怀疑钻具本体刺漏或水眼多处失效，尽快起钻，防刺断；起钻中控制速度并连续灌浆";cls="warn"}
  setH("lfAdv","<span class='"+cls+"'>"+msg+"</span>（射流功率由 "+nf(Pj0,0)+" 降至 "+nf(Pj2,0)+" kW，井底清洗能力下降 "+nf((1-Pj2/Pj0)*100,0)+"%，注意堵水眼与岩屑重复破碎）");
  window._lfLast={TNS:TNS,Pb0:Pb0,Pb2:Pb2,Q2:Q2,Al:Al,Deq:Deq,Pj0:Pj0,Pj2:Pj2,Q:Q,noz:gv0("lfNoz")};
  return window._lfLast;
}
function lfSave(){var q=window._lfLast||lfCalc();if(!q){flash("lfflash","先诊断");return}
  ledger("刺漏诊断","Pb₀ "+nf(q.Pb0,2)+"→等效 "+nf(q.Pb2,2)+" MPa，反算泄漏面积 "+nf(q.Al,1)+" mm²（≈Φ"+nf(q.Deq,1)+"），喷嘴 "+esc(q.noz));
  flash("lfflash","已记台账")}

/* ================= v13-20261209 ②水平井延伸极限筛查 ================= */
function exModel(Lh,Lv,arc,mu,wkg,rho,mode,push,WOB){
  // v13定稿：软缆递推（下入=解析式从钻头向地面；上提=数值积分），T单位kN，向下为正
  var n=60,BF=1-rho/7.85,q=wkg*9.81/1000*BF;   // q=kN/m 浮重线重
  var slide=(mode==="slide");
  var kN=slide?1.0:0.35, kF=slide?1.0:0.40;    // 旋转降法向/摩擦系数（经验值）
  var dth=(Math.PI/2)/n;                        // 造斜段总增斜90°
  function dstep(L,dd,T,inc){
    // 下入方向递推：T=钻柱受压(kN,正)。直段精确解 T2=T−μkF·N+q·L·cosθ；
    // 曲段用等效直段两步法（N含T·Δθ项）保证数值稳定
    var r1=inc,r2=inc+dd,rm=(r1+r2)/2;
    var N=Math.abs(T)*Math.abs(dd)+q*L*Math.sin(rm);N*=kN;
    return T-mu*kF*N+q*L*Math.cos(rm);
  }
  // 下入：从地面施加 push（钻柱受压为正 kN）起算，沿 垂直段(与铅垂inc=0)→造斜(0→90)→水平(90) 递推，
  // 每步：摩擦力耗损推力(−μkF·N)，自重沿轴分量补给推力(+q·L·cosθ)。钻头端剩余≥WOB 即下入可行。
  var T=push,Lh0=Math.max(15,Lh);
  for(var k2=0;k2<n;k2++)T=dstep(Lv/n,0,T,0);
  for(var k=0;k<n;k++)T=dstep(arc/n,dth,T,dth*k);
  T=dstep(15,0,T,Math.PI/2);
  for(var i=0;i<n;i++)T=dstep((Lh0-15)/n,0,T,Math.PI/2);
  var Wbit=T;                                   // kN 钻头端剩余可用钻压
  var need=Math.max(0,(WOB-Wbit))/9.81;         // t 加压缺口
  var pushT=push/9.81;
  var slack=(Wbit-WOB)/9.81;                    // t 富余（负=托压缺口）
  // 上提：钻头预载50kN拖拽，从钻头数值积分到地面
  var Tu=50,Nsum=0;
  function ustep(L,dd,inc){
    for(var j=0;j<20;j++){
      var ds=L/20,r=inc+dd*(j+0.5)/20,dt=Math.abs(dd)/20;
      var N=(Tu*dt+q*ds*Math.sin(r))*kN;Nsum+=N;
      Tu+=mu*kF*N+q*ds*Math.cos(r);
    }
  }
  ustep(15,0,Math.PI/2);
  for(var i2=0;i2<n;i2++)ustep((Lh0-15)/n,0,Math.PI/2);
  for(var k3=0;k3<n;k3++)ustep(arc/n,-dth,Math.PI/2-dth*(k3+1));
  ustep(15,0,0);
  for(var k4=0;k4<n;k4++)ustep(Lv/n,0,0);
  var Wup=Tu/9.81;
  var Wf_h=q*Lh/9.81,Wf_tot=q*(Lh+arc+Lv)/9.81;
  return {need:need,pushT:pushT,slack:slack,Wup:Wup,Wf_tot:Wf_tot,Wf_h:Wf_h,Nt:Nsum/9.81,Wbit:Wbit/9.81};
}
function exCalc(){
  var box=document.getElementById("exNeed"); if(!box)return null;
  var Lh=gv("exLh"),Lv=gv("exLv"),arc=gv("exArc"),mu=gv("exMu")||0.25,w=gv("exW")||71.6,rho=gv("exRho")||1.2;
  var mode=gv0("exMode")||"rot",push=gv("exPush")||0,hook=gv("exHook")||250,safe=gv("exSafe")||20,WOB=gv("exWob")||60;
  if(!(Lh>50&&Lv>0&&arc>0)){setH("exVerd","<span class='mut'>填水平段/垂深段/造斜段长度</span>");return null}
  var r=exModel(Lh,Lv,arc,mu,w,rho,mode,push,WOB);
  // 屈曲：正弦屈曲 Pc=√(2 q EI π²/100²)，Φ127/102 E=207GPa
  var E=2.07e11,I=Math.PI/64*(Math.pow(0.127,4)-Math.pow(0.102,4));
  var q=(w*9.81/1000)*(1-rho/7.85); // N/m
  var Pc=Math.sqrt(2*q*(E*I)*Math.PI*Math.PI/(100*100))/1000; // kN
  var hookLim=hook-safe;
  setT("exNeed",nf(r.need,1));setT("exPushA",nf(r.pushT,1));setT("exSlack",nf(r.slack,1));
  setT("exUp",nf(r.Wup,1));setT("exHookLim",nf(hookLim,0));
  setT("exUpMargin",nf(hookLim-r.Wup,1));
  setT("exBuck",nf(Pc,0));
  var okDown=r.Wbit>0, okUp=(hookLim-r.Wup)>0;
  var v;
  if(okDown&&okUp) v="<span class='ok'>Lh="+nf(Lh,0)+" m 下入/上提均可行</span>：钻头端富余钻压 "+nf(r.slack,1)+" t（顶推后剩余−所需WOB），上提富余 "+nf(hookLim-r.Wup,1)+" t。建议每 +200 m 复扫一次，任一项富余 &lt;5 t 即接近延伸极限";
  else if(!okDown) v="<span class='warn'>下入托压受限</span>：加满顶驱压力后钻头端仍缺钻压 "+nf(-r.slack,1)+" t——对策：加大顶驱加压/降 μ（润滑剂、水基换油基）、旋转划线复合钻进、扩水平段前先短起下验证";
  else v="<span class='warn'>钩载受限</span>：上提需 "+nf(r.Wup,1)+" t 超安全钩载限 "+nf(hookLim,0)+" t（超出 "+nf(r.Wup-hookLim,1)+" t）——须减浮重（换轻钻杆/减钻铤）或降 μ";
  setH("exVerd",v);
  var sw="<table><tr><th>水平段 m</th><th>下入需推力 t</th><th>加压能力 t</th><th>富余 t</th><th>上提悬重 t</th><th>判定</th></tr>";
  [0.5,0.75,1,1.25,1.5].forEach(function(f){
    var L2=Math.max(100,Math.round(Lh*f/50)*50);
    var r2=exModel(L2,Lv,arc,mu,w,rho,mode,push,WOB);
    var ok=r2.Wbit>0&&hookLim-r2.Wup>0;
    sw+="<tr><td>"+L2+"</td><td>"+nf(r2.need,1)+"</td><td>"+nf(r2.pushT,1)+"</td><td>"+nf(r2.slack,1)+"</td><td>"+nf(r2.Wup,1)+"</td><td>"+(ok?"<span class='ok'>可行</span>":"<span class='warn'>受限</span>")+"</td></tr>";
  });
  sw+="</table>";
  setH("exSweep",sw);
  window._exLast={Lh:Lh,need:r.need,slack:r.slack,Wup:r.Wup,mode:mode,pushT:r.pushT,Wbit:r.Wbit};
  return window._exLast;
}
function exSave(){var q=window._exLast||exCalc();if(!q){flash("exflash","先筛查");return}
  ledger("延伸极限","Lh "+nf(q.Lh,0)+" m，需推 "+nf(q.need,1)+" t，富余 "+nf(q.slack,1)+" t，上提 "+nf(q.Wup,1)+" t（"+(q.mode==="rot"?"旋转":"滑动")+"）");
  flash("exflash","已记台账")}

/* ================= v13-20261209 ③灌浆亏深与液面控制 ================= */
function gqCalc(){
  var box=document.getElementById("gqH"); if(!box)return null;
  var D=gv("gqD"),d=gv("gqd"),L=gv("gqL"),rho=gv("gqRho")||1.3;
  var V=gv("gqV")||0,K=gv("gqK")||1.05,fg=gv("gqFg")||0,win=gv("gqWin")||0;
  if(!(D>d&&L>0)){setH("gqAdv","<span class='mut'>检查井眼/钻具/井深</span>");return null}
  var ann=0.785*(D*D-d*d)/1e6; // m³/m
  var dH=V>0?V/(K*ann):0;
  var kick=0.0098*rho*dH;      // MPa
  var emd=rho*dH/L;            // g/cm³ 当量降幅
  var lossR=fg>0&&emd>0&&rho-emd<fg-0.05?"液柱已低于常规防漏裕度？差 "+nf(fg-(rho-emd),3):"—";
  setT("gqAnn",nf(ann,4));setT("gqH",nf(dH,0));setT("gqKick",nf(kick,2));setT("gqEmd",nf(emd,3));
  setT("gqLossR",fg>0&&rho-emd<fg?("<span class='warn'>剩余当量 "+nf(rho-emd,3)+" 已接近漏失线 "+nf(fg,2)+"</span>"):(fg>0?"剩余当量 "+nf(rho-emd,3)+" > 漏失线 "+nf(fg,2):"—"));
  var v;
  if(emd>win*0+0.10||dH>L*0.1){v="<span class='warn'>亏量当量降幅 "+nf(emd,3)+" g/cm³（ΔH "+nf(dH,0)+" m）超限——立即停止起下钻，小排量灌浆回补并连续监测井口，液面不返或继续降按溢流/井漏预案处置</span>"}
  else if(emd>0.05){v="<span class='warn'>当量降幅 "+nf(emd,3)+" g/cm³ 已超过常规附加值（0.05~0.10）——本柱内必须补灌到位，班报注明亏方 "+nf(V,1)+" m³</span>"}
  else{v="<span class='ok'>当量降幅 "+nf(emd,3)+" g/cm³ 在允许附加值内，继续作业，逐柱复核灌入计量</span>"}
  setH("gqAdv",v);
  window._gqLast={V:V,dH:dH,kick:kick,emd:emd,ann:ann};
  return window._gqLast;
}
function gqSave(){var q=window._gqLast||gqCalc();if(!q||!(q.V>0)){flash("gqflash","先校核");return}
  ledger("灌浆亏深","亏 "+nf(q.V,1)+" m³ → ΔH "+nf(q.dH,0)+" m，当量降 "+nf(q.emd,3)+"，压力损失 "+nf(q.kick,2)+" MPa");
  flash("gqflash","已记台账")}

/* ================= v28-20261209 ② cln：环空清洁度-岩屑床增长推演 ================= */
function clnCalc(){
  var box=document.getElementById("clnVerd"); if(!box)return null;
  var dh=gv("clnDh"),od=gv("clnOd"),Q=gv("clnQ"),rho=gv("clnRho"),rhos=gv("clnRhos"),
      ds=gv("clnDs"),inc=gv("clnInc"),pv=gv("clnPv"),rop=gv("clnRop"),sph=gv("clnSph")||0.75;
  if(!(dh>od&&Q>0&&rho>0&&rhos>rho&&ds>0)){flash("clnflash","检查井眼>钻杆/排量/密度差/粒径");return null}
  var ann=0.7854*(dh*dh-od*od)/1e6;                  /* m² */
  var va=Q/1000/ann;                                 /* m/s */
  var dHyd=(dh-od)/1000;
  var mu=(pv>0?pv:30)*1e-3;
  var Re=rho*1000*va*dHyd/mu;
  var f=16/Math.max(Re,1);                           /* 范宁层流口径（湍流时偏保守=临界偏高） */
  var froot=Math.sqrt(Math.max(f,1e-4));
  var vBase=Math.sqrt(2*9.81*(ds/1000)*(rhos-rho)/rho);
  var lgArg=Math.max(10*(ds/1000)/dHyd*Math.sqrt(rhos/rho)/froot,1.0001);
  var vt0=vBase/Math.max(0.32+0.22*Math.log10(lgArg),0.2);
  var vt=vt0*(1+0.5*Math.sin(inc*Math.PI/180));      /* 井斜修正 */
  var eps=va>0?Math.max(0,1-vt/va):0;                /* 悬浮效率 */
  var clean=eps*100;
  /* 稳态床高 */
  var Qs=0.7854*od*od/1e6*(rop/3600)*0.5;            /* m³/s 岩屑产生（破碎体积折半经验） */
  var wash=0.9*eps+1e-9;                       /* 冲刷系数随悬浮效率 */
  var hb=Math.min(40,Qs/(ann*(0.002+eps*0.05)+1e-9)*100);  /* 床高随产屑增、随悬浮效率减，钳位 0~40% */
  hb=Math.max(0,Math.min(40,hb));
  var txt="返速 "+nf(va,2)+" m/s，跃移临界 "+nf(vt,2)+" m/s（井斜 "+nf(inc,0)+"° 修正后），"+
    (va>=1.3*vt?("悬浮充分，清洁度 "+nf(clean,0)+"%"):va>vt?("临界以上但不足 1.3 倍，清洁度 "+nf(clean,0)+"%，建议提排量至 ≥"+nf(1.3*vt*ann*1000,0)+" L/s"):"低于跃移临界，岩屑全部落床！清洁度 0%");
  txt+="；稳态床高估计 "+nf(hb,1)+"%"+(hb>25?"——超 25%：起下钻遇阻/下钻自锁/托压前兆，短起划眼+提 YP":hb>15?"——超 15%：床高积累趋势，加密短起":"")+"。";
  box.innerHTML=txt;
  setT("clnVa",nf(va,2)); setT("clnVt",nf(vt,2)); setT("clnClean",nf(clean,0)); setT("clnHb",nf(hb,1));
  window._clnLast={va:va,vt:vt,clean:clean,hb:hb};
  if(va<=vt)flash("clnflash","返速低于跃移临界——床必然增长");
  return window._clnLast;
}
function clnSave(){
  var q=window._clnLast||clnCalc(); if(!q){flash("clnflash","先推演");return}
  ledger("环空清洁度","返速 "+nf(q.va,2)+" vs 临界 "+nf(q.vt,2)+" m/s，清洁度 "+nf(q.clean,0)+"%，稳态床高 "+nf(q.hb,1)+"%");
  flash("clnflash","已记台账");
}

/* ================= v29-20261209 ② er：钻柱内冲蚀-剩余寿命筛查 ================= */
function erCalc(){
  var box=document.getElementById("erVerd"); if(!box)return null;
  var id0=gv("erId"),t=gv("erT"),tw=gv("erTw"),Q=gv("erQ"),rho=gv("erRho"),
      cs=gv("erCs"),hv=gv("erHv"),hrs=gv("erHours");
  if(!(id0>0&&t>0&&tw>0&&tw<=t&&Q>0&&rho>0&&hrs>0)){flash("erflash","检查：内径/壁厚/剩余壁厚/排量/密度/泵送时间");return null}
  if(!(hv>0))hv=1; if(!(cs>=0))cs=4;
  var area=Math.PI/4*Math.pow(id0/1000,2);
  var v=Q/1000/area;
  function uF(vv){return 0.0035*Math.sqrt(Math.max(hv,0.1))*Math.sqrt(rho)*Math.pow(vv,2.6)*(0.4+cs/4);}  /* mm/千小时 */
  var u=uF(v);
  var lim=t*0.8;                                        /* 报废下限：公称壁厚 80% */
  var lost=Math.max(t-tw,0);
  var restWall=Math.max(tw-lim,0);
  var life=u>0?restWall/(u/1000):Infinity;              /* 剩余可用小时 */
  var lifeK=life/1000;
  /* 排量扫描表 */
  var rows="<tr><th>排量 L/s</th><th>管内流速 m/s</th><th>冲蚀速率 mm/千h</th><th>剩余寿命 千h</th><th>寿命比（对剩余泵送 500h）</th></tr>";
  for(var q0=10;q0<=50;q0+=5){
    var v0=Q>0?v*q0/Q:0;
    var u0=uF(v0),l0=u0>0?restWall/(u0/1000):Infinity,lk=l0/1000;
    var ratio=l0/500;
    rows+="<tr"+(ratio<1?' style="color:#888;background:#f4f4f4"':"")+"><td>"+q0+"</td><td>"+nf(v0,2)+"</td><td>"+nf(u0,2)+"</td><td>"+(isFinite(lk)?nf(lk,2):"—")+"</td><td>"+(isFinite(ratio)?nf(ratio,2):"—")+(ratio<1?" 不足":"")+"</td></tr>";
  }
  setH("ertbl",rows);
  var verdict;
  if(tw<=lim)verdict="剩余壁厚已到报废下限（"+nf(lim,2)+" mm）：判冲蚀超差，该单根禁用下井";
  else if(lifeK<0.5)verdict="剩余寿命不足 0.5 千小时（500h）：本开次内到期，安排出井或降排量运行";
  else if(v>10)verdict="流速 "+nf(v,1)+" m/s 偏高（>10）：每提 1 m/s 冲蚀按 2.6 次方放大，评估降档排量或加装防冲蚀短节/台肩堆焊";
  else verdict="壁厚余量与寿命尚在可用域";
  var txt="流速 "+nf(v,2)+" m/s，冲蚀速率 "+nf(u,2)+" mm/千h（岩屑浓度 "+nf(cs,1)+"% 修正后），已损耗 "+nf(lost,2)+" mm，剩余寿命 ≈"+(isFinite(lifeK)?nf(lifeK,2)+" 千h":"充分")+"——"+verdict+"。";
  box.innerHTML=txt;
  setT("erV",nf(v,2)); setT("erU",nf(u,2)); setT("erLost",nf(lost,2)); setT("erLife",isFinite(lifeK)?nf(lifeK,2):"充分");
  window._erLast={v:v,u:u,lost:lost,lifeK:lifeK,lim:lim};
  if(tw<=lim)flash("erflash","壁厚已到报废下限");
  return window._erLast;
}
function erSave(){
  var q=window._erLast||erCalc(); if(!q){flash("erflash","先筛查");return}
  ledger("冲蚀寿命筛查","u "+nf(q.u,2)+" mm/千h，损耗 "+nf(q.lost,2)+" mm，寿命 "+(isFinite(q.lifeK)?nf(q.lifeK,2)+" 千h":"充分"));
  flash("erflash","已记台账");
}

/* ================= v13-20261209 ④邻井对比速查 ================= */
function cmpStat(w){
  var rd=w.rd||[],m=0,hh=0;
  rd.forEach(function(x){var a=Number(x.a),b=Number(x.b),r=Number(x.r);if(isFinite(a)&&isFinite(b)&&b>a){m+=b-a;hh+=(b-a)*(isFinite(r)?r:0)/60}});
  var rop=hh>0?m/hh:NaN;
  var trMin=0;(w.tr||[]).forEach(function(x){trMin+=Number(x.min)||0});
  var drillH=rop>0?m/rop:0;
  var npt=drillH>0?trMin/(drillH*60)*100:NaN;
  var b=w.base||{};
  return {name:w.name,type:b.type||"",depth:b.depth||0,mud:b.mud||0,m:m,h:hh,rop:rop,trMin:trMin,npt:npt,led:(w.ledgers||[]).length,rdN:rd.length};
}
function renderCMP(){
  var t=document.getElementById("cmptbl"); if(!t)return;
  var rows=DB.wells.map(cmpStat);
  var h="<tr><th>井名</th><th>类型</th><th>井深 m</th><th>密度</th><th>累计进尺 m</th><th>钻进小时 h</th><th>平均机速 m/h</th><th>米钻时 min/m</th><th>中断分钟</th><th>复杂率 %</th><th>台账条</th><th>d表行</th></tr>";
  var best=-1,bRop=0;
  rows.forEach(function(x){if(x.rop>bRop){bRop=x.rop;best=rows.indexOf(x)}});
  rows.forEach(function(x,i){
    var cur=i===DB.cur;
    h+="<tr"+(cur?" style='background:#fff6e0'":"")+"><td>"+esc(x.name)+(cur?" ◀当前":"")+"</td><td>"+esc(x.type)+"</td><td>"+nf(x.depth,0)+"</td><td>"+nf(x.mud,2)+"</td><td>"+nf(x.m,0)+"</td><td>"+nf(x.h,1)+"</td><td>"+(i===best&&isFinite(x.rop)?"<b>"+nf(x.rop,1)+"★</b>":nf(x.rop,1))+"</td><td>"+nf(isFinite(x.rop)?60/x.rop:NaN,2)+"</td><td>"+nf(x.trMin,0)+"</td><td>"+nf(x.npt,1)+"</td><td>"+x.led+"</td><td>"+x.rdN+"</td></tr>";
  });
  if(rows.length<2)h+="<tr><td colspan='12' class='mut'>本机只有 1 口井——先建邻井并录入 d 指数表/中断表，才有对比意义</td></tr>";
  t.innerHTML=h;
  window._cmpRows=rows;
}
function cmpXls(){
  var rows=window._cmpRows||DB.wells.map(cmpStat);
  if(!rows.length){flash("cmpf","暂无井");return}
  var inner="<table><tr><th>井名</th><th>类型</th><th>井深m</th><th>密度</th><th>进尺m</th><th>钻进h</th><th>平均机速m/h</th><th>米钻时min/m</th><th>中断min</th><th>复杂率%</th></tr>";
  rows.forEach(function(x){inner+="<tr><td>"+esc(x.name)+"</td><td>"+esc(x.type)+"</td><td>"+nf(x.depth,0)+"</td><td>"+nf(x.mud,2)+"</td><td>"+nf(x.m,0)+"</td><td>"+nf(x.h,1)+"</td><td>"+nf(x.rop,1)+"</td><td>"+nf(isFinite(x.rop)?60/x.rop:NaN,2)+"</td><td>"+nf(x.trMin,0)+"</td><td>"+nf(x.npt,1)+"</td></tr>"});
  inner+="</table><p>数据来源：本机 d 指数表与起下钻中断表，生成 "+stamp()+"。</p>";
  dl("邻井对比_"+stamp().slice(0,10)+".xls",xlsWrap("邻井对比速查",inner),"application/vnd.ms-excel");
  flash("cmpf","已导出")
}

/* ================= v14-20261209 ①溢流应急处置时序卡 ================= */
var YJ_STEPS=[
 ["发现与初步控制","发信号：停转盘、停泵、上提方钻杆至转盘面以上","1"],
 ["发现与初步控制","开泵挡不了则停泵，按工况正确座位：起下钻中抢接钻具止回阀/旋塞并关半封","1"],
 ["发现与初步控制","坐岗观察：记录溢流量、泵冲停后井口返出，班报注明时刻","0"],
 ["关井","软关井程序：开液动阀→关防喷器→关节流阀试关井，全程报告平台调度","1"],
 ["关井","记录关井套压 SICP、立压 SIPP、钻井液增量（15min 后复核一次）","1"],
 ["关井","起下钻中关井：抢接止回阀后关半封，核对钻具悬重变化，禁止硬顶关全封","1"],
 ["求压与决策","汇报并测算压井密度，确定压井方法（工程师法/司钻法/等待加重）","1"],
 ["求压与决策","检查压井装置：重浆量、加重材料储备、液气分离器、点火预案（含硫井）","0"],
 ["压井施工","开泵排量上到压井排量，节流控制使套压按卡表跟踪","1"],
 ["压井施工","重浆至钻头跟踪环空套压；替喷见重浆返出、套压归零","1"],
 ["压井确认","停泵关井观察 30min：套压、立压不回升，泥浆池不再上涨","1"],
 ["压井确认","全井循环均匀，起钻前短起下通井（视情况）","0"],
 ["压井确认","记压井施工总结入台账，恢复作业申请签字","0"]
];
function yjCalc(){
  var box=document.getElementById("yjHg"); if(!box)return null;
  var gain=gv("yjGain")||0, ann=gv("yjAnn")||0.0633, ty=gv0("yjType")||"kq";
  var hg=ann>0&&gain>0?gain/ann:0;
  var sicp="—",rk="—";
  if(lastKl){sicp=nf(lastKl.sicp,1);rk=nf(lastKl.rk,3)}
  setT("yjHg",hg>0?nf(hg,0):"—");setT("yjSicp",sicp);setT("yjRk",rk);
  var w=W(),st=(w.yj&&w.yj.done)||{};
  var msg,cls;
  if(!lastKl){msg="<span class='mut'>未做压井计算——本卡先按量级判断：溢流 "+nf(gain,1)+" m³"}
  else{msg="<span class='"+(lastKl.sicp>10?"warn":"")+"'>已联动关井参数：SICP "+nf(lastKl.sicp,1)+" MPa，压井密度 "+nf(lastKl.rk,3)+" g/cm³；溢流 "+nf(gain,1)+" m³"}
  if(ty==="kq"){msg+="，气侵——气柱滑脱上升膨胀，节流泄压时盯紧套压，禁止长时间关井不循环</span>"}
  else if(ty==="shui"){msg+="，水侵——密度敏感性高，先地面除砂除气恢复密度再压井</span>"}
  else{msg+="，油侵——上窜速度较慢但易乳化，压井液中加润湿剂，防再次溢流</span>"}
  if(hg>L_est()/3)msg+=" <span class='warn'>气柱折算高度已达井深 1/3 量级，环空膨胀段套压上升快，控制泄压节奏</span>";
  setH("yjVerd","<div class='rbox'>"+msg+"</div>");
  var h="<table><tr><th>阶段</th><th>动作</th><th>完成</th></tr>",done=0,tot=0;
  YJ_STEPS.forEach(function(s,i){
    if(!s[1])return;tot++;
    var chk=st[i]?" checked":"";if(st[i])done++;
    h+="<tr><td>"+s[0]+"</td><td>"+s[1]+"</td><td><input type='checkbox' data-yj='"+i+"'"+chk+"></td></tr>";
  });
  h+="</table>";setH("yjSteps",h);
  setT("yjScore",done+"/"+tot);
  window._yjLast={gain:gain,hg:hg,done:done,tot:tot,ty:ty};
  return window._yjLast;
}
function L_est(){var b=W().base||{};return Number(b.depth)||3000}
function yjReset(){var w=W();w.yj={done:{}};save();yjCalc();flash("yjflash","已清空")}
function yjSave(){var q=window._yjLast||yjCalc();if(!q){flash("yjflash","先刷新");return}
  var tn={kq:"气侵",shui:"水侵",you:"油侵"}[q.ty]||q.ty;
  ledger("溢流应急","溢流 "+nf(q.gain,1)+" m³（"+tn+"，气柱≈"+nf(q.hg,0)+" m），时序完成 "+q.done+"/"+q.tot);
  flash("yjflash","已记台账")}

/* ================= v14-20261209 ②班报表速填卡 ================= */
function bbRows(){var w=W();if(!w.bb)w.bb=[];return w.bb}
function bbFillDefault(){
  var d=document.getElementById("bbDate"); if(!d)return;
  d.value=stamp().slice(0,10);
  var r=bbRows(),last=r.length?r[r.length-1]:null;
  if(last){document.getElementById("bbPrev").value=last.end||"";
    document.getElementById("bbLast").textContent="上次："+(last.date||"")+" "+(last.shift||"")+" 班末 "+nf(last.end,1)+" m";}
}
function bbGen(){
  var box=document.getElementById("bbSum"); if(!box)return null;
  var date=gv0("bbDate")||stamp().slice(0,10),shift=gv0("bbShift")||"白班";
  var end=gv("bbDepth"),prev=gv("bbPrev");
  var drill=gv("bbDrill")||0,ream=gv("bbReaming")||0,trip=gv("bbTrip")||0,circ=gv("bbCirc")||0,npt=gv("bbNpt")||0,other=gv("bbOther")||0;
  var sum=drill+ream+trip+circ+npt+other;
  var prog=gv("bbProg"); if(!isFinite(prog)||prog<=0){prog=(isFinite(end)&&isFinite(prev))?end-prev:0}
  var rop=(drill+ream)>0&&prog>0?prog/(drill+ream):NaN;
  var mt=isFinite(rop)&&rop>0?60/rop:NaN;
  setT("bbSum",nf(sum,1));setT("bbRate",sum>0?nf(sum/8*100,0)+"%":"—");
  setT("bbPure",sum>0?nf(drill/sum*100,0)+"%":"—");
  setT("bbRop",isFinite(rop)?nf(rop,2):"—");setT("bbMt",isFinite(mt)?nf(mt,1):"—");
  setT("bbNptR",sum>0?nf(npt/sum*100,0)+"%":"—");
  var msg=[],cls="ok";
  if(sum>8.6){msg.push("<span class='warn'>时间合计 "+nf(sum,1)+" h 超一班 8h+加班阈值，核对是否把跨班时间重复计入</span>");cls="warn"}
  else if(sum<6.5){msg.push("<span class='warn'>时间合计仅 "+nf(sum,1)+" h，有 "+nf(8-sum,1)+" h 未归类——交班前补全</span>");cls="warn"}
  else msg.push("<span class='ok'>时间归类合理（合计 "+nf(sum,1)+" h）</span>");
  if(isFinite(prog)&&prog<0)msg.push("<span class='warn'>班进尺为负（班末井深小于上班）——核对两井深是否同口径（完钻/方入）</span>");
  if(isFinite(end)&&isFinite(prev)&&isFinite(prog)&&prog>0&&(end-prev)>0&&Math.abs(prog-(end-prev))>0.5)msg.push("<span class='mut'>手填进尺与井深差值不一致（"+nf(prog,1)+" vs "+nf(end-prev,1)+"），以井深差为准复核</span>");
  if(isFinite(rop)&&rop<3&&drill>1)msg.push("<span class='mut'>班机速 "+nf(rop,2)+" m/h 偏低，若为复杂层段属正常，否则查钻压/排量匹配</span>");
  setH("bbVerd","<div class='rbox'>"+msg.join("；")+"</div>");
  var mud=gv("bbMud")||W().base.mud||1.3;
  var wob=gv("bbWob"),rpm=gv("bbRpm"),fl=gv("bbFlow"),note=gv0("bbNote")||"";
  var lines=[];
  lines.push("【钻井班报速填】"+date+" "+shift);
  lines.push("井深："+nf(end,1)+" m（上班 "+nf(prev,1)+" m，进尺 "+nf(prog,1)+" m）");
  lines.push("时间：钻进(含划眼) "+nf(ream,1)+"｜纯钻 "+nf(drill,1)+"｜起下钻 "+nf(trip,1)+"｜循环 "+nf(circ,1)+"｜复杂 "+nf(npt,1)+"｜其他 "+nf(other,1)+" h，合计 "+nf(sum,1)+" h");
  lines.push("机速 "+(isFinite(rop)?nf(rop,2):"—")+" m/h｜米钻时 "+(isFinite(mt)?nf(mt,1):"—")+" min/m｜纯钻占比 "+(sum>0?nf(ream/sum*100,0):"—")+"%｜NPT "+(sum>0?nf(npt/sum*100,0):"—")+"%");
  if(isFinite(wob)||isFinite(rpm)||isFinite(fl))lines.push("参数：WOB "+(isFinite(wob)?wob:"—")+"t｜rpm "+(isFinite(rpm)?rpm:"—")+"｜Q "+(isFinite(fl)?fl:"—")+" L/s｜密度 "+nf(mud,2));
  if(note)lines.push("复杂/异常："+note);
  lines.push("（"+W().name+" · 现场工具箱速填，正式班报以统报表为准）");
  var ta=lines.join("\n");
  var pre=document.getElementById("bbText");pre.style.display="block";pre.textContent=ta;
  window._bbLast={date:date,shift:shift,end:end,prev:prev,prog:prog,drill:ream,ream:ream,trip:trip,circ:circ,npt:npt,other:other,sum:sum,rop:rop,text:ta,note:note};
  return window._bbLast;
}
function bbCalc(){return bbGen()}
function bbCopy(){
  var q=window._bbLast||bbGen();if(!q){flash("bbflash","先生成");return}
  var pre=document.getElementById("bbText");pre.style.display="block";pre.textContent=q.text;
  try{var r=document.createRange();r.selectNodeContents(pre);var sel=window.getSelection();sel.removeAllRanges();sel.addRange(r);document.execCommand("copy");sel.removeAllRanges();flash("bbflash","已复制")}
  catch(e){flash("bbflash","请手动全选复制")}
}
function bbSave(){
  var q=window._bbLast||bbGen();if(!q){flash("bbflash","先生成");return}
  if(!(isFinite(q.end)&&q.end>0)){flash("bbflash","填班末井深");return}
  var r=bbRows();
  if(r.length&&r[r.length-1].date===q.date&&r[r.length-1].shift===q.shift){r.pop()}
  r.push({date:q.date,shift:q.shift,end:q.end,prog:q.prog,drill:q.drill,trip:q.trip,circ:q.circ,npt:q.npt,other:q.other,sum:q.sum,note:q.note});
  if(r.length>60)r.splice(0,r.length-60);
  save();ledger("班报速填",q.date+" "+q.shift+" 进尺 "+nf(q.prog,1)+" m，机速 "+(isFinite(q.rop)?nf(q.rop,2):"—")+" m/h");
  bbFillDefault();flash("bbflash","已入台账并记班次");
}
function bbXls(){
  var r=bbRows();if(!r.length){flash("bbflash","暂无班报");return}
  var inner="<table><tr><th>日期</th><th>班别</th><th>班末井深m</th><th>进尺m</th><th>钻进h</th><th>起下钻h</th><th>循环h</th><th>复杂h</th><th>其他h</th><th>合计h</th><th>简述</th></tr>";
  r.forEach(function(x){inner+="<tr><td>"+esc(x.date)+"</td><td>"+esc(x.shift)+"</td><td>"+nf(x.end,1)+"</td><td>"+nf(x.prog,1)+"</td><td>"+nf(x.drill,1)+"</td><td>"+nf(x.trip,1)+"</td><td>"+nf(x.circ,1)+"</td><td>"+nf(x.npt,1)+"</td><td>"+nf(x.other,1)+"</td><td>"+nf(x.sum,1)+"</td><td>"+esc(x.note||"")+"</td></tr>"});
  inner+="</table><p>数据来源：本机班报速填记录，生成 "+stamp()+"。正式班报以队统报表为准。</p>";
  dl("班报台账_"+stamp().slice(0,10)+".xls",xlsWrap("班报台账",inner),"application/vnd.ms-excel");
  flash("bbflash","已导出")
}

/* ================= v15-20261209 ①键槽卡钻专项筛查 ================= */
function jcCalc(){
  var box=document.getElementById("jcVerd"); if(!box)return null;
  var dls=gv("jcDls")||0,trips=gv("jcTrips")||0,rot=gv0("jcRot")==="1",feat=gv0("jcFeat")||"tripup";
  var ropStep=gv0("jcRop")==="1",rep_=gv0("jcRepeat")==="1",inc=gv("jcInc")||0;
  var sc=0,pts=[];
  if(dls>10){sc+=3;pts.push("DLS "+nf(dls,1)+"°/30m 超 10，高曲率")}
  else if(dls>6){sc+=2;pts.push("DLS "+nf(dls,1)+"°/30m 偏大（&gt;6）")}
  if(trips>12){sc+=3;pts.push("起下钻 "+trips+" 次，反复经过同一曲率点")}
  else if(trips>6){sc+=2;pts.push("起下钻 "+trips+" 次，已达键槽发育量级")}
  if(!rot){sc+=2;pts.push("未旋转起钻，无回转补偿")}
  if(feat==="tripup"){sc+=3;pts.push("仅起钻遇阻、下放自如——键槽典型征状")}
  else if(feat==="both")pts.push("起下均阻——兼有沉砂/缩径可能，先查清洁度");
  else if(feat==="circ")pts.push("循环正常遇卡——支持机械阻卡而非压差");
  else pts.push("扭矩增大/憋泵——更指向泥包或沉砂埋钻，键槽依据弱");
  if(rep_){sc+=2;pts.push("阻卡深度重复固定——槽肩位置吻合")}
  if(ropStep){sc+=1;pts.push("钻速台阶式下降——遇硬层形成槽底的旁证")}
  var verdict,cls;
  if(sc>=6){verdict="高度疑似键槽卡钻（计 "+sc+" 分）";cls="warn"}
  else if(sc>=3){verdict="关注键槽风险（计 "+sc+" 分）";cls="warn"}
  else{verdict="暂不指向键槽（计 "+sc+" 分），按判别矩阵查其他类型";cls="ok"}
  var act="";
  if(sc>=6)act="<div class='rbox'><b>处置顺序：</b>①禁止硬提——下放+回转划眼通过，划眼参数：低转速高挡、轻压（≤5t）、小排量；②通过后该段每柱停泵划眼 2~3 次修壁；③起钻至该段前 100m 减速至 0.3 m/s；④下次下钻全程记录该深度悬重/扭矩基线；⑤若三次划眼仍阻，安排通井划眼一趟并检查钻杆接头磨损（键槽槽肩易产生横向刻痕与疲劳源）。</div>";
  else if(sc>=3)act="<div class='rbox'>预防性执行：该井段起钻降速、下放试程确认，划眼一次并记录阻卡深度变化趋势（每次记 10m 精度）。</div>";
  setH("jcVerd","<div class='rbox "+cls+"'><b>"+verdict+"</b>　井斜 "+nf(inc,0)+"°；"+pts.join("；")+"</div>"+act);
  window._jcLast={dls:dls,trips:trips,sc:sc,verdict:verdict.replace(/<[^>]*>/g,"")};
  return window._jcLast;
}
function jcSave(){var q=window._jcLast||jcCalc();if(!q){flash("jcflash","先筛查");return}
  ledger("键槽筛查","DLS "+nf(q.dls,1)+"°/30m·起下 "+q.trips+" 次·评分 "+q.sc+"："+q.verdict);
  flash("jcflash","已记台账")}

/* ================= v15-20261209 ②应力破碎型漏失与承压能力 ================= */
function lgCalc(){
  var box=document.getElementById("lgEmd"); if(!box)return null;
  var D=gv("lgD"),rho=gv("lgRho"),P=gv("lgP")||0,rate=gv("lgRate")||0;
  var type=gv0("lgType")||"breath",fg=gv("lgFg"),shoe=gv("lgShoe"),sfg=gv("lgShoeFg");
  if(!(D>0&&rho>0)){flash("lgflash","填漏层深/密度");return null}
  var emd=rho+P/0.0098/D;
  var cap=isFinite(fg)&&fg>0?fg:(isFinite(sfg)&&sfg>0?sfg-0.03:NaN);
  var now=rho+P/0.0098/D;
  var gap=cap>0?cap-now:NaN;
  setT("lgEmd",nf(emd,3));setT("lgCap",cap>0?nf(cap,3):"—");setT("lgNow",nf(now,3));
  setT("lgGap",isFinite(gap)?nf(gap,3):"—");
  var msg=[],cls="";
  if(isFinite(cap)&&gap<0){msg.push("<span class='warn'>可提余量为负——所需平衡压力已超承压极限，属漏溢同层，须承压堵漏＋欠平衡预案，禁止盲目提密度</span>");cls="warn"}
  else if(isFinite(gap)&&gap<0.05){msg.push("<span class='warn'>提密窗口仅 "+nf(gap,3)+" g/cm³，过窄——以随钻堵漏/LCM 级配维持，提密度每次≤0.02 并观察漏速</span>")}
  else if(isFinite(gap))msg.push("<span class='ok'>尚有 "+nf(gap,3)+" g/cm³ 提密余量（受"+(isFinite(fg)&&fg>0?"漏层承压":"鞋深破裂")+"控制）</span>");
  else msg.push("<span class='mut'>未填承压/鞋深数据——无法给提密上限，建议先做承压试验或引用邻井数据</span>");
  if(type==="breath")msg.push("呼吸性漏失：核心是压住波动——降排量至刚好携岩、起下钻限速（分项见起下钻速度卡）、开停泵缓给，禁用瞬时高压顶冲");
  else if(type==="partial")msg.push("部分漏失（漏速 "+nf(rate,0)+" m³/h）：维持平衡钻进＋0.5~1% 级配 LCM（1/3 裂缝宽原则），漏速突增即停钻循环观察");
  else msg.push("完全失返：按分段堵漏/桥塞+挤注程序，返面前井筒保持灌满（灌浆亏深卡同步盯），防失返诱发溢流");
  if(rate>30)msg.push("<span class='warn'>漏速 &gt;30 m³/h 属恶性漏失，单纯提密度不可行，走凝胶+桥塞或水泥塞体系</span>");
  setH("lgAdv","<div class='rbox'>"+msg.join("；")+"</div>");
  window._lgLast={D:D,emd:emd,cap:cap,gap:gap,type:type,rate:rate};
  return window._lgLast;
}
function lgSave(){var q=window._lgLast||lgCalc();if(!q){flash("lgflash","先校核");return}
  ledger("承压校核","漏层 "+nf(q.D,0)+" m 承压当量 "+nf(q.emd,3)+"，提密余量 "+(isFinite(q.gap)?nf(q.gap,3):"—")+" g/cm³");
  flash("lgflash","已记台账")}

/* ================= v15-20261209 ③固化性地层预测 ================= */
function gtCalc(){
  var box=document.getElementById("gtVerd"); if(!box)return null;
  var lith=gv0("gtLith")||"salt",ref=gv("gtRef"),rho=gv("gtRho");
  var dxc=gv("gtDxc")||0,tor=gv("gtTor")||0,cut=Number(gv0("gtCut"))||0,cal=gv("gtCal")||0,ropv=gv("gtRop");
  var hit=0,sig=[];
  if(isFinite(ropv)&&ropv>0&&ropv<2){hit++;sig.push("钻时 "+nf(ropv,1)+" min/m 异常快（盐/膏层可钻性高，进该段征兆）")}
  if(dxc>=8){hit++;sig.push("dxc +"+nf(dxc,0)+"%（欠压实/微缝发育）")}
  if(tor>=10){hit++;sig.push("扭矩 +"+nf(tor,0)+"%（井眼收缩趋势）")}
  if(cut>=1){hit++;sig.push(cut>=2?"岩屑盐晶/石膏明显（≥5%）":"岩屑初见盐晶/石膏")}
  if(cal>15){hit++;sig.push("井径扩大 "+nf(cal,0)+"%（缩径前垮塌/溶蚀）")}
  var names={salt:"盐膏层",coal:"煤层",shale:"水敏页岩",aneshydrite:"硬石膏"};
  var nm=names[lith]||lith,verdict,cls,tip="";
  if(hit>=2){verdict="预警："+nm+" 高风险（"+hit+"/5 参数命中："+sig.join("；")+"）";cls="warn";
    if(lith==="salt")tip="盐膏段预案：提前 30m 提密度到位、起钻分段短起下防缩径、下套管前通井两次，注意蠕变缩径在停钻后持续发育（下套管时间窗按设计留足）";
    else if(lith==="coal")tip="煤层段预案：密度按平衡＋0.05、加防塌润滑剂、控制泡泥浆时间，煤层瓦斯段同步升级坐岗（见 H₂S/气体卡）";
    else if(lith==="shale")tip="水敏页岩预案：提高 K⁺ 与包被（用下方配方卡核算加料）、控制滤失≤5 mL、起钻遇阻即划眼不许硬提";
    else tip="硬石膏段预案：提前提高黏度携带膨胀碎屑，防沉砂卡，注意钙侵污染征兆（滤失突增）";
  }else if(hit===1){verdict="关注："+nm+"（1/5 参数命中："+sig.join("；")+"），进入前 50m 加密录井与扭矩跟踪";cls="warn"}
  else{verdict="当前参数未命中预警（该段岩性判断："+nm+"），保持监测";cls="ok"}
  setH("gtVerd","<div class='rbox "+cls+"'>"+verdict+(tip?"<br>"+tip:"")+"</div>");
  window._gtLast={lith:lith,hit:hit,ref:ref,rho:rho,verdict:verdict};
  return window._gtLast;
}
function gtDens(){
  var box=document.getElementById("gtWin"); if(!box)return;
  var q=window._gtLast||gtCalc(); if(!q){flash("gtflash","先判别");return}
  var ref=q.ref,rho=q.rho;
  var lg=window._lgLast;
  var start=(isFinite(ref)&&isFinite(rho))?Math.max(rho,ref+0.02):(isFinite(rho)?rho:NaN);
  var caps=[];
  if(lg&&isFinite(lg.cap))caps.push(lg.cap-0.03);
  if(lg&&isFinite(lg.emd))caps.push(lg.emd-0.03);
  var top=caps.length?Math.min.apply(null,caps):NaN;
  var wid=isFinite(start)&&isFinite(top)?top-start:NaN;
  var lowTip=(q.lith==="salt"&&isFinite(start)&&start<1.45)?" <span class='warn'>（盐膏层建议起点不低于蠕变经验下限 1.45）</span>":"";
  var h="<div class='rbox'>建议密度窗口：<b>"+(isFinite(start)?nf(start,2):"—")+" ~ "+(isFinite(top)?nf(top,2):"—")+" g/cm³</b>"+lowTip;
  if(!isFinite(top))h+=" <span class='mut'>（上限未定：请到漏失页「应力破碎型漏失」卡填承压/鞋深数据）</span>";
  else if(wid<0)h+=" <span class='warn'>窗口为负——漏溢同层，转承压堵漏预案</span>";
  else if(wid<0.05)h+=" <span class='warn'>窗口宽 "+nf(wid,3)+"＜0.05，须配合随钻封堵，不能只靠提密度</span>";
  else h+=" <span class='ok'>窗口宽 "+nf(wid,3)+"，按每趟≤0.03 渐进提密</span>";
  h+="</div>";setH("gtWin",h);
}
function gtSave(){var q=window._gtLast||gtCalc();if(!q){flash("gtflash","先判别");return}
  var wq=W();if(!wq.gt)wq.gt=[];
  wq.gt.push({t:stamp(),lith:q.lith,hit:q.hit});if(wq.gt.length>30)wq.gt.splice(0,wq.gt.length-30);
  ledger("地层预警",(gv0("gtTop")||"?")+"~"+(gv0("gtBot")||"?")+" m："+q.verdict.replace(/<[^>]*>/g,""));
  flash("gtflash","已记台账")}

/* ================= v15-20261209 ④抑制性防塌泥浆配方核算 ================= */
function ftCalc(){
  var box=document.getElementById("ftKCl"); if(!box)return null;
  var V=gv("ftV"),K0=gv("ftK0")||0,K1=gv("ftK1")||0,PV=gv("ftPV"),YP=gv("ftYP"),FL=gv("ftFL"),sol=gv("ftSol"),sens=gv0("ftSens")||"mid";
  if(!(V>0)){flash("ftflash","填浆量");return null}
  var dK=Math.max(K1-K0,0);
  var kcl=dK>0?V*dK/0.524/1000:0;
  setT("ftKCl",dK>0?nf(kcl,1):"0（已达目标）");
  var ratio=PV>0?YP/PV:NaN;
  setT("ftRatio",isFinite(ratio)?nf(ratio,2):"—");
  var flow,flowCls;
  if(!isFinite(ratio)){flow="填 PV/YP";flowCls=""}
  else if(ratio<0.2){flow="偏弱——岩屑床/固相沉积风险";flowCls="warn"}
  else if(ratio>0.5){flow="偏强——激动压力升高，剪切稀释不足";flowCls="warn"}
  else{flow="平衡良好";flowCls="ok"}
  setH("ftFlow","<span class='"+flowCls+"'>"+flow+"</span>");
  setT("ftGel",isFinite(ratio)&&ratio>0.5?"降切力优先（查固相/钙侵）":"初切1~3 Pa，终切≤3×初切");
  var msg=[];
  if(dK<=0)msg.push("<span class='ok'>K⁺ 已达目标 "+nf(K1,0)+" mg/L，维持跟踪即可（每 2h 测一次，起下钻前复测）</span>");
  else msg.push("补 K⁺ "+nf(dK,0)+" mg/L 需 KCl ≈ "+nf(kcl,2)+" t（一次性补加不超过 1/2 差值，分两班加，防絮凝）");
  if(isFinite(FL)&&FL>5&&sens!=="salt")msg.push("<span class='warn'>滤失 "+nf(FL,1)+" mL＞5：页岩段先降滤失（ SMP/改性淀粉 0.3~0.5%）再谈提 K⁺，滤失不控 K⁺ 白加</span>");
  if(isFinite(sol)&&sol>12)msg.push("<span class='warn'>固相估 "+nf(sol,1)+"＞12%：优先强化固控（除砂→除泥→离心机逐级投用），高固相下任何抑制剂效率都打折</span>");
  if(sens==="salt")msg.push("盐膏层段：KCl 为辅，转（欠）饱和盐体系＋耐高温处理剂，K⁺ 目标不适用本判据");
  else if(sens==="high")msg.push("强水敏：建议 K⁺ 10000~15000 并复配包被剂 0.1~0.3%＋润滑剂 1~2%；起钻遇阻即划眼");
  setH("ftAdv","<div class='rbox'>"+msg.join("；")+"</div>");
  window._ftLast={V:V,dK:dK,kcl:kcl,ratio:ratio};
  return window._ftLast;
}
function ftSave(){var q=window._ftLast||ftCalc();if(!q){flash("ftflash","先核算");return}
  var wq=W();if(!wq.ft)wq.ft=[];
  wq.ft.push({t:stamp(),V:q.V,kcl:q.kcl});if(wq.ft.length>30)wq.ft.splice(0,wq.ft.length-30);
  ledger("防塌配方","浆量 "+nf(q.V,0)+" m³，补 K⁺ "+nf(q.dK,0)+" mg/L 需 KCl "+nf(q.kcl,1)+" t，YP/PV="+(isFinite(q.ratio)?nf(q.ratio,2):"—"));
  flash("ftflash","已记台账")}

/* v12 联动 */
document.addEventListener("change",function(e){
  var el=e.target;
  if(el&&/^(xiLith|wpGrade|cuType|cuLeak|seTemp)$/.test(el.id)){
    if(el.id==="xiLith")xiCalc();
    else if(el.id==="wpGrade")wpCalc();
    else cuCalc();
    return}
  if(el&&/^fp/.test(el.id)){fpCalc();return}
  if(el&&/^tq/.test(el.id)){tqCalc();return}
  if(el&&el.id==="bfH2s"){bfCalc();return}
  if(el&&el.dataset&&el.dataset.fz!==undefined&&el.dataset.fz!==""){var fzw=W();if(!fzw.fz)fzw.fz=[];var fr=fzw.fz[Number(el.dataset.fz)];if(fr){var ff=el.dataset.f;fr[ff]=(ff==="state"||ff==="type"||ff==="date")?el.value:(parseFloat(el.value)||0);save();renderFZ()}return}
  if(el&&/^(jc|lg|gt|ft)/.test(el.id)){
    if(el.id==="gtTop"||el.id==="gtBot")return;
    if(/^jc/.test(el.id))jcCalc();
    else if(/^lg/.test(el.id))lgCalc();
    else if(/^gt/.test(el.id)){if(window._gtLast)gtCalc()}
    else if(/^ft/.test(el.id))ftCalc();
    return}
  var d=el.dataset;
  if(d&&d.yj!==undefined){var w=W();if(!w.yj)w.yj={done:{}};w.yj.done[Number(d.yj)]=el.checked?1:0;save();
    var st=w.yj.done,tot=0,dn=0;YJ_STEPS.forEach(function(s,i){if(s[1]){tot++;if(st[i])dn++}});setT("yjScore",dn+"/"+tot);return}
  if(el&&(el.id==="bbDate"||el.id==="bbShift")){return}
});
document.addEventListener("change",function(e){var el=e.target;if(el&&el.id==="pkMode"){pkCalc();return}if(el&&el.id==="soPerm"){soCalc();return}if(el&&el.id==="soType"){soCalc();return}if(el&&(el.id==="msUse")){msCalc();return}if(el&&el.id==="wfCollar"){wfCalc();return}if(el&&el.id==="lsLedger"){lsCalc();return}if(el&&el.id==="sgMode"){sgCalc();return}if(el&&el.id==="bkType"){var _ct=document.getElementById("cuType");if(_ct&&_ct.value!==el.value){_ct.value=el.value;cuCalc()}bkCalc();return}if(el&&el.id==="rsRet"){rsCalc();return}});
document.addEventListener("input",function(e){
  var el=e.target,d=el.dataset;
  if(d&&d.bl!==undefined&&d.bl!==""){var row=blRows()[Number(d.bl)];if(row){var f=d.f;row[f]=(f==="name"||f==="type"||f==="iadc")?el.value:(parseFloat(el.value)||0);save();return}
  }
});
document.addEventListener("change",function(e){
  var el=e.target,d=el.dataset;
  if(d&&d.npt2!==undefined&&d.npt2!==""){var o=npt2Rows()[Number(d.npt2)]||{};o[d.f==="owner"?"owner":"note"]=el.value;W().npt2[d.npt2]=o;save();return}
  if(d&&d.bl!==undefined&&d.bl!==""){var row=blRows()[Number(d.bl)];if(row){row[d.f]=el.value;save()}}
});
/* v13 联动 */
["lfQ","lfRho","lfNoz","lfP1","lfP2","lfLoss"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",lfCalc)});
["exLh","exLv","exArc","exMu","exW","exRho","exPush","exWob","exHook","exSafe"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",exCalc)});
var exm=document.getElementById("exMode");if(exm)exm.addEventListener("change",exCalc);
["xiSw","xiK","xiRho","xiFL","xiV"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",xiCalc)});
["wpOd","wpT0","wpT","wpP","wpHrs"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",wpCalc)});
["cuTemp","cuH","cuNeed"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",cuCalc)});
["gqD","gqd","gqL","gqRho","gqV","gqK","gqFg","gqWin"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",gqCalc)});
["wmMethod","wmQ","wmTub","wmAnn","wmSurf","wmMix","wmKick","wmK"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",wmCalc)});
["fwHead","fwCirc"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("change",fwCalc)});
["fwTop","fwT","fwCost","fwFishCap","fwToolCap","fwToolTq","fwQ","fwAnn"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",fwCalc)});
/* v11 联动 */
["csmud","uaKop","uaMu","uaClay","uaPsi","uaThrust","uaSt","uaStage"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",uaCalc)});
var uam=document.getElementById("uaMode");if(uam)uam.addEventListener("change",uaCalc);
["caCent","caMp","caMc","caRho1","caQ","caH","caLossT","caLossC"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",cemAdd)});

/* v10 联动 */
document.addEventListener("input",function(e){
  var el=e.target;
  if(el.id==="bhamud"){renderBhaPre()}
  var k=el.dataset&&el.dataset.cx;
  if(k===undefined||k==="")return;
  var row=(W().cx||[])[Number(el.dataset.i)];if(!row)return;
  var f=el.dataset.f;
  row[f]=(f==="name")?el.value:(parseFloat(el.value)||0);
  save();cxCalc();
});
var bsel=document.getElementById("bhaSel");if(bsel)bsel.addEventListener("change",renderBhaPre);
["cxPlan","cxAdv","cxCore","cxGot","cxDi","cxMud","cxROP","cxAux","cxBit"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",cxCalc)});

/* v9 实时联动 */
["dlLen","dlDeg","dlWw"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",dlsCalc)});
var dlo=document.getElementById("dlOpen");if(dlo)dlo.addEventListener("change",dlsCalc);
["ptV","ptK","ptRp","ptKp","ptRt","ptR0"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",ptCalc)});
["sdCols","sdMin","sdColL","sdDi","sdPump","sdD","sdd","sdMud"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",spdCalc)});
var sdm=document.getElementById("sdMode");if(sdm)sdm.addEventListener("change",spdCalc);

/* v8 实时联动 */
["ppDepth","ppMud","ppWob","ppTotal"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",function(){ppCalc()})});
["fyL","fyTop","fyBot","fyOd","fyId","fyMud","fyType"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",fyCalc)});
var fyf=document.getElementById("fyFill");if(fyf)fyf.addEventListener("change",fyCalc);
["jtWw","jtCap","jtDcL","jtDcW","jtRes","jtStr","jtK"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",jtCalc)});
["mtTop","mtBot"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",mtCalc)});

/* v3 实时联动 */
["frWw","frMu","frHookMax"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",function(){lastFr=frCalc()})});
["hyD","hyQ","hyPV","hyYP","hyN","hyDi","hyDh","hyd"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",hyCalc)});
["avQ","avD","avd","avP","avL"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",avCalc)});
["plLin","plEff","plSpm"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",plCalc)});
["vfIcp","vfMax","vfStep"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",vfCalc)});

/* v2 实时联动 */
["trL","trDi","trK","trPump"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",function(){lastTr=trCalc()})});
var trm=document.getElementById("trMode");if(trm)trm.addEventListener("change",function(){lastTr=trCalc()});
["h2sPpm","h2sNaoh","h2sVol"].forEach(function(id){var e=document.getElementById(id);if(e)e.addEventListener("input",h2sCalc)});
var dse=document.getElementById("dsearch");if(dse)dse.addEventListener("change",renderLedger);

/* 套管表内编辑 */
document.getElementById("cstbl").addEventListener("change",function(e){
  var el=e.target.closest("[data-c]"); if(!el)return;
  var i=Number(el.dataset.c),f=el.dataset.f,v=el.value;
  csRows()[i][f]=(f==="t"||f==="grade")?v:(parseFloat(v)||0);
  save();csCalc();
});

/* ================= v2：起下钻排空/灌浆 ================= */
function trCalc(){
  var L=gv("trL"),di=gv("trDi"),K=gv("trK")||1.05,pump=gv("trPump")||1.2,mode=document.getElementById("trMode").value;
  if(!(L>0&&di>0)){flash("trflash","检查长度/内径");return null}
  var tubv=0.785*di*di*L*K/1e6;
  var per10=0.785*di*di*27.9*10/1e6;            // 每10柱钻杆内容积（不计K，现场核对用理论值）
  var need=tubv,t=need/pump;
  if(mode==="trip"){need=per10*10;t=need/pump;}  // trip 模式按100柱段展示
  setT("trTubV",nf(tubv,1));setT("trNeed",nf(need,mode==="trip"?2:1));setT("trTime",nf(t,0));
  setT("trSteel",String(Math.ceil(need/8)));setT("trDrop",nf(per10,2));
  return {L:L,di:di,K:K,pump:pump,mode:mode,tubv:tubv,need:need,t:t};
}
function trSave(){
  var r=lastTr||trCalc(); if(!r){flash("trflash","先计算");return}
  var md={empty:"排空",fill:"灌浆",trip:"干起每柱灌回"}[r.mode];
  ledger("起下钻",md+"：L "+nf(r.L,0)+" m，管内 "+nf(r.tubv,1)+" m³，本段需 "+nf(r.need,1)+" m³，灌注≈"+nf(r.t,0)+" min；每10柱理论灌回 "+document.getElementById("trDrop").textContent+" m³；实灌核对："+(document.getElementById("trSwa").value||"—"));
  flash("trflash","已记台账");
}
var lastTr=null;

/* ================= v2：三法对比（依赖 lastKl） ================= */
function k2Calc(){
  var k=lastKl; if(!k){setT("k2AEMD","—");return}
  var shoe=gv("k2Shoe")||0,fg=gv("k2FG")||0;
  var aemd=k.rho-(k.sicp-k.sidpp)/(0.0098*k.TVD);  // U型管：环空液柱当量密度=ρm−(SICP−SIDPP)/(0.0098·TVD)，气侵时低于原浆
  // 气柱高度：SICP=(ρm-ρg)·0.0098·hg → hg=SICP/((ρm-0.25)·0.0098)
  var hg=Math.max(k.sicp-k.sidpp,0)/((k.rho-0.25)*0.0098);  // 气柱高度由套压超立压部分(SICP−SIDP)反推
  var maxcp=fg>0?(fg-k.rho)*0.0098*shoe:NaN;
  var margin=isFinite(maxcp)?maxcp-k.sicp:NaN;
  setT("k2AEMD",nf(aemd,3));setT("k2Gh",nf(hg,0));setT("k2MaxCp",nf(maxcp,1));setT("k2Margin",nf(margin,1));
  var rows=[
    ["项目","司钻法（两循环）","工程师法（一循环）","等待加重法"],
    ["循环次数","2 次（原浆排气→重浆置换）","1 次（直接泵入重浆）","1.x 次（恒套压循环+配浆后置换）"],
    ["关井总时间","长（排气期间不增密度）","最短","中（配浆期间保持循环）"],
    ["套压峰值","高（气柱上移+原浆密度低）","最低","中（初期≈关井套压恒定）"],
    ["立压控制","第一循环保 SIDPP+低排压损；第二循环按 ρk/ρm 降","按手册曲线由 pi 降至 pf","循环期套压恒=SICP；重浆到位后转工程师法"],
    ["适用","气侵、压井液不足需时间配浆、需尽快排出环空气体","压井液已配足、井口与地层条件允许","关井预计时间长、需边循环边配浆（最稳妥常用）"],
    ["本井参考","ρk="+nf(k.rk,3)+"；初始立压 "+nf(k.pk,1)+" MPa","终了立压 "+nf(k.pf,1)+" MPa；需浆 "+nf(k.vol,1)+" m³","保持套压 "+nf(k.sicp,1)+" MPa 恒定循环"]
  ];
  setH("k2tbl","<tr>"+rows[0].map(function(x){return "<th>"+x+"</th>"}).join("")+"</tr>"+rows.slice(1).map(function(r){return "<tr><td><b>"+r[0]+"</b></td><td style='text-align:left'>"+r[1]+"</td><td style='text-align:left'>"+r[2]+"</td><td style='text-align:left'>"+r[3]+"</td></tr>"}).join(""));
  var warn=[];
  if(aemd<k.rho-0.02)warn.push("⚠ AEMD "+nf(aemd,3)+" 低于原浆 "+nf(k.rho,2)+" g/cm³ —— 环空存在气侵，气柱约 "+nf(hg,0)+" m；套压高于立压幅度即侵入量度，关井期按恒定套压法节流泄压。");
  if(isFinite(margin)&&margin<3)warn.push("⚠ 鞋处套压裕度仅 "+nf(margin,1)+" MPa —— 套压接近鞋处破裂压力，节流控制上限，优先等待加重法。");
  warn.push("关井观察期间每 5~10 min 记录立套压：套压升而立压平＝气柱滑脱上移，按恒定套压法节流泄压；立套压同升＝底层继续侵入，立即组织压井。");
  setH("k2Warn",warn.join("<br>"));
}
function k2Save(){
  var k=lastKl; if(!k){flash("k2flash","先点上方压井计算");return}
  ledger("井控三法","ρk "+nf(k.rk,3)+"，AEMD "+document.getElementById("k2AEMD").textContent+"，气柱≈"+document.getElementById("k2Gh").textContent+" m，鞋处允许套压 "+document.getElementById("k2MaxCp").textContent+" MPa；选型建议见对比单");
  flash("k2flash","已记台账");
}

/* ================= v2：H₂S 速算 ================= */
function h2sCalc(){
  var ppm=gv("h2sPpm"),naoh=gv("h2sNaoh")||10,vol=gv("h2sVol")||0;
  if(!isFinite(ppm)){setT("h2sMg","—");return}
  setT("h2sMg",nf(ppm*1.4,1));
  var lvl,act;
  if(ppm<=10){lvl="安全临界内";act="正常作业，加强监测，检测仪随身"}
  else if(ppm<=20){lvl="注意级";act="空呼待命，人员向上风集结，报告值班干部"}
  else if(ppm<=100){lvl="危险级";act="全员佩戴空呼，清点人数，切断非防爆电源，点火预案待命"}
  else{lvl="致命级";act="立即撤离至上风集合点，警戒区封锁，仅空呼抢险组可进入"}
  setT("h2sLvl",lvl);setT("h2sAct",act);
  setT("h2sKg",nf(vol*naoh/100*1000,0));
}
function h2sSave(){
  var ppm=gv("h2sPpm"); if(!isFinite(ppm)){flash("h2sflash","填浓度");return}
  ledger("H₂S","浓度 "+nf(ppm,0)+" ppm（"+document.getElementById("h2sMg").textContent+" mg/m³）＝"+document.getElementById("h2sLvl").textContent+"；行动："+document.getElementById("h2sAct").textContent+"；碱液 "+gv("h2sNaoh")+"%×"+gv("h2sVol")+"m³ 需 NaOH "+document.getElementById("h2sKg").textContent+" kg");
  flash("h2sflash","已记台账");
}

/* ================= v2：井控日历 ================= */
function wcCalc(){
  var st=document.getElementById("wcStart").value,oil=document.getElementById("wcOil").value,bop=document.getElementById("wcBop").value;
  var w=W(); if(!w.wc)w.wc={};
  w.wc.start=st;w.wc.oil=oil;w.wc.bop=bop;save();
  function addDays(ds,n){if(!ds)return "";var d=new Date(ds+"T00:00:00");d.setDate(d.getDate()+n);return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())}
  function daysAfter(ds){if(!ds)return NaN;var d=new Date(ds+"T00:00:00"),n=new Date(new Date().toISOString().slice(0,10)+"T00:00:00");return Math.round((n-d)/864e5)}
  if(!st){setT("wcNext","— 选开钻日期");}
  else{
    var step=oil==="1"?7:15;
    var used=daysAfter(st); var nxt=addDays(st,Math.max(step,Math.ceil((used+1)/step)*step));
    var soon=daysAfter(nxt)<=2;
    setT("wcNext",nxt+(soon?"（≤2天到期！）":"")+"（周期"+step+"天）");
  }
  if(!bop){setT("wcBopTip","— 填上次试验日期");}
  else{var du=daysAfter(bop);setT("wcBopTip",du>=30?("已超 "+(du-30)+" 天未做功能试验！"):(30-du)+" 天后到期（按30天口径提醒）");}
}
function wcSave(){
  var w=W();if(!w.wc||!w.wc.start){flash("wcflash","先填开钻日期");return}
  ledger("井控日历","开钻 "+w.wc.start+"，"+(w.wc.oil==="1"?"已钻开油气层(7天周期)":"未开油气层(15天周期)")+"，下次定期关井 ≈"+document.getElementById("wcNext").textContent+"；BOP 试验提示："+document.getElementById("wcBopTip").textContent);
  flash("wcflash","已记台账");
}

/* ================= v2：今日待办 ================= */
function todoList(){var w=W();if(!w.todo)w.todo=[];return w.todo}
function renderTodo(){
  var t=todoList(),box=document.getElementById("todoBox");
  box.innerHTML=t.length?("<table><tr><th>待办事项</th><th>操作</th></tr>"+t.map(function(x,i){
    return "<tr><td style='text-align:left'>"+esc(x)+"</td><td><button class='btn red sm' data-act='tododel' data-i='"+i+"'>✕</button></td></tr>"}).join("")+"</table>")
    :'<p class="mut">暂无待办。示例：接班核对泥浆性能；低泵冲试验；检查闸板试压记录…</p>';
}
function todoAdd(){var v=prompt("新增待办（一行一条即可）：");if(!v)return;v.split(/\n/).forEach(function(x){x=x.trim();if(x)todoList().push(x)});save();renderTodo()}

/* ================= v3：摩阻粗略 ================= */
function frCalc(){
  var ww=gv("frWw"),mu=gv("frMu")||0.25,hm=gv("frHookMax")||0;
  if(!(ww>0)){flash("frflash","填浮重");return null}
  var f=mu*ww;
  setT("frDown",nf(f,1));setT("frUp",nf(f,1));
  setT("frMargin",hm>0?nf(hm-(ww+f),1):"—");
  document.getElementById("frSlack")&&setT("frSlack",nf(ww-f,1));
  return {ww:ww,mu:mu,f:f};
}
function frSave(){
  var r=lastFr||frCalc(); if(!r){flash("frflash","先计算");return}
  var note="浮重 "+nf(r.ww,1)+" t，μ="+nf(r.mu,2)+"，摩阻≈"+nf(r.f,1)+" t；下钻基线 "+document.getElementById("frSlack").textContent+" t，起钻 "+nf(r.ww+r.f,1)+" t";
  if(document.getElementById("trSwa").value)note+="；备注："+document.getElementById("trSwa").value;
  ledger("摩阻基线",note);
  flash("frflash","已记台账（本井正常起下悬重基线）");
}
var lastFr=null;

/* ================= v3：水力 ================= */
function hyCalc(){
  var D=gv("hyD"),Q=gv("hyQ"),PV=gv("hyPV"),YP=gv("hyYP"),n=gv("hyN")||0.7,di=gv("hyDi"),Dh=gv("hyDh"),d=gv("hyd");
  if(!(D>0&&Q>0&&di>0&&Dh>d)){flash("hyflash","检查输入");return null}
  vWarn("hyflash",[{id:"hyPV",label:"塑性粘度PV",lo:1,hi:120,unit:" mPa·s"},{id:"hyYP",label:"屈服值YP",lo:0,hi:60,unit:" Pa"},{id:"hyQ",label:"排量",lo:5,hi:80,unit:" L/s"}]);
  // 宾汉塑性模型（API RP 13D 常用工程式，英制换算后转 MPa）
  var Ai=Math.PI/4*Math.pow(di/1000,2), Aa=Math.PI/4*(Math.pow(Dh/1000,2)-Math.pow(d/1000,2));
  var Vi=Q/1000/Math.max(Ai,1e-9), Va=Q/1000/Math.max(Aa,1e-9);
  var ViF=Vi*196.85, VaF=Va*196.85, Lft=D*3.28084;
  var diIn=di/25.4, deIn=(Dh-d)/25.4, ypLb=YP*2.08854;
  var pt=(PV*ViF/(1500*diIn*diIn)+ypLb/(225*diIn))*Lft*0.00689476;
  var pa=(PV*VaF/(1000*deIn*deIn)+ypLb/(200*deIn))*Lft*0.00689476;
  var bit=(pt+pa)*0.25;
  setT("hyTube",nf(pt,1));setT("hyAnn",nf(pa,1));setT("hyBit",nf(bit,1));setT("hyPump",nf(pt+pa+bit,1));
  return {pt:pt,pa:pa,bit:bit,pump:pt+pa+bit,Q:Q};
}
function avCalc(){
  var Q=gv("avQ"),D=gv("avD"),d=gv("avd"),P=gv("avP")||0,L=gv("avL")||1;
  if(!(Q>0&&D>d)){flash("avflash","检查输入");return null}
  var area=0.785*(D*D-d*d)/1e6;      // m²
  var v=Q/1000/area;
  var ann=area*L;                      // m³
  var t=ann/(Q/1000)/60;
  var rho=gv("wbMud")||gv("bhamud")||gv("klRho")||1.3;
  var ecd=rho+P/(0.0098*L);
  setT("avV",nf(v,2));setT("avEcd",nf(ecd,2));setT("avT",nf(t,0));
  var ok=v>=0.45?"达标":"偏低——建议提排量或分段提高粘度携岩";
  setT("avOk",ok);
  return {v:v,ecd:ecd,t:t,Q:Q};
}
function avSave(){
  var r=avCalc(); if(!r){flash("avflash","先计算");return}
  ledger("水力","返速 "+nf(r.v,2)+" m/s，ECD "+nf(r.ecd,2)+"，迟到 "+nf(r.t,0)+" min @Q="+nf(r.Q,0)+" L/s");
  flash("avflash","已记台账");
}
function plCalc(){
  var d=gv("plLin"),eff=gv("plEff")||0.92,spm=gv("plSpm")||60;
  if(!(d>0)){return}
  var per=0.785*d*d*0.254*eff/1e6*1000/60*2;  // 三缸每冲排量L/s@1spm: 面积×冲程×缸数修正(3缸×1/冲程节拍≈×2近似)×/60s
  var q1=per*spm, q2=2*q1;
  setT("plPer",nf(per,2));setT("plQ1",nf(q1,1));setT("plQ1m",nf(q1*0.06,2));setT("plQ2",nf(q2,1));
}
/* 容积法台阶表 */
function vfCalc(){
  var icp=gv("vfIcp"),mx=gv("vfMax"),st=gv("vfStep")||0.5;
  if(!(icp>0&&mx>icp&&st>0)){flash("vfflash","需 SICP<允许套压");return}
  var n=Math.floor((mx-icp)/st);setT("vfN",String(n));
  var rows=[],p=icp;
  for(var i=1;i<=n;i++){
    var hi=Math.min(p+st,mx),lo=p;
    rows.push([i,lo.toFixed(1)+"→"+hi.toFixed(1),"节流放喷至套压升至 "+hi.toFixed(1)+" 后关闭，停等观察 5~10 min：立压不升、液面稳→进下一台阶；液面持续下降或立压上升→停止泄压转压井"]);
    p=hi;
    if(p>=mx)break;
  }
  setH("vftbl","<tr><th>台阶</th><th>套压区间 MPa</th><th>操作与观察</th></tr>"+rows.map(function(r){return "<tr><td>"+r[0]+"</td><td>"+r[1]+"</td><td style='text-align:left'>"+r[2]+"</td></tr>"}).join(""));
}
function vfSave(){
  var t=document.getElementById("vftbl");
  if(!t.innerHTML||t.innerHTML.indexOf("<td>")<0){flash("vfflash","先生成台阶表");return}
  ledger("容积法","SICP "+gv("vfIcp")+" MPa，上限 "+gv("vfMax")+" MPa，台阶 "+document.getElementById("vfN").textContent+" 个×Δ"+gv("vfStep")+" MPa；台阶表已随井控日历执行");
  flash("vfflash","已记台账");
}
/* 井控日报卡 */
function dailyCard(){
  var w=W(),b=w.base;
  var box=document.getElementById("dailyBox");box.style.display="block";
  var wc=w.wc||{};
  var lines=[
    "【井控日报】"+w.name+"  "+stamp(),
    "井深 "+nf(b.depth,0)+" m / 垂深 "+nf(b.tvd,0)+" m，泥浆密度 "+nf(b.mud,2)+" g/cm³（"+(b.type||"—")+"）",
    "油气层情况："+(wc.oil==="1"?"已钻开（定期关井7天周期）":"未钻开（15天周期）"),
    wc.start?("开钻/进层日期 "+wc.start+"，下次定期关井 "+(document.getElementById("wcNext").textContent||"—")):"开钻日期未录（井控页补录）",
    wc.bop?("BOP上次试验 "+wc.bop+"，"+(document.getElementById("wcBopTip").textContent||"")):"BOP试验日期未录",
    "—— 最近井控/泥浆台账 ——",
  ];
  var recent=w.ledgers.filter(function(r){return ["压井","井控三法","H₂S","井控日历","泥浆量","起下钻","水力","摩阻基线"].indexOf(r.type)>=0}).slice(-6).reverse();
  recent.forEach(function(r,i){lines.push((i+1)+") "+r.t+" ["+r.type+"] "+r.detail)});
  if(!recent.length)lines.push("（暂无相关台账）");
  lines.push("值班干部：＿＿＿ 司钻：＿＿＿ 记录人：＿＿＿");
  document.getElementById("dailyTxt").value=lines.join("\n");
}
function dailyCopy(){
  var ta=document.getElementById("dailyTxt");
  try{ta.select();document.execCommand("copy");flash("dcopyflash","已复制")}
  catch(e){flash("dcopyflash","请手动全选复制")}
}

/* ================= 总渲染与启动 ================= */
function renderAll(){
  ensureV31(W());
  ensureV32(W());
  ensureV34(W());
  ensureV33(W());
  ensureV30(W());
  ensureV20(W());
  ensureV19(W());
  ensureV14(W());
  ensureV13(W());
  ensureV12(W());
  ensureV8(W());
  ensureV5(W());
  ensureV4(W());
  renderSel();bindBase();renderHome();renderBHA();
  renderRecipe();renderCS();renderSTN();renderRD();renderTRI();renderCal();renderLedger();
  ensureV4(W());
  ckRender();suDraw();
  mvCalc();wgCalc();dlCalc();pdAdv();rpCalc();prCalc();tqCalc();plWear();fpCalc();phCalc();nmCalc();
  iuCalc();wfCalc();msCalc();viCalc();pkCalc();soCalc();sbCalc();rrCalc();sgCalc();slCalc();ldCalc();trCalc();h2sCalc();renderTodo();frCalc();hyCalc();avCalc();plCalc();stnCalc();btCalc();skjRender();bwCalc();renderPP();ppCalc();mtCalc();dlsCalc();ptCalc();spdCalc();dqCalc();renderBhaPre();renderCX();cxCalc();renderCxCraft();uaCalc();renderNPT2();renderBL();lfCalc();exCalc();gqCalc();renderCMP();yjCalc();bbFillDefault();jcCalc();lgCalc();gtCalc();ftCalc();renderFZ();kyCalc();
tpCalc();ruCalc();sp2Calc();bkCalc();kbCalc();cvCalc();jxCalc();dtCalc();dgCalc();swCalc();hnCalc();rvCalc();jdCalc();sj2Calc();clnCalc();frcCalc();tvCalc();tlCalc();erCalc();tdCalc();drCalc();wkCalc();tr2Calc();bcCalc();tbCalc();ls2Calc();shCalc();cpCalc();cg2Calc();fdCalc();db2Calc();ukCalc();hsCalc();wt2Calc();dcCalc();ajCalc();dsCalc();bmCalc();rp2Calc();tiCalc();cs2Calc();tcCalc();twCalc();pc2Calc();wsCalc();epCalc();sqCalc();so2Calc();su2Calc();tk2Calc();cwCalc();alLoad();rsCalc();brCalc();cxlCalc();lhCalc();
  document.getElementById("trDate").value=stamp().slice(0,10);
  document.getElementById("dailyBox").style.display="none";
  if(W().wc&&W().wc.start){document.getElementById("wcStart").value=W().wc.start;document.getElementById("wcOil").value=W().wc.oil||"1";if(W().wc.bop)document.getElementById("wcBop").value=W().wc.bop;wcCalc();}
}


/* ================= v6：井身结构规范符合性校核 ================= */
var SV_COLORS=["#7fa8d9","#8fbf8f","#d9b37f","#b58fd9","#d98f8f","#8fc9c2"];
function svVerdict(x){return x==="符合"?"<span class='ok'>符合</span>":x==="存疑"?"<span style='color:#c77b00'>存疑</span>":"<span class='warn'>不符合</span>"}
function svDraw(){
  var w=W(),b=w.base||{};
  var cs=csRows().slice().sort(function(a,c){return a.shoe-c.shoe});
  if(!cs.length){setH("svtbl","<tr><td class='mut'>先在套管页录入套管程序</td></tr>");setH("svout","");setH("svsvg","");window._svLast=null;return null}
  var pf=gv("svPf")||1.15, kz=(gv("svKz")||8)/100;
  var pay=gv("svPay"); if(!(isFinite(pay)&&pay>0))pay=gv("suPay");
  var depth=gv("suOpen")||b.depth||3000;
  var ecd=pf+0.05; // 下层钻进最高ECD当量密度近似：压力系数+0.05安全窗口
  var rows=[],nBad=0,nDoubt=0;
  function push(no,item,ref,val,v,note){
    if(v==="不符合")nBad++; else if(v==="存疑")nDoubt++;
    rows.push("<tr><td>"+no+"</td><td style='text-align:left'>"+item+"</td><td class='mut'>"+ref+"</td><td>"+val+"</td><td>"+svVerdict(v)+"</td><td style='text-align:left' class='mut'>"+note+"</td></tr>");
  }
  // ① 环空间隙（名义，考虑井径扩大率对裸眼段以下）
  var layers=[{t:"表层井口段",dia:gv("suSurf")||406.4,shoe:0}].concat(cs.map(function(c){return {t:c.t,dia:c.dia,shoe:c.shoe,grade:c.grade,wall:c.wall}}));
  for(var i=1;i<layers.length;i++){
    var up=layers[i-1],L=layers[i];
    var upIn=(up.wall?up.dia-2*up.wall:up.dia-12);
    var bit=upIn-6.4; // 下层通径钻头上限
    var dEff=L.shoe>(up.shoe||0)?L.dia*(1+kz):L.dia; // 裸眼扩径段按名义外径+扩大率折减间隙
    var gap=(upIn-dEff)/2;
    var need=(i===1)?25.4:19.05;
    var v=gap<0?"不符合":(gap<need?"存疑":"符合");
    push("①-"+i,"环空间隙："+esc(L.t)+"（Φ"+nf(L.dia,1)+" 对上层内径 Φ"+nf(upIn,1)+"，含扩径 "+nf(kz*100,0)+"%）","SY/T 5431 表层段≥25.4 / 技套及以上≥19.05 mm",nf(gap,1)+" mm",v,gap<0?"下入干涉，调整下层尺寸或上层下深":(gap<need?"间隙低于推荐值：水泥返速与冲蚀风险，校核顶替效率":"间隙满足"));
  }
  // ② 钻头程序通径（有钻头程序文本时提示人工核对，否则按套管通径链）
  var passOk=true,passNote=[];
  for(var i=1;i<layers.length;i++){
    var up=layers[i-1],L=layers[i];
    var upIn=(up.wall?up.dia-2*up.wall:up.dia-12);
    if(L.dia>upIn-6.4){passOk=false;passNote.push(L.t+" Φ"+nf(L.dia,1)+" ＞ 上层通径 "+nf(upIn-6.4,1))}
  }
  push("②","下层套管/钻头通径链（下层外径 ≤ 上层内径−6.4mm）","API 通例 1/4in 余量",passNote.join("；")||"逐层满足",passOk?"符合":"不符合",passOk?"":"见左列干涉层");
  // ③ 裸眼段长度（技套鞋至油气层顶）
  var lastShoe=cs[cs.length-1].shoe;
  if(isFinite(pay)&&pay>0&&lastShoe>0){
    var openLen=Math.max(0,pay-lastShoe);
    if(openLen<=0)push("③","技套鞋下裸眼段（至油气层顶）","井控风险与漏喷同层控制","鞋深≥油气层顶","存疑","套管鞋不在油气层顶以上稳定地层，复核封固位置");
    else{
      var v3=openLen<=500?"符合":openLen<=900?"存疑":"不符合";
      push("③","技套鞋下裸眼段长（鞋 "+nf(lastShoe,0)+" → 油气层顶 "+nf(pay,0)+"）","常用控制 ≤500m（深井复杂段另议）",nf(openLen,0)+" m",v3,v3==="符合"?"裸面段在可控范围":(v3==="存疑"?"裸眼段偏长：加强稳壁与坐岗":"裸眼段过长：评估增下中间层位或提前完井"));
    }
  } else {
    push("③","技套鞋下裸眼段长","需油气层顶深","未填油气层顶深","存疑","在上方输入目的层顶深后自动判定");
  }
  // ④ 鞋处承压窗口（逐层）
  for(var i=1;i<cs.length;i++){
    var sh=cs[i-1],nx=cs[i];
    var gG=0.0098*pf/sh.shoe*sh.shoe; // 地层压力（按系数×鞋深）
    var pFrac=0.0175*sh.shoe; // 破裂压力梯度 0.015~0.020 中值估算 MPa
    var pNeed=0.0098*ecd*sh.shoe*0 + 0.0098*ecd*sh.shoe; // ECD液柱
    var margin=pFrac-pNeed;
    var v4=margin<0?"不符合":margin<2?"存疑":"符合";
    push("④-"+i,"鞋处承压窗口："+esc(sh.t)+" 鞋（"+nf(sh.shoe,0)+"m）下钻 "+esc(nx.t),"鞋处破裂≥下层钻进ECD液柱（破裂梯度0.0175估）","破裂≈"+nf(pFrac,1)+" − ECD液柱 "+nf(pNeed,1)+" = "+nf(margin,1)+" MPa",v4,v4==="符合"?"有 "+nf(margin,1)+" MPa 余量，仍须现场做漏试验验证":(v4==="存疑"?"余量不足 2MPa：控制ECD、做LOT验证":"需加深该层下深或降低钻井液密度窗口方案"));
  }
  // ⑤ 上层环空封固（水泥返深，取结构页水泥塞输入近似判断）
  var bot=gv("suBot");
  push("⑤","表层—技套环空水泥返深","返至地面或技套鞋以上≥100m","（按固井设计书核对；本页无返深输入）","存疑","固井设计确认，返深不足需补挤水泥");
  setH("svtbl","<tr><th>#</th><th>校核项</th><th>依据/口径</th><th>本井值</th><th>判定</th><th>说明</th></tr>"+rows.join(""));
  setH("svout",
    "<div class='rbox'>不符合 <b>"+nBad+"</b> 项</div>"
   +"<div class='rbox'>存疑 <b>"+nDoubt+"</b> 项</div>"
   +"<div class='rbox'>套管层数 <b>"+cs.length+"</b> ｜ 最深鞋深 <b>"+nf(lastShoe,0)+"</b> m</div>"
   +"<div class='rbox'>综合 "+(nBad?"<span class='warn'>存在不符合项，逐条闭环</span>":(nDoubt?"<span style='color:#c77b00'>无不符合，存疑项需设计确认</span>":"<span class='ok'>全部符合</span>"))+"</div>");
  window._svLast={bad:nBad,doubt:nDoubt,layers:cs.length};
  svFishbone();
  return window._svLast;
}
function svFishbone(){
  var w=W(),res=window._svLast;
  var box=document.getElementById("svsvg"); if(!box)return;
  if(!res){box.innerHTML="";return}
  var H=300,Wd=680,spineY=H/2;
  var items=[["间隙",0],["通径",0],["裸眼段",1],["鞋承压",1],["封固",2]];
  var svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+Wd+'" height="'+H+'" style="background:#fff;border:1px solid #ddd;margin-top:6px">';
  svg+='<line x1="30" y1="'+spineY+'" x2="'+(Wd-120)+'" y2="'+spineY+'" stroke="#333" stroke-width="2"/>';
  svg+='<rect x="'+(Wd-110)+'" y="'+(spineY-18)+'" width="96" height="36" fill="'+(res.bad?"#fbe5d6":res.doubt?"#fff2cc":"#e2efda")+'" stroke="#333"/><text x="'+(Wd-62)+'" y="'+(spineY+4)+'" font-size="12" text-anchor="middle">'+esc(w.name)+' 判定</text>';
  items.forEach(function(it,i){
    var x=70+i*105, up=(i%2===0);
    var col=res.bad>0?"#c00000":(res.doubt?"#c77b00":"#2e7d32");
    svg+='<line x1="'+x+'" y1="'+(up?40:spineY+80)+'" x2="'+(x+50)+'" y2="'+spineY+'" stroke="#999"/>';
    svg+='<text x="'+x+'" y="'+(up?32:spineY+98)+'" font-size="12" fill="#333">'+it[0]+'</text>';
  });
  svg+='<text x="'+(Wd-62)+'" y="'+(spineY+30)+'" font-size="11" text-anchor="middle" fill="#555">不符合 '+res.bad+' ｜ 存疑 '+res.doubt+'</text>';
  svg+="</svg>";
  box.innerHTML=svg;
}
function svPng(){
  var box=document.getElementById("svsvg");
  var svg=box&&box.querySelector("svg");
  if(!svg){svDraw();svg=box&&box.querySelector("svg")}
  if(!svg){flash("svflash","先套管数据后生成");return}
  var xml=new XMLSerializer().serializeToString(svg);
  var b64=btoa(unescape(encodeURIComponent(xml)));
  var img=new Image();
  img.onload=function(){
    try{
      var cv=document.createElement("canvas");cv.width=(svg.clientWidth||680)*2;cv.height=(svg.clientHeight||300)*2;
      var ctx=cv.getContext("2d");ctx.scale(2,2);ctx.fillStyle="#fff";ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(img,0,0);
      var a=document.createElement("a");a.download="结构校核鱼刺图_"+W().name+".png";a.href=cv.toDataURL();a.click();
      flash("svflash","PNG 已下载");
    }catch(err){dl("结构校核鱼刺图_"+W().name+".svg",xml,"image/svg+xml");flash("svflash","已改存 SVG")}
  };
  img.onerror=function(){dl("结构校核鱼刺图_"+W().name+".svg",xml,"image/svg+xml");flash("svflash","已改存 SVG")};
  img.src="data:"+"im"+"age/svg+xml;charset=utf-8,"+encodeURIComponent(xml);
}

/* ================= v6：标准 NPT 分类 ================= */
var NPT_CLASS=["组织与管理","钻完井作业","设备与机械","天气与自然灾害","技术服务与事故"];

/* ================= v6：段塞泵送返速校核 ================= */
function skvCalc(){
  var V=gv("skvVol"); if(!(V>0)&&lastSk&&lastSk.V>0){V=lastSk.V;var ve=document.getElementById("skvVol");if(ve&&!ve.value)ve.value=nf(V,1)}
  var eff=gv("skvEff")||0.86,spm=gv("skvSpm")||40,lin=gv("skvLin")||31.6,np=gv("skvNp")||1;
  var D=gv("skD"),d=gv("skd");
  var Q=lin*eff*spm*np; // L/min
  var t=V>0?V*1000/Q:NaN;
  setT("skvT",isFinite(t)?nf(t,1):"—");
  if(!(D>0&&d>0&&D>d)){setT("skvV","—");setH("skvAdv","<span class='mut'>检查卡钻页井眼/钻具直径</span>");return null}
  var v=Q/(21.2*(D*D-d*d))*60/1000*1000; // Q L/min → m/s: v=Q/60/ (pi/4*(D²−d²)/1e6)
  v=Q/60/(0.785*(D*D-d*d)/1e6)/1000;
  setT("skvV",nf(v,2));
  var adv;
  if(v>0.8)adv="<span class='warn'>返速 "+nf(v,2)+" m/s 偏高：ECD升高易压漏，降泵冲或间歇泵送</span>";
  else if(v>=0.3&&v<=0.5)adv="<span class='ok'>返速 "+nf(v,2)+" m/s 处于 0.3~0.5 推荐窗口</span>";
  else if(v<0.15)adv="<span style='color:#c77b00'>返速 "+nf(v,2)+" m/s 偏低：携屑差，段塞易滞留</span>";
  else adv="<span style='color:#c77b00'>返速 "+nf(v,2)+" m/s：可接受，关注泵压变化</span>";
  setH("skvAdv",adv);
  return {Q:Q,v:v,t:t};
}

/* ================= v6：卡钻类型判别矩阵 ================= */
var SKJ_FEATS=[
  "发生前钻具静止一段时间（起下/循环停止后）",
  "悬重与扭矩无明显变化，但上下提转均不动",
  "泵压正常、循环畅通",
  "发生在定向井造斜段/狗牙段，起钻至固定深度遇卡",
  "下放与转动相对自由，仅上提卡",
  "返出岩屑增多/掉块，泵压升高",
  "循环受阻、托压，划眼有返堵",
  "下钻遇阻且上提也卡（双向受阻）",
  "钻遇盐膏层/强水敏泥页岩",
  "泵压突降或扭矩突变、悬重异常"
];
var SKJ_TYPES=[
  ["压差卡钻",[0,1,2],2,"提放钻具活动（在抗拉内）+ 降泥浆密度/加润滑（压稳窗口内）+ 泡解卡液"],
  ["粘吸卡钻",[0,1],1,"泡解卡剂段塞（做返速校核）+ 定时活动 + 保持循环"],
  ["键槽卡钻",[3,4],3,"划眼通过键槽段；起钻划线/倒划眼，必要时扩眼修键槽"],
  ["坍塌/砂桥卡钻",[5,6],2,"提高密度/抑制剂稳壁，强化携岩，分段循环带砂"],
  ["缩径卡钻",[7,8],2,"通井划眼恢复井眼；泥浆控水敏（KCl/聚合物），必要时下扩眼器"],
  ["断钻具卡钻",[9],3,"先确认鱼顶深度与状态，打捞/套铣；禁止盲目强提"]
];
function skjRender(){
  var t=document.getElementById("skjtbl"); if(!t)return;
  var h="<tr><th>现场征状（勾选符合项）</th></tr>";
  SKJ_FEATS.forEach(function(f,i){
    h+="<tr><td style='text-align:left'><label><input type='checkbox' data-skj='"+i+"'> "+f+"</label></td></tr>";
  });
  t.innerHTML=h;
  skjCalc();
}
function skjCalc(){
  var out=document.getElementById("skjout"); if(!out)return;
  var sel=[];
  document.querySelectorAll("[data-skj]").forEach(function(cb){if(cb.checked)sel.push(Number(cb.dataset.skj))});
  if(!sel.length){setH("skjout","<div class='rbox mut'>勾选现场征状后自动给出判别排序与处置方向</div>");return}
  var scored=SKJ_TYPES.map(function(T){
    var hit=T[1].filter(function(x){return sel.indexOf(x)>=0}).length;
    return {name:T[0],hit:hit,total:T[1].length,rank:T[2],act:T[3]};
  }).filter(function(x){return x.hit>0}).sort(function(a,b){return (b.hit/b.total)-(a.hit/a.total)});
  if(!scored.length){setH("skjout","<div class='rbox'>所选征状与常见类型不匹配：按复合卡钻对待，组织会诊</div>");return}
  var h="";
  scored.forEach(function(x,i){
    var conf=x.hit/x.total;
    h+="<div class='rbox'>No."+(i+1)+" <b>"+x.name+"</b> 匹配 "+x.hit+"/"+x.total+" "+(conf>=0.66?"<span class='warn'>高度可疑</span>":conf>=0.5?"<span style='color:#c77b00'>中等</span>":"<span class='mut'>参考</span>")+"<br><span class='mut'>"+x.act+"</span></div>";
  });
  var top=scored[0];
  h+="<div class='rbox'>优先按 <b>"+top.name+"</b> 处置；上提吨位始终限制在卡点以上钻具 0.9 屈服内，重大复杂按厂级会诊</div>";
  setH("skjout",h);
}

/* ================= v7：钻头水力计算 ================= */
function bwParseNoz(str){
  var out=[];
  String(str||"").split(/[,，;；+\s]+/).forEach(function(seg){
    var m=seg.trim().match(/^(\d+(?:\.\d+)?)(?:[xX\u00d7](\d+))?$/);
    if(m){var d=parseFloat(m[1]),n=m[2]?parseInt(m[2]):1;if(d>=5&&d<=30&&n>0&&n<=6)for(var i=0;i<n;i++)out.push(d)}
  });
  return out;
}
function bwCalc(){
  var out=document.getElementById("bwAdv"); if(!out)return;
  var Q=gv("bwQ"),rho=gv("bwRho")||1.2,loss=gv("bwLoss")||0,pmax=gv("bwPmax")||30;
  var noz=bwParseNoz(gv("bwNoz"));
  var Dbit=gv("bwBit")||215.9,Dh=gv("bwDh")||Dbit,d=gv("bwd")||127;
  if(!noz.length||!(Q>0)){setH("bwTNS","—");setH("bwPb","—");setH("bwVj","—");setH("bwJP","—");setH("bwSP","—");setH("bwVann","—");
    setH("bwAdv","<span class='mut'>喷嘴组合格式：11.4x3 或 11.1x2+12.7x1（毫米×个数，支持1~4个）</span>");return null}
  var TNS=0;noz.forEach(function(dd){TNS+=0.785*dd*dd});
  var Cd=0.95;
  var vj=Q*1000/TNS; // 射流速度 m/s（Q L/s ÷ TNS mm²）
  var Pb=rho*vj*vj/2000/Cd/Cd; // 动压式 Pb=ρ·vj²/(2·Cd²)，结果 MPa
  var JP=Pb*Q;
  var SP=JP*1000/(0.785*Dbit*Dbit); // W/mm² = kW×1000 ÷ mm²
  var area=Math.PI/4*((Dh*Dh)-(d*d))/1e6;
  var va=area>0?Q/1000/area:NaN;
  setH("bwTNS",nf(TNS,1));setH("bwPb",nf(Pb,2));setH("bwVj",nf(vj,1));setH("bwJP",nf(JP,0));setH("bwSP",nf(SP,2));setH("bwVann",nf(va,2));
  var L=[],cls="ok";
  var tot=loss+Pb;
  if(Pb>(pmax-loss)){L.push("需泵压 "+nf(tot,1)+" MPa 超钻机额定 "+nf(pmax,0)+" MPa（其中循环压耗已占 "+nf(loss,1)+"）——先扩喷嘴或降排量");cls="warn"}
  var rr=loss>0?Pb/(loss+Pb):NaN;
  if(isFinite(rr)){if(rr<0.25)L.push("Pb 仅占循环总压耗 "+nf(rr*100,0)+"%（&lt;25%），射流太软：缩小喷嘴或提高排量");else if(rr>0.60)L.push("Pb 占比 "+nf(rr*100,0)+"%（&gt;60%），环空压耗被挤压：核对返速是否够携岩");}
  if(SP<3.5)L.push("比水功率 "+nf(SP,2)+" W/mm² 低于 3.5，井底净化偏弱");else if(SP>=6)L.push("比水功率 "+nf(SP,2)+" W/mm²，达到优选井底净化区间（≥6）");
  if(isFinite(va)){if(va<0.45)L.push("环空返速 "+nf(va,2)+" m/s 低于 0.45，岩屑床风险：提排量前必须权衡");else L.push("环空返速 "+nf(va,2)+" m/s 满足携岩");}
  if(!L.length)L.push("方案均衡：Pb、比水功率、返速三项均达标");
  setH("bwAdv","<b>推荐：</b>"+L.join("；")+"<br><span class='mut'>单喷嘴实流速 ≈"+nf(vj,0)+" m/s ｜ 若换下一档：同排量下 TNS ∓10% → Pb ≈±"+nf(Pb*0.23,1)+" MPa（Pb∝1/TNS²）</span>");
  window._bwLast={noz:noz,TNS:TNS,Pb:Pb,vj:vj,JP:JP,SP:SP,Q:Q,rho:rho,va:va};
  return window._bwLast;
}
function bwSave(){
  var r=window._bwLast||bwCalc();
  if(!r){flash("bwflash","先计算");return}
  ledger("水力","钻头喷嘴 "+r.noz.join("/")+"mm TNS="+nf(r.TNS,0)+"mm² Q="+nf(r.Q,0)+"L/s Pb="+nf(r.Pb,2)+"MPa vj="+nf(r.vj,0)+"m/s SP="+nf(r.SP,2)+"W/mm²");
  flash("bwflash","已记台账");
}
/* ================= v5：处置自查打分表 ================= */
var CK_SETS={
 close:{name:"关井操作卡检查表（四·七动作）",items:[
  ["发现溢流（坐岗发现池体积增/出口加速/停泵返出）立即发出长鸣警报，全员到位",3,1],
  ["值班干部/司钻下达关井令，岗位分工（坐岗-司钻-工程师-场地工）明确无空位",3,1],
  ["环形防喷器关井动作：开启液动阀→关环形（吊卡通过时先试关）",3,1],
  ["按本井关井程序关闭相应闸板（半封/全封/剪切，与井内工具状态匹配）",3,1],
  ["关闭液动闸门（关井通道）后关闭节流阀试关井，确认套压上升稳定",3,1],
  ["关节流阀前观察套压增长速率并记录时间",2,0],
  ["关井后 5 min 内（稳定后）记录关井立压 SIDPP、套压 SICP",3,1],
  ["记录泥浆池增量、返出量、油气水性（含气泡/H₂S检测）",3,1],
  ["检查井口刺漏、套管翼/节流管汇各闸门开关状态正确",2,0],
  ["含硫井：风向标、空呼佩戴、警戒区设置同步执行",3,1],
  ["关井信号、时间线、岗位动作由专人记录，可复盘",2,0],
  ["关井后 10 min 内完成溢流量计算与压井初步方案启动",2,0],
  ["钻具内反循环压井通道准备（方钻杆/顶驱单流阀状态确认）",2,0],
  ["冬季防冻堵：液动管线保温、节流管汇伴热检查",1,0]]},
 bop:{name:"井控装置试压检查表",items:[
  ["防喷器组型号/压力等级/组合与井控风险级别及设计书一致（SY/T 5964）",3,1],
  ["安装后整体试压：环形封闸板全封/半封按额定工作压力70，稳压≤10min 压降≤0.7MPa 无渗漏",3,1],
  ["闸板侧门、顶盖、四通、套管头阶梯试压记录齐全",3,1],
  ["节流与压井管汇按额定工作压力试压合格，高压管汇由厂家试压报告",3,1],
  ["液控装置（FKQ）储能瓶预充压力7±0.7MPa，液动管路至各执行元件动作灵活、计时合格（闸板关闭≤10s 开启≤15s；环形≤30s）",3,1],
  ["液控管线上/下管线、报警压力（低压报警≤10.5MPa 声光）整定记录",2,0],
  ["远程控制台/司钻控制台双控功能试验：各阀门开关双向指示一致",2,0],
  ["半自动/手动锁紧装置全开全关试验，锁紧轴随动状态标识清晰，手动锁紧后手轮挂牌（含解锁状态）",2,0],
  ["压井管线、放喷管线长度（≥75m）、基墩固定、转角（铸钢弯头）与出口点火器配置符合设计",2,0],
  ["二次仪表（立压/套压/液面/泥浆罐液面）校验有效；泥浆液面坐岗仪运行正常",2,0],
  ["钻具止回阀（方钻杆/箭形）数量与试压记录齐全，入井前逐一试压",2,0],
  ["防喷器、闸芯等备件数量与型号配套台账齐全（同型号闸芯1套等）",1,0],
  ["试压介质（清水）清洁、试压泵能力满足、冬季试压防冻措施落实",1,0],
  ["试压人员签字、见证（井控车间/监督）齐全，归档到井控档案",2,0]]},
 kick:{name:"溢流关井处置自查表",items:[
  ["坐岗制度落实：泥浆出口流量/池体积按班记录且有增量异常提示",3,1],
  ["溢流发现到发出警报 ≤2 min，岗位分工（关井口令）明确",3,1],
  ["按关井程序关井（液动/手动），开关顺序无颠倒",3,1],
  ["关井后 5 min 内完成记录：关井立压、套压、泥浆增量、钻时",3,1],
  ["已记录关井时间并启动 7/15 天周期与 BOP 试验日历核对",2,0],
  ["压井密度计算已双法校核（地质压稳 + 关井立压法）",3,1],
  ["三法（司钻/工程师/等待加重）选型依据明确并交底",2,0],
  ["压井液量已按环空+管内容积+地面跑损备足并有配浆计划",3,1],
  ["高含硫井：H₂S 检测、风向标、空呼、撤离路线已就位",3,1],
  ["点火预案/警戒区设置条件已明确（含硫井）",2,0],
  ["节流管汇试压与通道开关状态确认（压井前）",3,1],
  ["压井中套压/立压按预期曲线跟踪，偏离即停评",3,1],
  ["压井结束静置观察有记录，确认无返吐后恢复钻进",2,0],
  ["溢流关井演习每季度开展且有讲评记录",2,0]]},
 stuck:{name:"卡钻处置自查表",items:[
  ["判断卡钻类型（压差/粘吸/键槽/坍塌/砂桥）并记录依据",3,1],
  ["立即停止活动钻具前已核对悬重、扭矩、泵压三项变化",3,1],
  ["上提吨位未超过卡点以上钻具屈服安全值（0.9倍屈服内）",3,1],
  ["已尝试不同转速+活动井段交替划眼/悬吊，且记录效果",2,0],
  ["卡点深度已用伸长法（或测卡仪）测算并有校核悬重",3,1],
  ["泡解卡液段塞体积已按环空×超量系数计算并泵送到位",2,0],
  ["段塞顶替排量已做环空返速校核（0.3~0.5m/s），防激动压漏",2,0],
  ["浸泡期间定时活动钻具并记录悬重变化趋势",2,0],
  ["已评估反循环/倒浆可能性，防卡点以上沉砂卡死",2,0],
  ["复杂情况已按分级上报（值班干部/厂级），有会诊记录",3,1],
  ["制定解卡后first步处置与再卡应急预案",2,0],
  ["现场风险交底完成（防超提断钻具、防井口失控）",3,1],
  ["全过程时间线记录完整（可复盘）",2,0]]}
};
var ckLast=null;
function ckKey(){return document.getElementById("cktbl").dataset.k||"stuck"}
function ckVal(w,i){var a=(w.ck||{})[ckKey()]||[];return a[i]||""}
function ckLoad(k){
  var w=W();w.ckCur=k;save();ckRender();
}
function ckRender(){
  var w=W();var k=w.ckCur||"stuck";var set=CK_SETS[k];if(!set)return;
  var t=document.getElementById("cktbl");t.dataset.k=k;
  var h="<tr><th>#</th><th>检查项（"+set.name+"；★=关键项一票否决）</th><th>分值</th><th>现场符合情况</th></tr>";
  set.items.forEach(function(it,i){
    var v=(w.ck&&w.ck[k]&&w.ck[k][i])||"";
    h+="<tr><td>"+(i+1)+(it[2]?" <span class='warn'>★</span>":"")+"</td><td style='text-align:left'>"+esc(it[0])+"</td><td>"+it[1]+"</td>"
     +"<td class='inpc'><select data-ck='"+i+"'><option value=''>未评</option>"
     +"<option value='2'"+(v==="2"?" selected":"")+">符合</option>"
     +"<option value='1'"+(v==="1"?" selected":"")+">部分符合</option>"
     +"<option value='0'"+(v==="0"?" selected":"")+">不符合</option></select></td></tr>";
  });
  t.innerHTML=h;
  setH("ckout","");setH("cktips","");
}
document.addEventListener("change",function(e){
  if(e.target.closest&&e.target.closest("[data-skj]")){skjCalc();return}
  var el=e.target.closest("[data-ck]");if(!el)return;
  var w=W(),k=w.ckCur||"stuck";
  if(!w.ck)w.ck={};if(!w.ck[k])w.ck[k]={};
  w.ck[k][el.dataset.ck]=el.value;save();
});
function ckCalc(){
  var w=W(),k=w.ckCur||"stuck",set=CK_SETS[k];if(!set){return null}
  var full=0,got=0,poor=[],part=[],un=[],keyFail=[],keyUn=[];
  set.items.forEach(function(it,i){
    full+=it[1];
    var v=(w.ck&&w.ck[k]&&w.ck[k][i]);
    if(v==="2")got+=it[1];
    else if(v==="1"){got+=it[1]/2;part.push((i+1)+". "+it[0]+(it[2]?" ★":""))}
    else if(v==="0"){poor.push((i+1)+". "+it[0]+(it[2]?" ★":""));if(it[2])keyFail.push(i+1)}
    else {un.push(i+1);if(it[2])keyUn.push(i+1)}
  });
  var pct=full?got/full*100:0;
  var veto=keyFail.length>0;
  var grade=veto?"<span class='warn'>一票否决 · 限期整改</span>":(pct>=90?"<span class='ok'>优</span>":pct>=75?"<span style='color:#c77b00'>良</span>":"<span class='warn'>需整改</span>");
  setH("ckout",
    "<div class='rbox'>得分 <b>"+nf(got,1)+"</b> / "+full+" 分（"+nf(pct,1)+"%）</div>"
   +"<div class='rbox'>评级 "+grade+"</div>"
   +"<div class='rbox'>未评 <b>"+un.length+"</b> 项 ｜ 部分 <b>"+part.length+"</b> ｜ 不符合 <b>"+poor.length+"</b>"+(keyFail.length?" ｜ <span class='warn'>关键项不符合 "+keyFail.join("、")+"</span>":"")+"</div>");
  var tips=[];
  if(keyFail.length)tips.push("★ 关键项不符合（编号 "+keyFail.join("、")+"）：一票否决——立即整改并复评，整改前不得恢复相关作业（按井控管理规定停止/挂牌）。");
  if(un.length)tips.push("未评项（编号 "+un.join("、")+"）：检查应全覆盖，漏项本身即管理缺陷。");
  poor.forEach(function(x){tips.push("✗ 不符合 → "+x)});
  part.forEach(function(x){tips.push("△ 部分符合 → "+x)});
  if(!tips.length)tips.push("全部符合：建议每季度复评一次，并对照最新井控通报更新自查项。");
  setH("cktips","<p class='formula' style='font-size:.85rem;color:#445'>"+tips.join("<br>")+"</p>");
  ckLast={k:k,name:set.name,got:got,full:full,pct:pct,poor:poor.length,part:part.length,un:un.length,veto:veto,keyFail:keyFail};
  flash("ckflash","已评分");
  return ckLast;
}
function ckSave(){
  var r=ckLast||ckCalc();if(!r){flash("ckflash","先评分");return}
  ledger("标准检查",r.name+" 得分 "+nf(r.got,1)+"/"+r.full+"（"+nf(r.pct,1)+"%）"+(r.veto?" ★关键项不符合"+r.keyFail.join("/")+"——一票否决":"")+"，不符合 "+r.poor+" 项、部分 "+r.part+" 项、未评 "+r.un+" 项");
  flash("ckflash","已记台账");
}

/* ================= v5：井身结构校核图 ================= */
var SU_COLORS=["#7fa8d9","#8fbf8f","#d9b37f","#b58fd9","#d98f8f","#8fc9c2"];
function suDraw(){
  var w=W(),b=w.base||{};
  var cs=csRows().slice().sort(function(a,c){return a.shoe-c.shoe});
  var depth=gv("suOpen")||b.depth||3000;
  var pay=gv("suPay"),bot=gv("suBot");
  var surf=gv("suSurf")||406.4;
  var H=460,Wd=680,cx=250,top=30,botY=H-46;
  function Y(d){return top+(Math.max(0,d)/(depth||1))*(botY-top)}
  var maxR=Math.max(surf,888);
  function RX(dia){return Math.max(6,Math.min(215,dia/maxR*215));}
  var svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+Wd+'" height="'+H+'" style="background:#fff;border:1px solid #ddd;margin-top:6px">';
  svg+='<rect x="'+(cx-RX(surf))+'" y="'+top+'" width="'+(2*RX(surf))+'" height="'+(botY-top)+'" fill="#f3ecdc" stroke="#b9a87c"/>';
  svg+='<line x1="'+(cx-RX(surf)-60)+'" y1="'+top+'" x2="'+(cx+RX(surf)+60)+'" y2="'+top+'" stroke="#6b4f2a" stroke-width="2"/>';
  svg+='<text x="'+(cx+RX(surf)+66)+'" y="'+(top+4)+'" font-size="11" fill="#6b4f2a">地表</text>';
  var prevShoe=0;
  cs.forEach(function(c,i){
    var col=SU_COLORS[i%SU_COLORS.length],r=RX(c.dia),y=Y(c.shoe);
    svg+='<rect x="'+(cx-r)+'" y="'+top+'" width="'+(r*2)+'" height="'+(y-top)+'" fill="'+col+'" fill-opacity="0.45" stroke="'+col+'" stroke-width="1.6"/>';
    svg+='<line x1="'+(cx-r-8)+'" y1="'+y+'" x2="'+(cx+r+8)+'" y2="'+y+'" stroke="'+col+'" stroke-width="3"/>';
    var lx=cx+r+14;
    svg+='<text x="'+lx+'" y="'+(y-14)+'" font-size="11" fill="#333">'+esc(c.t)+' Φ'+nf(c.dia,1)+'×'+nf(c.wt,1)+'</text>';
    svg+='<text x="'+lx+'" y="'+(y-2)+'" font-size="10" fill="#777">鞋深 '+nf(c.shoe,0)+' m ｜ '+esc(c.grade)+'/'+nf(c.wall,2)+'mm</text>';
    prevShoe=c.shoe;
  });
  if(prevShoe<depth){
    svg+='<text x="'+(cx+RX(surf)+14)+'" y="'+((Y(prevShoe)+Y(depth))/2)+'" font-size="11" fill="#8a6d3b" transform="rotate(-90 '+(cx+RX(surf)+16)+' '+((Y(prevShoe)+Y(depth))/2)+')">裸眼段 '+nf(prevShoe,0)+'~'+nf(depth,0)+' m</text>';
  }
  svg+='<line x1="'+(cx-RX(surf))+'" y1="'+Y(depth)+'" x2="'+(cx+RX(surf))+'" y2="'+Y(depth)+'" stroke="#333" stroke-width="2" stroke-dasharray="6 4"/>';
  svg+='<text x="'+(cx+RX(surf)+8)+'" y="'+(Y(depth)+4)+'" font-size="11" fill="#333">井底 '+nf(depth,0)+' m</text>';
  if(isFinite(pay)&&pay>0&&pay<depth){var yp=Y(pay);svg+='<line x1="'+(cx-RX(surf)-24)+'" y1="'+yp+'" x2="'+(cx+RX(surf)+24)+'" y2="'+yp+'" stroke="#c00000" stroke-width="1.6" stroke-dasharray="4 3"/><text x="'+(cx+RX(surf)+28)+'" y="'+(yp+4)+'" font-size="11" fill="#c00000">油气层顶 '+nf(pay,0)+' m</text>';}
  if(isFinite(bot)&&bot>0&&bot<depth){var yb=Y(bot);svg+='<rect x="'+(cx-RX(cs.length?cs[cs.length-1].dia:215.9)*0.8)+'" y="'+yb+'" width="'+(RX(215.9)*1.6)+'" height="'+(Y(depth)-yb)+'" fill="#c9c9c9" fill-opacity="0.8"/><text x="'+(cx-RX(215.9)*0.8-6)+'" y="'+((yb+Y(depth))/2)+'" font-size="10" fill="#555" text-anchor="end">水泥塞/人工井底 '+nf(bot,0)+' m</text>';}
  var dmax=depth;var ty=top+16;
  for(var q=1;q<=5;q++){var dd=dmax*q/5;svg+='<line x1="64" y1="'+Y(dd)+'" x2="'+(cx-RX(surf)-6)+'" y2="'+Y(dd)+'" stroke="#ccc" stroke-dasharray="2 3"/><text x="60" y="'+(Y(dd)+3)+'" font-size="10" fill="#888" text-anchor="end">'+nf(dd,0)+'</text>';}
  svg+='<text x="14" y="'+(H/2)+'" font-size="11" transform="rotate(-90 14 '+(H/2)+')">深度 m</text>';
  svg+='<text x="'+(Wd-10)+'" y="'+(H-10)+'" font-size="10" fill="#999" text-anchor="end">'+esc(w.name)+' 井身结构示意（直径放大绘制）</text>';
  svg+="</svg>";
  setH("suchart",svg);
  // 间隙校核表
  var rows=[],cl=prevShoe,warnN=0;
  var layers=[{t:"地表层/井口",dia:surf,shoe:0}].concat(cs.map(function(c){return {t:c.t,dia:c.dia,shoe:c.shoe,grade:c.grade,wall:c.wall}}));
  var h2="<tr><th>层次</th><th>外径mm</th><th>鞋深m</th><th>与上层间隙(半径向)mm</th><th>裸眼/开窗井段</th><th>校核</th></tr>";
  for(var i=0;i<layers.length;i++){
    var L=layers[i];
    if(i===0){h2+="<tr><td>"+esc(L.t)+"</td><td>"+nf(L.dia,1)+"</td><td>—</td><td>—</td><td>—</td><td>—</td></tr>";continue}
    var up=layers[i-1];
    var upIn=(up.wall?(up.dia-2*up.wall):up.dia-12);
    var gap=(upIn-L.dia)/2;
    var openLo=up.shoe,cl2=L.shoe;
    var bad=gap<0;var freeOk=gap>=4;
    if(bad||!freeOk)warnN++;
    h2+="<tr><td>"+esc(L.t)+"</td><td>"+nf(L.dia,1)+"</td><td>"+nf(L.shoe,0)+"</td>"
     +"<td class='"+(bad?"warn":"")+"'>"+nf(gap,1)+"</td>"
     +"<td>"+nf(openLo,0)+"~"+nf(cl2,0)+" m</td>"
     +"<td>"+(bad?"<span class='warn'>下入干涉！</span>":(freeOk?"<span class='ok'>间隙合格</span>":"<span style='color:#c77b00'>间隙偏小(＜4mm)</span>"))+"</td></tr>";
  }
  setH("sutbl",h2);
  var bitDia=surf; // 简化：下一层钻头≈上层套管内径圆整
  setH("suout",
    "<div class='rbox'>套管层数 <b>"+cs.length+"</b> ｜ 最深鞋深 <b>"+nf(prevShoe,0)+"</b> m</div>"
   +"<div class='rbox'>裸眼段 <b>"+nf(Math.max(0,depth-prevShoe),0)+"</b> m</div>"
   +"<div class='rbox'>层位校核 <b>"+(depth>prevShoe?"裸眼裸露至井深":"套管封至井底")+"</b></div>"
   +"<div class='rbox'>问题项 <b>"+warnN+"</b> "+(warnN?"<span class='warn'>见下表橙/红</span>":"<span class='ok'>通过</span>")+"</div>");
  window._suLast={layers:layers.length-1,prevShoe:prevShoe,depth:depth,warnN:warnN};
  svDraw();
  return window._suLast;
}
function suPng(){
  var box=document.getElementById("suchart");
  var svg=box&&box.querySelector("svg");
  if(!svg){flash("suflash","先点生成校核图");return}
  var xml=new XMLSerializer().serializeToString(svg);
  var b64=btoa(unescape(encodeURIComponent(xml)));
  var img=new Image();
  img.onload=function(){
    try{
      var cv=document.createElement("canvas");cv.width=(svg.clientWidth||Wd)*2;cv.height=(svg.clientHeight||460)*2;
      var ctx=cv.getContext("2d");ctx.scale(2,2);ctx.fillStyle="#fff";ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(img,0,0);
      var a=document.createElement("a");a.download="井身结构图_"+W().name+".png";a.href=cv.toDataURL();a.click();
      flash("suflash","PNG 已下载");
    }catch(err){dl("井身结构图_"+W().name+".svg",xml,"image/svg+xml");flash("suflash","已改存 SVG 矢量图")}
  };
  img.onerror=function(){dl("井身结构图_"+W().name+".svg",xml,"image/svg+xml");flash("suflash","已改存 SVG 矢量图")};
  img.src="data:"+"im"+"age/svg+xml;charset=utf-8,"+encodeURIComponent(xml);
}
function suSave(){
  var r=window._suLast||suDraw();if(!r){flash("suflash","先生成");return}
  ledger("井身结构","套管 "+r.layers+" 层，最深鞋深 "+nf(r.prevShoe,0)+" m，井深 "+nf(r.depth,0)+" m，裸眼 "+nf(r.depth-r.prevShoe,0)+" m，间隙校核问题 "+r.warnN+" 项；图见本页");
  flash("suflash","已记台账");
}

/* ================= v5：单井完井总结一页纸 ================= */
function finishXls(){
  var w=W(),b=w.base||{};
  var cs=csRows().slice().sort(function(a,c){return a.shoe-c.shoe});
  var led=w.ledgers||[];
  var critTypes=["井控","卡点","解卡","溢流","井漏","堵漏","套管强度","H₂S","起下钻","d指数","处置自查"];
  var crit=led.filter(function(r){return critTypes.indexOf(r.type)>=0});
  var rd=w.rd||[];
  var spd="—";
  try{
    var prev=0,minTot=0,lenTot=0;
    rd.forEach(function(x){var len=(x.seg&&x.seg>prev)?x.seg-prev:0;if(len>0){minTot+=len*(x.rop||0);lenTot+=len}if(x.seg)prev=x.seg});
    if(lenTot>0&&minTot>0)spd=nf(lenTot/(minTot/60),2)+" m/h（平均机械钻速）";
  }catch(e){}
  var trArr=w.tr||[];
  var intTot=0;trArr.forEach(function(x){intTot+=(x.min||0)});
  var inner="<table>"
   +row2("井号 / 井型",esc(w.name)+" / "+esc(b.type||"—"))
   +row2("完钻井深 / 垂深",nf(b.depth,0)+" m / "+nf(b.tvd,0)+" m")
   +row2("钻头程序",esc(b.bit||"—"))
   +row2("最终泥浆密度",nf(b.mud,2)+" g/cm³")
   +row2("套管程序",cs.map(function(c){return esc(c.t)+" Φ"+nf(c.dia,1)+"×"+nf(c.wall,2)+" "+esc(c.grade)+" @鞋深"+nf(c.shoe,0)+" m（"+esc(c.conn)+"，试压"+nf(c.pTest,1)+" MPa）"}).join("<br>")||"—")
   +row2("平均机械钻速",spd)
   +row2("台账总条数 / 安全复杂类",led.length+" 条 / "+crit.length+" 条")
   +row2("起下钻中断累计（近期录入）",nf(intTot,0)+" min")
   +"</table>"
   +"<h3>复杂与井控事件摘录（最近 10 条）</h3><table><tr><th>时间</th><th>类别</th><th>摘要</th></tr>"
   +(crit.slice(-10).map(function(r){return "<tr><td>"+r.t+"</td><td>"+esc(r.type)+"</td><td>"+esc(r.detail)+"</td></tr>"}).join("")||"<tr><td colspan='3'>无</td></tr>")
   +"</table>"
   +"<h3>数据说明</h3><table>"+row2("数据来源","现场工具箱本机台账自动汇总（"+stamp()+"）")
   +row2("口径","通用简化公式与人工录入摘录，正式完井总结以院内规范软件、录井固井解释成果与人工审核为准")+"</table>";
  dl("单井完井总结一页纸_"+w.name+".xls",xlsWrap(w.name+" 井完井总结（一页纸）",inner),"application/vnd.ms-excel");
}


/* v8-20261209 marker */
/* ================= v8：单根入井管理 / 落鱼 / 震击器 / 米钻时 ================= */
var PP_DEFS={
  stand:{n:"Φ127钻杆单根",od:127,lw:50.5,ln:18.6},
  stand3:{n:"Φ127钻杆立柱(3根)",od:127,lw:50.5,ln:27.9},
  dc:{n:"Φ158钻铤立柱",od:158,lw:109,ln:27.9},
  hwdc:{n:"Φ127加重钻杆",od:127,lw:68,ln:18.6},
  custom:{n:"自定义段",od:127,lw:50.5,ln:100}
};
function ppRows(){var w=W();if(!w.pipe)w.pipe=[];return w.pipe}
function ppFromBha(){
  var bha=W().bha||[];
  if(!bha.length){flash("ppf","配钻具页暂无组合，先在那里录入");return}
  bha.forEach(function(x){var ln=(x.ln||0)*(x.cnt||1);if(ln>0)ppRows().push({name:x.name||"段",od:x.od||127,lw:x.lw||50.5,ln:ln})});
  save();renderPP();ppCalc();flash("ppf","已按配钻具组合导入 "+bha.length+" 段")
}
function renderPP(){
  var t=document.getElementById("pptbl"),r=ppRows();
  var h="<tr><th>#</th><th>名称</th><th>外径mm</th><th>线重kg/m</th><th>段长m</th><th>底深m(累计)</th><th>段浮重t</th><th>操作</th></tr>";
  var acc=0,mud=gv("ppMud")||1.3,BF=1-mud/7.85;
  r.forEach(function(x,i){acc+=(x.ln||0);
    h+="<tr><td>"+(i+1)+"</td>"
     +"<td class='inpc'><input data-pp='"+i+"' data-f='name' value='"+esc(x.name)+"'></td>"
     +"<td class='inpc'><input data-pp='"+i+"' data-f='od' type='number' value='"+x.od+"'></td>"
     +"<td class='inpc'><input data-pp='"+i+"' data-f='lw' type='number' step='0.1' value='"+x.lw+"'></td>"
     +"<td class='inpc'><input data-pp='"+i+"' data-f='ln' type='number' step='0.1' value='"+x.ln+"'></td>"
     +"<td>"+nf(acc,1)+"</td><td>"+nf((x.lw||0)*(x.ln||0)*BF/1000,2)+"</td>"
     +"<td><button class='btn red sm' data-act='ppdel' data-i='"+i+"'>删</button></td></tr>";
  });
  if(!r.length)h+="<tr><td colspan='8' class='mut'>点上方按钮逐根/逐组添加；也可“从配钻具页导入”一次性带入</td></tr>";
  t.innerHTML=h;
}
document.addEventListener("input",function(e){
  var el=e.target,k=el.dataset&&el.dataset.pp;
  if(k===undefined||k==="")return;
  var row=ppRows()[Number(k)];if(!row)return;
  var f=el.dataset.f,v=el.value;
  row[f]=(f==="name")?v:(parseFloat(v)||0);
  save();ppCalc();
  var tb=document.getElementById("pptbl");if(tb){/* 累计列刷新：重建但不抢焦点 */
    var accv=0,mud=gv("ppMud")||1.3,BF=1-mud/7.85,rows=ppRows();
    var tds=tb.querySelectorAll("tr");
    rows.forEach(function(x,i){var tr=tds[i+1];if(!tr)return;accv+=(x.ln||0);
      var c=tr.children;if(c[5])c[5].textContent=nf(accv,1);if(c[6])c[6].textContent=nf((x.lw||0)*(x.ln||0)*BF/1000,2);});
  }
});
function ppCalc(){
  var r=ppRows();
  var mud=gv("ppMud")||1.3,BF=1-mud/7.85,wob=gv("ppWob")||0,dep=gv("ppDepth")||0;
  var sum=0,wa=0,ww=0;
  r.forEach(function(x){sum+=(x.ln||0);wa+=(x.lw||0)*(x.ln||0)/1000;ww+=(x.lw||0)*(x.ln||0)*BF/1000});
  var te=document.getElementById("ppTotal");if(te&&document.activeElement!==te)te.value=nf(sum,1);
  setT("ppN",String(r.length));setT("ppSum",nf(sum,1));setT("ppWa",nf(wa,1));setT("ppWw",nf(ww,1));
  /* 中和点：自下而上累加浮重≥wob */
  var nj=null,segTxt="—";
  if(wob>0&&ww>0){
    var acc=0;
    for(var i=r.length-1;i>=0;i--){
      var sw=(r[i].lw||0)*(r[i].ln||0)*BF/1000;
      if(acc+sw>=wob){var frac=(sw>0)?(wob-acc)/sw:0;var ln=r[i].ln||0;
        /* 精确：底部向上第 i 段内，距该段底 (wob-acc)/sw 比例处 */
        var fromBottom=acc+frac*ln;nj=sum-fromBottom;
        segTxt="第"+(i+1)+"段「"+esc(r[i].name)+"」内";break}
      acc+=sw;
    }
  }
  setT("ppNj",nj===null?"—":nf(nj,1));
  setH("ppNjSeg","中和点位于："+(nj===null?"<span class='mut'>未达钻压所需浮重或参数不足</span>":segTxt));
  var gap=dep-sum;setT("ppGapv",nf(gap,1));
  if(Math.abs(gap)>50)setH("ppGap","钻头位置−累计长＝<b style='color:#c0392b'>"+nf(gap,1)+"</b> m（差值大：或有未录入段/或鱼深≠钻具深，核对）");
  else setH("ppGap","钻头位置−累计长＝<b>"+nf(gap,1)+"</b> m");
  window._ppLast={n:r.length,sum:sum,wa:wa,ww:ww,nj:nj};
  return window._ppLast
}
function ppSave(){
  var r=ppRows();if(!r.length){flash("ppf","先录入单根");return}
  var q=ppCalc();
  ledger("单根入井",W().name+" 钻具入井 "+q.n+" 段 / "+nf(q.sum,1)+" m / 浮重 "+nf(q.ww,1)+" t",
    r.map(function(x,i){return [String(i+1),x.name,String(x.od),String(x.lw),String(x.ln)]}));
  flash("ppf","已记台账")
}
/* ---- 落鱼公称计算 ---- */
var FY_DEFS={dp127:[127,108.6],dp127h:[127,104],dc158:[158,71.4],dc178:[178,76.2],hwdc:[127,87.3],bit:[215.9,0],custom:[127,108.6]};
function gv0(id){var e=document.getElementById(id);return e?e.value:""}
function fyCalc(){
  var t=gv0("fyType"),d=FY_DEFS[t]||FY_DEFS.dp127;
  if(t!=="custom"){var e1=document.getElementById("fyOd"),e2=document.getElementById("fyId");if(e1&&document.activeElement!==e1)e1.value=d[0];if(e2&&document.activeElement!==e2)e2.value=d[1]}
  var od=gv("fyOd")||0,idv=gv("fyId")||0,L=gv("fyL")||0,mud=gv("fyMud")||1.3,fill=gv0("fyFill")==="1";
  var topv=gv("fyTop"),botv=gv("fyBot");
  var vol=0.785*(od*od-idv*idv)*L/1e6;
  var wa=vol*7.85,BF=1-mud/7.85,ww=vol*7.85*BF;
  var cub=0.785*idv*idv*L/1e6;
  var nofill=ww+cub*mud;
  setT("fyVol",nf(vol,2));setT("fyWa",nf(wa,1));setT("fyWw",nf(ww,1));setT("fyCub",nf(cub,2));setT("fyNoFill",fill?"—":nf(nofill,1));
  if(isFinite(topv)&&isFinite(botv)&&L>0){
    var diff=botv-topv-L;
    if(Math.abs(diff)<0.5)setH("fyChk","<span class='ok'>自洽</span>");
    else setH("fyChk","<span class='warn'>鱼底−鱼顶与长度差 "+nf(diff,1)+" m，核对！</span>");
  } else setH("fyChk","—");
  window._fyLast={t:gv0("fyType"),L:L,vol:vol,wa:wa,ww:ww,cub:cub};
  return window._fyLast
}
function fySave(){var q=window._fyLast||fyCalc();if(!(q.L>0)){flash("fyf","填落鱼长度");return}
  ledger("落鱼计算","落鱼 "+esc(q.t)+" L="+nf(q.L,1)+"m 浮重"+nf(q.ww,1)+"t 体积"+nf(q.vol,2)+"m³");
  flash("fyf","已记台账")}
/* ---- 震击器初步校核 ---- */
function jtCalc(){
  var ww=gv("jtWw")||0,cap=gv("jtCap")||0,dcl=gv("jtDcL")||0,dcw=gv("jtDcW")||0,res=gv("jtRes")||0,
      strk=gv("jtStr")||0,K=gv("jtK")||1.15;
  var mud=gv("fyMud")||gv("bhamud")||1.3,BF=1-mud/7.85;
  var need=res*K, avail=Math.min(ww,cap), mass=dcl*dcw*BF/1000;
  var E=mass*1000*9.81*strk*0.0254;
  setT("jtNeed",nf(need,1));setT("jtAvail",nf(avail,1));setT("jtMass",nf(mass,1));setT("jtE",nf(E,0));
  var verd,adv=[];
  if(need>ww){verd="<span class='warn'>浮重不足</span>";adv.push("震击器以上浮重 "+nf(ww,1)+"t < 需要 "+nf(need,1)+"t：先下压制造落差或考虑向下震击/倒扣")}
  else if(need>cap){verd="<span class='warn'>超额定负荷</span>";adv.push("需要 "+nf(need,1)+"t 超震击器额定 "+nf(cap,1)+"t：换大吨位震击器或减小阻力段")}
  else{verd="<span class='ok'>初校通过</span>";adv.push("可用 "+nf(avail,1)+"t ≥ 需要 "+nf(need,1)+"t")}
  if(mass<5)adv.push("延迟段浮重 "+nf(mass,1)+"t 偏轻(<5t)，震击能量不足，建议在震击器上加钻铤/加重钻杆");
  if(ww>cap)adv.push("注意：器上全部浮重 "+nf(ww,1)+"t 已超额定 "+nf(cap,1)+"t，上提高度必须受行程限制，严禁硬提超限");
  setH("jtVerd",verd);setH("jtAdv","<span class='mut'>"+adv.join("；")+"</span>");
  window._jtLast={ww:ww,cap:cap,need:need,avail:avail,mass:mass,E:E}
}
function jtSave(){var q=window._jtLast||jtCalc();if(!(q.need>0)){flash("jtf","填参数");return}
  ledger("震击器校核","需要"+nf(q.need,1)+"t / 可用"+nf(q.avail,1)+"t / 延迟段"+nf(q.mass,1)+"t / 能量≈"+nf(q.E,0)+"J");
  flash("jtf","已记台账")}
/* ---- 米·钻时汇总 ---- */
function mtCalc(){
  var r=(W().rd||[]).slice().sort(function(a,c){return (a.dep||0)-(c.dep||0)});
  var top=gv("mtTop"),bot=gv("mtBot");
  var prev=(isFinite(top)&&top>0)?top:0,minTot=0,lenTot=0,fast=null,slow=null,started=0;
  r.forEach(function(x){
    var hi=x.seg||0,lo=started?prev:(((isFinite(top)&&top>0))?top:prev);started=1;
    if(isFinite(top)&&hi>top)lo=Math.max(lo,top);
    if(isFinite(bot)&&hi>bot)hi=bot;
    var len=(hi>lo&&lo>=0)?hi-lo:0;
    if(x.seg)prev=x.seg;
    if(len>0&&x.rop>0){
      var mins=len*(x.rop||0);minTot+=mins;lenTot+=len;
      if(!fast||x.rop<fast.rop)fast={rop:x.rop,seg:x.seg};
      if(!slow||x.rop>slow.rop)slow={rop:x.rop,seg:x.seg};
    }
  });
  setT("mtLen",nf(lenTot,0));setT("mtMin",nf(minTot/60,1));
  setT("mtMt",lenTot>0?nf(minTot/lenTot,1):"—");
  setT("mtRop",minTot>0?nf(lenTot/(minTot/60),2):"—");
  setT("mtFast",fast?nf(fast.rop,1)+" min/m @"+nf(fast.seg,0)+"m":"—");
  setT("mtSlow",slow?nf(slow.rop,1)+" min/m @"+nf(slow.seg,0)+"m":"—");
  window._mtLast={len:lenTot,h:minTot/60,mt:lenTot>0?minTot/lenTot:0,rop:minTot>0?lenTot/(minTot/60):0}
}
function mtSave(){var q=window._mtLast||mtCalc();if(!(q.len>0)){flash("mtf","d 指数表无井段数据或区间无重叠");return}
  ledger("米钻时汇总","井段"+nf(q.len,0)+"m 纯钻"+nf(q.h,1)+"h 平均"+nf(q.mt,1)+"min/m 机速"+nf(q.rop,2)+"m/h");
  flash("mtf","已记台账")}


/* v9-20261209 marker */
/* ================= v9：狗腿度筛查 / 膨润土配浆 / 起下钻速度 / 完整度自检 ================= */
function dlsCalc(){
  var L=gv("dlLen")||0,deg=gv("dlDeg")||0,open=gv("dlOpen")==="1",ww=gv("dlWw")||0;
  var dls=(L>0)?deg/L*30:NaN;
  var R=(deg>0)?54.3*L/deg:NaN;
  var F=(L>0)?ww*(deg*Math.PI/180)/L*1000/1000:NaN; /* W浮(t)×Δθrad/ΔMD → t/1000 再×1000，即侧向力≈WW·Δθ/L (t 量级) */
  F=ww*(deg*Math.PI/180)/L;
  setT("dlDls",isFinite(dls)?nf(dls,2):"—");setT("dlR",isFinite(R)?nf(R,0):"—");setT("dlF",isFinite(F)?nf(F,2):"—");
  var verd,tip=[];
  if(!isFinite(dls)){verd="<span class='mut'>参数不足</span>"}
  else if(open){
    if(dls>10){verd="<span class='warn'>高风险（裸眼&gt;10°/30m）</span>";tip.push("简化钻具组合、控制起下钻速度、定期倒划眼扫台阶，防键槽卡钻")}
    else if(dls>6){verd="<span style='color:#c77b00'>关注（裸眼6~10°/30m）</span>";tip.push("该段起钻注意遇阻显示，划眼参数放缓，跟踪悬重/扭矩")}
    else{verd="<span class='ok'>常规（裸眼≤6°/30m）</span>"}
  }else{
    if(dls>5){verd="<span class='warn'>套管内段偏大（&gt;5°/30m）</span>";tip.push("关注套管磨损（结合双井径/磨损测井），控制该段起钻速度")}
    else{verd="<span class='ok'>常规（套管内≤5°/30m）</span>"}
  }
  if(F>2)tip.push("简式侧向力 "+nf(F,1)+"t 量级偏大，该段钻具疲劳/磨损监测加密度");
  setH("dlVerd",verd);
  setH("dlTip","<span class='mut'>"+(tip.join("；")||"无附加提示")+"</span>");
  window._dlsLast={L:L,deg:deg,dls:dls,R:R,F:F,open:open}
}
function dlsSave(){var q=window._dlsLast||dlsCalc();if(!(q.L>0&&q.deg>0)){flash("dlflash","填造斜段参数");return}
  ledger("定向井筛查","ΔMD"+nf(q.L,0)+"m Δθ"+nf(q.deg,1)+"° DLS="+nf(q.dls,2)+"°/30m R="+nf(q.R,0)+"m"+(q.open?"(裸眼)":"(套管内)"));
  flash("dlflash","已记台账")}
function ptCalc(){
  var V=gv("ptV")||0,K=gv("ptK")||0,rp=gv("ptRp")||0,kp=gv("ptKp")||0,rt=gv("ptRt")||2.6,r0=gv("ptR0")||1.0;
  var ton=V*K/1000;
  var K0=0; /* 基液默认清水 K0=0；ρ0>1.005 时按下方基液土含量估算 */
  K0=(r0>1.005)?(r0-1)/(rt-1)*rt*1000:0; /* 基液若为低密度土浆：含土≈(ρ0−1)/(ρt−1)·ρt */
  var Vp=NaN,Ww=NaN;
  if(V>0&&kp>K0&&K>K0){Vp=V*(K-K0)/(kp-K0);Ww=Math.max(0,V-Vp)}
  setT("ptTon",V>0&&K>0?nf(ton,2):"—");
  setT("ptVp",isFinite(Vp)?nf(Vp,1):"—");
  setT("ptWw",isFinite(Ww)?nf(Ww,1):"—");
  var adv="";
  if(isFinite(Vp)&&Vp<0)adv="kp≤目标含量：预水化浆太稀，改配比或直接用干土";
  else adv="水化≥24h";
  setT("ptAdv",adv||"—");
  if(Vp>0&&Vp>V){setH("ptVp","<span class='warn'>"+nf(Vp,1)+" m³&gt;目标量？核对 kp/K</span>")}
  window._ptLast={V:V,K:K,ton:ton,Vp:Vp,Ww:Ww,rp:rp,kp:kp}
}
function ptSave(){var q=window._ptLast||ptCalc();if(!(q.V>0&&q.K>0)){flash("ptflash","填目标浆量与含量");return}
  ledger("配浆备料","V="+nf(q.V,0)+"m³ 土含量"+nf(q.K,0)+"kg/m³ 干土"+nf(q.ton,2)+"t 预水化浆"+nf(q.Vp,1)+"m³ 补水"+nf(q.Ww,1)+"m³");
  flash("ptflash","已记台账")}
function spdCalc(){
  var mode=gv0("sdMode")||"trip",N=gv("sdCols")||0,minu=gv("sdMin")||0,colL=gv("sdColL")||27.9,
      di=gv("sdDi")||102,pump=gv("sdPump")||0,D=gv("sdD")||0,d=gv("sdd")||0,mud=gv("sdMud")||1.3;
  var Lcol=N*colL;
  var tubV=0.785*di*di*Lcol/1e6;
  var tmin=(pump>0)?tubV/pump:NaN;
  var perCol=(N>0)?minu/N:NaN;
  var annA=0.785*(D*D-d*d)/1e6; /* m² */
  var dispV=0.785*(d*d)*Lcol/1e6; /* 干下排替体积按管体外径柱 */
  var va=(minu>0&&annA>0)?dispV/60/minu/annA:NaN;
  var deq=isFinite(va)?mud*va*va/2/9.81/1000:NaN; /* ρv²/2 Pa→MPa→g/cm³: /(9.81e3·1000) 化简为 /9.81e6 */
  setT("sdVol",nf(tubV,2));setT("sdTmin",isFinite(tmin)?nf(tmin,1):"—");setT("sdPerCol",isFinite(perCol)?nf(perCol,1):"—");
  setT("sdVa",isFinite(va)?nf(va,2):"—");
  var verd;
  if(mode==="trip"){
    if(!(minu>0))verd="<span class='mut'>填实际用时</span>";
    else if(minu<tmin)verd="<span class='warn'>用时&lt;最少灌浆时间——肯定没灌够，立即停钻补灌！</span>";
    else if(minu<tmin*1.2)verd="<span style='color:#c77b00'>贴线：灌浆基本刚好，逐柱计量核对</span>";
    else verd="<span class='ok'>灌浆时间充裕</span>";
  }else{
    if(!isFinite(va))verd="<span class='mut'>参数不足</span>";
    else if(va>1.5)verd="<span class='warn'>上返 "+nf(va,2)+"m/s 过快（&gt;1.5），下钻降速分段开泵</span>";
    else if(va>1.0)verd="<span style='color:#c77b00'>上返 "+nf(va,2)+"m/s 偏快，漏失层/油气层顶界段减立柱提速间隔</span>";
    else verd="<span class='ok'>上返速度常规</span>";
  }
  setH("sdVerd",verd);
  setH("sdSurg",isFinite(deq)?("激动当量粗估≈+"+nf(deq,3)+" g/cm³（动压项，横向对比用）"):"—");
  window._spdLast={mode:mode,N:N,minu:minu,tubV:tubV,tmin:tmin,va:va}
}
function spdSave(){var q=window._spdLast||spdCalc();if(!(q.N>0&&q.minu>0)){flash("sdf","填立柱数与用时");return}
  ledger("起下钻速度",(q.mode==="trip"?"起钻":"下钻")+nf(q.N,0)+"柱/"+nf(q.minu,0)+"min 需灌"+nf(q.tubV,2)+"m³ 最少"+nf(q.tmin,1)+"min 上返"+nf(q.va,2)+"m/s");
  flash("sdf","已记台账")}
function dqCalc(){
  var w=W(),today=stamp().slice(0,10);
  function cnt(t){return (w.ledgers||[]).filter(function(r){return (r.t||"").slice(0,10)===today&&r.type===t}).length}
  var b=w.base||{};
  var items=[];
  items.push(["井基本参数",(b.depth>0&&b.mud>0)?"ok":"bad","井深/泥浆密度"]);
  var rdToday=(w.rd||[]).filter(function(x){return x.seg>0}).length;
  items.push(["钻进参数行",rdToday>=3?"ok":(rdToday>0?"warn":"bad"),"d 指数表 "+rdToday+" 行"]);
  items.push(["单根入井",(w.pipe||[]).length>0?"ok":"warn",((w.pipe||[]).length)+" 段"]);
  items.push(["泥浆量/配方",(w.recipes||[]).length>0?"ok":"warn",((w.recipes||[]).length)+" 条配方"]);
  items.push(["起下钻记录",(w.tr||[]).length>0?"ok":"warn",((w.tr||[]).length)+" 条中断归类"]);
  items.push(["井控记录",(w.wc&&w.wc.start)||cnt("关井")||cnt("井控")?"ok":"warn","关井日历/关井参数"]);
  var cx=(w.ledgers||[]).filter(function(r){return ["卡点","解卡","溢流","井漏","堵漏"].indexOf(r.type)>=0}).length;
  items.push(["复杂情况",cx>0?"ok":"warn","无当日复杂（有复杂未录会漏）"]);
  items.push(["标准检查表",Object.keys(w.ck||{}).length>0?"ok":"warn","打分记录"]);
  var nOk=0,nWarn=0,nBad=0,html="";
  items.forEach(function(it){
    if(it[1]==="ok")nOk++; else if(it[1]==="warn")nWarn++; else nBad++;
    var col=it[1]==="ok"?"#2e8b57":(it[1]==="warn"?"#c77b00":"#c0392b");
    var lbl=it[1]==="ok"?"已录":(it[1]==="warn"?"确认":"未录");
    html+="<div class='rbox' style='border-color:"+col+"'>"+it[0]+" <b style='color:"+col+"'>"+lbl+"</b><br><span class='mut'>"+it[2]+"</span></div>";
  });
  setH("dqout",html);
  window._dqLast={ok:nOk,warn:nWarn,bad:nBad,items:items}
}
function dqSave(){var q=window._dqLast||dqCalc();
  var miss=q.items.filter(function(x){return x[1]!=="ok"}).map(function(x){return x[0]});
  if(!miss.length){flash("dqf","完整度全绿，无需提醒");return}
  ledger("完整度自检","缺/待确认："+miss.join("、"));
  flash("dqf","缺项已记台账："+miss.join("、"))}


/* ================= v10：组合推荐库 + 取心 ================= */
var BHA_PRELS=[
 {name:"① 一开/二开大井眼直井光钻铤",scene:"表层/直井段，以快速钻进为主",
  parts:[["钻杆Φ127",127,102,50.5,9.3,150],["钻铤Φ158",158,71,109,9.0,9],["钻铤Φ178",178,71,139,9.0,3],["稳定器Φ240",240,60,150,1.5,1],["钻头Φ241.3",241.3,0,0,0.3,1]],
  hyd:"压耗低，大泵量清洗，比水功率要求不高",fit:"直井段快速钻进、井身质量要求一般段",
  warn:"井深加大大井眼钻铤摩阻与扭矩明显上升，注意及时通井；泵量按环空返速≥0.45m/s 校核"},
 {name:"② 三开稳斜段钟摆/浮力组合",scene:"直井段防斜打直（钟摆原理）",
  parts:[["钻杆Φ127",127,102,50.5,9.3,150],["加重钻杆Φ127",127,102,68,9.3,12],["钻铤Φ158",158,71,109,9.0,6],["钻铤Φ178",178,71,139,9.0,3],["稳定器Φ213",213,71,150,1.5,1],["钻头Φ215.9",215.9,0,0,0.3,1]],
  hyd:"中，喷嘴按水力页选",fit:"直井段以保直为主，控制增斜趋势",
  warn:"加压不超过许用侧向力（轻压吊打）；稳定器至钻头距离按钟摆力矩要求（一般 18~27m 内）"},
 {name:"③ 满眼刚性组合（增斜/稳斜）",scene:"定向井增斜段/稳斜段",
  parts:[["钻杆Φ127",127,102,50.5,9.3,150],["加重钻杆Φ127",127,102,68,9.3,9],["无磁钻铤Φ178",178,71,139,9.0,1],["钻铤Φ178",178,71,139,9.0,6],["稳定器Φ211",211,71,150,1.5,3],["钻头Φ215.9",215.9,0,0,0.3,1]],
  hyd:"中偏高（环空间隙小），注意环空压耗与 ECD",fit:"待增斜：近钻头稳定器+反扣钻铤（组合③b）；待稳斜：三点满眼",
  warn:"狗腿度筛查（配钻具页卡）+随钻测斜加密，防键槽；起下钻该段控速"},
 {name:"④ 复合钻进滑动组合（旋转导向/螺杆+MWD）",scene:"水平井造斜/水平段",
  parts:[["钻杆Φ127",127,102,50.5,9.3,"var"],["加重钻杆Φ127",127,102,68,9.3,30],["震击器Φ178",178,57,130,9.3,2],["斜坡钻杆段—",0,0,0,0,0],["无磁+MWDΦ172",172,57,135,8.5,1],["螺杆Φ172",172,57,140,7.0,1],["稳定器/扩眼器Φ210",210,60,150,1.4,1],["钻头Φ215.9",215.9,0,0,0.3,1]],
  hyd:"螺杆+MWD 附加压耗 2~4MPa，泵压构成见水力页；水平段托压时优先降摩减阻",fit:"水平井/大位移井造斜与水平段复合钻进",
  warn:"水平段注意岩屑床（短起下划眼）；摩阻基线卡跟踪，托压超 30% 应处理后再进尺"},
 {name:"⑤ 水平井减阻组合（旋转导向）",scene:"长水平段降摩阻",
  parts:[["钻杆Φ127",127,102,50.5,9.3,"var"],["加重钻杆Φ127",127,102,68,9.3,27],["震击器Φ178",178,57,130,9.3,2],["斜坡钻杆Φ127",127,102,60,9.3,6],["旋转导向Φ172",172,57,150,9.0,1],["近钻头稳定器Φ211",211,71,150,1.2,1],["钻头Φ215.9",215.9,0,0,0.3,1]],
  hyd:"RSS 附加压耗约 1.5~3MPa（按厂家曲线）",fit:"长水平段（>1000m）延伸，减拖压降扭矩",
  warn:"降摩组合本身占费用高；起下钻速度校核（单根页卡）必做"},
 {name:"⑥ 定向井取心组合（螺杆驱动）",scene:"定向/水平井段筒式取心",
  parts:[["钻杆Φ127",127,102,50.5,9.3,120],["加重钻杆Φ127",127,102,68,9.3,20],["无磁+MWDΦ172",172,57,135,8.5,1],["螺杆Φ172",172,57,140,7.0,1],["取心工具Φ188",188,114,120,9.0,2],["取心钻头Φ215.9",215.9,114,0,0.4,1]],
  hyd:"低钻压小排量：钻头水眼按低排量选，避免冲蚀岩心",fit:"目的层段定向取心（心筒不可转动部分随钻具导向）",
  warn:"取心段禁止大钻压大排量；见心标志：钻时突然变慢/泵压微降/扭矩摆动"}
];
function bhaStiff(parts){
  /* 下部刚度代理：最下 10 个元件(忽略 cnt>1 展开)按 OD^4 长度加权平均再开四次方 */
  var num=0,den=0;
  parts.slice(-6).forEach(function(x){var w=Math.max(x[4]*Math.min(x[5],3),0.5);num+=Math.pow(x[1],4)*w;den+=w});
  return den>0?Math.pow(num/den,0.25):NaN;
}
function bhaStats(p,rho){
  var bf=BF(rho),L=0,Wa=0,Wdc=0;
  p.parts.forEach(function(x){
    if(x[5]==="var")return;
    var l=x[4]*x[5];L+=l;Wa+=l*x[3]/1000;
    if(/铤|加重|震击|无磁|螺杆|MWD|RSS|导向|取心工具/.test(x[0]))Wdc+=l*x[3]/1000*bf;
  });
  return {L:L,Wa:Wa,Ww:Wa*bf,Wdc:Wdc,pb:0.8*Wdc,stiff:bhaStiff(p.parts),dyn:L==="var"?L:L};
}
function renderBhaPre(){
  var sel=document.getElementById("bhaSel");if(!sel)return;
  if(!sel.options.length){BHA_PRELS.forEach(function(p,i){var o=document.createElement("option");o.value=i;o.textContent=p.scene+" → "+p.name;sel.appendChild(o)})}
  var i=Number(sel.value||0),p=BHA_PRELS[i],rho=gv("bhamud")||1.3,st=bhaStats(p,rho);
  document.getElementById("bhaDesc").innerHTML="<b>"+p.name+"</b><br><span class='mut'>"+p.fit+"；水力特性："+p.hyd+"</span><br><span style='color:#c77b00'>注意："+p.warn+"</span><br><span class='mut'>组合指标：静长≈"+nf(st.L,0)+" m（不含'var'段）｜全组合浮重≈"+nf(st.Ww,1)+" t｜下部浮重≈"+nf(st.Wdc,1)+" t｜许用钻压 P-B≈"+nf(st.pb,1)+" t｜下部等效刚度 OD≈"+nf(st.stiff,0)+" mm</span>";
  var h="<tr><th>序</th><th>名称</th><th>OD×ID mm</th><th>米重 kg/m</th><th>单根长 m</th><th>数量</th></tr>";
  p.parts.forEach(function(x,k){
    if(x[3]===0&&x[5]===1&&/钻头/.test(x[0])){h+="<tr><td>"+(k+1)+"</td><td>"+x[0]+"</td><td>—</td><td>—</td><td>—</td><td>1</td></tr>";return}
    h+="<tr><td>"+(k+1)+"</td><td>"+x[0]+"</td><td>"+(x[1]?x[1]+"×"+(x[2]||"—"):"—")+"</td><td>"+(x[3]||"—")+"</td><td>"+(x[4]||"—")+"</td><td>"+(x[5]==="var"?"按需":x[5])+"</td></tr>";
  });
  document.getElementById("bhaPreTbl").innerHTML=h;
  var c="<tr><th>组合</th><th>静长 m</th><th>浮重 t</th><th>下部浮重 t</th><th>P-B t</th><th>下部等效OD⁴⁄⁴ mm</th><th>水力</th><th>适用</th></tr>";
  BHA_PRELS.forEach(function(q,k){var st=bhaStats(q,rho);
    c+="<tr><td>"+q.name+"</td><td>"+nf(st.L,0)+"</td><td>"+nf(st.Ww,1)+"</td><td>"+nf(st.Wdc,1)+"</td><td>"+nf(st.pb,1)+"</td><td>"+nf(st.stiff,0)+"</td><td class='mut'>"+q.hyd+"</td><td class='mut'>"+q.fit+"</td></tr>";
  });
  document.getElementById("bhaCmpTbl").innerHTML=c;
}
function bhaXls(){
  var i=Number(document.getElementById("bhaSel").value||0),p=BHA_PRELS[i],rho=gv("bhamud")||1.3,st=bhaStats(p,rho);
  var rows=p.parts.map(function(x,k){return "<tr><td>"+(k+1)+"</td><td>"+x[0]+"</td><td>"+(x[1]||"")+"</td><td>"+(x[2]||"")+"</td><td>"+(x[3]||"")+"</td><td>"+(x[4]||"")+"</td><td>"+(x[5]==="var"?"按需":x[5])+"</td></tr>"}).join("");
  var inner="<table><tr><th>序</th><th>名称</th><th>OD</th><th>ID</th><th>米重</th><th>单根长</th><th>数量</th></tr>"+rows+"</table>"+
    "<p>ρ="+rho+" 浮重≈"+nf(st.Ww,1)+"t；下部浮重≈"+nf(st.Wdc,1)+"t；P-B≈"+nf(st.pb,1)+"t</p><p>"+p.fit+"<br>注意："+p.warn+"</p>";
  dl("钻具组合推荐_"+p.name.replace(/[①-⑥]/,"")+".xls",xlsWrap("推荐钻具组合 "+p.name),"application/vnd.ms-excel");
  flash("bhaf","已导出 xls")
}
/* ---- 取心 ---- */
var CX_DEFS=[
  ["钻杆Φ127",127,102,50.5,9.3,60],
  ["加重钻杆Φ127",127,102,68,9.3,6],
  ["无磁钻铤Φ178",178,71,139,9.0,1],
  ["岩心室/卡箍式取心器",178,133,135,4.5,1],
  ["双层岩心管",159,114,100,9.0,1],
  ["取心钻头Φ215.9",215.9,114,0,0.45,1]
];
var CX_MAP={acc:{n:"取心器(岩心室)",od:178,id:133,lw:135,ln:4.5},core:{n:"双层岩心管",od:159,id:114,lw:100,ln:9.0},shot:{n:"取心钻头",od:215.9,id:114,lw:0,ln:0.45},hwdc:{n:"加重钻杆",od:127,id:102,lw:68,ln:9.3},drill:{n:"钻杆",od:127,id:102,lw:50.5,ln:9.3}};
function renderCX(){
  var t=document.getElementById("cxTbl");if(!t)return;
  if(!W().cx)W().cx=CX_DEFS.map(function(x){return {name:x[0],od:x[1],id:x[2],lw:x[3],ln:x[4],cnt:x[5]}});
  var h="<tr><th>序</th><th>名称</th><th>OD</th><th>ID</th><th>米重</th><th>单根长</th><th>数量</th><th></th></tr>";
  W().cx.forEach(function(x,i){
    h+="<tr><td>"+(i+1)+"</td><td><input class='inp sm' data-cx='name' data-i='"+i+"' value=\""+x.name+"\">"+
      "</td><td><input class='inp sm' style='width:70px' data-cx='od' data-i='"+i+"' value='"+x.od+"'>"+
      "</td><td><input class='inp sm' style='width:70px' data-cx='id' data-i='"+i+"' value='"+x.id+"'>"+
      "</td><td><input class='inp sm' style='width:70px' data-cx='lw' data-i='"+i+"' value='"+x.lw+"'>"+
      "</td><td><input class='inp sm' style='width:70px' data-cx='ln' data-i='"+i+"' value='"+x.ln+"'>"+
      "</td><td><input class='inp sm' style='width:60px' data-cx='cnt' data-i='"+i+"' value='"+x.cnt+"'>"+
      "</td><td><button class='btn sm' data-act='cxdel' data-i='"+i+"'>删</button></td></tr>";
  });
  t.innerHTML=h;cxCalc()
}
function cxRows(){return W().cx||[]}
function cxCalc(){
  var plan=gv("cxPlan")||0,adv=gv("cxAdv")||0,coreL=gv("cxCore")||0,got=gv("cxGot")||0,
      di=gv("cxDi")||114,mud=gv("cxMud")||1.3,rop=gv("cxROP")||0,aux=gv("cxAux")||0,bit=gv("cxBit")||0;
  var rec1=(adv>0)?coreL/adv*100:NaN, rec2=(plan>0)?got/plan*100:NaN;
  var vol=(di>0&&coreL>0)?0.785*di*di/1e6*coreL:NaN;
  var wt=vol*2.4;
  var bf=BF(mud),Wa=0;cxRows().forEach(function(x){Wa+=x.ln*x.cnt*x.lw/1000});var Ww=Wa*bf;
  var time=(rop>0)?(plan*rop/60+aux/60):NaN;
  setT("cxRec1",isFinite(rec1)?nf(rec1,1):"—");setT("cxRec2",isFinite(rec2)?nf(rec2,1):"—");
  setT("cxVol",isFinite(vol)?nf(vol,3):"—");setT("cxWt",isFinite(wt)?nf(wt,2):"—");
  setT("cxWw",Wa>0?nf(Ww,1):"—");setT("cxTime",isFinite(time)?nf(time,1):"—");
  var verd,tip=[];
  if(!isFinite(rec1)&&!isFinite(rec2)){verd="<span class='mut'>参数不足</span>"}
  else{
    var r=isFinite(rec1)?rec1:rec2;
    if(r>=90)verd="<span class='ok'>采取/收得率 "+nf(r,1)+"% ≥90：常规优质（常规段考核线 80~90%）</span>";
    else if(r>=80)verd="<span style='color:#c77b00'>关注 "+nf(r,1)+"% 达考核线下限，分析丢心环节</span>";
    else verd="<span class='warn'>偏低 "+nf(r,1)+"%（<80）：复盘钻压/排量/心筒与堵心</span>";
  }
  if(isFinite(rec1)&&isFinite(rec2)&&adv>plan*1.15)tip.push("进尺超计划 15%+：核对是否卡心前多钻/回心");
  if(coreL>0&&got>coreL)tip.push("收得>出心？核对量尺口径（堵心段计法）");
  if(adv>0&&coreL/adv>1.02)tip.push("出心>进尺：可能内筒残留回心，装管时注意");
  if(gv("cxROP")>40)tip.push("钻时>40min/m：地层可钻性差或钻头选型偏硬，评估换钻头/调整参数");
  if(bit>0&&di>=bit*0.62)tip.push("岩心直径/钻头直径偏细（<0.62），疏松地层建议双层岩心管+控制排量");
  tip.push("见心标志：钻时突变、泵压微降、扭矩摆动；取心段禁大钻压大排量，进心后先小参数磨合 0.3~0.5m");
  if(Ww>45&&cxRows().length)tip.push("取心段钻压建议 30~50%下部浮重（P-B 口径见组合卡）");
  setH("cxVerd",verd);
  setH("cxTip","<span class='mut'>"+tip.join("；")+"</span>");
  window._cxLast={plan:plan,adv:adv,coreL:coreL,got:got,rec1:rec1,rec2:rec2,vol:vol,wt:wt,Ww:Ww,time:time}
}
function cxXls(){
  var q=window._cxLast||cxCalc();
  var rows=cxRows().map(function(x,i){return "<tr><td>"+(i+1)+"</td><td>"+x.name+"</td><td>"+x.od+"</td><td>"+x.id+"</td><td>"+x.lw+"</td><td>"+x.ln+"</td><td>"+x.cnt+"</td></tr>"}).join("");
  var inner="<table><tr><th>序</th><th>名称</th><th>OD</th><th>ID</th><th>米重</th><th>单根长</th><th>数量</th></tr>"+rows+"</table>"+
    "<p>计划进尺 "+nf(q.plan,1)+"m｜实际进尺 "+nf(q.adv,1)+"m｜出心 "+nf(q.coreL,1)+"m｜收获 "+nf(q.got,1)+"m<br>采取率 "+nf(q.rec1,1)+"%｜收得率 "+nf(q.rec2,1)+"%｜岩心体积≈"+nf(q.vol,3)+"m³｜组合浮重≈"+nf(q.Ww,1)+"t</p>";
  dl("取心作业卡_"+stamp().slice(0,10)+".xls",xlsWrap("取心作业记录卡（"+W().name+"）"),"application/vnd.ms-excel")
}
var CX_CRAFT=[
 ["钻压","常规取心器：40~60%下部浮重（P-B）；密闭/保压工具按说明书；见心后先磨合再逐步给定","控侧向力，防冲蚀破碎岩心"],
 ["转速","转盘 50~80 r/min；螺杆复合按螺杆额定；避免高转速磨心","高转速→心筒振动→岩心破碎"],
 ["排量","以能携岩为下限，取心钻头水眼面积偏大；一般 60~80% 常规排量","排量过大冲蚀岩心，疏松段尤需控制"],
 ["钻时","纯取心钻时按地质设计；超过 40min/m 评估堵心/选型","钻时突然加快警惕已穿心"],
 ["停钻","计划进尺到位→停转→轻压磨心割卡（或投球）→静置→起钻","切忌带载硬提"],
 ["出心装管","由内向外逐筒量尺编号，深度=心顶深+已取出长度；湿样保湿、疏松样封蜡","量尺与编号是验收生命线"],
 ["考核线","常规砂泥岩采取率≥80~90%；裂缝/疏松层按专项设计（可放宽到 60~70% 并说明）","以地质设计书为准"]
];
function renderCxCraft(){var t=document.getElementById("cxCraftTbl");if(!t)return;
  var h="<tr><th>工序/参数</th><th>常规做法</th><th>为什么</th></tr>";
  CX_CRAFT.forEach(function(r){h+="<tr><td><b>"+r[0]+"</b></td><td>"+r[1]+"</td><td class='mut'>"+r[2]+"</td></tr>"});
  t.innerHTML=h}

/* ================= v12-20261209 ①压井施工时序卡 ================= */
var lastWm=null;
function wmCalc(){
  if(!document.getElementById("wmtbl"))return null;
  var k=lastKl; if(!k){setH("wmtbl","<tr><td class='mut'>先在上方“压井计算”生成数据</td></tr>");setH("wmout","");lastWm=null;return null}
  var m=gv0("wmMethod"), Q=gv("wmQ")||25, tub=gv("wmTub")||38, ann=gv("wmAnn")||55,
      surf=gv("wmSurf")||0.6, mix=gv("wmMix")||30, kick=gv("wmKick")||4, K=gv("wmK")||1.5;
  if(mix<=0)mix=30;
  var needV=K*(tub+ann);
  var tTot=(tub+ann)/Q*60;
  var steps=[]; var voff=0;
  function st(n,vr,tg,pa,pb,note){steps.push({n:n,v:vr,t:tg,p:pa,c:pb,note:note})}
  if(m==="eng"){
    st("① 节流建立循环（泵速上至压井排量）",surf,surf/Q*60,"立压=Pi="+nf(k.pk,1),"套压≤SICP="+nf(k.sicp,1),"缓慢开启节流阀，忌锁死死循环"),
    st("② 重浆在钻具内下行（Pi→Pf 容积比例跟踪）",tub,surf+tub/Q*60,"立压 Pi "+nf(k.pk,1)+" → Pf "+nf(k.pf,1),"套压≈SICP 微降","立压按泵入体积占管内容积比例线性过渡"),
    st("③ 重浆进入环空上返（套压递减至 0）",ann-kick,surf+tub/Q*60,"立压=Pf "+nf(k.pf,1),"套压 SICP "+nf(k.sicp,1)+" → 0","容积刻度=环空容积−溢流段；溢流段排出后静液柱恢复"),
    st("④ 溢流段返出（污染浆放喷池）",kick,surf+(tub+ann-kick)/Q*60,"立压=Pf","套压残余微正→0","观察出口密度突变，切换放喷管线"),
    st("⑤ 停泵观察 15~30 min（立套压均应为 0）",0,surf+(tub+ann)/Q*60,"立压 0","套压 0","压力复升→继续循环；确认不溢不漏后恢复常排量");
  } else if(m==="drill"){
    st("① 第一循环：低泵冲立压恒=Pi 排气侵",ann-kick,surf+ann/Q*60,"立压恒 "+nf(k.pk,1),"套压先升后降→0","全程节流控制，气体膨胀段注意套压峰值"),
    st("② 气侵段返出（切换放喷管线）",kick,surf+ann/Q*60,"立压 "+nf(k.pk,1),"套压→0","出口见浆突变即切换"),
    st("③ 停泵换向：地面改重浆流程",0,surf+ann/Q*60+10,"立压→0","套压→0","确认重浆密度合格 ≥ρk "+nf(k.rk,3)),
    st("④ 第二循环：重浆管内下行 Pi→Pf",tub,surf+ann/Q*60+10+tub/Q*60,"立压 Pi "+nf(k.pk,1)+" → Pf "+nf(k.pf,1),"套压≈微正→0","同工程法跟踪"),
    st("⑤ 重浆返出→停泵核销",ann,surf+(2*ann+tub)/Q*60+10,"立压 0","套压 0","观察 15~30 min");
  } else {
    var mixT=needV/mix*60;
    var wait1=Math.min(mixT,(tub+ann)/Q*60);
    st("① 低排节流循环，套压恒=SICP，同步配浆",Math.min(ann,Math.max(0,Q*mixT/60)),surf+wait1,"立压=Pi "+nf(k.pk,1),"套压恒 "+nf(k.sicp,1),"配浆时间≈"+nf(mixT,0)+" min；期间原浆维持循环防沉砂"),
    st("② 配浆合格（密度≥ρk）后泵入重浆（管内下行）",tub,surf+mixT+tub/Q*60,"立压 Pi→Pf "+nf(k.pf,1),"套压递减","若配浆时间>排空气所需时间，考虑改司钻法"),
    st("③ 重浆环空上返至返出",ann,surf+mixT+(tub+ann)/Q*60,"立压=Pf","套压→0","容积刻度对照计总泵量"),
    st("④ 停泵核销",0,surf+mixT+(tub+ann)/Q*60+15,"立压 0","套压 0","观察 15~30 min");
  }
  var h="<tr><th>步骤</th><th>累计泵入体积 m³</th><th>累计时间 min（自开泵）</th><th>立压控制 MPa</th><th>套压控制 MPa</th><th>要点</th></tr>";
  steps.forEach(function(x){h+="<tr><td>"+x.n+"</td><td>"+nf(x.v,1)+"</td><td>"+nf(x.t,0)+"</td><td>"+x.p+"</td><td>"+x.c+"</td><td class='mut'>"+x.note+"</td></tr>"});
  setH("wmtbl",h);
  var mixMin=(needV/mix*60);
  setH("wmout",
    "<div class='rbox'>需浆量（含系数 "+nf(K,1)+"）<b>"+nf(needV,1)+"</b> m³ ｜ 净循环 ≈<b>"+nf(tTot,0)+"</b> min（方法全部泵量含系数约 "+nf(needV/Q*60,0)+" min）</div>"
   +"<div class='rbox'>Pi=<b>"+nf(k.pk,1)+"</b> / Pf=<b>"+nf(k.pf,1)+"</b> MPa ｜ SICP=<b>"+nf(k.sicp,1)+"</b> MPa</div>"
   +"<div class='rbox'>配浆 "+nf(needV,1)+" m³ ÷ "+nf(mix,0)+" m³/h ≈ <b>"+nf(mixMin,0)+"</b> min</div>"
   +"<div class='rbox'>"+(mixMin>tTot?"<span class='warn'>配浆时间长于循环时间——等待加重法慎用，建议司钻法</span>":"<span class='ok'>配浆能力满足等待加重法</span>")+"</div>");
  lastWm={needV:needV,tTot:tTot,steps:steps,m:m,mixMin:mixMin,pk:k.pk,pf:k.pf,sicp:k.sicp,rk:k.rk};
  return lastWm;
}
function wmSave(){var q=lastWm||wmCalc(); if(!q){flash("wmf","先生成时序卡");return}
  var mn={eng:"工程师法",drill:"司钻法",wait:"等待加重法"}[q.m];
  ledger("压井时序",mn+" 需浆"+nf(q.needV,1)+"m³ 总循环"+nf(q.tTot,0)+"min Pi="+nf(q.pk,1)+"/Pf="+nf(q.pf,1)+"/SICP="+nf(q.sicp,1)+"MPa ρk="+nf(q.rk,3));
  flash("wmf","已记台账")}
function wmXls(){var q=lastWm||wmCalc(); if(!q){flash("wmf","先生成时序卡");return}
  var mn={eng:"工程师法",drill:"司钻法",wait:"等待加重法"}[q.m];
  var inner="<h3>"+esc(W().name)+" 压井施工时序卡（"+mn+"）</h3><table><tr><th>步骤</th><th>累计泵入 m³</th><th>累计时间 min</th><th>立压控制</th><th>套压控制</th><th>要点</th></tr>";
  q.steps.forEach(function(x){inner+="<tr><td>"+x.n+"</td><td>"+nf(x.v,1)+"</td><td>"+nf(x.t,0)+"</td><td>"+x.p+"</td><td>"+x.c+"</td><td>"+x.note+"</td></tr>"});
  inner+="</table><p>需浆量 "+nf(q.needV,1)+" m³（含安全系数），配浆约 "+nf(q.mixMin,0)+" min。压井密度 "+nf(q.rk,3)+" g/cm³。生成 "+stamp()+"。正式按井控设计执行。</p>";
  dl("压井时序_"+stamp().slice(0,10)+".xls",xlsWrap("压井施工时序",inner),"application/vnd.ms-excel");
  flash("wmf","已导出")}


/* ================= v12-20261209 ②打捞工具组合校核 ================= */
var lastFw=null;
function fwCalc(){
  var fy=window._fyLast||null;
  var top=gv("fwTop")||0, head=gv0("fwHead"), circ=gv0("fwCirc"),
      th=gv("fwT")||24, cost=gv("fwCost")||0, fishCap=gv("fwFishCap")||60,
      toolKn=gv("fwToolCap")||900, toolTq=gv("fwToolTq")||12,
      Q=gv("fwQ")||15, annmm=gv("fwAnn")||88.9;
  var toolT=toolKn/9.81;
  if(fy){setT("fwFish",esc(fy.t)+" L="+nf(fy.L,0)+"m 浮重"+nf(fy.ww,1)+"t");if(!fishCap||document.getElementById("fwFishCap").value==="")fishCap=60}
  else setT("fwFish","未计算（可到「卡点解卡」页算落鱼）");
  var fishWw=fy?fy.ww:0;
  var allow=Math.min(toolT,fishCap);
  // 组合推荐
  var comb=[], notes=[];
  if(head==="miss"){comb.push(["探鱼器+铅模","1 趟","先探明鱼顶形态与偏磨"]);comb.push(["引鞋+套铣筒","按需","鱼头不明禁强捞，防推鱼"])}
  if(head==="flush"){comb.push(["公锥+安全接头+震击器","主捞","对扣造扣，允许上提高"]);comb.push(["反扣钻具（备）","备用","造扣失败时倒扣分次打捞"])}
  if(head==="burr"){comb.push(["铣鞋+领鱼筒","先通径","清除毛刺披肩 1~2 m"]);comb.push(["卡瓦捞筒/公锥","主捞","通径合格后再抓捞"])}
  if(head==="taper"){comb.push(["引鞋+可退式捞筒","主捞","喇叭口导入，卡瓦抓外壁，失败可退"])}
  if(circ==="y"){comb.push(["（可循环）捞筒优先","—","能建立循环则免磨铣，防落鱼进一步复杂化"])}
  else{comb.push(["开窗捞筒或磨铣+碎屑捞取","—","不可循环：低排返速 0.3~0.5 m/s 携屑，防激动"])}
  var h="<tr><th>工序/工具</th><th>趟次</th><th>说明</th></tr>";
  comb.forEach(function(x){h+="<tr><td><b>"+x[0]+"</b></td><td>"+x[1]+"</td><td class='mut'>"+x[2]+"</td></tr>"});
  setH("fwtbl",h);
  // 清圈返速（环空近似同心环）
  var va=NaN;
  if(annmm>5){
    // 环空面积按"间隙 annmm 为径向间隙 + 工具外径 fwToolOd"近似；无工具外径时按 annmm 环空截面积×0.35 保守近似
    var tod=gv("fwToolOd")||0;
    var D2=(tod>10)?(tod+2*annmm):0; // 外径=工具外径+两侧间隙
    var area=(D2>0&&tod>0)?Math.PI/4*(D2*D2-tod*tod)/1e6:Math.PI/4*annmm*annmm/1e6*0.35;
    if(area>1e-6) va=Q/1000/area;
  }
  var costOut=th/24*cost;
  setT("fwCostOut", nf(costOut,0)+" 元（"+nf(th,0)+"h×日费）");
  var v1 = allow>=fishWw*1.3?"<span class='ok'>允许上提 "+nf(allow,1)+"t ≥ 落鱼浮重×1.3</span>":(allow>fishWw?"<span style='color:#c77b00'>余量偏小（"+nf(allow,1)+"t vs 浮重"+nf(fishWw,1)+"t）</span>":"<span class='warn'>允许上提 "+nf(allow,1)+"t ≤ 落鱼浮重 "+nf(fishWw,1)+"t：防拔断，分趟或倒扣</span>");
  var v2 = isNaN(va)?"填间隙后计算":(va>0.5?"<span class='warn'>清圈返速 "+nf(va,2)+" m/s 偏高，降排量防激动</span>":va<0.25?"<span style='color:#c77b00'>返速 "+nf(va,2)+" m/s 携屑不足</span>":"<span class='ok'>清圈返速 "+nf(va,2)+" m/s 合理（0.3~0.5）</span>");
  setH("fwout",
    "<div class='rbox'>允许上提 <b>"+nf(allow,1)+"</b> t = min(工具 "+nf(toolT,1)+" / 落物 "+nf(fishCap,1)+")</div>"
   +"<div class='rbox'>工具额定扭矩 <b>"+nf(toolTq,1)+"</b> kN·m（公锥造扣段扭矩一般 ≤8，超限倒扣）</div>"
   +"<div class='rbox'>清圈返速校核："+v2+"</div>"
   +"<div class='rbox'>强度匹配："+v1+"</div>");
  lastFw={top:top,comb:comb,allow:allow,toolT:toolT,fishCap:fishCap,fishWw:fishWw,va:va,th:th,costOut:costOut,head:head,circ:circ};
  return lastFw;
}
function fwSave(){var q=lastFw||fwCalc(); if(!q||!(q.top>0)){flash("fwf","填鱼顶深度");return}
  ledger("打捞方案","鱼顶"+nf(q.top,0)+"m 允许上提"+nf(q.allow,1)+"t 组合："+q.comb.map(function(x){return x[0]}).join("→")+" 成本≈"+nf(q.costOut,0)+"元");
  flash("fwf","已记台账")}
function fwXls(){var q=lastFw||fwCalc(); if(!q||!(q.top>0)){flash("fwf","先校核");return}
  var inner="<h3>"+esc(W().name)+" 打捞方案卡</h3><table><tr><th>项目</th><th>值</th></tr>"
   +"<tr><td>鱼顶深度</td><td>"+nf(q.top,0)+" m</td></tr>"
   +"<tr><td>落鱼浮重（联动）</td><td>"+nf(q.fishWw,1)+" t</td></tr>"
   +"<tr><td>允许上提</td><td>"+nf(q.allow,1)+" t</td></tr>"
   +"<tr><td>预计时间/成本</td><td>"+nf(q.th,0)+" h / "+nf(q.costOut,0)+" 元</td></tr></table>"
   +"<table><tr><th>工序/工具</th><th>趟次</th><th>说明</th></tr>";
  q.comb.forEach(function(x){inner+="<tr><td>"+x[0]+"</td><td>"+x[1]+"</td><td>"+x[2]+"</td></tr>"});
  inner+="</table><p>生成 "+stamp()+"。正式以专项打捞设计与工具合格证为准。</p>";
  dl("打捞方案卡_"+stamp().slice(0,10)+".xls",xlsWrap("打捞方案卡",inner),"application/vnd.ms-excel");
  flash("fwf","已导出")}


/* ================= v12-20261209 ③NPT 责任划分与标准报表 ================= */
var NPT_OWNER_DEF={"组织与管理":"甲方","钻完井作业":"待定","设备与机械":"乙方","天气与自然灾害":"甲方","技术服务与事故":"待定"};
var NPT_KW=[["乙方",/设备|机械|故障|钻具|钻头|工具|停电|停泵|刺漏|失效|坏|漏泵/],["甲方",/等待|等料|等令|命令|调度|组织|管理|天气|暴雨|大风|停电计划|政策|封路|协调|等测井|等固井|等安装/],["地层",/溢流|井漏|漏失|坍塌|卡钻|复杂|井壁/] ];
function npt2Owner(cat,txt){
  var t=(cat||"")+" "+(txt||"");
  for(var i=0;i<NPT_KW.length;i++){var re=NPT_KW[i][1];if(re.test(t))return NPT_KW[i][0]}
  return NPT_OWNER_DEF[cat]||"待定";
}
function npt2Rows(){var w=W();if(!w.npt2)w.npt2={};return w.npt2}
function renderNPT2(){
  var t=document.getElementById("npt2tbl"); if(!t)return;
  var trs=triRows(), own=npt2Rows();
  var h="<tr><th>类别</th><th>分钟</th><th>责任方</th><th>依据备注</th></tr>", known=0;
  trs.forEach(function(x,i){
    var mins=x.min||0; if(!(mins>0))return;
    known++;
    var o=own[i]||{}; var ow=o.owner||npt2Owner(x.cat,"");
    h+="<tr><td>"+esc(x.cat||"其他")+"</td><td>"+nf(mins,0)+"</td>"
     +"<td class='inpc'><select data-npt2='"+i+"' data-f='owner'><option"+(ow==="甲方"?" selected":"")+">甲方</option><option"+(ow==="乙方"?" selected":"")+">乙方</option><option"+(ow==="地层"?" selected":"")+">地层风险</option><option"+(ow==="待定"?" selected":"")+">待定</option></select></td>"
     +"<td class='inpc'><input data-npt2='"+i+"' data-f='note' value=\""+esc(o.note||"")+"\" placeholder='合同条款/事实依据'></td></tr>";
  });
  if(!known)h+="<tr><td colspan='4' class='mut'>时效页暂无中断记录（分钟>0 的条目才列入）</td></tr>";
  setH("npt2sum","时效页中断共 "+trs.length+" 条，其中分钟>0 的 "+known+" 条待判责");
  t.innerHTML=h;
}
function npt2Auto(){
  var own=npt2Rows(), trs=triRows(), n=0;
  trs.forEach(function(x,i){ if((x.min||0)>0){ own[i]={owner:npt2Owner(x.cat,""),note:(own[i]&&own[i].note)||"按类别关键词自动判定，可改"}; n++ }});
  save(); renderNPT2(); flash("npt2f","已按关键词预判 "+n+" 条，请逐条确认")
}
var lastNpt2=null;
function npt2Calc(){
  var trs=triRows(), own=npt2Rows();
  var tot=0, byO={"甲方":0,"乙方":0,"地层风险":0,"待定":0}, byCat={};
  trs.forEach(function(x,i){ var m=x.min||0; if(!(m>0))return; tot+=m;
    var o=(own[i]&&own[i].owner)||npt2Owner(x.cat,""); if(o==="地层")o="地层风险";
    byO[o]=(byO[o]||0)+m; byCat[x.cat||"其他"]=(byCat[x.cat||"其他"]||0)+m });
  if(!(tot>0)){flash("npt2f","无分钟>0 的中断条目");lastNpt2=null;return null}
  var rate=gv("fwCost")||120000;
  var ded=byO["乙方"]/1440*rate;
  var util=100-byO["乙方"]/tot*100;
  var cats=Object.keys(byCat).map(function(k){return k+" "+nf(byCat[k],0)+"min"}).join("，");
  setH("npt2out",
    "<div class='rbox'>NPT 合计 <b>"+nf(tot,0)+"</b> min（"+nf(tot/60,1)+" h）</div>"
   +"<div class='rbox'>甲方 <b>"+nf(byO["甲方"],0)+"</b> ｜ 乙方 <b>"+nf(byO["乙方"],0)+"</b> ｜ 地层 <b>"+nf(byO["地层风险"],0)+"</b> ｜ 待定 <b>"+nf(byO["待定"],0)+"</b> min</div>"
   +"<div class='rbox'>日费扣减建议 <b>"+nf(ded,0)+"</b> 元（乙方 "+nf(byO["乙方"]/1440,2)+" d×日费 "+nf(rate,0)+"）</div>"
   +"<div class='rbox'>归类："+esc(cats)+"</div>");
  lastNpt2={tot:tot,byO:byO,byCat:byCat,ded:ded,rate:rate};
  return lastNpt2;
}
function npt2Save(){var q=lastNpt2||npt2Calc(); if(!q){flash("npt2f","先汇总");return}
  ledger("NPT责任","合计"+nf(q.tot,0)+"min 甲方"+nf(q.byO["甲方"],0)+"/乙方"+nf(q.byO["乙方"],0)+"/地层"+nf(q.byO["地层风险"],0)+"min，扣减建议"+nf(q.ded,0)+"元");
  flash("npt2f","已记台账")}
function npt2Xls(){var q=lastNpt2||npt2Calc(); if(!q){flash("npt2f","先汇总");return}
  var trs=triRows(), own=npt2Rows();
  var inner="<h3>"+esc(W().name)+" NPT 责任划分报表</h3><table><tr><th>类别</th><th>分钟</th><th>责任方</th><th>依据备注</th></tr>";
  trs.forEach(function(x,i){var m=x.min||0;if(!(m>0))return;var o=(own[i]&&own[i].owner)||npt2Owner(x.cat,"");
    inner+="<tr><td>"+esc(x.cat||"其他")+"</td><td>"+nf(m,0)+"</td><td>"+esc(o)+"</td><td>"+esc((own[i]&&own[i].note)||"")+"</td></tr>"});
  inner+="</table><table><tr><th>责任方</th><th>分钟</th></tr>";
  ["甲方","乙方","地层风险","待定"].forEach(function(k){inner+="<tr><td>"+k+"</td><td>"+nf(q.byO[k]||0,0)+"</td></tr>"});
  inner+="</table><p>日费扣减建议 "+nf(q.ded,0)+" 元（按日费 "+nf(q.rate,0)+" 元/d 计）。生成 "+stamp()+"。最终以合同条款与双方签认记录为准。</p>";
  dl("NPT责任报表_"+stamp().slice(0,10)+".xls",xlsWrap("NPT 责任报表",inner),"application/vnd.ms-excel");
  flash("npt2f","已导出")}


/* ================= v12-20261209 ④钻头台账 ================= */
function blRows(){var w=W();if(!w.bl)w.bl=[];return w.bl}
function renderBL(){
  var t=document.getElementById("btltbl"); if(!t)return;
  var r=blRows();
  var h="<tr><th>型号</th><th>类型</th><th>下深m</th><th>起深m</th><th>进尺m</th><th>时长h</th><th>单价元</th><th>起下趟</th><th>IADC</th><th></th></tr>";
  r.forEach(function(x,i){
    h+="<tr>"
     +"<td class='inpc'><input class='inp sm' data-bl='"+i+"' data-f='name' value=\""+esc(x.name)+"\"></td>"
     +"<td class='inpc'><select class='inp sm' data-bl='"+i+"' data-f='type'><option"+(x.type==="PDC"?" selected":"")+">PDC</option><option"+(x.type==="牙轮"?" selected":"")+">牙轮</option><option"+(x.type==="混合"?" selected":"")+">混合</option><option"+(x.type==="取心"?" selected":"")+">取心</option></select></td>"
     +"<td class='inpc'><input class='inp sm' style='width:64px' data-bl='"+i+"' data-f='top' type='number' value='"+(x.top||"")+"'></td>"
     +"<td class='inpc'><input class='inp sm' style='width:64px' data-bl='"+i+"' data-f='bot' type='number' value='"+(x.bot||"")+"'></td>"
     +"<td class='inpc'><input class='inp sm' style='width:64px' data-bl='"+i+"' data-f='m' type='number' value='"+(x.m||"")+"'></td>"
     +"<td class='inpc'><input class='inp sm' style='width:56px' data-bl='"+i+"' data-f='h' type='number' value='"+(x.h||"")+"'></td>"
     +"<td class='inpc'><input class='inp sm' style='width:70px' data-bl='"+i+"' data-f='price' type='number' value='"+(x.price||"")+"'></td>"
     +"<td class='inpc'><input class='inp sm' style='width:44px' data-bl='"+i+"' data-f='runs' type='number' value='"+(x.runs||1)+"'></td>"
     +"<td class='inpc'><input class='inp sm' style='width:80px' data-bl='"+i+"' data-f='iadc' value=\""+esc(x.iadc||"")+"\"></td>"
     +"<td><button class='btn red sm' data-act='bldel' data-i='"+i+"'>删</button></td></tr>";
  });
  if(!r.length)h+="<tr><td colspan='10' class='mut'>点＋加一只，或用\"按当前磨损分级卡快速入账\"</td></tr>";
  t.innerHTML=h;
}
function blFromRD(x){
  // 从 d 指数表(W().rd: dep=起点,seg=止点,rop=米钻时min/m)汇总 [top,bot] 区间
  var top=x.top||0, bot=x.bot||0; if(!(bot>top))return null;
  var len=0, mins=0;
  (W().rd||[]).forEach(function(r){
    var lo=r.dep||0, hi=r.seg||0; if(!(hi>lo))return;
    var a=Math.max(lo,top), b=Math.min(hi,bot);
    if(b>a && r.rop>0){len+=b-a; mins+=(b-a)*r.rop}
  });
  if(len<=0)return null;
  return {m:len, h:mins/60};
}
function blCalc(){
  var r=blRows(); if(!r.length){setH("blout","<div class='rbox mut'>暂无钻头记录</div>");return null}
  var TRIP=gv("fwCost")||120000, tripCost=TRIP/24*8; // 趟费粗估=日费/3（一趟约 8h）
  var totM=0, totC=0, nAuto=0, worst=null;
  var h="<tr><th>型号</th><th>进尺 m</th><th>时长 h</th><th>机速 m/h</th><th>成本 元/米</th><th>来源</th></tr>";
  var ih=document.getElementById("btltbl"); // refresh auto values display not needed
  r.forEach(function(x){
    var auto=blFromRD(x); var m=auto?auto.m:(x.m||0), hh=auto?auto.h:(x.h||0);
    if(auto)nAuto++;
    var cost=((x.price||0)+(x.runs||1)*tripCost);
    var cpm=m>0?cost/m:NaN;
    totM+=m; totC+=cost;
    if(m>0&&(!worst||cpm<worst.cpm))worst={name:x.name||"未命名",cpm:cpm};
    h+="<tr><td>"+esc(x.name||"未命名")+"</td><td>"+nf(m,0)+"</td><td>"+nf(hh,1)+"</td><td>"+(hh>0?nf(m/hh,1):"—")+"</td><td>"+(isFinite(cpm)?nf(cpm,0):"—")+"</td><td>"+(auto?"rd自动":"手工")+"</td></tr>";
  });
  setH("blout",
    "<div class='rbox'>共 <b>"+r.length+"</b> 只 ｜ 进尺合计 <b>"+nf(totM,0)+"</b> m（rd 表自动匹配 "+nAuto+" 只）</div>"
   +"<div class='rbox'>钻头总成本（含趟费 "+nf(tripCost,0)+" 元/趟）<b>"+nf(totC,0)+"</b> 元</div>"
   +"<div class='rbox'>综合成本 <b>"+nf(totM>0?totC/totM:NaN,0)+"</b> 元/米</div>"
   +"<div class='rbox'>最优性价比：<b>"+(worst?esc(worst.name)+" "+nf(worst.cpm,0)+" 元/m":"—")+"</b></div>");
  window._blSum={h:h,n:r.length,totM:totM,totC:totC};
  // 把明细表塞到汇总下方（复用 blout 之后的段落）
  var box=document.getElementById("blout");
  var det=document.getElementById("bldet"); if(!det){det=document.createElement("div");det.id="bldet";det.className="scroll";det.style.marginTop="8px";box.parentNode.appendChild(det)}
  det.innerHTML="<table>"+h+"</table>";
  return window._blSum;
}
function blSave(){var q=window._blSum||blCalc(); if(!q){flash("blf","先汇总");return}
  ledger("钻头台账",q.n+" 只，进尺合计 "+nf(q.totM,0)+" m，综合 "+nf(q.totM>0?q.totC/q.totM:0,0)+" 元/米");
  flash("blf","已记台账")}
function blXls(){var r=blRows(); if(!r.length){flash("blf","暂无记录");return}
  var tripCost=(gv("fwCost")||120000)/24*8;
  var inner="<h3>"+esc(W().name)+" 钻头台账</h3><table><tr><th>型号</th><th>类型</th><th>下深</th><th>起深</th><th>进尺m</th><th>时长h</th><th>机速m/h</th><th>单价元</th><th>趟数</th><th>成本元/米</th><th>IADC</th></tr>";
  r.forEach(function(x){var auto=blFromRD(x);var m=auto?auto.m:(x.m||0),hh=auto?auto.h:(x.h||0);
    var cost=(x.price||0)+(x.runs||1)*tripCost, cpm=m>0?cost/m:NaN;
    inner+="<tr><td>"+esc(x.name||"")+"</td><td>"+esc(x.type||"")+"</td><td>"+nf(x.top||0,0)+"</td><td>"+nf(x.bot||0,0)+"</td><td>"+nf(m,0)+"</td><td>"+nf(hh,1)+"</td><td>"+(hh>0?nf(m/hh,1):"—")+"</td><td>"+nf(x.price||0,0)+"</td><td>"+(x.runs||1)+"</td><td>"+(isFinite(cpm)?nf(cpm,0):"—")+"</td><td>"+esc(x.iadc||"")+"</td></tr>"});
  inner+="</table><p>趟费按 "+nf(tripCost,0)+" 元/趟粗估；进尺/时长优先取 d 指数表自动匹配。生成 "+stamp()+"。结算以合同价与签认单为准。</p>";
  dl("钻头台账_"+stamp().slice(0,10)+".xls",xlsWrap("钻头台账",inner),"application/vnd.ms-excel");
  flash("blf","已导出")}

/* ================= v16-20261209 三新卡 ================= */
var XI_K=[["shale",10000,"KCl 8~10% + AMPAN 3~4 kg/m³ + 随钻封堵 1~2%","强抑制+强封堵双管齐下；配合密度平衡页压力窗口上限"],
["mix",8000,"KCl 6~8% + AMPAN 3 kg/m³ + 封堵 1~2%","中抑制；滤失量控制在 ≤4.5 mL"],
["sand",6000,"AMPAN 2~3 kg/m³ 包被为主，KCl 4~6% 辅助","硬脆地层以防应力破碎为主，密度按页『应力破碎承压』卡控制"],
["salt",11000,"饱和盐水或有机盐体系（禁用纯 KCl）","盐层溶蚀→大井眼→键槽，需上密度并留盐蠕变余量"],
["coal",5000,"KCl 4~6% + 沥青类封堵 2~3%（低密度强封堵）","煤层防崩落：滤失 ≤3 mL，密度取压力窗口下限附近"]];
/* ============ v17 ============ */
function rpCalc(){
  var box=document.getElementById("rpMse"); if(!box)return null;
  var W_=gv("rpWob"),rop=gv("rpRop"),rpm=gv("rpRpm"),T=gv("rpTq"),P=gv("rpP"),Q=gv("rpQ"),Db=gv("rpBit");
  if(!(W_>0&&rop>0&&rpm>0&&T>0&&P>0&&Q>0&&Db>0)){setT("rpMse","—");setH("rpAdv","<span class='mut'>请填全参数</span>");window._rpLast=null;return null}
  var A=0.785*Db*Db; /* mm² */
  /* 口径：t1=WOB/钻头面积（Teale 比能钻压项）；t2/t3 为"地面输入能量摊到单位破岩体积"的
     扭矩项/水力项（归一化能量指标，含全程管柱摩阻与管汇压耗，量级远大于 t1 属正常口径差，
     用于横向趋势对比，不作岩石真比能绝对值使用） */
  var t1=W_*1000/A; /* MPa */
  var ropm=60/rop; /* m/h，由 min/m 换算 */
  var Am=A/1e6; /* m² */
  var dv=Am*ropm/3600; /* m³/s 排岩体积率 */
  var t2=(2*Math.PI*T*1000*rpm/60)/dv/1e6; /* 扭矩项 MPa（等效） */
  var Ph=P*1e6*Q/1000; /* W，P 为立压时含全套管柱压耗 */
  var t3=Ph/dv/1e6;
  /* 口径提示：泵压明显大于典型钻头压降(≈0.6~1.5MPa)时，P 为立压，水力项含全程管柱压耗 */
  var mse=t1+t2+t3; /* MPa */
  var effPct=(t1/mse)*100;
  var sh3=(t3/mse)*100;
  var sh2=(t2/mse)*100;
  setT("rpMse",nf(mse,1));
  setT("rpUcs","水力项 "+nf(sh3,0)+"% / 扭矩项 "+nf(sh2,0)+"%");
  setT("rpEff",nf(effPct,3)+"%（钻压项占比，正常即此量级）");
  var adv;
  if(sh3>80) adv="<span class='mut'>水力项占 "+nf(sh3,0)+"%：立压口径下数值含管柱压耗属正常。诊断看变化率——同参数段 MSE 渐升=钻头钝损；提转速/降钻压后 MSE 反降=泥包坐实。d 指数降而 MSE 升→假快（崩齿/泥包风险）</span>";
  else if(sh2>=30) adv="<span class='warn'>扭矩项占比 "+nf(sh2,0)+"% 异常偏高（本井常态约 15~25%）：井底摩阻/屈曲嫌疑，减钻压提转速，比对摩阻基线</span>";
  else adv="<span class='ok'>能量分配形态正常（水力项 "+nf(sh3,0)+"% / 扭矩项 "+nf(sh2,0)+"%）：与同层位历史 MSE 对比看趋势，勿用绝对值判岩强</span>";
  setH("rpAdv",adv);
  window._rpLast={mse:mse,eff:effPct,sh2:sh2,sh3:sh3};
  return window._rpLast;
}
function rpSave(){var q=window._rpLast;if(!q){flash("rpflash","先计算");return}
  ledger("MSE诊断","归一化 MSE "+nf(q.mse,0)+" MPa 等效（水力 "+nf(q.sh3,0)+"% / 扭矩 "+nf(q.sh2,0)+"%）");flash("rpflash","已记台账")}

function prCalc(){
  var box=document.getElementById("prTub"); if(!box)return null;
  var L=gv("prL"),Do=gv("prDo"),Di=gv("prDi"),Dh=gv("prDh"),shoe=gv("prShoe")||L,Dc=gv("prDc"),
      Q=gv("prQ"),PV=gv("prPv"),YP=gv("prYp"),rho=gv("prRho"),Pb=gv("prPb")||0;
  if(!(L>0&&Do>0&&Di>0&&Dh>0&&Q>0&&PV>0)){setT("prTub","—");setH("prProf","<span class='mut'>检查输入</span>");window._prLast=null;return null}
  /* SI 宾汉简化：黏性 Hagen-Poiseuille + 结构项 4YP/D 紊流折半 */
  var At=Math.PI/4*Di*Di/1e6; var V=Q/1000/At; /* m/s */
  var Re2=rho*V*(Di/1000)*1000/(PV*0.001); /* ρVD/μ（PV cP→Pa·s） */
  var gVisc=48*(PV*0.001)*V/Math.pow(Di/1000,2); /* Pa/m */
  var gYp=4*YP/(Di/1000)*0.5; /* Pa/m */
  if(Re2>=2100){gVisc=gVisc*0.55;gYp=gYp*0.8} /* 紊流经验折减 */
  var gTub=gVisc+gYp; /* Pa/m */
  function annG(dOut,dIn){var deq=(dOut-dIn)/1000;
    var Va=Q/1000/(Math.PI/4*(Math.pow(dOut/1000,2)-Math.pow(dIn/1000,2)));
    var gv2=48*(PV*0.001)*Va/(deq*deq)*0.75, gy2=4*YP/deq*0.5*0.75; return {g:gv2+gy2,v:Va};}
  var aC=annG(Dc>Do?Dc:Dh,Do), aO=annG(Dh,Do);
  var Lc=Math.min(shoe,L), Lo=Math.max(L-shoe,0);
  var pTub=gTub*L/1e6; /* MPa */
  var pAnn=(aC.g*Lc+aO.g*Lo)/1e6;
  if(!Pb) Pb=Math.max(1.5,0.10*(pTub+pAnn)); /* 缺省 10% 粗估，下限 1.5 */
  var surf=pTub+pAnn+Pb;
  var ecd=rho+pAnn*1e6/(9.81*(L>0?L:1))/1000; /* 环空压耗当量密度增值 */
  var Re_a=rho*aO.v*((Dh-Do)/1000)*1000/(PV*0.001);
  setT("prTub",nf(pTub,2));
  setT("prAnn",nf(pAnn,2));
  setT("prEcd",nf(ecd-rho,3));
  setT("prSurf",nf(surf,2));
  setH("prProf","0m <b>0</b> → 鞋 "+nf(Lc,0)+"m <b>"+nf(pTub*(Lc/L)+ (aC.g*Lc)/1e6,1)+"</b> → 井底 "+nf(L)+"m 管内外合计 <b>"+nf(pTub+pAnn,2)+" MPa</b>；环空返速 "+nf(aO.v,2)+" m/s，环空 Re≈"+nf(Re_a,0)+(Re_a>3000?"（紊流）":"（层流/塞流，注意岩屑床）"));
  window._prLast={L:L,pTub:pTub,pAnn:pAnn,surf:surf,Pb:Pb,ecd:ecd,prof:[[0,0],[Lc,pTub*Lc/L+aC.g*Lc/1e6],[L,pTub+pAnn]]};
  return window._prLast;
}
function prSave(){var q=window._prLast;if(!q){flash("prflash","先计算");return}
  ledger("压耗剖面","L "+nf(q.L,0)+"m：管内 "+nf(q.pTub,2)+" + 环空 "+nf(q.pAnn,2)+" + 钻头 "+nf(q.Pb,2)+" = 立压 "+nf(q.surf,2)+" MPa");flash("prflash","已记台账")}
function prXls(){var q=window._prLast;if(!q){flash("prflash","先计算，再导出");return}
  var rows=[["深度 m","累计压耗（管内+环空分配）MPa"]];
  q.prof.forEach(function(p){rows.push([p[0],nf(p[1],2)])});
  rows.push(["钻头压降",nf(q.Pb,2)],["预计立压",nf(q.surf,2)],["环空 ECD 当量密度",nf(q.ecd,3)]);
  rows.push(["口径","Fann 简化分配法，±15%；正式以水力学软件为准"]);
  xlsWrap("循环压耗剖面",rows);}

function plWear(){
  var box=document.getElementById("plSl"); if(!box)return null;
  var meas=gv("plMeas"),spm=gv("plSpm2"),lin=gv("plLin2");
  if(!(meas>0&&spm>0&&lin>0)){setT("plSl","—");setH("plWAdv","<span class='mut'>检查输入</span>");window._plwLast=null;return null}
  var theo=0.785*lin*lin*254*spm/1e9; /* 单泵理论：0.785·d²(mm²)×S(254mm)×spm ÷10⁹ → m³/min（η 不乘，SL 另算） */
  var sl=meas/theo*100;
  setT("plTheo",nf(theo,2));
  setT("plSl",nf(sl,1));
  var adv;
  if(sl>=95) adv="<span class='ok'>良好，按标定排量使用</span>";
  else if(sl>=90) adv="<span class='warn'>关注：阀箱弹簧疲劳或 liner 轻磨，加密标定</span>";
  else if(sl>=80) adv="<span class='warn'>建议检修阀/阀座；压井泵冲表按修正排量重制！</span>";
  else adv="<span class='warn'>停用检修（SL＜80%）</span>";
  setH("plWAdv",adv);
  window._plwLast={sl:sl,theo:theo,meas:meas};
  return window._plwLast;
}
function plWearSave(){var q=window._plwLast;if(!q){flash("plwflash","先诊断");return}
  ledger("泵况标定","实测 "+nf(q.meas,2)+" /理论 "+nf(q.theo,2)+" m³/min，SL="+nf(q.sl,1)+"%");flash("plwflash","已记台账")}

function tqCalc(){
  var box=document.getElementById("tqPred"); if(!box)return null;
  var L=gv("tqL"),Wk=gv("tqW"),Tm=gv("tqMeas"),rpm=gv("tqRpm"),Wob=gv("tqWob")||0,Db=gv("tqBit"),mu=gv("tqMu"),drag=gv("tqDrag")||0,Dh=gv("tqDh")||Db;
  if(!(L>0&&Wk>0&&Tm>0&&rpm>0&&Db>0&&mu>0)){setT("tqPred","—");setH("tqAdv","<span class='mut'>检查输入</span>");window._tqLast=null;return null}
  var Wtot=Wk*L*9.81/1000; /* kN 空井重合计（μt 口径按含浮力减轻的经验系数） */
  var tCol=mu*Wtot*Dh/2000; /* kN·m 柱身摩阻扭矩：μ·W·R_contact */
  var tBit=mu*Wob*Db/2000;   /* 井底钻压项 */
  var pred=tCol+tBit;
  var ratio=Tm/pred;
  var hp=2*Math.PI*Tm*1000*rpm/60/1000; /* kW */
  setT("tqPred",nf(pred,1));
  setT("tqRatio",nf(ratio,2));
  setT("tqHp",nf(hp,0));
  var adv;
  if(ratio>1.5) adv="<span class='warn'>扭矩远超预期：岩屑床/泥包嫌疑（若泵压同升更坐实），提排量清岩屑</span>";
  else if(ratio>1.3&&(drag>25||drag/pred>0)) adv="<span class='warn'>扭矩偏高且带上提摩阻：缩径/粘附前兆，循环划眼+润滑剂，比对摩阻基线</span>";
  else if(ratio>1.3) adv="<span class='warn'>扭矩偏高：查泥饼质量与岩屑上返</span>";
  else if(ratio<0.8) adv="<span class='warn'>扭矩偏低且若进尺掉：打滑/断齿或钻具刺漏，结合水力页刺漏诊断</span>";
  else adv="<span class='ok'>扭矩在预期带内（0.8~1.3）</span>";
  setH("tqAdv",adv);
  window._tqLast={pred:pred,ratio:ratio,hp:hp,drag:drag};
  return window._tqLast;
}
function tqSave(){var q=window._tqLast;if(!q){flash("tqflash","先速查");return}
  ledger("扭矩速查","实测/预期="+nf(q.ratio,2)+"，预期 "+nf(q.pred,1)+" kN·m，扭矩功率 "+nf(q.hp,0)+" kW");flash("tqflash","已记台账")}

function fpStore(){var w=W();if(!w.fp)w.fp={sum:0,rows:[]};return w.fp}
function fpCalc(){
  var F=+gv("fpGrade")||2,Sa=gv("fpSa"),Sm=gv("fpSm"),kl=+gv("fpLoc")||1,rev=gv("fpRev");
  if(!(Sa>0)||!(rev>0)){setH("fpAdv","<span class='warn'>填应力幅与循环数</span>");return null}
  if(!(Sm>=0))Sm=0;
  var su=930; // 名义抗拉强度口径（S135 级筛查用；低钢级管柱请按 σu 折算后仍用 F 级别修正）
  var Sd=Sa;
  var sed=Sd*(1+Sm/su); // Goodman 平均应力修正（保守线性口径）：Sed=Sd(1+Sm/σu)
  var Fk=(F===1?0.85:(F===3?1.2:1))*kl;
  var Sa1=sed/Fk; if(Sa1<145)Sa1=145;
  var b=Math.log(1e6/1e4)/Math.log(450/250), C=1e4/Math.pow(450,b); // N=C·Sa^b 过 (450,1e4)/(250,1e6)
  var N1=C*Math.pow(Sa1,b);
  var D=rev/N1, st=fpStore(), tot=st.sum+D;
  setH("fpSed",nf(sed,0)); setH("fpN1",N1>=1e7?"∞":nf(N1,0));
  setH("fpD",nf(D*100,2)+"%"); setH("fpSum",nf(tot*100,1)+"%"+(st.sum>0?"（往趟 "+nf(st.sum*100,1)+"%）":""));
  var adv;
  if(tot>=1)adv="<span class='warn'>累积损伤达限，建议停使用该批管柱并送检</span>";
  else if(tot>=0.7)adv="<span class='warn'>ΣD≥0.7，安排抽检验伤（重点接头过渡区）</span>";
  else if(sed>450)adv="<span class='ok'>ΣD 尚低，但折减后幅值偏高，加密监测</span>";
  else adv="<span class='ok'>疲劳余量正常</span>";
  setH("fpAdv",adv);
  window._fpLast={sed:sed,N1:N1,D:D,tot:tot,sa:Sa,sm:Sm,rev:rev};
  return window._fpLast;
}
function fpSave(){var q=fpCalc();if(!q){flash("fpflash","先筛查");return}
  var st=fpStore(); st.sum=q.tot; st.rows.push({t:Date.now(),D:q.D,rev:q.rev,sa:q.sa});
  if(st.rows.length>200)st.rows=st.rows.slice(-200);
  save(); ledger("钻柱疲劳","ΣD="+nf(q.tot*100,1)+"%，本趟 "+nf(q.D*100,2)+"%（Sa="+q.sa+"，Sm="+q.sm+"）");flash("fpflash","已累计并记台账")}
function fpReset(){var st=fpStore();st.sum=0;st.rows=[];save();fpCalc();flash("fpflash","累计已清零")}

function sdCalc(){
  var q=window._spdLast;
  if(!q||!(q.N>0)||!(q.minu>0)||!(q.va>0)){setH("sdLast","<span class='warn'>未校核——先到「配钻具→起下钻速度校核」切到「下钻干下」点一次计算</span>");setH("sdTbl","—");setH("sdAdv","—");setT("sdMax","—");return}
  var mud=gv("sdMud")||1.3;
  var eq=mud*q.va*q.va/2/9.81/1000; // 与 spd 卡同口径：ρv²/2 → g/cm³
  var perCol=q.minu/q.N; // min/柱
  var tgt=gv("sdTarget"); if(!(tgt>0))tgt=0.05;
  setH("sdLast","当前 "+nf(q.va,2)+" m/s 上返（"+nf(q.N,0)+"柱/"+nf(q.minu,0)+"min，"+nf(perCol,1)+" min/柱）→ Δρ≈"+nf(eq,4)+" g/cm³");
  var tr=[0.5,1,2,3,5].map(function(v){
    var e=eq*v*v/(q.va*q.va);
    return "<tr><td>"+v+" m/s</td><td>"+nf(e,4)+"</td><td>"+nf(perCol*q.va/v,1)+"</td></tr>"}).join("");
  setH("sdTbl","<table class='tbl' style='margin-top:6px'><tr><th>上返速度 m/s</th><th>Δρ g/cm³</th><th>需每柱 min</th></tr>"+tr+"</table>");
  var tmax=perCol*Math.sqrt(Math.max(tgt,1e-6)/eq); // 同排替体积：t∝1/v，Δρ∝v² → t 与 √Δρ 成正比
  setT("sdMax",nf(tmax,1));
  var adv;
  if(tgt>=eq)adv="<span class='ok'>目标 Δρ "+nf(tgt,2)+" 不低于当前 "+nf(eq,4)+"，每柱 ≥"+nf(tmax,1)+" min 即可（现 "+nf(perCol,1)+"）</span>";
  else if(tmax>perCol*2)adv="<span class='warn'>目标 Δρ "+nf(tgt,2)+" 需每柱 ≥"+nf(tmax,1)+" min（现 "+nf(perCol,1)+"），显著降速、分段接力开泵</span>";
  else adv="<span class='ok'>目标 Δρ "+nf(tgt,2)+" 需每柱 ≥"+nf(tmax,1)+" min（现 "+nf(perCol,1)+"），小幅放缓即可</span>";
  setH("sdAdv",adv);
}
function sdReset(){sv("sdTarget","0.05");sdCalc();;setH("sdTbl","—");setH("sdAdv","—");flash("sdflash","已清空")}

function phCalc(){
  var L=gv("phL"),tvd=gv("phTvd"),rho=gv("phRho"),pf=gv("phPf"),fg=gv("ph_fg");
  var pb=gv("phBalance");
  if(!(tvd>0)||!(rho>0)||!(pf>0)){setH("phAdv","<span class='warn'>填 TVD/密度/地层压力</span>");return null}
  var hydro=0.0098*rho*tvd, nat=pf-hydro;
  var bal=(pb> -1 && !isNaN(pb))?pb:nat;
  var cap1=(fg>0)?Math.max((fg-rho)*0.0098*tvd,0):25;
  var cap=Math.min(cap1,25);
  setH("phNat",nf(nat,1)); setH("phBal",nf(bal,1)); setH("phCap",nf(cap,1)+(cap===cap1?"（漏失限控制）":"（套管内压限控制）"));
  var adv;
  if(nat>0.5)adv="<span class='warn'>欠平衡 "+nf(nat,1)+" MPa：灌满后平衡管持续返浆，提前接管回罐，禁止敞口灌浆</span>";
  else if(nat<-2)adv="<span class='ok'>浆柱过平衡 "+nf(-nat,1)+" MPa：灌满不冒浆属正常；若液面持续下降查漏</span>";
  else adv="<span class='ok'>基本平衡（±2 MPa 内），按常规灌满关井观察</span>";
  setH("phAdv",adv);
  window._phLast={nat:nat,bal:bal,cap:cap,tvd:tvd,rho:rho};
  return window._phLast;
}
function phSave(){var q=window._phLast;if(!q){flash("phflash","先计算");return}
  ledger("平衡管窗口","自然井口压 "+nf(q.nat,1)+" MPa，憋压上限 "+nf(q.cap,1)+" MPa");flash("phflash","已记台账")}

function nmCalc(){
  var ba=gv("nmBa"),sr=gv("nmSr"),so=gv("nmSo4"),ra=gv("nmRa");
  if(!(ba>0)){setH("nmAdv","<span class='warn'>填 Ba²⁺</span>");return null}
  var ratio=sr>0?ba/sr:999;
  setH("nmRatio",sr>0?nf(ratio,1):"—（无 Sr 数据，按 Ba 绝对值判）");
  var scale,norm;
  if(ba>300&&so>50)scale="<span class='warn'>BaSO₄ 主导（地层水 Ba 高 + 硫酸盐注入水，不配伍必结垢）</span>";
  else if(ba>100&&so>50)scale="混合型（Ba/Sr 与硫酸根中等，投阻垢剂预防）";
  else scale="碳酸盐/锶垢为主倾向，常规酸洗有效";
  if(!isNaN(ra)&&ra>=1)norm="<span class='warn'>Ra-226="+nf(ra,1)+" Bq/L ≥1：放射性垢关注级，清垢按 NORM 规程</span>";
  else if(!isNaN(ra))norm="<span class='ok'>Ra-226<1 Bq/L，常规处置</span>";
  else norm="未填 Ra——建议有垢样时做γ核素分析";
  setH("nmScale",scale); setH("nmNorm",norm);
  var adv=(ratio>30||ba>300)&&so>50?"<span class='warn'>优先改注入水/除硫酸根 + 连续投 BaSO₄ 专用阻垢剂；修井起出管杆先剂量率普查再处置</span>"
    :"<span class='ok'>按常规防垢管理，垢样成分分析后再定洗井工艺</span>";
  setH("nmAdv",adv);
  window._nmLast={ratio:ratio,ba:ba,so:so,ra:ra};
  return window._nmLast;
}
function nmSave(){var q=window._nmLast;if(!q){flash("nmflash","先判读");return}
  ledger("NORM判读","Ba/Sr="+nf(q.ratio,1)+"，Ba "+q.ba+" mg/L，SO₄ "+q.so+" mg/L");flash("nmflash","已记台账")}


function xiCalc(){
  var box=document.getElementById("xiPlan"); if(!box)return null;
  var lith=gv0("xiLith"),sw=gv("xiSw"),K=gv("xiK"),rho=gv("xiRho"),FL=gv("xiFL"),V=gv("xiV");
  if(!(rho>0&&V>0)){setT("xiPlan","—");return null}
  if(isNaN(sw)){sw=lith==="shale"?9:(lith==="mix"?5.5:(lith==="coal"?3:1.5))}
  var def=null;XI_K.forEach(function(x){if(x[0]===lith)def=x});
  var plan=def?def[2]:"—";
  var kTarget=def?def[1]:8000;
  if(lith==="shale"){if(sw>8)kTarget=10000;else if(sw>=4)kTarget=8000;else kTarget=6000}
  var dK=Math.max(0,kTarget-(isFinite(K)?K:0));
  /* KCl 含 K 52.4%：K⁺ mg/L=g/m³；KCl 加量 kg/m³=ΔK/0.524/1000×1000；吨 t=V×ΔK/0.524/1000 */
  var t=V*(dK/0.524)/1000;
  var poly = sw>8?"复配沥青 2~3% + LT-300 类 2~3%":(sw>=4?"封堵随钻材料 1~2%":"常规包被即可");
  var osmsg;
  if(lith==="salt") osmsg="盐膏层：密度上限按承压卡，下限≥压力当量+0.10；活度平衡优先于抑制盐浓度";
  else if(lith==="coal") osmsg="煤层：低滤失是第一要务，FL 实测 "+nf(FL,1)+" mL"+(FL>3?"——超标，加沥青类封堵":"——达标");
  else if(FL>4.5&&sw>=4) osmsg="滤失 "+nf(FL,1)+" mL 偏大于水敏地层要求（≤4.5），先降滤失再谈抑制";
  else osmsg="密度 "+nf(rho,2)+" 请对照『灌浆亏深/承压』卡窗口；侵入深度控制靠滤失+屏蔽暂堵";
  setT("xiPlan",plan);
  setH("xiKcl","目标 "+kTarget+" mg/L"+(dK>0?"，需补 KCl ≈<b>"+nf(t,1)+"</b> t":"，当前已达标"));
  setH("xiPoly",poly+"（膨胀率按 "+nf(sw,1)+"% 判级）");
  setH("xiOs",osmsg);
  var lvl=sw>8?"<span class='warn'>强水敏</span>":(sw>=4?"<span style='color:#b8860b'>中水敏</span>":"<span style='color:#2e7d32'>弱水敏</span>");
  setH("xiOut","<p class='mut'>岩性判级："+lvl+"｜方案将随『抑制防塌配方』卡（同页）一并折算加料。抑制剂体系改动须先做室内评价（膨胀/回收率/流变），正式以院内配方批复为准。</p>");
  window._xiLast={lith:lith,sw:sw,plan:plan,dK:dK,t:t};
  return window._xiLast;
}
function xiSave(){var q=xiCalc();if(!q)return;
  ledger("抑制剂选型","岩性 "+q.lith+"，膨胀率 "+nf(q.sw,1)+"%，方案："+q.plan+(q.dK>0?"，补 KCl "+nf(q.t,1)+" t":"，K⁺达标"));
  flash("xiflash","已记台账")}

var WP_G={E:[690,552],X:[758,620],G105:[724,634],S135:[931,862]};
function wpCalc(){
  var box=document.getElementById("wpRatio"); if(!box)return null;
  var g=gv0("wpGrade"),D=gv("wpOd"),t0=gv("wpT0"),t=gv("wpT"),P=gv("wpP"),hrs=gv("wpHrs");
  var gg=WP_G[g]||WP_G.E;
  if(!(D>0&&t0>0&&t>0&&t<=t0)){setT("wpRatio","—");setH("wpAdv","<span class='mut'>检查外径/公称/实测壁厚（实测不得大于公称）</span>");return null}
  var ratio=t/t0*100;
  var Pb=0.875*gg[1]*2*t/D; /* API 巴洛−12.5% 口径（与套管内核同式），MPa */
  var A=0.785*(D*D-(D-2*t)*(D-2*t)); /* mm² */
  var Tn=0.875*gg[0]*A/1000/9.81; /* t */
  setT("wpRatio",nf(ratio,1)+"%");
  setT("wpPb",nf(Pb,1));
  setT("wpTn",nf(Tn,1));
  var adv;
  if(ratio<70||Pb<P*1.125) adv="<span class='warn'>禁用：提级淘汰或仅做非承力管柱</span>（剩余抗内压对最大泵压安全系数 "+nf(P>0?Pb/P:0,2)+"）";
  else if(ratio<80) adv="<span style='color:#b8860b'>降级使用：禁高压大扭矩，避开造斜段高周次段；剩余抗内压富余 "+nf(P>0?Pb/P:0,2)+" 倍</span>";
  else adv="<span style='color:#2e7d32'>正常入井范围</span>（内压富余 "+nf(P>0?Pb/P:0,2)+" 倍"+(hrs>600?"；但累计纯钻时 "+nf(hrs,0)+" h 偏长，注意疲劳与接箍台肩探伤":"")+"）";
  setH("wpAdv",adv);
  window._wpLast={g:g,D:D,t0:t0,t:t,ratio:ratio,Pb:Pb,Tn:Tn,P:P};
  return window._wpLast;
}
function wpSave(){var q=wpCalc();if(!q)return;
  ledger("钻杆磨损校核",q.g+" Φ"+nf(q.D,0)+" 壁厚 "+nf(q.t,2)+"/"+nf(q.t0,2)+" mm 保持率 "+nf(q.ratio,1)+"% 剩余内压 "+nf(q.Pb,1)+" MPa 剩余拉力 "+nf(q.Tn,1)+" t");
  flash("wpflash","已记台账")}
function wpXls(){var q=wpCalc();if(!q)return;
  var inner="<table><tr><th>项目</th><th>数值</th></tr>"
   +"<tr><td>钢级</td><td>"+q.g+"</td></tr>"
   +"<tr><td>规格 mm（外径×公称壁厚）</td><td>"+nf(q.D,0)+" × "+nf(q.t0,2)+"</td></tr>"
   +"<tr><td>实测最小壁厚 mm</td><td>"+nf(q.t,2)+"</td></tr>"
   +"<tr><td>壁厚保持率 %</td><td>"+nf(q.ratio,1)+"</td></tr>"
   +"<tr><td>剩余抗内压 MPa</td><td>"+nf(q.Pb,1)+"</td></tr>"
   +"<tr><td>当前最大泵压 MPa</td><td>"+nf(q.P,1)+"</td></tr>"
   +"<tr><td>剩余抗拉 t</td><td>"+nf(q.Tn,1)+"</td></tr>"
   +"<tr><td>校核时间</td><td>"+stamp()+"</td></tr></table>"
   +"<p>判据：保持率≥80% 正常 / 70~80% 降级 / &lt;70% 或内压富余&lt;1.125 禁用。正式以测厚报告与钻具管理规定为准。</p>";
  dl("钻杆磨损校核_"+stamp().slice(0,10)+".xls",xlsWrap("钻杆本体磨损剩余强度校核",inner),"application/vnd.ms-excel");
  flash("wpflash","已导出")}

function cuCalc(){
  var box=document.getElementById("cuMU"); if(!box)return null;
  var T=gv("cuTemp"),ty=gv0("cuType"),h=gv("cuH"),need=gv("cuNeed"),leak=gv0("cuLeak");
  if(!(isFinite(T)&&h>=0)){setT("cuMU","—");return null}
  var k=ty==="gret"?0.55:(ty==="gacc"?1.1:(ty==="tap"?0.4:0.8));
  var MU=(T+11)*h; /* 25℃ 基准·小时度 */
  var ucs=k*Math.pow(MU/100,1.6);
  setT("cuMU",nf(MU/100,1)+"（百小时·25℃度）");
  setT("cuStr",nf(ucs,1));
  var rel=ucs>=3.5, drill=ucs>=10;
  setH("cuRel",rel?"<span style='color:#2e7d32'>可</span>：预估强度 "+nf(ucs,1)+"≥3.5 MPa，环空回压可按程序逐步释放":"<span class='warn'>不可</span>：未达 3.5 MPa，释放回压易致气窜/界面弱化的'水泥槽'");
  var extra="";
  if(leak==="1") extra="｜待做鞋处承压：一般需强度 ≥7 MPa 且不低于设计试压值的对应候凝龄期，"+(ucs>=7?"当前预估 "+nf(ucs,1)+" MPa 满足":"当前预估 "+nf(ucs,1)+" MPa 不足，继续候凝");
  var needmsg = (isFinite(need)&&need>0) ? ("｜环空需承压 "+nf(need,1)+" MPa，"+(ucs>=need*1.2?"强度富余可安排":"未达 1.2 倍需求（需 "+nf(need*1.2,1)+" MPa），推迟作业")) : ""
  setH("cuDrill",(drill?"<span style='color:#2e7d32'>可</span>":"<span class='warn'>不可</span>")+"：开钻/试压需 ≥10 MPa（深井碰压重段取 14）"+extra+needmsg);
  var adv;
  if(T<25) adv="<span style='color:#b8860b'>低温井（WFT<25℃）：候凝时间按成熟度成倍拉长，勿按常规 12/24 h 模板照搬</span>";
  else if(T>110&&ty==="g") adv="<span class='warn'>高温+普通浆：警惕高温强度衰退，应确认缓凝剂与高温浆配方</span>";
  else adv="按成熟度曲线管理；候凝期保持环回压不低于井口规定值，定时活动管柱防压卡（若尚带管柱）";
  setH("cuAdv",adv);
  window._cuLast={need:(isFinite(gv("cuNeed"))?gv("cuNeed"):0),ucs:ucs,MU:MU,T:T,rel:rel,drill:drill};
  return window._cuLast;
}
function cuSave(){var q=cuCalc();if(!q)return;
  ledger("候凝窗口","WFT "+nf(q.T,0)+"℃ 浆型 "+q.ty+" 已候凝 "+nf(q.h,1)+" h，MU="+nf(q.MU,1)+"，预估 UCS "+nf(q.ucs,1)+" MPa，泄压"+(q.rel?"可":"不可")+"，开钻"+(q.drill?"可":"不可"));
  flash("cuflash","已记台账")}


/* ================= v19-20261209 ②井控·井口装置选型速查 ================= */
var BF_GRADES=[{g:35,name:"35 MPa 系列（FZ35-35/闸板35）"},{g:70,name:"70 MPa 系列（FZ35-70）"},{g:105,name:"105 MPa 系列（FZ35-105/双闸板双闸防砂）"},{g:140,name:"140 MPa 系列（超深高压井专用）"}];
function bfCalc(){
  var box=document.getElementById("bfGrade"); if(!box)return null;
  var sidp=gv("bfSidp")||0, sicp=gv("bfSicp")||0, rk=gv("bfRk")||1.2, dep=gv("bfDepth")||3000,
      shoe=gv("bfShoe"), h2s=gv0("bfH2s")==="1";
  if(!(isFinite(sidp)&&isFinite(sicp))){setT("bfGrade","—");return null}
  var pMax=Math.max(sidp,sicp,0.1);
  var pick=null,i;
  for(i=0;i<BF_GRADES.length;i++){if(BF_GRADES[i].g>=pMax){pick=BF_GRADES[i];break}}
  var msg=[];
  if(!pick){setT("bfGrade","超 140 MPa");setH("bfVerd","<div class='rbox'><span class='warn'>预期关井压力超过 140 MPa 系列上限——属超高压井范畴，须专项井控设计</span></div>");setH("bftbl","");return null}
  var margin=pick.g-pMax;
  var adv;
  if(pMax>0.8*pick.g&&pick.g<140){var up=BF_GRADES[i];adv="<span class='warn'>预期压力 "+nf(pMax,1)+" MPa 已达 "+pick.g+" 系列的 80% 以上，建议直接升一级选 "+up.g+" MPa</span>";pick=up;margin=pick.g-pMax}
  else adv="余量 "+nf(margin,1)+" MPa（"+nf(margin/pick.g*100,0)+"%），选型成立";
  setT("bfGrade",pick.name);
  /* 静液柱复核：满浆 vs 气侵轻柱 */
  var pFull=0.0098*rk*dep;
  var pGas=0.0098*0.6*dep*0+0.0098*rk*dep*0.35; /* 气侵轻柱粗算：底部35%浆柱承担 */
  var pStatic=Math.max(pFull-pGas,0);
  var testV=Math.min(pick.g*0.7,pick.g);
  setT("bfTest",nf(testV,0)+" MPa（额定 70% 口径，现场按设计书试压值执行）");
  var rows=[];
  rows.push("<tr><th>项目</th><th>数值</th><th>说明</th></tr>");
  rows.push("<tr><td>主控压力（取 SIDP/SICP 大者）</td><td>"+nf(pMax,1)+" MPa</td><td>额定工作压力须 ≥ 此值</td></tr>");
  rows.push("<tr><td>气侵轻柱静液柱亏缺（复核）</td><td>≈"+nf(pStatic,1)+" MPa</td><td>满浆 "+nf(pFull,1)+" − 轻柱承担 "+nf(pGas,1)+"，与 SICP 输入互相印证</td></tr>");
  if(isFinite(shoe)&&shoe>0)rows.push("<tr><td>鞋处允许套压（输入）</td><td>"+nf(shoe,1)+" MPa</td><td>"+(sicp>shoe?"<span class='warn'>SICP 超鞋处承压——压井须控套压不超 "+nf(shoe,1)+"，或提前加重</span>":"SICP 未超鞋处承压，套压受装置等级控制即可")+"</td></tr>");
  if(h2s)rows.push("<tr><td>含硫工况</td><td>需抗硫</td><td>按 SY/T 6277：闸板/阀件 NACE 抗硫材质、密封件丁腈耐硫型，试压标准提高一档执行</td></tr>");
  setH("bftbl","<table>"+rows.join("")+"</table>");
  setH("bfVerd","<div class='rbox'>"+adv+(h2s?"｜含硫井：防喷器、节流/压井管汇、四通全部选抗硫系列，闸板按半封+全封+剪切配置":"")+"</div>");
  window._bfLast={pMax:pMax,grade:pick.g,name:pick.name,h2s:h2s,shoe:shoe};
  return window._bfLast;
}
function bfSave(){var q=window._bfLast||bfCalc();if(!q){flash("bfflash","先生成");return}
  ledger("井口选型","主控压力 "+nf(q.pMax,1)+" MPa → "+q.name+(q.h2s?"（抗硫）":""));
  flash("bfflash","已记台账")}

/* ================= v19-20261209 ④速查·井口压力↔当量密度换算 ================= */
function kyCalc(){
  var box=document.getElementById("kyBot"); if(!box)return null;
  var tvd=gv("kyTvd"),rho=gv("kyRho"),P=gv("kyP"),tgt=gv("kyTgt"),dp=gv("kyDp");
  if(!(isFinite(tvd)&&tvd>0&&isFinite(rho)&&rho>0)){setT("kyBot","—");setT("kyEmd","—");setT("kyNeed","—");setT("kyDpd","—");setH("kyVerd","");return null}
  var hyd=0.0098*rho*tvd,verd=[];
  if(isFinite(P)){var bot=P+hyd,emd=bot/(0.0098*tvd);
    setT("kyBot",nf(bot,2));setT("kyEmd",nf(emd,3));
    if(emd>rho+0.001)verd.push("<span class='mut'>当前井口压力使底部当量高于浆密度 "+nf(emd-rho,3)+" g/cm³——节流回压正在补偿欠平衡，持续观察液面与立压</span>");
    else if(emd<rho-0.001)verd.push("<span class='warn'>底部当量低于浆密度？检查井口压力输入（负值或泄压过量），立即核对液面</span>");
  }else{setT("kyBot","—");setT("kyEmd","—")}
  if(isFinite(tgt)&&tgt>0){var needP=tgt*0.0098*tvd-hyd;
    if(needP<0)setT("kyNeed","0（目标当量低于浆柱平衡，加回压无法更低——应降浆密度或按程序泄压）");
    else setT("kyNeed",nf(needP,2));
    if(tgt>rho+0.3)verd.push("<span class='mut'>目标当量 "+nf(tgt,2)+" 较浆柱高 "+nf(tgt-rho,2)+"，需回压 "+nf(tgt*0.0098*tvd-hyd,1)+" MPa——核对是否在装置与鞋处承压以内</span>");
  }else setT("kyNeed","—");
  if(isFinite(dp)&&dp>0){var demd=dp/(0.0098*tvd),dh=dp/(0.0098*rho);
    setT("kyDpd",nf(demd,3)+"（液面等效 "+nf(dh,1)+" m）");
  }else setT("kyDpd","—");
  setH("kyVerd",verd.length?"<div class='rbox'>"+verd.join("；")+"</div>":"");
  window._kyLast={tvd:tvd,rho:rho};
  return window._kyLast;
}
function kyReset(){["kyP","kyTgt","kyDp"].forEach(function(id){var e=document.getElementById(id);if(e)e.value=""});kyCalc();flash("kyflash","已清空")}

/* ================= v19-20261209 ③台账·复杂情况台账 ================= */
var FZ_TY={kq:"卡钻",kqz:"键槽",yl:"溢流/气侵",lou:"井漏",bt:"钻头异常",zj:"钻具刺漏/断裂",cj:"井壁坍塌/缩径",qt:"其他"};
var FZ_ST={ok:"已闭环",ing:"<span class='warn'>处理中</span>",watch:"观察中"};
function fzRows(){var w=W();if(!w.fz)w.fz=[];return w.fz}
function fzAdd(){
  var d=gv0("fzDate")||stamp().slice(0,10),ty=gv0("fzType")||"qt",
      dep=gv("fzDepth"),hrs=gv("fzHours"),desc=gv0("fzDesc")||"",fix=gv0("fzFix")||"",st=gv0("fzState")||"ok";
  if(!desc&&!fix){flash("fzflash","至少填一条征状或措施");return}
  var w=W();if(!w.fz)w.fz=[];
  w.fz.push({date:d,type:ty,depth:isFinite(dep)?dep:0,hours:isFinite(hrs)?hrs:0,desc:desc,fix:fix,state:st});
  if(w.fz.length>60)w.fz.splice(0,w.fz.length-60);
  save();renderFZ();
  ledger("复杂情况",(FZ_TY[ty]||ty)+" @"+nf(dep,0)+"m："+desc+"（损失 "+nf(hrs,1)+" h，"+(st==="ok"?"已闭环":st==="ing"?"处理中":"观察中")+"）");
  ["fzDesc","fzFix"].forEach(function(id){var e=document.getElementById(id);if(e)e.value=""});
  flash("fzflash","已登记并记台账")}
function renderFZ(){
  var tbl=document.getElementById("fztbl"); if(!tbl)return;
  var w=W();if(!w.fz)w.fz=[];var r=w.fz;
  var tot=0,open=0,i;
  for(i=0;i<r.length;i++){tot+=(r[i].hours||0);if(r[i].state!=="ok")open++}
  var st=document.getElementById("fzStat");
  if(st)st.textContent=r.length?("共 "+r.length+" 条｜损失合计 "+nf(tot,1)+" h｜未闭环 "+open+" 条"):"（暂无登记）";
  if(!r.length){tbl.innerHTML="";return}
  var h="<tr><th>日期</th><th>类型</th><th>井深 m</th><th>损失 h</th><th>征状/经过</th><th>措施与结果</th><th>状态</th><th></th></tr>";
  for(i=r.length-1;i>=0;i--){var x=r[i];
    h+="<tr><td><input class='inp' type='date' style='width:120px' data-fz='"+i+"' data-f='date' value='"+esc(x.date||"")+"'></td>"
      +"<td><select class='inp' data-fz='"+i+"' data-f='type'>"+Object.keys(FZ_TY).map(function(k){return "<option value='"+k+"'"+(x.type===k?" selected":"")+">"+FZ_TY[k]+"</option>"}).join("")+"</select></td>"
      +"<td><input class='inp' type='number' style='width:70px' data-fz='"+i+"' data-f='depth' value='"+(x.depth||"")+"'></td>"
      +"<td><input class='inp' type='number' step='0.5' style='width:60px' data-fz='"+i+"' data-f='hours' value='"+(x.hours||"")+"'></td>"
      +"<td><input class='inp' data-fz='"+i+"' data-f='desc' value='"+esc(x.desc||"")+"'></td>"
      +"<td><input class='inp' data-fz='"+i+"' data-f='fix' value='"+esc(x.fix||"")+"'></td>"
      +"<td><select class='inp' data-fz='"+i+"' data-f='state'>"+["ok","ing","watch"].map(function(k){return "<option value='"+k+"'"+(x.state===k?" selected":"")+">"+{ok:"已闭环",ing:"处理中",watch:"观察中"}[k]+"</option>"}).join("")+"</select></td>"
      +"<td><button class='btn red sm' data-act='fzdel' data-fz='"+i+"'>删</button></td></tr>";
  }
  tbl.innerHTML=h;
}
function fzXls(){
  var r=fzRows();if(!r.length){flash("fzflash","无数据");return}
  var h="<tr><th>日期</th><th>类型</th><th>井深 m</th><th>损失时间 h</th><th>征状/经过</th><th>处理措施与结果</th><th>状态</th></tr>",i,tot=0;
  for(i=0;i<r.length;i++){var x=r[i];tot+=(x.hours||0);
    h+="<tr><td>"+esc(x.date)+"</td><td>"+(FZ_TY[x.type]||x.type)+"</td><td>"+nf(x.depth,0)+"</td><td>"+nf(x.hours,1)+"</td><td>"+esc(x.desc)+"</td><td>"+esc(x.fix)+"</td><td>"+(x.state==="ok"?"已闭环":x.state==="ing"?"处理中":"观察中")+"</td></tr>"}
  h+="<tr><td colspan='3'>合计</td><td>"+nf(tot,1)+"</td><td colspan='3'>共 "+r.length+" 条</td></tr>";
  dl("复杂情况台账_"+W().name+"_"+stamp().slice(0,10)+".xls",xlsWrap("钻井复杂情况台账（"+esc(W().name)+"）",h),"application/vnd.ms-excel");
  flash("fzflash","已导出")}

/* ================= v19-20261209 ①台账·工程汇报速填卡 ================= */
function hbCalc(){
  var box=document.getElementById("hbScope"); if(!box)return null;
  var w=W(),b=w.base||{};
  var f=gv0("hbFrom"),t=gv0("hbTo");
  var inRange=function(d){if(!d)return false;if(f&&d<f)return false;if(t&&d>t)return false;return true};
  /* 班报期间统计 */
  var bbArr=(w.bb||[]).filter(function(x){return inRange(x.date)});
  var bbProg=0,bbH=0,i;
  for(i=0;i<bbArr.length;i++){bbProg+=(bbArr[i].prog||0);bbH+=(bbArr[i].sum||0)}
  /* rd 钻进记录（无日期字段，全井口径）：rop 为米钻时 min/m，与 mtCalc 同口径 */
  var rd=w.rd||[],rdLen=0,rdMin=0;
  var rds=rd.slice().sort(function(a,c){return (a.dep||0)-(c.dep||0)});
  var prevSeg=0;
  for(i=0;i<rds.length;i++){var hi=rds[i].seg||0,lo=prevSeg,len=(hi>lo&&rds[i].rop>0)?hi-lo:0;
    if(hi)prevSeg=hi;
    if(len>0){rdLen+=len;rdMin+=len*rds[i].rop}}
  var rdRop=rdMin>0?rdLen/rdMin*60:NaN;
  var rdMt=rdLen>0?rdMin/rdLen:NaN;
  /* tr 起下钻时间分析中断记录（类别cat+分钟min，无日期字段，全井口径） */
  var tri=w.tr||[],nptMin=0,nptCnt=0;
  for(i=0;i<tri.length;i++){var mn=Number(tri[i].min||0)||0;
    if(mn>0){nptMin+=mn;nptCnt++}}
  /* fz 复杂台账 */
  var fzArr=(w.fz||[]).filter(function(x){return inRange(x.date)});
  var fzH=0,fzOpen=0;
  for(i=0;i<fzArr.length;i++){fzH+=(fzArr[i].hours||0);if(fzArr[i].state!=="ok")fzOpen++}
  var scope=(f||t)?(f||"开钻")+" ~ "+(t||"至今"):"全井（未设期间）";
  setT("hbScope",scope);
  var verd=[];
  if(!bbArr.length)verd.push("<span class='mut'>期间无班报记录（bb 台账为空或日期不在期间内），进度段将标'未录'</span>");
  if(fzOpen>0)verd.push("<span class='warn'>期间存在 "+fzOpen+" 条未闭环复杂情况，汇报前先在上方台账闭环或注明现状</span>");
  setH("hbVerd",verd.length?"<div class='rbox'>"+verd.join("；")+"</div>":"<div class='rbox'><span class='ok'>数据完整度良好</span></div>");

  var lastBB=bbArr.length?bbArr[bbArr.length-1]:(w.bb&&w.bb.length?w.bb[w.bb.length-1]:null);
  var L=[];
  L.push("【工程汇报】"+W().name+"　"+stamp());
  L.push("一、基本概况："+(b.type||"—")+"，设计井深 "+nf(b.depth,0)+" m（垂深 "+nf(b.tvd,0)+" m），当前井深 "+nf(lastBB?lastBB.end:(b.depth||0),1)+" m，泥浆密度 "+nf(b.mud,2)+" g/cm³"+(b.bit?"，钻头 "+b.bit:""));
  if(bbArr.length){
    L.push("二、期间进度（"+scope+"）：班报 "+bbArr.length+" 个，累计进尺 "+nf(bbProg,1)+" m，记录工时 "+nf(bbH,1)+" h，平均时率 "+nf(bbH/(bbArr.length*8)*100,0)+"%");
  }else L.push("二、期间进度："+scope+" 无班报记录（未录，建议补登班报后重生成）");
  if(rd.length&&rdLen>0)L.push("三、钻进时效：d 指数记录 "+rd.length+" 条，覆盖进尺 "+nf(rdLen,0)+" m，平均机速 "+(isFinite(rdRop)?nf(rdRop,2)+" m/h":"—")+"，米钻时 "+(isFinite(rdMt)?nf(rdMt,1)+" min/m":"—")+"（全井口径）");
  else L.push("三、钻进时效：未录（d 指数页无记录）");
  L.push("四、复杂情况：期间 "+fzArr.length+" 条，损失 "+nf(fzH,1)+" h，未闭环 "+fzOpen+" 条"+(fzArr.length?"（明细见复杂台账）":""));
  L.push("五、NPT：时效台账中断 "+nptCnt+" 次计 "+nf(nptMin/60,1)+" h"+(nptMin>0?"":"（或未录入，以起下钻时间分析页为准）"));
  var note=gv0("hbNote");if(note)L.push("六、重点说明："+note);
  L.push("（"+W().name+" · 现场工具箱自动生成，数据为本机速记口径，正式汇报以统报模板与人工核稿为准）");
  var ta=L.join("\n");
  var pre=document.getElementById("hbText");pre.style.display="block";pre.textContent=ta;
  window._hbLast={text:ta,scope:scope,fz:fzArr.length,fzH:fzH,bbN:bbArr.length,bbProg:bbProg};
  return window._hbLast;
}
function hbCopy(){
  var q=window._hbLast||hbCalc();if(!q){flash("hbflash","先生成");return}
  var pre=document.getElementById("hbText");pre.style.display="block";pre.textContent=q.text;
  try{var r=document.createRange();r.selectNodeContents(pre);var sel=window.getSelection();sel.removeAllRanges();sel.addRange(r);document.execCommand("copy");sel.removeAllRanges();flash("hbflash","已复制")}
  catch(e){flash("hbflash","请手动全选复制")}
}
function hbSave(){var q=window._hbLast||hbCalc();if(!q){flash("hbflash","先生成");return}
  ledger("工程汇报",q.scope+"：班报"+q.bbN+"个进尺"+nf(q.bbProg,1)+"m，复杂"+q.fz+"条损失"+nf(q.fzH,1)+"h（底稿自动生成）");
  flash("hbflash","已记台账")}



/* ================= v20-20261209 ①托压/钻压传递筛查 ================= */
function mgCalc(){
  var box=document.getElementById("mgVerd"); if(!box)return null;
  if(typeof exModel!=="function"){setH("mgVerd","<span class='mut'>内核缺失</span>");return null}
  var push=gv("mgPush")||150, wob=gv("mgWob")||60, eta=gv("mgEta"); if(!(eta>=0&&eta<=1))eta=0.65;
  var dp=gv("mgDp");
  var mu=(gv("mgMu")||gv("exMu")||0.3)*eta;
  /* 本卡不自带井身输入，几何与钻具参数借用「水平井延伸极限」卡（ex* 卡）；
     exModel() 的返回值只含 need/slack/Wup 等结果字段，不含输入字段，
     故这里必须直接从输入框取值，缺失时用 ex 卡同项默认值兜底。 */
  var L1=gv("mgLv")||gv("exLv")||3200, L2=gv("mgArc")||gv("exArc")||250;
  var L3=gv("mgLh")||gv("exLh")||1500;
  var wkg=gv("mgW")||gv("exW")||71.6, rho=(gv("mgRho")||gv("exRho")||1.2);
  if(!(L1>0&&L2>0&&L3>0&&mu>0&&mu<1.2)){setH("mgVerd","<span class='mut'>检查输入（μ 应在 0~1.2、各段长 &gt;0）</span>");setH("mgTbl","");window._mgLast=null;return null}
  var q=wkg*9.81/1000*(1-rho/7.85);   /* kN/m 浮重线重 */
  var dN=5,dA=(Math.PI/2)/Math.max(1,Math.round(L2/dN));
  var T=push,theta=0,Lacc=0,rows=[];
  rows.push(["起点（顶驱加载点，垂深段底）",L1,0,push/9.81]);
  var k,N,F,wv;
  for(k=0;k<Math.round(L2/dN);k++){ /* 造斜段 0→90° */
    /* 下入托压工况：下钻时钻柱受压，法向力主要来自钻柱自重横向分量，
       不含轴向 T·Δθ 项（该项属上提/拖动工况），故 N 只取重力项 */
    N=q*Math.sin(theta+dA/2)*dN;
    T=T-mu*N+q*Math.cos(theta+dA/2)*dN; /* 造斜段：减摩擦+重力轴向分量补给（θ 自铅垂，向下递推） */
    theta+=dA; Lacc+=dN;
    if(k%2===1)rows.push(["造斜段 "+nf(L1+Lacc,0)+" m",L1+Lacc,theta*180/Math.PI,T/9.81]);
  }
  var dH=Math.max(10,Math.round(L3/10));
  for(k=0;k<Math.round(L3/dH);k++){ /* 水平段 θ=90°：下入工况法向力取钻柱自重（不计轴向压力贡献） */
    N=q*dH; T=T-mu*N; Lacc+=dH;
    if(k%4===3)rows.push(["水平段 "+nf(L1+L2+(k+1)*dH,0)+" m",L1+L2+(k+1)*dH,90,T/9.81]);
  }
  var wbit=T; /* kN，钻头端剩余可加钻压 */
  var slack=(wbit-wob)/9.81;
  var h="<tr><th>位置</th><th>MD m</th><th>井斜 °</th><th>轴向压力 t</th></tr>",i;
  for(i=0;i<rows.length;i++)h+="<tr><td>"+rows[i][0]+"</td><td>"+nf(rows[i][1],0)+"</td><td>"+nf(rows[i][2],0)+"</td><td>"+nf(rows[i][3],1)+"</td></tr>";
  setH("mgTbl","<table>"+h+"</table>");
  var v="<b>钻头实得钻压 ≈ "+nf(wbit/9.81,1)+" t</b>（需求 "+nf(wob/9.81,1)+" t，富余 "+nf(slack,1)+" t）";
  if(slack>=5)v+="<div class='ok'>钻压传递充足，可维持滑动钻进</div>";
  else if(slack>=0)v+="<div style='color:#c77b00'>富余偏小：接近托压临界，建议复合钻进（旋转 30~50 rpm 助滑）并控制井段延伸速度</div>";
  else if(slack>-10)v+="<div class='warn'>托压缺口 "+nf(-slack,1)+" t（&lt;10 t）：复合钻进+分段划眼可化解；核查泵压/扭矩有无同步上升（岩屑床信号）</div>";
  else if(slack>-20)v+="<div class='warn'>托压缺口 "+nf(-slack,1)+" t（10~20 t）：降摩阻措施——润滑剂/减阻器短节/优化轨迹降狗腿，必要时下旋转导向</div>";
  else v+="<div class='warn'>托压缺口 "+nf(-slack,1)+" t（&gt;20 t）：延伸极限受限，短起下划眼清床后仍未改善应中止延伸复核轨迹设计</div>";
  if(isFinite(dp)&&dp>0)v+="<div class='mut'>附加压降 "+nf(dp,1)+" MPa：若现场泵压较本值基线再升 ≥1 MPa 且扭矩上升，优先按岩屑床/掉块处理（大排量通井+短起下），勿盲目加压</div>";
  setH("mgVerd",v);
  window._mgLast={wbitT:wbit/9.81,slack:slack,push:push,eta:eta};
  return window._mgLast;
}
function mgSave(){var q=window._mgLast||mgCalc();if(!q){flash("mgflash","先筛查");return}
  ledger("托压筛查","实得 "+nf(q.wbitT,1)+" t，富余 "+nf(q.slack,1)+" t @push "+nf(q.push,0)+" kN，η="+nf(q.eta,2));
  flash("mgflash","已记台账")}

/* ================= v20-20261209 ②岩屑床与分段提速筛查 ================= */
function ecCalc(){
  var box=document.getElementById("ecVerd"); if(!box)return null;
  var Lh=gv("ecLh"),D=gv("ecD"),d=gv("ecDo"),Q=gv("ecQ"),PV=gv("ecPv"),YP=gv("ecYp"),
      rho=gv("ecRho"),tvd=gv("ecTvd"),fg=gv("ecFg");
  if(!(Lh>0&&D>d&&d>0&&Q>0&&PV>0&&rho>0&&tvd>0)){setH("ecVerd","<span class='mut'>检查输入</span>");setH("ecTbl","");window._ecLast=null;return null}
  var de=(D-d)/1000, area=Math.PI/4*(Math.pow(D/1000,2)-Math.pow(d/1000,2));
  var v=Q/1000/area;
  var mu=PV*0.001;
  var Re=rho*v*de/mu;
  var g=48*mu*v/(de*de)+2*YP/de; if(Re>=2100)g=48*mu*v/(de*de)*0.55+2*YP/de*0.8;
  var pAnn=g*Lh/1e6;                     /* MPa，水平段环空压耗（全量计入 ECD，保守） */
  var ecd=rho+pAnn/(0.0098*tvd);
  var need03=0.3/v, need05=0.5/v;        /* 提速比（v∝Q） */
  var h="<tr><th>目标返速 m/s</th><th>所需排量 L/s</th><th>较当前</th><th>该排量大略环空压耗 MPa</th></tr>",tg,i;
  var tgs=[0.3,0.4,0.5,0.6];
  for(i=0;i<tgs.length;i++){tg=tgs[i];var Qn=Q*tg/v;var vn=tg;
    var gn=48*mu*vn/(de*de)+2*YP/de; if(rho*vn*de/mu>=2100)gn=48*mu*vn/(de*de)*0.55+2*YP/de*0.8;
    h+="<tr><td>"+tg.toFixed(1)+"</td><td>"+nf(Qn,1)+"</td><td>"+(tg>v?"×"+nf(tg/v,2):"当前已达标")+"</td><td>"+nf(gn*Lh/1e6,2)+"</td></tr>"}
  setH("ecTbl","<table>"+h+"</table>");
  var vv;
  if(v<0.3)vv="<span class='warn'>返速 "+nf(v,2)+" m/s：岩屑床高风险区，提速至 ≥0.3（约 ×"+nf(need03,2)+"）并配合短起下划眼</span>";
  else if(v<0.5)vv="<span style='color:#c77b00'>返速 "+nf(v,2)+" m/s：可接受区下段，维持短起下制度，防床体累积</span>";
  else vv="<span class='ok'>返速 "+nf(v,2)+" m/s：携带较好</span>";
  var ev;
  if(isFinite(fg)&&fg>0){
    if(ecd>fg)ev="<span class='warn'>ECD "+nf(ecd,3)+" 超漏失线 "+nf(fg,2)+"——排量不能再提，需提粘切携岩+降压循环（间歇泵送）或扩容眼型</span>";
    else if(ecd>fg-0.05)ev="<span style='color:#c77b00'>ECD "+nf(ecd,3)+" 距漏失线仅 "+nf(fg-ecd,3)+"，提排量前先校核当量窗口</span>";
    else ev="<span class='ok'>ECD "+nf(ecd,3)+"（抬升 +"+nf(ecd-rho,3)+"），距漏失线余量 "+nf(fg-ecd,3)+"</span>";
  }else ev="<span class='mut'>ECD "+nf(ecd,3)+"（抬升 +"+nf(ecd-rho,3)+"）</span>";
  var extra="";
  if(window._prLast&&isFinite(window._prLast.pAnn))extra="<div class='mut'>压耗剖面卡同参数环空压耗 "+nf(window._prLast.pAnn,2)+" MPa，可互相印证（口径：本卡当量直径法，剖面卡 Fann 分配法）</div>";
  setH("ecVerd","<div>"+vv+"</div><div>"+ev+"</div>"+extra);
  window._ecLast={v:v,ecd:ecd,pAnn:pAnn,Q:Q,Lh:Lh};
  return window._ecLast;
}
function ecSave(){var q=window._ecLast||ecCalc();if(!q){flash("ecflash","先筛查");return}
  ledger("岩屑床筛查","水平段 "+nf(q.Lh,0)+"m 返速 "+nf(q.v,2)+" m/s，ECD "+nf(q.ecd,3)+" @Q "+nf(q.Q,0)+" L/s");
  flash("ecflash","已记台账")}

/* ================= v20-20261209 ③碰压-候凝-泄压作业时序 ================= */
function seCalc(){
  var box=document.getElementById("seTbl"); if(!box)return null;
  var Q=gv("seQ"),V=gv("seV"),line=gv("seLine")||0,t75=gv("seT75")||0.7,temp=gv("seTemp"),
      hold=gv("seHold")||0,need=gv("seNeed")||0;
  if(!(Q>0&&V>0&&t75>0)){setH("seTbl","—");setH("seVerd","<span class='mut'>检查输入</span>");window._seLast=null;return null}
  var t0=0;                                   /* 开泵 */
  var tTub=(V-line)/Q/60;                     /* 管内下浆完 h */
  var tBump=(V)/Q/60;                         /* 碰压（管线容积泵完）h */
  function tUCS(ucs){var mu=ucs/3.25;return t75*Math.pow(Math.max(mu,0.01),1/2.2);} /* h */
  var tRelax=isFinite(need)&&need>0?tUCS(need):NaN;
  var t24=24;
  var rows=[];
  rows.push(["T+0", "开泵替浆", "排量 "+nf(Q,0)+" L/s 恒定，仪表双计数（泵冲+涡轮）"]);
  rows.push(["T+"+nf(tTub,1)+"h", "水泥浆到达环形空间（管内容积替完）", "开始计顶替量，关注密度返出变化"]);
  rows.push(["T+"+nf(tBump,1)+"h", "碰压（设计替量+管线容积完成）", "降排量至 1/3 试碰，压升 "+nf(Math.max(hold,2),0)+"~3 MPa 判稳即停泵"]);
  rows.push(["碰压后", "顶替完毕检查+憋压 "+nf(hold,1)+" MPa 候凝", "回压阀坐封确认，管线泄压拆前复核井口"]);
  var v1="<div class='rbox'>强度节点（T75="+nf(t75,2)+"，井底温 "+nf(temp||75,0)+" ℃ 名义口径）</div>";
  var rows2=[];
  rows2.push(["候凝 8h","MU "+nf(Math.pow(8/60/t75,2.2),2)+"，UCS≈"+nf(Math.pow(8/60/t75,2.2)*3.25,1)+" MPa","禁动管柱、禁泄压"]);
  rows2.push(["候凝 "+(isFinite(tRelax)?nf(tRelax,1)+"h":"—"),isFinite(tRelax)?"UCS≈"+nf(need,1)+" MPa 达到回压承重要求":"需目标强度",isFinite(tRelax)?"可分级泄压（每次 ≤2 MPa 稳压观察）":"未定目标强度"]);
  rows2.push(["候凝 12h","MU "+nf(Math.pow(12/60/t75,2.2),2)+"，UCS≈"+nf(Math.pow(12/60/t75,2.2)*3.25,1)+" MPa","可评估回压窗口（ph 卡 nat/cap 比对）"]);
  rows2.push(["候凝 24h","MU "+nf(Math.pow(24/60/t75,2.2),2)+"，UCS≈"+nf(Math.pow(24/60/t75,2.2)*3.25,1)+" MPa","常规开钻评估节点（以井口回压与漏失复核为准）"]);
  var h2="<tr><th>节点</th><th>强度/状态</th><th>作业动作</th></tr>";
  rows2.forEach(function(x){h2+="<tr><td>"+x[0]+"</td><td>"+x[1]+"</td><td>"+x[2]+"</td></tr>"});
  var h="<tr><th>时刻（自开泵）</th><th>事件</th><th>操作要点</th></tr>";
  rows.forEach(function(x){h+="<tr><td>"+x[0]+"</td><td>"+x[1]+"</td><td>"+x[2]+"</td></tr>"});
  setH("seTbl","<table>"+h+"</table>"+v1+"<table>"+h2+"</table>");
  var vd="";
  if(isFinite(tRelax)&&isFinite(hold)&&hold>0){
    var ucsAt=isFinite(tRelax)?need:0;
    vd+="<div class='"+(isFinite(tRelax)&&tRelax<=24?"ok":"warn")+"'>泄压节点 "+(isFinite(tRelax)?nf(tRelax,1)+" h（UCS≈"+nf(need,1)+" MPa）":"未设目标")+(isFinite(tRelax)&&tRelax<=24?"，早于常规 24h，泄压前务必复核回压阀与井口试压记录":"，已超 24h，属保守等待")+"</div>";
  }
  if(window._phLast){vd+="<div class='mut'>灌浆窗口卡留痕：自然回压 "+nf(window._phLast.nat,1)+" MPa / 憋压上限 "+nf(window._phLast.cap,1)+" MPa——候凝憋压值 "+nf(hold,1)+" MPa 应 ≤上限且能覆盖自然回压需求</div>";}
  vd+="<div class='mut'>温度修正提醒：井底温度偏离 "+nf(temp||75,0)+" ℃ 名义值 ±10 ℃ 时，节点时间约 ×/÷2 每 10 ℃（Arrhenius 量级），低温井务必按实测候凝强度延后泄压</div>";
  setH("seVerd",vd);
  window._seLast={tTub:tTub,tBump:tBump,tRelax:tRelax,hold:hold};
  return window._seLast;
}
function seSave(){var q=window._seLast||seCalc();if(!q){flash("seflash","先生成");return}
  ledger("固井时序","碰压 T+"+nf(q.tBump,1)+"h，泄压节点 "+(isFinite(q.tRelax)?nf(q.tRelax,1)+"h":"未定")+"，憋压 "+nf(q.hold,1)+" MPa");
  flash("seflash","已记台账")}

/* ================= v20-20261209 ④日报缺失项回补清单 ================= */
function buCalc(){
  var out=document.getElementById("buout"); if(!out)return null;
  var q=window._dqLast; if(!q){dqCalc();q=window._dqLast}
  if(!q){setH("buout","<span class='mut'>先做完整度自检</span>");return null}
  var GO={"井基本参数":"p-home","钻进参数行":"p-rop","单根入井":"p-pipe","泥浆量/配方":"p-recipe","起下钻记录":"p-ops","井控记录":"p-killing","复杂情况":"p-data","标准检查表":"p-check"};
  var miss=q.items.filter(function(x){return x[1]!=="ok"});
  if(!miss.length){setH("buout","<div class='rbox'><span class='ok'>全绿，无回补项</span></div>");window._buLast=[];return []}
  var lines=[],html="",i;
  for(i=0;i<miss.length;i++){var it=miss[i];
    var tab=GO[it[0]]||"p-home";
    var lbl=it[1]==="bad"?"未录":"确认";
    lines.push((i+1)+". "+it[0]+"（"+lbl+"）→ 去「"+tab.replace("p-","")+"」页签，"+it[2]);
    html+="<div class='rbox'><b>"+it[0]+" · "+lbl+"</b><br><span class='mut'>"+it[2]+"</span><br><button class='btn sm' data-act='gotab' data-t='"+tab+"'>前往补录</button></div>";
  }
  setH("buout",html);
  window._buLast=lines;
  return lines;
}
function buCopy(){var l=window._buLast||buCalc();
  if(!l||!l.length){flash("buf","无回补项");return}
  var txt="【"+W().name+" 日报回补清单 "+stamp().slice(0,10)+"】\n"+l.join("\n");
  var ta=document.createElement("textarea");ta.value=txt;document.body.appendChild(ta);
  var r=document.createRange();r.selectNodeContents(ta);var sel0=window.getSelection();sel0.removeAllRanges();sel0.addRange(r);
  try{document.execCommand("copy");flash("buf","已复制 "+l.length+" 项")}catch(err){flash("buf","复制失败，请手选")}
  sel0.removeAllRanges();document.body.removeChild(ta)}


/* ================= v22-20261209 四新卡 ================= */
/* ① vi：体积法排气参数推演（气柱驻底、等温滑脱膨胀、液面随排气下降） */
function viCalc(){
  var tbl=document.getElementById("vitbl"); if(!tbl)return null;
  var tvd=gv("viTvd"),rho=gv("viRho"),icp=gv("viIcp"),gain=gv("viGain"),ann=gv("viAnn"),shoe=gv("viShoe")||0,stepv=gv("viStep")||0.5,pmax=gv("viMax")||999;
  if(!(tvd>0&&rho>0&&isFinite(icp)&&gain>0&&ann>0&&stepv>0)){setH("vitbl","<tr><td class='mut'>检查输入</td></tr>");setT("viHg0","—");setT("viPb","—");setT("viVsurf","—");setT("viStopAt","—");window._viLast=null;return null}
  var hm=Math.max(tvd*0.005,15);              // 井口端最低校核深度（近井眼浅段梯度代表值）
  var Pb=rho*0.0098*tvd+icp;                  // 关井井底压力（≈地层压力，恒平衡口径）MPa
  var h0=gain/ann;                            // 初始气柱高 m
  var hgS=Pb*h0/(rho*0.0098*hm);              // 气柱接近井口时膨胀高 m（P底≈Pb 恒压口径）
  var pitMax=Pb*h0/(rho*0.0098*hm)-h0-gain;   // 全程泥浆池净显示增量 m³
  setT("viHg0",nf(h0,1));
  setT("viPb",nf(Pb,1));
  setT("viVsurf",nf(hgS*ann,0));
  var pitRise=pitMax/Math.max(hgS,1)*(hgS-h0); // 升到停排点（顶余量300m）时池已涨幅
  setT("viStopAt",nf(h0+pitRise,1)+" m³（泥浆池显示涨幅到此即停排转轻浆顶替）");
  var h="<tr><th>步</th><th>累计排气 m³</th><th>气柱高 m</th><th>泥浆池显示 m³</th><th>套压需求 MPa</th><th>鞋处合压 MPa</th><th>提示</th></tr>";
  var rows=[],ex=0,i,stopStep=null;
  for(i=1;i<=40;i++){
    ex=ex+stepv;
    var hg=h0+ex/ann;                            // 排气量全部换成气柱上移膨胀（体积守恒口径）
    var Lm=tvd-hg/2;                             // 气柱中点深
    var cicsp=Math.max(Pb-rho*0.0098*(tvd-hg),0);// 环空余浆柱变短→套压需求上升
    var pitV=ex+gain*(hg/h0-1);                  // 池显示=排气量+气体膨胀顶出量
    var shoep=isFinite(shoe)&&shoe>0?cicsp+rho*0.0098*(tvd-shoe):NaN;
    var tip="";
    if(hg>tvd-300&&!stopStep){stopStep=i;tip+="<span class='warn'>气顶余量&lt;300 m，停排转泵入轻浆顶替</span>"}
    if(cicsp>pmax)tip+="<span class='warn'>套压超上限 "+nf(pmax,1)+"，欠排气/减步长</span>";
    else if(pitV>3*gain)tip+="<span class='warn'>池涨超溢流量 3 倍：气膨胀快过排气，加快泵入/停排评估</span>";
    else if(!stopStep&&hg>2*h0)tip+="<span class='mut'>膨胀加速段</span>";
    rows.push("<tr><td>"+i+"</td><td>"+nf(ex,1)+"</td><td>"+nf(hg,1)+"</td><td class='"+(pitV>3*gain?"warn":"")+"'>"+nf(pitV,1)+"</td><td class='"+(cicsp>pmax?"warn":"")+"'>"+nf(cicsp,1)+"</td><td>"+(isFinite(shoep)?nf(shoep,1):"—")+"</td><td style='text-align:left'>"+tip+"</td></tr>");
    if(stopStep||cicsp>pmax)break;
  }
  tbl.innerHTML=h+rows.join("");
  window._viLast={h0:h0,Pb:Pb,hgS:hgS,pitMax:pitMax,stopStep:stopStep};
  return window._viLast;
}
function viSave(){
  var q=window._viLast||viCalc(); if(!q){flash("viflash","先生成推演表");return}
  ledger("体积法排气","TVD "+gv("viTvd")+" m、ρ "+gv("viRho")+"，SICP "+gv("viIcp")+"，溢流 "+gv("viGain")+" m³；气柱高 "+nf(q.h0,1)+" m，井口端膨胀体积≈"+nf(q.hgS*gv("viAnn"),0)+" m³，池显示峰值≈"+nf(q.pitMax+gv("viGain"),1)+" m³；推演 "+(q.stopStep||40)+" 步");
  flash("viflash","已记台账");
}

/* ② pk：压井液增量与储备校核 */
function pkCalc(){
  var tub=gv("pkTub"),ann=gv("pkAnn"),rk=gv("pkRk"),rho=gv("pkRho"),mode=gv0("pkMode"),loss=gv("pkLoss")||0,rb=gv("pkRb")||4.2,tank=gv("pkTank");
  if(!(tub>0&&ann>0&&rk>rho&&rho>0&&rb>rk)){setT("pkAdv","—");["pkNeed","pkMix","pkBar","pkPer"].forEach(function(x){setT(x,"—")});flash("pkflash","检查容积/密度");return null}
  var K=mode==="wait"?1.5:(mode==="bull"?2.0:1.2);
  var need=(tub+ann)*K+loss;
  var mix=Math.max(need-0.5*(tub+ann),0);       // 存量原浆约一半可循环复用（保守）
  var per=rb*(rk-rho)/(rb-rk)*1000/(rb-rk);     // kg 重晶石 / m³ 原浆（加重不加水口径）
  var bar=mix*per/1000;
  setT("pkNeed",nf(need,1));
  setT("pkMix",nf(mix,1));
  setT("pkBar",nf(bar,1));
  setT("pkPer",nf(per,0));
  var adv;
  if(!isFinite(tank)||tank<=0)adv="<span class='mut'>未填罐容</span>";
  else if(tank>=need*1.1)adv="<span class='ok'>罐容充足（余量 "+nf(tank-need,0)+" m³）</span>";
  else if(tank>=need)adv="<span class='ok'>勉强够用（余量仅 "+nf(tank-need,0)+" m³，先配足再开压）</span>";
  else adv="<span class='warn'>缺 "+nf(need-tank,0)+" m³——压井前调浆/借浆，配浆用时计入井控窗口</span>";
  setH("pkAdv",adv);
  window._pkLast={need:need,mix:mix,bar:bar,per:per,K:K};
  return window._pkLast;
}
/* v23-20261209 ① rr：六速计读数反演流性参数 */
function rrCalc(){
  var t6=gv("rr600"),t3=gv("rr300"),t2=gv("rr200"),t1=gv("rr100"),t6l=gv("rr6"),t3l=gv("rr3"),rho=gv("rrRho")||1.2;
  var box=document.getElementById("rrVerd"); if(!box)return null;
  if(!(t6>0&&t3>0&&t6>=t3)){setH("rrVerd","<span class='mut'>检查六速读数（θ600≥θ300＞0）</span>");["rrPv","rrYp","rrN","rrK","rrGel","rrGel10","rrKas","rrNlow","rrFit300","rrMuApp"].forEach(function(x){setT(x,"—")});window._rrLast=null;return null}
  var pv=t6-t3;                                   // mPa·s
  var yp=0.5064*(2*t3-t6);                         // Pa（θ300−PV 半值制）
  var n=t3>0&&t6>t3?3.322*Math.log10(t6/t3):0.5;
  var K=t3>0?0.511*t3/Math.pow(511,n):0;           // Pa·s^n
  var tau0=Math.max(0.511*t3-K*Math.pow(511,n),0); // Pa HB 动切力
  var kas=(t6l>0&&t1>0&&t1>t6l)?3.322*Math.log10(t1/t6l):NaN;
  var nlow=(t3l>0&&t6l>t3l)?3.322*Math.log10(t6l/t3l):NaN;
  var fit300=(pv+yp/0.5064);                       // 宾汉回推 θ300 刻度值
  var gam=12*1.0/0.2159;                           // Worrall-Coulson γ≈12v/Dh @ v=1 m/s、Dh 0.2159
  var muApp=1000*(yp/Math.max(gam,1e-6)+K*Math.pow(gam,n-1)); // 表观黏度 mPa·s
  setT("rrPv",nf(pv,1)); setT("rrYp",nf(yp,1)); setT("rrN",nf(n,3)); setT("rrK",nf(K,3));
  setT("rrGel",nf(t3l,1)); setT("rrGel10",nf(t6l,1));
  setT("rrKas",isFinite(kas)?nf(kas,2):"—"); setT("rrNlow",isFinite(nlow)?nf(nlow,2):"—");
  setT("rrFit300",nf(fit300,1)+"（实测 "+nf(t3,1)+"）"); setT("rrMuApp",nf(muApp,1));
  var v="";
  if(Math.abs(fit300-t3)>Math.max(2,0.08*t3))v+="<div class='warn'>宾汉模型对 θ300 回推偏差 "+nf(fit300-t3,1)+" 刻度：低剪切段不服从宾汉，ECD/压耗计算建议改用幂律或 HB 口径</div>";
  else v+="<div class='ok'>宾汉模型中段拟合良好（θ300 偏差 "+nf(fit300-t3,1)+"），下游岩屑床/ECD 卡可用 PV/YP 直接算</div>";
  if(isFinite(kas)){
    if(kas>0.7)v+="<div class='mut'>卡颂指数 "+nf(kas,2)+"：剪切稀释性弱——低剪切黏度不足，悬浮与携岩偏弱，考虑提膨润土/聚合物</div>";
    else if(kas>=0.5)v+="<div class='mut'>卡颂指数 "+nf(kas,2)+"：中等剪切稀释，常规水基浆典型带</div>";
    else v+="<div class='mut'>卡颂指数 "+nf(kas,2)+"：强剪切稀释——携岩好，但静止后开泵憋压/激动风险增大，开泵先低冲逐步提</div>";
  }
  if(isFinite(nlow)&&isFinite(n)&&nlow-n>0.15)v+="<div class='mut'>低/高剪切幂律指数差 Δn="+nf(nlow-n,2)+"＞0.15：结构性强，宾汉 PV/YP 会低估低剪切黏度，压耗计算用 HB（τ0="+nf(tau0,1)+" Pa）</div>";
  if(t6l>15)v+="<div class='warn'>静切点 "+nf(t6l,1)+" 偏高（＞15）：静止 10 min 后井底压力恢复慢、开泵激动当量升高风险，下钻分段循环破切</div>";
  if(yp<5)v+="<div class='mut'>YP 仅 "+nf(yp,1)+" Pa：低剪切携岩能力不足，塌屑易下沉堆积，结合返速卡复核</div>";
  setH("rrVerd",v);
  window._rrLast={pv:pv,yp:yp,n:n,K:K,tau0:tau0,kas:kas,muApp:muApp};
  return window._rrLast;
}
function rrSave(){
  var q=window._rrLast||rrCalc(); if(!q){flash("rrflash","先反演");return}
  ledger("流性反演","PV "+nf(q.pv,1)+" mPa·s / YP "+nf(q.yp,1)+" Pa / n "+nf(q.n,3)+" / K "+nf(q.K,3)+" / HB τ0 "+nf(q.tau0,1)+" Pa");
  flash("rrflash","已记台账");
}

/* v23-20261209 ② sg：接单根时效测算 */
var SG_T0={rkb:6.5,top:4.5,fast:3.0};
function sgCalc(){
  var d=gv("sgDepth"),st=gv("sgStand")||27,mode=gv0("sgMode"),drillH=gv("sgDrillH")||0,cost=gv("sgCost")||12;
  var box=document.getElementById("sgVerd"); if(!box)return null;
  if(!(d>0&&st>0)){setH("sgVerd","<span class='mut'>检查井深/立根长</span>");["sgN","sgT3","sgTot","sgPct","sgSave36","sgSaveTop","sgMoney"].forEach(function(x){setT(x,"—")});window._sgLast=null;return null}
  var t0=SG_T0[mode]||4.5;
  var t3=t0+0.3*d/1000;
  var N=Math.ceil(d/st);
  var tot=N*t3/60;
  var pct=drillH>0?tot/drillH*100:NaN;
  var n36=Math.ceil(d/36), tot36=n36*t3/60, save36=Math.max(tot-tot36,0);
  var t3top=(SG_T0.top+0.3*d/1000), totTop=N*t3top/60, saveTop=(mode==="top")?0:Math.max(tot-totTop,0);
  setT("sgN",nf(N,0)); setT("sgT3",nf(t3,1)); setT("sgTot",nf(tot,1));
  setT("sgPct",isFinite(pct)?nf(pct,1):"—");
  setT("sgSave36",nf(save36,1)); setT("sgSaveTop",nf(saveTop,1));
  setT("sgMoney",nf(tot/24*cost,1));
  var v="";
  if(!isFinite(pct))v+="<div class='mut'>未填纯钻时——从钻进时效卡汇总纯钻进小时填入后可看占比</div>";
  else if(pct>20)v+="<div class='warn'>接单根时效占纯钻时 "+nf(pct,1)+"%＞20%：对单偏慢——查井口液压大钳、吊卡/卡瓦配合与钻台协作，顶驱工况一并排查</div>";
  else if(pct>15)v+="<div class='mut'>占纯钻时 "+nf(pct,1)+"%：处 15~20% 关注带，仍有压缩空间（对单标准化流程/自动送钻配合）</div>";
  else v+="<div class='ok'>占纯钻时 "+nf(pct,1)+"%：处 8~15% 经验正常带</div>";
  setH("sgVerd",v);
  window._sgLast={N:N,t3:t3,tot:tot,pct:pct,save36:save36,saveTop:saveTop};
  return window._sgLast;
}
function sgSave(){
  var q=window._sgLast||sgCalc(); if(!q){flash("sgflash","先测算");return}
  ledger("接单根时效","N "+nf(q.N,0)+" 次 × "+nf(q.t3,1)+" min = "+nf(q.tot,1)+" h"+(isFinite(q.pct)?"，占纯钻时 "+nf(q.pct,1)+"%":""));
  flash("sgflash","已记台账");
}

/* v23-20261209 ③ sl：水泥浆水灰比-密度核算 */
function slCalc(){
  var wc=gv("slWc"),ton=gv("slTon")||0,rhoT=gv("slRhoT"),kw=gv("slKw")||1,poz=gv("slPoz")||0;
  var thick=gv("slThick")||0,job=gv("slJob")||0,temp=gv("slTemp")||0;
  var box=document.getElementById("slVerd"); if(!box)return null;
  var ok1=(wc>0.25&&wc<1.2),okR=(rhoT>1.2&&rhoT<2.4);
  if(!(ok1||okR)){setH("slVerd","<span class='mut'>正向填水灰比、或反向填设计浆密度</span>");["slRho","slYield","slVol","slWater","slWcBack"].forEach(function(x){setT(x,"—")});window._slLast=null;return null}
  var wcEff=wc/(1+poz/100);                        // 外掺料替代部分水泥，按胶材稀释折减
  var ve1=1/3.15+wcEff/kw;                         // m³/t 绝对体积法：水泥绝对体积+拌合水绝对体积
  var rho1=(1+wcEff)/ve1;                          // 质量=1t灰+wcEff t水
  var vol=ve1*ton, water=ton*wcEff;
  var wcB=NaN;
  if(okR){ // ρ=1/(w/1+(1-w)/3.15)·(含 kw) → 解 w
    var u=1/rhoT, a=1/3.15; // 绝对体积法反推：wcB=kw(u-a)/(1-u)，u=1/ρT，a=1/3.15
    wcB=(u>a&&u<1)?Math.max((u-a)/(1-u)*kw,0):NaN;
  }
  setT("slRho",nf(rho1,3)); setT("slYield",nf(ve1,3));
  setT("slVol",nf(vol,1)); setT("slWater",nf(water,1));
  setT("slWcBack",okR?nf(wcB,3):"—");
  var v="";
  if(okR)v+="<div class='rbox' style='display:inline-block'>设计 ρ "+nf(rhoT,2)+" → 反推水灰比 <b>"+nf(wcB,3)+"</b>"+(ok1?("（正向填的 "+nf(wc,2)+" 对应 ρ "+nf(rho1,3)+"，偏差 "+nf(Math.abs(rho1-rhoT),3)+"）"):"")+"</div>";
  if(wcEff>0.6)v+="<div class='warn'>W/C "+nf(wcEff,2)+"＞0.60：高析水风险，自由液沉降会形成水带影响封质量——加悬浮/降滤失剂并控制顶替排量紊流</div>";
  else if(wcEff>0.5)v+="<div class='mut'>W/C "+nf(wcEff,2)+"：常规上限带，注意室内析水实验（API 10B 静置沉降）≤1.4%</div>";
  else v+="<div class='ok'>W/C "+nf(wcEff,2)+" 沉降稳定性良好带</div>";
  var win=thick-job;
  if(thick>0&&job>0){
    if(win>=60)v+="<div class='ok'>稠化安全窗 "+nf(win,0)+" min ≥60：合格</div>";
    else if(win>=30)v+="<div class='warn'>稠化安全窗仅 "+nf(win,0)+" min：施工中途遇阻即穿浆，优先加缓凝剂或分趟</div>";
    else v+="<div class='warn'>稠化时间不足施工时长+30 min（窗 "+nf(win,0)+" min）：必须重新调配方</div>";
  }
  if(temp>=90)v+="<div class='mut'>井底循环温度 "+nf(temp,0)+" ℃：BCS 必须反压+现场水样，高温缓凝剂（如木质素类）加量按实验曲线定，外掺粉煤灰每 10% 约缓凝 15~25 min</div>";
  if(poz>0)v+="<div class='mut'>外掺 "+nf(poz,0)+"% 按胶材 "+nf(ton*(1+poz/100),1)+" t 计浆量，早期强度发展折减——候凝窗口卡（cu/se）T75 相应后移</div>";
  setH("slVerd",v);
  window._slLast={wc:wcEff,rho:rho1,ve:ve1,vol:vol,water:water,wcB:wcB};
  return window._slLast;
}
function slSave(){
  var q=window._slLast||slCalc(); if(!q){flash("slflash","先核算");return}
  ledger("水泥浆核算","W/C "+nf(q.wc,3)+" → ρ "+nf(q.rho,3)+"，产浆率 "+nf(q.ve,3)+" m³/t，浆量 "+nf(q.vol,1)+" m³（水 "+nf(q.water,1)+" m³）");
  flash("slflash","已记台账");
}

/* v23-20261209 ④ ld：邻井分层钻时对比 */
function ldParseRef(txt){
  var out=[];if(!txt)return out;
  String(txt).split(/[;；]/).forEach(function(p){
    var m=p.trim().match(/^(\d+)\s*[-~—]\s*(\d+)\s*[:：]\s*([\d.]+)$/);
    if(m&&Number(m[2])>Number(m[1]))out.push([Number(m[1]),Number(m[2]),Number(m[3])]);
  });
  return out;
}
function ldRows(){
  var bin=gv("ldBin")||200;
  var rd=(W().rd||[]).filter(function(x){return x&&x[1]>x[0]&&x[2]>0});
  if(!rd.length)return null;
  var ref=ldParseRef(gv0("ldRef"));
  var dmax=0;rd.forEach(function(x){dmax=Math.max(dmax,x[1])});
  if(ref.length)ref.forEach(function(x){dmax=Math.max(dmax,Math.min(x[1],dmax+bin))});
  var rows=[],b;
  for(b=0;b<dmax;b+=bin){
    var lo=b,hi=b+bin,i,num=0,den=0;
    for(i=0;i<rd.length;i++){
      var o=Math.min(rd[i][1],hi)-Math.max(rd[i][0],lo);
      if(o>0){num+=o*rd[i][2];den+=o}
    }
    var mine=den>0?num/den:NaN;
    var rnum=0,rden=0;
    for(i=0;i<ref.length;i++){
      var o2=Math.min(ref[i][1],hi)-Math.max(ref[i][0],lo);
      if(o2>0){rnum+=o2*ref[i][2];rden+=o2}
    }
    var theirs=rden>0?rnum/rden:NaN;
    if(isFinite(mine)||isFinite(theirs))rows.push([lo,hi,mine,theirs]);
  }
  return rows;
}
function ldCalc(){
  var tbl=document.getElementById("ldtbl"); if(!tbl)return null;
  var rows=ldRows();
  if(!rows){setH("ldtbl","<tr><td class='mut'>本井还没有钻进数据（先到时效页填 d 指数/钻进数据表）</td></tr>");["ldCov","ldAvg","ldOverall","ldBad"].forEach(function(x){setT(x,"—")});setH("ldchart","");window._ldLast=null;return null}
  var ref=ldParseRef(gv0("ldRef"));
  var h="<tr><th>井段 m</th><th>本井 min/m</th><th>"+esc(gv0("ldName")||"参照")+" min/m</th><th>Δ% </th><th>评价</th></tr>",i,bad=0,wn=0,wd=0,rn=0,rd2=0,txt=[];
  for(i=0;i<rows.length;i++){
    var r=rows[i],dp=(isFinite(r[2])&&isFinite(r[3])&&r[3]>0)?(r[2]-r[3])/r[3]*100:NaN;
    var ev="—";
    if(isFinite(dp)){if(dp>=30){ev="<span class='warn'>明显偏慢</span>";bad++}else if(dp>10)ev="<span class='mut'>偏慢</span>";else if(dp<-10)ev="<span class='ok'>更快</span>";else ev="<span class='mut'>持平</span>"}
    else if(isFinite(r[2]))ev="<span class='mut'>无参照段</span>";
    if(isFinite(r[2])){wn+=r[2]*(r[1]-r[0]);wd+=(r[1]-r[0])}
    if(isFinite(r[3])){rn+=r[3]*(r[1]-r[0]);rd2+=(r[1]-r[0])}
    h+="<tr><td>"+r[0]+"~"+r[1]+"</td><td>"+(isFinite(r[2])?nf(r[2],1):"—")+"</td><td>"+(isFinite(r[3])?nf(r[3],1):"—")+"</td><td class='"+(isFinite(dp)&&dp>=30?"warn":"")+"'>"+(isFinite(dp)?nf(dp,0):"—")+"</td><td>"+ev+"</td></tr>";
    txt.push(r[0]+"~"+r[1]+"m：本井 "+(isFinite(r[2])?nf(r[2],1):"—")+" / 参照 "+(isFinite(r[3])?nf(r[3],1):"—")+" min/m"+(isFinite(dp)?"（Δ"+nf(dp,0)+"%）":""));
  }
  tbl.innerHTML=h;
  var covLo=rows[0][0],covHi=rows[rows.length-1][1];
  setT("ldCov",nf(covLo,0)+"~"+nf(covHi,0)+" m（"+rows.length+" 箱）");
  var wa=wd>0?wn/wd:NaN, ra=rd2>0?rn/rd2:NaN;
  setT("ldAvg",(isFinite(wa)?nf(wa,1):"—")+" / "+(isFinite(ra)?nf(ra,1):"—"));
  setT("ldOverall",(isFinite(wa)&&isFinite(ra)&&ra>0)?(wa<ra?("快 "+nf((ra-wa)/ra*100,0)+"%"):("慢 "+nf((wa-ra)/ra*100,0)+"%")):"—");
  setT("ldBad",nf(bad,0));
  // SVG 双色柱
  var wpx=Math.max(rows.length*44,240),hh=140,sc=0;
  rows.forEach(function(r){sc=Math.max(sc,isFinite(r[2])?r[2]:0,isFinite(r[3])?r[3]:0)});
  sc=Math.max(sc*1.15,1);
  var sv="<svg viewBox='0 0 "+(wpx+40)+" "+(hh+40)+"' width='100%' style='max-width:"+(wpx+40)+"px'>";
  for(i=0;i<rows.length;i++){
    var x=30+i*44,r2=rows[i];
    var hMine=isFinite(r2[2])?(hh-10)*(r2[2]/sc):0, hRef=isFinite(r2[3])?(hh-10)*(r2[3]/sc):0;
    sv+="<rect x='"+x+"' y='"+(hh-10-hRef)+"' width='16' height='"+hRef+"' fill='#9aa4b2'/>";
    sv+="<rect x='"+(x+18)+"' y='"+(hh-10-hMine)+"' width='16' height='"+hMine+"' fill='#3b82f6'/>";
    sv+="<text x='"+(x+17)+"' y='"+(hh+4)+"' font-size='9' text-anchor='middle'>"+r2[0]+"</text>";
  }
  sv+="<text x='2' y='10' font-size='9' fill='#9aa4b2'>■参照井</text><text x='2' y='22' font-size='9' fill='#3b82f6'>■本井</text>";
  sv+="</svg>";
  setH("ldchart",rows.length?sv:"");
  window._ldLast={txt:txt.join("\n"),bad:bad};
  return window._ldLast;
}
function ldCopy(){
  var q=window._ldLast||ldCalc(); if(!q){flash("ldflash","先生成");return}
  var p=document.createElement("textarea");p.value=q.txt;document.body.appendChild(p);p.select();
  try{document.execCommand("copy");flash("ldflash","已复制")}catch(e){flash("ldflash","复制失败，请手动选表")}
  setTimeout(function(){p.remove()},300);
}
function ldSave(){
  var q=window._ldLast||ldCalc(); if(!q){flash("ldflash","先生成");return}
  ledger("分层钻时对比",q.txt.replace(/\n/g,"；"));
  flash("ldflash","已记台账");
}

function pkSave(){
  var q=window._pkLast||pkCalc(); if(!q){flash("pkflash","先校核");return}
  ledger("压井储备","需备 "+nf(q.need,1)+" m³（系数 "+q.K+"），新配 "+nf(q.mix,1)+" m³，重晶石 "+nf(q.bar,1)+" t（"+nf(q.per,0)+" kg/m³）；罐容判定见卡");
  flash("pkflash","已记台账");
}

/* ③ so：泡油-浸泡解卡时间与复提负荷 */
var SO_T50={oil:1.0,surf:0.8,acid:0.7};
function soCalc(){
  var stuck=gv("soStuck"),seg=gv("soSeg"),perm=parseFloat(gv0("soPerm"))||5,dp=gv("soDp"),mc=gv("soMc"),od=gv("soOd"),wk=gv("soW"),ty=gv0("soType");
  if(!(stuck>0&&seg>0&&dp>0&&od>0&&wk>0)){setH("soVerd","<span class='mut'>检查输入</span>");window._soLast=null;return null}
  var t50=6*Math.pow(perm,-0.3)*(SO_T50[ty]||1);
  var tot=Math.min(2.5*t50,24);
  var Fd=dp*od*seg*mc/2000;                      // 压差力经验式 kN
  var above=wk*stuck;                            // 卡点以上浮重 kN
  var pull=above+Fd*0.5;
  setT("soT50",nf(t50,1)); setT("soTot",nf(tot,1)); setT("soFd",nf(Fd,0)); setT("soPull",nf(pull,0));
  var v="";
  if(tot>=24)v+="<div class='warn'>渗透率过低，浸泡理论时长超 24 h 上限——泡油难以奏效，考虑倒扣/震击联合或侧钻预案</div>";
  else if(above>0&&Fd>above*0.3)v+="<div class='warn'>压差力占上提负荷 "+nf(Fd*0.5/above*100,0)+"%，一次解卡负荷较高：先小排量活动钻具+间歇顶替，避免拉断</div>";
  else v+="<div class='ok'>压差力占比可控（"+nf(Fd*0.5/Math.max(above,1e-9)*100,0)+"%），按 "+nf(tot,1)+" h 分 2~3 次顶替泡油，每次后活动钻具</div>";
  if(ty==="acid")v+="<div class='mut'>酸溶性解卡液限碳酸盐岩地层，禁用于砂泥岩段（破坏井壁）；浸泡期间禁止大排量循环漏入产层。</div>";
  if(dp>=5)v+="<div class='mut'>Δp≥5 MPa 属强压差卡：泡油成功后下趟必须划眼修整泥饼，并复核泥浆密度是否过高。</div>";
  if(t50>6)v+="<div class='mut'>半衰期超 6 h：优先改用表面活性剂解卡液（×0.8 提速），比纯泡油可靠。</div>";
  setH("soVerd",v);
  window._soLast={t50:t50,tot:tot,Fd:Fd,pull:pull,above:above};
  return window._soLast;
}
function soSave(){
  var q=window._soLast||soCalc(); if(!q){flash("soflash","先估算");return}
  ledger("泡油解卡","卡点 "+gv("soStuck")+" m，浸泡 "+nf(q.tot,1)+" h，压差力 "+nf(q.Fd,0)+" kN，复提预期 "+nf(q.pull,0)+" kN");
  flash("soflash","已记台账");
}

/* ================= v28-20261209 ① sj2：起下钻水击压力筛查 ================= */
function sj2Calc(){
  var box=document.getElementById("sj2Verd"); if(!box)return null;
  var L=gv("sj2L"),rho=gv("sj2Rho"),pv=gv("sj2Pv"),cl=gv("sj2Cl"),v=gv("sj2V"),
      tub=gv("sj2Tub"),cap=gv("sj2Cap"),fg=gv("sj2Fg");
  if(!(L>0&&rho>0&&v>0&&cl>0)){flash("sj2flash","检查井深/密度/速度/间隙");return}
  var c=Math.max(900,1400-3*(42-cl));              /* 压力波速经验口径：间隙小→柔性大→波速低 */
  var T2=2*L/c;                                     /* 反射周期 s */
  /* Joukowsky 口径：Δp=ρ·c·Δv [Pa] → Δρ[kg/m³]=Δp/(g·L) → /1000 得 g/cm³ */
  function deF(dv){var dp=rho*1000*c*dv; return dp/(9.81*L)/1000/1000*1000;}
  var demd1=deF(v);                                  /* Δv=v 急停最保守口径 */
  var tFill=cap>0?tub/cap:1e9;                       /* 管内灌满时间 min */
  var vmax=0; for(var vv=0.1;vv<=1.5001;vv+=0.1){ if(deF(vv)<=Math.max(fg-rho,0.05)){vmax=vv;} else break; }
  var tbl="",i,vv2;
  for(i=0;i<15;i++){vv2=0.1+i*0.1;
    var e2=deF(vv2), over=(rho+e2)>fg, gray=over||vv2>vmax+1e-9;
    tbl+="<tr"+(gray?' style="color:#888;background:#f4f4f4"':"")+"><td>"+nf(vv2,1)+"</td><td>"+nf(e2,3)+"</td><td>"+nf(rho+e2,3)+"</td><td>"+(over?"超破裂线":"OK")+"</td></tr>";
  }
  var fillTip=(v*L>0&&L/v/60<tFill)?("；当前速度下通过全长仅 "+nf(L/v/60,1)+" min ＜ 管内灌满需 "+nf(tFill,1)+" min——灌浆跟不上，抽汲叠加瞬态项，必须分段停等灌浆"):"";
  var txt="波速 "+nf(c,0)+" m/s，反射周期 "+nf(T2,1)+" s（此时间内压力波未反射回井口，急停按全幅计）；"+
    nf(v,1)+" m/s 急停瞬态当量 ≈"+nf(demd1,3)+" g/cm³（叠加稳态激动后再核破裂线）；"+
    "安全速度上限（瞬态单项不超破裂余量）≈"+nf(vmax,1)+" m/s"+fillTip;
  box.innerHTML=txt;
  var th="<tr><th>管柱速度 m/s</th><th>瞬态当量 g/cm³</th><th>井底当量 g/cm³</th><th>判定</th></tr>";
  setH("sj2tbl",th+tbl);
  setT("sj2C",nf(c,0)); setT("sj2T",nf(T2,1)); setT("sj2Emd",nf(demd1,3)); setT("sj2Vmax",nf(vmax,1));
  window._sj2Last={c:c,T2:T2,demd:demd1,vmax:vmax};
  if(demd1>Math.max(fg-rho,0.05)*0.5)flash("sj2flash","瞬态项已超破裂余量一半——严控急停急启");
  return window._sj2Last;
}
function sj2Save(){
  var q=window._sj2Last||sj2Calc(); if(!q){flash("sj2flash","先筛查");return}
  ledger("水击筛查","L "+gv("sj2L")+" m，急停当量 "+nf(q.demd,3)+"，安全速度 ≤"+nf(q.vmax,1)+" m/s");
  flash("sj2flash","已记台账");
}


/* ============ v35 卡1：rv 起下钻速率-激动/抽汲双向窗（水力页） ============ */
function rvCalc(){
  var box=document.getElementById("rvVerd"); if(!box)return null;
  var dh=gv("rvDh"),cl=gv("rvCl"),rho=gv("rvRho"),pv=gv("rvPv"),yp=gv("rvYp"),
      L=gv("rvL"),tvd=gv("rvTvd"),fg=gv("rvFg"),col=gv("rvCol"),swk=gv("rvSwK");
  if(!(dh>cl&&rho>0&&L>0&&tvd>0)){flash("rvflash","检查 Dh>OD/密度/L/TVD");return null}
  if(!(swk>0&&swk<=1))swk=0.7;
  var A=0.7854*(dh*dh-cl*cl)/1e6;
  function eqAt(v){
    var va=v/A;
    var G=0.048*rho*va*va+300*yp/Math.max(L,1);
    var pS=G*L/1000+pv*va/250;
    return {va:va,eq:pS/(0.0098*tvd)};
  }
  var muPa=(pv>0?pv:30)*1e-3, dHyd=Math.max(dh-cl,1)/1000;
  var vLam=2100*muPa/(rho*1000*dHyd)*A;
  var dmax=Math.max(fg-rho,0);
  var umax=Math.max(rho-col,0)/swk;
  var vmax=0,vup=0,v;
  for(v=0.01;v<=1.2001;v+=0.01){ if(eqAt(v).eq<=dmax) vmax=Math.round(v*100)/100; }
  for(v=0.01;v<=1.2001;v+=0.01){ if(swk*eqAt(v).eq<=Math.max(rho-col,0)) vup=Math.round(v*100)/100; }
  /* 瞬态叠核：借 sj2 波速口径 */
  var c=Math.max(900,1400-3*Math.max(42-Math.max(dh-cl,1),0));
  var vchk=Math.max(vmax,0.05);
  var mg=(dmax-eqAt(vchk).eq)*0.0098*tvd*1e6/(rho*1000*c); /* Δv m/s */
  var h="<tr><th>管柱速度 m/min</th><th>m/s</th><th>上返 m/s</th><th>激动当量</th><th>底压当量</th><th>抽汲当量(×"+nf(swk,2)+")</th><th>低当量</th><th>判定</th></tr>";
  for(var vm=6;vm<=180.01;vm+=6){
    var v2=vm/60, d=eqAt(v2), bot=rho+d.eq, low=rho-swk*d.eq;
    var bad=bot>fg||low<col;
    var lam=(vLam>0&&v2>vLam)||d.va>=1.5;
    var tag=bot>fg?"超漏失":(low<col?"触坍塌":"OK");
    h+="<tr"+((bad||lam)?" style='color:#888;background:#f4f4f4'":"")+"><td>"+nf(vm,0)+"</td><td>"+nf(v2,2)+"</td><td>"+nf(d.va,2)+(lam?" <span class='warn'>超层流上限</span>":"")+"</td><td>"+nf(d.eq,3)+"</td><td>"+nf(bot,3)+"</td><td>"+nf(swk*d.eq,3)+"</td><td>"+nf(low,3)+"</td><td>"+tag+"</td></tr>";
  }
  setH("rvtbl","<table class='tbl'>"+h+"</table>");
  setT("rvVmax",vmax>0?nf(vmax*60,0):"—");
  setT("rvVup",vup>0?nf(vup*60,0):"—");
  setT("rvDmax",nf(dmax,3));
  setT("rvUmax",nf(umax,3));
  setT("rvMg",nf(mg,2)+" m/s");
  var txt="双向窗：最大下放 <b>"+nf(vmax*60,0)+" m/min</b>（激动当量限 "+nf(dmax,3)+"），最大上提 <b>"+nf(vup*60,0)+" m/min</b>（抽汲折减 "+nf(swk,2)+" 后保坍塌线 "+nf(col,2)+"）。";
  if(vmax<=0)txt+="<span class='warn'> 静置已贴漏失线（余量仅 "+nf(dmax,3)+"），先降密度/降 YP 再下管柱。</span>";
  else if(vmax*60<18)txt+="<span class='warn'> 下放窗 &lt;18 m/min（≈3 柱/min 强控），分段下放并坐岗观察返出。</span>";
  if(vup>0&&vup<vmax*0.7)txt+=" 上提侧受坍塌线约束更紧，起钻按 "+nf(vup*60,0)+" m/min 封顶并禁止长时段静止后猛提。";
  if(mg<0.3)txt+="<span class='warn'> 瞬态叠核余量仅相当于 Δv "+nf(mg,2)+" m/s——急停即超破裂余量，必须分段缓冲刹车（波速 "+nf(c,0)+" m/s 口径）。</span>";
  else txt+=" 瞬态叠核余量 Δv "+nf(mg,2)+" m/s，常规刹车可容纳，急停仍按 sj2 卡复核。";
  if(vLam>0&&vmax>vLam)txt+=" 注意：反解速度超环空层流上限（"+nf(vLam,2)+" m/s），灰显段当量式偏保守。";
  box.innerHTML=txt;
  window._rvLast={A:A,vmax:vmax,vup:vup,dmax:dmax,mg:mg,c:c};
  return window._rvLast;
}
function rvSave(){var q=window._rvLast||rvCalc();if(!q){flash("rvflash","先计算");return}
  ledger("起下钻双向窗","下放 ≤"+nf(q.vmax*60,0)+" m/min 上提 ≤"+nf(q.vup*60,0)+" m/min 瞬态余量 Δv "+nf(q.mg,2)+" m/s");
  flash("rvflash","已记台账");}

/* ④ sb：稳定器间距-正弦/螺旋屈曲筛查 */
function sbCalc(){
  var od=gv("sboD"),id0=gv("sboid"),sy=gv("sbSy")||620,dh=gv("sbDh"),rho=gv("sbRho")||1.2,wob=gv("sbWob")*9.81,inc=gv("sbInc")||0,span=gv("sbSpan")||28;
  var box=document.getElementById("sbVerd"); if(!box)return null;
  if(!(od>id0&&id0>0&&dh>od&&span>0)){setH("sbVerd","<span class='mut'>检查输入（井眼须大于钻杆）</span>");["sbQ","sbPsn","sbPhel","sbCrit"].forEach(function(x){setT(x,"—")});return null}
  var E=2.07e11, A=Math.PI/4*(Math.pow(od/1000,2)-Math.pow(id0/1000,2));
  var I=Math.PI/64*(Math.pow(od/1000,4)-Math.pow(id0/1000,4));   // m4
  var q=7850*A*9.81*(1-rho/7.85)/1000;                           // kN/m 浮重线密度
  var th=(90-inc)*Math.PI/180, sinT=Math.max(Math.sin(th),0.0175); // 与铅垂夹角，直井取 sin≈0.0175（井眼蜿蜒 1°量级）
  var dr=Math.max((dh-od)/2000,0.01);                            // 半径差 m
  var Psn=2*Math.PI*Math.PI*E*I/(span*span)/1000;                // kN 现间距正弦屈曲临界
  var Lb=Math.PI*Math.pow(4*E*I/(Math.max(q,1e-6)*sinT*dr),0.25);// m 屈曲半波长
  var Phel=Psn+Lb*q*0.3*sinT;                                    // kN 螺旋屈曲（摩擦修正 μ=0.3）
  var crit=span*Math.sqrt(Math.max(wob,1)/Math.max(Psn,1e-6));   // 使 Psn=WOB 的临界间距
  setT("sbQ",nf(q,3)); setT("sbPsn",nf(Psn,0)); setT("sbPhel",nf(Phel,0)); setT("sbCrit",nf(crit,1));
  var v;
  if(wob>=Psn)v="<div class='warn'>WOB "+nf(wob,0)+" kN ≥ 现间距正弦临界 "+nf(Psn,0)+" kN：稳定器间受压段已屈曲，交变弯曲疲劳速率倍增——减钻压或将间距缩至 "+nf(crit*0.8,0)+" m 以下</div>";
  else if(span<=crit*0.8)v="<div class='ok'>间距 "+span+" m ≤ 安全间距 "+nf(crit*0.8,1)+" m（临界 "+nf(crit,1)+" m 的 0.8 倍），该间距内不发生正弦屈曲</div>";
  else v="<div class='warn'>间距 "+span+" m 处于临界带（安全线 "+nf(crit*0.8,1)+" m，临界 "+nf(crit,1)+" m）：加密一档稳定器或控制 WOB ≤ "+nf(Psn*0.8,0)+" kN</div>";
  if(wob>=Phel*0.9)v+="<div class='warn'>WOB 已达螺旋临界 "+nf(Phel,0)+" kN 的 90%：锁死/自锁风险，必须减钻压并加密稳定器。</div>";
  if(inc>=60)v+="<div class='mut'>大斜度/水平段：主控项转为摩擦约束下的螺旋屈曲，Phel 口径误差增大，建议叠加延伸极限卡复核。</div>";
  if(crit<19)v+="<div class='mut'>临界间距已小于 2 立柱（≈19 m）：该组合本身体刚度过低，考虑加厚壁钻杆或钻铤过渡。</div>";
  setH("sbVerd",v);
  window._sbLast={q:q,Psn:Psn,Phel:Phel,crit:crit,Lb:Lb};
  return window._sbLast;
}
function sbReset(){
  var d={sboD:127,sboid:108,sbSy:620,sbDh:215.9,sbRho:1.2,sbWob:12,sbInc:0,sbSpan:28};
  for(var k in d)sv(k,d[k]); sbCalc();
}
function sbSave(){
  var q=window._sbLast||sbCalc(); if(!q){flash("sbflash","先筛查");return}
  ledger("稳定器屈曲筛查","Φ"+gv("sboD")+"/井眼"+gv("sbDh")+"，间距 "+gv("sbSpan")+" m，Psn "+nf(q.Psn,0)+" kN，临界间距 "+nf(q.crit,1)+" m，WOB "+gv("sbWob")+" t");
  flash("sbflash","已记台账");
}

/* ================= v21-20261209 四新卡 ================= */
/* ① iu：开窗侧钻铣窗段剩余强度 */
function iuCalc(){
  var box=document.getElementById("iuVerd"); if(!box)return null;
  var sy=gv("iuSy"),D=gv("iuOd"),t=gv("iuT"),eta=gv("iuEta"),L=gv("iuLen")||0,
      tvd=gv("iuTvd")||0,rho=gv("iuRho")||1.3,Pin=gv("iuPin"),Pext=gv("iuPext");
  if(!(sy>0&&D>0&&t>0&&eta>0&&eta<=1)){setH("iuVerd","<span class='mut'>检查输入（η 取 0~1）</span>");setT("iuTt","—");window._iuLast=null;return null}
  var tt=eta*t;                                   /* 剩余壁厚 mm */
  var k=1+0.5*Math.min(L/(Math.PI*D),1);          /* 开孔削弱系数（长/径近似） */
  var Pb0=0.875*sy*2*tt/D;                         /* Barlow 削壁 抗内压 */
  var Pb=Pb0/k;                                    /* 开孔折减 */
  var Pc=collapseAPI(D,tt,sy)*0.6;  /* API 5C3 分区式，以剩余壁厚 t′ 估算，×0.6 开孔折减 */ 
  var Si=1.125, pbAllow=Pb/Si;
  setT("iuTt",nf(tt,2));setT("iuPb",nf(Pb,1));setT("iuPc",nf(Pc,1));setT("iuK",nf(k,2));
  var vd="",hyd=0.0098*rho*tvd;
  var okPin=isFinite(Pin)?(pbAllow>=Pin):null;
  vd+="<div>"+(okPin===null?"<span class='mut'>未填预期内压，无法判内压工况</span>":(okPin?"<span class='ok'>内压工况合格：允许 "+nf(pbAllow,1)+" ≥ 预期 "+nf(Pin,1)+" MPa</span>":"<span class='warn'>内压工况不足：允许 "+nf(pbAllow,1)+" &lt; 预期 "+nf(Pin,1)+" MPa，窗口区需降压作业或下衬管补救</span>"))+"</div>";
  if(isFinite(Pext)&&Pext>0){var okPc=Pc>=Pext;
    vd+="<div>"+(okPc?"<span class='ok'>抗挤工况合格：Pc′ "+nf(Pc,1)+" ≥ 外挤 "+nf(Pext,1)+" MPa</span>":"<span class='warn'>抗挤不足：Pc′ "+nf(Pc,1)+" &lt; 外挤 "+nf(Pext,1)+" MPa，泄空/抽吸工况窗口区有失稳风险</span>")+"</div>";}
  vd+="<div class='mut'>窗口区泥浆液柱 "+nf(hyd,1)+" MPa（TVD "+nf(tvd,0)+" m）——开窗段水泥塞坐封与斜向器座封处应复核该处内压叠加</div>";
  vd+="<div class='mut'>η 为经验剩余壁厚比：开窗后建议以超声测厚/成像测井实测回填，η 每降 0.1 承压约同比降 10%</div>";
  setH("iuVerd",vd);
  window._iuLast={tt:tt,Pb:Pb,Pc:Pc,k:k,PbAllow:pbAllow,Pin:Pin,Pext:Pext};
  return window._iuLast;
}
function iuSave(){var q=window._iuLast||iuCalc();if(!q){flash("iuflash","先生成");return}
  ledger("开窗铣窗校核","窗口剩余壁厚 "+nf(q.tt,2)+" mm，剩余抗内压 "+nf(q.Pb,1)+" MPa（除Si后 "+nf(q.PbAllow,1)+"），剩余抗挤 "+nf(q.Pc,1)+" MPa，削弱系数 kθ "+nf(q.k,2));
  flash("iuflash","已记台账");
}

/* ================= v28-20261209 ④ tv：粘滑振动-转速窗口筛查 ================= */
function tvCalc(){
  var box=document.getElementById("tvVerd"); if(!box)return null;
  var L=gv("tvL"),od=gv("tvOd"),id0=gv("tvId"),Gg=gv("tvG")||79.3,ik=gv("tvIk")||1.0,
      rpm=gv("tvRpm"),tq=gv("tvTq"),zeta=gv("tvZeta")||0.05,S=gv("tvS")||0.7,
      sh=gv("tvSh");
  if(!(L>0&&od>id0&&rpm>0&&tq>0)){flash("tvflash","检查井深/管径/转速/扭矩");return null}
  if(!(sh>0)&&window._rpLast&&window._rpLast.sh3>0)sh=window._rpLast.sh3; /* rp 卡水力份额 % 自动带 */
  var shF=(sh>0?sh:50)/100;
  var ct=3200*Math.sqrt((Gg/79.3)*ik);               /* 扭转波速 m/s */
  var fn=ct/(4*L);                                    /* 一阶固有频率 Hz */
  var fr=rpm/60;
  var margin=Math.abs(fn-fr)/fn;
  var inBand=margin<=2*zeta;
  var R=S*(tq/20)*(1-Math.min(shF,0.95));
  var risk=R>=1.0?"高":R>=0.6?"关注":"低";
  var loWin=fn*60*1.15, hiRpm=180;
  var tbl="<tr><th>转速 rpm</th><th>转频 Hz</th><th>避让裕度</th><th>状态</th></tr>";
  for(var r0=30;r0<=180;r0+=10){
    var f0=r0/60,mg=Math.abs(fn-f0)/fn,ib=mg<=2*zeta;
    tbl+="<tr"+(ib?' style="color:#888;background:#f4f4f4"':"")+"><td>"+r0+"</td><td>"+nf(f0,2)+"</td><td>"+nf(mg*100,0)+"%</td><td>"+(ib?"共振带":"OK")+"</td></tr>";
  }
  setH("tvtbl",tbl);
  var txt="一阶固有 "+nf(fn,2)+" Hz（"+nf(fn*60,0)+" rpm 当量），当前 "+nf(fr,2)+" Hz，避让裕度 "+nf(margin*100,0)+"%"+
    (inBand?"——落入共振带（≤2ζ），快速通过或改转速":"" )+
    "；粘滑风险 "+nf(R,2)+"（"+risk+"）"+
    (R>=1.0?"：建议转速提到 ≥"+nf(loWin,0)+" rpm 越过共振带，同步降 WOB、提排量净化井底；持续粘滑将加速 fp 卡弯曲疲劳累积":
     R>=0.6?"：关注档——随钻扭矩波动若 >30% 按高风险处置":"：低风险")+"。";
  box.innerHTML=txt;
  setT("tvFn",nf(fn,2)); setT("tvFr",nf(fr,2)); setT("tvMargin",nf(margin*100,0)+"%"); setT("tvRisk",nf(R,2)+"（"+risk+"）");
  window._tvLast={fn:fn,fr:fr,margin:margin,R:R,risk:risk};
  if(inBand)flash("tvflash","当前转速在扭转共振带内");
  return window._tvLast;
}
function tvSave(){
  var q=window._tvLast||tvCalc(); if(!q){flash("tvflash","先筛查");return}
  ledger("粘滑振动筛查","fn "+nf(q.fn,2)+" Hz，当前转频 "+nf(q.fr,2)+" Hz，风险 "+nf(q.R,2)+"（"+q.risk+"）");
  flash("tvflash","已记台账");
}

/* ================= v29-20261209 ① tl：节流阀开度-套压响应筛查 ================= */
function tlCalc(){
  var box=document.getElementById("tlVerd"); if(!box)return null;
  var sicp=gv("tlSicp"),pt=gv("tlTarget"),kq=gv("tlKq"),Q=gv("tlQ"),
      pf=gv("tlPfull"),qm=gv("tlQmax"),rho=gv("tlRho"),shoe=gv("tlShoe");
  if(!(sicp>0&&Q>0&&pf>0&&qm>Q&&rho>0&&shoe>0)){flash("tlflash","检查：SICP/排量/全开压降需 Qmax>Q");return null}
  if(!(pt>=0))pt=0;
  var a=1.6;                                          /* 针型阀开度指数经验值 */
  var emd=rho+pt/(0.0098*shoe);   /* 鞋处当量密度（目标套压 + 静液柱） */
  function openAt(dP){                                 /* 反解开度：ΔP=Pfull·(Q/(Qmax·x^a))² */
    var ratio=Math.sqrt(pf/Math.max(dP,1e-4));         /* =Q/(Qmax·x^a) 的倒数 */
    var x=ratio*Q/qm;                                  /* =x^a */
    return Math.pow(x,1/a);
  }
  var need=Math.max(sicp-pt,0.05);                     /* 当前需阀压降 */
  var open=need<=0?1:openAt(need);
  function capAt(x){return qm*Math.pow(Math.min(Math.max(x,0.02),1),a)}
  var rows,x0,guard,pc;
  rows="";pc=sicp;x0=Math.min(Math.max(open,0.05),1);guard=0;
  while(pc>pt+0.049&&guard<14){
    var xx=Math.min(x0,1);
    var dP=pf*Math.pow(Q/(qm*Math.pow(Math.max(xx,0.02),a)),2);
    var plat=Math.max(pc-Math.max(dP*0.5,0.5),pt);
    var cap=capAt(xx);
    rows+="<tr"+(kq>cap*0.8?' style="color:#888;background:#f4f4f4"':"")+"><td>"+nf(xx*100,0)+"%</td><td>"+nf(dP,2)+"</td><td>"+nf(plat,1)+"</td><td>"+nf(cap,1)+"</td><td>"+(kq>cap*0.8?"通流偏紧":"OK")+"</td></tr>";
    pc=plat; x0=x0+0.10; guard++;
    if(dP>sicp*3)break;
  }
  var steps=guard;
  rows="<tr><th>开度</th><th>该开度阀压降 MPa</th><th>套压平台 MPa</th><th>通流能力 L/s</th><th>溢流核对</th></tr>"+rows;
  setH("tltbl",rows);
  var tight=kq>capAt(open);
  var txt="返出 "+nf(Q,0)+" L/s 下，把套压从 "+nf(sicp,1)+" 控到 "+nf(pt,1)+" MPa 需开度 ≈"+nf(open*100,0)+"%"+
    (tight?"——该开度通流能力 "+nf(capAt(open),1)+" L/s 已贴近返出速率 "+nf(kq,1)+" L/s：套压压不住且阀芯冲蚀加剧，应提前提高压井液密度卸载套压或双阀串联":"")+
    "；鞋处以目标套压控制的合压当量 "+nf(emd,3)+" g/cm³"+
    (emd>1.70?"——超常见破裂当量参考线，禁止靠憋套压控井，走加重":"（余量正常）")+
    "；降压阶梯 "+steps+" 步。";
  box.innerHTML=txt;
  setT("tlNeed",nf(need,2)); setT("tlOpen",nf(open*100,0)); setT("tlEmd",nf(emd,3)); setT("tlSteps",steps);
  window._tlLast={need:need,open:open,emd:emd,steps:steps,tight:tight};
  if(tight)flash("tlflash","当前开度通流偏紧");
  return window._tlLast;
}
function tlSave(){
  var q=window._tlLast||tlCalc(); if(!q){flash("tlflash","先筛查");return}
  ledger("节流开度筛查","需开度 "+nf(q.open*100,0)+"%，鞋处当量 "+nf(q.emd,3)+"，阶梯 "+q.steps+" 步");
  flash("tlflash","已记台账");
}

/* ================= v29-20261209 ③ td：固井顶替动态监测判读 ================= */
function tdParse(s){
  var out=[];
  String(s||"").split(/[\n;]+/).forEach(function(p){
    p=p.trim(); if(!p)return;
    var m=p.split(/[:,\s]+/).filter(function(t){return t!==""});
    if(m.length<2)return;
    var v=parseFloat(m[0]),r=parseFloat(m[1]),c=m.length>2?parseFloat(m[2]):NaN;
    if(isFinite(v)&&isFinite(r))out.push({v:v,rho:r,c:c});
  });
  out.sort(function(a,b){return a.v-b.v});
  return out;
}
function tdCalc(){
  var box=document.getElementById("tdVerd"); if(!box)return null;
  var r0=gv("tdRho0"),r1=gv("tdRho1"),c0=gv("tdC0"),c1=gv("tdC1"),
      ann=gv("tdAnn"),Q=gv("tdQ"),tol=gv("tdTol"),seg=gv("tdSeg");
  var seq=tdParse((document.getElementById("tdSeq")||{}).value||"");
  if(!(r1>r0&&ann>0&&seg>0)){flash("tdflash","检查：目标密度需大于基线/环空容积/段长");return null}
  if(!(tol>0))tol=0.06;
  if(seq.length<3){box.innerHTML="监测序列不足 3 点——按「泵入体积:出口密度:电导率」每行一点录入后即可判读（密度与电导率双路互证）。";setH("tdtbl","");setT("tdMix","—");setT("tdPre","—");setT("tdHit","—");setT("tdShape","—");window._tdLast=null;return null}
  var lo=r0+tol,hi=r1-tol;
  var mixV=0,hitV=NaN,preV=NaN,shape="";
  var dVol=Math.max(seq[seq.length-1].v-seq[0].v,1e-6);
  for(var i=1;i<seq.length;i++){
    var a=seq[i-1],b=seq[i],dv=b.v-a.v;
    var rm=(a.rho+b.rho)/2;
    if(rm>lo&&rm<hi)mixV+=dv;
    if(isNaN(hitV)&&b.rho>=r1-tol*0.5)hitV=b.v;
    if(isNaN(preV)&&isFinite(b.c)&&isFinite(c0)&&c0>c1&&b.c<=c1+(c0-c1)*0.25&&isFinite(a.c)&&a.c>c1+(c0-c1)*0.25)preV=a.v+(b.v-a.v)*0.5;
  }
  /* 曲线形态判别 */
  var mixPct=mixV/dVol*100;
  var overshoot=false,fallback=false;
  for(var i2=1;i2<seq.length-1;i2++){
    if(seq[i2].rho>r1&&seq[i2+1].rho<seq[i2].rho-tol)fallback=true;
    if(seq[i2].rho>r1+tol)overshoot=true;
  }
  if(fallback)shape="反超回落（窜槽返吐特征）";
  else if(mixPct>15)shape="宽混浆段（通道流嫌疑）";
  else if(!isNaN(preV)&&preV<hitV)shape="前置先行、浆前清晰";
  else shape="阶梯正常";
  var mixLen=mixV/ann*seg;
  var rows="<tr><th>泵入体积 m³</th><th>出口密度</th><th>电导率</th><th>阶段判读</th></tr>";
  seq.forEach(function(x){
    var ph=x.rho<=lo?"原浆":(x.rho>=hi?"水泥浆":"混浆");
    rows+="<tr"+(ph==="混浆"?' style="background:#fff7e0"':"")+"><td>"+nf(x.v,1)+"</td><td>"+nf(x.rho,3)+"</td><td>"+(isFinite(x.c)?nf(x.c,1):"—")+"</td><td>"+ph+"</td></tr>";
  });
  setH("tdtbl",rows);
  var txt="混浆段体积 "+nf(mixV,1)+" m³（占总返出 "+nf(mixPct,0)+"%），折算混浆段长 ≈"+nf(mixLen,0)+" m；"+
    (isNaN(preV)?"电导率拐点未捕捉（未录电导率或前置非低导）":"前置液约在 "+nf(preV,1)+" m³ 返出")+
    (isNaN(hitV)?"，水泥浆达标点未出现（顶替未完或密度未上来）":"，浆前达标在 "+nf(hitV,1)+" m³")+
    "；形态判读："+shape;
  if(mixPct>15)txt+="——混浆偏宽，优先核对排量是否低于紊流临界（cemAdd 卡 Qcrit）与套管居中度，末端若仍宽段混浆考虑补救挤注";
  if(fallback)txt+="——密度反超后回落为窜槽返吐特征，候凝期按 bk 卡保持井口回压并加密池面观察";
  txt+="。";
  box.innerHTML=txt;
  setT("tdMix",nf(mixLen,0)); setT("tdPre",isNaN(preV)?"—":nf(preV,1)); setT("tdHit",isNaN(hitV)?"—":nf(hitV,1)); setT("tdShape",shape);
  window._tdLast={mixV:mixV,mixLen:mixLen,mixPct:mixPct,preV:preV,hitV:hitV,shape:shape};
  if(mixPct>15||fallback)flash("tdflash","顶替曲线异常，见判读");
  return window._tdLast;
}
function tdSave(){
  var q=window._tdLast||tdCalc(); if(!q){flash("tdflash","先录入序列判读");return}
  ledger("顶替动态监测","混浆 "+nf(q.mixV,1)+" m³/"+nf(q.mixPct,0)+"%，形态「"+q.shape+"」");
  flash("tdflash","已记台账");
}

/* ================= v29-20261209 ④ dr：每日参数漂移检测 ================= */
function drNorm(x,qref){
  var mt=Number(x.rop),q=Number(x.flow);
  if(!(mt>0))return NaN;
  var base=60/mt;                                       /* m/h */
  if(qref>0&&q>0&&Math.abs(q-qref)>1e-6)base=base*Math.pow(qref/q,2);
  return base;
}
function drCalc(){
  var box=document.getElementById("drVerd"); if(!box)return null;
  var rd=(W()&&W().rd)||[],nb=Math.max(gv("drBase")||5,3),nw=Math.max(gv("drWin")||4,2),
      qref=gv("drQref"),th=gv("drTh");
  if(!(th>0))th=12;
  if(rd.length<nb+nw){box.innerHTML="rd 表数据不足（需 ≥ 基准窗+漂移窗 ="+(nb+nw)+" 行）——先到时效页录入钻进参数。";setH("drtbl","");setT("drRef","—");setT("drNow","—");setT("drPct","—");setT("drRun","—");window._drLast=null;return null}
  if(!(qref>0))qref=(function(){for(var i=0;i<rd.length;i++){var q=Number(rd[i].flow);if(q>0)return q}return 0})();
  var nrm=rd.map(function(x){return drNorm(x,qref)});
  var refv=0,rc=0;
  for(var i=0;i<nb;i++)if(isFinite(nrm[i])){refv+=nrm[i];rc++}
  if(!rc){box.innerHTML="基准窗内无有效 rop——检查 rd 钻时列。";return null}
  refv=refv/rc;
  var rows="<tr><th>#</th><th>中点深度 m</th><th>米钻时 min/m</th><th>排量 L/s</th><th>归一机速 m/h</th><th>窗均值</th><th>漂移 %</th></tr>";
  var winVals=[],pctSeries=[],runBad=0,maxRun=0,lastPct=NaN,lastWin=NaN;
  for(var j=nb;j<rd.length;j++){
    var s=Math.max(j-nw+1,0),ws=0,wc=0;
    for(var k=s;k<=j;k++)if(isFinite(nrm[k])){ws+=nrm[k];wc++}
    if(!wc)continue;
    var wm=ws/wc,pct=(wm/refv-1)*100;
    pctSeries.push(pct);lastPct=pct;lastWin=wm;
    if(pct<-th){runBad++;if(runBad>maxRun)maxRun=runBad}else runBad=0;
    rows+="<tr"+(pct<-th?' style="background:#ffecec"':(pct>th?' style="background:#eafbef"':""))+"><td>"+(j+1)+"</td><td>"+nf(Number(rd[j].dep),0)+"</td><td>"+nf(Number(rd[j].rop),1)+"</td><td>"+(Number(rd[j].flow)>0?nf(Number(rd[j].flow),1):"—")+"</td><td>"+(isFinite(nrm[j])?nf(nrm[j],1):"—")+"</td><td>"+nf(wm,1)+"</td><td>"+nf(pct,1)+"</td></tr>";
  }
  setH("drtbl",rows);
  var txt="排量归一基准 Qref="+(qref>0?nf(qref,1)+" L/s":"未取到")+"，基准机速 "+nf(refv,1)+" m/h；当前窗 "+(isFinite(lastWin)?nf(lastWin,1):"—")+" m/h，漂移 "+(isFinite(lastPct)?nf(lastPct,1):"—")+"%（阈值 ±"+nf(th,0)+"%）";
  if(maxRun>=3)txt+="——连续 "+maxRun+" 窗机速下滑超阈值：判渐进漂移，先查钻头磨损（bl 台账 IADC 对照）与井底清洁（ec/cln 卡返速与床高），再核地层可钻性变化";
  else if(isFinite(lastPct)&&lastPct>th)txt+="——末窗机速抬升超阈值：核对是否换钻头/岩性变软，属正常则重置基准窗（改小 drBase 起点段）";
  else txt+="——未触发渐进漂移，保持监测";
  txt+="。本卡只归一排排量，钻压/转速差异会进残差，判读时对照 rd 钻压列。";
  box.innerHTML=txt;
  setT("drRef",nf(refv,1)); setT("drNow",isFinite(lastWin)?nf(lastWin,1):"—"); setT("drPct",isFinite(lastPct)?nf(lastPct,1):"—"); setT("drRun",maxRun);
  window._drLast={ref:refv,now:lastWin,pct:lastPct,run:maxRun,qref:qref};
  if(maxRun>=3)flash("drflash","检出渐进漂移");
  return window._drLast;
}
function drSave(){
  var q=window._drLast||drCalc(); if(!q){flash("drflash","先检测");return}
  ledger("参数漂移检测","基准 "+nf(q.ref,1)+" m/h，末窗漂移 "+nf(q.pct,1)+"%，连续劣化 "+q.run+" 窗");
  flash("drflash","已记台账");
}

/* ② wf：卡点-中和点交叉复核 */
function wfCalc(){
  var box=document.getElementById("wfVerd"); if(!box)return null;
  var se=window._ppLast||null, st=(typeof lastSt!=="undefined"&&lastSt)?lastSt:null;
  var e1=document.getElementById("wfStuck"),e2=document.getElementById("wfNeutral"),e3=document.getElementById("wfBit");
  if(st&&isFinite(st.L)&&e1&&document.activeElement!==e1)e1.value=nf(st.L,0);
  if(se&&isFinite(se.nj)&&se.nj!==null&&e2&&document.activeElement!==e2)e2.value=nf(se.nj,0);
  var sw=gv("wfStuck"),nw=gv("wfNeutral"),bit=gv("wfBit"),col=gv0("wfCollar")==="1";
  if(!(sw>0)||!(nw>0)){setH("wfVerd","<span class='mut'>需卡点与中和点两个深度（先在伸长法卡点卡、单根页中和点各算一次自动带入）</span>");setT("wfDelta","—");window._wfLast=null;return null}
  var delta=sw-nw;
  setT("wfDelta",nf(delta,0));
  setT("wfMid",nf(Math.abs(delta),0));
  var above=delta<0;   /* 卡点深度小=更浅=在中和点以上 */
  setT("wfPos",above?"上（受拉区）":"下（受压区）");
  var vd="";
  if(Math.abs(delta)<50){
    vd+="<div class='warn'>卡点≈中和点（|Δ|&lt;50 m）：该段轴向应力交变幅最大，解卡操作叠加疲劳，解卡后必入疲劳台账（强度页 fp 卡）抽检</div>";
  }else if(above){
    vd+="<div class='ok'>卡点在中和点以上 "+nf(Math.abs(delta),0)+" m（受拉区）：征状指向滤饼压差卡/键槽卡，提拉通常可活动。处置以泡油+浸泡+上下活动为主；注意卡段已处受拉，解卡提拉吨数叠加后接近屈服，逐次递增勿硬提</div>";
  }else{
    vd+="<div class='warn'>卡点在中和点以下 "+nf(Math.abs(delta),0)+" m（受压区）：指向沉砂/泥包/井壁坍塌埋卡。禁用大吨位硬提（受压段易屈曲自锁加重），以循环、倒划眼、逐步清除床体为主</div>";
  }
  if(col)vd+="<div class='mut'>勾选“含钻铤”：伸长法按纯钻杆截面积算的卡点偏浅，卡点实际更靠下（钻铤截面积大、伸长小），复核时把卡点向深修正或改用测卡仪</div>";
  if(isFinite(bit)&&bit>0){
    if(bit>sw)vd+="<div class='mut'>钻头/鱼尾 "+nf(bit,0)+" m 在卡点 "+nf(sw,0)+" m 以下 "+nf(bit-sw,0)+" m——被卡段以下管柱长度即空井段，泡油段塞体积按此环空计（用解卡液卡）</div>";
    else vd+="<div class='warn'>钻头位置浅于卡点？检查卡点/井深输入（卡点不应浅于井底以下，除非测卡仪多卡点）</div>";
  }
  setH("wfVerd",vd);
  window._wfLast={stuck:sw,neutral:nw,delta:delta,above:above,bit:bit};
  return window._wfLast;
}
function wfSave(){var q=window._wfLast||wfCalc();if(!q){flash("wfflash","先复核");return}
  ledger("卡点-中和点复核","卡点 "+nf(q.stuck,0)+" m / 中和点 "+nf(q.neutral,0)+" m / Δ "+nf(q.delta,0)+" m（"+(q.above?"卡点在中点以上·受拉":q.above===false?"卡点在中点以下·受压":"贴近")+"）");
  flash("wfflash","已记台账");
}

/* ③ ms：ECD-排量敏感性 */
function msScan(Lh,D,d,PV,YP,rho,tvd,Qa){
  var de=(D-d)/1000, area=Math.PI/4*(Math.pow(D/1000,2)-Math.pow(d/1000,2)), mu=PV*0.001;
  var v=Qa/1000/area, Re=rho*v*de/mu;
  var g=48*mu*v/(de*de)+2*YP/de; if(Re>=2100)g=48*mu*v/(de*de)*0.55+2*YP/de*0.8;
  var pAnn=g*Lh/1e6, ecd=rho+pAnn/(0.0098*tvd);
  return {v:v,ecd:ecd,pAnn:pAnn};
}
function msCalc(){
  var tbl=document.getElementById("mstbl"),chart=document.getElementById("mschart"); if(!tbl)return null;
  var use=gv0("msUse")==="1";
  var Lh,D,d,PV,YP,rho,tvd,fg;
  if(use&&window._ecLast){
    Lh=gv("ecLh");D=gv("ecD");d=gv("ecDo");PV=gv("ecPv");YP=gv("ecYp");rho=gv("ecRho");tvd=gv("ecTvd");fg=gv("ecFg");
  }else{
    Lh=gv("msLh");D=gv("msD");d=gv("msDo");PV=gv("msPv");YP=gv("msYp");rho=gv("msRho");tvd=gv("msTvd");fg=gv("msFg");
  }
  var Qmin=gv("msQmin"),Qmax=gv("msQmax"),N=Math.round(gv("msN"))||8;
  if(!(D>d&&d>0&&Qmin>0&&Qmax>Qmin&&rho>0&&tvd>0)){setH("msVerd","<span class='mut'>检查输入（排量区间/几何/密度）</span>");tbl.innerHTML="";if(chart)chart.innerHTML="";window._msLast=null;return null}
  var pts=[],i;
  for(i=0;i<N;i++){var Q=Qmin+(Qmax-Qmin)*(N===1?0:i/(N-1));var r=msScan(Lh||0,D,d,PV||1,YP||0,rho,tvd,Q);r.Q=Q;pts.push(r)}
  var h="<tr><th>排量 L/s</th><th>返速 m/s</th><th>环空压耗 MPa</th><th>ECD g/cm³</th><th>携带</th><th>承压</th></tr>";
  var lowCarry=null,hiPress=null;
  pts.forEach(function(r){
    var carry=r.v>=0.5, press=!isFinite(fg)||fg<=0?true:(r.ecd<=fg-0.05);
    if(carry&&lowCarry===null)lowCarry=r;
    if(press)hiPress=r;
    h+="<tr><td>"+nf(r.Q,1)+"</td><td>"+nf(r.v,2)+"</td><td>"+nf(r.pAnn,2)+"</td><td class='"+(press?"":"warn")+"'>"+nf(r.ecd,3)+"</td>"
     +"<td>"+(carry?"<span class='ok'>好</span>":"<span class='mut'>偏低</span>")+"</td>"
     +"<td>"+(press?"<span class='ok'>安全</span>":"<span class='warn'>超漏失</span>")+"</td></tr>";
  });
  tbl.innerHTML=h;
  var vd="";
  if(lowCarry&&hiPress){
    if(lowCarry.Q<=hiPress.Q)vd+="<div class='ok'>合格排量窗 "+nf(lowCarry.Q,1)+"~"+nf(hiPress.Q,1)+" L/s（下限=返速≥0.5，上限=ECD≤漏失线−0.05）；建议取窗内偏下限 "+nf((lowCarry.Q+Math.min(hiPress.Q,lowCarry.Q*1.5))/2,1)+" L/s 兼顾携岩与低压耗</div>";
    else vd+="<div class='warn'>无合格窗：返速达标最低排量 "+nf(lowCarry.Q,1)+" L/s 已超过承压上限 "+nf(hiPress.Q,1)+" L/s——需提高粘切（提 YP 降返速需求）或降低漏失风险（降密度/堵漏）或扩容眼型</div>";
  }else if(!lowCarry)vd+="<div class='mut'>扫描区间内返速均未达 0.5 m/s——上限排量仍不足，需扩大扫描上限或提高携岩能力</div>";
  else vd+="<div class='mut'>扫描区间内 ECD 全程安全——承压上限在扫描区外，可上调上限继续扫描确认</div>";
  if(isFinite(fg)&&fg>0)vd+="<div class='mut'>漏失线 "+nf(fg,2)+" g/cm³；ECD 抬升自 "+nf(pts[0].ecd,3)+"（@"+nf(pts[0].Q,0)+"）到 "+nf(pts[pts.length-1].ecd,3)+"（@"+nf(pts[pts.length-1].Q,0)+"）</div>";
  setH("msVerd",vd);
  if(chart){
    var W0=560,H0=240,pad=42,emax=Math.max.apply(null,pts.map(function(x){return x.ecd})),
        emin=Math.min.apply(null,pts.map(function(x){return x.ecd}));
    if(isFinite(fg)&&fg>0){emax=Math.max(emax,fg+0.02);emin=Math.min(emin,fg-0.02)}
    if(emax-emin<0.02){emax+=0.02;emin-=0.02}
    var qmax=Qmax,qmin=Qmin;
    function X(q){return pad+(q-qmin)/(qmax-qmin)*(W0-pad-12)}
    function Y(e){return H0-pad-(e-emin)/(emax-emin)*(H0-pad-20)}
    var path="",dots="";
    pts.forEach(function(r,i){path+=(i?"L":"M")+X(r.Q).toFixed(1)+" "+Y(r.ecd).toFixed(1)+" ";dots+="<circle cx='"+X(r.Q).toFixed(1)+"' cy='"+Y(r.ecd).toFixed(1)+"' r='3' fill='#2b6cb0'/>"});
    var svg="<svg width='"+W0+"' height='"+H0+"' style='background:#fff;border:1px solid #ddd'>";
    if(isFinite(fg)&&fg>0){var yf=Y(fg);svg+="<line x1='"+pad+"' y1='"+yf.toFixed(1)+"' x2='"+(W0-12)+"' y2='"+yf.toFixed(1)+"' stroke='#c0392b' stroke-dasharray='5 4'/><text x='"+(pad+3)+"' y='"+(yf-4).toFixed(1)+"' fill='#c0392b' font-size='11'>漏失线 "+nf(fg,2)+"</text>";
      var yw=Y(fg-0.05);svg+="<rect x='"+pad+"' y='"+Y(emax).toFixed(1)+"' width='"+(W0-pad-12)+"' height='"+(yw-Y(emax)).toFixed(1)+"' fill='#2f855a' opacity='0.10'/>";}
    svg+="<path d='"+path+"' fill='none' stroke='#2b6cb0' stroke-width='2'/>"+dots;
    svg+="<text x='"+pad+"' y='"+(H0-8)+"' font-size='11' fill='#555'>排量 "+nf(qmin,0)+"→"+nf(qmax,0)+" L/s ｜ 纵轴 ECD "+nf(emin,2)+"~"+nf(emax,2)+"</text></svg>";
    chart.innerHTML=svg;
  }
  window._msLast={pts:pts,low:lowCarry,hi:hiPress,fg:fg};
  return window._msLast;
}
function msSave(){var q=window._msLast||msCalc();if(!q){flash("msflash","先生成");return}
  var note="扫描 "+q.pts.length+" 点，合格窗 "+(q.low&&q.hi&&q.low.Q<=q.hi.Q?(nf(q.low.Q,1)+"~"+nf(q.hi.Q,1)+" L/s"):"无（需改流变/眼型）");
  ledger("ECD排量敏感性",note);flash("msflash","已记台账");
}

/* ④ ls：井史大事记时间轴 */
function lsCalc(){
  var box=document.getElementById("lstl"); if(!box)return null;
  var w=W(),from=gv0("lsFrom"),to=gv0("lsTo"),withLed=gv0("lsLedger")==="1";
  function inR(d){if(!d)return false;if(from&&d<from)return false;if(to&&d>to)return false;return true}
  var ev=[];
  /* 井基本参数：开钻占位（无日期则跳） */
  /* 班报 bb：首末进尺日 + 每日里程碑（首次钻至新最大深度） */
  var bb=(w.bb||[]).filter(function(x){return x.date&&inR(x.date)}).slice().sort(function(a,b){return a.date<b.date?-1:1});
  if(bb.length){
    ev.push({d:bb[0].date,tag:"初录班报",txt:"首日班报，井深 "+nf(bb[0].end,0)+" m",lv:0});
    var maxD=0;
    bb.forEach(function(x){if(x.end>maxD){maxD=x.end}});
    ev.push({d:bb[bb.length-1].date,tag:"末录班报",txt:"末日班报，井深 "+nf(bb[bb.length-1].end,0)+" m",lv:0});
  }
  /* 复杂情况 fz */
  var fz=(w.fz||[]).filter(function(x){return x.date&&inR(x.date)}).slice().sort(function(a,b){return a.date<b.date?-1:1});
  fz.forEach(function(x){ev.push({d:x.date,tag:"复杂",txt:(FZ_TY[x.type]||x.type)+" @"+nf(x.depth,0)+" m，损失 "+nf(x.hours,1)+" h"+(x.state==="ok"?"（已闭环）":"（未闭环）"),lv:2})});
  /* 作业中断 tr 按日汇总≥30min */
  var trMap={};(w.tr||[]).forEach(function(x){var d=(x.date&&String(x.date).slice(0,10))||((x.t||"").slice(0,10));if(d&&inR(d)){trMap[d]=(trMap[d]||0)+(x.min||0)}});
  Object.keys(trMap).sort().forEach(function(d){if(trMap[d]>=30)ev.push({d:d,tag:"中断",txt:"当日中断合计 "+nf(trMap[d],0)+" min",lv:1})});
  /* 钻进 rd 首末深度（无日期，挂到区间末尾提示） */
  var rd=(w.rd||[]).filter(function(x){return isFinite(x.dep)});
  /* 台账事件 */
  var nLed=0;
  if(withLed){(w.ledgers||[]).forEach(function(r){var d=(r.t||"").slice(0,10);if(inR(d)){ev.push({d:d,tag:r.type,txt:r.detail,lv:1});nLed++}})}
  /* 归并同日 */
  var byDay={};
  ev.sort(function(a,b){return a.d<b.d?-1:a.d>b.d?1:0});
  var days=[];
  ev.forEach(function(e){if(!byDay[e.d]){byDay[e.d]={d:e.d,items:[]};days.push(byDay[e.d])}byDay[e.d].items.push(e)});
  setT("lsCount",String(days.length)+" 天 / "+ev.length+" 项");
  var st="班报 "+bb.length+" 班｜复杂 "+fz.length+" 条｜中断日 "+Object.keys(trMap).filter(function(d){return trMap[d]>=30}).length+" 天";
  if(withLed)st+="｜台账事件 "+nLed+" 条";
  st+="｜钻进记录 "+rd.length+" 行（深度 "+(rd.length?nf(Math.min.apply(null,rd.map(function(x){return x.dep})),0)+"~"+nf(Math.max.apply(null,rd.map(function(x){return x.dep})),0)+" m":"—")+"）";
  setH("lsStat",st);
  if(!days.length){box.innerHTML="<div class='rbox mut'>该区间无里程碑：先录入班报/复杂/中断，或放宽日期区间</div>";setH("lsText","");document.getElementById("lsText").style.display="none";window._lsLast=null;return null}
  var html="<div style='border-left:3px solid #2b6cb0;padding-left:14px'>",txtLines=["【"+w.name+" 井史大事记 "+(from||"起")+"~"+(to||"今")+"】"];
  days.forEach(function(day){
    var maxLv=Math.max.apply(null,day.items.map(function(x){return x.lv}));
    var col=maxLv>=2?"#c0392b":maxLv>=1?"#c77b00":"#2b6cb0";
    html+="<div style='margin-bottom:10px;position:relative'><span style='position:absolute;left:-21px;top:3px;width:9px;height:9px;border-radius:50%;background:"+col+"'></span>"
      +"<b>"+day.d+"</b> ";
    html+=day.items.map(function(it){return "<span class='mut'>["+esc(it.tag)+"]</span> "+esc(it.txt)+"</span>"}).join("<br>");
    html+="</div>";
    day.items.forEach(function(it){txtLines.push(day.d+" ["+it.tag+"] "+it.txt)});
  });
  html+="</div>";
  box.innerHTML=html;
  var txt=txtLines.join("\n");
  var pre=document.getElementById("lsText");pre.textContent=txt;pre.style.display="block";
  window._lsLast={txt:txt,days:days.length,items:ev.length};
  return window._lsLast;
}
function lsCopy(){var q=window._lsLast||lsCalc();if(!q){flash("lsflash","无里程碑");return}
  var ta=document.createElement("textarea");ta.value=q.txt;document.body.appendChild(ta);
  var r=document.createRange();r.selectNodeContents(ta);var sel0=window.getSelection();sel0.removeAllRanges();sel0.addRange(r);
  try{document.execCommand("copy");flash("lsflash","已复制")}catch(err){flash("lsflash","复制失败，请手选")}
  sel0.removeAllRanges();document.body.removeChild(ta);
}
function lsSave(){var q=window._lsLast||lsCalc();if(!q){flash("lsflash","无里程碑");return}
  ledger("井史大事记",q.days+" 天 / "+q.items+" 项里程碑"+(gv0("lsFrom")?("，区间 "+gv0("lsFrom")+"~"+(gv0("lsTo")||"今")):""));
  flash("lsflash","已记台账");
}

/* ================= v24 ================= */
/* ① tp：钻柱温度剖面（循环稳态近似） */
function tpCalc(){
  var box=document.getElementById("tpVerd"); if(!box)return null;
  var bht=gv("tpBht"),dep=gv("tpDepth"),t0=gv("tpT0"),Q=gv("tpQ"),
      di=gv("tpDi"),de=gv("tpDe"),cp=gv("tpCp")||4.19,rho=gv("tpRho")||1.2;
  if(!(bht>0&&dep>0&&Q>0&&di>0&&de>0)){setH("tpVerd","<span class='mut'>检查输入</span>");["tpV","tpTpump","tpTann","tpOut","tpBit"].forEach(function(x){setT(x,"—")});window._tpLast=null;return null}
  var Psurf=20; // 名义地面泵压 MPa（量级筛查口径）
  var areaTub=Math.PI/4*Math.pow(di/1000,2);
  var v=Q/1000/areaTub;
  var mdot=rho*Q;                      // kg/s（Q L/s → kg/s）
  var Ppump=Psurf*Q;                   // kW
  var dTp=Ppump/(mdot*cp);             // ℃
  var areaAnn=Math.PI/4*Math.pow(de/1000,2);
  var gAnn=60*areaAnn/1e6;             // 名义环空摩阻梯度 MPa/1000m（≈0.06 MPa/100m 量级）
  var pAnn=gAnn*dep/1000;              // MPa
  var dTa=pAnn*Q*1000/(mdot*cp*1000);  // ℃ = pAnn(MPa)·Q(m³/s)·1e6 /(ṁ cp·1e3) 化简
  dTa=pAnn*Q/(mdot*cp);                // ℃（MPa·L/s /(kg/s·kJ/kg℃) = ℃ 量纲自洽）
  var grad=(bht-t0)/dep;
  var htc=24;                          // W/m²K 名义
  var Lth=mdot*cp*1000/(htc*Math.PI*di/1000); // m 换热特征长度
  // 井口返出温度：井底浆温（BHT−循环冷却近似 Lth/(Lth+dep) 加权）+管内泵功温升+环空摩阻温升
  var cool=(bht-t0)*(Lth/(Lth+dep));   // 循环冷却降幅（井底处管内液低于 BHT 的量级）
  var tBit=bht-dTp*0.3;                // 出喷嘴前浆温≈井底管内液温（含部分泵功热）
  var tOut=t0+cool+dTp+dTa;
  setT("tpV",nf(v,2)); setT("tpTpump",nf(dTp,1)); setT("tpTann",nf(dTa,1));
  setT("tpOut",nf(tOut,1)); setT("tpBit",nf(tBit,1));
  var v125=tOut<=125?"<span style='color:#2e7d32'>可</span>":"<span class='warn'>超</span>";
  var v150=tBit<=150?"<span style='color:#2e7d32'>可</span>":"<span class='warn'>超</span>";
  setH("tpVerd125",v125); setH("tpVerd150",v150);
  var vd="";
  if(cool>40)vd+="<div class='warn'>循环冷却降幅 "+nf(cool,0)+" ℃ 偏大（排量低/换热强），井口返出 "+nf(tOut,1)+" ℃ 可能高于地面设备散热能力，检查泥浆冷却器</div>";
  if(tOut>125)vd+="<div class='warn'>返出温度 "+nf(tOut,1)+" ℃ 超地面振动筛/传感器 125 ℃ 限温：泥浆冷却器必须投用，聚合物处理剂防高温降解</div>";
  if(tBit>150)vd+="<div class='warn'>井底浆温 "+nf(tBit,1)+" ℃ 超常规随钻仪器 150 ℃ 限温：需选用高温 MWD/LWD（175 ℃ 级）或控制循环时段</div>";
  if(!vd)vd+="<div class='ok'>温度量级正常：返出 "+nf(tOut,1)+" ℃、井底浆温 "+nf(tBit,1)+" ℃，均在常规仪器与地面设备限温内</div>";
  if(bht>=150)vd+="<div class='mut'>BHT ≥150 ℃ 属深井高温：水泥浆缓凝剂、泥浆处理剂（降滤失/稀释剂）均需按高温浆体系复核，与固井候凝卡联动看 WFT。</div>";
  if(v>4)vd+="<div class='mut'>管内流速 "+nf(v,1)+" m/s 偏高（冲蚀与压耗），核对泵配与钻杆抗冲蚀。</div>";
  setH("tpVerd",vd);
  // SVG 剖面：线性地温梯度 + 循环泥浆温度（管内下行/环空上行简化为一条）
  var W=520,H=200,pad=34;
  function X(t){return pad+(t-0)/(Math.max(bht,130)-0)*(W-pad-10)}
  function Y(z){return 10+z/dep*(H-30)}
  var p1=X(t0)+","+Y(0)+" "+X(bht)+","+Y(dep);
  var pts=[];
  for(var i=0;i<=10;i++){var z=dep*i/10;var tf=t0+grad*z;var tfc=tf-dTp*Math.exp(-z/Lth)-(bht-t0)*(Lth/(Lth+z))*0;pts.push(X(Math.max(tfc,t0))+","+Y(z))}
  var svg="<svg width='"+W+"' height='"+H+"' style='background:#111b26;border-radius:6px'>"
    +"<polyline points='"+p1+"' fill='none' stroke='#888' stroke-width='1.5' stroke-dasharray='4 3'/>"
    +"<polyline points='"+pts.join(" ")+"' fill='none' stroke='#4fc3f7' stroke-width='2'/>"
    +"<text x='"+(pad+4)+"' y='14' fill='#aaa' font-size='11'>虚线=静态地温梯度（T0→BHT） 蓝线=循环时管内泥浆温度（含泵功温升衰减）</text>"
    +"<text x='"+(X(t0))+"' y='"+(H-4)+"' fill='#888' font-size='10'>"+nf(t0,0)+"℃</text>"
    +"<text x='"+(X(bht)-26)+"' y='"+(H-4)+"' fill='#888' font-size='10'>"+nf(bht,0)+"℃</text>"
    +"</svg>";
  setH("tpchart",svg);
  window._tpLast={v:v,dTp:dTp,dTa:dTa,tOut:tOut,tBit:tBit,cool:cool,grad:grad};
  return window._tpLast;
}
function tpSave(){
  var q=window._tpLast||tpCalc(); if(!q){flash("tpflash","先估算");return}
  ledger("钻柱温度","BHT "+nf(gv("tpBht"),0)+" ℃/井深 "+nf(gv("tpDepth"),0)+" m，返出 "+nf(q.tOut,1)+" ℃，井底浆温 "+nf(q.tBit,1)+" ℃，泵功温升 "+nf(q.dTp,1)+" ℃");
  flash("tpflash","已记台账");
}

/* ② ru：起下钻占井期占比 */
function ruDrillHours(){
  var w=W(),rd=w.rd||[],minTot=0;
  rd.forEach(function(x){var seg=(x.seg||0)-(x.prevSeg||0);if(seg>0)minTot+=seg*(x.rop||0)});
  return minTot/60;
}
function ruCalc(){
  var box=document.getElementById("ruVerd"); if(!box)return null;
  var w=W(),b=w.base||{};
  if(!gv("ruDepth"))sv("ruDepth",b.depth||3000);
  var dep=gv("ruDepth"),st=gv("ruStand")||27,to=gv("ruTripOut"),ti=gv("ruTripIn");
  var trips=gv("ruTrips"),drillH=gv("ruDrillH"),cost=gv("ruCost")||12,tgt=gv("ruTarget")||25;
  if(!(dep>0&&st>0&&(to>0||ti>0))){setH("ruVerd","<span class='mut'>检查井深/立根/单趟时间</span>");["ruTot","ruPct","ruMoney","ruTrRef"].forEach(function(x){setT(x,"—")});window._ruLast=null;return null}
  if(!gv("ruDrillH")){var dh=ruDrillHours();if(dh>0)sv("ruDrillH",nf(dh,0));drillH=gv("ruDrillH")}
  var auto=!isFinite(trips)||trips<=0;
  if(auto)trips=2*Math.ceil(dep/st/30);
  var tot=(Math.max(to,0)+Math.max(ti,0))/2*trips/60;
  var pct=(drillH>0)?tot/(drillH+tot)*100:NaN;
  var over=(isFinite(pct)&&pct>tgt)?(pct-tgt)/100*(drillH+tot):0;
  var money=over/24*cost;
  setT("ruTot",nf(tot,1)); setT("ruPct",isFinite(pct)?nf(pct,1):"—"); setT("ruMoney",isFinite(money)?nf(money,1):"—");
  var trMin=0;(w.tr||[]).forEach(function(x){trMin+=(x.min||0)});
  setT("ruTrRef",trMin>0?("中断台账 "+nf(trMin/60,1)+" h（另计，勿叠加）"):"无中断记录");
  var vd="";
  if(auto)vd+="<div class='mut'>趟数按 2×⌈井深/立根/30柱⌉ 自动估 "+nf(trips,0)+" 趟——有作业计划时请在「计划起下钻次数」手填实际趟数</div>";
  if(!isFinite(pct))vd+="<div class='warn'>rd 表无钻进数据且纯钻时间未填——占比无法计算，请先录 rd 表或手填纯钻时间</div>";
  else if(pct>tgt+10)vd+="<div class='warn'>占井期 "+nf(pct,1)+"% 超目标 "+nf(tgt,0)+"% 达 "+nf(pct-tgt,1)+" 个百分点，折损 ≈"+nf(money,1)+" 万元：核查趟数计划（可否合并作业减少起下）与单趟时间（顶驱/立柱化/双人配合）</div>";
  else if(pct>tgt)vd+="<div class='warn'>占井期 "+nf(pct,1)+"% 略超目标 "+nf(tgt,0)+"%，关注单趟时间优化空间</div>";
  else vd+="<div class='ok'>占井期 "+nf(pct,1)+"% 在目标 "+nf(tgt,0)+"% 内，时效受控</div>";
  if(to>0&&ti>0&&ti<to*0.7)vd+="<div class='mut'>下钻明显快于起钻（&lt;0.7 倍）：核对下钻速度是否超下钻速度校核卡限制（激动压力风险）</div>";
  if(tot>0&&drillH>0&&tot/drillH>1)vd+="<div class='mut'>起下钻时间超过纯钻时间——本井以作业为主（完井/侧钻/多次处理复杂），对标时应按开次分算</div>";
  setH("ruVerd",vd);
  var txt="【起下钻占井期】井深 "+nf(dep,0)+" m，立根 "+nf(st,1)+" m；趟数 "+nf(trips,0)+"（"+(auto?"自动估算":"计划手填")+"），单趟 起"+nf(to,0)+"/下"+nf(ti,0)+" min；合计 "+nf(tot,1)+" h，纯钻 "+(isFinite(drillH)?nf(drillH,1)+" h":"—")+"，占比 "+(isFinite(pct)?nf(pct,1)+"%":"—")+"（目标 "+nf(tgt,0)+"%）"+(isFinite(money)&&money>0?"，超目标折损 ≈"+nf(money,1)+" 万元":"");
  window._ruLast={trips:trips,tot:tot,pct:pct,money:money,txt:txt,auto:auto};
  return window._ruLast;
}
function ruCopy(){
  var q=window._ruLast||ruCalc(); if(!q){flash("ruflash","先测算");return}
  var ta=document.createElement("textarea");ta.value=q.txt;document.body.appendChild(ta);ta.select();
  try{document.execCommand("copy");flash("ruflash","已复制")}catch(e){flash("ruflash","复制失败")}
  document.body.removeChild(ta);
}
function ruSave(){
  var q=window._ruLast||ruCalc(); if(!q){flash("ruflash","先测算");return}
  ledger("起下钻占井期",q.txt);
  flash("ruflash","已记台账");
}

/* ================= v28-20261209 ③ frc：分层钻时预测 ================= */
function frcBins(){
  var w=W(),rd=(w&&w.rd)||[],bin=gv("frcBin")||500,bins={};
  rd.forEach(function(x){
    var a=Number(x.a),b=Number(x.b),t=Number(x.rop);
    if(!(b>a&&t>0))return;
    var k=Math.floor(a/bin);
    for(var s=a;s<b;){var k2=Math.floor(s/bin),e=Math.min((k2+1)*bin,b),len=e-s;
      if(!bins[k2])bins[k2]={len:0,sum:0};
      bins[k2].len+=len; bins[k2].sum+=len*t; s=e; k=k2;
    }
  });
  var out=[];Object.keys(bins).forEach(function(k){var o=bins[k];out.push({mid:(Number(k)+0.5)*bin,mt:o.sum/o.len,len:o.len});});
  out.sort(function(p,q){return p.mid-q.mid});
  return {bins:out,bin:bin};
}
function frcCalc(){
  var box=document.getElementById("frcVerd"); if(!box)return null;
  var r=frcBins(),bins=r.bins,bin=r.bin;
  var need=Math.ceil(bin*0.5);
  var use=bins.filter(function(x){return x.len>=need});
  var to=gv("frcTo"),bmax=gv("frcBmax")||600,ref=gv("frcRef");
  var tbl="<tr><th>箱中点 m</th><th>箱进尺 m</th><th>箱钻时 min/m</th></tr>";
  bins.forEach(function(x){tbl+="<tr><td>"+nf(x.mid,0)+"</td><td>"+nf(x.len,0)+"</td><td>"+nf(x.mt,1)+"</td></tr>"});
  setH("frctbl",tbl);
  if(use.length<4){box.innerHTML="有效箱（箱内进尺≥半箱宽）不足 4 箱，无法拟合趋势——先在时效页补齐 rd 数据或调大分段宽度";setT("frcEq","—");setT("frcRms","—");setT("frcPred","—");setT("frcMul","—");flash("frcflash","有效箱不足");return null}
  var sx=0,sy=0,sxx=0,sxy=0,n=use.length;
  use.forEach(function(x){var lx=Math.log(x.mt);sx+=x.mid;sy+=lx;sxx+=x.mid*x.mid;sxy+=x.mid*lx});
  var b=(n*sxy-sx*sy)/Math.max(n*sxx-sx*sx,1e-9);
  var a=(sy-b*sx)/n;
  var scale=1/Math.max(b,1e-9);  /* b=ln斜率，scale=趋势尺度 m */
  var capped=false;
  if(b>0&&scale>bmax){b=1/bmax;scale=bmax;capped=true}  /* 尺度触用户上限则钳位 */
  /* 模型 t=A0·e^(D/scale)，A0=exp(a) */
  var A0=Math.exp(a);
  var rmsv=0;use.forEach(function(x){var p=A0*Math.exp(x.mid/scale);var d=(p-x.mt)/x.mt;rmsv+=d*d});
  var rms=Math.sqrt(rmsv/n)*100;
  var Dlast=use[use.length-1].mid;
  function predict(D){return A0*Math.exp(D/scale)}
  var pred=to>Dlast?predict(to):NaN;
  var mul=pred/use[0].mt;
  var eqTxt="t = "+nf(A0,2)+" · e^(D/"+nf(scale,0)+")";
  setT("frcEq",eqTxt); setT("frcRms",nf(rms,1));
  setT("frcPred",pred>0?nf(pred,1):"—"); setT("frcMul",pred>0?nf(mul,2):"—");
  var txt="拟合 "+n+" 箱（"+nf(use[0].mid,0)+"~"+nf(Dlast,0)+" m），趋势尺度 "+nf(scale,0)+" m"+
    (capped?"——尺度触用户上限，疑浅层噪声/岩性突变，建议分层段各自拟合":"")+
    "；RMS "+nf(rms,1)+"%"+(rms>35?"（偏差大，趋势仅供粗排，不能作时效考核基准）":"")+
    (pred>0?"；预测 "+nf(to,0)+" m 处 ≈"+nf(pred,1)+" min/m，为最浅已钻层的 "+nf(mul,2)+" 倍，外推 Δ="+nf(to-Dlast,0)+" m（跨不整合/复杂层须人工复核）":"（目标底深未超过最深有效箱，不外推）");
  if(ref>0&&pred>0){var dev=(pred-ref)/ref*100;
    txt+="；邻井同层参照 "+nf(ref,1)+" min/m，本井预测偏差 "+nf(dev,0)+"%"+(dev>30?"——趋势偏慢，查井底清洁/钻头选型/参数制度":dev<-30?"——趋势偏快，注意数据口径（是否含起下摊薄）":"");}
  box.innerHTML=txt;
  window._frcLast={A0:A0,scale:scale,rms:rms,pred:pred,n:n};
  return window._frcLast;
}
function frcCopy(){
  var box=document.getElementById("frcVerd"); if(!box)return;
  var t=box.textContent||"—";
  try{navigator.clipboard.writeText(t);flash("frcflash","已复制")}catch(e){
    var r=document.createRange();r.selectNodeContents(box);var s=getSelection();s.removeAllRanges();s.addRange(r);
    try{document.execCommand("copy");flash("frcflash","已复制")}catch(e2){flash("frcflash","复制失败，手动选")}}
}
function frcSave(){
  var q=window._frcLast||frcCalc(); if(!q){flash("frcflash","先预测");return}
  ledger("分层钻时预测","t="+nf(q.A0,2)+"·e^(D/"+nf(q.scale,0)+")，RMS "+nf(q.rms,1)+"%，预测 "+nf(gv("frcTo"),0)+" m 处 "+nf(q.pred,1)+" min/m");
  flash("frcflash","已记台账");
}

/* ③ sp2：泡油段塞量-泵送程序 */
function sp2Calc(){
  var box=document.getElementById("sp2Verd"); if(!box)return null;
  var stuck=gv("sp2Stuck"),bit=gv("sp2Bit"),tub=gv("sp2Tub")||8.2,K=gv("sp2K")||1.2,
      Q=gv("sp2Q")||15,ri=gv("sp2Rho")||1.0,rs=gv("sp2RhoS")||1.05,over=gv("sp2Over")||0,avail=gv("sp2Avail")||8;
  if(!(stuck>0&&bit>stuck&&Q>0)){setH("sp2Verd","<span class='mut'>检查输入（钻头位置须大于卡点）</span>");["sp2Vol","sp2Pre","sp2Post","sp2Col","sp2Pct","sp2N","sp2Min"].forEach(function(x){setT(x,"—")});window._sp2Last=null;return null}
  var segLen=bit-stuck;
  var volSeg=segLen*tub/1000;                 // m³ 卡段~钻头管内容积
  var vol=volSeg*K;                           // m³ 单段塞基准量（即一支量）
  var col=vol*1000/tub;                       // m 滞空长度
  var pct=col/bit*100;
  var pre=volSeg*0.3;                         // 前置清水≈0.3 段
  var post=volSeg*0.5+over*30*tub/1000;       // 后置顶替
  var N=Math.max(1,Math.floor(avail/Math.max(vol,0.01)));
  var minTot=(pre+N*vol+Math.max(N-1,0)*volSeg*0.2+post)*1000/Q/60;
  setT("sp2Vol",nf(vol,2)); setT("sp2Pre",nf(pre,2)); setT("sp2Post",nf(post,2));
  setT("sp2Col",nf(col,0)); setT("sp2Pct",nf(pct,0)); setT("sp2N",nf(N,0)); setT("sp2Min",nf(minTot,0));
  // 程序表
  var rows=[];
  rows.push(["前置清水",nf(pre*1000/Q/60,0)+" min",nf(pre,2)+" m³","排量 "+nf(Q,0)+" L/s，验证循环通道畅通、泵压基线记录"]);
  for(var i=1;i<=N;i++){
    rows.push(["段塞 "+i+"/"+N,nf(vol*1000/Q/60,0)+" min",nf(vol,2)+" m³","泵至管内滞空累计 "+nf(col*i,0)+" m"+(i<N?"；间隔顶清水 "+nf(volSeg*0.2,2)+" m³":"")]);
    if(i<N)rows.push(["间隔清水",nf(volSeg*0.2*1000/Q/60,0)+" min",nf(volSeg*0.2,2)+" m³","分隔段塞防混串，同时观察泵压变化"]);
  }
  rows.push(["后置顶替",nf(post*1000/Q/60,0)+" min",nf(post,2)+" m³",over>0?("允许 "+nf(over,0)+" 立柱量返入环空润湿卡段（环空上返 "+nf(over*30,0)+" m 段）"):"顶至解卡液面距钻头 100~200 m 停泵，禁顶透"]);
  rows.push(["停泵浸泡","—","—","按 泡油估算卡 时长分 2~3 次重复本程序；期间 ±2 m 提放活动钻具，每 30 min 记录悬重"]);
  var h="<tr><th>步骤</th><th>时长</th><th>体积</th><th>操作要点</th></tr>";
  rows.forEach(function(x){h+="<tr><td>"+x[0]+"</td><td>"+x[1]+"</td><td>"+x[2]+"</td><td>"+x[3]+"</td></tr>"});
  setH("sp2Tbl","<table>"+h+"</table>");
  var vd="";
  if(pct>60)vd+="<div class='warn'>单支段塞滞空 "+nf(col,0)+" m 占井深 "+nf(pct,0)+"%＞60%：井底近半程无浆柱，——改为分 2 支泵送、中间顶替清水至井底恢复满柱</div>";
  if(vol>avail)vd+="<div class='warn'>现场备液 "+nf(avail,1)+" m³ 不足一支段塞（需 "+nf(vol,2)+" m³）：先配液或改用小段塞多次程序</div>";
  if(vol<=avail&&!vd)vd+="<div class='ok'>段塞 "+nf(vol,2)+" m³/支 × 可配 "+nf(N,0)+" 支，滞空 "+nf(col,0)+" m（"+nf(pct,0)+"%）安全，泵送全程 ≈"+nf(minTot,0)+" min</div>";
  if(rs>ri+0.15)vd+="<div class='mut'>解卡液密度（"+nf(rs,2)+"）显著高于顶替水（"+nf(ri,2)+"）：密度差 "+nf(rs-ri,2)+" 产生重力越流，段塞在管内趋于下沉稳定（有利）；若反重（解卡液更轻），滞空柱易失稳混窜，需缩短间隔时间。</div>";
  if(bit-stuck>500)vd+="<div class='mut'>卡段~钻头 "+nf(bit-stuck,0)+" m 跨度过大：段塞量大成本高，先经 wf 卡复核卡点，若卡点偏浅可只泡有效段。</div>";
  setH("sp2Verd",vd);
  var txt="【泡油段塞程序】卡点 "+nf(stuck,0)+" m／钻头 "+nf(bit,0)+" m，段塞 "+nf(vol,2)+" m³/支×"+nf(N,0)+" 支，前置 "+nf(pre,2)+"／后置顶替 "+nf(post,2)+" m³，滞空 "+nf(col,0)+" m，全程 ≈"+nf(minTot,0)+" min（备液 "+nf(avail,1)+" m³）";
  window._sp2Last={vol:vol,N:N,col:col,pct:pct,minTot:minTot,txt:txt};
  return window._sp2Last;
}
function sp2Copy(){
  var q=window._sp2Last||sp2Calc(); if(!q){flash("sp2flash","先生成");return}
  var rows=[];
  var tb=document.getElementById("sp2Tbl");
  if(tb)tb.querySelectorAll("tr").forEach(function(tr){var c=[];tr.querySelectorAll("th,td").forEach(function(x){c.push(x.textContent)});rows.push(c.join(" | "))});
  var ta=document.createElement("textarea");ta.value=q.txt+"\n"+rows.join("\n");document.body.appendChild(ta);ta.select();
  try{document.execCommand("copy");flash("sp2flash","已复制")}catch(e){flash("sp2flash","复制失败")}
  document.body.removeChild(ta);
}
function sp2Save(){
  var q=window._sp2Last||sp2Calc(); if(!q){flash("sp2flash","先生成");return}
  ledger("泡油段塞程序",q.txt);
  flash("sp2flash","已记台账");
}

/* ④ bk：套管回压-回压阀校核 */
function bkCalc(){
  var box=document.getElementById("bkVerd"); if(!box)return null;
  var P=gv("bkP"),valve=gv("bkValve"),Tv=gv("bkTvalve"),T=gv("bkT"),
      rho=gv("bkRho")||1.85,shoe=gv("bkShoe")||3000,hold=gv("bkHold")||0;
  if(!(valve>0&&isFinite(P))){setH("bkVerd","<span class='mut'>检查输入</span>");["bkUtil","bkTm","bkCap","bkSettle"].forEach(function(x){setT(x,"—")});window._bkLast=null;return null}
  var settle=0.2*0.0098*shoe;             // 浆柱回落 0.2 EMD 的附加压差 MPa
  var Pmax=Math.max(P,hold+settle*0.5);   // 阀承压制：留压+回落附加压差量级
  var util=Pmax/valve*100;
  var cap=0.7*valve;
  var tm=Tv-T;
  setT("bkUtil",nf(util,0)); setT("bkTm",nf(tm,0)); setT("bkCap",nf(cap,1)); setT("bkSettle",nf(settle,1));
  var vd="";
  if(util>90)vd+="<div class='warn'>回压 "+nf(Pmax,1)+" MPa 达额定 "+nf(util,0)+"%＞90%：超出安全使用带，换高压级回压阀或降低井口留压计划</div>";
  else if(util>70)vd+="<div class='warn'>利用率 "+nf(util,0)+"%（70~90% 关注带）：可用，但候凝期每 2 h 巡检井口，压降＞0.5 MPa 即查漏</div>";
  else vd+="<div class='ok'>利用率 "+nf(util,0)+"% ≤70%，承压校核合格（建议上限 "+nf(cap,1)+" MPa）</div>";
  if(tm<15)vd+="<div class='"+(tm<0?"warn":"warn")+"'>回压阀耐温 "+nf(Tv,0)+" ℃ 低于 BHT+15 ℃ 要求（需 ≥"+nf(T+15,0)+" ℃）：橡胶密封件高温失效是回压保不住的常见原因，换氟橡胶/金属密封阀</div>";
  if(hold>0&&P<hold)vd+="<div class='mut'>输入的环空回压（"+nf(P,1)+"）低于井口留压计划（"+nf(hold,1)+"）：按留压+回落附加压差校核得 "+nf(Pmax,1)+" MPa（本卡已取较大值）</div>";
  if(window._seLast&&isFinite(window._seLast.hold)&&window._seLast.hold>cap)vd+="<div class='warn'>碰压时序卡憋压 "+nf(window._seLast.hold,1)+" MPa 超本阀建议上限 "+nf(cap,1)+" MPa：两卡口径冲突，以低者为准改憋压程序</div>";
  else if(window._seLast&&isFinite(window._seLast.hold))vd+="<div class='mut'>碰压时序卡留痕：憋压 "+nf(window._seLast.hold,1)+" MPa 在阀承压带内</div>";
  if(window._cuLast)vd+="<div class='mut'>候凝卡留痕：环空需承内压 "+nf(window._cuLast.need,1)+" MPa、当前 UCS "+nf(window._cuLast.ucs,1)+" MPa——泄压节奏与阀校核同时满足才可分级降压（每次 ≤2 MPa）。</div>";
  if(settle>Pmax)vd+="<div class='mut'>浆柱回落附加压差粗估 "+nf(settle,1)+" MPa（0.2 EMD×鞋深）大于回压值：失重风险主导，候凝期以井口留压为主，回压阀防回流为辅。</div>";
  setH("bkVerd",vd);
  window._bkLast={Pmax:Pmax,util:util,cap:cap,tm:tm,settle:settle};
  return window._bkLast;
}
function bkSave(){
  var q=window._bkLast||bkCalc(); if(!q){flash("bkflash","先校核");return}
  ledger("回压阀校核","回压 "+nf(q.Pmax,1)+" MPa，利用率 "+nf(q.util,0)+"%，耐温裕度 "+nf(q.tm,0)+" ℃，建议上限 "+nf(q.cap,1)+" MPa");
  flash("bkflash","已记台账");
}

/* ================= v25-20261209 四新卡 ================= */
/* ① kb：环空容积-关井压力对照 */
function kbCalc(){
  var box=document.getElementById("kbVerd"); if(!box)return null;
  var tvd=gv("kbTvd"),rho=gv("kbRho"),sidp=gv("kbSidp"),sicp=gv("kbSicp"),ann=gv("kbAnn"),gain=gv("kbGain"),gg=gv("kbGg")||0.6,cap=gv("kbCap");
  if(!(tvd>0&&rho>0&&ann>0&&gain>0&&sicp>=sidp&&sidp>=0)){
    ["kbPf","kbTrap","kbHg","kbBot","kbEmd","kbVent","kbPno","kbPslip"].forEach(function(x){setT(x,"—")});
    setH("kbVerd","<span class='mut'>检查输入：需 TVD/ρ/环空容积/溢流量＞0 且 SICP≥SIDP≥0</span>");window._kbLast=null;return null;
  }
  var hyd=0.0098*rho*tvd;
  var pf=hyd+sidp;
  var trap=Math.min(sidp,sicp-sidp);
  var pb=pf;                                   // 井底合压（关井平衡）
  var h0=gain/ann;                             // 初始气柱高 m（与体积法卡同口径）
  var hm=Math.max(tvd*0.005,15);                 // 井口端最低校核深度
  var v0=pb*h0/(0.0098*rho*hm)*ann;          // 气顶近井口时膨胀体积 m³（恒底压口径）
  var hg=Math.min(v0/ann,tvd);                 // 膨胀后气柱高 m
  var emd=rho*(tvd-hg)/Math.max(tvd-hg+v0,1e-6); // 气侵段当量密度（v0 方气替走 v0 方浆）
  if(emd>rho)emd=rho;
  var botNow=pf;                               // 关井时井底合压恒=Pf
  var ventP=Math.max(sicp-trap,0);             // 泄压目标（圈闭消除后套压应回落至 ≈SIDP）
  var pno=sidp;
  var pslip=Math.max(pf-0.0098*rho*(tvd-hg),0);// 气柱完全滑脱后套压需求（气柱液柱贡献忽略）
  setT("kbPf",nf(pf,1)); setT("kbTrap",nf(trap,1));
  setT("kbHg",nf(hg,0)); setT("kbBot",nf(botNow,1));
  setT("kbEmd",nf(emd,3)); setT("kbVent",nf(ventP,1));
  setT("kbPno",nf(pno,1)); setT("kbPslip",nf(pslip,1));
  var v=[];
  if(trap>=Math.max(1,0.25*sicp))v.push("<span class='warn'>圈闭压力 "+nf(trap,1)+" MPa 偏大——先节流泄压至套压≈"+nf(pno,1)+" MPa 再取压井参数，否则 ρk 虚高加重过头</span>");
  else v.push("<span class='ok'>圈闭分量小（"+nf(trap,1)+" MPa），SICP 可信，直接按三法卡求 ρk</span>");
  var slipRatio=pslip/Math.max(pno,0.1);
  if(slipRatio>1.3)v.push("<span class='warn'>滑脱后套压需求 "+nf(pslip,1)+" MPa 将超现 SICP 的 1.3 倍——加快节流循环排气，盯套压余量（上限 "+nf(cap,1)+" MPa）</span>");
  else v.push("<span class='mut'>滑脱增幅温和（×"+nf(slipRatio,2)+"），按体积法台阶表节奏排气即可</span>");
  if(cap>0&&Math.max(slipRatio*pno,pslip)>0.8*cap)v.push("<span class='warn'>对照套压上限 "+nf(cap,1)+" MPa 余量不足 20%，考虑轻浆顶替/体积法转低压方案</span>");
  var hgWarn=hg/Math.max(tvd/3,1);
  if(hgWarn>1)v.push("<span class='mut'>气柱高 "+nf(hg,0)+" m 超井深 1/3——气侵量大，优先尽快循环出流而非久关</span>");
  setH("kbVerd",v.join("<br>"));
  window._kbLast={pf:pf,trap:trap,hg:hg,emd:emd,pslip:pslip,v0:v0};
  return window._kbLast;
}
function kbSave(){
  var q=window._kbLast||kbCalc(); if(!q){flash("kbflash","先校核");return}
  ledger("关井压力对照","Pf "+nf(q.pf,1)+" MPa，圈闭 "+nf(q.trap,1)+" MPa，滑脱气柱 "+nf(q.hg,0)+" m，滑脱后套压需求 "+nf(q.pslip,1)+" MPa");
  flash("kbflash","已记台账");
}
/* ② cv：携岩最小排量正算 */
function cvCalc(){
  var box=document.getElementById("cvVerd"); if(!box)return null;
  var n=gv("cvN"),K=gv("cvK"),rho=gv("cvRho"),rhos=gv("cvRhos"),ds=gv("cvDs"),dh=gv("cvDh"),dod=gv("cvDod"),inc=gv("cvInc")||0;
  if(!(n>0&&n<1&&K>0&&rho>0&&rhos>rho&&ds>0&&dh>dod)){
    ["cvVcar","cvQmin","cvVc","cvVs"].forEach(function(x){setT(x,"—")});
    setH("cvVerd","<span class='mut'>检查输入：0&lt;n&lt;1、K/ρ/粒径/井眼＞0 且 ρs＞ρ、井眼＞钻杆</span>");
    setH("cvHint","—");window._cvLast=null;return null;
  }
  var dsM=ds/1000, dhM=dh/1000;
  var vcar=Math.min(0.5+0.05*ds,1.2);
  var kf=inc>=60?1.5:(inc>=30?1.3:1.0);
  var vcarI=vcar*kf;
  var rhoK=rho*1000;
  var vc=Math.pow(6.2,1/n)*Math.pow((n+0.5)/(0.45*Math.pow(n,0.75)),1/n)*Math.pow(K*Math.pow(2,n-3)/(rhoK*Math.pow(dhM,n)),1/(2-n));
  var vs=0.2;
  for(var it=0;it<3;it++){
    var mue=K*Math.pow(Math.max(11*vs/dhM,1e-6),n-1)*Math.pow((2*n+1)/(3*n),n)*Math.pow(2,n);
    mue=Math.max(mue,1e-4);
    var vnew=9.81*(rhos-rho)*1000*dsM*dsM/(18*mue);
    vs=Math.min(Math.max(vnew,0.01),3);
  }
  var vreq=Math.max(vcarI,vs);
  var ann=Math.PI/4*(dh*dh-dod*dod)/1e6;
  var qmin=vreq*ann*1000;
  setT("cvVcar",nf(vcarI,2)); setT("cvQmin",nf(qmin,1));
  setT("cvVc",nf(vc,2)); setT("cvVs",nf(vs,2));
  var v=[];
  if(vc>vcarI*1.6)v.push("<span class='warn'>幂律临界流速 "+nf(vc,2)+" m/s 明显高于携岩返速 "+nf(vcarI,2)+"——纯层流难携岩，提排量至 vc 附近或加大黏度/动切携岩</span>");
  else v.push("<span class='ok'>临界流速 "+nf(vc,2)+" m/s 与携岩返速同量级，层流携岩靠黏度动切即可</span>");
  if(vs>0.5*vcarI)v.push("<span class='warn'>岩屑滑脱 "+nf(vs,2)+" m/s 达携岩返速一半以上（粒径 "+nf(ds,1)+" mm）——控粒径（勤划眼/短起下）比提排量经济</span>");
  else v.push("<span class='mut'>滑脱 "+nf(vs,2)+" m/s 可控</span>");
  if(inc>=30)v.push("<span class='mut'>井斜 "+nf(inc,0)+"° 已按 ×"+nf(kf,1)+" 修正；大斜度段以旋转+短起下清床为主，排量上限还受ECD/漏失约束（对照岩屑床ECD卡）</span>");
  setH("cvVerd",v.join("<br>"));
  var hint="";
  if(window._ecLast&&isFinite(window._ecLast.v))hint="当前排量对应返速 "+nf(window._ecLast.v,2)+" m/s，"+(window._ecLast.v>=vreq?"<span class='ok'>满足携岩</span>":"<span class='warn'>不足，需提至 "+nf(qmin,0)+" L/s 或调浆</span>");
  else hint="<span class='mut'>在岩屑床/ECD 卡算过一次后，本栏自动对照当前返速</span>";
  setH("cvHint",hint);
  window._cvLast={vcar:vcarI,qmin:qmin,vc:vc,vs:vs,ann:ann};
  return window._cvLast;
}
function cvSave(){
  var q=window._cvLast||cvCalc(); if(!q){flash("cvflash","先校核");return}
  ledger("携岩排量校核","Qmin "+nf(q.qmin,1)+" L/s，携岩返速 "+nf(q.vcar,2)+" m/s，临界流速 "+nf(q.vc,2)+" m/s");
  flash("cvflash","已记台账");
}
/* ③ jx：接头台肩承载-扭矩上限 */
function jxCalc(){
  var box=document.getElementById("jxVerd"); if(!box)return null;
  var sy=gv("jxSy"),sys=gv("jxSys")||gv("jxSy"),od=gv("jxOd"),id=gv("jxId"),dc=gv("jxDc"),aa=gv("jxA")||22.5,wob=gv("jxWob"),T=gv("jxT");
  if(!(sy>0&&sys>0&&od>id&&id>0&&dc>0&&T>0)){
    ["jxTp","jxTg","jxCap","jxFa"].forEach(function(x){setT(x,"—")});
    setH("jxVerd","<span class='mut'>检查输入：σy/OD/ID/Dc＞0 且 OD＞ID</span>");setH("jxSeq","—");window._jxLast=null;return null;
  }
  var tp=Math.PI/16*sy*(Math.pow(od,4)-Math.pow(id,4))/od/1e6;   // kN·m
  var tg=0.95*tp, tcont=0.8*tg;
  var ts=Math.min(0.15*dc, (dc-id)/2>0?(dc-id)/2*0.6:0.15*dc);   // 台肩有效宽度近似
  var cap=dc*Math.PI*ts*sys/Math.tan(aa*Math.PI/180)/2.2/1000;   // kN
  var fa=wob*9.81;
  setT("jxTp",nf(tp,1)); setT("jxTg",nf(tcont,1));
  setT("jxCap",nf(cap,0)); setT("jxFa",nf(fa,1));
  var tr=T/tcont;
  var v=[];
  if(tr>=1)v.push("<span class='warn'>预期扭矩 "+nf(T,1)+" kN·m 已超连续作业上限 "+nf(tcont,1)+" kN·m——减钻压/提转速降扭或换大一级钻杆，否则粘扣先于拉断出现</span>");
  else if(tr>=0.8)v.push("<span class='warn'>扭矩利用率 "+nf(tr*100,0)+"% 进入 80% 关注带——定向井每增加一个定向段都会继续累加</span>");
  else v.push("<span class='ok'>扭矩利用率 "+nf(tr*100,0)+"%（上限 "+nf(tcont,1)+" kN·m），余量正常</span>");
  var fr=fa/Math.max(cap*0.6,1);
  if(fr>1)v.push("<span class='warn'>钻压轴向力 "+nf(fa,1)+" kN 超台肩折减承载（60%×"+nf(cap,0)+" kN）——台肩承压过大是粘扣第一诱因，检查加压器位置与送钻</span>");
  setH("jxVerd",v.join("<br>"));
  var seq;
  if(tr>fr)seq="<span class='mut'>扭矩先限（扭矩 "+nf(tr*100,0)+"% vs 台肩 "+nf(fr*100,0)+"%）：瓶颈是扭矩，考虑减扭工艺（冲击器/水力脉冲）而非换高抗拉管</span>";
  else seq="<span class='mut'>台肩/拉力先限（台肩 "+nf(fr*100,0)+"% vs 扭矩 "+nf(tr*100,0)+"%）：瓶颈是轴向承载，控制钻压与遇阻托压操作</span>";
  setH("jxSeq",seq);
  window._jxLast={tp:tp,tcont:tcont,cap:cap,fa:fa,tr:tr};
  return window._jxLast;
}
function jxSave(){
  var q=window._jxLast||jxCalc(); if(!q){flash("jxflash","先校核");return}
  ledger("接头扭矩校核","连续扭矩上限 "+nf(q.tcont,1)+" kN·m，利用率 "+nf(q.tr*100,0)+"%，台肩承载 "+nf(q.cap,0)+" kN");
  flash("jxflash","已记台账");
}
/* ④ dt：立压-套压日报趋势 */
function dtRows(){var w=W();if(!w.dt)w.dt=[];return w.dt;}
function dtParse(){var t=[];
  var d=document.getElementById("dtDate"),s=document.getElementById("dtShift"),p=document.getElementById("dtP"),c=document.getElementById("dtC"),q=document.getElementById("dtQ"),r=document.getElementById("dtRho");
  return {date:(d&&d.value)||stamp().slice(0,10),shift:(s&&s.value)||"早",P:parseFloat(p&&p.value),C:parseFloat(c&&c.value)||0,Q:parseFloat(q&&q.value)||0,rho:parseFloat(r&&r.value)||0};
}
function dtAdd(){
  var rec=dtParse();
  if(!(rec.P>0)){flash("dtflash","立压必填");return}
  var rows=dtRows();
  rows.push(rec);
  if(rows.length>120)rows.splice(0,rows.length-120);
  save();dtCalc();flash("dtflash","已录入");
  document.getElementById("dtP").value="";
}
function dtCalc(){
  var box=document.getElementById("dtsvgbox"); if(!box)return;
  var rows=dtRows();
  var tbl=document.getElementById("dptbl");
  if(!rows.length){box.innerHTML="<p class='mut'>暂无记录——每班循环正常时录一笔立压（有套压才录套压）。</p>";
    if(tbl)tbl.innerHTML="";setH("dtVerd","—");return}
  var ref=0,i;
  for(i=0;i<rows.length;i++){if(rows[i].Q>0){ref=rows[i].Q;break}}
  var pn=[];
  for(i=0;i<rows.length;i++){
    var r0=rows[i];
    pn.push(r0.Q>0&&ref>0?r0.P*Math.pow(ref/r0.Q,2):r0.P);
  }
  var Wd=Math.max(320,40*rows.length+60),Ht=150,pad=34;
  var maxP=0;for(i=0;i<rows.length;i++){maxP=Math.max(maxP,pn[i],rows[i].C*5);}
  maxP=maxP*1.15||1;
  function X(i){return pad+i*(Wd-pad-10)/Math.max(rows.length-1,1)}
  function Y(v){return Ht-20-(v/maxP)*(Ht-40)}
  var pts1="",pts2="",dots="";
  for(i=0;i<rows.length;i++){
    pts1+=(i?" ":"")+X(i).toFixed(1)+","+Y(pn[i]).toFixed(1);
    pts2+=(i?" ":"")+X(i).toFixed(1)+","+Y(rows[i].C*5).toFixed(1);
    dots+="<circle cx='"+X(i).toFixed(1)+"' cy='"+Y(pn[i]).toFixed(1)+"' r='2' fill='#4aa3ff'/>";
    if(rows[i].C>0)dots+="<circle cx='"+X(i).toFixed(1)+"' cy='"+Y(rows[i].C*5).toFixed(1)+"' r='2' fill='#ff9f43'/>";
  }
  var svg="<svg width='"+Wd+"' height='"+Ht+"' style='max-width:100%'><rect width='"+Wd+"' height='"+Ht+"' fill='#101826'/>"
    +"<line x1='"+pad+"' y1='"+(Ht-20)+"' x2='"+(Wd-10)+"' y2='"+(Ht-20)+"' stroke='#345' />"
    +"<polyline points='"+pts1+"' fill='none' stroke='#4aa3ff' stroke-width='1.6'/>"
    +"<polyline points='"+pts2+"' fill='none' stroke='#ff9f43' stroke-width='1.4' stroke-dasharray='3 2'/>"+dots
    +"<text x='"+(pad+4)+"' y='14' fill='#4aa3ff' font-size='11'>立压(归一) 峰 "+nf(maxP/1.15,1)+" MPa</text>"
    +"<text x='"+(pad+140)+"' y='14' fill='#ff9f43' font-size='11'>套压×5</text></svg>";
  box.innerHTML=svg;
  var th="<tr><th>#</th><th>日期</th><th>班</th><th>立压</th><th>归一</th><th>套压</th><th>排量</th><th>密度</th><th></th></tr>",tb="";
  for(i=rows.length-1;i>=0;i--){
    tb+="<tr><td>"+(i+1)+"</td><td>"+rows[i].date+"</td><td>"+rows[i].shift+"</td><td>"+nf(rows[i].P,1)+"</td><td>"+nf(pn[i],1)+"</td><td>"+nf(rows[i].C,1)+"</td><td>"+(rows[i].Q?nf(rows[i].Q,0):"—")+"</td><td>"+(rows[i].rho?nf(rows[i].rho,2):"—")+"</td><td><button class='btn sm' data-act='dtdel' data-i='"+i+"'>删</button></td></tr>";
  }
  if(tbl)tbl.innerHTML=th+tb;
  var v=[];
  if(rows.length>=3){
    var up=0,dn=0;
    for(i=1;i<rows.length;i++){
      var a=pn[i-1],b=pn[i];
      if(a>0){if(b/a>1.03)up++;if(b/a<0.97)dn++;}
    }
    var last=rows.length-1,need=Math.ceil(last*0.6);
    if(up>=need&&up>=2)v.push("<span class='warn'>归一立压多数班上升（升班 "+up+"/"+last+"）——排查环空堵塞/岩屑床/缩径，对照摩阻扭矩是否同步上升</span>");
    if(dn>=need&&dn>=2)v.push("<span class='warn'>归一立压多数班下降（降班 "+dn+"/"+last+"）——排查钻具刺漏/泵阀磨损，对照水力页刺漏诊断卡</span>");
    if(up<need&&dn<need)v.push("<span class='ok'>立压趋势平稳（归一口径）</span>");
  }else v.push("<span class='mut'>录满 3 班后出趋势判语</span>");
  var cOn=0,cMax=0;
  for(i=0;i<rows.length;i++){if(rows[i].C>0)cOn++;cMax=Math.max(cMax,rows[i].C);}
  if(cOn>=2||cMax>=0.5)v.push("<span class='warn'>套压非零 "+cOn+" 班、峰值 "+nf(cMax,1)+" MPa——达井涌预警级，执行井控页溢流时序卡核对</span>");
  setH("dtVerd",v.join("<br>"));
}
function dtCopy(){
  var rows=dtRows(); if(!rows.length){flash("dtflash","无数据");return}
  var t="立压-套压日报（归一口径）\n";
  for(var i=0;i<rows.length;i++)t+=(i+1)+"\t"+rows[i].date+" "+rows[i].shift+"\t立压"+nf(rows[i].P,1)+"\t套压"+nf(rows[i].C,1)+(rows[i].Q?"\t排量"+nf(rows[i].Q,0):"")+"\n";
  var ta=document.createElement("textarea");ta.value=t;document.body.appendChild(ta);ta.select();
  try{document.execCommand("copy");flash("dtflash","已复制")}catch(e){flash("dtflash","复制失败")}
  document.body.removeChild(ta);
}
function dtSave(){
  var rows=dtRows(); if(!rows.length){flash("dtflash","无数据");return}
  var last=rows[rows.length-1];
  ledger("立套压日报",last.date+" "+last.shift+"，立压 "+nf(last.P,1)+" MPa，套压 "+nf(last.C,1)+" MPa，共 "+rows.length+" 班记录");
  flash("dtflash","已记台账");
}


/* ================= v26 ================= */
/* A 溢流-井漏-气侵联合诊断 */
function dgCalc(){
  var box=document.getElementById("dgKq"); if(!box)return;
  var pit=gv("dgPit"),sidp=gv("dgSidp"),sicp=gv("dgSicp"),ca=gv("dgCa"),
      tmp=gv("dgTemp"),gas=gv("dgGas"),div=gv("dgDiv"),h2s=gv("dgH2s");
  var noS=(document.getElementById("dgNoH2S")||{}).checked===true;
  if(noS)h2s=0;
  if(isFinite(pit)!==true){setH("dgKq","—");setH("dgLk","—");setH("dgQi","—");setH("dgCombo","—");setH("dgtbl","<p class='mut'>填入池增减等信号后诊断</p>");return}
  var kq=0,lk=0,qi=0,rows=[];
  /* 溢流信号 */
  if(pit>0.5)kq+=Math.min(4,1+pit*0.4);
  if(sidp>0.5)kq+=Math.min(3,1+sidp*0.5);
  if(sicp>0.5)kq+=Math.min(2,1+sicp*0.3);
  /* 井漏信号 */
  if(pit<-0.5)lk+=Math.min(4,1+(-pit)*0.4);
  if(div>0.05)lk+=Math.min(3,div*4);
  if(sidp<-0.5||sicp<-0.5)lk+=2; /* 关井压力异常走低 */
  /* 气侵信号 */
  if(gas>30)qi+=Math.min(3,1+gas/100);
  if(ca<-5)qi+=Math.min(2,(-ca)/15);
  if(tmp>3)qi+=Math.min(2,1+tmp/5);
  if(pit>0.5&&gas>100)qi+=1;
  /* 盐水侵鉴别 */
  var brine=(ca<-20&&Math.abs(sicp-sidp)<1.0);
  qi=Math.min(8,qi); kq=Math.min(8,kq); lk=Math.min(8,lk);
  rows.push(["池增减 ΔV",nf(pit,1)+" m³",pit>0.5?"溢流+":pit<-0.5?"井漏+":"—"]);
  rows.push(["SIDP/SICP",nf(sidp,1)+"/"+nf(sicp,1)+" MPa",(sidp>0.5||sicp>0.5)?"溢流+":"—"]);
  rows.push(["电导率变化",nf(ca,0),ca<-5?(brine?"盐水侵":"气侵+"):"—"]);
  rows.push(["出口温度",nf(tmp,0)+" ℃",tmp>3?"气侵+":"—"]);
  rows.push(["全烃变化",nf(gas,0)+"%",gas>30?"气侵+":"—"]);
  rows.push(["液面背离",nf(div,2),div>0.05?"井漏+":"—"]);
  var h="<tr><th>信号</th><th>输入</th><th>指向</th></tr>";
  rows.forEach(function(r){h+="<tr><td>"+r[0]+"</td><td>"+r[1]+"</td><td>"+r[2]+"</td></tr>"});
  setH("dgtbl","<table class='tbl'>"+h+"</table>");
  setT("dgKq",nf(kq,1)); setT("dgLk",nf(lk,1)); setT("dgQi",nf(qi,1));
  var arr=[["溢流",kq],["井漏",lk],["气侵",qi]].sort(function(a,b){return b[1]-a[1]});
  var combo="—",tip="";
  if(arr[0][1]>=3&&arr[0][1]-arr[1][1]>=2)combo="指向"+arr[0][0];
  else if(arr[0][1]>=5&&arr[0][1]-arr[1][1]<=1)combo="复合型";
  if(combo==="复合型"){tip="；复合型（又喷又漏）：先控制井口节流，用液柱法重建压力窗口，禁止单按加重或降密处理"}
  else if(arr[0][0]==="气侵"&&brine)combo="气侵（伴电导骤降，疑盐水侵混入）";
  if(combo==="—"&&arr[0][1]<3)combo="信号不足";
  if(h2s>20)tip+="；H₂S "+nf(h2s,0)+"ppm 超 20ppm——按 SY/T 6277 升级防护（正压呼吸器、风向监测）";
  setT("dgCombo",combo+tip);
  window._dgLast={kq:kq,lk:lk,qi:qi,combo:combo};
  return window._dgLast;
}
function dgSave(){var q=window._dgLast||dgCalc();if(!q){flash("dgflash","先诊断");return}
  ledger("井控诊断","溢流"+nf(q.kq,1)+"/井漏"+nf(q.lk,1)+"/气侵"+nf(q.qi,1)+" → "+q.combo);
  flash("dgflash","已记台账");}

/* B 下套管激动/抽汲当量密度窗 */
function swCalc(){
  var box=document.getElementById("swVa"); if(!box)return;
  var L=gv("swL"),tvd=gv("swTvd"),rho=gv("swRho"),shoe=gv("swShoe"),
      fg=gv("swFg"),col=gv("swCol"),cl=gv("swCl"),vc=gv("swVc"),
      vp=gv("swVp"),vu=gv("swVu"),pv=gv("swPv"),yp=gv("swYp"),dh=gv("swDh");
  if(!(L>0&&tvd>0&&rho>0&&cl>0&&dh>cl)){flash("swflash","检查井深/垂深/密度/管径（Dh 须大于套管OD）");return}
  if(!(fg>col)){flash("swflash","漏失线应大于坍塌线");return}
  var A=0.7854*(dh*dh-cl*cl)/1e6; /* 同心环流通面积=π/4·(Dh²−Dcas²)/10⁶ m² */
  function eqAt(v){
    var va=v/A;                                   /* 环空上返速度 m/s */
    var G=0.048*rho*va*va+300*yp/L;               /* 组合压力梯度 MPa/1000m：动压项+动切摊薄项 */
    var pS=G*L/1000+pv*va/250;                    /* 全长激动压力 MPa，黏性项单独折算 */
    return {va:va,eq:pS/(0.0098*tvd)};            /* 当量密度增量 g/cm³ */
  }
  var muPa=(pv>0?pv:30)*1e-3;                          /* v27 塑性黏度 PV→Pa·s（缺省按 30 mPa·s） */
  var dHyd=Math.max(dh-cl,1)/1000;                     /* 环空水力直径 m */
  var vaLam=2100*muPa/(rho*1000*dHyd);                 /* 环空层流上限上返速度 m/s（Re=2100，牛顿近似口径） */
  var vLam=vaLam*A;                                    /* 层流上限对应下放速度 m/s */
  var su=eqAt(vp), swd=eqAt(vu);
  var dSurge=su.eq, dSwab=swd.eq*0.7;             /* 抽汲释放不完全，取 0.7 折减 */
  setT("swVa",nf(vp/A,2));
  setT("swSurge",nf(dSurge,3));
  setT("swSwab",nf(dSwab,3));
  var h="<tr><th>下放速度 m/s</th><th>上返速度 m/s</th><th>激动当量 g/cm³</th><th>底压当量</th><th>漏失线</th><th>判定</th></tr>",vmax=0;
  for(var v=0.05;v<=0.6001;v+=0.05){
    var d=eqAt(v), bot=rho+d.eq, ok=bot<=fg;
    if(ok)vmax=Math.round(v*10)/10;
    var lam=(vLam>0&&v>vLam)||d.va>=1.5;
    h+="<tr"+(lam?" style='opacity:.6'":"")+"><td>"+nf(v,2)+"</td><td>"+nf(d.va,2)+(lam?" <span class='warn'>超层流上限，当量偏保守</span>":"")+"</td><td>"+nf(d.eq,3)+"</td><td>"+nf(bot,3)+"</td><td>"+nf(fg,2)+"</td><td>"+(ok?"OK":"超漏失")+"</td></tr>";
  }
  setH("swtbl","<table class='tbl'>"+h+"</table>");
  setT("swVmax",vmax>0?nf(vmax,1):"0（0.05 m/s 即超窗，先降 PV/YP 或分段开泵回灌）");
  var low=rho-dSwab, tip="";
  if(low<col)tip="；抽汲后当量 "+nf(low,3)+" 低于坍塌线 "+nf(col,2)+"——上提/悬空段开泵回灌或控速";
  if(rho+dSurge>fg)tip+="；当前下放 "+nf(vp,1)+" m/s 激动后超漏失线，按扫描表降速至 ≤"+nf(vmax,2)+" m/s";
  if(!tip)tip="；当前速度激动/抽汲均在窗内";
  setH("swVa","<span class='"+((rho+dSurge<=fg&&low>=col)?"ok":"warn")+"'>"+nf(vp/A,2)+" m/s"+tip+"</span>");
  /* v27 Vc 参与灌浆核对：干下时 下放排替速率=v·A 必须 ≤ 灌浆能力（PV 名义换算 m³/s） */
  var vNeed=vp*A, capIn=pv>0?Math.max(pv/600,0.02):0;
  var vOK=capIn>=vNeed;
  var vTip=vNeed<=0?'—':(vOK
    ?('灌浆能力约 '+nf(capIn,3)+' m³/s ≥ 排替需求 '+nf(vNeed,3)+' m³/s（下放 '+nf(vp,2)+' m/s），Vc '+nf(vc,0)+' m³ 作分段回灌罐容够用')
    :('灌浆能力约 '+nf(capIn,3)+' m³/s < 排替需求 '+nf(vNeed,3)+' m³/s——干下会亏空抽汲，按 Vc 分段开泵回灌，每段进尺≤'+nf(vc/Math.max(vp*A+1e-9,0.0001),0)+' m（每米套管排替约 '+nf(A,4)+' m³）'));
  setT('swVtip',vTip);
  window._swLast={A:A,va:vp/A,dSurge:dSurge,dSwab:dSwab,vmax:vmax,vNeed:vNeed,vOK:vOK,vLam:vLam};
  return window._swLast;
}
function swSave(){var q=window._swLast||swCalc();if(!q){flash("swflash","先校核");return}
  ledger("下套管","激动+"+nf(q.dSurge,3)+"/抽汲−"+nf(q.dSwab,3)+" g/cm³，限速"+nf(q.vmax,1)+" m/s");
  flash("swflash","已记台账");}

/* C 悬重基线与日偏差监控 */
function hnRows(){var w=W();if(!w.hn)w.hn=[];return w.hn;}
function hnDel(i){var r=hnRows();if(!(i>=0&&i<r.length))return;r.splice(i,1);save();hnCalc();flash("hnflash","已删 1 条");}
function hnDelAll(){var r=hnRows();if(!r.length){flash("hnflash","本来就是空的");return}if(!confirm("确认清空全部 "+r.length+" 条悬重记录？"))return;W().hn=[];save();hnCalc();flash("hnflash","已清空");}
function hnParse(){
  return {d:document.getElementById("hnDate").value||"",
          s:document.getElementById("hnShift").value||"",
          W:gv("hnW"),dep:gv("hnD"),rho:gv("hnRho")||W().base.mud||1.3,
          per:gv("hnPer")};
}
function su2Calc(){
  var dep=gv("su2Dep"),back=gv("su2Back"),seg=gv("su2Seg"),stnLen=gv("su2Stn")||27;
  var shoe=gv("su2Shoe"),dh=gv("su2Dh"),cl=gv("su2Cl"),rho=gv("su2Rho");
  var pv=gv("su2Pv")||18,yp=gv("su2Yp")||8,fg=gv("su2Fg"),col=gv("su2Col");
  var swk=gv("su2SwK")||0.7,vp=gv("su2Vp")||0.05,cap=gv("su2Cap")||1.8,tgt=gv("su2Tgt")||180;
  var out="";
  if(!(dep>back&&back>=0&&seg>0)){setH("su2out",'<div class="warn">井深需大于封隔深度，分段基准长需为正。</div>');return;}
  var TVD=dep;
  // 起下趟数：单趟起出柱数=（dep-back)/stnLen 向上取整；短起下一趟含一起一下 → 2×
  var perTrip=Math.max(1,Math.ceil((dep-back)/stnLen));
  var nt=2*perTrip;                       // 总柱次数（起+下）
  var len=seg/perTrip;                    // 每个分段基准内的柱均摊段长 m/柱
  if(!(len>0)){setH("su2out",'<div class="warn">分段长无效。</div>');return;}
  // 环空面积（sw 口径：套管段以 Cl 为外壁，裸眼段以 Dh）
  var A=0.7854*(dh*dh-cl*cl)/1e6;
  var dmax=fg-rho;
  function eqAt(v){var va=v/A;var G=0.048*rho*va*va+300*yp/TVD;var pS=G*TVD/1000+pv*va/250;return pS/(0.0098*TVD);}
  var vmax=0;for(var v=0.01;v<=1.2001;v+=0.01){if(eqAt(v)<=dmax+1e-9)vmax=v;else break;}
  var umax=(rho-col)/Math.max(swk,1e-6);
  var vup=0;for(var u=0.01;u<=1.2001;u+=0.01){if(swk*eqAt(u)<=umax+1e-9)vup=u;else break;}
  // 灌浆核对（sw 口径）
  var vNeed=vp*A;                 // m³/s 排替需求
  var capIn=Math.max(cap/60,0.02);// m³/s 灌浆能力
  var vOK=vNeed<=capIn+1e-9;
  var tfill=vNeed/Math.max(capIn,1e-9)*nt;   // 段灌累加时长 s
  var tmax=(len/Math.max(vmax,0.01))*nt;     // 下入累加 s
  var tsw=(len/Math.max(vup,0.01))*nt;       // 起出累加 s
  var totMin=(tmax+tfill+tsw)/60;
  var ok=totMin<=tgt;
  out+='<div class="rbox '+(ok?'ok':'warn')+'">短起下 '+nf(dep-back,0)+' m／分段 '+nf(seg,0)+' m／'+nf(len,0)+' m 段 × '+nf(nt,0)+' 柱次：下入 '+nf(tmax/60,1)+' min ＋段灌 '+nf(tfill/60,1)+' min ＋起出 '+nf(tsw/60,1)+' min ＝ '+nf(totMin,1)+' min，'+(ok?'≤ 时限 '+nf(tgt,0)+' min，速度窗与时窗均够用。':'> 时限 '+nf(tgt,0)+' min——速度窗够用但时窗超限，需提速或减分段、合并灌浆段。')+'</div>';
  var tips=[];
  if(vmax<0.10)tips.push('下入速度窗 vmax='+nf(vmax,2)+' m/s 偏窄（激动侧先行受限），下钻侧重点控速。');
  if(vup<vmax*0.7)tips.push('起出窗 vup='+nf(vup,2)+' m/s＜下入窗 '+nf(vmax,2)+' m/s 的 0.7 倍——抽汲侧先行受限，起钻侧是控速重点（sw 卡同结论）。');
  if(!vOK)tips.push('灌浆能力 '+nf(cap,1)+' m³/min＜排替需求 '+nf(vNeed*60,3)+' m³/min，干下会亏空抽汲，短起下须按段开泵回灌。');
  if(tips.length)out+='<div class="warn">'+tips.join(' ')+'</div>';
  var tbl='<table class="tbl"><tr><th>项目</th><th>数值</th><th>口径</th></tr>';
  tbl+='<tr><td>激动上限 dmax</td><td>'+nf(dmax,3)+'</td><td>fg−ρ g/cm³</td></tr>';
  tbl+='<tr><td>下入速度窗 vmax</td><td>'+nf(vmax,2)+' m/s</td><td>eq(v)≤dmax 反解</td></tr>';
  tbl+='<tr><td>起出速度窗 vup</td><td>'+nf(vup,2)+' m/s</td><td>swK·eq≤ρ−col 反解</td></tr>';
  tbl+='<tr><td>段灌排替需求</td><td>'+nf(vNeed*60,3)+' m³/min</td><td>vp·A</td></tr>';
  tbl+='<tr><td>环空面积 A</td><td>'+nf(A,4)+' m²</td><td>0.7854(Dh²−Cl²)/1e6</td></tr>';
  tbl+='</table>';
  setH("su2out",out+tbl);
  window._su2Last={nt:nt,len:len,vmax:vmax,vup:vup,totMin:totMin,ok:ok,A:A,dmax:dmax};
  return window._su2Last;
}
function su2Save(){var q=window._su2Last||su2Calc();if(!q)return;ledger('su2','短起下复核 '+nf(q.len,0)+'m×'+nf(q.nt,0)+'柱 时窗'+nf(q.totMin,1)+'min '+(q.ok?'合格':'超窗'));}
function hnAdd(){
  var rec=hnParse();
  if(!(rec.W>0)){flash("hnflash","悬重必填");return}
  var rows=hnRows();
  if(!(rec.per>0)&&rows.length===0&&rec.dep>0)rec.per=rec.W*100/rec.dep;
  rows.push(rec);
  if(rows.length>90)rows.splice(0,rows.length-90);
  save();hnCalc();flash("hnflash","已录入");
  document.getElementById("hnW").value="";document.getElementById("hnD").value="";
}
function hnCalc(){
  var rows=hnRows(),tbl=document.getElementById("hntbl"),box=document.getElementById("hnrbox");
  if(!tbl)return;
  if(!rows.length){setH("hntbl","<p class='mut'>暂无记录：逐班录入悬重后出趋势。</p>");setH("hnText","");setH("hnrbox","录入 ≥3 班后出趋势判语。");window._hnLast=null;return}
  var base=rows[0].W,dep0=rows[0].dep||0;
  var per=rows[0].per||0;if(!(per>0)&&dep0>0)per=base*100/dep0;
  var h="<tr><th>日期</th><th>班</th><th>悬重 t</th><th>井深 m</th><th>偏差 %</th><th>校正偏差 %（对基线井深）</th><th>等效段长 m</th><th>操作</th></tr>";
  var devs=[];
  rows.forEach(function(x,i){
    var dv=(x.W-base)/base*100;
    var adj=dv;
    if(per>0&&x.dep&&dep0&&i>0&&Math.abs(base-dep0*per/100)>1e-6){adj=(x.W-x.dep*per/100)/(base-dep0*per/100)*100;}
    devs.push(adj);
    var seg=per>0?Math.abs(x.W-base)*100/per:NaN;
    h+="<tr><td>"+esc(x.d)+"</td><td>"+esc(x.s)+"</td><td>"+nf(x.W,1)+"</td><td>"+nf(x.dep,0)+"</td><td>"+nf(dv,1)+"</td><td>"+nf(adj,1)+"</td><td>"+nf(seg,0)+"</td><td><button class='btn sm' data-hn='"+i+"'>删</button></td></tr>";
  });
  setH("hntbl","<table class='tbl'>"+h+"</table>");
  /* 趋势判定：连续同向 */
  var txt="",cls="mut";
  if(devs.length>=3){
    var up=0,dn=0;for(var i=1;i<devs.length;i++){if(devs[i]>devs[i-1])up++;else if(devs[i]<devs[i-1])dn++}
    var n=devs.length-1,cum=devs[devs.length-1]-devs[0];
    if(up>=n&&up>=2&&Math.abs(cum)>=3){cls="warn";txt="悬重连续走高风险：疑井塌缩径/键槽抱紧或砂桥——先通井划眼验证，禁止硬提硬放"; }
    else if(dn>=n&&dn>=2&&Math.abs(cum)>=3){cls="warn";txt="悬重连续走低风险：提示井壁粘附段扩展（浮托增大假象）或仪表漂移——核对仪表零点，起钻控制速度"; }
    else if(Math.abs(devs[devs.length-1])>=5){cls="warn";txt="末班偏差 "+nf(devs[devs.length-1],1)+"% 超 5%——立即做上提试验与扭矩比对"; }
    else {cls="ok";txt="各班偏差在 ±5% 正常带内，趋势平稳";}
    txt+="（基线 "+nf(base,1)+" t，末班校正偏差 "+nf(devs[devs.length-1],1)+"%）";
  } else txt="已录 "+devs.length+" 班，录满 3 班出趋势判语。";
  setH("hnrbox","<span class='"+cls+"'>"+txt+"</span>");
  var t="悬重监控　基线 "+nf(base,1)+" t @"+nf(dep0,0)+"m\n";
  rows.forEach(function(x,i){t+=x.d+" "+x.s+"　"+nf(x.W,1)+"t　偏差"+nf(devs[i],1)+"%\n"});
  t+="判语："+txt;
  setH("hnText",t);
  window._hnLast={txt:t,cum:devs.length?devs[devs.length-1]:NaN,cls:cls};
}
function hnCopy(){var t=window._hnLast&&window._hnLast.txt;if(!t){hnCalc();t=window._hnLast&&window._hnLast.txt}
  if(!t){flash("hnflash","先录入");return}
  var pre=document.getElementById("hnText");var r=document.createRange();r.selectNodeContents(pre);
  var s=getSelection();s.removeAllRanges();s.addRange(r);try{document.execCommand("copy");flash("hnflash","已复制")}catch(e){flash("hnflash","复制失败")}s.removeAllRanges();}
function hnSave(){var q=window._hnLast||hnCalc();if(!q||!q.txt){flash("hnflash","先录入");return}
  var r0=hnRows();
  ledger("悬重监控","基线"+nf(r0.length?r0[0].W:0,1)+"t 末班偏差"+nf(q.cum,1)+"%");flash("hnflash","已记台账");}

/* D 钻时-机速逐班运行图 */
function jdRows(){return (W().rd||[]).filter(function(x){return x&&x.rop>0&&x.dep>0});}
function jdCalc(){
  var box=document.getElementById("jdsvgbox"); if(!box)return;
  var r=jdRows(),tbl=document.getElementById("jdtbl");
  if(r.length<2){setH("jdsvgbox","<p class='mut'>rd 表不足 2 行：先到时效页录入钻进参数。</p>");setH("jdtbl","");setT("jdMt","—");setT("jdRop","—");setT("jdTrend","—");setT("jdBad","—");setT("jdBad2","—");window._jdLast=null;return}
  var sum=0;r.forEach(function(x){sum+=x.rop});
  var mt=sum/r.length, rop=60/mt;
  var half=Math.ceil(r.length/2), s1=0,s2=0;
  r.forEach(function(x,i){if(i<half)s1+=x.rop;else s2+=x.rop});
  var m1=s1/Math.max(half,1), m2=s2/Math.max(r.length-half,1);
  var tr=(m2-m1)/m1*100;
  var avg=mt,bad=0,badList=[],drop=0,dropList=[];
  r.forEach(function(x){if(x.rop>1.5*avg){bad++;badList.push(nf(x.dep,0)+"m")}});
  r.forEach(function(x,i){if(i>0&&r[i-1].rop>0&&(x.rop-r[i-1].rop)/r[i-1].rop>0.30){drop++;dropList.push(nf(x.dep,0)+"m")}});
  setT("jdMt",nf(mt,1)); setT("jdRop",nf(rop,2));
  setT("jdTrend",(tr>0?"+":"")+nf(tr,0)+"%"+(tr>25?"（钻时恶化：查钻头磨损/井底清洁）":(tr<-25?"（提速）":"（平稳）")));
  setT("jdBad",bad+" 段"+(badList.length?"："+badList.slice(0,6).join("、")+(badList.length>6?"…":""):""));
  setT("jdBad2",drop+" 处"+(dropList.length?"："+dropList.slice(0,6).join("、")+(dropList.length>6?"…":""):""))
  /* SVG 柱状 */
  var Wd=Math.max(320,r.length*22),Ht=170,maxM=Math.max.apply(null,r.map(function(x){return x.rop}))*1.15;
  var svg="<svg width='"+Wd+"' height='"+Ht+"' xmlns='http://www.w3.org/2000/svg'>";
  r.forEach(function(x,i){
    var isBad=x.rop>1.5*avg;
    var isDrop=(i>0&&r[i-1].rop>0&&(x.rop-r[i-1].rop)/r[i-1].rop>0.30);
    var bh=(Ht-34)*x.rop/maxM, xx=8+i*22, col=isBad?"#ff5d5d":(isDrop?"#ff9f43":"#4aa3ff");
    var tipT=Math.round(x.dep)+"m　"+nf(x.rop,1)+"min/m　机速"+nf(60/x.rop,2)+"m/h"+(isBad?"（慢速离群）":"")+(isDrop?"（较前段骤降>30%）":"");
    svg+="<rect x='"+xx+"' y='"+(Ht-24-bh)+"' width='14' height='"+bh+"' fill='"+col+"' opacity='0.85'><title>"+tipT+"</title></rect>";
    svg+="<text x='"+(xx+7)+"' y='"+(Ht-12)+"' font-size='8' fill='#9ab' text-anchor='middle'>"+Math.round(x.dep)+"</text>";
  });
  svg+="<line x1='0' y1='"+(Ht-24)+"' x2='"+Wd+"' y2='"+(Ht-24)+"' stroke='#556'/></svg>";
  setH("jdsvgbox",svg);
  var h="<tr><th>#</th><th>井深m</th><th>米钻时min/m</th><th>机速m/h</th><th>标记</th></tr>";
  r.forEach(function(x,i){var isDrop=(i>0&&r[i-1].rop>0&&(x.rop-r[i-1].rop)/r[i-1].rop>0.30);h+="<tr><td>"+(i+1)+"</td><td>"+nf(x.dep,0)+"</td><td>"+nf(x.rop,1)+"</td><td>"+nf(60/x.rop,2)+"</td><td>"+(x.rop>1.5*avg?"<span class='warn'>慢速离群</span>":(isDrop?"<span class='warn'>骤降</span>":""))+"</td></tr>"});
  setH("jdtbl","<table class='tbl'>"+h+"</table>");
  window._jdLast={mt:mt,rop:rop,tr:tr,bad:bad,drop:drop};
  return window._jdLast;
}
function jdCopy(){var q=window._jdLast;if(!q){jdCalc();q=window._jdLast}if(!q){flash("jdflash","先刷新");return}
  var t="钻时运行图：平均"+nf(q.mt,1)+"min/m（机速"+nf(q.rop,2)+"m/h），后段较前段"+nf(q.tr,0)+"%，慢速离群"+q.bad+"段";
  if(navigator.clipboard){navigator.clipboard.writeText(t).then(function(){flash("jdflash","已复制")});}
  else{var ta=document.createElement("textarea");ta.value=t;document.body.appendChild(ta);ta.select();try{document.execCommand("copy");flash("jdflash","已复制")}catch(e){flash("jdflash","复制失败")}ta.remove()}}
function jdSave(){var q=window._jdLast||jdCalc();if(!q){flash("jdflash","先刷新");return}
  ledger("钻时运行","平均"+nf(q.mt,1)+"min/m 趋势"+nf(q.tr,0)+"% 离群"+q.bad);flash("jdflash","已记台账");}

/* ============ v30 卡1：压井套压逐步跟踪表（体积步长法+圈闭气柱升移） ============ */
function wkCalc(){
  var box=document.getElementById("wkVerd"); if(!box)return null;
  var k=lastKl||klCalc();
  if(k&&!gv("wkSicp")){ /* 防御：无输入框时跳过 */ }
  var sicp=gv("wkSicp"),sidp=gv("wkSidp"),rk=gv("wkRk"),rho=gv("wkRho"),
      tvd=gv("wkTvd"),gain=gv("wkKick"),ann=gv("wkAnn"),st=gv("wkStep"),
      tub=gv("wkTub"),shoe=gv("wkShoe"),fg=gv("wkFg"),cap=gv("wkCap");
  if(!(sicp>=0&&sidp>=0&&rk>0&&rho>0&&tvd>0&&gain>0&&ann>0&&st>0)){
    box.innerHTML="参数不足——SICP/SIDP/压井密度/原浆/井深/溢流量/环空容积/步长均需填写。先跑上方「压井计算」也可自动带入。";
    setH("wktbl","");setT("wkPb","—");setT("wkH0","—");setT("wkLast","—");setT("wkEmd","—");
    window._wkLast=null;return null;
  }
  if(!(tub>0))tub=38; if(!(shoe>0))shoe=2000; if(!(fg>0))fg=1.70; if(!(cap>0))cap=10;
  // 自动带入 kl 结果（仅当用户未改：与 kl 值差极小或字段为空时覆盖）
  if(k&&isFinite(k.sicp)&&Math.abs(sicp-k.sicp)>1e-9&&sicp===4.5)sv("wkSicp",nf(k.sicp,2));
  if(k&&isFinite(k.sidpp)&&Math.abs(sidp-k.sidpp)>1e-9&&sidp===3.0)sv("wkSidp",nf(k.sidpp,2));
  if(k&&isFinite(k.rk)&&rk===1.38)sv("wkRk",nf(k.rk,3));
  sicp=gv("wkSicp");sidp=gv("wkSidp");rk=gv("wkRk");
  var Pb=0.0098*rho*tvd+sidp;               // 恒底压 MPa
  var aAnn=ann/tvd;                          // 环空单位深度容积 m3/m
  var h0=gain/aAnn;                          // 初始气柱高
  var rows=[],pit=0,capPeak=0,lastP=sicp,hg=h0,stopNote="";
  var N=Math.max(1,Math.min(40,Math.ceil((tub+ann*0.6)/st)));
  for(var i=1;i<=N;i++){
    pit+=st;
    var h=h0;
    var Pc=Math.max(Pb-0.0098*rho*(tvd-h),0.05);
    var vg=gain*Pb/Pc;
    // 鞋处合压当量：鞋处压力=环空静液柱(鞋以上水柱含气段以原浆近似偏保守)+套压
    var pShoe=Pc+0.0098*rho*(shoe-(tvd-h)>0?shoe-(tvd-h):0);
    emd=pShoe/(0.0098*shoe);
    hg=h;lastP=Pc;
    var mixOut=(pit>tub);                             // 重浆已返出环空底（近似拐点）
    var note="";
    if(Pc>cap){note="套压超上限：开大节流前先核 vi/kb 卡";stopNote="第"+i+"步套压超上限 "+nf(cap,1)+" MPa，止于此处";rows.push([nf(pit,1),nf(h,0),nf(vg,1),nf(Pc,2),nf(emd,3),"<span class='warn'>"+note+"</span>"]);break}
    if(emd>fg){note="鞋处超破裂当量：走加重/减小步长";stopNote="第"+i+"步鞋处当量 "+nf(emd,3)+" 超 "+nf(fg,2);rows.push([nf(pit,1),nf(h,0),nf(vg,1),nf(Pc,2),nf(emd,3),"<span class='warn'>"+note+"</span>"]);break}
    if(mixOut&&Pc<0.5)note="重浆返出段：套压应收敛于 Pb−重浆柱";
    rows.push([nf(pit,1),nf(h,0),nf(vg,1),nf(Pc,2),nf(emd,3),note||"—"]);
    if(h>tvd*0.9)break;
  }
  var pEnd=Math.max(Pb-0.0098*rk*tvd,0);   // 重浆返出后理论套压
  var h="";
  h="<tr><th>累计泵入 m³</th><th>气柱高 m</th><th>气柱体积 m³</th><th>套压需求 MPa</th><th>鞋处当量 g/cm³</th><th>判读</th></tr>";
  rows.forEach(function(r){h+="<tr>"+r.map(function(c){return "<td>"+c+"</td>"}).join("")+"</tr>"});
  setH("wktbl",h);
  setT("wkPb",nf(Pb,2));setT("wkH0",nf(h0,1));setT("wkLast",nf(lastP,2));
  // emd 峰值重算（扫描）
  var emds=rows.map(function(r){return parseFloat(r[4])}).filter(function(x){return isFinite(x)});
  setT("wkEmd",nf(emds.length?Math.max.apply(null,emds):0,3));
  var txt="恒底压 <b>"+nf(Pb,2)+"</b> MPa；初始气柱高 <b>"+nf(h0,0)+"</b> m"+(h0>tvd*0.1?"（偏高，优先体积法分段排气）":"")+"；末步套压 <b>"+nf(lastP,2)+"</b> MPa，重浆返出后理论套压≈<b>"+nf(pEnd,2)+"</b> MPa（趋零为佳）。"+(stopNote?"<span class='warn'>"+stopNote+"——按台阶降节流/转加重，勿硬顶。</span>":"各步套压与鞋处当量均在限内，按表逐步开大节流执行。")+"本表与 wm 时序卡互为立/套压两侧，现场以实测立套压双跟踪修正。";
  box.innerHTML=txt;
  window._wkLast={Pb:Pb,h0:h0,rows:rows,pEnd:pEnd,stop:stopNote};
  return window._wkLast;
}
function wkSave(){var q=window._wkLast||wkCalc();if(!q){flash("wkflash","先生成");return}
  ledger("压井套压跟踪","Pb "+nf(q.Pb,2)+"MPa 气柱"+nf(q.h0,0)+"m 末步"+nf(q.rows[q.rows.length-1][3],2)+"MPa"+(q.stop?(" 止："+q.stop):""),q.rows);
  flash("wkflash","已记台账");}
function wkXls(){var q=window._wkLast||wkCalc();if(!q){flash("wkflash","先生成");return}
  var h="<table><tr><th>累计泵入m³</th><th>气柱高m</th><th>气柱体积m³</th><th>套压MPa</th><th>鞋处当量</th><th>判读</th></tr>";
  q.rows.forEach(function(r){h+="<tr>"+r.map(function(c){return "<td>"+String(c).replace(/<[^>]*>/g,"")+"</td>"}).join("")+"</tr>"});
  h+="</table><p>恒底压 "+nf(q.Pb,2)+" MPa；重浆返出理论套压 "+nf(q.pEnd,2)+" MPa</p>";
  dl("压井套压跟踪表.xls",xlsWrap("压井套压逐步跟踪表",h),"application/vnd.ms-excel");
  flash("wkflash","已导出");}

/* ============ v35 卡2：环空桥堵-压力台阶剖面 ============ */
function tr2Calc(){
  var box=document.getElementById("tr2Verd"); if(!box)return null;
  var tvd=gv("tr2Tvd"),rho=gv("tr2Rho"),top=gv("tr2Top"),bot=gv("tr2Bot"),ann=gv("tr2Ann"),
      sicp=gv("tr2Sicp"),br=gv("tr2Br"),cap=gv("tr2Cap"),fg=gv("tr2Fg"),shoe=gv("tr2Shoe"),
      q=gv("tr2Q"),perm=gv("tr2Perm");
  if(!(tvd>0&&rho>0&&bot>top&&top>0&&ann>0)){flash("tr2flash","检查 TVD/密度/堵段顶<底/环空容积");return null}
  if(!(bot<tvd))  {flash("tr2flash","堵段底深须小于井深");return null}
  if(!(perm>=0&&perm<=1))perm=0.15;
  var Lb=bot-top;
  var psub=0,jump=0,emdShoe=0,util=0;
  var areaM=ann/1000;              /* m² per m 即 m³/m */
  var va=(q>0? q/1000/Math.max(areaM,1e-6):0);
  /* 台阶突增经验口径：突增 = 渗透折减 × (沿程压耗 + 0.02·Q 渗流项) */
  var dSeal=Math.max(perm*(0.048*rho*va*va*Lb/1000+0.05*q*Lb/100),0.05);
  /* 台阶表：自底向上扫描 */
  var step=Math.max(Math.round((tvd-top)/12/10)*10,50);
  var h="<tr><th>深度 m</th><th>区段</th><th>台阶压力 MPa</th><th>静液柱 MPa</th><th>压差(压−柱) MPa</th><th>鞋处合压当量</th><th>判定</th></tr>";
  var prevP=null, skipJ=0;
  for(var z=tvd;z>=Math.max(top-step,0);z-=step){
    var zone, pZ, hyd=0.0098*rho*z;
    if(z>=bot){
      /* 堵段以下：独立承压 = SICP + 扩散摩阻 */
      zone="堵下"; pZ=sicp+dSeal; psub=pZ;
    } else if(z>top){
      /* 堵段内：线性降压 */
      zone="堵段"; pZ=sicp+dSeal*(bot-z)/Lb;
    } else {
      /* 堵段以上：井口实测段，只显示真实套压 SICP，不参与台阶差（prevP 置空，防堵上-堵段交界假突增） */
      zone="堵上"; pZ=sicp; skipJ=1;
    }
    var ddp=pZ-hyd;
    var emd=(pZ+hyd)/(0.0098*Math.max(z,1));
    var jumpHere=(prevP!==null&&!skipJ)?(prevP-pZ):0;
    if(jumpHere>jump)jump=jumpHere;
    if(skipJ)prevP=null;else prevP=pZ;
    var tag=(pZ>cap?"超套压上限":(emd>fg?"超破裂":"OK"));
    h+="<tr"+((pZ>cap||emd>fg)?" style='color:#888;background:#f4f4f4'":"")+(zone==="堵段"?" style='background:#fff7e0'":"")+"><td>"+nf(z,0)+"</td><td>"+zone+"</td><td>"+nf(pZ,2)+"</td><td>"+nf(hyd,2)+"</td><td>"+nf(ddp,2)+"</td><td>"+nf(emd,3)+"</td><td>"+tag+"</td></tr>";
  }
  emdShoe=(psub+0.0098*rho*shoe)/(0.0098*Math.max(shoe,1));
  util=br>0? psub/br*100 : 0;
  setH("tr2tbl","<table class='tbl'>"+h+"</table>");
  setT("tr2Psub",nf(psub,2));setT("tr2Jump",nf(jump,2));setT("tr2Va",nf(va,2));
  setT("tr2Emd",nf(emdShoe,3));setT("tr2Util",nf(util,0)+"%");
  var txt="桥堵段 "+nf(top,0)+"~"+nf(bot,0)+" m（厚 "+nf(Lb,0)+" m）。台阶判读：堵下段套压需求 <b>"+nf(psub,2)+" MPa</b>，堵段上下突增 <b>"+nf(jump,2)+" MPa</b>"+(jump>=0.5?"——台阶清晰，桥堵特征成立":"——台阶 &lt;0.5 MPa，也可能是砂桥/水泥塞残留或密度差假象，先核泥浆性能曲线")+"。";
  if(util>100)txt+="<span class='warn'> 堵下压力已超堵段承压能力 "+nf(br,1)+" MPa：堵封会被顶开形成瞬时大溢流，禁止继续向环空憋压，走管内压井+控制套压。</span>";
  else if(util>70)txt+=" 承压利用 "+nf(util,0)+"%，堵段随时可能失封——套压带按 ≤"+nf(br*0.7,1)+" MPa 执行。";
  if(emdShoe>fg)txt+="<span class='warn'> 鞋处合压当量 "+nf(emdShoe,3)+" 超破裂线 "+nf(fg,2)+"，压住堵下会压漏鞋处，先降套压阈值走加重降密。</span>";
  if(psub>cap)txt+="<span class='warn'> 堵下段套压需求 "+nf(psub,2)+" MPa 超套压上限 "+nf(cap,1)+" MPa：走管柱内循环减压或钻开堵塞。</span>";
  if(q>0&&va<0.25)txt+=" 环空上返 "+nf(va,2)+" m/s 偏低，冲堵颗粒难以返出，避免长时间低速冲堵造成完全堵死。";
  txt+=" 常规对照：若无桥堵，环空循环压耗应随深度连续渐变（台阶差 &lt;0.2 MPa）；出现集中突增即指向部分环空封隔。";
  box.innerHTML=txt;
  window._tr2Last={psub:psub,jump:jump,va:va,emdShoe:emdShoe,util:util,br:br,cap:cap,rho:rho,tvd:tvd};
  return window._tr2Last;
}
function tr2Save(){var q=window._tr2Last||tr2Calc();if(!q){flash("tr2flash","先生成");return}
  ledger("环空桥堵判读","堵下套压需求 "+nf(q.psub,2)+" MPa 台阶突增 "+nf(q.jump,2)+" MPa 承压利用 "+nf(q.util,0)+"%");
  flash("tr2flash","已记台账");}

/* ============ v30 卡2：喷嘴半堵-水眼堵塞筛查 ============ */
function bcCalc(){
  var box=document.getElementById("bcVerd"); if(!box)return null;
  var P0=gv("bcP0"),P1=gv("bcP1"),Q=gv("bcQ"),rho=gv("bcRho"),
      Pb0=gv("bcPb0"),eye=gv("bcEye"),sp0=gv("bcSp0"),sp1=gv("bcSp1");
  var lf=window._lfLast;
  if(lf&&lf.TNS>0&&!gv("bcEye")){sv("bcEye",nf(lf.TNS/3,1));eye=gv("bcEye");}
  if(lf&&lf.Pb0>0&&!gv("bcPb0")){sv("bcPb0",nf(lf.Pb0,2));Pb0=gv("bcPb0");}
  if(!(P0>0&&P1>0&&Pb0>0&&eye>0)){
    box.innerHTML="参数不足——基线立压/当前立压/钻头压降/单眼面积需填写（lf 卡算过会自动带入水眼参数）。";
    setH("bctbl","");setT("bcRatio","—");setT("bcPlug","—");setT("bcSlip","—");setT("bcDir","—");
    window._bcLast=null;return null;
  }
  if(!(rho>0))rho=1.20; if(!(sp0>0))sp0=60; if(!(sp1>0))sp1=sp0;
  var dP=P1-P0;
  var slipPct=(sp1-sp0)/sp0*100;
  var ratio=NaN,plug=NaN,dir="";
  if(Math.abs(slipPct)<3){
    // 泵冲持平：面积反演。同排量下压差升→过流面积缩。A/A0=√(Pb0/(Pb0+dP))（以钻头压降项主导近似）
    if(dP>0.05){ratio=Math.sqrt(Pb0/(Pb0+dP))*100;
      var Aeff=eye*ratio/100;
      plug=Math.sqrt(Math.max(eye-Aeff,0))/0.886;
      if(ratio>96)dir="面积无显著损失：查地面管汇/立管传感器";
      else if(ratio>88)dir="半堵量级：查砂样/泵压波动，择机起钻";
      else if(ratio>70)dir="一眼近半堵或两眼微堵：准备起钻 clear";
      else dir="疑似水眼脱落堵塞或环空缩径：立即核对泵压振荡+扭矩";
    } else if(dP<-0.5){dir="立压反而下降：优先查钻具刺漏（跑 lf 卡）";ratio=100;plug=0}
    else {dir="压差在噪声带内：暂无堵塞指向";ratio=100;plug=0}
  } else if(slipPct<-3&&dP>0.05){
    dir="泵冲降而立压升：优先查泵阀/上水（跑 pl 卡 SL），非堵塞";ratio=NaN;plug=NaN;
  } else if(slipPct<-3){
    dir="泵冲亏缺致立压降：排量不足，先恢复泵效";ratio=NaN;plug=NaN;
  } else {
    dir="泵冲提而立压升：属正常排量效应，非同排量对比，先复位泵冲再筛查";ratio=NaN;plug=NaN;
  }
  var h="<tr><th>堵塞率 %</th><th>单眼有效面积 mm²</th><th>预期钻头压降 MPa</th><th>预期立压 MPa</th><th>预期泵冲需求 spm</th></tr>";
  [0,10,20,30,40,50,60].forEach(function(pc){
    var A=eye*(1-pc/100);
    var pb=Pb0*Math.pow(eye/A,2);
    var pexp=P0+(pb-Pb0);
    var spn=(sp1>0)?sp1:sp0;
    h+="<tr"+(isFinite(ratio)&&Math.abs((100-pc)-ratio)<6?" style='background:rgba(255,159,67,.12)'":"")+"><td>"+pc+"</td><td>"+nf(A,1)+"</td><td>"+nf(pb,2)+"</td><td>"+nf(pexp,2)+"</td><td>"+nf(spn,0)+"</td></tr>";
  });
  setH("bctbl",h);
  setT("bcRatio",isFinite(ratio)?nf(ratio,1):"—");
  setT("bcPlug",isFinite(plug)&&plug>0.05?nf(plug,1):"—");
  setT("bcSlip",nf(slipPct,1));
  setT("bcDir",dir||"—");
  box.innerHTML="同排量口径下压差 <b>"+nf(dP,2)+"</b> MPa，泵冲偏差 <b>"+nf(slipPct,1)+"</b>%。指向：<b>"+(dir||"—")+"</b>。堵塞筛查为间接反演——确认以起钻目视水眼/砂样筛分与泵压振荡记录为准。";
  window._bcLast={dP:dP,ratio:ratio,plug:plug,slip:slipPct,dir:dir};
  return window._bcLast;
}
function bcSave(){var q=window._bcLast||bcCalc();if(!q){flash("bcflash","先筛查");return}
  ledger("水眼堵塞筛查","ΔP "+nf(q.dP,2)+"MPa 面积比"+(isFinite(q.ratio)?nf(q.ratio,1)+"%":"—")+" 堵径"+(isFinite(q.plug)?nf(q.plug,1)+"mm":"—")+" "+q.dir);
  flash("bcflash","已记台账");}

/* ============ v30 卡3：起下钻时效对标邻井 ============ */
function tbStat(w){
  var tr=w.tr||[],tRip=0,tTrips=0;
  tr.forEach(function(x){var c=x.cat||"";if(/起钻|下钻|起下钻/.test(c)){tRip+=(x.min||0);tTrips++}});
  var dep=(w.base&&parseFloat(w.base.depth))||0;
  return {rip:tRip,trips:tTrips,dep:dep};
}
function tbCalc(){
  var box=document.getElementById("tbVerd"); if(!box)return null;
  var name=(document.getElementById("tbWell")||{}).value||"";
  var bin=gv("tbBin")||1000, cur=gv("tbCur"), std=gv("tbStand")||27;
  var cand=DB.wells.filter(function(w){return w.name===name});
  if(!cand.length&&name){box.innerHTML="台账里没有名为「"+esc(name)+"」的井——切换到该井录入起下钻记录后再对标。";setH("tbtbl","");window._tbLast=null;return null}
  var cw=W(), ref=cand[0];
  var a=tbStat(cw), b=ref&&ref!==cw?tbStat(ref):null;
  var h="<tr><th>项目</th><th>本井 "+esc(cw.name||"")+"</th><th>对标 "+esc(ref?ref.name:"—")+"</th><th>对比</th></tr>";
  var verdict="";
  if(!b){
    box.innerHTML="填写邻井名后对标。邻井也需在本工具箱建井并录入「起下钻记录」（时效页，类别含 起钻/下钻）。当前本井 tr 起下钻合计 "+nf(a.rip,0)+" min / 约 "+a.trips+" 趟。";
    setH("tbtbl",h);window._tbLast=null;return null;
  }
  var perA=a.dep>0?a.rip/(a.dep/1000):NaN;   // min/1000m
  var perB=b.dep>0?b.rip/(b.dep/1000):NaN;
  var cmp=isFinite(perB)?("<b>"+nf(perB,0)+"</b> min/1000m（深度"+nf(b.dep,0)+"m）"):"—";
  h+="<tr><td>起下钻累计</td><td>"+nf(a.rip,0)+" min / "+a.trips+" 条</td><td>"+nf(b.rip,0)+" min / "+b.trips+" 条</td><td>"+(isFinite(perA)&&isFinite(perB)?(perA<=perB*0.85?"<span class='ok'>本井快 ≥15%</span>":(perA>=perB*1.15?"<span class='warn'>本井慢 ≥15%</span>":"<span style='color:#c77b00'>同水平（±15%内）</span>")):"—")+"</td></tr>";
  h+="<tr><td>每1000m 起下钻分钟</td><td>"+nf(perA,0)+"</td><td>"+nf(perB,0)+"</td><td>"+cmp+"</td></tr>";
  h+="<tr><td>趟均（当前手填）</td><td>"+nf(cur,0)+" min（"+(std>0?nf(cur/std,2):"—")+" min/柱）</td><td>"+(b.trips?nf(b.rip/b.trips,0)+" min/趟":"—")+"</td><td>参考</td></tr>";
  // 分箱对照
  var nb=Math.max(1,Math.floor(Math.min(a.dep,b.dep)/bin));
  if(nb>=1){
    h+="<tr><th>深度箱</th><th>本井 min/1000m</th><th>邻井 min/1000m</th><th>差距</th></tr>";
    // tr 无深度字段：按井深均摊（同口径），分箱给整段均摊值，注明
    for(var i=0;i<nb&&i<8;i++){
      h+="<tr><td>"+(i*bin)+"-"+((i+1)*bin)+" m</td><td>"+nf(perA,0)+"*</td><td>"+nf(perB,0)+"*</td><td>"+(isFinite(perA)&&isFinite(perB)?nf((perA-perB)/perB*100,0)+"%":"—")+"</td></tr>";
    }
  }
  setH("tbtbl",h);
  verdict="本井 "+nf(perA,0)+" vs 邻井 "+nf(perB,0)+" min/1000m（"+(isFinite(perA)&&isFinite(perB)?nf((perA-perB)/perB*100,0)+"%":"—")+"）。* 因 tr 台账无深度字段，分箱为全井均摊近似——归因先看②中断占比（时效页 tra 卡），再看趟组织（吊卡/卡瓦/气动绞车）。正式对标以邻井日报起下钻专列为准。";
  box.innerHTML=verdict;
  window._tbLast={perA:perA,perB:perB,ripA:a.rip,ripB:b.rip,name:ref.name};
  return window._tbLast;
}
function tbSave(){var q=window._tbLast||tbCalc();if(!q){flash("tbflash","先对标");return}
  W().tb.push({t:stamp(),ref:q.name,perA:q.perA,perB:q.perB});save();renderHome();
  ledger("起下钻对标","vs "+q.name+"："+nf(q.perA,0)+" vs "+nf(q.perB,0)+" min/1000m");
  flash("tbflash","已记台账");}

/* ============ v30 卡4：水泥浆失重-液柱压降时序 ============ */
function ls2Calc(){
  var box=document.getElementById("ls2Verd"); if(!box)return null;
  var tvd=gv("ls2Tvd"),rho=gv("ls2Rho"),loss=gv("ls2Loss"),t50=gv("ls2T50"),
      mul=gv("ls2Mul"),t75=gv("ls2T75"),need=gv("ls2Need"),valve=gv("ls2Valve");
  if(!(tvd>0&&rho>0&&loss>=0&&t50>0&&t75>0)){
    box.innerHTML="参数不足——垂深/浆密度/失重率/半衰期/T75 需填写。";
    setH("ls2tbl","");setT("ls2P0","—");setT("ls2Def","—");setT("ls2Pk","—");setT("ls2Zero","—");
    window._ls2Last=null;return null;
  }
  if(!(mul>0))mul=2.4; if(!(need>0))need=0; if(!(valve>0))valve=14;
  var P0=0.0098*rho*tvd;                    // 静液柱初值
  var defTot=P0*loss/100;                   // 稳态亏缺上限（失重率口径）
  var tot=t50*mul;                          // 收敛龄期
  var se=window._seLast;
  var rows=[],pk=0,zero=NaN,pkT=0;
  var marks=[0,0.5,1,1.5,2,2.5,3,4,5,6,8,10,12,16,24];
  marks.forEach(function(t){
    var def=defTot*(1-Math.pow(2,-Math.min(t,tot)/t50));
    var MU=Math.pow(t/t75,2.2);                            // 强度发展份额(0~1+)
    var col=P0-def;                                        // 液柱有效压力
    var bear=Math.min(MU,1)*P0*0.35;                       // 结构承载份额（35% 上限经验）
    // 需要回压 = 设计回压 − 结构承载 − (失重造成的自由液柱亏缺由回压补? 亏缺即环空压力损失，须由回压补回)
    var req=Math.max(need+def-bear,0);
    var note="";
    if(t>=tot)note="失重到位";
    if(req>valve*0.7&&req<=valve)note="回压阀利用>70%";
    if(req>valve){note="<span class='warn'>超回压阀等级！</span>";}
    if(isNaN(zero)&&req<=0.01)zero=t;
    if(req>pk){pk=req;pkT=t}
    rows.push([nf(t,1),nf(def,2),nf(col,2),nf(Math.min(MU,1.2),2),nf(req,2),note||"—"]);
  });
  var h="<tr><th>龄期 h</th><th>失重亏缺 MPa</th><th>液柱有效压力 MPa</th><th>强度份额 MU</th><th>回压需求 MPa</th><th>判读</th></tr>";
  rows.forEach(function(r){h+="<tr>"+r.map(function(c){return "<td>"+c+"</td>"}).join("")+"</tr>"});
  setH("ls2tbl",h);
  setT("ls2P0",nf(P0,2));setT("ls2Def",nf(defTot,2));setT("ls2Pk",nf(pk,2));setT("ls2Zero",isNaN(zero)?">24":nf(zero,1));
  var util=pk/valve*100;
  var txt="静液柱 <b>"+nf(P0,2)+"</b> MPa，稳态失重亏缺 <b>"+nf(defTot,2)+"</b> MPa（"+nf(loss,0)+"%），峰值回压需求 <b>"+nf(pk,2)+"</b> MPa（"+nf(pkT,1)+"h 附近），阀利用率 <b>"+nf(util,0)+"</b>%"+(util>70?"<span class='warn'>——建议换高一级阀或分段回压</span>":"（限内）")+"。"+(se?("se 卡碰压 "+nf(se.tBump,1)+"min、泄压观察 "+nf(se.tRelax,1)+"h 与此表龄期对齐执行。"):"")+"失重率若 >20%：属浆体配方问题（加重沉降/游离液），改配方优先于扛回压。正式以 API 失重实验与井口实测为准。";
  box.innerHTML=txt;
  window._ls2Last={P0:P0,def:defTot,pk:pk,pkT:pkT,zero:zero,util:util,rows:rows};
  return window._ls2Last;
}
function ls2Save(){var q=window._ls2Last||ls2Calc();if(!q){flash("ls2flash","先生成");return}
  ledger("失重液柱时序","亏缺"+nf(q.def,2)+"MPa 峰值回压"+nf(q.pk,2)+"MPa@"+nf(q.pkT,1)+"h 阀利用"+nf(q.util,0)+"%",q.rows);
  flash("ls2flash","已记台账");}



/* 启动 */
try{renderAll()}catch(e){console.error('renderAll init error',e)}
try{goTab('p-home')}catch(e){}
