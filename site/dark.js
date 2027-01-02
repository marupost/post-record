/* POST LOG ダーク完全別UI レイアウト層（2027-01-02）
 * 見本 dark-pc-f-grey-mock の構造を本番DOMへ当てる。
 * ライトでは何もせず、ダーク化した時だけ見出し/ステータス/IDカード等を組み替える。
 * ライトへ戻したらPCアイコンの中身を元へ戻す（他はCSSで非表示）。 */
(() => {
  // v9: 他タブは管理・研究施設見本（2027-01-02 まる承認・画像そのまま）
  // [英題, 和文サブ, スペック, 番号, 線色] PCだけ従来Aフレームのまま。
  const HEADS = {
    "tab-top": ["CONTROL ROOM", "管制室 — 施設全体の監視 / PC台帳はIDカードのまま", "", "00 TOP", "#35d3e8"],
    "tab-update": ["UPDATE LOG", "直近更新", "U1 · BOARD / 追加 / 移動 / メモ · 同一日まとめ", "01 UPDATE", ""],
    "tab-session": ["EXPERIMENT LOG", "実験記録 — セッション観察ログ / 鍵付きは鍵と日付のみ", "", "02 SESSION", "#ffd400"],
    "tab-pc": ["PC UNITS", "PCまとめ", "U2 · F ID BADGE GREY / PERSONNEL REGISTRY", "03 PC", ""],
    "tab-tag": ["SPECIMEN INDEX", "分類標本庫 — タグ引き出し / 選択で該当PCのIDミニ表示", "", "04 TAG", "#8b5cf6"],
    "tab-memo": ["RESEARCH NOTES", "研究ノート — MEMO / SS / 抜粋2行 / 三角なし", "", "05 MEMO", "#c8ff00"],
    "tab-you": ["COLLABORATOR PASSES", "協力者パス — 一緒に遊んだ人 / PCとは別色の来訪証", "", "07 YOU", "#35d3e8"],
    "tab-link": ["EXTERNAL PORTAL", "外部接続ゲート — リンク先へ転送 / 施設の出口", "", "08 LINK", "#ff8a3d"],
  };
  const isDark = () => document.documentElement.dataset.theme !== "light";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function ensureChrome() {
    const nav = document.querySelector(".site-header .nav");
    if (nav && !document.querySelector(".dk-rail-foot")) {
      const foot = document.createElement("div");
      foot.className = "dk-rail-foot dk-only";
      foot.textContent = "POST-LOG DARK REV.K \u00b7 F MIXED \u00d7 D LIME \u2014 INDUSTRIAL ARCHIVE";
      nav.after(foot);
    }
    const main = document.querySelector("main.wrap");
    if (!main) return;
    if (!main.querySelector(":scope > .dk-status")) {
      const st = document.createElement("div");
      st.className = "dk-status dk-only";
      st.innerHTML = `<span>POST LOG <span class="dk-y">// DARK SYSTEM</span></span>` +
        `<span>REV.K · F MIXED × D LIME · PC ID GREY · 2027.01.02</span>` +
        `<span>SINCE 2016.04.21 / DB 11 MODULES</span>`;
      main.prepend(st);
    }
    for (const [tabId, [en, jp, spec, num, line]] of Object.entries(HEADS)) {
      const panel = document.getElementById(tabId);
      if (!panel || panel.querySelector(".dk-head")) continue;
      const section = tabId === "tab-top" ? panel
        : panel.querySelector(":scope > .section, :scope > section");
      if (!section) continue;
      const head = document.createElement("div");
      if (line) {
        // 施設見本の見出し: 小さい英字行 / 大きい白英題 / 和文 / 色線
        head.className = "dk-head dk-head--facility dk-only";
        head.style.setProperty("--dk-line", line);
        head.innerHTML =
          `<div class="dk-fac-kicker">POST LOG // DARK SYSTEM · ${esc(num)}</div>` +
          `<div class="dk-fac-h1">${esc(en)}</div>` +
          `<div class="dk-fac-jp">${esc(jp)}</div>`;
      } else {
        const parts = en.split(" ");
        head.className = "dk-head dk-only";
        head.innerHTML =
          `<div class="dk-kicker">MODULE // ${esc(en)}</div>` +
          `<div class="dk-h1">${esc(parts[0])} <span class="dk-out">${esc(parts.slice(1).join(" ") || "LOG")}</span></div>` +
          `<div class="dk-jp">${esc(jp)}</div><div class="dk-spec">${esc(spec)}</div>`;
      }
      section.prepend(head);
    }
    // PC レジストリバー（見本の管理バー）
    const pcSection = document.querySelector("#tab-pc > .section");
    const pcList = document.getElementById("pc-list");
    if (pcSection && pcList && !pcSection.querySelector(":scope > .dk-registry")) {
      const reg = document.createElement("div");
      reg.className = "dk-registry dk-only";
      reg.innerHTML = `<span>REGISTRY STATUS <b>● ONLINE</b></span>` +
        `<span class="dk-reg-total">TOTAL <b>—</b></span>` +
        `<span class="dk-reg-display">DISPLAY <b>—</b></span>` +
        `<span>SORT <b>更新順</b></span>`;
      pcList.before(reg);
    }
  }

  function badgeHtml(btn) {
    const img = btn.querySelector("img");
    const name = btn.querySelector(".pc-icon-name")?.textContent?.trim() ||
      btn.getAttribute("title") || "";
    const sys = btn.dataset.system || "—";
    const idno = btn.dataset.idno || "---";
    const photo = img
      ? `<img src="${esc(img.getAttribute("src"))}" alt="" loading="lazy" decoding="async">`
      : `<span class="dk-badge-none">?</span>`;
    return `<span class="dk-badge-head"><span>POST LOG ID ${esc(idno)}</span><i></i></span>` +
      `<span class="dk-badge-in"><span class="dk-badge-photo"><em></em>${photo}</span>` +
      `<span class="dk-badge-main"><span class="dk-badge-name">${esc(name)}</span>` +
      `<span class="dk-badge-data"><b>SYSTEM</b>${esc(sys)}<br><b>ID NO.</b>U2-${esc(idno)}<br><b>TAG</b>—</span>` +
      `<span class="dk-badge-status">● ACTIVE</span><span class="dk-badge-bar"></span></span></span>` +
      `<span class="dk-badge-foot"><span>PERSONNEL FILE</span><span>REV.K ///</span></span>`;
  }

  function applyPc() {
    document.querySelectorAll("#pc-list .pc-icon").forEach((btn) => {
      if (btn.dataset.dkBadge) return;
      btn.dataset.dkOrig = btn.innerHTML;
      btn.innerHTML = badgeHtml(btn);
      btn.dataset.dkBadge = "1";
      btn.classList.add("dk-badge");
    });
    const icons = document.querySelectorAll("#pc-list .pc-icon").length;
    const countText = document.getElementById("pc-count")?.textContent || "";
    const total = countText.match(/全\s*(\d+)/)?.[1] || icons;
    const reg = document.querySelector(".dk-registry");
    if (reg) {
      reg.querySelector(".dk-reg-total").innerHTML = `TOTAL <b>${esc(total)}</b>`;
      reg.querySelector(".dk-reg-display").innerHTML = `DISPLAY <b>${icons} UNITS</b>`;
    }
  }

  function restorePc() {
    document.querySelectorAll("#pc-list .pc-icon[data-dk-badge]").forEach((btn) => {
      if (btn.dataset.dkOrig != null) btn.innerHTML = btn.dataset.dkOrig;
      delete btn.dataset.dkBadge;
      delete btn.dataset.dkOrig;
      btn.classList.remove("dk-badge");
    });
  }

  function applyRefs() {
    const groups = [
      ["#session-list .session-card", "REF"],
      ["#update-timeline .update-tl-card", "UPD"],
      ["#memo-list .memo-card", "MEMO"],
      ["#people-list .you-card", "YOU"],
      ["#link-list .link-card", "LINK"],
    ];
    for (const [sel, prefix] of groups) {
      document.querySelectorAll(sel).forEach((el, i) => {
        el.dataset.dkRef = `${prefix}-${String(i + 1).padStart(2, "0")}`;
        el.dataset.dkIdx = String(i + 1).padStart(2, "0");
        const db = `DATABASE_D103 \u00b7 ${String(i + 1).padStart(2, "0")}`;
        el.dataset.dkDb = db;
        el.querySelector(".session-body")?.setAttribute("data-dk-db", db);
      });
    }
  }


  // MEMO = 見本 Bデータ帯そのまま（2027-01-02 まる指摘 v8）
  // 輪郭番号 / サムネ170x74（三角なし・円のみ）/ DATABASE_D103 · NN /
  // 題名 / 日付 · 最終更新 / 抜粋2行 / | MEMO | PC名 / バーコード+SCAN OK。
  // 背景は見本通り #0c0d0e（灰パネルにしない）。
  const DK_CIRCLE = ["#35d3e8", "#ff4d6d", "#c8ff00", "#b18cff", "#7ee787", "#ff8a3d"];
  let memoById = null, memoFetch = null;
  function loadMemoData() {
    if (memoById || memoFetch) return;
    memoFetch = fetch("data/memos.json", { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : []))
      .then((arr) => {
        memoById = new Map((Array.isArray(arr) ? arr : []).map((m) => [m.id, m]));
        if (isDark()) applyMemo();
      })
      .catch(() => { memoById = new Map(); });
  }
  function memoThumb(m) {
    // app.js memoThumbSrc と同じ判定（鍵・警告で元画像を漏らさない）
    if (!m) return { src: "", blur: false };
    const d = m.display ?? {};
    const warnRaw = String(d.warningImage ?? "");
    const warn = (!warnRaw || warnRaw === "NSFW" || warnRaw === "ネタバレ") ? "" : warnRaw;
    const cover = String(d.coverLocal ?? "");
    if ((m.cushion || m.locked) && warn) return { src: warn, blur: false };
    if (m.locked) return { src: "", blur: false };
    if (cover) return { src: cover, blur: Boolean(m.cushion) };
    if (String(d.externalUrl ?? "") && warn) return { src: warn, blur: false };
    return { src: "", blur: false };
  }
  function memoKind(m) {
    const d = m?.display ?? {};
    const types = Array.isArray(d.type) ? d.type : [d.type];
    if (d.isNovel || types.some((t) => String(t ?? "").trim().toUpperCase() === "SS")) return "SS";
    return "MEMO";
  }
  function applyMemo() {
    loadMemoData();
    document.querySelectorAll("#memo-list .memo-card").forEach((card, i) => {
      const m = memoById?.get(card.dataset.detailId);
      if (card.dataset.dkMemo) {
        const ref = card.querySelector(".dk-memo-ref");
        if (ref) ref.textContent = card.dataset.dkDb || ref.textContent;
        const thumb = card.querySelector(".dk-memo-thumb");
        const t = memoThumb(m);
        if (thumb && t.src && !thumb.querySelector("img")) {
          thumb.innerHTML = `<img src="${esc(t.src)}" alt="" loading="lazy" decoding="async"${t.blur ? ' class="dk-memo-blur"' : ""} onerror="this.remove()">`;
        }
        const kind = card.querySelector(".dk-memo-kind");
        if (kind && m) kind.textContent = memoKind(m);
        return;
      }
      const titleHtml = card.querySelector("h3")?.innerHTML || "";
      const dateRaw = (card.querySelector(".reading")?.textContent || "").match(/\d{4}-\d{2}-\d{2}/)?.[0] || "";
      const date = dateRaw.replaceAll("-", "/");
      const excerptEl = card.querySelector(".memo-card-excerpt");
      const isGate = excerptEl?.classList.contains("memo-card-excerpt--gate");
      const excerptHtml = !excerptEl ? ""
        : isGate ? `<div class="dk-memo-excerpt dk-memo-gate">${excerptEl.innerHTML}</div>`
        : `<p class="dk-memo-excerpt">${esc(excerptEl.textContent.trim())}</p>`;
      let pcNames = [...card.querySelectorAll(".memo-card-pc-icon")]
        .map((img) => img.getAttribute("title") || "").filter(Boolean);
      const more = card.querySelector(".memo-card-pc-more");
      if (more) {
        const all = (more.getAttribute("aria-label") || "").split("：")[1];
        if (all) pcNames = all.split("、").filter(Boolean);
      }
      const hover = card.querySelector(".memo-card-hover-detail")?.outerHTML || "";
      const t = memoThumb(m);
      const thumbHtml = t.src
        ? `<img src="${esc(t.src)}" alt="" loading="lazy" decoding="async"${t.blur ? ' class="dk-memo-blur"' : ""} onerror="this.remove()">`
        : `<i style="border-color:${DK_CIRCLE[i % DK_CIRCLE.length]}"></i>`;
      const tags = [memoKind(m), ...pcNames.slice(0, 4),
        ...(pcNames.length > 4 ? [`ほか${pcNames.length - 4}人`] : [])];
      card.dataset.dkOrig = card.innerHTML;
      card.innerHTML =
        `<span class="dk-memo-thumb">${thumbHtml}</span>` +
        `<div class="dk-memo-main">` +
        `<span class="dk-memo-ref">${esc(card.dataset.dkDb || "")}</span>` +
        `<h3>${titleHtml}</h3>` +
        (date ? `<div class="dk-memo-meta">${esc(date)} · 最終更新</div>` : "") +
        excerptHtml +
        `<div class="dk-memo-tags">${tags.map((x, j) =>
          `<span class="dk-memo-tag${j === 0 ? " dk-memo-kind" : ""}">${esc(x)}</span>`).join("")}</div>` +
        `</div>` +
        `<div class="dk-memo-side"><div class="dk-memo-bar"></div>` +
        `<div class="dk-memo-scan">SCAN OK · REV.I</div></div>` + hover;
      card.dataset.dkMemo = "1";
      card.classList.add("dk-memo");
    });
  }
  function restoreMemo() {
    document.querySelectorAll("#memo-list .memo-card[data-dk-memo]").forEach((card) => {
      if (card.dataset.dkOrig != null) card.innerHTML = card.dataset.dkOrig;
      delete card.dataset.dkMemo;
      delete card.dataset.dkOrig;
      card.classList.remove("dk-memo");
    });
  }

  /* ==== v9 他タブ施設化（見本画像そのまま） ==== */
  const DK_SIL = ["#35d3e8", "#ff4da6", "#c8ff00", "#ff8a3d", "#8b5cf6", "#ffd400"];
  const silHtml = (color) =>
    `<span class="dk-sil" style="--dk-sil:${color}" aria-hidden="true"><i></i><b></b></span>`;
  const totalOf = (id) => {
    const t = document.getElementById(id)?.textContent || "";
    return t.match(/全\s*([\d,]+)/)?.[1] || t.match(/([\d,]+)\s*件/)?.[1] || "—";
  };

  // ---- TOP CONTROL ROOM ----
  function applyTop() {
    const panel = document.getElementById("tab-top");
    if (!panel) return;
    let box = panel.querySelector(":scope > .dk-control");
    if (!box) {
      box = document.createElement("div");
      box.className = "dk-control dk-only";
      const hero = panel.querySelector(":scope > #top");
      if (hero) hero.before(box); else panel.append(box);
    }
    const center = panel.querySelector('.hero-card[data-offset="0"]')
      || panel.querySelector(".hero-card");
    const img = center?.querySelector("img")?.getAttribute("src") || "";
    const name = center?.querySelector(".vcard-name")?.textContent?.trim() || "—";
    const reading = center?.querySelector(".vcard-reading")?.textContent?.trim() || "";
    const pcId = center?.dataset.detailId || "";
    const youTotal = document.querySelector('[data-you-group="全員"] .you-group-tab-count')
      ?.textContent?.replace("人", "") || "—";
    const updates = [...document.querySelectorAll("#update-timeline .update-tl-card")]
      .slice(0, 3).map((c) => {
        const date = c.closest(".update-tl-group")
          ?.querySelector(".update-tl-date")?.textContent?.trim() || "";
        const chip = c.querySelector(".update-tl-chips")?.textContent?.trim() || "";
        const title = c.querySelector(".update-tl-title")?.textContent?.trim() || "";
        return `${date} ${chip} ${title}`.trim();
      }).filter(Boolean);
    const sig = [img, name, totalOf("session-count"), totalOf("pc-count"),
      totalOf("memo-count"), youTotal, updates.join("|")].join("~");
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    const mod = (tab, en, jp, count, unit, hot) =>
      `<button type="button" class="dk-mod${hot ? " dk-mod--hot" : ""}" data-dk-tab="${tab}">` +
      `<span class="dk-mod-en">${en}</span><span class="dk-mod-jp">${jp}</span>` +
      `<span class="dk-mod-count">${esc(count)} ${unit}</span><span class="dk-mod-arrow">&gt;&gt;</span></button>`;
    box.innerHTML =
      `<div class="dk-control-main">` +
      `<div class="dk-monitor" ${pcId ? `data-dk-pc="${esc(pcId)}" role="button" tabindex="0"` : ""}>` +
      `<span class="dk-cam">CAM 03 — PC REGISTRY</span>` +
      (img ? `<img class="dk-monitor-img" src="${esc(img)}" alt="" decoding="async">`
           : silHtml("#35d3e8")) +
      `<span class="dk-monitor-info"><span class="dk-monitor-name">${esc(name)}</span>` +
      (reading ? `<span class="dk-monitor-sub">${esc(reading)}</span>` : "") +
      `<span class="dk-observing">● OBSERVING</span>` +
      `<svg class="dk-wave" viewBox="0 0 180 36" aria-hidden="true"><polyline points="0,20 14,20 22,8 32,30 42,14 54,24 66,10 78,28 90,18 104,26 116,8 128,24 142,16 156,22 180,20" fill="none" stroke="#c8ff00" stroke-width="2.5"/></svg>` +
      `</span></div>` +
      `<div class="dk-mods">` +
      mod("session", "SESSION", "実験記録", totalOf("session-count"), "LOGS", false) +
      mod("pc", "PC", "ID台帳", totalOf("pc-count"), "UNITS", true) +
      mod("memo", "MEMO", "研究ノート", totalOf("memo-count"), "FILES", false) +
      mod("you", "YOU", "協力者", youTotal, "PERSONS", false) +
      `</div></div>` +
      `<div class="dk-hazard" aria-hidden="true"></div>` +
      `<div class="dk-ticker"><div class="dk-ticker-head">RECENT UPDATES // 最新の更新</div>` +
      (updates.length
        ? updates.map((u, i) => `<div class="dk-ticker-row">${i === 1 ? "&gt;&gt; " : ""}${esc(u)}</div>`).join("")
        : `<div class="dk-ticker-row">—</div>`) +
      `<span class="dk-ticker-bar" aria-hidden="true"></span></div>`;
  }

  // ---- SESSION EXPERIMENT LOG ----
  function sessionRowData(card) {
    const locked = card.classList.contains("session-card--locked");
    const title = card.querySelector(".session-title")?.textContent?.trim() || "";
    const date = card.querySelector(".session-cover-date")?.textContent?.trim() || "";
    const img = locked ? "" : (card.querySelector(".session-cover-img")?.getAttribute("src") || "");
    const tags = [...card.querySelectorAll(".session-tag")]
      .map((t) => t.textContent.trim()).filter(Boolean);
    const rows = [...card.querySelectorAll(".session-row")].map((r) => {
      const label = r.querySelector(".session-row-label")?.textContent?.trim() || "";
      const value = r.textContent.replace(label, "").trim();
      return value ? `${label} ${value}` : "";
    }).filter(Boolean);
    return { locked, title, date, img, system: tags[0] || "", meta: rows.join("　") };
  }
  function applySession() {
    const list = document.getElementById("session-list");
    if (!list) return;
    // プレビュー枠（見本右 LOG PREVIEW）
    let layout = list.closest(".dk-session-layout");
    if (!layout) {
      layout = document.createElement("div");
      layout.className = "dk-session-layout";
      list.before(layout);
      layout.append(list);
      const aside = document.createElement("aside");
      aside.className = "dk-log-preview dk-only";
      aside.innerHTML = `<div class="dk-log-preview-head">LOG PREVIEW</div><div class="dk-log-preview-body">—</div>`;
      layout.append(aside);
      const hz = document.createElement("div");
      hz.className = "dk-hazard dk-only";
      hz.setAttribute("aria-hidden", "true");
      layout.after(hz);
    }
    document.querySelectorAll("#session-list .session-card").forEach((card, i) => {
      if (card.dataset.dkSession) return;
      const d = sessionRowData(card);
      const lockBtn = card.querySelector("[data-lock-db]")?.outerHTML || "";
      card.dataset.dkOrig = card.innerHTML;
      card.dataset.dkTitle = d.locked ? "LOCKED" : d.title;
      card.dataset.dkDate = d.date;
      card.dataset.dkSystem = d.locked ? "" : d.system;
      card.dataset.dkImg = d.img;
      card.dataset.dkColor = DK_SIL[i % DK_SIL.length];
      const meta = d.locked
        ? `${esc(d.date)}　TITLE HIDDEN`
        : [d.date, d.system, d.meta].filter(Boolean).map(esc).join(" · ");
      card.innerHTML =
        (d.locked
          ? `<span class="dk-lock-mark">LOCK<small>KEY</small></span>`
          : silHtml(DK_SIL[i % DK_SIL.length])) +
        `<span class="dk-session-main">` +
        `<span class="dk-session-ref">${esc(card.dataset.dkRef || "")} · ${esc(card.dataset.dkDb || "")}</span>` +
        `<span class="dk-session-title">${esc(d.locked ? "LOCKED" : d.title)}</span>` +
        `<span class="dk-session-meta">${meta}</span>${lockBtn}</span>` +
        `<span class="dk-session-arrow" aria-hidden="true">&gt;&gt;</span>`;
      card.dataset.dkSession = "1";
      card.classList.add("dk-session-row");
    });
    const first = list.querySelector(".session-card.dk-session-row");
    if (first && !list.querySelector(".dk-session-row--sel")) selectSessionRow(first);
  }
  function selectSessionRow(card) {
    document.querySelectorAll("#session-list .dk-session-row")
      .forEach((c) => c.classList.toggle("dk-session-row--sel", c === card));
    const body = document.querySelector(".dk-log-preview-body");
    if (!body || !card) return;
    const img = card.dataset.dkImg;
    body.innerHTML =
      (img ? `<img class="dk-log-preview-img" src="${esc(img)}" alt="" decoding="async">`
           : silHtml(card.dataset.dkColor || "#ff4da6")) +
      `<div class="dk-log-preview-title">${esc(card.dataset.dkTitle || "")}</div>` +
      `<div class="dk-log-preview-meta">${esc([card.dataset.dkDate, card.dataset.dkSystem]
        .filter(Boolean).join(" · "))}</div>` +
      `<div class="dk-log-preview-bar" aria-hidden="true"></div>`;
  }
  function restoreSession() {
    document.querySelectorAll("#session-list .session-card[data-dk-session]").forEach((card) => {
      if (card.dataset.dkOrig != null) card.innerHTML = card.dataset.dkOrig;
      delete card.dataset.dkSession; delete card.dataset.dkOrig;
      card.classList.remove("dk-session-row", "dk-session-row--sel");
    });
    const layout = document.querySelector(".dk-session-layout");
    if (layout) {
      const list = document.getElementById("session-list");
      layout.before(list);
      layout.nextElementSibling?.classList.contains("dk-hazard")
        && layout.nextElementSibling.remove();
      layout.remove();
    }
  }

  // ---- TAG SPECIMEN INDEX（引き出し＋ミニIDはCSS、件数はtags.json） ----
  let tagCounts = null, tagFetch = null;
  function applyTag() {
    document.querySelectorAll("#tag-list .tag-major-tabs .sub-tab").forEach((btn, i) => {
      btn.dataset.dkDrawer = `DRAWER ${String(i + 1).padStart(2, "0")}`;
      btn.dataset.dkColor = DK_SIL[i % DK_SIL.length];
      const name = btn.dataset.tagMajor || btn.textContent.trim();
      if (tagCounts && tagCounts[name] != null) btn.dataset.dkCount = `${tagCounts[name]} TAGS`;
    });
    if (tagCounts || tagFetch) return;
    tagFetch = fetch("data/tags.json", { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : []))
      .then((arr) => {
        tagCounts = {};
        for (const t of Array.isArray(arr) ? arr : []) {
          const g = String(t.display?.group || "その他");
          tagCounts[g] = (tagCounts[g] || 0) + 1;
        }
        if (isDark()) applyTag();
      })
      .catch(() => { tagCounts = {}; });
  }

  // ---- YOU COLLABORATOR PASSES ----
  function applyYou() {
    document.querySelectorAll("#people-list .you-card").forEach((card) => {
      if (card.dataset.dkYou) return;
      const avatar = card.querySelector(".you-avatar")?.outerHTML || "";
      const name = card.querySelector(".you-name")?.textContent?.trim() || "";
      const total = card.querySelector(".you-total-num")?.textContent?.trim() || "—";
      const rel = [...card.querySelectorAll(".you-relation")]
        .map((r) => r.textContent.trim()).filter(Boolean).join(" / ");
      card.dataset.dkOrig = card.innerHTML;
      card.innerHTML =
        `<span class="dk-pass-head"><span>VISITOR PASS</span><i></i></span>` +
        `<span class="dk-pass-in"><span class="dk-pass-avatar">${avatar}</span>` +
        `<span class="dk-pass-main"><span class="dk-pass-name">${esc(name)}</span>` +
        `<span class="dk-pass-clear">CLEARANCE</span>` +
        `<span class="dk-pass-lv">GUEST LV.1${rel ? ` · ${esc(rel)}` : ""}</span>` +
        `<span class="dk-pass-records">${esc(total)} RECORDS</span>` +
        `<span class="dk-pass-bar"></span></span></span>` +
        `<span class="dk-pass-foot">YOU ///</span>`;
      card.dataset.dkYou = "1";
      card.classList.add("dk-pass");
    });
    const main = document.querySelector("#people-list .you-main");
    if (main && !main.querySelector(".dk-you-foot")) {
      const foot = document.createElement("div");
      foot.className = "dk-you-foot dk-only";
      foot.innerHTML = `<span>&gt;&gt;&gt;　EXTERNAL PERSONNEL — PC台帳とは分離</span><span>SORT 名前順</span>`;
      main.append(foot);
    }
  }
  function restoreYou() {
    document.querySelectorAll("#people-list .you-card[data-dk-you]").forEach((card) => {
      if (card.dataset.dkOrig != null) card.innerHTML = card.dataset.dkOrig;
      delete card.dataset.dkYou; delete card.dataset.dkOrig;
      card.classList.remove("dk-pass");
    });
    document.querySelector(".dk-you-foot")?.remove();
  }

  // ---- LINK EXTERNAL PORTAL ----
  function applyLink() {
    document.querySelectorAll("#link-list .link-card").forEach((card, i) => {
      if (card.dataset.dkLink) return;
      const nameEl = card.querySelector(".link-name");
      const name = nameEl?.textContent?.trim() || "";
      const peopleHref = nameEl?.getAttribute("href") || "";
      const desc = card.querySelector(".link-desc")?.textContent?.trim() || "";
      const banner = card.querySelector("a.link-banner");
      const url = banner?.getAttribute("href") || "";
      const bannerTitle = card.querySelector(".link-banner-name")?.textContent?.trim() || "";
      const bannerImg = card.querySelector(".link-banner img")?.getAttribute("src") || "";
      card.dataset.dkOrig = card.innerHTML;
      card.innerHTML =
        `<span class="dk-gate-ring" style="--dk-ring:${DK_SIL[i % DK_SIL.length]}" aria-hidden="true">↗</span>` +
        `<span class="dk-gate-main">` +
        (peopleHref
          ? `<a class="dk-gate-name" href="${esc(peopleHref)}">${esc(name)}</a>`
          : `<span class="dk-gate-name">${esc(name)}</span>`) +
        `<span class="dk-gate-desc">${esc(desc || bannerTitle)}</span>` +
        (bannerImg ? `<img class="dk-gate-banner" src="${esc(bannerImg)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : "") +
        (url
          ? `<a class="dk-gate-open${i === 1 ? " dk-gate-open--hot" : ""}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">OPEN GATE ↗</a>`
          : `<span class="dk-gate-open dk-gate-open--none">OPEN GATE ↗</span>`) +
        `</span><span class="dk-gate-bar" aria-hidden="true"></span>`;
      card.dataset.dkLink = "1";
      card.classList.add("dk-gate");
    });
    const list = document.getElementById("link-list");
    if (list && !list.querySelector(":scope > .dk-link-caution")) {
      const c = document.createElement("div");
      c.className = "dk-link-caution dk-only";
      c.innerHTML = `<div class="dk-hazard dk-hazard--orange" aria-hidden="true"></div>` +
        `<div class="dk-caution-box"><b>CAUTION — 外部サイトへ移動します / 戻るは左レール 00 TOP</b>` +
        `<span>POST LOG FACILITY · EXIT GATE 08</span></div>`;
      list.append(c);
    }
  }
  function restoreLink() {
    document.querySelectorAll("#link-list .link-card[data-dk-link]").forEach((card) => {
      if (card.dataset.dkOrig != null) card.innerHTML = card.dataset.dkOrig;
      delete card.dataset.dkLink; delete card.dataset.dkOrig;
      card.classList.remove("dk-gate");
    });
    document.querySelector(".dk-link-caution")?.remove();
  }

  // v10 詳細報告書化（2027-01-02 まる決定）:
  // PC詳細=C黒い研究ドシエ / SESSION詳細=E実験記録シート / MEMO詳細=C黒ドシエ。
  // 見本 dark-detail-ce-applied の文字・色・部品をそのまま当てる。
  const DETAIL_HEADS = [
    ["pc-detail", "PC DETAIL", "PC詳細 — C RESEARCH DOSSIER（黒い研究ドシエ）", "01_ FRAME / LIME MODULE  ·  MODULE // PC DETAIL", "#e83040"],
    ["session-detail", "SESSION DETAIL", "セッション詳細 — E EXPERIMENT LOG（実験記録シート）", "01_ FRAME / LIME MODULE  ·  MODULE // SESSION DETAIL", "#c8ff00"],
    ["memo-detail", "MEMO DETAIL", "メモ詳細 — C 黒ドシエ", "MODULE // MEMO DETAIL", "#e83040"],
    ["person-detail", "YOU DETAIL", "人物・よその子詳細", "MODULE // YOU DETAIL", ""],
  ];
  function ensureDetailHead() {
    const box = document.getElementById("detail");
    if (!box) return;
    const found = DETAIL_HEADS.find(([cls]) => box.classList.contains(cls));
    if (!found) return;
    const [cls, en, jp, kicker, accent] = found;
    let head = box.querySelector(":scope > .dk-detail-head");
    const sig = cls + "|" + en;
    if (head && head.dataset.dkSig === sig) return;
    if (head) head.remove();
    head = document.createElement("div");
    head.className = `dk-head dk-detail-head dk-detail-head--${cls} dk-only`;
    head.dataset.dkSig = sig;
    if (accent) head.style.setProperty("--dk-accent", accent);
    head.innerHTML =
      `<div class="dk-kicker">${esc(kicker)}</div>` +
      `<div class="dk-h1 dk-h1--plain">${esc(en)}</div>` +
      `<div class="dk-jp">${esc(jp)}</div>`;
    const back = box.querySelector(":scope > .detail-back");
    if (back) back.after(head); else box.prepend(head);
  }

  function pcDetailMeta(box) {
    const id = (location.hash.match(/^#pc\/(.+)$/) || [])[1] || "";
    const btn = id ? document.querySelector(`#pc-list .pc-icon[data-pc-icon="${CSS.escape(decodeURIComponent(id))}"]`) : null;
    const name = box.querySelector(".pc-name")?.textContent?.trim() || "";
    return {
      idno: btn?.dataset.idno || "---",
      system: btn?.dataset.system
        || box.querySelector(".pc-scenario-system")?.textContent?.trim()
        || box.querySelector(".pc-card-name .badge")?.textContent?.trim() || "—",
      name,
    };
  }

  // v11: PC詳細を見本Cそのままに組み替える。
  // FILE INDEXのタブで右列の中身が切り替わる（スクロールではない）。
  // 実ノードを移動するだけなので原文・鍵判定・イベントはそのまま。
  // ライトへ戻したら restorePcDetail() で元の位置へ戻す。
  function dkMove(box, node, parent) {
    if (!node || !parent || node.parentNode === parent) return;
    if (!node.dataset.dkMoved) {
      const ph = document.createElement("span");
      ph.className = "dk-ph dk-only"; ph.hidden = true;
      node.before(ph);
      node.dataset.dkMoved = "1";
      (box._dkMoved ??= []).push([node, ph]);
    }
    parent.append(node);
  }
  function organizePcDetail(box) {
    const right = box.querySelector(".pc-hero-col--right");
    if (!right) return;
    let wrap = right.querySelector(":scope > .dk-dossier-panels");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "dk-dossier-panels";
      const heads = {
        profile: "// PROFILE — 観察ノート（Notion原文）",
        data: "// DATA — 記録データ",
        tag: "// TAG — 分類タグ",
        related: "// RELATED — 関連記録",
        voice: "// VOICE — 台詞サンプル",
      };
      wrap.innerHTML = Object.entries(heads).map(([k, h]) =>
        `<div class="dk-dossier-panel" data-dk-panel="${k}">` +
        `<div class="dk-dossier-panel-head dk-only">${h}</div>` +
        `<div class="dk-panel-empty dk-only">—</div></div>`).join("");
      const nameCard = right.querySelector(":scope > .pc-card-name");
      if (nameCard) nameCard.after(wrap); else right.prepend(wrap);
    }
    const panel = (k) => wrap.querySelector(`[data-dk-panel="${k}"]`);
    const moveAll = (sel, k) => box.querySelectorAll(sel).forEach((n) => {
      if (!n.closest(".dk-dossier-panels")) dkMove(box, n, panel(k));
    });
    moveAll(".pc-uni-panel--desc, .pc-card-notes", "profile");
    moveAll(".pc-card-personal, .pc-uni-panel--data, .pc-card-colors, .pc-card-scenario", "data");
    moveAll(".pc-card-tags", "tag");
    moveAll("#pc-history-slot, .pc-uni-panel, .pc-uni-unknown", "related");
    // 本文に残った入れ物以外（未知セクション等）もRELATEDへ。空の入れ物は隠す。
    box.querySelectorAll("#detail-body > :not(.pc-uni)").forEach((n) => dkMove(box, n, panel("related")));
    // VOICE: 立ち絵の台詞をそのまま一覧に（原文の複製表示・台詞自体は不変）
    const voice = panel("voice");
    if (!voice.querySelector(".dk-voice-list")) {
      const quotes = [...box.querySelectorAll(".pc-quote")]
        .map((q) => q.textContent.trim()).filter(Boolean);
      const list = document.createElement("div");
      list.className = "dk-voice-list dk-only";
      list.innerHTML = quotes.length
        ? quotes.map((q) => `<p class="dk-voice-line">${esc(q)}</p>`).join("")
        : `<p class="dk-voice-line">—</p>`;
      voice.append(list);
    }
    // 下部ボタン（共有／一覧へ）を見本通り右列の最後へ
    dkMove(box, box.querySelector(":scope > .detail-back"), right);
    // 空表示とタブ選択状態
    wrap.querySelectorAll(".dk-dossier-panel").forEach((p) => {
      const has = [...p.children].some((c) =>
        !c.classList.contains("dk-dossier-panel-head") && !c.classList.contains("dk-panel-empty"));
      const empty = p.querySelector(".dk-panel-empty");
      if (empty) empty.hidden = has;
    });
    const sel = box.dataset.dkTab || "profile";
    wrap.querySelectorAll(".dk-dossier-panel").forEach((p) => {
      p.hidden = p.dataset.dkPanel !== sel;
    });
    box.querySelectorAll(".dk-file-tab").forEach((t) =>
      t.classList.toggle("dk-file-tab--sel", t.dataset.dkJump === sel));
  }
  function restorePcDetail() {
    const box = document.getElementById("detail");
    if (!box) return;
    (box._dkMoved || []).slice().reverse().forEach(([node, ph]) => {
      if (ph.isConnected) ph.replaceWith(node);
      delete node.dataset.dkMoved;
    });
    box._dkMoved = [];
    box.querySelector(".dk-dossier-panels")?.remove();
    delete box.dataset.dkTab;
  }

  function applyDetail() {
    const box = document.getElementById("detail");
    if (!box) return;
    // ---- PC = C 黒い研究ドシエ ----
    if (box.classList.contains("pc-detail")) {
      const meta = pcDetailMeta(box);
      let idx = box.querySelector(":scope > .dk-file-index");
      if (!idx) {
        idx = document.createElement("aside");
        idx.className = "dk-file-index dk-only";
        idx.innerHTML = `<div class="dk-file-index-head">FILE INDEX</div>` +
          [["profile","PROFILE"],["data","DATA"],["tag","TAG"],["related","RELATED"],["voice","VOICE"]]
            .map(([k, label], i) =>
              `<button type="button" class="dk-file-tab${i === 0 ? " dk-file-tab--sel" : ""}" data-dk-jump="${k}">` +
              `<span>${String(i + 1).padStart(2, "0")}</span><b>${label}</b></button>`).join("") +
          `<div class="dk-clearance"><span>CLEARANCE</span><b>LV.3</b></div>` +
          `<div class="dk-file-bar" aria-hidden="true"></div><div class="dk-file-idno"></div>`;
        const head = box.querySelector(":scope > .dk-detail-head");
        if (head) head.after(idx); else box.append(idx);
      }
      const idnoEl = idx.querySelector(".dk-file-idno");
      if (idnoEl) idnoEl.textContent = `U2-${meta.idno}`;
      const stage = box.querySelector(".pc-stage");
      if (stage && !stage.querySelector(".dk-mini-id")) {
        const mini = document.createElement("div");
        mini.className = "dk-mini-id dk-only";
        stage.append(mini);
      }
      const mini = stage?.querySelector(".dk-mini-id");
      if (mini) {
        const html = `<span class="dk-mini-id-head">POST LOG ID ${esc(meta.idno)}</span>` +
          `<span class="dk-mini-id-body">${esc(meta.name)}　·　SYSTEM ${esc(meta.system)}　·　● ACTIVE</span>`;
        if (mini.dataset.sig !== html) { mini.innerHTML = html; mini.dataset.sig = html; }
      }
      const nameCard = box.querySelector(".pc-card-name");
      if (nameCard && !nameCard.querySelector(".dk-stamp--classified")) {
        const st = document.createElement("span");
        st.className = "dk-stamp dk-stamp--classified dk-only";
        st.textContent = "CLASSIFIED";
        nameCard.append(st);
      }
      organizePcDetail(box);
    }
    // ---- SESSION = E 実験記録シート ----
    if (box.classList.contains("session-detail")) {
      const layout = box.querySelector(":scope > .session-detail-layout");
      const side = box.querySelector(".session-detail-side");
      const date = side?.querySelector(".session-detail-cover-date")?.textContent?.trim() || "";
      const locked = Boolean(side?.querySelector(".session-cover--none")?.textContent?.includes("🔒"))
        || Boolean(box.querySelector("#session-lock-form"));
      if (layout && !box.querySelector(":scope > .dk-sheet-head")) {
        const sh = document.createElement("div");
        sh.className = "dk-sheet-head dk-only";
        layout.before(sh);
      }
      const sh = box.querySelector(":scope > .dk-sheet-head");
      if (sh) {
        const html = `<span>SESSION LOG / EXPERIMENT RECORD</span><span>${esc(date)}</span>`;
        if (sh.dataset.sig !== html) { sh.innerHTML = html; sh.dataset.sig = html; }
      }
      const rows = side?.querySelector(".session-detail-rows");
      if (rows && !rows.querySelector(".dk-form-cell")) {
        const system = side.querySelector(".session-detail-tags .session-tag")?.textContent?.trim() || "—";
        const cells = [
          ["DATE", date || "—"], ["SYSTEM", locked ? "—" : system],
          ["STATUS", locked ? "LOCKED" : "LOG COMPLETE"],
          ["CLEARANCE", locked ? "LOCKED" : "PUBLIC"],
        ];
        const frag = document.createElement("div");
        frag.innerHTML = cells.map(([k, v]) =>
          `<div class="dk-form-cell dk-only"><span>${k}</span><b>${esc(v)}</b></div>`).join("");
        rows.prepend(...frag.childNodes);
      }
      const main = box.querySelector(".session-detail-main");
      if (main && !main.querySelector(":scope > .dk-obs-head")) {
        const oh = document.createElement("div");
        oh.className = "dk-obs-head dk-only";
        oh.textContent = "OBSERVATION LOG — 本文（Notion原文）";
        main.prepend(oh);
      }
      if (layout && !box.querySelector(":scope > .dk-sheet-foot")) {
        const foot = document.createElement("div");
        foot.className = "dk-sheet-foot dk-only";
        foot.innerHTML = `<span class="dk-sheet-bar" aria-hidden="true"></span>` +
          `<span class="dk-stamp dk-stamp--log">${locked ? "LOCKED" : "LOG COMPLETE"}</span>`;
        layout.after(foot);
      }
    }
    // ---- MEMO = C 黒ドシエ ----
    if (box.classList.contains("memo-detail")) {
      const side = box.querySelector(".memo-detail-side");
      if (side && !side.querySelector(".dk-research-note")) {
        const rn = document.createElement("div");
        rn.className = "dk-research-note dk-only";
        rn.textContent = "RESEARCH NOTE";
        const head = side.querySelector("#memo-head") || side;
        head.prepend(rn);
      }
      const layout = box.querySelector(":scope > .memo-detail-layout");
      if (layout && !box.querySelector(":scope > .dk-memo-foot")) {
        const foot = document.createElement("div");
        foot.className = "dk-memo-foot dk-only";
        foot.innerHTML = `<span class="dk-memo-foot-bar" aria-hidden="true"></span>` +
          `<span class="dk-stamp dk-stamp--classified">CLASSIFIED</span>`;
        layout.after(foot);
      }
    }
  }

  let applying = false;
  function apply() {
    if (applying) return;
    applying = true;
    observer.disconnect();
    try {
      ensureChrome();
      ensureDetailHead();
      if (isDark()) applyDetail();
      if (isDark()) { applyPc(); applyRefs(); applyMemo(); applyTop(); applySession(); applyTag(); applyYou(); applyLink(); }
      else { restorePcDetail(); restorePc(); restoreMemo(); restoreSession(); restoreYou(); restoreLink(); }
    } finally {
      applying = false;
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      if (document.body) observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  let timer = null;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(apply, 60);
  });

  // ダークのIDカードは見本通りクリックで詳細へ（鍵付きは選択プレビューのまま）
  document.addEventListener("click", (e) => {
    if (!isDark()) return;
    const btn = e.target.closest?.("#pc-list .pc-icon.dk-badge");
    if (!btn) return;
    const name = btn.querySelector(".dk-badge-name")?.textContent || "";
    if (name.includes("🔒")) {
      document.querySelector("#pc-list .pc-preview")?.classList.add("dk-show-preview");
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (btn.dataset.pcIcon) location.hash = `pc/${btn.dataset.pcIcon}`;
  }, true);

  document.addEventListener("click", (e) => {
    if (!isDark()) return;
    const jump = e.target.closest?.("[data-dk-jump]");
    if (jump) {
      document.querySelectorAll(".dk-file-tab").forEach((t) =>
        t.classList.toggle("dk-file-tab--sel", t === jump));
      const box = document.getElementById("detail");
      if (box) { box.dataset.dkTab = jump.dataset.dkJump; organizePcDetail(box); }
      return;
    }
    const mod = e.target.closest?.("[data-dk-tab]");
    if (mod) {
      document.querySelector(`.site-header .nav a[href="#${mod.dataset.dkTab}"]`)?.click();
      return;
    }
    const mon = e.target.closest?.(".dk-monitor[data-dk-pc]");
    if (mon) location.hash = `pc/${mon.dataset.dkPc}`;
  });
  document.addEventListener("mouseover", (e) => {
    if (!isDark()) return;
    const row = e.target.closest?.("#session-list .dk-session-row");
    if (row && !row.classList.contains("dk-session-row--sel")) selectSessionRow(row);
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", apply);
  } else apply();
})();
