// Post Record — 表示スクリプト
//
// GitHub Actions が作る site/data/*.json（Notion から取得した本物のデータ）を
// fetch して表示する。ダミーデータは使わない。ファイルが読めなかった場合は
// 空の一覧＋「データを読み込めませんでした」を出し、ダミーの人物や PC は出さない。
//
// JSON の形（scripts/fetch-notion.mjs が生成）:
//   { id, locked, lastEdited, display: { title, ...DBごとの表示用項目 },
//     properties: { ...全プロパティ（plainText 化済み） }, body: null }
// display が無い古い JSON でも動くよう、properties から display を作る
// フォールバック（DISPLAY_FALLBACK）を残してある。
//
// 鍵付きページの設計メモ:
// - 鍵付きページは data/*.json に本文を含めない。タイトル + locked: true だけ。
// - 本文はビルド時に WebCrypto AES-GCM で暗号化し、別ファイル（*.enc.json）に置く想定。
// - 復号はブラウザ側で行う。パスワードから PBKDF2 で鍵を導き、AES-GCM で復号する。
// - パスワード自体はサーバーに送らない。間違えたら復号が失敗するだけ。
// - 詳しくは docs/password-design.md を参照。復号の実装は TODO。

// サイトで表示するデータベース。index.html のセクションに対応するものだけ。
// works / imagesongs / parodies / games / supplements は data/*.json として
// 生成されるが、表示するセクションがまだ無いのでここでは読まない（TODO）。
const KEYS = ["pc", "records", "memos", "tags", "people", "others-children"];

// display が無い JSON 用のフォールバック。fetch-notion.mjs の DISPLAY と同じ対応。
const DISPLAY_FALLBACK = {
  pc: { title: "キャラ名", reading: "名前", intro: "一言紹介", system: "システム", status: "状態", species: "種族", gender: "性別", lastPlayed: "直近稼働", sort: "整列" },
  records: { title: "シナリオタイトル", system: "システム", status: "状態", date: "開始日", endDate: "終了日", role: "立場", format: "形式", sort: "並び変えるよ！" },
  memos: { title: "タイトル", genre: "ɢᴇɴʀᴇ", type: "ᴛʏᴘᴇ", spoiler: "ネタバレ有無", isImage: "絵～？", isVideo: "動画～？", date: "最終更新" },
  tags: { title: "名前", group: "大分類", sub: "小分類", overview: "概要", count: "PCリスト" },
  people: { title: "名前", group: "集合", relation: "関係", count: "同卓回数" },
  "others-children": { title: "名前", note: "読み方", date: "数式" },
};

function asArray(v) {
  if (Array.isArray(v)) return v.filter((x) => x !== "" && x != null);
  if (v === "" || v == null) return [];
  return [v];
}

function asString(v) {
  if (Array.isArray(v)) return v.join(" ");
  return v ?? "";
}

// 1件を正規化して display を必ず持たせる。古い JSON は properties から作る。
function normalize(key, item) {
  const props = item.properties ?? {};
  let display = item.display ?? null;
  if (!display) {
    const spec = DISPLAY_FALLBACK[key] ?? { title: "名前" };
    display = {};
    for (const [field, propName] of Object.entries(spec)) display[field] = props[propName] ?? "";
    if (key === "records" && !display.date) display.date = props["日付"] ?? "";
    if (key === "memos" && !display.date) display.date = props["投稿日"] ?? "";
    if (key === "tags") display.count = Array.isArray(props["PCリスト"]) ? props["PCリスト"].length : 0;
  }
  return { ...item, display, title: asString(display.title) || "(無題)" };
}

