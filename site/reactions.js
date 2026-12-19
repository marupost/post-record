// 絵文字リアクション（詳細ページのみ）。
// 窓口は Cloudflare Worker + D1（reactions/ 参照）。数えるのは
// 「ページ × 絵文字」の数だけで、タイトル等の情報は送らない。
// ハッシュと #detail の変化を見て付ける。本文取得中は app.js が
// #detail に付ける印（data-detail-pending）の間、付けない。
// 鍵付き（パスワードフォーム表示中）／ワンクッション未開封の間は
// 取得も表示もしない。窓口が止まっていてもページ表示は邪魔しない。
(() => {
  const API = "https://post-log-reactions.gaogao8974.workers.dev/reactions";
  const DETAIL_DBS = new Set(["pc", "records", "memos", "people", "others-children"]);
  // まるが選んだ48個（🐣の代わりに✉️、ポストだから）。
  // 🫘だけは新しめだがお気に入り記号のため残している。
  const PICKER = [
    "😂", "☺️", "🥰", "🥳", "😭", "🤔", "😐", "😮", "🤮", "👾",
    "🤖", "🙌", "👏", "👍", "🙏", "👀", "🐰", "🐼", "🐸", "✉️",
    "🦆", "🐍", "🌵", "⭐️", "✨", "🔥", "🌈", "☀️", "🥐", "🍕",
    "🍣", "🍙", "🍡", "🍰", "🍫", "🍩", "🫘", "🍵", "🎨", "🎲",
    "🎮", "📷", "📮", "🎁", "🎉", "❤️", "💯", "💢",
  ];

  let currentKey = ""; // 表示中の詳細ページキー（例 pc/<id>）
  let counts = []; // [{emoji, count}] 多い順
  let mine = new Set(); // 自分が押した絵文字（localStorage）
  let dock = null; // 右下フローティング（バー＋パネル）
  let bottom = null; // ページ下部の全表示
  let panelOpen = false;
  let bottomPickerOpen = false;
  let busy = false;

  const storageKey = () => `postlog-reactions:${currentKey}`;

  function loadMine() {
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey()) || "[]");
      mine = new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : []);
    } catch { mine = new Set(); }
  }
  function saveMine() {
    try { localStorage.setItem(storageKey(), JSON.stringify([...mine])); } catch { /* 保存できなくても表示は続ける */ }
  }

  function detailRoute() {
    const hash = (location.hash || "").replace(/^#/, "");
    const m = hash.match(/^([a-z-]+)\/(.+)$/);
    if (!m || !DETAIL_DBS.has(m[1])) return null;
    let id = m[2];
    try { id = decodeURIComponent(id); } catch { /* そのまま使う */ }
    if (!/^[A-Za-z0-9\-_]+$/.test(id)) return null;
    return `${m[1]}/${id}`;
  }

  // 鍵・ワンクッションが閉じている間は付けない。
  function gated(box) {
    // MEMO・SESSIONどちらの合言葉フォームでも、開く前は付けない。
    if (box.querySelector("#memo-lock-form, #session-lock-form, .lock-form")) return true;
    const gate = box.querySelector(".cushion-gate:not(.cushion-gate--open)");
    if (gate && gate.querySelector(".cushion-body[hidden]")) return true;
    return false;
  }

  function sorted() {
    return [...counts].sort((a, b) => b.count - a.count);
  }

  function chip(emoji, count) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rx-chip" + (mine.has(emoji) ? " rx-chip--on" : "");
    btn.setAttribute("aria-pressed", mine.has(emoji) ? "true" : "false");
    btn.setAttribute("aria-label", `${emoji} ${count}`);
    const e = document.createElement("span");
    e.textContent = emoji;
    const n = document.createElement("b");
    n.textContent = String(count);
    btn.append(e, n);
    btn.addEventListener("click", (e) => toggle(emoji, e));
    return btn;
  }

  function pickerGrid(onPick) {
    const grid = document.createElement("div");
    grid.className = "rx-picker";
    for (const emoji of PICKER) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "rx-picker-btn" + (mine.has(emoji) ? " rx-picker-btn--on" : "");
      btn.textContent = emoji;
      btn.setAttribute("aria-label", emoji);
      btn.addEventListener("click", (e) => onPick(emoji, e));
      grid.append(btn);
    }
    return grid;
  }

  function render() {
    if (!dock || !bottom) return;
    const list = sorted();

    // 右下バー：上位3種＋「＋」
    const bar = dock.querySelector(".rx-bar");
    bar.replaceChildren();
    for (const r of list.slice(0, 3)) bar.append(chip(r.emoji, r.count));
    const plus = document.createElement("button");
    plus.type = "button";
    plus.className = "rx-plus";
    plus.textContent = "＋";
    plus.setAttribute("aria-label", "リアクションを選ぶ");
    plus.setAttribute("aria-expanded", panelOpen ? "true" : "false");
    plus.addEventListener("click", () => { panelOpen = !panelOpen; render(); });
    bar.append(plus);

    // パネル：全チップ＋ピッカー
    const panel = dock.querySelector(".rx-panel");
    panel.hidden = !panelOpen;
    if (panelOpen) {
      const head = document.createElement("p");
      head.className = "rx-panel-head";
      head.textContent = "リアクション";
      const row = document.createElement("div");
      row.className = "rx-row";
      if (list.length) for (const r of list) row.append(chip(r.emoji, r.count));
      else {
        const empty = document.createElement("span");
        empty.className = "rx-empty";
        empty.textContent = "まだありません";
        row.append(empty);
      }
      panel.replaceChildren(head, row, pickerGrid((emoji, e) => {
        if (!mine.has(emoji)) toggle(emoji, e);
        panelOpen = false;
        render();
      }));
    }

    // ページ下部：全部＋「＋ 絵文字」
    const row = bottom.querySelector(".rx-row");
    row.replaceChildren();
    for (const r of list) row.append(chip(r.emoji, r.count));
    const add = document.createElement("button");
    add.type = "button";
    add.className = "rx-add";
    add.textContent = "＋ 絵文字";
    add.setAttribute("aria-expanded", bottomPickerOpen ? "true" : "false");
    add.addEventListener("click", () => { bottomPickerOpen = !bottomPickerOpen; render(); });
    row.append(add);
    const slot = bottom.querySelector(".rx-picker-slot");
    slot.replaceChildren();
    if (bottomPickerOpen) {
      slot.append(pickerGrid((emoji, e) => {
        if (!mine.has(emoji)) toggle(emoji, e);
        bottomPickerOpen = false;
        render();
      }));
    }
  }

  // 付けたときのポップ＋色粒（マイクロアニメーション案D）。
  function burst(emoji, event) {
    const x = event?.clientX, y = event?.clientY;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const box = document.createElement("div");
    box.className = "rx-burst";
    box.style.left = `${x}px`;
    box.style.top = `${y}px`;
    box.setAttribute("aria-hidden", "true");
    const pop = document.createElement("span");
    pop.className = "rx-burst-emoji";
    pop.textContent = emoji;
    box.append(pop);
    const colors = ["#f03228", "#ff8c00", "#ffd400", "#00a651", "#0066ff", "#7c3aed", "#ec407a"];
    colors.forEach((color, i) => {
      const dot = document.createElement("span");
      dot.className = "rx-burst-particle";
      const angle = (i / colors.length) * Math.PI * 2;
      dot.style.background = color;
      dot.style.setProperty("--dx", `${Math.round(Math.cos(angle) * 34)}px`);
      dot.style.setProperty("--dy", `${Math.round(Math.sin(angle) * 34 - 10)}px`);
      box.append(dot);
    });
    document.body.append(box);
    setTimeout(() => box.remove(), 520);
  }

  async function toggle(emoji, event) {
    if (busy || !currentKey) return;
    busy = true;
    const key = currentKey;
    const adding = !mine.has(emoji);
    const prevCounts = counts;
    const prevMine = new Set(mine);
    // 先に画面へ反映し、失敗したら戻す。
    if (adding) mine.add(emoji); else mine.delete(emoji);
    counts = counts.map((r) => ({ ...r }));
    const found = counts.find((r) => r.emoji === emoji);
    if (found) found.count += adding ? 1 : -1;
    else if (adding) counts.push({ emoji, count: 1 });
    counts = counts.filter((r) => r.count > 0);
    saveMine();
    if (adding) burst(emoji, event);
    render();
    try {
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ page: key, emoji, action: adding ? "add" : "remove" }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      if (key !== currentKey) return;
      if (Array.isArray(data?.reactions)) counts = data.reactions;
      render();
    } catch {
      if (key !== currentKey) return;
      counts = prevCounts;
      mine = prevMine;
      saveMine();
      render();
    } finally {
      busy = false;
    }
  }

  function unmount() {
    dock?.remove();
    bottom?.remove();
    dock = bottom = null;
    currentKey = "";
    counts = [];
    panelOpen = bottomPickerOpen = false;
  }

  async function mount(key, box) {
    currentKey = key;
    counts = [];
    panelOpen = bottomPickerOpen = false;
    loadMine();

    dock = document.createElement("div");
    dock.className = "rx-dock";
    dock.innerHTML = `<div class="rx-panel" hidden></div><div class="rx-bar" role="group" aria-label="リアクション"></div>`;
    document.body.append(dock);

    bottom = document.createElement("section");
    bottom.className = "rx-bottom";
    bottom.setAttribute("aria-label", "リアクション");
    bottom.innerHTML = `<h2 class="rx-bottom-head">リアクション</h2><div class="rx-row"></div><div class="rx-picker-slot"></div>`;
    box.append(bottom);
    render();

    try {
      const res = await fetch(`${API}?page=${encodeURIComponent(key)}`);
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      if (key !== currentKey) return;
      if (Array.isArray(data?.reactions)) counts = data.reactions;
      render();
    } catch {
      // 窓口が止まっていても空表示のまま。押せば再試行になる。
    }
  }

  function check() {
    const key = detailRoute();
    const box = document.getElementById("detail");
    const panel = document.getElementById("tab-detail");
    if (!key || !box || !panel?.classList.contains("active") || !box.children.length) {
      if (currentKey) unmount();
      return;
    }
    if (key === currentKey) {
      if (gated(box)) { unmount(); return; }
      // 本文の差し替えで下部表示が消えていたら付け直す。
      if (bottom && !bottom.isConnected) box.append(bottom);
      return;
    }
    if (box.dataset.detailPending) {
      // 本文取得前は鍵・クッション判定が未確定。骨組みだけ見て
      // 取得を始めない（確定したら MutationObserver で拾う）。
      if (currentKey) unmount();
      return;
    }
    if (gated(box)) {
      if (currentKey) unmount();
      return; // 開いたら MutationObserver で拾う
    }
    // 表示できない詳細（鍵付き等）には付けない。
    if (box.querySelector(".hint") && !box.querySelector(".detail-body, #pc-head, .memo-detail-layout, .session-detail-layout, .person-detail-main, .other-detail")) return;
    unmount();
    mount(key, box);
  }

  let queued = false;
  function queueCheck() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; check(); });
  }

  window.addEventListener("hashchange", queueCheck);
  document.addEventListener("click", (e) => {
    // 再描画でDOMから外れた要素のクリックは外側クリックとみなさない。
    if (panelOpen && dock && e.target.isConnected && !dock.contains(e.target)) {
      panelOpen = false;
      render();
    }
    queueCheck();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && panelOpen) { panelOpen = false; render(); }
  });
  const observer = new MutationObserver((mutations) => {
    // 自分の描画では反応しない。
    if (mutations.every((m) => m.target.closest?.(".rx-dock, .rx-bottom"))) return;
    queueCheck();
  });
  const start = () => {
    const box = document.getElementById("detail");
    if (box) observer.observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class", "data-detail-pending"] });
    queueCheck();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
