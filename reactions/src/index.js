// post-log-reactions: Post Record 絵文字リアクション窓口
// Cloudflare Worker + D1。詳細ページごとの絵文字カウントだけを数える。
// 誰が押したかは記録しない (連打対策用のIPハッシュは日替わりソルトで、
// 生IPは保存しない)。

const ALLOWED_ORIGINS = new Set([
  "https://post-log.com",
  "https://www.post-log.com",
  "http://post-log.com",
  "http://www.post-log.com",
  "https://marupost.github.io",
]);

// pageキー: 英数と -_/:.# のみ、1〜200文字
const PAGE_RE = /^[A-Za-z0-9\-_\/:.#]{1,200}$/;

// 連打対策: 同一IP+page+emoji で1分間に許す回数
const RATE_LIMIT_PER_MINUTE = 30;

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(origin, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(origin),
    },
  });
}

function isValidPage(page) {
  return typeof page === "string" && PAGE_RE.test(page);
}

// 単一の絵文字グラフェムだけを許可する (テキスト注入防止)
function isValidEmoji(emoji) {
  if (typeof emoji !== "string") return false;
  if (emoji.length === 0 || emoji.length > 32) return false;
  if (/[\s\u0000-\u001f\u007f]/u.test(emoji)) return false;
  const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
  const graphemes = [...segmenter.segment(emoji)];
  if (graphemes.length !== 1) return false;
  // 絵文字らしい文字を含むこと (国旗・キーキャップ含む)
  return (
    /\p{Extended_Pictographic}/u.test(emoji) ||
    /^[\u{1f1e6}-\u{1f1ff}]{2}$/u.test(emoji) ||
    /^[0-9#*]\uFE0F?\u20E3$/u.test(emoji)
  );
}

async function ensureTables(db) {
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS reactions (
         page TEXT NOT NULL,
         emoji TEXT NOT NULL,
         count INTEGER NOT NULL DEFAULT 0,
         PRIMARY KEY (page, emoji)
       )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS rate_limits (
         ip_hash TEXT NOT NULL,
         page TEXT NOT NULL,
         emoji TEXT NOT NULL,
         window_start INTEGER NOT NULL,
         hits INTEGER NOT NULL DEFAULT 0,
         PRIMARY KEY (ip_hash, page, emoji, window_start)
       )`
    ),
  ]);
}

async function hashIp(ip) {
  // 日替わりソルト: 翌日には同じIPでも別のハッシュになる
  const day = new Date().toISOString().slice(0, 10);
  const data = new TextEncoder().encode(`post-log-reactions|${day}|${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// 連打チェック。制限内なら true を返し、回数を記録する。
async function checkRateLimit(db, ipHash, page, emoji) {
  const nowSec = Math.floor(Date.now() / 1000);
  const windowStart = nowSec - (nowSec % 60);
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (ip_hash, page, emoji, window_start, hits)
       VALUES (?1, ?2, ?3, ?4, 1)
       ON CONFLICT (ip_hash, page, emoji, window_start)
       DO UPDATE SET hits = hits + 1
       RETURNING hits`
    )
    .bind(ipHash, page, emoji, windowStart)
    .first();
  // 古い窓の掃除 (たまにでよいので毎回軽く)
  await db
    .prepare(`DELETE FROM rate_limits WHERE window_start < ?1`)
    .bind(windowStart - 3600)
    .run();
  return row && row.hits <= RATE_LIMIT_PER_MINUTE;
}

async function listReactions(db, page) {
  const { results } = await db
    .prepare(
      `SELECT emoji, count FROM reactions
       WHERE page = ?1 AND count > 0
       ORDER BY count DESC, emoji ASC`
    )
    .bind(page)
    .all();
  return results.map((r) => ({ emoji: r.emoji, count: r.count }));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    if (url.pathname === "/" && request.method === "GET") {
      return new Response(JSON.stringify({ ok: true, service: "post-log-reactions" }), {
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    if (url.pathname !== "/reactions") {
      return json(origin, 404, { error: "not_found" });
    }

    if (!ALLOWED_ORIGINS.has(origin)) {
      return json(origin, 403, { error: "origin_not_allowed" });
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (!env.DB) {
      return json(origin, 500, { error: "db_not_bound" });
    }

    try {
      await ensureTables(env.DB);

      if (request.method === "GET") {
        const page = url.searchParams.get("page") || "";
        if (!isValidPage(page)) {
          return json(origin, 400, { error: "invalid_page" });
        }
        const reactions = await listReactions(env.DB, page);
        return json(origin, 200, { page, reactions });
      }

      if (request.method === "POST") {
        const text = await request.text();
        if (text.length > 1024) {
          return json(origin, 413, { error: "too_large" });
        }
        let body;
        try {
          body = JSON.parse(text);
        } catch {
          return json(origin, 400, { error: "invalid_json" });
        }
        const { page, emoji, action } = body || {};
        if (!isValidPage(page)) {
          return json(origin, 400, { error: "invalid_page" });
        }
        if (!isValidEmoji(emoji)) {
          return json(origin, 400, { error: "invalid_emoji" });
        }
        if (action !== "add" && action !== "remove") {
          return json(origin, 400, { error: "invalid_action" });
        }

        const ip = request.headers.get("CF-Connecting-IP") || "unknown";
        const ipHash = await hashIp(ip);
        const withinLimit = await checkRateLimit(env.DB, ipHash, page, emoji);
        if (!withinLimit) {
          return json(origin, 429, { error: "rate_limited" });
        }

        if (action === "add") {
          await env.DB.prepare(
            `INSERT INTO reactions (page, emoji, count) VALUES (?1, ?2, 1)
             ON CONFLICT (page, emoji) DO UPDATE SET count = count + 1`
          )
            .bind(page, emoji)
            .run();
        } else {
          await env.DB.prepare(
            `UPDATE reactions SET count = count - 1
             WHERE page = ?1 AND emoji = ?2 AND count > 0`
          )
            .bind(page, emoji)
            .run();
          // 0以下になった行は消す (一覧には count>0 のみ返す)
          await env.DB.prepare(
            `DELETE FROM reactions WHERE page = ?1 AND emoji = ?2 AND count <= 0`
          )
            .bind(page, emoji)
            .run();
        }

        const reactions = await listReactions(env.DB, page);
        return json(origin, 200, { page, reactions });
      }

      return json(origin, 405, { error: "method_not_allowed" });
    } catch (err) {
      return json(origin, 500, { error: "internal_error" });
    }
  },
};
