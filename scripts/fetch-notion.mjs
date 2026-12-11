// Post Record — Notion API から data/*.json を生成するスクリプト
// 使い方: NOTION_TOKEN=<Notion連携トークン> node scripts/fetch-notion.mjs
// 依存: @notionhq/client（package.json 参照）
//
// 設計:
// - Notion を唯一の情報源にする。ここで作る JSON がサイトの表示内容そのもの。
// - API キーが無い場合はダミーデータで動かさない。エラーで止める。
// - 鍵付きページは、ネタバレ / NSFW のページだけ。
//   判定は感想・絵・動画 DB の `ネタバレ有無` チェック、または
//   `ᴛʏᴘᴇ` に「ネタバレ」「NSFW」を含むこと。
//   パスワードはページごとに違い、Notion の各ページの `パスワード` 欄
//   （テキスト型、仮の名前）から読む。本文を data/*.json には含めず、
//   `locked: true, passwordSource: "notion"` のようにマークだけ残す。
//   パスワードが空の対象ページは暗号化できないため、同期時に警告を出して
//   一覧からは伏せる。暗号化の本体は docs/password-design.md を参照。
//   未実装部分は TODO。
//
// 注意: このスクリプトは骨格です。ページ本文の取得・画像ダウンロード・
// LaTeX 装飾の変換・ページネーションの最適化は TODO として残してあります。

import { writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "..", "data");

// 12 データベース（調査ファイル post-record-survey.md §2 より ＋ 雑一言）
// 注意: 調査で拾った ID は data_source（collection）の ID で、
// databases.query には使えない。ここに入れるのは各 data_source の
// 親ページ（データベースページ）の ID = Notion API の database_id。
// notion-fetch で各 data_source の url から取得したもの。
// @notionhq/client 2.x には dataSources API が無いため databases.query を使う。
export const DATABASES = [
  { key: "pc", name: "PC", databaseId: "bc69786e-5f92-4c98-bb7f-9bd5dee011ad" },
  { key: "records", name: "記録", databaseId: "f2fe9124-511c-487d-bcde-98df2bfbfc83" },
  { key: "tags", name: "tag", databaseId: "21e97533-5d7b-809e-b3c5-c71e7e4948f1" },
  { key: "imagesongs", name: "イメソン", databaseId: "26697533-5d7b-80e0-aa3c-d36b78197cc3" },
  { key: "parodies", name: "パロディ", databaseId: "24297533-5d7b-80b2-8cd5-f4bdab2d74dc" },
  { key: "works", name: "遊んだもの一覧", databaseId: "10597533-5d7b-80ba-bfcf-e6024508e5f0" },
  { key: "people", name: "一緒に遊んだ人", databaseId: "5a74140d-fec3-4f96-8548-8e70996be4a6" },
  { key: "memos", name: "感想・絵・動画", databaseId: "8b639a28-ae3c-4a0e-9b43-9429abf73c98" },
  { key: "supplements", name: "補足所", databaseId: "22297533-5d7b-809e-a84b-e1e88ad4e3e0" },
  { key: "others-children", name: "よその子", databaseId: "33ab0652-6fa2-4966-837a-d1a061da7480" },
  { key: "games", name: "ゲーム三昧", databaseId: "1cd97533-5d7b-80c2-b52f-ff80ef9ca907" },
  // 12個目。TOP の「雑一言紹介」用。親ページ「雑な一言を管理してやるぜ」直下の
  // 「雑一言」DB。post-record-sync と共有済みであることが前提。
  // 表示する？ が yes の行だけを出す（no は 14 件）。
  { key: "misc-quotes", name: "雑一言", databaseId: "2cc97533-5d7b-8007-82ab-e1802d73b640" },
];

// 鍵付き対象の判定に使うプロパティ名（感想・絵・動画 DB）。
// ネタバレ有無: チェックボックス。ᴛʏᴘᴇ: マルチセレクト。
const SPOILER_PROP = "ネタバレ有無";
const TYPE_PROP = "ᴛʏᴘᴇ";

// ページごとのパスワード用プロパティ名。Notion 側でこの名前のプロパティを作る運用を想定。
// 値はそのページ専用のパスワード。共通パスワードではない。
// TODO: ユーザーと相談して正式なプロパティ名・型（テキスト）を決める。
// パスワードの値そのものは JSON に出さない。存在するかどうかだけを見る。
// 同期スクリプトは読んだパスワードでその場で暗号化し、使い終わったら破棄する。
const PASSWORD_PROP = "パスワード";

const token = process.env.NOTION_TOKEN;
if (!token) {
  // ダミーデータでは動かさない。Secrets の設定ミスに気づけるよう、ここで止める。
  // @notionhq/client の読み込みより先に確認する（未インストール時も分かりやすくするため）。
  console.error("NOTION_TOKEN が設定されていません。GitHub Secrets に Notion 連携トークンを入れてください。");
  console.error("Muse の OAuth とは別のトークンです。詳しくは README.md を参照。");
  process.exit(1);
}