async function loadData() {
  const data = { failed: new Set() };
  const results = await Promise.allSettled(
    KEYS.map((key) => fetch(`data/${key}.json`).then((r) => {
      if (!r.ok) throw new Error(`${key}: ${r.status}`);
      return r.json();
    }))
  );
  KEYS.forEach((key, i) => {
    const res = results[i];
    if (res.status === "fulfilled" && Array.isArray(res.value)) {
      data[key] = res.value.map((item) => normalize(key, item));
    } else {
      data[key] = [];
      data.failed.add(key);
    }
  });
  return data;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function lockBadge() {
  return `<span class="badge lock">🔒 鍵付き</span>`;
}

function loadErrorHtml() {
  return `<p class="hint">データを読み込めませんでした。時間をおいて再度お試しください。</p>`;
}

// 「もっと見る」ボタン。listEl の直後に置き、押すたびに表示件数を増やして再描画する。
function moreButton(listEl, shown, total, onMore) {
  const old = listEl.parentElement.querySelector(".more-btn");
  if (old) old.remove();
  if (shown >= total) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "lock-btn more-btn";
  btn.textContent = `もっと見る（残り ${total - shown} 件）`;
  btn.addEventListener("click", onMore);
  listEl.after(btn);
}

// 表示件数の状態。件数が多い一覧は最初は一部だけ出して、ボタンで増やす。
const shown = { pc: 100, records: 100, others: 200 };

function renderPc(data, query, system) {
  const list = document.getElementById("pc-list");
  if (data.failed.has("pc")) {
    document.getElementById("pc-count").textContent = "";
    list.innerHTML = loadErrorHtml();
    return;
  }
  const q = (query || "").trim();
  const filtered = data.pc.filter((p) => {
    const d = p.display;
    const hay = `${p.title} ${d.reading} ${d.intro}`.toLowerCase();
    const okQ = !q || hay.includes(q.toLowerCase());
    const okS = !system || asArray(d.system).includes(system);
    return okQ && okS;
  });
  document.getElementById("pc-count").textContent = `${filtered.length} 件 / 全 ${data.pc.length} 件`;
  const visible = filtered.slice(0, shown.pc);
  list.innerHTML = visible.map((p) => {
    const d = p.display;
    const meta = [
      d.gender ? `性別：${d.gender}` : "",
      asArray(d.species).join("・"),
      d.lastPlayed ? `直近稼働：${d.lastPlayed}` : "",
    ].filter(Boolean).join(" · ");
    return `
    <article class="card">
      <h3>${esc(p.title)}</h3>
      <p class="reading">${esc(d.reading || "")}</p>
      <p class="intro">${p.locked ? "このページはパスワードで保護されています。" : esc(d.intro || "")}</p>
      ${meta ? `<p class="reading">${esc(meta)}</p>` : ""}
      <div class="badge-row">
        ${asArray(d.system).map((s) => `<span class="badge">${esc(s)}</span>`).join("")}
        ${asArray(d.status).map((s) => `<span class="badge">${esc(s)}</span>`).join("")}
        ${p.locked ? lockBadge() : ""}
      </div>
      ${p.locked ? `<button class="lock-btn" data-title="${esc(p.title)}">🔒 パスワードを入力して開く</button>` : ""}
    </article>`;
  }).join("") || `<p>該当する PC がありません。</p>`;
  moreButton(list, visible.length, filtered.length, () => { shown.pc += 100; renderPc(data, query, system); });
}

function renderSessions(data, status) {
  const list = document.getElementById("session-list");
  if (data.failed.has("records")) {
    list.innerHTML = loadErrorHtml();
    return;
  }
  const filtered = data.records.filter((r) => !status || asString(r.display.status) === status);
  const visible = filtered.slice(0, shown.records);
  list.innerHTML = visible.map((r) => {
    const d = r.display;
    const date = d.endDate && d.endDate !== d.date ? `${d.date} 〜 ${d.endDate}` : d.date;
    return `
    <li>
      <time>${esc(date || "")}</time>
      <span>${esc(r.title)}</span>
      <span class="badge">${esc(d.system || "")}</span>
      ${d.status ? `<span class="badge">${esc(d.status)}</span>` : ""}
      ${d.role ? `<span class="badge">${esc(d.role)}</span>` : ""}
      ${d.format ? `<span class="badge">${esc(d.format)}</span>` : ""}
      ${r.locked ? lockBadge() : ""}
      ${r.locked ? `<button class="lock-btn" data-title="${esc(r.title)}">🔒 開く</button>` : ""}
    </li>`;
  }).join("") || `<li>該当する卓がありません。</li>`;
  moreButton(list, visible.length, filtered.length, () => { shown.records += 100; renderSessions(data, status); });
}

function renderMemos(data) {
  const list = document.getElementById("memo-list");
  if (data.failed.has("memos")) {
    list.innerHTML = loadErrorHtml();
    return;
  }
  list.innerHTML = data.memos.map((m) => {
    const d = m.display;
    return `
    <article class="card">
      <h3>${esc(m.title)}</h3>
      <p class="reading">${esc(d.date || "")}</p>
      <div class="badge-row">
        ${asArray(d.genre).map((s) => `<span class="badge">${esc(s)}</span>`).join("")}
        ${asArray(d.type).map((s) => `<span class="badge">${esc(s)}</span>`).join("")}
        ${d.isImage ? `<span class="badge">絵</span>` : ""}
        ${d.isVideo ? `<span class="badge">動画</span>` : ""}
        ${d.spoiler ? `<span class="badge spoiler">ネタバレ有り</span>` : ""}
        ${m.locked ? lockBadge() : ""}
      </div>
      <p class="intro">${m.locked ? "このページはパスワードで保護されています。" : d.spoiler ? "ネタバレ有りの投稿です。本文はワンクッションで開きます。" : ""}</p>
      ${m.locked ? `<button class="lock-btn" data-title="${esc(m.title)}">🔒 パスワードを入力して開く</button>` : ""}
    </article>`;
  }).join("") || `<p>感想・絵・動画がありません。</p>`;
}

function renderTags(data) {
  const list = document.getElementById("tag-list");
  if (data.failed.has("tags")) {
    list.innerHTML = loadErrorHtml();
    return;
  }
  const order = ["属性", "所属", "固有", "パロ"];
  const groups = new Map();
  for (const t of data.tags) {
    const g = asString(t.display.group) || "その他";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(t);
  }
  const sortedGroups = [...groups.entries()].sort(([a], [b]) => {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b, "ja");
  });
  list.innerHTML = sortedGroups.map(([g, items]) => `
    <h3>${esc(g)}（${items.length}）</h3>
    <div class="tag-cloud">${items.map((t) => {
      const tip = [t.display.overview, t.display.count ? `PC ${t.display.count}件` : ""].filter(Boolean).join(" — ");
      return `<span class="badge" title="${esc(tip)}">${esc(t.title)}</span>`;
    }).join("")}</div>`).join("") || `<p>タグがありません。</p>`;
}

