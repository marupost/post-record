/* POST LOG ダーク完全別UI レイアウト層（2027-01-02）
 * 見本 dark-pc-f-grey-mock の構造を本番DOMへ当てる。
 * ライトでは何もせず、ダーク化した時だけ見出し/ステータス/IDカード等を組み替える。
 * ライトへ戻したらPCアイコンの中身を元へ戻す（他はCSSで非表示）。 */
(() => {
  const HEADS = {
    "tab-top": ["POST LOG", "まるのTRPG記録アーカイブ", "U0 · HERO / PROFILE / STATS / RECENT UPDATE"],
    "tab-update": ["UPDATE LOG", "直近更新", "U1 · BOARD / 追加 / 移動 / メモ · 同一日まとめ"],
    "tab-session": ["SESSION LOG", "卓履歴", "U3 · A FRAME × LIME / NO TAG / SEARCH / FILTER"],
    "tab-pc": ["PC UNITS", "PCまとめ", "U2 · F ID BADGE GREY / PERSONNEL REGISTRY"],
    "tab-tag": ["TAG INDEX", "タグ・用語集", "U4 · B DATA STRIP × LIME / CATEGORY / GLOSSARY"],
    "tab-memo": ["MEMO FILE", "感想・絵・動画", "U5 · B DATA STRIP × LIME / MEMO / SS / ILLUST"],
    "tab-you": ["YOU INDEX", "遊んでくれた人", "U7 · B DATA STRIP × LIME / 同卓回数"],
    "tab-link": ["LINK PORT", "リンク", "U8 · B DATA STRIP × LIME / EXTERNAL"],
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
    for (const [tabId, [en, jp, spec]] of Object.entries(HEADS)) {
      const panel = document.getElementById(tabId);
      const section = panel?.querySelector(":scope > .section, :scope > section");
      if (!section || section.querySelector(":scope > .dk-head")) continue;
      const parts = en.split(" ");
      const head = document.createElement("div");
      head.className = "dk-head dk-only";
      head.innerHTML =
        `<div class="dk-kicker">MODULE // ${esc(en)}</div>` +
        `<div class="dk-h1">${esc(parts[0])} <span class="dk-out">${esc(parts.slice(1).join(" ") || "LOG")}</span></div>` +
        `<div class="dk-jp">${esc(jp)}</div><div class="dk-spec">${esc(spec)}</div>`;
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

  const DETAIL_HEADS = [
    ["pc-detail", "PC DETAIL", "PC詳細", "DATASHEET / REV.K · D LIME MODULE / PERSONNEL FILE"],
    ["session-detail", "SESSION DETAIL", "SESSION詳細", "DATASHEET / REV.K · A FRAME × LIME"],
    ["memo-detail", "MEMO DETAIL", "MEMO・ILLUST・MOVIE詳細", "DATASHEET / REV.K · B DATA STRIP × LIME"],
    ["person-detail", "YOU DETAIL", "人物・よその子詳細", "DATASHEET / REV.K · B DATA STRIP × LIME"],
  ];
  function ensureDetailHead() {
    const box = document.getElementById("detail");
    if (!box || box.querySelector(":scope > .dk-detail-head")) return;
    const found = DETAIL_HEADS.find(([cls]) => box.classList.contains(cls));
    if (!found) return;
    const [, en, jp, spec] = found;
    const parts = en.split(" ");
    const head = document.createElement("div");
    head.className = "dk-head dk-detail-head dk-only";
    head.innerHTML =
      `<div class="dk-kicker">MODULE // ${esc(en)}</div>` +
      `<div class="dk-h1">${esc(parts[0])} <span class="dk-out">${esc(parts.slice(1).join(" "))}</span></div>` +
      `<div class="dk-jp">${esc(jp)}</div><div class="dk-spec">${esc(spec)}</div>`;
    const back = box.querySelector(":scope > .detail-back");
    if (back) back.after(head); else box.prepend(head);
  }

  let applying = false;
  function apply() {
    if (applying) return;
    applying = true;
    observer.disconnect();
    try {
      ensureChrome();
      ensureDetailHead();
      if (isDark()) { applyPc(); applyRefs(); }
      else restorePc();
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

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", apply);
  } else apply();
})();
