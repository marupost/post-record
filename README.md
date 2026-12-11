# Post Record — 個人まとめサイト

作者まる｜ポスト（佐藤まる）の TRPG・ゲーム活動の個人まとめサイト。
元データは Notion の「𝗣𝗼𝘀𝘁 𝗥𝗲𝗰𝗼𝗿𝗱」ページと、その配下の 11 データベース。

- 起点ページ: `22597533-5d7b-8050-98a7-e540760e7031`
- 調査まとめ: `../post-record-survey.md`（リポジトリ外の参考資料。リポジトリに移すときは `docs/` に置くこと）
- 規模: 約 4,400 件（PC 343 / 記録 1,512 / よその子 1,076 が中心）
- ナビ: TOP / UPDATE / SESSION / PC / MEMO・ILLUST / YOU

## 方針

- **Notion を唯一の情報源（SSOT）にする。** サイトの文章・一覧はすべて Notion から生成する。サイト側で直接編集しない。
- **公開サイト。** 基本は全部出す。ただしネタバレ / NSFW のページだけ鍵付きにする。パスワードはページごとに違い、Notion の各ページの `パスワード` 欄（テキスト型）で指定する。パスワードが空の対象ページは暗号化できないため一覧から伏せる（→ `docs/password-design.md`）。
- **デザイン: シンプルで見やすく、少しスタイリッシュ。** PC 閲覧推奨。転載・AI 学習禁止、ネタバレは自己責任の注意書きをトップに常設する。
- **Muse に依存しない。** Muse が使えなくなっても、Notion を更新するだけでサイトが更新され続ける。

## 仕組み（GitHub Pages + GitHub Actions）

```
Notion（Post Record）
  │  Notion API で取得（毎時）
  ▼
GitHub Actions（.github/workflows/sync.yml）
  │  scripts/fetch-notion.mjs が data/*.json を生成
  │  変更があればコミット
  ▼
GitHub Pages（静的ホスティング）
  │  site/ をそのまま公開
  ▼
読者が見るサイト
```

- 同期頻度: **毎時**（cron `0 * * * *`、日本時間で毎時 0 分ごろ。GitHub Actions の遅延で多少ずれることがある）
- 手動実行もできる: Actions タブ → `sync` → Run workflow
- デプロイ: GitHub Pages（`site/` を公開。Pages の Source は GitHub Actions を想定）
- ビルドはしない。`site/` は素の HTML / CSS / JS。`data/*.json` を `site/data/` にコピーして公開する。

## セットアップ

### 1. リポジトリを作る

1. GitHub で空のリポジトリを作る（例: `post-record-site`、公開リポジトリ）。
2. この土台をそのままプッシュする。プッシュはまだしないこと（土台作りの段階ではローカルのみ）。
3. Settings → Pages → Build and deployment → Source を **GitHub Actions** にする。

### 2. Notion 連携トークンを作る（Muse の OAuth とは別）

これが一番大事なポイント。**Muse 経由の Notion 連携（OAuth）は、GitHub Actions からは使えない。** そのため GitHub Actions 専用のトークンを別に作る。