// 動的 import にしているのは、トークン無しのときに依存パッケージの有無ではなく
// NOTION_TOKEN 未設定のエラーを先に出すため。
const { Client } = await import("@notionhq/client");
const notion = new Client({ auth: token });

// Notion のプロパティ値を、サイトで扱いやすい形にざっくり抜き出す。
// TODO: 各 DB のプロパティ型に合わせた整形（日付・マルチセレクト・リレーション・
// LaTeX 装飾 `$…$` のバッジ化など）をここに追加する。
function plainText(prop) {
  if (!prop) return "";
  if (prop.type === "title" || prop.type === "rich_text" || prop.type === "text") {
    const arr = prop[prop.type] ?? prop.rich_text ?? [];
    return (arr ?? []).map((t) => t.plain_text ?? "").join("");
  }
  if (prop.type === "select") return prop.select?.name ?? "";
  if (prop.type === "multi_select") return (prop.multi_select ?? []).map((s) => s.name);
  if (prop.type === "status") return prop.status?.name ?? "";
  if (prop.type === "date") return prop.date?.start ?? "";
  if (prop.type === "created_time") return String(prop.created_time ?? "").slice(0, 10);
  if (prop.type === "last_edited_time") return String(prop.last_edited_time ?? "").slice(0, 10);
  if (prop.type === "checkbox") return Boolean(prop.checkbox);
  if (prop.type === "number") return prop.number;
  if (prop.type === "relation") return (prop.relation ?? []).map((r) => r.id);
  if (prop.type === "formula") return prop.formula?.string ?? prop.formula?.boolean ?? prop.formula?.number ?? "";
  if (prop.type === "rollup") {
    const r = prop.rollup;
    if (!r) return "";
    if (r.type === "number") return r.number;
    if (r.type === "date") return r.date?.start ?? "";
    if (r.type === "array") return (r.array ?? []).map((v) => plainText(v));
    return "";
  }
  if (prop.type === "url") return prop.url ?? "";
  if (prop.type === "email") return prop.email ?? "";
  if (prop.type === "people") return (prop.people ?? []).map((p) => p.name ?? "");
  return "";
}

// 表示用のフィールド定義。DB ごとに、サイトで表示する項目を
// Notion のプロパティ名から抜き出す。プロパティ名は実データで確認済み。
// title: 一覧で見出しになるもの。system/status などは絞り込み・バッジ用。
// sort: 一覧の並び順に使う値（大きい/新しいものが先）。
const DISPLAY = {
  pc: {
    title: "キャラ名",
    reading: "名前",
    intro: "一言紹介",
    system: "システム",
    status: "状態",
    species: "種族",
    gender: "性別",
    lastPlayed: "直近稼働",
    sort: "整列",
    // TOP の BIRTHDAY 用。誕生日は date 型（年は任意、月日だけが意味を持つ）。
    // 誕生日表示用は数式（MM/DD、空なら誕生日自由記入枠のテキスト）。
    // 月日の判定はサイト側（app.js）で JST の今日と比べる。
    birthday: "誕生日",
    birthdayLabel: "誕生日表示用",
    birthdayFree: "誕生日自由記入枠",
  },
  records: {
    title: "シナリオタイトル",
    system: "システム",
    status: "状態",
    date: "開始日",
    endDate: "終了日",
    role: "立場",
    format: "形式",
    sort: "並び変えるよ！",
  },
  memos: {
    title: "タイトル",
    genre: "ɢᴇɴʀᴇ",
    type: "ᴛʏᴘᴇ",
    spoiler: "ネタバレ有無",
    isImage: "絵～？",
    isVideo: "動画～？",
    date: "最終更新",
  },
  tags: {
    title: "名前",
    group: "大分類",
    sub: "小分類",
    overview: "概要",
    count: "PCリスト",
  },
  people: {
    title: "名前",
    group: "集合",
    relation: "関係",
    count: "同卓回数",
  },
  "others-children": {
    title: "名前",
    note: "読み方",
    date: "数式",
  },
  works: {
    title: "名前",
    kind: "選択",
  },
  imagesongs: {
    title: "名前",
    artist: "MUSIC",
    comment: "ここがポイ",
  },
  parodies: {
    title: "名前",
  },
  games: {
    title: "名前",
    date: "📅",
    game: "🎮",
    members: "👥 メンバー",
  },
  supplements: {
    title: "名前",
    tag: "tag",
    text: " ",
  },
  // 雑一言。名前（title）は常に空欄なので表示には使わない。
  // text が一言本文、pc が PC へのリレーション（ID の配列）。
  // pcName は main() で PC のキャラ名に解決して入れる。
  "misc-quotes": {
    title: "名前",
    text: "雑一言",
    pc: "PC",
    show: "表示する？",
    sort: "整列",
    pcName: "",
  },
};

