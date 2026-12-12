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
// 注意: このスクリプトは骨格です。ページ本文の取得・
// LaTeX 装飾の変換・ページネーションの最適化は TODO として残してあります。
// 画像のうち、UPDATE の PC カバー画像（直近10件分）と、TOP の
// BIRTHDAY（今月が誕生日の PC）と ON THIS DAY（今日が記念日の記録）の
// 画像は、毎回の同期で取り直して site/images/ に置く（git には
// コミットされない）。SESSION の画像だけは別で、少しずつためて
// リポジトリに残す方式（downloadSessionImages の説明を参照）。
// Notion の署名付き URL は期限切れするため、直リンクはしない。

import { writeFile, mkdir, readFile, readdir, unlink } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "..", "data");

// 13 データベース（調査ファイル post-record-survey.md §2 より ＋ 雑一言 ＋ 壁打ち）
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
  // 13個目。MEMO・ILLUST タブの「TALK」用。Notion の｜MEMO・ILLUST ページ
  // 直下の「𝗧𝗔𝗟𝗞」ページにある「壁打ち」DB。
  // 親データベース ID は 3e397533-5d7b-8005-b51c-faefea3e9a2c
  // （data_source は collection://3e397533-5d7b-80a8-bbc3-000b8d62a081）。
  // 135 件（Talk 126 / Daily 2 / Spoil 3 / NSFW 4、2026-12-12 調査）。
  // 名前（title）は常に空欄で、本文はページのブロックに入っている。
  // ɢᴇɴʀᴇ が Spoil / NSFW のものは鍵付き対象。
  // 共有されていないと databases.query が object_not_found になるため、
  // main() で try/catch し、共有されていなければ空で同期を続ける。
  { key: "talk", name: "壁打ち", databaseId: "3e397533-5d7b-8005-b51c-faefea3e9a2c" },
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
// ブロック取得だけ Notion-Version 2026-03-11 を使う。
// タブブロック（type: "tab"）は 2026-03-11 以降の API でしか型付きで
// 返らず、既定の 2022-06-28 では "unsupported" になるため。
// 壁打ちのタブを読み分けるのに必要。データベースの取得は従来の
// クライアントのまま変えない。
const notionBlocks = new Client({ auth: token, notionVersion: "2026-03-11" });

// ---- Notion API の呼び出し共通の下ごしらえ ----
// sleep: 再試行の待ち時間と、ページ間の間隔に使う。
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Notion API のレート制限 (429) / サーバーエラー (5xx) に対する再試行。
// 2026-12-12 の同期 #19 では、queryAll（supplements の取得中）に
// `APIResponseError: You have been rate limited` (status 429,
// rate_limit_reason: public_api_request_rate_limit, retry_after: 12)
// が出て同期全体が止まった。TALK 本文 128 ページ、ILLUST 画像枚数
// ~75 ページ、SESSION 画像の取り直し 100 ページ、PC カバー 343 件など、
// ページごとのブロック取得が増えて Notion の制限（平均 約3リクエスト/秒）
// を超えるようになったため。1 回の制限で同期を止めないよう、
// 429 / 5xx だけ再試行する。429 以外のエラー（object_not_found 等）は
// 再試行しない。
// - retry_after がエラーに付いている場合（#19 では 12 秒）はその秒数だけ待つ。
// - 付いていない場合は指数バックオフ（2秒、4秒、8秒、16秒、32秒）。
// - 最大 5 回まで再試行し、それでもだめならエラーをそのまま投げる。
//   データベースの取得（queryAll）で投げた場合は同期全体が止まるが、
//   画像・本文の取得では呼び出し側が1ページの失敗として吸収する。
const NOTION_MAX_RETRIES = 5;
const NOTION_BACKOFF_BASE_MS = 2000;
const NOTION_BACKOFF_CAP_MS = 32000;
const NOTION_RETRY_AFTER_CAP_MS = 60000;

function retryAfterSeconds(err) {
  const body = err?.body;
  const v = body?.retry_after ?? err?.retry_after
    ?? err?.headers?.["retry-after"] ?? err?.headers?.["Retry-After"];
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function isRetryableNotionError(err) {
  const status = err?.status ?? err?.statusCode;
  if (status === 429) return true;
  if (typeof status === "number" && status >= 500 && status < 600) return true;
  if (err?.code === "rate_limited") return true;
  return false;
}

async function withNotionRetry(fn, label) {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      attempt += 1;
      if (!isRetryableNotionError(err) || attempt > NOTION_MAX_RETRIES) throw err;
      const retryAfter = retryAfterSeconds(err);
      const waitMs = retryAfter != null
        ? Math.min(retryAfter * 1000, NOTION_RETRY_AFTER_CAP_MS)
        : Math.min(NOTION_BACKOFF_BASE_MS * 2 ** (attempt - 1), NOTION_BACKOFF_CAP_MS);
      console.warn(`  ⚠ Notion に制限されました、${Math.round(waitMs / 1000)}秒待って再試行します (${attempt}/${NOTION_MAX_RETRIES}) [${label}]`);
      await sleep(waitMs);
    }
  }
}

// blocks.children.list の共通呼び出し（再試行付き）。
// TALK 本文・ILLUST 画像枚数・SESSION/ON THIS DAY の最初の画像で使う。
// テストで差し替えられるよう、各関数は listChildren を引数で受け取るが、
// 既定はこの関数（＝再試行付き）になる。
async function listNotionBlocks(blockId, cursor) {
  return withNotionRetry(
    () => notionBlocks.blocks.children.list({
      block_id: blockId, page_size: 100,
      ...(cursor ? { start_cursor: cursor } : {}),
    }),
    "blocks.children.list",
  );
}

// ---- UPDATE の PC カバー画像 ----
// 置き場所は site/images/pc-covers/。sync.yml は site/ 全体を
// Pages アーティファクトとしてアップロードするため、ここに置いた画像は
// その回のデプロイに含まれる（git にはコミットされない）。
// 署名付き URL は期限切れするため、毎回の同期で取り直す。
const COVERS_DIR = join(__dirname, "..", "site", "images", "pc-covers");
// ON THIS DAY（n年前の今日）の記録ページの、本文の最初の画像の置き場所。
const ON_THIS_DAY_DIR = join(__dirname, "..", "site", "images", "on-this-day");
// SESSION の記録ページの、本文の最初の画像の置き場所。
// 少しずつためてリポジトリに残す方式（2026-12-12 決定。全部の画像を入れるため）。
// 1回の同期で新しくダウンロードするのは最大 SESSION_IMAGE_NEW_PER_SYNC 件で、
// 既にファイルがある記録は取り直さず使い回す。画像があるかどうか・
// どの画像かは data/session-images.json（台帳）に記録する。
// 画像ファイルそのものは、sync.yml のコミット手順で
// `git add data site/data site/images/sessions` としてもらうことで
// リポジトリに残る（ユーザーの手動編集が必要。Muse の権限では
// .github/workflows/sync.yml は書けない）。
const SESSIONS_DIR = join(__dirname, "..", "site", "images", "sessions");
// ILLUST / MOVIE の感想ページのカバー画像の置き場所。
// MEMO（どちらもチェック無し）はテキスト一覧なのでカバーは要らない。
const MEMOS_DIR = join(__dirname, "..", "site", "images", "memos");
// 壁打ちページの本文中の画像の置き場所。1ページに複数ある場合もある。
// 鍵付き（Spoil / NSFW）のページの画像は落とさない・出さない。
// MEMO・PC カバーと同じく git にはコミットされず、毎回の同期で取り直す。
const TALK_DIR = join(__dirname, "..", "site", "images", "talk");
// 雑一言紹介のアイコンの置き場所。雑一言のプロパティ「アイコン」は
// PC の アイコン ファイルのロールアップで、plainText 化すると "" に
// なってしまうため、PC の アイコン ファイル URL からここに落とす。
// PC カードの画像（ページカバー → アイコン）とは別物。
// PC にページカバーが無くアイコンがカード画像になっている場合だけ、
// カード画像（site/images/pc-covers/）を使い回す。
const QUOTE_ICONS_DIR = join(__dirname, "..", "site", "images", "quote-icons");
// SESSION 画像の台帳。data/ に置くので git にコミットされ、次の同期でも残る。
// 中身は画像の URL そのものではなく URL のハッシュとローカルパスのみ
// （署名付き URL を公開 JSON に残さないため）。
// 形式: { version: 1,
//   images: { "<pageId>": { local, source, sourceHash, lastEdited, updatedAt } },
//   none:   { "<pageId>": { checkedAt } } }
const SESSION_IMAGE_MANIFEST = join(DATA_DIR, "session-images.json");
// 1回の同期で「新しく」ダウンロードする SESSION 画像の上限。
// 1ページあたり本文のブロック取得（通常1〜3回、最大25回）＋350msの間＋
// 画像ダウンロードで、実測では100件で同期が1〜2分ほど長くなる。
// これ以上増やすと1回の同期が長くなりすぎ、Notion のレート制限にも
// 当たりやすくなるため 100 件にしている。
const SESSION_IMAGE_NEW_PER_SYNC = 100;
// 画像が無いと確認したページを調べ直すまでの日数。
// 毎回ブロック取得すると同期が重くなるため、30 日間は調べ直さない。
const SESSION_IMAGE_NONE_RECHECK_DAYS = 30;
// 「画像なし.png」のようなプレースホルダ画像はカバーとして使わない。
const COVER_PLACEHOLDER_NAMES = ["画像なし"];

