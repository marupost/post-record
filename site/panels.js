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
