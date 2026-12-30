// PCボード取り込み：編集見本のエクスポートJSONを data/boards.json へ変換し、
// 前回との差分から更新エントリ（追加／移動／メモ）を生成する。
// 使い方: node scripts/board-diff.mjs <export.json> [YYYY-MM-DD]
// 削除は更新エントリに載せない（2026-12-31 まる決定）。
import { readFileSync, writeFileSync } from "node:fs";
const [src, dateArg] = process.argv.slice(2);
if (!src) { console.error("usage: board-diff.mjs <export.json> [YYYY-MM-DD]"); process.exit(1); }
const date = dateArg || new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const exp = JSON.parse(readFileSync(src, "utf8"));
const prev = JSON.parse(readFileSync(new URL("../data/boards.json", import.meta.url), "utf8"));
const templates = (exp.templates ?? []).map((t) => ({
  name: t.name, color: t.color || undefined, labels: t.labels,
  placed: (t.placed ?? []).map((p) => ({ id: p.id, name: p.name, x: p.x, y: p.y, memo: p.memo || "" })),
}));
const prevByBoard = new Map((prev.templates ?? []).map((t) => [t.name, new Map((t.placed ?? []).map((p) => [p.id, p]))]));
const updates = [...(prev.updates ?? [])];
for (const t of templates) {
  const before = prevByBoard.get(t.name) ?? new Map();
  const groups = { add: [], move: [], memo: [] };
  for (const p of t.placed) {
    const old = before.get(p.id);
    if (!old) groups.add.push(p.name);
    else if ((old.memo || "") !== (p.memo || "")) groups.memo.push(p.name);
    else if (Math.hypot(p.x - old.x, p.y - old.y) >= 2) groups.move.push(p.name);
  }
  for (const [kind, names] of Object.entries(groups))
    if (names.length) updates.push({ date, board: t.name, kind, names });
}
writeFileSync(new URL("../data/boards.json", import.meta.url),
  JSON.stringify({ version: 1, templates, updates }, null, 1) + "\n");
console.log(`boards.json updated: ${templates.length} templates, ${updates.length} update entries`);