// 同期時の「今日」を JST（Asia/Tokyo）で計算する。app.js の jstTodayParts()
// と同じ判定（月日だけを見る）にすること。2026-12-12 などの日付を
// ハードコードしない。画像のダウンロード対象の選び方と、サイト側の
// 表示対象の選び方を同じルールにそろえるためのもの。
function jstTodayPartsSync(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { y: get("year"), m: get("month"), d: get("day") };
}

// "YYYY-MM-DD" から月日だけを抜く。誕生日は年が任意の値なので月日だけを見る。
function monthDaySync(dateStr) {
  if (!dateStr) return null;
  const m = String(dateStr).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

// SESSION の並び順に使う日付キー。Notion の「日付」プロパティと同じ決め方：
// 終了日があれば終了日、なければ開始日。返すのは "YYYY-MM-DD"。
// 日付プロパティが "2026/11/11 → 2026/12/09" のような文字列しか
// 無い場合（開始日が空で数式の日付にフォールバックした場合）は、
// その中の最後の日付（＝終了日側）をキーにする。決まらなければ ""。
// app.js の sessionDateKey と同じルールにすること。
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

// ページのカバー画像（Notion REST API の page.cover）の URL を返す。
// 外部 URL（Unsplash 等）と Notion 内ファイル（署名付き S3 URL）の両方に対応。
// カバーが無ければ null。MCP の fetch 表示にはカバーが出ないため、
// 有無の確認はこのスクリプトが同期時に REST API で行う。
function coverUrlOf(page) {
  const c = page?.cover;
  if (!c) return null;
  if (c.type === "external") return c.external?.url ?? null;
  if (c.type === "file") return c.file?.url ?? null;
  return null;
}

// file 型プロパティ（アイコン等）から、最初の実ファイルの URL を返す。
// プレースホルダ名のファイルは飛ばす。無ければ null。
function firstFileUrl(prop) {
  const files = prop?.files ?? [];
  for (const f of files) {
    const name = f?.name ?? "";
    if (COVER_PLACEHOLDER_NAMES.some((s) => name.includes(s))) continue;
    const url = f?.type === "file" ? f?.file?.url : f?.type === "external" ? f?.external?.url : null;
    if (url) return url;
  }
  return null;
}

// 画像 URL から拡張子を決める。分からなければ jpg。
function extFromUrl(url, contentType = "") {
  const m = String(url).match(/\.(png|jpe?g|gif|webp|avif)(\?|#|$)/i);
  if (m) return m[1].toLowerCase().replace("jpeg", "jpg");
  const ct = String(contentType).toLowerCase();
  if (ct.includes("png")) return "png";
  if (ct.includes("webp")) return "webp";
  if (ct.includes("gif")) return "gif";
  if (ct.includes("svg")) return "svg";
  return "jpg";
}

// 画像1件をダウンロードして dir/<id>.<ext> に置き、サイトからの
// 相対パス（images/<dir名>/<id>.<ext>）を返す。失敗したら null。
// 同じ id のファイルが dir に既にあれば（この同期の中で別の用途で
// ダウンロード済みの場合）、取り直さずにそれを使い回す。
// 署名付き URL は期限切れするため、毎回の同期で取り直すのが原則。
async function downloadImageTo(url, dir, id, relPrefix) {
  if (!url) return null;
  await mkdir(dir, { recursive: true });
  try {
    const existing = (await readdir(dir)).find((f) => f.startsWith(`${id}.`));
    if (existing) return `${relPrefix}/${existing}`;
  } catch { /* ディレクトリが無い等。後で mkdir 済みなので通常ここには来ない */ }
  const res = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    headers: { "User-Agent": "post-record-sync/1.0" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error("empty body");
  const ext = extFromUrl(url, res.headers.get("content-type") ?? "");
  const file = `${id}.${ext}`;
  await writeFile(join(dir, file), buf);
  return `${relPrefix}/${file}`;
}

// UPDATE の PC の並び順：Notion プロパティ「最終更新日時」
// （display.lastUpdated）の降順。page.last_edited_time ではない。
// page.last_edited_time はページへのあらゆる変更（一括操作を含む）で
// 更新されるため、プロパティの値と大きくずれることがある（実測：
// 泡 飛高は last_edited_time 2026-11-29 に対してプロパティは 2026-11-16、
// 天才は 2026-11-29 に対して 2026-10-10）。
// プロパティが空の PC は後ろに回す（Notion の並び替えと同じ挙動）。
// 同じ日付の場合は lastEdited の降順、さらにタイトル順。
// app.js の compareUpdatePc と同じルールにすること
// （カバー画像を落とす対象と、表示する対象を一致させるため）。
function compareUpdatePc(a, b) {
  const pa = String(a.display?.lastUpdated ?? "");
  const pb = String(b.display?.lastUpdated ?? "");
  if (pa !== pb) return pb.localeCompare(pa);
  const ea = String(a.lastEdited ?? "");
  const eb = String(b.lastEdited ?? "");
  if (ea !== eb) return eb.localeCompare(ea);
  return String(a.display?.title ?? "").localeCompare(String(b.display?.title ?? ""), "ja");
}

// UPDATE に出る PC（最終更新日時の降順の直近10件）のカバー画像をダウンロードする。
// 優先順位: ページカバー → アイコン → 無し（display.coverLocal = null で
// サイト側がプレースホルダ表示）。1件の失敗で全体を止めない。
// items はソート済みの PC アイテム配列。candidates は id → { cover, icon }。
async function downloadPcCovers(items, candidates) {
  const top = [...items]
    .filter((item) => item.lastEdited && !item.locked)
    .sort(compareUpdatePc)
    .slice(0, 10);
  await mkdir(COVERS_DIR, { recursive: true });
  let downloaded = 0;
  for (const item of top) {
    const cand = candidates.get(item.id) ?? {};
    const url = cand.cover ?? cand.icon ?? null;
    item.display = item.display ?? {};
    item.display.coverLocal = null;
    item.display.coverSource = cand.cover ? "cover" : cand.icon ? "icon" : null;
    if (!url) continue;
    try {
      const local = await downloadImageTo(url, COVERS_DIR, item.id, "images/pc-covers");
      if (local) {
        item.display.coverLocal = local;
        downloaded += 1;
      }
    } catch (err) {
      console.warn(`  ⚠ カバー画像の取得に失敗しました（プレースホルダ表示）: ${item.id} ${err.message}`);
    }
  }
  console.log(`  → カバー画像を ${downloaded} / ${top.length} 件ダウンロードしました`);
}

// BIRTHDAY に出る PC（誕生日の月が今月と一致するもの）のカバー画像を
// ダウンロードする。UPDATE の直近10件と重なる PC は downloadPcCovers で
// 既に落としてあるので、downloadImageTo の使い回しで取り直さない。
// 選び方は app.js の birthdayItems() と同じルール（誕生日の月 == 今月）。
// 同期時の JST の「今月」で選ぶので、サイトを開いた月の変わり目（深夜）
// には次の同期まで画像がプレースホルダになることがある。
async function downloadBirthdayCovers(items, candidates, today = jstTodayPartsSync()) {
  const targets = [...items].filter((item) => {
    if (item.locked) return false;
    const md = monthDaySync(item.display?.birthday);
    return md && md.m === today.m;
  });
  let downloaded = 0;
  for (const item of targets) {
    item.display = item.display ?? {};
    if (item.display.coverLocal) continue; // UPDATE 用に既に落としてある
    const cand = candidates.get(item.id) ?? {};
    const url = cand.cover ?? cand.icon ?? null;
    item.display.coverSource = cand.cover ? "cover" : cand.icon ? "icon" : null;
    if (!url) {
      item.display.coverLocal = null;
      continue;
    }
    try {
      const local = await downloadImageTo(url, COVERS_DIR, item.id, "images/pc-covers");
      if (local) {
        item.display.coverLocal = local;
        downloaded += 1;
      } else {
        item.display.coverLocal = null;
      }
    } catch (err) {
      item.display.coverLocal = null;
      console.warn(`  ⚠ 誕生日カードの画像取得に失敗しました（プレースホルダ表示）: ${item.id} ${err.message}`);
    }
  }
  console.log(`  → 誕生日カードの画像を ${downloaded} / ${targets.length} 件ダウンロードしました（既存の使い回しを除く）`);
}

// PCタブに出る PC 全件のカバー画像をダウンロードする。
// PCタブは検索・絞り込みで343件のどの PC でも表示されるため、
// UPDATE の直近10件と BIRTHDAY の分だけでは足りない。カバー画像は
// プロパティ（ページカバー／アイコン）から取るだけなので本文の
// ブロック取得は不要で、343件でも同期は数十秒ほどしか延びない。
// UPDATE・BIRTHDAY 用に既に落としてあるもの（coverLocal があるもの）と、
// 前の手順で試して URL が無かった／失敗したもの（coverSource が
// 入っているもの）は取り直さない。1件の失敗で全体を止めない。
async function downloadRemainingPcCovers(items, candidates) {
  const targets = [...items].filter((item) => {
    if (item.locked) return false;
    const d = item.display ?? {};
    if (d.coverLocal) return false;
    if (d.coverSource) return false;
    return true;
  });
  let downloaded = 0;
  for (const item of targets) {
    const cand = candidates.get(item.id) ?? {};
    const url = cand.cover ?? cand.icon ?? null;
    item.display = item.display ?? {};
    item.display.coverSource = cand.cover ? "cover" : cand.icon ? "icon" : null;
    if (!url) {
      item.display.coverLocal = null;
      continue;
    }
    try {
      const local = await downloadImageTo(url, COVERS_DIR, item.id, "images/pc-covers");
      if (local) {
        item.display.coverLocal = local;
        downloaded += 1;
      } else {
        item.display.coverLocal = null;
      }
    } catch (err) {
      item.display.coverLocal = null;
      console.warn(`  ⚠ PCタブ用のカバー画像取得に失敗しました（プレースホルダ表示）: ${item.id} ${err.message}`);
    }
  }
  console.log(`  → PCタブ用のカバー画像を ${downloaded} / ${targets.length} 件ダウンロードしました（既存の使い回しを除く）`);
}

// ILLUST / MOVIE の感想ページのカバー画像をダウンロードする。
// MEMO（どちらもチェック無し）はテキスト一覧なのでカバーは要らない。
// 優先順位: ページカバーだけ（感想 DB にアイコン用プロパティは無い）。
// 鍵付き（パスワード付きで一覧に出ているもの）のカバーは落とさない・
// 出さない。1件の失敗で全体を止めない。
async function downloadMemoCovers(items, candidates) {
  const targets = [...items].filter((item) => {
    if (item.locked) return false;
    const d = item.display ?? {};
    return d.isImage || d.isVideo;
  });
  await mkdir(MEMOS_DIR, { recursive: true });
  let downloaded = 0;
  for (const item of targets) {
    item.display = item.display ?? {};
    item.display.coverLocal = null;
    const url = candidates.get(item.id) ?? null;
    if (!url) continue;
    try {
      const local = await downloadImageTo(url, MEMOS_DIR, item.id, "images/memos");
      if (local) {
        item.display.coverLocal = local;
        downloaded += 1;
      }
    } catch (err) {
      console.warn(`  ⚠ 感想のカバー画像取得に失敗しました（プレースホルダ表示）: ${item.id} ${err.message}`);
    }
  }
  console.log(`  → 感想のカバー画像を ${downloaded} / ${targets.length} 件ダウンロードしました`);
}

// ILLUST のページの本文にある画像の枚数を数える（カード右上の "#N" 用）。
// 対象は ILLUST（絵～？ あり）の表示中のものだけ。MOVIE はバッジを出さない
// ので数えない。鍵付きは数えない（本文に触らない）。
// 結果は display.imageCount に入れる（0 枚・1 枚のときも入れる）。
// 1件の失敗で全体を止めない（失敗したものは imageCount を付けず、
// サイト側ではバッジを出さない）。同期が重くならないよう、
// ブロックを取りに行ったページの後だけ少し間を置く。
// ページカバーは数えない（countBodyImages の説明を参照）。
async function countMemoImages(items) {
  const targets = [...items].filter((item) => {
    if (item.locked) return false;
    return Boolean(item.display?.isImage);
  });
  let counted = 0, multi = 0, failed = 0;
  const dist = new Map(); // 枚数 → 件数（同期ログ用）
  for (const item of targets) {
    item.display = item.display ?? {};
    try {
      const n = await countBodyImages(item.id);
      item.display.imageCount = n;
      counted += 1;
      if (n > 1) multi += 1;
      dist.set(n, (dist.get(n) ?? 0) + 1);
    } catch (err) {
      item.display.imageCount = null;
      failed += 1;
      console.warn(`  ⚠ 感想の画像枚数の取得に失敗しました（バッジ無しで表示）: ${item.id} ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  const distStr = [...dist.entries()].sort((a, b) => a[0] - b[0]).map(([n, c]) => `${n}枚:${c}件`).join("、");
  console.log(`  → ILLUST の画像枚数を ${counted} / ${targets.length} 件数えました（複数枚 ${multi} 件、失敗 ${failed} 件。内訳：${distStr || "なし"}）`);
}

// 雑一言紹介のアイコン画像をダウンロードする。アイコンは PC の アイコン
// ファイル（雑一言の「アイコン」はそのロールアップ）。署名付き URL は
// 期限切れするため、同期のたびに site/images/quote-icons/ へ落とす。
// PC カードの画像がそもそもアイコン（カバー無し）の場合だけ使い回す。
// 同じ PC の一言が複数あっても、downloadImageTo が同 id の既存ファイルを
// 使い回すので1回だけ落とす。1件の失敗で全体を止めない。
// items には display.iconLocal を付ける（無ければ null）。
async function downloadQuoteIcons(items, pcIconInfo) {
  await mkdir(QUOTE_ICONS_DIR, { recursive: true });
  let downloaded = 0, reused = 0, none = 0;
  for (const item of items) {
    const d = item.display ?? {};
    const pcIds = Array.isArray(d.pc) ? d.pc : [];
    const pcId = pcIds.find((id) => pcIconInfo.has(id)) ?? pcIds[0] ?? null;
    const plan = quoteIconPlan(pcId ? pcIconInfo.get(pcId) : null);
    d.iconLocal = null;
    if (plan.kind === "reuse") { d.iconLocal = plan.local; reused += 1; continue; }
    if (plan.kind === "none") { none += 1; continue; }
    try {
      const local = await downloadImageTo(plan.url, QUOTE_ICONS_DIR, pcId, "images/quote-icons");
      if (local) { d.iconLocal = local; downloaded += 1; } else { none += 1; }
    } catch (err) {
      console.warn(`  ⚠ 雑一言のアイコン取得に失敗しました（アイコン無しで表示）: ${item.id} ${err.message}`);
      none += 1;
    }
  }
  console.log(`  → 雑一言のアイコンを ${downloaded} 件ダウンロード、${reused} 件はPCカバーを流用、${none} 件はアイコン無し`);
}

// 壁打ちページの本文を、Notion の並びそのままの「流れ」として取り出す。
// 区切り線（divider）で区切られた部分はタブに分けず、区切り線そのものを
// 流れの中に残す（サイト側で <hr> として表示する）。コールアウトも
// タブにせず、コールアウトの箱として流れの中に出す。
// タブになるのは Notion のタブブロック（<tabs>）だけ（実測：128 件中
// 4 件。例：2026-11-29「⚠️ Spoil ▶」「閲覧する」の2タブ。2番目の
// タブの中身はネタバレなど、開くまで隠しておきたい内容のことが多い）。
// タブブロックは API バージョン 2026-03-11 以降でしか型付きで返らず、
// 古いバージョンでは type: "unsupported" になる（listNotionBlocks は
// 新しいバージョンのクライアントを使う）。保険として、子が全部段落で
// 中身を持つ形の unsupported もタブとして扱う。
// 画像はコールアウトの中（単独の画像ブロック。キャプション付きのことも）
// や、コールアウトの中のカラム（左右2カラムの片側に画像）、タブの中に
// 入っていることがある。画像は流れの中の位置のまま取り出す。
// 返すのは流れの配列で、各要素は次のどれか：
//   { type: "text", style, text }        段落・見出し・箇条書き・引用など
//   { type: "callout", icon, text, items } コールアウト（items は中の流れ）
//   { type: "divider" }                  区切り線
//   { type: "image", src, caption }      画像（ダウンロード済みローカルパス）
//   { type: "toggle", text, items }      トグル（中身は開くまで隠す）
//   { type: "tabs", tabs: [{ label, icon, items }] } タブブロック
// icon は絵文字のときだけその絵文字（Notion のネイティブアイコン等は付けない）。
// 深さは 4 までたどる（コールアウト→カラム→段落・画像は深さ 3 にある）。
// ブロック取得は1ページあたり最大 25 回まで。
// 画像1件の失敗で全体を止めない。listChildren / download は
// テストで差し替えられるよう引数にする。
async function fetchTalkFlow(pageId, listChildren = (blockId, cursor) => listNotionBlocks(blockId, cursor), download = downloadImageTo) {
  let calls = 0;
  let imgIndex = 0;
  function blockText(block) {
    const rich = block?.[block.type]?.rich_text ?? [];
    return (rich ?? []).map((t) => t.plain_text ?? "").join("");
  }
  function captionText(block) {
    const cap = block?.image?.caption ?? [];
    return (cap ?? []).map((t) => t.plain_text ?? "").join("");
  }
  function emojiIcon(icon) {
    return icon?.type === "emoji" && icon.emoji ? icon.emoji : null;
  }
  async function listAll(blockId) {
    const children = [];
    let cursor;
    do {
      if (calls >= 25) break;
      calls += 1;
      const res = await listChildren(blockId, cursor);
      children.push(...(res.results ?? []));
      cursor = res.has_more ? res.next_cursor : null;
    } while (cursor);
    return children;
  }
  // タブブロック（type: "tab"）を取り出す。子はタブのラベル段落
  // （rich_text がタブ名、icon がタブのアイコン）で、その子の先が
  // タブの中身。ラベル段落そのものは本文に入れない。
  // タブの形でなければ null を返し、呼び出し側は中身をそのまま流す。
  async function collectTabs(block, depth) {
    if (!block.has_children) return null;
    const children = await listAll(block.id);
    const tabs = children.filter((b) => b.type === "paragraph");
    if (!tabs.length || tabs.length !== children.length) return null;
    if (block.type === "unsupported" && !tabs.some((b) => b.has_children)) return null;
    const out = [];
    for (const tab of tabs) {
      let items = [];
      if (tab.has_children) {
        try { items = await collect(tab.id, depth + 1); } catch { /* 子の取得失敗は無視 */ }
      }
      out.push({ label: blockText(tab).trim(), icon: emojiIcon(tab.paragraph?.icon ?? tab.icon), items });
    }
    return { type: "tabs", tabs: out };
  }
  async function collect(blockId, depth) {
    if (depth > 4) return [];
    const items = [];
    for (const block of await listAll(blockId)) {
      if (block.type === "divider") { items.push({ type: "divider" }); continue; }
      if (block.type === "image") {
        const url = imageBlockUrl(block);
        if (url) {
          try {
            const local = await download(url, TALK_DIR, `${pageId}-${imgIndex}`, "images/talk");
            if (local) {
              items.push({ type: "image", src: local, caption: captionText(block).trim() });
              imgIndex += 1;
              continue;
            }
          } catch { /* 画像1件の失敗で全体を止めない */ }
        }
        const caption = captionText(block).trim();
        if (caption) items.push({ type: "text", style: "paragraph", text: caption });
        continue;
      }
      if (block.type === "tab" || block.type === "unsupported") {
        const tabs = await collectTabs(block, depth);
        if (tabs) { items.push(tabs); continue; }
        // タブの形でない unsupported は、中身をそのまま流れに流す。
        if (block.has_children && depth < 4) {
          try { items.push(...await collect(block.id, depth + 1)); } catch { /* 子の取得失敗は無視 */ }
        }
        continue;
      }
      if (block.type === "callout") {
        let inner = [];
        if (block.has_children && depth < 4) {
          try { inner = await collect(block.id, depth + 1); } catch { /* 子の取得失敗は無視 */ }
        }
        const text = blockText(block).trim();
        if (text || inner.length) {
          items.push({ type: "callout", icon: emojiIcon(block.callout?.icon), text, items: inner });
        }
        continue;
      }
      // トグル（toggle / トグル付き見出し）は、中身を流れに平たく
      // 出さず、トグルの中に入れたまま取り出す。タブの中にある
      // トグルも同じで、区切り線やトグルでタブの外へ漏らさない
      // （例：2026-11-05「閲覧する」タブ内の区切り線＋
      // 「ネタバレ｜例のシナリオ」トグル）。
      if (block.type === "toggle" || block[block.type]?.is_toggleable) {
        let inner = [];
        if (block.has_children && depth < 4) {
          try { inner = await collect(block.id, depth + 1); } catch { /* 子の取得失敗は無視 */ }
        }
        const text = blockText(block).trim();
        if (text || inner.length) {
          items.push({ type: "toggle", style: block.type, text, items: inner });
        }
        continue;
      }
      // カラムは左右の並びを縦の流れにほぐす（中身の順番はそのまま）。
      if (block.type === "column_list" || block.type === "column") {
        if (block.has_children && depth < 4) {
          try { items.push(...await collect(block.id, depth + 1)); } catch { /* 子の取得失敗は無視 */ }
        }
        continue;
      }
      const text = blockText(block).trim();
      if (text) items.push({ type: "text", style: block.type, text });
      if (block.has_children && depth < 4) {
        try { items.push(...await collect(block.id, depth + 1)); } catch { /* 子の取得失敗は無視 */ }
      }
    }
    return items;
  }
  return collect(pageId, 0);
}

// 流れからプレーンテキストを取り出す（display.text の後方互換用）。
// タブの中身も含める（従来の display.text と同じく全部つなげる）。
function talkFlowText(items) {
  const parts = [];
  for (const item of items ?? []) {
    if (item.type === "text" && item.text) parts.push(item.text);
    else if (item.type === "callout" || item.type === "toggle") {
      if (item.text) parts.push(item.text);
      const inner = talkFlowText(item.items);
      if (inner) parts.push(inner);
    } else if (item.type === "image" && item.caption) parts.push(item.caption);
    else if (item.type === "tabs") {
      for (const tab of item.tabs ?? []) {
        const inner = talkFlowText(tab.items);
        if (inner) parts.push(inner);
      }
    }
  }
  return parts.join("\n\n");
}

// 流れの中にタブブロック / 画像があるか（同期ログ用）。
function talkFlowHas(items, type) {
  for (const item of items ?? []) {
    if (item.type === type) return true;
    if ((item.type === "callout" || item.type === "toggle") && talkFlowHas(item.items, type)) return true;
    if (item.type === "tabs" && (item.tabs ?? []).some((t) => talkFlowHas(t.items, type))) return true;
  }
  return false;
}

// 画像ブロック1件から URL を抜く。file 型は署名付き URL、external 型はそのまま。
function imageBlockUrl(block) {
  const img = block?.image;
  if (!img) return null;
  if (img.type === "file") return img.file?.url ?? null;
  if (img.type === "external") return img.external?.url ?? null;
  return null;
}

// ページの本文にある画像ブロックの数を数える（ILLUST カードの "#N" 用）。
// ページカバーは数えない：カバーはカードのサムネイルで、本文の最初の画像と
// 同じ画像にしていることが多いため、カバーも数えると1枚だけの投稿が
// "#2" になってしまう。本文の枚数が、そのページを開いたときに
// 見られる画像の枚数そのものになる。
// 画像はトグル・カラム・コールアウトの中にもあるため、findFirstImageUrl と
// 同じく深さ 3 までたどる。ブロック取得は1ページあたり最大 25 回まで。
// listChildren はテストで差し替えられるよう引数にする。
async function countBodyImages(pageId, listChildren = (blockId, cursor) => listNotionBlocks(blockId, cursor)) {
  let calls = 0;
  let count = 0;
  async function walk(blockId, depth) {
    if (calls >= 25 || depth > 3) return;
    let cursor;
    do {
      if (calls >= 25) return;
      calls += 1;
      const res = await listChildren(blockId, cursor);
      for (const block of res.results ?? []) {
        if (block.type === "image") count += 1;
        if (block.has_children && depth < 3) await walk(block.id, depth + 1);
      }
      cursor = res.has_more ? res.next_cursor : null;
    } while (cursor);
  }
  await walk(pageId, 0);
  return count;
}

// ページの本文を深さ優先でたどり、最初に見つかった画像ブロックの URL を返す。
// 画像はカラム（column）の中など、入れ子のブロックにあることが多い
// （例: Elish Cradle は左右2カラムの左側に画像がある）ため、
// has_children のブロックは子もたどる。深さは 3 まで、
// ブロック取得は1ページあたり最大 25 回まで。
// listChildren はテストで差し替えられるよう引数にする。
async function findFirstImageUrl(pageId, listChildren = (blockId, cursor) => listNotionBlocks(blockId, cursor)) {
  let calls = 0;
  async function walk(blockId, depth) {
    if (calls >= 25 || depth > 3) return null;
    calls += 1;
    const res = await listChildren(blockId);
    for (const block of res.results ?? []) {
      if (block.type === "image") {
        const url = imageBlockUrl(block);
        if (url) return url;
      }
      if (block.has_children) {
        const found = await walk(block.id, depth + 1);
        if (found) return found;
      }
    }
    // ページネーション：次の100件も見る（最初の画像が後ろにある場合）。
    // ただし呼び出し回数の上限に達したら打ち切る。
    let cursor = res.has_more ? res.next_cursor : null;
    while (cursor && calls < 25) {
      calls += 1;
      const page = await listChildren(blockId, cursor);
      for (const block of page.results ?? []) {
        if (block.type === "image") {
          const url = imageBlockUrl(block);
          if (url) return url;
        }
        if (block.has_children) {
          const found = await walk(block.id, depth + 1);
          if (found) return found;
        }
      }
      cursor = page.has_more ? page.next_cursor : null;
    }
    return null;
  }
  return walk(pageId, 0);
}

// ON THIS DAY に出る記録（今日が記念日の終幕の卓）の画像をダウンロードする。
// 優先順位: 本文の最初の画像 → ページカバー → 無し（プレースホルダ表示）。
// 選び方は app.js の anniversaryItems() と同じルール（終了日、なければ
// 開始日の月日が今日と一致し、状態が「終幕」で、同年は含めない）。
// 1ページの失敗で全体を止めない。件数は通常 0〜5 件程度。
async function downloadAnniversaryImages(items, recordCovers, today = jstTodayPartsSync()) {
  const targets = [...items].filter((item) => {
    if (item.locked) return false;
    const d = item.display ?? {};
    if (String(d.status ?? "") !== "終幕") return false;
    const raw = String(d.endDate || d.date || "");
    const md = monthDaySync(raw);
    if (!md || md.m !== today.m || md.d !== today.d) return false;
    return today.y - md.y >= 1;
  });
  await mkdir(ON_THIS_DAY_DIR, { recursive: true });
  let downloaded = 0;
  for (const item of targets) {
    item.display = item.display ?? {};
    item.display.firstImageLocal = null;
    item.display.firstImageSource = null;
    try {
      const bodyUrl = await findFirstImageUrl(item.id);
      const url = bodyUrl ?? recordCovers.get(item.id) ?? null;
      item.display.firstImageSource = bodyUrl ? "body" : recordCovers.get(item.id) ? "cover" : null;
      if (!url) continue;
      const local = await downloadImageTo(url, ON_THIS_DAY_DIR, item.id, "images/on-this-day");
      if (local) {
        item.display.firstImageLocal = local;
        downloaded += 1;
      }
    } catch (err) {
      console.warn(`  ⚠ ON THIS DAY の画像取得に失敗しました（プレースホルダ表示）: ${item.id} ${err.message}`);
    }
  }
  console.log(`  → ON THIS DAY の画像を ${downloaded} / ${targets.length} 件ダウンロードしました`);
}

// SESSION 画像の台帳を data/session-images.json から読む。
// 初回（ファイルが無い）・壊れている場合は空から始める。
async function loadSessionImageManifest() {
  try {
    const parsed = JSON.parse(await readFile(SESSION_IMAGE_MANIFEST, "utf-8"));
    if (parsed && typeof parsed === "object") {
      return { version: 1, images: parsed.images ?? {}, none: parsed.none ?? {} };
    }
  } catch {
    // 初回・壊れている場合は空から始める。
  }
  return { version: 1, images: {}, none: {} };
}

// URL のハッシュ（先頭16文字）。台帳に URL そのものを残さず、
// 画像が差し替わったかどうかの判定だけに使う。
function hashUrl(url) {
  return createHash("sha256").update(String(url)).digest("hex").slice(0, 16);
}

// dir の中にある <pageId>.<ext> 形式のファイルを id → ファイル名で返す。
// 1511件分の存在確認を1件ずつ readdir しないよう、1回だけ読む。
async function scanImageDir(dir) {
  const map = new Map();
  try {
    for (const f of await readdir(dir)) {
      const m = f.match(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[^.]+$/i);
      if (m) map.set(m[1], f);
    }
  } catch {
    // ディレクトリが無い場合は空。
  }
  return map;
}

// dir の中の <id>.* ファイルをすべて消す（画像の差し替え時用）。
async function removeImageFiles(dir, id) {
  try {
    for (const f of await readdir(dir)) {
      if (f.startsWith(`${id}.`)) {
        try { await unlink(join(dir, f)); } catch { /* 既に無い等 */ }
      }
    }
  } catch { /* ディレクトリが無い場合は何もしない */ }
}

// SESSION の記録ページの、本文の最初の画像をダウンロードする。
// 優先順位: 本文の最初の画像 → ページカバー → 無し（プレースホルダ表示）。
//
// 少しずつためる方式（2026-12-12 決定。全部の画像を入れるため）：
// - 日付の新しい順に見ていき、画像ファイルが既にディスクにある
//   （＝過去の同期でコミット済み）ものは取り直さず使い回す。
//   取り直すのは、まだ画像が無い記録だけ。1回の同期で新しく
//   ダウンロードするのは最大 SESSION_IMAGE_NEW_PER_SYNC 件。
//   1511件全部に行き渡るまで、毎時の同期で少しずつ進む。
// - 画像があるかどうか・どの画像かは data/session-images.json（台帳）に
//   記録する。台帳は data/ にあるので git にコミットされ、次の同期でも残る。
//   画像ファイルそのものは、sync.yml で site/images/sessions を
//   git add してもらうことでコミットされる（ユーザーの手動編集が必要）。
//   もしその編集が無いと、画像はその回のデプロイには出るがリポジトリに
//   残らず、次の同期では台帳に「ある」と書いてあるのにファイルが無い状態に
//   なる。その場合は取り直し扱いになり、上限100件を新しい順の取り直しで
//   使い切ってしまい、古い記録にいつまでも届かない。編集は必須。
// - ページが編集された（lastEdited が台帳の記録より新しい）場合は、
//   本文の最初の画像を取り直して URL のハッシュを比べる。同じなら
//   ファイルはそのまま、違えば差し替える。画像が無くなった場合は
//   ファイルを消して「画像なし」にする。
// - 画像が無いと確認したページは 30 日間調べ直さない（毎回ブロック取得
//   すると同期が重くなるため）。30 日経てば調べ直す。
// - ON THIS DAY 用に既に本文の最初の画像を落としてある場合は使い回す。
// - 1ページの失敗で全体を止めない。ブロック取得が連続すると
//   Notion のレート制限に当たりやすいため、実際にブロックを
//   取りに行ったページの後だけ少し間を置く。
async function downloadSessionImages(items, recordCovers) {
  const nowIso = new Date().toISOString();
  const manifest = await loadSessionImageManifest();
  const onDisk = await scanImageDir(SESSIONS_DIR);
  await mkdir(SESSIONS_DIR, { recursive: true });

  const sorted = [...items]
    .filter((item) => !item.locked)
    .sort((a, b) => {
      const ka = sessionDateKey(a.display);
      const kb = sessionDateKey(b.display);
      if (ka !== kb) return kb.localeCompare(ka);
      return String(b.lastEdited || "").localeCompare(String(a.lastEdited || ""));
    });

  let downloaded = 0;
  let kept = 0;
  let reused = 0;
  let recheckedSame = 0;
  let noImage = 0;
  let noneSkipped = 0;
  let failed = 0;
  let pending = 0;

  for (const item of sorted) {
    item.display = item.display ?? {};
    // ON THIS DAY 用に既に本文の最初の画像を落としてある場合は使い回す。
    if (item.display.firstImageLocal) {
      reused += 1;
      continue;
    }
    const entry = manifest.images[item.id] ?? null;
    const diskFile = onDisk.get(item.id) ?? null;
    const pageEdited = String(item.lastEdited || "");
    // 台帳にあり、ファイルもディスクにあり、ページが編集されていない
    // → 取り直さず使い回す（ブロック取得すらしない）。
    if (entry && diskFile && pageEdited <= String(entry.lastEdited || "")) {
      item.display.firstImageLocal = `images/sessions/${diskFile}`;
      item.display.firstImageSource = entry.source ?? null;
      kept += 1;
      continue;
    }
    // 台帳に「画像なし」とあるものは、30 日経つまでは調べ直さない。
    // ただしファイルがディスクにある場合（台帳と食い違っている場合）は
    // 下の取り直し経路に回す。
    const noneEntry = manifest.none[item.id] ?? null;
    if (!entry && !diskFile && noneEntry) {
      const checkedAt = Date.parse(noneEntry.checkedAt ?? "") || 0;
      if (Date.now() - checkedAt < SESSION_IMAGE_NONE_RECHECK_DAYS * 24 * 60 * 60 * 1000) {
        item.display.firstImageLocal = null;
        item.display.firstImageSource = null;
        noneSkipped += 1;
        continue;
      }
    }
    // ここから先はブロックを取りに行く（新規・差し替え・調べ直し）。
    // 上限に達していたら、この同期では見送り（次の同期でまた新しい順から）。
    // ただし古いファイルがディスクにある場合は、それを表示用に残す
    // （上限のせいでプレースホルダになるのを防ぐ）。
    if (downloaded >= SESSION_IMAGE_NEW_PER_SYNC) {
      if (entry && diskFile) {
        item.display.firstImageLocal = `images/sessions/${diskFile}`;
        item.display.firstImageSource = entry.source ?? null;
        kept += 1;
      } else {
        item.display.firstImageLocal = null;
        item.display.firstImageSource = null;
        pending += 1;
      }
      continue;
    }
    try {
      const bodyUrl = await findFirstImageUrl(item.id);
      const url = bodyUrl ?? recordCovers.get(item.id) ?? null;
      const source = bodyUrl ? "body" : recordCovers.get(item.id) ? "cover" : null;
      if (!url) {
        // 画像が無い（ページから画像が消えた場合も含む）。
        if (diskFile) {
          await removeImageFiles(SESSIONS_DIR, item.id);
          onDisk.delete(item.id);
        }
        delete manifest.images[item.id];
        manifest.none[item.id] = { checkedAt: nowIso };
        item.display.firstImageLocal = null;
        item.display.firstImageSource = null;
        noImage += 1;
        continue;
      }
      const urlHash = hashUrl(url);
      // 台帳が無いのにファイルだけディスクにある場合（台帳を失った場合の
      // 回復経路）：ファイルはそのまま使い、今の URL のハッシュを台帳に
      // 控える。次にページが編集されたときの調べ直しで比べられる。
      if (diskFile && !entry) {
        item.display.firstImageLocal = `images/sessions/${diskFile}`;
        item.display.firstImageSource = source;
        manifest.images[item.id] = {
          local: item.display.firstImageLocal, source, sourceHash: urlHash,
          lastEdited: pageEdited, updatedAt: nowIso,
        };
        delete manifest.none[item.id];
        kept += 1;
        continue;
      }
      // ページは編集されていたが、最初の画像は同じ → ファイルはそのまま。
      if (entry && diskFile && entry.sourceHash && urlHash === entry.sourceHash) {
        item.display.firstImageLocal = `images/sessions/${diskFile}`;
        item.display.firstImageSource = entry.source ?? source;
        manifest.images[item.id] = { ...entry, lastEdited: pageEdited, updatedAt: nowIso };
        delete manifest.none[item.id];
        recheckedSame += 1;
        continue;
      }
      // 新規または画像が差し替わった → 古いファイルを消して取り直す。
      // downloadImageTo は既存ファイルがあると取り直さないため、
      // 差し替えの場合は先に消しておく。
      if (diskFile) {
        await removeImageFiles(SESSIONS_DIR, item.id);
        onDisk.delete(item.id);
      }
      const local = await downloadImageTo(url, SESSIONS_DIR, item.id, "images/sessions");
      if (local) {
        item.display.firstImageLocal = local;
        item.display.firstImageSource = source;
        onDisk.set(item.id, local.split("/").pop());
        manifest.images[item.id] = {
          local, source, sourceHash: urlHash, lastEdited: pageEdited, updatedAt: nowIso,
        };
        delete manifest.none[item.id];
        downloaded += 1;
      } else {
        item.display.firstImageLocal = null;
        item.display.firstImageSource = null;
        failed += 1;
      }
    } catch (err) {
      // ネットワーク/API の失敗：古いファイルと台帳があれば残す。
      // （画像が無いと決めつけて台帳を書き換えないこと。）
      if (entry && diskFile) {
        item.display.firstImageLocal = `images/sessions/${diskFile}`;
        item.display.firstImageSource = entry.source ?? null;
        kept += 1;
      } else {
        item.display.firstImageLocal = null;
        item.display.firstImageSource = null;
        failed += 1;
      }
      console.warn(`  ⚠ SESSION の画像取得に失敗しました（プレースホルダ表示）: ${item.id} ${err.message}`);
    }
    await sleep(350);
  }

  await writeFile(SESSION_IMAGE_MANIFEST, JSON.stringify(manifest, null, 2), "utf-8");
  console.log(
    `  → SESSION の画像：新規 ${downloaded} 件、ディスクから使い回し ${kept} 件、ON THIS DAY から使い回し ${reused} 件、編集あり・画像は同じ ${recheckedSame} 件、画像なし ${noImage} 件、画像なしでスキップ ${noneSkipped} 件、失敗 ${failed} 件、今回見送り ${pending} 件（全 ${sorted.length} 件）`
  );
}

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
    // UPDATE の並び順・日付表示用。Notion プロパティ「最終更新日時」
    // （内容を更新した日として記録される日付）。page.last_edited_time
    // とは別物で、値が大きくずれることがある（実測：泡 飛高は
    // last_edited_time 2026-11-29 に対してプロパティは 2026-11-16、
    // 天才は 2026-11-29 に対して 2026-10-10）。空の PC も多い
    // （343件中313件が空）ため、空の場合は並び順では後ろに回す。
    lastUpdated: "最終更新日時",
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
    // SESSION のカードに表示する GM / PL / PC の名前。
    // ɢᴍ / ᴘʟ はテキスト、ᴘᴄ は名前の配列（ロールアップ）。
    // PCテキスト用は ᴘᴄ が空のときのフォールバック。
    // 自PCLIST / GMLIST / PLLIST（リレーションの ID 配列）は
    // properties に残っているので、サイト側で名前解決もできる。
    gm: "ɢᴍ",
    pl: "ᴘʟ",
    pcNames: "ᴘᴄ",
    pcText: "PCテキスト用",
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
    played: "遊んだ回数",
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
  // 壁打ち（TALK）。名前（title）は常に空欄なので表示には使わない。
  // genre が種別（Talk / Daily / Spoil / NSFW）、date が投稿日。
  // 本文はページのブロックから取り、display.text に入れる（main で後付け）。
  talk: {
    title: "名前",
    genre: "ɢᴇɴʀᴇ",
    date: "日付",
    text: "",
  },
};

// セレクト／マルチセレクトのプロパティから、各選択肢の Notion の色名を
// 名前の並びと同じ順序で抜く。select は色名1つ、multi_select は色名の配列。
// REST API はページのプロパティに option の color（色名）を返す。
// プロパティが無い・色が無い場合は null（サイト側は既定の色にする）。
function optionColorNames(prop) {
  if (!prop) return null;
  if (prop.type === "select") return prop.select?.color ?? null;
  if (prop.type === "multi_select") return (prop.multi_select ?? []).map((o) => o?.color ?? null);
  return null;
}

// PC の Color プロパティ（数式が返す TEX 文字列）から色を抜き出す。
// 形は `\color{#FFF}\colorbox{#F5C511}{\textbf{F5C511}}` で、
// 色は \textbf{...} の中身（6桁の16進数）。ユーザーの言葉通り、
// \textbf{...} を優先する（\colorbox と違ったらこちらを使う）。
// "--"（色未設定）や欠け・不正な値は null にして、サイト側では
// 既定のアクセント色の光にする。返す値は "#F5C511" の形。
function parsePcColor(v) {
  if (!v) return null;
  const m = String(v).match(/\\textbf\{([^}]*)\}/);
  const raw = (m ? m[1] : String(v)).trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(raw) ? `#${raw.toUpperCase()}` : null;
}

// 雑一言のアイコン表示の方針を決める（純粋関数）。
// info: { iconUrl, coverLocal, coverSource }（対象 PC のもの）。
// 返す: { kind: "download", url }（PC の アイコン ファイルを別途落とす）
//      | { kind: "reuse", local }（PC カードの画像がそもそもアイコンなら使い回す）
//      | { kind: "none" }（アイコンが無いので何も出さない）。
// 雑一言の「アイコン」は PC の アイコン ファイルのロールアップだが、
// plainText 化すると "" になるため、PC 側のファイル URL から取る。
// 全 PC にページカバーがある現状では coverLocal は常にカバーなので、
// ふつうは download になる。カバーが無くアイコンがカード画像の PC だけ reuse。
function quoteIconPlan(info) {
  if (!info) return { kind: "none" };
  if (info.coverSource === "icon" && info.coverLocal) return { kind: "reuse", local: info.coverLocal };
  if (info.iconUrl) return { kind: "download", url: info.iconUrl };
  return { kind: "none" };
}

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
  // PC の Color：TEX 文字列から16進数の色だけ抜いて display.color に入れる。
  // "--" など色が無い場合は null。raw の TEX 文字列は properties に残る。
  if (dbKey === "pc") out.color = parsePcColor(props["Color"] ?? "");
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
    // 記録は「日付」（終了日、なければ開始日）の新しい順。
    // 並び変えるよ！ は同じ日付を "YYYY/MM/DD" にしたものなので
    // 結果は同じだが、ここでは sessionDateKey で明示的に並べる。
    // 日付が無い記録は後ろに回す。同日は lastEdited の降順、さらにタイトル順。
    // app.js の compareSessions と同じルールにすること。
    records: (a, b) => {
      const ka = sessionDateKey(a.display);
      const kb = sessionDateKey(b.display);
      if (ka !== kb) return kb.localeCompare(ka);
      const ea = String(b.lastEdited || "").localeCompare(String(a.lastEdited || ""));
      if (ea !== 0) return ea;
      return String(a.display?.title || "").localeCompare(String(b.display?.title || ""), "ja");
    },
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
    // 壁打ちは日付の新しい順。日付が無いものは後ろに回す。
    // 同日は lastEdited の降順、さらにタイトル順。
    talk: (a, b) => String(b.display?.date || "").localeCompare(String(a.display?.date || "")) || String(b.lastEdited || "").localeCompare(String(a.lastEdited || "")),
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

// 感想・絵・動画 DB の `ᴛʏᴘᴇ` に「⚠️ネガ寄り」を含むもの。
// ネタバレ / NSFW の鍵付き扱いとは別に、完全に非表示にする
// （タイトルも公開 JSON に出さない）。実測 3 件（291 件中）。
function isNegativeMemo(properties) {
  const types = plainText(properties?.[TYPE_PROP]);
  const list = Array.isArray(types) ? types : [types];
  return list.some((t) => t === "⚠️ネガ寄り");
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
    const res = await withNotionRetry(
      () => notion.databases.query({
        database_id: databaseId,
        start_cursor: cursor,
        page_size: 100,
      }),
      "databases.query",
    );
    rows.push(...res.results);
    cursor = res.has_more ? res.next_cursor : undefined;
    // ページネーションも連続すると制限に当たりやすいので、次があるときだけ間を置く。
    if (cursor) await sleep(350);
  } while (cursor);
  return rows;
}

async function main() {
  await mkdir(DATA_DIR, { recursive: true });

  const summary = { generatedAt: new Date().toISOString(), databases: {} };

  // PC の id → キャラ名。雑一言の PC リレーションを名前で表示するために使う。
  // PC は DATABASES の先頭なので、雑一言を処理する時点では埋まっている。
  const pcById = new Map();
  // PC の id → カバー画像の候補 URL（{ cover, icon }）。UPDATE の直近10件の
  // カバー画像をダウンロードするために、取得時に控えておく。
  const pcCoverCandidates = new Map();
  // PC の id → 雑一言のアイコン表示に使う情報（{ iconUrl, coverLocal, coverSource }）。
  // PC の処理が終わった時点で埋まる（misc-quotes は PC より後なので使える）。
  const pcIconInfo = new Map();
  // 記録の id → ページカバーの URL。ON THIS DAY のフォールバック用
  // （本文に画像が無い場合に使う）。
  const recordCoverCandidates = new Map();
  // 感想の id → ページカバーの URL。ILLUST / MOVIE のカード用。
  const memoCoverCandidates = new Map();
  let miscFilteredOut = 0;

  for (const db of DATABASES) {
    console.log(`取得中: ${db.name} (${db.key}) …`);
    // 壁打ちだけは、post-record-sync と共有されていない可能性がある。
    // 共有されていないと databases.query が object_not_found になるが、
    // それで同期全体を止めてはいけない。空の talk.json を出して
    // summary に shared: false を記録し、サイト側で共有のお願いを出す。
    let rows;
    let talkShared = true;
    try {
      rows = await queryAll(db.databaseId);
    } catch (err) {
      if (db.key === "talk") {
        console.warn(`  ⚠ 壁打ちDBが post-record-sync と共有されていない可能性があります（${err.message}）。TALK は空で同期を続けます。Notion で壁打ちDBを ••• → 接続を追加 → post-record-sync で共有してください。`);
        talkShared = false;
        rows = [];
      } else {
        throw err;
      }
    }

    let hiddenWithoutPassword = 0;
    let hiddenNegative = 0;
    const items = rows
      .map((page) => {
        const props = page.properties ?? {};
        // PC のカバー画像候補を控える。カバー → アイコンの順で使う。
        // page.cover は REST API のページオブジェクトに含まれる。
        if (db.key === "pc") {
          pcCoverCandidates.set(page.id, {
            cover: coverUrlOf(page),
            icon: firstFileUrl(props["アイコン"]),
          });
        }
        // 記録のページカバーも控える（ON THIS DAY のフォールバック用）。
        if (db.key === "records") {
          recordCoverCandidates.set(page.id, coverUrlOf(page));
        }
        // 感想のページカバーも控える（ILLUST / MOVIE のカード用）。
        if (db.key === "memos") {
          memoCoverCandidates.set(page.id, coverUrlOf(page));
        }
        // 「⚠️ネガ寄り」を含む感想は、鍵付きかどうかに関わらず
        // 完全に非表示にする。タイトルも出さない。件数は同期ログに出す。
        // 鍵付き判定より先に見る（ネタバレ＋ネガ寄りの両方を持つものも
        // こちらで数える）。
        if (db.key === "memos" && isNegativeMemo(props)) {
          hiddenNegative += 1;
          return null;
        }
        // 鍵付き対象はネタバレ / NSFW のページだけ。
        // 感想・絵・動画は `ネタバレ有無` / `ᴛʏᴘᴇ` で判定する。
        // 壁打ちは `ɢᴇɴʀᴇ` が Spoil / NSFW のものが対象。
        // 壁打ち DB には `パスワード` 欄が無いため、今はパスワードが
        // 空として伏せられる。後で Notion に `パスワード` 欄を作れば
        // 鍵付きで出せるようになる。
        const locked = db.key === "talk"
          ? ["Spoil", "NSFW"].includes(plainText(props["ɢᴇɴʀᴇ"]))
          : isSpoilerOrNsfw(props);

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
            // 鍵付きの感想も UPDATE の種別ラベル（ILLUST / MOVIE / MEMO）を
            // 出せるよう、絵・動画のチェックだけは残す。本文は含めない。
            ...(db.key === "memos"
              ? { display: {
                isImage: Boolean(props["絵～？"]?.checkbox),
                isVideo: Boolean(props["動画～？"]?.checkbox),
              } }
              : {}),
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
            // Notion のラベル色：ɢᴇɴʀᴇ / ᴛʏᴘᴇ の各選択肢の色名を display に残す。
            // 同期のたびに Notion から読むので、Notion 側で色を変えれば
            // 次の同期でサイトにも反映される。色そのもの（16進数）は
            // サイト側（app.js / styles.css）の対応表で決める。
            // 古い JSON には無いので、サイト側は色が無ければ既定の見た目にする。
            if (db.key === "talk") {
              d.genreColor = props["ɢᴇɴʀᴇ"]?.select?.color ?? null;
            }
            if (db.key === "memos") {
              d.genreColors = optionColorNames(props["ɢᴇɴʀᴇ"]);
              d.typeColors = optionColorNames(props["ᴛʏᴘᴇ"]);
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
      // UPDATE に出る直近10件のカバー画像をダウンロードする。
      // 署名付き URL は期限切れするため、毎回の同期で取り直す。
      await downloadPcCovers(items, pcCoverCandidates);
      // BIRTHDAY に出る今月生まれの PC のカバー画像もダウンロードする。
      await downloadBirthdayCovers(items, pcCoverCandidates);
      // PCタブに出る PC 全件のカバー画像もダウンロードする。
      // PCタブは検索・絞り込みで343件のどの PC でも表示されるため、
      // 直近10件・誕生日月だけでは足りない。UPDATE・BIRTHDAY 用に
      // 既に落としてあるものは使い回す。
      await downloadRemainingPcCovers(items, pcCoverCandidates);
      // 雑一言のアイコン用に、各 PC のアイコン URL とカード画像を控える。
      for (const item of items) {
        const cand = pcCoverCandidates.get(item.id) ?? {};
        pcIconInfo.set(item.id, {
          iconUrl: cand.icon ?? null,
          coverLocal: item.display?.coverLocal ?? null,
          coverSource: item.display?.coverSource ?? null,
        });
      }
    }
    // ON THIS DAY に出る今日が記念日の記録の、本文の最初の画像を
    // ダウンロードする。件数は通常 0〜5 件。
    if (db.key === "records") {
      await downloadAnniversaryImages(items, recordCoverCandidates);
      // SESSION の画像もダウンロードする。少しずつためる方式：
      // 既にあるものは使い回し、まだ無いものを1回の同期で最大100件まで
      // 新しく取る。台帳は data/session-images.json。
      // 画像ファイルは sync.yml で site/images/sessions を git add
      // してもらうことでリポジトリに残る（ユーザーの手動編集が必要）。
      await downloadSessionImages(items, recordCoverCandidates);
    }
    if (db.key === "misc-quotes" && miscFilteredOut > 0) {
      console.log(`  → 表示する？ が no のため伏せた ${miscFilteredOut} 件`);
    }
    // 雑一言：各 PC の アイコン ファイルをダウンロードして display.iconLocal に入れる。
    if (db.key === "misc-quotes") {
      await downloadQuoteIcons(items, pcIconInfo);
    }
    // 感想・絵・動画：ILLUST / MOVIE のページのカバー画像をダウンロードする。
    if (db.key === "memos") {
      await downloadMemoCovers(items, memoCoverCandidates);
      // ILLUST のページの本文の画像枚数を数える（カード右上の "#N" 用）。
      await countMemoImages(items);
    }
    // 壁打ち：各ページの本文を Notion の並びそのままの流れとして
    // display.flow に入れる。区切り線はタブにせず流れの中に残し、
    // タブになるのは Notion のタブブロックだけ。
    // 後方互換のため display.text にも全文を結合して残す。
    // 1ページずつブロックを取りに行くので、少し間を置く。
    // 135件で数十秒ほど延びる。1件の失敗で全体を止めない。
    if (db.key === "talk" && talkShared) {
      let done = 0, withImages = 0, withDividers = 0, withTabs = 0;
      const visible = items.filter((i) => !i.locked);
      for (const item of visible) {
        try {
          item.display = item.display ?? {};
          const flow = await fetchTalkFlow(item.id);
          item.display.flow = flow;
          item.display.text = talkFlowText(flow);
          if (talkFlowHas(flow, "image")) withImages += 1;
          if (talkFlowHas(flow, "divider")) withDividers += 1;
          if (talkFlowHas(flow, "tabs")) withTabs += 1;
          done += 1;
        } catch (err) {
          console.warn(`  ⚠ 壁打ちの本文取得に失敗しました: ${item.id} ${err.message}`);
        }
        await new Promise((r) => setTimeout(r, 350));
      }
      console.log(`  → 壁打ちの本文を ${done} / ${visible.length} 件取得しました（区切り線あり ${withDividers} 件、タブ付き ${withTabs} 件、画像付き ${withImages} 件）`);
    }
    if (db.key === "memos" && hiddenNegative > 0) {
      console.log(`  → ⚠️ネガ寄り のため伏せた ${hiddenNegative} 件`);
    }

    await writeFile(join(DATA_DIR, `${db.key}.json`), JSON.stringify(items, null, 2), "utf-8");
    summary.databases[db.key] = {
      name: db.name,
      count: items.length,
      locked: items.filter((i) => i.locked).length,
      hiddenWithoutPassword,
      // 感想だけ、⚠️ネガ寄りで伏せた件数も残す。
      ...(db.key === "memos" ? { hiddenNegative } : {}),
      // 壁打ちだけ、post-record-sync と共有されているかどうかを残す。
      // 共有されていなければサイト側で共有のお願いを出す。
      ...(db.key === "talk" ? { shared: talkShared } : {}),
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
