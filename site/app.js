const KEYS = ["pc", "records", "memos", "tags", "people", "others-children", "games", "misc-quotes", "talk", "works"];

const DISPLAY_FALLBACK = {
  pc: { title: "キャラ名", reading: "名前", intro: "一言紹介", system: "システム", status: "状態", species: "種族", gender: "性別", lastPlayed: "直近稼働", sort: "整列", birthday: "誕生日", birthdayLabel: "誕生日表示用", birthdayFree: "誕生日自由記入枠", lastUpdated: "最終更新日時", updateContents: "更新内容", age: "年齢", height: "身長", weight: "体重", hair: "髪色", eye: "瞳色", attribute: "属性", alignment: "ｱﾗｲﾒﾝﾄ", attributeTags: "属性タグ", representative: "代表シナリオ", face: "見目ある？" },
  records: { title: "シナリオタイトル", system: "システム", status: "状態", date: "開始日", endDate: "終了日", propDate: "日付", role: "立場", format: "形式", sort: "並び変えるよ！", gm: "ɢᴍ", pl: "ᴘʟ", pcNames: "ᴘᴄ", pcText: "PCテキスト用", gmIds: "GMLIST", plIds: "PLLIST", pcIds: "自PCLIST", otherIds: "よその子LIST" },
  memos: { title: "タイトル", genre: "ɢᴇɴʀᴇ", type: "ᴛʏᴘᴇ", spoiler: "ネタバレ有無", isImage: "絵～？", isVideo: "動画～？", date: "最終更新", postedDate: "投稿日", workIds: "作品リスト", otherIds: "関係よそPC", recordIds: "関連卓", peopleIds: "関係者" },
  works: { title: "名前", kind: "選択" },
  tags: { title: "名前", group: "大分類", sub: "小分類", overview: "概要", description: "説明", count: "PCリスト", updated: "更新日時" },
  people: { title: "名前", group: "集合", relation: "関係", count: "同卓回数", played: "遊んだ回数", linkUrl: "LINK", linkTitle: "リンクタイトル", linkDescription: "リンク説明" },
  "others-children": { title: "名前", note: "読み方", date: "数式", plIds: "PL", recordIds: "通過済", relatedPcIds: "出力" },
  games: { title: "名前", date: "📅", game: "🎮", camera: "📷", movie: "🎬", recordIds: " ", members: " 👥 メンバー", peopleIds: "一緒に遊んだ人" },
  "misc-quotes": { title: "名前", text: "雑一言", pc: "PC", show: "表示する？", sort: "整列", pcName: "" },
  talk: { title: "名前", genre: "ɢᴇɴʀᴇ", date: "日付", text: "" },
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

// 名前検索：Notionの名前は「墓下 乙巴」のように空白入りが多いので、
// 空白（全角含む）を除いて比べる。「墓下乙巴」でも当たる。
function searchTextIncludes(haystack, query) {
  const compact = (v) => String(v ?? "").toLowerCase().replace(/\s+/g, "");
  const q = compact(query);
  return !q || compact(haystack).includes(q);
}

function parsePcColor(v) {
  if (!v) return "";
  const m = String(v).match(/\\textbf\{([^}]*)\}/);
  const raw = (m ? m[1] : String(v)).trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(raw) ? `#${raw.toUpperCase()}` : "";
}

const NOTION_COLOR_NAMES = new Set(["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"]);
function notionColorClass(color) {
  return typeof color === "string" && NOTION_COLOR_NAMES.has(color) ? `notion-color--${color}` : "";
}

function colorBadges(values, colors) {
  const list = asArray(values);
  // 同期側は select の色を文字列、multi_select の色を配列で渡す。
  // 文字列を落とすと Notion の色が付かず既定色になるため、両方受ける
  // （まる指定 2026-12-19: ラベル色は Notion の色を引き継ぐ）。
  const cols = Array.isArray(colors) ? colors : [colors];
  return list.map((s, i) => `<span class="badge ${notionColorClass(cols[i])}">${richTextHtml(s)}</span>`).join("");
}

function pcColor(item) {
  const d = item.display ?? {};
  return parsePcColor(asString(d.color)) || parsePcColor(asString(item.properties?.["Color"]));
}

function normalize(key, item) {
  const props = item.properties ?? {};
  let display = item.display ?? null;
  if (!display) {
    const spec = DISPLAY_FALLBACK[key] ?? { title: "名前" };
    display = {};
    for (const [field, propName] of Object.entries(spec)) display[field] = props[propName] ?? "";
    if (key === "records" && !display.date) display.date = props["日付"] ?? "";
    if (key === "tags") {
      display.count = Array.isArray(props["PCリスト"]) ? props["PCリスト"].length : 0;
      if (display.count) display.pcIds = props["PCリスト"];
    }
  }
  const title = key === "misc-quotes"
    ? (asString(display.pcName) || "（PC不明）")
    : (key === "records" && item.locked)
      ? "" // 合言葉付き記録はタイトルを伏せる（日付＋PCだけ表示）
      : (asString(display.title) || asString(item.title) || "(無題)");
  return { ...item, display, title };
}

// 状態がこれらの卓は表示しない（SESSION一覧・詳細・フィルター・TOP等すべて）。
// 同期側でも records.json から除外するが、古い JSON でも出ないよう二重に防ぐ。
const SESSION_HIDDEN_STATUSES = new Set(["未着手", "進行中", "見なったことにしよう…", "見なかったことにしよう…", "……"]);
// 状態フィルターの候補に出さないもの（卓自体は一覧に残る）。
// 「見なかったことにしよう…」は上の非表示対象なので候補にも出ない。
const SESSION_FILTER_EXCLUDED_STATUSES = new Set(["予定未定", "停止"]);
function sessionStatusOf(item) {
  return asString(item?.display?.status ?? item?.properties?.["状態"]).trim();
}
function isHiddenSession(item) {
  return SESSION_HIDDEN_STATUSES.has(sessionStatusOf(item));
}

const TAB_KEYS = {
  top: ["pc", "games", "misc-quotes"], // records は top-records.json 軽量版（loadTopRecords）で賄う
  update: ["pc", "memos", "tags"], // tags は TAG の更新も混ぜるため
  session: ["records", "pc", "people"], // people は GM / PL の名前解決用
  pc: ["pc", "tags"], // tags はタグ絞り込みの小分類グループ用
  tag: ["tags", "pc"], // pc は紐づく PC の顔アイコン・名前解決用
  memo: ["memos", "talk"],
  you: ["people"], // よその子は一覧を出さず、人物詳細からだけ開く
  link: ["people"], // LINKタブも一緒に遊んだ人DBから出す
};
const DETAIL_KEYS = {
  pc: ["pc", "records"],
  records: ["records", "pc", "people", "memos", "others-children"], // memos は「伏せ / 絵」欄、others-children は左カードGUEST（よその子LIST）の名前解決用
  memos: ["memos", "pc", "records", "others-children", "people", "works", "talk"], // 紐づくPC・関連卓・関係よそPC・関係者・作品リストの名前解決＋本文に置いたTALK埋め込み用
  people: ["people", "others-children", "records", "memos", "pc", "games"],
  "others-children": ["others-children", "people", "records", "memos", "pc"],
};
const SUMMARY_TABS = new Set(["top", "memo"]);

const data = { failed: new Set(), summary: undefined };
for (const key of KEYS) data[key] = [];
const loadedKeys = new Set(); // 読み込みが終わったキー（失敗したものも含む）
const inflightKeys = new Map(); // 読み込み中のキー -> Promise
let summaryPromise = null;
let onKeyLoaded = null;

function loadKey(key) {
  if (loadedKeys.has(key)) return Promise.resolve();
  if (inflightKeys.has(key)) return inflightKeys.get(key);
  const p = (async () => {
    try {
      // data/*.json はキャッシュを再検証してから使う。GitHub Pages の
      // max-age 内だと、新しい app.js が同期前の古い JSON（新しい
      // フィールドが無いもの）と組み合わさって空表示になるため。
      const r = await fetch(`data/${key}.json`, { cache: "no-cache" });
      if (!r.ok) throw new Error(`${key}: ${r.status}`);
      const value = await r.json();
      if (!Array.isArray(value)) throw new Error(`${key}: not an array`);
      data[key] = value.map((item) => normalize(key, item));
      // 感想・絵・動画は「最終更新」（display.date）が空欄のものを出さない。
      // 同期側でも除外するが、古い JSON が残っていても一覧・UPDATE・詳細に出ないよう二重に防ぐ。
      if (key === "memos") {
        data[key] = data[key].filter((item) => asString(item.display?.date).trim() !== "");
      }
      if (key === "records") {
        data[key] = data[key].filter((item) => !isHiddenSession(item));
      }
    } catch {
      data[key] = [];
      data.failed.add(key);
    }
    loadedKeys.add(key);
    inflightKeys.delete(key);
    if (onKeyLoaded) onKeyLoaded(key);
  })();
  inflightKeys.set(key, p);
  return p;
}

function ensureData(keys) {
  return Promise.all([...new Set(keys)].map(loadKey)).then(() => data);
}

function ensureSummary() {
  if (!summaryPromise) {
    summaryPromise = (async () => {
      try {
        const r = await fetch("data/summary.json", { cache: "no-cache" });
        if (r.ok) data.summary = await r.json();
      } catch { /* 無ければ無視 */ }
      if (onKeyLoaded) onKeyLoaded("summary");
    })();
  }
  return summaryPromise;
}

function countText(key) {
  if (data.failed.has(key)) return "—";
  if (loadedKeys.has(key)) return `${data[key].length} 件`;
  const count = data.summary?.databases?.[key]?.count;
  return typeof count === "number" ? `${count} 件` : "—";
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---- LaTeX 装飾の表示変換 ----
const LATEX_COMMANDS = new Set([
  "color", "colorbox", "fcolorbox", "fbox", "boxed", "textbf", "textit", "textsf", "textrm",
  "texttt", "textsc", "textsl", "textmd", "textup", "text", "mbox", "emph", "underline",
  "mathbf", "mathit", "mathsf", "mathrm", "mathtt", "mathcal", "mathbb", "boldsymbol",
  "operatorname", "sf", "rm", "tt", "bf", "it", "sl", "sc", "md", "up", "tiny", "scriptsize",
  "footnotesize", "small", "normalsize", "large", "Large", "LARGE", "huge", "Huge",
  "quad", "qquad", "hspace", "vspace", "frac", "dfrac", "tfrac", "sqrt", "href", "url",
  "begin", "end", "left", "right", "displaystyle", "textstyle", "limits", "nolimits",
]);
const LATEX_SIZES = {
  tiny: ".65em", scriptsize: ".75em", footnotesize: ".85em", small: ".92em",
  normalsize: "1em", large: "1.18em", Large: "1.35em", LARGE: "1.55em",
  huge: "1.8em", Huge: "2em",
};
const LATEX_FONTS = {
  sf: "font-family:var(--sans)", textsf: "font-family:var(--sans)", mathsf: "font-family:var(--sans)",
  rm: "font-family:Georgia,'Hiragino Mincho ProN',serif",
  textrm: "font-family:Georgia,'Hiragino Mincho ProN',serif",
  mathrm: "font-family:Georgia,'Hiragino Mincho ProN',serif",
  tt: "font-family:var(--mono)", texttt: "font-family:var(--mono)", mathtt: "font-family:var(--mono)",
  bf: "font-weight:700", textbf: "font-weight:700", mathbf: "font-weight:700", boldsymbol: "font-weight:700",
  it: "font-style:italic", textit: "font-style:italic", mathit: "font-style:italic", emph: "font-style:italic",
  sl: "font-style:oblique", textsl: "font-style:oblique",
  sc: "font-variant:small-caps", textsc: "font-variant:small-caps",
  md: "font-weight:400", textmd: "font-weight:400",
  up: "font-style:normal", textup: "font-style:normal",
  underline: "text-decoration:underline",
};
const LATEX_NAMED_COLORS = {
  black: "#000000", white: "#ffffff", red: "#e58a8a", green: "#4cc38a", blue: "#7fb3d9",
  yellow: "#b7d94a", orange: "#d9a05f", purple: "#b493d9", pink: "#d99ab0", gray: "#9a9a94",
  grey: "#9a9a94", brown: "#c08a6e", cyan: "#7fd4d9", magenta: "#d97fc0", lime: "#b7d94a",
  olive: "#a8b06a", maroon: "#c06a6a", navy: "#7f9fd9", teal: "#5fb8ad", silver: "#c9c9c4",
  gold: "#d9b45f",
};
const LATEX_SYMBOLS = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", zeta: "ζ", eta: "η",
  theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π",
  rho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ",
  Phi: "Φ", Psi: "Ψ", Omega: "Ω", infty: "∞", times: "×", cdot: "·", cdots: "⋯",
  ldots: "…", dots: "…", pm: "±", mp: "∓", leq: "≤", geq: "≥", neq: "≠", approx: "≈",
  sim: "∼", to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", Leftarrow: "⇐",
  leftrightarrow: "↔", sum: "∑", prod: "∏", int: "∫", partial: "∂", nabla: "∇",
  in: "∈", notin: "∉", subset: "⊂", supset: "⊃", cup: "∪", cap: "∩", emptyset: "∅",
  forall: "∀", exists: "∃", neg: "¬", land: "∧", lor: "∨", circ: "∘", bullet: "•",
  star: "★", dagger: "†", ddagger: "‡", S: "§", P: "¶", copyright: "©",
};

function latexColor(value) {
  const raw = String(value ?? "").trim();
  const named = LATEX_NAMED_COLORS[raw.toLowerCase()];
  if (named) return named;
  const m = raw.match(/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (!m) return "";
  let hex = m[1].toLowerCase();
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join("");
  return `#${hex}`;
}

function latexLuminance(hex) {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function latexContrast(a, b) {
  const [hi, lo] = [latexLuminance(a), latexLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function latexReadableColor(color, background = "#1e1e22") {
  if (!color) return "";
  if (latexContrast(color, background) >= 3) return color;
  const dark = "#1e1e22";
  const light = "#f2f2ec";
  return latexContrast(dark, background) >= latexContrast(light, background) ? dark : light;
}

function latexStyleAttr(style) {
  const parts = [];
  if (style.color) parts.push(`color:${style.color}`);
  if (style.fontSize) parts.push(`font-size:${style.fontSize}`);
  if (style.decls) parts.push(...style.decls);
  return parts.length ? ` style="${esc(parts.join(";"))}"` : "";
}

function richTextHtml(value, options = {}) {
  const src = String(value ?? "");
  if (!src) return "";
  const hasCommand = [...src.matchAll(/\\([A-Za-z]+)/g)].some((m) => LATEX_COMMANDS.has(m[1]) || LATEX_SYMBOLS[m[1]]);
  if (!options.equation && !hasCommand) return esc(src);
  return latexParse(src, { plain: false }).render({});
}

// Notionの色指定（rich text annotations.color / ブロック色）を
// サイト配色のクラスに読み替える。色名は同期側で検証済みだが、
// 表示側でも許可リストで弾く（クラス名への注入防止）。
function notionTextColorClass(color) {
  const raw = String(color ?? "");
  if (NOTION_COLOR_NAMES.has(raw) && raw !== "default") return `notion-text--${raw}`;
  if (raw.endsWith("_background")) {
    const base = raw.slice(0, -"_background".length);
    if (NOTION_COLOR_NAMES.has(base)) return `notion-bg--${base}`;
  }
  return "";
}
function notionBlockColorClass(color) {
  const raw = String(color ?? "");
  if (NOTION_COLOR_NAMES.has(raw) && raw !== "default") return ` notion-block--${raw}`;
  if (raw.endsWith("_background")) {
    const base = raw.slice(0, -"_background".length);
    if (NOTION_COLOR_NAMES.has(base)) return ` notion-block-bg--${base}`;
  }
  return "";
}
// コールアウト表示ルール（2026-12-25 まる承認）:
// 背景色が設定されたコールアウトだけ、1行・1段落なら塗りつぶし、
// 改行あり or 2段落以上なら左バー。背景色が無ければ枠線だけ。
// 段落はコールアウト本文＋直下の文字ブロック（トグル見出し含む）
// を数える。画像も1行分として数え、画像があるコールアウトは
// 画像のみでも画像＋文字でも左バーにする（2026-12-25 まる希望）。
function calloutHasImage(item) {
  if (!item || typeof item !== "object") return false;
  if (item.type === "image" || item.type === "images") return true;
  if (item.type === "relentry" && item.image) return true;
  if ((item.items ?? []).some(calloutHasImage)) return true;
  if ((item.columns ?? []).some((c) => (c?.items ?? []).some(calloutHasImage))) return true;
  if ((item.tabs ?? []).some((t) => (t?.items ?? []).some(calloutHasImage))) return true;
  return false;
}
function calloutDisplayClass(item) {
  const raw = String(item?.color ?? "");
  const isBg = raw.endsWith("_background")
    && NOTION_COLOR_NAMES.has(raw.slice(0, -"_background".length));
  if (!isBg) return " talk-callout--frame";
  const own = String(item?.text ?? "");
  const kids = (item?.items ?? []).filter((c) => c
    && c.type !== "spacer" && c.type !== "divider");
  const paras = (own.trim() ? 1 : 0)
    + kids.filter((c) => String(c.text ?? "").trim()).length;
  const newline = own.trim().includes("\n")
    || kids.some((c) => String(c.text ?? "").trim().includes("\n"));
  const hasImage = kids.some(calloutHasImage);
  return paras >= 2 || newline || hasImage ? " talk-callout--bar" : " talk-callout--fill";
}
// 色付き／リンク付きセグメント（item.rich 等）があればその形で、
// 無ければ従来通り。リンクは同期側でサイト内ルート（#memos/… 等）か
// 外部URLに変換済みだが、表示側でも許可形だけを通す。
function flowSegmentHref(seg) {
  const href = String(seg?.href ?? "").trim();
  if (/^#(pc|records|memos|people|others-children)\/[0-9a-f-]{36}$/i.test(href)) return href;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(href)) return href;
  return "";
}
// 関係欄アイコンのリンク先（PC／よその子）は、詳細ページへ遷移せず
// 既存の詳細ポップアップで開く（まる希望 2026-12-17）。href 自体は
// 残すので、修飾キー付きクリックや JS 無効時は通常遷移になる。
function relIconPopupAttrs(href) {
  const m = String(href ?? "").match(/^#(pc|others-children)\/([0-9a-f-]{36})$/i);
  return m ? ` data-rel-popup-db="${esc(m[1])}" data-rel-popup-id="${esc(m[2])}"` : "";
}
function flowRichHtml(segments, fallbackText, options = {}) {
  if (!Array.isArray(segments) || !segments.length) return richTextHtml(fallbackText);
  // 背景マーカーは、太字の有無等でセグメントが分かれていても
  // 1つのマーカーとして描く（分かれたままだと角丸とpaddingで
  // 境目に段差・重なりが出る。2026-12-30 SYSTEM LIST
  // 「最推しシステム」まる指摘）。マーカー端の空白はマーカーの
  // 外へ出して、空白だけの小さいマーカーが付かないようにする。
  const pieces = [];
  for (const seg of segments) {
    const cls = notionTextColorClass(seg?.c);
    const href = options.noLink ? "" : flowSegmentHref(seg);
    let text = String(seg?.t ?? "");
    let lead = "";
    let trail = "";
    if (cls.startsWith("notion-bg--") && !href) {
      const m = text.match(/^([\s　]*)([\s\S]*?)([\s　]*)$/);
      if (m && m[2]) { lead = m[1]; text = m[2]; trail = m[3]; }
      else if (m) { lead = text; text = ""; }
    }
    if (lead) pieces.push({ cls: "", href: "", html: richTextHtml(lead) });
    if (text) {
      let html = richTextHtml(text);
      // Notionの装飾（太字・斜体・下線・取消・コード）も引き継ぐ。
      // プロフィールの色付き見出しは太字＋色のため、装飾を落とすと
      // 色付き文字が反映されていないように見えていた。
      const deco = String(seg?.a ?? "");
      if (deco.includes("c")) html = `<code class="flow-inline-code">${html}</code>`;
      if (deco.includes("s")) html = `<s>${html}</s>`;
      if (deco.includes("u")) html = `<u>${html}</u>`;
      if (deco.includes("i")) html = `<em>${html}</em>`;
      if (deco.includes("b")) html = `<strong>${html}</strong>`;
      const last = pieces.at(-1);
      if (!href && cls.startsWith("notion-bg--") && last && !last.href && last.cls === cls) {
        last.html += html;
      } else {
        pieces.push({ cls, href, html });
      }
    }
    if (trail) pieces.push({ cls: "", href: "", html: richTextHtml(trail) });
  }
  return pieces.map(({ cls, href, html }) => {
    if (href) {
      const external = !href.startsWith("#");
      return `<a class="flow-inline-link${cls ? ` ${cls}` : ""}" href="${esc(href)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ""}>${html}</a>`;
    }
    return cls ? `<span class="${cls}">${html}</span>` : html;
  }).join("");
}

function latexPlainText(value) {
  const src = String(value ?? "");
  const hasCommand = [...src.matchAll(/\\([A-Za-z]+)/g)].some((m) => LATEX_COMMANDS.has(m[1]) || LATEX_SYMBOLS[m[1]]);
  if (!hasCommand && !src.includes("$")) return src;
  return latexParse(src, { plain: true }).render({});
}

function latexParse(src, { plain }) {
  let pos = 0;

  const renderText = (text, style) => {
    if (!text) return "";
    if (plain) return text;
    const html = esc(text);
    if (style.color && !style.onBox) {
      // 色付き文字はテーマで読み替えられるよう元の色も持たせる
      // （ダークは従来の読みやすい色、ライトは CSS で黒寄りに寄せる）。
      const dark = latexReadableColor(style.color);
      const rest = latexStyleAttr({ ...style, color: "" }).replace(/^ style="/, "").replace(/"$/, "");
      const decls = `--latex-color:${style.color};color:${dark}${rest ? `;${rest}` : ""}`;
      return `<span class="latex-color" style="${esc(decls)}">${html}</span>`;
    }
    return style.color || style.fontSize || style.decls?.length
      ? `<span${latexStyleAttr(style)}>${html}</span>` : html;
  };

  const readGroup = () => {
    if (src[pos] !== "{") return null;
    pos += 1;
    const start = pos;
    let depth = 1;
    while (pos < src.length) {
      const ch = src[pos];
      if (ch === "\\") { pos += 2; continue; }
      if (ch === "{") depth += 1;
      if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          const inner = src.slice(start, pos);
          pos += 1;
          return inner;
        }
      }
      pos += 1;
    }
    return src.slice(start);
  };

  const skipSpaces = () => { while (src[pos] === " " || src[pos] === "\t") pos += 1; };

  const readArg = () => {
    skipSpaces();
    const group = readGroup();
    if (group !== null) return group;
    if (pos >= src.length) return "";
    const ch = src[pos];
    pos += 1;
    return ch;
  };

  const parseFragment = (fragment, style) => latexParse(fragment, { plain }).render(style);

  function render(initialStyle = {}) {
    let style = { ...initialStyle, decls: [...(initialStyle.decls ?? [])] };
    let checkpoint = null;
    let out = "";
    const markCheckpoint = () => {
      if (!checkpoint) checkpoint = { ...style, decls: [...style.decls] };
    };
    const restoreCheckpoint = () => {
      if (checkpoint) style = checkpoint;
      checkpoint = null;
    };

    while (pos < src.length) {
      const ch = src[pos];

      if (ch === "}") { pos += 1; continue; }
      if (ch === "{") {
        const inner = readGroup() ?? "";
        out += parseFragment(inner, style);
        restoreCheckpoint();
        continue;
      }
      if (ch === "\n") {
        out += plain ? "\n" : "\n";
        pos += 1;
        style = { ...initialStyle, decls: [...(initialStyle.decls ?? [])] };
        checkpoint = null;
        continue;
      }
      if (ch === "~") { out += plain ? " " : "&nbsp;"; pos += 1; continue; }
      if (ch === "$") {
        const rest = src.slice(pos);
        const m = rest.match(/^\$\$([\s\S]*?)\$\$/) || rest.match(/^\$([^$\n]*)\$/);
        if (m && /\\[A-Za-z]+|[\^_{}]/.test(m[1])) {
          out += parseFragment(m[1], style);
          pos += m[0].length;
          restoreCheckpoint();
        } else {
          out += renderText("$", style);
          pos += 1;
        }
        continue;
      }
      if (ch === "^" || ch === "_") {
        pos += 1;
        const arg = readArg();
        const inner = parseFragment(arg, style);
        out += plain ? inner : `<${ch === "^" ? "sup" : "sub"}>${inner}</${ch === "^" ? "sup" : "sub"}>`;
        continue;
      }
      if (ch !== "\\") {
        let end = pos;
        while (end < src.length && !"\\{}$^_\n~".includes(src[end])) end += 1;
        out += renderText(src.slice(pos, end), style);
        pos = end;
        continue;
      }

      const next = src[pos + 1] ?? "";
      if (!/[A-Za-z]/.test(next)) {
        pos += 2;
        if (next === "\\") {
          if (src[pos] === "[") {
            const close = src.indexOf("]", pos);
            if (close >= 0) pos = close + 1;
          }
          out += plain ? "\n" : "<br>";
          style = { ...initialStyle, decls: [...(initialStyle.decls ?? [])] };
          checkpoint = null;
        } else if (next === " " || next === "," || next === ";" || next === ":") {
          out += plain ? " " : "&nbsp;";
        } else if (next === "!") {
        } else if (next) {
          out += renderText(next, style);
        }
        continue;
      }

      let end = pos + 1;
      while (end < src.length && /[A-Za-z]/.test(src[end])) end += 1;
      const name = src.slice(pos + 1, end);
      pos = end;
      if (src[pos] === "*") pos += 1;

      if (LATEX_SYMBOLS[name]) {
        out += renderText(LATEX_SYMBOLS[name], style);
        continue;
      }

      if (LATEX_SIZES[name] || ["sf", "rm", "tt", "bf", "it", "sl", "sc", "md", "up"].includes(name)) {
        markCheckpoint();
        const nextStyle = { ...style, decls: [...style.decls] };
        if (LATEX_SIZES[name]) nextStyle.fontSize = LATEX_SIZES[name];
        if (LATEX_FONTS[name]) nextStyle.decls.push(LATEX_FONTS[name]);
        skipSpaces();
        if (src[pos] === "{") {
          out += parseFragment(readGroup() ?? "", nextStyle);
          restoreCheckpoint();
        } else {
          style = nextStyle;
        }
        continue;
      }

      if (name === "color") {
        markCheckpoint();
        const color = latexColor(readArg());
        const nextStyle = { ...style, decls: [...style.decls], color: color || style.color };
        skipSpaces();
        if (src[pos] === "{") {
          out += parseFragment(readGroup() ?? "", nextStyle);
          restoreCheckpoint();
        } else {
          style = nextStyle;
        }
        continue;
      }

      if (name === "colorbox" || name === "fbox" || name === "boxed" || name === "fcolorbox") {
        let bg = "";
        let frame = "";
        if (name === "colorbox") bg = latexColor(readArg());
        if (name === "fcolorbox") { frame = latexColor(readArg()); bg = latexColor(readArg()); }
        const innerSrc = readArg();
        // 短い色箱は項目ラベル（クラス／真名等）。DATAラベルと同じ
        // 大きさにそろえるため印を付け、\footnotesize 等の縮小は効かせない。
        // 長い色箱（台詞・強調文）は従来どおり。
        const labelText = innerSrc.replace(/\\[A-Za-z]+/g, "").replace(/[{}]/g, "").trim();
        const isLabel = name === "colorbox" && labelText.length > 0 && labelText.length <= 12
          && !/[「」\n]/.test(labelText);
        const fg = bg ? latexReadableColor(style.color, bg) : latexReadableColor(style.color);
        const innerStyle = { ...style, decls: [...style.decls], color: fg || style.color, onBox: Boolean(bg) || style.onBox, ...(isLabel ? { fontSize: "" } : {}) };
        const inner = parseFragment(innerSrc, innerStyle);
        if (plain) {
          out += inner;
        } else {
          const styles = [];
          if (bg) styles.push(`background:${bg}`);
          if (name !== "colorbox") styles.push(`border:1px solid ${frame || "currentColor"}`);
          if (innerStyle.color) styles.push(`color:${innerStyle.color}`);
          if (style.fontSize && !isLabel) styles.push(`font-size:${style.fontSize}`);
          if (style.decls.length) styles.push(...style.decls);
          const cls = name === "colorbox"
            ? `latex-colorbox${isLabel ? " latex-colorbox--label" : ""}` : "latex-fbox";
          out += `<span class="${cls}"${styles.length ? ` style="${esc(styles.join(";"))}"` : ""}>${inner}</span>`;
        }
        restoreCheckpoint();
        continue;
      }

      if (["textbf", "textit", "textsf", "textrm", "texttt", "textsc", "textsl", "textmd",
        "textup", "text", "mbox", "emph", "underline", "mathbf", "mathit", "mathsf",
        "mathrm", "mathtt", "mathcal", "mathbb", "boldsymbol", "operatorname"].includes(name)) {
        const innerSrc = readArg();
        const nextStyle = { ...style, decls: [...style.decls] };
        if (LATEX_FONTS[name]) nextStyle.decls.push(LATEX_FONTS[name]);
        if (name === "mathcal" || name === "mathbb") nextStyle.decls.push("font-family:Georgia,serif");
        out += parseFragment(innerSrc, nextStyle);
        restoreCheckpoint();
        continue;
      }

      if (name === "frac" || name === "dfrac" || name === "tfrac") {
        const a = parseFragment(readArg(), style);
        const b = parseFragment(readArg(), style);
        out += plain ? `${a}/${b}` : `<span class="latex-frac"><span>${a}</span><span>${b}</span></span>`;
        restoreCheckpoint();
        continue;
      }
      if (name === "sqrt") {
        skipSpaces();
        if (src[pos] === "[") {
          const close = src.indexOf("]", pos);
          if (close >= 0) pos = close + 1;
        }
        const inner = parseFragment(readArg(), style);
        out += plain ? `√(${inner})` : `√<span class="latex-sqrt">${inner}</span>`;
        restoreCheckpoint();
        continue;
      }
      if (name === "href") {
        readArg(); // URL は出さず、表示文字だけを残す。
        out += parseFragment(readArg(), style);
        restoreCheckpoint();
        continue;
      }
      if (name === "url") {
        out += renderText(readArg(), style);
        restoreCheckpoint();
        continue;
      }
      if (name === "quad") { out += plain ? "　" : "&emsp;"; continue; }
      if (name === "qquad") { out += plain ? "　　" : "&emsp;&emsp;"; continue; }
      if (name === "hspace" || name === "vspace") { readArg(); out += plain ? " " : "&nbsp;"; continue; }
      if (name === "begin" || name === "end") { readArg(); continue; }
      if (name === "left" || name === "right") {
        const symbol = src[pos] ?? "";
        if (symbol && symbol !== ".") { out += renderText(symbol, style); pos += 1; }
        else if (symbol === ".") pos += 1;
        continue;
      }
      if (["displaystyle", "textstyle", "limits", "nolimits"].includes(name)) continue;

      skipSpaces();
      let consumed = false;
      while (src[pos] === "{") {
        out += parseFragment(readGroup() ?? "", style);
        consumed = true;
        skipSpaces();
      }
      if (consumed) restoreCheckpoint();
    }
    return out;
  }

  return { render };
}

// パスワード付きは追加のバッジ・説明文を出さず、タイトル左の小さい鍵だけ。
function lockIcon() {
  return `<span class="lock-icon" role="img" aria-label="合言葉付き" title="合言葉付き">🔒</span>`;
}
function lockedTitleHtml(title, locked) {
  return `${locked ? lockIcon() : ""}${richTextHtml(title)}`;
}
// 合言葉付き記録（SESSION）の伏せ表示。タイトルの代わりに日付だけ出す。
function lockedSessionLabel(item) {
  return formatSessionDate(item?.display ?? {}) || "合言葉付き";
}
function lockedSessionTitleHtml(item) {
  return `${lockIcon()}${esc(lockedSessionLabel(item))}`;
}
function recordTitleHtml(item) {
  return item?.locked ? lockedSessionTitleHtml(item) : richTextHtml(item?.title ?? "");
}
// 解錠済み記録はこのタブ内だけ保持する（再読み込みで再び伏せる）。
const unlockedRecords = new Map();
function firstFlowImageSrc(items) {
  for (const it of items ?? []) {
    if (it?.type === "image" && it.src) return it.src;
    const found = firstFlowImageSrc(it?.items)
      || (it?.tabs ?? []).map((t) => firstFlowImageSrc(t.items)).find(Boolean)
      || (it?.columns ?? []).map((c) => firstFlowImageSrc(c.items)).find(Boolean);
    if (found) return found;
  }
  return "";
}
function applyUnlockedRecord(item, payload) {
  if (!item || !payload?.display) return item;
  const hint = item.display?.hint;
  item.display = {
    ...payload.display,
    ...(hint ? { hint } : {}),
    firstImageLocal: payload.cover || firstFlowImageSrc(payload.flow) || "",
  };
  item.title = asString(payload.display.title) || "(無題)";
  item.locked = false;
  unlockedRecords.set(item.id, payload);
  return item;
}
// 警告バッジ（NSFW・閲覧注意 等）は出さない。代わりに Notion の
// ファイルプロパティ「警告」に登録された画像があれば、ワンクッション／
// パスワード入力の前にその画像だけを出す。無ければボタンだけ。
function warningImageSrc(src) {
  const v = asString(src);
  return (!v || v === "NSFW" || v === "ネタバレ") ? "" : v;
}
// ILLUST等のサムネイル：ネタバレ・NSFW（ワンクッション）／鍵付きで
// 「警告」画像が登録されていれば、ぼかした元画像ではなく警告画像を出す
// （元画像のURLはHTMLに出さない）。警告が無ければ従来通り
// （ワンクッションはぼかし、鍵付きは画像なし）。
// ただしMOVIE一覧だけはページカバー画像を出す（まる確認 2026-12-30）。
// カバーが無い分は従来通り警告画像、鍵付きは対象外。
function memoThumbSrc(m, opts = {}) {
  const d = m?.display ?? {};
  const warn = warningImageSrc(d.warningImage);
  const cover = asString(d.coverLocal);
  if (opts.preferCover && !m?.locked && cover) return { src: cover, blur: false };
  if ((m?.cushion || m?.locked) && warn) return { src: warn, blur: false };
  if (m?.locked) return { src: "", blur: false };
  if (cover) return { src: cover, blur: Boolean(m?.cushion) };
  if (asString(d.externalUrl) && warn) return { src: warn, blur: false };
  return { src: "", blur: false };
}
function warningImageHtml(src) {
  const v = warningImageSrc(src);
  if (!v) return "";
  return `<div class="warning-image"><img src="${esc(v)}" alt="" decoding="async" onerror="this.closest('.warning-image').remove()"></div>`;
}
function cushionGateHtml(inner, warningImage = "", opts = {}) {
  const warnSrc = warningImageSrc(warningImage);
  // ワンクッション内の動画は、警告画像を押して開くまで読み込まない
  // （preload を止め、開いた時に bindLocks 側で metadata へ戻す）。
  inner = String(inner ?? "").replaceAll('preload="metadata"', 'preload="none" data-cushion-video="1"');
  // MEMO・ILLUSTでは、警告画像そのものをクリックして開く（「表示する」ボタンは出さない）。
  // 警告画像が無い／読み込めない場合は「表示する」ボタンにフォールバックする。
  const gate = (opts.imageReveal && warnSrc)
    ? `<button type="button" class="cushion-reveal cushion-reveal-image" aria-label="内容を表示する" title="クリックで表示">
        <img src="${esc(warnSrc)}" alt="" decoding="async" onerror="this.closest('.cushion-reveal-image').outerHTML='<button type=\'button\' class=\'lock-btn cushion-reveal\' aria-label=\'内容を表示する\'>表示する</button>'">
      </button>`
    : `${warningImageHtml(warningImage)}
      <button type="button" class="lock-btn cushion-reveal" aria-label="内容を表示する">表示する</button>`;
  return `<div class="cushion-gate">
    <div class="cushion-row">
      ${gate}
    </div>
    <div class="cushion-body" hidden>${inner}</div>
  </div>`;
}
function lockHintHtml(hint) {
  const text = String(hint ?? "");
  if (!text.trim()) return "";
  return `<p class="lock-hint">${esc(text)}</p>`;
}
// 外部URL（ポイピク等）へ分けた絵。リンクとPShintのヒントは
// ワンクッションの中に入れるため、開く前には表示されない。
function externalLinkHtml(item) {
  const d = item?.display ?? {};
  const raw = asString(d.externalUrl).trim();
  if (!raw) return "";
  let url;
  try { url = new URL(raw); } catch { return ""; }
  if (!["https:", "http:"].includes(url.protocol)) return "";
  const label = url.hostname === "poipiku.com" || url.hostname.endsWith(".poipiku.com")
    ? "ポイピクで見る（R-18）" : "外部で見る（R-18）";
  return `<div class="external-link-box">
    <a class="lock-btn external-link-btn" href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${label}</a>
    ${lockHintHtml(d.hint)}
  </div>`;
}
function lockBoxHtml(db, id, title, hint = "", warningImage = "") {
  const hintAttr = String(hint ?? "").trim() ? ` data-hint="${esc(hint)}"` : "";
  const warnAttr = asString(warningImage) ? ` data-warning-image="${esc(warningImage)}"` : "";
  return `<div class="lock-box">
    ${warningImageHtml(warningImage)}
    <button type="button" class="lock-btn" data-lock-db="${esc(db)}" data-lock-id="${esc(id)}" data-title="${esc(title || "鍵付きページ")}"${hintAttr}${warnAttr} aria-label="合言葉を入力して開く">開く</button>
    <div class="lock-body-target"></div>
  </div>`;
}
async function decryptPayload(enc, password) {
  const fromB64 = (v) => Uint8Array.from(atob(v), (c) => c.charCodeAt(0));
  const tryDecrypt = async (pw) => {
    const baseKey = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: fromB64(enc.salt), iterations: enc.iterations, hash: "SHA-256" },
      baseKey, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64(enc.iv) }, key, fromB64(enc.data));
    return JSON.parse(new TextDecoder().decode(plain));
  };
  // 日本語パスワード対応: 同期側と同じNFC正規化＋前後空白除去で試し、
  // 修正前に暗号化された分のために生の入力でもフォールバックする。
  const normalized = String(password ?? "").normalize("NFC").trim();
  try {
    return await tryDecrypt(normalized);
  } catch (err) {
    if (normalized === password) throw err;
    return tryDecrypt(password);
  }
}


// ココフォリアログ閲覧（2026-12-26 まる決定）: JSON=Qアイコン固定列、
// HTML=P左色帯＋名前常時、タブ切替＋ダイス控えめ表示（Q案）＋秘匿タブ表示、50発言ずつ。
// A main統合（2026-12-26 09:27 JSTまる決定）: メインを開くと全タブを
// 時系列（ログの並び順）で統合表示し、メイン以外にタブ名バッジを付ける
// （秘匿タブは紫バッジ）。個別タブは絞り込み用に残す。
// 暗号文は詳細JSON（鍵付きSESSIONではSESSION暗号文内）から受け取り、
// 合言葉が合うまで平文は出さない。ボタン文字は「ログ閲覧」だけ＋鍵SVG。
const sessionLogEncById = new Map();
const sessionLogPayloadById = new Map();
function logKeySvg() {
  return `<svg class="log-key-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="14" r="4.5"/><path d="M11.2 10.8 20 2"/><path d="M16.5 5.5 20 9"/><path d="M13.8 8.2 16.6 11"/></svg>`;
}
function sessionLogButtonHtml(item) {
  if (!item || item.locked || !item.display?.hasLog) return "";
  return `<button type="button" class="session-log-btn" data-session-log="${esc(item.id)}">${logKeySvg()}ログ閲覧</button>`;
}
function replayColor(v) {
  const c = /^#[0-9a-f]{6}$/i.test(String(v ?? "")) ? String(v) : "#888888";
  // 黒はダークで見えないためスレートへ置換（どどんとふ等、2026-12-26 まる決定）
  return c.toLowerCase() === "#000000" ? "#3A5167" : c;
}
function replayIsSecretChannel(channel) {
  // 秘匿タブと、どどんとふのPC系タブ（PC4/まる 等）は紫バッジ
  return channel.includes("秘匿") || /^PC\d+\//.test(channel);
}
function replayChannelOf(m) {
  return String(m?.channel ?? "メイン") || "メイン";
}
function replayMainChannel(channels) {
  return channels.find((ch) => ch === "メイン" || ch.toLowerCase() === "main") ?? null;
}
const REPLAY_BADGE_PALETTE = ["#00A5C3", "#1E8A6E", "#FA973F", "#D94F8A", "#007A94", "#FED435"];
function replayChannelBadgeHtml(channel, channels, mainChannel) {
  if (!channel || channel === mainChannel) return "";
  const isSecret = replayIsSecretChannel(channel);
  const others = channels.filter((ch) => ch !== mainChannel && !replayIsSecretChannel(ch));
  const bg = isSecret ? "#8356C7"
    : REPLAY_BADGE_PALETTE[Math.max(0, others.indexOf(channel)) % REPLAY_BADGE_PALETTE.length];
  const fg = bg === "#FED435" || bg === "#FA973F" ? "#2B2B2B" : "#fff";
  return `<span class="replay-channel-badge${isSecret ? " is-secret" : ""}" style="background:${bg};color:${fg}">${esc(channel)}</span>`;
}
function replayMessageHtml(m, payload, badgeHtml = "") {
  const name = String(m?.name ?? "").trim() || "KP";
  const color = replayColor(m?.color);
  const text = esc(String(m?.text ?? ""));
  if (m?.type === "system") {
    return `<div class="replay-system">${badgeHtml}${text}</div>`;
  }
  if (m?.type === "narration") {
    return `<div class="replay-narration">${badgeHtml}${text}</div>`;
  }
  if (m?.roll) {
    // Q案（2026-12-27 まる決定）: 細い縦線＋2段小文字。左バーの色は
    // ダイス結果ではなく発言者名の色に合わせ、結果の言葉だけ色分けする
    // （成功=緑/失敗=コーラル/クリティカル=マスタード/ファンブル=紫/
    // 成否なし=グレー）。
    const cls = m.roll.critical ? "is-critical"
      : m.roll.fumble ? "is-fumble"
      : m.roll.success ? "is-success"
      : m.roll.failure ? "is-failure" : "is-none";
    const secret = m.roll.secret ? `<span class="replay-secret">秘匿</span>` : "";
    const result = String(m.roll.result ?? "");
    const hasResult = result && result !== String(m?.text ?? "");
    const headText = hasResult ? text : "";
    const formula = hasResult ? result : String(m?.text ?? "");
    const formulaHtml = esc(formula).replace(
      /(決定的成功|致命的失敗|クリティカル|ファンブル|スペシャル|成功|失敗)([!！]?)/g,
      `<span class="replay-dice-result">$1$2</span>`);
    return `<div class="replay-dice ${cls}" style="--replay-color:${esc(color)}"><div class="replay-dice-head"><span class="replay-dice-name">${esc(name)}</span>${badgeHtml}${secret}${headText ? `<span class="replay-dice-skill">${headText}</span>` : ""}</div><div class="replay-dice-text">${formulaHtml}</div></div>`;
  }
  if (payload?.kind === "json") {
    const icon = m?.icon ? payload.icons?.[m.icon] : "";
    const iconHtml = icon
      ? `<img class="replay-icon" src="${esc(icon)}" alt="" decoding="async">`
      : `<span class="replay-icon replay-icon--initial" style="--replay-color:${esc(color)}">${esc(name.slice(0, 1))}</span>`;
    return `<div class="replay-msg replay-msg--q">${iconHtml}<div class="replay-msg-main"><span class="replay-name" style="--replay-color:${esc(color)}">${esc(name)}</span>${badgeHtml}<div class="replay-text">${text}</div></div></div>`;
  }
  const voiceCls = m?.voiceLv >= 1 && m?.voiceLv <= 5 ? ` replay-voice-${m.voiceLv}` : "";
  return `<div class="replay-msg replay-msg--p" style="--replay-color:${esc(color)}"><span class="replay-name" style="--replay-color:${esc(color)}">${esc(name)}</span>${badgeHtml}<div class="replay-text${voiceCls}">${text}</div></div>`;
}
function renderSessionReplay(bodyBox, id, payload, restoreHtml) {
  const messages = Array.isArray(payload?.messages) ? payload.messages : [];
  const channels = [];
  for (const m of messages) {
    const ch = replayChannelOf(m);
    if (!channels.includes(ch)) channels.push(ch);
  }
  // タブ順: メイン→雑談→見学用→PC番号順→その他（出現順）
  const channelRank = (ch) => {
    if (ch === "メイン" || ch.toLowerCase() === "main") return [0, 0];
    if (ch === "雑談") return [1, 0];
    if (ch === "見学用") return [2, 0];
    const pc = ch.match(/^PC(\d+)\//);
    if (pc) return [3, Number(pc[1])];
    return [4, channels.indexOf(ch)];
  };
  channels.sort((a, b) => {
    const ra = channelRank(a), rb = channelRank(b);
    return ra[0] - rb[0] || ra[1] - rb[1];
  });
  const mainChannel = replayMainChannel(channels);
  let active = mainChannel ?? (channels[0] ?? "");
  let shownCount = 50;
  const draw = () => {
    // A main統合: メイン選択時は全タブをログの並び順（時系列）で全部出す。
    // 個別タブ選択時はそのタブだけに絞り込む（従来通り）。
    const integrated = mainChannel !== null && active === mainChannel;
    const list = integrated ? messages
      : messages.filter((m) => replayChannelOf(m) === active);
    const tabs = channels.map((ch) => {
      const n = messages.filter((m) => replayChannelOf(m) === ch).length;
      return `<button type="button" class="replay-tab${ch === active ? " is-active" : ""}" data-replay-tab="${esc(ch)}">${esc(ch)}<span class="replay-tab-count">${n}</span></button>`;
    }).join("");
    bodyBox.innerHTML = `<div class="session-body-card replay-card">
      <div class="replay-head"><h3 class="replay-title">REPLAY</h3><span class="replay-total">全${messages.length}発言</span></div>
      <div class="replay-tabs">${tabs}</div>
      <div class="replay-list">${list.slice(0, shownCount).map((m) => replayMessageHtml(m, payload,
        integrated ? replayChannelBadgeHtml(replayChannelOf(m), channels, mainChannel) : "")).join("")}</div>
      ${shownCount < list.length ? `<div class="more-sentinel replay-sentinel" aria-hidden="true"></div>` : ""}
    </div>`;
    bodyBox.querySelectorAll("[data-replay-tab]").forEach((btn) => {
      btn.addEventListener("click", () => { active = btn.dataset.replayTab; shownCount = 50; draw(); });
    });
    const replaySentinel = bodyBox.querySelector(".replay-sentinel");
    if (replaySentinel) {
      if (!("IntersectionObserver" in window)) { shownCount += 50; draw(); }
      else {
        let fired = false;
        const observer = new IntersectionObserver((entries) => {
          if (fired || !entries.some((e) => e.isIntersecting)) return;
          fired = true; observer.disconnect();
          shownCount += 50; draw();
        }, { rootMargin: "600px 0px" });
        observer.observe(replaySentinel);
      }
    }
  };
  draw();
}
function bindSessionLogButton(id, bodyBox, restoreHtml) {
  const btn = document.querySelector(`[data-session-log="${CSS.escape(id)}"]`);
  if (!btn || !bodyBox) return;
  btn.addEventListener("click", () => {
    const cached = sessionLogPayloadById.get(id);
    if (cached) { renderSessionReplay(bodyBox, id, cached, restoreHtml); return; }
    bodyBox.innerHTML = `<div class="session-body-card replay-card">
      <h3 class="replay-title">ログ閲覧</h3>
      <form class="lock-form" id="session-log-form">
        <label>合言葉 <input type="text" class="lock-password-input" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="合言葉を入力" required></label>
        <button type="submit" class="lock-btn">開く</button>
        <p class="lock-error" hidden>違うよー！</p>
      </form></div>`;
    const form = bodyBox.querySelector("#session-log-form");
    form?.querySelector("input")?.focus();
    form?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = e.target.querySelector("input");
      const err = e.target.querySelector(".lock-error");
      const enc = sessionLogEncById.get(id);
      if (!enc) { err.hidden = false; return; }
      try {
        const payload = await decryptPayload(enc, input.value);
        sessionLogPayloadById.set(id, payload);
        renderSessionReplay(bodyBox, id, payload, restoreHtml);
      } catch { err.hidden = false; }
    });
  });
}

function loadErrorHtml() {
  return `<p class="hint">データを読み込めませんでした。時間をおいて再度お試しください。</p>`;
}

// 無限スクロール（2026-12-29 まる希望）:「もっと見る」ボタンではなく、
 // 一覧末尾の見えない目印が画面に近づいたら自動で次を読み込む。
function moreButton(listEl, shown, total, onMore) {
  listEl.parentElement?.querySelectorAll(".more-btn, .more-sentinel")
    .forEach((el) => { el._moreObserver?.disconnect(); el.remove(); });
  if (shown >= total) return;
  const sentinel = document.createElement("div");
  sentinel.className = "more-sentinel";
  sentinel.setAttribute("aria-hidden", "true");
  listEl.after(sentinel);
  if (!("IntersectionObserver" in window)) { onMore(); return; }
  let fired = false;
  const observer = new IntersectionObserver((entries) => {
    if (fired || !entries.some((e) => e.isIntersecting)) return;
    fired = true;
    observer.disconnect();
    onMore();
  }, { rootMargin: "600px 0px" });
  sentinel._moreObserver = observer;
  observer.observe(sentinel);
}

const shown = { pc: 100, records: 30, others: 200, talk: 30, memo: 60, update: 60 };

// ---- TOPタブの日付ロジック（ここが重要）----
function jstTodayParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { y: get("year"), m: get("month"), d: get("day") };
}

function monthDay(dateStr) {
  if (!dateStr) return null;
  const m = String(dateStr).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

function jstDate(iso) {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return String(iso).slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(t));
}

function pcUpdateDate(item) {
  const d = item.display ?? {};
  return asString(d.lastUpdated) || asString(item.properties?.["最終更新日時"]) || "";
}

function compareUpdatePc(a, b, dir = "desc") {
  const sign = dir === "asc" ? 1 : -1;
  const pa = pcUpdateDate(a);
  const pb = pcUpdateDate(b);
  // 未登録は昇順・降順どちらでも最後。
  if (!pa || !pb) { if (pa !== pb) return pa ? -1 : 1; }
  else if (pa !== pb) return sign * pa.localeCompare(pb);
  const ea = String(a.lastEdited ?? "");
  const eb = String(b.lastEdited ?? "");
  if (!ea || !eb) { if (ea !== eb) return ea ? -1 : 1; }
  else if (ea !== eb) return sign * ea.localeCompare(eb);
  return String(a.display?.title ?? "").localeCompare(String(b.display?.title ?? ""), "ja");
}

// 誕生日（月日）が今日から何日ずれているか。年またぎも見る。
// 2/29 はうるう年でない年は 2/28 として扱う。
function birthdayDiffDays(md, today) {
  const base = Date.UTC(today.y, today.m - 1, today.d);
  let best = null;
  for (const y of [today.y - 1, today.y, today.y + 1]) {
    let d = md.d;
    if (md.m === 2 && d === 29 && new Date(Date.UTC(y, 1, 29)).getUTCMonth() !== 1) d = 28;
    const diff = Math.round((Date.UTC(y, md.m - 1, d) - base) / 86400000);
    if (best === null || Math.abs(diff) < Math.abs(best)) best = diff;
  }
  return best;
}

function birthdayItems(pcList, today) {
  return (pcList ?? [])
    .map((p) => {
      const d = p.display ?? {};
      const md = monthDay(d.birthday);
      if (!md) return null;
      const diff = birthdayDiffDays(md, today);
      if (diff === null || Math.abs(diff) > 7) return null;
      const label = asString(d.birthdayLabel) || asString(d.birthdayFree)
        || `${String(md.m).padStart(2, "0")}/${String(md.d).padStart(2, "0")}`;
      return {
        id: p.id, title: p.title, label, isToday: diff === 0, m: md.m, d: md.d, diff,
        cover: asString(d.coverLocal),
        icon: asString(d.iconImage),
        coverFallbacks: [...new Set([d.iconImage, d.heroImage, ...(d.standingImages ?? [])]
          .map(asString).filter((x) => x && x !== asString(d.coverLocal)))],
        systems: asArray(d.system), intro: asString(d.intro),
        color: pcColor(p),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.diff - b.diff || a.title.localeCompare(b.title, "ja"));
}

function anniversaryItems(records, today) {
  return (records ?? [])
    .map((r) => {
      const d = r.display ?? {};
      if (asString(d.status) !== "終幕") return null;
      const raw = asString(d.endDate) || asString(d.date);
      const md = monthDay(raw);
      if (!md || md.m !== today.m || md.d !== today.d) return null;
      const yearsAgo = today.y - md.y;
      if (yearsAgo < 1) return null;
      return {
        id: r.id, title: r.title, yearsAgo, date: String(raw).slice(0, 10), sort: asString(d.sort),
        firstImage: asString(d.firstImageLocal),
        system: asString(d.system), status: asString(d.status),
        role: asString(d.role), format: asString(d.format),
        systemColors: d.systemColors, roleColors: d.roleColors, formatColors: d.formatColors,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.yearsAgo - b.yearsAgo || String(b.date).localeCompare(String(a.date)) || String(b.sort).localeCompare(String(a.sort)));
}

function topImageCard(opts) {
  const style = opts.color ? ` style="--pc-color:${esc(opts.color)}"` : "";
  const detail = opts.popupDb && opts.popupId
    ? ` data-person-popup-db="${esc(opts.popupDb)}" data-person-popup-id="${esc(opts.popupId)}"`
    : opts.detailDb && opts.detailId
    ? ` data-detail-db="${esc(opts.detailDb)}" data-detail-id="${esc(opts.detailId)}"` : "";
  return `
    <article class="update-pc-card${opts.extraClass ? ` ${opts.extraClass}` : ""}" tabindex="0"${style}${detail}>
      <div class="update-pc-cover">
        <div class="update-pc-cover--none"><span>NO COVER</span></div>
        ${opts.cover ? `<img class="update-pc-cover-img" src="${esc(opts.cover)}" alt="" loading="lazy" decoding="async" data-fallbacks="${esc((opts.coverFallbacks ?? []).join("|"))}" onerror="const f=(this.dataset.fallbacks||'').split('|').filter(Boolean);if(f.length){this.dataset.fallbacks=f.slice(1).join('|');this.src=f[0];}else{this.remove();}">` : ""}
        ${opts.todayBadge ? `<span class="update-pc-today">今日！</span>` : ""}
        <span class="update-pc-date">${esc(opts.chip || "")}</span>
        <span class="update-pc-name">${richTextHtml(opts.name)}</span>
        <div class="update-pc-hover">${opts.hoverHtml || ""}</div>
      </div>
    </article>`;
}

function bindCardTap(grid) {
  if (!grid || grid.dataset.tapBound) return;
  grid.dataset.tapBound = "1";
  grid.addEventListener("click", (e) => {
    const card = e.target?.closest?.(".update-pc-card");
    if (card && !card.dataset.detailId) card.classList.toggle("show-info");
  });
}

function buildCalendar(year, month, entriesByDate) {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=日曜
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const weeks = [];
  let week = [];
  for (let i = 0; i < firstDow; i++) week.push({ day: null, date: null, entries: [] });
  for (let d = 1; d <= daysInMonth; d++) {
    const date = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    week.push({ day: d, date, entries: entriesByDate[date] ?? [] });
    if (week.length === 7) { weeks.push(week); week = []; }
  }
  if (week.length) {
    while (week.length < 7) week.push({ day: null, date: null, entries: [] });
    weeks.push(week);
  }
  return { year, month, weeks };
}

function quoteItems(quotes, pcList) {
  const pcById = new Map((pcList ?? []).map((p) => [p.id, p]));
  return (quotes ?? [])
    .map((q) => {
      const d = q.display ?? {};
      const show = asString(d.show);
      if (show && show.toLowerCase() !== "yes") return null;
      const text = asString(d.text);
      if (!text) return null;
      const pcIds = Array.isArray(d.pc) ? d.pc : [];
      const pc = pcIds.map((id) => pcById.get(id)).find(Boolean);
      // アイコン登録があるPCは顔アイコン（iconImage）を優先する。
      // 雑一言用 iconLocal が同期で取れなかった場合に、カバー画像
      // （横長バナー等）が四角枠に切れて出るのを防ぐ（2026-12-29）。
      const icon = asString(d.iconLocal)
        || pcIds.map((id) => asString(pcById.get(id)?.display?.iconImage)).find(Boolean)
        || pcIds.map((id) => asString(pcById.get(id)?.display?.coverLocal)).find(Boolean) || "";
      return {
        pcName: q.title,
        pcId: pc?.id ?? "",
        pcColor: pc ? pcColor(pc) : "",
        text,
        sort: Number(d.sort) || 0,
        icon,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.sort - b.sort || a.pcName.localeCompare(b.pcName, "ja"));
}

// ---- PCタブのサブタブ ----
let pcSubTab = "updated"; // 既定は候補先頭の「更新」（2026-12-18 まる指定）
// 並び順の向き。並び順を切り替えると、その並び順の既定の向きに戻る。
let pcSortDir = "desc";

// PC絞り込み（検索と組み合わせ可能）。
// チップの複数選択式：同じ絞り込み内はOR、絞り込み同士・検索とはAND。
// field は display のキー。値は配列／文字列どちらでも拾う。
const PC_FILTERS = [
  { key: "system", label: "システム", field: "system" },
  { key: "species", label: "種族", field: "species" },
  { key: "gender", label: "性別", field: "gender" },
  { key: "status", label: "状態", field: "status" },
  { key: "tag", label: "タグ", field: "attributeTags" },
];

// dir はその並び順の既定の向き（従来の並び）。
const PC_SORTS = [
  { key: "updated", label: "更新", dir: "desc" },
  { key: "lastPlayed", label: "直近稼働", dir: "desc" },
  { key: "number", label: "番号", dir: "desc" },
  { key: "birthday", label: "誕生日", dir: "asc" },
  { key: "age", label: "年齢", dir: "asc" },
  { key: "height", label: "身長", dir: "asc" },
];

// 絞り込みごとの選択中チップ（値の集合）。空＝その絞り込みは無条件。
const pcFilterSelections = Object.fromEntries(PC_FILTERS.map((f) => [f.key, new Set()]));

function pcFilterValues(item, field) {
  return asArray(item.display?.[field]).map((v) => String(v).trim()).filter(Boolean);
}

function currentPcFilters() {
  return pcFilterSelections;
}

function pcLastPlayed(item) {
  const d = item.display ?? {};
  return asString(d.lastPlayed) || asString(item.properties?.["直近稼働"]) || "";
}

function pcSortValue(item) {
  const raw = item.display?.sort ?? item.properties?.["整列"];
  if (raw === "" || raw == null) return NaN;
  const v = Number(raw);
  return Number.isFinite(v) ? v : NaN;
}

function comparePcLastPlayed(a, b, dir = "desc") {
  const sign = dir === "asc" ? 1 : -1;
  const pa = pcLastPlayed(a);
  const pb = pcLastPlayed(b);
  if (!pa || !pb) { if (pa !== pb) return pa ? -1 : 1; }
  else if (pa !== pb) return sign * pa.localeCompare(pb);
  const sa = pcSortValue(a);
  const sb = pcSortValue(b);
  if (sa !== sb) {
    if (Number.isNaN(sa)) return 1;
    if (Number.isNaN(sb)) return -1;
    return sign * (sa - sb);
  }
  return String(a.display?.title ?? "").localeCompare(String(b.display?.title ?? ""), "ja");
}

function comparePcNumber(a, b, dir = "desc") {
  const sa = pcSortValue(a);
  const sb = pcSortValue(b);
  if (sa !== sb) {
    if (Number.isNaN(sa)) return 1;
    if (Number.isNaN(sb)) return -1;
    return (dir === "asc" ? 1 : -1) * (sa - sb);
  }
  return String(a.display?.title ?? "").localeCompare(String(b.display?.title ?? ""), "ja");
}

function comparePcName(a, b, dir = "asc") {
  const ka = asString(a.display?.reading).trim() || a.title || "";
  const kb = asString(b.display?.reading).trim() || b.title || "";
  const sign = dir === "desc" ? -1 : 1;
  return sign * (ka.localeCompare(kb, "ja")
    || String(a.title ?? "").localeCompare(String(b.title ?? ""), "ja"));
}

function pcBirthdayKey(item) {
  const d = item.display ?? {};
  const md = monthDay(d.birthday);
  if (md) return md.m * 100 + md.d;
  const m = asString(d.birthdayLabel).match(/(\d{1,2})\/(\d{1,2})/);
  return m ? Number(m[1]) * 100 + Number(m[2]) : null;
}

function comparePcBirthday(a, b, dir = "asc") {
  const ka = pcBirthdayKey(a);
  const kb = pcBirthdayKey(b);
  if (ka === null || kb === null) {
    if (ka !== kb) return ka === null ? 1 : -1; // 未登録はどちらでも最後
  } else if (ka !== kb) return (dir === "desc" ? -1 : 1) * (ka - kb);
  return comparePcName(a, b);
}

// 「24歳」「享年15歳」「170cm」等から最初の数値を拾う。
// 「製造***年」「可変」など数値が無いものは最後に回す。
function pcNumericField(item, field) {
  const m = asString(item.display?.[field]).match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function comparePcNumeric(field) {
  return (a, b, dir = "asc") => {
    const ka = pcNumericField(a, field);
    const kb = pcNumericField(b, field);
    if (ka === null || kb === null) {
      if (ka !== kb) return ka === null ? 1 : -1; // 数値なしはどちらでも最後
    } else if (ka !== kb) return (dir === "desc" ? -1 : 1) * (ka - kb);
    return comparePcName(a, b);
  };
}

const PC_SORTERS = {
  lastPlayed: comparePcLastPlayed,
  updated: compareUpdatePc,
  name: comparePcName,
  birthday: comparePcBirthday,
  age: comparePcNumeric("age"),
  height: comparePcNumeric("height"),
};

function pcNumberGroups(items, dir = "desc") {
  const groups = new Map(); // base（数値）または "other" -> items
  for (const item of items) {
    const v = pcSortValue(item);
    const key = Number.isNaN(v) ? "other" : Math.floor(v / 50) * 50;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const numeric = [...groups.keys()].filter((k) => k !== "other")
    .sort((a, b) => (dir === "asc" ? a - b : b - a));
  const ordered = numeric.map((base) => ({ label: `${base}–${base + 49}`, items: groups.get(base) }));
  if (groups.has("other")) ordered.push({ label: "その他", items: groups.get("other") });
  return ordered;
}

function renderPc(data, query, filters) {
  const list = document.getElementById("pc-list");
  if (data.failed.has("pc")) {
    document.getElementById("pc-count").textContent = "";
    list.innerHTML = loadErrorHtml();
    return;
  }
  const q = (query || "").trim().toLowerCase();
  const active = typeof filters === "string" ? { system: [filters] } : (filters ?? {});
  // 既定では「見目ある？＝顔あるけど…」の PC だけ一覧に出さない。
  // タグ「財団職員」の PC は初期表示にも出す（まる指定 2026-12-23）。
  const pool = data.pc.filter((p) => {
    const face = asString(p.display?.face).trim().replace(/[…‥.]+$/, "…");
    if (face === "顔あるけど…") return false;
    return true;
  });
  const filtered = pool.filter((p) => {
    const d = p.display;
    if (q && !searchTextIncludes(`${p.title} ${d.reading} ${d.intro}`, q)) return false;
    // 絞り込み内はOR（どれか1つに当てはまればよい）、絞り込み同士はAND。
    return PC_FILTERS.every((f) => {
      const sel = active[f.key];
      const wanted = sel instanceof Set ? sel : new Set(asArray(sel).filter(Boolean));
      if (!wanted.size) return true;
      return pcFilterValues(p, f.field).some((v) => wanted.has(v));
    });
  });
  document.getElementById("pc-count").textContent = `${filtered.length} 件 / 全 ${pool.length} 件`;
  const old = list.parentElement.querySelector(".more-btn");
  if (old) old.remove();
  if (pcSubTab === "number") {
    const groups = pcNumberGroups(
      [...filtered].sort((a, b) => comparePcNumber(a, b, pcSortDir)), pcSortDir);
    renderPcSelect(list, groups);
    return;
  }
  const sorter = PC_SORTERS[pcSubTab] ?? compareUpdatePc;
  const sorted = [...filtered].sort((a, b) => sorter(a, b, pcSortDir));
  renderPcSelect(list, [{ label: null, items: sorted }]);
}

// ---- SESSIONタブ ----
// システム／状態／立場／形式のラベル色は、同期で届く Notion の
// 選択肢色（systemColors 等）をそのまま使う（まる指定 2026-12-19）。
// default / gray も Notion の灰色として引き継ぐ。以前はこの2色を
// 除外して値のハッシュで色を割り当てていたため、灰色の「GM less」が
// 茶色になっていた。色が無い古い JSON では色を invent せず default
// （灰色）にする。
function sessionTagColorName(notionColor) {
  return typeof notionColor === "string" && NOTION_COLOR_NAMES.has(notionColor)
    ? notionColor : "default";
}
function sessionTagHtml(kind, value, notionColor) {
  const v = asString(value).trim();
  if (!v) return "";
  const color = sessionTagColorName(notionColor);
  const statusCls = kind === "status" ? " session-tag--status" : "";
  return `<span class="session-tag${statusCls} notion-color--${color}">${richTextHtml(v)}</span>`;
}
function sessionTagsHtml(display, opts = {}) {
  const d = display ?? {};
  const firstColor = (colors) => (Array.isArray(colors) ? colors[0] : colors);
  return [
    sessionTagHtml("system", d.system, firstColor(d.systemColors)),
    // SESSION カードでは状態タグ（終幕 等）を出さない。詳細では出す。
    opts.hideStatus ? "" : sessionTagHtml("status", d.status, firstColor(d.statusColors)),
    sessionTagHtml("role", d.role, firstColor(d.roleColors)),
    sessionTagHtml("format", d.format, firstColor(d.formatColors)),
  ].filter(Boolean).join("");
}

function sessionDateKey(display) {
  const end = String(display?.endDate || "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(end)) return end;
  const start = String(display?.date || "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(start)) return start;
  const found = String(display?.date || "").match(/(\d{4})\/(\d{2})\/(\d{2})/g);
  if (found && found.length) {
    const p = found[found.length - 1].split("/");
    return `${p[0]}-${p[1]}-${p[2]}`;
  }
  return "";
}

function compareSessions(a, b) {
  const ka = sessionDateKey(a.display);
  const kb = sessionDateKey(b.display);
  if (ka !== kb) return kb.localeCompare(ka);
  const ea = String(a.lastEdited || "");
  const eb = String(b.lastEdited || "");
  if (ea !== eb) return eb.localeCompare(ea);
  return String(a.display?.title || "").localeCompare(String(b.display?.title || ""), "ja");
}

function formatSessionDate(display) {
  const start = String(display?.date || "").slice(0, 10);
  const end = String(display?.endDate || "").slice(0, 10);
  const f = (s) => s.replaceAll("-", "/");
  if (end && end !== start) return `${f(start)} → ${f(end)}`;
  return start ? f(start) : "";
}

// ギャラリーカードのカバー左下に出す日付（開始日優先、2026.12.08 形式）。
function sessionCoverDate(display) {
  const start = String(display?.date || "").slice(0, 10);
  const key = /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : sessionDateKey(display);
  return key ? key.replaceAll("-", ".") : "";
}

// SESSIONタブのカード画像左下の日付は、プロパティ「日付」のもの
// （まる指定 2026-12-18）。「日付」は "2026/11/11 → 2026/12/09"
// のような範囲文字列で入っているため、先頭の日付だけを切り取ると
// 従来の開始日表示と見た目が変わらない（2026-12-19 まる報告）。
// 範囲はそのまま「開始 → 終了」で出し、区切りだけ従来のドット形式に
// そろえる。「日付」が空／未同期の古いデータでは従来の開始日表示へ
// フォールバックする。詳細カバー等の日付は sessionCoverDate のまま
// 変えない。合言葉付き記録も日付だけの公開ルールの中で同じ表示にする。
function sessionCardCoverDate(display) {
  const raw = String(display?.propDate || "").trim();
  const dates = [...raw.matchAll(/(\d{4})[-/](\d{2})[-/](\d{2})/g)]
    .map((m) => `${m[1]}.${m[2]}.${m[3]}`);
  if (dates.length) return [...new Set(dates)].join(" → ");
  if (raw) return raw;
  return sessionCoverDate(display);
}

function sessionPeople(item, pcById, peopleById) {
  const d = item.display ?? {};
  const props = item.properties ?? {};
  const resolveIds = (ids, map) => (Array.isArray(ids) ? ids : [])
    .map((id) => map.get(id)).filter(Boolean).join("、");
  const gm = asString(d.gm ?? props["ɢᴍ"]) || resolveIds(d.gmIds ?? props["GMLIST"], peopleById);
  const pl = asString(d.pl ?? props["ᴘʟ"]) || resolveIds(d.plIds ?? props["PLLIST"], peopleById);
  let pc = asArray(d.pcNames ?? props["ᴘᴄ"]);
  if (!pc.length) {
    const t = asString(d.pcText ?? props["PCテキスト用"]);
    if (t) pc = [t];
  }
  if (!pc.length) {
    const names = resolveIds(d.pcIds ?? props["自PCLIST"], pcById);
    if (names) pc = [names];
  }
  return { gm, pl, pc: pc.join("、") };
}

// SESSION絞り込み（MEMO・ILLUSTと同じチップ複数選択式）：
// 状態／システム／立場／年。同じ絞り込み内はOR、絞り込み同士・検索とはAND。
// 年は「並び変えるよ！」（display.sort）から取り、取れなければ日付の年を使う。
// 既定は状態も含め何も選択していない状態（全件表示）。
const SESSION_FILTERS = [
  { key: "status", label: "状態" },
  { key: "system", label: "システム" },
  { key: "role", label: "立場" },
  { key: "year", label: "年" },
];
// 並び替えは日付のみ（昇順／降順の切り替えだけ残す）。
const SESSION_SORTS = [
  { key: "date", label: "日付", dir: "desc" },
];
const sessionFilterSelections = Object.fromEntries(
  SESSION_FILTERS.map((f) => [f.key, new Set()]));
let sessionSort = "date";
let sessionSortDir = "desc";
// SESSION表示形式：既定はA案横並び（list）を試し、右上アイコンで
// 従来のグリッド（grid）／横並び（list）／表（table）の3形式を
// 切り替える（表は2026-12-19 まる選択、GベースA＋F・スマホB）。
// 選んだ形式は次回も保つ。
let sessionView = "list";
try {
  const saved = localStorage.getItem("post-log-session-view");
  if (saved === "grid" || saved === "list" || saved === "table") sessionView = saved;
} catch (e) {}
function applySessionView() {
  const list = document.getElementById("session-list");
  if (list) {
    list.classList.toggle("session-grid--list", sessionView === "list");
    list.classList.toggle("session-grid--grid", sessionView === "grid");
    list.classList.toggle("session-grid--table", sessionView === "table");
  }
  document.querySelectorAll(".session-view-btn[data-session-view]").forEach((btn) => {
    const active = btn.dataset.sessionView === sessionView;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

function sessionYearOf(item) {
  const d = item.display ?? {};
  const sortText = String(asString(d.sort ?? item.properties?.["並び変えるよ！"]
    ?? item.properties?.["並び替えるよ！"]) ?? "");
  const fromSort = sortText.match(/(?:19|20)\d{2}/);
  if (fromSort) return fromSort[0];
  const key = sessionDateKey(d);
  return key ? key.slice(0, 4) : "";
}

function sessionFilterValues(item, key) {
  const d = item.display ?? {};
  if (key === "year") {
    const y = sessionYearOf(item);
    return y ? [y] : [];
  }
  const propName = { status: "状態", system: "システム", role: "立場" }[key];
  return asArray(d[key] ?? item.properties?.[propName])
    .map((v) => String(v).trim()).filter(Boolean)
    .filter((v) => !(key === "status" && SESSION_HIDDEN_STATUSES.has(v)));
}

function sessionSearchQuery() {
  return (document.getElementById("session-search")?.value ?? "").trim().toLowerCase();
}

function applySessionFilters(items) {
  const q = sessionSearchQuery();
  return items.filter((r) => {
    if (isHiddenSession(r)) return false;
    if (q && !searchTextIncludes(r.title, q)) return false;
    return SESSION_FILTERS.every((f) => {
      const sel = sessionFilterSelections[f.key];
      if (!sel.size) return true;
      return sessionFilterValues(r, f.key).some((v) => sel.has(v));
    });
  });
}

function sortSessionItems(items) {
  const sign = sessionSortDir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const ka = sessionDateKey(a.display);
    const kb = sessionDateKey(b.display);
    if (!ka || !kb) { if (ka !== kb) return ka ? -1 : 1; }
    else if (ka !== kb) return sign * ka.localeCompare(kb);
    const ea = String(a.lastEdited || "");
    const eb = String(b.lastEdited || "");
    if (ea !== eb) return sign * ea.localeCompare(eb);
    return String(a.title ?? "").localeCompare(String(b.title ?? ""), "ja");
  });
}

// 表形式の日付列：プロパティ「日付」の範囲をそのまま
// 「2024/12/28 → 2025/05/28」で出す（まる画像の表と同じ形）。
// 空／未同期の古いデータでは開始日→終了日の範囲へフォールバックする。
function sessionTableDate(display) {
  const raw = String(display?.propDate || "").trim();
  const dates = [...raw.matchAll(/(\d{4})[-/](\d{2})[-/](\d{2})/g)]
    .map((m) => `${m[1]}/${m[2]}/${m[3]}`);
  if (dates.length) return [...new Set(dates)].join(" → ");
  return formatSessionDate(display) || raw;
}

// 表形式のPC列：アイコン3つまで＋「+n」。ホバー／フォーカスで
// PC名ツールチップ（F案）。合言葉付き記録でもPCは公開範囲なので出す。
function sessionTablePcHtml(item, pcObjById) {
  const d = item.display ?? {};
  const uuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const ids = Array.isArray(d.pcIds) ? d.pcIds : [];
  let pcs = ids.map((id) => pcObjById.get(id)).filter(Boolean)
    .map((pc) => {
      const pd = pc.display ?? {};
      return {
        name: latexPlainText(pc.title),
        src: asString(pd.iconImage) || asString(pd.heroImage) || asString(pd.coverLocal),
        color: pcColor(pc),
      };
    });
  if (!pcs.length) {
    // pcIds が無い／解決できない古いデータでは名前だけから頭文字アイコン。
    const names = asArray(d.pcNames).map((v) => asString(v).trim())
      .filter((v) => v && !uuidLike.test(v));
    const text = asString(d.pcText).trim();
    pcs = (names.length ? names : text ? [text] : [])
      .map((name) => ({ name: latexPlainText(name), src: "", color: "" }));
  }
  if (!pcs.length) return { html: `<span class="session-table-none">—</span>`, names: "" };
  const shownPcs = pcs.slice(0, 3);
  const rest = pcs.length - shownPcs.length;
  const allNames = pcs.map((p) => p.name).filter(Boolean).join("、");
  const iconHtml = shownPcs.map((p) => {
    const initial = [...p.name][0] ?? "?";
    const style = p.color ? ` style="--pc-color:${esc(p.color)};background:${esc(p.color)}"` : "";
    return `<span class="session-table-pc-icon" data-tooltip="${esc(p.name)}"${style} aria-hidden="true">${esc(initial)}${p.src ? `<img src="${esc(p.src)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}</span>`;
  }).join("");
  const moreHtml = rest > 0
    ? `<span class="session-table-pc-more" data-tooltip="${esc(allNames)}" aria-hidden="true">+${rest}</span>` : "";
  return { html: `<span class="session-table-pc-icons">${iconHtml}${moreHtml}</span>`, names: allNames };
}

// 表形式（GベースA＋F、スマホB 2段組み）：
// 日付｜システム｜シナリオ名｜立場｜PCアイコン。縦罫なし・行高42px目安。
// 合言葉付きは日付とPCだけ公開し、システム・立場・タイトルは出さない。
function sessionTableHtml(visible, pcObjById) {
  const head = `
    <div class="session-table-head" aria-hidden="true">
      <span class="session-table-cell session-table-cell--date">▦ 日付</span>
      <span class="session-table-cell session-table-cell--system"># システム</span>
      <span class="session-table-cell session-table-cell--title">Aa シナリオ名</span>
      <span class="session-table-cell session-table-cell--role">◎ 立場</span>
      <span class="session-table-cell session-table-cell--pc">● PC</span>
    </div>`;
  const rows = visible.map((r) => {
    const d = r.display ?? {};
    const date = sessionTableDate(d);
    const pc = sessionTablePcHtml(r, pcObjById);
    const tipAttr = pc.names ? ` data-tooltip="${esc(pc.names)}"` : "";
    if (r.locked) {
      const hintAttr = asString(d.hint).trim() ? ` data-hint="${esc(d.hint)}"` : "";
      return `
    <article class="session-table-row session-table-row--locked"${tipAttr}>
      <span class="session-table-cell session-table-cell--date">${esc(date)}</span>
      <span class="session-table-cell session-table-cell--system"><span class="session-table-none">—</span></span>
      <span class="session-table-cell session-table-cell--title">${lockIcon()}<span class="session-table-title-text">合言葉付き</span><button type="button" class="lock-btn session-table-lock-btn" data-lock-db="records" data-lock-id="${esc(r.id)}" data-title="鍵付きページ"${hintAttr} aria-label="合言葉を入力して開く">開く</button></span>
      <span class="session-table-cell session-table-cell--role"><span class="session-table-none">—</span></span>
      <span class="session-table-cell session-table-cell--pc">${pc.html}</span>
    </article>`;
    }
    const firstColor = (colors) => (Array.isArray(colors) ? colors[0] : colors);
    const system = sessionTagHtml("system", d.system, firstColor(d.systemColors));
    const role = sessionTagHtml("role", d.role, firstColor(d.roleColors));
    const titlePlain = latexPlainText(r.title);
    const aria = pc.names ? `${titlePlain}（PC：${pc.names}）` : titlePlain;
    return `
    <article class="session-table-row" tabindex="0" role="button" data-detail-db="records" data-detail-id="${esc(r.id)}" aria-label="${esc(aria)}"${tipAttr}>
      <span class="session-table-cell session-table-cell--date">${esc(date)}</span>
      <span class="session-table-cell session-table-cell--system">${system || `<span class="session-table-none">—</span>`}</span>
      <span class="session-table-cell session-table-cell--title"><span class="session-table-title-text">${richTextHtml(r.title)}</span></span>
      <span class="session-table-cell session-table-cell--role">${role || `<span class="session-table-none">—</span>`}</span>
      <span class="session-table-cell session-table-cell--pc">${pc.html}</span>
    </article>`;
  }).join("");
  return head + rows;
}

function renderSessions(data) {
  applySessionView();
  const list = document.getElementById("session-list");
  const count = document.getElementById("session-count");
  if (data.failed.has("records")) {
    if (count) count.textContent = "";
    list.innerHTML = loadErrorHtml();
    return;
  }
  const pool = data.records.filter((r) => !isHiddenSession(r));
  const filtered = sortSessionItems(applySessionFilters(pool));
  if (count) count.textContent = `${filtered.length} 件 / 全 ${pool.length} 件`;
  const visible = filtered.slice(0, shown.records);
  const pcById = new Map(data.pc.map((p) => [p.id, p.title]));
  const peopleById = new Map(data.people.map((p) => [p.id, p.title]));
  if (sessionView === "table") {
    const pcObjById = new Map(data.pc.map((p) => [p.id, p]));
    list.innerHTML = visible.length
      ? sessionTableHtml(visible, pcObjById)
      : `<p>該当する卓がありません。</p>`;
    moreButton(list, visible.length, filtered.length, () => { shown.records += 30; renderSessions(data); });
    return;
  }
  list.innerHTML = visible.map((r) => {
    const d = r.display;
    if (r.locked) {
      // 合言葉付き記録は日付とPCだけ表示する（まる指定 2026-12-17）。
      const coverDate = sessionCardCoverDate(d);
      const { pc } = sessionPeople(r, pcById, peopleById);
      const hintAttr = asString(d.hint).trim() ? ` data-hint="${esc(d.hint)}"` : "";
      return `
    <article class="session-card session-card--locked">
      <div class="session-cover">
        <div class="session-cover--none"><span>🔒</span></div>
        ${coverDate ? `<span class="session-cover-date">${esc(coverDate)}</span>` : ""}
      </div>
      <div class="session-body">
        <h3 class="session-title">${lockedSessionTitleHtml(r)}</h3>
        ${pc ? `<div class="session-rows"><div class="session-row"><span class="session-row-label">PC</span><span>${richTextHtml(pc)}</span></div></div>` : ""}
        <button type="button" class="lock-btn" data-lock-db="records" data-lock-id="${esc(r.id)}" data-title="鍵付きページ"${hintAttr} aria-label="合言葉を入力して開く">開く</button>
      </div>
    </article>`;
    }
    const img = asString(d.firstImageLocal);
    const coverDate = sessionCardCoverDate(d);
    // B案ギャラリー：システム／立場／形式は値ごとに固定色のベタ塗り。
    // 状態タグはカードでは出さない（詳細ページでは出す）。
    const tags = sessionTagsHtml(d, { hideStatus: true });
    const { gm, pl, pc } = sessionPeople(r, pcById, peopleById);
    const rows = [["GM", gm], ["PL", pl], ["PC", pc]]
      .filter(([, value]) => value)
      .map(([label, value]) => `
        <div class="session-row"><span class="session-row-label">${label}</span><span>${richTextHtml(value)}</span></div>`).join("");
    return `
    <article class="session-card" tabindex="0" data-detail-db="records" data-detail-id="${esc(r.id)}">
      <div class="session-cover">
        <div class="session-cover--none"><span>NO COVER</span></div>
        ${img ? `<img class="session-cover-img" src="${esc(img)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
        ${coverDate ? `<span class="session-cover-date">${esc(coverDate)}</span>` : ""}
      </div>
      <div class="session-body">
        <h3 class="session-title">${richTextHtml(r.title)}</h3>
        ${tags ? `<div class="session-tags">${tags}</div>` : ""}
        ${rows ? `<div class="session-rows">${rows}</div>` : ""}
      </div>
    </article>`;
  }).join("") || `<p>該当する卓がありません。</p>`;
  moreButton(list, visible.length, filtered.length, () => { shown.records += 30; renderSessions(data); });
}

// ---- MEMO・ILLUSTタブのサブタブ ----
let memoSubTab = "memo";

// MEMO・ILLUST・MOVIE・ADVENTAR絞り込み（TALKは対象外）。PCタブと同じチップ複数選択式：
// 同じ絞り込み内はOR、絞り込み同士・検索とはAND。4つのサブタブで共通。
const MEMO_FILTERS = [
  { key: "genre", label: "ジャンル" },
  { key: "type", label: "タイプ" },
  { key: "pc", label: "PC" },
  { key: "year", label: "年" },
];
const MEMO_SORTS = [
  { key: "date", label: "最終更新", dir: "desc" },
];
const memoFilterSelections = Object.fromEntries(MEMO_FILTERS.map((f) => [f.key, new Set()]));
let memoSort = "date";
let memoSortDir = "desc";

function memoFilterValues(m, key) {
  const d = m.display ?? {};
  if (key === "genre" || key === "type") {
    return asArray(d[key]).map((v) => String(v).trim()).filter(Boolean);
  }
  if (key === "pc") {
    const names = asArray(d.pcNames).map((v) => String(v).trim()).filter(Boolean);
    if (names.length) return names;
    // pcNames が無い古いJSON向け：IDからPC名を引く（PC読み込み済みの場合のみ）。
    const ids = Array.isArray(d.pcIds) ? d.pcIds
      : Array.isArray(m.properties?.["ᴘᴄ"]) ? m.properties["ᴘᴄ"] : [];
    if (!ids.length || !data.pc?.length) return [];
    const byId = new Map(data.pc.map((x) => [x.id, x.title]));
    return ids.map((id) => byId.get(id) ?? "").filter(Boolean);
  }
  if (key === "year") {
    const y = asString(d.date).match(/(\d{4})/);
    return y ? [y[1]] : [];
  }
  return [];
}

function memoSearchQuery() {
  return (document.getElementById("memo-search")?.value ?? "").trim().toLowerCase();
}

function applyMemoFilters(items) {
  const q = memoSearchQuery();
  return items.filter((m) => {
    if (q && !searchTextIncludes(m.title, q)) return false;
    return MEMO_FILTERS.every((f) => {
      const sel = memoFilterSelections[f.key];
      if (!sel.size) return true;
      return memoFilterValues(m, f.key).some((v) => sel.has(v));
    });
  });
}

function sortMemoItems(items) {
  const sign = memoSortDir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const ka = asString(a.display?.date);
    const kb = asString(b.display?.date);
    if (!ka || !kb) { if (ka !== kb) return ka ? -1 : 1; }
    else if (ka !== kb) return sign * ka.localeCompare(kb);
    return String(b.lastEdited || "").localeCompare(String(a.lastEdited || ""))
      || String(a.title ?? "").localeCompare(String(b.title ?? ""), "ja");
  });
}

// 「絵～？」「動画～？」はチェックボックスだが、古いJSONや
// 文字列化された値（"false" 等）でも誤判定しないよう厳密に読む。
function memoFlag(v) {
  if (v === true) return true;
  if (typeof v === "string") return ["true", "yes", "1", "✓", "✔"].includes(v.trim().toLowerCase());
  return v === 1;
}
function memoIsImage(m) {
  return memoFlag(m?.display?.isImage ?? m?.properties?.["絵～？"]);
}
function memoIsVideo(m) {
  return memoFlag(m?.display?.isVideo ?? m?.properties?.["動画～？"]);
}
function memoIsAdventar(m) {
  return memoFlag(m?.display?.isAdventar ?? m?.properties?.["アドカレ？"]);
}
function memoIsNovel(m) {
  if (memoFlag(m?.display?.isNovel ?? m?.properties?.["小説？"] ?? m?.properties?.["小説"])) return true;
  // 「小説？」チェックが無くても TYPE に「SS」タグが付いていればSS扱い
  // （まる希望 2026-12-29: SSタグ付きはMEMOに出さずSSタブだけに出す）。
  const types = m?.display?.type ?? m?.properties?.["ᴛʏᴘᴇ"] ?? m?.properties?.["TYPE"];
  const list = Array.isArray(types) ? types : [types];
  return list.some((t) => String(t ?? "").trim().toUpperCase() === "SS");
}
// MEMOカード用：作品リストの名前と関係PCアイコン。
// 同期側で埋め込んだ workNames / pcIcons を優先し、無ければ
// 読み込み済みデータから解決する（未解決のIDは出さない）。
function memoCardMetaParts(m, opts = {}) {
  const d = m.display ?? {};
  const uuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // MEMOカードは鍵付きでもPCアイコンだけは他のカード同様に出す
  // （2026-12-27 まる希望。ILLUST/MOVIE等の画像カードは対象外で従来通り）。
  // 作品リストは従来通り出さない（アイコン以外の漏れを増やさない）。
  let workNames = m.locked ? [] : asArray(d.workNames).map((v) => asString(v).trim()).filter(Boolean);
  if (!m.locked && !workNames.length) {
    const byId = new Map((data.works ?? []).map((x) => [x.id, x.title]));
    workNames = relationIds(m, "workIds", ["作品リスト"])
      .map((v) => byId.get(v) ?? (uuidLike.test(v) ? "" : v)).filter(Boolean);
  }
  const pcIds = Array.isArray(d.pcIds) ? d.pcIds
    : Array.isArray(m.properties?.["ᴘᴄ"]) ? m.properties["ᴘᴄ"] : [];
  const pcNames = asArray(d.pcNames).map((v) => asString(v));
  const pcById = new Map((data.pc ?? []).map((x) => [x.id, x]));
  const icons = pcIds.map((id, i) => {
    const pc = pcById.get(id);
    const pd = pc?.display ?? {};
    const src = asString(asArray(d.pcIcons)[i])
      || asString(pd.iconImage) || asString(pd.heroImage) || asString(pd.coverLocal);
    const name = pcNames[i] || pc?.title || "";
    return src ? { src, name } : null;
  }).filter(Boolean);
  if (!workNames.length && !icons.length) return { worksHtml: "", iconsHtml: "" };
  const iconImg = ({ src, name }) =>
    `<img class="memo-card-pc-icon" src="${esc(src)}" alt="" title="${esc(latexPlainText(name))}" loading="lazy" decoding="async" onerror="this.remove()">`;
  // 該当PCが多いとカードが縦に長くなるので、アイコンは10人まで。
  // それ以上は +N にまとめ、マウスオーバー／フォーカスで全員分の
  // アイコンと名前を確認できるようにする（2026-12-19 まる指定）。
  const ICON_LIMIT = opts.iconLimit ?? 10;
  const shownIcons = icons.slice(0, ICON_LIMIT);
  const restCount = icons.length - shownIcons.length;
  const allNames = icons.map(({ name }) => latexPlainText(name)).filter(Boolean).join("、");
  const moreHtml = restCount > 0
    ? `<span class="memo-card-pc-more" tabindex="0" role="button" aria-expanded="false" aria-label="該当PC全${icons.length}人：${esc(allNames)}">+${restCount}<span class="memo-card-pc-more-panel" aria-hidden="true"><span class="memo-card-pc-more-head">該当PC 全${icons.length}人</span><span class="memo-card-pc-more-icons">${icons.map(iconImg).join("")}</span></span></span>`
    : "";
  return {
    worksHtml: workNames.length ? `<p class="memo-card-works">${workNames.map((n) => richTextHtml(n)).join('<span class="session-name-sep">、</span>')}</p>` : "",
    iconsHtml: icons.length ? `<div class="memo-card-pc-icons">${shownIcons.map(iconImg).join("")}${moreHtml}</div>` : "",
  };
}
function memoCardMetaHtml(m) {
  const parts = memoCardMetaParts(m);
  return `${parts.worksHtml}
      ${parts.iconsHtml}`;
}
// +Nパネルはカード内absoluteだとカード・画面端で見切れるため、
// 開くときにbody直下へ移してfixed配置し、画面内に収まるよう
// 上下反転・左右クランプする（2026-12-19 まる報告の見切れ修正）。
// 全員分は名前リストではなくアイコン表示を主にし、名前は
// アイコンのツールチップ（title）で確認できる。
let memoPcMoreOpen = null; // { chip, panel, pinned }
function closeMemoPcMore() {
  if (!memoPcMoreOpen) return;
  memoPcMoreOpen.panel.classList.remove("is-open");
  memoPcMoreOpen.chip.setAttribute("aria-expanded", "false");
  memoPcMoreOpen = null;
}
function openMemoPcMore(chip, pinned = false) {
  const panel = chip.querySelector(".memo-card-pc-more-panel")
    || document.querySelector(`.memo-card-pc-more-panel[data-owner="${chip.dataset.moreId}"]`);
  if (!panel) return;
  if (memoPcMoreOpen?.chip === chip) {
    memoPcMoreOpen.pinned = memoPcMoreOpen.pinned || pinned;
    return;
  }
  closeMemoPcMore();
  if (!chip.dataset.moreId)
    chip.dataset.moreId = `m${Math.random().toString(36).slice(2, 9)}`;
  panel.dataset.owner = chip.dataset.moreId;
  document.body.appendChild(panel);
  panel.classList.add("is-open");
  chip.setAttribute("aria-expanded", "true");
  memoPcMoreOpen = { chip, panel, pinned };
  // 寸法を測ってから画面内に収める（上に出すのが基本、足りなければ下）。
  const margin = 8;
  const gap = 8;
  const rect = chip.getBoundingClientRect();
  const pw = panel.offsetWidth;
  const ph = panel.offsetHeight;
  let left = rect.left + rect.width / 2 - pw / 2;
  left = Math.max(margin, Math.min(left, window.innerWidth - pw - margin));
  let top = rect.top - ph - gap;
  if (top < margin) top = rect.bottom + gap;
  top = Math.max(margin, Math.min(top, window.innerHeight - ph - margin));
  panel.style.left = `${Math.round(left)}px`;
  panel.style.top = `${Math.round(top)}px`;
}
document.addEventListener("pointerover", (e) => {
  const chip = e.target.closest?.(".memo-card-pc-more");
  if (chip && e.pointerType !== "touch") openMemoPcMore(chip);
});
document.addEventListener("pointerout", (e) => {
  if (!memoPcMoreOpen || memoPcMoreOpen.pinned) return;
  const { chip, panel } = memoPcMoreOpen;
  const to = e.relatedTarget;
  if (to && (chip.contains(to) || panel.contains(to))) return;
  if (chip.contains(e.target) || panel.contains(e.target)) closeMemoPcMore();
});
document.addEventListener("focusin", (e) => {
  const chip = e.target.closest?.(".memo-card-pc-more");
  if (chip) openMemoPcMore(chip);
});
document.addEventListener("focusout", (e) => {
  if (!memoPcMoreOpen || memoPcMoreOpen.pinned) return;
  if (memoPcMoreOpen.chip.contains(e.target)
    && !memoPcMoreOpen.chip.contains(e.relatedTarget)) closeMemoPcMore();
});
document.addEventListener("click", (e) => {
  const chip = e.target.closest?.(".memo-card-pc-more");
  if (chip) {
    // タップ／クリックで固定表示を切り替える（カード詳細へは飛ばない）。
    if (memoPcMoreOpen?.chip === chip && memoPcMoreOpen.pinned) closeMemoPcMore();
    else openMemoPcMore(chip, true);
    return;
  }
  if (memoPcMoreOpen && !memoPcMoreOpen.panel.contains(e.target)) closeMemoPcMore();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeMemoPcMore();
});
window.addEventListener("resize", closeMemoPcMore);
document.addEventListener("scroll", (e) => {
  if (memoPcMoreOpen && !memoPcMoreOpen.panel.contains(e.target)) closeMemoPcMore();
}, true);

function memoTextCardHtml(m, opts = {}) {
  const d = m.display ?? {};
  const date = asString(d.date);
  const badgesHtml = `
        ${colorBadges(d.genre, d.genreColors)}
        ${colorBadges(d.type, d.typeColors)}
        ${memoIsImage(m) ? `<span class="badge">絵</span>` : ""}
        ${memoIsVideo(m) ? `<span class="badge">動画</span>` : ""}`;
  // MEMOタブ（C改・2026-12-22 まる決定）: 普段は題名・最終更新・
  // 関係PCアイコンだけ。作品リストと色付きタグはホバー／フォーカス
  // 時に浮く詳細へ入れる（タグは通常表示と同じ色付きバッジ）。
  if (opts.hoverDetail) {
    // MEMO/SS一覧 V案（2026-12-30 まる決定）: 題名・最終更新・
    // 本文冒頭2行＋罫線・PCアイコン一行。タグ（ジャンル＋タイプ）の
    // 色は右辺の内側ストライプで、張り出しなし・文字なし。
    // ホバーはカード全体で作品タイトル＋タグが浮く（従来通り）。
    // 鍵付きは鍵画像、ワンクッション（ネタバレ／NSFW）は単色の
    // ⚠️画像を本文の代わりに真ん中へ出し、本文冒頭は出さない。
    const parts = memoCardMetaParts(m, { iconLimit: 7 });
    const hasBadges = badgesHtml.trim().length > 0;
    const detailHtml = (parts.worksHtml || hasBadges) ? `
      <div class="memo-card-hover-detail">
        ${parts.worksHtml ? `<b class="memo-card-hover-head">作品リスト</b>${parts.worksHtml}` : ""}
        ${hasBadges ? `<div class="memo-card-hover-tags">${badgesHtml}</div>` : ""}
      </div>` : "";
    const tagColors = [
      ...asArray(d.genre).map((_, i) => (Array.isArray(d.genreColors) ? d.genreColors : [d.genreColors])[i]),
      ...asArray(d.type).map((_, i) => (Array.isArray(d.typeColors) ? d.typeColors : [d.typeColors])[i]),
    ];
    const tabCount = tagColors.length;
    // V案: 内側ストライプはカード高さいっぱいに等分（CSS flex）。
    const indexTabsHtml = tabCount ? `<span class="memo-index-tabs" aria-hidden="true">${tagColors.map((c) =>
      `<span class="memo-index-tab ${notionColorClass(c)}"></span>`).join("")}</span>` : "";
    const excerpt = asString(d.excerpt).trim();
    const lockSvg = `<svg class="memo-card-lock-img" viewBox="0 0 24 24" role="img" aria-label="パスワード付き"><path d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 1 1 6 0v3H9zm3 4a2 2 0 0 1 1 3.73V19a1 1 0 1 1-2 0v-1.27A2 2 0 0 1 12 14z"/></svg>`;
    const warnSvg = `<svg class="memo-card-warn-img" viewBox="0 0 24 24" role="img" aria-label="ネタバレ注意"><path fill-rule="evenodd" d="M12 2 1 21h22L12 2zm1.2 16.4h-2.4v-2.6h2.4v2.6zm0-4.2h-2.4V8.8h2.4v5.4z"/></svg>`;
    const bodyHtml = m.locked
      ? `<div class="memo-card-excerpt memo-card-excerpt--gate">${lockSvg}</div>`
      : m.cushion
        ? `<div class="memo-card-excerpt memo-card-excerpt--gate">${warnSvg}</div>`
        : excerpt
          ? `<p class="memo-card-excerpt">${esc(excerpt)}</p>`
          : "";
    return `
    <article class="card memo-card" tabindex="0" data-detail-db="memos" data-detail-id="${esc(m.id)}">
      ${indexTabsHtml}
      <h3>${lockedTitleHtml(m.title, m.locked)}</h3>
      ${date ? `<p class="reading">最終更新：${esc(date)}</p>` : ""}
      ${bodyHtml}
      ${parts.iconsHtml}
      ${detailHtml}
    </article>`;
  }
  return `
    <article class="card${opts.withMeta ? " memo-card" : ""}" tabindex="0" ${opts.popup ? `data-person-popup-db="memos" data-person-popup-id="${esc(m.id)}"` : `data-detail-db="memos" data-detail-id="${esc(m.id)}"`}>
      <h3>${lockedTitleHtml(m.title, m.locked)}</h3>
      ${date ? `<p class="reading">${opts.withMeta ? "最終更新：" : ""}${esc(date)}</p>` : ""}
      ${opts.withMeta ? memoCardMetaHtml(m) : ""}
      <div class="badge-row">${badgesHtml}
      </div>
    </article>`;
}

function memoImageCardHtml(m, showCount = false, opts = {}) {
  const d = m.display ?? {};
  const thumb = memoThumbSrc(m, { preferCover: Boolean(opts.preferCover) });
  const cover = thumb.src;
  const date = asString(d.date) || jstDate(m.lastEdited);
  const genres = asArray(d.genre);
  const types = asArray(d.type);
  const imageCount = Number(d.imageCount) || 0;
  return `
    <article class="update-pc-card${m.cushion && !m.locked ? " cushion-card" : ""}" tabindex="0" ${opts.popup ? `data-person-popup-db="memos" data-person-popup-id="${esc(m.id)}"` : `data-detail-db="memos" data-detail-id="${esc(m.id)}"`}>
      <div class="update-pc-cover">
        <div class="update-pc-cover--none"><span>NO COVER</span></div>
        ${cover ? `<img class="update-pc-cover-img${thumb.blur ? " cushion-img" : ""}" src="${esc(cover)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
        ${opts.kindLabel || !(memoIsImage(m) || memoIsVideo(m)) ? `<span class="memo-cover-label">${memoTypeLabels(m)}</span>` : ""}
        ${showCount && !m.locked && imageCount > 1 ? `<span class="memo-count-badge">#${imageCount}</span>` : ""}
        <span class="update-pc-name">${lockedTitleHtml(m.title, m.locked)}</span>
        <div class="update-pc-hover">
          ${date ? `<p class="update-pc-reading">${esc(date)}</p>` : ""}
          ${genres.length || types.length ? `<div class="badge-row">${colorBadges(genres, d.genreColors)}${colorBadges(types, d.typeColors)}</div>` : ""}
        </div>
      </div>
    </article>`;
}


// ILLUST一覧モザイクA案（2026-12-29 まる選択）: 6列に大小タイルを詰め、
// 絵は cover で見切れ、下バーなし。ホバー／フォーカスで題名・日付・
// #枚数・タグが吹き出しカードに出る。警告（ワンクッション）・鍵付きは
// サイズ固定（2×2）で警告画像表示、吹き出しは他と同じく題名とタグ。
const ILLUST_TILE_PATTERN = [[2,3],[2,2],[1,1],[1,1],[2,2],[1,2],[1,1],[2,1],
  [1,1],[2,3],[1,1],[1,2],[2,2],[1,1],[1,1],[2,1]];
function illustMosaicCardHtml(m, index) {
  const d = m.display ?? {};
  const thumb = memoThumbSrc(m);
  const cover = thumb.src;
  // d.date は時刻付きISOの場合があるので年月日だけ出す（2026-12-29 まる報告）。
  const date = (asString(d.date) || jstDate(m.lastEdited)).slice(0, 10);
  const genres = asArray(d.genre);
  const types = asArray(d.type);
  const imageCount = Number(d.imageCount) || 0;
  const fixed = Boolean(m.cushion || m.locked);
  const [cs, rs] = fixed ? [2, 2]
    : ILLUST_TILE_PATTERN[index % ILLUST_TILE_PATTERN.length];
  return `
    <article class="illust-tile${fixed ? " illust-tile--fixed" : ""}" tabindex="0"
      style="grid-column:span ${cs};grid-row:span ${rs}"
      data-detail-db="memos" data-detail-id="${esc(m.id)}"
      aria-label="${esc(latexPlainText(m.title))}">
      <div class="illust-tile-cover">
        <div class="update-pc-cover--none"><span>NO COVER</span></div>
        ${cover ? `<img class="illust-tile-img${thumb.blur ? " cushion-img" : ""}" src="${esc(cover)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
        ${imageCount > 1 ? `<span class="memo-count-badge">#${imageCount}</span>` : ""}
      </div>
      <div class="illust-bubble" aria-hidden="true">
        <div class="illust-bubble-title">${lockedTitleHtml(m.title, m.locked)}</div>
        ${date || imageCount > 1 ? `<div class="illust-bubble-meta">${date ? esc(date.replaceAll("-", "/")) : ""}${imageCount > 1 ? ` <span class="illust-bubble-count">#${imageCount}枚</span>` : ""}</div>` : ""}
        ${genres.length || types.length ? `<div class="badge-row illust-bubble-tags">${colorBadges(genres, d.genreColors)}${colorBadges(types, d.typeColors)}</div>` : ""}
      </div>
    </article>`;
}
function bindIllustBubble(list) {
  if (!list || list.dataset.illustBubbleBound) return;
  list.dataset.illustBubbleBound = "1";
  const place = (tile) => {
    const bubble = tile.querySelector(".illust-bubble");
    if (!bubble) return;
    const r = tile.getBoundingClientRect();
    tile.classList.toggle("bubble-below", r.top < 190);
    tile.classList.toggle("bubble-left", r.left + r.width / 2 < 150);
    tile.classList.toggle("bubble-right",
      r.left + r.width / 2 > window.innerWidth - 150);
  };
  list.addEventListener("mouseover", (e) => {
    const tile = e.target.closest?.(".illust-tile");
    if (tile) place(tile);
  });
  list.addEventListener("focusin", (e) => {
    const tile = e.target.closest?.(".illust-tile");
    if (tile) place(tile);
  });
  // 別の場所をタップ／クリックしたら吹き出しを消す（2026-12-29 まる希望）。
  if (!document.documentElement.dataset.illustBubbleOutsideBound) {
    document.documentElement.dataset.illustBubbleOutsideBound = "1";
    document.addEventListener("click", (e) => {
      if (e.target.closest?.(".illust-tile")) return;
      document.querySelectorAll(".illust-tile.show-bubble")
        .forEach((t) => t.classList.remove("show-bubble"));
      if (document.activeElement?.classList?.contains("illust-tile")) {
        document.activeElement.blur();
      }
    }, true);
  }
  // スマホ（ホバー無し）は1回タップで吹き出し、もう1回で詳細。
  list.addEventListener("click", (e) => {
    const tile = e.target.closest?.(".illust-tile");
    if (!tile || !window.matchMedia("(hover: none)").matches) return;
    if (!tile.classList.contains("show-bubble")) {
      e.preventDefault();
      e.stopPropagation();
      list.querySelectorAll(".illust-tile.show-bubble")
        .forEach((t) => t.classList.remove("show-bubble"));
      place(tile);
      tile.classList.add("show-bubble");
    }
  }, true);
}

function youtubeEmbedUrl(url) {
  return typeof mediaEmbedUrl === "function" ? mediaEmbedUrl(url) : "";
}

function isSpoilerTabLabel(tab) {
  const label = String(tab?.label ?? "").normalize("NFKC").toLowerCase();
  return label.includes("閲覧する") || label.includes("spoil")
    || label.includes("nsfw") || label.includes("ネタバレ");
}
function isSpoilerTabBlock(tabs) {
  return (tabs ?? []).some(isSpoilerTabLabel);
}
// TALKのNSFW／ネタバレは、Notion側でタブのワンクッションが付いている
// （左タブが「NSFW ▶」等の案内、右の「閲覧する」タブに本文）ため、
// サイト側の「表示する」ボタンは出さない（まる指定 2026-12-16）。
// 初期選択は左タブなので、「閲覧する」タブの中身はクリックまで隠れる。
// 本文がタブ以外にもある場合は、漏れ防止のため従来のワンクッションを残す。
function flowHasTabCushion(items) {
  const list = (items ?? []).filter((it) => it && it.type !== "divider" && it.type !== "spacer");
  if (!list.length) return false;
  return list.every((it) => it.type === "tabs" && (it.tabs ?? []).length >= 2
    && it.tabs.slice(1).some(isSpoilerTabLabel));
}
// Notionタブブロックを実タブとして出すときの id 採番（入れ子でも衝突しない）。
let flowTabSeq = 0;

function flowTextLength(items) {
  let n = 0;
  for (const it of items ?? []) {
    n += String(it.text ?? "").length + String(it.caption ?? "").length;
    n += flowTextLength(it.items);
    for (const t of it.tabs ?? []) n += flowTextLength(t.items);
    for (const c of it.columns ?? []) n += flowTextLength(c.items);
  }
  return n;
}

// SNS LIST（プロフィール）のURL直置きリンクは、A案ベタ塗りボタンで
// 出す（まる選択 2026-12-19）。原文・リンク先は変えず、ラベルは
// URL由来（@ユーザー名等）か機能表示（招待リンク）、行き先ドメインを
// 小さく添える。色は橙→紫→青→緑→桃→赤の順に循環する。
const SNS_LINK_BUTTON_COLORS = ["orange", "purple", "blue", "green", "pink", "red"];
function snsLinkButtonHtml(src, labelText, opts) {
  const href = String(src ?? "").trim();
  if (!/^https?:\/\//i.test(href)) return "";
  let url;
  try { url = new URL(href); } catch { return ""; }
  const host = url.hostname.replace(/^www\./i, "");
  const segments = url.pathname.split("/").filter(Boolean).map((seg) => {
    try { return decodeURIComponent(seg); } catch { return seg; }
  });
  const inviteSeg = segments.find((seg) => /^(invitations?|invite)$/i.test(seg));
  const given = String(labelText ?? "").trim();
  let label = given && given !== href ? given : "";
  let sub = host;
  if (inviteSeg) {
    if (!label) label = "招待リンク";
    sub = `${host}/${inviteSeg}/…`;
  } else if (!label) {
    label = segments.at(-1) || host;
    if (segments.length > 1) sub = `${host}/${segments[0]}/…`;
  }
  const idx = Number(opts?.snsLinkIndex ?? 0);
  if (opts) opts.snsLinkIndex = idx + 1;
  const color = SNS_LINK_BUTTON_COLORS[idx % SNS_LINK_BUTTON_COLORS.length];
  return `<p class="sns-link-row"><a class="sns-link-btn sns-link-btn--${color}" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${esc(href)}" aria-label="${esc(label)}（${esc(host)}）を別タブで開く"><span class="sns-link-label">${esc(label)}</span>${sub ? `<span class="sns-link-sub">${esc(sub)}</span>` : ""}<span class="sns-link-arrow" aria-hidden="true">↗︎</span></a></p>`;
}

// ---- 本文の吹き出し化（まる決定 2026-12-23） ----
// MEMO/SESSION/ILLUST本文で、コールアウトの1行目がPC名だけ
// （メンションでも普通の文字でも可）、2行目から台詞、の形だけを
// PCアイコン＋吹き出しにする。1行目が通常文のコールアウトや、
// 同名PCが複数いて普通文字では特定できない場合は、誤変換を避けて
// 通常コールアウトのまま出す。顔アイコンは任意で、コールアウトに
// 設定があれば優先し、未設定ならPCのアイコン・PCカラーを自動で出す。
// 同期データでは未設定は icon=null・iconSrcなし。Notion既定の💡が
// 来た場合も「設定済み」と誤判定しないよう未設定として扱う。
let speechPcIndexCache = null;
function speechPcIndex() {
  const pcs = Array.isArray(data.pc) ? data.pc : [];
  if (speechPcIndexCache?.src === pcs) return speechPcIndexCache;
  const byId = new Map();
  const byName = new Map();
  for (const pc of pcs) {
    if (!pc?.id) continue;
    byId.set(pc.id, pc);
    const name = latexPlainText(pc.title ?? pc.display?.title ?? "").trim().normalize("NFC");
    if (!name) continue;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(pc);
  }
  speechPcIndexCache = { src: pcs, byId, byName };
  return speechPcIndexCache;
}
// richセグメントを最初の改行で分け、台詞側の装飾・リンクを保つ。
function speechSplitRich(segments) {
  if (!Array.isArray(segments) || !segments.length) return null;
  const first = [];
  const rest = [];
  let inRest = false;
  for (const seg of segments) {
    const text = String(seg?.t ?? "");
    if (inRest) { rest.push(seg); continue; }
    const idx = text.indexOf("\n");
    if (idx < 0) { first.push(seg); continue; }
    if (idx > 0) first.push({ ...seg, t: text.slice(0, idx) });
    const tail = text.slice(idx + 1);
    if (tail) rest.push({ ...seg, t: tail });
    inRest = true;
  }
  return { first, rest };
}
function speechBubbleHtml(item, opts) {
  if (!opts?.speechBubble) return null;
  const text = String(item.text ?? "");
  const nl = text.indexOf("\n");
  const firstLine = (nl < 0 ? text : text.slice(0, nl)).trim().normalize("NFC");
  const restText = nl < 0 ? "" : text.slice(nl + 1);
  const inner = item.items ?? [];
  if (!firstLine || (!restText.trim() && !inner.length)) return null;
  const split = speechSplitRich(item.rich);
  const firstSegs = split?.first ?? [];
  const { byId, byName } = speechPcIndex();
  let pc = null;
  const mentionSeg = firstSegs.find((seg) => /^#pc\/[0-9a-f-]{36}$/i.test(String(seg?.href ?? "")));
  if (mentionSeg) {
    // メンションはPC idで確実に特定する。1行目にメンション以外の
    // 文字が混ざる場合は「PC名だけ」ではないので変換しない。
    const others = firstSegs.filter((seg) => seg !== mentionSeg)
      .map((seg) => String(seg?.t ?? "")).join("").trim();
    if (others) return null;
    pc = byId.get(mentionSeg.href.slice(4)) ?? null;
  } else {
    // 外部リンク等が付いた1行目は名前だけの行として扱わない。
    if (firstSegs.some((seg) => seg?.href)) return null;
    const candidates = byName.get(firstLine) ?? [];
    if (candidates.length !== 1) return null;
    pc = candidates[0];
  }
  if (!pc) return null;
  const d = pc.display ?? {};
  const name = latexPlainText(pc.title ?? d.title ?? firstLine).trim() || firstLine;
  const color = pcColor(pc);
  const plateColor = color || "#737373";
  const plateText = latexContrast("#222222", plateColor) >= latexContrast("#ffffff", plateColor)
    ? "#222222" : "#ffffff";
  const state = opts.speechState ?? (opts.speechState = { n: 0 });
  const tilt = [-2.5, 2.5, -2, 2][state.n++ % 4];
  const href = `#pc/${pc.id}`;
  let iconHtml;
  const setEmoji = item.icon && item.icon !== "💡" ? item.icon : "";
  if (item.iconSrc) {
    const contain = /callout-icons\/(custom|builtin)-/.test(String(item.iconSrc));
    iconHtml = `<img class="speech-icon-img${contain ? " speech-icon-img--contain" : ""}" src="${esc(item.iconSrc)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`;
  } else if (setEmoji) {
    iconHtml = `<span class="speech-icon-emoji" aria-hidden="true">${esc(setEmoji)}</span>`;
  } else if (asString(d.iconImage)) {
    iconHtml = `<img class="speech-icon-img" src="${esc(asString(d.iconImage))}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`;
  } else {
    iconHtml = `<span class="speech-icon-initial" aria-hidden="true">${esc([...name][0] ?? "?")}</span>`;
  }
  const restRich = split?.rest?.length ? split.rest : null;
  const body = `${restText.trim() ? `<p class="talk-text">${flowRichHtml(restRich, restText)}</p>` : ""}${talkFlowHtml(inner, opts)}`;
  return `<div class="speech-row" style="--speech-c:${esc(plateColor)};--speech-ct:${plateText};--speech-tilt:${tilt}deg"><a class="speech-icon" href="${esc(href)}" data-initial="${esc([...name][0] ?? "?")}" aria-label="${esc(name)}の詳細">${iconHtml}</a><div class="speech-bubble"><div class="speech-body">${body}</div></div><a class="speech-plate" href="${esc(href)}">${esc(name)}</a></div>`;
}

// MEMO詳細へのTALK埋め込み（2026-12-31 まる決定 B案）。
// Notion本文に置いたTALKメンション／リンク（同期側が #talk/<id> に
// 変換）が段落に単独で置かれている場合だけ、その位置にTALK全文を
// 埋め込む。文章の途中のメンションは文字のまま（段落を割らない）。
// 鍵付き・ワンクッションは talkItemHtml 側の従来ゲートで開封するまで
// 本文を出さず、ɢᴇɴʀᴇ=negative は visibleTalkItems で落ちるため
// 埋め込み自体が出ない（同期側でも href が付かない二重防御）。
function talkEmbedIdFromItem(item) {
  if (!["paragraph", "link_to_page", "child_page"].includes(item?.style ?? "paragraph"))
    return "";
  const segs = (item.rich ?? []).filter((seg) => String(seg?.t ?? "").trim());
  if (segs.length !== 1) return "";
  const m = String(segs[0]?.href ?? "").match(/^#talk\/([0-9a-f-]{36})$/i);
  if (!m) return "";
  return String(item.text ?? "").trim() === String(segs[0].t).trim() ? m[1] : "";
}
function talkEmbedHtml(id) {
  const t = visibleTalkItems(data.talk).find((x) => x.id === id);
  if (!t) return "";
  // 埋め込みラベル「TALK」と中身のジャンルチップ「Talk」がダブるので、
  // ジャンルが Talk（未設定含む）の時だけ中身のチップを出さない
  // （2026-12-31 まる指摘）。Daily／NSFW／Spoil はそのまま出す。
  return `<div class="talk-embed"><span class="talk-embed-label">TALK</span>${talkItemHtml(t, { embed: true })}</div>`;
}

function talkFlowHtml(items, opts = {}) {
  let numbered = 0;
  if (opts.rel) {
    const merged = [];
    const list = items ?? [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i], b = list[i + 1], c = list[i + 2];
      if (a?.type === "image" && b?.type === "text" && b.style === "quote") {
        // 説明文が引用の子ブロックに入っている形も関係欄として拾う。
        const inner = (b.items ?? []).filter((it) => it.type !== "spacer" && it.type !== "divider");
        const innerDescs = inner.filter((it) => it.type === "text" && it.style === "paragraph");
        if (inner.length && inner.length !== innerDescs.length) {
          merged.push(a);
          continue;
        }
        const hasDesc = !innerDescs.length && c?.type === "text" && c.style === "paragraph";
        // 説明文の間の空白ブロックは空行として残す。
        const innerDescText = (b.items ?? []).reduce((acc, it) => {
          if (it.type === "spacer") return acc ? `${acc}\n` : acc;
          if (it.type === "text" && it.style === "paragraph")
            return acc ? `${acc}\n\n${it.text}` : it.text;
          return acc;
        }, "");
        merged.push({ type: "relentry", image: a, quote: b.text, quoteRich: b.rich, color: b.color,
          desc: innerDescs.length ? innerDescText : hasDesc ? c.text : "",
          descRich: innerDescs.length === 1 ? innerDescs[0].rich : hasDesc ? c.rich : null });
        i += hasDesc ? 2 : 1;
      } else merged.push(a);
    }
    items = merged;
  }
  const grouped = [];
  for (const item of items ?? []) {
    // Notion表示（メモ・イラスト詳細など）では、連続画像を2列に
    // まとめず、Notionの列構成のまま1列で出す（カラム形式は
    // columns ブロックとして別に来るので、その形は保たれる）。
    if (opts.notionImages) { grouped.push(item); continue; }
    const last = grouped.at(-1);
    if (item.type === "image" && last?.type === "images") last.items.push(item);
    else grouped.push(item.type === "image" ? { type: "images", items: [item] } : item);
  }
  // 関係欄（opts.rel）のアイコン画像は拡大表示しない（過去仕様。
  // カラム・コールアウト等の形で来ても zoomable を付けない）。
  const figure = (item, cell = false) => {
    // Notionで画像に付けられたリンクがある場合は、拡大ではなく
    // リンク先へ飛ぶ（Notionと同じ挙動）。許可形だけを通す。
    const href = flowSegmentHref({ href: item.href });
    const img = `<img class="talk-img${opts.rel || href ? "" : " zoomable"}"${opts.rel ? ` data-no-zoom="1"` : href ? "" : ` title="クリックで拡大"`} src="${esc(item.src)}" alt="" loading="lazy" decoding="async" onerror="this.closest('.talk-figure').remove()">`;
    const linked = href
      ? `<a class="flow-image-link" href="${esc(href)}"${href.startsWith("#") ? (opts.rel ? relIconPopupAttrs(href) : "") : ` target="_blank" rel="noopener noreferrer"`}>${img}</a>`
      : img;
    return `<figure class="talk-figure${cell ? " flow-image-cell" : ""}${opts.notionImages ? " flow-figure--notion" : ""}">${linked}${item.caption ? `<figcaption class="talk-caption">${flowRichHtml(item.captionRich, item.caption)}</figcaption>` : ""}</figure>`;
  };
  return grouped.map((item) => {
    if (item.type !== "text" || item.style !== "numbered_list_item") numbered = 0;
    switch (item.type) {
      case "divider":
        return `<hr class="talk-divider">`;
      case "spacer":
        return `<div class="flow-spacer" aria-hidden="true"></div>`;
      case "images":
        if (item.items.length === 1) return figure(item.items[0]);
        return `<div class="flow-images" data-count="${item.items.length}">${item.items.map((im) => figure(im, true)).join("")}</div>`;
      case "image":
        return figure(item);
      case "relentry":
        return relEntryHtml(item.image, item.quote, item.desc, item);
      case "callout": {
        const inner = item.items ?? [];
        if (opts.pcSplit && !item.text && inner.length === 3 && inner[0].type === "image"
          && inner[1].type === "text" && inner[2].type === "text"
          && /関係|PL[：:]/.test(inner[1].text ?? "")) {
          return relEntryHtml(inner[0], inner[1].text, inner[2].text, { quoteRich: inner[1].rich, color: inner[1].color, descRich: inner[2].rich });
        }
        const speech = speechBubbleHtml(item, opts);
        if (speech) return speech;
        // 塗りつぶし時だけ、Notion内蔵アイコン（単色グリフ）を
        // マスク＋currentColorで文字色に上書きする（2026-12-25 まる希望）。
        // 左バー・枠線のみ等、文字色が通常のままの時はNotionの
        // アイコン色のまま。カスタム絵文字・画像は色を変えられない。
        const displayClass = calloutDisplayClass(item);
        const iconHtml = item.iconSrc
          ? (displayClass.includes("--fill")
            && /callout-icons\/builtin-/.test(String(item.iconSrc))
            ? `<span class="talk-callout-icon-mask" style="--ci:url('${esc(item.iconSrc)}')" aria-hidden="true"></span>`
            : `<img class="talk-callout-icon-img" src="${esc(item.iconSrc)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`)
          : item.icon ? `<span class="talk-callout-icon">${esc(item.icon)}</span>` : "";
        return `<div class="talk-callout${notionBlockColorClass(item.color)}${displayClass}">${iconHtml}<div class="talk-callout-body">${item.text ? `<p class="talk-text">${flowRichHtml(item.rich, item.text)}</p>` : ""}${talkFlowHtml(item.items, opts)}</div></div>`;
      }
      case "toggle": {
        // トグル見出し（heading_1〜4 + is_toggleable）は見出しの大きさで出す。
        const hm = /^heading_([1-4])$/.exec(item.style ?? "");
        const hcls = hm ? ` class="talk-heading talk-heading--h${hm[1]}"` : "";
        return `<details class="talk-toggle${notionBlockColorClass(item.color)}"><summary${hcls}>${item.text ? flowRichHtml(item.rich, item.text) : "▶︎"}</summary><div class="talk-toggle-body">${talkFlowHtml(item.items, opts)}</div></details>`;
      }
      case "tabs": {
        const tabs = item.tabs ?? [];
        if (!tabs.length) return "";
        if (opts.pcSplit && !isSpoilerTabBlock(tabs)) {
          const panelHtml = (t, i) => {
            const label = String(t.label ?? "").trim();
            const norm = label.normalize("NFKC");
            // 同卓者は基本折りたたんだ状態（まる指定 2026-12-16）。
            const closed = norm === "同卓者";
            const wide = t.wide || norm === "説明" || norm === "曲" || flowTextLength(t.items) > 360;
            // パロ欄は案C（左バー＋チップグリッド）で整理する。
            const parodyBody = ["パロ", "パロディ"].includes(label.normalize("NFKC"))
              && typeof parodyFlowHtml === "function" ? parodyFlowHtml(t.items) : null;
            return `
      <details class="pc-split-panel${wide ? " pc-split-panel--wide" : ""}"${closed ? "" : " open"}>
        <summary class="pc-split-title">${esc(t.icon ? `${t.icon} ` : "")}${t.labelRich ? flowRichHtml(t.labelRich, label) : richTextHtml(label || `その${i + 1}`)}</summary>
        <div class="pc-split-body">${parodyBody ?? talkFlowHtml(t.items, { ...opts, rel: opts.rel || ["関係", "よそ", "うち"].includes(label.normalize("NFKC")) })}</div>
      </details>`;
          };
          // 同卓者は基本よそ欄の下に縦に繋げる（無ければうち欄）。
          // よそ・うち両方無ければ1列（全幅）にする（まる指定）。
          const splitTabs = pcSplitTabsWithMemo(tabs).map((t) => ({ ...t }));
          const coIdx = splitTabs.findIndex((t) =>
            String(t.label ?? "").trim().normalize("NFKC") === "同卓者");
          if (coIdx >= 0) {
            const [co] = splitTabs.splice(coIdx, 1);
            const host = splitTabs.find((t) =>
              String(t.label ?? "").trim().normalize("NFKC") === "よそ")
              ?? splitTabs.find((t) =>
                String(t.label ?? "").trim().normalize("NFKC") === "うち");
            if (host && !host.below) host.below = co;
            else if (host) splitTabs.splice(splitTabs.indexOf(host) + 1, 0, co);
            else { co.wide = true; splitTabs.push(co); }
          }
          return `<div class="pc-split">
      ${splitTabs.map((t, i) => t.below
            ? `<div class="pc-split-stack">${panelHtml(t, i)}${panelHtml(t.below, i)}</div>`
            : panelHtml(t, i)).join("")}
    </div>`;
        }
        // 実タブとして出す。初期選択は常に一番左のタブ。
        // TALKのNSFW／ネタバレは左タブが案内、右の「閲覧する」タブに
        // 本文がある形で、サイト側ワンクッションは付けないため、
        // 左タブの中身だけが最初に見え、本文はタブを押すまで隠れる。
        const activeIdx = 0;
        const gid = ++flowTabSeq;
        return `<div class="talk-tabs-wrap${opts.notionTabA ? " notion-tabs-a" : ""}">
      <div class="talk-tabs" role="tablist" aria-label="内容の切り替え">
        ${tabs.map((t, i) => `<button type="button" class="talk-tab-btn${i === activeIdx ? " active" : ""}${isSpoilerTabLabel(t) ? " talk-tab-btn--spoiler" : ""}" id="flow-tab-${gid}-${i}" data-sec="${i}" role="tab" aria-selected="${i === activeIdx}" aria-controls="flow-panel-${gid}-${i}" tabindex="${i === activeIdx ? 0 : -1}">${opts.notionTabA ? `<span class="notion-tab-label">${esc(t.icon ? `${t.icon} ` : "")}${t.labelRich ? flowRichHtml(t.labelRich, t.label, { noLink: true }) : richTextHtml(t.label || `その${i + 1}`)}</span>` : `${esc(t.icon ? `${t.icon} ` : "")}${t.labelRich ? flowRichHtml(t.labelRich, t.label, { noLink: true }) : richTextHtml(t.label || `その${i + 1}`)}`}</button>`).join("")}
      </div>
      ${tabs.map((t, i) => `
      <div class="talk-sec${i === activeIdx ? " active" : ""}" id="flow-panel-${gid}-${i}" data-sec="${i}" role="tabpanel" aria-labelledby="flow-tab-${gid}-${i}"${i === activeIdx ? "" : " hidden"}>
        ${talkFlowHtml(t.items, opts)}
      </div>`).join("")}
    </div>`;
      }
      case "columns": {
        // 関係欄で「左カラムにアイコン画像1枚・右カラムに引用＋説明」
        // の形は、カラム比率（約19%）のまま出すとアイコンが大きく
        // なるため、基本形（88px アイコン＋名前/呼び方/説明）へ寄せる。
        if (opts.rel && (item.columns ?? []).length === 2) {
          const [iconCol, textCol] = item.columns;
          const iconItems = (iconCol.items ?? []).filter((it) => it.type !== "spacer");
          const textItems = (textCol.items ?? []).filter((it) => it.type !== "spacer" && it.type !== "divider");
          const quote = textItems.find((it) => it.type === "text" && it.style === "quote");
          // 引用より前の段落（名前の見出し等）がある形は関係欄の
          // 基本形ではないので、説明文は引用の後ろの段落だけを見る。
          const outerDescs = quote
            ? textItems.slice(textItems.indexOf(quote) + 1)
              .filter((it) => it.type === "text" && it.style === "paragraph")
            : [];
          // 説明文が引用の子ブロックに入っている形も関係欄として拾う。
          const inner = (quote?.items ?? []).filter((it) => it.type !== "spacer" && it.type !== "divider");
          const innerDescs = inner.filter((it) => it.type === "text" && it.style === "paragraph");
          const descs = innerDescs.length && inner.length === innerDescs.length
            ? [...outerDescs, ...innerDescs] : outerDescs;
          if (iconItems.length === 1 && iconItems[0].type === "image" && quote
            && (!inner.length || inner.length === innerDescs.length)
            && textItems.length === outerDescs.length + 1) {
            // 説明文の間の空白ブロックは空行として残す。
            const descText = [...(textCol.items ?? []).slice(
              (textCol.items ?? []).findIndex((it) => it === quote) + 1),
              ...(quote.items ?? [])].reduce((acc, it) => {
              if (it.type === "spacer") return acc ? `${acc}\n` : acc;
              if (it.type === "text" && it.style === "paragraph")
                return acc ? `${acc}\n\n${it.text}` : it.text;
              return acc;
            }, "");
            return relEntryHtml(iconItems[0], quote.text,
              descText || descs.map((d) => d.text).join("\n\n"),
              { quoteRich: quote.rich, color: quote.color, descRich: descs.length === 1 ? descs[0].rich : null });
          }
        }
        // Notion のカラム配置をそのまま出す（小さいアイコン左・文章右など）。
        // width_ratio があればその比率、無ければ等分。画像はカラム幅までで、
        // 自然サイズより大きくはしない（CSS側）。
        const cols = item.columns ?? [];
        if (!cols.length) return "";
        const ratios = cols.map((c) => {
          const r = Number(c.widthRatio);
          return r > 0 && r < 1 ? r : 1 / cols.length;
        });
        const style = `grid-template-columns:${ratios.map((r) => `minmax(0,${r}fr)`).join(" ")}`;
        return `<div class="flow-columns" style="${style}">${cols.map((c) =>
          `<div class="flow-column">${talkFlowHtml(c.items, opts)}</div>`).join("")}</div>`;
      }
      case "childdb":
        return childDbHtml(item.rows, item.label);
      case "code":
        return `<pre class="flow-code"><code>${esc(item.text)}</code></pre>`;
      case "table":
        return `<div class="flow-table-wrap"><table class="flow-table">${(item.rows ?? []).map((row, ri) =>
          `<tr>${(row ?? []).map((cell, ci) => `<td>${flowRichHtml(item.richRows?.[ri]?.[ci], cell)}</td>`).join("")}</tr>`).join("")}</table></div>`;
      case "video": {
        // Notionへアップロードした動画（サイト内ファイル／暗号文内のdata URI）
        if (/^(images\/|data:video\/)/.test(String(item.src ?? ""))) {
          return `<figure class="talk-figure${opts.notionImages ? " flow-figure--notion" : ""}"><video class="flow-video-file" controls preload="metadata" playsinline src="${esc(item.src)}"></video>${item.caption ? `<figcaption class="talk-caption">${flowRichHtml(item.captionRich, item.caption)}</figcaption>` : ""}</figure>`;
        }
        const embed = youtubeEmbedUrl(item.src);
        if (embed) {
          const tweet = embed.includes("platform.twitter.com");
          return `<figure class="talk-figure${opts.notionImages ? " flow-figure--notion" : ""}"><div class="${tweet ? "flow-tweet" : "flow-video"}"><iframe src="${esc(embed)}" title="${tweet ? "post" : "video"}" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>${item.caption ? `<figcaption class="talk-caption">${flowRichHtml(item.captionRich, item.caption)}</figcaption>` : ""}</figure>`;
        }
        return `<p class="talk-text"><a class="flow-link" href="${esc(item.src)}" target="_blank" rel="noopener noreferrer">${richTextHtml(item.caption || item.src)}</a></p>`;
      }
      case "embed": {
        // Notion公式埋め込みURL（/ebd/）だけiframe化する。通常URLは
        // Notion側のframe-ancestorsで拒否されるため対象外。
        const src = String(item.src ?? "");
        if (!/^https:\/\/[a-z0-9-]+\.notion\.site\/ebd\/[0-9a-f]{32}$/.test(src)) return "";
        const href = String(item.href ?? "");
        // Notion埋め込みは重く、スマホSafariではタブを開いた瞬間に
        // ページごと落ちる（2026-12-28まる報告）。srcは最初付けず、
        // タブが開かれた時にPC幅だけ読み込む。スマホは別タブリンクで開く。
        return `<div class="flow-notion-embed"><iframe data-src="${esc(src)}" title="${esc(item.text || "embed")}" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>${/^https:\/\//.test(href) ? `<p class="flow-notion-embed-fallback"><a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(item.text || href)}を別タブで開く</a></p>` : ""}</div>`;
      }
      case "bookmark": {
        // Notionのブックマーク／リンクプレビュー。タイトル・説明・
        // URL・サムネイルのカードで出し、キャプションは下に置く。
        const src = String(item.src ?? "");
        if (!/^https?:\/\//.test(src)) return "";
        const icon = /^https?:\/\//.test(String(item.icon ?? ""))
          ? `<img class="flow-bookmark-icon" src="${esc(item.icon)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
        // サムネイルは同期済みローカル画像（images/…）か外部URLだけ出す。
        // 同期途中のプレースホルダ等が混ざっても壊れた画像枠を出さない
        // （SNS LIST の mixi2 カードで発生、まる指摘 2026-12-22）。
        const image = /^(images\/|https?:\/\/|data:image\/)/.test(String(item.image ?? ""))
          ? `<span class="flow-bookmark-thumb"><img src="${esc(item.image)}" alt="" loading="lazy" onerror="this.closest('.flow-bookmark-thumb')?.remove()"></span>` : "";
        const card = `<a class="flow-bookmark" href="${esc(src)}" target="_blank" rel="noopener noreferrer"><span class="flow-bookmark-body"><span class="flow-bookmark-title">${esc(item.title || src)}</span>${item.description ? `<span class="flow-bookmark-desc">${esc(item.description)}</span>` : ""}<span class="flow-bookmark-url">${icon}<span>${esc(src)}</span></span></span>${image}</a>`;
        return item.text
          ? `<figure class="flow-bookmark-figure">${card}<figcaption class="talk-caption flow-bookmark-caption">${flowRichHtml(item.rich, item.text, { noLink: true })}</figcaption></figure>`
          : card;
      }
      case "link": {
        // embed/bookmark由来の動画・ポスト埋め込みは、対応サービスだけ
        // iframe化する（同期済みJSONではlinkとして保存されている分も拾う）。
        const embed = youtubeEmbedUrl(item.src);
        if (embed) {
          const tweet = embed.includes("platform.twitter.com");
          return `<figure class="talk-figure${opts.notionImages ? " flow-figure--notion" : ""}"><div class="${tweet ? "flow-tweet" : "flow-video"}"><iframe src="${esc(embed)}" title="${tweet ? "post" : "video"}" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>${item.text ? `<figcaption class="talk-caption">${flowRichHtml(item.rich, item.text)}</figcaption>` : ""}</figure>`;
        }
        if (opts.snsLinks) {
          const btn = snsLinkButtonHtml(item.src, item.text, opts);
          if (btn) return btn;
        }
        return `<p class="talk-text"><a class="flow-link" href="${esc(item.src)}" target="_blank" rel="noopener noreferrer">${item.text ? flowRichHtml(item.rich, item.text, { noLink: true }) : esc(item.src)}</a></p>`;
      }
      case "text": {
        // MEMO詳細（opts.talkEmbed）だけ、単独で置かれたTALK
        // メンション／リンクをその位置で全文埋め込みに置き換える。
        if (opts.talkEmbed) {
          const embedId = talkEmbedIdFromItem(item);
          if (embedId) return talkEmbedHtml(embedId);
        }
        // SNS LISTで段落全体がURL直置き（リンク付き文字含む）の場合も
        // 同じボタンにする。文章中のリンクは原文のまま触らない。
        if (opts.snsLinks && (!item.style || item.style === "paragraph")) {
          const text = String(item.text ?? "").trim();
          const segHref = Array.isArray(item.rich) && item.rich.length === 1
            ? flowSegmentHref(item.rich[0]) : "";
          const bare = /^https?:\/\/\S+$/.test(text) ? text : "";
          if (bare || (segHref && String(item.rich[0]?.t ?? "").trim() === segHref)) {
            const btn = snsLinkButtonHtml(bare || segHref, "", opts);
            if (btn) return btn;
          }
        }
        if (item.style === "to_do") return `<p class="talk-text talk-li${notionBlockColorClass(item.color)}"><span class="talk-li-mark">${item.checked ? "☑︎" : "☐"}</span>${flowRichHtml(item.rich, item.text)}</p>`;
        if (item.style === "equation") return `<p class="talk-text flow-equation">${richTextHtml(item.text, { equation: true })}</p>`;
        if (item.style === "child_page" || item.style === "child_database") return `<p class="flow-child">${richTextHtml(item.text)}</p>`;
        const hm = /^heading_([1-4])$/.exec(item.style ?? "");
        if (hm) return `<p class="talk-heading talk-heading--h${hm[1]}${notionBlockColorClass(item.color)}">${flowRichHtml(item.rich, item.text)}</p>`;
        if (item.style === "bulleted_list_item") return `<p class="talk-text talk-li${notionBlockColorClass(item.color)}"><span class="talk-li-mark">•</span>${flowRichHtml(item.rich, item.text)}</p>`;
        if (item.style === "numbered_list_item") { numbered += 1; return `<p class="talk-text talk-li${notionBlockColorClass(item.color)}"><span class="talk-li-mark">${numbered}.</span>${flowRichHtml(item.rich, item.text)}</p>`; }
        if (item.style === "quote") return `<blockquote class="talk-quote${notionBlockColorClass(item.color)}">${item.text ? `<p class="talk-quote-text">${flowRichHtml(item.rich, item.text)}</p>` : ""}${talkFlowHtml(item.items, opts)}</blockquote>`;
        return `<p class="talk-text${notionBlockColorClass(item.color)}">${flowRichHtml(item.rich, item.text)}</p>`;
      }
      default:
        return "";
    }
  }).join("");
}

function talkLegacyFlow(sections) {
  const flow = [];
  let tabGroup = null;
  const flushTabs = () => {
    if (tabGroup) { flow.push({ type: "tabs", tabs: tabGroup }); tabGroup = null; }
  };
  for (const s of sections ?? []) {
    const items = [
      ...(s.text ? [{ type: "text", style: "paragraph", text: s.text }] : []),
      ...(s.images ?? []).map((src) => ({ type: "image", src, caption: "" })),
    ];
    if (s.fromTab) {
      (tabGroup ??= []).push({ label: s.label || "", icon: s.icon ?? null, items });
    } else if (tabGroup?.length) {
      const last = tabGroup[tabGroup.length - 1];
      last.items.push({ type: "divider" });
      const text = s.text ?? "";
      const firstLine = text.split("\n")[0].trim();
      if (s.label && firstLine === s.label.trim()) {
        const rest = text.slice(text.indexOf("\n") + 1).trim();
        last.items.push({
          type: "toggle",
          text: s.label,
          items: [
            ...(rest ? [{ type: "text", style: "paragraph", text: rest }] : []),
            ...(s.images ?? []).map((src) => ({ type: "image", src, caption: "" })),
          ],
        });
      } else {
        last.items.push(...items);
      }
    } else {
      if (flow.length) flow.push({ type: "divider" });
      flow.push(...items);
    }
  }
  flushTabs();
  return flow;
}

// ɢᴇɴʀᴇ が "negative" のTALKは表示しない（2026-12-31 まる希望）。
// 同期側でも talk.json から除外するが、古いデータが残っていても
// 出ないよう表示側でも落とす（二重防御）。
function isNegativeTalkItem(t) {
  return String(asString(t?.display?.genre) ?? "").trim().toLowerCase() === "negative";
}
function visibleTalkItems(items) {
  return (items ?? []).filter((t) => !isNegativeTalkItem(t));
}

function talkItemHtml(t, opts = {}) {
  const d = t.display ?? {};
  const head = talkHeadHtml({
    genre: asString(d.genre), genreColor: d.genreColor, date: asString(d.date || ""),
    pcNames: d.pcNames, pcIds: d.pc, pcIcons: d.pcIcons, pcColors: d.pcColors, memory: d.memory,
    locked: t.locked,
    hideGenre: !!opts.embed && (!asString(d.genre).trim() || asString(d.genre).trim().toLowerCase() === "talk"),
  });
  let body = "";
  let flow = null;
  if (t.locked) {
    body = lockBoxHtml("talk", t.id, latexPlainText(t.title) || `${asString(d.genre)} ${asString(d.date)}`, d.hint, d.warningImage);
  } else if (Array.isArray(d.flow) && d.flow.length) {
    flow = d.flow;
    body = talkFlowHtml(flow, { notionImages: true, notionTabA: true });
  } else if (Array.isArray(d.sections) && d.sections.length) {
    flow = talkLegacyFlow(d.sections);
    body = talkFlowHtml(flow, { notionImages: true, notionTabA: true });
  } else {
    const text = asString(d.text);
    body = text ? `<p class="talk-text">${richTextHtml(text)}</p>` : "";
  }
  // Notion側タブでワンクッション済みなら「表示する」は出さない。
  if (t.cushion && !t.locked && body && !flowHasTabCushion(flow)) body = cushionGateHtml(body, d.warningImage);
  return `
    <article class="talk-item">
      ${head}
      ${body}
    </article>`;
}

// ---- TALKヘッダー入口（2026-12-27 まる決定 B1・尻尾右中央）----
// ヘッダーのプロフィールアイコン横の吹き出しを押すと、右側に
// TALKパネルを開く。本文は今まで通り全文表示（右ポップアップなし。
// 2026-12-27 まる希望）。ワンクッション・鍵付きは従来通り開封する。
let talkHeaderPanelEl = null;
function closeTalkHeaderPanel() {
  if (!talkHeaderPanelEl) return;
  talkHeaderPanelEl.classList.remove("is-open");
  document.body.classList.remove("talk-header-panel-open");
  document.getElementById("talk-header-trigger")
    ?.setAttribute("aria-expanded", "false");
}
function renderTalkHeaderPanel() {
  if (!talkHeaderPanelEl) return;
  const body = talkHeaderPanelEl.querySelector(".talk-header-panel-body");
  if (!body) return;
  if (data.failed.has("talk")) {
    body.innerHTML = loadErrorHtml();
    return;
  }
  // data.talk の初期値は [] なので、配列かどうかでは未読込を判定できない。
  // 読み込み完了は loadedKeys で見る（TOPから直接開くと空になる不具合の修正）。
  if (!loadedKeys.has("talk")) {
    body.innerHTML = `<p class="hint">読み込み中…</p>`;
    return;
  }
  // 同日はNotionの並び（作成日時順）。最終更新順だと後から編集した
  // 古い投稿が上に来てNotionと逆になる（2026-12-28 まる報告）。
  // created未収録の旧データでは最終更新へフォールバックする。
  const items = visibleTalkItems(data.talk).sort((a, b) =>
    String(b.display?.date || "").localeCompare(String(a.display?.date || "")) ||
    String(b.created || "").localeCompare(String(a.created || "")) ||
    String(b.lastEdited || "").localeCompare(String(a.lastEdited || "")));
  if (data.summary?.databases?.talk?.shared === false) {
    body.innerHTML = `<p class="hint">壁打ち（TALK）はまだ Notion から読み込めていません。Notion で壁打ちデータベースを ••• →「接続を追加」→ post-record-sync と共有してから、同期を実行すると表示されます。</p>`;
    return;
  }
  body.innerHTML = items.length
    ? `<div class="talk-header-panel-list">${items.map(talkItemHtml).join("")}</div>`
    : `<p>壁打ちはまだありません。</p>`;
}
function openTalkHeaderPanel() {
  if (!talkHeaderPanelEl) {
    talkHeaderPanelEl = document.createElement("aside");
    talkHeaderPanelEl.className = "talk-header-panel";
    talkHeaderPanelEl.setAttribute("aria-label", "TALK");
    talkHeaderPanelEl.innerHTML = `
      <div class="talk-header-panel-head">
        <span class="talk-header-panel-title">TALK</span>
        <button type="button" class="talk-sideview-close talk-header-panel-close" aria-label="閉じる">×</button>
      </div>
      <div class="talk-header-panel-body"></div>`;
    document.body.appendChild(talkHeaderPanelEl);
    talkHeaderPanelEl.querySelector(".talk-header-panel-close")
      .addEventListener("click", closeTalkHeaderPanel);
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      closeTalkHeaderPanel();
    });
  }
  document.getElementById("profile-dialog")?.close();
  renderTalkHeaderPanel();
  requestAnimationFrame(() => {
    talkHeaderPanelEl.classList.add("is-open");
    document.body.classList.add("talk-header-panel-open");
    document.getElementById("talk-header-trigger")
      ?.setAttribute("aria-expanded", "true");
    talkHeaderPanelEl.scrollTop = 0;
  });
  // TALKデータがまだなら読み込んでから一覧を描き直す。
  // data.talk の初期値は [] のため、未読込判定は loadedKeys で行う。
  if (!loadedKeys.has("talk")) {
    ensureData(["talk"]).then(() => {
      renderTalkHeaderPanel();
    });
  }
}
function bindTalkHeaderTrigger() {
  const btn = document.getElementById("talk-header-trigger");
  if (!btn || btn.dataset.bound) return;
  btn.dataset.bound = "1";
  btn.addEventListener("click", () => {
    if (talkHeaderPanelEl?.classList.contains("is-open")) {
      closeTalkHeaderPanel();
    } else {
      openTalkHeaderPanel();
    }
  });
}

function renderMemos(data) {
  const list = document.getElementById("memo-list");
  const count = document.getElementById("memo-count");
  bindCardTap(list);
  // 「もっと見る」は list の外（親要素）に付くため、MEMO/ILLUST等から
  // ボタンを使わない表示へ切り替えると前のボタンが残ってしまう。
  // 描画のたびに先に消し、必要な表示だけ moreButton で付け直す。
  list.parentElement?.querySelectorAll(".more-btn, .more-sentinel").forEach((el) => { el._moreObserver?.disconnect(); el.remove(); });
  const memos = data.memos ?? [];
  const isIllust = (m) => memoIsImage(m);
  const isMovie = (m) => memoIsVideo(m);
  const isAdventar = (m) => memoIsAdventar(m);
  const isNovel = (m) => memoIsNovel(m);

  const controls = document.getElementById("memo-controls");
  if (controls) controls.hidden = false;

  if (memoSubTab === "illust" || memoSubTab === "movie" || memoSubTab === "adventar") {
    list.className = memoSubTab === "illust" ? "illust-mosaic" : "update-pc-grid";
    if (memoSubTab === "illust") bindIllustBubble(list);
    if (data.failed.has("memos")) {
      if (count) count.textContent = "";
      list.innerHTML = loadErrorHtml();
      return;
    }
    const pool = memos.filter((m) => (memoSubTab === "illust" ? isIllust(m)
      : memoSubTab === "movie" ? isMovie(m) : isAdventar(m)));
    const items = sortMemoItems(applyMemoFilters(pool));
    if (count) count.textContent = `${items.length} 件 / 全 ${pool.length} 件`;
    const visible = items.slice(0, shown.memo);
    // ADVENTARは種別が混ざる横断タブなので、このタブの時だけ
    // 左上に ILLUST / MEMO / MOVIE の種別ラベルを出す（まる指定 2026-12-20）。
    list.innerHTML = (memoSubTab === "illust"
      ? visible.map((m, i) => illustMosaicCardHtml(m, i)).join("")
      : visible.map((m) => memoImageCardHtml(m, memoSubTab !== "movie",
        { kindLabel: memoSubTab === "adventar", preferCover: memoSubTab === "movie" })).join(""))
      || `<p>該当する投稿がありません。</p>`;
    moreButton(list, visible.length, items.length, () => { shown.memo += 60; renderMemos(data); });
    return;
  }

  list.className = "cards";
  if (data.failed.has("memos")) {
    if (count) count.textContent = "";
    list.innerHTML = loadErrorHtml();
    return;
  }
  // SS（「小説」チェック入り）はMEMOと同じテキストカード表示（まる希望 2026-12-29）。
  // MEMO側からは除いて、SSタブだけに出す。
  const pool = memoSubTab === "ss"
    ? memos.filter((m) => isNovel(m))
    : memos.filter((m) => !isIllust(m) && !isMovie(m) && !isNovel(m));
  const items = sortMemoItems(applyMemoFilters(pool));
  if (count) count.textContent = `${items.length} 件 / 全 ${pool.length} 件`;
  const visible = items.slice(0, shown.memo);
  list.innerHTML = visible.map((m) => memoTextCardHtml(m, { withMeta: true, hoverDetail: true })).join("") || `<p>感想・絵・動画がありません。</p>`;
  moreButton(list, visible.length, items.length, () => { shown.memo += 60; renderMemos(data); });
}

// TAGタブ内のサブタブ（タグ／用語）。大分類「用語」はタグ側に混ぜず、
// 用語側だけに出す（案B、2026-12-16）。
let tagSubTab = "tag";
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
    if (tagSubTab === "yougo" ? g !== "用語" : g === "用語") continue;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(t);
  }
  const sortedGroups = [...groups.entries()].sort(([a], [b]) => {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b, "ja");
  });
  renderTagSelect(list, sortedGroups, data.pc ?? [], tagSubTab,
    { people: data.people ?? [], records: data.records ?? [],
      memos: data.memos ?? [], talk: visibleTalkItems(data.talk) });
}

// ---- YOUタブ：遊んでくれた人 ----
const GOJUON_ROWS = ["ア行", "カ行", "サ行", "タ行", "ナ行", "ハ行", "マ行", "ヤ行", "ラ行", "ワ行"];

function peopleCounts(p) {
  const d = p.display ?? {};
  const props = p.properties ?? {};
  const together = Number(d.count ?? props["同卓回数"]) || 0;
  const played = Number(d.played ?? props["遊んだ回数"]) || 0;
  return { together, played, total: together + played };
}

function groupPeople(items) {
  // プロパティ「集合」の値ごとにグループ化する（値はそのまま見出しにする）。
  // 五十音の行はその順に、行以外の値は五十音順、空欄は「その他」として最後に。
  const groups = new Map();
  for (const p of items) {
    const g = (asString(p.display?.group) || asString(p.properties?.["集合"])).trim();
    const key = g || "その他";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const rowIndex = (label) => {
    const i = GOJUON_ROWS.indexOf(label.normalize("NFKC").replace(/[ぁ-ん]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60)));
    return i === -1 ? GOJUON_ROWS.length : i;
  };
  const ordered = [...groups.entries()]
    .map(([label, groupItems]) => ({ label, items: groupItems }))
    .sort((a, b) =>
      (a.label === "その他") - (b.label === "その他")
      || rowIndex(a.label) - rowIndex(b.label)
      || a.label.localeCompare(b.label, "ja"));
  for (const g of ordered) g.items.sort((a, b) => a.title.localeCompare(b.title, "ja"));
  return ordered;
}

function personRelations(p) {
  return asArray(p.display?.relation ?? p.properties?.["関係"])
    .map((v) => asString(v).trim()).filter(Boolean);
}
function personRelationColors(p) {
  const colors = p.display?.relationColors;
  return Array.isArray(colors) ? colors : [colors];
}

// YOUカードはD案（2026-12-19 まる選択）：アイコンを左に置き、右に
// 名前・合計・バーを集約して縦を短くする。同卓／遊んだの内訳数字は
// 常時表示せず、一覧ではホバーでも出さず、詳細画面（人物詳細・
// ポップアップ）の時だけホバーのツールチップで出す（まる指定）。
function youCardHtml(p, opts = {}) {
  const { together, played, total } = peopleCounts(p);
  const pctTogether = total > 0 ? (together / total) * 100 : 0;
  const pctPlayed = total > 0 ? (played / total) * 100 : 0;
  const relations = opts.hideRelation ? [] : personRelations(p);
  const countRow = `<div class="you-count-row">
        <p class="you-total">合計 <span class="you-total-num">${total}</span> 回</p>
        <div class="you-bar" role="img" aria-label="合計 ${total} 回（同卓 ${together} 回、遊んだ ${played} 回）">
          <span class="you-bar-seg you-bar-seg--together" style="width:${pctTogether.toFixed(1)}%"></span><span class="you-bar-seg you-bar-seg--played" style="width:${pctPlayed.toFixed(1)}%"></span>
        </div>
      </div>`;
  return `
    <article class="you-card"${opts.countsTooltip ? ` data-tooltip="同卓 ${together}・遊んだ ${played}"` : ""}${opts.linkDetail ? ` tabindex="0" data-detail-db="people" data-detail-id="${esc(p.id)}"` : ""}>
      ${opts.hideHead ? countRow : `<div class="you-card-main">
        ${personIconHtml(p, "card")}
        <div class="you-card-body">
          <div class="you-card-head">
            <h3 class="you-name">${richTextHtml(p.title)}</h3>
            ${relations.length ? `<span class="you-relations">${relations.map((r, i) => `<span class="you-relation ${notionColorClass(personRelationColors(p)[i])}">${richTextHtml(r)}</span>`).join("")}</span>` : ""}
          </div>
          ${countRow}
        </div>
      </div>`}
    </article>`;
}

// YOUタブ案B：左に集合タブ縦並び、右にカードグリッド。
// 初期選択は先頭の集合（「全員」198人を最初から並べると縦に長すぎるため）。
// 検索中は集合を問わず全員から探し、タブを押すと検索を解除してその集合に戻る。
// 並び順は名前順固定（ソート切り替えなし）。代わりにプロパティ「関係」の
// フィルターをMEMO・ILLUSTと同じチップ方式で付け、集合・検索とはAND、
// 関係同士はORで絞る。
const youState = { group: null, query: "", relations: new Set(), relationOpen: false };

function renderPeople(data) {
  const list = document.getElementById("people-list");
  if (data.failed.has("people")) {
    list.innerHTML = loadErrorHtml();
    return;
  }
  // よその子の一覧は出さない（人物詳細の「よその子」タブからだけ開く）。
  const groups = groupPeople(data.people);
  if (!groups.length) {
    list.innerHTML = `<p>一緒に遊んだ人がいません。</p>`;
    return;
  }
  if (youState.group !== "全員" && !groups.some((g) => g.label === youState.group)) {
    youState.group = groups[0].label;
  }
  const query = youState.query.trim().toLowerCase();
  const searching = query.length > 0;
  let items = searching
    ? data.people.filter((p) => searchTextIncludes(p.title, query))
    : youState.group === "全員"
      ? [...data.people]
      : [...(groups.find((g) => g.label === youState.group)?.items ?? [])];
  if (youState.relations.size) {
    items = items.filter((p) => personRelations(p).some((r) => youState.relations.has(r)));
  }
  items.sort((a, b) => a.title.localeCompare(b.title, "ja"));
  // 「関係」の候補は全員分から集め、人数の多い順（MEMOの候補と同じ並び）。
  const relationCounts = new Map();
  for (const p of data.people) {
    for (const r of new Set(personRelations(p))) {
      relationCounts.set(r, (relationCounts.get(r) ?? 0) + 1);
    }
  }
  const relationValues = [...relationCounts.keys()].sort((a, b) =>
    (relationCounts.get(b) - relationCounts.get(a)) || a.localeCompare(b, "ja"));
  const relationSel = youState.relations;
  const heading = searching ? "検索結果" : youState.group;
  const tabHtml = (label, count) => `
    <button type="button" class="you-group-tab${!searching && youState.group === label ? " active" : ""}"
      data-you-group="${esc(label)}" aria-pressed="${!searching && youState.group === label}">
      <span>${richTextHtml(label)}</span><span class="you-group-tab-count">${count}人</span>
    </button>`;
  list.innerHTML = `
    <div class="you-layout">
      <div class="you-group-tabs" role="group" aria-label="集合で切り替え">
        ${tabHtml("全員", data.people.length)}
        ${groups.map((g) => tabHtml(g.label, g.items.length)).join("")}
      </div>
      <div class="you-main">
        <div class="you-controls controls list-controls">
          <label class="search">
            <span class="sr-only">名前で検索</span>
            <input id="you-search" type="search" placeholder="名前で検索" autocomplete="off" value="${esc(youState.query)}" />
          </label>
          <button type="button" class="pc-filter-reset" id="you-filter-reset">リセット</button>
          <div class="pc-filter-tabs">
            <button type="button" class="pc-filter-tab${youState.relationOpen ? " active" : ""}${relationSel.size ? " has-selection" : ""}"
              data-you-relation-tab aria-expanded="${youState.relationOpen}" aria-controls="you-panel-relation"
              aria-label="${relationSel.size ? `関係（${relationSel.size}件選択中）` : "関係"}">
              <span class="pc-filter-tab-label">関係</span><span class="pc-filter-tab-badge"${relationSel.size ? "" : " hidden"}>${relationSel.size || ""}</span><span class="pc-filter-tab-caret" aria-hidden="true">▾</span>
            </button>
          </div>
        </div>
        ${relationSel.size ? `<div class="list-subrow you-subrow"><div id="you-active-filters" class="active-filters"></div></div>` : ""}
        <div class="pc-filter-bodies you-filter-bodies">
          <section class="pc-chip-panel" id="you-panel-relation"${youState.relationOpen ? "" : " hidden"}>
            <div class="pc-chips">
              ${relationValues.map((v) => `<button type="button" class="pc-chip${relationSel.has(v) ? " selected" : ""}" data-you-relation="${esc(v)}" aria-pressed="${relationSel.has(v)}">${richTextHtml(v)}</button>`).join("")}
              <button type="button" class="pc-chip pc-chip--allclear" data-you-relation-all aria-label="関係を全部選ぶ">全</button>
              <button type="button" class="pc-chip pc-chip--allclear" data-you-relation-clear aria-label="関係の選択を全部外す">解</button>
            </div>
          </section>
        </div>
        <h3 class="you-current-group">${richTextHtml(heading)} <span class="you-current-count">${items.length}人</span></h3>
        ${items.length
          ? `<div class="you-card-grid you-card-grid--tab">${items.map((p) => youCardHtml(p, { linkDetail: true })).join("")}</div>`
          : `<p class="you-empty">該当する人がいません。</p>`}
      </div>
    </div>`;
  list.querySelectorAll("[data-you-group]").forEach((btn) => {
    btn.addEventListener("click", () => {
      youState.group = btn.dataset.youGroup;
      youState.query = "";
      renderPeople(data);
    });
  });
  list.querySelector("[data-you-relation-tab]")?.addEventListener("click", () => {
    youState.relationOpen = !youState.relationOpen;
    renderPeople(data);
  });
  list.querySelectorAll("[data-you-relation]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const v = chip.dataset.youRelation;
      if (youState.relations.has(v)) youState.relations.delete(v);
      else youState.relations.add(v);
      renderPeople(data);
    });
  });
  list.querySelector("[data-you-relation-all]")?.addEventListener("click", () => {
    youState.relations = new Set(relationValues);
    renderPeople(data);
  });
  list.querySelector("[data-you-relation-clear]")?.addEventListener("click", () => {
    youState.relations = new Set();
    renderPeople(data);
  });
  list.querySelector("#you-filter-reset")?.addEventListener("click", () => {
    youState.query = "";
    youState.relations = new Set();
    renderPeople(data);
  });
  // 絞り込み中チップはSESSION／MEMO共通部品をそのまま使う。
  if (relationSel.size) {
    renderActiveFilters("you", [{ key: "relations", label: "関係" }], youState,
      () => renderPeople(data), "you-filters-changed");
  }
  const search = list.querySelector("#you-search");
  let searchTimer = null;
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      youState.query = search.value;
      renderPeople(data);
      // 再描画でフォーカスが外れるので、検索欄へ戻して続きを打てるようにする。
      const next = list.querySelector("#you-search");
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }, 120);
  });
  // 旧表示のよその子一覧が残っていたら消す。
  list.parentElement.querySelector(".others-wrap")?.remove();
  list.parentElement.querySelectorAll(".more-btn, .more-sentinel").forEach((el) => { el._moreObserver?.disconnect(); el.remove(); });
}

// ---- LINKタブ：他の人の個人サイトへのリンク ----
// 一緒に遊んだ人DBの「LINK」「バナー」「リンクタイトル」「リンク説明」の
// どれかに入力がある人だけ出す（まる希望 2026-12-20、Aカード）。
// バナーを押すとリンク先へ別タブで飛び、URL自体は表示しない。
// カードにLINKタグは付けない。名前を押すとYOU詳細へ行く
// （別途「YOUで見る」リンクは置かない、まる希望 2026-12-20 21:13）。
// バナー画像が無い／読めない場合の代用表示は「リンクタイトル」
// （未入力なら名前）を使う。
// 例外は maru/post（まる本人）だけ（21:24 まる希望）：LINKタブの
// トップに置き、バナー登録画像を並べ、LINKはURLとしてではなく
// そのままテキストで表示し、リンク説明もそのまま出す。
function linkUrlOf(p) {
  const raw = asString(p.display?.linkUrl ?? p.properties?.["LINK"]).trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function isMaruPost(p) {
  const name = asString(p.display?.title ?? p.title).normalize("NFKC").trim().toLowerCase()
    .replace(/\s+/g, "").replace(/[／|｜]/g, "/");
  return name === "maru/post" || name === "まる/ポスト";
}

function linkBannerLocalsOf(p) {
  const d = p.display ?? {};
  const locals = Array.isArray(d.linkBannerLocals) ? d.linkBannerLocals.filter(Boolean) : [];
  return locals.length ? locals : (d.linkBannerLocal ? [d.linkBannerLocal] : []);
}

// maru/post の例外表示。バナーはリンクにせず登録画像をそのまま並べ、
// LINKはリンク化せず原文テキストで出す（コピーしやすいよう等幅の箱）。
function ownLinkHtml(p) {
  const d = p.display ?? {};
  const desc = asString(d.linkDescription ?? p.properties?.["リンク説明"]).trim();
  const bannerTitle = asString(d.linkTitle ?? p.properties?.["リンクタイトル"]).trim() || p.title;
  const linkText = asString(d.linkText ?? p.properties?.["LINK"]).trim();
  const locals = linkBannerLocalsOf(p);
  const banners = locals.length
    ? locals.map((src) => `<img src="${esc(src)}" alt="${esc(bannerTitle)}" loading="lazy" decoding="async" onerror="this.remove()">`).join("")
    : `<div class="link-banner"><span class="link-banner-name">${richTextHtml(bannerTitle)}</span></div>`;
  const name = `<a class="link-name" href="#people/${esc(p.id)}">${richTextHtml(p.title)}</a>`;
  return `
    <article class="link-own">
      <h3 class="link-card-name">${name}</h3>
      <div class="link-own-banners">${banners}</div>
      ${linkText ? `<p class="link-own-text">${esc(linkText)}</p>` : ""}
      ${desc ? `<p class="link-desc">${richTextHtml(desc)}</p>` : ""}
    </article>`;
}

function linkCardHtml(p) {
  const d = p.display ?? {};
  const url = linkUrlOf(p);
  const desc = asString(d.linkDescription ?? p.properties?.["リンク説明"]).trim();
  const bannerTitle = asString(d.linkTitle ?? p.properties?.["リンクタイトル"]).trim() || p.title;
  const bannerLocal = asString(d.linkBannerLocal);
  // バナーファイルが欠けている・読めない場合もリンクタイトル表示に落とす
  // （同期側の「取得失敗時は代用表示」と揃え、壊れた画像アイコンを出さない）。
  // リンクタイトルは最初から隠して併記し、読み込み失敗時に画像と入れ替える。
  const bannerInner = bannerLocal
    ? `<img src="${esc(bannerLocal)}" alt="" loading="lazy" decoding="async" onerror="this.nextElementSibling.hidden=false;this.remove()"><span class="link-banner-name" hidden>${richTextHtml(bannerTitle)}</span>`
    : `<span class="link-banner-name">${richTextHtml(bannerTitle)}</span>`;
  const banner = url
    ? `<a class="link-banner" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(bannerTitle)}へ">${bannerInner}</a>`
    : `<div class="link-banner">${bannerInner}</div>`;
  // 名前クリックはYOU詳細へ（外部リンクはバナーだけ）。
  const name = `<a class="link-name" href="#people/${esc(p.id)}">${richTextHtml(p.title)}</a>`;
  return `
    <article class="link-card">
      ${banner}
      <h3 class="link-card-name">${name}</h3>
      ${desc ? `<p class="link-desc">${richTextHtml(desc)}</p>` : ""}
    </article>`;
}

function renderLinks(data) {
  const list = document.getElementById("link-list");
  if (!list) return;
  if (data.failed.has("people")) {
    list.innerHTML = loadErrorHtml();
    return;
  }
  const items = (data.people ?? []).filter((p) => {
    const d = p.display ?? {};
    return Boolean(linkUrlOf(p) || d.linkBannerLocal || d.linkBanner
      || asString(d.linkText).trim()
      || asString(d.linkTitle ?? p.properties?.["リンクタイトル"]).trim()
      || asString(d.linkDescription ?? p.properties?.["リンク説明"]).trim());
  }).sort((a, b) => a.title.localeCompare(b.title, "ja"));
  // maru/post は名前順に入れず、LINKタブのトップに例外表示で置く。
  const own = items.filter(isMaruPost);
  const others = items.filter((p) => !isMaruPost(p));
  list.innerHTML = items.length
    ? `${own.map(ownLinkHtml).join("")}${others.length
      ? `<div class="link-card-grid">${others.map(linkCardHtml).join("")}</div>` : ""}`
    : `<p class="you-empty">リンクはまだありません。</p>`;
}


// ---- PCボード（2026-12-31 まる決定 B案）----
// 配置・一言メモは data/boards.json（リポジトリ管理）。データが空の間は
// 「一覧／ボード」切替自体を出さず、PC一覧は今まで通り（B案）。
// 訪問者は閲覧のみ。更新履歴は boards.json の updates（差分生成、
// scripts/board-diff.mjs 参照）を UPDATEタブとボード左欄に出す。
const BOARD_KINDS = { add: "追加", move: "移動", memo: "メモ" };
const BOARD_TPL_COLORS = ["#00A5C3", "#D65468", "#FED435", "#1E8A6E", "#8356C7", "#FA973F", "#D94F8A"];
let boardsData = null; // {templates:[], updates:[]}
let boardsPromise = null;
let boardView = "list"; // "list" | "board"
let boardActiveTpl = 0;

function boardTemplates() {
  return (boardsData?.templates ?? []).filter((t) =>
    t && typeof t.name === "string" && Array.isArray(t.placed) && t.placed.length);
}
function boardHasData() { return boardTemplates().length > 0; }
function boardTplColor(tpl, i) {
  return /^#[0-9a-f]{6}$/i.test(tpl?.color ?? "") ? tpl.color
    : BOARD_TPL_COLORS[i % BOARD_TPL_COLORS.length];
}
function loadBoards() {
  if (!boardsPromise) {
    boardsPromise = (async () => {
      try {
        const r = await fetch("data/boards.json", { cache: "no-cache" });
        if (!r.ok) throw new Error(`boards: ${r.status}`);
        const v = await r.json();
        boardsData = {
          templates: Array.isArray(v?.templates) ? v.templates : [],
          updates: Array.isArray(v?.updates) ? v.updates : [],
        };
      } catch { boardsData = { templates: [], updates: [] }; }
      syncBoardToggle();
      if (boardView === "board") renderBoard();
      if (renderedTabs.has("update")) renderUpdates(data);
    })();
  }
  return boardsPromise;
}
function syncBoardToggle() {
  const host = document.getElementById("pc-board-toggle");
  if (!host) return;
  host.hidden = !boardHasData();
  if (!boardHasData() && boardView !== "list") setBoardView("list");
}
function setBoardView(view) {
  boardView = view === "board" && boardHasData() ? "board" : "list";
  const section = document.querySelector("#tab-pc .section");
  if (!section) return;
  for (const el of section.querySelectorAll(
    ":scope > .controls, :scope > #pc-chip-panels, :scope > #pc-count, :scope > #pc-list"))
    el.hidden = boardView === "board";
  const board = document.getElementById("pc-board");
  if (board) board.hidden = boardView !== "board";
  for (const b of document.querySelectorAll("#pc-board-toggle .sub-tab"))
    b.classList.toggle("active", b.dataset.pcView === boardView);
  if (boardView === "board") renderBoard();
}
function boardPcById(id) { return (data.pc ?? []).find((p) => p.id === id); }
function boardRecentHtml() {
  const ups = [...(boardsData?.updates ?? [])]
    .filter((u) => BOARD_KINDS[u?.kind] && u.date)
    .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 12);
  if (!ups.length) return "";
  const rows = ups.map((u) => {
    const names = (u.names ?? []).filter(Boolean);
    const what = `${BOARD_KINDS[u.kind]}${names.length > 1 ? ` ${names.length}人` : ""}` +
      (names.length ? `：${names.join("・")}` : "");
    return `<div class="board-recent-row"><p class="board-recent-name">${esc(u.board ?? "")}</p>` +
      `<p class="board-recent-what">${esc(what)}</p>` +
      `<p class="board-recent-date">${esc(String(u.date).replaceAll("-", "."))}</p></div>`;
  }).join("");
  return `<aside class="board-recent"><h3>ボードの最近の更新</h3>${rows}</aside>`;
}
function renderBoard() {
  const host = document.getElementById("pc-board");
  if (!host || !boardHasData()) return;
  const tpls = boardTemplates();
  boardActiveTpl = Math.min(boardActiveTpl, tpls.length - 1);
  const tpl = tpls[boardActiveTpl];
  const labels = tpl.labels ?? {};
  const tabs = tpls.map((t, i) =>
    `<button type="button" class="sub-tab${i === boardActiveTpl ? " active" : ""}" data-board-tpl="${i}">${esc(t.name)}</button>`).join("");
  const icons = tpl.placed.map((pl) => {
    const pc = boardPcById(pl.id);
    const name = pc?.title || pl.name || "";
    if (!name) return "";
    const icon = asString(pc?.display?.iconImage);
    const color = pc ? pcColor(pc) : "";
    const memo = String(pl.memo ?? "").trim();
    const x = Math.max(0, Math.min(100, Number(pl.x) || 0));
    const y = Math.max(0, Math.min(100, Number(pl.y) || 0));
    return `<button type="button" class="board-icon" style="left:${x}%;top:${y}%${color ? `;--pc-color:${esc(color)}` : ""}"` +
      ` data-board-pc="${esc(pl.id)}" data-board-name="${esc(name)}" data-board-memo="${esc(memo)}"` +
      ` aria-label="${esc(name)}の詳細プロフィールを開く">` +
      (icon ? `<img src="${esc(icon)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`
            : `<span class="board-icon-initial">${esc(name.slice(0, 1))}</span>`) +
      (memo ? `<span class="board-memo-bubble" aria-hidden="true">…</span>` : "") +
      `</button>`;
  }).join("");
  host.innerHTML = `<div class="board-layout">${boardRecentHtml()}<div class="board-main">
    <div class="sub-tabs board-tpl-tabs" role="tablist" aria-label="ボードの切り替え">${tabs}</div>
    <div class="board-frame">
      <span class="board-axis board-axis--top">${esc(labels.top ?? "")}</span>
      <span class="board-axis board-axis--bottom">${esc(labels.bottom ?? "")}</span>
      <span class="board-axis board-axis--left">${esc(labels.left ?? "")}</span>
      <span class="board-axis board-axis--right">${esc(labels.right ?? "")}</span>
      ${icons}
    </div>
    <div class="board-card" hidden></div>
  </div></div>`;
  for (const b of host.querySelectorAll("[data-board-tpl]"))
    b.addEventListener("click", () => { boardActiveTpl = Number(b.dataset.boardTpl); renderBoard(); });
  bindBoardIcons(host);
}
function bindBoardIcons(host) {
  const card = host.querySelector(".board-card");
  let tip = document.querySelector(".board-tooltip");
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "board-tooltip"; tip.hidden = true;
    tip.setAttribute("role", "tooltip");
    document.body.appendChild(tip);
  }
  const hideTip = () => { tip.hidden = true; };
  const moveTip = (e) => {
    // カーソルの右上に出し、端では反転。fixed配置なのでclient座標そのまま
    // （ズーム下でもカーソルと重ならないよう18px離す）。
    const pad = 18, w = tip.offsetWidth, h = tip.offsetHeight;
    let x = e.clientX + pad, y = e.clientY - h - pad;
    if (x + w > innerWidth - 8) x = e.clientX - w - pad;
    if (y < 8) y = e.clientY + pad;
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${Math.max(8, y)}px`;
  };
  for (const el of host.querySelectorAll(".board-icon")) {
    const name = el.dataset.boardName, memo = el.dataset.boardMemo;
    el.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "touch") return;
      tip.innerHTML = `<strong>${esc(name)}</strong>` +
        (memo ? `<span>${esc(memo)}</span>` : "");
      tip.hidden = false; moveTip(e);
    });
    el.addEventListener("pointermove", (e) => { if (!tip.hidden) moveTip(e); });
    el.addEventListener("pointerleave", hideTip);
    el.addEventListener("click", () => {
      hideTip();
      const id = el.dataset.boardPc;
      if (matchMedia("(hover: none)").matches && card) {
        // スマホは1タップでカード→「詳細へ」（誤タップ防止）。
        card.innerHTML = `<strong>${esc(name)}</strong>` +
          (memo ? `<span>${esc(memo)}</span>` : "") +
          `<a class="board-card-link" href="#pc/${esc(id)}">詳細へ →</a>`;
        card.hidden = false;
      } else {
        location.hash = `#pc/${id}`;
      }
    });
  }
}
// UPDATEタブ用：同じ日・同じボード・同じ種別はまとめて1行、名前・メモ本文なし。
function boardUpdateEntries() {
  const groups = new Map();
  for (const u of boardsData?.updates ?? []) {
    if (!BOARD_KINDS[u?.kind] || !u.date || !u.board) continue;
    const key = `${u.date}|${u.board}|${u.kind}`;
    if (!groups.has(key)) groups.set(key, { ...u, names: [] });
    groups.get(key).names.push(...(u.names ?? []));
  }
  const tpls = boardTemplates();
  return [...groups.values()].map((u) => {
    const i = tpls.findIndex((t) => t.name === u.board);
    return {
      db: "board", id: `board-${u.date}-${u.board}-${u.kind}`,
      title: u.board, locked: false, date: u.date,
      time: updateEntryTime(u.date, u.date), thumb: "", cushion: false,
      boardKind: u.kind, boardColor: boardTplColor(tpls[i], Math.max(0, i)),
      chips: `<span class="memo-label memo-label--board">BOARD</span>` +
        `<span class="memo-label board-kind-chip">${BOARD_KINDS[u.kind]}</span>`,
      sub: "", color: "",
    };
  });
}

// ---- UPDATEタブ ----

function memoTypeLabels(item) {
  const d = item.display ?? {};
  const labels = [];
  if (memoIsImage(item)) labels.push(`<span class="memo-label memo-label--illust">𝗜𝗟𝗟𝗨𝗦𝗧</span>`);
  if (memoIsVideo(item)) labels.push(`<span class="memo-label memo-label--movie">𝗠𝗢𝗩𝗜𝗘</span>`);
  if (labels.length === 0) labels.push(`<span class="memo-label memo-label--memo">𝗠𝗘𝗠𝗢</span>`);
  return labels.join("");
}

// UPDATE は A案（タイムライン型）：PC（最終更新日時）と
// MEMO・SS・ILLUST・MOVIE（最終更新）を日付順に混ぜ、左に日付レール、
// 右にサムネ＋種別チップ＋タイトルの横長カードを並べる。
// 鍵付きはタイトル左の鍵だけ（画像は出さない）、ワンクッションは
// サムネをぼかす（警告バッジは出さない）。60件ずつ「もっと見る」。

function updateEntryDate(raw) {
  // "2026-12-11" / "2026/12/11" / ISO日時 のどれでも JST の日付にする。
  const str = String(raw ?? "").trim();
  if (!str) return "";
  const m = str.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m && !str.includes("T")) {
    return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  }
  return jstDate(str);
}

function updateEntryTime(raw, date) {
  const t = Date.parse(String(raw ?? ""));
  if (!Number.isNaN(t) && String(raw).includes("T")) return t;
  const d = Date.parse(`${date}T00:00:00+09:00`);
  return Number.isNaN(d) ? 0 : d;
}

// UPDATEタブPCカードの「更新内容」チップ（2026-12-25 まる指定）。
// Notionプロパティ「更新内容」（マルチセレクト）の項目ごとに
// パレット色で色分けし、PCタグの横に並べる。空なら何も出さない。
// 未知の項目はスレートで出す（選択肢が増えても消えないように）。
const UPDATE_CONTENT_CHIP_CLASS = {
  "レイアウト": "layout",
  "PC情報": "info",
  "立ち絵": "art",
  "タグ": "tag",
  "イメソン": "song",
  "関係者": "rel",
};
function updateContentChips(values) {
  return asArray(values)
    .map((v) => String(v).trim())
    .filter(Boolean)
    .map((v) => `<span class="memo-label update-content-chip update-content-chip--${UPDATE_CONTENT_CHIP_CLASS[v] ?? "rel"}">${esc(v)}</span>`)
    .join("");
}

function updateEntries(data) {
  const entries = [];
  if (!data.failed.has("pc")) {
    for (const item of data.pc ?? []) {
      const raw = pcUpdateDate(item);
      const date = updateEntryDate(raw);
      if (!date) continue; // 最終更新日時が入っている PC だけ
      const d = item.display ?? {};
      entries.push({
        db: "pc", id: item.id, title: item.title, locked: item.locked,
        date, time: updateEntryTime(raw, date),
        thumb: item.locked ? "" : (asString(d.coverLocal) || asString(d.iconImage) || asString(d.heroImage)),
        cushion: false,
        // UPDATEカードのタグは区分だけ（PC / MEMO・ILLUST・MOVIE / TAG）。
        // システム名・ジャンル・大分類/小分類などのバッジは出さない
        // （2026-12-22 まる指定）。PCだけは Notion プロパティ「更新内容」
        // の色チップをPCタグの横に並べる（2026-12-25 まる指定。
        // カードはチップ行＋名前の2行以内に収める）。
        chips: `<span class="memo-label memo-label--pc">PC</span>${updateContentChips(d.updateContents)}`,
        sub: "",
        color: pcColor(item),
      });
    }
  }
  if (!data.failed.has("memos")) {
    for (const item of data.memos ?? []) {
      // 感想・絵・動画は Notion プロパティ「最終更新」で並べる。
      // ページの最終編集時刻（lastEdited）は使わない。
      const raw = asString(item.display?.date) || asString(item.properties?.["最終更新"]);
      const date = updateEntryDate(raw);
      if (!date) continue;
      const d = item.display ?? {};
      entries.push({
        db: "memos", id: item.id, title: item.title, locked: item.locked,
        date, time: updateEntryTime(raw, date),
        thumb: memoThumbSrc(item).src,
        cushion: memoThumbSrc(item).blur,
        // SS（「小説？」チェック入り）はUPDATEでもMEMOでなくSS表示
        // （2026-12-29 まる希望、色は赤系=パレットのコーラル）。
        chips: memoIsNovel(item)
          ? `<span class="memo-label memo-label--ss">SS</span>`
          : memoTypeLabels(item),
        sub: "",
        color: "",
      });
    }
  }
  if (!data.failed.has("tags")) {
    for (const item of data.tags ?? []) {
      // TAG はプロパティ「更新日時」を参照する（2026-12-19 まる指定）。
      // ページの最終編集日時（lastEdited）は使わない。空欄のTAGは
      // PC（最終更新日時）・MEMO（最終更新）と同じくUPDATEに出さない。
      const d = item.display ?? {};
      const raw = asString(d.updated) || asString(item.properties?.["更新日時"]);
      const date = updateEntryDate(raw);
      if (!date) continue;
      const yougo = asString(d.group) === "用語";
      entries.push({
        db: "tags", id: item.id, title: item.title, locked: false,
        date, time: updateEntryTime(raw, date),
        thumb: "", cushion: false, tagMark: yougo ? "yougo" : "#",
        // アイコンはそのページの色とアイコンを使う（同日まる指定）。
        tagIconLocal: asString(d.pageIconLocal),
        tagIconEmoji: asString(d.pageIconEmoji),
        tagIconColor: asString(d.pageIconColor) || asString(d.iconColor)
          || asString(Array.isArray(d.subColor) ? d.subColor[0] : d.subColor),
        tagSubColor: asString(Array.isArray(d.subColor) ? d.subColor[0] : d.subColor),
        chips: `<span class="memo-label memo-label--tag">TAG</span>`,
        sub: "",
        color: "",
      });
    }
  }
  entries.push(...boardUpdateEntries());
  return entries.sort((a, b) =>
    b.time - a.time || b.date.localeCompare(a.date)
    || String(a.title).localeCompare(String(b.title), "ja"));
}

function updateCardHtml(e) {
  const style = e.color ? ` style="--pc-color:${esc(e.color)}"` : "";
  // TAG は詳細ページが無いので、押すとタグのポップアップを開く。
  const attrs = e.db === "board"
    ? ` data-board-open="1" role="button" title="ボードを見る"`
    : e.db === "tags"
    ? ` data-tag-popup="${esc(e.title)}" data-tag-id="${esc(e.id)}" role="button" title="タグの説明を見る"`
    : ` data-detail-db="${esc(e.db)}" data-detail-id="${esc(e.id)}"`;
  const tagMarkCls = notionColorClass(e.tagMark === "yougo" ? e.tagSubColor : e.tagIconColor);
  const thumbInner = e.db === "board"
    ? `<span class="board-tpl-icon" style="background:${esc(e.boardColor)}" aria-hidden="true">✛</span>`
    : e.db === "tags"
    ? (e.tagIconLocal
      ? `<img class="update-tl-tag-icon" src="${esc(e.tagIconLocal)}" alt="" loading="lazy" decoding="async" onerror="this.outerHTML='<span class=\'update-tl-tag-mark${tagMarkCls ? ` ${tagMarkCls}` : ""}\' aria-hidden=\'true\'>#</span>'">`
      : e.tagIconEmoji
        ? `<span class="update-tl-tag-emoji" aria-hidden="true">${esc(e.tagIconEmoji)}</span>`
        : `<span class="update-tl-tag-mark${e.tagMark === "yougo" ? " update-tl-tag-mark--yougo" : ""}${tagMarkCls ? ` ${tagMarkCls}` : ""}" aria-hidden="true">${e.tagMark === "yougo" && typeof yougoIconHtml === "function" ? yougoIconHtml({ display: { subColor: e.tagSubColor } }) : "#"}</span>`)
    : `<div class="update-pc-cover--none"><span>NO IMAGE</span></div>
        ${e.thumb ? `<img class="update-tl-thumb-img${e.cushion ? " cushion-img" : ""}" src="${esc(e.thumb)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}`;
  return `
    <article class="update-tl-card" tabindex="0"${style}${attrs}>
      <div class="update-tl-thumb">
        ${thumbInner}
      </div>
      <div class="update-tl-main">
        <div class="badge-row update-tl-chips">${e.chips}</div>
        <h3 class="update-tl-title">${lockedTitleHtml(e.title, e.locked)}</h3>
        ${e.sub ? `<p class="update-tl-sub">${richTextHtml(e.sub)}</p>` : ""}
      </div>
    </article>`;
}

function renderUpdates(data) {
  const list = document.getElementById("update-timeline");
  if (!list) return;
  const entries = updateEntries(data);
  if (!entries.length) {
    list.innerHTML = (data.failed.has("pc") && data.failed.has("memos"))
      ? loadErrorHtml()
      : `<p class="hint">更新はありません。</p>`;
    moreButton(list, 0, 0, () => {});
    return;
  }
  const visible = entries.slice(0, shown.update);
  const groups = [];
  for (const e of visible) {
    const last = groups[groups.length - 1];
    if (last && last.date === e.date) last.items.push(e);
    else groups.push({ date: e.date, items: [e] });
  }
  list.innerHTML = groups.map((g) => `
    <div class="update-tl-group">
      <div class="update-tl-spine"><span class="update-tl-dot${g.items.some((e) => e.db === "pc") ? " update-tl-dot--pc" : ""}"></span></div>
      <div class="update-tl-date">${esc(g.date.replaceAll("-", "."))}</div>
      <div class="update-tl-cards">${g.items.map(updateCardHtml).join("")}</div>
    </div>`).join("");
  moreButton(list, visible.length, entries.length,
    () => { shown.update += 60; renderUpdates(data); });
}

// ---- TOPタブの4つのセクション ----

function renderBirthdays(data, today = jstTodayParts()) {
  const grid = document.getElementById("birthday-list");
  if (!grid) return;
  if (data.failed.has("pc")) {
    grid.innerHTML = `<p class="hint">データを読み込めませんでした。</p>`;
    return;
  }
  const items = birthdayItems(data.pc, today);
  grid.innerHTML = items.map((item) => {
    const style = item.color ? ` style="--pc-color:${esc(item.color)}"` : "";
    const icon = item.icon || "";
    return `<article class="birthday-row${item.isToday ? " birthday-row--today" : ""}" tabindex="0"${style} data-detail-db="pc" data-detail-id="${esc(item.id)}">
      ${icon ? `<img class="birthday-icon" src="${esc(icon)}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">` : `<span class="birthday-icon birthday-icon--none" aria-hidden="true"></span>`}
      <span class="birthday-name">${richTextHtml(item.title)}</span>
      ${item.isToday ? `<span class="sr-only">今日が誕生日</span>` : ""}
      <time class="birthday-date">${esc(item.label)}</time>
    </article>`;
  }).join("") || `<p class="hint">前後1週間の誕生日はありません。</p>`;
}

function renderAnniversaries(data, today = jstTodayParts()) {
  const grid = document.getElementById("anniversary-list");
  if (!grid) return;
  const lite = topRecordsLiteFor(today);
  if (!lite && data.failed.has("records")) {
    grid.innerHTML = `<p class="hint">データを読み込めませんでした。</p>`;
    return;
  }
  const items = lite ? lite.anniversaries : anniversaryItems(data.records, today);
  grid.innerHTML = items.map((item) => {
    // ホバーはシステム名と立場タグだけ（まる指定 2026-12-16）。
    // 日付はカード右上のチップに既にあるので重ねない。
    const firstColor = (colors) => (Array.isArray(colors) ? colors[0] : colors);
    const badges = [
      sessionTagHtml("system", item.system, firstColor(item.systemColors)),
      sessionTagHtml("role", item.role, firstColor(item.roleColors)),
    ].filter(Boolean).join("");
    return topImageCard({
      detailDb: "records", detailId: item.id,
      cover: item.firstImage,
      name: item.title,
      chip: String(item.date || "").replaceAll("-", "/"),
      hoverHtml: badges ? `<div class="badge-row session-tags">${badges}</div>` : "",
    });
  }).join("") || `<p class="hint">今日が記念日の卓はありません。</p>`;
  bindCardTap(grid);
}

const calState = { y: null, m: null };

// PLAY LOG の背景色分け：🎬情報あり＝赤、📷情報あり＝青、🎮情報あり＝黄、
// どれも無ければ従来色。複数ある場合は 🎬 > 📷 > 🎮 の優先順位。
function hasInfoValue(v) {
  if (Array.isArray(v)) return v.some(hasInfoValue);
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return true;
  return String(v ?? "").trim() !== "";
}
function playEntryKind(item) {
  const d = item?.display ?? {};
  const props = item?.properties ?? {};
  if (hasInfoValue(d.movie ?? props["🎬"])) return "movie";
  if (hasInfoValue(d.camera ?? props["📷"])) return "camera";
  if (hasInfoValue(d.game ?? props["🎮"])) return "game";
  return "";
}
function infoText(v) {
  if (v === true) return "あり";
  if (Array.isArray(v)) return v.map(infoText).filter(Boolean).join("・");
  return asString(v);
}

function renderGamesCalendar(data) {
  const cal = document.getElementById("calendar");
  const titleEl = document.getElementById("cal-title");
  if (!cal) return;
  const today = jstTodayParts();
  if (calState.y == null) { calState.y = today.y; calState.m = today.m; }
  if (data.failed.has("games")) {
    cal.innerHTML = loadErrorHtml();
    if (titleEl) titleEl.textContent = "";
    return;
  }
  const byDate = {};
  for (const g of data.games) {
    const d = g.display ?? {};
    const date = asString(d.date).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const label = g.title || asString(d.game);
    (byDate[date] ??= []).push({ id: g.id, label, kind: playEntryKind(g) });
  }
  const { weeks } = buildCalendar(calState.y, calState.m, byDate);
  if (titleEl) titleEl.textContent = `${calState.y}年${calState.m}月`;
  const dow = ["日", "月", "火", "水", "木", "金", "土"];
  cal.innerHTML = `
    <div class="cal-grid">
      ${dow.map((w) => `<div class="cal-head">${w}</div>`).join("")}
      ${weeks.flat().map((cell) => {
        if (!cell.day) return `<div class="cal-day cal-day--empty"></div>`;
        const isToday = calState.y === today.y && calState.m === today.m && cell.day === today.d;
        const shownEntries = cell.entries;
        return `<div class="cal-day${isToday ? " cal-day--today" : ""}${cell.entries.length ? " cal-day--has" : ""}">
          <span class="cal-num">${cell.day}</span>
          ${shownEntries.map((e) => `<button type="button" class="cal-entry${e.kind ? ` cal-entry--${e.kind}` : ""}" data-play-popup="${esc(e.id)}" title="${esc(latexPlainText(e.label))}">${richTextHtml(e.label)}</button>`).join("")}
        </div>`;
      }).join("")}
    </div>`;
}

// 今年（JST）の記録をシステムごとに数える。終了日（無ければ開始日）が
// 今年で、今日以前のものだけ。未来の予定は数えない。
function thisYearSystemCounts(records, today = jstTodayParts()) {
  const counts = new Map();
  const todayStr = `${today.y}-${String(today.m).padStart(2, "0")}-${String(today.d).padStart(2, "0")}`;
  for (const r of records ?? []) {
    const d = r.display ?? {};
    const date = (asString(d.endDate) || asString(d.date)).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (Number(date.slice(0, 4)) !== today.y || date > todayStr) continue;
    for (const system of asArray(d.system).map(asString).filter(Boolean)) {
      counts.set(system, (counts.get(system) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([system, count]) => ({ system, count }))
    .sort((a, b) => b.count - a.count || a.system.localeCompare(b.system, "ja"));
}

function renderThisYear(data, today = jstTodayParts()) {
  const el = document.getElementById("this-year-chart");
  if (!el) return;
  const lite = topRecordsLiteFor(today);
  if (!lite && data.failed.has("records")) {
    el.innerHTML = `<p class="hint">データを読み込めませんでした。</p>`;
    return;
  }
  const rows = lite ? lite.thisYear : thisYearSystemCounts(data.records, today);
  if (!rows.length) {
    el.innerHTML = `<p class="hint">今年の記録はまだありません。</p>`;
    return;
  }
  const max = rows[0].count;
  el.innerHTML = rows.map(({ system, count }) => `
    <div class="this-year-row">
      <span class="this-year-system" title="${esc(latexPlainText(system))}">${richTextHtml(system)}</span>
      <span class="this-year-bar"><span class="this-year-fill" style="width:${Math.max(4, Math.round(count / max * 100))}%"></span></span>
      <span class="this-year-count">${count}</span>
    </div>`).join("");
}

// PLAY LOG のタイトルを押すと詳細をポップアップで出す。
// 📷ラベルがあり「 」（空白名リレーション）に記録が紐づいていれば
// その記録の詳細、🎮ラベルがあればゲーム三昧（このページ）の詳細。
// どちらも無い／紐づけ先が見つからない場合はゲーム三昧の詳細を出す。
let playPopupReturnFocus = null;
function closePlayPopup() {
  document.querySelector(".play-popup-backdrop")?.remove();
  document.body.classList.remove("tag-popup-open");
  playPopupReturnFocus?.focus?.();
  playPopupReturnFocus = null;
}
function playPopupTarget(item) {
  const d = item?.display ?? {};
  const camera = asArray(d.camera).map(asString).filter(Boolean);
  const recordIds = asArray(d.recordIds).map(asString).filter(Boolean);
  if (camera.length && recordIds.length) return { db: "records", ids: recordIds };
  return { db: "games", ids: [item.id] };
}
async function fillPlayPopupFlow(backdrop, db, id) {
  try {
    const r = await fetch(`data/detail/${db}/${id}.json`, { cache: "no-cache" });
    if (!r.ok || !backdrop.isConnected) return;
    const detail = await r.json();
    const flow = Array.isArray(detail?.flow) ? detail.flow : [];
    const box = backdrop.querySelector(".play-popup-flow");
    if (flow.length && backdrop.isConnected && box)
      box.innerHTML = db === "records" ? sessionDetailBodyHtml(flow, id) : talkFlowHtml(flow, { notionImages: true });
  } catch { /* 本文未取得ならプロパティだけ */ }
}
async function openPlayPopup(id, trigger) {
  const item = (data.games ?? []).find((g) => g.id === id);
  if (!item) return;
  closePlayPopup();
  playPopupReturnFocus = trigger ?? null;
  const target = playPopupTarget(item);
  let headHtml = "";
  let flowDb = "games";
  let flowId = item.id;
  if (target.db === "records") {
    await ensureData(["records", "pc", "people", "memos"]);
    const recs = target.ids
      .map((rid) => (data.records ?? []).find((r) => r.id === rid))
      .filter(Boolean);
    if (recs.length) {
      flowDb = "records";
      flowId = recs[0].id;
      const switcher = recs.length > 1
        ? `<div class="badge-row play-popup-switch">${recs.map((r, i) =>
            `<button type="button" class="badge" data-play-record="${esc(r.id)}"${i === 0 ? " aria-current=\"true\"" : ""}>${recordTitleHtml(r)}</button>`).join("")}</div>`
        : "";
      headHtml = `${switcher}<div class="play-popup-head">${detailHeadHtml(data, "records", recs[0])}</div>`;
    }
  }
  if (!headHtml) {
    const d = item.display ?? {};
    const rows = [
      ["日付", asString(d.date).slice(0, 10).replaceAll("-", "/")],
      ["🎮", infoText(d.game ?? item.properties?.["🎮"])],
      ["📷", infoText(d.camera ?? item.properties?.["📷"])],
      ["🎬", infoText(d.movie ?? item.properties?.["🎬"])],
      ["メンバー", asArray(d.members).join("・") || asString(d.members)],
    ].filter(([, v]) => v);
    headHtml = `<h3 class="play-popup-title">${richTextHtml(item.title)}</h3>
      ${rows.length ? `<div class="detail-rows play-popup-rows">${rows.map(([label, v]) =>
        `<div class="detail-row"><span class="detail-row-label">${esc(label)}</span><span>${richTextHtml(v)}</span></div>`).join("")}</div>` : ""}`;
  }
  const backdrop = document.createElement("div");
  backdrop.className = "tag-popup-backdrop play-popup-backdrop";
  backdrop.innerHTML = `<div class="tag-popup play-popup" role="dialog" aria-modal="true" aria-label="${esc(latexPlainText(item.title))}">
    <button type="button" class="tag-popup-close" aria-label="閉じる">×</button>
    <div class="tag-popup-body">
      ${headHtml}
      <div class="play-popup-flow detail-body"></div>
    </div></div>`;
  document.body.appendChild(backdrop);
  document.body.classList.add("tag-popup-open");
  backdrop.querySelector(".tag-popup-close").focus();
  backdrop.addEventListener("click", async (e) => {
    if (e.target === backdrop || e.target.closest?.(".tag-popup-close")) { closePlayPopup(); return; }
    const sw = e.target.closest?.("[data-play-record]");
    if (sw) {
      const rec = (data.records ?? []).find((r) => r.id === sw.dataset.playRecord);
      if (!rec) return;
      backdrop.querySelectorAll("[data-play-record]").forEach((b) =>
        b.toggleAttribute("aria-current", b === sw));
      backdrop.querySelector(".play-popup-head").innerHTML = detailHeadHtml(data, "records", rec);
      backdrop.querySelector(".play-popup-flow").innerHTML = rec.locked
        ? DETAIL_ONLY ? `<p class="hint">🔒 合言葉付きです。</p>` : `<p class="hint">🔒 合言葉付きです。<a href="#records/${esc(rec.id)}">詳細ページで開く →</a></p>` : "";
      if (!rec.locked) fillPlayPopupFlow(backdrop, "records", rec.id);
    }
  });
  const flowItem = flowDb === "records"
    ? (data.records ?? []).find((r) => r.id === flowId) : null;
  if (flowItem?.locked) {
    backdrop.querySelector(".play-popup-flow").innerHTML =
      DETAIL_ONLY ? `<p class="hint">🔒 合言葉付きです。</p>` : `<p class="hint">🔒 合言葉付きです。<a href="#records/${esc(flowItem.id)}">詳細ページで開く →</a></p>`;
  } else {
    fillPlayPopupFlow(backdrop, flowDb, flowId);
  }
}
document.addEventListener("click", (e) => {
  const btn = e.target.closest?.("[data-play-popup]");
  if (btn) openPlayPopup(btn.dataset.playPopup, btn);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.querySelector(".play-popup-backdrop")) closePlayPopup();
});

let calendarBound = false;

function bindCalendar(data) {
  if (calendarBound) return;
  calendarBound = true;
  const prev = document.getElementById("cal-prev");
  const next = document.getElementById("cal-next");
  const todayBtn = document.getElementById("cal-today");
  const shift = (delta) => {
    let { y, m } = calState.y == null ? jstTodayParts() : calState;
    m += delta;
    while (m < 1) { m += 12; y -= 1; }
    while (m > 12) { m -= 12; y += 1; }
    calState.y = y; calState.m = m;
    renderGamesCalendar(data);
  };
  if (prev) prev.addEventListener("click", () => shift(-1));
  if (next) next.addEventListener("click", () => shift(1));
  if (todayBtn) todayBtn.addEventListener("click", () => {
    const t = jstTodayParts();
    calState.y = t.y; calState.m = t.m;
    renderGamesCalendar(data);
  });
}

const quoteState = { items: [], idx: -1, timer: null, visibilityBound: false };

function pickQuoteIndex(count, exclude) {
  if (count <= 0) return -1;
  if (count === 1) return 0;
  let idx;
  do { idx = Math.floor(Math.random() * count); } while (idx === exclude);
  return idx;
}

function stopQuoteTimer() {
  if (quoteState.timer != null) {
    clearInterval(quoteState.timer);
    quoteState.timer = null;
  }
}

function restartQuoteTimer() {
  stopQuoteTimer();
  if (!quoteState.items.length || document.hidden) return;
  quoteState.timer = setInterval(nextQuote, 60000);
}

// 雑一言カードの名前プレート文字色：PCカラー（未設定は灰色）の
// 明るさから黒／白を自動判定し、暗いPCカラーでも読めるようにする。
function quotePlateTextColor(hex) {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex ?? "");
  if (!m) return "#000000";
  const rgb = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  // 純黒/白で判定する（#2B2B2Bだと中間色でコントラスト比が
  // 3.1程度まで落ちて名前が見づらかった。全142件で4.5以上になる）。
  return (lum + 0.05) / 0.05 >= 1.05 / (lum + 0.05) ? "#000000" : "#FFFFFF";
}

function showQuote(idx) {
  const box = document.getElementById("quote-single");
  if (!box) return;
  const q = quoteState.items[idx];
  if (!q) return;
  quoteState.idx = idx;
  const pcNamePlain = latexPlainText(q.pcName).trim();
  // コーラル部分（名前プレート地・左四角の枠）はPCカラー、
  // 未設定なら灰色（2026-12-25 まる希望）。
  const quoteColor = q.pcColor || "#8A8A8A";
  const styleAttr = ` style="--pc-color:${esc(quoteColor)};--quote-pc-color:${esc(quoteColor)};--quote-pc-on:${quotePlateTextColor(quoteColor)}"`;
  const linkAttrs = (q.pcId
    ? ` tabindex="0" role="link" aria-label="${esc(pcNamePlain)}の詳細ページを開く"`
      + ` data-detail-db="pc" data-detail-id="${esc(q.pcId)}"`
    : "") + styleAttr;
  const initial = [...pcNamePlain.replace(/^[《「『\s]+/, "")][0] ?? "？";
  box.innerHTML = `
    <blockquote class="quote-card"${linkAttrs}>
      <span class="quote-frame" aria-hidden="true">${q.icon
        ? `<img class="quote-icon" src="${esc(q.icon)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`
        : `<span class="quote-frame-initial">${esc(initial)}</span>`}</span>
      <p class="quote-pc"><span class="quote-pc-inner">${richTextHtml(q.pcName)}</span></p>
      <p class="quote-text">${richTextHtml(q.text)}</p>
    </blockquote>`;
}

function nextQuote() {
  if (!quoteState.items.length) return;
  const idx = pickQuoteIndex(quoteState.items.length, quoteState.idx);
  showQuote(idx);
  restartQuoteTimer();
}

function renderQuotes(data) {
  const box = document.getElementById("quote-single");
  if (!box) return;
  if (data.failed.has("misc-quotes")) {
    box.innerHTML = `<p class="hint">雑一言を読み込めませんでした。</p>`;
    return;
  }
  const items = quoteItems(data["misc-quotes"], data.pc);
  if (!items.length) {
    box.innerHTML = `<p class="hint">雑一言がありません。</p>`;
    return;
  }
  quoteState.items = items;
  if (!quoteState.visibilityBound) {
    quoteState.visibilityBound = true;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stopQuoteTimer();
      else restartQuoteTimer();
    });
  }
  nextQuote();
}

// プロフィール。Notion ルートページ右カラムの PROFILE / TRPG /
// LIKE 等のトグルと貼り付け画像を、同期が data/top-profile.json
// へ入れた flow からポップアップに出す。入口はタブ右側の
// 「なう ろーでぃんぐ…▼」画像（trigger）。ヘッダー画像
// （header）を上に置き、入口キャラを白フチ・少し傾けた
// ステッカーで重ねる。トグルはB案タブ式で、見出しを
// 3列のタブにし、中身は下のパネルに1つだけ大きく出す
// （初期表示は PROFILE）。補足所の SYSTEM-LIST / SNS LIST と LETTER も同期側で同じトグル形に足され、3列×3段の追加タブになる。
// Pathfinder ステッカーは TOP 右列に固定、「こういう雑な絵」の枠は
// TOP ヒーロー右下へ移し、キャプションに「TOPステッカー」を含む
// 画像と合わせてランダムで1枚だけ出す。どちらもプロフィール側には
// 出さない。
// それ以外のトグル以外の flow はタブの下に元の
// 順序で出す。TOP下部の欄は入口に一本化して置かない。
let topProfilePromise = null;
function renderTopProfile() {
  if (topProfilePromise) return topProfilePromise;
  topProfilePromise = (async () => {
    const triggerBtn = document.getElementById("profile-trigger");
    const triggerImg = document.getElementById("profile-trigger-img");
    const triggerLabel = document.getElementById("profile-trigger-label");
    const dialog = document.getElementById("profile-dialog");
    const box = document.getElementById("top-profile-body");
    if (!triggerBtn || !dialog || !box) return;
    try {
      const r = await fetch("data/top-profile.json", { cache: "no-cache" });
      if (!r.ok) return;
      const value = await r.json();
      const flow = Array.isArray(value?.flow) ? value.flow : [];
      if (!flow.length) return;
      // TOPステッカー：Pathfinder は右列に固定表示。「こういう雑な絵」
      // の枠はヒーロー右下へ移し、キャプションに「TOPステッカー」を
      // 含む画像＋既存の「こういう雑な絵」を候補プールにして、
      // 読み込みごとにランダムで1枚だけ貼る。Pathfinder は候補に
      // 入れない。どちらも TOP だけに置き、プロフィール
      // ポップアップ側からは外す（下の stripTopStickers）。
      // 候補が無ければヒーロー側は出さない。
      const TOP_STICKER_MARKERS = ["TOPステッカー", "Pathfinder", "こういう雑な絵"];
      const isTopStickerImage = (it) => it?.type === "image" && Boolean(it.src)
        && TOP_STICKER_MARKERS.some((marker) =>
          String(it.caption ?? "").normalize("NFKC").includes(marker));
      const stripTopStickers = (items) => (items ?? [])
        .filter((it) => !isTopStickerImage(it))
        .map((it) => {
          let out = it;
          if (Array.isArray(it?.items)) out = { ...out, items: stripTopStickers(it.items) };
          if (Array.isArray(it?.tabs)) {
            out = { ...out, tabs: it.tabs.map((t) => ({ ...t, items: stripTopStickers(t.items) })) };
          }
          if (Array.isArray(it?.columns)) {
            out = { ...out, columns: it.columns.map((c) => ({ ...c, items: stripTopStickers(c.items) })) };
          }
          return out;
        });
      const profileImages = [];
      const collectImages = (items) => {
        for (const it of items ?? []) {
          if (it?.type === "image" && it.src) profileImages.push(it);
          collectImages(it?.items);
          for (const t of it?.tabs ?? []) collectImages(t.items);
          for (const c of it?.columns ?? []) collectImages(c.items);
        }
      };
      collectImages(flow);
      const captionHas = (it, marker) =>
        String(it.caption ?? "").normalize("NFKC").includes(marker);
      // Pathfinder は右列に固定。見つからなければ出さない。
      const pathfinderItem = profileImages.find((it) => captionHas(it, "Pathfinder"));
      const pathfinderFig = document.getElementById("top-sticker-1");
      if (pathfinderFig && pathfinderItem) {
        const img = pathfinderFig.querySelector("img");
        const cap = pathfinderFig.querySelector("figcaption");
        img.onerror = () => { pathfinderFig.hidden = true; };
        img.src = pathfinderItem.src;
        if (cap) cap.innerHTML = flowRichHtml(pathfinderItem.captionRich, pathfinderItem.caption);
        pathfinderFig.hidden = false;
      }
      // ランダム候補は目印付き＋「こういう雑な絵」。Pathfinder 本体は
      // 除く。同じ画像が複数箇所にあっても候補は1件に数える。
      const stickerCandidates = [...new Map(
        profileImages
          .filter((it) => it.src !== pathfinderItem?.src
            && (captionHas(it, "TOPステッカー") || captionHas(it, "こういう雑な絵")))
          .map((it) => [it.src, it]),
      ).values()];
      const stickerFig = document.getElementById("top-sticker");
      if (stickerFig && stickerCandidates.length) {
        const img = stickerFig.querySelector("img");
        const cap = stickerFig.querySelector("figcaption");
        const showSticker = (item) => {
          // どの候補が出てもキャプションは固定（まる指定）。
          if (cap) cap.textContent = "こういう雑な絵、気に入りがち";
          img.src = item.src;
          stickerFig.hidden = false;
        };
        // Pathfinder と同じホバーアニメーション（傾きがまっすぐに
        // なって少し大きくなる）。クリック透過は維持するため、
        // ホバー判定はヒーロー上のマウス位置で行う。
        const heroEl = stickerFig.closest(".hero");
        if (heroEl && !stickerFig.dataset.hoverBound) {
          stickerFig.dataset.hoverBound = "1";
          heroEl.addEventListener("mousemove", (e) => {
            if (stickerFig.hidden) return;
            const r = stickerFig.getBoundingClientRect();
            stickerFig.classList.toggle("is-hover",
              e.clientX >= r.left && e.clientX <= r.right
              && e.clientY >= r.top && e.clientY <= r.bottom);
          });
          heroEl.addEventListener("mouseleave", () => {
            stickerFig.classList.remove("is-hover");
          });
        }
        let pick = Math.floor(Math.random() * stickerCandidates.length);
        // 読み込みに失敗したら残りの候補を順に試し、全滅なら出さない。
        let tries = 0;
        img.onerror = () => {
          tries += 1;
          if (tries >= stickerCandidates.length) { stickerFig.hidden = true; return; }
          pick = (pick + 1) % stickerCandidates.length;
          showSticker(stickerCandidates[pick]);
        };
        showSticker(stickerCandidates[pick]);
      }
      // トグルはコールアウトの箱から取り出してタブへ。
      // 色指定の無いトグル（PROFILE / TRPG）は箱の色を引き継ぐ。
      // トグル以外の項目は元の順序のままタブの下へ出す。
      let toggles = [];
      const rest = [];
      for (const item of flow) {
        if (item?.type === "callout"
          && (item.items ?? []).some((x) => x?.type === "toggle")) {
          for (const inner of item.items) {
            if (inner?.type === "toggle") {
              toggles.push(inner.color ? inner : { ...inner, color: item.color });
            } else if (inner?.type !== "divider" && inner?.type !== "spacer") {
              rest.push(inner);
            }
          }
        } else if (item?.type === "toggle") {
          toggles.push(item);
        } else {
          rest.push(item);
        }
      }
      // TOPステッカー候補はプロフィール側に出さない。トグルの
      // 中・入れ子の中にあっても除去し、それ以外の項目は元の
      // 順序のまま残す。
      toggles = stripTopStickers(toggles);
      // タブ外に残るのが区切り線・空白だけなら出さない
      // （2026-12-28 まる報告: パネル下に白い帯が残る原因だった。
      //  TOPステッカー画像を除くと spacer+divider だけが残り、
      //  profile-dialog-rest が下帯になっていた）。
      const restShown = stripTopStickers(rest)
        .filter((it) => it?.type !== "divider" && it?.type !== "spacer");
      // B案タブ式：見出しを3列×2段のタブにし、中身は下の
      // パネルに1つだけ大きく出す。初期表示は PROFILE
      // （無ければ先頭）。切り替えは既存の talk タブ仕組み
      // （bindTalkTabs の委譲）をそのまま使うため、構造は
      // talk-tabs-wrap > talk-tabs + talk-sec に揃える。
      // タブとパネルの色はトグルの Notion 色（色指定の無い
      // PROFILE / TRPG はコールアウトの箱の紫を引き継ぎ済み）。
      const profileTabIdx = Math.max(0, toggles.findIndex((t) =>
        String(t.text ?? "").normalize("NFKC").trim().toUpperCase() === "PROFILE"));
      // タブ色はまる指定（2026-12-28）で固定する。Notion側の色が
      // 変わっても、PROFILE・TRPG=紫 / LIKE=赤 / GOOD AT=オレンジ /
      // DISLIKE=青 / NOT GOOD AT=緑。指定外（SYSTEM LIST等）は
      // トグルのNotion色のまま。
      const PROFILE_TAB_COLORS = {
        "PROFILE": "purple", "TRPG": "purple", "LIKE": "red",
        "GOOD AT": "orange", "DISLIKE": "blue", "NOT GOOD AT": "green",
      };
      const profileTabColor = (t) =>
        PROFILE_TAB_COLORS[String(t.text ?? "").normalize("NFKC").trim().toUpperCase()] ?? t.color;

      // I案（2026-12-29 まる決定）: 見出しラベル＋トグル、初期全部閉じ。
      // 区切り線で分かれた各セクションの先頭テキストが「太字見出し\n本文」
      // 形なら、見出しをタブ色ラベル（summary）にし本文を閉じた
      // details に入れる。原文はそのまま（見出し・本文とも改変なし）。
      // その形でないセクション（SYSTEM LISTのタブ、LETTER埋め込み、
      // SNS LISTのコールアウト等）は従来表示のまま。
      const profilePanelBodyHtml = (t) => {
        const items = t.items ?? [];
        const sections = [[]];
        for (const it of items) {
          if (it?.type === "divider") sections.push([]);
          else sections[sections.length - 1].push(it);
        }
        const splitHeading = (it) => {
          if (it?.type !== "text" || (it.style && it.style !== "paragraph")) return null;
          const rich = Array.isArray(it.rich) ? it.rich : null;
          const first = rich?.[0];
          if (!first || !String(first.a ?? "").includes("b")) return null;
          const nl = String(first.t ?? "").indexOf("\n");
          let headRich, bodyRich;
          if (nl >= 0) {
            headRich = [{ ...first, t: first.t.slice(0, nl) }];
            const restFirst = first.t.slice(nl + 1);
            bodyRich = [...(restFirst ? [{ ...first, a: String(first.a).replace("b", ""), t: restFirst }] : []), ...rich.slice(1)];
          } else if (rich.length > 1 && String(rich[1].t ?? "").startsWith("\n")) {
            headRich = [first];
            const restFirst = rich[1].t.slice(1);
            bodyRich = [...(restFirst ? [{ ...rich[1], t: restFirst }] : []), ...rich.slice(2)];
          } else return null;
          const headText = headRich.map((x) => x.t).join("").trim();
          if (!headText) return null;
          return { headRich, headText, bodyRich };
        };
        let toggled = 0;
        const html = sections.map((sec) => {
          if (!sec.length) return "";
          const sp = splitHeading(sec[0]);
          if (!sp) return talkFlowHtml(sec, { notionImages: true });
          toggled += 1;
          const bodyItems = [
            ...(sp.bodyRich.length ? [{ type: "text", style: "paragraph", text: sp.bodyRich.map((x) => x.t).join(""), rich: sp.bodyRich }] : []),
            ...sec.slice(1),
          ];
          return `<details class="profile-heading-toggle"><summary class="profile-heading-label"><span class="profile-heading-label-text">${flowRichHtml(sp.headRich, sp.headText, { noLink: true })}</span><span class="profile-heading-toggle-mark" aria-hidden="true"></span></summary><div class="profile-heading-toggle-body">${talkFlowHtml(bodyItems, { notionImages: true })}</div></details>`;
        }).join("");
        return toggled ? html : talkFlowHtml(items, { notionImages: true, snsLinks: String(t.text ?? "").normalize("NFKC").trim().toUpperCase() === "SNS LIST" });
      };
      const profileTabsHtml = toggles.length ? `<div class="talk-tabs-wrap profile-tabs-wrap">
        <div class="talk-tabs profile-tabs" role="tablist" aria-label="プロフィールの切り替え">
          ${toggles.map((t, i) => `<button type="button" class="talk-tab-btn profile-tab-btn${notionBlockColorClass(profileTabColor(t))}${i === profileTabIdx ? " active" : ""}" id="profile-tab-${i}" data-sec="${i}" role="tab" aria-selected="${i === profileTabIdx}" aria-controls="profile-panel-${i}" tabindex="${i === profileTabIdx ? 0 : -1}">${esc(t.text || `その${i + 1}`)}</button>`).join("")}
        </div>
        ${toggles.map((t, i) => `<section class="talk-sec profile-tab-panel${notionBlockColorClass(profileTabColor(t))}${i === profileTabIdx ? " active" : ""}" id="profile-panel-${i}" data-sec="${i}" role="tabpanel" aria-labelledby="profile-tab-${i}"${i === profileTabIdx ? "" : " hidden"}>
          <h3 class="profile-tab-panel-title">${t.rich ? flowRichHtml(t.rich, t.text, { noLink: true }) : esc(t.text || `その${i + 1}`)}</h3>
          <div class="profile-tab-panel-body">${profilePanelBodyHtml(t)}</div>
        </section>`).join("")}
      </div>` : "";
      box.innerHTML = toggles.length
        ? profileTabsHtml
          + (restShown.length ? `<div class="profile-dialog-rest">${talkFlowHtml(restShown, { notionImages: true })}</div>` : "")
        : talkFlowHtml(stripTopStickers(flow), { notionImages: true });
      // プロフィール画像もクリックで拡大できる。ライトボックスは
      // dialog 化してプロフィール（モーダル）の上に重ねる。
      const src = typeof value?.trigger?.src === "string" ? value.trigger.src : "";
      const showLabel = () => {
        if (triggerImg) triggerImg.hidden = true;
        if (triggerLabel) triggerLabel.hidden = false;
        triggerBtn.classList.add("profile-trigger--label");
      };
      if (src && triggerImg) {
        triggerImg.onerror = showLabel;
        triggerImg.src = src;
        triggerImg.hidden = false;
        if (triggerLabel) triggerLabel.hidden = true;
      } else {
        showLabel();
      }
      // ヘッダー画像＋入口キャラのステッカー。どちらか欠けたら
      // その分だけ出さず、ポップアップ自体は開けるようにする。
      const hero = document.getElementById("profile-hero");
      const heroImg = document.getElementById("profile-hero-img");
      const sticker = document.getElementById("profile-hero-sticker");
      const headerSrc = typeof value?.header?.src === "string" ? value.header.src : "";
      if (hero && heroImg && headerSrc) {
        heroImg.onerror = () => { hero.hidden = true; };
        heroImg.src = headerSrc;
        hero.hidden = false;
        if (sticker && src) {
          sticker.onerror = () => { sticker.hidden = true; };
          sticker.src = src;
          sticker.hidden = false;
        }
      }
      triggerBtn.hidden = false;
      if (!triggerBtn.dataset.bound) {
        triggerBtn.dataset.bound = "1";
        // TALKと同じドロップダウン式（2026-12-28 まる希望）:
        // モーダルではなく入口下のパネルとして開閉をトグルする。
        // 黄色いPROFILEラベルアニメーション（anim.js）はそのまま。
        const setExpanded = () =>
          triggerBtn.setAttribute("aria-expanded", dialog.open ? "true" : "false");
        triggerBtn.addEventListener("click", () => {
          if (dialog.open) {
            dialog.close();
          } else {
            closeTalkHeaderPanel();
            dialog.show();
          }
          setExpanded();
        });
        document.getElementById("profile-dialog-close")
          ?.addEventListener("click", () => { dialog.close(); setExpanded(); });
        // パネル外クリック・Escで閉じる（TALKパネルと同じ）。
        document.addEventListener("click", (e) => {
          if (!dialog.open) return;
          if (dialog.contains(e.target) || triggerBtn.contains(e.target)) return;
          dialog.close();
          setExpanded();
        });
        document.addEventListener("keydown", (e) => {
          if (e.key !== "Escape" || !dialog.open) return;
          dialog.close();
          setExpanded();
        });
        dialog.addEventListener("close", setExpanded);
      }
    } catch { /* 無ければ入口を出さない */ }
  })();
  return topProfilePromise;
}

// ---- アクセス解析（GoatCounter）----
// タブ切り替え型 SPA のため、index.html 側で自動計測を止め（no_onload）、
// ここから仮想ページビューを送る（2026-12-31 まる決定 C案）。
// タブは種類だけ、詳細は公開ページに限り path にページ ID だけを
// 付け、title は固定の種類名のまま。個別ページ名・題名は送らず、
// 毎朝まとめ側で公開データから ID→題名に変換する。鍵付き・
// ワンクッション（ネタバレ／NSFW／外部URL）は ID も送らず、
// 種類だけに丸める。判定には読み込み後のデータが要るため、
// 詳細の計測はデータ読み込み後に行う（activateRoute）。
const ANALYTICS_TITLES = {
  "/top": "TOP",
  "/update": "UPDATE",
  "/session": "SESSION",
  "/pc": "PC",
  "/tag": "TAG",
  "/memo/memo": "MEMO",
  "/memo/ss": "SS",
  "/memo/talk": "TALK",
  "/memo/illust": "ILLUST",
  "/memo/movie": "MOVIE",
  "/memo/adventar": "ADVENTAR",
  "/you": "YOU",
  "/link": "LINK",
  "/pc/detail": "PC detail",
  "/session/detail": "SESSION detail",
  "/memo/detail": "MEMO・ILLUST detail",
  "/you/detail": "YOU detail",
  "/others/detail": "よその子 detail",
};
let analyticsLastKey = "";
const analyticsQueue = [];
let analyticsTimer = null;
let analyticsWaited = 0;

// まる／ぽちょ自身のアクセス除外（2027-01-02 まる依頼）。
// #no-count-on は何度開いても除外ONのまま（冪等、トグル反転なし）、
// #no-count-off で解除する。GoatCounter 公式の skipgc と自前フラグの
// 両方を立て、送信前にも自前で確認する二重の止め方。
const NO_COUNT_KEY = "postlog-no-count";
function analyticsExcluded() {
  try {
    return localStorage.getItem(NO_COUNT_KEY) === "t"
      || localStorage.getItem("skipgc") === "t";
  } catch { return false; }
}
let noCountBadgeTimer = null;
function showNoCountStatus() {
  if (typeof document === "undefined" || !document.body) return;
  let badge = document.getElementById("no-count-status");
  const excluded = analyticsExcluded();
  if (!excluded && !badge) return;
  if (!badge) {
    badge = document.createElement("div");
    badge.id = "no-count-status";
    badge.setAttribute("role", "status");
    badge.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:9999;"
      + "background:#2b2b2b;color:#fff;font-size:12px;line-height:1.4;"
      + "padding:6px 10px;border:2px solid #2b2b2b;box-shadow:3px 3px 0 #fed435;"
      + "pointer-events:none;";
    document.body.appendChild(badge);
  }
  badge.textContent = excluded
    ? "アクセス解析：除外中（このブラウザ）"
    : "アクセス解析：除外OFF（計測中）";
  if (noCountBadgeTimer) { clearTimeout(noCountBadgeTimer); noCountBadgeTimer = null; }
  if (!excluded) {
    noCountBadgeTimer = setTimeout(() => badge.remove(), 6000);
  }
}
function applyNoCountHash() {
  const hash = (location.hash || "").replace(/^#/, "");
  if (hash !== "no-count-on" && hash !== "no-count-off") return false;
  try {
    if (hash === "no-count-on") {
      localStorage.setItem(NO_COUNT_KEY, "t");
      localStorage.setItem("skipgc", "t");
    } else {
      localStorage.removeItem(NO_COUNT_KEY);
      localStorage.removeItem("skipgc");
    }
  } catch { /* 保存できない環境では何もしない */ }
  analyticsQueue.length = 0;
  // ハッシュを通常表示に戻す。再読み込みしても反転しない。
  try { history.replaceState(null, "", `${location.pathname}${location.search}#top`); } catch { /* そのまま */ }
  showNoCountStatus();
  return true;
}
applyNoCountHash();
if (typeof window !== "undefined") {
  window.addEventListener("hashchange", () => { applyNoCountHash(); });
  // 除外中は状態が見えるようにする（フラグのあるブラウザだけ）。
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", showNoCountStatus);
  } else {
    showNoCountStatus();
  }
}

function flushAnalytics() {
  if (analyticsExcluded()) {
    analyticsQueue.length = 0;
    if (analyticsTimer) { clearInterval(analyticsTimer); analyticsTimer = null; }
    analyticsWaited = 0;
    return;
  }
  const gc = typeof window !== "undefined" ? window.goatcounter : null;
  if (gc && typeof gc.count === "function") {
    while (analyticsQueue.length) {
      const entry = analyticsQueue.shift();
      try { gc.count({ path: entry.path, title: `${entry.title} — POST LOG` }); } catch (e) { /* 解析失敗で画面を止めない */ }
    }
    if (analyticsTimer) { clearInterval(analyticsTimer); analyticsTimer = null; }
    analyticsWaited = 0;
    return;
  }
  // count.js は async 読み込み。届くまで少しだけ待って送り、
  // ブロッカー等で来なければ静かに諦める。
  if (analyticsTimer) return;
  analyticsTimer = setInterval(() => {
    analyticsWaited += 1;
    if (analyticsWaited > 120) {
      clearInterval(analyticsTimer);
      analyticsTimer = null;
      analyticsQueue.length = 0;
      analyticsWaited = 0;
      return;
    }
    flushAnalytics();
  }, 250);
}

function trackPageView(path, dedupeKey = path, titlePath = path) {
  if (analyticsExcluded()) return;
  if (!ANALYTICS_TITLES[titlePath] || dedupeKey === analyticsLastKey) return;
  analyticsLastKey = dedupeKey;
  analyticsQueue.push({ path, title: ANALYTICS_TITLES[titlePath] });
  flushAnalytics();
}

function trackTab(tab) {
  if (tab === "memo") {
    const sub = ["memo", "ss", "illust", "movie", "adventar"].includes(memoSubTab) ? memoSubTab : "memo";
    trackPageView(`/memo/${sub}`);
  } else {
    trackPageView(`/${tab}`);
  }
}

const ANALYTICS_DETAIL_BASE = { pc: "/pc/detail", records: "/session/detail", memos: "/memo/detail", people: "/you/detail", "others-children": "/others/detail" };
// データ読み込み後に呼ぶこと。公開ページだけ ID 付き path にし、
// 鍵付き・ワンクッション・外部URL・見つからない分は種類だけ。
function trackDetail(db, id) {
  const base = ANALYTICS_DETAIL_BASE[db];
  if (!base) return;
  const item = (data[db] ?? []).find((i) => i.id === id);
  const hidden = !item || item.locked || item.cushion
    || asString(item.display?.externalUrl).trim() !== "";
  const path = hidden ? base : `${base}/${id}`;
  trackPageView(path, `${db}/${id}`, base);
}
// ---- アクセス解析ここまで ----

const TABS = ["top", "update", "session", "pc", "tag", "memo", "you", "link"];

function showTab(name) {
  const tab = TABS.includes(name) ? name : "top";
  detailRequestSeq += 1;
  document.title = SITE_TITLE;
  const detailPanel = document.getElementById("tab-detail");
  if (detailPanel) detailPanel.classList.remove("active");
  for (const t of TABS) {
    const panel = document.getElementById(`tab-${t}`);
    if (panel) panel.classList.toggle("active", t === tab);
  }
  document.querySelectorAll(".nav a, .side-nav a").forEach((a) => {
    a.classList.toggle("active", a.dataset.tab === tab);
  });
  return tab;
}

// ---- 各ページ詳細 ----
const DETAIL_PARENT_TAB = { pc: "pc", records: "session", memos: "memo", people: "you", "others-children": "you" };
// 詳細だけ共有（B案）：?only=1 で開くとタブ列・右ナビ・一覧へ・
// 共有ボタン類を出さず、最初に開いた詳細だけ見せる（まる指摘
// 2026-12-20）。詳細内のリンク／カードは別詳細へ遷移させず、
// 既存の要約ポップアップで少しだけ見せる。ポップアップ内の
// 「詳細を見る」類も出さない。リアクション・鍵・クッションは従来通り。
// ※タブが見えないだけでアクセス制御ではない（URLを知れば本体へ行ける）。
const DETAIL_ONLY = (() => {
  try { return new URLSearchParams(location.search).get("only") === "1"; }
  catch { return false; }
})();
if (DETAIL_ONLY) document.documentElement.classList.add("detail-only");
// 詳細だけ表示で固定する最初の詳細。ハッシュを書き換えても
// 別詳細／一覧へは移らない（activateRoute で戻す）。
let detailOnlyHome = DETAIL_ONLY ? parseDetailHash(location.hash || "") : null;
function detailOnlyRestoreHash() {
  if (!detailOnlyHome) return;
  try {
    history.replaceState(null, "",
      `${location.pathname}${location.search}#${detailOnlyHome.db}/${detailOnlyHome.id}`);
  } catch { /* 戻せなくても表示は今の詳細のまま */ }
}
function openDetailOnlyPopup(db, id, trigger) {
  // 開いているポップアップを閉じてから要約ポップアップを開く
  // （重なって「詳細を見る」等が残らないように）。
  try { closeTagPopup(); } catch { /* panels.js 未読込時 */ }
  closePlayPopup();
  closeSessionPopup();
  closePersonListPopup();
  openPersonListPopup(db, id, trigger);
}
if (DETAIL_ONLY) {
  // 遷移系クリックを捕捉段階で横取りする。ポップアップを開く
  // 既存トリガー（タグ／関係チップ／人物カード等）・鍵・クッション・
  // テーマ・リアクション・画像拡大・外部リンクはそのまま通す。
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.("a[href^='#']");
    if (a) {
      const target = parseDetailHash(a.getAttribute("href") || "");
      e.preventDefault();
      e.stopPropagation();
      // 修飾キー付きでも別タブで別詳細を開かせない。
      if (target) openDetailOnlyPopup(target.db, target.id, a);
      return;
    }
    if (e.target.closest?.("a, button, summary, input, select, textarea, dialog, .memo-card-pc-more")) return;
    const card = e.target.closest?.("[data-detail-id]");
    if (card) {
      e.preventDefault();
      e.stopPropagation();
      openDetailOnlyPopup(card.dataset.detailDb, card.dataset.detailId, card);
    }
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
    if (e.target.closest?.("a, button, summary, input, select, textarea, dialog, .memo-card-pc-more")) return;
    const card = e.target.closest?.("[data-detail-id]");
    if (!card) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) openDetailOnlyPopup(card.dataset.detailDb, card.dataset.detailId, card);
  }, true);
}
const SITE_TITLE = "POST LOG — maru / post";
let detailRequestSeq = 0;

function parseDetailHash(hash) {
  const m = String(hash ?? "").replace(/^#/, "").match(/^(pc|records|memos|people|others-children)\/([0-9a-f-]{36})$/i);
  return m ? { db: m[1], id: m[2] } : null;
}

function pcField(item, field, propName) {
  const d = item.display ?? {};
  if (d[field] !== undefined && d[field] !== "" && !(Array.isArray(d[field]) && !d[field].length)) return d[field];
  return item.properties?.[propName] ?? d[field] ?? "";
}

function parsePcQuote(text) {
  let src = String(text ?? "");
  const segRe = /\\colorbox\{[^}]*\}\{([\s\S]*?)\}\}/g;
  const segs = [];
  let m;
  while ((m = segRe.exec(src)) !== null) {
    segs.push({ content: m[1], start: m.index, end: segRe.lastIndex });
  }
  if (segs.length) {
    // 装飾形式（\colorbox）と普通書き（装飾なしの「…」）が同じ
    // 数式ブロックに混ざっている場合、装飾分だけ拾って普通書きの
    // 行が丸ごと落ちていた（まる報告 2026-12-30）。色箱を中身の
    // 文字に戻してから普通書きと同じ読み方に通すと、並び順・
    // \\ 1回＝改行／2回＝Voice 分割・語尾のくっつきまで
    // 混合でもそのまま扱える。装飾だけのブロックも同じ経路で
    // 従来どおり読める（「」が無い装飾だけの場合は下の従来処理）。
    // 色箱の中で「が閉じていない行（実データあり）が次の行の」
    // まで飲み込まないよう、箱の終わりに目印を置く。目印で
    // 終わった台詞には閉じ括弧を足さない（原文のまま）。
    const plainSrc = src.replace(segRe, (whole, content) => `${content}\u0003`);
    if (plainSrc.includes("「")) src = plainSrc;
  }
  if (!segs.length || src.includes("「")) {
    // 普通書き（数式ブロックに装飾なしで「…」）でも、装飾形式と
    // 同じく \\ を2回（\\　\\ 等）入れると Voice を分けられる
    // （まる希望 2026-12-22）。\\ 1回や改行（Enter）は同じ台詞の
    // 改行、空行だけでは分かれない。「」の中でも外でも同じ扱いで、
    // 「」の外に書いた文字も同じ Voice の行として拾う
    // （2026-12-22 まる希望: 「」の外にあるものも改行できるように）。
    // 「」にくっついて書いた語尾は従来どおり同じ行に付く。
    if (!src.includes("「")) return [];
    src += "\u0003";
    const bubbles = [];
    let cur = [];
    let pendingBreak = false;
    const flush = () => {
      if (cur.length) bubbles.push(cur);
      cur = [];
    };
    const pushLine = (line, attach = false) => {
      if (!line) return;
      if (pendingBreak) { flush(); pendingBreak = false; }
      if (attach && cur.length) cur[cur.length - 1] += line;
      else cur.push(line);
    };
    // 「」の外の文字列を行に分けて拾う。次の「」にくっついている
    // 最後の断片は接頭辞として返し、台詞の行の頭に付ける。
    const outside = (text, { afterQuote, beforeQuote }) => {
      const norm = text
        // \\{}\\ のように空の {} を挟んだ2回区切りも Voice 分割
        // （装飾形式の実データにある書き方。2026-12-30）。
        .replace(/(?:[\s　{}]*\\\\[\s　{}]*){2,}/g, "\u0001")
        .replace(/\\\\/g, "\n");
      const pieces = norm.split(/(\u0001|\n)/);
      let prefix = "";
      pieces.forEach((piece, i) => {
        if (piece === "\u0001") { pendingBreak = true; return; }
        if (piece === "\n") return;
        const line = piece
          .replace(/\u0003/g, "")
          .replace(/\\color\{[^{}]*\}/g, "")
          .replace(/\\[A-Za-z]+\{([^{}]*)\}/g, "$1")
          .replace(/\\[A-Za-z]+/g, "")
          .replace(/[{}$]/g, "")
          .trim();
        if (!line) return;
        const first = i === 0;
        const last = i === pieces.length - 1;
        if (first && afterQuote && !pendingBreak) {
          pushLine(line, true);
        } else if (last && beforeQuote) {
          prefix = line;
        } else {
          pushLine(line);
        }
      });
      return prefix;
    };
    const re = /「([^」\u0003]*)(」|\u0003)/g;
    let pos = 0;
    let afterQuote = false;
    while ((m = re.exec(src)) !== null) {
      const prefix = outside(src.slice(pos, m.index),
        { afterQuote, beforeQuote: true });
      pos = re.lastIndex;
      afterQuote = true;
      const body = m[1].trim();
      // 「」の中身を、\\ 2回で Voice ごとに、改行／\\ 1回で
      // 行ごとに分ける。鍵括弧は最初の行の頭と最後の行の尻にだけ
      // 残し、台詞全体は割らない。
      const chunks = body
        .split(/(?:[\s　{}]*\\\\[\s　{}]*){2,}/)
        .map((chunk) => chunk.split(/(?:\\\\|[\r\n])+/)
          .map((part) => part.trim()).filter(Boolean))
        .filter((parts) => parts.length);
      if (!chunks.length) {
        if (prefix) pushLine(prefix);
        continue;
      }
      chunks.forEach((parts, ci) => {
        if (ci > 0) pendingBreak = true;
        parts.forEach((part, pi) => {
          const head = ci === 0 && pi === 0 ? `${prefix}「` : "";
          const foot = ci === chunks.length - 1 && pi === parts.length - 1
            && m[2] === "」" ? "」" : "";
          pushLine(`${head}${part}${foot}`);
        });
      });
    }
    outside(src.slice(pos), { afterQuote, beforeQuote: false });
    flush();
    return bubbles;
  }
  const bubbles = [];
  let cur = [];
  segs.forEach((seg, i) => {
    if (i > 0) {
      const gap = src.slice(segs[i - 1].end, seg.start);
      const breaks = (gap.match(/\\\\/g) ?? []).length;
      if (breaks >= 2 && cur.length) {
        bubbles.push(cur);
        cur = [];
      }
    }
    const line = seg.content.replace(/^[　\s]+|[　\s]+$/gu, "");
    if (line && line !== "「」") cur.push(line);
  });
  if (cur.length) bubbles.push(cur);
  return bubbles;
}

// 数字ラベルだけのタブ（1 / 00 / 1〜5 など、各タブ画像1枚）は
// 中央の立ち絵表示に使うもの。本文冒頭に残すと立ち絵が二重になる。
function isPcNumericStandingTabs(it) {
  return it?.type === "tabs"
    && (it.tabs ?? []).length >= 1
    && it.tabs.every((t) => /^[0-9]+$/.test(String(t.label ?? "").trim().normalize("NFKC"))
      && (t.items ?? []).filter((x) => x.type === "image" && x.src).length === 1
      && (t.items ?? []).every((x) => x.type === "image" || x.type === "spacer" || x.type === "divider"));
}

// PC詳細：左の個人データ（プロパティ由来）と本文 DATA 等で同じ情報が
// 重なる場合、本文側の「項目：値」行だけを隠す（まる承認 2026-12-15
// 「完全一致する重複行だけ隠して」）。Notion 原文は変更せず表示側のみ。
// 対象は構造化された行だけ：LaTeX チップ（\colorbox{…}{　年　齢　}　41歳）
// と「項目：値」形式。説明文中の言及には触れない。項目名は空白除去、
// 値は全角半角・空白・日付表記（03/01＝3月1日）・単位の有無だけを
// 正規化し、それでも完全一致した場合のみ隠す。値が少しでも違う／
// 補足付き／空欄の行は残す（どちらが新しいか分からないため）。
function pcDedupeNormLabel(value) {
  return latexPlainText(value).normalize("NFKC").replace(/[\s　]+/gu, "");
}

function pcDedupeNormValue(label, value) {
  let v = latexPlainText(value).normalize("NFKC").replace(/[\s　]+/gu, "");
  if (label === "誕生日") {
    const m = v.match(/^(\d{1,2})[/-](\d{1,2})$/) || v.match(/^(\d{1,2})月(\d{1,2})日$/);
    if (m) return `${Number(m[1])}/${Number(m[2])}`;
  }
  if (label === "直近稼働") {
    const m = v.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
    if (m) return `${m[1]}/${Number(m[2])}/${Number(m[3])}`;
  }
  if (label === "年齢") v = v.replace(/歳$/u, "");
  if (label === "身長") v = v.replace(/cm$/i, "");
  if (label === "体重") v = v.replace(/kg$/i, "");
  return v;
}

// 左の個人データ行を「正規化した項目名 → 正規化した値」に。左に出て
// いない項目は本文側も隠さない（左に無い情報を失わないため）。
function pcDedupeRows(item) {
  const rows = new Map();
  for (const [label, value] of pcPersonalRows(item)) {
    const key = pcDedupeNormLabel(label);
    if (key && value) rows.set(key, pcDedupeNormValue(key, value));
  }
  return rows;
}

// 1行が左と重複する構造化行なら true。
function pcDedupeIsDupLine(line, rows) {
  const chip = line.match(/^\s*(?:\\[A-Za-z]+(?:\{[^{}]*\})?\s*)*?\\(?:colorbox\{[^{}]*\}|fcolorbox\{[^{}]*\}\{[^{}]*\})\{([^{}]*)\}[\s　]*(.*)$/u);
  const colon = chip ? null : line.match(/^[\s　]*(.{1,16}?)[\s　]*[：:][\s　]*(.+)$/u);
  const m = chip || colon;
  if (!m) return false;
  const label = pcDedupeNormLabel(m[1]);
  if (!label || !rows.has(label)) return false;
  const value = pcDedupeNormValue(label, m[2]);
  return value !== "" && value === rows.get(label);
}

function pcDedupeFlow(items, rows) {
  if (!rows.size) return items ?? [];
  const out = [];
  let removedAny = false;
  const push = (it) => { if (it) out.push(it); };
  // 中身が全部消えた入れ物（タブ・カラム等）を畳んだとき、直前の
  // 短い見出し（「- DATA -」等）が孤立したら一緒に畳む。
  const dropOrphanHeading = () => {
    const prev = out[out.length - 1];
    if (prev?.type === "text" && (/^heading_[123]$/.test(prev.style ?? "") || prev.style === "quote")
      && pcDedupeNormLabel(prev.text).length <= 20) out.pop();
  };
  for (const it of items ?? []) {
    if (it.type === "text" && ["paragraph", "bulleted_list_item", "numbered_list_item"].includes(it.style ?? "paragraph")) {
      const lines = String(it.text ?? "").split("\n");
      const kept = lines.filter((line) => !pcDedupeIsDupLine(line, rows));
      if (kept.length !== lines.length) removedAny = true;
      if (!kept.length || kept.every((line) => !line.trim())) { removedAny = true; continue; }
      push(kept.length === lines.length ? it : { ...it, text: kept.join("\n") });
    } else if (it.type === "tabs") {
      const tabs = (it.tabs ?? []).map((t) => ({ ...t, items: pcDedupeFlow(t.items, rows) }));
      const keptTabs = tabs.filter((t, i) => (t.items ?? []).some((x) => x.type !== "divider" && x.type !== "spacer")
        || !(it.tabs[i].items ?? []).length);
      if (keptTabs.length !== tabs.length) removedAny = true;
      if (!keptTabs.length) { removedAny = true; dropOrphanHeading(); continue; }
      push({ ...it, tabs: keptTabs });
    } else if (it.type === "columns") {
      const cols = (it.columns ?? []).map((c) => ({ ...c, items: pcDedupeFlow(c.items, rows) }));
      const keptCols = cols.filter((c, i) => (c.items ?? []).some((x) => x.type !== "divider" && x.type !== "spacer")
        || !(it.columns[i].items ?? []).length);
      if (keptCols.length !== cols.length) removedAny = true;
      if (!keptCols.length) { removedAny = true; dropOrphanHeading(); continue; }
      if (keptCols.length === 1 && cols.length > 1) keptCols[0].items.forEach(push);
      else push({ ...it, columns: keptCols });
    } else if (it.type === "callout" || it.type === "toggle"
      || (it.type === "text" && it.style === "quote" && (it.items ?? []).length)) {
      const inner = pcDedupeFlow(it.items, rows);
      if (!it.text && !inner.length && (it.items ?? []).length) { removedAny = true; continue; }
      push({ ...it, items: inner });
    } else if (it.type === "table") {
      const keptRows = (it.rows ?? []).filter((row) => {
        if (!Array.isArray(row) || row.length !== 2) return true;
        const label = pcDedupeNormLabel(row[0]);
        if (!rows.has(label)) return true;
        const value = pcDedupeNormValue(label, row[1]);
        return !(value && value === rows.get(label));
      });
      if (keptRows.length !== (it.rows ?? []).length) removedAny = true;
      if (!keptRows.length) { removedAny = true; continue; }
      push({ ...it, rows: keptRows });
    } else {
      push(it);
    }
  }
  if (!removedAny) return out;
  // 行が消えたことで連続した区切り線だけ畳む。空白ブロックの
  // 空きは間として個数どおり残す（まる希望 2026-12-20）。
  const cleaned = [];
  for (const it of out) {
    const last = cleaned[cleaned.length - 1];
    if (it.type === "divider" && last?.type === "divider") continue;
    cleaned.push(it);
  }
  while (cleaned.length && (cleaned[0].type === "divider" || cleaned[0].type === "spacer")) cleaned.shift();
  while (cleaned.length && (cleaned[cleaned.length - 1].type === "divider" || cleaned[cleaned.length - 1].type === "spacer")) cleaned.pop();
  return cleaned;
}

function pcBodyParts(flow, item) {
  let items = Array.isArray(flow) ? [...flow] : [];
  const remove = new Set();
  let quote = [];
  let illustration = "";
  let illustrations = [];
  const hidData = false;

  // 本文冒頭のカラム（左：立ち絵／右：DATA）対策。カラム保持が入って
  // 以降、数字タブの立ち絵と DATA がそのまま本文にも出て中央の立ち絵と
  // 二重になっていた。立ち絵側だけを取り除いて中央表示に回し、DATA 側
  // （職業・出身・一人称など左の個人データに無い項目を含む）は残りの
  // カラムを全幅に展開してそのまま読めるようにする。Notion 側の変更は不要。
  // 冒頭とみなすのは、先行が区切り・台詞・冒頭画像だけのカラムまで。
  // それ以外の場所のカラム（小さいアイコン左・文章右など）は触らない。
  const openingColIdx = items.findIndex((it, i) => {
    if (i >= 8 || it.type !== "columns") return false;
    const beforeOk = items.slice(0, i).every((x) => x.type === "divider" || x.type === "spacer"
      || x.type === "image" || (x.type === "text" && x.style === "equation"));
    if (!beforeOk) return false;
    return (it.columns ?? []).some((c) => (c.items ?? []).some((x) => isPcNumericStandingTabs(x)))
      || ((it.columns ?? []).length >= 2
        && (it.columns ?? []).some((c) => {
          const meaningful = (c.items ?? []).filter((x) => x.type !== "spacer" && x.type !== "divider");
          return meaningful.length === 1 && meaningful[0].type === "image" && meaningful[0].src;
        })
        && (it.columns ?? []).some((c) => (c.items ?? []).some((x) => x.type !== "image"
          && x.type !== "spacer" && x.type !== "divider")));
  });
  if (openingColIdx >= 0) {
    const cols = items[openingColIdx].columns ?? [];
    const keptCols = [];
    for (const col of cols) {
      const meaningful = (col.items ?? []).filter((x) => x.type !== "spacer" && x.type !== "divider");
      const numeric = meaningful.find((x) => isPcNumericStandingTabs(x));
      if (numeric && !illustrations.length) {
        illustrations = numeric.tabs.map((t) => t.items.find((x) => x.type === "image").src);
        illustration = illustrations[0] ?? "";
      }
      // 立ち絵だけのカラム（数字タブのみ／画像1枚のみ）は丸ごと外す。
      // 画像1枚のみは、他カラムに DATA 等の中身がある旧形式の場合だけ
      // ここに来る（上の openingColIdx 判定で担保）。
      if (meaningful.length === 1 && (isPcNumericStandingTabs(meaningful[0])
        || (meaningful[0].type === "image" && meaningful[0].src))) {
        if (!illustrations.length && meaningful[0].type === "image") {
          illustration = meaningful[0].src;
          illustrations = [illustration];
        }
        continue;
      }
      const kept = (col.items ?? []).filter((x) => !isPcNumericStandingTabs(x));
      if (kept.some((x) => x.type !== "spacer" && x.type !== "divider")) {
        keptCols.push({ ...col, items: kept });
      }
    }
    if (keptCols.length === 1) {
      // 空の左カラムを残さず、DATA を全幅で出す。
      items.splice(openingColIdx, 1, ...keptCols[0].items);
    } else if (keptCols.length > 1) {
      items[openingColIdx] = { ...items[openingColIdx], columns: keptCols };
    } else {
      items.splice(openingColIdx, 1);
    }
  }

  // DATA（情報／嗜好／他）自体は消さない。職業・出身・一人称・好き嫌い
  // など左の個人データに無い項目が入っているため、本文に残して読める
  // ようにする。左と完全一致する行だけは最後に pcDedupeFlow で隠す。
  const dataIdx = items.findIndex((it) => it.type === "tabs"
    && (it.tabs ?? []).some((t) => t.label === "情報")
    && (it.tabs ?? []).some((t) => t.label === "嗜好" || t.label === "他"));

  const eqIdx = items.findIndex((it, i) => i < 8 && it.type === "text" && it.style === "equation"
    && (/\\colorbox/.test(it.text ?? "") || /「/.test(it.text ?? "")));
  if (eqIdx >= 0) {
    quote = parsePcQuote(items[eqIdx].text);
    remove.add(eqIdx);
  }

  const limit = dataIdx >= 0 ? dataIdx : Math.min(items.length, 8);
  const numTabIdx = illustrations.length ? -1
    : items.findIndex((it, i) => i > eqIdx && i < limit && isPcNumericStandingTabs(it));
  if (numTabIdx >= 0) {
    illustrations = items[numTabIdx].tabs.map((t) => t.items.find((x) => x.type === "image").src);
    illustration = illustrations[0] ?? "";
    remove.add(numTabIdx);
  }

  let imgIdx = -1;
  if (illustrations.length) {
    imgIdx = -1;
  } else if (eqIdx >= 0) {
    imgIdx = items.findIndex((it, i) => i > eqIdx && i < limit && it.type === "image" && it.src);
  } else if (dataIdx >= 0) {
    for (let i = dataIdx - 1; i >= 0; i -= 1) {
      if (items[i].type === "image" && items[i].src) { imgIdx = i; break; }
      if (items[i].type !== "divider" && items[i].type !== "spacer"
        && !(items[i].type === "text" && /DATA/.test(String(items[i].text ?? "").normalize("NFKC")))) break;
    }
  }
  if (imgIdx >= 0) {
    illustration = items[imgIdx].src;
    remove.add(imgIdx);
  }

  const headLimit = eqIdx >= 0 ? eqIdx
    : (numTabIdx >= 0 ? numTabIdx : dataIdx);
  if (headLimit > 0 && (eqIdx >= 0 || illustration || illustrations.length)) {
    for (let i = 0; i < headLimit; i += 1) {
      if (items[i].type === "image" && items[i].src) remove.add(i);
    }
  } else if (illustration || illustrations.length) {
    // 台詞も DATA タブも無い旧形式：冒頭の単独画像だけ外す。
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].type === "image" && items[i].src) { remove.add(i); continue; }
      if (items[i].type !== "divider" && items[i].type !== "spacer") break;
    }
  }

  const rest = [];
  for (const it of items.filter((_, i) => !remove.has(i))) {
    const last = rest[rest.length - 1];
    // 空白ブロックの空きは間として個数どおり残す（区切り線の
    // 連続だけ畳む）。
    if (it.type === "divider" && last?.type === "divider") continue;
    rest.push(it);
  }
  while (rest.length && (rest[0].type === "divider" || rest[0].type === "spacer")) rest.shift();
  while (rest.length && (rest[rest.length - 1].type === "divider" || rest[rest.length - 1].type === "spacer")) rest.pop();
  const deduped = item ? pcDedupeFlow(rest, pcDedupeRows(item)) : rest;
  return { quote, illustration, illustrations, rest: deduped, hidData };
}

function pcPersonalRows(item) {
  const clean = (v) => {
    const s = asArray(v).join("・").trim();
    return s === "-" || s === "未記入" ? "" : s;
  };
  const d = item.display ?? {};
  return [
    ["年齢", clean(pcField(item, "age", "年齢"))],
    ["性別", clean(pcField(item, "gender", "性別"))],
    ["種族", clean(pcField(item, "species", "種族"))],
    ["身長", clean(pcField(item, "height", "身長"))],
    ["体重", clean(pcField(item, "weight", "体重"))],
    ["誕生日", clean(asString(d.birthdayLabel) || asString(d.birthdayFree)
      || asString(item.properties?.["誕生日表示用"]))],
    ["ｱﾗｲﾒﾝﾄ", clean(pcField(item, "alignment", "ｱﾗｲﾒﾝﾄ"))],
    ["代表シナリオ", clean(pcField(item, "representative", "代表シナリオ"))],
    ["直近稼働", clean(pcField(item, "lastPlayed", "直近稼働"))],
  ].filter(([, v]) => v);
}

// PC詳細カラーコードE案→複数色はG案（2026-12-28 まる決定）: 黒平行四辺形
// ラベル（image/hair/eye）＋四角い色を先に並べてからカラーコード、色名も併記。
// 2色以上はブロック横並び＋下にコード読点区切り1行（pcColorRowHtml）。
// 入力は Notion「髪色」「瞳色」テキストに「紫 #3B2A4A #8E6CC8」の形
// （#なし・「、」区切り・#RGB も拾う）。コード未入力の子は色名だけ、
// 空欄は行ごと非表示。image は現行 Color の単色を同じ形で出す。
function pcColorCodesParse(values) {
  const text = asArray(values).map((v) => String(v ?? "")).join(" ");
  const codes = [];
  const rest = text.replace(/[#＃]?([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})(?![0-9A-Fa-f])/g,
    (m, hex, offset, whole) => {
      // #なしは単独トークンのときだけ拾う（英単語の一部を誤認しない）
      if (!/[#＃]/.test(m)) {
        const before = whole[offset - 1] ?? " ";
        if (/[0-9A-Za-z]/.test(before)) return m;
      }
      const h = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
      codes.push(`#${h.toUpperCase()}`);
      return " ";
    });
  const name = rest.replace(/[、,・/／|｜:：;；()（）[\]「」\s]+/g, " ").trim();
  return { codes, name };
}

// 色ボックスは背景と近い色のときだけ枠を付ける（まる指定 2026-12-28）。
// カード地はライト #FAFAF8 / ダーク #2F465C。テーマごとに判定し、
// ライトでは黒枠・ダークでは白枠を CSS 側で当てる。
function pcSwatchEdgeClass(code) {
  const lum = (hex) => {
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const cls = [];
  if (ratio(code, "#FAFAF8") < 1.35) cls.push("pc-swatch--edge-light");
  if (ratio(code, "#2F465C") < 1.35) cls.push("pc-swatch--edge-dark");
  return cls.join(" ");
}

function pcColorRowHtml(label, codes, name) {
  if (!codes.length && !name) return "";
  const swatches = codes.length
    ? `<span class="pc-color-swatches">${codes.map((c) =>
      `<i class="pc-color-swatch ${pcSwatchEdgeClass(c)}" style="background:${esc(c)}"></i>`).join("")}</span>`
    : "";
  const nameHtml = name ? `<span class="pc-color-name">${richTextHtml(name)}</span>` : "";
  // G案（2026-12-28 まる決定）: 2色以上は色ブロックを横に並べ、
  // その下にコードを読点区切りで1行に並べる（コード単位で折り返し）。
  // 色名がある場合はブロックの横に残し、既存の色名併記を壊さない。
  if (codes.length >= 2) {
    const codeLine = codes.map((c, i) =>
      `<span class="pc-color-code-unit"><span class="pc-color-code">${esc(c)}</span>${i < codes.length - 1 ? "、" : ""}</span>`).join("");
    return `<div class="pc-color-row pc-color-row--multi"><span class="pc-color-label">${esc(label)}</span>`
      + `<span class="pc-color-multi"><span class="pc-color-multi-top">${swatches}${nameHtml}</span>`
      + `<span class="pc-color-texts pc-color-codeline">${codeLine}</span></span></div>`;
  }
  const texts = [
    nameHtml,
    ...codes.map((c) => `<span class="pc-color-code">${esc(c)}</span>`),
  ].filter(Boolean).join("");
  return `<div class="pc-color-row"><span class="pc-color-label">${esc(label)}</span>${swatches}<span class="pc-color-texts">${texts}</span></div>`;
}

function pcColorChipsHtml(item) {
  const rows = [];
  const color = pcColor(item);
  if (color) {
    const parsed = pcColorCodesParse(color);
    rows.push(pcColorRowHtml("image", parsed.codes.length ? parsed.codes : [color], ""));
  }
  const hair = pcColorCodesParse(pcField(item, "hair", "髪色"));
  rows.push(pcColorRowHtml("hair", hair.codes, hair.name));
  const eye = pcColorCodesParse(pcField(item, "eye", "瞳色"));
  rows.push(pcColorRowHtml("eye", eye.codes, eye.name));
  const html = rows.filter(Boolean).join("");
  return html ? `<div class="pc-color-rows">${html}</div>` : "";
}

function pcScenarioHistory(records, pcId) {
  return (records ?? [])
    .filter((r) => asArray(r.display?.pcIds ?? r.properties?.["自PCLIST"]).includes(pcId))
    .map((r) => ({
      id: r.id,
      title: r.title,
      locked: Boolean(r.locked),
      role: asString(r.display?.role) || asString(r.properties?.["立場"]),
      system: asString(r.display?.system) || asString(r.properties?.["システム"]),
      img: asString(r.display?.firstImageLocal),
      date: asString(r.display?.date) || asString(r.properties?.["開始日"])
        || asString(r.display?.endDate) || asString(r.properties?.["終了日"]),
    }))
    .sort((a, b) => String(a.date || "9999").localeCompare(String(b.date || "9999"))
      || String(a.title).localeCompare(String(b.title), "ja"));
}

function pcHistoryHtml(data, item) {
  const history = pcScenarioHistory(data.records, item.id);
  if (!history.length) return "";
  const h = history[history.length - 1];
  const date = String(h.date || "").replace(/-/g, "/");
  const label = h.locked ? `🔒 ${date}`.trim()
    : [latexPlainText(h.title), date].filter(Boolean).join(" ");
  return `
    <section class="pc-float-card pc-card-history">
      <h3 class="pc-card-title">最近のシナリオ</h3>
      <div class="pc-history-latest childdb-grid-card" tabindex="0" role="button" aria-label="${esc(label)}" data-detail-db="records" data-detail-id="${esc(h.id)}">
        <div class="childdb-grid-cover">
          <div class="update-pc-cover--none"><span>NO COVER</span></div>
          ${h.img ? `<img class="update-pc-cover-img" src="${esc(h.img)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
          <div class="childdb-grid-hover">
            <span class="childdb-grid-hover-title">${h.locked ? `🔒 ${esc(date)}` : richTextHtml(h.title)}</span>
            ${date ? `<time class="childdb-grid-meta">${esc(date)}</time>` : ""}
          </div>
        </div>
      </div>
    </section>`;
}


// PC詳細ステッカー（A案）。「ステッカー用」登録があるPCだけ、
// 立ち絵の足元右に透過形の白フチ付きで貼る。台詞（ステッカー台詞）
// はホバー／フォーカス／タップ時だけ吹き出しに出す。2枚以上
// 登録されていたらクリックで画像が切り替わる（bindDetailLinks）。
function pcStickerHtml(item) {
  const d = item.display ?? {};
  const images = asArray(d.stickerImages).map(asString).filter(Boolean);
  if (!images.length) return "";
  const line = asString(d.stickerLine).trim();
  const label = [latexPlainText(item.title), line].filter(Boolean).join("：")
    + (images.length > 1 ? "（クリックでステッカー切り替え）" : "");
  return `<button type="button" class="pc-sticker" aria-label="${esc(label)}">
      <span class="pc-sticker-frame">${images.map((src, i) => `<img class="${i === 0 ? "is-active" : ""}" src="${esc(src)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`).join("")}</span>
      ${line ? `<span class="pc-sticker-bubble" aria-hidden="true">${esc(line)}</span>` : ""}
      ${images.length > 1 ? `<span class="pc-sticker-count" aria-hidden="true">1 / ${images.length}</span>` : ""}
    </button>`;
}

function pcDetailHeadHtml(data, item, parts) {
  const d = item.display ?? {};
  const color = pcColor(item);
  const style = color ? ` style="--pc-color:${esc(color)}"` : "";
  const face = asString(pcField(item, "face", "見目ある？"));
  const cover = asString(d.coverLocal);
  const registered = asArray(d.standingImages).map(asString).filter(Boolean);
  const illustration = (face === "顔ない" ? "" : asString(parts?.illustration)) || cover;
  const illustrations = face === "顔ない" ? [] : (parts?.illustrations ?? []).filter(Boolean);
  const illustSrcs = registered.length ? registered
    : illustrations.length ? illustrations : (illustration ? [illustration] : []);
  const illustHtml = illustSrcs.length ? pcIllustStackHtml(illustSrcs)
    : `<div class="pc-stage-empty" aria-hidden="true"></div>`;
  const quote = parts?.quote ?? [];
  const badges = colorBadges(d.system, d.systemColors) + colorBadges(d.status, d.statusColors);
  const allRows = pcPersonalRows(item);
  const rows = allRows.filter(([label]) => label !== "代表シナリオ");
  const representative = (allRows.find(([label]) => label === "代表シナリオ") ?? [])[1] ?? "";
  const systems = asArray(d.system).map(asString).filter(Boolean);
  const statuses = asArray(d.status).map(asString).filter(Boolean);
  const plate = systems[0] || statuses[0] || "PC";
  const attribute = asArray(pcField(item, "attribute", "属性"));
  const tags = asArray(pcField(item, "attributeTags", "属性タグ"))
    .flatMap((v) => asArray(v)).filter(Boolean);
  const chips = pcColorChipsHtml(item);
  return `
  <div class="pc-hero"${style}>
    <div class="pc-plate">${richTextHtml(plate)}</div>
    <div class="pc-hero-col pc-hero-col--left">
    ${rows.length ? `
    <section class="pc-float-card pc-card-personal">
      <dl class="pc-personal-list">
        ${rows.map(([label, v]) => `<div class="pc-personal-item"><dt>${esc(label)}</dt><dd>${richTextHtml(v)}</dd></div>`).join("")}
      </dl>
    </section>` : ""}
    ${asString(d.intro) ? `
    <section class="pc-float-card pc-card-notes">
      <h3 class="pc-card-title">NOTES</h3>
      <p class="pc-intro">${richTextHtml(asString(d.intro))}</p>
    </section>` : ""}
    <span id="pc-history-slot">${pcHistoryHtml(data, item)}</span>
    </div>
    <div class="pc-stage">
      ${illustHtml}
      ${pcStickerHtml(item)}
      ${pcQuotesHtml(quote)}
    </div>
    <div class="pc-hero-col pc-hero-col--right">
    <section class="pc-float-card pc-card-name">
      ${asString(d.reading) ? `<p class="pc-reading">${richTextHtml(asString(d.reading))}</p>` : ""}
      <h2 class="pc-name">${lockedTitleHtml(item.title, item.locked)}</h2>
      ${badges ? `<div class="badge-row">${badges}</div>` : ""}
    </section>
    ${chips || attribute.length ? `
    <section class="pc-float-card pc-card-colors">
      ${chips}
      ${attribute.length ? `<div class="pc-attribute">${colorBadges(attribute, d.attributeColors)}</div>` : ""}
    </section>` : ""}
    ${representative || systems.length ? `
    <section class="pc-float-card pc-card-scenario">
      <h3 class="pc-card-title">SCENARIO</h3>
      ${systems.length ? `<p class="pc-scenario-system">${systems.map((s) => richTextHtml(s)).join("・")}</p>` : ""}
      ${representative ? `<p class="pc-scenario-title">${richTextHtml(representative)}</p>` : ""}
    </section>` : ""}
    ${tags.length ? `
    <section class="pc-float-card pc-card-tags">
      <div class="pc-tags">${tags.map((t, i) => `<button type="button" class="badge pc-tag-btn ${notionColorClass((d.attributeTagColors ?? [])[i])}" data-tag-popup="${esc(t)}" title="タグの説明を見る">${richTextHtml(t)}</button>`).join("")}</div>
    </section>` : ""}
    ${pcIllustSelectorHtml(illustSrcs)}
    </div>
  </div>`;
}

// ---- MEMO / ILLUST / MOVIE 詳細（ギャラリー先行） ----
function memoLinkedPcs(data, item) {
  const d = item.display ?? {};
  const ids = Array.isArray(d.pcIds) ? d.pcIds
    : Array.isArray(item.properties?.["ᴘᴄ"]) ? item.properties["ᴘᴄ"] : [];
  const byId = new Map((data.pc ?? []).map((p) => [p.id, p]));
  return ids.map((id) => byId.get(id)).filter((p) => p && !p.locked);
}

// MEMO・ILLUST詳細の左カラム、最終更新の下に出す紐づけプロパティ。
// 空の項目は出さない。解決できたものはクリックでポップアップを開く。
function memoRelationsHtml(data, item) {
  const sections = [
    ["作品リスト", "works", "workIds"],
    ["関連卓", "records", "recordIds"],
    ["関係よそPC", "others-children", "otherIds"],
    ["関係者", "people", "peopleIds"],
  ];
  const uuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const rows = sections.map(([label, db, field]) => {
    const values = relationIds(item, field, [label]);
    if (!values.length) return "";
    const items = data[db] ?? [];
    const byId = new Map(items.map((x) => [x.id, x]));
    const byTitle = new Map(items.map((x) => [String(x.title ?? "").trim(), x]));
    const chips = values.map((v) => {
      const target = byId.get(v) ?? byTitle.get(v);
      if (target) {
        const label = db === "records" && target.locked
          ? lockedSessionTitleHtml(target) : richTextHtml(target.title);
        const titleAttr = db === "records" && target.locked
          ? lockedSessionLabel(target) : latexPlainText(target.title);
        return `<button type="button" class="memo-relation-chip" data-person-popup-db="${esc(db)}" data-person-popup-id="${esc(target.id)}" title="${esc(titleAttr)}">${label}</button>`;
      }
      // IDのままでは出さない（名前解決できないものは伏せる）。
      // テキスト値（名前そのもの）ならそのまま出す。
      return uuidLike.test(v) ? "" : `<span class="memo-relation-chip memo-relation-chip--plain">${richTextHtml(v)}</span>`;
    }).filter(Boolean).join("");
    return chips ? `<div class="memo-relation-row memo-relation-row--${esc(field)}"><span class="memo-relation-label">${esc(label)}</span><span class="memo-relation-chips">${chips}</span></div>` : "";
  }).filter(Boolean).join("");
  return rows ? `<div class="memo-relations">${rows}</div>` : "";
}

function memoDetailHeadHtml(data, item, heroSrc = "", opts = {}) {
  const d = item.display ?? {};
  const hero = opts.hideHero ? "" : (heroSrc || asString(d.coverLocal));
  const date = asString(d.updatedLabel) || asString(d.date) || jstDate(item.lastEdited);
  // 投稿日（Notion「投稿日」=作成日時）。最終更新の左に表示（2026-12-28 まる希望）。
  // 日付だけのメタ情報で、タイトル・最終更新と同じ公開範囲。
  const postedRaw = asString(d.postedDate) || asString(item.properties?.["投稿日"]);
  const posted = postedRaw ? postedRaw.slice(0, 10).replaceAll("-", "/") : "";
  const linked = memoLinkedPcs(data, item);
  const pcCards = linked.map((p) => {
    const pd = p.display ?? {};
    const icon = asString(pd.iconImage) || asString(pd.heroImage) || asString(pd.coverLocal);
    const color = pcColor(p);
    const style = color ? ` style="--pc-color:${esc(color)}"` : "";
    return `<a class="memo-linked-pc"${style} href="#pc/${esc(p.id)}">
      ${icon ? `<img src="${esc(icon)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : `<span class="memo-linked-pc-none">No Image</span>`}
      <span class="memo-linked-pc-name">${richTextHtml(p.title)}</span></a>`;
  }).join("");
  return `
    ${hero ? `<div class="memo-hero"><img class="zoomable" src="${esc(hero)}" title="クリックで拡大" alt="" decoding="async" onerror="this.closest('.memo-hero').remove()"></div>` : ""}
    <h2 class="detail-title memo-detail-title">${lockedTitleHtml(item.title, item.locked)}</h2>
    <div class="memo-detail-meta">
      <div class="badge-row">${memoTypeLabels(item)}${colorBadges(d.genre, d.genreColors)}${colorBadges(d.type, d.typeColors)}</div>
      ${posted ? `<p class="memo-detail-date memo-detail-posted">投稿日：${esc(posted)}</p>` : ""}
      ${date ? `<p class="memo-detail-date">${esc(date)}</p>` : ""}
    </div>
    ${memoRelationsHtml(data, item)}
    ${linked.length ? `<div class="memo-linked"><h3 class="memo-linked-head">Linked PCs</h3><div class="memo-linked-row">${pcCards}</div></div>` : ""}`;
}

// 本文のどこか（タブ・トグル内含む）にある画像 src の一覧。
function flowImageSrcs(items, out = []) {
  for (const it of items ?? []) {
    if (it?.type === "image" && it.src) out.push(it.src);
    flowImageSrcs(it?.items, out);
    for (const t of it?.tabs ?? []) flowImageSrcs(t.items, out);
    for (const c of it?.columns ?? []) flowImageSrcs(c.items, out);
  }
  return out;
}
// 本文のどこか（タブ・トグル内含む）に src の画像があるか、伏せの中か。
function findFlowImage(items, src, hidden = false) {
  for (const it of items ?? []) {
    if (it?.type === "image" && it.src === src) return { src: it.src, hidden };
    if (it?.type === "tabs") {
      for (const t of it.tabs ?? []) {
        const found = findFlowImage(t.items, src, hidden || isSpoilerTabLabel(t));
        if (found) return found;
      }
    } else if (it?.type === "columns") {
      for (const c of it.columns ?? []) {
        const found = findFlowImage(c.items, src, true);
        if (found) return found;
      }
    } else if (it?.items) {
      const found = findFlowImage(it.items, src, hidden || it.type === "toggle");
      if (found) return found;
    }
  }
  return null;
}
// MEMO・MOVIE も ILLUST と同じく、本文画像は抜き出さず Notion の
// 位置・順序のまま本文中に収める（以前はトップレベル画像を全部
// 抜き出して左の代表画像と末尾の「他の画像」に回していたため、
// 文章の途中に置いた絵が本文から消えて見えた）。空の入れ物と
// 前後の空白だけ掃除する。タブ・トグル・コールアウト・カラム内の
// 画像は元々その中身として残っている。
function memoBodyFlow(flow) {
  const cleaned = (flow ?? []).filter((it) => !(
    (((it?.type === "callout" || it?.type === "toggle")
      || (it?.type === "text" && it.style === "quote")) && !it.text && !(it.items ?? []).length)
    || (it?.type === "tabs" && (it.tabs ?? []).every((t) => !(t.items ?? []).length))));
  while (cleaned[0]?.type === "spacer" || cleaned[0]?.type === "divider") cleaned.shift();
  while (cleaned.at(-1)?.type === "spacer" || cleaned.at(-1)?.type === "divider") cleaned.pop();
  return cleaned;
}
// 左カラムの代表画像は、カバーが本文に無い絵のときだけ出す。
// カバーが本文の絵と同じ（同期側の内容照合 coverBodySrc が本文に
// ある）場合は本文中のその位置だけに残し、左と重複させない。
// 伏せタブ／トグル内の絵と一致した場合も左へ漏らさない。
function memoCoverHero(d, cover, flow) {
  if (!cover) return "";
  const matched = d && Object.hasOwn(d, "coverBodySrc") ? asString(d.coverBodySrc) : "";
  if (matched && findFlowImage(flow, matched)) return "";
  return cover;
}
function memoHeroHtml(src) {
  return src ? `<div class="memo-hero"><img class="zoomable" src="${esc(src)}" title="クリックで拡大" alt="" decoding="async" onerror="this.closest('.memo-hero').remove()"></div>` : "";
}

// ---- SESSION 詳細（E案：2カラム＋タイムライン本文） ----
// 左はカバー・タイトル・タグ・GM/PL/PC/期間を固定表示し、右の本文は
// Notion のタブブロックを区切りにしたタイムラインにする。タブブロックが
// 無ければ本文をそのまま出す。ネタバレ等の伏せタブは押すまで開かない。
// SESSION詳細「期間」は基本プロパティ「日付」（propDate）を表示する
// （まる指定 2026-12-27）。「日付」は "2026/11/11 → 2026/12/09" の
// ような範囲文字列のため、日付部分だけを拾ってドット形式にそろえ、
// 同日は1回だけ、同年は終了の年を省く。「日付」が空／日付として
// 読めない場合は従来の開始日→終了日へフォールバックし、その際も
// スラッシュ形式とISO形式をそろえて同日重複を出さない。
function sessionPeriodLabel(display) {
  const datesOf = (raw) => [...String(raw || "").matchAll(/(\d{4})[-\/](\d{2})[-\/](\d{2})/g)]
    .map((m) => `${m[1]}.${m[2]}.${m[3]}`);
  const label = (dates) => {
    const uniq = [...new Set(dates)];
    if (!uniq.length) return "";
    if (uniq.length === 1) return uniq[0];
    const [start, end] = [uniq[0], uniq[uniq.length - 1]];
    return `${start} – ${end.slice(0, 4) === start.slice(0, 4) ? end.slice(5) : end}`;
  };
  const fromProp = label(datesOf(display?.propDate));
  if (fromProp) return fromProp;
  const rawProp = String(display?.propDate || "").trim();
  if (rawProp) return rawProp.replaceAll("/", ".").replace(" → ", " – ");
  return label([...datesOf(display?.date), ...datesOf(display?.endDate)]);
}

// 左カラムの名前：紐づけ（リレーション ID、無ければ名前一致）が分かる
// ものだけボタンにし、押すと対応する詳細ポップアップを開く。
function sessionLinkedNames(data, item) {
  const d = item.display ?? {};
  const props = item.properties ?? {};
  const pcItems = data.pc ?? [];
  const peopleItems = data.people ?? [];
  const byId = (items) => new Map(items.map((x) => [x.id, x]));
  const byName = (items) => {
    const map = new Map();
    for (const x of items) {
      for (const key of [x.title, latexPlainText(x.title)]) {
        const k = String(key ?? "").trim();
        if (k && !map.has(k)) map.set(k, x);
      }
    }
    return map;
  };
  const pcById = byId(pcItems);
  const peopleById = byId(peopleItems);
  const pcByName = byName(pcItems);
  const peopleByName = byName(peopleItems);
  const entry = (kind, found, fallbackText) => found
    ? { kind, id: found.id, title: found.title, item: found }
    : { kind: "", id: "", title: fallbackText, item: null };
  const fromIds = (kind, ids, map) => {
    const seen = new Set();
    return (Array.isArray(ids) ? ids : [])
      .filter((id) => id && !seen.has(id) && seen.add(id))
      .map((id) => entry(kind, map.get(id), ""))
      .filter((e) => e.item);
  };
  const fromText = (kind, text, map) => {
    const raw = asString(text).trim();
    if (!raw) return [];
    const tokens = raw.split(/\s*(?:、|\/|・|,|，)\s*/).map((t) => t.trim()).filter(Boolean);
    if (!tokens.some((t) => map.has(t) || map.has(latexPlainText(t)))) {
      return [entry("", null, raw)];
    }
    return tokens.map((t) => entry(kind, map.get(t) ?? map.get(latexPlainText(t)), t));
  };
  const peopleRow = (ids, text) => {
    const linked = fromIds("people", ids, peopleById);
    return linked.length ? linked : fromText("people", text, peopleByName);
  };
  const gm = peopleRow(d.gmIds ?? props["GMLIST"], d.gm ?? props["ɢᴍ"]);
  const pl = peopleRow(d.plIds ?? props["PLLIST"], d.pl ?? props["ᴘʟ"]);
  let pc = fromIds("pc", d.pcIds ?? props["自PCLIST"], pcById);
  if (!pc.length) {
    const names = asArray(d.pcNames ?? props["ᴘᴄ"]).map(asString).filter(Boolean);
    pc = names.flatMap((name) => fromText("pc", name, pcByName));
  }
  if (!pc.length) pc = fromText("pc", d.pcText ?? props["PCテキスト用"], pcByName);
  const guest = fromIds("other", d.otherIds ?? props["よその子LIST"], byId(data["others-children"] ?? []));
  return { gm, pl, pc, guest };
}

function sessionNameListHtml(entries) {
  return entries.map((e) => {
    if (!e.kind || !e.id) return `<span>${richTextHtml(e.title)}</span>`;
    const color = e.kind === "pc" && e.item ? pcColor(e.item) : "";
    const style = color ? ` style="--pc-color:${esc(color)}"` : "";
    return `<button type="button" class="session-name-link"${style} data-session-popup-kind="${esc(e.kind)}" data-session-popup-id="${esc(e.id)}" data-tooltip="${esc(latexPlainText(e.title))}" title="${esc(latexPlainText(e.title))}">${richTextHtml(e.title)}</button>`;
  }).join('<span class="session-name-sep">・</span>');
}

function sessionDetailHeadHtml(data, item) {
  const d = item.display ?? {};
  if (item.locked) {
    // 合言葉付き記録の詳細は、日付とPCだけ見せて合言葉入力へ。
    const coverDate = sessionCoverDate(d);
    const names = sessionLinkedNames(data, item);
    const rows = [
      ["period", "期間", sessionPeriodLabel(d) ? esc(sessionPeriodLabel(d)) : ""],
      ["pc", "PC", names.pc.length ? sessionNameListHtml(names.pc) : ""],
    ].filter(([, , v]) => v).map(([key, label, v]) =>
      `<div class="session-detail-row session-detail-row--${key}"><span class="session-detail-row-label">${esc(label)}</span><span class="session-detail-row-value">${v}</span></div>`).join("");
    return `
    <div class="session-detail-cover">
      <div class="session-cover--none"><span>🔒</span></div>
      ${coverDate ? `<span class="session-detail-cover-date">${esc(coverDate)}</span>` : ""}
    </div>
    <h2 class="detail-title session-detail-title">${lockedSessionTitleHtml(item)}</h2>
    ${rows ? `<div class="session-detail-rows">${rows}</div>` : ""}`;
  }
  const cover = asString(d.firstImageLocal);
  const coverDate = sessionCoverDate(d);
  const tags = sessionTagsHtml(d);
  const names = sessionLinkedNames(data, item);
  const rows = [
    ["period", "期間", sessionPeriodLabel(d) ? esc(sessionPeriodLabel(d)) : ""],
    ["gm", "GM", names.gm.length ? sessionNameListHtml(names.gm) : ""],
    ["pl", "PL", names.pl.length ? sessionNameListHtml(names.pl) : ""],
    ["pc", "PC", names.pc.length ? sessionNameListHtml(names.pc) : ""],
    ["guest", "GUEST", names.guest.length ? sessionNameListHtml(names.guest) : ""],
  ].filter(([, , v]) => v).map(([key, label, v]) =>
    `<div class="session-detail-row session-detail-row--${key}"><span class="session-detail-row-label">${esc(label)}</span><span class="session-detail-row-value">${v}</span></div>`).join("");
  return `
    <div class="session-detail-cover">
      <div class="session-cover--none"><span>NO COVER</span></div>
      ${cover ? `<img src="${esc(cover)}" alt="" decoding="async" onerror="this.remove()">` : ""}
      ${coverDate ? `<span class="session-detail-cover-date">${esc(coverDate)}</span>` : ""}
    </div>
    <h2 class="detail-title session-detail-title">${lockedTitleHtml(item.title, item.locked)}</h2>
    ${tags ? `<div class="session-tags session-detail-tags">${tags}</div>` : ""}
    ${rows ? `<div class="session-detail-rows">${rows}</div>` : ""}
    ${sessionLogButtonHtml(item)}`;
}

function sessionFlowMeaningful(items) {
  return (items ?? []).some((it) => it && it.type !== "spacer" && it.type !== "divider");
}

// 「伏せ / 絵」欄：感想・絵・動画DBで「関連卓」にこの記録が
// 紐づいているものを横3列グリッドで出す。警告・鍵付きは既存カード
// （memoThumbSrc 経由で警告画像／ぼかし／鍵アイコン）のまま。
function sessionLinkedMemos(sessionId) {
  if (!sessionId) return [];
  return sortMemosDesc((data.memos ?? []).filter((m) =>
    relationIds(m, "recordIds", ["関連卓"]).includes(sessionId)));
}
function sessionLinkedMemoGridHtml(sessionId) {
  const memos = sessionLinkedMemos(sessionId);
  if (!memos.length) return "";
  const cards = memos.map((m) => (memoIsImage(m) || memoIsVideo(m) || memoThumbSrc(m).src)
    ? memoImageCardHtml(m, true, { popup: true })
    : memoTextCardHtml(m, { popup: true })).join("");
  return `<div class="session-linked-memo-grid">${cards}</div>`;
}
function isSessionHiddenArtTab(tab) {
  const label = String(tab?.label ?? "").normalize("NFKC").replace(/\s+/g, "");
  return label.includes("伏せ") && label.includes("絵");
}
// 伏せ/絵タブ内の「Untitled」子ページ等の空欄プレースホルダを除く。
function sessionTabContentItems(tab) {
  return (tab?.items ?? []).filter((it) => !(
    it?.type === "text"
    && (it.style === "child_page" || it.style === "child_database")
    && /^untitled$/i.test(String(it.text ?? "").trim())));
}

function sessionDetailBodyHtml(flow, sessionId = "") {
  const flowOpts = { notionImages: true, speechBubble: true, speechState: { n: 0 } };
  const list = Array.isArray(flow) ? flow : [];
  const linkedGrid = sessionLinkedMemoGridHtml(sessionId);
  const hasTabs = list.some((it) => it?.type === "tabs" && (it.tabs ?? []).length);
  if (!hasTabs) {
    const body = list.length ? talkFlowHtml(list, flowOpts) : "";
    if (!body && !linkedGrid) return "";
    if (!linkedGrid) return `<div class="session-body-card">${body}</div>`;
    const dot = `<span class="session-timeline-dot session-timeline-dot--2" aria-hidden="true"></span>`;
    return `<div class="session-body-card session-timeline">${body
      ? `<section class="session-timeline-entry session-timeline-entry--plain"><span class="session-timeline-dot session-timeline-dot--plain" aria-hidden="true"></span><div class="session-timeline-content">${body}</div></section>`
      : ""}<details class="session-timeline-entry"><summary class="session-timeline-head">${dot}伏せ / 絵</summary><div class="session-timeline-content">${linkedGrid}</div></details></div>`;
  }
  const entries = [];
  let plain = [];
  let tabIndex = 0;
  const flushPlain = () => {
    // 空白ブロックの空きは間として残す（先頭・末尾だけ落とす）。
    const items = [...plain];
    while (items.length && (items[0]?.type === "spacer" || items[0]?.type === "divider")) items.shift();
    while (items.length && (items.at(-1)?.type === "spacer" || items.at(-1)?.type === "divider")) items.pop();
    plain = [];
    if (!sessionFlowMeaningful(items)) return;
    entries.push(`<section class="session-timeline-entry session-timeline-entry--plain">
      <span class="session-timeline-dot session-timeline-dot--plain" aria-hidden="true"></span>
      <div class="session-timeline-content">${talkFlowHtml(items, flowOpts)}</div>
    </section>`);
  };
  let linkedGridUsed = false;
  for (const it of list) {
    if (it?.type !== "tabs" || !(it.tabs ?? []).length) { plain.push(it); continue; }
    flushPlain();
    for (const tab of it.tabs ?? []) {
      const hiddenArt = isSessionHiddenArtTab(tab);
      const items = hiddenArt ? sessionTabContentItems(tab) : (tab.items ?? []);
      const grid = hiddenArt && !linkedGridUsed ? linkedGrid : "";
      if (grid) linkedGridUsed = true;
      // 紐づきも中身も無い伏せ/絵欄は、Untitled空欄を出さず欄ごと省く。
      if (!sessionFlowMeaningful(items) && !grid) continue;
      const label = tab.label || `その${tabIndex + 1}`;
      const heading = `${tab.icon ? `${esc(tab.icon)} ` : ""}${richTextHtml(label)}`;
      const dot = `<span class="session-timeline-dot session-timeline-dot--${tabIndex % 3}" aria-hidden="true"></span>`;
      // 記録・感想等のセクションは基本折りたたみ（見出しを押すと開く）。
      // ネタバレ等の伏せタブも同じdetailsで、開くまで中身は出ない。
      const spoiler = isSpoilerTabLabel(tab);
      const content = `${sessionFlowMeaningful(items) ? talkFlowHtml(items, flowOpts) : ""}${grid}`;
      // ドットはsummaryの中に入れる（外だと折りたたみ時にブラウザが隠してしまう）。
      entries.push(`<details class="session-timeline-entry${spoiler ? " session-timeline-entry--spoiler" : ""}">
          <summary class="session-timeline-head">${dot}${heading}</summary>
          <div class="session-timeline-content">${content}</div>
        </details>`);
      tabIndex += 1;
    }
  }
  flushPlain();
  // 伏せ/絵タブ自体が無くても、関連卓の紐づきがあれば欄を生やす。
  if (linkedGrid && !linkedGridUsed) {
    const dot = `<span class="session-timeline-dot session-timeline-dot--${tabIndex % 3}" aria-hidden="true"></span>`;
    entries.push(`<details class="session-timeline-entry">
          <summary class="session-timeline-head">${dot}伏せ / 絵</summary>
          <div class="session-timeline-content">${linkedGrid}</div>
        </details>`);
  }
  if (!entries.length) return "";
  return `<div class="session-body-card session-timeline">${entries.join("")}</div>`;
}

// 左カラムの名前から開く詳細ポップアップ（PC / 一緒に遊んだ人）。
let sessionPopupReturnFocus = null;
function closeSessionPopup() {
  document.querySelector(".session-popup-backdrop")?.remove();
  document.body.classList.remove("tag-popup-open");
  sessionPopupReturnFocus?.focus?.();
  sessionPopupReturnFocus = null;
}
function sessionPopupHtml(kind, item) {
  const d = item.display ?? {};
  if (kind === "pc") {
    const cover = asString(d.coverLocal) || asString(d.iconImage) || asString(d.heroImage);
    const badges = colorBadges(d.system, d.systemColors) + colorBadges(d.status, d.statusColors);
    const rows = [
      ["一言紹介", asString(d.intro)],
      ["性別", asString(d.gender)],
      ["種族", asArray(d.species).join("・")],
      ["誕生日", asString(d.birthdayLabel) || asString(d.birthdayFree)],
      ["直近稼働", asString(d.lastPlayed)],
    ].filter(([, v]) => v).map(([label, v]) =>
      `<div class="detail-row"><span class="detail-row-label">${esc(label)}</span><span>${richTextHtml(v)}</span></div>`).join("");
    return `
      ${cover ? `<div class="session-popup-cover"><img src="${esc(cover)}" alt="" decoding="async" onerror="this.closest('.session-popup-cover').remove()"></div>` : ""}
      ${asString(d.reading) ? `<p class="detail-sub">${richTextHtml(asString(d.reading))}</p>` : ""}
      <h3 class="tag-preview-name">${lockedTitleHtml(item.title, item.locked)}</h3>
      ${badges ? `<div class="badge-row">${badges}</div>` : ""}
      ${rows ? `<div class="detail-rows">${rows}</div>` : ""}
      ${item.locked ? "" : `<p class="tag-popup-foot"><a href="#pc/${esc(item.id)}" data-session-popup-close>詳細プロフィール →</a></p>`}`;
  }
  if (kind === "other") {
    return `
    <h3 class="tag-preview-name">${richTextHtml(item.title)}</h3>
    ${asString(d.note) ? `<p class="detail-sub">${richTextHtml(asString(d.note))}</p>` : ""}
    <p class="tag-popup-foot"><a href="#others-children/${esc(item.id)}" data-session-popup-close>詳細を見る →</a></p>`;
  }
  const chips = colorBadges(d.group, d.groupColors) + colorBadges(d.relation, d.relationColors);
  return `
    <h3 class="tag-preview-name">${richTextHtml(item.title)}</h3>
    ${chips ? `<div class="badge-row">${chips}</div>` : ""}
    ${youCardHtml(item, { hideRelation: true, countsTooltip: true })}
    <p class="tag-popup-foot"><a href="#people/${esc(item.id)}" data-session-popup-close>詳細を見る →</a></p>`;
}
async function openSessionPopup(kind, id, trigger) {
  closeSessionPopup();
  sessionPopupReturnFocus = trigger ?? null;
  const backdrop = document.createElement("div");
  backdrop.className = "tag-popup-backdrop session-popup-backdrop";
  backdrop.innerHTML = `<div class="tag-popup session-popup" role="dialog" aria-modal="true" aria-label="詳細">
    <button type="button" class="tag-popup-close" aria-label="閉じる">×</button>
    <div class="tag-popup-body"><p class="pc-preview-empty">読み込み中…</p></div></div>`;
  document.body.appendChild(backdrop);
  document.body.classList.add("tag-popup-open");
  backdrop.querySelector(".tag-popup-close").focus();
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest?.(".tag-popup-close, [data-session-popup-close]")) closeSessionPopup();
  });
  try { await ensureData(kind === "pc" ? ["pc"] : kind === "other" ? ["others-children"] : ["people"]); } catch { /* 下で未検出として出す */ }
  if (!backdrop.isConnected) return;
  const item = (kind === "pc" ? data.pc : kind === "other" ? data["others-children"] : data.people ?? []).find((x) => x.id === id);
  const body = backdrop.querySelector(".tag-popup-body");
  if (item) {
    backdrop.querySelector(".session-popup").setAttribute("aria-label", latexPlainText(item.title));
    body.innerHTML = sessionPopupHtml(kind, item);
  } else {
    body.innerHTML = `<p class="pc-preview-empty">見つかりませんでした。</p>`;
  }
}
document.addEventListener("click", (e) => {
  const btn = e.target.closest?.("[data-session-popup-kind]");
  if (btn) openSessionPopup(btn.dataset.sessionPopupKind, btn.dataset.sessionPopupId, btn);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.querySelector(".session-popup-backdrop")) closeSessionPopup();
  if (e.key === "Escape" && document.querySelector(".person-list-popup-backdrop")) closePersonListPopup();
});

// ---- 人物詳細（D案タブ）／よその子詳細（詳細のみ・一覧なし）----
// 人物: 概要 / よその子 / 記録。よその子: 記録 / 絵 / メモ / 関係PC。
// 関係PCはよその子のプロパティ「出力」に入っているPC。
function relationIds(item, displayField, propNames = []) {
  // Notion側のプロパティ名に末尾空白が付いている場合がある
  // （例：感想・絵・動画の「関係よそPC 」）。空白の有無どちらでも拾う。
  const vals = [item?.display?.[displayField],
    ...propNames.flatMap((n) => [item?.properties?.[n],
      item?.properties?.[`${n} `], item?.properties?.[n.trim()]])];
  for (const v of vals) {
    const ids = asArray(v).map((x) => asString(x).trim()).filter(Boolean);
    if (ids.length) return [...new Set(ids)];
  }
  return [];
}
function itemsByIds(items, ids) {
  const map = new Map((items ?? []).map((x) => [x.id, x]));
  return ids.map((id) => map.get(id)).filter(Boolean);
}
function sortRecordsDesc(items) {
  return [...items].filter((r) => !isHiddenSession(r)).sort((a, b) =>
    sessionDateKey(b.display).localeCompare(sessionDateKey(a.display))
    || String(b.lastEdited || "").localeCompare(String(a.lastEdited || ""))
    || String(a.title || "").localeCompare(String(b.title || ""), "ja"));
}
function sortMemosDesc(items) {
  return [...items].sort((a, b) =>
    asString(b.display?.date).localeCompare(asString(a.display?.date))
    || String(b.lastEdited || "").localeCompare(String(a.lastEdited || ""))
    || String(a.title || "").localeCompare(String(b.title || ""), "ja"));
}
function othersForPerson(data, person) {
  return (data["others-children"] ?? [])
    .filter((o) => relationIds(o, "plIds", ["PL"]).includes(person.id))
    .sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), "ja"));
}
function recordsForPerson(data, person) {
  return sortRecordsDesc((data.records ?? []).filter((r) =>
    relationIds(r, "gmIds", ["GMLIST"]).includes(person.id)
    || relationIds(r, "plIds", ["PLLIST"]).includes(person.id)));
}
// YOU詳細（人物／よその子）の「記録」タブに出す状態（2026-12-25 まる希望）。
// 現行・休止・終幕・停止だけ表示し、予定未定・未設定などは出さない。
// 合計バー等の件数（peopleCounts）は対象外で、表示の絞り込みのみ。
const PERSON_RECORD_STATUSES = new Set(["現行", "休止", "終幕", "停止"]);
function personVisibleRecords(records) {
  return records.filter((r) => PERSON_RECORD_STATUSES.has(sessionStatusOf(r)));
}
function recordsForOther(data, other) {
  const byId = new Map();
  for (const r of itemsByIds(data.records, relationIds(other, "recordIds", ["通過済"]))) byId.set(r.id, r);
  for (const r of data.records ?? []) {
    if (relationIds(r, "otherIds", ["よその子LIST"]).includes(other.id)) byId.set(r.id, r);
  }
  return sortRecordsDesc([...byId.values()]);
}
function memosForOther(data, other) {
  return sortMemosDesc((data.memos ?? []).filter((m) =>
    relationIds(m, "otherIds", ["関係よそPC"]).includes(other.id)));
}
function relatedPcsForOther(data, other) {
  const raw = relationIds(other, "relatedPcIds", ["出力"]);
  const found = itemsByIds(data.pc, raw);
  if (found.length) return found;
  // 「出力」がリレーションでなく名前テキストの場合の代替解決。
  const byName = new Map();
  for (const pc of data.pc ?? []) {
    for (const key of [pc.title, latexPlainText(pc.title)]) {
      const k = String(key ?? "").trim();
      if (k && !byName.has(k)) byName.set(k, pc);
    }
  }
  const out = [];
  for (const token of raw.flatMap((v) => v.split(/\s*(?:、|\/|・|,|，)\s*/)).map((v) => v.trim()).filter(Boolean)) {
    const pc = byName.get(token) ?? byName.get(latexPlainText(token));
    if (pc && !out.includes(pc)) out.push(pc);
  }
  return out;
}
function plForOther(data, other) {
  return itemsByIds(data.people, relationIds(other, "plIds", ["PL"]));
}
function detailTabsHtml(tabs) {
  // tabs: [{label, html}]。既存の talk タブ切り替え（bindTalkTabs）を流用する。
  const btns = tabs.map((t, i) =>
    `<button type="button" class="talk-tab-btn${i === 0 ? " active" : ""}" data-sec="${i}" role="tab" aria-selected="${i === 0 ? "true" : "false"}" tabindex="${i === 0 ? 0 : -1}">${esc(t.label)}${typeof t.count === "number" ? ` <span class="detail-tab-count">${t.count}</span>` : ""}</button>`).join("");
  const secs = tabs.map((t, i) =>
    `<section class="talk-sec${i === 0 ? " active" : ""}" data-sec="${i}" role="tabpanel"${i === 0 ? "" : " hidden"}>${t.html}</section>`).join("");
  return `<div class="talk-tabs-wrap detail-tabs-wrap"><div class="talk-tabs detail-tabs" role="tablist">${btns}</div>${secs}</div>`;
}
function recordTimelineHtml(records, emptyText, opts = {}) {
  if (!records.length) return `<p class="hint">${esc(emptyText)}</p>`;
  return `<div class="session-timeline person-record-timeline">${records.map((r, i) => {
    const d = r.display ?? {};
    const date = sessionCoverDate(d);
    const tags = sessionTagsHtml(d, { hideStatus: true });
    return `<article class="session-timeline-entry person-record-entry" tabindex="0" ${opts.popup ? `data-person-popup-db="records" data-person-popup-id="${esc(r.id)}"` : `data-detail-db="records" data-detail-id="${esc(r.id)}"`}>
      <span class="session-timeline-dot session-timeline-dot--${i % 3}" aria-hidden="true"></span>
      ${date ? `<p class="person-record-date">${esc(date)}</p>` : ""}
      <h3 class="session-timeline-head">${recordTitleHtml(r)}</h3>
      ${tags ? `<div class="session-tags">${tags}</div>` : ""}
    </article>`;
  }).join("")}</div>`;
}
function otherCardHtml(o) {
  const d = o.display ?? {};
  const note = asString(d.note);
  return topImageCard({
    cover: asString(d.coverLocal), name: o.title, chip: "",
    detailDb: "others-children", detailId: o.id,
    hoverHtml: note ? `<p class="update-pc-reading">${richTextHtml(note)}</p>` : "",
  });
}
function pcCardHtml(pc) {
  const d = pc.display ?? {};
  return topImageCard({
    cover: asString(d.coverLocal) || asString(d.iconImage) || asString(d.heroImage),
    coverFallbacks: [d.iconImage, d.heroImage, ...(d.standingImages ?? [])].map(asString).filter(Boolean),
    name: pc.title, chip: asArray(d.system).map(asString).filter(Boolean).join("・"),
    color: pcColor(pc), detailDb: "pc", detailId: pc.id,
    hoverHtml: asString(d.intro) ? `<p class="update-pc-reading">${richTextHtml(asString(d.intro))}</p>` : "",
  });
}

function relatedPcsForPerson(data, person, others, records) {
  const counts = new Map();
  const bump = (pc) => { if (pc) counts.set(pc.id, (counts.get(pc.id) ?? 0) + 1); };
  const pcById = new Map((data.pc ?? []).map((x) => [x.id, x]));
  for (const r of records) for (const id of relationIds(r, "pcIds", ["自PCLIST"])) bump(pcById.get(id));
  for (const o of others) for (const pc of relatedPcsForOther(data, o)) bump(pc);
  return [...counts.entries()]
    .map(([id, n]) => ({ pc: pcById.get(id), n }))
    .filter((x) => x.pc)
    .sort((a, b) => b.n - a.n || String(a.pc.title || "").localeCompare(String(b.pc.title || ""), "ja"))
    .map((x) => x.pc);
}
function memosForPerson(data, person, others) {
  const otherIds = new Set(others.map((o) => o.id));
  return sortMemosDesc((data.memos ?? []).filter((m) =>
    relationIds(m, "peopleIds", ["関係者"]).includes(person.id)
    || relationIds(m, "otherIds", ["関係よそPC"]).some((id) => otherIds.has(id))));
}
// 遊び：ゲーム三昧DBのプロパティ「一緒に遊んだ人」にその人が入っているもの。
// リレーションなら人物ID、名前テキストなら名前一致で判定する。
function gamesForPerson(data, person) {
  const names = new Set([person.title, latexPlainText(person.title)].map((x) => String(x ?? "").trim()).filter(Boolean));
  return [...(data.games ?? [])]
    .filter((g) => relationIds(g, "peopleIds", ["一緒に遊んだ人"])
      .some((v) => v === person.id || names.has(String(v).trim())))
    .sort((a, b) => String(b.display?.date || "").localeCompare(String(a.display?.date || ""))
      || String(b.lastEdited || "").localeCompare(String(a.lastEdited || "")));
}
// 人物アイコンは詳細左・YOU一覧カード・ポップアップで同じものを使う。
// 画像アイコンは円形フレームや背景を付けず、そのままの形で表示する。
// size: "detail"（左カラム）／"card"（名前の横）
function personIconHtml(person, size = "detail") {
  const d = person.display ?? {};
  const initial = [...String(person.title ?? "").trim()][0] ?? "?";
  const tone = [...String(person.title ?? "")].reduce((sum, c) => sum + c.codePointAt(0), 0) % 3;
  const base = size === "card" ? "you-avatar" : "person-detail-icon";
  const imgSrc = asString(d.pageIconLocal) || asString(d.coverLocal);
  if (imgSrc) {
    return `<span class="${base} ${base}--img"><img src="${esc(imgSrc)}" alt="" decoding="async" onerror="this.closest('.${base}').outerHTML='<span class=\\'${base} you-avatar--${tone}\\' aria-hidden=\\'true\\'>${esc(initial)}</span>'"></span>`;
  }
  if (asString(d.pageIconEmoji)) {
    return `<span class="${base} ${base}--emoji" aria-hidden="true">${esc(asString(d.pageIconEmoji))}</span>`;
  }
  // 内蔵アイコン（名前＋色）は画像が無いため、色だけ頭文字に反映する。
  const colorCls = notionColorClass(asString(d.pageIconColor));
  return `<span class="${base} you-avatar--${tone}${colorCls ? ` ${colorCls}` : ""}" aria-hidden="true">${esc(initial)}</span>`;
}
function personGridHtml(cards, emptyText) {
  return cards.length
    ? `<div class="person-list-grid">${cards.join("")}</div>`
    : `<p class="hint">${esc(emptyText)}</p>`;
}
// 人物詳細の1行リスト（伏せ）：日付・タイトル・タグを1行に収め、
// タグはタイトルの右に小さく並べる。長いタイトルは省略表示になる。
function personLineRowHtml({ date, titleHtml, tagsHtml, popupDb, popupId }) {
  return `<article class="person-line-row" tabindex="0" data-person-popup-db="${esc(popupDb)}" data-person-popup-id="${esc(popupId)}">
    ${date ? `<time class="person-line-date">${esc(date)}</time>` : ""}
    <h3 class="person-line-title">${titleHtml}</h3>
    ${tagsHtml ? `<span class="person-line-tags">${tagsHtml}</span>` : ""}
  </article>`;
}
function recordLineRowHtml(r) {
  return personLineRowHtml({
    date: sessionCoverDate(r.display),
    titleHtml: recordTitleHtml(r),
    tagsHtml: r.locked ? "" : sessionTagsHtml(r.display, { hideStatus: true }),
    popupDb: "records", popupId: r.id,
  });
}
// 年ごとに折りたたみ（最新の年だけ開いた状態）。items: [{dateKey, html}]
function personYearListHtml(items, emptyText) {
  if (!items.length) return `<p class="hint">${esc(emptyText)}</p>`;
  const byYear = new Map();
  for (const it of items) {
    const year = /^\d{4}/.test(it.dateKey) ? it.dateKey.slice(0, 4) : "年不明";
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year).push(it);
  }
  const years = [...byYear.keys()].sort((a, b) =>
    (a === "年不明") - (b === "年不明") || b.localeCompare(a));
  return years.map((year, i) => `
    <details class="person-year-block"${i === 0 ? " open" : ""}>
      <summary class="person-year-head">${esc(year)}${year === "年不明" ? "" : "年"} <span class="detail-tab-count">${byYear.get(year).length}</span></summary>
      <div class="person-line-list">${byYear.get(year).map((it) => it.html).join("")}</div>
    </details>`).join("");
}
// 記録：3列グリッド。タイトルと日付は常に見える（ホバーで出る形にしない）。
function recordGridHtml(records) {
  if (!records.length) return `<p class="hint">記録がありません。</p>`;
  return `<div class="person-record-grid">${records.map((r) => {
    const date = sessionCoverDate(r.display);
    const tags = sessionTagsHtml(r.display, { hideStatus: true });
    return `<article class="person-record-card" tabindex="0" data-person-popup-db="records" data-person-popup-id="${esc(r.id)}">
      <time class="person-record-card-date">${esc(date || "日付不明")}</time>
      <h3 class="person-record-card-title">${recordTitleHtml(r)}</h3>
      ${tags ? `<div class="person-record-card-tags">${tags}</div>` : ""}
    </article>`;
  }).join("")}</div>`;
}
// 伏せ：感想・絵・動画DBのワンクッション／鍵付きだけ（壁打ち/TALKは含めない）。
// 記録と同じ1行形式で、年ごとに折りたたむ。
function hiddenYearListHtml(hiddenMemos) {
  const items = hiddenMemos.map((m) => {
    const d = m.display ?? {};
    const date = asString(d.date).slice(0, 10);
    return {
      dateKey: date.replaceAll("/", "-"),
      sortKey: `${date}|${m.lastEdited || ""}`,
      html: personLineRowHtml({
        date: date.replaceAll("-", ".").replaceAll("/", "."),
        titleHtml: lockedTitleHtml(m.title, m.locked),
        tagsHtml: colorBadges(d.genre, d.genreColors) + colorBadges(d.type, d.typeColors),
        popupDb: "memos", popupId: m.id,
      }),
    };
  }).sort((a, b) => b.sortKey.localeCompare(a.sortKey));
  return personYearListHtml(items, "伏せがありません。");
}
// よその子：画像ではなく名前＋最近遊んだ記録（SESSION）。押すと詳細ポップアップ。
function otherRowHtml(data, o) {
  const latest = recordsForOther(data, o)[0];
  const date = latest ? sessionCoverDate(latest.display) : "";
  return `<article class="person-other-row" tabindex="0" data-person-popup-db="others-children" data-person-popup-id="${esc(o.id)}">
    <h3 class="person-other-name">${richTextHtml(o.title)}</h3>
    ${latest
      ? `<span class="person-other-latest"><span class="person-other-latest-title">${recordTitleHtml(latest)}</span>${date ? `<time class="person-other-latest-date">${esc(date)}</time>` : ""}</span>`
      : `<span class="person-other-latest person-other-latest--none">記録なし</span>`}
  </article>`;
}
// 関係PC：BIRTHDAYと同じ丸アイコン＋名前の行。誕生日の代わりに最近のシナリオ。
function relatedPcRowHtml(pc, latest) {
  const d = pc.display ?? {};
  const icon = asString(d.iconImage);
  const color = pcColor(pc);
  const latestTitle = latest
    ? (latest.locked ? `🔒 ${lockedSessionLabel(latest)}` : latexPlainText(latest.title))
    : asString(d.representative);
  return `<article class="birthday-row person-related-pc-row" tabindex="0"${color ? ` style="--pc-color:${esc(color)}"` : ""} data-person-popup-db="pc" data-person-popup-id="${esc(pc.id)}">
    ${icon ? `<img class="birthday-icon" src="${esc(icon)}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">` : `<span class="birthday-icon birthday-icon--none" aria-hidden="true"></span>`}
    <span class="birthday-name">${richTextHtml(pc.title)}</span>
    ${latestTitle ? `<span class="person-related-pc-latest" title="${esc(latestTitle)}">${richTextHtml(latestTitle)}</span>` : ""}
  </article>`;
}
// YOU詳細「遊び」はタイトルと日時だけ（2026-12-18 まる指定）。
// ゲーム名等の追加情報は出さず、押すと従来通りポップアップを開く。
function gameCardHtml(g) {
  const d = g.display ?? {};
  return personLineRowHtml({
    date: asString(d.date).slice(0, 10).replaceAll("-", "."),
    titleHtml: richTextHtml(g.title),
    tagsHtml: "",
    popupDb: "games", popupId: g.id,
  });
}
let personPopupReturnFocus = null;
function closePersonListPopup() {
  document.querySelector(".person-list-popup-backdrop")?.remove();
  document.body.classList.remove("tag-popup-open");
  personPopupReturnFocus?.focus?.();
  personPopupReturnFocus = null;
}
async function openPersonListPopup(db, id, trigger) {
  if (db === "pc") { openSessionPopup("pc", id, trigger); return; }
  if (db === "games") { openPlayPopup(id, trigger); return; }
  closePersonListPopup();
  personPopupReturnFocus = trigger ?? null;
  // 紐づけ先の名前解決に必要なデータを揃えてから見出しを作る。
  try {
    if (db === "memos") await ensureData(["pc", "records", "others-children", "people", "works", "talk"]);
    else if (db === "records") await ensureData(["pc", "people", "memos"]);
    else if (db === "others-children") await ensureData(["others-children", "people", "records", "memos", "pc"]);
    else if (["people", "works"].includes(db)) await ensureData([db]);
  } catch { /* 未取得なら下で未検出として出す */ }
  const item = (data[db] ?? []).find((x) => x.id === id);
  if (!item) return;
  let headHtml = "";
  let footDb = db;
  if (db === "records" || db === "memos") {
    headHtml = detailHeadHtml(data, db, item);
  } else if (db === "others-children") {
    // よその子は要約でなく、詳細ページそのものをポップアップで開く。
    headHtml = otherDetailHtml(data, item, { bodySlotId: "popup-detail-body" });
  } else if (db === "people") {
    headHtml = `<div class="session-popup-person">${personIconHtml(item, "card")}<h3 class="tag-preview-name">${richTextHtml(item.title)}</h3></div>`;
  } else if (db === "works") {
    const d = item.display ?? {};
    headHtml = `${asString(d.coverLocal) ? `<div class="session-popup-cover"><img src="${esc(asString(d.coverLocal))}" alt="" decoding="async" onerror="this.closest('.session-popup-cover').remove()"></div>` : ""}
      <h3 class="tag-preview-name">${richTextHtml(item.title)}</h3>
      ${asArray(d.kind).length ? `<div class="badge-row">${colorBadges(d.kind, d.kindColors)}</div>` : ""}`;
  } else if (db === "talk") {
    const d = item.display ?? {};
    headHtml = `<h3 class="tag-preview-name">${lockedTitleHtml(latexPlainText(item.title) || `${asString(d.genre)} ${asString(d.date)}`, item.locked)}</h3>
      <div class="badge-row">${colorBadges(d.genre, d.genreColor)}</div>`;
    footDb = "memo";
  }
  const backdrop = document.createElement("div");
  backdrop.className = "tag-popup-backdrop person-list-popup-backdrop";
  // よその子は詳細ページそのもの（左カラム＋右タブ）を入れるので、
  // 通常ポップアップ幅（620px）だと右カラムが潰れる。広い幅の
  // .other-detail-popup を付ける（付け忘れると記録3列が押し込まれる）。
  backdrop.innerHTML = `<div class="tag-popup play-popup${db === "others-children" ? " other-detail-popup" : ""}" role="dialog" aria-modal="true" aria-label="${esc(latexPlainText(item.title))}">
    <button type="button" class="tag-popup-close" aria-label="閉じる">×</button>
    <div class="tag-popup-body">
      ${headHtml}
      <div class="play-popup-flow detail-body"></div>
      ${db === "works" ? "" : `<p class="tag-popup-foot"><a href="#${esc(footDb)}/${esc(item.id)}" data-person-popup-close>詳細を見る →</a></p>`}
    </div></div>`;
  document.body.appendChild(backdrop);
  document.body.classList.add("tag-popup-open");
  backdrop.querySelector(".tag-popup-close").focus();
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest?.(".tag-popup-close, [data-person-popup-close], .person-pl-link"))
      closePersonListPopup();
  });
  const flowBox = backdrop.querySelector(".play-popup-flow");
  if (item.locked) {
    flowBox.innerHTML = DETAIL_ONLY
      ? `<p class="hint">🔒 合言葉付きです。</p>`
      : `<p class="hint">🔒 合言葉付きです。詳細ページで開いてください。</p>`;
    return;
  }
  if (item.cushion) {
    flowBox.innerHTML = `${warningImageHtml(item.display?.warningImage)}<p class="hint">閲覧注意の内容です。${DETAIL_ONLY ? "" : "詳細ページで表示してください。"}</p>`;
    return;
  }
  if (db === "works") return; // 作品は見出し（名前・種類）だけ
  if (db === "others-children") {
    // 本文は詳細の「メモ」タブ内スロットへ（詳細ページと同じ扱い）。
    const slot = backdrop.querySelector("#popup-detail-body");
    try {
      const r = await fetch(`data/detail/${db}/${id}.json`, { cache: "no-cache" });
      if (!r.ok) throw new Error(String(r.status));
      const detail = await r.json();
      if (!backdrop.isConnected || !slot) return;
      const flow = Array.isArray(detail?.flow) ? detail.flow : [];
      slot.innerHTML = flow.length
        ? `<div class="memo-body-card">${talkFlowHtml(flow)}</div>`
        : `<p class="hint">本文がありません。</p>`;
    } catch {
      if (backdrop.isConnected && slot)
        slot.innerHTML = `<p class="hint">本文はまだ取得されていません。</p>`;
    }
    return;
  }
  if (db === "talk") {
    const d = item.display ?? {};
    const flow = Array.isArray(d.flow) ? d.flow
      : Array.isArray(d.sections) ? talkLegacyFlow(d.sections) : [];
    flowBox.innerHTML = flow.length ? talkFlowHtml(flow, { notionImages: true, notionTabA: true })
      : asString(d.text) ? `<p class="talk-text">${richTextHtml(asString(d.text))}</p>` : "";
    return;
  }
  try {
    const r = await fetch(`data/detail/${db}/${id}.json`, { cache: "no-cache" });
    if (!r.ok || !backdrop.isConnected) return;
    const detail = await r.json();
    const flow = Array.isArray(detail?.flow) ? detail.flow : [];
    if (!backdrop.isConnected) return;
    flowBox.innerHTML = flow.length
      ? (db === "records" ? sessionDetailBodyHtml(flow, id) : talkFlowHtml(flow, { notionImages: db === "memos", speechBubble: db === "memos", notionTabA: db === "memos", talkEmbed: db === "memos" }))
      : `<p class="hint">本文がありません。</p>`;
  } catch { /* 本文未取得なら見出しだけ */ }
}
function personDetailHtml(data, person) {
  const d = person.display ?? {};
  // メンツユさんだけゲーミングカラーA案（2026-12-29 まる選択）。
  // 名前一致でなくページIDで判定し、他人のページへ広げない。
  const gaming = person.id === "18197533-5d7b-80fd-8928-ee23ce4ac330";
  // 背景アイコン（端っこモチーフ）置き換え用（2026-12-29 まる希望）。
  // Notionで個別設定されたアイコンだけを渡す：画像・カスタム絵文字・
  // 個別内蔵アイコンは pageIconLocal、絵文字は pageIconEmoji に入る。
  // 193件共通の既定内蔵アイコンは同期が pageIconLocal を付けないため
  // ここでも空になり、背景は今まで通りのモチーフのままになる。
  // カバー画像（coverLocal）はアイコンではないので使わない。
  const bgIcon = asString(d.pageIconLocal);
  const bgEmoji = bgIcon ? "" : asString(d.pageIconEmoji);
  const others = othersForPerson(data, person);
  const records = recordsForPerson(data, person);
  const relatedPcs = relatedPcsForPerson(data, person, others, records);
  const memos = memosForPerson(data, person, others);
  const illusts = memos.filter((m) => memoIsImage(m) && !m.cushion && !m.locked);
  const hiddenMemos = memos.filter((m) => m.cushion || m.locked);
  const games = gamesForPerson(data, person);
  const chips = colorBadges(d.group, d.groupColors) + colorBadges(d.relation, d.relationColors);
  // 概要タブは無くし、概要（合計バー＋本文）は左の名前の下にそのまま置く。
  const overview = `<div class="person-summary">${youCardHtml(person, { hideRelation: true, hideHead: true, countsTooltip: true })}
    <div class="detail-body-slot" id="detail-body"><p class="hint">本文を読み込んでいます…</p></div></div>`;
  // 関係PCの最近のシナリオ：この人との記録を優先し、無ければそのPCの最新記録。
  const latestByPc = new Map();
  for (const r of records) {
    for (const id of relationIds(r, "pcIds", ["自PCLIST"])) {
      if (!latestByPc.has(id)) latestByPc.set(id, r);
    }
  }
  for (const pc of relatedPcs) {
    if (latestByPc.has(pc.id)) continue;
    const own = sortRecordsDesc((data.records ?? []).filter((r) =>
      relationIds(r, "pcIds", ["自PCLIST"]).includes(pc.id)));
    if (own.length) latestByPc.set(pc.id, own[0]);
  }
  // よその子は最近遊んだ順（記録が無い子は後ろ、名前順）。
  const othersSorted = others
    .map((o) => ({ o, latest: recordsForOther(data, o)[0] ?? null }))
    .sort((a, b) =>
      sessionDateKey(b.latest?.display).localeCompare(sessionDateKey(a.latest?.display))
      || String(a.o.title || "").localeCompare(String(b.o.title || ""), "ja"));
  const tabs = [
    { label: "よその子",
      html: othersSorted.length
        ? `<div class="person-other-list">${othersSorted.map(({ o }) => otherRowHtml(data, o)).join("")}</div>`
        : `<p class="hint">よその子がいません。</p>` },
    { label: "記録", html: recordGridHtml(personVisibleRecords(records)) },
    { label: "関係PC",
      html: relatedPcs.length
        ? `<div class="person-related-pc-list">${relatedPcs.map((pc) => relatedPcRowHtml(pc, latestByPc.get(pc.id))).join("")}</div>`
        : `<p class="hint">関係PCがいません。</p>` },
    { label: "伏せ", html: hiddenYearListHtml(hiddenMemos) },
    { label: "絵",
      html: personGridHtml(illusts.map((m) => memoImageCardHtml(m, true, { popup: true })), "絵がありません。") },
    { label: "遊び",
      html: games.length
        ? `<div class="person-line-list">${games.map(gameCardHtml).join("")}</div>`
        : `<p class="hint">遊びがありません。</p>` },
  ];
  const btns = tabs.map((t, i) =>
    `<button type="button" class="talk-tab-btn${i === 0 ? " active" : ""}" data-sec="${i}" role="tab" aria-selected="${i === 0 ? "true" : "false"}" tabindex="${i === 0 ? 0 : -1}">${esc(t.label)}</button>`).join("");
  const secs = tabs.map((t, i) =>
    `<section class="talk-sec person-detail-sec${i === 0 ? " active" : ""}" data-sec="${i}" role="tabpanel"${i === 0 ? "" : " hidden"}>${t.html}</section>`).join("");
  return `<div class="person-detail-layout talk-tabs-wrap person-tabs-wrap${gaming ? " person-detail-layout--gaming" : ""}"${bgIcon ? ` data-person-bg-icon="${esc(bgIcon)}"` : ""}${bgEmoji ? ` data-person-bg-emoji="${esc(bgEmoji)}"` : ""}>
    <aside class="person-detail-side detail-tabs person-tabs">
      <div class="person-detail-head">
        ${personIconHtml(person)}
        ${chips ? `<div class="person-detail-tags">${chips}</div>` : ""}
      </div>
      <h2 class="detail-title person-detail-title">${richTextHtml(person.title)}</h2>
      ${overview}
      <div class="person-tab-grid" role="tablist" aria-label="人物詳細の切り替え">${btns}</div>
    </aside>
    <div class="person-detail-main">${secs}</div>
  </div>`;
}
function otherDetailHtml(data, other, opts = {}) {
  const d = other.display ?? {};
  const records = recordsForOther(data, other);
  const memos = memosForOther(data, other);
  // 絵／メモの振り分けは「絵～？」チェックだけで決める。
  // 文字列 "false" 等を真と誤判定しない（memoIsImage）。
  const illusts = memos.filter((m) => memoIsImage(m));
  const memoItems = memos.filter((m) => !memoIsImage(m));
  const relatedPcs = relatedPcsForOther(data, other);
  const pls = plForOther(data, other);
  const cover = asString(d.coverLocal);
  const initial = [...String(other.title ?? "").trim()][0] ?? "?";
  const rows = [
    ["PL", pls.length
      ? pls.map((p) => `<a class="person-pl-link" href="#people/${esc(p.id)}">${richTextHtml(p.title)}</a>`).join('<span class="session-name-sep">、</span>')
      : ""],
    ["記録", personVisibleRecords(records).length ? `${personVisibleRecords(records).length} 件` : ""],
  ].filter(([, v]) => v).map(([label, v]) =>
    `<div class="session-detail-row"><span class="session-detail-row-label">${esc(label)}</span><span class="session-detail-row-value">${v}</span></div>`).join("");
  // 関係PCの最近のシナリオ：この子との記録を優先し、無ければそのPCの最新記録。
  const latestByPc = new Map();
  for (const r of records) {
    for (const id of relationIds(r, "pcIds", ["自PCLIST"])) {
      if (!latestByPc.has(id)) latestByPc.set(id, r);
    }
  }
  for (const pc of relatedPcs) {
    if (latestByPc.has(pc.id)) continue;
    const own = sortRecordsDesc((data.records ?? []).filter((r) =>
      relationIds(r, "pcIds", ["自PCLIST"]).includes(pc.id)));
    if (own.length) latestByPc.set(pc.id, own[0]);
  }
  const bodySlotId = opts.bodySlotId || "detail-body";
  // 各タブの表示はYOU詳細と同じ部品を使う：
  // 記録＝画像なし3列グリッド（タイトル＋日付常時表示）、
  // 絵＝YOU「絵」と同じカードグリッド、メモ＝テキストカードグリッド、
  // 関係PC＝BIRTHDAY風2列。件数数字はYOUと同じく出さない。
  const memoHtml = `${personGridHtml(
      memoItems.map((m) => memoTextCardHtml(m, { popup: true, withMeta: true })), "メモがありません。")}
    <div class="detail-body-slot" id="${esc(bodySlotId)}"><p class="hint">本文を読み込んでいます…</p></div>`;
  const tabs = detailTabsHtml([
    { label: "記録", html: recordGridHtml(personVisibleRecords(records)) },
    { label: "絵", html: personGridHtml(
      illusts.map((m) => memoImageCardHtml(m, true, { popup: true })), "絵がありません。") },
    { label: "メモ", html: memoHtml },
    { label: "関係PC", html: relatedPcs.length
      ? `<div class="person-related-pc-list">${relatedPcs.map((pc) => relatedPcRowHtml(pc, latestByPc.get(pc.id))).join("")}</div>`
      : `<p class="hint">関係PCがいません。</p>` },
  ]);
  return `<div class="person-detail-layout">
    <aside class="person-detail-side">
      ${cover
        ? `<div class="person-detail-cover person-detail-cover--other"><img class="zoomable" src="${esc(cover)}" title="クリックで拡大" alt="" decoding="async" onerror="this.closest('.person-detail-cover').remove()"></div>`
        : `<div class="person-detail-avatar" aria-hidden="true">${esc(initial)}</div>`}
      <h2 class="detail-title person-detail-title">${richTextHtml(other.title)}</h2>
      ${asString(d.note) ? `<p class="detail-sub">${richTextHtml(asString(d.note))}</p>` : ""}
      ${rows ? `<div class="session-detail-rows">${rows}</div>` : ""}
    </aside>
    <div class="person-detail-main">${tabs}</div>
  </div>`;
}

function detailHeadHtml(data, db, item) {
  const d = item.display ?? {};
  const props = item.properties ?? {};
  let cover = "";
  let badges = "";
  let rows = [];
  let sub = "";
  if (db === "pc") {
    cover = asString(d.coverLocal);
    badges = colorBadges(d.system, d.systemColors) + colorBadges(d.status, d.statusColors);
    sub = asString(d.reading);
    rows = [
      ["一言紹介", asString(d.intro)],
      ["性別", asString(d.gender)],
      ["種族", asArray(d.species).join("・")],
      ["誕生日", asString(d.birthdayLabel) || asString(d.birthdayFree)],
      ["直近稼働", asString(d.lastPlayed)],
      ["最終更新日時", pcUpdateDate(item)],
      ["整列", Number.isNaN(pcSortValue(item)) ? "" : String(pcSortValue(item))],
    ];
  } else if (db === "records") {
    cover = item.locked ? "" : asString(d.firstImageLocal);
    badges = item.locked ? "" : sessionTagsHtml(d);
    sub = formatSessionDate(d);
    const pcById = new Map((data.pc ?? []).map((p) => [p.id, p.title]));
    const peopleById = new Map((data.people ?? []).map((p) => [p.id, p.title]));
    const { gm, pl, pc } = sessionPeople(item, pcById, peopleById);
    // 合言葉付き記録は日付とPCだけ（GM/PLは伏せる）。
    rows = item.locked ? [["PC", pc]] : [["GM", gm], ["PL", pl], ["PC", pc]];
  } else {
    // ワンクッション／鍵付きは元カバーを出さず、警告画像があればそれを出す。
    cover = memoThumbSrc(item).src;
    badges = memoTypeLabels(item)
      + colorBadges(d.genre, d.genreColors) + colorBadges(d.type, d.typeColors);
    sub = asString(d.date) || jstDate(item.lastEdited);
    rows = [];
  }
  const color = db === "pc" ? pcColor(item) : "";
  const style = color ? ` style="--pc-color:${esc(color)}"` : "";
  const rowsHtml = rows.filter(([, v]) => v).map(([label, v]) =>
    `<div class="detail-row"><span class="detail-row-label">${esc(label)}</span><span>${richTextHtml(v)}</span></div>`).join("");
  return `
    ${cover ? `<div class="detail-cover"${style}><img${item.cushion || item.locked ? "" : ` class="zoomable" title="クリックで拡大"`} src="${esc(cover)}" alt="" decoding="async" onerror="this.closest('.detail-cover').remove()"></div>` : ""}
    <h2 class="detail-title">${db === "records" && item.locked ? lockedSessionTitleHtml(item) : lockedTitleHtml(item.title, item.locked)}</h2>
    ${sub && !(db === "records" && item.locked) ? `<p class="detail-sub">${richTextHtml(sub)}</p>` : ""}
    ${badges ? `<div class="badge-row">${badges}</div>` : ""}
    ${rowsHtml ? `<div class="detail-rows">${rowsHtml}</div>` : ""}`;
}

async function showDetail(data, db, id) {
  const panel = document.getElementById("tab-detail");
  const box = document.getElementById("detail");
  if (!panel || !box) return;
  for (const t of TABS) {
    const p = document.getElementById(`tab-${t}`);
    if (p) p.classList.remove("active");
  }
  panel.classList.add("active");
  document.querySelectorAll(".nav a, .side-nav a").forEach((a) => {
    a.classList.toggle("active", a.dataset.tab === DETAIL_PARENT_TAB[db]);
  });
  window.scrollTo(0, 0);
  const seq = ++detailRequestSeq;
  // 本文JSON取得前は骨組みだけ先に出る。鍵・クッション判定が
  // 確定するまでリアクション取得を始めないよう印を付ける
  // （reactions.js がこの印の間は付けない）。
  box.dataset.detailPending = "1";
  const item = (data[db] ?? []).find((i) => i.id === id);
  const shareIcon = `<svg class="share-copy-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="12" r="3" fill="currentColor" stroke="none"/><circle cx="18" cy="5" r="3" fill="currentColor" stroke="none"/><circle cx="18" cy="19" r="3" fill="currentColor" stroke="none"/><path d="M8.6 10.6 15.4 6.4M8.6 13.4l6.8 4.2"/></svg><svg class="share-copy-check" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5 9.5 18 20 6"/></svg>`;
  // 詳細だけ表示では一覧へも共有ボタン類も出さない
  // （通常共有URLが残ると本体へ入れてしまうため）。
  const back = DETAIL_ONLY ? "" : `<p class="detail-back"><button type="button" class="lock-btn" data-detail-back="${esc(DETAIL_PARENT_TAB[db])}">← 一覧へ</button><button type="button" class="share-copy-btn" data-share-db="${esc(db)}" data-share-id="${esc(id)}" aria-label="共有URLをコピー" data-tooltip="共有URLをコピー">${shareIcon}<span class="share-copy-live" aria-live="polite"></span></button><button type="button" class="share-copy-btn share-copy-btn--only" data-share-db="${esc(db)}" data-share-id="${esc(id)}" data-share-only="1" aria-label="詳細だけ共有URLをコピー" data-tooltip="詳細だけ共有URLをコピー">${shareIcon}<span class="share-copy-label">詳細だけ</span><span class="share-copy-live" aria-live="polite"></span></button></p>`;
  if (!item || (item.locked && db !== "memos" && db !== "records")) {
    document.title = SITE_TITLE;
    box.classList.remove("pc-detail", "memo-detail", "session-detail", "person-detail");
    box.innerHTML = `${back}<p class="hint">このページは表示できません。</p>`;
    delete box.dataset.detailPending;
    return;
  }
  document.title = db === "records" && item.locked
    ? SITE_TITLE
    : `${latexPlainText(item.title)} — ${SITE_TITLE}`;
  box.classList.toggle("pc-detail", db === "pc");
  box.classList.toggle("memo-detail", db === "memos");
  box.classList.toggle("session-detail", db === "records");
  box.classList.toggle("person-detail", db === "people" || db === "others-children");
  if (db === "pc") {
    box.innerHTML = `${back}<div id="pc-head">${pcDetailHeadHtml(data, item, null)}</div><div class="detail-body" id="detail-body"></div>`;
  } else if (db === "memos") {
    // B案2カラム：左にタイトル・情報、右に本文。
    // 本文画像は種類を問わず Notion の順序のまま右側本文に出し、
    // 左の代表画像はカバーが本文に無い絵のときだけ置く。
    // ワンクッション／パスワード付きでは
    // 開くまで左の画像枠も本文も空のまま。
    box.innerHTML = `${back}<div class="memo-detail-layout">
      <aside class="memo-detail-side"><div id="memo-head"><div id="memo-hero-slot"></div>${memoDetailHeadHtml(data, item, "", { hideHero: true })}</div></aside>
      <div class="memo-detail-main detail-body" id="detail-body"></div>
    </div>`;
  } else if (db === "records") {
    // E案2カラム：左にカバー・タイトル・情報（固定表示）、
    // 右にタブブロック区切りのタイムライン本文。
    box.innerHTML = `${back}<div class="session-detail-layout">
      <aside class="session-detail-side" id="session-head">${sessionDetailHeadHtml(data, item)}</aside>
      <div class="session-detail-main detail-body" id="detail-body"></div>
    </div>`;
  } else if (db === "people") {
    box.innerHTML = `${back}${personDetailHtml(data, item)}`;
  } else if (db === "others-children") {
    box.innerHTML = `${back}${otherDetailHtml(data, item)}`;
  } else {
    box.innerHTML = `${back}${detailHeadHtml(data, db, item)}<div class="detail-body" id="detail-body"></div>`;
  }
  const bodyBox = document.getElementById("detail-body");
  try {
    const r = await fetch(`data/detail/${db}/${id}.json`, { cache: "no-cache" });
    if (seq !== detailRequestSeq) return; // 別のページへ移動済み
    if (!r.ok) throw new Error(String(r.status));
    const detail = await r.json();
    if (seq !== detailRequestSeq) return;
    const flow = Array.isArray(detail?.flow) ? detail.flow : [];
    if (db === "pc") {
      const parts = pcBodyParts(flow, item);
      document.getElementById("pc-head").innerHTML = pcDetailHeadHtml(data, item, parts);
      initPcQuoteRotation(document.getElementById("pc-head"));
      const color = pcColor(item);
      if (color) bodyBox.style.setProperty("--pc-color", color);
      else bodyBox.style.removeProperty("--pc-color");
      bodyBox.innerHTML = (parts.rest.length || detail?.childRows)
        ? pcUnifiedBodyHtml(parts.rest, item, detail?.childRows) : "";
      pcUniFitDesc(bodyBox);
    } else if (db === "memos") {
      const renderMemoBody = (flowArg, coverOverride = "") => {
        const d = item.display ?? {};
        const cover = coverOverride || asString(d.coverLocal);
        if (memoIsImage(item)) {
          // ILLUST は1枚目を左カラムへ抜き出さず、本文の順序のまま
          // 右側に出す。カバーが本文に無い絵のときだけ、失わないよう
          // 右側本文の先頭へ入れる（照合済みで一致が無い場合と、
          // 本文に画像が無い場合。旧データで本文画像があるときは
          // 従来通りカバー＝本文の絵とみなして重複させない）。
          const matched = Object.hasOwn(d, "coverBodySrc") ? asString(d.coverBodySrc) : "";
          const coverInBody = matched
            ? Boolean(findFlowImage(flowArg, matched))
            : flowImageSrcs(flowArg).length > 0;
          const flowForBody = cover && !coverInBody
            ? [{ type: "image", src: cover }, ...(flowArg ?? [])]
            : (flowArg ?? []);
          const bodyHtml = flowForBody.length ? talkFlowHtml(flowForBody, { notionImages: true, speechBubble: true, notionTabA: true, talkEmbed: true }) : "";
          return {
            hero: "",
            main: `${externalLinkHtml(item)}${bodyHtml ? `<div class="memo-body-card">${bodyHtml}</div>` : ""}`,
          };
        }
        const bodyFlow = memoBodyFlow(flowArg);
        const bodyHtml = bodyFlow.length ? talkFlowHtml(bodyFlow, { notionImages: true, speechBubble: true, notionTabA: true, talkEmbed: true }) : "";
        return {
          hero: memoHeroHtml(memoCoverHero(d, cover, flowArg)),
          main: `${externalLinkHtml(item)}${bodyHtml ? `<div class="memo-body-card">${bodyHtml}</div>` : ""}`,
        };
      };
      const putMemoHero = (hero) => {
        const slot = document.getElementById("memo-hero-slot");
        if (slot) slot.innerHTML = hero;
      };
      if (detail?.encrypted) {
        bodyBox.innerHTML = `${warningImageHtml(item.display?.warningImage)}<form class="lock-form" id="memo-lock-form">
          <label>合言葉 <input type="text" class="lock-password-input" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="合言葉を入力" required></label>
          ${lockHintHtml(item.display?.hint)}
          <button type="submit" class="lock-btn">開く</button>
          <p class="lock-error" hidden>違うよー！</p>
        </form>`;
        bodyBox.querySelector("#memo-lock-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const input = e.target.querySelector("input");
          const err = e.target.querySelector(".lock-error");
          try {
            const payload = await decryptPayload(detail.encrypted, input.value);
            if (seq !== detailRequestSeq) return;
            const rendered = renderMemoBody(payload.flow ?? [], payload.cover ?? "");
            putMemoHero(rendered.hero);
            bodyBox.innerHTML = rendered.main;
          } catch { err.hidden = false; }
        });
      } else if (item.locked) {
        bodyBox.innerHTML = "";
      } else {
        const rendered = renderMemoBody(flow);
        if (item.cushion) {
          // 代表画像もワンクッションの中に入れる。MEMO・MOVIE は
          // 開いたら左カラムへ移し、ILLUST は右側本文に残る。
          const gated = `${rendered.hero ? `<div data-memo-hero>${rendered.hero}</div>` : ""}${rendered.main}`;
          bodyBox.innerHTML = cushionGateHtml(gated, item.display?.warningImage, { imageReveal: true });
        } else {
          putMemoHero(rendered.hero);
          bodyBox.innerHTML = rendered.main;
        }
      }
    } else if (db === "records") {
      const unlocked = unlockedRecords.get(id);
      if (detail?.logEncrypted) sessionLogEncById.set(id, detail.logEncrypted);
      if (unlocked?.logEncrypted) sessionLogEncById.set(id, unlocked.logEncrypted);
      if (unlocked && !item.locked) {
        bodyBox.innerHTML = sessionDetailBodyHtml(unlocked.flow ?? [], id);
        bindSessionLogButton(id, bodyBox, bodyBox.innerHTML);
      } else if (detail?.encrypted) {
        bodyBox.innerHTML = `<form class="lock-form" id="session-lock-form">
          <label>合言葉 <input type="text" class="lock-password-input" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="合言葉を入力" required></label>
          ${lockHintHtml(item.display?.hint)}
          <button type="submit" class="lock-btn">開く</button>
          <p class="lock-error" hidden>違うよー！</p>
        </form>`;
        bodyBox.querySelector("#session-lock-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const input = e.target.querySelector("input");
          const err = e.target.querySelector(".lock-error");
          try {
            const payload = await decryptPayload(detail.encrypted, input.value);
            if (seq !== detailRequestSeq) return;
            applyUnlockedRecord(item, payload);
            if (payload.logEncrypted) sessionLogEncById.set(id, payload.logEncrypted);
            document.title = `${latexPlainText(item.title)} — ${SITE_TITLE}`;
            const head = document.getElementById("session-head");
            if (head) head.innerHTML = sessionDetailHeadHtml(data, item);
            bodyBox.innerHTML = sessionDetailBodyHtml(payload.flow ?? [], id);
            bindSessionLogButton(id, bodyBox, bodyBox.innerHTML);
          } catch { err.hidden = false; }
        });
      } else if (item.locked) {
        bodyBox.innerHTML = `<p class="hint">🔒 合言葉付きです。</p>`;
      } else {
        bodyBox.innerHTML = sessionDetailBodyHtml(flow, id);
        bindSessionLogButton(id, bodyBox, bodyBox.innerHTML);
      }
    } else if (db === "people" || db === "others-children") {
      // 本文は人物の「概要」／よその子の「メモ」タブ内に入れる。
      // 取得済みで本文が空（Notion側が空ページ）の場合は、未取得と
      // 区別できるよう空であることを出す。人物・よその子は
      // プロパティだけの空ページが多く、空白だと未表示に見えるため。
      if (bodyBox) bodyBox.innerHTML = flow.length
        ? `<div class="memo-body-card">${talkFlowHtml(flow, { notionImages: true })}</div>`
        : `<p class="hint">本文がありません。</p>`;
    } else {
      bodyBox.innerHTML = flow.length ? talkFlowHtml(flow, { notionImages: true }) : "";
    }
  } catch {
    if (seq !== detailRequestSeq) return;
    const slot = document.getElementById("memo-hero-slot");
    const isIllust = db === "memos" && memoIsImage(item);
    if (slot && db === "memos" && !isIllust && !item.cushion && !item.locked)
      slot.innerHTML = memoHeroHtml(asString(item.display?.coverLocal));
    const externalHtml = db === "memos" ? externalLinkHtml(item) : "";
    // ILLUST で本文が取れないときも、カバーは左でなく右側本文へ出す。
    const illustCoverHtml = isIllust && !item.cushion && !item.locked && !externalHtml
      ? memoHeroHtml(asString(item.display?.coverLocal)) : "";
    bodyBox.innerHTML = externalHtml
      ? (item.cushion ? cushionGateHtml(externalHtml, item.display?.warningImage, { imageReveal: true }) : externalHtml)
      : `${illustCoverHtml ? `<div class="memo-body-card">${illustCoverHtml}</div>` : ""}<p class="hint">本文はまだ取得されていません。</p>`;
  } finally {
    // 鍵・クッションの判定が確定した時点で印を外す
    // （別の詳細へ移動済みなら、その描画の印は触らない）。
    if (seq === detailRequestSeq) delete box.dataset.detailPending;
  }
}

// 同じページ（詳細／表示中タブ）内の拡大可能画像を、重複 src を除いて集める。
function lightboxGallery(target) {
  // PC詳細の立ち絵を拡大したときは、表示中の1枚だけが zoomable なため
  // そのままだと拡大表示で ←→ が効かない。立ち絵全部を順番通りに
  // ギャラリーへ入れ、拡大表示の切り替えと選択を同期できるよう
  // スタックも返す。
  const illustStack = target.closest?.(".pc-illust-stack");
  if (illustStack) {
    const cards = [...illustStack.querySelectorAll(".illust-card")];
    const list = cards
      .map((card) => card.querySelector("img"))
      .map((el) => el?.currentSrc || el?.src || "")
      .filter(Boolean);
    if (list.length > 1) {
      const cardIndex = cards.indexOf(target.closest(".illust-card"));
      const index = cardIndex >= 0 && cardIndex < list.length
        ? cardIndex : Math.max(0, list.indexOf(target.currentSrc || target.src));
      return { list, index, illustStack };
    }
  }
  const scope = target.closest?.("#detail")
    || target.closest?.(".tab-panel.active, section.active")
    || document;
  const seen = new Set();
  const list = [];
  for (const el of scope.querySelectorAll("img.zoomable")) {
    // 関係欄アイコンは拡大対象に含めない（念のための二重ガード）。
    if (el.dataset.noZoom || el.closest(".rel-icon, .pc-uni-panel--relation")) continue;
    const src = el.currentSrc || el.src;
    if (!src || seen.has(src)) continue;
    if (el.closest("[hidden]")) continue;
    const closed = el.closest("details:not([open])");
    if (closed && !el.closest("summary")) continue;
    if (!el.getClientRects().length) continue;
    seen.add(src);
    list.push(src);
  }
  const cur = target.currentSrc || target.src;
  if (cur && !list.includes(cur)) list.unshift(cur);
  return { list, index: Math.max(0, list.indexOf(cur)) };
}

function bindLightbox() {
  if (document.getElementById("lightbox")) return;
  const box = document.createElement("dialog");
  box.id = "lightbox";
  box.className = "lightbox";
  box.setAttribute("aria-label", "画像の拡大表示");
  box.innerHTML = `<button type="button" class="lightbox-close" aria-label="閉じる">×</button>`
    + `<button type="button" class="lightbox-nav lightbox-prev" aria-label="前の画像">‹</button>`
    + `<button type="button" class="lightbox-nav lightbox-next" aria-label="次の画像">›</button>`
    + `<p class="lightbox-count" aria-live="polite"></p>`
    + `<div class="lightbox-scroll"><img class="lightbox-img" alt="" title="クリックで原寸／画面に合わせる" decoding="async"></div>`;
  document.body.appendChild(box);
  const img = box.querySelector(".lightbox-img");
  const prevBtn = box.querySelector(".lightbox-prev");
  const nextBtn = box.querySelector(".lightbox-next");
  const count = box.querySelector(".lightbox-count");
  let gallery = [];
  let index = 0;
  let illustStack = null;
  const show = () => {
    img.classList.remove("lightbox-img--actual");
    img.src = gallery[index] ?? "";
    const multi = gallery.length > 1;
    prevBtn.hidden = nextBtn.hidden = count.hidden = !multi;
    count.textContent = multi ? `${index + 1} / ${gallery.length}` : "";
    box.querySelector(".lightbox-scroll").scrollTo(0, 0);
  };
  const step = (dir) => {
    if (gallery.length < 2) return;
    index = (index + dir + gallery.length) % gallery.length;
    // 立ち絵の拡大表示では、閉じた後も同じ絵が選ばれているよう同期する。
    if (illustStack?.isConnected && typeof pcIllustSelect === "function")
      pcIllustSelect(illustStack, index);
    show();
  };
  const close = () => {
    if (box.open) box.close();
    img.removeAttribute("src");
    gallery = [];
    illustStack = null;
    document.body.classList.remove("lightbox-open");
  };
  const open = (target) => {
    ({ list: gallery, index, illustStack = null } = lightboxGallery(target));
    if (!gallery.length) return;
    show();
    if (!box.open) box.showModal();
    document.body.classList.add("lightbox-open");
    box.querySelector(".lightbox-close").focus();
  };
  prevBtn.addEventListener("click", (e) => { e.stopPropagation(); step(-1); });
  nextBtn.addEventListener("click", (e) => { e.stopPropagation(); step(1); });
  document.addEventListener("click", (e) => {
    if (box.open && box.contains(e.target)) {
      // 画像クリックは原寸⇔画面に合わせる切り替え。閉じるのは×と外側だけ。
      if (e.target === img) {
        const scroller = box.querySelector(".lightbox-scroll");
        const rect = img.getBoundingClientRect();
        const rx = rect.width ? (e.clientX - rect.left) / rect.width : .5;
        const ry = rect.height ? (e.clientY - rect.top) / rect.height : .5;
        img.classList.toggle("lightbox-img--actual");
        requestAnimationFrame(() => {
          scroller.scrollLeft = Math.max(0, img.offsetLeft + img.offsetWidth * rx - scroller.clientWidth / 2);
          scroller.scrollTop = Math.max(0, img.offsetTop + img.offsetHeight * ry - scroller.clientHeight / 2);
        });
      } else if (e.target === box || e.target.closest?.(".lightbox-close")
        || e.target.classList?.contains("lightbox-scroll")) close();
      return;
    }
    const target = e.target.closest?.("img.zoomable");
    if (target && !target.dataset.noZoom
      && !target.closest(".rel-icon, .pc-uni-panel--relation")) {
      e.preventDefault();
      open(target);
    }
  });
  box.addEventListener("close", () => {
    img.removeAttribute("src");
    gallery = [];
    illustStack = null;
    document.body.classList.remove("lightbox-open");
  });
  document.addEventListener("keydown", (e) => {
    if (!box.open) return;
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
  });
}

function bindDetailLinks() {
  document.addEventListener("click", (e) => {
    const backBtn = e.target.closest?.("[data-detail-back]");
    if (backBtn) {
      // 「一覧へ」は遷移元（TOP等）ではなく、詳細の種類に応じた
      // 一覧タブへ常に戻る。履歴で戻るとTOP等へ帰ってしまうため。
      location.hash = backBtn.dataset.detailBack;
      window.scrollTo(0, 0);
      return;
    }
    const shareBtn = e.target.closest?.("[data-share-db]");
    if (shareBtn) {
      // 共有先でサムネイルが出るスタブURLをコピーする。
      // 詳細だけ共有は同じスタブに ?only=1 を付け、スタブが
      // ?only=1 付きの詳細へ飛ばす（スタブを増やさない）。
      const only = shareBtn.dataset.shareOnly === "1";
      const url = `${location.origin}/data/s/${shareBtn.dataset.shareDb}/${shareBtn.dataset.shareId}/${only ? "?only=1" : ""}`;
      const done = () => {
        // AA（2027-01-02 まる許可）：緑＋チェック描画（bold.css）。
        // ツールチップ「コピーしました」は従来通り。1.6秒で戻す。
        // 連打時は前のタイマーを消して、戻る時刻を後ろへずらす。
        shareBtn.classList.add("is-copied");
        shareBtn.dataset.tooltip = "コピーしました";
        const live = shareBtn.querySelector(".share-copy-live");
        if (live) live.textContent = only ? "詳細だけ共有URLをコピーしました" : "共有URLをコピーしました";
        clearTimeout(shareBtn._copyTimer);
        shareBtn._copyTimer = setTimeout(() => {
          shareBtn.classList.remove("is-copied");
          shareBtn.dataset.tooltip = only ? "詳細だけ共有URLをコピー" : "共有URLをコピー";
          if (live) live.textContent = "";
        }, 1600);
      };
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(url).then(done).catch(() => window.prompt("共有URL", url));
      } else {
        window.prompt("共有URL", url);
      }
      return;
    }
    const stickerBtn = e.target.closest?.(".pc-sticker");
    if (stickerBtn) {
      // タップでも台詞吹き出しが見えるよう開閉を切り替え、
      // 2枚以上登録されていたらクリックごとに次の絵へ回す。
      stickerBtn.classList.toggle("is-open");
      const imgs = [...stickerBtn.querySelectorAll(".pc-sticker-frame img")];
      if (imgs.length > 1) {
        const cur = Math.max(0, imgs.findIndex((el) => el.classList.contains("is-active")));
        const next = (cur + 1) % imgs.length;
        imgs.forEach((el, i) => el.classList.toggle("is-active", i === next));
        const count = stickerBtn.querySelector(".pc-sticker-count");
        if (count) count.textContent = `${next + 1} / ${imgs.length}`;
      }
      return;
    }
    document.querySelectorAll(".pc-sticker.is-open")
      .forEach((el) => el.classList.remove("is-open"));
    const illustSelectBtn = e.target.closest?.(".pc-illust-select-btn");
    if (illustSelectBtn) {
      const stack = illustSelectBtn.closest(".pc-hero")?.querySelector(".pc-illust-stack");
      if (stack) pcIllustSelect(stack, Number(illustSelectBtn.dataset.illustIndex) || 0);
      return;
    }
    const moreBtn = e.target.closest?.(".pc-history-more");
    if (moreBtn) {
      moreBtn.closest(".pc-history")?.querySelectorAll(".pc-history-extra")
        .forEach((row) => { row.hidden = false; });
      moreBtn.remove();
      return;
    }
    const relIcon = e.target.closest?.("a.flow-image-link[data-rel-popup-id]");
    if (relIcon && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      openPersonListPopup(relIcon.dataset.relPopupDb, relIcon.dataset.relPopupId, relIcon);
      return;
    }
    const relChip = e.target.closest?.(".memo-relation-chip[data-person-popup-id]");
    if (relChip) {
      openPersonListPopup(relChip.dataset.personPopupDb, relChip.dataset.personPopupId, relChip);
      return;
    }
    if (e.target.closest?.("a, button, summary, input, select, dialog, .memo-card-pc-more")) return;
    const popupCard = e.target.closest?.("[data-person-popup-id]");
    if (popupCard) {
      openPersonListPopup(popupCard.dataset.personPopupDb, popupCard.dataset.personPopupId, popupCard);
      return;
    }
    const card = e.target.closest?.("[data-detail-id]");
    if (!card) return;
    location.hash = `${card.dataset.detailDb}/${card.dataset.detailId}`;
  });
  document.addEventListener("keydown", (e) => {
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight")
      && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // 立ち絵の ←→ 切り替え。選択サムネイルはスタックの外
      // （.pc-hero の右列）にあるため、スタック内フォーカスだけでは
      // サムネイル選択中・ホバー中（フォーカス無し）に効かなかった。
      // ヒーロー内ならどこでも効かせ、フォーカスが無いときは
      // ヒーローが画面内に見えている場合だけ効かせる。入力欄・
      // タブ・動画操作・ポップアップ／拡大表示中は横取りしない。
      const blocked = e.target.closest?.(
        "input, textarea, select, video, audio, [contenteditable], .talk-tab-btn");
      const overlayOpen = document.querySelector(
        ".tag-popup-backdrop, .play-popup-backdrop, .session-popup-backdrop,"
        + " .person-list-popup-backdrop, dialog[open]")
        || document.getElementById("lightbox")?.open === true;
      if (!blocked && !overlayOpen) {
        let stack = e.target.closest?.(".pc-hero")
          ?.querySelector(".pc-illust-stack");
        if (!stack && (e.target === document.body
          || e.target === document.documentElement)) {
          const heroStack = document.querySelector(
            "#detail .pc-hero .pc-illust-stack");
          const rect = heroStack?.getBoundingClientRect?.();
          if (rect && rect.bottom > 0 && rect.top < window.innerHeight)
            stack = heroStack;
        }
        if (stack && stack.querySelectorAll(".illust-card").length > 1) {
          e.preventDefault();
          pcIllustStackStep(stack, e.key === "ArrowRight" ? 1 : -1);
          // サムネイルにフォーカスがあるときは、選ばれた絵の
          // サムネイルへフォーカスも移して表示と揃える。
          if (e.target.closest?.(".pc-illust-select-btn")) {
            stack.closest(".pc-hero")
              ?.querySelector(".pc-illust-select-btn.is-active")?.focus();
          }
          return;
        }
      }
    }
    if (e.key === " " || e.key === "Spacebar") {
      // 雑一言カードはリンク扱いなので、Enterに加えてSpaceでも開く。
      const quoteCard = e.target.closest?.(".quote-card[data-detail-id]");
      if (!quoteCard || e.target.closest?.("a, button, summary, input, select")) return;
      e.preventDefault();
      location.hash = `${quoteCard.dataset.detailDb}/${quoteCard.dataset.detailId}`;
      return;
    }
    if (e.key !== "Enter") return;
    const popupCard = e.target.closest?.("[data-person-popup-id]");
    if (popupCard && !e.target.closest?.("a, button, summary, input, select, .memo-card-pc-more")) {
      openPersonListPopup(popupCard.dataset.personPopupDb, popupCard.dataset.personPopupId, popupCard);
      return;
    }
    const card = e.target.closest?.("[data-detail-id]");
    if (!card || e.target.closest?.("a, button, summary, input, select, .memo-card-pc-more")) return;
    location.hash = `${card.dataset.detailDb}/${card.dataset.detailId}`;
  });
}

function bindTalkTabs(el) {
  if (!el || el.dataset.talkTabsBound) return;
  el.dataset.talkTabsBound = "1";
  const activate = (btn, focus = false) => {
    const wrap = btn.closest(".talk-tabs-wrap");
    if (!wrap) return;
    const idx = btn.dataset.sec;
    // 入れ子のタブを巻き込まないよう、直下のボタン／パネルだけ切り替える。
    wrap.querySelectorAll(":scope > .talk-tabs .talk-tab-btn, :scope > .person-tabs .person-tab-grid .talk-tab-btn").forEach((b) => {
      const on = b.dataset.sec === idx;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
    wrap.querySelectorAll(":scope > .talk-sec, :scope > .person-detail-main > .talk-sec").forEach((sec) => {
      const on = sec.dataset.sec === idx;
      sec.classList.toggle("active", on);
      sec.hidden = !on;
      // Notion埋め込み（LETTER等）は開いているタブ・PC幅の時だけ
      // 読み込み、離れたら外してメモリを返す。スマホは読み込まない。
      sec.querySelectorAll(".flow-notion-embed iframe[data-src]").forEach((f) => {
        if (on && window.matchMedia("(min-width: 641px)").matches) {
          if (!f.getAttribute("src")) f.setAttribute("src", f.dataset.src);
        } else if (f.getAttribute("src")) {
          f.removeAttribute("src");
        }
      });
    });
    if (focus) btn.focus();
  };
  el.addEventListener("click", (e) => {
    const btn = e.target.closest(".talk-tab-btn");
    if (btn && el.contains(btn)) activate(btn);
  });
  el.addEventListener("keydown", (e) => {
    const btn = e.target.closest?.(".talk-tab-btn");
    if (!btn || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const wrap = btn.closest(".talk-tabs-wrap");
    const btns = [...(wrap?.querySelectorAll(":scope > .talk-tabs .talk-tab-btn, :scope > .person-tabs .person-tab-grid .talk-tab-btn") ?? [])];
    if (!btns.length) return;
    e.preventDefault();
    const cur = btns.indexOf(btn);
    const next = e.key === "Home" ? 0
      : e.key === "End" ? btns.length - 1
      : (cur + (e.key === "ArrowRight" ? 1 : -1) + btns.length) % btns.length;
    activate(btns[next], true);
  });
}

// ---- 選択肢づくり（データが届いたときに1回だけ）----

// 絞り込み・並び順のチップパネル。
// 絞り込みはタブのように横に並べ、押したものだけ下に展開する（もう一度押すと閉じる）。
// 絞り込みは複数選択（全＝全部選ぶ／解＝全部外す）。
// 並び順は折りたたまず常に出し、降順／昇順も切り替えられる。
let pcOpenFilter = null;

function pcChipButton(text, pressed) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "pc-chip";
  b.textContent = text;
  b.setAttribute("aria-pressed", pressed ? "true" : "false");
  b.classList.toggle("selected", Boolean(pressed));
  return b;
}

function setPcOpenFilter(key) {
  pcOpenFilter = key;
  document.querySelectorAll(".pc-filter-tab[data-filter-tab]").forEach((tab) => {
    const open = tab.dataset.filterTab === key;
    tab.classList.toggle("active", open);
    tab.setAttribute("aria-expanded", open ? "true" : "false");
  });
  for (const f of PC_FILTERS) {
    const sec = document.getElementById(`pc-panel-${f.key}`);
    if (sec) sec.hidden = f.key !== key;
  }
}

function syncPcFilterPanel(f) {
  const sec = document.getElementById(`pc-panel-${f.key}`);
  if (!sec) return;
  const sel = pcFilterSelections[f.key];
  sec.querySelectorAll(".pc-chip[data-value]").forEach((chip) => {
    const on = sel.has(chip.dataset.value);
    chip.classList.toggle("selected", on);
    chip.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const tab = document.querySelector(`.pc-filter-tab[data-filter-tab="${f.key}"]`);
  if (tab) {
    tab.classList.toggle("has-selection", sel.size > 0);
    const badge = tab.querySelector(".pc-filter-tab-badge");
    if (badge) {
      badge.textContent = sel.size ? String(sel.size) : "";
      badge.hidden = !sel.size;
    }
    tab.setAttribute("aria-label",
      sel.size ? `${f.label}（${sel.size}件選択中）` : f.label);
  }
}

function syncPcSortPanel() {
  const sec = document.getElementById("pc-panel-sort");
  if (!sec) return;
  sec.querySelectorAll(".pc-chip[data-sort]").forEach((chip) => {
    const on = chip.dataset.sort === pcSubTab;
    chip.classList.toggle("selected", on);
    chip.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const dirBtn = sec.querySelector(".pc-sort-dir-toggle");
  if (dirBtn) {
    const desc = pcSortDir === "desc";
    dirBtn.textContent = desc ? "↓" : "↑";
    dirBtn.title = desc ? "降順（押すと昇順）" : "昇順（押すと降順）";
    dirBtn.setAttribute("aria-label", dirBtn.title);
  }
}

let pcChipPanelsBuilt = false;
function buildPcChipPanels() {
  const host = document.getElementById("pc-chip-panels");
  if (!host || pcChipPanelsBuilt) return;
  pcChipPanelsBuilt = true;

  // 絞り込みタブはMEMO・ILLUSTと同じく検索バーの右側（同じ行）に置く。
  // 展開パネルと並び順はその下の #pc-chip-panels 側に残す。
  const tabs = document.getElementById("pc-filter-tabs") ?? document.createElement("div");
  tabs.className = "pc-filter-tabs";
  const bodies = document.createElement("div");
  bodies.className = "pc-filter-bodies";
  for (const f of PC_FILTERS) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "pc-filter-tab";
    tab.dataset.filterTab = f.key;
    tab.setAttribute("aria-expanded", "false");
    tab.setAttribute("aria-controls", `pc-panel-${f.key}`);
    tab.setAttribute("aria-label", f.label);
    tab.innerHTML = `<span class="pc-filter-tab-label"></span>`
      + `<span class="pc-filter-tab-badge" hidden></span>`
      + `<span class="pc-filter-tab-caret" aria-hidden="true">▾</span>`;
    tab.querySelector(".pc-filter-tab-label").textContent = f.label;
    tab.addEventListener("click", () => {
      setPcOpenFilter(pcOpenFilter === f.key ? null : f.key);
    });
    tabs.appendChild(tab);

    const sec = document.createElement("section");
    sec.className = "pc-chip-panel";
    sec.id = `pc-panel-${f.key}`;
    sec.hidden = true;
    sec.innerHTML = `<div class="pc-chips"></div>`;
    const chips = sec.querySelector(".pc-chips");
    // 全＝この絞り込みのチップを全部選ぶ、解＝全部外す。
    for (const [text, all] of [["全", true], ["解", false]]) {
      const b = pcChipButton(text, false);
      b.classList.add("pc-chip--allclear");
      b.setAttribute("aria-label", all ? `${f.label}を全部選ぶ` : `${f.label}の選択を全部外す`);
      b.removeAttribute("aria-pressed");
      b.addEventListener("click", () => {
        pcFilterSelections[f.key] = all
          ? new Set([...chips.querySelectorAll(".pc-chip[data-value]")].map((c) => c.dataset.value))
          : new Set();
        syncPcFilterPanel(f);
        document.dispatchEvent(new CustomEvent("pc-filters-changed"));
      });
      chips.appendChild(b);
    }
    bodies.appendChild(sec);
  }
  if (!tabs.parentElement) host.appendChild(tabs);
  host.appendChild(bodies);

  // 並び順（常時表示）＋降順／昇順の矢印トグル（↓／↑）。
  const sortSec = document.createElement("section");
  sortSec.className = "pc-sort-panel";
  sortSec.id = "pc-panel-sort";
  sortSec.innerHTML = `
    <span class="pc-sort-label">並び順</span>
    <div class="pc-chips pc-sort-chips"></div>
    <div class="pc-chips pc-sort-dir"></div>`;
  const sortChips = sortSec.querySelector(".pc-sort-chips");
  for (const s of PC_SORTS) {
    const chip = pcChipButton(s.label, s.key === pcSubTab);
    chip.dataset.sort = s.key;
    chip.addEventListener("click", () => {
      if (pcSubTab === s.key) return;
      pcSubTab = s.key;
      pcSortDir = s.dir; // 切り替えたら、その並び順の既定の向きに戻す
      shown.pc = 100;
      syncPcSortPanel();
      document.dispatchEvent(new CustomEvent("pc-filters-changed"));
    });
    sortChips.appendChild(chip);
  }
  const dirBtn = pcChipButton(pcSortDir === "desc" ? "↓" : "↑", true);
  dirBtn.classList.add("pc-sort-dir-toggle");
  dirBtn.removeAttribute("aria-pressed");
  dirBtn.addEventListener("click", () => {
    pcSortDir = pcSortDir === "desc" ? "asc" : "desc";
    shown.pc = 100;
    syncPcSortPanel();
    document.dispatchEvent(new CustomEvent("pc-filters-changed"));
  });
  sortSec.querySelector(".pc-sort-dir").appendChild(dirBtn);
  host.appendChild(sortSec);
  syncPcSortPanel();
}

let pcFilterOptionsBuilt = false;
function buildPcFilterOptions() {
  if (pcFilterOptionsBuilt || !loadedKeys.has("pc") || !loadedKeys.has("tags")) return;
  pcFilterOptionsBuilt = true;
  buildPcChipPanels();
  for (const f of PC_FILTERS) {
    const sec = document.getElementById(`pc-panel-${f.key}`);
    if (!sec) continue;
    const chips = sec.querySelector(".pc-chips");
    const counts = new Map();
    for (const p of data.pc) {
      for (const v of new Set(pcFilterValues(p, f.field))) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    // システムは五十音順、他は件数の多い順（同数は五十音順）。件数は表示しない。
    const values = [...counts.keys()].sort((a, b) =>
      (f.key === "system" ? 0 : counts.get(b) - counts.get(a)) || a.localeCompare(b, "ja"));
    const makeChip = (v) => {
      const chip = pcChipButton(v, pcFilterSelections[f.key].has(v));
      chip.dataset.value = v;
      chip.addEventListener("click", () => {
        const sel = pcFilterSelections[f.key];
        if (sel.has(v)) sel.delete(v); else sel.add(v);
        syncPcFilterPanel(f);
        document.dispatchEvent(new CustomEvent("pc-filters-changed"));
      });
      return chip;
    };
    const frag = document.createDocumentFragment();
    if (f.key === "tag" && data.tags.length) {
      // タグは小分類ごとにグループ化し、既定は全部折りたたむ。
      const subByTag = new Map();
      for (const t of data.tags) {
        if (asString(t.display?.group) === "用語") continue;
        const sub = asArray(t.display?.sub).map((x) => String(x).trim()).filter(Boolean)[0] ?? "";
        if (!subByTag.has(t.title)) subByTag.set(t.title, sub);
      }
      const groups = new Map();
      for (const v of values) {
        const sub = subByTag.get(v) || "その他";
        if (!groups.has(sub)) groups.set(sub, []);
        groups.get(sub).push(v);
      }
      const ordered = [...groups.entries()].sort(([a], [b]) =>
        (a === "その他" ? 1 : b === "その他" ? -1 : a.localeCompare(b, "ja")));
      for (const [sub, vs] of ordered) {
        const det = document.createElement("details");
        det.className = "pc-tag-group";
        const sum = document.createElement("summary");
        sum.className = "pc-tag-group-label";
        sum.textContent = sub;
        const inner = document.createElement("div");
        inner.className = "pc-chips";
        for (const v of vs) inner.appendChild(makeChip(v));
        det.append(sum, inner);
        frag.appendChild(det);
      }
    } else {
      for (const v of values) frag.appendChild(makeChip(v));
    }
    // 全／解ボタンは末尾に残す。
    chips.insertBefore(frag, chips.querySelector(".pc-chip--allclear"));
    syncPcFilterPanel(f);
  }
}


// ---- 絞り込み中チップ（SESSION／MEMO・ILLUST共通、案A 2行目）----
// 選択中の条件を「ラベル：値 ×」チップで出し、×で個別解除、
// 「すべて解除」で全フィルターを外す（検索文字列はリセットボタン側）。
const ACTIVE_FILTER_COLORS = ["#2563eb", "#ea580c", "#16a34a", "#9333ea"];
function renderActiveFilters(kind, filters, selections, syncPanel, eventName) {
  const host = document.getElementById(`${kind}-active-filters`);
  if (!host) return;
  host.textContent = "";
  const entries = [];
  filters.forEach((f, i) => {
    for (const v of selections[f.key]) entries.push({ f, v, color: ACTIVE_FILTER_COLORS[i % ACTIVE_FILTER_COLORS.length] });
  });
  host.hidden = !entries.length;
  if (!entries.length) return;
  const label = document.createElement("span");
  label.className = "active-filters-label";
  label.textContent = "絞り込み中：";
  host.appendChild(label);
  for (const { f, v, color } of entries) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "active-filter-chip";
    chip.style.background = color;
    chip.style.borderColor = color;
    const text = f.key === "year" ? `${v}年` : v;
    chip.textContent = `${f.label}：${text} ×`;
    chip.setAttribute("aria-label", `${f.label}「${text}」の絞り込みを外す`);
    chip.addEventListener("click", () => {
      selections[f.key].delete(v);
      syncPanel(f);
      document.dispatchEvent(new CustomEvent(eventName));
    });
    host.appendChild(chip);
  }
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "active-filter-clear";
  clear.textContent = "すべて解除";
  clear.addEventListener("click", () => {
    for (const f of filters) {
      selections[f.key] = new Set();
      syncPanel(f);
    }
    document.dispatchEvent(new CustomEvent(eventName));
  });
  host.appendChild(clear);
}
function renderMemoActiveFilters() {
  renderActiveFilters("memo", MEMO_FILTERS, memoFilterSelections, syncMemoFilterPanel, "memo-filters-changed");
}
function renderSessionActiveFilters() {
  renderActiveFilters("session", SESSION_FILTERS, sessionFilterSelections, syncSessionFilterPanel, "session-filters-changed");
}

// ---- MEMO・ILLUST・MOVIE絞り込みパネル（PCタブと同じ見た目・操作）----
let memoOpenFilter = null;

function setMemoOpenFilter(key) {
  memoOpenFilter = key;
  document.querySelectorAll("[data-memo-filter-tab]").forEach((tab) => {
    const open = tab.dataset.memoFilterTab === key;
    tab.classList.toggle("active", open);
    tab.setAttribute("aria-expanded", open ? "true" : "false");
  });
  for (const f of MEMO_FILTERS) {
    const sec = document.getElementById(`memo-panel-${f.key}`);
    if (sec) sec.hidden = f.key !== key;
  }
}

function syncMemoFilterPanel(f) {
  const sec = document.getElementById(`memo-panel-${f.key}`);
  if (!sec) return;
  const sel = memoFilterSelections[f.key];
  sec.querySelectorAll(".pc-chip[data-value]").forEach((chip) => {
    const on = sel.has(chip.dataset.value);
    chip.classList.toggle("selected", on);
    chip.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const tab = document.querySelector(`[data-memo-filter-tab="${f.key}"]`);
  if (tab) {
    tab.classList.toggle("has-selection", sel.size > 0);
    const badge = tab.querySelector(".pc-filter-tab-badge");
    if (badge) {
      badge.textContent = sel.size ? String(sel.size) : "";
      badge.hidden = !sel.size;
    }
    tab.setAttribute("aria-label",
      sel.size ? `${f.label}（${sel.size}件選択中）` : f.label);
  }
  renderMemoActiveFilters();
}

function syncMemoSortPanel() {
  const sec = document.getElementById("memo-panel-sort");
  if (!sec) return;
  sec.querySelectorAll(".pc-chip[data-sort]").forEach((chip) => {
    const on = chip.dataset.sort === memoSort;
    chip.classList.toggle("selected", on);
    chip.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const dirBtn = sec.querySelector(".pc-sort-dir-toggle");
  if (dirBtn) {
    const desc = memoSortDir === "desc";
    dirBtn.textContent = desc ? "↓" : "↑";
    dirBtn.title = desc ? "降順（押すと昇順）" : "昇順（押すと降順）";
    dirBtn.setAttribute("aria-label", dirBtn.title);
  }
}

let memoChipPanelsBuilt = false;
function buildMemoChipPanels() {
  const tabs = document.getElementById("memo-filter-tabs");
  const bodies = document.getElementById("memo-filter-bodies");
  const sortHost = document.getElementById("memo-sort-host");
  if (!tabs || !bodies || !sortHost || memoChipPanelsBuilt) return;
  memoChipPanelsBuilt = true;
  for (const f of MEMO_FILTERS) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "pc-filter-tab";
    tab.dataset.memoFilterTab = f.key;
    tab.setAttribute("aria-expanded", "false");
    tab.setAttribute("aria-controls", `memo-panel-${f.key}`);
    tab.setAttribute("aria-label", f.label);
    tab.innerHTML = `<span class="pc-filter-tab-label"></span>`
      + `<span class="pc-filter-tab-badge" hidden></span>`
      + `<span class="pc-filter-tab-caret" aria-hidden="true">▾</span>`;
    tab.querySelector(".pc-filter-tab-label").textContent = f.label;
    tab.addEventListener("click", () => {
      setMemoOpenFilter(memoOpenFilter === f.key ? null : f.key);
    });
    tabs.appendChild(tab);

    const sec = document.createElement("section");
    sec.className = "pc-chip-panel";
    sec.id = `memo-panel-${f.key}`;
    sec.hidden = true;
    sec.innerHTML = `<div class="pc-chips"></div>`;
    const chips = sec.querySelector(".pc-chips");
    if (f.key === "pc") {
      // PCは人数が多いので、チップ自体を名前で絞れる小さい検索を付ける。
      const input = document.createElement("input");
      input.type = "search";
      input.className = "memo-chip-search";
      input.placeholder = "PC名で絞る";
      input.setAttribute("aria-label", "PC名で絞る");
      input.autocomplete = "off";
      input.addEventListener("input", () => {
        const q = input.value.trim().toLowerCase();
        chips.querySelectorAll(".pc-chip[data-value]").forEach((chip) => {
          chip.hidden = Boolean(q) && !chip.dataset.value.toLowerCase().includes(q)
            && !memoFilterSelections.pc.has(chip.dataset.value);
        });
      });
      chips.appendChild(input);
    }
    for (const [text, all] of [["全", true], ["解", false]]) {
      const b = pcChipButton(text, false);
      b.classList.add("pc-chip--allclear");
      b.setAttribute("aria-label", all ? `${f.label}を全部選ぶ` : `${f.label}の選択を全部外す`);
      b.removeAttribute("aria-pressed");
      b.addEventListener("click", () => {
        memoFilterSelections[f.key] = all
          ? new Set([...chips.querySelectorAll(".pc-chip[data-value]")].map((c) => c.dataset.value))
          : new Set();
        syncMemoFilterPanel(f);
        document.dispatchEvent(new CustomEvent("memo-filters-changed"));
      });
      chips.appendChild(b);
    }
    bodies.appendChild(sec);
  }

  // 並び順（常時表示、2行目の右）＋降順／昇順の矢印トグル。
  const sortSec = document.createElement("section");
  sortSec.className = "pc-sort-panel";
  sortSec.id = "memo-panel-sort";
  sortSec.innerHTML = `
    <span class="pc-sort-label">並び順</span>
    <div class="pc-chips pc-sort-chips"></div>
    <div class="pc-chips pc-sort-dir"></div>`;
  const sortChips = sortSec.querySelector(".pc-sort-chips");
  for (const srt of MEMO_SORTS) {
    const chip = pcChipButton(srt.label, srt.key === memoSort);
    chip.dataset.sort = srt.key;
    chip.addEventListener("click", () => {
      if (memoSort === srt.key) return;
      memoSort = srt.key;
      memoSortDir = srt.dir;
      shown.memo = 60;
      syncMemoSortPanel();
      document.dispatchEvent(new CustomEvent("memo-filters-changed"));
    });
    sortChips.appendChild(chip);
  }
  const dirBtn = pcChipButton(memoSortDir === "desc" ? "↓" : "↑", true);
  dirBtn.classList.add("pc-sort-dir-toggle");
  dirBtn.removeAttribute("aria-pressed");
  dirBtn.addEventListener("click", () => {
    memoSortDir = memoSortDir === "desc" ? "asc" : "desc";
    shown.memo = 60;
    syncMemoSortPanel();
    document.dispatchEvent(new CustomEvent("memo-filters-changed"));
  });
  sortSec.querySelector(".pc-sort-dir").appendChild(dirBtn);
  sortHost.appendChild(sortSec);
  syncMemoSortPanel();
  renderMemoActiveFilters();
}

const memoFilterOptionsBuilt = new Set();
function buildMemoFilterOptions() {
  if (!loadedKeys.has("memos")) return;
  buildMemoChipPanels();
  for (const f of MEMO_FILTERS) {
    if (memoFilterOptionsBuilt.has(f.key)) continue;
    const sec = document.getElementById(`memo-panel-${f.key}`);
    if (!sec) continue;
    const counts = new Map();
    for (const m of data.memos) {
      for (const v of new Set(memoFilterValues(m, f.key))) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    // PC名がまだ引けない（pcNames無し＋PC未読込）ときは、PCが届いてから作り直す。
    if (f.key === "pc" && !counts.size && !loadedKeys.has("pc")) continue;
    memoFilterOptionsBuilt.add(f.key);
    const values = [...counts.keys()].sort((a, b) =>
      f.key === "year" ? b.localeCompare(a)
        : (counts.get(b) - counts.get(a)) || a.localeCompare(b, "ja"));
    const chips = sec.querySelector(".pc-chips");
    const frag = document.createDocumentFragment();
    for (const v of values) {
      const chip = pcChipButton(f.key === "year" ? `${v}年` : v, memoFilterSelections[f.key].has(v));
      chip.dataset.value = v;
      chip.addEventListener("click", () => {
        const sel = memoFilterSelections[f.key];
        if (sel.has(v)) sel.delete(v); else sel.add(v);
        syncMemoFilterPanel(f);
        document.dispatchEvent(new CustomEvent("memo-filters-changed"));
      });
      frag.appendChild(chip);
    }
    chips.insertBefore(frag, chips.querySelector(".pc-chip--allclear"));
    syncMemoFilterPanel(f);
  }
}

// ---- SESSION絞り込みパネル（MEMO・ILLUSTと同じ見た目・操作）----
let sessionOpenFilter = null;

function setSessionOpenFilter(key) {
  sessionOpenFilter = key;
  document.querySelectorAll("[data-session-filter-tab]").forEach((tab) => {
    const open = tab.dataset.sessionFilterTab === key;
    tab.classList.toggle("active", open);
    tab.setAttribute("aria-expanded", open ? "true" : "false");
  });
  for (const f of SESSION_FILTERS) {
    const sec = document.getElementById(`session-panel-${f.key}`);
    if (sec) sec.hidden = f.key !== key;
  }
}

function syncSessionFilterPanel(f) {
  const sec = document.getElementById(`session-panel-${f.key}`);
  if (!sec) return;
  const sel = sessionFilterSelections[f.key];
  sec.querySelectorAll(".pc-chip[data-value]").forEach((chip) => {
    const on = sel.has(chip.dataset.value);
    chip.classList.toggle("selected", on);
    chip.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const tab = document.querySelector(`[data-session-filter-tab="${f.key}"]`);
  if (tab) {
    tab.classList.toggle("has-selection", sel.size > 0);
    const badge = tab.querySelector(".pc-filter-tab-badge");
    if (badge) {
      badge.textContent = sel.size ? String(sel.size) : "";
      badge.hidden = !sel.size;
    }
    tab.setAttribute("aria-label",
      sel.size ? `${f.label}（${sel.size}件選択中）` : f.label);
  }
  renderSessionActiveFilters();
}

function syncSessionSortPanel() {
  const sec = document.getElementById("session-panel-sort");
  if (!sec) return;
  sec.querySelectorAll(".pc-chip[data-sort]").forEach((chip) => {
    const on = chip.dataset.sort === sessionSort;
    chip.classList.toggle("selected", on);
    chip.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const dirBtn = sec.querySelector(".pc-sort-dir-toggle");
  if (dirBtn) {
    const desc = sessionSortDir === "desc";
    dirBtn.textContent = desc ? "↓" : "↑";
    dirBtn.title = desc ? "降順（押すと昇順）" : "昇順（押すと降順）";
    dirBtn.setAttribute("aria-label", dirBtn.title);
  }
}

let sessionChipPanelsBuilt = false;
function buildSessionChipPanels() {
  const tabs = document.getElementById("session-filter-tabs");
  const bodies = document.getElementById("session-filter-bodies");
  const sortHost = document.getElementById("session-sort-host");
  if (!tabs || !bodies || !sortHost || sessionChipPanelsBuilt) return;
  sessionChipPanelsBuilt = true;
  for (const f of SESSION_FILTERS) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "pc-filter-tab";
    tab.dataset.sessionFilterTab = f.key;
    tab.setAttribute("aria-expanded", "false");
    tab.setAttribute("aria-controls", `session-panel-${f.key}`);
    tab.setAttribute("aria-label", f.label);
    tab.innerHTML = `<span class="pc-filter-tab-label"></span>`
      + `<span class="pc-filter-tab-badge" hidden></span>`
      + `<span class="pc-filter-tab-caret" aria-hidden="true">▾</span>`;
    tab.querySelector(".pc-filter-tab-label").textContent = f.label;
    tab.addEventListener("click", () => {
      setSessionOpenFilter(sessionOpenFilter === f.key ? null : f.key);
    });
    tabs.appendChild(tab);

    const sec = document.createElement("section");
    sec.className = "pc-chip-panel";
    sec.id = `session-panel-${f.key}`;
    sec.hidden = true;
    sec.innerHTML = `<div class="pc-chips"></div>`;
    const chips = sec.querySelector(".pc-chips");
    for (const [text, all] of [["全", true], ["解", false]]) {
      const b = pcChipButton(text, false);
      b.classList.add("pc-chip--allclear");
      b.setAttribute("aria-label", all ? `${f.label}を全部選ぶ` : `${f.label}の選択を全部外す`);
      b.removeAttribute("aria-pressed");
      b.addEventListener("click", () => {
        sessionFilterSelections[f.key] = all
          ? new Set([...chips.querySelectorAll(".pc-chip[data-value]")].map((c) => c.dataset.value))
          : new Set();
        syncSessionFilterPanel(f);
        document.dispatchEvent(new CustomEvent("session-filters-changed"));
      });
      chips.appendChild(b);
    }
    bodies.appendChild(sec);
  }

  // 並び順（常時表示、2行目の右）＋降順／昇順の矢印トグル。
  const sortSec = document.createElement("section");
  sortSec.className = "pc-sort-panel";
  sortSec.id = "session-panel-sort";
  sortSec.innerHTML = `
    <span class="pc-sort-label">並び順</span>
    <div class="pc-chips pc-sort-chips"></div>
    <div class="pc-chips pc-sort-dir"></div>`;
  const sortChips = sortSec.querySelector(".pc-sort-chips");
  for (const srt of SESSION_SORTS) {
    const chip = pcChipButton(srt.label, srt.key === sessionSort);
    chip.dataset.sort = srt.key;
    chip.addEventListener("click", () => {
      if (sessionSort === srt.key) return;
      sessionSort = srt.key;
      sessionSortDir = srt.dir;
      shown.records = 30;
      syncSessionSortPanel();
      document.dispatchEvent(new CustomEvent("session-filters-changed"));
    });
    sortChips.appendChild(chip);
  }
  const dirBtn = pcChipButton(sessionSortDir === "desc" ? "↓" : "↑", true);
  dirBtn.classList.add("pc-sort-dir-toggle");
  dirBtn.removeAttribute("aria-pressed");
  dirBtn.addEventListener("click", () => {
    sessionSortDir = sessionSortDir === "desc" ? "asc" : "desc";
    shown.records = 30;
    syncSessionSortPanel();
    document.dispatchEvent(new CustomEvent("session-filters-changed"));
  });
  sortSec.querySelector(".pc-sort-dir").appendChild(dirBtn);
  sortHost.appendChild(sortSec);
  for (const f of SESSION_FILTERS) syncSessionFilterPanel(f);
  syncSessionSortPanel();
}

let sessionFilterOptionsBuilt = false;
function buildSessionFilterOptions() {
  if (sessionFilterOptionsBuilt || !loadedKeys.has("records")) return;
  sessionFilterOptionsBuilt = true;
  buildSessionChipPanels();
  const pool = data.records.filter((r) => !isHiddenSession(r));
  const statusOrder = ["終幕", "現行", "予定確定"];
  for (const f of SESSION_FILTERS) {
    const sec = document.getElementById(`session-panel-${f.key}`);
    if (!sec) continue;
    const counts = new Map();
    for (const r of pool) {
      for (const v of new Set(sessionFilterValues(r, f.key))) {
        if (f.key === "status" && (SESSION_HIDDEN_STATUSES.has(v)
          || SESSION_FILTER_EXCLUDED_STATUSES.has(v))) continue;
        counts.set(v, (counts.get(v) ?? 0) + 1);
      }
    }
    const values = [...counts.keys()].sort((a, b) => {
      if (f.key === "year") return b.localeCompare(a);
      if (f.key === "status") {
        const ia = statusOrder.indexOf(a), ib = statusOrder.indexOf(b);
        if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      }
      return (counts.get(b) - counts.get(a)) || a.localeCompare(b, "ja");
    });
    const chips = sec.querySelector(".pc-chips");
    const frag = document.createDocumentFragment();
    for (const v of values) {
      const chip = pcChipButton(f.key === "year" ? `${v}年` : v, sessionFilterSelections[f.key].has(v));
      chip.dataset.value = v;
      chip.addEventListener("click", () => {
        const sel = sessionFilterSelections[f.key];
        if (sel.has(v)) sel.delete(v); else sel.add(v);
        syncSessionFilterPanel(f);
        document.dispatchEvent(new CustomEvent("session-filters-changed"));
      });
      frag.appendChild(chip);
    }
    chips.insertBefore(frag, chips.querySelector(".pc-chip--allclear"));
    syncSessionFilterPanel(f);
  }
  if (renderedTabs.has("session")) renderSessions(data);
}

// ---- タブの遅延描画 ----
const renderedTabs = new Set();
const pendingTabs = new Set();

function renderTab(tab) {
  switch (tab) {
    case "top":
      renderTopHero(data);
      renderBirthdays(data);
      renderAnniversaries(data);
      renderThisYear(data);
      renderGamesCalendar(data);
      bindCalendar(data);
      renderQuotes(data);
      renderTopProfile();
      break;
    case "update":
      loadBoards();
      renderUpdates(data);
      break;
    case "session":
      renderSessions(data);
      break;
    case "pc":
      loadBoards();
      renderPc(data, document.getElementById("pc-search")?.value ?? "", currentPcFilters());
      break;
    case "tag":
      renderTags(data);
      break;
    case "memo":
      renderMemos(data);
      break;
    case "you":
      renderPeople(data);
      break;
    case "link":
      renderLinks(data);
      break;
  }
}

// TOP は全データ（記録だけで1MB超）を待たず、届いた部分から描く。
// ヒーロー／誕生日は pc.json だけで出せるので、記録・ゲームの
// 読み込みに引きずられない。
const topPartsDone = new Set();
function renderTopPart(part) {
  if (topPartsDone.has(part)) return;
  topPartsDone.add(part);
  if (part === "pc") { renderTopHero(data); renderBirthdays(data); }
  else if (part === "records") { renderAnniversaries(data); renderThisYear(data); }
  else if (part === "games") { renderGamesCalendar(data); bindCalendar(data); }
  else if (part === "quotes") renderQuotes(data);
}
// TOP の ON THIS DAY / THIS YEAR は同期時に事前計算した軽量版
// data/top-records.json（今日＋明日 JST 分）だけを読む。records.json
// 全件（1MB超）は TOP 初期表示では取得しない。軽量版が無い・対象日が
// 今日でない・形式が不正な場合は従来通り records 全件へフォールバック
// するので、生成側より先にこの app.js が出ても表示は壊れない。
let topRecordsLite = null;
let topRecordsLitePromise = null;
function topRecordsLiteFor(today) {
  if (!topRecordsLite) return null;
  const key = `${today.y}-${String(today.m).padStart(2, "0")}-${String(today.d).padStart(2, "0")}`;
  return topRecordsLite.dateKey === key ? topRecordsLite : null;
}
function loadTopRecords() {
  if (topRecordsLitePromise) return topRecordsLitePromise;
  topRecordsLitePromise = (async () => {
    try {
      const today = jstTodayParts();
      const key = `${today.y}-${String(today.m).padStart(2, "0")}-${String(today.d).padStart(2, "0")}`;
      const r = await fetch("data/top-records.json", { cache: "no-cache" });
      if (!r.ok) throw new Error(`top-records: ${r.status}`);
      const value = await r.json();
      const day = value?.v === 1 ? value.days?.[key] : null;
      const validAnniversary = (item) => item && typeof item === "object"
        && typeof item.id === "string" && typeof item.title === "string"
        && typeof item.date === "string";
      const validThisYear = (row) => row && typeof row === "object"
        && typeof row.system === "string" && typeof row.count === "number";
      if (!day || !Array.isArray(day.anniversaries) || !Array.isArray(day.thisYear)
        || !day.anniversaries.every(validAnniversary)
        || !day.thisYear.every(validThisYear)) {
        throw new Error("top-records: invalid");
      }
      topRecordsLite = { dateKey: key, anniversaries: day.anniversaries, thisYear: day.thisYear };
    } catch {
      // フォールバック：従来通り records 全件を取得して描く。
      await ensureData(["records"]);
    }
  })();
  return topRecordsLitePromise;
}
function requestTopRender() {
  if (renderedTabs.has("top")) return;
  if (pendingTabs.has("top")) return;
  pendingTabs.add("top");
  const jobs = [
    ensureData(["pc"]).then(() => renderTopPart("pc")),
    loadTopRecords().then(() => renderTopPart("records")),
    ensureData(["games"]).then(() => renderTopPart("games")),
    ensureData(["misc-quotes", "pc"]).then(() => renderTopPart("quotes")),
    renderTopProfile(),
  ];
  Promise.all(jobs).then(() => {
    renderedTabs.add("top");
    pendingTabs.delete("top");
  });
}

function requestTabRender(tab) {
  if (tab === "top") { requestTopRender(); return; }
  if (tab === "tag" && tagSelectJumpId) {
    // ポップアップ「TAGタブで見る」: 該当TAGの大分類に合わせて
    // タグ／用語サブタブを切り替え、そのTAGを開いた状態にする
    // （2026-12-19 まる指定。用語をタグ側へ飛ばすと一覧に無く、
    // ただTAGタブに飛ぶだけになっていた）。描画済みでも再描画
    // しないと直前の大分類・選択のままになる。
    const jumpTag = (data.tags ?? []).find((t) => t.id === tagSelectJumpId);
    const jumpMode = asString(jumpTag?.display?.group) === "用語" ? "yougo" : "tag";
    if (tagSubTab !== jumpMode) {
      tagSubTab = jumpMode;
      document.querySelectorAll(".sub-tab[data-tag-tab]").forEach((b) =>
        b.classList.toggle("active", b.dataset.tagTab === jumpMode));
    }
    if (jumpMode === "yougo") {
      // 用語の関連（関係者・セッション等）の名前解決用。届いたら
      // 選択状態を保ったまま描き直す。
      ensureData(["people", "records", "memos", "talk"]).then(() => {
        if (tagSubTab === "yougo" && renderedTabs.has("tag")) renderTags(data);
      });
    }
    if (renderedTabs.has(tab)) { renderTags(data); return; }
  }
  if (renderedTabs.has(tab)) return;
  if (pendingTabs.has(tab)) return;
  pendingTabs.add(tab);
  const waits = [ensureData(TAB_KEYS[tab])];
  if (SUMMARY_TABS.has(tab)) waits.push(ensureSummary());
  Promise.all(waits).then(() => {
    try {
      if (!renderedTabs.has(tab)) {
        renderTab(tab);
        renderedTabs.add(tab);
      }
    } finally {
      pendingTabs.delete(tab);
    }
  });
}

function showDetailShell(db) {
  detailRequestSeq += 1;
  for (const t of TABS) {
    const p = document.getElementById(`tab-${t}`);
    if (p) p.classList.remove("active");
  }
  const panel = document.getElementById("tab-detail");
  if (panel) panel.classList.add("active");
  const box = document.getElementById("detail");
  if (box) box.innerHTML = "";
  document.querySelectorAll(".nav a, .side-nav a").forEach((a) => {
    a.classList.toggle("active", a.dataset.tab === DETAIL_PARENT_TAB[db]);
  });
  window.scrollTo(0, 0);
}

let routeSeq = 0;
function activateRoute() {
  const seq = ++routeSeq;
  const detail = parseDetailHash(location.hash || "");
  if (DETAIL_ONLY && detail) {
    if (!detailOnlyHome) detailOnlyHome = detail;
    else if (detail.db !== detailOnlyHome.db || detail.id !== detailOnlyHome.id) {
      // 別詳細へのハッシュ書き換え／履歴移動でも移らない。
      detailOnlyRestoreHash();
      return;
    }
  }
  if (detail) {
    showDetailShell(detail.db);
    if (detail.db === "pc") {
      // PC詳細は pc.json だけで先に出し、記録（1MB超）は
      // 「最近のシナリオ」だけ後から差し込む。
      ensureData(["pc"]).then(() => {
        if (seq !== routeSeq) return;
        trackDetail(detail.db, detail.id);
        showDetail(data, detail.db, detail.id);
        ensureData(["records"]).then(() => {
          if (seq !== routeSeq) return;
          const slot = document.getElementById("pc-history-slot");
          const item = (data.pc ?? []).find((i) => i.id === detail.id);
          if (slot && item) slot.innerHTML = pcHistoryHtml(data, item);
        });
      });
      return;
    }
    ensureData(DETAIL_KEYS[detail.db]).then(() => {
      if (seq !== routeSeq) return; // 別のページへ移動済み
      trackDetail(detail.db, detail.id);
      showDetail(data, detail.db, detail.id);
    });
    return;
  }
  if (DETAIL_ONLY) {
    // 詳細だけ共有ではタブ（一覧）を出さない。タブへのハッシュでも
    // 今の詳細のままにし、URLも最初の詳細へ戻す。最初から詳細が
    // 無ければ表示不可だけ出す。
    detailOnlyRestoreHash();
    const panel = document.getElementById("tab-detail");
    const box = document.getElementById("detail");
    if (panel && box && !panel.classList.contains("active")) {
      for (const t of TABS) document.getElementById(`tab-${t}`)?.classList.remove("active");
      panel.classList.add("active");
      box.innerHTML = `<p class="hint">このページは表示できません。</p>`;
    }
    return;
  }
  const hash = (location.hash || "").replace(/^#/, "");
  const tab = showTab(hash);
  trackTab(tab);
  requestTabRender(tab);
}

function bindTabs() {
  document.querySelectorAll(".nav a, .side-nav a").forEach((a) => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const tab = a.dataset.tab || "top";
      if ((location.hash || "").replace(/^#/, "") === tab) {
        activateRoute();
      } else {
        location.hash = tab;
      }
      window.scrollTo(0, 0);
    });
  });
  window.addEventListener("hashchange", activateRoute);
  activateRoute();
  bindSideNav();
}

function bindLocks() {
  // 合言葉入力は伏せ字なしのテキスト入力（日本語の合言葉を
  // そのままIME変換して打てるようにするため）。
  document.addEventListener("click", (e) => {
    const btn = e.target.closest?.(".cushion-reveal");
    if (!btn) return;
    const gate = btn.closest(".cushion-gate");
    gate?.querySelector(".cushion-body")?.removeAttribute("hidden");
    gate?.querySelectorAll("video[data-cushion-video]").forEach((v) => {
      v.preload = "metadata";
      v.removeAttribute("data-cushion-video");
      v.load?.();
    });
    const heroBox = gate?.querySelector("[data-memo-hero]");
    const slot = document.getElementById("memo-hero-slot");
    if (heroBox && slot) { slot.innerHTML = heroBox.innerHTML; heroBox.remove(); }
    gate?.classList.add("cushion-gate--open");
    gate?.querySelector(".cushion-row")?.remove();
  });
  const dialog = document.getElementById("lock-dialog");
  const titleEl = document.getElementById("lock-title");
  const errorEl = document.getElementById("lock-error");
  const hintEl = document.getElementById("lock-hint");
  const warnEl = document.getElementById("lock-warning");
  const bodyEl = document.getElementById("lock-body");
  const input = document.getElementById("lock-password");

  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".lock-btn");
    if (!btn || btn.classList.contains("more-btn") || !btn.dataset.lockId) return;
    dialog.dataset.lockDb = btn.dataset.lockDb || "";
    dialog.dataset.lockId = btn.dataset.lockId || "";
    dialog._lockTarget = btn.closest("article")?.querySelector(".lock-body-target") ?? null;
    titleEl.textContent = `🔒 ${btn.dataset.title || "鍵付きページ"}`;
    if (hintEl) {
      hintEl.textContent = btn.dataset.hint || "";
      hintEl.hidden = !hintEl.textContent.trim();
    }
    if (warnEl) {
      const src = btn.dataset.warningImage || "";
      const img = warnEl.querySelector("img");
      if (img) img.src = src;
      warnEl.hidden = !src;
    }
    errorEl.hidden = true;
    bodyEl.hidden = true;
    bodyEl.textContent = "";
    input.value = "";
    dialog.showModal();
  });

  document.getElementById("lock-submit").addEventListener("click", async (e) => {
    e.preventDefault();
    if (!input.value) { errorEl.hidden = false; return; }
    const id = dialog.dataset.lockId;
    if (dialog.dataset.lockDb === "records") {
      // 合言葉付き記録：詳細JSONの暗号文を復号し、タイトル等を
      // このタブ内だけ戻して詳細ページを開く。
      try {
        const r = await fetch(`data/detail/records/${id}.json`, { cache: "no-cache" });
        if (!r.ok) throw new Error(String(r.status));
        const detail = await r.json();
        if (!detail?.encrypted) throw new Error("no encrypted");
        const payload = await decryptPayload(detail.encrypted, input.value);
        errorEl.hidden = true;
        unlockedRecords.set(id, payload);
        const item = (data.records ?? []).find((x) => x.id === id);
        if (item) applyUnlockedRecord(item, payload);
        input.value = "";
        dialog.close();
        if (location.hash === `#records/${id}`) showDetail(data, "records", id);
        else if (DETAIL_ONLY) openDetailOnlyPopup("records", id, null);
        else location.hash = `records/${id}`;
      } catch { errorEl.hidden = false; }
      return;
    }
    const item = visibleTalkItems(data.talk).find((t) => t.id === id);
    const enc = item?.encrypted ?? window.__encPayloads?.[id];
    if (!enc) { errorEl.hidden = false; return; }
    try {
      const payload = await decryptPayload(enc, input.value);
      errorEl.hidden = true;
      const html = talkFlowHtml(payload.flow ?? [], { notionImages: true, notionTabA: true });
      if (dialog._lockTarget) {
        dialog._lockTarget.innerHTML = html;
        const lockBox = dialog._lockTarget.closest(".lock-box");
        lockBox?.querySelector("button,p")?.remove();
        lockBox?.querySelector(".warning-image")?.remove();
        dialog.close();
      } else {
        bodyEl.hidden = false;
        bodyEl.innerHTML = html;
      }
      input.value = "";
    } catch { errorEl.hidden = false; }
  });
}

// 一覧カードのホバー色（A案・順番循環、2026-12-19 まる選択）。
// ライトだけ、表示順に赤→橙→黄→緑→青→紫→桃を繰り返す（赤は7枚に1枚）。
// UPDATEの日付グループやMEMO・ILLUST／SESSION／YOUの再描画でも順番が
// 続くよう、タブ／ポップアップ単位で数えて --hover-color を配る。
// ダークは黄緑一色のままなので、CSS側でライト限定にしている。
// PCアイコン・TAGカード・誕生日行など、PC／タグ色や虹枠が意味を持つ
// ものは対象外（既存仕様を優先）。PLAY LOG等のツールチップだけの
// 要素も同じ順番で色を持ち、枠とツールチップの色を揃える。
const HOVER_COLORS = [
  ["#D65468", "#ffffff"], // コーラル（段階④パレット置換、順番は従来通り）
  ["#FA973F", "#2B2B2B"], // オレンジ（明るいので薄黒文字）
  ["#FED435", "#2B2B2B"], // マスタード（明るいので薄黒文字）
  ["#1E8A6E", "#ffffff"], // 深緑
  ["#00A5C3", "#ffffff"], // ティール
  ["#8356C7", "#ffffff"], // 紫
  ["#D94F8A", "#ffffff"], // ピンク
];
const HOVER_COLOR_SELECTOR = [
  ".card", // MEMOテキストカード等
  ".session-card", ".session-table-row", // SESSION
  ".update-tl-card", // UPDATE
  ".update-pc-card", // MEMO・ILLUST画像カード／ON THIS DAY等
  ".you-card[data-detail-id]", // YOU
  ".link-card", // LINK
  ".person-record-card", ".person-other-row", ".person-line-row",
  ".childdb-grid-card", ".tag-illust-card",
  ".tag-related-row[data-person-popup-id]",
  ".cal-entry", ".session-name-link", ".talk-pc-link", // ツールチップ用
].join(", ");
function bindHoverColors() {
  let queued = false;
  const assign = () => {
    queued = false;
    const counts = new Map();
    for (const el of document.querySelectorAll(HOVER_COLOR_SELECTOR)) {
      const root = el.closest("dialog, .tag-popup-backdrop, .tab-panel") ?? document.body;
      const i = counts.get(root) ?? 0;
      counts.set(root, i + 1);
      const [color, on] = HOVER_COLORS[i % HOVER_COLORS.length];
      if (el.style.getPropertyValue("--hover-color") !== color)
        el.style.setProperty("--hover-color", color);
      if (el.style.getPropertyValue("--hover-on") !== on)
        el.style.setProperty("--hover-on", on);
    }
  };
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(assign);
  };
  assign();
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
}

// ホバーツールチップ。色が設定されたPCはそのPCの色背景＋明度で黒/白文字、
// それ以外はライトでカードの循環色（無ければ赤）＋対応する文字色、
// ダークで #b7d94a背景・黒文字。
// 対象は PLAY LOG、SESSION詳細リンク、PCアイコン、PC詳細へのリンクと、
// YOUカードの同卓／遊んだ内訳（詳細画面のホバーでのみ出す）。
function bindSiteTooltip() {
  const tip = document.createElement("div");
  tip.className = "site-tooltip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  document.body.appendChild(tip);
  let current = null;
  const hide = () => {
    tip.hidden = true;
    if (current?.dataset.tooltipTitle != null) {
      current.setAttribute("title", current.dataset.tooltipTitle);
      delete current.dataset.tooltipTitle;
    }
    current = null;
  };
  const clean = (v) => String(v ?? "").replace(/🔒/g, "").trim().replace(/\s+/g, " ");
  const parseColor = (v) => {
    const t = String(v ?? "").trim();
    let m = t.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (m) {
      const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
      return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    }
    m = t.match(/^rgba?\(\s*(\d+)\D+(\d+)\D+(\d+)/i);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  };
  const textOn = ([r, g, b]) => {
    const lin = [r, g, b].map((c) => {
      const x = c / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    const lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    const contrastBlack = (lum + 0.05) / 0.05;
    const contrastWhite = 1.05 / (lum + 0.05);
    return contrastBlack >= contrastWhite ? "#000" : "#fff";
  };
  const paintTip = (el) => {
    const isPc = el.matches(".talk-pc-link, .pc-icon, a[href^='#pc/'], [data-detail-db='pc']:not(.quote-card), .session-name-link[data-session-popup-kind='pc'], .session-table-pc-icon");
    const raw = isPc ? getComputedStyle(el).getPropertyValue("--pc-color") : "";
    const rgb = parseColor(raw);
    if (rgb) {
      tip.style.background = `rgb(${rgb.join(" ")})`;
      tip.style.color = textOn(rgb);
    } else if (document.documentElement.dataset.theme === "light") {
      // ライトでは、PC色が無いものはカードの循環色に合わせる
      // （黄色・橙など明るい色は黒文字）。色が配られていない
      // 要素（色なしPCアイコン等）は従来の赤＋白文字。
      const hoverRgb = parseColor(getComputedStyle(el).getPropertyValue("--hover-color"));
      if (hoverRgb) {
        tip.style.background = `rgb(${hoverRgb.join(" ")})`;
        tip.style.color = getComputedStyle(el).getPropertyValue("--hover-on").trim() || textOn(hoverRgb);
      } else {
        tip.style.background = "#D65468";
        tip.style.color = "#fff";
      }
    } else {
      // ダークでも循環色（段階④）。色が無い要素はマスタード＋薄黒。
      const hoverRgb = parseColor(getComputedStyle(el).getPropertyValue("--hover-color"));
      if (hoverRgb) {
        tip.style.background = `rgb(${hoverRgb.join(" ")})`;
        tip.style.color = getComputedStyle(el).getPropertyValue("--hover-on").trim() || textOn(hoverRgb);
      } else {
        tip.style.background = "#FED435";
        tip.style.color = "#2B2B2B";
      }
    }
  };
  const textFor = (el) => {
    if (!el) return "";
    const title = clean(el.dataset.tooltip || el.getAttribute("title"));
    if (title && title !== "詳細プロフィールを開く") return title;
    const nameEl = el.querySelector?.(".session-title, .pc-icon-name, .vcard-name, .birthday-name, .memo-linked-pc-name, .update-tl-title");
    if (nameEl) return clean(nameEl.textContent);
    const aria = clean(el.getAttribute("aria-label")).replace(/の詳細プロフィールを開く$/, "");
    if (aria) return aria;
    return clean(el.textContent);
  };
  // 表形式のPC名（F案）はアイコン／+n のホバーと、行フォーカスで出す。
  // 行そのものはマウスホバーでは出さない（:focus 付きで拾う）。
  // 本文吹き出しのアイコン・名前プレートは対象外（2026-12-23 まる希望:
  // 顔に被るホバー文字は無し。aria-label は読み上げ用に残す）。
  const TOOLTIP_SELECTOR = ".talk-pc-link, .cal-entry, .session-card[data-detail-db='records'], .pc-icon, a[href^='#pc/']:not(.speech-icon):not(.speech-plate), [data-detail-db='pc']:not(.quote-card), .share-copy-btn[data-tooltip], .session-name-link[data-session-popup-kind='pc'], .you-card[data-tooltip], .session-table-pc-icon[data-tooltip], .session-table-pc-more[data-tooltip], .session-table-row[data-tooltip]:focus";
  const show = (el) => {
    if (!el || el === current) return false;
    const text = textFor(el);
    if (!text) { hide(); return false; }
    hide();
    current = el;
    if (el.hasAttribute("title")) {
      el.dataset.tooltipTitle = el.getAttribute("title");
      el.removeAttribute("title");
    }
    tip.textContent = text;
    paintTip(el);
    tip.hidden = false;
    return true;
  };
  // 全体90%はCSS zoom（anim.css）で掛かっている。clientXや
  // getBoundingClientRectは画面上の実座標、fixed要素のleft/topと
  // offsetWidthはzoom前のレイアウト座標なので、そのまま混ぜると
  // 右へ行くほどラベルが左へずれ、左側ではカーソルに被る。
  // 位置決めは実座標で行い、最後にzoomで割ってleft/topへ入れる。
  const tipZoom = () => parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
  const placeTip = (x, y) => {
    const zoom = tipZoom();
    const w = tip.offsetWidth * zoom, h = tip.offsetHeight * zoom;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(8, window.innerHeight - h - 8);
    tip.style.left = `${Math.min(Math.max(8, x), maxX) / zoom}px`;
    tip.style.top = `${Math.min(Math.max(8, y), maxY) / zoom}px`;
  };
  const placeTipAtCursor = (e) => {
    const zoom = tipZoom();
    const pad = 14;
    const w = tip.offsetWidth * zoom, h = tip.offsetHeight * zoom;
    let x = e.clientX + pad, y = e.clientY + pad;
    if (x + w > window.innerWidth - 8) x = e.clientX - w - pad;
    if (y + h > window.innerHeight - 8) y = e.clientY - h - pad;
    placeTip(x, y);
  };
  document.addEventListener("mouseover", (e) => {
    if (show(e.target.closest?.(TOOLTIP_SELECTOR))) placeTipAtCursor(e);
  });
  // キーボードフォーカスでも出す（YOUカードの内訳など）。
  // 位置は要素の上、収まらなければ下。左右は画面端8px以内に収める。
  document.addEventListener("focusin", (e) => {
    const el = e.target.closest?.(TOOLTIP_SELECTOR);
    if (!el || !show(el)) return;
    const r = el.getBoundingClientRect();
    const h = tip.offsetHeight * tipZoom();
    const y = r.top - h - 8 >= 8 ? r.top - h - 8 : r.bottom + 8;
    placeTip(r.left, y);
  });
  document.addEventListener("focusout", (e) => {
    if (current && !current.contains(e.relatedTarget) && !current.matches(":hover")) hide();
  });
  document.addEventListener("mousemove", (e) => {
    if (tip.hidden) return;
    placeTipAtCursor(e);
  });
  document.addEventListener("mouseout", (e) => {
    if (current && !current.contains(e.relatedTarget)
      && !current.contains(document.activeElement)) hide();
  });
  document.addEventListener("click", hide, true);
  window.addEventListener("scroll", hide, { passive: true });
}

// ライト／ダーク切り替え。誰が開いても最初はライトで、選択は保存しない
// （その場ではダークに切り替えられるが、開き直すとライトに戻る）。
// 描画前の反映は index.html の head の小さなスクリプトが行う。
function bindThemeToggle() {
  const btn = document.getElementById("theme-toggle");
  if (!btn) return;
  const sync = () => {
    const light = document.documentElement.dataset.theme === "light";
    const label = light ? "ダークモードに切り替え" : "ライトモードに切り替え";
    btn.setAttribute("aria-label", label);
    btn.title = label;
    btn.setAttribute("aria-pressed", String(light));
  };
  sync();
  // ダーク新UIは確認中のため合言葉ゲート付き（2027-01-02 まる決定 E案）。
  // ライトは今まで通り誰でも見られる。合言葉そのものは置かず、
  // SHA-256 ハッシュだけを照合する（静的サイトのため完全な非公開では
  // ないことは、まる了承済み）。一度通ればそのタブの間は再入力なし。
  const DK_HASH = "d6a58d2835c04dc59f587b03084245d311605658042bf65c3547d3826ea4ce7c";
  const dkUnlocked = () => {
    try { return sessionStorage.getItem("postlog-dark-unlocked") === "1"; }
    catch (e) { return false; }
  };
  const toDark = () => {
    delete document.documentElement.dataset.theme;
    try { localStorage.removeItem("post-record-theme"); } catch (e) {}
    sync();
  };
  const askDarkPassphrase = () => {
    document.querySelector(".dk-gate")?.remove();
    const gate = document.createElement("div");
    gate.className = "dk-gate";
    gate.innerHTML = `<form class="dk-gate-box" role="dialog" aria-modal="true" aria-label="ダークモードの合言葉">
      <h2>DARK MODE</h2>
      <p>POST LOG // DARK SYSTEM — 合言葉を入力してね</p>
      <label>合言葉 <input type="text" autocomplete="off" autocapitalize="none"
        autocorrect="off" spellcheck="false" placeholder="合言葉を入力" required></label>
      <p class="dk-gate-error" aria-live="polite"></p>
      <div class="dk-gate-actions">
        <button type="button" class="dk-gate-cancel">やめる</button>
        <button type="submit" class="dk-gate-ok">開く</button>
      </div></form>`;
    document.body.appendChild(gate);
    const input = gate.querySelector("input");
    const error = gate.querySelector(".dk-gate-error");
    input.focus();
    gate.querySelector(".dk-gate-cancel").addEventListener("click", () => gate.remove());
    gate.addEventListener("click", (e) => { if (e.target === gate) gate.remove(); });
    gate.querySelector("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const value = input.value.normalize("NFC").trim();
      try {
        const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
        const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
        if (hex === DK_HASH) {
          try { sessionStorage.setItem("postlog-dark-unlocked", "1"); } catch (err) {}
          gate.remove();
          toDark();
        } else {
          error.textContent = "合言葉が違うみたい。もう一度どうぞ。";
          input.select();
        }
      } catch (err) {
        error.textContent = "この環境では確認できなかったよ。";
      }
    });
  };
  btn.addEventListener("click", () => {
    const toLight = document.documentElement.dataset.theme !== "light";
    if (toLight) {
      document.documentElement.dataset.theme = "light";
      try { localStorage.removeItem("post-record-theme"); } catch (e) {}
      sync();
    } else if (dkUnlocked()) {
      toDark();
    } else {
      askDarkPassphrase();
    }
  });
}

function main() {
  bindThemeToggle();
  bindTalkHeaderTrigger();
  onKeyLoaded = (key) => {
    if (key === "pc" || key === "tags") buildPcFilterOptions();
    if (key === "memos" || key === "pc") buildMemoFilterOptions();
    if (key === "records") buildSessionFilterOptions();
  };

  buildPcChipPanels();
  const search = document.getElementById("pc-search");
  const rerenderPc = () => {
    if (renderedTabs.has("pc")) renderPc(data, search.value, currentPcFilters());
  };
  let searchTimer = null;
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(rerenderPc, 120);
  });
  document.addEventListener("pc-filters-changed", rerenderPc);
  document.getElementById("pc-filter-reset")?.addEventListener("click", () => {
    search.value = "";
    for (const f of PC_FILTERS) {
      pcFilterSelections[f.key] = new Set();
      syncPcFilterPanel(f);
    }
    rerenderPc();
  });

  // MEMO絞り込みの再描画は PC/tags の到着に依存させない。
  // （MEMOタブへ直接来るとチップだけ出て、押しても一覧が変わらなかった）
  buildMemoChipPanels();
  const memoSearch = document.getElementById("memo-search");
  const rerenderMemo = () => {
    if (renderedTabs.has("memo")) renderMemos(data);
  };
  let memoSearchTimer = null;
  memoSearch?.addEventListener("input", () => {
    clearTimeout(memoSearchTimer);
    memoSearchTimer = setTimeout(() => { shown.memo = 60; rerenderMemo(); }, 120);
  });
  document.addEventListener("memo-filters-changed", () => { shown.memo = 60; rerenderMemo(); });
  document.getElementById("memo-filter-reset")?.addEventListener("click", () => {
    if (memoSearch) memoSearch.value = "";
    for (const f of MEMO_FILTERS) {
      memoFilterSelections[f.key] = new Set();
      syncMemoFilterPanel(f);
    }
    shown.memo = 60;
    rerenderMemo();
  });

  document.querySelectorAll(".sub-tab[data-memo-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      memoSubTab = btn.dataset.memoTab || "memo";
      trackTab("memo");
      document.querySelectorAll(".sub-tab[data-memo-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      shown.memo = 60;
      if (renderedTabs.has("memo")) renderMemos(data);
    });
  });

  document.querySelectorAll(".sub-tab[data-tag-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      tagSubTab = btn.dataset.tagTab || "tag";
      document.querySelectorAll(".sub-tab[data-tag-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      if (!renderedTabs.has("tag")) return;
      renderTags(data);
      // 用語の紐づけ（一緒に遊んだ人・セッション）の名前解決用。
      // タグ側だけ見る人には重い記録データを読み込ませない。
      if (tagSubTab === "yougo") {
        ensureData(["people", "records", "memos", "talk"]).then(() => {
          if (tagSubTab === "yougo" && renderedTabs.has("tag")) renderTags(data);
        });
      }
    });
  });

  // 詳細・TALK一覧・ポップアップ内など、どこに出たタブでも効くよう全体で1回だけ。
  bindTalkTabs(document.body);

  // SESSION絞り込みの再描画は他データの到着に依存させない（MEMOと同じ）。
  buildSessionChipPanels();
  const sessionSearch = document.getElementById("session-search");
  const rerenderSession = () => {
    if (renderedTabs.has("session")) renderSessions(data);
  };
  let sessionSearchTimer = null;
  sessionSearch?.addEventListener("input", () => {
    clearTimeout(sessionSearchTimer);
    sessionSearchTimer = setTimeout(() => { shown.records = 30; rerenderSession(); }, 120);
  });
  document.addEventListener("session-filters-changed", () => { shown.records = 30; rerenderSession(); });
  applySessionView();
  document.querySelectorAll(".session-view-btn[data-session-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sessionView = ["grid", "list", "table"].includes(btn.dataset.sessionView)
        ? btn.dataset.sessionView : "list";
      try { localStorage.setItem("post-log-session-view", sessionView); } catch (e) {}
      applySessionView();
      // 形式ごとに中身の形が違う（カード／表の行）ので、クラスだけ
      // 替えても崩れる。切り替え時は必ず描き直す。
      rerenderSession();
    });
  });
  document.getElementById("session-filter-reset")?.addEventListener("click", () => {
    if (sessionSearch) sessionSearch.value = "";
    for (const f of SESSION_FILTERS) {
      sessionFilterSelections[f.key] = new Set();
      syncSessionFilterPanel(f);
    }
    shown.records = 30;
    rerenderSession();
  });

  renderTopProfile();
  bindHoverColors();
  bindSiteTooltip();
  bindDetailLinks();
  bindLightbox();
  bindLocks();
  bindTabs();
}

main();

// PCボード切替の初期化（データが空なら切替自体を出さない＝B案）。
document.addEventListener("DOMContentLoaded", () => {
  const section = document.querySelector("#tab-pc .section");
  const h2 = section?.querySelector("h2");
  if (!section || !h2) return;
  const toggle = document.createElement("div");
  toggle.id = "pc-board-toggle";
  toggle.className = "sub-tabs pc-view-tabs";
  toggle.setAttribute("role", "tablist");
  toggle.setAttribute("aria-label", "一覧とボードの切り替え");
  toggle.hidden = true;
  toggle.innerHTML = `<button type="button" class="sub-tab active" data-pc-view="list">一覧</button>` +
    `<button type="button" class="sub-tab" data-pc-view="board">ボード</button>`;
  h2.after(toggle);
  const board = document.createElement("div");
  board.id = "pc-board"; board.hidden = true;
  section.appendChild(board);
  for (const b of toggle.querySelectorAll(".sub-tab"))
    b.addEventListener("click", () => setBoardView(b.dataset.pcView));
  document.addEventListener("click", (e) => {
    if (!e.target.closest?.("[data-board-open]")) return;
    location.hash = "#pc";
    loadBoards().then(() => setBoardView("board"));
  });
});

// E案（2027-01-02 まる許可）: 下線タブ（.sub-tabs）の選択下線が
// 220ms で滑って移動する。対象は単一選択の下線タブ群だけ
// （MEMO・ILLUST種類／タグ・用語／一覧・ボード／ボードのテンプレ）。
// 多重展開のTAG小分類やフィルターは対象外。
// まる が明示的に選んだ動きなので reduced-motion でも見えるまま。
(() => {
  const lastPos = new Map(); // 再描画されるタブ群（ボードのテンプレ）用
  const keyOf = (box) => box.getAttribute("aria-label") || box.className;
  function place(box, animate) {
    const btn = box.querySelector(".sub-tab.active");
    const ind = box.querySelector(":scope > .tab-underline-indicator");
    if (!btn || !ind || !btn.offsetWidth) return;
    const x = btn.offsetLeft, w = btn.offsetWidth;
    const y = btn.offsetTop + btn.offsetHeight - 3;
    const prev = lastPos.get(keyOf(box));
    if (animate && prev && (prev.x !== x || prev.w !== w || prev.y !== y)) {
      // 再描画直後でも前の位置から滑らせる
      ind.style.transition = "none";
      ind.style.transform = `translate(${prev.x}px,${prev.y}px)`;
      ind.style.width = `${prev.w}px`;
      void ind.offsetWidth;
      ind.style.transition = "";
    }
    ind.style.transform = `translate(${x}px,${y}px)`;
    ind.style.width = `${w}px`;
    lastPos.set(keyOf(box), { x, y, w });
    if (!box.classList.contains("has-tab-indicator"))
      box.classList.add("has-tab-indicator");
    if (!box.classList.contains("tab-indicator-ready"))
      setTimeout(() => box.classList.add("tab-indicator-ready"), 0);
  }
  function enhance(box) {
    if (box.dataset.tabIndicator) { place(box, true); return; }
    box.dataset.tabIndicator = "1";
    const ind = document.createElement("span");
    ind.className = "tab-underline-indicator";
    ind.setAttribute("aria-hidden", "true");
    box.appendChild(ind);
    place(box, true);
    new MutationObserver(() => place(box, true))
      .observe(box, { attributes: true, attributeFilter: ["class"], subtree: true });
    new ResizeObserver(() => place(box, false)).observe(box);
    // 非表示パネル内では幅が取れないので、見えた時に置き直す
    new IntersectionObserver((es) => { if (es[0].isIntersecting) place(box, false); }).observe(box);
  }
  let scanQueued = false;
  function scan() {
    if (scanQueued) return;
    scanQueued = true;
    setTimeout(() => {
      scanQueued = false;
      document.querySelectorAll(".sub-tabs").forEach(enhance);
    }, 0);
  }
  document.addEventListener("DOMContentLoaded", () => {
    scan();
    // 後から生えるタブ群（ボード切替・テンプレ）も拾う
    new MutationObserver(() => scan())
      .observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", scan);
    document.fonts?.ready.then(scan);
  });
})();