1. Notion で [https://www.notion.so/my-integrations](https://www.notion.so/my-integrations) を開き、「新しいインテグレーション」を作る（名前は例: `post-record-sync`）。
2. 作ったインテグレーションのシークレット（`ntn_…`）をコピーする。
3. Post Record のページと、配下の 11 データベースそれぞれで「共有」→ インテグレーションを追加する。**追加していない DB は API から読めない。**
4. GitHub リポジトリの Settings → Secrets and variables → Actions → New repository secret で、名前 `NOTION_TOKEN`、値にシークレットを入れる。
5. **トークンをチャット・コード・Issue に平文で書かない。** `.env` にも入れない（`.gitignore` 済み）。

### 3. 初回同期を確認する

1. Actions タブで `sync` を手動実行する。
2. `data/*.json` が更新され、Pages がデプロイされるのを確認する。
3. 公開 URL（`https://<ユーザー名>.github.io/<リポジトリ名>/`）を開く。

## ファイル構成

```
.
├── README.md                      このファイル
├── package.json                   @notionhq/client ほか
├── .gitignore
├── .github/workflows/sync.yml     毎時同期 + Pages デプロイ
├── scripts/
│   └── fetch-notion.mjs           Notion API → data/*.json（+ 鍵付きページの暗号化）
├── data/                          同期で生成される JSON（生成物。手編集しない）
│   └── .gitkeep
├── site/                          公開する静的サイト
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   └── data/                      デプロイ時に data/*.json をコピーする先
│       └── .gitkeep
└── docs/
    └── password-design.md         個別ページのパスワード方式
```

## 11 データベース（collection ID）

調査ファイル `post-record-survey.md` §2 より。`scripts/fetch-notion.mjs` の `DATABASES` と同じ。

| DB | 件数 | collection ID |
|---|---|---:|
| PC | 343 | `05bf2a43-2915-4855-ac56-f0159c8ac5fd` |
| 記録（通過済み） | 1,512 | `891c56ff-a036-487b-ac89-5d71dd2f325d` |
| tag | 310 | `21e97533-5d7b-8081-8ba3-000bf093d6bc` |
| イメソン | 86 | `26697533-5d7b-80fb-b8c0-000b06799b32` |
| パロディ | 20 | `24297533-5d7b-80db-b2cf-000bd7b31151` |
| 遊んだもの一覧 | 137 | `e85b47af-2a87-4edb-a2a2-d539e26fb262` |
| 一緒に遊んだ人 | 198 | `e7c299fd-ab1a-457a-96f7-ca380c9be05d` |
| 感想・絵・動画 | 291 | `f824980d-e4eb-494f-99d3-5184549ee994` |
| 補足所 | 41 | `22297533-5d7b-80c4-bbc5-000bb22039e9` |
| よその子 | 1,076 | `b0e2a638-789d-4b7e-a0c3-c4a2ea84a4e7` |
| ゲーム三昧 | 418 ※ | `1cd97533-5d7b-8020-8819-000b8926cca1` |

※ ゲーム三昧は「ゲーム」ビュー（※除外）の件数。全件は未確認。

## 注意点

- **ネタバレ・NSFW**: 感想・絵・動画の `ネタバレ有無` / `ᴛʏᴘᴇ` を見て、ネタバレ有りはワンクッション表示にする。NSFW の扱いは作者確認。
- **非公開・引退・ロストの PC**: PC の `状態` に「非公開」がある。同期時に除外するかどうかは `scripts/fetch-notion.mjs` の TODO を参照。
- **画像**: Notion の画像は署名付き URL で期限切れになる。同期時にダウンロードして自前ホスティングするのが正式な対応（TODO）。今は画像なしで一覧・テキスト中心にしている。
- **LaTeX 装飾**: `$…$` をデザイン表現に流用している箇所が多い（PC の一言紹介、tag の説明、パロディ欄など）。そのまま HTML 化せず、バッジ・見出しに変換する方針（TODO）。
- **件数が多い**: 記録 1,512 件・よその子 1,076 件は 1 ページに並べない。ページネーション＋検索＋フィルタ必須。API のページネーションも `fetch-notion.mjs` で処理する。

## TODO（リポジトリ決定後にやること）

- [ ] リポジトリ名を決めてプッシュする
- [ ] `NOTION_TOKEN` を GitHub Secrets に入れる
- [ ] Pages の Source を GitHub Actions にする
- [ ] 初回同期を実行して `data/*.json` の中身を確認する
- [ ] 最初に鍵を付けるページを決める（パスワード欄の運用を決める）
- [ ] 画像ダウンロード＋自前ホスティングを実装する
- [ ] LaTeX 装飾の変換ルールを決める
- [ ] 記録・よその子のページネーションを実装する