// props（plainText 化済みのプロパティ値の辞書）から表示用フィールドを作る。
// 配列のまま返す項目もある（system/status/species/genre/type など）。
// 空文字・空配列は落とさずそのまま残す（表示側で扱う）。
function displayFields(dbKey, props) {
  const spec = DISPLAY[dbKey] ?? { title: "名前" };
  const out = {};
  for (const [field, propName] of Object.entries(spec)) {
    const v = props[propName];
    out[field] = v ?? "";
  }
  // 日付のフォールバック: records は開始日が空なら日付（数式）を使う。
  if (dbKey === "records" && !out.date) out.date = props["日付"] ?? "";
  if (dbKey === "memos" && !out.date) out.date = props["投稿日"] ?? "";
  // tag の件数は PCリスト（リレーションIDの配列）の件数。
  if (dbKey === "tags") out.count = Array.isArray(props["PCリスト"]) ? props["PCリスト"].length : 0;
  return out;
}

// 一覧の並び順。数値・日付は降順、名前は五十音・アルファベット順。
function sortItems(dbKey, items) {
  const by = {
    pc: (a, b) => (Number(b.display?.sort) || 0) - (Number(a.display?.sort) || 0),
    records: (a, b) => String(b.display?.sort || b.display?.date || "").localeCompare(String(a.display?.sort || a.display?.date || "")),
    memos: (a, b) => String(b.display?.date || "").localeCompare(String(a.display?.date || "")),
    tags: (a, b) => String(a.display?.group || "").localeCompare(String(b.display?.group || ""), "ja") || String(a.display?.title || "").localeCompare(String(b.display?.title || ""), "ja"),
    people: (a, b) => (Number(b.display?.count) || 0) - (Number(a.display?.count) || 0) || String(a.display?.title || "").localeCompare(String(b.display?.title || ""), "ja"),
    "others-children": (a, b) => String(a.display?.title || "").localeCompare(String(b.display?.title || ""), "ja"),
    works: (a, b) => String(a.display?.title || "").localeCompare(String(b.display?.title || ""), "ja"),
    imagesongs: (a, b) => String(b.lastEdited || "").localeCompare(String(a.lastEdited || "")),
    parodies: (a, b) => String(b.lastEdited || "").localeCompare(String(a.lastEdited || "")),
    games: (a, b) => String(b.display?.date || "").localeCompare(String(a.display?.date || "")),
    supplements: (a, b) => String(a.display?.title || "").localeCompare(String(b.display?.title || ""), "ja"),
    // 雑一言は PC の整列（ロールアップ）の昇順。Notion のビュー 1 と同じ並び。
    "misc-quotes": (a, b) => (Number(a.display?.sort) || 0) - (Number(b.display?.sort) || 0),
  }[dbKey];
  if (by) items.sort(by);
  return items;
}

// 鍵付き対象かどうか。感想・絵・動画 DB の `ネタバレ有無` が真、
// または `ᴛʏᴘᴇ` に「ネタバレ」「NSFW」を含むものだけが対象。
// それ以外の DB にはこのプロパティが無いので、原則として false になる。
function isSpoilerOrNsfw(properties) {
  const spoiler = properties?.[SPOILER_PROP];
  if (spoiler?.type === "checkbox" && spoiler.checkbox) return true;
  const types = plainText(properties?.[TYPE_PROP]);
  const list = Array.isArray(types) ? types : [types];
  return list.some((t) => t === "ネタバレ" || t === "NSFW");
}

// ページ専用のパスワードを返す。平文を返すため、呼び出し側は
// その場で暗号化に使って破棄し、ログや JSON には絶対に出さないこと。
function getPassword(properties) {
  const value = plainText(properties?.[PASSWORD_PROP]);
  return typeof value === "string" && value !== "" ? value : null;
}

// 1 つのデータベースを全件取得する（ページネーション対応）。
// @notionhq/client 2.x には notion.dataSources が無いため、
// notion.databases.query を使う。databaseId は親データベースの ID。
async function queryAll(databaseId) {
  const rows = [];
  let cursor;
  do {
    const res = await notion.databases.query({
      database_id: databaseId,
      start_cursor: cursor,
      page_size: 100,
    });
    rows.push(...res.results);
    cursor = res.has_more ? res.next_cursor : undefined;
  } while (cursor);
  return rows;
}