function renderPeople(data) {
  const list = document.getElementById("people-list");
  if (data.failed.has("people") && data.failed.has("others-children")) {
    list.innerHTML = loadErrorHtml();
    return;
  }
  const peopleHtml = data.failed.has("people")
    ? loadErrorHtml()
    : data.people.map((p) => {
      const d = p.display;
      const count = Number(d.count) || 0;
      return `<li><span>${esc(p.title)}</span>${d.group ? `<span class="badge">${esc(d.group)}</span>` : ""}${d.relation ? `<span class="badge">${esc(d.relation)}</span>` : ""}${count ? `<span>同卓 ${count} 回</span>` : ""}</li>`;
    }).join("") || `<li>一緒に遊んだ人がいません。</li>`;
  const visible = data["others-children"].slice(0, shown.others);
  const othersHtml = data.failed.has("others-children")
    ? loadErrorHtml()
    : `<p class="hint">よその子（全 ${data["others-children"].length} 件）</p>
    <ul class="people-list">${visible.map((o) => {
      const note = asString(o.display.note);
      return `<li><span>${esc(o.title)}</span>${note ? `<span>${esc(note)}</span>` : ""}</li>`;
    }).join("") || `<li>よその子がいません。</li>`}</ul>`;
  list.innerHTML = peopleHtml;
  const old = list.parentElement.querySelector(".others-wrap");
  if (old) old.remove();
  const wrap = document.createElement("div");
  wrap.className = "others-wrap";
  wrap.innerHTML = othersHtml;
  list.after(wrap);
  const moreOld = list.parentElement.querySelector(".more-btn");
  if (moreOld) moreOld.remove();
  if (visible.length < data["others-children"].length) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lock-btn more-btn";
    btn.textContent = `もっと見る（残り ${data["others-children"].length - visible.length} 件）`;
    btn.addEventListener("click", () => { shown.others += 200; renderPeople(data); });
    wrap.after(btn);
  }
}

// UPDATEタブ：Notion の UPDATE タブと同じく、PCと感想・絵・動画に分けて
// 直近10件ずつ表示する。記録は SESSION タブで見られるのでここには含めない。
// 並び順は各DBの lastEdited（最終更新日時）の降順。
function renderUpdateGroup(listId, items, failed) {
  const list = document.getElementById(listId);
  if (!list) return;
  if (failed) {
    list.innerHTML = `<li>データを読み込めませんでした。</li>`;
    return;
  }
  const sorted = (items ?? [])
    .filter((item) => item.lastEdited)
    .sort((a, b) => String(b.lastEdited).localeCompare(String(a.lastEdited)));
  list.innerHTML = sorted.slice(0, 10).map((item) => `
    <li><time>${esc(String(item.lastEdited).slice(0, 10))}</time><span>${esc(item.title)}</span></li>`).join("")
    || `<li>更新はありません。</li>`;
}

function renderUpdates(data) {
  renderUpdateGroup("update-list-pc", data.pc, data.failed.has("pc"));
  renderUpdateGroup("update-list-memos", data.memos, data.failed.has("memos"));
}

// TOPタブの件数サマリー。読み込んだ本物のデータの件数だけ出す。
function renderTopSummary(data) {
  const el = document.getElementById("top-counts");
  if (!el) return;
  const cells = [
    ["PC", data.pc],
    ["記録", data.records],
    ["感想・絵・動画", data.memos],
    ["tag", data.tags],
    ["一緒に遊んだ人", data.people],
    ["よその子", data["others-children"]],
  ];
  const keyOf = { "PC": "pc", "記録": "records", "感想・絵・動画": "memos", "tag": "tags", "一緒に遊んだ人": "people", "よその子": "others-children" };
  el.innerHTML = cells.map(([label, items]) => {
    const failed = data.failed.has(keyOf[label]);
    const num = failed ? "—" : `${(items ?? []).length} 件`;
    return `<div class="count-cell"><span class="num">${esc(num)}</span><span class="label">${esc(label)}</span></div>`;
  }).join("");
}

