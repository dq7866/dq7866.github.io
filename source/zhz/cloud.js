/* ============================================================
   知作坊 · 同源后端通道（/zhz/cloud.js）
   第一阶段只提供留言板；游戏排行榜、存档、房间等第二阶段迁移。
   ============================================================ */
(function () {
  "use strict";
  if (window.ZHZ) return;

  function rpc(fn, args) {
    return fetch("/api/zhz-rpc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fn: fn, args: args || {} })
    }).then(function (r) { return r.json(); }).catch(function () {
      return { ok: false, reason: "network", message: "留言服务暂时不可用" };
    });
  }

  function call(msg, timeoutMs) {
    var type = String((msg && msg.type) || "");
    var fn, args;

    if (type === "msg:list") {
      fn = "msg_list";
      args = { limit: Number(msg.limit) || 50 };
    } else if (type === "msg:post") {
      fn = "msg_post";
      args = { nickname: msg.nickname || "", content: msg.content || "", device: msg.device || "" };
    } else {
      return Promise.resolve({ type: type, ok: false, offline: true, message: "该云端功能尚未迁移" });
    }

    return rpc(fn, args).then(function (res) {
      if (!res || res.ok === false) {
        return { type: type, ok: false, reason: (res && res.reason) || "error", message: (res && res.message) || "服务暂时不可用" };
      }
      var d = res.data || {};
      if (type === "msg:list") return { type: type, ok: true, rows: d.rows || [] };
      return { type: type, ok: true, reason: d.reason || "", id: d.id };
    });
  }

  window.ZHZ = { call: call, origin: location.origin };
})();
