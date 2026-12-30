import { writeFile, mkdir, readFile, readdir, unlink, stat, rm } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createHash } from "node:crypto";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "..", "data");

// GitHub Actions では、キュー待ちした定期実行のチェックアウト先が
// 実行作成時点の古いコミットに固定される。前の同期がその間に
// data をコミットしていると、生成後に git pull --rebase が競合して
// 同期全体が失敗する（2026-12-17 sync #135）。
// そのため取得を始める前に、作業ツリーがきれいな場合だけ
// 最新の main に追随してから生成する。失敗しても従来通り続行する。
function syncCheckoutToLatestMain() {
  if (process.env.GITHUB_ACTIONS !== "true") return;
  const root = join(__dirname, "..");
  try {
    const status = execFileSync("git", ["status", "--porcelain"], {
      cwd: root, encoding: "utf8",
    });
    if (status.trim()) {
      console.log("作業ツリーに変更があるため、最新 main への追随を省略します。");
      return;
    }
    execFileSync("git", ["fetch", "--no-tags", "origin", "main"], {
      cwd: root, stdio: "inherit",
    });
    execFileSync("git", ["reset", "--hard", "FETCH_HEAD"], {
      cwd: root, stdio: "inherit",
    });
    console.log("最新の main に合わせてから同期します。");
  } catch (err) {
    console.warn("最新 main への追随に失敗しました。従来通り続行します。", err?.message);
  }
}
syncCheckoutToLatestMain();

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
  { key: "misc-quotes", name: "雑一言", databaseId: "2cc97533-5d7b-8007-82ab-e1802d73b640" },
  { key: "talk", name: "壁打ち", databaseId: "3e397533-5d7b-8005-b51c-faefea3e9a2c" },
];

const SPOILER_PROP = "ネタバレ有無";
// ワンクッション／パスワード前に出す警告画像（ファイルプロパティ）。
// 感想・絵・動画／壁打ちで使う。登録があればワンクッション対象にする。
const WARNING_PROP = "警告";
const TYPE_PROP = "ᴛʏᴘᴇ";

const PASSWORD_PROPS = ["PS", "パスワード"];
const HINT_PROPS = ["PShint", "ヒント"];
// ココフォリアログ閲覧（2026-12-26 まる決定）: 記録DB「シナリオログ」
// （ファイル＆メディア）添付を「ログパスワード」で暗号化して詳細JSONへ。
// パスワード未設定時はボタン自体を出さない（うっかり公開防止）。
// 両プロパティとも公開JSONの properties へ絶対に出さない。
const LOG_FILE_PROP = "シナリオログ";
const LOG_PASSWORD_PROP = "ログパスワード";
const SECRET_PROPS = [...PASSWORD_PROPS, ...HINT_PROPS, LOG_FILE_PROP, LOG_PASSWORD_PROP];
// 露骨な絵をポイピク等の外部へ分けるためのURLプロパティ（感想・絵・動画）。
// URLがあるページはカバー・本文画像を同期せず、PShintを外部パスワードの
// ヒントとしてワンクッション後に表示する。
const EXTERNAL_URL_PROP = "外部URL";

const token = process.env.NOTION_TOKEN;
if (!token) {
  console.error("NOTION_TOKEN が設定されていません。GitHub Secrets に Notion 連携トークンを入れてください。");
  console.error("Muse の OAuth とは別のトークンです。詳しくは README.md を参照。");
  process.exit(1);
}

const { Client } = await import("@notionhq/client");
const notion = new Client({ auth: token });
const notionBlocks = new Client({ auth: token, notionVersion: "2026-03-11" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Notion 429/5xx リトライ設定（retry_after 尊重・上限60秒、無ければ指数バックオフ2→4→8→16→32秒、最大5回）
const NOTION_MAX_RETRIES = 5;
const NOTION_RETRY_AFTER_CAP_MS = 60000;
const NOTION_BACKOFF_BASE_MS = 2000;
const NOTION_BACKOFF_CAP_MS = 32000;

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

async function listNotionBlocks(blockId, cursor) {
  return withNotionRetry(
    () => notionBlocks.blocks.children.list({
      block_id: blockId, page_size: 100,
      ...(cursor ? { start_cursor: cursor } : {}),
    }),
    "blocks.children.list",
  );
}

const COVERS_DIR = join(__dirname, "..", "site", "images", "pc-covers");
const ON_THIS_DAY_DIR = join(__dirname, "..", "site", "images", "on-this-day");
const SESSIONS_DIR = join(__dirname, "..", "site", "images", "sessions");
const MEMOS_DIR = join(__dirname, "..", "site", "images", "memos");
const TALK_DIR = join(__dirname, "..", "site", "images", "talk");
const QUOTE_ICONS_DIR = join(__dirname, "..", "site", "images", "quote-icons");
const PC_TOP_DIR = join(__dirname, "..", "site", "images", "sessions", "top");
const PC_ICONS_DIR = join(__dirname, "..", "site", "images", "sessions", "pc-icons");
const PC_FACE_ICONS_DIR = join(__dirname, "..", "site", "images", "sessions", "pc-face-icons");
const PC_ILLUST_DIR = join(__dirname, "..", "site", "images", "sessions", "illustrations");
const PC_STICKER_DIR = join(SESSIONS_DIR, "stickers");
// 同期コミット対象（site/images/sessions 配下）に置く。
const WARNING_DIR = join(SESSIONS_DIR, "warning");
const PEOPLE_COVERS_DIR = join(SESSIONS_DIR, "people");
const PEOPLE_ICONS_DIR = join(SESSIONS_DIR, "people-icons");
const PEOPLE_BANNERS_DIR = join(SESSIONS_DIR, "people-banners");
const TAG_ICONS_DIR = join(SESSIONS_DIR, "tag-icons");
const CALLOUT_ICONS_DIR = join(SESSIONS_DIR, "callout-icons");
const OTHERS_COVERS_DIR = join(SESSIONS_DIR, "others");
const SESSION_IMAGE_MANIFEST = join(DATA_DIR, "session-images.json");
const SESSION_IMAGE_NEW_PER_SYNC = 100;
const SESSION_IMAGE_NONE_RECHECK_DAYS = 30;
const DETAIL_DIR = join(__dirname, "..", "site", "data", "detail");
// 共有サムネイル（OGP）用スタブ。詳細URLは # ハッシュ形式で共有先の
// クローラーが詳細を判別できないため、同期時に詳細ごとの小さなHTMLを
// site/data/s/<db>/<id>/index.html へ生成する。site/data 配下なら
// sync.yml の git add 対象に既に入っているため、ワークフロー変更は不要。
// 共有URLは https://post-log.com/data/s/<db>/<id>/ 。
const SHARE_DIR = join(__dirname, "..", "site", "data", "s");
const SITE_ORIGIN = "https://post-log.com";
const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/images/sessions/top-profile/profile-header.webp`;
const SHARE_DBS = ["pc", "records", "memos", "people", "others-children"];
const DETAIL_IMAGES_DIR = join(SESSIONS_DIR, "detail");
// ルートページ（POST LOG）右カラムのプロフィール欄。MENU / PROFILE /
// TRPG / LIKE / GOOD AT / DISLIKE / NOT GOOD AT のトグルと貼り付け画像は
// どのDBにも属さないため、従来は同期対象外でサイトに出ていなかった。
// MENU のボタン自体は Notion API で中身を取得できないため、まる指定
// （2026-12-19）の3項目は補足所DBの同名ページ本文を同期して
// プロフィールの追加タブとして出す。URLは推測しない。
const ROOT_PAGE_ID = "22597533-5d7b-8050-98a7-e540760e7031";
const TOP_PROFILE_DIR = join(SESSIONS_DIR, "top-profile");
const BODY_MANIFEST = join(DATA_DIR, "page-bodies.json");
// v3: column_list を平坦化せず、カラム構造（width_ratio 含む）を保持する。
// v4: rich text の色指定（annotations.color）とブロック色を保持する。
// v5: Notionへファイルとしてアップロードした動画を取り込む。
// v6: ワンクッション内ページのアップロード動画も取り込む
//     （平文ファイルとして置き、表示は警告画像クリック後だけ）。
// v7: 本文取得のAPI呼び出し上限（旧60回）で大きいページが途中で
//     打ち切られていた不具合の修正。上限を上げ、打ち切られた
//     ページも取り直せるよう全詳細ページを再取得対象にする。
// v8: 本文中のリンク（外部URL／Notionページへのリンク／ページ
//     メンション）を rich セグメントの href として保持する。
//     Notion内部リンクはサイト内詳細ページへ変換し、変換できない
//     内部リンクはリンクだけ落として文字・色は残す。
// v9: 画像ブロックに付けられたリンク（「リンクを追加」）を
//     image アイテムの href として保持する。公式APIの画像ブロック
//     仕様にはリンク欄が明記されていないため、返ってくる可能性の
//     ある欄（image.link / image.href / format.image_hyperlink 等）を
//     すべて拾い、内部リンクは本文リンクと同じ変換を通す。
// v10: 引用ブロックの子ブロックを引用アイテムの items として保持する。
//     従来は子テキストが引用の外に平坦化され、左バー・色の範囲から
//     外れて表示されていた。
// v11: 関係欄アイコンのリンク補完。公式APIの画像ブロックには
//     「リンクを追加」の欄が無く（2026-12-17 ワタヌキの関係欄
//     アイコンで確認。Notion MCPのMarkdownでもリンクは出ない）、
//     そのままでは同期できない。関係欄の形（アイコン画像＋名前の
//     引用）で名前がPC／よその子のタイトルと一意に一致する場合は、
//     その詳細ページへのリンクとして補完する。
// v12: アイコン＋名前の自動リンクを関係欄以外にも広げる。カード形
//     （左カラムにアイコン・右カラム先頭に名前の段落／見出し＋
//     説明の引用等）や、画像の直後に名前の段落／見出し／引用が
//     続く形でも、名前がPC／よその子のタイトルと一意に一致する
//     場合だけ詳細ページへのリンクとして補完する（まる質問
//     2026-12-17、墓下 乙巴・猫宮 与七のカード例）。
// v13: rich text の装飾（太字・斜体・下線・取消・コード）も保持する。
//     プロフィールの色付き見出し等は太字＋色で、装飾を落とすと
//     色付き文字の一部が反映されていないように見えていた。
// v14: コールアウトのアイコン（カスタム絵文字・画像・内蔵アイコン）も
//     取り込んで iconSrc として保持する。従来は絵文字以外を捨て、
//     本文が空のアイコンだけのコールアウトは箱ごと省略されていた。
// v15: 空白ブロックを間としてそのまま残す（まる希望 2026-12-20）。
//     連続する空きも個数どおり残し、段落以外の空ブロック（見出し・
//     リスト・引用・トグル・コールアウト・to_do）や子ブロック付きの
//     空段落も spacer として残す。前後どちらかに中身がある場合だけ
//     （先頭・末尾の空きは従来通り落とす）。
// v16: 同じ親リスト内で中身が完全に同じ画像が重なっていたら
//     最初の1枚だけ残す（まる指摘 2026-12-20）。保存済み本文にも
//     同期のたびに適用するので、取り直しを待たずに直る。
// v17: ブックマーク／リンクプレビューを、Notionのようにタイトル・
//     説明・サムネイル付きカードで出す（まる指摘 2026-12-20）。
//     同期時にリンク先のOGメタデータを取得して保持する。
const FLOW_VERSION = 17;
// 詳細本文1ページ分のブロック取得API呼び出し上限。コールアウト＋
// カラム等の入れ子が多いページは1項目で4回程度使うため、
// 65人分並ぶようなページでは300回近く必要になる。
const DETAIL_MAX_CALLS = 1500;
// アップロード動画の取り込み上限。GitHub Pages全体1GBを圧迫しないよう、
// 1ファイル25MBまで、1回の同期で新規ダウンロードは30件・150MBまで。
// 予算で見送った分は次回同期で取り直す（fetchPageBodies参照）。
const VIDEO_MAX_BYTES = Number(process.env.VIDEO_MAX_BYTES) || 25 * 1024 * 1024;
const VIDEO_SYNC_MAX_FILES = Number(process.env.VIDEO_SYNC_MAX_FILES) || 30;
const VIDEO_SYNC_MAX_BYTES = Number(process.env.VIDEO_SYNC_MAX_BYTES) || 150 * 1024 * 1024;
const VIDEO_ENCRYPTED_MAX_BYTES = 3 * 1024 * 1024;
// 人物・よその子を詳細対象に加えた際、未取得が680件残り、150件/同期では
// 5回かかった。本文が空のページも1回の取得で確定できるよう300件にする。
const BODY_NEW_PER_SYNC = 300;
// imagesongs は PC詳細「曲」の動画埋め込み用に本文（埋め込みURL）だけ使う。
const DETAIL_DBS = ["pc", "records", "memos", "games", "people", "others-children", "imagesongs"];

const COVER_PLACEHOLDER_NAMES = ["画像なし"];

function jstTodayPartsSync(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { y: get("year"), m: get("month"), d: get("day") };
}

// 作成日時（UTC ISO）を JST の日付文字列にする（投稿日表示用）。
function jstDateStringSync(iso) {
  if (!iso) return "";
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return String(iso).slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(t);
  const get = (type) => parts.find((x) => x.type === type).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function monthDaySync(dateStr) {
  if (!dateStr) return null;
  const m = String(dateStr).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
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

function isPlaceholderImageUrl(url) {
  if (!url) return false;
  let name = String(url);
  try { name = decodeURIComponent(new URL(name).pathname); } catch { /* URLでなければそのまま見る */ }
  const base = name.split("/").filter(Boolean).pop() ?? "";
  return COVER_PLACEHOLDER_NAMES.some((x) => base.includes(x))
    || /^00\.(png|jpe?g|webp|gif)$/i.test(base)
    || /no[\s_-]?image/i.test(base);
}

function coverUrlOf(page) {
  const c = page?.cover;
  if (!c) return null;
  const url = c.type === "external" ? (c.external?.url ?? null)
    : c.type === "file" ? (c.file?.url ?? null) : null;
  // カバー自体が「NO IMAGE」等の共通絵なら使わず、呼び出し側で
  // アイコン等へ代替させる。
  return isPlaceholderImageUrl(url) ? null : url;
}

// Notionページアイコン。絵文字／画像（file・external・custom_emoji）／
// 内蔵アイコン（名前＋色）の3種。人物詳細では登録があればこれを出し、
// 無ければ頭文字にする。
function pageIconOf(page) {
  const icon = page?.icon;
  if (!icon || typeof icon !== "object") return null;
  if (icon.type === "emoji" && icon.emoji) return { emoji: String(icon.emoji) };
  const url = icon.type === "external" ? (icon.external?.url ?? null)
    : icon.type === "file" ? (icon.file?.url ?? null)
    : icon.type === "custom_emoji" ? (icon.custom_emoji?.url ?? null)
    : null;
  if (url) return { url };
  if (icon.type === "icon") {
    return { name: String(icon.icon?.name ?? ""), color: icon.icon?.color ?? null };
  }
  return null;
}

async function downloadPeopleIcons(items, candidates, opts = {}) {
  const dir = opts.dir ?? PEOPLE_ICONS_DIR;
  const download = opts.download ?? ((url, id) =>
    downloadImageTo(url, dir, id, "images/sessions/people-icons",
      { maxDim: 256, quality: 85, keepAlpha: true }));
  await mkdir(dir, { recursive: true });
  let done = 0, emoji = 0, builtin = 0, none = 0, failed = 0, defaultBuiltin = 0;
  const builtinCache = new Map();
  for (const item of items ?? []) {
    item.display = item.display ?? {};
    delete item.display.pageIconLocal;
    delete item.display.pageIconEmoji;
    delete item.display.pageIconName;
    delete item.display.pageIconColor;
    const icon = candidates?.get(item.id) ?? null;
    if (!icon) { none += 1; continue; }
    if (icon.emoji) { item.display.pageIconEmoji = icon.emoji; emoji += 1; continue; }
    if (icon.name) {
      // Notion内蔵アイコンは個別設定されたものだけ実アイコンを出す
      // （2026-12-29 まる希望）。193件共通の既定アイコン
      // （user-circle-filled / lightgray）は今まで通り頭文字表示にするため、
      // 名前・色だけ残して画像化しない。その他はTAGと同じく名前＋色ごとに
      // 1ファイルだけ取得して共有し、失敗時は表示側で頭文字に落とす。
      const bi = notionBuiltinIcon(icon);
      if (!bi) { none += 1; continue; }
      item.display.pageIconName = bi.name;
      item.display.pageIconColor = bi.labelColor;
      if (bi.name === "user-circle-filled" && bi.color === "lightgray") {
        defaultBuiltin += 1;
        continue;
      }
      const key = `${bi.name}_${bi.color}`;
      if (!builtinCache.has(key)) {
        try {
          builtinCache.set(key, await download(`https://www.notion.so/icons/${key}.svg`, key));
        } catch (err) {
          builtinCache.set(key, null);
          console.warn(`  ⚠ 人物ページアイコン取得に失敗しました: ${key} ${err.message}`);
        }
      }
      const local = builtinCache.get(key);
      if (local) { item.display.pageIconLocal = local; builtin += 1; }
      else failed += 1;
      continue;
    }
    if (icon.url) {
      try {
        const local = await download(icon.url, item.id);
        if (local) { item.display.pageIconLocal = local; done += 1; }
        else none += 1;
      } catch (err) {
        none += 1;
        console.warn(`  ⚠ 人物ページアイコン取得に失敗しました: ${item.id} ${err.message}`);
      }
    }
  }
  console.log(`  → 人物ページアイコン：画像 ${done} 件、絵文字 ${emoji} 件、内蔵 ${builtin} 件、既定 ${defaultBuiltin} 件、無し ${none} 件、失敗 ${failed} 件`);
  return { done, emoji, builtin, defaultBuiltin, none, failed };
}

// LINKタブで maru/post（まる本人）だけ例外表示にするための判定
// （まる希望 2026-12-20 21:24）。名前の表記ゆれ（全角スラッシュ・
// 縦棒・空白・大文字）だけ吸収し、他の人は通常カードのまま。
function isMaruPostName(value) {
  const name = String(value ?? "").normalize("NFKC").trim().toLowerCase()
    .replace(/\s+/g, "").replace(/[／|｜]/g, "/");
  return name === "maru/post" || name === "まる/ポスト";
}

// LINKタブのバナー（まる希望 2026-12-20）。一緒に遊んだ人DBの
// 「バナー」プロパティの画像を、外部直リンクせず同期で取り込んで
// サイト内に置く（相手サイトの負荷・リンク切れ回避）。取得に
// 失敗しても display.linkBanner（入力ありの印）は残し、表示側で
// リンクタイトル表示に落とす。バナーを消したら古いローカル表示も消える。
// maru/post だけは登録画像を全部並べるため候補が配列で来る
// （1枚目は従来のファイル名、2枚目以降は -2, -3 …）。
async function downloadPeopleBanners(items, candidates, opts = {}) {
  const dir = opts.dir ?? PEOPLE_BANNERS_DIR;
  const download = opts.download ?? ((url, id) =>
    downloadImageTo(url, dir, id, "images/sessions/people-banners",
      // trackSource が無いと既存ファイルを無条件再利用し、Notion 側で
      // バナーを差し替えても古い画像が残り続ける（2026-12-26 まる報告）。
      // verifyOnBootstrap で初回だけ現在登録と照合して取り直す。
      { maxDim: 1000, quality: 90, keepAlpha: true, trackSource: true, verifyOnBootstrap: true }));
  await mkdir(dir, { recursive: true });
  let done = 0, none = 0, failed = 0;
  for (const item of items ?? []) {
    item.display = item.display ?? {};
    delete item.display.linkBannerLocal;
    delete item.display.linkBannerLocals;
    const candidate = candidates?.get(item.id) ?? null;
    const urls = (Array.isArray(candidate) ? candidate : [candidate]).filter(Boolean);
    if (!urls.length) { delete item.display.linkBanner; none += 1; continue; }
    item.display.linkBanner = true;
    const locals = [];
    for (const [index, url] of urls.entries()) {
      try {
        const local = await download(url, index === 0 ? item.id : `${item.id}-${index + 1}`);
        // 差し替え時は同じファイル名を上書きするため、立ち絵用と同様に
        // URL へ取得元ハッシュを付けてブラウザ／CDN キャッシュを避ける。
        if (local) { locals.push(`${local}?v=${imageSourceHash(url)}`); done += 1; }
        else failed += 1;
      } catch (err) {
        failed += 1;
        console.warn(`  ⚠ LINKバナー取得に失敗しました: ${item.id} ${err.message}`);
      }
    }
    if (locals.length) item.display.linkBannerLocal = locals[0];
    if (locals.length > 1) item.display.linkBannerLocals = locals;
  }
  console.log(`  → LINKバナー：画像 ${done} 件、無し ${none} 件、失敗 ${failed} 件`);
  return { done, none, failed };
}

