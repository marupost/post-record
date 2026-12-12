// Post Record — 表示スクリプト。site/data/*.json を fetch して表示する

const KEYS = ["pc", "records", "memos", "tags", "people", "others-children", "games", "misc-quotes", "talk"];

const DISPLAY_FALLBACK = {
  pc: { title: "キャラ名", reading: "名前", intro: "一言紹介", system: "システム", status: "状態", species: "種族", gender: "性別", lastPlayed: "直近稼働", sort: "整列", birthday: "誕生日", birthdayLabel: "誕生日表示用", birthdayFree: "誕生日自由記入枠", lastUpdated: "最終更新日時", age: "年齢", height: "身長", weight: "体重", hair: "髪色", eye: "瞳色", attribute: "属性", alignment: "ｱﾗｲﾒﾝﾄ", attributeTags: "属性タグ", representative: "代表シナリオ", face: "見目ある？" },
  records: { title: "シナリオタイトル", system: "システム", status: "状態", date: "開始日", endDate: "終了日", role: "立場", format: "形式", sort: "並び変えるよ！", gm: "ɢᴍ", pl: "ᴘʟ", pcNames: "ᴘᴄ", pcText: "PCテキスト用" },
  memos: { title: "タイトル", genre: "ɢᴇɴʀᴇ", type: "ᴛʏᴘᴇ", spoiler: "ネタバレ有無", isImage: "絵～？", isVideo: "動画～？", date: "最終更新" },
  tags: { title: "名前", group: "大分類", sub: "小分類", overview: "概要", description: "説明", count: "PCリスト" },
  people: { title: "名前", group: "集合", relation: "関係", count: "同卓回数", played: "遊んだ回数" },
  "others-children": { title: "名前", note: "読み方", date: "数式" },
  games: { title: "名前", date: "📅", game: "🎮", members: "👥 メンバー" },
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
  const cols = Array.isArray(colors) ? colors : [];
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
    if (key === "memos" && !display.date) display.date = props["投稿日"] ?? "";
    if (key === "tags") {
      display.count = Array.isArray(props["PCリスト"]) ? props["PCリスト"].length : 0;
      if (display.count) display.pcIds = props["PCリスト"];
    }
  }
  const title = key === "misc-quotes"
    ? (asString(display.pcName) || "（PC不明）")
    : (asString(display.title) || asString(item.title) || "(無題)");
  return { ...item, display, title };
}

