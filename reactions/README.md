# post-log-reactions

Post Record (https://post-log.com/) の絵文字リアクション窓口。
Cloudflare Worker + D1 の無料枠で動き、詳細ページごとの絵文字カウントだけを数える。
サイト本体 (GitHub Pages) と Notion 同期には影響しない。窓口が止まってもサイトは普通に見られる。

- Worker URL: https://post-log-reactions.gaogao8974.workers.dev
- コード: `src/index.js` / 設定: `wrangler.toml`

## 仕組み

- 訪問者は登録・ログインなしで絵文字を押せる
- 数えるのは「ページ × 絵文字」の数だけ。誰が押したかは記録しない
- 連打対策として、IPアドレスを日替わりソルトでハッシュ化した値を短時間だけ保持する
  (生IPは保存しない。翌日には同じIPでも別のハッシュになる)
- テーブルは初回リクエスト時に自動で作られる (`CREATE TABLE IF NOT EXISTS`)
  - `reactions(page, emoji, count, PRIMARY KEY(page, emoji))`
  - `rate_limits(ip_hash, page, emoji, window_start, hits, ...)`
- count が 0 以下になった行は削除し、一覧には count > 0 のみ返す

## API仕様

CORS は `https://post-log.com` と `https://www.post-log.com` のみ許可。
それ以外の Origin は 403。

### GET /reactions?page=<key>

そのページの絵文字と数を、数の多い順に返す。

```json
{ "page": "pc/xxxx", "reactions": [ { "emoji": "❤️", "count": 12 } ] }
```

### POST /reactions

```json
{ "page": "pc/xxxx", "emoji": "🍕", "action": "add" }
```

`action` は `"add"` / `"remove"`。増減後の最新一覧を GET と同じ形で返す。

### 入力の制限

- `page`: 英数と `-_/:.#` のみ、1〜200文字
- `emoji`: 単一の絵文字グラフェムのみ (テキスト注入防止)、最大32文字
- 連打制限: 同一IP+page+emoji で1分間に30回まで。超過は 429
- エラーはすべて JSON (`{ "error": "..." }`)

### GET /

動作確認用。`{ "ok": true, "service": "post-log-reactions" }` を返す。

## デプロイ方法

Cloudflare Workers Builds でこのリポジトリを接続し、ルートディレクトリを
`reactions/` に設定すると、`reactions/` 配下の変更が push されるたびに
自動でデプロイされる (あんこがいなくても更新できる)。

手動の場合は `reactions/` で `npx wrangler deploy`。

2026-12-15: Workers Builds 接続済み (Path `/reactions`)。この追記は初回ビルドのトリガー。

前提: Cloudflare 側で D1 データベース `post-log-reactions` が作成済みで、
Worker に変数名 `DB` でバインドされていること (`wrangler.toml` にも同じ設定あり)。

## サイト側統合メモ (未実装)

- 付ける場所: 詳細ページ全部 (PC / 絵 / メモ / SESSION / YOU / よその子など)
- 見た目 (まるがモックアップで選択済み):
  - 右下フローティングバー: 上位3種の絵文字チップ + 「＋」ボタン
  - 「＋」でパネルが開き、全チップと絵文字ピッカーが出る
  - ページ下部にも全リアクションをまとめて表示する
- 鍵付き・ワンクッションのページは、開いた後だけリアクションを表示する
  (開く前は数も見せない)
- 自分が押した状態は localStorage に保持し、再訪時にチップを色付けする。
  もう一度押すと `action: "remove"` で取り消す
- pageキーは詳細ページを一意に指す文字列にする (例: `pc/<id>`, `memo/<id>`)
- 読み込みは詳細ページを開いたときに1回だけ。一覧ページでは読み込まない
- 窓口が応答しなくてもページ表示はそのまま進む作りにする
