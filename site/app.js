// Post Record — プレビュー用の表示スクリプト
//
// 本番では GitHub Actions が作る site/data/*.json（PC・記録・tag・感想など）を
// fetch して表示する。いまは data が無ければ下のダミーデータ数件で見た目を確認する。
// ダミーは見た目確認用で、同期スクリプト（scripts/fetch-notion.mjs）は
// API キー無しでダミーを作らない。混同しないこと。
//
// 鍵付きページの設計メモ:
// - 鍵付きページは data/*.json に本文を含めない。タイトル + locked: true だけ。
// - 本文はビルド時に WebCrypto AES-GCM で暗号化し、別ファイル（*.enc.json）に置く想定。
// - 復号はブラウザ側で行う。パスワードから PBKDF2 で鍵を導き、AES-GCM で復号する。
// - パスワード自体はサーバーに送らない。間違えたら復号が失敗するだけ。
// - 詳しくは docs/password-design.md を参照。復号の実装は TODO。

const DUMMY = {
  pc: [
    { id: "dummy-pc-1", title: "泡 飛高", reading: "あぶく ひたか", system: ["CoC"], intro: "見た目確認用のダミーです。本番は Notion の PC から表示します。", locked: false },
    { id: "dummy-pc-2", title: "ハイ", reading: "はい", system: ["ネクロニカ"], intro: "死人・女性。システムで絞り込めます。", locked: false },
    { id: "dummy-pc-3", title: "『渚』", reading: "なぎさ", system: ["聖杯戦争"], intro: "鍵付きページの例です。タイトルだけ表示します。", locked: true },
  ],
  records: [
    { id: "dummy-r-1", title: "激マブサビ抜き3番勝負", system: "CoC6th", status: "終幕", date: "2026-12-11", locked: false },
    { id: "dummy-r-2", title: "Welcome Party from Beth", system: "ネクロニカ", status: "終幕", date: "2026-11-29", locked: false },
    { id: "dummy-r-3", title: "（鍵付きの卓）", system: "CoC6th", status: "終幕", date: "2026-11-20", locked: true },
  ],
  memos: [
    { id: "dummy-m-1", title: "徹夜を凄いしそうの話", genre: "TRPG", spoiler: false, locked: false },
    { id: "dummy-m-2", title: "ネタバレ有りの感想（例）", genre: "TRPG", spoiler: true, locked: false },
  ],
  tags: ["スリザリン", "グリフィンドール", "ビースト", "フォーリナー", "CoC", "神我狩"],
  people: ["うろる", "なちと", "昆布ダシ", "しぐれ"],
  updates: [
    { date: "2026-12-11", text: "記録「激マブサビ抜き3番勝負」を追加" },
    { date: "2026-12-10", text: "𝗣𝗼𝘀𝘁 𝗥𝗲𝗰𝗼𝗿𝗱 を更新" },
  ],
};

async function loadData() {
  // TODO: 本番は fetch("data/pc.json") 等で site/data/*.json を読む。
  // 404 の場合はダミーにフォールバックする（プレビュー用）。
  try {
    const [pc, records] = await Promise.all([
      fetch("data/pc.json").then((r) => (r.ok ? r.json() : null)),
      fetch("data/records.json").then((r) => (r.ok ? r.json() : null)),
    ]);
    if (pc || records) return { ...DUMMY, pc: pc ?? DUMMY.pc, records: records ?? DUMMY.records };
  } catch (_) {
    // ローカルで file:// で開いた場合など。ダミーで表示する。
  }
  return DUMMY;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function lockBadge() {
  return `<span class="badge lock">🔒 鍵付き</span>`;
}

function renderPc(data, query, system) {
  const list = document.getElementById("pc-list");
  const q = (query || "").trim();
  const filtered = data.pc.filter((p) => {
    const hay = `${p.title} ${p.reading} ${p.intro}`.toLowerCase();
    const okQ = !q || hay.includes(q.toLowerCase());
    const okS = !system || (p.system || []).includes(system);
    return okQ && okS;
  });
  document.getElementById("pc-count").textContent = `${filtered.length} 件 / 全 ${data.pc.length} 件（ダミー表示中）`;
  list.innerHTML = filtered.map((p) => `
    <article class="card">
      <h3>${esc(p.title)}</h3>
      <p class="reading">${esc(p.reading || "")}</p>
      <p class="intro">${p.locked ? "このページはパスワードで保護されています。" : esc(p.intro || "")}</p>
      <div class="badge-row">
        ${(p.system || []).map((s) => `<span class="badge">${esc(s)}</span>`).join("")}
        ${p.locked ? lockBadge() : ""}
      </div>
      ${p.locked ? `<button class="lock-btn" data-title="${esc(p.title)}">🔒 パスワードを入力して開く</button>` : ""}
    </article>`).join("") || `<p>該当する PC がありません。</p>`;
}

function renderSessions(data, status) {
  const list = document.getElementById("session-list");
  const filtered = data.records.filter((r) => !status || r.status === status);
  list.innerHTML = filtered.map((r) => `
    <li>
      <time>${esc(r.date || "")}</time>
      <span>${esc(r.title)}</span>
      <span class="badge">${esc(r.system || "")}</span>
      <span class="badge">${esc(r.status || "")}</span>
      ${r.locked ? lockBadge() : ""}
      ${r.locked ? `<button class="lock-btn" data-title="${esc(r.title)}">🔒 開く</button>` : ""}
    </li>`).join("") || `<li>該当する卓がありません。</li>`;
}

function renderMemos(data) {
  const list = document.getElementById("memo-list");
  list.innerHTML = data.memos.map((m) => `
    <article class="card">
      <h3>${esc(m.title)}</h3>
      <div class="badge-row">
        <span class="badge">${esc(m.genre || "")}</span>
        ${m.spoiler ? `<span class="badge spoiler">ネタバレ有り</span>` : ""}
        ${m.locked ? lockBadge() : ""}
      </div>
      <p class="intro">${m.spoiler ? "本文はワンクッションで開きます（ダミー）。" : "感想・絵・動画の一覧です。"}</p>
    </article>`).join("");
}

function renderTags(data) {
  document.getElementById("tag-list").innerHTML =
    data.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join("");
  document.getElementById("people-list").innerHTML =
    data.people.map((p) => `<li><span>${esc(p)}</span></li>`).join("");
  document.getElementById("update-list").innerHTML =
    data.updates.map((u) => `<li><time>${esc(u.date)}</time><span>${esc(u.text)}</span></li>`).join("");
}

function bindLocks() {
  const dialog = document.getElementById("lock-dialog");
  const titleEl = document.getElementById("lock-title");
  const errorEl = document.getElementById("lock-error");
  const bodyEl = document.getElementById("lock-body");
  const input = document.getElementById("lock-password");

  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".lock-btn");
    if (!btn) return;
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

  // システムの選択肢をダミーから作る。本番は data から生成する。
  const systems = [...new Set(data.pc.flatMap((p) => p.system || []))];
  const select = document.getElementById("pc-system");
  systems.forEach((s) => {
    const opt = document.createElement("option");
    opt.value = s;
    opt.textContent = s;
    select.appendChild(opt);
  });

  const search = document.getElementById("pc-search");
  const rerenderPc = () => renderPc(data, search.value, select.value);
  search.addEventListener("input", rerenderPc);
  select.addEventListener("change", rerenderPc);

  const status = document.getElementById("session-status");
  status.addEventListener("change", () => renderSessions(data, status.value));

  renderPc(data, "", "");
  renderSessions(data, "終幕");
  renderMemos(data);
  renderTags(data);
  bindLocks();
}

main();