const TAB_KEYS = {
  top: ["pc", "records", "games", "misc-quotes"],
  update: ["pc", "memos"],
  session: ["records", "pc", "people"], // people は GM / PL の名前解決用
  pc: ["pc"],
  tag: ["tags", "pc"], // pc は紐づく PC の顔アイコン・名前解決用
  memo: ["memos", "talk"],
  you: ["people", "others-children"],
};
const DETAIL_KEYS = {
  pc: ["pc", "records"],
  records: ["records", "pc", "people"],
  memos: ["memos", "pc"], // pc は紐づく PC のアイコン・名前解決用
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
      const r = await fetch(`data/${key}.json`);
      if (!r.ok) throw new Error(`${key}: ${r.status}`);
      const value = await r.json();
      if (!Array.isArray(value)) throw new Error(`${key}: not an array`);
      data[key] = value.map((item) => normalize(key, item));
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
        const r = await fetch("data/summary.json");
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
// Notion の数式ブロック／インライン数式は、同期時に装飾コマンド入りの
// ここでは原文の文字をそのまま保ち、色箱・太字・文字サイズなどの
// 装飾だけを HTML/CSS に変換する。未知のコマンドは中身の文字だけを出し、
// 壊れた入力（閉じていない波括弧、余った $ など）でも落ちない。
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

// 暗い背景で読めない文字色は、白方向へ寄せて読みやすくする。
// 色箱の中の文字色は、箱の色とのコントラストで決め直す。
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

// LaTeX 入り文字列を HTML にする。equation=true は数式ブロック用で、
// 未知のコマンドだけでも装飾として処理する。通常文では既知のコマンドか
// $...$ の中身にコマンドがあるときだけ変換し、それ以外は原文のまま出す。
function richTextHtml(value, options = {}) {
  const src = String(value ?? "");
  if (!src) return "";
  const hasCommand = [...src.matchAll(/\\([A-Za-z]+)/g)].some((m) => LATEX_COMMANDS.has(m[1]) || LATEX_SYMBOLS[m[1]]);
  if (!options.equation && !hasCommand) return esc(src);
  return latexParse(src, { plain: false }).render({});
}

// 属性値・ツールチップ・document.title 用に、装飾を外した素の文字にする。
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
    const effective = style.onBox ? style : { ...style, color: latexReadableColor(style.color) };
    return effective.color || effective.fontSize || effective.decls?.length
      ? `<span${latexStyleAttr(effective)}>${html}</span>` : html;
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

  // 引数を1つ読む。波括弧が無ければ次の1文字（\frac12 など）。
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

  // 宣言（\sf \scriptsize \color{...} など）は、直後の箱・引数付き
  // コマンドにだけ効かせ、その後は宣言前の状態へ戻す。インライン数式の
  // 境界が同期時に消えていて、ラベルチップの後ろの通常文まで
  // 小さく白くならないようにするための扱い。宣言の後に通常文が
  // 続く場合は、その行の終わりまで効く。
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

      // バックスラッシュ以降
      const next = src[pos + 1] ?? "";
      if (!/[A-Za-z]/.test(next)) {
        pos += 2;
        if (next === "\\") {
          // \\ は改行。任意引数 [..] は読み飛ばす。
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
          // 負の空白は無視する。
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

      // 文字サイズ・書体の宣言。直後に波括弧があればその中身だけに効く。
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
        const fg = bg ? latexReadableColor(style.color, bg) : latexReadableColor(style.color);
        const innerStyle = { ...style, decls: [...style.decls], color: fg || style.color, onBox: Boolean(bg) || style.onBox };
        const inner = parseFragment(innerSrc, innerStyle);
        if (plain) {
          out += inner;
        } else {
          const styles = [];
          if (bg) styles.push(`background:${bg}`);
          if (name !== "colorbox") styles.push(`border:1px solid ${frame || "currentColor"}`);
          if (innerStyle.color) styles.push(`color:${innerStyle.color}`);
          if (style.fontSize) styles.push(`font-size:${style.fontSize}`);
          if (style.decls.length) styles.push(...style.decls);
          const cls = name === "colorbox" ? "latex-colorbox" : "latex-fbox";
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

      // 未知のコマンド：波括弧の引数があれば中身の文字だけを出す。
      // 引数が無ければコマンド名自体は出さない。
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

function lockBadge() {
  return `<span class="badge lock">🔒 鍵付き</span>`;
}

function loadErrorHtml() {
  return `<p class="hint">データを読み込めませんでした。時間をおいて再度お試しください。</p>`;
}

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

// SESSION は最初30件で、「もっと見る」で30件ずつ増やす。
const shown = { pc: 100, records: 30, others: 200, talk: 30 };

// ---- TOPタブの日付ロジック（ここが重要）----
// 「今日」はページを開いた瞬間に JST（Asia/Tokyo）で計算する。
// 日付をどこにもハードコードしない。2026-12-12 の例（12月生まれ 9人、
// 当日 2人、n年前の今日 3件）はあくまで今日の期待値で、明日になれば
// リストは自動で変わる。同期スクリプト側では日付の判定をしない。
// now 引数はテスト用（ふだんは今この瞬間が入る）。
function jstTodayParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { y: get("year"), m: get("month"), d: get("day") };
}

// "YYYY-MM-DD"（または先頭10文字がその形の日時）から月日だけを抜く。
// 年は誕生日では任意の値が入っているので、比較には月日だけを使う。
function monthDay(dateStr) {
  if (!dateStr) return null;
  const m = String(dateStr).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

// ISO 時刻（UTC）を JST の YYYY-MM-DD にする。lastEdited は UTC のため
// そのまま slice(0, 10) すると Notion の表示（JST）と1日ずれることがある。
// 例：2026-11-22T23:52:00.000Z は JST では 2026-11-23。
function jstDate(iso) {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return String(iso).slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(t));
}

// UPDATE の PC の「最終更新日」：Notion プロパティ「最終更新日時」の値
// （display.lastUpdated、古い JSON では properties から読む）。
// item.lastEdited（page.last_edited_time）ではない。
function pcUpdateDate(item) {
  const d = item.display ?? {};
  return asString(d.lastUpdated) || asString(item.properties?.["最終更新日時"]) || "";
}

// UPDATE PC の並び順：プロパティ「最終更新日時」降順（空は後ろ、
// 同日は lastEdited 降順→タイトル順）。fetch-notion.mjs と同じルール。
function compareUpdatePc(a, b) {
  const pa = pcUpdateDate(a);
  const pb = pcUpdateDate(b);
  if (pa !== pb) return pb.localeCompare(pa);
  const ea = String(a.lastEdited ?? "");
  const eb = String(b.lastEdited ?? "");
  if (ea !== eb) return eb.localeCompare(ea);
  return String(a.display?.title ?? "").localeCompare(String(b.display?.title ?? ""), "ja");
}

// BIRTHDAY：誕生日の月が今月と一致する PC。月日昇順。
// 誕生日が空（自由記入枠だけ）の PC は月が分からないので出せない。
// 返す各件：{ title, label, isToday, cover, systems, intro }。
// cover は同期時にダウンロード済みのローカルパス（無ければ "" で
// プレースホルダ表示）。label は「MM/DD」か自由記入枠。
function birthdayItems(pcList, today) {
  return (pcList ?? [])
    .map((p) => {
      const d = p.display ?? {};
      const md = monthDay(d.birthday);
      if (!md || md.m !== today.m) return null;
      const label = asString(d.birthdayLabel) || asString(d.birthdayFree)
        || `${String(md.m).padStart(2, "0")}/${String(md.d).padStart(2, "0")}`;
      return {
        id: p.id, title: p.title, label, isToday: md.d === today.d, m: md.m, d: md.d,
        cover: asString(d.coverLocal), systems: asArray(d.system), intro: asString(d.intro),
        color: pcColor(p),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.d - b.d || a.title.localeCompare(b.title, "ja"));
}

// 状態が「終幕」の記録。Notion の数式「シナリオ日付☑」と同じ判定を
// 生の日付から JS で行う（Notion の now() はキャッシュで前日が残ることが
// あるため、保存ビューの結果はそのまま使わない）。
// 返す各件：{ title, yearsAgo, date, firstImage, system, status, role, format, sort }。
// 同年のもの（0年前）は含めない。firstImage は同期時にダウンロード済みの
// 本文の最初の画像のローカルパス（無ければ "" でプレースホルダ表示）。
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
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.yearsAgo - a.yearsAgo || String(b.sort).localeCompare(String(a.sort)));
}

// TOPタブの画像カード（BIRTHDAY / ON THIS DAY 用）。
// UPDATE の PC カード（.update-pc-card）と同じ見た目にする：
// 画像がカードいっぱい、名前は左下に常に表示、日付は右上のチップ、
// オンマウス／フォーカス／タップでオーバーレイが出る。
// opts: { cover, name, chip, todayBadge, hoverHtml, extraClass, color }
// color は PC の Color プロパティの色（"#F5C511" の形）。ある場合だけ
// カードに --pc-color として付け、ホバー時の光の色をその PC の色にする。
// 無い場合（記録のカードなど）は何も付けず、既定のアクセント色で光る。
function topImageCard(opts) {
  const style = opts.color ? ` style="--pc-color:${esc(opts.color)}"` : "";
  const detail = opts.detailDb && opts.detailId
    ? ` data-detail-db="${esc(opts.detailDb)}" data-detail-id="${esc(opts.detailId)}"` : "";
  return `
    <article class="update-pc-card${opts.extraClass ? ` ${opts.extraClass}` : ""}" tabindex="0"${style}${detail}>
      <div class="update-pc-cover">
        <div class="update-pc-cover--none"><span>NO COVER</span></div>
        ${opts.cover ? `<img class="update-pc-cover-img" src="${esc(opts.cover)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
        ${opts.todayBadge ? `<span class="update-pc-today">今日！</span>` : ""}
        <span class="update-pc-date">${esc(opts.chip || "")}</span>
        <span class="update-pc-name">${richTextHtml(opts.name)}</span>
        <div class="update-pc-hover">${opts.hoverHtml || ""}</div>
      </div>
    </article>`;
}

// ホバーの無い端末向け。1つのグリッドには1回だけ結び付ける。
function bindCardTap(grid) {
  if (!grid || grid.dataset.tapBound) return;
  grid.dataset.tapBound = "1";
  grid.addEventListener("click", (e) => {
    const card = e.target?.closest?.(".update-pc-card");
    if (card && !card.dataset.detailId) card.classList.toggle("show-info");
  });
}

// 遊びの記録カレンダーの月グリッド（純粋関数）。
// entriesByDate: { "YYYY-MM-DD": [表示する文字列, ...] }。
// 曜日は UTC で計算する（JST の日付文字列とずれないようにするため）。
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

// 雑一言紹介：表示する？ が yes のものだけ、整列の昇順。
// icon は同期スクリプトが落とした PC の アイコン画像（display.iconLocal）。
// 古い JSON には iconLocal が無いので、その場合は PC のカバー画像で代用する。
// どちらも無ければ "" で、アイコン無しで表示する。
// 返す各件：{ pcName, text, sort, icon }。
function quoteItems(quotes, pcList) {
  const pcCovers = new Map((pcList ?? []).map((p) => [p.id, asString(p.display?.coverLocal)]));
  return (quotes ?? [])
    .map((q) => {
      const d = q.display ?? {};
      const show = asString(d.show);
      if (show && show.toLowerCase() !== "yes") return null;
      const text = asString(d.text);
      if (!text) return null;
      const pcIds = Array.isArray(d.pc) ? d.pc : [];
      const icon = asString(d.iconLocal)
        || pcIds.map((id) => pcCovers.get(id)).find(Boolean) || "";
      return { pcName: q.title, text, sort: Number(d.sort) || 0, icon };
    })
    .filter(Boolean)
    .sort((a, b) => a.sort - b.sort || a.pcName.localeCompare(b.pcName, "ja"));
}

// ---- PCタブのサブタブ ----
// PCタブの中に「直近稼働」「更新」「番号」の3つの並び替えタブがある。
// 状態はモジュール変数で持ち、renderPc が読む。
let pcSubTab = "lastPlayed";

// 直近稼働の値。display.lastPlayed、古い JSON では properties から読む。
// 実データでは "YYYY-MM-DD" の文字列（334/343件に値あり、9件は空）。
function pcLastPlayed(item) {
  const d = item.display ?? {};
  return asString(d.lastPlayed) || asString(item.properties?.["直近稼働"]) || "";
}

// 整列の値。実データでは 1〜323 の整数（343件全件に値あり）。
// 空文字・空欄・数値でないものは NaN（無いものとして扱う）。
// 注意：Number("") は 0 になるので、空文字は先に弾くこと。
function pcSortValue(item) {
  const raw = item.display?.sort ?? item.properties?.["整列"];
  if (raw === "" || raw == null) return NaN;
  const v = Number(raw);
  return Number.isFinite(v) ? v : NaN;
}

// 直近稼働の降順。値が無い PC は後ろに回す。同日の場合は整列の降順、
// さらにタイトル順。
function comparePcLastPlayed(a, b) {
  const pa = pcLastPlayed(a);
  const pb = pcLastPlayed(b);
  if (pa !== pb) return pb.localeCompare(pa);
  const sa = pcSortValue(a);
  const sb = pcSortValue(b);
  if (sa !== sb) {
    if (Number.isNaN(sa)) return 1;
    if (Number.isNaN(sb)) return -1;
    return sb - sa;
  }
  return String(a.display?.title ?? "").localeCompare(String(b.display?.title ?? ""), "ja");
}

// 整列の降順。値が無い PC は後ろに回す（実データでは全件に値がある）。
function comparePcNumber(a, b) {
  const sa = pcSortValue(a);
  const sb = pcSortValue(b);
  if (sa !== sb) {
    if (Number.isNaN(sa)) return 1;
    if (Number.isNaN(sb)) return -1;
    return sb - sa;
  }
  return String(a.display?.title ?? "").localeCompare(String(b.display?.title ?? ""), "ja");
}

// 番号タブのグループ分け：整列を50区切りで分ける。
// base = floor(整列/50)*50。ラベルは "300–349" の形。
// 整列が無い／数値でないものは最後の「その他」グループに入れる。
// 返す順序は base の降順（大きい番号が先）。
function pcNumberGroups(items) {
  const groups = new Map(); // base（数値）または "other" -> items
  for (const item of items) {
    const v = pcSortValue(item);
    const key = Number.isNaN(v) ? "other" : Math.floor(v / 50) * 50;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const numeric = [...groups.keys()].filter((k) => k !== "other").sort((a, b) => b - a);
  const ordered = numeric.map((base) => ({ label: `${base}–${base + 49}`, items: groups.get(base) }));
  if (groups.has("other")) ordered.push({ label: "その他", items: groups.get("other") });
  return ordered;
}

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
  const old = list.parentElement.querySelector(".more-btn");
  if (old) old.remove();
  // アイコン選択＋プレビュー（panels.js）。番号タブは 50 区切りの
  // ラベル付きグループ、それ以外は並び順そのままの1グループ。
  if (pcSubTab === "number") {
    const groups = pcNumberGroups([...filtered].sort(comparePcNumber));
    renderPcSelect(list, groups);
    return;
  }
  const sorted = [...filtered].sort(pcSubTab === "updated" ? compareUpdatePc : comparePcLastPlayed);
  renderPcSelect(list, [{ label: null, items: sorted }]);
}

// ---- SESSIONタブ ----
// 並び順は記録プロパティ「日付」と同じ決め方：終了日があれば終了日、
// なければ開始日の新しい順。日付が無い記録は後ろに回す。
// 並び変えるよ！ は同じ日付を "YYYY/MM/DD" にしたもの。
// fetch-notion.mjs の sessionDateKey / sortItems と同じルールにすること
// （画像を落とす対象と、表示する対象を一致させるため）。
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

// 日付の表示。終了日があれば「開始日 → 終了日」、無ければ開始日だけ。
// スクリーンショット（Notion の SESSION ギャラリー）に合わせて
// "2026/11/11 → 2026/12/09" の形にする。
function formatSessionDate(display) {
  const start = String(display?.date || "").slice(0, 10);
  const end = String(display?.endDate || "").slice(0, 10);
  const f = (s) => s.replaceAll("-", "/");
  if (end && end !== start) return `${f(start)} → ${f(end)}`;
  return start ? f(start) : "";
}

// 記録の GM / PL / PC の名前を解決する。優先順位は
// pcById / peopleById は id → 名前の Map。返す pc は "、" 区切りの文字列。
function sessionPeople(item, pcById, peopleById) {
  const d = item.display ?? {};
  const props = item.properties ?? {};
  const resolveIds = (ids, map) => (Array.isArray(ids) ? ids : [])
    .map((id) => map.get(id)).filter(Boolean).join("、");
  const gm = asString(d.gm ?? props["ɢᴍ"]) || resolveIds(props["GMLIST"], peopleById);
  const pl = asString(d.pl ?? props["ᴘʟ"]) || resolveIds(props["PLLIST"], peopleById);
  let pc = asArray(d.pcNames ?? props["ᴘᴄ"]);
  if (!pc.length) {
    const t = asString(d.pcText ?? props["PCテキスト用"]);
    if (t) pc = [t];
  }
  if (!pc.length) {
    const names = resolveIds(props["自PCLIST"], pcById);
    if (names) pc = [names];
  }
  return { gm, pl, pc: pc.join("、") };
}

function renderSessions(data, status) {
  const list = document.getElementById("session-list");
  if (data.failed.has("records")) {
    list.innerHTML = loadErrorHtml();
    return;
  }
  const filtered = data.records.filter((r) => !status || asString(r.display.status) === status);
  filtered.sort(compareSessions);
  const visible = filtered.slice(0, shown.records);
  const pcById = new Map(data.pc.map((p) => [p.id, p.title]));
  const peopleById = new Map(data.people.map((p) => [p.id, p.title]));
  list.innerHTML = visible.map((r) => {
    const d = r.display;
    if (r.locked) {
      // 鍵付きの卓はタイトルと鍵ボタンだけ。GM / PL / PC や画像は出さない。
      return `
    <article class="session-card">
      <div class="update-pc-cover">
        <div class="update-pc-cover--none"><span>NO COVER</span></div>
      </div>
      <div class="session-body">
        <h3 class="session-title">${richTextHtml(r.title)}</h3>
        <div class="badge-row">${lockBadge()}</div>
        <button class="lock-btn" data-title="${esc(latexPlainText(r.title))}">🔒 パスワードを入力して開く</button>
      </div>
    </article>`;
    }
    const img = asString(d.firstImageLocal);
    const dateLine = formatSessionDate(d);
    const meta = [d.system, d.role, d.format, d.status]
      .map((x) => asString(x)).filter(Boolean).map((x) => esc(x))
      .join(` <span class="session-meta-sep">|</span> `);
    const { gm, pl, pc } = sessionPeople(r, pcById, peopleById);
    const rows = [["GM", gm], ["PL", pl], ["PC", pc]].map(([label, value]) => `
        <div class="session-row"><span class="session-row-label">${label}</span><span>${richTextHtml(value || "—")}</span></div>`).join("");
    return `
    <article class="session-card" tabindex="0" data-detail-db="records" data-detail-id="${esc(r.id)}">
      <div class="update-pc-cover">
        <div class="update-pc-cover--none"><span>NO COVER</span></div>
        ${img ? `<img class="update-pc-cover-img" src="${esc(img)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
      </div>
      <div class="session-body">
        <h3 class="session-title">${richTextHtml(r.title)}</h3>
        ${dateLine ? `<p class="session-date">${esc(dateLine)}</p>` : ""}
        ${meta ? `<p class="session-meta">${meta}</p>` : ""}
        <div class="session-rows">${rows}</div>
      </div>
    </article>`;
  }).join("") || `<p>該当する卓がありません。</p>`;
  moreButton(list, visible.length, filtered.length, () => { shown.records += 30; renderSessions(data, status); });
}

// ---- MEMO・ILLUSTタブのサブタブ ----
// MEMO / TALK / ILLUST / MOVIE の4つ。Notion の｜MEMO・ILLUST ページの
// 並び（MEMO、TALK、ILLUST、MOVIE）と同じ順番。既定は MEMO。
// MEMO = 絵～？・動画～？ どちらも無し、ILLUST = 絵～？ あり、
// MOVIE = 動画～？ あり。両方にチェックがあるものは ILLUST と MOVIE の
// 両方に出る。TALK は壁打ち DB の Talk / Daily（Spoil / NSFW は鍵付き扱い）。
let memoSubTab = "memo";

// 感想1件分のテキストカード（MEMO サブタブ用）。従来の表示と同じ。
function memoTextCardHtml(m) {
  const d = m.display;
  return `
    <article class="card"${m.locked ? "" : ` tabindex="0" data-detail-db="memos" data-detail-id="${esc(m.id)}"`}>
      <h3>${richTextHtml(m.title)}</h3>
      <p class="reading">${esc(d.date || "")}</p>
      <div class="badge-row">
        ${colorBadges(d.genre, d.genreColors)}
        ${colorBadges(d.type, d.typeColors)}
        ${d.isImage ? `<span class="badge">絵</span>` : ""}
        ${d.isVideo ? `<span class="badge">動画</span>` : ""}
        ${d.spoiler ? `<span class="badge spoiler">ネタバレ有り</span>` : ""}
        ${m.locked ? lockBadge() : ""}
      </div>
      <p class="intro">${m.locked ? "このページはパスワードで保護されています。" : ""}</p>
      ${m.locked ? `<button class="lock-btn" data-title="${esc(latexPlainText(m.title))}">🔒 パスワードを入力して開く</button>` : ""}
    </article>`;
}

// 感想1件分の画像カード（ILLUST / MOVIE サブタブ用）。
// UPDATE の PC カード（.update-pc-card）と同じ見た目：カバー画像が
// カードいっぱい、タイトルは左下に常に表示、種別ラベルは左上のチップ。
// オンマウス／フォーカス／タップで日付・ジャンル・種別が出る。
// カバーが無いものはプレースホルダのカード（画像は壊れない）。
// 鍵付きのものはカバーを出さず、鍵ボタンだけ出す。
// ILLUST サブタブだけ、本文の画像が2枚以上あるものに右上の "#N"
// バッジを出す（showCount が真のときだけ。1枚のときは出さない。
// 「枚」は付けず "#N" だけ。鍵付きのものには出さない）。
function memoImageCardHtml(m, showCount = false) {
  const d = m.display ?? {};
  const cover = m.locked ? "" : asString(d.coverLocal);
  const date = asString(d.date) || jstDate(m.lastEdited);
  const genres = asArray(d.genre);
  const types = asArray(d.type);
  const imageCount = Number(d.imageCount) || 0;
  return `
    <article class="update-pc-card" tabindex="0"${m.locked ? "" : ` data-detail-db="memos" data-detail-id="${esc(m.id)}"`}>
      <div class="update-pc-cover">
        <div class="update-pc-cover--none"><span>NO COVER</span></div>
        ${cover ? `<img class="update-pc-cover-img" src="${esc(cover)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
        <span class="memo-cover-label">${memoTypeLabels(m)}</span>
        ${showCount && !m.locked && imageCount > 1 ? `<span class="memo-count-badge">#${imageCount}</span>` : ""}
        <span class="update-pc-name">${richTextHtml(m.title)}</span>
        <div class="update-pc-hover">
          ${date ? `<p class="update-pc-reading">${esc(date)}</p>` : ""}
          ${genres.length || types.length ? `<div class="badge-row">${colorBadges(genres, d.genreColors)}${colorBadges(types, d.typeColors)}</div>` : ""}
          ${m.locked ? `<p class="update-pc-intro">このページはパスワードで保護されています。</p>` : ""}
        </div>
      </div>
      ${m.locked ? `<div class="pc-card-lock">${lockBadge()}<button class="lock-btn" data-title="${esc(latexPlainText(m.title))}">🔒 パスワードを入力して開く</button></div>` : ""}
    </article>`;
}

// 本文の流れ（display.flow）を HTML にする。Notion の並びそのまま。
// YouTube の URL から埋め込み用 URL を作る。YouTube でなければ ""。
function youtubeEmbedUrl(url) {
  const m = String(url ?? "").match(
    /(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}` : "";
}

// PC 詳細だけ、CHARACTER/OTHER 等のタブを左右分割パネルで全部見せる。
function isSpoilerTabBlock(tabs) {
  return (tabs ?? []).some((t) => {
    const label = String(t.label ?? "").normalize("NFKC").toLowerCase();
    return label.includes("閲覧する") || label.includes("spoil")
      || label.includes("nsfw") || label.includes("ネタバレ");
  });
}

// パネルの文字量（文章パネルを横幅いっぱいにする目安）。
function flowTextLength(items) {
  let n = 0;
  for (const it of items ?? []) {
    n += String(it.text ?? "").length + String(it.caption ?? "").length;
    n += flowTextLength(it.items);
    for (const t of it.tabs ?? []) n += flowTextLength(t.items);
  }
  return n;
}


function talkFlowHtml(items, opts = {}) {
  let numbered = 0;
  if (opts.rel) {
    const merged = [];
    const list = items ?? [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i], b = list[i + 1], c = list[i + 2];
      if (a?.type === "image" && b?.type === "text" && b.style === "quote") {
        const hasDesc = c?.type === "text" && c.style === "paragraph";
        merged.push({ type: "relentry", image: a, quote: b.text, desc: hasDesc ? c.text : "" });
        i += hasDesc ? 2 : 1;
      } else merged.push(a);
    }
    items = merged;
  }
  // 連続画像はグリッド用にまとめる（区切り・空白・文章で切れる）。
  const grouped = [];
  for (const item of items ?? []) {
    const last = grouped.at(-1);
    if (item.type === "image" && last?.type === "images") last.items.push(item);
    else grouped.push(item.type === "image" ? { type: "images", items: [item] } : item);
  }
  const figure = (item, cell = false) =>
    `<figure class="talk-figure${cell ? " flow-image-cell" : ""}"><img class="talk-img zoomable" src="${esc(item.src)}" title="クリックで拡大" alt="" loading="lazy" decoding="async" onerror="this.closest('.talk-figure').remove()">${item.caption ? `<figcaption class="talk-caption">${richTextHtml(item.caption)}</figcaption>` : ""}</figure>`;
  return grouped.map((item) => {
    if (item.type !== "text" || item.style !== "numbered_list_item") numbered = 0;
    switch (item.type) {
      case "divider":
        return `<hr class="talk-divider">`;
      case "spacer":
        // Notion の空白ブロック（前後に中身があるときだけ同期側が残す）。
        return `<div class="flow-spacer" aria-hidden="true"></div>`;
      case "images":
        if (item.items.length === 1) return figure(item.items[0]);
        return `<div class="flow-images" data-count="${item.items.length}">${item.items.map((im) => figure(im, true)).join("")}</div>`;
      case "image":
        return figure(item);
      case "relentry":
        return relEntryHtml(item.image, item.quote, item.desc);
      case "callout": {
        const inner = item.items ?? [];
        if (opts.pcSplit && !item.text && inner.length === 3 && inner[0].type === "image"
          && inner[1].type === "text" && inner[2].type === "text"
          && /関係|PL[：:]/.test(inner[1].text ?? "")) {
          return relEntryHtml(inner[0], inner[1].text, inner[2].text);
        }
        return `<div class="talk-callout">${item.icon ? `<span class="talk-callout-icon">${esc(item.icon)}</span>` : ""}<div class="talk-callout-body">${item.text ? `<p class="talk-text">${richTextHtml(item.text)}</p>` : ""}${talkFlowHtml(item.items, opts)}</div></div>`;
      }
      case "toggle":
        // トグルは開くまで中身を隠す（ネタバレをしまったトグルなど）。
        return `<details class="talk-toggle"><summary>${richTextHtml(item.text || "▶")}</summary><div class="talk-toggle-body">${talkFlowHtml(item.items, opts)}</div></details>`;
      case "tabs": {
        const tabs = item.tabs ?? [];
        if (!tabs.length) return "";
        if (opts.pcSplit && !isSpoilerTabBlock(tabs)) {
          // PC 詳細：見出し付きパネルを左右に並べ全部見せる。説明等の
          return `<div class="pc-split">
      ${pcSplitTabsWithMemo(tabs).map((t, i) => {
            const label = String(t.label ?? "").trim();
            const wide = label.normalize("NFKC") === "説明" || label === "MEMO" || flowTextLength(t.items) > 360;
            return `
      <details class="pc-split-panel${wide ? " pc-split-panel--wide" : ""}" open>
        <summary class="pc-split-title">${esc(t.icon ? `${t.icon} ` : "")}${richTextHtml(label || `その${i + 1}`)}</summary>
        <div class="pc-split-body">${talkFlowHtml(t.items, { ...opts, rel: opts.rel || ["関係", "よそ", "うち"].includes(label.normalize("NFKC")) })}</div>
      </details>`;
          }).join("")}
    </div>`;
        }
        return `<div class="talk-tabs-wrap">
      <div class="talk-tabs" role="tablist" aria-label="内容の切り替え">
        ${tabs.map((t, i) => `<button type="button" class="talk-tab-btn${i === 0 ? " active" : ""}" data-sec="${i}" role="tab" aria-selected="${i === 0}">${esc(t.icon ? `${t.icon} ` : "")}${richTextHtml(t.label || `その${i + 1}`)}</button>`).join("")}
      </div>
      ${tabs.map((t, i) => `
      <div class="talk-sec${i === 0 ? " active" : ""}" data-sec="${i}" role="tabpanel">
        ${talkFlowHtml(t.items, opts)}
      </div>`).join("")}
    </div>`;
      }
      case "childdb":
        return childDbHtml(item.rows, item.label);
      case "code":
        return `<pre class="flow-code"><code>${esc(item.text)}</code></pre>`;
      case "table":
        return `<div class="flow-table-wrap"><table class="flow-table">${(item.rows ?? []).map((row) =>
          `<tr>${(row ?? []).map((cell) => `<td>${richTextHtml(cell)}</td>`).join("")}</tr>`).join("")}</table></div>`;
      case "video": {
        const embed = youtubeEmbedUrl(item.src);
        if (embed) {
          return `<figure class="talk-figure"><div class="flow-video"><iframe src="${esc(embed)}" title="video" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>${item.caption ? `<figcaption class="talk-caption">${richTextHtml(item.caption)}</figcaption>` : ""}</figure>`;
        }
        return `<p class="talk-text"><a class="flow-link" href="${esc(item.src)}" target="_blank" rel="noopener noreferrer">${richTextHtml(item.caption || item.src)}</a></p>`;
      }
      case "link":
        return `<p class="talk-text"><a class="flow-link" href="${esc(item.src)}" target="_blank" rel="noopener noreferrer">${richTextHtml(item.text || item.src)}</a></p>`;
      case "text": {
        if (item.style === "to_do") return `<p class="talk-text talk-li"><span class="talk-li-mark">${item.checked ? "☑" : "☐"}</span>${richTextHtml(item.text)}</p>`;
        if (item.style === "equation") return `<p class="talk-text flow-equation">${richTextHtml(item.text, { equation: true })}</p>`;
        if (item.style === "child_page" || item.style === "child_database") return `<p class="flow-child">${richTextHtml(item.text)}</p>`;
        if (/^heading_[123]$/.test(item.style ?? "")) return `<p class="talk-heading">${richTextHtml(item.text)}</p>`;
        if (item.style === "bulleted_list_item") return `<p class="talk-text talk-li"><span class="talk-li-mark">•</span>${richTextHtml(item.text)}</p>`;
        if (item.style === "numbered_list_item") { numbered += 1; return `<p class="talk-text talk-li"><span class="talk-li-mark">${numbered}.</span>${richTextHtml(item.text)}</p>`; }
        if (item.style === "quote") return `<blockquote class="talk-quote">${richTextHtml(item.text)}</blockquote>`;
        return `<p class="talk-text">${richTextHtml(item.text)}</p>`;
      }
      default:
        return "";
    }
  }).join("");
}

// 古い JSON（sections のみ）を流れに直す。fromTab の連続だけタブにする。
// 旧取得ではタブ内の区切り線以降が後ろに漏れていたため、ネタバレ漏れ
// 防止を優先し、タブの後ろのセクションは最後のタブの中に戻す
// （見出し一致時は閉じたトグルとして入れる）。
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

// 壁打ち1件分。スクリーンショットの Notion の表示と同じく、
// 種別ラベル（Daily / Talk）＋日付、その下に本文を出す。
// 日付は "2026-12-11" を "2026/12/11" の形にして出す。
// 本文は Notion の並びそのままの流れで出す：区切り線は区切り線のまま、
// コールアウトは箱のまま。タブになるのは Notion のタブブロックだけ。
// 古い JSON（flow 無し）では sections を流れに直して出す。
function talkItemHtml(t) {
  const d = t.display ?? {};
  // 見出しは panels.js の talkHeadHtml（種別ラベル＋日付＋ᴘᴄ＋ᴍᴇᴍᴏʀʏ）。
  // 種別ラベルの色は Notion の ɢᴇɴʀᴇ の色（display.genreColor）を使う。
  const head = talkHeadHtml({
    genre: asString(d.genre), genreColor: d.genreColor, date: asString(d.date || ""),
    pcNames: d.pcNames, pcIds: d.pc, pcIcons: d.pcIcons, pcColors: d.pcColors, memory: d.memory,
  });
  let body = "";
  if (Array.isArray(d.flow) && d.flow.length) {
    body = talkFlowHtml(d.flow);
  } else if (Array.isArray(d.sections) && d.sections.length) {
    body = talkFlowHtml(talkLegacyFlow(d.sections));
  } else {
    const text = asString(d.text);
    body = text ? `<p class="talk-text">${richTextHtml(text)}</p>` : "";
  }
  return `
    <article class="talk-item">
      ${head}
      ${body}
    </article>`;
}

function renderMemos(data) {
  const list = document.getElementById("memo-list");
  const count = document.getElementById("memo-count");
  // bindCardTap は1つのグリッドに1回だけ結ぶ（2回目以降は無視される）。
  bindCardTap(list);
  const memos = data.memos ?? [];
  const isIllust = (m) => Boolean(m.display?.isImage);
  const isMovie = (m) => Boolean(m.display?.isVideo);

  if (memoSubTab === "talk") {
    list.className = "talk-list";
    if (count) count.textContent = "";
    if (data.failed.has("talk")) {
      list.innerHTML = loadErrorHtml();
      return;
    }
    // 壁打ち DB が post-record-sync と共有されていない場合、
    // 同期スクリプトが summary.json に shared: false を残している。
    if (data.summary?.databases?.talk?.shared === false) {
      list.innerHTML = `<p class="hint">壁打ち（TALK）はまだ Notion から読み込めていません。Notion で壁打ちデータベースを ••• →「接続を追加」→ post-record-sync と共有してから、同期を実行すると表示されます。</p>`;
      return;
    }
    const items = [...(data.talk ?? [])].sort((a, b) =>
      String(b.display?.date || "").localeCompare(String(a.display?.date || "")) ||
      String(b.lastEdited || "").localeCompare(String(a.lastEdited || "")));
    if (count) count.textContent = `${items.length} 件`;
    const visible = items.slice(0, shown.talk);
    list.innerHTML = visible.map(talkItemHtml).join("") || `<p>壁打ちはまだありません。</p>`;
    moreButton(list, visible.length, items.length, () => { shown.talk += 30; renderMemos(data); });
    return;
  }

  if (memoSubTab === "illust" || memoSubTab === "movie") {
    // ILLUST / MOVIE サブタブ：カバー画像のカードで表示する。
    // 両方にチェックがあるものは両方のタブに出る。
    list.className = "update-pc-grid";
    if (data.failed.has("memos")) {
      if (count) count.textContent = "";
      list.innerHTML = loadErrorHtml();
      return;
    }
    const items = memos.filter((m) => (memoSubTab === "illust" ? isIllust(m) : isMovie(m)));
    if (count) count.textContent = `${items.length} 件`;
    // ILLUST サブタブだけ画像枚数バッジ "#N" を出す（MOVIE には出さない）。
    list.innerHTML = items.map((m) => memoImageCardHtml(m, memoSubTab === "illust")).join("") || `<p>該当する投稿がありません。</p>`;
    const old = list.parentElement.querySelector(".more-btn");
    if (old) old.remove();
    return;
  }

  // MEMO サブタブ（既定）：どちらもチェックが無いもののテキスト一覧。
  list.className = "cards";
  if (data.failed.has("memos")) {
    if (count) count.textContent = "";
    list.innerHTML = loadErrorHtml();
    return;
  }
  const items = memos.filter((m) => !isIllust(m) && !isMovie(m));
  if (count) count.textContent = `${items.length} 件`;
  list.innerHTML = items.map(memoTextCardHtml).join("") || `<p>感想・絵・動画がありません。</p>`;
  const old = list.parentElement.querySelector(".more-btn");
  if (old) old.remove();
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
  // アイコン選択＋プレビュー（panels.js）。紐づく PC は data.pc から引く。
  renderTagSelect(list, sortedGroups, data.pc ?? []);
}

// ---- YOUタブ：遊んでくれた人 ----
// 一緒に遊んだ人をプロパティ「集合」（五十音の行）ごとにグループ化し、
// 各グループの中は名前の五十音順（localeCompare "ja"、サイトの他一覧と
// カードに出すのは名前と「同卓回数」「遊んだ回数」だけ。関係などの
// 他のプロパティは出さない。
// 合計（同卓回数＋遊んだ回数）を数字で出し、その下に割合のバーを出す。
// バーは同卓回数が紫、遊んだ回数が水色。両方 0 のときはバーは空のまま。
// 個々の回数も小さく併記する（バーの内訳を読むため）。
const GOJUON_ROWS = ["ア行", "カ行", "サ行", "タ行", "ナ行", "ハ行", "マ行", "ヤ行", "ラ行", "ワ行"];

// 1人の同卓回数・遊んだ回数。display が無い古い JSON では properties から読む。
// 欠け・数値でないものは 0 として扱う。
function peopleCounts(p) {
  const d = p.display ?? {};
  const props = p.properties ?? {};
  const together = Number(d.count ?? props["同卓回数"]) || 0;
  const played = Number(d.played ?? props["遊んだ回数"]) || 0;
  return { together, played, total: together + played };
}

// 人の一覧を集合ごとに分ける。返す順序は五十音の行の順、
// 「その他」（集合が空／行名でないもの）は最後。
function groupPeople(items) {
  const groups = new Map();
  for (const p of items) {
    const g = asString(p.display?.group) || asString(p.properties?.["集合"]) || "";
    const key = GOJUON_ROWS.includes(g) ? g : "その他";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const ordered = GOJUON_ROWS.filter((g) => groups.has(g))
    .map((label) => ({ label, items: groups.get(label) }));
  if (groups.has("その他")) ordered.push({ label: "その他", items: groups.get("その他") });
  // 各グループの中は名前の五十音順。
  for (const g of ordered) g.items.sort((a, b) => a.title.localeCompare(b.title, "ja"));
  return ordered;
}

function youCardHtml(p) {
  const { together, played, total } = peopleCounts(p);
  const pctTogether = total > 0 ? (together / total) * 100 : 0;
  const pctPlayed = total > 0 ? (played / total) * 100 : 0;
  return `
    <article class="you-card">
      <h3 class="you-name">${richTextHtml(p.title)}</h3>
      <p class="you-total">合計 <span class="you-total-num">${total}</span> 回</p>
      <div class="you-bar" role="img" aria-label="同卓 ${together} 回、遊んだ ${played} 回">
        <span class="you-bar-seg you-bar-seg--together" style="width:${pctTogether.toFixed(1)}%"></span><span class="you-bar-seg you-bar-seg--played" style="width:${pctPlayed.toFixed(1)}%"></span>
      </div>
      <p class="you-parts"><span class="you-part you-part--together">同卓 ${together}</span><span class="you-part you-part--played">遊んだ ${played}</span></p>
    </article>`;
}

function renderPeople(data) {
  const list = document.getElementById("people-list");
  if (data.failed.has("people") && data.failed.has("others-children")) {
    list.innerHTML = loadErrorHtml();
    return;
  }
  const peopleHtml = data.failed.has("people")
    ? loadErrorHtml()
    : groupPeople(data.people).map((g) => `
    <section class="you-group">
      <h3 class="you-group-head">${richTextHtml(g.label)}（${g.items.length}）</h3>
      <div class="you-card-grid">${g.items.map(youCardHtml).join("")}</div>
    </section>`).join("") || `<p>一緒に遊んだ人がいません。</p>`;
  const visible = data["others-children"].slice(0, shown.others);
  const othersHtml = data.failed.has("others-children")
    ? loadErrorHtml()
    : `<p class="hint">よその子（全 ${data["others-children"].length} 件）</p>
    <ul class="people-list">${visible.map((o) => {
      const note = asString(o.display.note);
      return `<li><span>${richTextHtml(o.title)}</span>${note ? `<span>${richTextHtml(note)}</span>` : ""}</li>`;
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

// ---- UPDATEタブ ----
// PC はカバー画像のカードで表示する（下の renderUpdatePc）。
// 記録は SESSION タブで見られるのでここには含めない。
// 並び順は各DBの lastEdited（最終更新日時）の降順、直近10件。

// 感想・絵・動画の種別ラベル。プロパティのチェックから決める。
// display が無い鍵付きアイテムでも display.isImage / isVideo だけは
// 同期スクリプトが残しているので、ラベルは正しく出る。
function memoTypeLabels(item) {
  const d = item.display ?? {};
  const labels = [];
  if (d.isImage) labels.push(`<span class="memo-label memo-label--illust">𝗜𝗟𝗟𝗨𝗦𝗧</span>`);
  if (d.isVideo) labels.push(`<span class="memo-label memo-label--movie">𝗠𝗢𝗩𝗜𝗘</span>`);
  if (labels.length === 0) labels.push(`<span class="memo-label memo-label--memo">𝗠𝗘𝗠𝗢</span>`);
  return labels.join("");
}

function renderUpdateMemos(data) {
  const list = document.getElementById("update-list-memos");
  if (!list) return;
  if (data.failed.has("memos")) {
    list.innerHTML = `<li>データを読み込めませんでした。</li>`;
    return;
  }
  const sorted = (data.memos ?? [])
    .filter((item) => item.lastEdited)
    .sort((a, b) => String(b.lastEdited).localeCompare(String(a.lastEdited)));
  list.innerHTML = sorted.slice(0, 10).map((item) => `
    <li${item.locked ? "" : ` tabindex="0" data-detail-db="memos" data-detail-id="${esc(item.id)}"`}><time>${esc(String(item.lastEdited).slice(0, 10))}</time>${memoTypeLabels(item)}<span class="memo-list-title">${richTextHtml(item.title)}</span></li>`).join("")
    || `<li>更新はありません。</li>`;
}

// UPDATEタブのPC：Notion のページカバー画像のカードで表示する。
// 画像は同期時に site/images/pc-covers/ へダウンロード済み（display.coverLocal）。
// 左上のチップで表示する。オンマウス（またはフォーカス／タップ）で
// システムと一言紹介がオーバーレイで出る。タップでも開閉できる。
// 並び順はプロパティ「最終更新日時」の降順（compareUpdatePc）。
// TOP のカード（BIRTHDAY / ON THIS DAY）の日付チップは右上のまま。
function renderUpdatePc(data) {
  const grid = document.getElementById("update-list-pc");
  if (!grid) return;
  if (data.failed.has("pc")) {
    grid.innerHTML = `<p class="hint">データを読み込めませんでした。</p>`;
    return;
  }
  const sorted = (data.pc ?? [])
    .filter((item) => item.lastEdited || pcUpdateDate(item))
    .sort(compareUpdatePc);
  grid.innerHTML = sorted.slice(0, 10).map((item) => {
    const d = item.display ?? {};
    const cover = asString(d.coverLocal);
    const systems = asArray(d.system);
    const intro = asString(d.intro);
    // チップの日付はプロパティ「最終更新日時」。空の場合だけ
    // lastEdited を JST の日付にして出す。
    const date = pcUpdateDate(item) || jstDate(item.lastEdited);
    // ホバー時の光の色をその PC の Color にする。色が無い PC は
    // 何も付けず、既定のアクセント色（イエロー）で光る。
    const color = pcColor(item);
    const style = color ? ` style="--pc-color:${esc(color)}"` : "";
    return `
    <article class="update-pc-card" tabindex="0"${style} data-detail-db="pc" data-detail-id="${esc(item.id)}">
      <div class="update-pc-cover">
        <div class="update-pc-cover--none"><span>NO COVER</span></div>
        ${cover ? `<img class="update-pc-cover-img" src="${esc(cover)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
        <span class="update-pc-date update-pc-date--left">${esc(date)}</span>
        <span class="update-pc-name">${richTextHtml(item.title)}</span>
        <div class="update-pc-hover">
          ${systems.length ? `<div class="badge-row">${systems.map((s) => `<span class="badge">${richTextHtml(s)}</span>`).join("")}</div>` : ""}
          ${intro ? `<p class="update-pc-intro">${richTextHtml(intro)}</p>` : ""}
        </div>
      </div>
    </article>`;
  }).join("") || `<p class="hint">更新はありません。</p>`;
  // タップ（ホバーの無い端末）でもオーバーレイを開閉できるようにする。
  bindCardTap(grid);
}

function renderUpdates(data) {
  renderUpdatePc(data);
  renderUpdateMemos(data);
}

// TOPタブの件数サマリー。読み込み済みの DB は実際の件数、
// まだ読み込んでいない DB は summary.json の件数を出す（countText）。
function renderTopSummary(data) {
  const el = document.getElementById("top-counts");
  if (!el) return;
  const cells = [
    ["PC", "pc"],
    ["記録", "records"],
    ["感想・絵・動画", "memos"],
    ["tag", "tags"],
    ["一緒に遊んだ人", "people"],
    ["よその子", "others-children"],
  ];
  el.innerHTML = cells.map(([label, key]) =>
    `<div class="count-cell"><span class="num">${esc(countText(key))}</span><span class="label">${esc(label)}</span></div>`
  ).join("");
}

// ---- TOPタブの4つのセクション ----

// 当日のPCは黄色い枠＋「今日！」バッジで目立たせる。オーバーレイには
// システムと一言紹介が出る。画像が無い PC はプレースホルダのカード。
function renderBirthdays(data, today = jstTodayParts()) {
  const grid = document.getElementById("birthday-list");
  if (!grid) return;
  if (data.failed.has("pc")) {
    grid.innerHTML = `<p class="hint">データを読み込めませんでした。</p>`;
    return;
  }
  const items = birthdayItems(data.pc, today);
  grid.innerHTML = items.map((item) => topImageCard({
    detailDb: "pc", detailId: item.id,
    cover: item.cover,
    name: item.title,
    chip: item.label,
    todayBadge: item.isToday,
    color: item.color,
    extraClass: item.isToday ? "update-pc-card--today" : "",
    hoverHtml: `
      ${item.systems.length ? `<div class="badge-row">${item.systems.map((s) => `<span class="badge">${richTextHtml(s)}</span>`).join("")}</div>` : ""}
      ${item.intro ? `<p class="update-pc-intro">${esc(item.intro)}</p>` : ""}`,
  })).join("") || `<p class="hint">今月の誕生日はありません。</p>`;
  bindCardTap(grid);
}

// 画像は各ページの本文の最初の画像（同期時にダウンロード済み）。
// 無ければページカバー、それも無ければプレースホルダのカード。
// オーバーレイには日付とシステム／状態／立場／形式が出る。
function renderAnniversaries(data, today = jstTodayParts()) {
  const grid = document.getElementById("anniversary-list");
  if (!grid) return;
  if (data.failed.has("records")) {
    grid.innerHTML = `<p class="hint">データを読み込めませんでした。</p>`;
    return;
  }
  const items = anniversaryItems(data.records, today);
  grid.innerHTML = items.map((item) => {
    const badges = [item.system, item.status, item.role, item.format].filter(Boolean);
    return topImageCard({
      detailDb: "records", detailId: item.id,
      cover: item.firstImage,
      name: item.title,
      chip: `${item.yearsAgo}年前`,
      hoverHtml: `
        <p class="update-pc-date-line">${esc(item.date)}</p>
        ${badges.length ? `<div class="badge-row">${badges.map((b) => `<span class="badge">${esc(b)}</span>`).join("")}</div>` : ""}`,
    });
  }).join("") || `<p class="hint">今日が記念日の卓はありません。</p>`;
  bindCardTap(grid);
}

// 遊びの記録カレンダー：ゲーム三昧の 📅 を月カレンダーに並べる。
const calState = { y: null, m: null };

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
    const label = asString(d.game) || g.title;
    (byDate[date] ??= []).push(label);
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
        const shownEntries = cell.entries.slice(0, 2);
        const extra = cell.entries.length - shownEntries.length;
        return `<div class="cal-day${isToday ? " cal-day--today" : ""}${cell.entries.length ? " cal-day--has" : ""}">
          <span class="cal-num">${cell.day}</span>
          ${shownEntries.map((e) => `<span class="cal-entry">${richTextHtml(e)}</span>`).join("")}
          ${extra > 0 ? `<span class="cal-entry cal-entry--more">他 ${extra} 件</span>` : ""}
        </div>`;
      }).join("")}
    </div>`;
}

// カレンダーのボタンは1回だけ結ぶ（TOP の再描画で二重登録しない）。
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

// 雑一言紹介：ランダムに1つだけ表示し、60秒ごとに別の1つへ切り替わる。
// タイマーは1本だけ（TOP の初回描画で1回だけ呼ばれる renderQuotes で作る）。
// タブ切替で作り直さないので、TOP に戻ってきても回り続ける。
// ページが非表示の間はタイマーを止め、表示されたら再開する。
// 直前と同じ一言が連続しないように、直前の番号を除外して選ぶ。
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

function showQuote(idx) {
  const box = document.getElementById("quote-single");
  if (!box) return;
  const q = quoteState.items[idx];
  if (!q) return;
  quoteState.idx = idx;
  // 中身を作り直すので .quote-card のフェードインが毎回再生される。
  // PC名を大きく見出しにし、その下に小さめの一言本文を出す。
  // アイコンがあれば PC名の横に付ける（無ければ何も出さない）。
  box.innerHTML = `
    <blockquote class="quote-card">
      <div class="quote-head">
        ${q.icon ? `<img class="quote-icon" src="${esc(q.icon)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
        <p class="quote-pc">${richTextHtml(q.pcName)}</p>
      </div>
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
  const nextBtn = document.getElementById("quote-next");
  if (!box) return;
  if (data.failed.has("misc-quotes")) {
    box.innerHTML = `<p class="hint">雑一言を読み込めませんでした。</p>`;
    if (nextBtn) nextBtn.hidden = true;
    return;
  }
  const items = quoteItems(data["misc-quotes"], data.pc);
  if (!items.length) {
    box.innerHTML = `<p class="hint">雑一言がありません。</p>`;
    if (nextBtn) nextBtn.hidden = true;
    return;
  }
  quoteState.items = items;
  if (nextBtn) {
    nextBtn.hidden = false;
    if (!nextBtn.dataset.bound) {
      nextBtn.dataset.bound = "1";
      nextBtn.addEventListener("click", nextQuote);
    }
  }
  if (!quoteState.visibilityBound) {
    quoteState.visibilityBound = true;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stopQuoteTimer();
      else restartQuoteTimer();
    });
  }
  // 初回はランダムに1つ選んで表示し、60秒タイマーを開始する。
  nextQuote();
}

// タブ切替：TOP / UPDATE / SESSION / PC / MEMO・ILLUST / YOU の6タブ。
// 1つだけ表示し、他は隠す。URLハッシュ（#pc 等）にも対応する。
const TABS = ["top", "update", "session", "pc", "tag", "memo", "you"];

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
// カードを押すと、そのページの本文を開く。URL ハッシュは
// #pc/<id> / #records/<id> / #memos/<id> の形で、ブラウザの戻る・
// 直接リンクのどちらでも動く。本文は同期時にページごとの JSON
// （data/detail/<db>/<id>.json）として置かれ、開いたときにだけ読む。
// まだ取得されていないページ（増分取得の順番待ち）は、プロパティだけ
// 出して本文は最小限の表示にする。鍵付きページは詳細を開けない
// （カードにも詳細リンクを付けていない）。
const DETAIL_PARENT_TAB = { pc: "pc", records: "session", memos: "memo" };
const SITE_TITLE = "𝗣𝗼𝘀𝘁 𝗥𝗲𝗰𝗼𝗿𝗱 — まる｜ポスト";
let detailRequestSeq = 0;

// ハッシュが詳細ページのものなら { db, id }、そうでなければ null。
function parseDetailHash(hash) {
  const m = String(hash ?? "").replace(/^#/, "").match(/^(pc|records|memos)\/([0-9a-f-]{36})$/i);
  return m ? { db: m[1], id: m[2] } : null;
}

// 切り分けは表示側で行い再取得不要。当てはまらない本文は全部出す。

// PC の表示用値。display を優先し、古い JSON では properties から読む。
function pcField(item, field, propName) {
  const d = item.display ?? {};
  if (d[field] !== undefined && d[field] !== "" && !(Array.isArray(d[field]) && !d[field].length)) return d[field];
  return item.properties?.[propName] ?? d[field] ?? "";
}

// セリフ数式（\colorbox{色}{「…」}）から吹き出しごとの行配列を取り出す。
// 区切りは段落の空き（改行 \\ が2つ）。空行なしの続きは同じ台詞。
// 空の「」は除き、直後の地の文も含める。
function parsePcQuote(text) {
  const src = String(text ?? "");
  const segRe = /\\colorbox\{[^}]*\}\{([\s\S]*?)\}\}/g;
  const segs = [];
  let m;
  while ((m = segRe.exec(src)) !== null) {
    segs.push({ content: m[1], start: m.index, end: segRe.lastIndex });
  }
  if (!segs.length) {
    const lines = [];
    const re = /「([^」]*)」([^\s\\{}][^\\{}]*)?/g;
    while ((m = re.exec(src)) !== null) {
      const body = m[1].trim();
      if (!body) continue;
      const tail = String(m[2] ?? "").replace(/[　\s]+$/u, "").trim();
      lines.push(`「${body}」${tail}`);
    }
    return lines.length ? [lines] : [];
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

// 本文冒頭を切り分ける: { quote, illustration, rest, hidData }。
// 隠すのはセリフ数式・立ち絵・重なる DATA タブとその見出しだけ。
// 旧形式コールアウトは隠さない。当てはまらない本文は rest に全部残る。
function pcBodyParts(flow) {
  const items = Array.isArray(flow) ? flow : [];
  const remove = new Set();
  let quote = [];
  let illustration = "";
  let illustrations = [];
  let hidData = false;

  // DATA タブ（情報＋嗜好/他）。直前の「- DATA -」見出しも一緒に隠す。
  const dataIdx = items.findIndex((it) => it.type === "tabs"
    && (it.tabs ?? []).some((t) => t.label === "情報")
    && (it.tabs ?? []).some((t) => t.label === "嗜好" || t.label === "他"));
  if (dataIdx >= 0) {
    remove.add(dataIdx);
    hidData = true;
    const prev = items[dataIdx - 1];
    if (prev?.type === "text" && /DATA/.test(String(prev.text ?? "").normalize("NFKC").replace(/[\s　]/gu, ""))) {
      remove.add(dataIdx - 1);
    }
  }

  // セリフ数式（冒頭近くにある colorbox / 「…」入りの数式）。
  const eqIdx = items.findIndex((it, i) => i < 8 && it.type === "text" && it.style === "equation"
    && (/\\colorbox/.test(it.text ?? "") || /「/.test(it.text ?? "")));
  if (eqIdx >= 0) {
    quote = parsePcQuote(items[eqIdx].text);
    remove.add(eqIdx);
  }

  // 立ち絵タブ：セリフ数式の後、DATA タブより前にあり、ラベルが
  // 全部数字（1,2,3… / 00）で各タブに画像1枚だけのタブブロック。
  // 複数なら重ね表示＋＜＞切り替え、1つ（00）なら通常の立ち絵。
  // タブが無く画像1枚だけの場合も、下で立ち絵「1」として扱う。
  const limit = dataIdx >= 0 ? dataIdx : Math.min(items.length, 8);
  const numTabIdx = items.findIndex((it, i) => i > eqIdx && i < limit && it.type === "tabs"
    && (it.tabs ?? []).length >= 1
    && it.tabs.every((t) => /^[0-9]+$/.test(String(t.label ?? "").trim().normalize("NFKC"))
      && (t.items ?? []).filter((x) => x.type === "image" && x.src).length === 1
      && (t.items ?? []).every((x) => x.type === "image" || x.type === "spacer" || x.type === "divider")));
  if (numTabIdx >= 0) {
    illustrations = items[numTabIdx].tabs.map((t) => t.items.find((x) => x.type === "image").src);
    illustration = illustrations[0] ?? "";
    remove.add(numTabIdx);
  }

  // 立ち絵：セリフ数式の後、DATA タブより前にある最初の画像。
  // 数式が無い場合は DATA タブの直前にある画像だけを立ち絵とみなす。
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

  // トップ画像（セリフ数式より前の横長バナー）は、立ち絵が
  // ヒーローに大きく出るようになったため詳細本文では出さない。
  // 数式が無い場合は、立ち絵タブ／DATA より前の画像だけを対象にし、
  // 立ち絵が別に取れているときだけ外す（唯一の画像は消さない）。
  const headLimit = eqIdx >= 0 ? eqIdx
    : (numTabIdx >= 0 ? numTabIdx : dataIdx);
  if (headLimit > 0 && (eqIdx >= 0 || illustration || illustrations.length)) {
    for (let i = 0; i < headLimit; i += 1) {
      if (items[i].type === "image" && items[i].src) remove.add(i);
    }
  }

  // 切り分けた部分の前後に残る区切り線・空白の連続は1つにまとめる。
  const rest = [];
  for (const it of items.filter((_, i) => !remove.has(i))) {
    const last = rest[rest.length - 1];
    if ((it.type === "divider" || it.type === "spacer")
      && last && (last.type === "divider" || last.type === "spacer")) continue;
    rest.push(it);
  }
  while (rest.length && (rest[0].type === "divider" || rest[0].type === "spacer")) rest.shift();
  while (rest.length && (rest[rest.length - 1].type === "divider" || rest[rest.length - 1].type === "spacer")) rest.pop();
  return { quote, illustration, illustrations, rest, hidData };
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

// 色チップ（image / hair / eye）。値が無いものは出さない。
function pcColorChipsHtml(item) {
  const chips = [];
  const color = pcColor(item);
  if (color) {
    chips.push(`<span class="pc-chip"><i class="pc-chip-swatch" style="background:${esc(color)}"></i>image ${esc(color)}</span>`);
  }
  const add = (label, values, colors) => {
    asArray(values).forEach((v, i) => {
      const cls = notionColorClass(Array.isArray(colors) ? colors[i] : null);
      chips.push(`<span class="pc-chip ${cls}"><i class="pc-chip-swatch"></i>${esc(label)} ${richTextHtml(v)}</span>`);
    });
  };
  add("hair", pcField(item, "hair", "髪色"), item.display?.hairColors);
  add("eye", pcField(item, "eye", "瞳色"), item.display?.eyeColors);
  return chips.length ? `<div class="pc-chips">${chips.join("")}</div>` : "";
}

// 最近のシナリオ：記録の自PCLIST にこの PC が入っているもの。
// 日付は開始日（無ければ終了日）。表示は最新1件だけ
// （古い分は本文の「記録」パネルで見られる）。
function pcScenarioHistory(records, pcId) {
  return (records ?? [])
    .filter((r) => asArray(r.properties?.["自PCLIST"]).includes(pcId))
    .map((r) => ({
      id: r.id,
      title: r.title,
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
  const label = [latexPlainText(h.title), date].filter(Boolean).join(" ");
  return `
    <section class="pc-float-card pc-card-history">
      <h3 class="pc-card-title">最近のシナリオ</h3>
      <div class="pc-history-latest childdb-grid-card" tabindex="0" role="button" aria-label="${esc(label)}" data-detail-db="records" data-detail-id="${esc(h.id)}">
        <div class="childdb-grid-cover">
          <div class="update-pc-cover--none"><span>NO COVER</span></div>
          ${h.img ? `<img class="update-pc-cover-img" src="${esc(h.img)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
          <div class="childdb-grid-hover">
            <span class="childdb-grid-hover-title">${richTextHtml(h.title)}</span>
            ${date ? `<time class="childdb-grid-meta">${esc(date)}</time>` : ""}
          </div>
        </div>
      </div>
    </section>`;
}

// PC 詳細の見出し部分（ソシャゲ風）。真ん中に立ち絵を大きく置き、
// 周りに情報カードを散らす。parts は pcBodyParts の結果（本文未取得時は null）。
function pcDetailHeadHtml(data, item, parts) {
  const d = item.display ?? {};
  const color = pcColor(item);
  const style = color ? ` style="--pc-color:${esc(color)}"` : "";
  const face = asString(pcField(item, "face", "見目ある？"));
  const cover = asString(d.coverLocal);
  // プロパティ「立ち絵用」に登録があれば最優先（複数は登録順に
  // 両サイドカード＋‹ ›切り替え）。無ければ従来の本文推測。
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
    ${pcHistoryHtml(data, item)}
    </div>
    <div class="pc-stage">
      ${illustHtml}
      ${pcQuotesHtml(quote)}
    </div>
    <div class="pc-hero-col pc-hero-col--right">
    <section class="pc-float-card pc-card-name">
      ${asString(d.reading) ? `<p class="pc-reading">${richTextHtml(asString(d.reading))}</p>` : ""}
      <h2 class="pc-name">${richTextHtml(item.title)}</h2>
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
      <div class="pc-tags">${colorBadges(tags, d.attributeTagColors)}</div>
    </section>` : ""}
    </div>
  </div>`;
}


// ---- MEMO / ILLUST / MOVIE 詳細（ギャラリー先行） ----
// 大きな絵（カバー、無ければ本文1枚目）→ 大きなタイトル → 種別・
// ɢᴇɴʀᴇ / ᴛʏᴘᴇ チップ＋日付 → 紐づく PC → 本文カード → 他の画像。
// MEMO（文字中心）は絵が無ければタイトルから。MOVIE は本文の埋め込みを
// そのまま出す。伏せタブ・トグル内の画像はサムネイルへ抜き出さない
// （開くまで隠れたままにするため）。
function memoLinkedPcs(data, item) {
  const d = item.display ?? {};
  const ids = Array.isArray(d.pcIds) ? d.pcIds
    : Array.isArray(item.properties?.["ᴘᴄ"]) ? item.properties["ᴘᴄ"] : [];
  const byId = new Map((data.pc ?? []).map((p) => [p.id, p]));
  return ids.map((id) => byId.get(id)).filter((p) => p && !p.locked);
}

function memoDetailHeadHtml(data, item, heroSrc = "") {
  const d = item.display ?? {};
  const hero = heroSrc || asString(d.coverLocal);
  const date = asString(d.updatedLabel) || asString(d.date) || jstDate(item.lastEdited);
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
    <h2 class="detail-title memo-detail-title">${richTextHtml(item.title)}</h2>
    <div class="memo-detail-meta">
      <div class="badge-row">${memoTypeLabels(item)}${colorBadges(d.genre, d.genreColors)}${colorBadges(d.type, d.typeColors)}</div>
      ${date ? `<p class="memo-detail-date">${esc(date)}</p>` : ""}
    </div>
    ${linked.length ? `<div class="memo-linked"><h3 class="memo-linked-head">Linked PCs</h3><div class="memo-linked-row">${pcCards}</div></div>` : ""}`;
}

// 本文から表示用に抜き出す画像と、画像を除いた本文を分ける。
// 対象は最上位とコールアウト内だけ。タブ・トグル内は触らない。
function memoFlowGallery(flow) {
  const images = [];
  const strip = (items) => (items ?? []).flatMap((it) => {
    if (it?.type === "image" && it.src) { images.push(it); return []; }
    if (it?.type === "callout") return [{ ...it, items: strip(it.items) }];
    return [it];
  });
  const rest = strip(flow);
  // 画像だけ抜けて空になったコールアウト・前後の空白は落とす。
  const cleaned = rest.filter((it) => !(it.type === "callout" && !it.text && !(it.items ?? []).length));
  while (cleaned[0]?.type === "spacer" || cleaned[0]?.type === "divider") cleaned.shift();
  while (cleaned.at(-1)?.type === "spacer" || cleaned.at(-1)?.type === "divider") cleaned.pop();
  return { images, rest: cleaned };
}

function memoThumbsHtml(images) {
  if (!images.length) return "";
  return `<div class="memo-thumbs"><h3 class="memo-linked-head">他の画像（${images.length}）</h3>
    <div class="memo-thumb-grid">${images.map((im) => `
      <figure class="memo-thumb"><img class="zoomable" src="${esc(im.src)}" title="クリックで拡大" alt="" loading="lazy" decoding="async" onerror="this.closest('.memo-thumb').remove()">${im.caption ? `<figcaption>${richTextHtml(im.caption)}</figcaption>` : ""}</figure>`).join("")}
    </div></div>`;
}

// 詳細ページの見出し部分（カバー・タイトル・プロパティ）。
// 値は一覧カードと同じ display / properties の原文そのまま。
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
    cover = asString(d.firstImageLocal);
    badges = [d.system, d.role, d.format, d.status].map(asString).filter(Boolean)
      .map((s) => `<span class="badge">${richTextHtml(s)}</span>`).join("");
    sub = formatSessionDate(d);
    const pcById = new Map((data.pc ?? []).map((p) => [p.id, p.title]));
    const peopleById = new Map((data.people ?? []).map((p) => [p.id, p.title]));
    const { gm, pl, pc } = sessionPeople(item, pcById, peopleById);
    rows = [["GM", gm], ["PL", pl], ["PC", pc]];
  } else {
    cover = asString(d.coverLocal);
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
    ${cover ? `<div class="detail-cover"${style}><img class="zoomable" src="${esc(cover)}" title="クリックで拡大" alt="" decoding="async" onerror="this.closest('.detail-cover').remove()"></div>` : ""}
    <h2 class="detail-title">${richTextHtml(item.title)}</h2>
    ${sub ? `<p class="detail-sub">${richTextHtml(sub)}</p>` : ""}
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
  const item = (data[db] ?? []).find((i) => i.id === id);
  const back = `<p class="detail-back"><button type="button" class="lock-btn" data-detail-back="${esc(DETAIL_PARENT_TAB[db])}">← 一覧へ</button></p>`;
  if (!item || item.locked) {
    document.title = SITE_TITLE;
    box.classList.remove("pc-detail", "memo-detail");
    box.innerHTML = `${back}<p class="hint">このページは表示できません。</p>`;
    return;
  }
  document.title = `${latexPlainText(item.title)} — ${SITE_TITLE}`;
  box.classList.toggle("pc-detail", db === "pc");
  box.classList.toggle("memo-detail", db === "memos");
  if (db === "pc") {
    // PC はきゃらりうむ風レイアウト。本文が届いたら立ち絵・セリフを
    // 差し込み、冒頭 DATA タブ等を本文から切り分けて出す。
    box.innerHTML = `${back}<div id="pc-head">${pcDetailHeadHtml(data, item, null)}</div><div class="detail-body" id="detail-body"></div>`;
  } else if (db === "memos") {
    box.innerHTML = `${back}<div id="memo-head">${memoDetailHeadHtml(data, item)}</div><div class="detail-body" id="detail-body"></div>`;
  } else {
    box.innerHTML = `${back}${detailHeadHtml(data, db, item)}<div class="detail-body" id="detail-body"></div>`;
  }
  const bodyBox = document.getElementById("detail-body");
  try {
    const r = await fetch(`data/detail/${db}/${id}.json`);
    if (seq !== detailRequestSeq) return; // 別のページへ移動済み
    if (!r.ok) throw new Error(String(r.status));
    const detail = await r.json();
    if (seq !== detailRequestSeq) return;
    const flow = Array.isArray(detail?.flow) ? detail.flow : [];
    if (db === "pc") {
      const parts = pcBodyParts(flow);
      document.getElementById("pc-head").innerHTML = pcDetailHeadHtml(data, item, parts);
      const color = pcColor(item);
      if (color) bodyBox.style.setProperty("--pc-color", color);
      else bodyBox.style.removeProperty("--pc-color");
      // CHARACTER/OTHER 等は分割パネル、伏せタブはタブのまま。
      bodyBox.innerHTML = parts.rest.length ? talkFlowHtml(parts.rest, { pcSplit: true }) : "";
    } else if (db === "memos") {
      const { images, rest } = memoFlowGallery(flow);
      const d = item.display ?? {};
      const cover = asString(d.coverLocal);
      // カバーが無い ILLUST は本文1枚目を大きく出す。カバーがあるときは
      // 本文1枚目がカバーと同じ絵のことが多いのでサムネイルから外す。
      let thumbs = images;
      if (!cover && d.isImage && images.length) {
        document.getElementById("memo-head").innerHTML = memoDetailHeadHtml(data, item, images[0].src);
        thumbs = images.slice(1);
      } else if (cover && d.isImage && images.length) {
        thumbs = images.slice(1);
      }
      const bodyHtml = rest.length ? talkFlowHtml(rest) : "";
      bodyBox.innerHTML = `${bodyHtml ? `<div class="memo-body-card">${bodyHtml}</div>` : ""}${memoThumbsHtml(thumbs)}`;
    } else {
      bodyBox.innerHTML = flow.length ? talkFlowHtml(flow) : "";
    }
  } catch {
    if (seq !== detailRequestSeq) return;
    // まだ本文が取得されていない（増分取得の順番待ち）等。
    bodyBox.innerHTML = `<p class="hint">本文はまだ取得されていません。</p>`;
  }
}

// 画像の拡大表示（ライトボックス）。本文・TALK・詳細ページのカバーの
// 画像をクリックすると、原寸大で画面いっぱいに表示する。画面より
// 大きい画像はスクロールして見られる。閉じるのは × ボタン、
// 画像の外側のクリック、Esc キー。カードのカバー画像は対象外
// （カードのクリックは詳細ページを開くため）。
function bindLightbox() {
  if (document.getElementById("lightbox")) return;
  const box = document.createElement("div");
  box.id = "lightbox";
  box.className = "lightbox";
  box.hidden = true;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", "画像の拡大表示");
  box.innerHTML = `<button type="button" class="lightbox-close" aria-label="閉じる">×</button><div class="lightbox-scroll"><img class="lightbox-img" alt="" decoding="async"></div>`;
  document.body.appendChild(box);
  const img = box.querySelector(".lightbox-img");
  const close = () => {
    box.hidden = true;
    img.removeAttribute("src");
    document.body.classList.remove("lightbox-open");
  };
  const open = (src) => {
    if (!src) return;
    img.src = src;
    box.hidden = false;
    document.body.classList.add("lightbox-open");
    box.querySelector(".lightbox-close").focus();
  };
  document.addEventListener("click", (e) => {
    const target = e.target.closest?.("img.zoomable");
    if (target && !box.contains(target)) {
      e.preventDefault();
      open(target.currentSrc || target.src);
      return;
    }
    if (!box.hidden && (e.target === box || e.target.closest?.(".lightbox-close"))) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !box.hidden) close();
  });
}

// カードのクリック／Enter で詳細を開く。鍵ボタン・タブボタン・
// リンク・トグルの開閉など、カード内の操作は邪魔しない。
function bindDetailLinks() {
  document.addEventListener("click", (e) => {
    const backBtn = e.target.closest?.("[data-detail-back]");
    if (backBtn) {
      if (history.length > 1) history.back();
      else location.hash = backBtn.dataset.detailBack;
      return;
    }
    const illustNav = e.target.closest?.(".pc-illust-nav");
    if (illustNav) {
      const stack = illustNav.closest(".pc-illust-stack");
      if (stack) pcIllustStackStep(stack, Number(illustNav.dataset.carouselStep) || 0);
      return;
    }
    const illustCard = e.target.closest?.(".illust-card");
    if (illustCard && !illustCard.classList.contains("vcard--center")) {
      const stack = illustCard.closest(".pc-illust-stack");
      if (stack) carouselGoTo(stack, illustCard);
      return;
    }
    const moreBtn = e.target.closest?.(".pc-history-more");
    if (moreBtn) {
      moreBtn.closest(".pc-history")?.querySelectorAll(".pc-history-extra")
        .forEach((row) => { row.hidden = false; });
      moreBtn.remove();
      return;
    }
    if (e.target.closest?.("a, button, summary, input, select, dialog")) return;
    const card = e.target.closest?.("[data-detail-id]");
    if (!card) return;
    location.hash = `${card.dataset.detailDb}/${card.dataset.detailId}`;
  });
  document.addEventListener("keydown", (e) => {
    const stack = e.target.closest?.(".pc-illust-stack");
    if (stack && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      pcIllustStackStep(stack, e.key === "ArrowRight" ? 1 : -1);
      return;
    }
    if (e.key !== "Enter") return;
    const card = e.target.closest?.("[data-detail-id]");
    if (!card || e.target.closest?.("a, button, summary, input, select")) return;
    location.hash = `${card.dataset.detailDb}/${card.dataset.detailId}`;
  });
}

// タブブロックの切り替え（TALK 一覧と詳細ページで共通）。
// 同じタブブロックの中のボタンとパネルだけを切り替える。
function bindTalkTabs(el) {
  if (!el || el.dataset.talkTabsBound) return;
  el.dataset.talkTabsBound = "1";
  el.addEventListener("click", (e) => {
    const btn = e.target.closest(".talk-tab-btn");
    if (!btn) return;
    const wrap = btn.closest(".talk-tabs-wrap") ?? btn.closest(".talk-item");
    if (!wrap) return;
    const idx = btn.dataset.sec;
    wrap.querySelectorAll(".talk-tab-btn").forEach((b) => {
      const on = b.dataset.sec === idx;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    wrap.querySelectorAll(".talk-sec").forEach((s) => s.classList.toggle("active", s.dataset.sec === idx));
  });
}

// ---- 選択肢づくり（データが届いたときに1回だけ）----
// PC のシステム選択肢は pc.json、SESSION の状態選択肢は records.json から作る。
// どちらも、そのキーの読み込みが終わったときに onKeyLoaded から呼ばれる。

let pcSystemOptionsBuilt = false;
function buildPcSystemOptions() {
  if (pcSystemOptionsBuilt || !loadedKeys.has("pc")) return;
  pcSystemOptionsBuilt = true;
  const select = document.getElementById("pc-system");
  if (!select) return;
  const systems = [...new Set(data.pc.flatMap((p) => asArray(p.display.system)))].sort((a, b) => a.localeCompare(b, "ja"));
  const list = document.getElementById("pc-system-list");
  systems.forEach((s) => {
    const opt = document.createElement("option");
    opt.value = s;
    opt.textContent = s;
    select.appendChild(opt);
    if (list) {
      const li = document.createElement("li");
      li.className = "custom-select-option";
      li.setAttribute("role", "option");
      li.dataset.value = s;
      li.setAttribute("aria-selected", "false");
      li.tabIndex = -1;
      li.textContent = s;
      list.appendChild(li);
    }
  });
}

let sessionStatusOptionsBuilt = false;
let sessionStatusTouched = false;
function buildSessionStatusOptions() {
  if (sessionStatusOptionsBuilt || !loadedKeys.has("records")) return;
  sessionStatusOptionsBuilt = true;
  const select = document.getElementById("session-status");
  if (!select) return;
  const statuses = [...new Set(data.records.map((r) => asString(r.display.status)).filter(Boolean))];
  for (const s of statuses) {
    if ([...select.options].some((o) => o.value === s)) continue;
    const opt = document.createElement("option");
    opt.value = s;
    opt.textContent = s;
    select.appendChild(opt);
  }
  if (!sessionStatusTouched) {
    // 既定は「終幕」のみ。ただし古い JSON（status がまだ空のもの）では
    // 終幕が 0 件になってしまうので、その場合は「すべて」を既定にする。
    // 新しい同期で作り直された JSON には status が入っている。
    select.value = data.records.some((r) => asString(r.display.status)) ? "終幕" : "";
  }
}

// ---- タブの遅延描画 ----
// 各タブは初めて開かれたときに、そのタブのデータ（TAB_KEYS）を読み込んで
// 描画しておくので、戻ってきたときには表示済みになっている。
// 描画済みのタブは作り直さない（検索・絞り込み・サブタブの操作で
// 一覧だけが再描画されるのは従来通り）。TOP の件数だけは、他の DB が
// 読み込まれたあとに実際の件数へ切り替わるよう、開くたびに更新する。
const renderedTabs = new Set();
const pendingTabs = new Set();

function renderTab(tab) {
  switch (tab) {
    case "top":
      renderTopHero(data);
      renderTopSummary(data);
      renderBirthdays(data);
      renderAnniversaries(data);
      renderGamesCalendar(data);
      bindCalendar(data);
      renderQuotes(data);
      break;
    case "update":
      renderUpdates(data);
      break;
    case "session":
      renderSessions(data, document.getElementById("session-status")?.value ?? "");
      break;
    case "pc":
      // 検索語・システム・サブタブは、読み込み中に操作されていても
      // 描画時点の値を読むので、そのまま反映される。
      renderPc(data,
        document.getElementById("pc-search")?.value ?? "",
        document.getElementById("pc-system")?.value ?? "");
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
  }
}

function requestTabRender(tab) {
  if (renderedTabs.has(tab)) {
    if (tab === "top") renderTopSummary(data);
    return;
  }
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

// 前の詳細の中身が残っていると別のページに見えるので空にしておく。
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

// ハッシュに合わせて表示を切り替える。タブならパネルをすぐ切り替えて
// 開く。読み込み中に別の場所へ移ったら、古い詳細は開かない。
let routeSeq = 0;
function activateRoute() {
  const seq = ++routeSeq;
  const detail = parseDetailHash(location.hash || "");
  if (detail) {
    showDetailShell(detail.db);
    ensureData(DETAIL_KEYS[detail.db]).then(() => {
      if (seq !== routeSeq) return; // 別のページへ移動済み
      showDetail(data, detail.db, detail.id);
    });
    return;
  }
  const hash = (location.hash || "").replace(/^#/, "");
  const tab = showTab(hash);
  requestTabRender(tab);
}

// システム絞り込みのカスタムドロップダウン。
// ネイティブ select のリストは装飾できないためボタン＋リストにし、
// 値は隠した select に保持して change で従来通り再描画する。
function bindPcSystemDropdown(select) {
  const wrap = document.getElementById("pc-system-wrap");
  const btn = document.getElementById("pc-system-btn");
  const label = document.getElementById("pc-system-label");
  const list = document.getElementById("pc-system-list");
  if (!wrap || !btn || !label || !list || !select) return;
  const options = () => [...list.querySelectorAll(".custom-select-option")];
  const isOpen = () => !list.hidden;
  const close = (focusBtn) => {
    list.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    if (focusBtn) btn.focus();
  };
  const open = (focusSelected) => {
    list.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    if (focusSelected) {
      const cur = options().find((o) => o.dataset.value === select.value) || options()[0];
      cur?.focus();
      cur?.scrollIntoView({ block: "nearest" });
    }
  };
  const choose = (opt) => {
    if (!opt) return;
    select.value = opt.dataset.value;
    label.textContent = opt.textContent;
    options().forEach((o) => {
      const on = o === opt;
      o.classList.toggle("selected", on);
      o.setAttribute("aria-selected", on ? "true" : "false");
    });
    close(true);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  btn.addEventListener("click", () => (isOpen() ? close(false) : open(false)));
  btn.addEventListener("keydown", (e) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      open(true);
    }
  });
  list.addEventListener("click", (e) => choose(e.target.closest(".custom-select-option")));
  list.addEventListener("keydown", (e) => {
    const opts = options();
    const i = opts.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = opts[Math.min(opts.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)))];
      next?.focus();
      next?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      (e.key === "Home" ? opts[0] : opts[opts.length - 1])?.focus();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      choose(document.activeElement.closest(".custom-select-option"));
    } else if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    } else if (e.key === "Tab") {
      close(false);
    } else if (e.key.length === 1) {
      const hit = opts.find((o) => o.textContent.toLowerCase().startsWith(e.key.toLowerCase()));
      hit?.focus();
      hit?.scrollIntoView({ block: "nearest" });
    }
  });
  document.addEventListener("click", (e) => {
    if (isOpen() && !wrap.contains(e.target)) close(false);
  });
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
  const dialog = document.getElementById("lock-dialog");
  const titleEl = document.getElementById("lock-title");
  const errorEl = document.getElementById("lock-error");
  const bodyEl = document.getElementById("lock-body");
  const input = document.getElementById("lock-password");

  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".lock-btn");
    // data-title を持つ鍵付きボタンだけが対象。カレンダー操作や
    // 「次の一言を見る」ボタンも lock-btn 流用なので、ここで弾く。
    if (!btn || btn.classList.contains("more-btn") || !btn.dataset.title) return;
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

function main() {
  // キーの読み込みが終わったら、選択肢づくりと TOP の件数更新をする。
  // （描画そのものは requestTabRender / activateRoute が行う）
  onKeyLoaded = (key) => {
    if (key === "pc") buildPcSystemOptions();
    if (key === "records") buildSessionStatusOptions();
    if (renderedTabs.has("top")) renderTopSummary(data);
  };

  // 操作のハンドラは最初から結んでおく。タブがまだ描画されていない
  // （データ読み込み中）間は描画をせず、状態だけ覚えておく。
  // データが届いたときの初回描画が、その時点の値を読んで反映する。
  const search = document.getElementById("pc-search");
  const select = document.getElementById("pc-system");
  const rerenderPc = () => {
    if (renderedTabs.has("pc")) renderPc(data, search.value, select.value);
  };
  search.addEventListener("input", rerenderPc);
  select.addEventListener("change", rerenderPc);
  bindPcSystemDropdown(select);

  // 表示件数も最初（100件）からに戻す。検索・絞り込みはそのまま効く。
  // data-pc-sort を持つボタンだけが対象（MEMO のサブタブは別で結ぶ）。
  document.querySelectorAll(".sub-tab[data-pc-sort]").forEach((btn) => {
    btn.addEventListener("click", () => {
      pcSubTab = btn.dataset.pcSort || "lastPlayed";
      document.querySelectorAll(".sub-tab[data-pc-sort]").forEach((b) => b.classList.toggle("active", b === btn));
      shown.pc = 100;
      rerenderPc();
    });
  });

  // MEMO・ILLUSTタブのサブタブ（MEMO / TALK / ILLUST / MOVIE）。
  // 切り替えると表示件数も最初（TALK は30件）からに戻す。
  document.querySelectorAll(".sub-tab[data-memo-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      memoSubTab = btn.dataset.memoTab || "memo";
      document.querySelectorAll(".sub-tab[data-memo-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      shown.talk = 30;
      if (renderedTabs.has("memo")) renderMemos(data);
    });
  });

  // TALK のタブブロックの切り替え。一覧と詳細ページの両方に結ぶ
  // （innerHTML を作り直すため、委譲で受ける）。
  bindTalkTabs(document.getElementById("memo-list"));
  bindTalkTabs(document.getElementById("detail"));

  const status = document.getElementById("session-status");
  // 状態を切り替えたら、絞り込んだ一覧の最初の30件から表示し直す。
  // 読み込み前に切り替えた場合は、その選択を既定値で上書きしない。
  status.addEventListener("change", () => {
    sessionStatusTouched = true;
    shown.records = 30;
    if (renderedTabs.has("session")) renderSessions(data, status.value);
  });

  bindDetailLinks();
  bindLightbox();
  bindLocks();
  // 初期表示：ハッシュのタブ／詳細ページに必要なデータだけ読み込む。
  bindTabs();
}

main();