async function main() {
  await mkdir(DATA_DIR, { recursive: true });

  const summary = { generatedAt: new Date().toISOString(), databases: {} };

  // PC の id → キャラ名。雑一言の PC リレーションを名前で表示するために使う。
  // PC は DATABASES の先頭なので、雑一言を処理する時点では埋まっている。
  const pcById = new Map();
  let miscFilteredOut = 0;

  for (const db of DATABASES) {
    console.log(`取得中: ${db.name} (${db.key}) …`);
    const rows = await queryAll(db.databaseId);

    let hiddenWithoutPassword = 0;
    const items = rows
      .map((page) => {
        const props = page.properties ?? {};
        // 鍵付き対象はネタバレ / NSFW のページだけ。
        // 判定: `ネタバレ有無` が真、または `ᴛʏᴘᴇ` に「ネタバレ」「NSFW」を含む。
        const locked = isSpoilerOrNsfw(props);

        // 鍵付きページは本文を JSON に含めない。タイトル等の公開してよい情報だけ残し、
        // locked: true, passwordSource: "notion" と暗号化ファイルへの参照だけを出す。
        // パスワードはそのページの `パスワード` 欄の値（ページごとに違う）。
        // TODO: ページ本文の取得（blocks.children.list）と、AES-GCM での暗号化を
        // ここに実装する。暗号化ファイルは data/<key>.enc.json に出す想定。
        // パスワードの平文はログにも JSON にも出さない。暗号化に使ったら破棄する。
        if (locked) {
          const password = getPassword(props);
          if (!password) {
            // パスワードが空の対象ページは暗号化できないため、一覧から伏せる。
            // タイトルも出さない。同期ログに警告だけ出す（ID は出すがパスワードは出さない）。
            console.warn(`  ⚠ 鍵付き対象だがパスワードが空のため伏せます: ${page.id} (${db.key})`);
            hiddenWithoutPassword += 1;
            return null;
          }
          return {
            id: page.id,
            locked: true,
            passwordSource: "notion",
            // TODO: 暗号化ファイルのパスをここに入れる（例: `enc/${page.id}.enc.json`）。
            encryptedFile: null,
            title: plainText(props["名前"] ?? props["タイトル"] ?? props["シナリオタイトル"]),
            // TODO: 鍵付きでも表示してよいプロパティ（システム等）があればここに足す。
          };
        }

        return {
          id: page.id,
          locked: false,
          lastEdited: page.last_edited_time,
          // 表示用フィールド（タイトル・日付・絞り込み用など）。DB ごとの
          // プロパティ名から抜き出したもの。サイトはこの display を読む。
          display: (() => {
            const d = displayFields(db.key, Object.fromEntries(
              Object.entries(props).map(([name, prop]) => [name, plainText(prop)])
            ));
            // 雑一言：表示する？ が yes の行だけ残す。no は一覧から伏せる。
            // PC リレーション（ID の配列）をキャラ名に解決する。
            if (db.key === "misc-quotes") {
              if (String(d.show ?? "").toLowerCase() !== "yes") {
                miscFilteredOut += 1;
                return null;
              }
              const pcIds = Array.isArray(d.pc) ? d.pc : [];
              d.pcName = pcIds.map((id) => pcById.get(id)).find(Boolean) ?? "";
            }
            return d;
          })(),
          // 全プロパティを素の形で残す（表示側のフォールバック・将来用）。
          // 注意: `パスワード` 欄は JSON には出さない。
          properties: Object.fromEntries(
            Object.entries(props)
              .filter(([name]) => name !== PASSWORD_PROP)
              .map(([name, prop]) => [name, plainText(prop)])
          ),
          // TODO: ページ本文（blocks）を取得して body に入れる。
          // TODO: 画像（アイコン・立ち絵）はダウンロードして site/assets へ置く。
          body: null,
        };
      })
      .filter((item) => item !== null && item.display !== null);

    sortItems(db.key, items);

    // PC の id → キャラ名を覚えておく（雑一言の解決用）。
    if (db.key === "pc") {
      for (const item of items) pcById.set(item.id, item.display?.title ?? "");
    }
    if (db.key === "misc-quotes" && miscFilteredOut > 0) {
      console.log(`  → 表示する？ が no のため伏せた ${miscFilteredOut} 件`);
    }

    await writeFile(join(DATA_DIR, `${db.key}.json`), JSON.stringify(items, null, 2), "utf-8");
    summary.databases[db.key] = {
      name: db.name,
      count: items.length,
      locked: items.filter((i) => i.locked).length,
      hiddenWithoutPassword,
    };
    console.log(`  → ${items.length} 件（うち鍵付き ${summary.databases[db.key].locked} 件、パスワード無しで伏せた ${hiddenWithoutPassword} 件）を data/${db.key}.json に保存`);
  }

  await writeFile(join(DATA_DIR, "summary.json"), JSON.stringify(summary, null, 2), "utf-8");
  console.log("完了。summary.json を更新しました。");
}

main().catch((err) => {
  console.error("同期に失敗しました:", err);
  process.exit(1);
});
