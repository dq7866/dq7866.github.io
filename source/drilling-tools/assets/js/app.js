/* ==========================================================================
   钻井工程师现场工具箱 · 应用外壳
   导航 / 工作台 / 全局搜索 / 模块索引 / 主题 / 设置 / 打印
   ========================================================================== */
(function () {
  "use strict";

  var UI_KEY = "dsetk_ui_v1";
  var UI = loadUI();
  var CURRENT = "p-home";

  /* ---------------- 基础工具 ---------------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function loadUI() {
    var d = { theme: "system", density: "comfortable", fontSize: 16, formula: true };
    try { return Object.assign(d, JSON.parse(localStorage.getItem(UI_KEY) || "{}")); } catch (e) { return d; }
  }
  function saveUI() { try { localStorage.setItem(UI_KEY, JSON.stringify(UI)); } catch (e) {} }
  function pageTitle(id) {
    var p = document.getElementById(id);
    return p && p.dataset.title ? p.dataset.title : "工作台";
  }
  function pageGroup(id) {
    var p = document.getElementById(id);
    return p && p.dataset.group ? p.dataset.group : "总览";
  }

  function applyUI() {
    var root = document.documentElement;
    var t = UI.theme;
    if (t === "system") {
      t = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    root.setAttribute("data-theme", t);
    root.setAttribute("data-density", UI.density === "compact" ? "compact" : "comfortable");
    root.setAttribute("data-formula", UI.formula ? "on" : "off");
    root.style.fontSize = (UI.fontSize || 16) + "px";
    var btn = document.getElementById("btnTheme");
    if (btn) {
      btn.title = t === "dark" ? "切换为浅色" : "切换为深色";
      var use = btn.querySelector("use");
      if (use) use.setAttribute("href", t === "dark" ? "#i-sun" : "#i-moon");
    }
  }
  function saveLocal(fn) { try { fn(); } catch (e) {} }

  /* ---------------- 通知 ---------------- */
  function toast(msg) {
    var box = document.getElementById("toastBox");
    if (!box) { return; }
    var el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () { el.style.opacity = "0"; el.style.transform = "translateY(6px)"; }, 2400);
    setTimeout(function () { el.remove(); }, 2800);
  }
  window.dsetkToast = toast;

  /* ---------------- 导航 ---------------- */
  function navigate(pageId, toolId, opts) {
    opts = opts || {};
    var page = document.getElementById(pageId);
    if (!page) return;
    CURRENT = pageId;
    $$("section.page").forEach(function (s) { s.classList.toggle("active", s.id === pageId); });
    $$(".nav-item").forEach(function (a) { a.classList.toggle("active", a.dataset.nav === pageId); });
    var crumb = document.getElementById("crumbPage");
    if (crumb) crumb.textContent = pageTitle(pageId);
    var grp = document.getElementById("crumbGroup");
    if (grp) grp.textContent = pageGroup(pageId);
    closeSidebar();

    if (pageId === "p-data") {
      saveLocal(function () { renderLedger(); renderCal(); renderCMP(); });
    }
    if (pageId === "p-home") {
      saveLocal(function () { window.renderHome(); });
    }

    if (!opts.noHash) {
      var h = "#" + pageId + (toolId ? "/" + toolId : "");
      if (location.hash !== h) {
        try { history.replaceState(null, "", h); } catch (e) { location.hash = h; }
      }
    }
    if (toolId) {
      setTimeout(function () { focusTool(toolId); }, 30);
    } else if (!opts.keepScroll) {
      window.scrollTo(0, 0);
    }
  }
  window.__nav = navigate;

  function focusTool(toolId) {
    var el = document.getElementById(toolId);
    if (!el) return;
    el.classList.remove("collapsed");
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.classList.remove("pulse");
    void el.offsetWidth;
    el.classList.add("pulse");
    setTimeout(function () { el.classList.remove("pulse"); }, 1900);
  }

  function bindNav() {
    $$(".nav-item").forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        navigate(a.dataset.nav);
      });
    });
    $$("[data-nav]").forEach(function (el) {
      if (el.classList.contains("nav-item")) return;
      el.addEventListener("click", function (e) {
        e.preventDefault();
        navigate(el.dataset.nav);
      });
    });
    window.addEventListener("hashchange", function () {
      var h = location.hash.replace(/^#/, "");
      if (!h) return;
      var parts = h.split("/");
      if (parts[0] !== CURRENT || parts[1]) navigate(parts[0], parts[1] || null, { noHash: true });
    });
  }

  function closeSidebar() {
    var sb = document.getElementById("sidebar");
    var sc = document.getElementById("sidebarScrim");
    if (sb) sb.classList.remove("open");
    if (sc) sc.classList.remove("show");
  }

  /* ---------------- 卡片装饰 ---------------- */
  var TOOL_SEQ = 0;
  function decorateCards() {
    $$("section.page").forEach(function (page) {
      if (page.id === "p-home") return;
      $$(".card", page).forEach(function (card, idx) {
        if (card.dataset.decorated) return;
        card.dataset.decorated = "1";
        var kids = Array.prototype.slice.call(card.children);
        var head = null, headIdx = -1;
        for (var i = 0; i < kids.length; i++) {
          if (/^H[23]$/.test(kids[i].tagName)) { head = kids[i]; headIdx = i; break; }
        }
        if (!head) return;
        TOOL_SEQ++;
        var slug = page.id.replace(/^p-/, "") + "-" + (idx + 1) + "-" + TOOL_SEQ;
        if (!card.id) card.id = "tool-" + slug;
        card.dataset.toolTitle = (head.textContent || "").replace(/\s+/g, " ").trim();
        card.dataset.page = page.id;

        var body = document.createElement("div");
        body.className = "card-body";
        kids.slice(headIdx + 1).forEach(function (el) { body.appendChild(el); });
        card.appendChild(body);

        var tools = document.createElement("div");
        tools.className = "card-tools";
        tools.innerHTML =
          '<button class="collapse" type="button" title="折叠 / 展开" aria-label="折叠">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>' +
          "</button>";
        card.insertBefore(tools, card.firstChild);
        tools.querySelector(".collapse").addEventListener("click", function () {
          card.classList.toggle("collapsed");
        });
      });
    });
  }

  /* ---------------- 模块索引与筛选 ---------------- */
  function buildRails() {
    $$("section.page").forEach(function (page) {
      if (page.id === "p-home") return;
      var rail = document.getElementById("rail-" + page.id);
      if (!rail) return;
      var cards = $$(".card", page);
      rail.innerHTML = "";
      cards.forEach(function (card, i) {
        var t = card.dataset.toolTitle || ("工具 " + (i + 1));
        var chip = document.createElement("button");
        chip.className = "tool-chip";
        chip.type = "button";
        chip.dataset.tool = card.id;
        chip.innerHTML = '<span class="t">' + escapeHtml(t) + '</span><span class="n">' + (i + 1) + "</span>";
        chip.title = t;
        chip.addEventListener("click", function () {
          card.classList.remove("collapsed");
          card.scrollIntoView({ behavior: "smooth", block: "start" });
          chip.blur();
        });
        rail.appendChild(chip);
      });
      if (cards.length < 2) rail.style.display = "none";

      var filter = page.querySelector(".page-filter");
      if (filter) {
        filter.addEventListener("input", function () {
          var q = filter.value.trim().toLowerCase();
          var shown = 0;
          cards.forEach(function (card) {
            var hit = !q || (card.textContent || "").toLowerCase().indexOf(q) > -1;
            card.classList.toggle("hidden-tool", !hit);
            var chip = rail.querySelector('[data-tool="' + card.id + '"]');
            if (chip) chip.style.display = hit ? "" : "none";
            if (hit) shown++;
          });
          var empty = page.querySelector(".filter-empty");
          if (!empty) {
            empty = document.createElement("div");
            empty.className = "filter-empty mut";
            empty.style.padding = "22px 4px";
            empty.textContent = "没有匹配的工具，换个关键词试试。";
            var host = rail.parentNode;
            host.insertBefore(empty, rail.nextSibling);
          }
          empty.style.display = shown ? "none" : "block";
        });
      }
    });
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* 滚动高亮当前工具 */
  function bindScrollSpy() {
    var ticking = false;
    window.addEventListener("scroll", function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        ticking = false;
        var page = document.getElementById(CURRENT);
        if (!page || page.id === "p-home") return;
        var rail = document.getElementById("rail-" + page.id);
        if (!rail) return;
        var cards = $$(".card:not(.hidden-tool)", page);
        var top = 150, best = null;
        cards.forEach(function (c) {
          if (c.getBoundingClientRect().top <= top) best = c;
        });
        if (!best) best = cards[0];
        $$(".tool-chip", rail).forEach(function (chip) {
          chip.classList.toggle("active", best && chip.dataset.tool === best.id);
        });
      });
    }, { passive: true });
  }

  /* ---------------- 工作台 ---------------- */
  function renderHome() {
    if (typeof W !== "function") return;
    var w;
    try { w = W(); } catch (e) { return; }
    if (!w) return;
    var b = w.base || {};
    var led = w.ledgers || [];
    var todo = (w.todo || []).length;
    var risk = riskCount(led);
    var score = completeness(w);

    setText("heroName", w.name || "未命名井");
    setText("heroType", b.type || "直井");
    setText("heroDepth", num(b.depth, 0));
    setText("heroTvd", num(b.tvd, 0));
    setText("heroMud", num(b.mud, 2));
    setText("heroLedger", String(led.length));
    setText("heroBit", b.bit ? "钻头程序：" + b.bit : "尚未填写钻头程序");

    var grid = document.getElementById("homegrid");
    if (grid) {
      grid.innerHTML = [
        kpi("井深 / 垂深", num(b.depth, 0) + '<small>m</small>', "垂深 " + num(b.tvd, 0) + " m"),
        kpi("钻井液密度", num(b.mud, 2) + '<small>g/cm³</small>', "井型 " + (b.type || "—")),
        kpi("施工台账", String(led.length) + '<small>条</small>', "本机保存 · 本井独立"),
        kpi("待办事项", String(todo) + '<small>项</small>', todo ? "接班前逐项确认" : "暂无待办"),
        kpi("近 7 日风险记录", String(risk) + '<small>条</small>', risk ? "井控 / 卡点 / 漏失类" : "暂无风险类记录", risk ? "k-risk" : "k-ok"),
        kpi("基础资料完整度", score + '<small>%</small>', score >= 75 ? "资料较完整" : "建议补齐套管 / 钻具 / 参数", score >= 75 ? "k-ok" : "k-gold")
      ].join("");
    }

    var tbl = document.getElementById("hometbl");
    if (tbl) {
      var L = led.slice(-8).reverse();
      tbl.innerHTML = L.length
        ? "<tr><th>时间</th><th>类别</th><th>摘要</th></tr>" +
          L.map(function (r) {
            return "<tr><td style='white-space:nowrap'>" + escapeHtml(r.t) + "</td><td>" + escapeHtml(r.type) + "</td><td style='text-align:left'>" + escapeHtml(r.detail) + "</td></tr>";
          }).join("")
        : '<tr><td class="mut" style="text-align:left;padding:14px 6px">暂无记录。各模块计算完成后点“记入台账”，即可在此留痕。</td></tr>';
    }
    if (typeof renderTodo === "function") { try { renderTodo(); } catch (e) {} }
  }
  window.renderHome = renderHome;

  function kpi(label, value, sub, cls) {
    return '<div class="kpi-card ' + (cls || "") + '">' +
      '<div class="kpi-label">' + escapeHtml(label) + "</div>" +
      '<div class="kpi-value">' + value + "</div>" +
      '<div class="kpi-sub">' + escapeHtml(sub) + "</div></div>";
  }
  function setText(id, v) { var el = document.getElementById(id); if (el) el.textContent = v; }
  function num(v, d) { var n = Number(v); return isFinite(n) ? n.toFixed(d) : "—"; }
  function riskCount(led) {
    var limit = Date.now() - 7 * 24 * 3600 * 1000, n = 0;
    led.forEach(function (r) {
      var d = new Date(String(r.t || "").replace(/-/g, "/"));
      if (d.getTime() >= limit && /井控|压井|溢流|井涌|卡点|卡钻|解卡|井漏|漏失|堵漏|事故|气侵|H2S|硫化氢/.test(String(r.type || ""))) n++;
    });
    return n;
  }
  function completeness(w) {
    var b = w.base || {};
    var checks = [
      Number(b.depth) > 0,
      Number(b.tvd) > 0,
      Number(b.mud) > 0,
      !!b.bit,
      !!(w.bha && w.bha.length),
      !!(w.stn && w.stn.length),
      !!(w.ledgers && w.ledgers.length),
      !!(w.rd && w.rd.length)
    ];
    return Math.round(checks.filter(Boolean).length / checks.length * 100);
  }

  function buildQuick() {
    var host = document.getElementById("quickGrid");
    if (!host || host.dataset.done) return;
    host.dataset.done = "1";
    var items = [
      ["p-bha", "配钻具", "BHA 浮重、中和点与延伸极限"],
      ["p-killing", "井控压井", "关井参数、压井密度与施工时序"],
      ["p-stuck", "卡点解卡", "伸长法卡点、判别与解卡决策"],
      ["p-cement", "固井设计", "注灰量、顶替与候凝回压"],
      ["p-hyd", "水力环空", "泵压压耗、钻头水力与 ECD"],
      ["p-mudvol", "钻井液", "容积、加重、防塌与岩屑床"],
      ["p-strength", "套管强度", "抗挤抗内压、疲劳与磨损"],
      ["p-data", "台账报表", "施工台账、日报与数据备份"]
    ];
    host.innerHTML = items.map(function (it) {
      var page = document.getElementById(it[0]);
      var icon = page ? page.dataset.icon : "doc";
      return '<div class="quick-tile" data-nav="' + it[0] + '">' +
        '<div class="quick-ico"><svg><use href="#i-' + icon + '"></use></svg></div>' +
        "<div><div class=\"quick-t\">" + it[1] + '</div><div class="quick-d">' + it[2] + "</div></div></div>";
    }).join("");
    $$(".quick-tile", host).forEach(function (t) {
      t.addEventListener("click", function () { navigate(t.dataset.nav); });
    });
  }

  /* ---------------- 导航计数 ---------------- */
  function fillNavCounts() {
    $$(".nav-item").forEach(function (a) {
      var page = document.getElementById(a.dataset.nav);
      if (!page) return;
      var n = page.id === "p-home" ? 0 : $$(".card", page).length;
      var badge = a.querySelector(".nav-badge");
      if (badge) badge.textContent = n ? n : "";
      if (!n) badge && (badge.style.display = "none");
    });
  }

  /* ---------------- 全局搜索 ---------------- */
  var INDEX = [];
  function buildIndex() {
    INDEX = [];
    $$("section.page").forEach(function (page) {
      var pt = page.dataset.title || "";
      INDEX.push({ page: page.id, tool: null, title: pt, sub: page.dataset.desc || "", icon: page.dataset.icon || "doc", order: 1 });
      $$(".card", page).forEach(function (card) {
        if (!card.dataset.toolTitle) return;
        if (page.id === "p-home") return;
        INDEX.push({
          page: page.id, tool: card.id, title: card.dataset.toolTitle,
          sub: pt, icon: page.dataset.icon || "doc", order: 2, text: (card.textContent || "").slice(0, 500)
        });
      });
    });
  }
  function openPalette() {
    var ov = document.getElementById("paletteOverlay");
    if (!ov) return;
    ov.classList.add("open");
    var input = document.getElementById("paletteInput");
    input.value = "";
    renderPalette("");
    setTimeout(function () { input.focus(); }, 20);
  }
  function closePalette() {
    var ov = document.getElementById("paletteOverlay");
    if (ov) ov.classList.remove("open");
  }
  function renderPalette(q) {
    var list = document.getElementById("paletteList");
    if (!list) return;
    q = q.trim().toLowerCase();
    var hits = INDEX.filter(function (it) {
      if (!q) return it.order === 1 || it.order === 2;
      return (it.title + " " + it.sub + " " + (it.text || "")).toLowerCase().indexOf(q) > -1;
    }).slice(0, 40);
    if (!hits.length) {
      list.innerHTML = '<div class="palette-empty">未找到匹配的工具，试试“压井”“摩阻”“固井”等关键词。</div>';
      return;
    }
    list.innerHTML = hits.map(function (it, i) {
      return '<div class="palette-item' + (i === 0 ? " sel" : "") + '" data-i="' + INDEX.indexOf(it) + '">' +
        '<div class="p-ico"><svg><use href="#i-' + it.icon + '"></use></svg></div>' +
        "<div><div class=\"p-t\">" + escapeHtml(it.title) + '</div><div class="p-s">' + escapeHtml(it.sub) + "</div></div>" +
        '<div class="p-page">' + escapeHtml(it.tool ? "工具" : "模块") + "</div></div>";
    }).join("");
    $$(".palette-item", list).forEach(function (el) {
      el.addEventListener("click", function () { selectPalette(INDEX[Number(el.dataset.i)]); });
    });
  }
  function selectPalette(it) {
    if (!it) return;
    closePalette();
    navigate(it.page, it.tool);
  }
  function bindPalette() {
    var trig = document.getElementById("btnSearch");
    if (trig) trig.addEventListener("click", openPalette);
    var ov = document.getElementById("paletteOverlay");
    if (ov) ov.addEventListener("mousedown", function (e) { if (e.target === ov) closePalette(); });
    var input = document.getElementById("paletteInput");
    if (input) {
      input.addEventListener("input", function () { renderPalette(input.value); });
      input.addEventListener("keydown", function (e) {
        var items = $$(".palette-item");
        var idx = items.findIndex(function (x) { return x.classList.contains("sel"); });
        if (e.key === "ArrowDown") {
          e.preventDefault();
          if (items[idx + 1]) { items[idx] && items[idx].classList.remove("sel"); items[idx + 1].classList.add("sel"); items[idx + 1].scrollIntoView({ block: "nearest" }); }
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          if (items[idx - 1]) { items[idx] && items[idx].classList.remove("sel"); items[idx - 1].classList.add("sel"); items[idx - 1].scrollIntoView({ block: "nearest" }); }
        } else if (e.key === "Enter") {
          e.preventDefault();
          var sel = items.find(function (x) { return x.classList.contains("sel"); }) || items[0];
          if (sel) selectPalette(INDEX[Number(sel.dataset.i)]);
        } else if (e.key === "Escape") { closePalette(); }
      });
    }
    document.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); }
      if (e.key === "/" && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); openPalette(); }
      if (e.key === "Escape") { closePalette(); closeModal("settingsModal"); closeModal("aboutModal"); }
    });
  }

  /* ---------------- 弹窗 ---------------- */
  function openModal(id) { var m = document.getElementById(id); if (m) m.classList.add("open"); }
  function closeModal(id) { var m = document.getElementById(id); if (m) m.classList.remove("open"); }
  function bindModals() {
    $$("[data-close-modal]").forEach(function (b) {
      b.addEventListener("click", function () { closeModal(b.dataset.closeModal); });
    });
    $$(".overlay").forEach(function (ov) {
      ov.addEventListener("mousedown", function (e) { if (e.target === ov) ov.classList.remove("open"); });
    });
    var btnSet = document.getElementById("btnSettings");
    if (btnSet) btnSet.addEventListener("click", function () { syncSettingsUI(); openModal("settingsModal"); });
    var btnAbout = document.getElementById("btnAbout");
    if (btnAbout) btnAbout.addEventListener("click", function () { openModal("aboutModal"); });
  }

  /* ---------------- 设置 ---------------- */
  function syncSettingsUI() {
    $$("[data-theme-set]").forEach(function (b) { b.classList.toggle("active", b.dataset.themeSet === UI.theme); });
    $$("[data-density-set]").forEach(function (b) { b.classList.toggle("active", b.dataset.densitySet === UI.density); });
    $$("[data-font-set]").forEach(function (b) { b.classList.toggle("active", Number(b.dataset.fontSet) === Number(UI.fontSize)); });
    var f = document.getElementById("setFormula");
    if (f) f.checked = !!UI.formula;
  }
  function bindSettings() {
    $$("[data-theme-set]").forEach(function (b) {
      b.addEventListener("click", function () {
        UI.theme = b.dataset.themeSet; saveUI(); applyUI(); syncSettingsUI();
      });
    });
    $$("[data-density-set]").forEach(function (b) {
      b.addEventListener("click", function () {
        UI.density = b.dataset.densitySet; saveUI(); applyUI(); syncSettingsUI();
      });
    });
    $$("[data-font-set]").forEach(function (b) {
      b.addEventListener("click", function () {
        UI.fontSize = Number(b.dataset.fontSet); saveUI(); applyUI(); syncSettingsUI();
      });
    });
    var f = document.getElementById("setFormula");
    if (f) f.addEventListener("change", function () {
      UI.formula = f.checked; saveUI(); applyUI();
    });
    var t = document.getElementById("btnTheme");
    if (t) t.addEventListener("click", function () {
      var cur = document.documentElement.getAttribute("data-theme");
      UI.theme = cur === "dark" ? "light" : "dark";
      saveUI(); applyUI(); syncSettingsUI();
    });
    var exp = document.getElementById("setExport");
    if (exp) exp.addEventListener("click", function () {
      if (typeof expJson === "function") { expJson(); toast("已导出整井备份 JSON"); }
    });
    var imp = document.getElementById("setImport");
    if (imp) imp.addEventListener("click", function () {
      var f2 = document.getElementById("impfile");
      if (f2) f2.click();
    });
  }

  /* ---------------- 导入修复 ---------------- */
  function bindImport() {
    var f = document.getElementById("impfile");
    if (f && !f.dataset.bound) {
      f.dataset.bound = "1";
      f.addEventListener("change", function () {
        if (typeof impJson === "function") impJson();
      });
    }
  }

  /* ---------------- 顶栏 ---------------- */
  function bindTopbar() {
    var menu = document.getElementById("btnMenu");
    if (menu) menu.addEventListener("click", function () {
      var sb = document.getElementById("sidebar");
      var sc = document.getElementById("sidebarScrim");
      var open = !sb.classList.contains("open");
      sb.classList.toggle("open", open);
      if (sc) sc.classList.toggle("show", open);
    });
    var sc = document.getElementById("sidebarScrim");
    if (sc) sc.addEventListener("click", closeSidebar);
    $$("[data-print-page]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (CURRENT === "p-home") { toast("正在调用打印，请在预览中选择“另存为 PDF”"); }
        setTimeout(function () { window.print(); }, 60);
      });
    });
    var quickExp = document.getElementById("btnQuickExport");
    if (quickExp) quickExp.addEventListener("click", function () {
      if (typeof expJson === "function") { expJson(); toast("已导出全部井档案备份"); }
    });
    var help = document.getElementById("btnQuickHelp");
    if (help) help.addEventListener("click", function () { openModal("aboutModal"); });
  }

  /* ---------------- 启动 ---------------- */
  function init() {
    applyUI();
    decorateCards();
    buildQuick();
    buildRails();
    buildIndex();
    fillNavCounts();
    bindNav();
    bindPalette();
    bindModals();
    bindSettings();
    bindImport();
    bindTopbar();
    bindScrollSpy();

    var h = location.hash.replace(/^#/, "");
    var page = h ? h.split("/")[0] : "p-home";
    var tool = h ? h.split("/")[1] : null;
    if (!document.getElementById(page)) page = "p-home";
    navigate(page, tool, { noHash: true });

    try { window.renderHome(); } catch (e) {}
    if (typeof renderSel === "function") { try { renderSel(); } catch (e) {} }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
