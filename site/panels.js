// PC 詳細「関係」欄の1件（アイコン＋名前/呼び方/説明）。
// Notion では左に小さいアイコン、右に色付き縦線＋名前、
// 「呼び方」、PL ラベル、説明文が並ぶ形。flow ではカラムが
// ほぐれて 画像→引用（名前 PL：…／「呼び方」）→説明 の順で来る。
function relEntryHtml(image, quoteText, descText) {
  const lines = String(quoteText ?? "").split("\n");
  const first = (lines[0] ?? "").trim();
  const m = first.match(/^(.*?)[\u3000\s]{2,}PL[：:]\s*(.+?)[\u3000\s]*$/);
  const name = m ? m[1].trim() : first;
  const pl = m ? m[2].trim() : "";
  const nick = lines.slice(1).join("\n").trim();
  const icon = image?.src
    ? `<figure class="rel-icon"><img class="rel-icon-img zoomable" src="${esc(image.src)}" title="クリックで拡大" alt="" loading="lazy" decoding="async" onerror="this.closest('.rel-icon').remove()">${image.caption ? `<figcaption class="talk-caption">${richTextHtml(image.caption)}</figcaption>` : ""}</figure>`
    : "";
  return `<div class="rel-entry">${icon}<div class="rel-main">
    <div class="rel-head"><span class="rel-name">${richTextHtml(name)}</span>${pl ? `<span class="rel-pl">PL : ${richTextHtml(pl)}</span>` : ""}</div>
    ${nick ? `<div class="rel-nick">${richTextHtml(nick)}</div>` : ""}
    ${descText ? `<p class="rel-desc">${richTextHtml(descText)}</p>` : ""}
  </div></div>`;
}

// PC 詳細パネル（文/絵/曲/タグ/記録/同卓者/動画/パロ）の行一覧。
// app.js が大きくなったため分割（index.html で app.js より先に読む）。
function childDbHtml(rows) {
  const row = (r) => {
    const cls = /^(default|gray|brown|orange|yellow|green|blue|purple|pink|red)$/.test(r.c || "") ? ` notion-color--${r.c}` : "";
    const inner = `${r.img ? `<img class="childdb-thumb" src="${esc(r.img)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}<span class="childdb-main"><span class="childdb-title">${richTextHtml(r.t || "")}</span>${r.sub ? `<span class="childdb-sub">${richTextHtml(r.sub)}</span>` : ""}</span>${r.d ? `<time class="childdb-date">${esc(String(r.d).replace(/-/g, "/"))}</time>` : ""}`;
    return r.href
      ? `<a class="childdb-row${cls}" href="${esc(r.href)}">${inner}</a>`
      : `<div class="childdb-row${cls}">${inner}</div>`;
  };
  const list = rows ?? [];
  const head = list.slice(0, 8).map(row).join("");
  const rest = list.slice(8);
  return `<div class="childdb">${head}${rest.length
    ? `<details class="childdb-more"><summary>もっと見る（残り ${rest.length} 件）</summary>${rest.map(row).join("")}</details>`
    : ""}</div>`;
}