// タブ切替：TOP / UPDATE / SESSION / PC / MEMO・ILLUST / YOU の6タブ。
// 1つだけ表示し、他は隠す。URLハッシュ（#pc 等）にも対応する。
const TABS = ["top", "update", "session", "pc", "memo", "you"];

function showTab(name) {
  const tab = TABS.includes(name) ? name : "top";
  for (const t of TABS) {
    const panel = document.getElementById(`tab-${t}`);
    if (panel) panel.classList.toggle("active", t === tab);
  }
  document.querySelectorAll(".nav a").forEach((a) => {
    a.classList.toggle("active", a.dataset.tab === tab);
  });
  return tab;
}

function showTabFromHash() {
  const hash = (location.hash || "").replace(/^#/, "");
  showTab(hash);
}

function bindTabs() {
  document.querySelectorAll(".nav a").forEach((a) => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const tab = a.dataset.tab || "top";
      if ((location.hash || "").replace(/^#/, "") === tab) {
        showTab(tab);
      } else {
        location.hash = tab;
      }
      window.scrollTo(0, 0);
    });
  });
  window.addEventListener("hashchange", showTabFromHash);
  showTabFromHash();
}

function bindLocks() {
  const dialog = document.getElementById("lock-dialog");
  const titleEl = document.getElementById("lock-title");
  const errorEl = document.getElementById("lock-error");
  const bodyEl = document.getElementById("lock-body");
  const input = document.getElementById("lock-password");

  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".lock-btn");
    if (!btn || btn.classList.contains("more-btn")) return;
    titleEl.textContent = `🔒 ${btn.dataset.title || "鍵付きページ"}`;
    errorEl.hidden = true;
    bodyEl.hidden = true;
    bodyEl.textContent = "";
    input.value = "";
    dialog.showModal();
  });

  document.getElementById("lock-submit").addEventListener("click", (e) => {
    e.preventDefault();
    // TODO: ここで PBKDF2 + AES-GCM の復号を実装する。
    // いまはプレビュー用の仮挙動: 空欄でなければ「復号は未実装」と表示する。
    // パスワードはどこにも送らない。
    if (!input.value) {
      errorEl.hidden = false;
      return;
    }
    errorEl.hidden = true;
    bodyEl.hidden = false;
    bodyEl.textContent = "復号は未実装です（TODO）。docs/password-design.md の方式で、暗号化ファイルと合わせて実装します。";
  });
}

async function main() {
  const data = await loadData();

  // システムの選択肢を本物の PC データから作る。
  const systems = [...new Set(data.pc.flatMap((p) => asArray(p.display.system)))].sort((a, b) => a.localeCompare(b, "ja"));
  const select = document.getElementById("pc-system");
  systems.forEach((s) => {
    const opt = document.createElement("option");
    opt.value = s;
    opt.textContent = s;
    select.appendChild(opt);
  });

  // 状態の選択肢を本物の記録データから作る（HTML の既定の選択肢は残す）。
  const statusSelect = document.getElementById("session-status");
  const statuses = [...new Set(data.records.map((r) => asString(r.display.status)).filter(Boolean))];
  for (const s of statuses) {
    if ([...statusSelect.options].some((o) => o.value === s)) continue;
    const opt = document.createElement("option");
    opt.value = s;
    opt.textContent = s;
    statusSelect.appendChild(opt);
  }

  const search = document.getElementById("pc-search");
  const rerenderPc = () => renderPc(data, search.value, select.value);
  search.addEventListener("input", rerenderPc);
  select.addEventListener("change", rerenderPc);

  const status = document.getElementById("session-status");
  status.addEventListener("change", () => renderSessions(data, status.value));

  // 既定は「終幕」のみ。ただし古い JSON（status がまだ空のもの）では
  // 終幕が 0 件になってしまうので、その場合は「すべて」を既定にする。
  // 新しい同期で作り直された JSON には status が入っている。
  const defaultStatus = data.records.some((r) => asString(r.display.status)) ? "終幕" : "";
  status.value = defaultStatus;

  renderPc(data, "", "");
  renderSessions(data, defaultStatus);
  renderMemos(data);
  renderTags(data);
  renderPeople(data);
  renderUpdates(data);
  renderTopSummary(data);
  bindTabs();
  bindLocks();
}

main();