// LINKプロパティのURL検証。http/https だけ許可し、それ以外
// （javascript: 等）やURLでない文字列は空にする。rich_text に
// 文中URLの形で入っていても最初のURLだけ拾う。
function sanitizeLinkUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const m = raw.match(/https?:\/\/[^\s<>"'）)」]+/i);
  const candidate = m ? m[0] : raw;
  try {
    const url = new URL(candidate);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

// 「バナー」プロパティから画像URLを拾う。files 型が本命だが、
// url／rich_text 型で画像URLが入っていても拾えるようにする。
function bannerFileUrl(prop) {
  const fromFiles = firstFileUrl(prop);
  if (fromFiles) return fromFiles;
  const text = plainText(prop);
  return sanitizeLinkUrl(text) || null;
}

// maru/post の例外表示用：登録されているバナー画像を全部拾う。
// files 型なら全ファイル、url／rich_text 型なら従来通り1件。
function bannerFileUrls(prop) {
  const urls = fileUrls(prop);
  if (urls.length) return urls;
  const one = bannerFileUrl(prop);
  return one ? [one] : [];
}

// Notion内蔵アイコン（名前＋色）を正規化する。APIの name は
// "trophy" のほか "icons/trophy_yellow" や ".svg" 付きの形も
// あり得るので、末尾の色サフィックスを剥がして分ける。
// 色は lightgray が URL 上そのまま使われる（ラベル色としては gray）。
const NOTION_BUILTIN_ICON_COLORS = ["lightgray", "default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
function notionBuiltinIcon(icon) {
  if (!icon?.name) return null;
  let name = String(icon.name).split(/[?#]/)[0].split("/").pop().replace(/\.svg$/i, "");
  let suffixColor = "";
  for (const c of NOTION_BUILTIN_ICON_COLORS) {
    if (name.toLowerCase().endsWith(`_${c}`)) {
      suffixColor = c;
      name = name.slice(0, -(c.length + 1));
      break;
    }
  }
  const rawColor = String(icon.color ?? "").toLowerCase().replace(/[-_]/g, "");
  let color = NOTION_BUILTIN_ICON_COLORS.includes(rawColor) ? rawColor : suffixColor;
  if (!color || color === "default") color = "gray";
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(name)) return null;
  return { name, color, labelColor: color === "lightgray" ? "gray" : color };
}

// TAGページのアイコン（UPDATE表示用、2026-12-19 まる指定）。
// 内蔵アイコンは名前＋色ごとに1ファイルだけ取得して共有し、
// 画像アイコンはページごとに、絵文字はそのまま持つ。
// 取得に失敗しても名前・色は残し、表示側で色付き # に落とす。
async function downloadTagIcons(items, candidates, opts = {}) {
  const dir = opts.dir ?? TAG_ICONS_DIR;
  const download = opts.download ?? ((url, id) =>
    downloadImageTo(url, dir, id, "images/sessions/tag-icons",
      { maxDim: 256, quality: 85, keepAlpha: true }));
  await mkdir(dir, { recursive: true });
  const builtinCache = new Map();
  let done = 0, emoji = 0, builtin = 0, none = 0, failed = 0;
  for (const item of items ?? []) {
    item.display = item.display ?? {};
    delete item.display.pageIconLocal;
    delete item.display.pageIconEmoji;
    delete item.display.pageIconName;
    delete item.display.pageIconColor;
    const icon = candidates?.get(item.id) ?? null;
    if (!icon) { none += 1; continue; }
    if (icon.emoji) { item.display.pageIconEmoji = icon.emoji; emoji += 1; continue; }
    const bi = notionBuiltinIcon(icon);
    if (bi) {
      item.display.pageIconName = bi.name;
      item.display.pageIconColor = bi.labelColor;
      const key = `${bi.name}_${bi.color}`;
      if (!builtinCache.has(key)) {
        try {
          builtinCache.set(key, await download(`https://www.notion.so/icons/${key}.svg`, key));
        } catch (err) {
          builtinCache.set(key, null);
          console.warn(`  ⚠ TAGページアイコン取得に失敗しました: ${key} ${err.message}`);
        }
      }
      const local = builtinCache.get(key);
      if (local) { item.display.pageIconLocal = local; builtin += 1; }
      else failed += 1;
      continue;
    }
    if (icon.url) {
      try {
        const local = await download(icon.url, item.id);
        if (local) { item.display.pageIconLocal = local; done += 1; }
        else none += 1;
      } catch (err) {
        failed += 1;
        console.warn(`  ⚠ TAGページアイコン取得に失敗しました: ${item.id} ${err.message}`);
      }
    } else {
      none += 1;
    }
  }
  console.log(`  → TAGページアイコン：内蔵 ${builtin} 件（${builtinCache.size} 種）、画像 ${done} 件、絵文字 ${emoji} 件、無し ${none} 件、失敗 ${failed} 件`);
  return { done, emoji, builtin, none, failed };
}

function firstFileUrl(prop, extraSkipNames = []) {
  const files = prop?.files ?? [];
  for (const f of files) {
    const name = f?.name ?? "";
    if (COVER_PLACEHOLDER_NAMES.some((s) => name.includes(s))) continue;
    if (extraSkipNames.some((s) => (s instanceof RegExp ? s.test(name) : name.includes(s)))) continue;
    const url = f?.type === "file" ? f?.file?.url : f?.type === "external" ? f?.external?.url : null;
    if (url) return url;
  }
  return null;
}

function topFileUrl(prop) {
  return firstFileUrl(prop, [/^00\.(png|jpe?g|webp|gif)$/i, /no[\s_-]?image/i]);
}

function fileUrls(prop, extraSkipNames = []) {
  const urls = [];
  for (const f of prop?.files ?? []) {
    const name = f?.name ?? "";
    if (COVER_PLACEHOLDER_NAMES.some((x) => name.includes(x))) continue;
    if (extraSkipNames.some((x) => (x instanceof RegExp ? x.test(name) : name.includes(x)))) continue;
    const url = f?.type === "file" ? f?.file?.url : f?.type === "external" ? f?.external?.url : null;
    if (url) urls.push(url);
  }
  return urls;
}

function standingFileUrls(prop) {
  return fileUrls(prop, [/^00\.(png|jpe?g|webp|gif)$/i, /no[\s_-]?image/i]);
}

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

// 画像は sharp で WebP 化する（透過保持）。以前は ImageMagick の convert 前提で、
// 変換が効かない環境では原寸 PNG/JPG がそのまま溜まり、サイトが 2.35GB になって
// GitHub Pages のデプロイ（上限 1GB）がタイムアウトした。sharp は npm 依存なので
// ワークフローを変えずに確実に効く。
let sharpFn = null;
let sharpTried = false;
async function loadSharp() {
  if (sharpTried) return sharpFn;
  sharpTried = true;
  try {
    sharpFn = (await import("sharp")).default;
    console.log("  → sharp で画像を WebP 化します");
  } catch (err) {
    console.warn(`  ⚠ sharp を読み込めないため画像は元のまま保存します: ${err.message}`);
    sharpFn = null;
  }
  return sharpFn;
}

async function resizeImageBuffer(buf, maxDim, quality) {
  const sharp = await loadSharp();
  if (!sharp) return null;
  try {
    return await sharp(buf, { failOn: "none" })
      .rotate() // EXIF の向きを反映
      .resize(maxDim, maxDim, { fit: "inside", withoutEnlargement: true })
      .webp({ quality, alphaQuality: 90, effort: 4 })
      .toBuffer();
  } catch {
    return null;
  }
}

// 既存の非 WebP 画像をその場で WebP 化する。成功したら新しいファイル名、
// 失敗・縮まない場合は null（元ファイルを残す）。
async function convertExistingToWebp(dir, file, maxDim, quality) {
  const src = join(dir, file);
  let buf;
  try { buf = await readFile(src); } catch { return null; }
  if (!buf.length) return null;
  const out = await resizeImageBuffer(buf, maxDim, quality);
  if (!out || out.length >= buf.length) return null;
  const target = file.replace(/\.[^.]+$/, ".webp");
  if (target === file) {
    await writeFile(src, out);
    return file;
  }
  await writeFile(join(dir, target), out);
  try { await unlink(src); } catch { /* 消せなくても参照は新しい方を指す */ }
  return target;
}

// Notion の署名 URL はクエリが毎回変わるが、パス（ファイル ID を含む）は
// 同じファイルなら変わらず、差し替え・並び替えで別ファイルになると変わる。
// trackSource 指定時はこのパスのハッシュを画像フォルダ内の
// .source-manifest.json に記録し、変わったときだけ取り直す。
// （従来は既存ファイルがあると無条件に再利用していたため、Notion 側で
// 立ち絵用などを差し替えても古い画像が残り続けた。『渚』2026-12-16）
const SOURCE_MANIFEST = ".source-manifest.json";
const sourceManifestCache = new Map();
function imageSourceHash(url) {
  let key = String(url);
  try {
    const u = new URL(key);
    key = `${u.origin}${u.pathname}`;
  } catch { key = key.split(/[?#]/)[0]; }
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}
async function loadSourceManifest(dir) {
  if (sourceManifestCache.has(dir)) return sourceManifestCache.get(dir);
  let manifest = {};
  try {
    const parsed = JSON.parse(await readFile(join(dir, SOURCE_MANIFEST), "utf-8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) manifest = parsed;
  } catch { /* 初回・壊れている場合は空から */ }
  sourceManifestCache.set(dir, manifest);
  return manifest;
}
async function saveSourceManifest(dir, manifest) {
  try {
    await writeFile(join(dir, SOURCE_MANIFEST), JSON.stringify(manifest), "utf-8");
  } catch { /* 記録できなくても画像自体は使える。次回また判定する */ }
}

async function downloadImageTo(url, dir, id, relPrefix, opts = {}) {
  if (!url) return null;
  await mkdir(dir, { recursive: true });
  const maxDim = Number(opts?.maxDim) || 0;
  const quality = Number(opts?.quality) || 82;
  const trackSource = Boolean(opts?.trackSource);
  const sourceHash = trackSource ? imageSourceHash(url) : null;
  let existing = null;
  let manifest = null;
  try {
    const files = await readdir(dir);
    existing = files.find((f) => f === `${id}.webp`)
      ?? files.find((f) => f.startsWith(`${id}.`) && f !== SOURCE_MANIFEST)
      ?? null;
  } catch { /* ディレクトリが無い等。後で mkdir 済みなので通常ここには来ない */ }
  if (existing && trackSource) {
    manifest = await loadSourceManifest(dir);
    if (manifest[id] === undefined && opts?.verifyOnBootstrap) {
      // 立ち絵用は初回だけ中身を照合する。記録が無い状態で先に
      // Notion 側を直されても、古い既存画像を現在の登録として
      // 記録してしまわないため（全197枚・約7MBで一度だけ）。
      try {
        return await fetchAndStoreImage(url, dir, id, relPrefix, maxDim, quality, manifest, sourceHash, existing);
      } catch (err) {
        console.warn(`  ⚠ 画像の照合取得に失敗しました（既存画像を使います）: ${id} ${err.message}`);
        return `${relPrefix}/${existing}`;
      }
    }
    if (manifest[id] === undefined) {
      // 初回は既存画像を現在の登録として記録するだけ（全件取り直しを避ける）。
      // 次回以降、Notion 側で差し替え・並び替え・削除で別ファイルが
      // この枠に来たらハッシュが変わり、下の取り直しに進む。
      manifest[id] = sourceHash;
      await saveSourceManifest(dir, manifest);
    } else if (manifest[id] !== sourceHash) {
      // 差し替え検知。取り直しに失敗したら古い画像を残して使う。
      try {
        return await fetchAndStoreImage(url, dir, id, relPrefix, maxDim, quality, manifest, sourceHash);
      } catch (err) {
        console.warn(`  ⚠ 画像の差し替え取得に失敗しました（既存画像を使います）: ${id} ${err.message}`);
        return `${relPrefix}/${existing}`;
      }
    }
  }
  if (existing) {
    // 既存分も再利用のついでに WebP 化して、参照は生成し直される側で追従する。
    if (maxDim > 0 && !/\.webp$/i.test(existing) && !/\.(gif|svg)$/i.test(existing)) {
      const converted = await convertExistingToWebp(dir, existing, maxDim, quality);
      if (converted) return `${relPrefix}/${converted}`;
    }
    return `${relPrefix}/${existing}`;
  }
  if (trackSource && !manifest) manifest = await loadSourceManifest(dir);
  return fetchAndStoreImage(url, dir, id, relPrefix, maxDim, quality, manifest, sourceHash);
}

async function fetchAndStoreImage(url, dir, id, relPrefix, maxDim, quality, manifest, sourceHash, existing = null) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    headers: { "User-Agent": "post-record-sync/1.0" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error("empty body");
  let ext = extFromUrl(url, res.headers.get("content-type") ?? "");
  const isSvg = ext === "svg" || /\.svg(\?|#|$)/i.test(String(url));
  if (maxDim > 0 && ext !== "gif" && !isSvg) {
    try {
      const resized = await resizeImageBuffer(buf, maxDim, quality);
      if (resized && resized.length < buf.length) {
        buf = resized;
        ext = "webp";
      }
    } catch { /* 縮小の失敗では止めない。元の画像を保存する */ }
  }
  const file = `${id}.${ext}`;
  // 中身が既存と全く同じなら書き換えない（初回照合で全件が
  // 同期コミットに乗るのを避ける）。
  let sameAsExisting = false;
  if (existing === file) {
    try { sameAsExisting = (await readFile(join(dir, existing))).equals(buf); } catch { /* 無ければ書く */ }
  }
  if (!sameAsExisting) await writeFile(join(dir, file), buf);
  // 拡張子が変わった場合に古い同枠ファイルが残らないよう片付ける。
  try {
    for (const f of await readdir(dir)) {
      if (f !== file && f.startsWith(`${id}.`) && f !== SOURCE_MANIFEST) {
        try { await unlink(join(dir, f)); } catch { /* 消せなくても参照は新しい方 */ }
      }
    }
  } catch { /* 片付け失敗では止めない */ }
  if (manifest && sourceHash) {
    manifest[id] = sourceHash;
    await saveSourceManifest(dir, manifest);
  }
  return `${relPrefix}/${file}`;
}

const VIDEO_EXTS = ["mp4", "webm", "mov", "m4v", "ogv"];
function videoExtFromUrl(url, contentType = "") {
  let path = String(url);
  try { path = decodeURIComponent(new URL(path).pathname); } catch { /* そのまま */ }
  const m = path.match(/\.(mp4|webm|mov|m4v|ogv)$/i);
  if (m) return m[1].toLowerCase();
  const ct = String(contentType).toLowerCase();
  if (ct.includes("mp4")) return "mp4";
  if (ct.includes("webm")) return "webm";
  if (ct.includes("quicktime")) return "mov";
  if (ct.includes("ogg")) return "ogv";
  return null;
}

// Notionへアップロードした動画をローカルへ保存する。署名URLは期限切れに
// なるため、URLではなくブロックID由来のファイル名でキャッシュし、
// 既存ファイルがあれば再ダウンロードしない。
// 戻り値: { src, bytes, cached } / { tooLarge: true, bytes } /
//         { deferred: true }（同期予算切れ。次回同期で再試行）/ null
async function downloadVideoTo(url, dir, id, relPrefix, opts = {}) {
  if (!url) return null;
  await mkdir(dir, { recursive: true });
  const stats = opts.stats ?? null;
  try {
    const files = await readdir(dir);
    const existing = files.find((f) => VIDEO_EXTS.some((e) => f === `${id}.${e}`));
    if (existing) {
      const size = (await stat(join(dir, existing))).size;
      if (size > 0) {
        if (stats) stats.cached += 1;
        return { src: `${relPrefix}/${existing}`, bytes: size, cached: true };
      }
    }
  } catch { /* 無ければダウンロードへ */ }
  const budget = opts.budget ?? null;
  if (budget && (budget.files >= VIDEO_SYNC_MAX_FILES
      || budget.bytes >= VIDEO_SYNC_MAX_BYTES)) {
    if (stats) stats.deferred += 1;
    return { deferred: true };
  }
  const res = await fetch(url, {
    signal: AbortSignal.timeout(180000),
    headers: { "User-Agent": "post-record-sync/1.0" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const ext = videoExtFromUrl(url, res.headers.get("content-type") ?? "");
  if (!ext) return null;
  const declared = Number(res.headers.get("content-length")) || 0;
  if (declared > VIDEO_MAX_BYTES) {
    try { await res.body?.cancel(); } catch { /* noop */ }
    if (stats) stats.tooLarge += 1;
    return { tooLarge: true, bytes: declared };
  }
  if (budget && declared > 0 && budget.bytes + declared > VIDEO_SYNC_MAX_BYTES
      && budget.files > 0) {
    try { await res.body?.cancel(); } catch { /* noop */ }
    if (stats) stats.deferred += 1;
    return { deferred: true };
  }
  const file = `${id}.${ext}`;
  const tmp = join(dir, `${file}.part`);
  let bytes = 0;
  const counter = new TransformStream({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > VIDEO_MAX_BYTES) {
        throw new Error("video too large");
      }
      controller.enqueue(chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(res.body.pipeThrough(counter)),
      createWriteStream(tmp));
  } catch (err) {
    try { await unlink(tmp); } catch { /* noop */ }
    if (String(err?.message).includes("video too large")) {
      if (stats) stats.tooLarge += 1;
      return { tooLarge: true, bytes };
    }
    throw err;
  }
  if (!bytes) { try { await unlink(tmp); } catch { /* noop */ } return null; }
  const { rename } = await import("node:fs/promises");
  await rename(tmp, join(dir, file));
  if (budget) { budget.files += 1; budget.bytes += bytes; }
  if (stats) { stats.downloaded += 1; stats.bytes += bytes; }
  return { src: `${relPrefix}/${file}`, bytes, cached: false };
}

function newVideoStats() {
  return { downloaded: 0, bytes: 0, cached: 0, tooLarge: 0, deferred: 0, failed: 0 };
}
function logVideoStats(label, stats) {
  if (!stats || !(stats.downloaded || stats.cached || stats.tooLarge
      || stats.deferred || stats.failed)) return;
  const mb = (n) => `${(n / 1024 / 1024).toFixed(1)}MB`;
  console.log(`  → アップロード動画（${label}）：新規 ${stats.downloaded} 件 ${mb(stats.bytes)}、`
    + `キャッシュ再利用 ${stats.cached} 件、上限超過で見送り ${stats.tooLarge} 件、`
    + `同期予算で次回へ ${stats.deferred} 件、失敗 ${stats.failed} 件`);
}

// ---- 既存画像の一括 WebP 移行（段階的） ----
// 本文画像など、再ダウンロードされない既存ファイル（詳細本文の使い回し等）を
// 大きい順に WebP 化し、JSON 内の参照も書き換える。1回の同期で処理する量に
// 上限を付け、数回の同期で 1GB 未満に落とす。変換できなかった／縮まなかった
// ファイルは状態ファイルに記録して、毎回やり直さない。
const IMAGES_DIR = join(__dirname, "..", "site", "images");
const IMAGE_MIGRATION_STATE = join(DATA_DIR, "image-migration.json");
const IMAGE_MIGRATE_MAX_FILES = Number(process.env.IMAGE_MIGRATE_MAX_FILES) || 1200;
const IMAGE_MIGRATE_MAX_BYTES = Number(process.env.IMAGE_MIGRATE_MAX_BYTES) || 1400 * 1024 * 1024;
const IMAGE_MIGRATE_MIN_BYTES = 48 * 1024; // これ未満の小さい画像は後回し（効果が薄い）
const IMAGE_MIGRATE_WEBP_MIN_BYTES = 700 * 1024; // 巨大 WebP だけ再圧縮対象

function imageSpecForRel(rel) {
  const r = rel.split(sep).join("/");
  if (r.includes("sessions/illustrations/")) return { maxDim: 1400, quality: 85 }; // 立ち絵
  if (r.includes("sessions/detail/") || r.startsWith("talk/")) return { maxDim: 1600, quality: 85 }; // 本文
  if (r.includes("sessions/warning/")) return { maxDim: 1200, quality: 85 };
  if (r.includes("sessions/top/") || r.includes("sessions/pc-icons/")) return { maxDim: 800, quality: 82 };
  if (r.includes("sessions/pc-face-icons/")) return { maxDim: 256, quality: 80 };
  if (r.includes("sessions/stickers/")) return { maxDim: 560, quality: 85 }; // PC詳細ステッカー
  if (r.includes("sessions/callout-icons/")) return { maxDim: 128, quality: 85 }; // コールアウトアイコン
  if (r.startsWith("quote-icons/")) return { maxDim: 160, quality: 82 };
  if (r.startsWith("sessions/")) return { maxDim: 800, quality: 80 };
  if (r.startsWith("pc-covers/") || r.startsWith("memos/") || r.startsWith("on-this-day/")) {
    return { maxDim: 640, quality: 80 };
  }
  return { maxDim: 1600, quality: 85 };
}

async function walkFiles(dir, out = []) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) await walkFiles(full, out);
    else if (e.isFile()) out.push(full);
  }
  return out;
}

async function migrateExistingImages(opts = {}) {
  const imagesDir = opts.imagesDir ?? IMAGES_DIR;
  const jsonDirs = opts.jsonDirs ?? [DATA_DIR, join(__dirname, "..", "site", "data")];
  const statePath = opts.statePath ?? IMAGE_MIGRATION_STATE;
  const maxFiles = opts.maxFiles ?? IMAGE_MIGRATE_MAX_FILES;
  const maxBytes = opts.maxBytes ?? IMAGE_MIGRATE_MAX_BYTES;
  const sharp = await loadSharp();
  const stats = { scanned: 0, totalBytes: 0, candidates: 0, converted: 0,
    savedBytes: 0, skipped: 0, remaining: 0, remainingBytes: 0, refsUpdated: 0 };
  if (!sharp) return stats;

  let state = { done: {} };
  try { state = JSON.parse(await readFile(statePath, "utf-8")); } catch { /* 初回 */ }
  if (!state.done || typeof state.done !== "object") state.done = {};

  const files = await walkFiles(imagesDir);
  const candidates = [];
  for (const full of files) {
    let size = 0;
    try { size = (await stat(full)).size; } catch { continue; }
    if (!/\.(png|jpe?g|webp|avif|gif|svg)$/i.test(full)) continue; // 動画等は対象外
    stats.scanned += 1;
    stats.totalBytes += size;
    const rel = relative(imagesDir, full);
    const isWebp = /\.webp$/i.test(full);
    if (/\.(gif|svg)$/i.test(full)) continue;
    if (!/\.(png|jpe?g|webp|avif)$/i.test(full)) continue;
    if (isWebp ? size < IMAGE_MIGRATE_WEBP_MIN_BYTES : size < IMAGE_MIGRATE_MIN_BYTES) continue;
    if (state.done[rel] === size) continue; // 変換済み／縮まなかったもの
    candidates.push({ full, rel, size });
  }
  candidates.sort((a, b) => b.size - a.size);
  stats.candidates = candidates.length;

  const mapping = new Map(); // images/... 旧参照 → 新参照
  let processedBytes = 0;
  let index = 0;
  const queue = candidates.slice(0, maxFiles);
  // 予算内だけ処理し、残りは次回同期へ回す。
  const batch = [];
  for (const c of queue) {
    if (batch.length && processedBytes + c.size > maxBytes) break;
    batch.push(c);
    processedBytes += c.size;
  }
  stats.remaining = candidates.length - batch.length;
  stats.remainingBytes = candidates.slice(batch.length).reduce((n, c) => n + c.size, 0);

  async function worker() {
    for (;;) {
      const c = batch[index];
      index += 1;
      if (!c) return;
      const { maxDim, quality } = imageSpecForRel(c.rel);
      const dir = dirname(c.full);
      const file = c.full.slice(dir.length + 1);
      try {
        const target = file.replace(/\.[^.]+$/, ".webp");
        if (target !== file) {
          // 同名 WebP が既にある場合はそちらへ寄せて元を消す。
          try {
            const existing = await stat(join(dir, target));
            if (existing.size > 0) {
              await unlink(c.full);
              mapping.set(`images/${c.rel.split(sep).join("/")}`,
                `images/${c.rel.split(sep).join("/").replace(/\.[^.]+$/, ".webp")}`);
              stats.converted += 1;
              stats.savedBytes += c.size;
              continue;
            }
          } catch { /* 無ければ通常変換 */ }
        }
        const converted = await convertExistingToWebp(dir, file, maxDim, quality);
        if (converted) {
          const newSize = (await stat(join(dir, converted))).size;
          stats.converted += 1;
          stats.savedBytes += Math.max(0, c.size - newSize);
          if (converted !== file) {
            mapping.set(`images/${c.rel.split(sep).join("/")}`,
              `images/${c.rel.split(sep).join("/").replace(/\.[^.]+$/, ".webp")}`);
          }
          state.done[c.rel.split(sep).join("/").replace(/\.[^.]+$/, ".webp")] = newSize;
        } else {
          stats.skipped += 1;
          state.done[c.rel] = c.size;
        }
      } catch {
        stats.skipped += 1;
        state.done[c.rel] = c.size;
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);

  // JSON 内の旧参照を新参照へ書き換える（詳細本文の使い回し分も追従させる）。
  if (mapping.size) {
    for (const jsonDir of jsonDirs) {
      for (const full of await walkFiles(jsonDir)) {
        if (!full.endsWith(".json") || full === statePath) continue;
        let text;
        try { text = await readFile(full, "utf-8"); } catch { continue; }
        let next = text;
        for (const [oldRef, newRef] of mapping) {
          if (next.includes(oldRef)) next = next.split(oldRef).join(newRef);
        }
        if (next !== text) {
          await writeFile(full, next, "utf-8");
          stats.refsUpdated += 1;
        }
      }
    }
  }

  try {
    await mkdir(dirname(statePath), { recursive: true });
    await writeFile(statePath, JSON.stringify(state), "utf-8");
  } catch { /* 状態が書けなくても移行自体は有効 */ }

  const mb = (n) => `${(n / 1024 / 1024).toFixed(1)}MB`;
  console.log(`  → 画像移行：全 ${stats.scanned} 件 ${mb(stats.totalBytes)}、今回 ${stats.converted} 件を WebP 化して ${mb(stats.savedBytes)} 削減、残り候補 ${stats.remaining} 件 ${mb(stats.remainingBytes)}`);
  return stats;
}

function compareUpdatePc(a, b) {
  const pa = String(a.display?.lastUpdated ?? "");
  const pb = String(b.display?.lastUpdated ?? "");
  if (pa !== pb) return pb.localeCompare(pa);
  const ea = String(a.lastEdited ?? "");
  const eb = String(b.lastEdited ?? "");
  if (ea !== eb) return eb.localeCompare(ea);
  return String(a.display?.title ?? "").localeCompare(String(b.display?.title ?? ""), "ja");
}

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
      const local = await downloadImageTo(url, COVERS_DIR, item.id, "images/pc-covers", { maxDim: 640, quality: 80 });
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

async function downloadBirthdayCovers(items, candidates, today = jstTodayPartsSync()) {
  const targets = [...items].filter((item) => {
    if (item.locked) return false;
    const md = monthDaySync(item.display?.birthday);
    if (!md) return false;
    // TOP の BIRTHDAY 表示（今日の前後1週間、年またぎ含む）に合わせて画像を用意する。
    const base = Date.UTC(today.y, today.m - 1, today.d);
    return [today.y - 1, today.y, today.y + 1].some((y) => {
      let d = md.d;
      if (md.m === 2 && d === 29 && new Date(Date.UTC(y, 1, 29)).getUTCMonth() !== 1) d = 28;
      return Math.abs(Math.round((Date.UTC(y, md.m - 1, d) - base) / 86400000)) <= 7;
    });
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
      const local = await downloadImageTo(url, COVERS_DIR, item.id, "images/pc-covers", { maxDim: 640, quality: 80 });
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
      const local = await downloadImageTo(url, COVERS_DIR, item.id, "images/pc-covers", { maxDim: 640, quality: 80 });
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

async function downloadMemoCovers(items, candidates) {
  const targets = [...items].filter((item) => {
    if (item.locked || item.externalUrl || item.display?.externalUrl) return false;
    const d = item.display ?? {};
    // 絵・動画に加え、アドカレ対象（「アドカレ？」チェック入り）だけは
    // MEMOでもNotionページカバーをサムネイルに使う（まる指定 2026-12-20）。
    // チェックの無いMEMOは従来通りカバーを取得しない。
    return d.isImage || d.isVideo || d.isAdventar;
  });
  await mkdir(MEMOS_DIR, { recursive: true });
  // 外部URL／合言葉付きへ切り替えたページの旧カバーが
  // リポジトリに平文で残らないよう消す。
  for (const item of items ?? []) {
    if (!item.locked && !item.externalUrl && !item.display?.externalUrl) continue;
    item.display = item.display ?? {};
    item.display.coverLocal = null;
    try {
      for (const f of await readdir(MEMOS_DIR)) {
        if (f.startsWith(`${item.id}.`)) await unlink(join(MEMOS_DIR, f));
      }
    } catch { /* ディレクトリがまだ無い等 */ }
  }
  let downloaded = 0;
  for (const item of targets) {
    item.display = item.display ?? {};
    item.display.coverLocal = null;
    const url = candidates.get(item.id) ?? null;
    if (!url) continue;
    try {
      const local = await downloadImageTo(url, MEMOS_DIR, item.id, "images/memos", { maxDim: 640, quality: 80 });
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

// 人物／よその子詳細のカバー。よその子は1,076件と多いので、
// 新規ダウンロードは1回の同期で上限を付け、既存分は使い回して段階的に揃える。
const DETAIL_COVER_NEW_PER_SYNC = 150;
async function downloadDetailCovers(items, candidates, dir, relPrefix, label, opts = {}) {
  const download = opts.download ?? ((url, id) =>
    downloadImageTo(url, dir, id, relPrefix, { maxDim: 800, quality: 80, keepAlpha: true }));
  const cap = opts.cap ?? DETAIL_COVER_NEW_PER_SYNC;
  await mkdir(dir, { recursive: true });
  let existing = new Set();
  try { existing = new Set(await readdir(dir)); } catch { /* 無ければ空 */ }
  let done = 0, reused = 0, pending = 0, none = 0;
  for (const item of items ?? []) {
    item.display = item.display ?? {};
    delete item.display.coverLocal;
    const url = candidates?.get(item.id) ?? null;
    if (!url) { none += 1; continue; }
    const hasExisting = [...existing].some((f) => f.startsWith(`${item.id}.`));
    if (!hasExisting && done >= cap) { pending += 1; continue; }
    try {
      const local = await download(url, item.id);
      if (local) {
        item.display.coverLocal = local;
        if (hasExisting) reused += 1; else done += 1;
      } else none += 1;
    } catch (err) {
      none += 1;
      console.warn(`  ⚠ ${label}カバー画像の取得に失敗しました: ${item.id} ${err.message}`);
    }
  }
  console.log(`  → ${label}カバー画像：新規 ${done} 件、既存使い回し ${reused} 件、次回以降 ${pending} 件、カバー無し ${none} 件`);
  return { done, reused, pending, none };
}

function warningImageUrl(properties) {
  return firstFileUrl(properties?.[WARNING_PROP]);
}

// 「警告」画像を落として display.warningImage にローカルパスを入れる。
// パスワード付きでも開く前に見せる画像なので暗号化せず公開する。
// 差し替えに追従するため毎回取り直す（対象は登録分だけ）。
async function downloadWarningImages(items, candidates, opts = {}) {
  const download = opts.download ?? ((url, id) =>
    downloadImageTo(url, WARNING_DIR, id, "images/sessions/warning", { maxDim: 1200, quality: 85, keepAlpha: true, trackSource: true }));
  const dir = opts.dir ?? WARNING_DIR;
  let done = 0, none = 0;
  for (const item of items ?? []) {
    item.display = item.display ?? {};
    delete item.display.warningImage;
    const url = candidates?.get(item.id) ?? null;
    if (!url) { none += 1; continue; }
    try {
      try {
        for (const f of await readdir(dir)) {
          if (f.startsWith(`${item.id}.`)) await unlink(join(dir, f));
        }
      } catch { /* ディレクトリがまだ無い等 */ }
      const local = await download(url, item.id);
      if (local) { item.display.warningImage = local; done += 1; }
      else none += 1;
    } catch (err) {
      none += 1;
      console.warn(`  ⚠ 警告画像の取得に失敗しました（画像無しで表示）: ${item.id} ${err.message}`);
    }
  }
  if (done) console.log(`  → 警告画像を ${done} 件ダウンロードしました（登録なし ${none} 件）`);
  return { done, none };
}

async function countMemoImages(items) {
  const targets = [...items].filter((item) => {
    if (item.locked || item.externalUrl || item.display?.externalUrl) return false;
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

async function downloadQuoteIcons(items, pcIconInfo) {
  await mkdir(QUOTE_ICONS_DIR, { recursive: true });
  // PC顔アイコン（「アイコン」登録画像）は sessions/pc-face-icons に
  // コミット済みで、雑一言のアイコンと同一画像。PC取得時点の署名URLは
  // 雑一言DBの処理時点では期限切れになりやすく、カバーが別にあるPC
  // （coverSource !== "icon"）だけ再ダウンロードに失敗して iconLocal が
  // 空になっていた（2026-12-29 名前のないホムンクルス等35件）。
  // 顔アイコンファイルがあればそれを流用し、無い場合だけダウンロードする。
  // アイコン差し替え時は後段の applyPcFaceIcons が同じパスを更新する。
  let faceIconFiles = new Set();
  try { faceIconFiles = new Set(await readdir(PC_FACE_ICONS_DIR)); } catch { /* 初回等 */ }
  let downloaded = 0, reused = 0, none = 0;
  for (const item of items) {
    const d = item.display ?? {};
    const pcIds = Array.isArray(d.pc) ? d.pc : [];
    const pcId = pcIds.find((id) => pcIconInfo.has(id)) ?? pcIds[0] ?? null;
    const info = pcId ? pcIconInfo.get(pcId) : null;
    const plan = quoteIconPlan(info);
    d.iconLocal = null;
    if (plan.kind === "reuse") { d.iconLocal = plan.local; reused += 1; continue; }
    if (plan.kind === "download" && pcId) {
      const face = [...faceIconFiles].find((f) => f.startsWith(`${pcId}.`));
      if (face) {
        d.iconLocal = `images/sessions/pc-face-icons/${face}`;
        reused += 1;
        continue;
      }
    }
    if (plan.kind === "none") { none += 1; continue; }
    try {
      const local = await downloadImageTo(plan.url, QUOTE_ICONS_DIR, pcId, "images/quote-icons", { maxDim: 160, quality: 82 });
      if (local) { d.iconLocal = local; downloaded += 1; } else { none += 1; }
    } catch (err) {
      console.warn(`  ⚠ 雑一言のアイコン取得に失敗しました（アイコン無しで表示）: ${item.id} ${err.message}`);
      none += 1;
    }
  }
  console.log(`  → 雑一言のアイコンを ${downloaded} 件ダウンロード、${reused} 件はPCカバーを流用、${none} 件はアイコン無し`);
}

function normalizeSpacers(items) {
  // 空白ブロックは間を取るために入っていることが大半（まる
  // 2026-12-20）なので、連続していても個数どおり残す。
  // 先頭・末尾の空きだけ落とす（前後に文・画像等がある分を残す）。
  const list = [...(items ?? [])];
  while (list.length && list[0].type === "spacer") list.shift();
  while (list.length && list[list.length - 1].type === "spacer") list.pop();
  return list;
}

// 同じ親リストの中に、中身が完全に同じ画像が複数ある場合は
// 最初の1枚だけ残す（まる指摘 2026-12-20「2023箪笥アドカレ」:
// 外部画像とアップロード画像で同じトゥート画像が2枚並んでいた）。
// ファイル名は取得元URLのハッシュなので名前では判定できず、
// 呼び出し側が渡す hashOf（ファイル内容のハッシュ等）で比べる。
// タブ・カラム・引用等をまたいだ繰り返しは意図的な配置の可能性が
// あるため触らない。キャプション／リンクが両方あって食い違う
// 繰り返しも残し、片方だけにある場合は残す側へ引き継ぐ。
async function dedupeDuplicateFlowImages(items, hashOf, opts = {}) {
  const list = [...(items ?? [])];
  if (opts.recursive) {
    for (const item of list) {
      if (Array.isArray(item?.items)) {
        item.items = (await dedupeDuplicateFlowImages(item.items, hashOf, opts)).items;
      }
      if (item?.type === "tabs") {
        for (const tab of item.tabs ?? []) {
          tab.items = (await dedupeDuplicateFlowImages(tab.items, hashOf, opts)).items;
        }
      }
      if (item?.type === "columns") {
        for (const col of item.columns ?? []) {
          col.items = (await dedupeDuplicateFlowImages(col.items, hashOf, opts)).items;
        }
      }
    }
  }
  const keptByKey = new Map();
  const out = [];
  let removed = 0;
  for (const item of list) {
    if (item?.type !== "image" || !item.src) { out.push(item); continue; }
    let key = null;
    try { key = await hashOf(item); } catch { key = null; }
    if (!key) { out.push(item); continue; }
    const caption = String(item.caption ?? "").trim();
    const href = String(item.href ?? "").trim();
    const kept = (keptByKey.get(key) ?? []).find((k) => {
      const kCaption = String(k.caption ?? "").trim();
      const kHref = String(k.href ?? "").trim();
      return (!caption || !kCaption || caption === kCaption)
        && (!href || !kHref || href === kHref);
    });
    if (!kept) {
      out.push(item);
      keptByKey.set(key, [...(keptByKey.get(key) ?? []), item]);
      continue;
    }
    if (!String(kept.caption ?? "").trim() && caption) {
      kept.caption = item.caption;
      if (item.captionRich) kept.captionRich = item.captionRich;
    }
    if (!String(kept.href ?? "").trim() && href) kept.href = item.href;
    removed += 1;
  }
  return { items: normalizeSpacers(out), removed };
}

// 本文リンクの変換先。サイトに詳細ページがあるDBだけを対象にし、
// 非表示化されたページ（⚠️ネガ寄り・最終更新空欄・非表示状態の卓等）は
// itemsByDb に入っていないため、リンク先として出てこない。
// talk は詳細ページが無いが、MEMO詳細に置いたメンション／リンクの
// 位置へ全文を埋め込むため #talk/<id> として保持する（2026-12-31
// まる決定 B案）。ɢᴇɴʀᴇ=negative は itemsByDb に入らないので
// href 自体が付かず、埋め込みもされない。表示側は MEMO詳細以外では
// #talk/ をリンクにせず文字のまま出す。
const LINK_ROUTE_DBS = ["pc", "records", "memos", "people", "others-children", "talk"];
function normalizeNotionPageId(value) {
  const hex = String(value ?? "").replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
function buildLinkTargets(itemsByDb) {
  const targets = new Map();
  for (const db of LINK_ROUTE_DBS) {
    for (const item of itemsByDb?.[db] ?? []) {
      const id = normalizeNotionPageId(item?.id);
      if (!id || targets.has(id)) continue;
      targets.set(id, {
        db,
        href: `#${db}/${id}`,
        title: String(item.display?.title ?? item.title ?? "").trim(),
      });
    }
  }
  return targets;
}
function notionPageIdFromUrl(url) {
  const path = decodeURIComponent(url.pathname ?? "");
  const hyphenated = path.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  if (hyphenated) return normalizeNotionPageId(hyphenated[0]);
  const compact = [...path.matchAll(/[0-9a-f]{32}/gi)].at(-1);
  return compact ? normalizeNotionPageId(compact[0]) : null;
}


// アイコン＋名前の自動リンク補完（FLOW_VERSION v11／v12 のコメント参照）。
// 次の形で、名前（1行目、PL部分を除く）がPC／よその子のタイトルと
// 一意に一致する場合だけ href を付ける。
//   - 画像の直後（空行を挟んでもよい）に名前の段落／見出し／引用
//   - カラム形: 左カラムにアイコン画像1枚、隣のカラム先頭が名前
//     （関係欄の「名前の引用＋説明」も、カード形の「名前の段落＋
//     説明の引用」もこれに含まれる。コールアウト／トグル／タブの
//     中にある場合も再帰して拾う）
//   - コールアウト／トグルの見出し自体が名前で、中の先頭が画像
// 同名が複数ある場合、既に href がある場合、自分自身のページへの
// リンクになる場合は触らない（立ち絵の拡大表示を壊さないため）。
function linkRelationIcons(items, linkTargets, pageId = "") {
  if (!Array.isArray(items) || !(linkTargets instanceof Map) || !linkTargets.size) return 0;
  // 名前の空白は有無を問わない（関係欄「戌井 恭吾」／よその子
  // タイトル「戌井恭吾」のように、姓と名の間の空白が揃わない実例が
  // あり、空白を1つに寄せるだけでは一致しなかった。2026-12-17）。
  // 空白だけが違う別人がいる場合は下の重複判定で null になり、
  // 誤リンクは付かない。
  const normalizeName = (value) => String(value ?? "")
    .normalize("NFKC").replace(/[\u3000\s]+/g, "");
  const byName = new Map();
  const titleByHref = new Map();
  for (const t of linkTargets.values()) {
    if (!["pc", "others-children"].includes(t.db) || !t.title) continue;
    const key = normalizeName(t.title);
    if (!key) continue;
    byName.set(key, byName.has(key) ? null : t.href);
    titleByHref.set(t.href, key);
  }
  // 名前候補を複数作る。カード形では名前が LaTeX 装飾付きで来る
  // 実例がある（墓下 乙巴の関係欄:
  // 「\small\textbf{{墓下 彌人 / }」＋次行に PL・関係）。
  // 装飾（\コマンドと波括弧）を外し、「/」や「PL：」より前も候補に
  // する。候補のどれかがタイトルと一意に一致した場合だけ付ける。
  const nameCandidates = (text) => {
    const first = String(text ?? "").split("\n")[0].trim();
    const m = first.match(/^(.*?)[\u3000\s]{2,}PL[：:]\s*(.+?)[\u3000\s]*$/);
    const plain = (m ? m[1] : first)
      .replace(/\\[a-zA-Z]+/g, "").replace(/[{}]/g, "").trim();
    const head = plain.split(/\s*[/／]\s*|\s*PL[：:]/)[0].trim();
    return [...new Set([first, m ? m[1] : first, plain, head]
      .map(normalizeName).filter(Boolean))];
  };
  const selfId = normalizeNotionPageId(pageId);
  let linked = 0;
  // キャプションがリンク先の名前だけ（空白の有無・LaTeX装飾・末尾の
  // 「/」は問わない）なら、リンク参照用として使い、サイトには出さない
  // （まる希望 2026-12-17）。説明文を含むキャプションは従来通り残す。
  // 同名複数でリンクが付かなかった場合や、リンク先と違う名前の
  // キャプションも残す（誰のアイコンか分かる手がかりを消さない）。
  const stripNameOnlyCaption = (image) => {
    if (!image?.caption || !image.href) return;
    const targetName = titleByHref.get(image.href);
    if (!targetName) return;
    const plain = String(image.caption).trim()
      .replace(/\\[a-zA-Z]+/g, "").replace(/[{}]/g, "")
      .replace(/[\u3000\s]*[/／][\u3000\s]*$/, "").trim();
    if (plain.includes("\n")) return;
    if (normalizeName(plain) !== targetName) return;
    image.caption = "";
    delete image.captionRich;
    linked += 1;
  };
  const apply = (image, nameText) => {
    if (!image || image.type !== "image") return;
    if (image.href) { stripNameOnlyCaption(image); return; }
    for (const name of nameCandidates(nameText)) {
      const href = byName.get(name);
      if (!href) continue;
      if (selfId && href.endsWith(`/${selfId}`)) return;
      image.href = href;
      linked += 1;
      stripNameOnlyCaption(image);
      return;
    }
  };
  const NAME_STYLES = new Set(["quote", "paragraph",
    "heading_1", "heading_2", "heading_3", "heading_4"]);
  const meaningful = (list) => (Array.isArray(list) ? list : [])
    .filter((it) => it && it.type !== "spacer" && it.type !== "divider");
  const firstNameItem = (list) => {
    const first = meaningful(list)[0];
    return first?.type === "text" && NAME_STYLES.has(first.style) ? first : null;
  };
  const walk = (list) => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || typeof item !== "object") continue;
      if (item.type === "image") {
        // アイコンのキャプション自体が名前の場合も拾う。
        if (item.caption) apply(item, item.caption);
        let j = i + 1;
        while (list[j]?.type === "spacer") j += 1;
        const next = list[j];
        if (next?.type === "text" && NAME_STYLES.has(next.style)) {
          apply(item, next.text);
        }
      }
      if (item.type === "columns" && (item.columns ?? []).length >= 2) {
        const iconItems = meaningful(item.columns[0].items);
        const nameItem = firstNameItem(item.columns[1].items);
        if (iconItems.length === 1 && nameItem) {
          apply(iconItems[0], nameItem.text);
        }
      }
      if ((item.type === "callout" || item.type === "toggle") && item.text) {
        const inner = meaningful(item.items);
        if (inner[0]?.type === "image") apply(inner[0], item.text);
        else if (inner[0]?.type === "columns"
          && (inner[0].columns ?? []).length >= 2) {
          const iconItems = meaningful(inner[0].columns[0].items);
          if (iconItems.length === 1) apply(iconItems[0], item.text);
        }
      }
      walk(item.items);
      for (const tab of item.tabs ?? []) walk(tab.items);
      for (const col of item.columns ?? []) walk(col.items);
    }
  };
  walk(items);
  return linked;
}

// ---- ブックマーク／リンクプレビュー ----
// Notionのブックマークはタイトル・説明・URL・サムネイルのカードで
// 表示される。公式APIはURLとキャプションしか返さないため、同期時に
// リンク先のOGメタデータ（og:title等）を取得して保持する。
// 取得に失敗したら従来通り通常リンクに落とす。
const linkPreviewCache = new Map();
function decodeLogHtmlEntities(text) {
  return String(text ?? "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}
function parseLinkPreviewHtml(html, pageUrl) {
  const head = String(html ?? "").slice(0, 512 * 1024);
  const metas = new Map();
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = (tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1] ?? "").toLowerCase();
    const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1]
      ?? tag.match(/\bcontent\s*=\s*([^\s>]+)/i)?.[1] ?? "";
    if (key && content && !metas.has(key)) metas.set(key, decodeLogHtmlEntities(content).trim());
  }
  const titleTag = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  const clean = (v, max) => decodeLogHtmlEntities(String(v ?? "").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ").trim().slice(0, max);
  const resolve = (v) => {
    if (!v) return "";
    try {
      const u = new URL(decodeLogHtmlEntities(v), pageUrl);
      return ["https:", "http:"].includes(u.protocol) ? u.href : "";
    } catch { return ""; }
  };
  let icon = "";
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    if (/\brel\s*=\s*["'][^"']*icon[^"']*["']/i.test(m[0])) {
      icon = resolve(m[0].match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1] ?? "");
      if (icon) break;
    }
  }
  if (!icon) {
    try { icon = new URL("/favicon.ico", pageUrl).href; } catch { icon = ""; }
  }
  return {
    title: clean(metas.get("og:title") || metas.get("twitter:title") || titleTag, 200),
    description: clean(metas.get("og:description") || metas.get("twitter:description")
      || metas.get("description"), 500),
    image: resolve(metas.get("og:image") || metas.get("twitter:image")),
    icon,
  };
}
async function fetchLinkPreview(url, fetchImpl = fetch) {
  if (!/^https?:\/\//i.test(String(url ?? ""))) return null;
  if (linkPreviewCache.has(url)) return linkPreviewCache.get(url);
  const promise = (async () => {
    try {
      const res = await fetchImpl(url, {
        signal: AbortSignal.timeout(10000),
        headers: { "User-Agent": "Mozilla/5.0 (compatible; post-record-sync/1.0)",
          "Accept-Language": "ja,en;q=0.8" },
      });
      if (!res.ok) return null;
      const ct = String(res.headers?.get?.("content-type") ?? "");
      if (ct && !/text\/html|application\/xhtml/i.test(ct)) return null;
      // 先頭512KBだけ読む（OGタグはheadにある）。巨大ページで止まらない。
      let html = "";
      if (res.body?.getReader) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let bytes = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value?.length ?? 0;
          html += decoder.decode(value, { stream: true });
          if (bytes >= 512 * 1024 || /<\/head>/i.test(html)) {
            try { await reader.cancel(); } catch { /* noop */ }
            break;
          }
        }
        html += decoder.decode();
      } else {
        html = (await res.text()).slice(0, 512 * 1024);
      }
      const preview = parseLinkPreviewHtml(html, res.url || url);
      return preview.title || preview.description || preview.image ? preview : null;
    } catch { return null; }
  })();
  linkPreviewCache.set(url, promise);
  return promise;
}

async function fetchPageFlow(pageId, opts = {}) {
  const listChildren = opts.listChildren ?? ((blockId, cursor) => listNotionBlocks(blockId, cursor));
  const download = opts.download
    ?? ((url, dir, id, rel) => downloadImageTo(url, dir, id, rel,
      { maxDim: 1600, quality: 85, keepAlpha: true }));
  const imageDir = opts.imageDir ?? TALK_DIR;
  const imageRel = opts.imageRel ?? "images/talk";
  const imageId = opts.imageId ?? ((url, index) => `${pageId}-${index}`);
  const maxDepth = opts.maxDepth ?? 4;
  const maxCalls = opts.maxCalls ?? 25;
  const skipImages = Boolean(opts.skipImages);
  // 外部URLページでは動画を平文ファイルにしない（ワンクッション内は
  // 画像と同様に平文ファイルとして置き、表示だけゲートで隠す）。
  const skipVideos = Boolean(opts.skipVideos);
  // コールアウトの画像アイコン。合言葉付き（fetchEncryptedFlow）では
  // 平文ファイルにしないため明示的に止める。外部URLページ（本文画像を
  // 取り込まない）でも同様に止める。ワンクッション内は本文画像と
  // 同じ扱い（平文ファイル＋表示ゲート）。
  const skipCalloutIcons = Boolean(opts.skipCalloutIcons ?? skipImages);
  const downloadCalloutIcon = opts.downloadCalloutIcon
    ?? ((url, id) => downloadImageTo(url, CALLOUT_ICONS_DIR, id,
      "images/sessions/callout-icons",
      { maxDim: 128, quality: 85, keepAlpha: true, trackSource: true }));
  const calloutIconCache = new Map();
  const videoDir = opts.videoDir ?? imageDir;
  const videoRel = opts.videoRel ?? imageRel;
  const videoStats = opts.videoStats ?? null;
  const downloadVideo = opts.downloadVideo
    ?? (async (url, block) => {
      const r = await downloadVideoTo(url, videoDir,
        `${pageId}-v-${block.id}`, videoRel,
        { budget: opts.videoBudget ?? null, stats: videoStats });
      return r?.src ?? null;
    });
  let calls = 0;
  let truncated = false;
  let imgIndex = 0;
  function blockText(block) {
    const rich = block?.[block.type]?.rich_text ?? [];
    return (rich ?? []).map((t) => t.plain_text ?? "").join("");
  }
  function captionText(block) {
    const cap = block?.[block.type]?.caption ?? [];
    return (cap ?? []).map((t) => t.plain_text ?? "").join("");
  }
  // Notionの色指定とリンクを保持する。色付き／リンク付きセグメントが
  // ある時だけ rich を付け、通常テキストのJSONは今まで通り text だけに
  // する（容量を増やさない）。
  const RICH_COLORS = new Set(["gray", "brown", "orange", "yellow", "green",
    "blue", "purple", "pink", "red"]);
  const linkTargets = opts.linkTargets instanceof Map ? opts.linkTargets : new Map();
  function segmentHref(t) {
    if (t?.type === "mention" && t.mention?.type === "page") {
      const id = normalizeNotionPageId(t.mention.page?.id);
      return (id && linkTargets.get(id)?.href) || null;
    }
    const raw = String(t?.href ?? t?.text?.link?.url ?? "").trim();
    if (!raw) return null;
    let url;
    try { url = new URL(raw, "https://www.notion.so"); } catch { return null; }
    const host = url.hostname.toLowerCase();
    const isNotion = host === "notion.so" || host.endsWith(".notion.so")
      || host === "app.notion.com" || host.endsWith(".notion.com");
    if (isNotion) {
      // 変換できない内部リンク（サイト外ページ・非表示ページ等）は
      // 私的ワークスペースへのリンクを公開しないため落とす。
      const id = notionPageIdFromUrl(url);
      return (id && linkTargets.get(id)?.href) || null;
    }
    if (["https:", "http:", "mailto:", "tel:"].includes(url.protocol)) return raw;
    return null;
  }
  function rawHref(rawValue) {
    const raw = String(rawValue ?? "").trim();
    if (!raw) return null;
    let url;
    try { url = new URL(raw, "https://www.notion.so"); } catch { return null; }
    const host = url.hostname.toLowerCase();
    const isNotion = host === "notion.so" || host.endsWith(".notion.so")
      || host === "app.notion.com" || host.endsWith(".notion.com");
    if (isNotion) {
      const id = notionPageIdFromUrl(url);
      return (id && linkTargets.get(id)?.href) || null;
    }
    if (["https:", "http:", "mailto:", "tel:"].includes(url.protocol)) return raw;
    return null;
  }
  // 画像ブロックの「リンクを追加」。公式API仕様に欄が無いため、
  // 返却されうる形を防御的にすべて見る（無ければ null）。
  function imageHref(block) {
    const img = block?.image ?? {};
    const candidates = [
      img.link?.url, img.link, img.href, img.hyperlink?.url, img.hyperlink,
      img.format?.image_hyperlink, block?.format?.image_hyperlink,
      block?.link?.url, block?.link,
    ];
    for (const c of candidates) {
      if (typeof c === "string" && c.trim()) {
        const href = rawHref(c);
        if (href) return href;
      }
    }
    for (const t of img.caption ?? []) {
      const href = segmentHref(t);
      if (href) return href;
    }
    return null;
  }
  function richSegments(rich) {
    const segs = [];
    for (const t of rich ?? []) {
      const text = t.plain_text ?? "";
      if (!text) continue;
      const raw = String(t.annotations?.color ?? "default");
      const color = RICH_COLORS.has(raw) || (raw.endsWith("_background")
        && RICH_COLORS.has(raw.slice(0, -"_background".length))) ? raw : "default";
      const href = segmentHref(t);
      const ann = t.annotations ?? {};
      const deco = [ann.bold && "b", ann.italic && "i", ann.underline && "u",
        ann.strikethrough && "s", ann.code && "c"].filter(Boolean).join("");
      const last = segs.at(-1);
      if (last && last.c === color && (last.href ?? null) === href
        && (last.a ?? "") === deco) last.t += text;
      else {
        const seg = { t: text, c: color };
        if (href) seg.href = href;
        if (deco) seg.a = deco;
        segs.push(seg);
      }
    }
    if (!segs.some((seg) => seg.c !== "default" || seg.href || seg.a)) return null;
    // text 側の trim と揃える
    while (segs.length) {
      segs[0].t = segs[0].t.replace(/^\s+/, "");
      if (segs[0].t) break;
      segs.shift();
    }
    while (segs.length) {
      const last = segs.at(-1);
      last.t = last.t.replace(/\s+$/, "");
      if (last.t) break;
      segs.pop();
    }
    return segs.length ? segs : null;
  }
  function blockRich(block) {
    return richSegments(block?.[block.type]?.rich_text);
  }
  function captionRich(block) {
    return richSegments(block?.[block.type]?.caption);
  }
  // ブロック全体の色（quote のピンク文字＋左バー等）
  function blockColor(block) {
    const raw = String(block?.[block.type]?.color ?? "default");
    return RICH_COLORS.has(raw) || (raw.endsWith("_background")
      && RICH_COLORS.has(raw.slice(0, -"_background".length))) ? raw : null;
  }
  const withColor = (item, block) => {
    const rich = blockRich(block);
    if (rich) item.rich = rich;
    const color = blockColor(block);
    if (color) item.color = color;
    return item;
  };
  function emojiIcon(icon) {
    return icon?.type === "emoji" && icon.emoji ? icon.emoji : null;
  }
  // コールアウトのアイコンを flow アイテム用フィールドへ変換する。
  // 絵文字は従来どおり icon 文字列、カスタム絵文字・画像・内蔵
  // アイコンは同期時にダウンロードして iconSrc（ローカルパス）にする。
  // ファイル名はカスタム絵文字ID／内蔵名＋色／URLハッシュだけから作り、
  // ページ名等は含めない。同じアイコンは1ファイルに寄せる。
  async function calloutIconFields(icon) {
    const emoji = emojiIcon(icon);
    if (emoji) return { icon: emoji };
    if (skipCalloutIcons || !icon || typeof icon !== "object") return {};
    const info = pageIconOf({ icon });
    if (!info) return {};
    let url = null;
    let id = null;
    if (info.name) {
      const bi = notionBuiltinIcon(info);
      if (!bi) return {};
      url = `https://www.notion.so/icons/${bi.name}_${bi.color}.svg`;
      id = `builtin-${bi.name}_${bi.color}`;
    } else if (info.url) {
      url = info.url;
      const customId = icon.type === "custom_emoji"
        ? String(icon.custom_emoji?.id ?? "").replace(/[^a-zA-Z0-9_-]/g, "") : "";
      id = customId ? `custom-${customId}` : `url-${hashUrl(url)}`;
    }
    if (!url || !id) return {};
    if (!calloutIconCache.has(id)) {
      calloutIconCache.set(id, (async () => {
        try { return await downloadCalloutIcon(url, id); }
        catch { return null; } // アイコン1件の失敗で本文取得を止めない
      })());
    }
    const local = await calloutIconCache.get(id);
    return local ? { iconSrc: local } : {};
  }
  async function listAll(blockId) {
    const children = [];
    let cursor;
    do {
      if (calls >= maxCalls) { truncated = true; break; }
      calls += 1;
      const res = await listChildren(blockId, cursor);
      children.push(...(res.results ?? []));
      cursor = res.has_more ? res.next_cursor : null;
    } while (cursor);
    return children;
  }
  async function uploadedVideoItem(block, url) {
    const caption = captionText(block).trim();
    if (url && !skipVideos) {
      try {
        const src = await downloadVideo(url, block);
        if (src) {
          const vItem = { type: "video", src, caption };
          const capRich = captionRich(block);
          if (capRich) vItem.captionRich = capRich;
          return vItem;
        }
      } catch {
        if (videoStats) videoStats.failed += 1;
        // 動画1件の失敗で全体を止めない。次回取り直し対象にはしない
        // （署名URL切れ等で毎回失敗し続けるのを避ける）。
      }
    }
    if (caption) {
      const capItem = { type: "text", style: "paragraph", text: caption };
      const capRich = captionRich(block);
      if (capRich) capItem.rich = capRich;
      return capItem;
    }
    return null;
  }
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
      const tabItem = { label: blockText(tab).trim(), icon: emojiIcon(tab.paragraph?.icon ?? tab.icon), items };
      const labelRich = blockRich(tab);
      if (labelRich) tabItem.labelRich = labelRich;
      out.push(tabItem);
    }
    return { type: "tabs", tabs: out };
  }
  async function collect(blockId, depth) {
    if (depth > maxDepth) return [];
    const items = [];
    for (const block of await listAll(blockId)) {
      if (block.type === "divider") { items.push({ type: "divider" }); continue; }
      if (block.type === "paragraph" && !blockText(block).trim()) {
        // 空段落は間として残す。改行だけの段落は改行の数だけ、
        // 子ブロック付きでも空き自体は落とさない。
        const breaks = (blockText(block).match(/\n/g) ?? []).length;
        for (let i = 0; i < Math.max(1, breaks); i += 1) items.push({ type: "spacer" });
        if (block.has_children && depth < maxDepth) {
          try { items.push(...await collect(block.id, depth + 1)); } catch { /* 子の取得失敗は無視 */ }
        }
        continue;
      }
      if (block.type === "image") {
        const url = skipImages ? null : imageBlockUrl(block);
        if (url) {
          try {
            const local = await download(url, imageDir, imageId(url, imgIndex), imageRel);
            if (local) {
              const imgItem = { type: "image", src: local, caption: captionText(block).trim() };
              const capRich = captionRich(block);
              if (capRich) imgItem.captionRich = capRich;
              const imgHref = imageHref(block);
              if (imgHref) imgItem.href = imgHref;
              items.push(imgItem);
              imgIndex += 1;
              continue;
            }
          } catch { /* 画像1件の失敗で全体を止めない */ }
        }
        const caption = captionText(block).trim();
        if (caption) {
          const capItem = { type: "text", style: "paragraph", text: caption };
          const capRich = captionRich(block);
          if (capRich) capItem.rich = capRich;
          items.push(capItem);
        }
        continue;
      }
      if (block.type === "tab" || block.type === "unsupported") {
        const tabs = await collectTabs(block, depth);
        if (tabs) { items.push(tabs); continue; }
        if (block.has_children && depth < maxDepth) {
          try { items.push(...await collect(block.id, depth + 1)); } catch { /* 子の取得失敗は無視 */ }
        }
        continue;
      }
      if (block.type === "callout") {
        let inner = [];
        if (block.has_children && depth < maxDepth) {
          try { inner = await collect(block.id, depth + 1); } catch { /* 子の取得失敗は無視 */ }
        }
        const text = blockText(block).trim();
        const iconFields = await calloutIconFields(block.callout?.icon);
        // 本文が空でもアイコンだけのコールアウトは残す（まる指定
        // 2026-12-20、アドカレ記事のカスタム絵文字がその例）。
        if (text || inner.length || iconFields.icon || iconFields.iconSrc) {
          items.push(withColor({ type: "callout", icon: iconFields.icon ?? null,
            ...(iconFields.iconSrc ? { iconSrc: iconFields.iconSrc } : {}),
            text, items: inner }, block));
        } else {
          // 中身もアイコンも無いコールアウトは、間としてだけ残す。
          items.push({ type: "spacer" });
        }
        continue;
      }
      if (block.type === "quote") {
        // 引用の中に入れたテキスト等は、引用の外へ平坦化せず
        // items として保持する（左バー・引用色の範囲に収める）。
        let inner = [];
        if (block.has_children && depth < maxDepth) {
          try { inner = await collect(block.id, depth + 1); } catch { /* 子の取得失敗は無視 */ }
        }
        const text = blockText(block).trim();
        if (text || inner.length) {
          const item = { type: "text", style: "quote", text };
          if (inner.length) item.items = inner;
          items.push(withColor(item, block));
        } else {
          items.push({ type: "spacer" });
        }
        continue;
      }
      if (block.type === "toggle" || block[block.type]?.is_toggleable) {
        let inner = [];
        if (block.has_children && depth < maxDepth) {
          try { inner = await collect(block.id, depth + 1); } catch { /* 子の取得失敗は無視 */ }
        }
        const text = blockText(block).trim();
        if (text || inner.length) {
          items.push(withColor({ type: "toggle", style: block.type, text, items: inner }, block));
        } else {
          items.push({ type: "spacer" });
        }
        continue;
      }
      if (block.type === "video") {
        if (block.video?.type === "external" && block.video.external?.url) {
          const vItem = { type: "video", src: block.video.external.url, caption: captionText(block).trim() };
          const capRich = captionRich(block);
          if (capRich) vItem.captionRich = capRich;
          items.push(vItem);
        } else if (block.video?.type === "file" && block.video.file?.url) {
          // Notionへアップロードした動画。署名URLは期限切れになるので
          // 同期時にダウンロードしてサイト内ファイルとして再生する。
          const item = await uploadedVideoItem(block, block.video.file.url);
          if (item) items.push(item);
        } else if (captionText(block).trim()) {
          items.push({ type: "text", style: "paragraph", text: captionText(block).trim() });
        }
        continue;
      }
      if (["embed", "bookmark", "link_preview", "audio", "file", "pdf"].includes(block.type)) {
        const v = block[block.type] ?? {};
        const fileUrl = v.type === "file" ? v.file?.url : null;
        if (fileUrl && videoExtFromUrl(fileUrl)) {
          const item = await uploadedVideoItem(block, fileUrl);
          if (item) items.push(item);
          continue;
        }
        const url = v.url ?? (v.type === "external" ? v.external?.url : null);
        if (url) {
          // 動画・ポスト埋め込みとして表示できるサービスは video として保存する
          // （表示側でも link から拾うので、既存JSONの再取得は不要）。
          const media = /(?:youtube\.com|youtu\.be|nicovideo\.jp|nico\.ms|vimeo\.com|open\.spotify\.com|soundcloud\.com|(?:x|twitter)\.com\/[^/]+\/status\/\d+)/i.test(url);
const capRich = captionRich(block);
          if (media) {
            const vItem = { type: "video", src: url, caption: captionText(block).trim() };
            if (capRich) vItem.captionRich = capRich;
            items.push(vItem);
          } else if (["bookmark", "link_preview"].includes(block.type)) {
            // Notionのカード表示に寄せる。メタデータが取れなければ
            // 従来の通常リンクのまま（キャプションがリンク文字）。
            const preview = skipImages && opts.skipLinkPreviews
              ? null : await (opts.fetchLinkPreview ?? fetchLinkPreview)(url);
            if (preview?.title || preview?.description || preview?.image) {
              const bItem = { type: "bookmark", src: url,
                text: captionText(block).trim(),
                title: preview.title || url,
                ...(preview.description ? { description: preview.description } : {}),
                ...(preview.icon ? { icon: preview.icon } : {}) };
              if (capRich) bItem.rich = capRich;
              if (preview.image && !skipImages) {
                try {
                  const local = await download(preview.image, imageDir,
                    imageId(preview.image, imgIndex), imageRel);
                  if (local) { bItem.image = local; imgIndex += 1; }
                } catch { /* サムネイル無しでカードだけ出す */ }
              }
              items.push(bItem);
            } else {
              const lItem = { type: "link", src: url, text: captionText(block).trim() };
              if (capRich) lItem.rich = capRich;
              items.push(lItem);
            }
          } else {
            const lItem = { type: "link", src: url, text: captionText(block).trim() };
            if (capRich) lItem.rich = capRich;
            items.push(lItem);
          }
        }
        continue;
      }
      if (block.type === "code") {
        const text = blockText(block);
        if (text.trim()) items.push({ type: "code", text, language: block.code?.language ?? "" });
        continue;
      }
      if (block.type === "equation") {
        const text = String(block.equation?.expression ?? "").trim();
        if (text) items.push({ type: "text", style: "equation", text });
        continue;
      }
      if (block.type === "to_do") {
        const text = blockText(block).trim();
        if (text) items.push(withColor({ type: "text", style: "to_do", text, checked: Boolean(block.to_do?.checked) }, block));
        else items.push({ type: "spacer" });
        if (block.has_children && depth < maxDepth) {
          try { items.push(...await collect(block.id, depth + 1)); } catch { /* 子の取得失敗は無視 */ }
        }
        continue;
      }
      if (block.type === "table") {
        const rows = [];
        const richRows = [];
        if (block.has_children && depth < maxDepth) {
          try {
            for (const row of await listAll(block.id)) {
              if (row.type !== "table_row") continue;
const cells = row.table_row?.cells ?? [];
              rows.push(cells.map((cell) =>
                (cell ?? []).map((t) => t.plain_text ?? "").join("").trim()));
              const richCells = cells.map((cell) => richSegments(cell));
              richRows.push(richCells.some(Boolean) ? richCells : null);
            }
          } catch { /* 表の取得失敗は無視 */ }
        }
        if (rows.length) {
          const tableItem = { type: "table", rows };
          if (richRows.some(Boolean)) tableItem.richRows = richRows;
          items.push(tableItem);
        }
        continue;
      }
      if (block.type === "child_page" || block.type === "child_database") {
        const title = String(block[block.type]?.title ?? "").trim();
        if (title) {
          const target = block.type === "child_page"
            ? linkTargets.get(normalizeNotionPageId(block.id) ?? "") : null;
          const item = { type: "text", style: block.type, text: title };
          if (target?.href) item.rich = [{ t: title, c: "default", href: target.href }];
          items.push(item);
        }
        continue;
      }
      if (block.type === "link_to_page") {
        const linkedId = normalizeNotionPageId(
          block.link_to_page?.page_id ?? block.link_to_page?.database_id);
        const target = linkedId ? linkTargets.get(linkedId) : null;
        if (target?.href && target.title) {
          items.push({ type: "text", style: "link_to_page", text: target.title,
            rich: [{ t: target.title, c: "default", href: target.href }] });
        }
        continue;
      }
      if (block.type === "synced_block") {
        if (block.has_children && depth < maxDepth) {
          try { items.push(...await collect(block.id, depth + 1)); } catch { /* 子の取得失敗は無視 */ }
        }
        continue;
      }
      if (block.type === "breadcrumb" || block.type === "table_of_contents") continue;
      if (block.type === "column_list" || block.type === "column") {
        // Notion のカラム配置を保持する（小さいアイコン左・文章右など）。
        // 平坦化すると画像が単独表示になって大きく見えてしまう。
        // 公式APIに画像自体の表示幅は無いが、column の width_ratio は取れる。
        if (block.has_children && depth < maxDepth) {
          try {
            if (block.type === "column") {
              const inner = await collect(block.id, depth + 1);
              const ratio = Number(block.column?.width_ratio);
              items.push({ type: "columns", columns: [
                { widthRatio: ratio > 0 && ratio < 1 ? ratio : null, items: inner },
              ] });
            } else {
              const columns = [];
              for (const col of await listAll(block.id)) {
                if (col.type !== "column") continue;
                const inner = col.has_children && depth + 1 < maxDepth
                  ? await collect(col.id, depth + 1) : [];
                const ratio = Number(col.column?.width_ratio);
                columns.push({ widthRatio: ratio > 0 && ratio < 1 ? ratio : null, items: inner });
              }
              if (columns.length) items.push({ type: "columns", columns });
              else items.push(...await collect(block.id, depth + 1));
            }
          } catch { /* 子の取得失敗は無視 */ }
        }
        continue;
      }
      const text = blockText(block).trim();
      if (text) items.push(withColor({ type: "text", style: block.type, text }, block));
      else if (["heading_1", "heading_2", "heading_3", "heading_4", "bulleted_list_item",
        "numbered_list_item"].includes(block.type)) {
        // 空の見出し・リストも間として残す。
        items.push({ type: "spacer" });
      }
      if (block.has_children && depth < maxDepth) {
        try { items.push(...await collect(block.id, depth + 1)); } catch { /* 子の取得失敗は無視 */ }
      }
    }
    const deduped = await dedupeDuplicateFlowImages(items, imageContentKey);
    return deduped.items;
  }
  // 画像の中身の同一判定。ローカルファイルは内容ハッシュ、
  // 合言葉付きの data URI は文字列そのもののハッシュで比べる。
  // ファイルが読めない場合（プロフィール用の仮パス等）は
  // src 文字列が同じものだけを重複とみなす。
  const imageKeyCache = new Map();
  async function imageContentKey(item) {
    const src = String(item.src ?? "");
    if (!src) return null;
    if (imageKeyCache.has(src)) return imageKeyCache.get(src);
    let key = `src:${src}`;
    if (src.startsWith("data:")) {
      key = `data:${createHash("sha256").update(src).digest("hex")}`;
    } else if (src.startsWith(`${imageRel}/`)) {
      try {
        const buf = await readFile(join(imageDir, src.slice(imageRel.length + 1)));
        key = `file:${createHash("sha256").update(buf).digest("hex")}`;
      } catch { /* 読めなければ src 判定のまま */ }
    }
    imageKeyCache.set(src, key);
    return key;
  }
  const flow = await collect(pageId, 0);
  if (truncated && typeof opts.onTruncate === "function") opts.onTruncate(calls);
  linkRelationIcons(flow, linkTargets, pageId);
  return flow;
}

async function fetchTalkFlow(pageId, listChildren, download, opts = {}) {
  return fetchPageFlow(pageId, { listChildren, download, ...opts });
}

function talkFlowText(items) {
  const parts = [];
  for (const item of items ?? []) {
    if (item.type === "text") {
      if (item.text) parts.push(item.text);
      const inner = talkFlowText(item.items);
      if (inner) parts.push(inner);
    } else if (item.type === "callout" || item.type === "toggle") {
      if (item.text) parts.push(item.text);
      const inner = talkFlowText(item.items);
      if (inner) parts.push(inner);
    } else if (item.type === "image" && item.caption) parts.push(item.caption);
    else if (item.type === "code" && item.text) parts.push(item.text);
    else if (item.type === "video" && item.caption) parts.push(item.caption);
    else if ((item.type === "link" || item.type === "bookmark") && item.text) parts.push(item.text);
    else if (item.type === "table") parts.push((item.rows ?? []).map((r) => r.join(" ")).join("\n"));
    else if (item.type === "tabs") {
      for (const tab of item.tabs ?? []) {
        const inner = talkFlowText(tab.items);
        if (inner) parts.push(inner);
      }
    } else if (item.type === "columns") {
      for (const col of item.columns ?? []) {
        const inner = talkFlowText(col.items);
        if (inner) parts.push(inner);
      }
    }
  }
  return parts.join("\n\n");
}

function talkFlowHas(items, type) {
  for (const item of items ?? []) {
    if (item.type === type) return true;
    if (Array.isArray(item.items) && talkFlowHas(item.items, type)) return true;
    if (item.type === "tabs" && (item.tabs ?? []).some((t) => talkFlowHas(t.items, type))) return true;
    if (item.type === "columns" && (item.columns ?? []).some((c) => talkFlowHas(c.items, type))) return true;
  }
  return false;
}

function imageBlockUrl(block) {
  const img = block?.image;
  if (!img) return null;
  if (img.type === "file") return img.file?.url ?? null;
  if (img.type === "external") return img.external?.url ?? null;
  return null;
}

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
      const local = await downloadImageTo(url, ON_THIS_DAY_DIR, item.id, "images/on-this-day", { maxDim: 640, quality: 80 });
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

async function loadSessionImageManifest() {
  try {
    const parsed = JSON.parse(await readFile(SESSION_IMAGE_MANIFEST, "utf-8"));
    if (parsed && typeof parsed === "object") {
      return { version: 1, images: parsed.images ?? {}, none: parsed.none ?? {} };
    }
  } catch {
  }
  return { version: 1, images: {}, none: {} };
}

function hashUrl(url) {
  return createHash("sha256").update(String(url)).digest("hex").slice(0, 16);
}

async function scanImageDir(dir) {
  const map = new Map();
  try {
    for (const f of await readdir(dir)) {
      const m = f.match(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[^.]+$/i);
      if (m) map.set(m[1], f);
    }
  } catch {
  }
  return map;
}

async function removeImageFiles(dir, id) {
  try {
    for (const f of await readdir(dir)) {
      if (f.startsWith(`${id}.`)) {
        try { await unlink(join(dir, f)); } catch { /* 既に無い等 */ }
      }
    }
  } catch { /* ディレクトリが無い場合は何もしない */ }
}

async function downloadSessionImages(items, recordCovers) {
  const nowIso = new Date().toISOString();
  const manifest = await loadSessionImageManifest();
  const onDisk = await scanImageDir(SESSIONS_DIR);
  await mkdir(SESSIONS_DIR, { recursive: true });

  // 合言葉付き記録はカバーを平文で置かない。以前の同期で残った
  // ファイルとマニフェストも消す。
  for (const item of items) {
    if (!item.locked) continue;
    await removeImageFiles(SESSIONS_DIR, item.id);
    await removeImageFiles(ON_THIS_DAY_DIR, item.id);
    delete manifest.images[item.id];
    if (item.display) {
      delete item.display.firstImageLocal;
      delete item.display.firstImageSource;
    }
  }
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
    if (item.display.firstImageLocal) {
      reused += 1;
      continue;
    }
    const entry = manifest.images[item.id] ?? null;
    const diskFile = onDisk.get(item.id) ?? null;
    const pageEdited = String(item.lastEdited || "");
    if (entry && diskFile && pageEdited <= String(entry.lastEdited || "")) {
      item.display.firstImageLocal = `images/sessions/${diskFile}`;
      item.display.firstImageSource = entry.source ?? null;
      kept += 1;
      continue;
    }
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
      if (entry && diskFile && entry.sourceHash && urlHash === entry.sourceHash) {
        item.display.firstImageLocal = `images/sessions/${diskFile}`;
        item.display.firstImageSource = entry.source ?? source;
        manifest.images[item.id] = { ...entry, lastEdited: pageEdited, updatedAt: nowIso };
        delete manifest.none[item.id];
        recheckedSame += 1;
        continue;
      }
      if (diskFile) {
        await removeImageFiles(SESSIONS_DIR, item.id);
        onDisk.delete(item.id);
      }
      const local = await downloadImageTo(url, SESSIONS_DIR, item.id, "images/sessions", { maxDim: 800, quality: 80 });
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

async function loadBodyManifest() {
  try {
    const parsed = JSON.parse(await readFile(BODY_MANIFEST, "utf-8"));
    if (parsed && typeof parsed === "object") {
      return { version: 1, pages: parsed.pages ?? {} };
    }
  } catch {
  }
  return { version: 1, pages: {} };
}

function planBodyFetches(candidates, manifest, cap = BODY_NEW_PER_SYNC) {
  const visible = (candidates ?? []).filter((c) => c && c.id && !c.locked);
  const edited = [];
  const stale = [];
  const fresh = [];
  let kept = 0;
  for (const c of visible) {
    const entry = manifest?.pages?.[c.id] ?? null;
    if (!entry) {
      fresh.push({ ...c, refetch: false });
    } else if (String(c.lastEdited || "") > String(entry.lastEdited || "")) {
      edited.push({ ...c, refetch: entry.flowVersion !== FLOW_VERSION });
    } else if (entry.flowVersion !== FLOW_VERSION) {
      stale.push({ ...c, refetch: true });
    } else {
      kept += 1;
    }
  }
  const byNewest = (a, b) => String(b.lastEdited || "").localeCompare(String(a.lastEdited || ""));
  // 外部URL化したページは旧本文画像を早く消すため最優先で取り直す。
  const byExternalThenNewest = (a, b) =>
    Number(Boolean(b.externalUrl)) - Number(Boolean(a.externalUrl)) || byNewest(a, b);
  edited.sort(byExternalThenNewest);
  stale.sort(byExternalThenNewest);
  fresh.sort(byExternalThenNewest);
  // 未取得（fresh）はDBごとにラウンドロビンする。従来は全DB混ぜて
  // 新しい順だったため、よその子のような件数の多いDBの古いページや、
  // 人物の残りがいつまでも後回しになった。残りの少ないDBから回すと
  // 人物のような小さいDBは先に揃い、大きいDBも毎回進む。
  const freshByDb = new Map();
  for (const c of fresh) {
    const db = c.db ?? "";
    if (!freshByDb.has(db)) freshByDb.set(db, []);
    freshByDb.get(db).push(c);
  }
  const freshQueues = [...freshByDb.values()]
    .sort((a, b) => a.length - b.length);
  const freshOrdered = [];
  for (let i = 0; freshOrdered.length < fresh.length; i += 1) {
    for (const q of freshQueues) if (q[i]) freshOrdered.push(q[i]);
  }
  // 外部URL化したページは旧本文画像を早く消すため、freshでも最優先。
  const freshSorted = [
    ...freshOrdered.filter((c) => c.externalUrl),
    ...freshOrdered.filter((c) => !c.externalUrl),
  ];
  // 形式の取り直し（stale）は最近編集されたページから。色指定の反映など、
  // まるが今見ているページから先に新形式になる。
  stale.sort(byExternalThenNewest);
  const priority = [...edited, ...stale]
    .sort((a, b) => Number(Boolean(b.externalUrl)) - Number(Boolean(a.externalUrl)));
  const need = [...priority, ...freshSorted];
  // 編集済み・形式取り直しが枠を全部使うと未取得が永遠に進まないため、
  // 未取得にも枠の半分を保証する（余れば互いに融通する）。
  const freshReserve = freshSorted.length && priority.length
    ? Math.min(freshSorted.length, Math.ceil(cap / 2)) : 0;
  const fetchPriority = priority.slice(0, Math.max(0, cap - freshReserve));
  const fetchFresh = freshSorted.slice(0, Math.max(0, cap - fetchPriority.length));
  const fetch = [...fetchPriority, ...fetchFresh,
    ...priority.slice(fetchPriority.length)].slice(0, cap);
  const fetchIds = new Set(fetch.map((c) => c.id));
  const countByDb = (list) => {
    const out = {};
    for (const c of list) out[c.db ?? ""] = (out[c.db ?? ""] ?? 0) + 1;
    return out;
  };
  return {
    fetch, kept,
    pending: Math.max(0, need.length - fetch.length),
    pendingByDb: countByDb(need.filter((c) => !fetchIds.has(c.id))),
    fetchByDb: countByDb(fetch),
    refetch: fetch.filter((c) => c.refetch).length,
    refetchPending: need.filter((c) => c.refetch && !fetchIds.has(c.id)).length,
    total: visible.length,
  };
}

function flowMediaLocals(items, out = []) {
  for (const item of items ?? []) {
    if ((item.type === "image" || item.type === "video") && item.src
        && String(item.src).startsWith("images/")) out.push(item.src);
    if (item.type === "bookmark" && item.image
        && String(item.image).startsWith("images/")) out.push(item.image);
    if (item.type === "callout" && item.iconSrc
        && String(item.iconSrc).startsWith("images/")) out.push(item.iconSrc);
    if (Array.isArray(item.items)) flowMediaLocals(item.items, out);
    if (item.type === "tabs") for (const t of item.tabs ?? []) flowMediaLocals(t.items, out);
    if (item.type === "columns") for (const c of item.columns ?? []) flowMediaLocals(c.items, out);
  }
  return out;
}

function flowImageLocals(items, out = []) {
  for (const item of items ?? []) {
    if (item.type === "image" && item.src) out.push(item.src);
    if (Array.isArray(item.items)) flowImageLocals(item.items, out);
    if (item.type === "tabs") for (const t of item.tabs ?? []) flowImageLocals(t.items, out);
    if (item.type === "columns") for (const c of item.columns ?? []) flowImageLocals(c.items, out);
  }
  return out;
}

// ---- MEMO・ILLUST・MOVIE カバーと本文画像の照合 ----
// 詳細ページ左カラムの代表画像（カバー）が本文のどの画像と同じ絵かを、
// ファイル名ではなく画像の内容で判定して display.coverBodySrc に記録する。
// カバーは <pageId>.webp、本文画像は <pageId>-<URLハッシュ>.webp で、
// 名前からは同一判定できない。本文1枚目がカバーとは限らないページ
// （例「PGSTパロ🥂💚🐦‍⬛」は1枚目が参考GIF、2枚目が本絵）では、
// 推測で1枚目を左へ移すと左と本文で絵が重なって見える。
const COVER_MATCH_MAX_DIFF = 10; // 24x24 RGB の平均絶対差（0-255）
async function imageFingerprint(rel, cache, siteDir) {
  if (cache.has(rel)) return cache.get(rel);
  let fp = null;
  const sharp = await loadSharp();
  if (sharp && rel && !/^data:/i.test(rel)) {
    try {
      const buf = await readFile(join(siteDir ?? join(__dirname, "..", "site"), rel));
      const meta = await sharp(buf, { failOn: "none" }).metadata();
      const pixels = await sharp(buf, { failOn: "none", animated: false })
        .rotate()
        .resize(24, 24, { fit: "fill" })
        .flatten({ background: "#ffffff" })
        .removeAlpha()
        .raw()
        .toBuffer();
      if (pixels.length === 24 * 24 * 3 && meta.width && meta.height) {
        fp = { pixels, ratio: meta.width / meta.height };
      }
    } catch { fp = null; }
  }
  cache.set(rel, fp);
  return fp;
}
function fingerprintDiff(a, b) {
  if (!a || !b) return Infinity;
  if (Math.abs(a.ratio - b.ratio) / Math.max(a.ratio, b.ratio) > 0.02) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.pixels.length; i++) sum += Math.abs(a.pixels[i] - b.pixels[i]);
  return sum / a.pixels.length;
}
async function applyMemoCoverBodyMatch(items, opts = {}) {
  const detailDir = opts.detailDir ?? join(DETAIL_DIR, "memos");
  const cache = new Map();
  const targets = (items ?? []).filter((item) => {
    const d = item.display ?? {};
    // MEMO・MOVIE も対象。本文画像は本文中の位置のまま出すため、
    // カバーが本文の絵と同じなら左へ重複表示しない判定に使う。
    return d.coverLocal && !item.locked
      && !item.externalUrl && !d.externalUrl;
  });
  let matched = 0, checked = 0, index = 0;
  async function worker() {
    for (;;) {
      const item = targets[index];
      index += 1;
      if (!item) return;
      const d = item.display;
      // 照合済みであることを空文字で示す（サイト側は推測に頼らない）。
      d.coverBodySrc = "";
      let flow = null;
      try {
        flow = JSON.parse(await readFile(join(detailDir, `${item.id}.json`), "utf-8"))?.flow ?? null;
      } catch { continue; } // 本文未取得。次回同期で照合する。
      const bodySrcs = [...new Set(flowImageLocals(flow))];
      if (!bodySrcs.length) continue;
      const coverFp = await imageFingerprint(d.coverLocal, cache, opts.siteDir);
      if (!coverFp) continue;
      checked += 1;
      let best = null;
      for (const src of bodySrcs) {
        const diff = fingerprintDiff(coverFp, await imageFingerprint(src, cache, opts.siteDir));
        if (diff <= COVER_MATCH_MAX_DIFF && (!best || diff < best.diff)) best = { src, diff };
      }
      if (best) {
        d.coverBodySrc = best.src;
        matched += 1;
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  console.log(`  → カバーと本文画像の照合：${checked} 件中 ${matched} 件が本文の絵と一致`);
  return { checked, matched, targets: targets.length };
}

// ---- MEMO/SS一覧の本文冒頭（excerpt） ----
// 一覧カードに本文冒頭3行を出すため（2026-12-30 まる決定 S案）、
// 詳細flowの冒頭テキストを display.excerpt へ入れる。鍵付き・
// ワンクッション（ネタバレ／NSFW）は一覧に本文を出さないので
// 生成しない（鍵／警告画像表示になる）。タブブロックの中も、
// ワンクッションでなければ拾ってよい（2026-12-30 まる追加希望）。
// ただしラベル自体がネタバレ／NSFW等を示す伏せタブの中は拾わない。
// トグル・カラムの中は従来通り拾わない。
const MEMO_EXCERPT_HIDDEN_TAB_RE = /ネタバレ|NSFW|R-?18|伏せ|閲覧注意/i;
function memoExcerptFromFlow(flow, title = "") {
  const parts = [];
  const walk = (items) => {
    for (const item of items ?? []) {
      if (parts.join(" ").length >= 160) return;
      if (!item) continue;
      if (item.type === "tabs") {
        for (const tab of item.tabs ?? []) {
          if (MEMO_EXCERPT_HIDDEN_TAB_RE.test(String(tab.label ?? ""))) continue;
          walk(tab.items);
          if (parts.join(" ").length >= 160) return;
        }
        continue;
      }
      if (item.type !== "text" && item.type !== "callout") continue;
      if (/^heading/.test(String(item.style ?? ""))) continue;
      const text = String(item.text ?? "").replace(/\s+/g, " ").trim();
      if (!text || text === String(title).trim()) continue;
      parts.push(text);
    }
  };
  walk(flow);
  return parts.join(" ").slice(0, 160).trim();
}
async function applyMemoExcerpts(items, opts = {}) {
  const detailDir = opts.detailDir ?? join(DETAIL_DIR, "memos");
  let done = 0, targets = 0;
  for (const item of items ?? []) {
    const d = item.display ?? (item.display = {});
    delete d.excerpt;
    if (item.locked || item.cushion || d.isImage || d.isVideo) continue;
    targets += 1;
    let flow = null;
    try {
      flow = JSON.parse(await readFile(join(detailDir, `${item.id}.json`), "utf-8"))?.flow ?? null;
    } catch { continue; } // 本文未取得。次回同期で入る。
    const excerpt = memoExcerptFromFlow(flow, d.title);
    if (excerpt) { d.excerpt = excerpt; done += 1; }
  }
  console.log(`  → MEMO/SS本文冒頭：${targets} 件中 ${done} 件`);
  return { done, targets };
}

async function pruneDetailFiles(visibleIds, manifest) {
  let pruned = 0;
  for (const id of Object.keys(manifest.pages)) {
    if (!visibleIds.has(id)) {
      delete manifest.pages[id];
      pruned += 1;
    }
  }
  const uuidRe = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/i;
  for (const db of DETAIL_DBS) {
    const dir = join(DETAIL_DIR, db);
    let files = [];
    try { files = await readdir(dir); } catch { continue; }
    for (const f of files) {
      const m = f.match(uuidRe);
      if (m && !visibleIds.has(m[1])) {
        try { await unlink(join(dir, f)); pruned += 1; } catch { /* 既に無い等 */ }
      }
    }
  }
  let images = [];
  try { images = await readdir(DETAIL_IMAGES_DIR); } catch { /* 無ければ何もしない */ }
  const imgRe = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-/i;
  for (const f of images) {
    const m = f.match(imgRe);
    if (m && !visibleIds.has(m[1])) {
      try { await unlink(join(DETAIL_IMAGES_DIR, f)); pruned += 1; } catch { /* 既に無い等 */ }
    }
  }
  return pruned;
}

// コールアウトアイコンはページ間で共有する1ファイルなので、
// ページ単位の旧画像掃除では消さない（他ページ・TALK・プロフィールが
// 同じアイコンを参照している可能性がある。孤児は数KB程度）。
function isCalloutIconLocal(local) {
  return String(local ?? "").startsWith("images/sessions/callout-icons/");
}

async function fetchPageBodies(candidates, fetchFlow = null, opts = {}) {
  const manifest = await loadBodyManifest();
  const visible = (candidates ?? []).filter((c) => c && c.id && !c.locked);
  const encryptedCandidates = (candidates ?? []).filter((c) => c && c.id && c.locked && c.password
    && (c.db === "memos" || c.db === "records"));
  const visibleIds = new Set([...visible, ...encryptedCandidates].map((c) => c.id));
  const pruned = await pruneDetailFiles(visibleIds, manifest);
  const plan = planBodyFetches(visible, manifest);
  await mkdir(DATA_DIR, { recursive: true });
  await mkdir(DETAIL_IMAGES_DIR, { recursive: true });
  for (const db of DETAIL_DBS) await mkdir(join(DETAIL_DIR, db), { recursive: true });

  let fetched = 0;
  let refetched = 0;
  let failed = 0;
  const videoBudget = { files: 0, bytes: 0 };
  const videoStats = newVideoStats();
  for (const c of plan.fetch) {
    try {
      const deferredBefore = videoStats.deferred;
      const flow = fetchFlow
        ? await fetchFlow(c)
        : await fetchPageFlow(c.id, {
          imageDir: DETAIL_IMAGES_DIR,
          imageRel: "images/sessions/detail",
          imageId: (url) => `${c.id}-${hashUrl(url)}`,
          maxDepth: 6,
          maxCalls: DETAIL_MAX_CALLS,
          onTruncate: (calls) => console.warn(
            `  ⚠ 本文が大きすぎて取得を打ち切りました（${calls}回）: ${c.id} (${c.db})`),
          skipImages: Boolean(c.externalUrl),
          skipLinkPreviews: Boolean(c.externalUrl),
          // 外部URLページの動画は取り込まない。ワンクッション内は
          // 警告画像クリック後に再生できるよう取り込む。
          skipVideos: Boolean(c.externalUrl),
          videoBudget, videoStats,
          linkTargets: opts.linkTargets,
        });
      const images = flowMediaLocals(flow);
      // 同期予算で動画を見送ったページは、次回同期で取り直せるよう
      // 旧flowVersionのまま記録する。
      const flowVersion = videoStats.deferred > deferredBefore
        ? FLOW_VERSION - 1 : FLOW_VERSION;
      const detail = {
        id: c.id, db: c.db, lastEdited: c.lastEdited ?? null,
        fetchedAt: new Date().toISOString(), flowVersion, flow,
      };
      await writeFile(join(DETAIL_DIR, c.db, `${c.id}.json`), JSON.stringify(detail), "utf-8");
      const oldImages = manifest.pages[c.id]?.images ?? [];
      for (const local of oldImages) {
        if (!images.includes(local) && !isCalloutIconLocal(local)) {
          try { await unlink(join(__dirname, "..", "site", local)); } catch { /* 既に無い等 */ }
        }
      }
      manifest.pages[c.id] = {
        db: c.db, lastEdited: c.lastEdited ?? null,
        fetchedAt: detail.fetchedAt, flowVersion: detail.flowVersion, images,
      };
      fetched += 1;
      if (c.refetch) refetched += 1;
    } catch (err) {
      failed += 1;
      console.warn(`  ⚠ 本文の取得に失敗しました（次の同期で再試行）: ${c.id} (${c.db}) ${err.message}`);
    }
    await sleep(250);
  }

  // 保存済み本文にもアイコン自動リンクと重複画像の除去を適用する。
  // 照合条件を直しても FLOW_VERSION を上げて全件取り直す
  // （300件/同期の段階再取得）まで反映されないため、キャッシュ済み
  // flow へその場で適用して書き戻す。既に href がある画像・同名複数・
  // 自分自身は linkRelationIcons 側で触らないので、毎同期実行しても
  // 増えるのは未リンク分だけ。重複除去は中身が完全に同じ画像だけが
  // 対象で、合言葉付き（visible に含まれない）本文には触らない。
  {
    const fetchedIds = new Set(plan.fetch.map((c) => c.id));
    const linkTargets = opts.linkTargets instanceof Map ? opts.linkTargets : new Map();
    let relinkedPages = 0;
    let relinkedIcons = 0;
    let dedupedPages = 0;
    let dedupedImages = 0;
    const fileKeyCache = new Map();
    const cachedImageKey = async (item) => {
      const src = String(item.src ?? "");
      if (!src) return null;
      if (fileKeyCache.has(src)) return fileKeyCache.get(src);
      let key = `src:${src}`;
      if (src.startsWith("images/")) {
        try {
          const buf = await readFile(join(__dirname, "..", "site", src));
          key = `file:${createHash("sha256").update(buf).digest("hex")}`;
        } catch { /* 読めなければ src 判定のまま */ }
      }
      fileKeyCache.set(src, key);
      return key;
    };
    for (const c of visible) {
      if (fetchedIds.has(c.id) || !manifest.pages[c.id]) continue;
      const path = join(DETAIL_DIR, c.db, `${c.id}.json`);
      let detail = null;
      try {
        detail = JSON.parse(await readFile(path, "utf-8"));
      } catch { continue; }
      if (!Array.isArray(detail?.flow)) continue;
      const beforeImages = flowMediaLocals(detail.flow);
      const deduped = await dedupeDuplicateFlowImages(
        detail.flow, cachedImageKey, { recursive: true });
      detail.flow = deduped.items;
      const added = linkTargets.size
        ? linkRelationIcons(detail.flow, linkTargets, c.id) : 0;
      if (!added && !deduped.removed) continue;
      try {
        await writeFile(path, JSON.stringify(detail), "utf-8");
        if (added) {
          relinkedPages += 1;
          relinkedIcons += added;
        }
        if (deduped.removed) {
          dedupedPages += 1;
          dedupedImages += deduped.removed;
          const afterImages = flowMediaLocals(detail.flow);
          manifest.pages[c.id] = {
            ...manifest.pages[c.id], images: afterImages,
          };
          // 参照が消えた重複ファイルは、このページ専用の本文画像
          // （ファイル名がページID始まり）だけ消す。
          for (const local of beforeImages) {
            if (afterImages.includes(local) || isCalloutIconLocal(local)) continue;
            if (!local.startsWith(`images/sessions/detail/${c.id}-`)) continue;
            try { await unlink(join(__dirname, "..", "site", local)); } catch { /* 無ければよい */ }
          }
        }
      } catch { /* 書き戻し失敗は次回同期で再試行 */ }
    }
    if (relinkedIcons) {
      console.log(`  → 保存済み本文のアイコン自動リンク：${relinkedPages} ページに ${relinkedIcons} 件追加・整理`);
    }
    if (dedupedImages) {
      console.log(`  → 保存済み本文の重複画像を除去：${dedupedPages} ページで ${dedupedImages} 枚`);
    }
  }

  // シナリオログ（合言葉制）: 本文の取得可否と独立に、詳細JSONへ
  // 暗号文だけを載せる。ファイル差し替え（指紋）かページ編集
  // （パスワード変更含む）で取り直し、それ以外は旧暗号文を残して
  // 毎同期の無駄な差分を作らない。ログ削除・パスワード削除時は消す。
  for (const c of visible) {
    if (c.db !== "records") continue;
    const path = join(DETAIL_DIR, c.db, `${c.id}.json`);
    let detail = null;
    try { detail = JSON.parse(await readFile(path, "utf-8")); } catch { /* 未取得 */ }
    const entry = manifest.pages[c.id] ?? {};
    if (!c.log) {
      if (detail?.logEncrypted) {
        delete detail.logEncrypted;
        try { await writeFile(path, JSON.stringify(detail), "utf-8"); } catch { /* 次回再試行 */ }
      }
      if (entry.logHash || entry.logEdited) {
        const { logHash, logEdited, ...rest } = entry;
        manifest.pages[c.id] = rest;
      }
      continue;
    }
    const fp = logFingerprint(c.log);
    if (detail?.logEncrypted && entry.logHash === fp && entry.logEdited === (c.lastEdited ?? null)) continue;
    const logEncrypted = await fetchScenarioLogEncrypted(c.log);
    if (!logEncrypted) continue; // 失敗時は旧暗号文を残す
    detail = detail ?? { id: c.id, db: c.db, lastEdited: c.lastEdited ?? null,
      fetchedAt: new Date().toISOString(), flowVersion: FLOW_VERSION, flow: [] };
    detail.logEncrypted = logEncrypted;
    try {
      await writeFile(path, JSON.stringify(detail), "utf-8");
      manifest.pages[c.id] = { ...entry, db: c.db,
        lastEdited: entry.lastEdited ?? c.lastEdited ?? null,
        fetchedAt: entry.fetchedAt ?? detail.fetchedAt,
        flowVersion: entry.flowVersion ?? FLOW_VERSION,
        images: entry.images ?? [], logHash: fp, logEdited: c.lastEdited ?? null };
    } catch (err) {
      console.warn(`  ⚠ シナリオログ暗号文の保存に失敗しました: ${c.id} ${err.message}`);
    }
  }

  let encryptedDone = 0;
  for (const c of encryptedCandidates) {
    try {
      const flow = fetchFlow ? await fetchFlow(c)
        : await fetchEncryptedFlow(c.id, { skipImages: Boolean(c.externalUrl), skipLinkPreviews: Boolean(c.externalUrl),
            linkTargets: opts.linkTargets });
      let cover = "";
      if (c.coverUrl && !c.externalUrl) {
        try { cover = await downloadEncryptedImage(c.coverUrl); } catch { /* カバー無しで続行 */ }
      }
      // 合言葉付き記録は本来のdisplay（タイトル・GM/PL等）も暗号文へ。
      const logEncrypted = c.log ? await fetchScenarioLogEncrypted(c.log) : null;
      const encrypted = await encryptPayload(c.password,
        { flow, cover, ...(c.lockedDisplay ? { display: c.lockedDisplay } : {}),
          ...(logEncrypted ? { logEncrypted } : {}) });
      await writeFile(join(DETAIL_DIR, c.db, `${c.id}.json`), JSON.stringify({
        id: c.id, db: c.db, lastEdited: c.lastEdited ?? null,
        fetchedAt: new Date().toISOString(), flowVersion: FLOW_VERSION, encrypted,
      }), "utf-8");
      for (const local of manifest.pages[c.id]?.images ?? []) {
        if (isCalloutIconLocal(local)) continue;
        try { await unlink(join(__dirname, "..", "site", local)); } catch { /* 無ければよい */ }
      }
      try {
        for (const f of await readdir(DETAIL_IMAGES_DIR)) {
          if (f.startsWith(`${c.id}-`)) await unlink(join(DETAIL_IMAGES_DIR, f));
        }
      } catch { /* 画像 dir 無し等 */ }
      // 合言葉付き記録のカバー平文（SESSION一覧／ON THIS DAY用）が
      // 以前の同期で残っていたら消す。
      if (c.db === "records") {
        await removeImageFiles(SESSIONS_DIR, c.id);
        await removeImageFiles(ON_THIS_DAY_DIR, c.id);
      }
      if (c.db === "memos") await removeImageFiles(MEMOS_DIR, c.id);
      manifest.pages[c.id] = { db: c.db, lastEdited: c.lastEdited ?? null,
        fetchedAt: new Date().toISOString(), flowVersion: FLOW_VERSION, images: [], encrypted: true };
      encryptedDone += 1;
    } catch (err) {
      failed += 1;
      // 合言葉付きは、取得に失敗しても旧い平文詳細・画像を残さない
      // （タイトル等が漏れるため。次回同期で暗号文を作り直す）。
      try { await unlink(join(DETAIL_DIR, c.db, `${c.id}.json`)); } catch { /* 無ければよい */ }
      for (const local of manifest.pages[c.id]?.images ?? []) {
        if (isCalloutIconLocal(local)) continue;
        try { await unlink(join(__dirname, "..", "site", local)); } catch { /* 無ければよい */ }
      }
      try {
        for (const f of await readdir(DETAIL_IMAGES_DIR)) {
          if (f.startsWith(`${c.id}-`)) await unlink(join(DETAIL_IMAGES_DIR, f));
        }
      } catch { /* 画像 dir 無し等 */ }
      if (manifest.pages[c.id]) manifest.pages[c.id] = {
        ...manifest.pages[c.id], images: [], encrypted: true,
      };
      if (c.db === "records") {
        await removeImageFiles(SESSIONS_DIR, c.id);
        await removeImageFiles(ON_THIS_DAY_DIR, c.id);
      }
      if (c.db === "memos") await removeImageFiles(MEMOS_DIR, c.id);
      console.warn(`  ⚠ 暗号化本文の取得に失敗しました（次の同期で再試行）: ${c.id} (${c.db}) ${err.message}`);
    }
    await sleep(250);
  }

  logVideoStats("詳細ページ", videoStats);
  await writeFile(BODY_MANIFEST, JSON.stringify(manifest, null, 2), "utf-8");
  const stats = {
    total: plan.total, fetched, refetched, kept: plan.kept,
    pending: plan.pending, pendingByDb: plan.pendingByDb,
    fetchByDb: plan.fetchByDb, refetchPending: plan.refetchPending,
    failed, pruned, encrypted: encryptedDone,
    stored: Object.keys(manifest.pages).length,
  };
  console.log(
    `  → 詳細ページの本文：今回取得 ${fetched} 件（うち形式の取り直し ${refetched} 件、取り直し待ち ${plan.refetchPending} 件）、変更なしで使い回し ${plan.kept} 件、今回見送り ${plan.pending} 件、失敗 ${failed} 件、非表示化で削除 ${pruned} 件（保存済み ${stats.stored} / 全 ${plan.total} 件）`
  );
  return stats;
}

const CHILD_ROW_CAP = 60;
function childRowDate(v) { return String(v ?? "").slice(0, 10); }
function buildPcChildRows(itemsByDb, songVideoById = new Map()) {
  const byPc = new Map();
  const bucket = (pcId) => {
    if (!byPc.has(pcId)) byPc.set(pcId, { "文": [], "絵": [], "曲": [], "記録": [], "同卓者": [], "動画": [], "パロ": [] });
    return byPc.get(pcId);
  };
  const rel = (item, name) => {
    const v = item?.properties?.[name];
    return Array.isArray(v) ? v : [];
  };
  const visible = (key) => (itemsByDb?.[key] ?? []).filter((i) => i
    && (!i.locked || key === "talk" || key === "memos" || key === "records"));
  const pcById = new Map(visible("pc").map((i) => [i.id, i.display ?? {}]));
  const pcIcon = (id) => { const d = pcById.get(id) ?? {}; return d.iconImage || d.heroImage || d.coverLocal || ""; };
  for (const it of visible("talk")) {
    const d = it.display ?? {};
    const text = String(d.text ?? "").split("\n").map((x) => x.trim()).find(Boolean) ?? "";
    for (const pcId of rel(it, "ᴘᴄ")) bucket(pcId)["文"].push({
      t: it.locked ? "" : text.slice(0, 80), d: childRowDate(d.date), sub: d.genre ?? "", k: "talk",
      ...(it.cushion ? { cushion: 1 } : {}),
      ...(d.warningImage ? { wimg: d.warningImage } : {}),
      ...(it.locked ? { locked: 1, id: it.id, enc: it.encrypted ?? null, ...(d.hint ? { hint: d.hint } : {}) } : {}),
      ...(d.genreColor ? { gc: d.genreColor } : {}),
      ...(Array.isArray(d.pc) && d.pc.length ? {
        pci: d.pc,
        pcn: d.pc.map((id) => pcById.get(id)?.title ?? ""),
        picon: d.pc.map(pcIcon),
        pccol: d.pc.map((id) => pcById.get(id)?.color ?? ""),
      } : {}),
      ...(!it.locked && d.memory !== "" && d.memory != null ? { mem: String(d.memory) } : {}),
      ...(!it.locked && Array.isArray(d.flow) && d.flow.length ? { flow: d.flow } : {}),
    });
  }
  for (const it of visible("memos")) {
    const d = it.display ?? {};
    const label = d.isVideo ? "動画" : d.isImage ? "絵" : "文";
    for (const pcId of rel(it, "ᴘᴄ")) bucket(pcId)[label].push({
      t: d.title ?? "", d: childRowDate(d.date), href: `#memos/${it.id}`, k: "memo",
      ...(it.cushion ? { cushion: 1 } : {}),
      ...(it.locked ? { locked: 1 } : {}),
      // 警告画像があるワンクッション／鍵付きは、サムネイルに警告画像を
      // 使うため wimg を付け、元画像（img）は行に入れない（漏れ防止）。
      ...((it.cushion || it.locked) && d.warningImage ? { wimg: d.warningImage } : {}),
      ...(d.updatedLabel !== "" && d.updatedLabel != null ? { upd: String(d.updatedLabel) } : {}),
      ...(Array.isArray(d.type) && d.type.length ? { typ: d.type, typc: d.typeColors ?? [] } : {}),
      ...(!it.locked && d.coverLocal && !(it.cushion && d.warningImage) ? { img: d.coverLocal } : {}),
      ...(d.imageCount > 1 ? { sub: `#${d.imageCount}` } : {}),
    });
  }
  for (const it of visible("imagesongs")) {
    const d = it.display ?? {};
    for (const pcId of rel(it, "PC")) bucket(pcId)["曲"].push({
      t: d.title ?? "", a: d.artist ?? "", cm: d.comment ?? "",
      ...(songVideoById.get(it.id) ? { v: songVideoById.get(it.id) } : {}),
    });
  }
  // タグは立ち絵右側にまとめて出すので、本文パネル用には作らない。
  const otherName = new Map(visible("others-children").map((i) => [i.id, i.display?.title ?? ""]));
  const coCount = new Map();
  for (const it of visible("records")) {
    const d = it.display ?? {};
    for (const pcId of rel(it, "自PCLIST")) {
      // 合言葉付き記録は日付だけ（タイトル・システム・立場・画像なし）。
      bucket(pcId)["記録"].push(it.locked ? {
        t: "", d: childRowDate(d.date), href: `#records/${it.id}`,
        locked: 1, id: it.id,
      } : {
        t: d.title ?? "", d: childRowDate(d.date), href: `#records/${it.id}`,
        sub: [d.role, d.system].filter(Boolean).join(" / "),
        sys: d.system ?? "", role: d.role ?? "",
        ...(d.firstImageLocal ? { img: d.firstImageLocal } : {}),
      });
      if (it.locked) continue; // 同卓者の集計にも入れない
      for (const oid of rel(it, "よその子LIST")) {
        const key = `${pcId}\n${oid}`;
        coCount.set(key, (coCount.get(key) ?? 0) + 1);
      }
    }
  }
  for (const [key, n] of coCount) {
    const [pcId, oid] = key.split("\n");
    const name = otherName.get(oid);
    if (name) bucket(pcId)["同卓者"].push({ t: name, sub: n > 1 ? `${n}回` : "", href: `#others-children/${oid}`, _n: n });
  }
  for (const it of visible("parodies")) {
    const d = it.display ?? {};
    const sub = ["Fate/Grand Order", "ポケットモンスター", "Limbus Company", "Other"]
      .map((k) => it.properties?.[k]).filter(Boolean).join(" / ");
    for (const pcId of rel(it, "PC")) bucket(pcId)["パロ"].push({ t: d.title ?? "", sub });
  }
  for (const rows of byPc.values()) {
    for (const label of Object.keys(rows)) {
      rows[label].sort((a, b) => (b._n ?? 0) - (a._n ?? 0)
        || String(b.d ?? "").localeCompare(String(a.d ?? ""))
        || String(a.t ?? "").localeCompare(String(b.t ?? ""), "ja"));
      rows[label] = rows[label].slice(0, CHILD_ROW_CAP)
        .map(({ _n, ...row }) => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== "" && v != null)));
    }
  }
  return byPc;
}

function embedChildRowsInFlow(flow, rowsByLabel) {
  const walk = (items, label) => (items ?? []).flatMap((item) => {
    if (item.type === "tabs") {
      return [{ ...item, tabs: (item.tabs ?? []).map((t) => ({ ...t, items: walk(t.items, String(t.label ?? "").trim()) })) }];
    }
    if (item.type === "columns") {
      return [{ ...item, columns: (item.columns ?? []).map((c) => ({ ...c, items: walk(c.items, label) })) }];
    }
    if (Array.isArray(item.items)) return [{ ...item, items: walk(item.items, label) }];
    const isPlaceholder = item.type === "childdb" || item.type === "child_database"
      || (item.type === "text" && item.style === "child_database");
    if (isPlaceholder && label === "タグ") return [];
    if (isPlaceholder && label && rowsByLabel && label in rowsByLabel) {
      const rows = rowsByLabel[label];
      return rows.length ? [{ type: "childdb", label, rows }] : [];
    }
    return [item];
  });
  return walk(flow, null);
}

// イメソン本文から動画URLを1件拾う。video ブロックを優先し、
// 無ければ embed/bookmark 等の link ブロックを使う。
function extractSongVideoUrl(flow) {
  let firstLink = "";
  const walk = (items) => {
    for (const item of items ?? []) {
      if (item.type === "video" && item.src) return item.src;
      if (item.type === "link" && item.src && !firstLink) firstLink = item.src;
      const found = walk(item.items)
        || (item.tabs ?? []).map((t) => walk(t.items)).find(Boolean)
        || (item.columns ?? []).map((c) => walk(c.items)).find(Boolean);
      if (found) return found;
    }
    return "";
  };
  return walk(flow) || firstLink;
}

// 本文に欄が無くても DB 紐づけから生やすパネル（段階1：文・絵・動画、
// 段階2：曲・記録・同卓者・パロ。まる承認 2026-12-15）。
// 行は buildPcChildRows が既に計算済みのものを使うため、追加の
// Notion 取得は増えない。childRows は欄が無い PC の詳細 JSON に
// だけ残るので、容量増はその分だけ。
// 本文プレースホルダへ埋め込めたラベルは除き、残りの行だけを
// 詳細 JSON の childRows に残して表示側（pcUnifiedBodyHtml）が拾う。
// 表示側でも「本文にそのセクションがあれば生やさない」と二重に防ぐ。
const PC_GENERATED_PANEL_LABELS = ["文", "絵", "曲", "記録", "同卓者", "動画", "パロ"];
function flowChildDbLabels(flow) {
  const labels = new Set();
  const walk = (items) => {
    for (const item of items ?? []) {
      if (item?.type === "childdb" && item.label) labels.add(String(item.label).trim());
      walk(item?.items);
      for (const t of item?.tabs ?? []) walk(t.items);
      for (const c of item?.columns ?? []) walk(c.items);
    }
  };
  walk(flow);
  return labels;
}
function generatedChildRows(flow, rowsByLabel) {
  const embedded = flowChildDbLabels(flow);
  const out = {};
  for (const label of PC_GENERATED_PANEL_LABELS) {
    const rows = rowsByLabel?.[label] ?? [];
    if (!embedded.has(label) && rows.length) out[label] = rows;
  }
  return out;
}

async function embedPcChildRows(itemsByDb, detailDir = DETAIL_DIR) {
  const songVideoById = new Map();
  try {
    for (const f of await readdir(join(detailDir, "imagesongs"))) {
      if (!f.endsWith(".json")) continue;
      try {
        const detail = JSON.parse(await readFile(join(detailDir, "imagesongs", f), "utf-8"));
        const url = extractSongVideoUrl(detail.flow);
        if (url) songVideoById.set(detail.id ?? f.slice(0, -5), url);
      } catch { /* 壊れた詳細は無視 */ }
    }
  } catch { /* イメソン本文がまだ無い */ }
  const byPc = buildPcChildRows(itemsByDb, songVideoById);
  const dir = join(detailDir, "pc");
  let files = [];
  try { files = await readdir(dir); } catch { return { files: 0, rows: 0 }; }
  let done = 0, rowTotal = 0, generatedFiles = 0, generatedRows = 0;
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    try {
      const path = join(dir, f);
      const detail = JSON.parse(await readFile(path, "utf-8"));
      const rowsByLabel = byPc.get(detail.id) ?? {};
      detail.flow = embedChildRowsInFlow(detail.flow, rowsByLabel);
      // 本文に欄が無い欄は childRows に残し、表示側で生やす。
      // 毎回作り直すので、紐づけが消えたら古い行も残らない。
      const generated = generatedChildRows(detail.flow, rowsByLabel);
      if (Object.keys(generated).length) {
        detail.childRows = generated;
        generatedFiles += 1;
        generatedRows += Object.values(generated).reduce((n, r) => n + r.length, 0);
      } else {
        delete detail.childRows;
      }
      await writeFile(path, JSON.stringify(detail), "utf-8");
      done += 1;
      rowTotal += Object.values(rowsByLabel).reduce((n, r) => n + r.length, 0);
    } catch (err) {
      console.warn(`  ⚠ PC パネルの埋め込みに失敗しました: ${f} ${err.message}`);
    }
  }
  console.log(`  → PC 詳細パネル（文/絵/曲/記録/同卓者/動画/パロ）：${done} 件の詳細に計 ${rowTotal} 行を埋め込みました（うち本文に欄が無い欄 ${generatedFiles} 件・${generatedRows} 行は表示側で生やす用に childRows へ）`);
  return { files: done, rows: rowTotal, generatedFiles, generatedRows };
}

function pcStandingIllustration(flow) {
  const items = Array.isArray(flow) ? flow : [];
  const dataIdx = items.findIndex((it) => it.type === "tabs"
    && (it.tabs ?? []).some((t) => t.label === "情報")
    && (it.tabs ?? []).some((t) => t.label === "嗜好" || t.label === "他"));
  const eqIdx = items.findIndex((it, i) => i < 8 && it.type === "text" && it.style === "equation"
    && (/\\colorbox/.test(it.text ?? "") || /「/.test(it.text ?? "")));
  const limit = dataIdx >= 0 ? dataIdx : Math.min(items.length, 8);
  const numTab = items.find((it, i) => i > eqIdx && i < limit && it.type === "tabs"
    && (it.tabs ?? []).length >= 1
    && it.tabs.every((t) => /^[0-9]+$/.test(String(t.label ?? "").trim().normalize("NFKC"))
      && (t.items ?? []).filter((x) => x.type === "image" && x.src).length === 1
      && (t.items ?? []).every((x) => x.type === "image" || x.type === "spacer" || x.type === "divider")));
  if (numTab) return numTab.tabs[0].items.find((x) => x.type === "image").src;
  if (eqIdx >= 0) {
    const img = items.find((it, i) => i > eqIdx && i < limit && it.type === "image" && it.src);
    return img?.src ?? "";
  }
  if (dataIdx >= 0) {
    for (let i = dataIdx - 1; i >= 0; i -= 1) {
      if (items[i].type === "image" && items[i].src) return items[i].src;
      if (items[i].type !== "divider" && items[i].type !== "spacer"
        && !(items[i].type === "text" && /DATA/.test(String(items[i].text ?? "").normalize("NFKC")))) break;
    }
  }
  return "";
}

async function applyStandingIllustrations(pcItems, candidates) {
  let pcs = 0, images = 0;
  for (const item of pcItems ?? []) {
    if (item.locked) continue;
    item.display = item.display ?? {};
    delete item.display.standingImages;
    const urls = candidates?.get(item.id)?.standing ?? [];
    if (!urls.length) continue;
    const locals = [];
    for (const [i, url] of urls.entries()) {
      // 差し替え時は同じファイル名を上書きするため、URL に取得元
      // ハッシュを付けてブラウザ／CDN の古い画像キャッシュを避ける。
      // （2026-12-23 チフモチ: 同期で新しい立ち絵に置き換わっても
      // 同じ URL のため前までの画像が表示され続けた）
      const version = imageSourceHash(url);
      try {
        const local = await downloadImageTo(url, PC_ILLUST_DIR, `${item.id}-${i + 1}`, "images/sessions/illustrations", { maxDim: 1400, quality: 85, keepAlpha: true, trackSource: true, verifyOnBootstrap: true });
        if (local) locals.push(`${local}?v=${version}`);
      } catch (err) {
        console.warn(`  ⚠ 立ち絵用 画像取得に失敗しました: ${item.id} ${err.message}`);
        // 取得に失敗しても、既存の立ち絵ファイルがあれば本文推測へ
        // 落とさずそれを使う（次回同期で取り直す）。
        try {
          const existing = (await readdir(PC_ILLUST_DIR))
            .find((f) => f.startsWith(`${item.id}-${i + 1}.`) && f !== SOURCE_MANIFEST);
          if (existing) locals.push(`images/sessions/illustrations/${existing}?v=${version}`);
        } catch { /* 既存が無ければ従来どおり本文推測 */ }
      }
    }
    if (locals.length) {
      item.display.standingImages = locals;
      pcs += 1;
      images += locals.length;
    }
  }
  console.log(`  → 立ち絵用プロパティ：${pcs} 人・計 ${images} 枚`);
  return { pcs, images };
}


// PC詳細ステッカー（A案、まる承認 2026-12-17）。Notionプロパティ
// 「ステッカー用」（ファイル＆メディア）に登録された画像を、立ち絵の
// 足元右に透過形の白フチ付きで貼る。台詞は「ステッカー台詞」
// （テキスト、DISPLAY.pc の stickerLine）で、ホバー時だけ吹き出しに
// 出す。プロパティ自体が無い／未登録のPCでは何も出さないので、
// まるがプロパティを作る前でも同期・表示とも壊れない。
// 複数枚登録されていたら表示側でクリック切り替えする。
async function applyPcStickers(pcItems, candidates) {
  let pcs = 0, images = 0;
  for (const item of pcItems ?? []) {
    if (item.locked) continue;
    item.display = item.display ?? {};
    delete item.display.stickerImages;
    const urls = candidates?.get(item.id)?.sticker ?? [];
    if (!urls.length) { delete item.display.stickerLine; continue; }
    const locals = [];
    for (const [i, url] of urls.entries()) {
      try {
        const local = await downloadImageTo(url, PC_STICKER_DIR, `${item.id}-${i + 1}`, "images/sessions/stickers", { maxDim: 560, quality: 85, keepAlpha: true, trackSource: true, verifyOnBootstrap: true });
        if (local) locals.push(local);
      } catch (err) {
        console.warn(`  ⚠ ステッカー用 画像取得に失敗しました: ${item.id} ${err.message}`);
      }
    }
    if (locals.length) {
      item.display.stickerImages = locals;
      pcs += 1;
      images += locals.length;
    } else {
      delete item.display.stickerLine;
    }
  }
  console.log(`  → ステッカー用プロパティ：${pcs} 人・計 ${images} 枚`);
  return { pcs, images };
}

// 吹き出しフォント（A＋E10案、まる決定 2026-12-17）：PixelMplus10
// 太字を「ぽぴー＋登録済みステッカー台詞の全文字」でサブセットし、
// site/data/pixelmplus10-bold.woff2 へ生成する。台詞が増えても毎時
// 同期で追随する。元フォントは公式リポジトリから取得する
// （M+ FONT LICENSE、ライセンス文は docs/PixelMplus-LICENSE.txt）。
// 取得・生成に失敗したら前回のファイルを残し、同期全体は止めない。
// 未収録文字は表示側で DotGothic16 へフォールバックする。
const BUBBLE_FONT_URL =
  "https://raw.githubusercontent.com/itouhiro/PixelMplus/master/PixelMplus10-Bold.ttf";
async function buildBubbleFont(pcItems) {
  const chars = new Set("ぽぴー");
  for (const item of pcItems ?? []) {
    const line = item.display?.stickerLine;
    if (typeof line === "string") for (const ch of line) chars.add(ch);
  }
  // 英数字・基本記号も入れておく（台詞に混ざっても崩れないように）
  for (const ch of "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!?.,、。！？…・ー〜「」『』（）") chars.add(ch);
  const text = [...chars].join("");
  const res = await fetch(BUBBLE_FONT_URL);
  if (!res.ok) throw new Error(`PixelMplus10-Bold.ttf の取得に失敗: HTTP ${res.status}`);
  const ttf = Buffer.from(await res.arrayBuffer());
  const { default: subsetFont } = await import("subset-font");
  const woff2 = await subsetFont(ttf, text, { targetFormat: "woff2" });
  const outDir = join(__dirname, "..", "site", "data");
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "pixelmplus10-bold.woff2"), woff2);
  console.log(`  → 吹き出しフォント：${chars.size} 文字・${woff2.length} bytes`);
  return { chars: chars.size, bytes: woff2.length };
}

async function applyPcFaceIcons(pcItems, candidates) {
  let done = 0, none = 0;
  for (const item of pcItems ?? []) {
    if (item.locked) continue;
    item.display = item.display ?? {};
    delete item.display.iconImage;
    const url = candidates?.get(item.id)?.icon ?? null;
    if (!url) { none += 1; continue; }
    try {
      const local = await downloadImageTo(url, PC_FACE_ICONS_DIR, item.id, "images/sessions/pc-face-icons", { maxDim: 256, quality: 80, trackSource: true });
      if (local) { item.display.iconImage = local; done += 1; } else none += 1;
    } catch (err) {
      none += 1;
      console.warn(`  ⚠ PC アイコン取得に失敗しました: ${item.id} ${err.message}`);
    }
  }
  console.log(`  → PC アイコン画像：${done} 件、アイコン無し ${none} 件`);
  return { done, none };
}

// 同じ画像ファイル（同一ハッシュ）が多数の PC に付いている場合は
// 「No Image」等の共通プレースホルダとみなし、ヒーローから外して
// アイコンへ代替する（無ければヒーロー対象から外す）。
async function dropPlaceholderHeroImages(pcItems) {
  const hashOf = async (rel) => {
    try {
      const buf = await readFile(join(__dirname, "..", "site", String(rel).split("?")[0]));
      return createHash("sha256").update(buf).digest("hex");
    } catch { return ""; }
  };
  const groups = new Map();
  for (const item of pcItems ?? []) {
    const rel = item.display?.heroImage;
    if (!rel) continue;
    const h = await hashOf(rel);
    if (!h) continue;
    if (!groups.has(h)) groups.set(h, []);
    groups.get(h).push(item);
  }
  let dropped = 0;
  for (const [placeholderHash, items] of groups) {
    if (items.length < 4) continue;
    for (const item of items) {
      const d = item.display;
      let fallback = "";
      if (d.iconImage && d.iconImage !== d.heroImage && (await hashOf(d.iconImage)) !== placeholderHash)
        fallback = d.iconImage;
      if (Array.isArray(d.standingImages))
        d.standingImages = d.standingImages.filter((x) => String(x).split("?")[0] !== d.heroImage);
      if (fallback) { d.heroImage = fallback; d.heroSource = "icon"; }
      else { delete d.heroImage; delete d.heroSource; }
      dropped += 1;
    }
  }
  if (dropped) console.log(`  → 共通プレースホルダ画像をヒーローから除外：${dropped} 件`);
  return dropped;
}

// BIRTHDAY / UPDATE カードのカバーも、同一ハッシュが多数の PC に
// 付いていれば「NO IMAGE」等の共通プレースホルダとみなし、
// アイコン／ヒーロー／立ち絵へ差し替える（無ければカバー無し）。
async function dropPlaceholderPcCovers(pcItems) {
  const hashOf = async (rel) => {
    try {
      const buf = await readFile(join(__dirname, "..", "site", String(rel).split("?")[0]));
      return createHash("sha256").update(buf).digest("hex");
    } catch { return ""; }
  };
  const groups = new Map();
  for (const item of pcItems ?? []) {
    const rel = item.display?.coverLocal;
    if (!rel) continue;
    const h = await hashOf(rel);
    if (!h) continue;
    if (!groups.has(h)) groups.set(h, []);
    groups.get(h).push(item);
  }
  let dropped = 0;
  for (const [placeholderHash, items] of groups) {
    if (items.length < 4) continue;
    for (const item of items) {
      const d = item.display;
      const candidates = [
        [d.iconImage, "icon"], [d.heroImage, "hero"],
        ...(d.standingImages ?? []).map((x) => [x, "standing"]),
      ].filter(([x]) => x && String(x).split("?")[0] !== d.coverLocal);
      let fallback = null;
      for (const [src, source] of candidates) {
        if ((await hashOf(src)) !== placeholderHash) { fallback = [src, source]; break; }
      }
      if (fallback) { d.coverLocal = fallback[0]; d.coverSource = fallback[1]; }
      else { d.coverLocal = null; d.coverSource = null; }
      dropped += 1;
    }
  }
  if (dropped) console.log(`  → 共通プレースホルダ画像をPCカバーから除外：${dropped} 件`);
  return dropped;
}

async function applyHeroImages(pcItems, candidates) {
  // TOP ランダム表示は「TOP用」に登録された画像だけを使う。
  // アイコン・立ち絵・ページカバーへの代替はしない
  // （共通プレースホルダ 00.png 等は topFileUrl で除外済み）。
  let top = 0, icon = 0, none = 0;
  for (const item of pcItems ?? []) {
    if (item.locked) continue;
    item.display = item.display ?? {};
    delete item.display.heroImage;
    delete item.display.heroSource;
    const cand = candidates?.get(item.id) ?? {};
    if (cand.top) {
      try {
        const local = await downloadImageTo(cand.top, PC_TOP_DIR, item.id, "images/sessions/top", { maxDim: 800, quality: 82, trackSource: true });
        if (local) {
          item.display.heroImage = local;
          item.display.heroSource = "top";
          top += 1;
          continue;
        }
      } catch (err) {
        console.warn(`  ⚠ TOP ヒーロー用の TOP用 画像取得に失敗しました: ${item.id} ${err.message}`);
      }
    }
    none += 1;
  }
  await dropPlaceholderHeroImages(pcItems);
  console.log(`  → TOP ヒーロー画像：TOP用 ${top} 件、画像なし ${none} 件`);
  return { top, icon, none };
}

// PCタブのプレビュー用に、ページカバーそのものを保持する。
// coverLocal は共通プレースホルダ除外でアイコン等へ差し替わるため、
// 差し替えられていない実カバー（coverSource === "cover"）だけを
// pageCoverLocal に写す。カバー取得に失敗していた場合は再取得する。
async function applyPageCoverImages(pcItems, candidates) {
  let done = 0, none = 0;
  for (const item of pcItems ?? []) {
    if (item.locked) continue;
    item.display = item.display ?? {};
    delete item.display.pageCoverLocal;
    const d = item.display;
    if (d.coverSource === "cover" && d.coverLocal) {
      d.pageCoverLocal = d.coverLocal;
      done += 1;
      continue;
    }
    const url = candidates?.get(item.id)?.cover ?? null;
    // coverSource が差し替え済み（icon/hero/standing）の場合は
    // 元カバーが共通プレースホルダだったので使わない。
    if (!url || d.coverSource) { none += 1; continue; }
    try {
      const local = await downloadImageTo(url, COVERS_DIR, item.id, "images/pc-covers", { maxDim: 640, quality: 80 });
      if (local) { d.pageCoverLocal = local; done += 1; } else none += 1;
    } catch (err) {
      none += 1;
      console.warn(`  ⚠ ページカバー取得に失敗しました: ${item.id} ${err.message}`);
    }
  }
  console.log(`  → PC ページカバー画像：${done} 件、カバー無し ${none} 件`);
  return { done, none };
}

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
  if (prop.type === "formula") return prop.formula?.string ?? prop.formula?.boolean ?? prop.formula?.number ?? prop.formula?.date?.start ?? "";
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
    lastUpdated: "最終更新日時",
    updateContents: "更新内容", // UPDATEタブPCカードの更新内容チップ用（2026-12-25 まる指定）
    birthday: "誕生日",
    birthdayLabel: "誕生日表示用",
    birthdayFree: "誕生日自由記入枠",
    age: "年齢",
    height: "身長",
    weight: "体重",
    hair: "髪色",
    eye: "瞳色",
    attribute: "属性",
    alignment: "ｱﾗｲﾒﾝﾄ",
    attributeTags: "属性タグ",
    representative: "代表シナリオ",
    face: "見目ある？",
    stickerLine: "ステッカー台詞",
  },
  records: {
    title: "シナリオタイトル",
    system: "システム",
    status: "状態",
    date: "開始日",
    endDate: "終了日",
    propDate: "日付", // SESSIONカード左下の日付表示用（まる指定 2026-12-18）
    role: "立場",
    format: "形式",
    sort: "並び変えるよ！",
    gm: "ɢᴍ",
    pl: "ᴘʟ",
    pcNames: "ᴘᴄ",
    pcText: "PCテキスト用",
    gmIds: "GMLIST",
    plIds: "PLLIST",
    pcIds: "自PCLIST",
    otherIds: "よその子LIST",
  },
  memos: {
    title: "タイトル",
    genre: "ɢᴇɴʀᴇ",
    type: "ᴛʏᴘᴇ",
    spoiler: "ネタバレ有無",
    isImage: "絵～？",
    isVideo: "動画～？",
    isAdventar: "アドカレ？",
    isNovel: "小説？", // SSタブ用（2026-12-29 まる希望、実プロパティ名は？付き）
    date: "最終更新",
    postedDate: "投稿日", // created_time 型。詳細左カラムに表示（2026-12-28 まる希望）
    updatedLabel: "最終更新表示",
    externalUrl: "外部URL",
    workIds: "作品リスト",
    otherIds: "関係よそPC",
    recordIds: "関連卓",
    peopleIds: "関係者",
  },
  tags: {
    title: "名前",
    group: "大分類",
    sub: "小分類",
    overview: "概要",
    description: "説明",
    count: "PCリスト",
    updated: "更新日時", // UPDATE表示用（2026-12-19 まる指定）
  },
  people: {
    title: "名前",
    group: "集合",
    relation: "関係",
    count: "同卓回数",
    played: "遊んだ回数",
    linkUrl: "LINK",
    linkTitle: "リンクタイトル",
    linkDescription: "リンク説明",
  },
  "others-children": {
    title: "名前",
    note: "読み方",
    date: "数式",
    plIds: "PL",
    recordIds: "通過済",
    relatedPcIds: "出力",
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
    camera: "📷",
    movie: "🎬",
    recordIds: " ",
    members: " 👥 メンバー",
    peopleIds: "一緒に遊んだ人",
  },
  supplements: {
    title: "名前",
    tag: "tag",
    text: " ",
  },
  "misc-quotes": {
    title: "名前",
    text: "雑一言",
    pc: "PC",
    show: "表示する？",
    sort: "整列",
    pcName: "",
  },
  talk: {
    title: "名前",
    genre: "ɢᴇɴʀᴇ",
    date: "日付",
    pc: "ᴘᴄ",
    memory: "ᴍᴇᴍᴏʀʏ",
    text: "",
  },
};

function optionColorNames(prop) {
  if (!prop) return null;
  if (prop.type === "select") return prop.select?.color ?? null;
  if (prop.type === "status") return prop.status?.color ?? null;
  if (prop.type === "multi_select") return (prop.multi_select ?? []).map((o) => o?.color ?? null);
  return null;
}

const NOTION_ICON_COLORS = ["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
function pageIconColorName(icon) {
  if (!icon || typeof icon !== "object") return null;
  const direct = icon.color ?? icon.icon?.color ?? icon.custom_emoji?.color;
  if (NOTION_ICON_COLORS.includes(direct)) return direct;
  if (direct === "lightgray" || direct === "light_gray") return "gray";
  const strings = [];
  const walk = (v) => {
    if (typeof v === "string") strings.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(icon);
  for (const str of strings) {
    const m = String(str).match(/(?:^|[_/-])(lightgray|light_gray|default|gray|brown|orange|yellow|green|blue|purple|pink|red)(?:\.svg)?(?:[?#].*)?$/i);
    if (m) {
      const c = m[1].toLowerCase();
      return c.startsWith("light") ? "gray" : c;
    }
  }
  return null;
}

function applyAttributeTagColors(pcItems, tagItems) {
  const colorByName = new Map((tagItems ?? [])
    .filter((t) => t && !t.locked)
    .map((t) => [t.display?.title ?? "", t.display?.iconColor || t.display?.subColor || null]));
  const flatten = (v, out = []) => {
    if (Array.isArray(v)) v.forEach((x) => flatten(x, out));
    else if (v !== "" && v != null) out.push(v);
    return out;
  };
  let done = 0;
  for (const item of pcItems ?? []) {
    if (!item || item.locked || !item.display) continue;
    const tags = flatten(item.display.attributeTags);
    if (!tags.length) continue;
    item.display.attributeTagColors = tags.map((name) => colorByName.get(name) ?? null);
    done += 1;
  }
  return done;
}

function parsePcColor(v) {
  if (!v) return null;
  const m = String(v).match(/\\textbf\{([^}]*)\}/);
  const raw = (m ? m[1] : String(v)).trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(raw) ? `#${raw.toUpperCase()}` : null;
}

function quoteIconPlan(info) {
  if (!info) return { kind: "none" };
  if (info.coverSource === "icon" && info.coverLocal) return { kind: "reuse", local: info.coverLocal };
  if (info.iconUrl) return { kind: "download", url: info.iconUrl };
  return { kind: "none" };
}

function displayFields(dbKey, props) {
  const spec = DISPLAY[dbKey] ?? { title: "名前" };
  const out = {};
  for (const [field, propName] of Object.entries(spec)) {
    // Notion側のプロパティ名に末尾空白が付いている場合がある
    // （感想・絵・動画の「関係よそPC 」が実例。これを取りこぼすと
    // よその子詳細の絵／メモが全件0になる）。空白の有無どちらでも拾う。
    // 名前自体が空白のプロパティ（games の " "）は完全一致を優先する。
    const v = props[propName] ?? props[`${propName} `] ?? props[propName.trim()];
    out[field] = v ?? "";
  }
  if (dbKey === "pc") out.color = parsePcColor(props["Color"] ?? "");
  if (dbKey === "records" && !out.date) out.date = props["日付"] ?? "";
  if (dbKey === "memos") {
    const pcIds = Array.isArray(props["ᴘᴄ"]) ? props["ᴘᴄ"] : [];
    if (pcIds.length) out.pcIds = pcIds;
    // 「絵～？」「動画～？」「アドカレ？」は真偽値に正規化する（文字列 "false" 等の誤判定防止）。
    const flag = (v) => v === true
      || (typeof v === "string" && ["true", "yes", "1"].includes(v.trim().toLowerCase()));
    out.isImage = flag(out.isImage);
    out.isVideo = flag(out.isVideo);
    out.isAdventar = flag(out.isAdventar);
    out.isNovel = flag(out.isNovel);
  }
  if (dbKey === "people") {
    // LINKタブ用（まる希望 2026-12-20）。URLは http/https だけ、
    // リンクタイトル（バナー代用表示）と説明は原文のまま。
    // maru/post だけは LINK をURLとしてではなく、そのまま
    // テキストとして表示するため原文も残す（21:24 まる希望）。
    const rawLink = String(out.linkUrl ?? "").trim();
    out.linkUrl = sanitizeLinkUrl(rawLink);
    if (isMaruPostName(out.title) && rawLink) out.linkText = rawLink;
    out.linkTitle = String(out.linkTitle ?? "").trim();
    out.linkDescription = String(out.linkDescription ?? "").trim();
  }
  if (dbKey === "tags") {
    const pcIds = Array.isArray(props["PCリスト"]) ? props["PCリスト"] : [];
    out.count = pcIds.length;
    if (pcIds.length) out.pcIds = pcIds;
    // 用語はPCだけでなく一緒に遊んだ人（関係者）や、将来追加される
    // セッション等のリレーションも持ちうる。PCリスト以外の
    // リレーション（UUID配列）を名前ごと残し、表示側で種類を判定する。
    const relations = {};
    for (const [name, value] of Object.entries(props)) {
      if (name.trim() === "PCリスト") continue;
      if (Array.isArray(value) && value.length
        && value.every((v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v)))) {
        relations[name.trim()] = value;
      }
    }
    if (Object.keys(relations).length) out.relations = relations;
  }
  return out;
}

function sortItems(dbKey, items) {
  const by = {
    pc: (a, b) => (Number(b.display?.sort) || 0) - (Number(a.display?.sort) || 0),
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
    "misc-quotes": (a, b) => (Number(a.display?.sort) || 0) - (Number(b.display?.sort) || 0),
    // TALK同日はNotionの並び（作成日時順）に合わせる。最終更新順だと
    // 後から編集した古い投稿が上に来てNotionと逆になる（2026-12-28 まる報告）。
    talk: (a, b) => String(b.display?.date || "").localeCompare(String(a.display?.date || ""))
      || String(b.created || "").localeCompare(String(a.created || ""))
      || String(b.lastEdited || "").localeCompare(String(a.lastEdited || "")),
  }[dbKey];
  if (by) items.sort(by);
  return items;
}

function isSpoilerOrNsfw(properties) {
  const spoiler = properties?.[SPOILER_PROP];
  if (spoiler?.type === "checkbox" && spoiler.checkbox) return true;
  const types = plainText(properties?.[TYPE_PROP]);
  const list = Array.isArray(types) ? types : [types];
  return list.some((t) => t === "ネタバレ" || t === "NSFW");
}

function isNegativeMemo(properties) {
  const types = plainText(properties?.[TYPE_PROP]);
  const list = Array.isArray(types) ? types : [types];
  return list.some((t) => t === "⚠️ネガ寄り");
}

// TALK（壁打ち）は ɢᴇɴʀᴇ が "negative" のものを表示しない（2026-12-31 まる希望）。
// talk.json 自体から除外するので、TALKパネル・検索・TAG等のどこにも出ず、
// 本文・警告画像の取得対象にもならない。
function isNegativeTalk(properties) {
  return String(plainText(properties?.["ɢᴇɴʀᴇ"]) ?? "").trim().toLowerCase() === "negative";
}

// 感想・絵・動画は「最終更新」が空欄のものを非表示にする。
// パスワード付き・ワンクッション対象でも同じ（判定はパスワード処理より前）。
// 「投稿日」等で代用しない。TALK（壁打ち）は別DBなので対象外。
const MEMO_LAST_UPDATED_PROP = "最終更新";
function hasMemoLastUpdated(properties) {
  const v = plainText(properties?.[MEMO_LAST_UPDATED_PROP]);
  if (Array.isArray(v)) return v.some((x) => String(x ?? "").trim() !== "");
  return String(v ?? "").trim() !== "";
}

// 記録（SESSION）は状態がこれらのものを表示しない。
// records.json 自体から除外するので、一覧・詳細・PC詳細の記録・TOP の
// どこにも出ず、本文・カバー画像の取得対象にもならない。
const SESSION_HIDDEN_STATUSES = new Set(["未着手", "進行中", "見なったことにしよう…", "見なかったことにしよう…", "……"]);
function isHiddenSessionStatus(properties) {
  const v = plainText(properties?.["状態"]);
  const list = Array.isArray(v) ? v : [v];
  return list.some((t) => SESSION_HIDDEN_STATUSES.has(String(t ?? "").trim()));
}

function getPassword(properties) {
  for (const name of PASSWORD_PROPS) {
    const value = plainText(properties?.[name]);
    // 日本語パスワード対応: NFC正規化＋前後空白除去。ブラウザ側の
    // 復号でも同じ正規化をするため、変換の揺れで開けなくならない。
    if (typeof value === "string" && value.trim() !== "") return value.normalize("NFC").trim();
  }
  return null;
}

function getHint(properties) {
  for (const name of HINT_PROPS) {
    const value = plainText(properties?.[name]);
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  return "";
}

function getLogPassword(properties) {
  const value = plainText(properties?.[LOG_PASSWORD_PROP] ?? properties?.[`${LOG_PASSWORD_PROP} `]);
  return typeof value === "string" && value.trim() !== "" ? value.normalize("NFC").trim() : null;
}
function logFileEntries(prop) {
  const out = [];
  for (const f of prop?.files ?? []) {
    const url = f?.type === "file" ? f?.file?.url : f?.type === "external" ? f?.external?.url : null;
    if (url) out.push({ name: String(f?.name ?? ""), url });
  }
  return out;
}
function parseCcfoliaJson(text) {
  const data = JSON.parse(text);
  const messages = Array.isArray(data?.messages) ? data.messages : null;
  if (!messages) throw new Error("messages がありません");
  return {
    kind: "json",
    messages: messages.map((m) => {
      const roll = m?.extend?.roll;
      return {
        name: String(m?.name ?? ""), color: String(m?.color ?? ""),
        text: decodeLogHtmlEntities(String(m?.text ?? "").replace(/<br\s*\/?>/gi, "\n")), type: String(m?.type ?? "text"),
        channel: String(m?.channelName ?? "メイン"),
        ...(m?.iconImage ? { icon: String(m.iconImage) } : {}),
        ...(roll ? { roll: {
          result: decodeLogHtmlEntities(String(roll.result ?? "").replace(/<br\s*\/?>/gi, "\n")), secret: Boolean(roll.secret),
          success: Boolean(roll.success), failure: Boolean(roll.failure),
          critical: Boolean(roll.critical), fumble: Boolean(roll.fumble),
        } } : {}),
      };
    }),
    rawIcons: (data?.images && typeof data.images === "object") ? data.images : {},
  };
}
function parseCcfoliaHtml(text) {
  const messages = [];
  const re = /<p[^>]*style="color:([^;"]+);?"[^>]*>([\s\S]*?)<\/p>/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const spans = [...m[2].matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)].map((x) => x[1]);
    if (spans.length < 3) continue;
    const clean = (v) => decodeLogHtmlEntities(String(v).replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).trim();
    const channel = clean(spans[0]).replace(/^\[|\]$/g, "").trim() || "メイン";
    const name = clean(spans[1]);
    const body = clean(spans.slice(2).join("")).replace(/^:\s*/, "");
    const isDice = /＞\s*\d+\s*＞/.test(body) && /(成功|失敗|クリティカル|ファンブル)/.test(body);
    messages.push({
      name, color: m[1].trim(), text: body,
      type: name === "system" ? "system" : "text", channel,
      ...(isDice ? { roll: { result: body, secret: false,
        success: /成功|クリティカル/.test(body), failure: /失敗|ファンブル/.test(body),
        critical: /クリティカル/.test(body), fumble: /ファンブル/.test(body) } } : {}),
    });
  }
  if (!messages.length) throw new Error("発言を読み取れませんでした");
  return { kind: "html", messages, rawIcons: {} };
}
// どどんとふHTML（2026-12-26 まる希望）: [タブ]<font color='#xxxxxx'><b>名前</b>：本文</font>
// 出力はココフォリアHTMLと同じ形で、表示はP＋main統合A。システム発言（どどんとふ）は
// type:'system' で、ココフォリアと共通のA控えめ表示（中央・小さい灰色文字）になる。
function parseDodontoHtml(text) {
  const messages = [];
  const re = /\[([^\]]+)\]<font\s+color=['"]([^'"]+)['"]><b>([\s\S]*?)<\/b>：([\s\S]*?)<\/font>/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const clean = (v) => decodeLogHtmlEntities(String(v).replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).trim();
    const channel = clean(m[1]) || "メイン";
    const name = clean(m[3]);
    const body = clean(m[4]);
    if (!name && !body) continue;
    const isDice = /(Insane\s*:|ダイス合計|ダイスをオープン)/.test(body);
    messages.push({
      name, color: m[2].trim(), text: body,
      type: name === "どどんとふ" ? "system" : "text", channel,
      ...(isDice ? { roll: { result: body, secret: name.includes("->"),
        success: /成功|スペシャル/.test(body), failure: /失敗|ファンブル/.test(body),
        critical: /クリティカル/.test(body), fumble: /ファンブル/.test(body) } } : {}),
    });
  }
  if (!messages.length) throw new Error("発言を読み取れませんでした");
  return { kind: "html", messages, rawIcons: {} };
}
// tablk backlog HTML（2026-12-26 まる決定P表示）: article.p-bl__session-post。
// アイコンは外部URLで取り込めないためP（左色帯＋名前常時）。色はほぼ単色なので
// 発言者ごとにパレット色を割り当て、voice-lvは文字サイズ用に保持する。
// ナレーションは type:'narration'、名前なしはシステム扱い（A控えめ表示共通）。
const TABLK_PALETTE = ["#D65468", "#00A5C3", "#1E8A6E", "#8356C7", "#FA973F", "#007A94", "#D94F8A", "#3A5167"];
function parseTablkHtml(text) {
  if (!text.includes("p-bl__session-post")) throw new Error("tablk形式ではありません");
  const clean = (v) => decodeLogHtmlEntities(String(v)
    .replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""))
    .replace(/\n{3,}/g, "\n\n").trim();
  const messages = [];
  const colorByName = new Map();
  const re = /<article[^>]*class="[^"]*p-bl__session-post[^"]*"[^>]*>([\s\S]*?)<\/article>/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const art = m[1];
    const nameM = art.match(/<span[^>]*class="[^"]*p-sp__name[^"]*"[^>]*>([\s\S]*?)<\/span>/);
    const name = nameM ? clean(nameM[1]) : "";
    const isNarration = art.includes("p-sp__narration");
    const isSpoken = art.includes("p-sp__spoken-container");
    const bodyM = art.match(/<p[^>]*class="[^"]*p-sp--voice-lv-(\d)[^"]*"[^>]*>([\s\S]*?)<\/p>/)
      || art.match(/<p[^>]*class="[^"]*p-sp__body[^"]*"[^>]*>([\s\S]*?)<\/p>/);
    const voiceLv = bodyM && bodyM[2] !== undefined ? Number(bodyM[1]) : null;
    const rawBody = clean(bodyM ? (bodyM[2] ?? bodyM[1]) : "");
    // ダイス結果は本文<p>の外の別要素にある（2026-12-27 まる報告:
    // 「目星 1 D 100 [10] = 10 ≦ 80 成功!」のダイス部分が消えていた）。
    // 記事全体のテキストからダイス行を拾い、rollとして強調表示に回す。
    const flat = clean(art.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
    const diceRe = /\d+\s*[Dd]\s*\d+(?:\s*[+\-]\s*\d+)?(?:\s*(?:<=|>=|≦|≤|≧|≥|<|>)\s*\d+)?(?:\s*\[[^\]]*\]|\s+\d+)?\s*(?:=|＞|>)\s*\d+(?:\s*(?:<=|>=|≦|≤|≧|≥|<|>)\s*\d+)?(?:\s*＞\s*\d+)?(?:\s*＞)?(?:\s*(?:決定的成功|致命的失敗|クリティカル|ファンブル|スペシャル|成功|失敗))?[!！]?/;
    const diceM = flat.match(diceRe);
    const dice = diceM ? diceM[0].replace(/(\d)\s*[Dd]\s*(\d)/, "$1D$2").trim() : "";
    if (!rawBody && !dice) continue;
    // 本文にダイス行が含まれる場合は本文から除き、技能名等だけを残す。
    let textBody = rawBody;
    if (dice && rawBody) {
      const flatBody = rawBody.replace(/\s+/g, " ");
      if (diceRe.test(flatBody)) textBody = flatBody.replace(diceRe, "").trim() || dice;
    }
    if (!textBody) textBody = dice;
    // 吹き出し発言だけ「」で囲む（2026-12-26 まる決定）。既に「で始まる場合は二重にしない。
    // ダイス発言（技能名＋結果）は台詞ではないので囲まない。
    const body = !dice && isSpoken && !isNarration && !textBody.startsWith("「") ? `「${textBody}」` : textBody;
    if (name && !colorByName.has(name)) {
      colorByName.set(name, TABLK_PALETTE[colorByName.size % TABLK_PALETTE.length]);
    }
    messages.push({
      name, color: name ? colorByName.get(name) : "#888888", text: body,
      type: dice ? "text" : isNarration ? "narration" : name ? "text" : "system",
      channel: "メイン",
      ...(voiceLv >= 1 && voiceLv <= 5 ? { voiceLv } : {}),
      ...(dice ? { roll: { result: dice, secret: false,
        success: /決定的成功|クリティカル|スペシャル|成功/.test(dice) && !/致命的失敗/.test(dice),
        failure: /致命的失敗|ファンブル|失敗/.test(dice),
        critical: /決定的成功|クリティカル/.test(dice),
        fumble: /致命的失敗|ファンブル/.test(dice) } } : {}),
    });
  }
  if (!messages.length) throw new Error("発言を読み取れませんでした");
  return { kind: "html", messages, rawIcons: {} };
}
function parseHtmlLog(text) {
  if (text.includes("p-bl__session-post")) return parseTablkHtml(text);
  try { return parseCcfoliaHtml(text); } catch { return parseDodontoHtml(text); }
}
async function convertLogIcons(rawIcons) {
  const icons = {};
  for (const [hash, uri] of Object.entries(rawIcons ?? {})) {
    const m = String(uri).match(/^data:(image\/[a-z+.-]+);base64,([\s\S]+)$/i);
    if (!m) continue;
    try {
      const buf = Buffer.from(m[2], "base64");
      const resized = await resizeImageBuffer(buf, 192, 85);
      if (resized && resized.length < buf.length) {
        icons[hash] = `data:image/webp;base64,${resized.toString("base64")}`;
      } else if (buf.length <= 300000) {
        icons[hash] = String(uri);
      }
    } catch { /* アイコン無しで続行（頭文字表示） */ }
  }
  return icons;
}
// JSON優先（アイコン・ダイス構造あり）、HTMLのみならP表示。
// 取得・変換に失敗したら null（旧い暗号文があれば表示側で残す）。
async function fetchScenarioLogEncrypted(log) {
  if (!log?.files?.length || !log?.password) return null;
  const sorted = [...log.files].sort((a, b) =>
    (/\.json$/i.test(b.name) ? 1 : 0) - (/\.json$/i.test(a.name) ? 1 : 0));
  for (const file of sorted) {
    try {
      const res = await fetch(file.url, { signal: AbortSignal.timeout(60000),
        headers: { "User-Agent": "post-record-sync/1.0" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length || buf.length > 20 * 1024 * 1024) throw new Error("サイズ対象外");
      const text = buf.toString("utf-8");
      // 軽量化・暗号化ツールで暗号化済みの添付は、再暗号化せずそのまま公開暗号文として扱う。
      // 合言葉の取り違えに気づけるよう、Notionの「ログパスワード」で開けるかだけ確認し、
      // 復号した平文は捨てる（公開データには暗号文しか出ない）。
      const preEncrypted = parsePreEncryptedLog(text);
      if (preEncrypted) {
        await verifyEncryptedLog(log.password, preEncrypted);
        const { postLogEncryptedLog, ...enc } = preEncrypted;
        return enc;
      }
      const parsed = /^\s*\{/.test(text) ? parseCcfoliaJson(text) : parseHtmlLog(text);
      const icons = await convertLogIcons(parsed.rawIcons);
      return await encryptPayload(log.password,
        { kind: parsed.kind, messages: parsed.messages, icons });
    } catch (err) {
      console.warn(`  ⚠ シナリオログの取得・変換に失敗しました: ${err.message}`);
    }
  }
  return null;
}
// ツール出力の暗号化済みログ添付か判定する（形式が合わなければ null＝平文として処理）。
function parsePreEncryptedLog(text) {
  if (!/^\s*\{/.test(text)) return null;
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (data?.postLogEncryptedLog !== 1 || data?.v !== 1 || data?.kdf !== "PBKDF2-SHA256") return null;
  if (!Number.isInteger(data.iterations) || data.iterations < 100000 || data.iterations > 2000000) return null;
  for (const key of ["salt", "iv", "data"]) {
    if (typeof data[key] !== "string" || !/^[A-Za-z0-9+/=]+$/.test(data[key])) return null;
  }
  return data;
}
// 暗号化済み添付がNotionの合言葉で開けるか確認するだけ（平文は返さず捨てる）。
async function verifyEncryptedLog(password, enc) {
  const subtle = crypto.subtle;
  const baseKey = await subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await subtle.deriveKey(
    { name: "PBKDF2", salt: Buffer.from(enc.salt, "base64"), iterations: enc.iterations, hash: "SHA-256" },
    baseKey, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const plain = await subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(enc.iv, "base64") }, key, Buffer.from(enc.data, "base64"));
  const payload = JSON.parse(new TextDecoder().decode(plain));
  if (!Array.isArray(payload?.messages)) throw new Error("暗号化ログの中身が不正です");
}
function logFingerprint(log) {
  if (!log?.files?.length) return "";
  return createHash("sha256")
    .update(log.files.map((f) => { try { const u = new URL(f.url); return u.origin + u.pathname; } catch { return f.name; } }).sort().join("\n"))
    .digest("hex").slice(0, 16);
}

function getExternalUrl(properties) {
  const value = plainText(properties?.[EXTERNAL_URL_PROP]);
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim());
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function warningKind(dbKey, properties) {
  if (dbKey === "talk") {
    const g = plainText(properties?.["ɢᴇɴʀᴇ"]);
    return g === "NSFW" ? "NSFW" : g === "Spoil" ? "ネタバレ" : "";
  }
  if (dbKey !== "memos") return "";
  const types = plainText(properties?.[TYPE_PROP]);
  const list = Array.isArray(types) ? types : [types];
  if (list.includes("NSFW")) return "NSFW";
  return isSpoilerOrNsfw(properties) ? "ネタバレ" : "";
}

const ENCRYPT_ITERATIONS = 210000;
const b64 = (buf) => Buffer.from(buf).toString("base64");
async function encryptPayload(password, payload) {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: ENCRYPT_ITERATIONS, hash: "SHA-256" },
    baseKey, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(payload)));
  return { v: 1, kdf: "PBKDF2-SHA256", iterations: ENCRYPT_ITERATIONS,
    salt: b64(salt), iv: b64(iv), data: b64(data) };
}

async function downloadEncryptedImage(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000),
    headers: { "User-Agent": "post-record-sync/1.0" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error("empty body");
  let mime = String(res.headers.get("content-type") ?? "").split(";")[0].trim();
  if (!mime.startsWith("image/")) {
    const ext = extFromUrl(url, mime);
    mime = ext === "jpg" ? "image/jpeg" : `image/${ext}`;
  }
  // パスワード付き本文の画像も暗号文に入れる前に WebP 化して軽くする
  // （平文ファイルは作らない。GIF/SVG はそのまま）。
  if (!/gif|svg/.test(mime)) {
    const resized = await resizeImageBuffer(buf, 1600, 85);
    if (resized && resized.length < buf.length) {
      return `data:image/webp;base64,${resized.toString("base64")}`;
    }
  }
  return `data:${mime};base64,${buf.toString("base64")}`;
}
async function downloadEncryptedVideo(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120000),
    headers: { "User-Agent": "post-record-sync/1.0" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const ext = videoExtFromUrl(url, res.headers.get("content-type") ?? "");
  if (!ext) return null;
  const declared = Number(res.headers.get("content-length")) || 0;
  if (declared > VIDEO_ENCRYPTED_MAX_BYTES) {
    try { await res.body?.cancel(); } catch { /* noop */ }
    return null; // 大きい動画は暗号文に入れない（キャプションのみ）
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length || buf.length > VIDEO_ENCRYPTED_MAX_BYTES) return null;
  const mime = ext === "mov" ? "video/quicktime" : `video/${ext}`;
  return `data:${mime};base64,${buf.toString("base64")}`;
}
async function fetchEncryptedFlow(pageId, opts = {}) {
  return fetchPageFlow(pageId, {
    download: (url) => downloadEncryptedImage(url),
    // パスワード付き動画は平文ファイルにせず、小さいものだけ暗号文へ。
    downloadVideo: (url) => downloadEncryptedVideo(url),
    maxDepth: opts.maxDepth ?? 6, maxCalls: opts.maxCalls ?? DETAIL_MAX_CALLS,
    onTruncate: opts.onTruncate,
    skipImages: Boolean(opts.skipImages),
    skipLinkPreviews: Boolean(opts.skipLinkPreviews),
    skipVideos: Boolean(opts.skipImages),
    // 合言葉付き本文のコールアウトアイコンは平文ファイルにしない。
    // 開封後も画像アイコンは出ない（絵文字アイコンは暗号文内で表示）。
    skipCalloutIcons: true,
    linkTargets: opts.linkTargets,
  });
}

// 紐づけ ID はすべて display（pcIds / gmIds / plIds / otherIds /
// workIds / recordIds / peopleIds / relatedPcIds）にも入っているため、
// properties は公開JSONに出さない（同じ ID 配列の二重持ちが
// records.json 等の約3割を占めていた。サイト側の properties 参照は
// すべて display 優先のフォールバックで、旧JSON向けに残してある）。
// 人物の PLリスト / GMリスト はサイト側で未使用のため落とす。
const PROPERTY_WHITELIST = {};

function isEmptyPropertyValue(v) {
  return v === "" || v === null || v === undefined || (Array.isArray(v) && v.length === 0);
}

// ---- TOP用 records 軽量版（data/top-records.json）----
// TOP 初期表示で records.json 全件（1MB超）を読まないよう、ON THIS DAY
// （n年前の今日）と THIS YEAR（今年のシステム別件数）だけを同期時に
// 今日＋明日（JST）分事前計算する。判定・並びは site/app.js の
// anniversaryItems / thisYearSystemCounts と同一ロジック。入力は
// records.json へ書き出すのと同じ trim 済み配列なので、非表示状態の
// 除外と鍵付き記録の公開範囲（日付＋PCのみ）が records.json と一致する。
// 明日分まで持つのは、深夜0時を過ぎて次の同期が来るまでの間も
// 「新しい今日」の表示が現行と一致するため。対象日を過ぎた場合は
// 表示側が records 全件へフォールバックする。
function topRecordAsString(v) {
  if (Array.isArray(v)) return v.join(" ");
  return v ?? "";
}
function topRecordAsArray(v) {
  if (Array.isArray(v)) return v.filter((x) => x !== "" && x != null);
  if (v === "" || v == null) return [];
  return [v];
}
function buildTopRecordsDay(records, today) {
  const anniversaries = (records ?? [])
    .map((r) => {
      if (r.locked) return null;
      const d = r.display ?? {};
      if (topRecordAsString(d.status) !== "終幕") return null;
      const raw = topRecordAsString(d.endDate) || topRecordAsString(d.date);
      const md = monthDaySync(raw);
      if (!md || md.m !== today.m || md.d !== today.d) return null;
      const yearsAgo = today.y - md.y;
      if (yearsAgo < 1) return null;
      return {
        id: r.id,
        title: topRecordAsString(d.title) || topRecordAsString(r.title) || "(無題)",
        yearsAgo, date: String(raw).slice(0, 10), sort: topRecordAsString(d.sort),
        firstImage: topRecordAsString(d.firstImageLocal),
        system: topRecordAsString(d.system), status: topRecordAsString(d.status),
        role: topRecordAsString(d.role), format: topRecordAsString(d.format),
        systemColors: d.systemColors, roleColors: d.roleColors, formatColors: d.formatColors,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.yearsAgo - b.yearsAgo || String(b.date).localeCompare(String(a.date)) || String(b.sort).localeCompare(String(a.sort)));
  const counts = new Map();
  const todayStr = `${today.y}-${String(today.m).padStart(2, "0")}-${String(today.d).padStart(2, "0")}`;
  for (const r of records ?? []) {
    if (r.locked) continue;
    const d = r.display ?? {};
    const date = (topRecordAsString(d.endDate) || topRecordAsString(d.date)).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (Number(date.slice(0, 4)) !== today.y || date > todayStr) continue;
    for (const system of topRecordAsArray(d.system).map(topRecordAsString).filter(Boolean)) {
      counts.set(system, (counts.get(system) ?? 0) + 1);
    }
  }
  const thisYear = [...counts.entries()]
    .map(([system, count]) => ({ system, count }))
    .sort((a, b) => b.count - a.count || a.system.localeCompare(b.system, "ja"));
  return { anniversaries, thisYear };
}
function buildTopRecords(records, today = jstTodayPartsSync()) {
  const days = {};
  for (const offset of [0, 1]) {
    const dt = new Date(Date.UTC(today.y, today.m - 1, today.d + offset));
    const parts = { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
    const key = `${parts.y}-${String(parts.m).padStart(2, "0")}-${String(parts.d).padStart(2, "0")}`;
    days[key] = buildTopRecordsDay(records, parts);
  }
  return { v: 1, days };
}

function trimItemForWrite(dbKey, item) {
  const out = { ...item };
  if (out.body === null || out.body === undefined) delete out.body;
  if (!out.locked) delete out.locked;
  if (!out.cushion) delete out.cushion;
  delete out.externalUrl; // 同期用フラグ。公開URLは display.externalUrl のみ
  delete out.lockedDisplay; // 合言葉付き記録の本来のdisplay。暗号文側にだけ入れる
  delete out.warning; // 警告バッジは廃止（画像は display.warningImage）
  if (out.display && typeof out.display === "object") {
    const display = { ...out.display };
    delete display.firstImageSource;
    delete display.coverSource;
    // 鍵付き、および警告画像でサムネイルを差し替えるワンクッションは、
    // 元カバーのURLを公開JSONに出さない（詳細本文の画像は別途ゲート内）。
    // ただし動画はMOVIE一覧でページカバーを出すため残す
    // （まる確認 2026-12-30。ILLUST・詳細・OGPは警告画像のまま）。
    if (dbKey === "memos" && (out.locked
      || (out.cushion && display.warningImage && !display.isVideo))) {
      delete display.coverLocal;
    }
    // アドカレ対象でない分はキーごと落とす（表示側は未定義＝対象外）。
    if (dbKey === "memos" && !display.isAdventar) delete display.isAdventar;
    if (dbKey === "memos" && !display.isNovel) delete display.isNovel;
    // 本文冒頭は鍵付き・ワンクッション分を公開JSONに出さない。
    if (dbKey === "memos" && (out.locked || out.cushion)) delete display.excerpt;
    // 合言葉付き記録（SESSION）は日付とPCだけ公開する。タイトル・
    // GM/PL・システム／立場／形式・状態・カバー等は暗号文側にだけ
    // 入れ、公開JSONには残さない（まる指定 2026-12-17）。
    if (dbKey === "records" && out.locked) {
      const keep = new Set(["date", "endDate", "propDate", "pcIds", "pcNames", "pcText", "hint"]);
      for (const name of Object.keys(display)) {
        if (!keep.has(name)) delete display[name];
      }
    }
    // coverLocal と同じパスなら pageCoverLocal は重複（表示側は
    // pageCoverLocal → coverLocal の順でフォールバックする）。
    if (display.pageCoverLocal && display.pageCoverLocal === display.coverLocal) {
      delete display.pageCoverLocal;
    }
    // 空の項目はキーごと落とす（表示側は未定義＝空として扱う。
    // false / 0 は意味があるので残す）。
    for (const [name, value] of Object.entries(display)) {
      if (value === "" || value === null || value === undefined
        || (Array.isArray(value) && value.length === 0)) delete display[name];
    }
    out.display = display;
  }
  if (out.properties && typeof out.properties === "object") {
    const whitelist = PROPERTY_WHITELIST[dbKey];
    const allowed = new Set(whitelist ?? []);
    const properties = {};
    for (const [name, value] of Object.entries(out.properties)) {
      // 「関係よそPC 」のような末尾空白付きの名前も許可し、
      // 公開JSONでは空白なしの名前へ寄せる。
      const cleanName = name.trim();
      if (!allowed.has(name) && !allowed.has(cleanName)) continue;
      if (isEmptyPropertyValue(value)) continue;
      properties[cleanName || name] = value;
    }
    if (Object.keys(properties).length) out.properties = properties;
    else delete out.properties;
  }
  return out;
}

// Notion の databases.query はリレーションを最大25件までしか返さない
// （用語「箪笥」の関係者が25件で止まっていた、2026-12-18 まる報告）。
// 25件ある／has_more のリレーションだけ、ページのプロパティ取得で
// 続きをページングして全件に差し替える。
async function expandRelationProps(rows, dbKey) {
  let expanded = 0;
  for (const page of rows) {
    for (const prop of Object.values(page.properties ?? {})) {
      if (prop?.type !== "relation" || !prop.id) continue;
      const current = prop.relation ?? [];
      if (!prop.has_more && current.length < 25) continue;
      const ids = [];
      let cursor;
      try {
        do {
          const res = await withNotionRetry(
            () => notion.pages.properties.retrieve({
              page_id: page.id, property_id: prop.id,
              page_size: 100, ...(cursor ? { start_cursor: cursor } : {}),
            }),
            "pages.properties.retrieve",
          );
          for (const item of res.results ?? []) {
            const id = item?.relation?.id ?? item?.id;
            if (id) ids.push({ id });
          }
          cursor = res.has_more ? res.next_cursor : undefined;
          if (cursor) await sleep(350);
        } while (cursor);
      } catch (err) {
        console.warn(`  ⚠ リレーション続き取得に失敗しました: ${dbKey} ${page.id} ${err.message}`);
        continue;
      }
      if (ids.length > current.length) {
        prop.relation = ids;
        prop.has_more = false;
        expanded += 1;
      }
    }
  }
  if (expanded) console.log(`  → リレーション25件超を全件取得: ${expanded} プロパティ`);
  return expanded;
}

// 旧 databases.query（@notionhq/client 2.x の既定APIバージョン）では、
// Notion上に通常表示されている記録「ミゼッチュ！｜なちと」1件だけが
// 取得できず、サイトに反映されなかった（2026-12-18 まる報告。
// Notion記録DB 1,512件に対し同期取得は1,511件で、状態「……」の
// 非表示2件を除く公開1,509件との差はこの1件だけだった）。
// 新しい data source クエリ（archive_status: "all" でアーカイブ済みも
// 含める）でも取得し、旧クエリとの和集合を取る。旧クエリの行を
// 優先し、新クエリでしか取れない行だけを足すので、既存の取得結果が
// 変わることはない。新クエリが失敗した場合は警告だけ出して旧クエリの
// 結果で同期を続ける。
async function notionApiRequest(path, body) {
  const res = await fetch(`https://api.notion.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Notion-Version": "2026-03-11",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.message ?? `Notion API ${res.status}`);
    err.status = res.status;
    err.code = data?.code;
    err.body = data;
    err.headers = { "retry-after": res.headers.get("retry-after") };
    throw err;
  }
  return data;
}

async function queryAllViaDataSources(databaseId) {
  const db = await withNotionRetry(
    () => notionApiRequest(`databases/${databaseId}`),
    "databases.retrieve",
  );
  const dataSources = db?.data_sources ?? [];
  if (!dataSources.length) throw new Error("data_sources が空です");
  const rows = [];
  for (const ds of dataSources) {
    let cursor;
    do {
      const res = await withNotionRetry(
        () => notionApiRequest(`data_sources/${ds.id}/query`, {
          page_size: 100,
          archive_status: "all",
          ...(cursor ? { start_cursor: cursor } : {}),
        }),
        "data_sources.query",
      );
      rows.push(...(res.results ?? []));
      cursor = res.has_more ? res.next_cursor : undefined;
      if (cursor) await sleep(350);
    } while (cursor);
  }
  return rows;
}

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
    if (cursor) await sleep(350);
  } while (cursor);
  const byId = new Map(rows.map((row) => [row.id, row]));
  try {
    const extra = await queryAllViaDataSources(databaseId);
    let added = 0;
    for (const row of extra) {
      if (!row?.id || byId.has(row.id)) continue;
      // プロパティが取れていない行は足さない（形式違いの混入防止）。
      if (!row.properties || !Object.keys(row.properties).length) continue;
      byId.set(row.id, row);
      added += 1;
      const titleProp = Object.values(row.properties)
        .find((p) => p?.type === "title");
      const title = (titleProp?.title ?? [])
        .map((t) => t?.plain_text ?? "").join("");
      console.log(`  → 旧クエリで取れなかった行を補完: ${title || row.id}`);
    }
    if (added) console.log(`  → data source クエリで ${added} 件補完しました`);
  } catch (err) {
    console.warn(`  ⚠ data source クエリでの補完取得に失敗しました（旧クエリの結果で続けます）: ${err.message}`);
  }
  return [...byId.values()];
}

// ---- ルートページ右カラム（プロフィール欄）の取り込み ----
// PROFILE 等のトグルと貼り付け画像はルートページ本文にだけある。
// 右カラム（PROFILE トグルを含む一番小さいカラム）を抜き出し、
// サイト側で既に表示している THIS YEAR の見出し・DB、
// 管理用リンク集 NOTTER、中身の無いトグル（MENU のボタン等
// Notion 固有ブロックは取得できない）は除いて保存する。
// トグルは閉じたまま表示されるため、中身は開くまで隠れる。
function topProfileLabel(text) {
  return String(text ?? "").normalize("NFKC").replace(/[\s　]+/gu, " ").trim().toUpperCase();
}
function topProfileToggleLabels(items, out = []) {
  for (const it of items ?? []) {
    if (it?.type === "toggle") out.push(topProfileLabel(it.text));
    topProfileToggleLabels(it?.items, out);
    for (const t of it?.tabs ?? []) topProfileToggleLabels(t.items, out);
    for (const c of it?.columns ?? []) topProfileToggleLabels(c.items, out);
  }
  return out;
}
function topProfileMeaningful(items) {
  return (items ?? []).some((it) => {
    if (!it || it.type === "divider" || it.type === "spacer") return false;
    if (it.type === "text")
      return Boolean(String(it.text ?? "").trim()) || topProfileMeaningful(it.items);
    // コールアウトは本文が text 直下に入る形がある（子ブロック無し）。
    // text を見ないと、トグル内のコールアウトだけの項目が
    // 「中身なし」と判定されて丸ごと落ちる（2026-12-30 SYSTEM LIST
    // 「その他いっぱい」配下のトグル2件がサイトに出なかった）。
    // トグルの見出し自体は中身に数えない（MENU等の空トグル除去を維持）。
    if (it.type === "callout")
      return Boolean(String(it.text ?? "").trim()) || topProfileMeaningful(it.items);
    if (it.type === "toggle")
      return topProfileMeaningful(it.items);
    if (it.type === "tabs") return (it.tabs ?? []).some((t) => topProfileMeaningful(t.items));
    if (it.type === "columns") return (it.columns ?? []).some((c) => topProfileMeaningful(c.items));
    return true;
  });
}
function cleanTopProfileItems(items, opts = {}) {
  const out = [];
  for (const it of items ?? []) {
    if (!it) continue;
    if (it.type === "text") {
      // DB リンクと、TOP で既にグラフ表示している THIS YEAR 見出しは除く。
      if (["child_database", "child_page", "link_to_page"].includes(it.style)) continue;
      if (/THIS[\s~]*YEAR/.test(topProfileLabel(it.text))) continue;
      // 引用の見出し（例 SNS LIST の「mixi2」）直下の区切り線は、
      // 見出しと本文を分ける線なので先頭でも落とさない
      // （まる指摘 2026-12-22。従来は先頭の区切り線として消えていた）。
      const inner = cleanTopProfileItems(it.items,
        { keepLeadingDivider: Boolean(String(it.text ?? "").trim()) });
      if (!String(it.text ?? "").trim() && !topProfileMeaningful(inner)) continue;
      out.push(inner.length ? { ...it, items: inner } : it);
      continue;
    }
    if (it.type === "callout" || it.type === "toggle") {
      if (topProfileLabel(it.text) === "NOTTER") continue;
      const inner = cleanTopProfileItems(it.items);
      // 中身が無いトグル（MENU のボタンだけ等）と空のコールアウトは出さない。
      // 本文が text 直下のコールアウトは子が無くても残す。
      if (!topProfileMeaningful(inner)
        && !(it.type === "callout" && String(it.text ?? "").trim())) continue;
      out.push({ ...it, items: inner });
      continue;
    }
    if (it.type === "tabs") {
      const tabs = (it.tabs ?? [])
        .map((t) => ({ ...t, items: cleanTopProfileItems(t.items) }))
        .filter((t) => topProfileMeaningful(t.items));
      if (tabs.length) out.push({ ...it, tabs });
      continue;
    }
    if (it.type === "columns") {
      const columns = (it.columns ?? [])
        .map((c) => ({ ...c, items: cleanTopProfileItems(c.items) }))
        .filter((c) => topProfileMeaningful(c.items));
      if (columns.length) out.push({ ...it, columns });
      continue;
    }
    out.push(it);
  }
  // 前後・連続の区切り線と空きを畳む。見出し直下の線だけは
  // keepLeadingDivider のとき先頭でも残す（連続・末尾は畳む）。
  const folded = [];
  for (const it of normalizeSpacers(out)) {
    if (it.type === "divider"
      && ((!folded.length && !opts.keepLeadingDivider)
        || folded.at(-1)?.type === "divider")) continue;
    folded.push(it);
  }
  while (folded.length && folded.at(-1).type === "divider") folded.pop();
  return folded;
}
function extractTopProfileFlow(flow) {
  const candidates = [];
  const walk = (items) => {
    for (const it of items ?? []) {
      if (it?.type === "columns") {
        for (const col of it.columns ?? []) {
          const labels = topProfileToggleLabels(col.items);
          if (labels.includes("PROFILE")) candidates.push(col.items);
          walk(col.items);
        }
      }
      walk(it?.items);
      for (const t of it?.tabs ?? []) walk(t.items);
    }
  };
  walk(flow);
  if (!candidates.length) return [];
  // 外側のカラム全体ではなく、プロフィール欄そのもののカラムを選ぶ。
  candidates.sort((a, b) => JSON.stringify(a).length - JSON.stringify(b).length);
  return cleanTopProfileItems(candidates[0]);
}
// プロフィール入口とヘッダーの画像。どちらもプロフィール欄
// （右カラム）の外にあるため、抽出前の本文全体から探す。
// 入口はルートページ左カラム末尾のキャプション
// 「なう ろーでぃんぐ…▼」の画像（ファイル名は
// 「00金曜会アイコン.png」）で、キャプションを第一の目印にし
// ファイル名でも拾えるようにする。ヘッダーはページ冒頭の
// 左カラムにある汎用OGP画像で、ファイル名「汎用OGP」を第一の
// 目印にし、旧「落書集04.png」も併記して両対応にする
// （まるが2026-12-27に差し替えたため。旧名固定だと拾えず
// ヘッダーが消え、旧OGPが残り続ける）。
function findTopProfileImage(items, pending = [], { captionIncludes = "", nameIncludes = "" } = {}) {
  // nameIncludes は文字列でも優先順の配列でもよい（先の候補を優先）。
  const nameCandidates = (Array.isArray(nameIncludes) ? nameIncludes : [nameIncludes])
    .filter(Boolean);
  let byName = null;
  let byNameRank = Infinity;
  const walk = (list) => {
    for (const it of list ?? []) {
      if (it?.type === "image" && typeof it.src === "string"
        && it.src.startsWith("pending-top-profile-")) {
        const caption = String(it.caption ?? "").normalize("NFKC")
          .replace(/[\s　]+/gu, "");
        if (captionIncludes && caption.includes(captionIncludes)) return it;
        const url = pending[Number(it.src.slice("pending-top-profile-".length))];
        let name = "";
        try { name = decodeURIComponent(new URL(url).pathname); } catch { /* URLでなければ無視 */ }
        const rank = nameCandidates.findIndex((n) => name.includes(n));
        if (rank >= 0 && rank < byNameRank) { byName = it; byNameRank = rank; }
      }
      const found = walk(it?.items)
        ?? (it?.tabs ?? []).map((t) => walk(t.items)).find(Boolean)
        ?? (it?.columns ?? []).map((c) => walk(c.items)).find(Boolean);
      if (found) return found;
    }
    return null;
  };
  return walk(items) ?? byName;
}
// 補足所ページ名はハイフン／空白のゆれを吸収して拾う
// （「SYSTEM LIST」でも旧名「SYSTEM-LIST」でも同じ項目として扱う）。
// 表示名はNotionのタイトルそのまま使う。
const PROFILE_SUPPLEMENT_TITLES = ["SYSTEM LIST", "LETTER", "SNS LIST"];
function profileSupplementKey(text) {
  return topProfileLabel(text).replace(/[-_]+/gu, " ").replace(/\s+/gu, " ").trim();
}
// LETTER は補足所ページではなく、まる指定のお手紙フォーム
// （フォームビルダー）ページ。URLはまる提示のものをそのまま使う。
const PROFILE_LETTER_URL = "https://tmazs.notion.site/2f6975335d7b801197fedf2b111f75cb";
// 通常URLはNotion側のframe-ancestorsで他サイト埋め込み拒否のため、
// 公式の埋め込み用URL（/ebd/）を使う。開けない環境向けに通常URLも残す。
const PROFILE_LETTER_EMBED_URL = "https://tmazs.notion.site/ebd/2f6975335d7b801197fedf2b111f75cb";
function selectProfileSupplements(items) {
  const byTitle = new Map();
  for (const item of items ?? []) {
    if (!item?.id || item.locked || item.cushion) continue;
    const key = profileSupplementKey(item.display?.title);
    if (key && !byTitle.has(key)) byTitle.set(key, item);
  }
  return PROFILE_SUPPLEMENT_TITLES
    .map((title) => byTitle.get(profileSupplementKey(title)))
    .filter(Boolean);
}
async function fetchTopProfile(linkTargets, supplementItems = []) {
  const pending = [];
  const flow = await fetchPageFlow(ROOT_PAGE_ID, {
    maxDepth: 8,
    maxCalls: DETAIL_MAX_CALLS,
    linkTargets,
    // 抽出対象外（左カラム・タブ内等）の画像まで落とさないよう、
    // 一旦プレースホルダにして、残った画像だけ後でダウンロードする。
    download: async (url) => {
      const i = pending.length;
      pending.push(url);
      return `pending-top-profile-${i}`;
    },
    onTruncate: (calls) => console.warn(
      `  ⚠ ルートページ本文が大きすぎて取得を打ち切りました（${calls}回）`),
  });
  const items = extractTopProfileFlow(flow);
  if (!items.length) throw new Error("プロフィール欄（PROFILE トグル）が見つかりませんでした");
  // 補足所の SYSTEM LIST（旧名 SYSTEM-LIST も可）/ SNS LIST と LETTER（お手紙フォーム）を、既存の
  // プロフィールトグルと同じ形で末尾へ足す。表示側はB案タブ式の
  // まま3列×3段になる。ルート側に同名トグルが増えた場合は重複させない。
  const existingLabels = new Set(topProfileToggleLabels(items));
  let profileSupplements = 0;
  const supplementByTitle = new Map(selectProfileSupplements(supplementItems)
    .map((item) => [profileSupplementKey(item.display?.title), item]));
  for (const supplementTitle of PROFILE_SUPPLEMENT_TITLES) {
    if (supplementTitle === "LETTER") {
      if (!existingLabels.has("LETTER")) {
        items.push({
          type: "toggle",
          text: "LETTER",
          color: "pink",
          items: [{ type: "embed", src: PROFILE_LETTER_EMBED_URL, href: PROFILE_LETTER_URL, text: "お手紙" }],
        });
        existingLabels.add("LETTER");
        profileSupplements += 1;
      }
      continue;
    }
    const supplement = supplementByTitle.get(profileSupplementKey(supplementTitle));
    if (!supplement) continue;
    const title = String(supplement.display?.title ?? "").trim();
    if (!title || [...existingLabels].some(
      (label) => profileSupplementKey(label) === profileSupplementKey(title))) continue;
    try {
      const supplementFlow = await fetchPageFlow(supplement.id, {
        maxDepth: 8,
        maxCalls: DETAIL_MAX_CALLS,
        linkTargets,
        download: async (url) => {
          const i = pending.length;
          pending.push(url);
          return `pending-top-profile-${i}`;
        },
        onTruncate: (calls) => console.warn(
          `  ⚠ プロフィール追加項目の本文取得を打ち切りました（${calls}回）: ${title}`),
      });
      const inner = cleanTopProfileItems(supplementFlow);
      if (!topProfileMeaningful(inner)) continue;
      items.push({
        type: "toggle",
        text: title,
        ...(supplement.display?.iconColor ? { color: supplement.display.iconColor } : {}),
        items: inner,
      });
      existingLabels.add(topProfileLabel(title));
      profileSupplements += 1;
    } catch (err) {
      console.warn(`  ⚠ プロフィール追加項目の取得に失敗しました: ${title} ${err.message}`);
    }
  }
  let images = 0;
  const replaceImages = async (list) => {
    for (const it of list ?? []) {
      // 画像ブロック（src）だけでなく、ブックマーク／リンクプレビューの
      // サムネイル（image）も同じ download 経由で pending になる。
      // 従来は image 側を置き換え忘れ、SNS LIST の mixi2 カード等で
      // "pending-top-profile-N" がそのまま公開JSONに残って画像が
      // 読み込めなかった（まる指摘 2026-12-22）。
      for (const field of ["src", "image"]) {
        if (typeof it?.[field] !== "string"
          || !it[field].startsWith("pending-top-profile-")) continue;
        const url = pending[Number(it[field].slice("pending-top-profile-".length))];
        images += 1;
        const local = url
          ? await downloadImageTo(url, TOP_PROFILE_DIR, `top-profile-${images}`,
            "images/sessions/top-profile",
            { maxDim: 1400, quality: 85, keepAlpha: true, trackSource: true })
          : null;
        if (local) it[field] = local;
        else if (field === "image") delete it[field];
        else it[field] = "";
      }
      await replaceImages(it?.items);
      for (const t of it?.tabs ?? []) await replaceImages(t.items);
      for (const c of it?.columns ?? []) await replaceImages(c.items);
    }
  };
  // TOPステッカー候補はプロフィール欄（右カラム）の外に置かれても
  // 拾う（まる指摘 2026-12-26。左カラムのカラム内に置いた3枚が
  // 抽出対象外で候補に入らなかった）。キャプションに目印があれば
  // ルートページ内の置き場所を問わず候補にし、表示側がランダムで
  // 1枚出し、プロフィールポップアップ側からは除去する。
  {
    const present = new Set();
    const collectSrcs = (list) => {
      for (const it of list ?? []) {
        if (it?.type === "image" && it.src) present.add(it.src);
        collectSrcs(it?.items);
        for (const t of it?.tabs ?? []) collectSrcs(t.items);
        for (const c of it?.columns ?? []) collectSrcs(c.items);
      }
    };
    collectSrcs(items);
    const collectStickers = (list) => {
      for (const it of list ?? []) {
        if (it?.type === "image" && typeof it.src === "string"
          && it.src.startsWith("pending-top-profile-")
          && String(it.caption ?? "").normalize("NFKC").includes("TOPステッカー")
          && !present.has(it.src)) {
          present.add(it.src);
          items.push({ type: "image", src: it.src, caption: it.caption ?? "" });
        }
        collectStickers(it?.items);
        for (const t of it?.tabs ?? []) collectStickers(t.items);
        for (const c of it?.columns ?? []) collectStickers(c.items);
      }
    };
    collectStickers(flow);
  }
  await replaceImages(items);
  // 入口画像とヘッダー画像はプロフィール欄（右カラム）の外にあるため
  // 抽出前の flow 全体から探す。見つからなければ入口は文字表示に寄せ、
  // ヘッダーは出さない（ポップアップ自体は開ける）。
  const downloadProfileImage = async (item, baseName, maxDim) => {
    if (!item) return null;
    const url = pending[Number(item.src.slice("pending-top-profile-".length))];
    const local = url
      ? await downloadImageTo(url, TOP_PROFILE_DIR, baseName,
        "images/sessions/top-profile",
        { maxDim, quality: 85, keepAlpha: true, trackSource: true })
      : null;
    // 同じファイル名のまま中身が差し替わるため、元ファイルの
    // ハッシュを ?v= に付けてブラウザキャッシュに旧画像を
    // 残さない（立ち絵用と同じ対策）。
    return local
      ? { src: `${local}?v=${imageSourceHash(url)}`, caption: item.caption ?? "" }
      : null;
  };
  const trigger = await downloadProfileImage(
    findTopProfileImage(flow, pending,
      { captionIncludes: "なうろーでぃんぐ", nameIncludes: "金曜会アイコン" }),
    "profile-trigger", 256);
  const header = await downloadProfileImage(
    findTopProfileImage(flow, pending,
      { captionIncludes: "汎用OGP", nameIncludes: ["汎用OGP", "落書集04"] }),
    "profile-header", 1400);
  await writeFile(join(DATA_DIR, "top-profile.json"),
    JSON.stringify({ generatedAt: new Date().toISOString(), flow: items, trigger, header }), "utf-8");
  console.log(`  → ルートページのプロフィール欄を data/top-profile.json に保存（画像 ${images} 件、追加項目 ${profileSupplements} 件、入口画像 ${trigger ? "あり" : "なし"}、ヘッダー画像 ${header ? "あり" : "なし"}）`);
  return { items: items.length, images, profileSupplements, trigger: Boolean(trigger), header: Boolean(header) };
}

// ---- 共有サムネイル（OGP）スタブ生成 ----
// 画像は左下に下グラデーション＋2段（POST LOG小／ページ名大）の
// 白文字を焼き込んだ 800×420 JPEG を同期時に生成する（D＋E案、
// まる決定 2026-12-18。フォントは明朝でなく読みやすいゴシック、
// 色は白統一）。鍵付きもタイトルだけは出してよい（まる指定）が、
// 元画像は出さず共通画像のまま。ネタバレ・NSFWワンクッション／
// 外部URLは警告画像があればそれだけ、なければ共通画像で、
// タイトルは従来の og:title と同じ扱い（表示のみ、元画像は出さない）。
// 生成物はスタブと同じ site/data/s/<db>/<id>/og-<hash>.jpg に置き、
// 画像＋タイトルのハッシュが同じ間は再生成しない（容量・同期時間対策）。
// noindexは維持する。
const OG_W = 800, OG_H = 420, OG_VERSION = "20261218-de2";
const OG_FONT_URL =
  "https://raw.githubusercontent.com/google/fonts/main/ofl/wdxllubrifontjpn/WDXLLubrifontJPN-Regular.ttf";
const DEFAULT_OG_REL = "images/sessions/top-profile/profile-header.webp";
function ogEsc(v) {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function ogPlainTitle(v) {
  // LaTeX装飾付きタイトルを素の文字へ寄せる（表示側 latexPlainText の簡易版）。
  return String(v ?? "")
    .replace(/\\(?:color|colorbox)\{[^}]*\}/g, "")
    .replace(/\\[A-Za-z]+\{([^{}]*)\}/g, "$1")
    .replace(/\\[A-Za-z]+/g, "")
    .replace(/[{}$]/g, "")
    .replace(/\s+/g, " ").trim();
}
function ogTitleFor(item) {
  // 合言葉付き記録は公開displayにタイトルが無いため lockedDisplay から取る
  // （タイトルだけはOGPに出してよい。公開JSON側は従来通り伏せたまま）。
  return ogPlainTitle(item.display?.title || item.title
    || item.lockedDisplay?.title || "");
}
async function ogResolveRel(rel) {
  // 画像WebP移行で拡張子が変わっていたら実在する方へ寄せる。
  const clean = String(rel ?? "").replace(/^\/+/, "");
  if (!clean || /^(?:https?:)?\/\//.test(clean) || clean.includes("..")) return "";
  const siteDir = join(__dirname, "..", "site");
  const candidates = [clean, clean.replace(/\.[^.]+$/, ".webp")];
  for (const c of candidates) {
    try { if ((await stat(join(siteDir, c))).isFile()) return c; }
    catch { /* 無ければ次候補 */ }
  }
  return "";
}
// 本文flowから最初の画像ローカルパスを拾う。SESSIONでは
// ネタバレ等の伏せタブ（閲覧する／spoil／nsfw／ネタバレ／伏せ）の中身は
// OGPに出さないため、そのタブ配下を除外して探す。
function ogFirstBodyImage(items, { skipSpoilerTabs = false } = {}) {
  for (const item of items ?? []) {
    if (item?.type === "image" && item.src
        && String(item.src).startsWith("images/")) return item.src;
    if (Array.isArray(item?.items)) {
      const found = ogFirstBodyImage(item.items, { skipSpoilerTabs });
      if (found) return found;
    }
    if (item?.type === "tabs") {
      for (const tab of item.tabs ?? []) {
        if (skipSpoilerTabs) {
          const label = String(tab?.label ?? "").normalize("NFKC").toLowerCase();
          if (label.includes("閲覧する") || label.includes("spoil")
              || label.includes("nsfw") || label.includes("ネタバレ")
              || label.includes("伏せ")) continue;
        }
        const found = ogFirstBodyImage(tab?.items, { skipSpoilerTabs });
        if (found) return found;
      }
    }
    if (item?.type === "columns") {
      for (const col of item.columns ?? []) {
        const found = ogFirstBodyImage(col?.items, { skipSpoilerTabs });
        if (found) return found;
      }
    }
  }
  return "";
}
async function ogDetailFirstImage(db, item, opts = {}) {
  try {
    const detail = JSON.parse(await readFile(
      join(DETAIL_DIR, db, `${item.id}.json`), "utf-8"));
    return ogFirstBodyImage(detail.flow ?? [], opts);
  } catch { return ""; /* 詳細未取得なら呼び出し側のフォールバックへ */ }
}
async function ogBaseRel(db, item) {
  const d = item.display ?? {};
  const fallback = async () => (await ogResolveRel(DEFAULT_OG_REL)) || "";
  if (item.locked) return fallback();
  if (item.cushion || item.externalUrl || d.externalUrl) {
    return (await ogResolveRel(d.warningImage)) || fallback();
  }
  // 画像の選び方（まる指定 2026-12-18）:
  // PC詳細＝Notionページカバー、メモ詳細＝サイトデフォルト（汎用）、
  // イラスト詳細＝Notionページカバー、SESSION詳細＝本文の最初の画像。
  // その他（動画・人物・よその子等）は従来通り。
  // 指定画像が無い／未取得の場合はデフォルト画像へ寄せる
  // （動画だけは従来通り本文先頭→カバー→アイコン）。
  let candidates;
  if (db === "pc") {
    // pageCoverLocal は実カバーだけ。coverLocal はアイコン等へ
    // 差し替えられている場合があるため、実カバーの時だけ使う。
    candidates = [d.pageCoverLocal,
      d.coverSource === "cover" ? d.coverLocal : ""];
  } else if (db === "memos" && d.isImage) {
    // イラスト詳細: downloadMemoCovers の coverLocal がページカバー。
    candidates = [d.coverLocal];
  } else if (db === "memos" && !d.isVideo) {
    // メモ詳細: サイトデフォルト画像（汎用）。
    candidates = [];
  } else if (db === "records") {
    candidates = [await ogDetailFirstImage("records", item,
      { skipSpoilerTabs: true })];
  } else if (db === "memos") {
    // 動画詳細は従来通り。
    candidates = [await ogDetailFirstImage("memos", item),
      d.coverLocal, d.pageIconLocal, d.iconImage];
  } else if (db === "people") {
    candidates = [d.coverLocal, d.pageIconLocal];
  } else {
    candidates = [d.coverLocal, d.pageIconLocal, d.iconImage];
  }
  for (const c of candidates) {
    const rel = await ogResolveRel(c);
    if (rel) return rel;
  }
  return fallback();
}
function ogMarkup(text, color, letterSpacing = 0) {
  const esc = String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const ls = letterSpacing ? ` letter_spacing="${letterSpacing}"` : "";
  return `<span foreground="${color}"${ls}>${esc}</span>`;
}
async function ogTextLayer(sharp, fontfile, text, size, color, letterSpacing = 0) {
  const { data, info } = await sharp({
    text: {
      text: ogMarkup(text, color, letterSpacing),
      font: `WDXL Lubrifont JP N ${size}`,
      ...(fontfile ? { fontfile } : {}),
      rgba: true,
    },
  }).png().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
async function ogRenderTitle(sharp, fontfile, title) {
  // 長いページ名は縮小→末尾…省略（左下、最大幅 744px）。
  const maxW = OG_W - 56;
  let text = title;
  let size = 30;
  let layer = await ogTextLayer(sharp, fontfile, text, size, "#ffffff");
  if (layer.width > maxW) {
    size = Math.max(20, Math.floor(30 * maxW / layer.width));
    layer = await ogTextLayer(sharp, fontfile, text, size, "#ffffff");
  }
  while (layer.width > maxW && [...text].length > 1) {
    text = [...text.replace(/…$/, "")].slice(0, -1).join("").trimEnd() + "…";
    layer = await ogTextLayer(sharp, fontfile, text, size, "#ffffff");
  }
  const shadow = await ogTextLayer(sharp, fontfile, text, size, "#000000");
  return { layer, shadow };
}
async function ogGenerateImage(sharp, fontfile, db, baseRel, title, outPath) {
  const siteDir = join(__dirname, "..", "site");
  const gradient = Buffer.from(
    `<svg width="${OG_W}" height="${OG_H}" xmlns="http://www.w3.org/2000/svg">`
    + `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">`
    + `<stop offset="0.52" stop-color="#000000" stop-opacity="0"/>`
    + `<stop offset="1" stop-color="#000000" stop-opacity="0.78"/>`
    + `</linearGradient></defs>`
    + `<rect width="${OG_W}" height="${OG_H}" fill="url(#g)"/></svg>`);
  const site = await ogTextLayer(sharp, fontfile, "POST LOG", 14, "#ffffff", 4096);
  const siteShadow = await ogTextLayer(sharp, fontfile, "POST LOG", 14, "#000000", 4096);
  const { layer, shadow } = await ogRenderTitle(sharp, fontfile, title);
  const titleTop = OG_H - 24 - layer.height;
  const siteTop = titleTop - 8 - site.height;
  await sharp(join(siteDir, baseRel), { failOn: "none", animated: false })
    .resize(OG_W, OG_H, { fit: "cover", position: db === "pc" ? "top" : "centre" })
    .flatten({ background: "#202025" })
    .composite([
      { input: gradient, left: 0, top: 0 },
      { input: siteShadow.data, left: 30, top: siteTop + 2 },
      { input: site.data, left: 28, top: siteTop },
      { input: shadow.data, left: 30, top: titleTop + 2 },
      { input: layer.data, left: 28, top: titleTop },
    ])
    .jpeg({ quality: 78 })
    .toFile(outPath);
}
async function ogPrepareFont(titles) {
  // 日本語フォントが無い実行環境でも文字化けを焼き込まないよう、
  // サイト見出しフォント（WDXL Lubrifont JP N）を取得してタイトル全文字でサブセットする。
  // 取得・生成に失敗したら null（焼き込みをせず元画像のまま）。
  try {
    const res = await fetch(OG_FONT_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ttf = Buffer.from(await res.arrayBuffer());
    const chars = new Set("POST LOG…");
    for (const t of titles) for (const ch of t) chars.add(ch);
    const { default: subsetFont } = await import("subset-font");
    const sub = await subsetFont(ttf, [...chars].join(""),
      { targetFormat: "truetype" });
    const path = join(tmpdir(), `post-log-og-font-${process.pid}.ttf`);
    await writeFile(path, sub);
    return path;
  } catch (err) {
    console.warn(`  ⚠ OGP用フォントを取得できないため文字焼き込みを省略します: ${err.message}`);
    return null;
  }
}
function shareStubHtml(db, item, imageUrl, generated) {
  const rawTitle = ogTitleFor(item);
  const title = rawTitle ? `${rawTitle} — POST LOG — maru / post` : "POST LOG — maru / post";
  const ogTitle = rawTitle || "POST LOG";
  const desc = "POST LOG — maru / post —";
  const shareUrl = `${SITE_ORIGIN}/data/s/${db}/${item.id}/`;
  const target = `/#${db}/${item.id}`;
  const sizeMeta = generated
    ? `\n<meta property="og:image:width" content="${OG_W}" />`
      + `\n<meta property="og:image:height" content="${OG_H}" />`
    : "";
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex" />
<title>${ogEsc(title)}</title>
<meta name="description" content="${ogEsc(desc)}" />
<link rel="canonical" href="${ogEsc(shareUrl)}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="POST LOG" />
<meta property="og:title" content="${ogEsc(ogTitle)}" />
<meta property="og:description" content="${ogEsc(desc)}" />
<meta property="og:url" content="${ogEsc(shareUrl)}" />
<meta property="og:image" content="${ogEsc(imageUrl)}" />${sizeMeta}
<meta name="twitter:card" content="photo" />
<meta name="twitter:title" content="${ogEsc(ogTitle)}" />
<meta name="twitter:description" content="${ogEsc(desc)}" />
<meta name="twitter:image" content="${ogEsc(imageUrl)}" />
<meta http-equiv="refresh" content="0; url=${ogEsc(target)}" />
<script>location.replace(new URLSearchParams(location.search).get("only")==="1"?${JSON.stringify(`/?only=1#${db}/${item.id}`)}:${JSON.stringify(target)});</script>
</head>
<body><p><a href="${ogEsc(target)}">POST LOG を開く</a></p></body>
</html>
`;
}
async function generateShareStubs(itemsByDb, opts = {}) {
  const shareDir = opts.shareDir ?? SHARE_DIR;
  const siteDir = join(__dirname, "..", "site");
  const started = Date.now();
  let written = 0, unchanged = 0, pruned = 0, total = 0;
  let ogGenerated = 0, ogCached = 0, ogBytes = 0, ogFailed = 0;
  // まず全詳細の土台画像・タイトル・キャッシュ有無を集める。
  const jobs = [];
  const ogBaseHashCache = new Map();
  for (const db of SHARE_DBS) {
    const items = itemsByDb?.[db] ?? [];
    const dir = join(shareDir, db);
    await mkdir(dir, { recursive: true });
    const keep = new Set();
    for (const item of items) {
      if (!item?.id || !/^[0-9a-f-]{36}$/i.test(item.id)) continue;
      keep.add(item.id);
      total += 1;
      const title = ogTitleFor(item);
      const baseRel = await ogBaseRel(db, item);
      let ogName = "", ogHash = "";
      if (title && baseRel) {
        let baseSize = 0;
        try { baseSize = (await stat(join(siteDir, baseRel))).size; } catch { /* 0 */ }
        // 土台画像の中身もハッシュに入れる。汎用OGPのように同じ
        // ファイル名・同じ容量で差し替わっても生成し直し、
        // og-<hash>.jpg のURLが変わってSNSキャッシュも切れる。
        if (!ogBaseHashCache.has(baseRel)) {
          let contentHash = "";
          try {
            contentHash = createHash("sha256")
              .update(await readFile(join(siteDir, baseRel))).digest("hex").slice(0, 16);
          } catch { /* 読めなければ空 */ }
          ogBaseHashCache.set(baseRel, contentHash);
        }
        ogHash = createHash("sha256")
          .update(`${OG_VERSION}\n${db}\n${title}\n${baseRel}\n${baseSize}\n${ogBaseHashCache.get(baseRel)}`)
          .digest("hex").slice(0, 16);
        ogName = `og-${ogHash}.jpg`;
      }
      jobs.push({ db, item, title, baseRel, ogName,
        dir: join(dir, item.id), imageUrl: "", generated: false });
    }
    // 消えた詳細のスタブは残さない。
    try {
      for (const name of await readdir(dir)) {
        if (!keep.has(name)) { await rm(join(dir, name), { recursive: true, force: true }); pruned += 1; }
      }
    } catch { /* ディレクトリが無い等 */ }
  }
  // キャッシュ判定と古い生成物の掃除。
  const misses = [];
  for (const job of jobs) {
    if (!job.ogName) continue;
    let names = [];
    try { names = await readdir(job.dir); } catch { /* 初回 */ }
    for (const name of names) {
      if (/^og-[0-9a-f]+\.jpg$/.test(name) && name !== job.ogName) {
        await rm(join(job.dir, name), { force: true });
      }
    }
    if (names.includes(job.ogName)) {
      job.generated = true;
      ogCached += 1;
      try { ogBytes += (await stat(join(job.dir, job.ogName))).size; } catch { /* 0 */ }
    } else {
      misses.push(job);
    }
  }
  // 未生成分だけ文字を焼き込む（4並列）。
  if (misses.length) {
    const sharp = await loadSharp();
    const fontfile = sharp ? await ogPrepareFont(misses.map((j) => j.title)) : null;
    if (sharp && fontfile) {
      let next = 0;
      const worker = async () => {
        while (next < misses.length) {
          const job = misses[next++];
          try {
            await mkdir(job.dir, { recursive: true });
            await ogGenerateImage(sharp, fontfile, job.db, job.baseRel,
              job.title, join(job.dir, job.ogName));
            job.generated = true;
            ogGenerated += 1;
            try { ogBytes += (await stat(join(job.dir, job.ogName))).size; } catch { /* 0 */ }
          } catch (err) {
            ogFailed += 1;
            console.warn(`  ⚠ OGP画像生成に失敗しました: ${job.db}/${job.item.id} ${err.message}`);
          }
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
    } else {
      ogFailed += misses.length;
    }
  }
  for (const job of jobs) {
    job.imageUrl = job.generated
      ? `${SITE_ORIGIN}/data/s/${job.db}/${job.item.id}/${job.ogName}`
      : job.baseRel
        ? `${SITE_ORIGIN}/${encodeURI(job.baseRel)}`
        : DEFAULT_OG_IMAGE;
    const html = shareStubHtml(job.db, job.item, job.imageUrl, job.generated);
    const path = join(job.dir, "index.html");
    let prev = null;
    try { prev = await readFile(path, "utf-8"); } catch { /* 初回 */ }
    if (prev === html) { unchanged += 1; continue; }
    await mkdir(job.dir, { recursive: true });
    await writeFile(path, html, "utf-8");
    written += 1;
  }
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`  → 共有サムネイル用スタブ ${total} 件（更新 ${written} 件、変更なし ${unchanged} 件、削除 ${pruned} 件）を site/data/s/ に生成`);
  console.log(`  → OGP画像 ${ogGenerated + ogCached} 件（新規生成 ${ogGenerated} 件、キャッシュ ${ogCached} 件、失敗 ${ogFailed} 件、合計 ${(ogBytes / 1048576).toFixed(1)} MB、${secs} 秒）`);
  return { total, written, unchanged, pruned, ogGenerated, ogCached, ogBytes, ogFailed };
}

async function main() {
  await mkdir(DATA_DIR, { recursive: true });

  const summary = { generatedAt: new Date().toISOString(), databases: {} };

  const pcById = new Map();
  const pcCoverCandidates = new Map();
  const pcIconInfo = new Map();
  const recordCoverCandidates = new Map();
const recordLogCandidates = new Map();
  const memoCoverCandidates = new Map();
  const warningCandidates = new Map();
  const peopleCoverCandidates = new Map();
  const peopleIconCandidates = new Map();
  const peopleBannerCandidates = new Map();
  const tagIconCandidates = new Map();
  const othersCoverCandidates = new Map();
  let miscFilteredOut = 0;
  const detailCandidates = [];
  const pagePasswords = new Map();
  const itemsByDb = {};

  for (const db of DATABASES) {
    console.log(`取得中: ${db.name} (${db.key}) …`);
    let rows;
    let talkShared = true;
    try {
      rows = await queryAll(db.databaseId);
      await expandRelationProps(rows, db.key);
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
    let hiddenNoLastUpdated = 0;
    let hiddenSessionStatus = 0;
    let hiddenTalkNegative = 0;
    const items = rows
      .map((page) => {
        const props = page.properties ?? {};
        if (db.key === "records" && isHiddenSessionStatus(props)) {
          hiddenSessionStatus += 1;
          return null;
        }
        if (db.key === "talk" && isNegativeTalk(props)) {
          hiddenTalkNegative += 1;
          return null;
        }
        const externalUrl = db.key === "memos" ? getExternalUrl(props) : "";
        if (db.key === "pc") {
          pcCoverCandidates.set(page.id, {
            cover: coverUrlOf(page),
            icon: firstFileUrl(props["アイコン"]),
            top: topFileUrl(props["TOP用"]),
            standing: standingFileUrls(props["立ち絵用"]),
            sticker: standingFileUrls(props["ステッカー用"]),
          });
        }
        if (db.key === "records") {
          recordCoverCandidates.set(page.id, coverUrlOf(page));
          const logFiles = logFileEntries(props[LOG_FILE_PROP] ?? props[`${LOG_FILE_PROP} `]);
          const logPassword = getLogPassword(props);
          // パスワード未設定時はボタン自体を出さない（A案）。
          if (logFiles.length && logPassword) {
            recordLogCandidates.set(page.id, { files: logFiles, password: logPassword });
          }
        }
        if (db.key === "people") {
          peopleCoverCandidates.set(page.id, coverUrlOf(page));
          peopleIconCandidates.set(page.id, pageIconOf(page));
          // maru/post だけバナー登録画像を全部並べる（21:24 まる希望）。
          peopleBannerCandidates.set(page.id, isMaruPostName(plainText(props["名前"] ?? props["名前 "]))
            ? bannerFileUrls(props["バナー"] ?? props["バナー "])
            : bannerFileUrl(props["バナー"] ?? props["バナー "]));
        }
        if (db.key === "tags") {
          tagIconCandidates.set(page.id, pageIconOf(page));
        }
        if (db.key === "others-children") {
          othersCoverCandidates.set(page.id, coverUrlOf(page));
        }
        if (db.key === "memos" && !externalUrl) {
          memoCoverCandidates.set(page.id, coverUrlOf(page));
        }
        if (db.key === "memos" || db.key === "talk") {
          const w = warningImageUrl(props);
          if (w) warningCandidates.set(page.id, w);
        }
        if (db.key === "memos" && isNegativeMemo(props)) {
          hiddenNegative += 1;
          return null;
        }
        if (db.key === "memos" && !hasMemoLastUpdated(props)) {
          hiddenNoLastUpdated += 1;
          return null;
        }
        const spoiler = (db.key === "talk"
          ? ["Spoil", "NSFW"].includes(plainText(props["ɢᴇɴʀᴇ"]))
          : db.key === "memos" ? isSpoilerOrNsfw(props) : false)
          || Boolean(externalUrl)
          || ((db.key === "memos" || db.key === "talk") && warningCandidates.has(page.id));
        const warning = warningKind(db.key, props);
        const password = (db.key === "memos" || db.key === "talk" || db.key === "records")
          ? getPassword(props) : null;
        if (password) {
          pagePasswords.set(page.id, password);
          const plainProps = Object.fromEntries(
            Object.entries(props)
              .filter(([name]) => !SECRET_PROPS.includes(name.trim()))
              .map(([name, prop]) => [name, plainText(prop)]));
          const display = displayFields(db.key, plainProps);
          const hint = getHint(props);
          if (hint) display.hint = hint;
          if (db.key === "talk") {
            display.genreColor = props["ɢᴇɴʀᴇ"]?.select?.color ?? null;
            const pcIds = Array.isArray(display.pc) ? display.pc : [];
            display.pcNames = pcIds.map((id) => pcById.get(id) ?? "");
            delete display.memory; // 本文寄りの情報は暗号文側にも入れず伏せる
            delete display.text;
          }
          if (db.key === "memos") {
            display.postedDate = jstDateStringSync(props["投稿日"]?.created_time ?? display.postedDate);
            display.genreColors = optionColorNames(props["ɢᴇɴʀᴇ"]);
            display.typeColors = optionColorNames(props["ᴛʏᴘᴇ"]);
            // PC絞り込み用に紐づくPC名を埋め込む（IDは既に公開JSONにある）。
            const memoPcIds = Array.isArray(display.pcIds) ? display.pcIds : [];
            if (memoPcIds.length) display.pcNames = memoPcIds.map((id) => pcById.get(id) ?? "");
            delete display.externalUrl; // PS付きでは外部URLを公開JSONへ出さない
          }
          if (db.key === "records") {
            // 合言葉付き記録（SESSION）: 公開するのは日付とPCだけ。
            // タイトル・GM/PL・システム／立場／形式・状態等は
            // lockedDisplay に分けて暗号文側へ入れる（まる指定
            // 2026-12-17）。状態が非表示の記録はこの手前で除外済み。
            display.systemColors = optionColorNames(props["システム"]);
            display.statusColors = optionColorNames(props["状態"]);
            display.roleColors = optionColorNames(props["立場"]);
            display.formatColors = optionColorNames(props["形式"]);
            if (recordLogCandidates.has(page.id)) display.hasLog = 1;
            const publicDisplay = {
              date: display.date ?? "",
              endDate: display.endDate ?? "",
              propDate: display.propDate ?? "",
              pcIds: display.pcIds ?? [],
              pcNames: display.pcNames ?? "",
              pcText: display.pcText ?? "",
              ...(hint ? { hint } : {}),
            };
            return {
              id: page.id, locked: true, cushion: false, warning: "", externalUrl: "",
              passwordSource: "notion", lastEdited: page.last_edited_time,
              title: "", display: publicDisplay, lockedDisplay: display,
              properties: plainProps,
            };
          }
          const title = plainText(props["タイトル"] ?? props["名前"])
            || [display.genre, display.date].filter(Boolean).join(" ");
          return {
            id: page.id, locked: true, cushion: spoiler, warning, externalUrl,
            passwordSource: "notion", lastEdited: page.last_edited_time,
            ...(db.key === "talk" ? { created: page.created_time } : {}),
            title, display, properties: plainProps,
          };
        }

        return {
          id: page.id,
          locked: false,
          cushion: spoiler,
          warning,
          externalUrl,
          lastEdited: page.last_edited_time,
          ...(db.key === "talk" ? { created: page.created_time } : {}),
          display: (() => {
            const d = displayFields(db.key, Object.fromEntries(
              Object.entries(props).map(([name, prop]) => [name, plainText(prop)])
            ));
            if (db.key === "misc-quotes") {
              if (String(d.show ?? "").toLowerCase() !== "yes") {
                miscFilteredOut += 1;
                return null;
              }
              const pcIds = Array.isArray(d.pc) ? d.pc : [];
              d.pcName = pcIds.map((id) => pcById.get(id)).find(Boolean) ?? "";
            }
            if (db.key === "talk") {
              d.genreColor = props["ɢᴇɴʀᴇ"]?.select?.color ?? null;
              const pcIds = Array.isArray(d.pc) ? d.pc : [];
              d.pcNames = pcIds.map((id) => pcById.get(id) ?? "");
            }
            if (db.key === "memos") {
              d.postedDate = jstDateStringSync(props["投稿日"]?.created_time ?? d.postedDate);
              d.genreColors = optionColorNames(props["ɢᴇɴʀᴇ"]);
              d.typeColors = optionColorNames(props["ᴛʏᴘᴇ"]);
              const memoPcIds = Array.isArray(d.pcIds) ? d.pcIds : [];
              if (memoPcIds.length) d.pcNames = memoPcIds.map((id) => pcById.get(id) ?? "");
              if (externalUrl) {
                d.externalUrl = externalUrl;
                const hint = getHint(props);
                if (hint) d.hint = hint;
              } else {
                delete d.externalUrl;
              }
            }
            if (db.key === "records") {
              if (recordLogCandidates.has(page.id)) d.hasLog = 1;
              // システム／状態／立場／形式のラベル色は Notion の
              // 選択肢色をそのまま持ち回る（まる指定 2026-12-19）。
              d.systemColors = optionColorNames(props["システム"]);
              d.statusColors = optionColorNames(props["状態"]);
              d.roleColors = optionColorNames(props["立場"]);
              d.formatColors = optionColorNames(props["形式"]);
            }
            if (db.key === "pc") {
              d.systemColors = optionColorNames(props["システム"]);
              d.statusColors = optionColorNames(props["状態"]);
              d.hairColors = optionColorNames(props["髪色"]);
              d.eyeColors = optionColorNames(props["瞳色"]);
              d.attributeColors = optionColorNames(props["属性"]);
            }
            if (db.key === "people") {
              d.groupColors = optionColorNames(props["集合"]);
              d.relationColors = optionColorNames(props["関係"]);
            }
            if (db.key === "works") {
              d.kindColors = optionColorNames(props["選択"]);
            }
            if (db.key === "supplements") {
              // プロフィール追加タブの色に使う（ページアイコンの色）。
              d.iconColor = pageIconColorName(page.icon);
            }
            if (db.key === "tags") {
              d.iconColor = pageIconColorName(page.icon);
              d.groupColor = optionColorNames(props["大分類"]);
              d.subColor = optionColorNames(props["小分類"]);
              // 「更新日時」は時刻まで保持する（plainText は
              // last_edited_time を日付だけに丸めるため）。
              const upd = props["更新日時"];
              if (upd?.type === "date") d.updated = upd.date?.start ?? "";
              else if (upd?.type === "last_edited_time") d.updated = upd.last_edited_time ?? "";
              else if (upd?.type === "created_time") d.updated = upd.created_time ?? "";
              else if (upd?.type === "formula") d.updated = upd.formula?.date?.start ?? plainText(upd);
            }
            return d;
          })(),
          properties: Object.fromEntries(
            Object.entries(props)
              .filter(([name]) => !SECRET_PROPS.includes(name.trim()))
              .map(([name, prop]) => [name, plainText(prop)])
          ),
          body: null,
        };
      })
      .filter((item) => item !== null && item.display !== null);

    sortItems(db.key, items);
    itemsByDb[db.key] = items;

    if (DETAIL_DBS.includes(db.key)) {
      for (const item of items) {
        detailCandidates.push({ db: db.key, id: item.id, lastEdited: item.lastEdited ?? null,
          locked: Boolean(item.locked), password: pagePasswords.get(item.id) ?? null,
          cushion: Boolean(item.cushion),
          externalUrl: item.externalUrl ?? "",
          coverUrl: db.key === "memos" && !item.externalUrl
            ? (memoCoverCandidates.get(item.id) ?? null)
            : db.key === "records" && item.locked
              ? (recordCoverCandidates.get(item.id) ?? null) : null,
          lockedDisplay: item.lockedDisplay ?? null,
          log: db.key === "records" ? (recordLogCandidates.get(item.id) ?? null) : null });
      }
    }

    if (db.key === "pc") {
      for (const item of items) pcById.set(item.id, item.display?.title ?? "");
      await downloadPcCovers(items, pcCoverCandidates);
      await downloadBirthdayCovers(items, pcCoverCandidates);
      await downloadRemainingPcCovers(items, pcCoverCandidates);
      for (const item of items) {
        const cand = pcCoverCandidates.get(item.id) ?? {};
        pcIconInfo.set(item.id, {
          iconUrl: cand.icon ?? null,
          coverLocal: item.display?.coverLocal ?? null,
          coverSource: item.display?.coverSource ?? null,
        });
      }
    }
    if (db.key === "records") {
      await downloadAnniversaryImages(items, recordCoverCandidates);
      await downloadSessionImages(items, recordCoverCandidates);
    }
    if (db.key === "people") {
      await downloadDetailCovers(items, peopleCoverCandidates, PEOPLE_COVERS_DIR, "images/sessions/people", "人物");
      await downloadPeopleIcons(items, peopleIconCandidates);
      await downloadPeopleBanners(items, peopleBannerCandidates);
    }
    if (db.key === "tags") {
      await downloadTagIcons(items, tagIconCandidates);
    }
    if (db.key === "others-children") {
      await downloadDetailCovers(items, othersCoverCandidates, OTHERS_COVERS_DIR, "images/sessions/others", "よその子");
    }
    if (db.key === "misc-quotes" && miscFilteredOut > 0) {
      console.log(`  → 表示する？ が no のため伏せた ${miscFilteredOut} 件`);
    }
    if (db.key === "misc-quotes") {
      await downloadQuoteIcons(items, pcIconInfo);
    }
    if (db.key === "memos") {
      await downloadWarningImages(items, warningCandidates);
      await downloadMemoCovers(items, memoCoverCandidates);
      await countMemoImages(items);
    }
    if (db.key === "talk") {
      await downloadWarningImages(items, warningCandidates);
    }
    if (db.key === "talk" && talkShared) {
      let done = 0, withImages = 0, withDividers = 0, withTabs = 0;
      const linkTargets = buildLinkTargets(itemsByDb);
      const talkVideoBudget = { files: 0, bytes: 0 };
      const talkVideoStats = newVideoStats();
      const visible = items;
      for (const item of visible) {
        try {
          item.display = item.display ?? {};
          if (item.locked) {
            // 公開→合言葉付きへ切り替えた直後に、旧本文画像が
            // 平文ファイルで残らないよう先に消す（失敗時も残さない）。
            try {
              for (const f of await readdir(TALK_DIR)) {
                if (f.startsWith(`${item.id}-`)) await unlink(join(TALK_DIR, f));
              }
            } catch { /* 画像 dir 無し等 */ }
            const flow = await fetchEncryptedFlow(item.id,
              { maxDepth: 6, maxCalls: 300, linkTargets });
            item.encrypted = await encryptPayload(pagePasswords.get(item.id), { flow });
            done += 1;
            await new Promise((r) => setTimeout(r, 350));
            continue;
          }
          const flow = await fetchTalkFlow(item.id, undefined, undefined, {
            maxDepth: 6, maxCalls: 300,
            onTruncate: (calls) => console.warn(
              `  ⚠ 壁打ち本文が大きすぎて取得を打ち切りました（${calls}回）: ${item.id}`),
            // ワンクッション内も警告画像クリック後に再生できるよう取り込む。
            skipVideos: false,
            linkTargets,
            videoBudget: talkVideoBudget, videoStats: talkVideoStats,
          });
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
      logVideoStats("壁打ち", talkVideoStats);
    }
    if (db.key === "records" && hiddenSessionStatus > 0) {
      console.log(`  → 状態（未着手／進行中 等）のため伏せた ${hiddenSessionStatus} 件`);
    }
    if (db.key === "talk" && hiddenTalkNegative > 0) {
      console.log(`  → ɢᴇɴʀᴇ が negative のため伏せた ${hiddenTalkNegative} 件`);
    }
    if (db.key === "memos" && hiddenNegative > 0) {
      console.log(`  → ⚠️ネガ寄り のため伏せた ${hiddenNegative} 件`);
    }
    if (db.key === "memos" && hiddenNoLastUpdated > 0) {
      console.log(`  → 最終更新が空欄のため伏せた ${hiddenNoLastUpdated} 件`);
    }

    const trimmedItems = items.map((item) => trimItemForWrite(db.key, item));
    await writeFile(join(DATA_DIR, `${db.key}.json`), JSON.stringify(trimmedItems), "utf-8");
    if (db.key === "records") {
      // TOP用軽量版。ワークフローの cp data/*.json で site/data/ へも
      // 自動でコピーされる（sync.yml の編集は不要）。生成に失敗しても
      // 表示側が records 全件へフォールバックするので同期は止めない。
      try {
        await writeFile(join(DATA_DIR, "top-records.json"),
          JSON.stringify(buildTopRecords(trimmedItems)), "utf-8");
      } catch (err) {
        console.warn(`  ⚠ top-records.json の生成に失敗しました（TOPは全件取得にフォールバック）: ${err.message}`);
      }
    }
    summary.databases[db.key] = {
      name: db.name,
      count: items.length,
      locked: items.filter((i) => i.locked).length,
      cushion: items.filter((i) => i.cushion && !i.locked).length,
      hiddenWithoutPassword,
      ...(db.key === "memos" ? { hiddenNegative, hiddenNoLastUpdated } : {}),
      ...(db.key === "records" ? { hiddenSessionStatus } : {}),
      ...(db.key === "talk" ? { shared: talkShared, hiddenTalkNegative } : {}),
    };
    console.log(`  → ${items.length} 件（うちパスワード付き ${summary.databases[db.key].locked} 件、ワンクッション ${summary.databases[db.key].cushion} 件）を data/${db.key}.json に保存`);
  }

  if (itemsByDb.pc && itemsByDb.tags) {
    const n = applyAttributeTagColors(itemsByDb.pc, itemsByDb.tags);
    await writeFile(join(DATA_DIR, "pc.json"), JSON.stringify(itemsByDb.pc.map((item) => trimItemForWrite("pc", item))), "utf-8");
    console.log(`  → PC の属性タグに tag アイコンの色を付けました（${n} 件）`);
  }

  summary.bodies = await fetchPageBodies(detailCandidates, null,
    { linkTargets: buildLinkTargets(itemsByDb) });
  if (itemsByDb.memos) {
    // 本文が揃った後でカバーと本文画像を照合し、結果を memos.json へ反映する。
    summary.coverBodyMatch = await applyMemoCoverBodyMatch(itemsByDb.memos);
    summary.memoExcerpts = await applyMemoExcerpts(itemsByDb.memos);
    await writeFile(join(DATA_DIR, "memos.json"), JSON.stringify(itemsByDb.memos.map((item) => trimItemForWrite("memos", item))), "utf-8");
  }
  if (itemsByDb.pc) {
    summary.standing = await applyStandingIllustrations(itemsByDb.pc, pcCoverCandidates);
    summary.stickers = await applyPcStickers(itemsByDb.pc, pcCoverCandidates);
    try {
      summary.bubbleFont = await buildBubbleFont(itemsByDb.pc);
    } catch (err) {
      console.warn(`  ⚠ 吹き出しフォント生成に失敗しました（前回の表示を維持）: ${err.message}`);
    }
    summary.pcIcons = await applyPcFaceIcons(itemsByDb.pc, pcCoverCandidates);
    summary.hero = await applyHeroImages(itemsByDb.pc, pcCoverCandidates);
    summary.placeholderCovers = await dropPlaceholderPcCovers(itemsByDb.pc);
    summary.pageCovers = await applyPageCoverImages(itemsByDb.pc, pcCoverCandidates);
    await writeFile(join(DATA_DIR, "pc.json"), JSON.stringify(itemsByDb.pc.map((item) => trimItemForWrite("pc", item))), "utf-8");
    if (itemsByDb.talk) {
      const pcDisp = new Map(itemsByDb.pc.map((i) => [i.id, i.display ?? {}]));
      for (const item of itemsByDb.talk) {
        const ids = Array.isArray(item.display?.pc) ? item.display.pc : [];
        if (!ids.length) continue;
        item.display.pcIcons = ids.map((id) => { const d = pcDisp.get(id) ?? {}; return d.iconImage || d.heroImage || d.coverLocal || ""; });
        item.display.pcColors = ids.map((id) => pcDisp.get(id)?.color ?? "");
      }
      await writeFile(join(DATA_DIR, "talk.json"), JSON.stringify(itemsByDb.talk.map((item) => trimItemForWrite("talk", item))), "utf-8");
    }
    if (itemsByDb.memos) {
      // MEMOカード用：作品リストの名前と関係PCアイコンを埋め込む
      // （一覧表示で works / pc 全体を読み込まなくて済むように）。
      // パスワード付きもPCアイコンだけは他のカード同様に出す
      // （2026-12-27 まる希望）。作品リスト名は足さない。
      // pcIds / pcNames / タイトルは既に公開JSONにある範囲で、
      // アイコン画像自体もPC側で公開済みのものだけを使う。
      const pcDisp = new Map(itemsByDb.pc.map((i) => [i.id, i.display ?? {}]));
      const workById = new Map((itemsByDb.works ?? []).map((i) => [i.id, i.display?.title ?? ""]));
      for (const item of itemsByDb.memos) {
        if (!item.display) continue;
        if (!item.locked) {
          const workIds = Array.isArray(item.display.workIds) ? item.display.workIds : [];
          const workNames = workIds.map((id) => workById.get(id) ?? "").filter(Boolean);
          if (workNames.length) item.display.workNames = workNames;
          else delete item.display.workNames;
        }
        const pcIds = Array.isArray(item.display.pcIds) ? item.display.pcIds : [];
        if (pcIds.length) {
          item.display.pcIcons = pcIds.map((id) => {
            const d = pcDisp.get(id) ?? {};
            return d.iconImage || d.heroImage || d.coverLocal || "";
          });
        }
      }
      await writeFile(join(DATA_DIR, "memos.json"), JSON.stringify(itemsByDb.memos.map((item) => trimItemForWrite("memos", item))), "utf-8");
    }
  }
  summary.pcPanels = await embedPcChildRows(itemsByDb);

  // ルートページ右カラムのプロフィール欄（トグル・貼り付け画像）。
  // 失敗しても前回の top-profile.json を残し、同期全体は止めない。
  try {
    summary.topProfile = await fetchTopProfile(buildLinkTargets(itemsByDb), itemsByDb.supplements ?? []);
  } catch (err) {
    console.warn(`  ⚠ プロフィール欄の取得に失敗しました（前回の表示を維持）: ${err.message}`);
  }

  // 既存画像の WebP 移行（大きい順・段階的）。JSON 参照も書き換えるので、
  // すべての JSON 生成が終わった最後に行う。
  try {
    summary.imageMigration = await migrateExistingImages();
  } catch (err) {
    console.warn(`  ⚠ 画像移行に失敗しました（次回同期で再試行）: ${err.message}`);
  }

  try {
    summary.shareStubs = await generateShareStubs(itemsByDb);
  } catch (err) {
    console.warn(`  ⚠ 共有サムネイル用スタブ生成に失敗しました（次回同期で再試行）: ${err.message}`);
  }

  await writeFile(join(DATA_DIR, "summary.json"), JSON.stringify(summary, null, 2), "utf-8");
  console.log("完了。summary.json を更新しました。");
}

export { encryptPayload, parsePreEncryptedLog, verifyEncryptedLog, parseCcfoliaJson, parseCcfoliaHtml, parseDodontoHtml, parseTablkHtml, parseHtmlLog, getLogPassword, logFileEntries, logFingerprint, getHint, getExternalUrl, warningKind, fetchPageFlow, fetchTalkFlow, talkFlowText, planBodyFetches, flowImageLocals, fetchPageBodies, BODY_NEW_PER_SYNC, FLOW_VERSION, normalizeSpacers, dedupeDuplicateFlowImages, trimItemForWrite, buildTopRecords, downloadImageTo, buildPcChildRows, extractSongVideoUrl, embedChildRowsInFlow, embedPcChildRows, generatedChildRows, flowChildDbLabels, PC_GENERATED_PANEL_LABELS, pageIconColorName, applyAttributeTagColors, pcStandingIllustration, applyHeroImages, applyPageCoverImages, applyStandingIllustrations, applyPcStickers, buildBubbleFont, applyPcFaceIcons, dropPlaceholderPcCovers, isPlaceholderImageUrl, hasMemoLastUpdated, isNegativeTalk, isHiddenSessionStatus, firstFileUrl, topFileUrl, standingFileUrls, warningImageUrl, downloadWarningImages, WARNING_PROP, migrateExistingImages, resizeImageBuffer, imageSpecForRel, applyMemoCoverBodyMatch, applyMemoExcerpts, memoExcerptFromFlow, fingerprintDiff, downloadDetailCovers, DETAIL_DBS, downloadVideoTo, videoExtFromUrl, flowMediaLocals, isCalloutIconLocal, pageIconOf, downloadPeopleIcons, downloadPeopleBanners, sanitizeLinkUrl, bannerFileUrl, bannerFileUrls, isMaruPostName, displayFields, downloadTagIcons, notionBuiltinIcon, buildLinkTargets, linkRelationIcons, extractTopProfileFlow, findTopProfileImage, fetchTopProfile, selectProfileSupplements, PROFILE_SUPPLEMENT_TITLES, generateShareStubs, shareStubHtml, ogTitleFor, ogBaseRel, parseLinkPreviewHtml, fetchLinkPreview };

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error("同期に失敗しました:", err);
    process.exit(1);
  });
}
