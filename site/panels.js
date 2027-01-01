// app.js より先に読み込む補助スクリプト（index.html の script 順）。
// app.js がアップロード上限に近いため、PC 詳細パネルの行一覧・関係欄・
// 縦長カードのカルーセル（TOP / 立ち絵）はこちらに置く。
// esc / richTextHtml / pcColor 等は app.js 側の定義を、呼ばれる時点で使う。

// ---- 縦長カードのカルーセル（TOP ヒーロー / PC 詳細の立ち絵）----
// 真ん中のカードが一番大きく、両側は少し小さく・暗く、
// 両端（|offset| >= 2）はぼかして背景に溶けさせる。
// offset は中心からの符号付き距離（中心 0、右が正）。
function carouselIndex(current, delta, count) {
  if (!count) return 0;
  return ((current + delta) % count + count) % count;
}
// i 番目のカードの中心からの距離。円環の最短距離で、
// ちょうど反対側（偶数枚のとき）は右側（正）に置く。
function carouselOffset(i, index, count) {
  let d = carouselIndex(i, -index, count);
  if (d > count / 2) d -= count;
  return d;
}
// TOP ヒーローで表示範囲（|offset| <= 3）の外にあるカードの横位置。
// CSS には ±3 までの --x しかないため、未指定だと --x: 0% 扱いで
// 透明なカードが真ん中に重なってしまう。切り替えで表示範囲へ入る／
// 出るカードが真ん中を横切って「真ん中だけ2枚」に見える原因になる
// ので、符号の側のさらに外側へ置いておく。
function heroHiddenX(offset) {
  return Math.abs(offset) > 3
    ? `${Math.sign(offset) * (222 + (Math.abs(offset) - 3) * 62)}%`
    : "";
}
// カルーセル内のカード全部に offset を付け直す。
// 中心カードだけフォーカス可能にし、中心の画像だけ拡大対象にする。
function carouselApply(root) {
  const cards = [...root.querySelectorAll(".vcard")];
  const index = Number(root.dataset.index) || 0;
  const isHero = root.classList.contains("hero-carousel");
  cards.forEach((card, i) => {
    const offset = carouselOffset(i, index, cards.length);
    const previous = Number(card.dataset.offset);
    // 円環の反対側へ回るカード（例: -7 → +7）はどちらも表示範囲外。
    // そのまま遷移させると画面を横切る残像になるため、遷移なしで
    // 反対側の外へ瞬間移動させる（見えているカードの滑りは残す）。
    const wrapJump = isHero && Number.isFinite(previous)
      && Math.abs(offset - previous) > 1
      && Math.abs(offset) > 3 && Math.abs(previous) > 3;
    if (wrapJump) card.classList.add("vcard--no-transition");
    card.dataset.offset = String(offset);
    if (isHero) {
      const hiddenX = heroHiddenX(offset);
      if (hiddenX) card.style.setProperty("--x", hiddenX);
      else card.style.removeProperty("--x");
    }
    card.classList.toggle("vcard--center", offset === 0);
    card.tabIndex = offset === 0 ? 0 : -1;
    card.setAttribute("aria-hidden",
      (root.classList.contains("pc-illust-stack") ? offset !== 0 : Math.abs(offset) > 3)
        ? "true" : "false");
    const img = card.querySelector("img");
    if (img) img.classList.toggle("zoomable", offset === 0 && card.dataset.zoom === "1");
    if (wrapJump) {
      // 新しい位置を一度描画させてから遷移を戻す。
      void card.offsetWidth;
      card.classList.remove("vcard--no-transition");
    }
  });
  const count = root.querySelector(".vcard-count");
  if (count) count.textContent = `${index + 1} / ${cards.length}`;
  pcIllustWideSync(root);
  pcIllustSelectorSync(root);
}
function carouselStep(root, delta) {
  const cards = root.querySelectorAll(".vcard");
  if (cards.length < 2) return;
  root.dataset.index = String(carouselIndex(Number(root.dataset.index) || 0, delta, cards.length));
  carouselApply(root);
}
// 横のカードを押したらそのカードを中心へ持ってくる。
function carouselGoTo(root, card) {
  const cards = [...root.querySelectorAll(".vcard")];
  const i = cards.indexOf(card);
  const current = Number(root.dataset.index) || 0;
  if (i < 0 || i === current) return false;
  root.dataset.index = String(i);
  carouselApply(root);
  return true;
}
function vcardNavHtml(label) {
  return `<button type="button" class="vcard-nav vcard-nav--prev" data-carousel-step="-1" aria-label="前の${label}">‹</button>`
    + `<button type="button" class="vcard-nav vcard-nav--next" data-carousel-step="1" aria-label="次の${label}">›</button>`;
}

// TOP ヒーローの抽選対象：プロパティ「TOP用」に画像が登録されている
// PCだけ（共通プレースホルダ 00.png 等は同期側で除外済み）。
// アイコン・立ち絵・カバーへの代替はしない。候補が少なければ
// その枚数だけ出し、空カードは作らない。
function heroPool(pcList) {
  return (pcList ?? []).filter((p) => !p.locked
    && asString(p.display?.heroImage)
    && p.display?.heroSource === "top");
}
// 重複なしで count 人をランダムに選ぶ（ページ更新のたびに変わる）。
function pickRandomPcs(pcList, count, rng = Math.random) {
  const pool = [...heroPool(pcList)];
  const picked = [];
  while (pool.length && picked.length < count) {
    picked.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }
  return picked;
}
function heroCardHtml(p, i, total) {
  const d = p.display ?? {};
  const color = pcColor(p);
  const offset = carouselOffset(i, 0, total);
  // 初回表示のフェードインは左のカードから順に遅らせる。
  // デスクトップでも分かるよう、間隔は少し長めにする。
  const enterDelay = Math.abs(offset) <= 3 ? (offset + 3) * 140 : 0;
  const hiddenX = heroHiddenX(offset);
  const style = ` style="${color ? `--pc-color:${esc(color)};` : ""}${hiddenX ? `--x:${hiddenX};` : ""}--enter-delay:${enterDelay}ms"`;
  const reading = asString(d.reading);
  // TOP用画像を枠いっぱいに拡大して表示する（cover）。
  // 読めなければアイコン等へ代替せず、カード自体を外す。
  const src = asString(p._heroSrc) || asString(d.heroImage);
  const fallbacks = [];
  return `<article class="vcard hero-card" data-offset="${offset}" tabindex="${i === 0 ? 0 : -1}"${style} data-detail-db="pc" data-detail-id="${esc(p.id)}">
    <img class="vcard-img" src="${esc(src)}" alt="" loading="${Math.abs(offset) <= 1 ? "eager" : "lazy"}"${offset === 0 ? ' fetchpriority="high"' : ""} decoding="async" data-fallbacks="${esc(fallbacks.join("|"))}" onerror="const f=(this.dataset.fallbacks||'').split('|').filter(Boolean);if(f.length){this.dataset.fallbacks=f.slice(1).join('|');this.src=f[0];}else{this.closest('.hero-card')?.remove();}">
    <div class="vcard-plate">
      ${reading ? `<span class="vcard-reading">${richTextHtml(reading)}</span>` : ""}
      <span class="vcard-name">${richTextHtml(p.title)}</span>
    </div>
  </article>`;
}
// TOP ヒーロー：ランダムな PC を縦長カードで並べ、‹ › で切り替える。
// 中心カードを押すと PC 詳細へ、横のカードを押すと中心へ移動する。
let heroRendered = false;
function heroImageCandidates(p) {
  const d = p?.display ?? {};
  return p?.display?.heroSource === "top" ? [asString(d.heroImage)].filter(Boolean) : [];
}
// 画像の事前確認（全候補を読み込んでから出す）は表示を遅らせるため行わない。
// 読めない画像はカード側の onerror でカード自体を外して
// カルーセルを組み直す（空カードを残さない）。
async function renderTopHero(data) {
  const box = document.getElementById("top-hero-cards");
  if (!box || heroRendered) return;
  if (data.failed.has("pc")) { box.innerHTML = ""; return; }
  heroRendered = true;
  // 画像確認中もカルーセル分の高さを確保し、注意書きや下の
  // BIRTHDAY 見出しへ重ならないようにする。
  box.innerHTML = `<div class="vcarousel hero-carousel hero-carousel--loading" aria-hidden="true"></div>`;
  const picked = pickRandomPcs(data.pc, 15);
  if (!picked.length) { box.innerHTML = ""; return; }
  // 初回描画だけ、上からフェードインさせる。画像が届く前に
  // アニメーションが終わってしまわないよう、見えているカードの
  // 画像が読み込める（最大1秒待つ）まで開始状態で止めておく。
  // 終わったらクラスを外し、‹ › 切り替えでは再び動かさない。
  box.innerHTML = `<div class="vcarousel hero-carousel hero-carousel--enter-pending" data-index="0" tabindex="0" aria-label="PC">
    ${picked.map((p, i) => heroCardHtml(p, i, picked.length)).join("")}
    ${vcardNavHtml("PC")}
  </div>`;
  const root = box.querySelector(".hero-carousel");
  carouselApply(root);
  root.addEventListener("error", (e) => {
    if (e.target?.tagName === "IMG") requestAnimationFrame(() => carouselApply(root));
  }, true);
  let enterTimer = null;
  let enterCancelled = false;
  const endEnter = () => {
    enterCancelled = true;
    if (enterTimer) clearTimeout(enterTimer);
    if (root.classList.contains("hero-carousel--enter-pending")
      || root.classList.contains("hero-carousel--enter")) {
      // フェードイン途中で切り替え操作が来たら、アニメーション途中の
      // 位置から遷移を始めず、いったん定位置へ遷移なしで戻してから
      // 次の切り替えを滑らせる（落下途中のカードが真ん中に残る
      // 「2枚重なり」の残像を防ぐ）。
      root.classList.add("hero-carousel--no-transition");
      root.classList.remove("hero-carousel--enter-pending", "hero-carousel--enter");
      void root.offsetWidth;
      root.classList.remove("hero-carousel--no-transition");
    }
  };
  // まるの明示希望により、OSの「動きを減らす」設定でも
  // フェードインは出す（以前はここで即終了していたため、
  // PCではアニメーション自体が起きていなかった）。
  {
    const visibleImgs = [...root.querySelectorAll(".hero-card")]
      .filter((card) => Math.abs(Number(card.dataset.offset) || 0) <= 3)
      .map((card) => card.querySelector("img"))
      .filter(Boolean);
    const ready = visibleImgs.map((img) => {
      if (img.complete) return img.decode ? img.decode().catch(() => {}) : Promise.resolve();
      return new Promise((resolve) => {
        img.addEventListener("load", resolve, { once: true });
        img.addEventListener("error", resolve, { once: true });
      });
    });
    const wait = new Promise((resolve) => setTimeout(resolve, 350));
    Promise.race([Promise.all(ready), wait]).then(() => {
      if (enterCancelled) return;
      // 開始状態を1フレーム描画してから動かし、瞬間移動に見せない。
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (enterCancelled) return;
        root.classList.replace("hero-carousel--enter-pending", "hero-carousel--enter");
        enterTimer = setTimeout(endEnter, 2300);
      }));
    });
  }
  root.addEventListener("click", (e) => {
    endEnter();
    const nav = e.target.closest?.("[data-carousel-step]");
    if (nav) { carouselStep(root, Number(nav.dataset.carouselStep) || 0); return; }
    const card = e.target.closest?.(".vcard");
    if (card && carouselGoTo(root, card)) {
      // 中心へ移動しただけなので、詳細は開かない。
      e.stopPropagation();
      e.preventDefault();
    }
  });
  root.addEventListener("keydown", (e) => {
    endEnter();
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      carouselStep(root, e.key === "ArrowRight" ? 1 : -1);
      return;
    }
    if (e.key !== "Enter") return;
    const card = e.target.closest?.(".vcard");
    if (card && carouselGoTo(root, card)) {
      e.stopPropagation();
      e.preventDefault();
    }
  });
}

// PC 詳細の立ち絵：中央に表示中の1枚だけを出す（両脇の覗き
// カードと ‹ › は廃止し、右下の細め長方形サムネイルで選ぶ
// 選択式に置き換えた。案E改1、まる依頼 2026-12-15）。
// 1枚だけのときも同じ表示で、選択欄は出さない。
// 全体が切れずに見えるよう画像は contain。
// 横長（幅 ≧ 高さ）の立ち絵は中心枠だと小さく寂しくなるため、
// 案Dとして左右カードの下まで全幅に伸ばす（CSS の
// .pc-hero--wide-illust）。判定は画像の実寸が分かる読み込み後に
// 行い、中心の絵が横長のときだけヒーローにクラスを付ける。
// 切り替えで縦長に戻ればクラスが外れて従来表示に戻る。
// 選択欄はカードに収めず、長方形の画像をそのまま縦並びに置く。
const PC_ILLUST_WIDE_RATIO = 1;
function pcIllustWideMark(img) {
  const card = img?.closest?.(".illust-card");
  if (!card || !img.naturalWidth || !img.naturalHeight) return null;
  card.dataset.wide = img.naturalWidth >= img.naturalHeight * PC_ILLUST_WIDE_RATIO ? "1" : "0";
  return card;
}
function pcIllustWideSync(root) {
  if (!root?.classList?.contains("pc-illust-stack")) return;
  const center = root.querySelector('.illust-card[data-offset="0"]');
  const img = center?.querySelector("img");
  if (img) pcIllustWideMark(img);
  root.closest(".pc-hero")?.classList.toggle(
    "pc-hero--wide-illust", center?.dataset.wide === "1");
}
function pcIllustWideCheck(img) {
  const card = pcIllustWideMark(img);
  if (card) pcIllustWideSync(card.closest(".pc-illust-stack"));
}
function pcIllustStackHtml(srcs) {
  const cards = srcs.map((src, i) => `<article class="vcard illust-card" data-offset="${carouselOffset(i, 0, srcs.length)}" data-zoom="1" tabindex="${i === 0 ? 0 : -1}" aria-hidden="${i === 0 ? "false" : "true"}">
    <img class="vcard-img vcard-img--contain${i === 0 ? " zoomable" : ""}" src="${esc(src)}" title="クリックで拡大" alt="" decoding="async" onload="pcIllustWideCheck(this)" onerror="this.closest('.vcard').remove()">
  </article>`).join("");
  return `<div class="vcarousel pc-illust-stack${srcs.length === 1 ? " pc-illust-stack--single" : ""}" data-index="0" data-count="${srcs.length}" tabindex="0" aria-label="立ち絵">${cards}</div>`;
}
// 右下（タグカードの下）の選択欄。カード枠・見出しは付けず、
// 細めの横長長方形サムネイルをそのまま置く。
// 基本5行に収めるため、5枚までは1列、6〜10枚は2列、
// 11枚以上は3列にする。1枚だけの PC では出さない。
// 番号は縦に1,2,3…と進む列優先配置（2026-12-24 まる依頼）。
// 行数をCSS変数で渡し、styles.css の grid-auto-flow: column で
// 左列を上から埋める（例: 6枚2列なら左1-3、右4-6）。
function pcIllustSelectorHtml(srcs) {
  if (!srcs || srcs.length < 2) return "";
  const cols = srcs.length <= 5 ? 1 : srcs.length <= 10 ? 2 : 3;
  const rows = Math.ceil(srcs.length / cols);
  const buttons = srcs.map((src, i) => `<button type="button" class="pc-illust-select-btn${i === 0 ? " is-active" : ""}" data-illust-index="${i}" aria-pressed="${i === 0 ? "true" : "false"}" aria-label="立ち絵 ${i + 1} を表示">
      <img src="${esc(src)}" alt="" loading="lazy" decoding="async" onerror="this.closest('.pc-illust-select-btn')?.remove()">
      <span class="pc-illust-select-num" aria-hidden="true">${i + 1}</span>
    </button>`).join("");
  return `<div class="pc-illust-select pc-illust-select--cols-${cols}" style="--illust-select-rows:${rows}" data-count="${srcs.length}" role="group" aria-label="立ち絵を選ぶ">${buttons}</div>`;
}
function pcIllustSelectorSync(stack) {
  if (!stack?.classList?.contains("pc-illust-stack")) return;
  const hero = stack.closest(".pc-hero");
  if (!hero) return;
  const index = Number(stack.dataset.index) || 0;
  hero.querySelectorAll(".pc-illust-select-btn").forEach((btn) => {
    const on = Number(btn.dataset.illustIndex) === index;
    btn.classList.toggle("is-active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });
}
function pcIllustSelect(stack, index) {
  const cards = stack?.querySelectorAll(".vcard");
  if (!cards || index < 0 || index >= cards.length) return;
  stack.dataset.index = String(index);
  carouselApply(stack);
}
// 立ち絵切り替えは offset の変更に伴う横スライド
// （CSS transition）だけで行う。中心以外は見せないので、
// 選んだ絵が中央へ寄ってくる動きだけが残る。
function pcIllustStackStep(stack, delta) {
  carouselStep(stack, delta);
}
function pcIllustStackGoTo(stack, card) {
  return carouselGoTo(stack, card);
}

// PC 詳細の台詞：立ち絵の背景だけに影文字で出す
// （2026-12-18 まる決定。複数台詞はA＋G案＝発言まとめ風・丸ごと、
// 台詞1つは主役大きく）。前面の台詞は出さず、
// 太め明朝の全文縦書きを立ち絵・左右カード・ステッカーの
// 下（背景レイヤー）に置く。文字色はPCカラーで、背景と
// 同化しそうな明るさはCSS側で少し調整する。列数は偶数
// （2／4／6／8列）にし、中央の列が立ち絵に丸ごと隠れない
// ようにする。台詞が複数ある場合は一つ目だけ常に濃く、他は薄く固定する。同じ台詞が
// 連続して重なっている場合は1つだけ出す。
function pcQuoteBubbles(quote) {
  const bubbles = [];
  for (const bubble of quote ?? []) {
    const lines = (bubble ?? []).map((line) => String(line ?? ""))
      .filter((line) => line.trim());
    if (!lines.length) continue;
    const prev = bubbles[bubbles.length - 1];
    if (prev && prev.join("\n") === lines.join("\n")) continue;
    bubbles.push(lines);
  }
  return bubbles;
}
function pcQuotesHtml(quote) {
  const bubbles = pcQuoteBubbles(quote);
  if (!bubbles.length) return "";
  // 台詞1つだけはG案（主役だけ大きく）：現行の大きな縦書き影文字。
  if (bubbles.length === 1) {
    const bubble = bubbles[0];
    // 改行されている台詞はそのまま改行する（行ごとに列を分ける）。
    const columns = bubble;
    const cols = Math.max(2, columns.length % 2 ? columns.length + 1 : columns.length);
    const charsPerCol = Math.max(1, ...columns.map((line) => [...line].length));
    return `<div class="pc-quotes"><div class="pc-quote is-active" style="--quote-chars:${charsPerCol};--quote-cols:${cols}" aria-label="${esc(bubble.join(" "))}">`
      + columns.map((col) => `<span class="pc-quote-col" aria-hidden="true">${esc(col)}</span>`).join("")
      + "</div></div>";
  }
  // 複数台詞はA案（発言まとめ風・丸ごと、2026-12-18 まる選択）。
  // まとまってる台詞はバラバラにせず、台詞1つ1つ丸ごとのブロックで
  // 縦書き・横書きを混ぜて同時表示し、位置は固定したまま一つ目の
  // 台詞だけ常に濃く大きくする。同時表示は最大8件で、
  // それ以上は強調に合わせて表示窓が移る（密度上限）。
  const quotes = bubbles.map((bubble, i) => {
    const slot = i % 8;
    const vertical = slot === 1 || slot === 2 || slot === 5 || slot === 7;
    const text = bubble.join("\n");
    const len = [...text].length;
    // 長い台詞ほど小さくするが、現在の台詞が小さく薄くて
    // 読めなくならないよう下限を保ち、丸ごとのまま折り返して
    // 収める（2026-12-18 まる報告の修正）。
    const size = vertical
      ? Math.max(20, Math.min(44, Math.round(520 / Math.max(10, len))))
      : Math.max(22, Math.min(slot === 0 || slot === 3 ? 46 : 34,
          Math.round((slot === 0 || slot === 3 ? 980 : 700) / Math.max(12, len))));
    return `<div class="pc-quote pc-quote--slot pc-quote--slot-${slot} ${vertical ? "pc-quote--vertical" : "pc-quote--horizontal"}${i === 0 ? " is-active" : ""}" data-quote-index="${i}" style="--q-size:${size}px" aria-label="${esc(bubble.join(" "))}"${i === 0 ? "" : ' aria-hidden="true"'}${i >= 8 ? " hidden" : ""}>`
      + `<span class="pc-quote-text" aria-hidden="true">${esc(text)}</span></div>`;
  }).join("");
  return `<div class="pc-quotes pc-quotes--multi">${quotes}</div>`;
}
// 台詞の入れ替え：複数ある場合だけ5秒ごとに次の影文字へ
// フェードで切り替える。ステージにホバー／フォーカスしている
// 間とタブが隠れている間はタイマーを止める。台詞が1つだけ
// なら静止する（ドットも出ていない）。
function initPcQuoteRotation(root) {
  // 一つ目の台詞だけ常に濃い状態で固定し、時間経過で濃さを
  // 変えない（2026-12-18 まる希望）。ドット・ホバー停止も廃止。
  return;
}
// PC 詳細「関係」欄の1件（アイコン＋名前/呼び方/説明）。
// Notion では左に小さいアイコン、右に色付き縦線＋名前、
// 「呼び方」、PL ラベル、説明文が並ぶ形。flow ではカラムが
// ほぐれて 画像→引用（名前 PL：…／「呼び方」）→説明 の順で来る。
// 関係欄の色は Notion 本文の色指定から取る（まる希望 2026-12-16）。
// PL 部分の背景色指定（red_background 等）を最優先し、次に引用内の
// 文字色、最後に引用ブロック自体の色。どれも無ければ従来通り
// ページの PC カラー（CSS の --pc-color）に任せる。
function relColorOf(richOpts = {}) {
  const names = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
  const base = (raw) => {
    const c = String(raw ?? "");
    const b = c.endsWith("_background") ? c.slice(0, -"_background".length) : c;
    return names.includes(b) ? b : "";
  };
  const segs = Array.isArray(richOpts.quoteRich) ? richOpts.quoteRich : [];
  const bg = segs.find((s) => String(s?.c ?? "").endsWith("_background") && base(s.c));
  if (bg) return base(bg.c);
  const fg = segs.find((s) => base(s?.c));
  if (fg) return base(fg.c);
  return base(richOpts.color) || base(richOpts.quoteColor);
}
function relEntryHtml(image, quoteText, descText, richOpts = {}) {
  const rawQuote = String(quoteText ?? "");
  const lines = rawQuote.split("\n");
  const first = (lines[0] ?? "").trim();
  const m = first.match(/^(.*?)[\u3000\s]{2,}PL[：:]\s*(.+?)[\u3000\s]*$/);
  const name = m ? m[1].trim() : first;
  const pl = m ? m[2].trim() : "";
  const nick = lines.slice(1).join("\n").trim();
  const color = relColorOf(richOpts);
  const colorCls = color ? ` notion-color--${color}` : "";
  // 呼び方の色指定／リンクは引用の rich から切り出して残す。
  const nickOffset = lines[0] ? lines[0].length + 1 : 0;
  const nickRich = nick ? parodyRichSlice(richOpts.quoteRich, nickOffset) : null;
  // Notionでアイコン画像に付けられたリンク（同期が href として保持、
  // 関係欄では名前一致で補完した分も含む）がある場合は、アイコンを
  // リンクにする。従来は relEntryHtml が href を捨てていたため、
  // 関係欄のアイコンだけ押せなかった（2026-12-17 ワタヌキの例）。
  const iconHref = typeof flowSegmentHref === "function"
    ? flowSegmentHref({ href: image?.href }) : "";
  const iconImg = image?.src
    ? `<img class="rel-icon-img" data-no-zoom="1" src="${esc(image.src)}" alt="" loading="lazy" decoding="async" onerror="this.closest('.rel-icon').remove()">`
    : "";
  const icon = image?.src
    ? `<figure class="rel-icon">${iconHref ? `<a class="flow-image-link" href="${esc(iconHref)}"${iconHref.startsWith("#") ? (typeof relIconPopupAttrs === "function" ? relIconPopupAttrs(iconHref) : "") : ` target="_blank" rel="noopener noreferrer"`}>${iconImg}</a>` : iconImg}${image.caption ? `<figcaption class="talk-caption">${richTextHtml(image.caption)}</figcaption>` : ""}</figure>`
    : "";
  return `<div class="rel-entry${colorCls}">${icon}<div class="rel-main">
    <div class="rel-head"><span class="rel-name">${richTextHtml(name)}</span>${pl ? `<span class="rel-pl">PL : ${richTextHtml(pl)}</span>` : ""}</div>
    ${nick ? `<div class="rel-nick">${nickRich ? flowRichHtml(nickRich, nick) : richTextHtml(nick)}</div>` : ""}
    ${descText ? `<p class="rel-desc">${flowRichHtml(richOpts.descRich, descText)}</p>` : ""}
  </div></div>`;
}

// PC 詳細パネル（文/絵/曲/記録/同卓者/動画/パロ）の行一覧。
// タグは立ち絵右側にまとめて出しているので本文パネルには出さない。
// label はパネル名（同期が childdb に付ける。古い JSON では
// 行の href から推測する）。
function childDbLabel(rows, label) {
  if (label) return label;
  const list = rows ?? [];
  if (list.some((r) => String(r.href ?? "").startsWith("#others-children/"))) return "同卓者";
  if (list.some((r) => String(r.href ?? "").startsWith("#records/"))) return "記録";
  if (list.some((r) => r.k === "talk") || list.some((r) => !r.href && (r.sub === "Talk" || r.sub === "Daily"))) return "文";
  if (list.some((r) => r.img)) return "絵";
  return "";
}
function childDbRowHtml(r) {
  const cls = /^(default|gray|brown|orange|yellow|green|blue|purple|pink|red)$/.test(r.c || "") ? ` notion-color--${r.c}` : "";
  const inner = `${r.img ? `<img class="childdb-thumb" src="${esc(r.img)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}<span class="childdb-main"><span class="childdb-title">${lockedTitleHtml(r.t || "", r.locked)}</span>${r.sub ? `<span class="childdb-sub">${richTextHtml(r.sub)}</span>` : ""}</span>${r.d ? `<time class="childdb-date">${esc(String(r.d).replace(/-/g, "/"))}</time>` : ""}`;
  return r.href
    ? `<a class="childdb-row${cls}" href="${esc(r.href)}">${inner}</a>`
    : `<div class="childdb-row${cls}">${inner}</div>`;
}
// 一覧は全部出す（欄内スクロール。まる希望 2026-12-16）。
function childDbListHtml(rows) {
  return `<div class="childdb">${(rows ?? []).map(childDbRowHtml).join("")}</div>`;
}
// 同卓者は名前だけのグリッド表示（回数は出さない。まる依頼
// 2026-12-15）。クリック先（よその子詳細）は従来の href のまま。
function childDbNameGridHtml(rows) {
  const list = rows ?? [];
  const chip = (r) => {
    const inner = `<span class="childdb-name-chip-name">${lockedTitleHtml(r.t || "", r.locked)}</span>`;
    return r.href
      ? `<a class="childdb-name-chip" href="${esc(r.href)}">${inner}</a>`
      : `<span class="childdb-name-chip">${inner}</span>`;
  };
  return `<div class="childdb-name-grid">${list.map(chip).join("")}</div>`;
}
// 絵・記録のグリッドカード（ILLUST グリッドの小さい版）。
// 記録はオンマウスで日付・システム・立場を小さく出す
// （タイトルはカード下部に常時あるのでホバーには出さない）。
function childDbGridCardHtml(r, label) {
  const meta = label === "記録"
    ? [r.d ? String(r.d).replace(/-/g, "/") : "", r.sys || "", r.role || ""].filter(Boolean)
    : [];
  // 古い JSON には sys / role が無く sub（立場 / システム）だけがある。
  if (label === "記録" && !r.sys && !r.role && r.sub) {
    meta.push(...String(r.sub).split(" / ").filter(Boolean).reverse());
  }
  const hover = label === "記録" && meta.length
    ? `<div class="childdb-grid-hover">${meta.map((m) => `<span class="childdb-grid-meta">${richTextHtml(m)}</span>`).join("")}</div>`
    : "";
  const badge = label === "絵" && r.sub && !r.locked ? `<span class="memo-count-badge">${esc(r.sub)}</span>` : "";
  // ワンクッション／鍵付きで警告画像（wimg）があれば、ぼかした元画像
  // ではなく警告画像をサムネイルにする（元画像URLは出さない）。
  const warn = (r.cushion || r.locked) ? warningImageSrc(r.wimg) : "";
  const thumbSrc = warn || (r.locked ? "" : (r.img || ""));
  const thumbBlur = Boolean(r.cushion && !warn && thumbSrc);
  // MEMO は画像エリアなしのテキストのみ（タイトル＋最終更新表示＋TYPE）。
  const inner = label === "MEMO"
    ? `<div class="childdb-memo-body"><span class="childdb-memo-title">${lockedTitleHtml(r.t || "", r.locked)}</span>${memoGridMetaHtml(r)}</div>`
    : `<div class="childdb-grid-cover">
      <div class="update-pc-cover--none"><span>NO COVER</span></div>
      ${thumbSrc ? `<img class="update-pc-cover-img${thumbBlur ? " cushion-img" : ""}" src="${esc(thumbSrc)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
      ${badge}
      <span class="childdb-grid-name">${lockedTitleHtml(r.t || (r.locked && label === "記録" && r.d ? String(r.d).replace(/-/g, "/") : ""), r.locked)}</span>
      ${hover}
    </div>`;
  return r.href
    ? `<a class="childdb-grid-card" href="${esc(r.href)}">${inner}</a>`
    : `<div class="childdb-grid-card">${inner}</div>`;
}
// MEMO グリッド：最終更新表示と ᴛʏᴘᴇ（Notion 色チップ）を常時出す。
// 古い JSON では最終更新の日付（d）で代用し、ᴛʏᴘᴇ は出ない。
function memoGridMetaHtml(r) {
  const upd = r.upd ? String(r.upd) : (r.d ? String(r.d).replace(/-/g, "/") : "");
  const types = Array.isArray(r.typ) ? r.typ.filter(Boolean) : [];
  if (!upd && !types.length) return "";
  return `<div class="childdb-memo-meta">${upd ? `<time class="childdb-memo-upd" title="最終更新表示">${richTextHtml(upd)}</time>` : ""}${types.length ? `<span class="badge-row childdb-memo-types" title="ᴛʏᴘᴇ">${colorBadges(types, r.typc)}</span>` : ""}</div>`;
}
function childDbGridHtml(rows, label) {
  const cls = label === "MEMO" ? "childdb-grid childdb-grid--memo" : "childdb-grid";
  return `<div class="${cls}">${(rows ?? []).map((r) => childDbGridCardHtml(r, label)).join("")}</div>`;
}
// PC 詳細：見出しは「文」→「TALK」、「絵」→「ILLUST」と表示する
// （中身の childdb ラベルは元のまま）。文パネルの MEMO 行は抜き出し、
// ILLUST の真下に縦でつながるよう ILLUST タブの below に付ける。
function pcSplitTabsWithMemo(tabs) {
  const list = (tabs ?? [])
    .filter((t) => String(t.label ?? "").trim().normalize("NFKC") !== "タグ")
    .map((t) => ({ ...t, items: [...(t.items ?? [])] }));
  const labelOf = (t) => String(t.label ?? "").trim().normalize("NFKC");
  const bun = list.find((t) => labelOf(t) === "文");
  const e = list.find((t) => labelOf(t) === "絵");
  if (bun) bun.label = "TALK";
  if (e) e.label = "ILLUST";
  if (!bun) return list;
  const isMemo = (r) => r.k === "memo" || (String(r.href ?? "").startsWith("#memos/") && r.k !== "talk");
  const memo = [];
  bun.items = bun.items.flatMap((item) => {
    if (item.type !== "childdb") return [item];
    const rows = item.rows ?? [];
    const m = rows.filter(isMemo);
    if (!m.length) return [item];
    memo.push(...m);
    const rest = rows.filter((r) => !isMemo(r));
    return rest.length ? [{ ...item, rows: rest }] : [];
  });
  if (!memo.length) return list;
  const out = list.filter((t) => t !== bun || t.items.length);
  const memoTab = { label: "MEMO", icon: null, items: [{ type: "childdb", label: "MEMO", rows: memo }] };
  if (e && out.includes(e)) e.below = memoTab;
  else {
    const bIdx = out.indexOf(bun);
    out.splice(bIdx >= 0 ? bIdx + 1 : out.length, 0, memoTab);
  }
  return out;
}
// ---- PC 詳細本文の統一表示（B案＋空消し＋案1、まる承認 2026-12-15）----
// 新テンプレ（DATA/CHARACTER/OTHER 見出し＋タブ）と旧テンプレ
// （コールアウト DATA 3箱＋「▋」説明）を、表示側だけで固定順パネルに
// 振り分ける：DATA/せつめい → TALK｜ILLUST・MEMO → 関係 → 記録 → 曲 → パロ。
// 表示は W2（まる決定 2026-12-16）：DATA 左1/3・説明右2/3 だけ横並び
// （それぞれ縦レール＋ドット）、他欄は枠なし縦ライン1列＋高さ上限＋
// 個別スクロール（CSS 側）。情報量の差で縦の空白が目立たないように。
// 無いセクションは出さない。空のコールアウト・空の「▋」・値のない
// DATA 行は消す。振り分けできない未知ブロックは末尾に原文順のまま
// 残す（消さない）。トグル（伏せ）・ワンクッション・パスワード内は
// 振り分け対象外で閉じたまま。Notion 原文は変更しない。
const PC_UNI_TAB_KEYS = {
  "説明": "desc", "関係": "relation", "文": "bun", "TALK": "bun",
  "絵": "e", "ILLUST": "e", "MEMO": "memo",
  "曲": "song", "ｲﾒｿﾝ": "song", "イメソン": "song",
  "記録": "record", "動画": "video", "パロ": "parody", "パロディ": "parody",
};
const PC_UNI_DATA_LABELS = new Set([
  "職業", "出身", "年齢", "性別", "種族", "身長", "体重", "誕生日",
  "一人称", "二人称", "三人称", "好き", "嫌い", "好物", "備考",
  "ｱﾗｲﾒﾝﾄ", "アライメント", "属性", "所属", "髪色", "瞳色",
]);

function pcUniLabelOf(tab) {
  return String(tab?.label ?? "").trim().normalize("NFKC");
}
// 中身があるか（区切り・空き・空の入れ物だけなら無いものとして扱う）。
function pcUniMeaningful(items) {
  return (items ?? []).some((it) => {
    if (!it || it.type === "divider" || it.type === "spacer") return false;
    if (it.type === "text")
      return Boolean(String(it.text ?? "").trim()) || pcUniMeaningful(it.items);
    if (it.type === "callout" || it.type === "toggle")
      return Boolean(String(it.text ?? "").trim()) || pcUniMeaningful(it.items);
    if (it.type === "tabs") return (it.tabs ?? []).some((t) => pcUniMeaningful(t.items));
    if (it.type === "columns") return (it.columns ?? []).some((c) => pcUniMeaningful(c.items));
    if (it.type === "childdb") return (it.rows ?? []).length > 0;
    if (it.type === "table") return (it.rows ?? []).some((r) => (r ?? []).some((c) => String(c ?? "").trim()));
    return true;
  });
}
// 空の入れ物を落とし、前後の空き・連続の区切り線を畳む（中身の
// 原文は触らない。トグル内には入らない）。空白ブロックの空きは
// 間として個数どおり残す（まる希望 2026-12-20）。
function pcUniClean(items) {
  const out = [];
  for (const it of items ?? []) {
    if (!it) continue;
    if (it.type === "text" && !String(it.text ?? "").trim()
      && !pcUniMeaningful(it.items)) continue;
    if ((it.type === "callout" || it.type === "toggle")
      && !String(it.text ?? "").trim() && !pcUniMeaningful(it.items)) continue;
    if (it.type === "tabs" && !pcUniMeaningful(it.tabs?.flatMap((t) => t.items ?? []))) continue;
    if (it.type === "childdb" && !(it.rows ?? []).length) continue;
    if (it.type === "divider" && (!out.length || out[out.length - 1].type === "divider")) continue;
    out.push(it);
  }
  while (out.length && (out[0].type === "divider" || out[0].type === "spacer")) out.shift();
  while (out.length && (out[out.length - 1].type === "divider"
    || out[out.length - 1].type === "spacer")) out.pop();
  return out;
}
// 「項目チップ＋値」行の項目名と値を取る（重複判定と同じ形）。
function pcUniRowParts(line) {
  const chip = line.match(/^\s*(?:\\[A-Za-z]+(?:\{[^{}]*\})?\s*)*?\\(?:colorbox\{[^{}]*\}|fcolorbox\{[^{}]*\}\{[^{}]*\})\{([^{}]*)\}[\s　]*(.*)$/u);
  if (chip) return { label: pcDedupeNormLabel(chip[1]), value: chip[2].trim() };
  const colon = line.match(/^[\s　]*(.{1,16}?)[\s　]*[：:][\s　]*(.*)$/u);
  if (colon) return { label: pcDedupeNormLabel(colon[1]), value: colon[2].trim() };
  return null;
}
// DATA パネル用：左の個人データと完全一致する行（コールアウトの
// 見出し行など pcDedupeFlow が届かなかった分）と、値のない行を消す。
// 値が次の行（箇条書き・引用など）に続く形は残す。
// 新テンプレ移行後は情報／特有タブの空欄グループが丸ごと消え、
// 区切り線と空白ブロックだけが連続して大きな空白になる（2026-12-28
// まる報告）。DATA 内では区切り・空白の連続を1つに畳み、空になった
// カラムも落とす（本文一般の空白保持には触らない）。
function pcUniDataClean(items, rows) {
  const flat = [];
  for (const it of items ?? []) {
    if (it.type === "text" && ["paragraph", "bulleted_list_item", "numbered_list_item"].includes(it.style ?? "paragraph")) {
      for (const line of String(it.text ?? "").split("\n")) {
        if (line.trim()) flat.push({ ...it, text: line });
        else if (flat.length) flat.push({ type: "spacer" });
      }
    } else if (it.type === "table") {
      const kept = (it.rows ?? []).filter((row) => !Array.isArray(row) || row.length !== 2
        || String(row[1] ?? "").trim());
      if (kept.length) flat.push({ ...it, rows: kept });
    } else if (it.type === "columns") {
      const cols = (it.columns ?? [])
        .map((c) => ({ ...c, items: pcUniDataClean(c.items, rows) }))
        .filter((c) => pcUniMeaningful(c.items));
      if (cols.length === 1) flat.push(...cols[0].items);
      else if (cols.length) flat.push({ ...it, columns: cols });
    } else if (it.type === "tabs") {
      const tabs = (it.tabs ?? [])
        .map((t) => ({ ...t, items: pcUniDataClean(t.items, rows) }))
        .filter((t) => pcUniMeaningful(t.items));
      if (tabs.length) flat.push({ ...it, tabs });
    } else if ((it.type === "callout" || it.type === "toggle") && (it.items ?? []).length) {
      flat.push({ ...it, items: pcUniDataClean(it.items, rows) });
    } else flat.push(it);
  }
  const isRowLine = (it) => it?.type === "text" && pcUniRowParts(String(it.text ?? ""));
  const out = [];
  flat.forEach((it, i) => {
    // 子ブロックを持つ引用は項目行として消さない（中身ごと残す）。
    if (isRowLine(it) && !pcUniMeaningful(it.items)) {
      const { value } = pcUniRowParts(String(it.text ?? ""));
      if (rows?.size && pcDedupeIsDupLine(String(it.text ?? ""), rows)) return;
      if (!value) {
        // 次の中身が別の項目行・区切りの先の項目行・終わりなら値なし。
        let j = i + 1;
        while (flat[j]?.type === "divider" || flat[j]?.type === "spacer") j += 1;
        if (j >= flat.length || isRowLine(flat[j])) return;
      }
    }
    out.push(it);
  });
  // 空欄・重複行を消した跡の区切り線／空白の連続は1つに畳む。
  // 区切り線を含む連続は区切り線1本、空白だけの連続は空白1つ。
  const collapsed = [];
  for (const it of out) {
    const last = collapsed[collapsed.length - 1];
    if ((it.type === "divider" || it.type === "spacer")
      && (last?.type === "divider" || last?.type === "spacer")) {
      if (it.type === "divider" && last.type === "spacer")
        collapsed[collapsed.length - 1] = it;
      continue;
    }
    collapsed.push(it);
  }
  return pcUniClean(collapsed);
}
// 旧テンプレのコールアウト DATA 箱か（項目チップ行を含む）。
function pcUniIsDataCallout(it) {
  if (it?.type !== "callout") return false;
  const lines = [it.text, ...(it.items ?? []).filter((x) => x.type === "text").map((x) => x.text)];
  return lines.some((line) => {
    const first = String(line ?? "").split("\n")[0];
    const parts = pcUniRowParts(first);
    // 項目チップ（colorbox）行がある冒頭コールアウトは DATA 箱。
    // スタイル・真名・通り名などテンプレ違いの項目名も拾う。
    return parts && (PC_UNI_DATA_LABELS.has(parts.label) || /\\(?:f?colorbox)\{/.test(first));
  });
}
// 「▋説明：キャラクター設定」型コールアウトのラベルを取る。
function pcUniBarLabel(it) {
  if (it?.type !== "callout" || !String(it.text ?? "").includes("▋")) return null;
  const plain = latexPlainText(it.text).normalize("NFKC");
  for (const label of ["説明", "関係", "文", "絵", "曲", "ｲﾒｿﾝ", "イメソン", "記録", "動画", "パロ", "DATA"]) {
    if (plain.includes(label)) return label;
  }
  const m = plain.match(/▋\s*([^\s：:]{1,12})/u);
  return m ? m[1] : "";
}

// DATA単独表示（3カラム）用：ラベル行＋その値（箇条書き等）を
// 1グループにまとめ、列の途中でグループが切れないようにする
// （2026-12-28 まる希望「列の一番上はラベルになるように」）。
// 多カラムの break-inside:avoid は直下の子にしか効かないため、
// 行ごとに分かれたままでは「好き」ラベルだけ左列末尾に残り、
// 箇条書きが次列の頭から始まることがあった。長すぎるグループは
// 列に収まらないので分割を許し、ラベルだけが列末尾に残らない
// よう CSS 側で break-after:avoid を付ける。
function pcUniDataGroupHtml(items) {
  const isLabel = (it) => {
    if (it?.type !== "text") return false;
    if (/^heading_[1-4]$/.test(it.style ?? "")) return true;
    if ((it.style ?? "paragraph") !== "paragraph") return false;
    return Boolean(pcUniRowParts(String(it.text ?? "").split("\n")[0]));
  };
  const groups = [];
  let cur = null;
  const push = () => { if (cur?.length) groups.push(cur); cur = null; };
  for (const it of items ?? []) {
    if (!it) continue;
    if (it.type === "divider") { push(); continue; }
    if (isLabel(it) || ["columns", "tabs", "callout", "toggle", "table", "childdb"].includes(it.type)) {
      push();
      cur = [it];
      continue;
    }
    if (!cur) cur = [];
    cur.push(it);
  }
  push();
  const estLines = (group) => group.reduce((n, it) => {
    const text = String(it?.text ?? "");
    return n + Math.max(1, Math.ceil(text.length / 20))
      + (it?.items?.length ?? 0);
  }, 0);
  return groups
    .filter((g) => pcUniMeaningful(g))
    .map((g) => `<div class="pc-uni-data-group${estLines(g) > 16 ? " pc-uni-data-group--long" : ""}">${talkFlowHtml(g, { pcSplit: true })}</div>`)
    .join("");
}

// childRows は同期が詳細 JSON に残した「本文に欄が無い欄」の
// DB 紐づけ行（段階1：文・絵・動画、段階2：曲・記録・同卓者・パロ。
// まる承認 2026-12-15）。
// 本文にそのセクションが既にあるラベルは生やさない（二重表示回避）。
// 行の表示形式・並び・ワンクッション／鍵の扱いは既存パネルと同一
// （childdb 行をそのまま talkFlowHtml へ渡すため）。
function pcUnifiedBodyHtml(rest, item, childRows) {
  const rows = item ? pcDedupeRows(item) : new Map();
  const sections = new Map(); // key -> { label, items }
  const unknown = []; // { label|null, items } 原文順
  let recognized = false;
  const addSection = (key, label, items) => {
    const cleaned = key === "data" ? pcUniDataClean(items, rows) : pcUniClean(items);
    if (!pcUniMeaningful(cleaned)) return;
    // 旧テンプレの説明定型文だけの場合は未記入として出さない
    // （237人に同じ一文だけが入っている。他の文章と一緒なら原文通り残す）。
    if (key === "desc" && cleaned.length === 1 && cleaned[0].type === "text"
      && String(cleaned[0].text ?? "").trim() === "この辺なんか良い感じに書かれている説明文とか。") return;
    recognized = true;
    const cur = sections.get(key);
    if (cur) cur.items.push({ type: "divider" }, ...cleaned);
    else sections.set(key, { label, items: cleaned });
  };
  const addUnknown = (label, items) => {
    const cleaned = pcUniClean(items);
    if (pcUniMeaningful(cleaned)) unknown.push({ label, items: cleaned });
  };

  let seenContent = false; // 旧 DATA 箱は本文冒頭の連続コールアウトだけ対象
  const processItem = (it) => {
    if (!it || it.type === "spacer") return;
    if (it.type === "divider") {
      if (!seenContent) return;
      addUnknown(null, [it]);
      return;
    }
    // - DATA - / - CHARACTER - / - OTHER - 見出しはパネルに吸収する。
    if (it.type === "text" && /^-?\s*(DATA|CHARACTER|OTHER|DISPLAY)\s*-?$/i.test(
      latexPlainText(it.text).normalize("NFKC").replace(/[\s　]+/gu, " ").trim())) {
      seenContent = true;
      return;
    }
    if (it.type === "tabs") {
      seenContent = true;
      if (isSpoilerTabBlock(it.tabs)) { addUnknown(null, [it]); return; }
      const labels = (it.tabs ?? []).map(pcUniLabelOf);
      if (labels.includes("情報") && labels.some((l) => ["嗜好", "他", "特有"].includes(l))) {
        const items = [];
        for (const t of it.tabs) {
          if (items.length && pcUniMeaningful(t.items)) items.push({ type: "divider" });
          items.push(...(t.items ?? []));
        }
        recognized = true;
        addSection("data", "DATA", items);
        return;
      }
      for (const t of pcSplitTabsWithMemo(it.tabs)) {
        const label = pcUniLabelOf(t);
        const displayLabel = String(t.label ?? "").trim() || label;
        const key = PC_UNI_TAB_KEYS[label];
        if (key) addSection(key, displayLabel, t.items);
        else addUnknown(displayLabel || null, t.items);
        if (t.below) addSection("memo", pcUniLabelOf(t.below) || "MEMO", t.below.items);
      }
      return;
    }
    if (isPcNumericStandingTabs(it)) { seenContent = true; return; }
    if (it.type === "columns") {
      // 冒頭カラム（立ち絵＋DATA 等）が残っている形は、カラムの中身を
      // 順に振り分ける。それ以外のカラム配置は原文のまま残す。
      const inner = (it.columns ?? []).flatMap((c) => c.items ?? []);
      const flattenable = inner.some((x) => isPcNumericStandingTabs(x)
        || pcUniBarLabel(x) !== null || pcUniIsDataCallout(x)
        || (x.type === "tabs" && (x.tabs ?? []).some((t) => pcUniLabelOf(t) === "情報")));
      if (flattenable) { inner.forEach(processItem); return; }
    }
    const barLabel = pcUniBarLabel(it);
    if (barLabel !== null) {
      seenContent = true;
      recognized = true;
      if (barLabel === "DATA") addSection("data", "DATA", it.items);
      else if (PC_UNI_TAB_KEYS[barLabel]) addSection(PC_UNI_TAB_KEYS[barLabel], barLabel, it.items);
      else addUnknown(barLabel || null, it.items);
      return;
    }
    if (!seenContent && pcUniIsDataCallout(it)) {
      const items = [
        ...(String(it.text ?? "").trim()
          ? [{ type: "text", style: "paragraph", text: it.text }] : []),
        ...(it.items ?? []),
      ];
      recognized = true;
      addSection("data", "DATA", items);
      return; // DATA 箱が連続する間は冒頭扱いのまま
    }
    seenContent = true;
    addUnknown(null, [it]);
  };
  (rest ?? []).forEach(processItem);

  // 本文に欄が無い欄を DB 紐づけから生やす（固定順・色は既存
  // パネルと同じ。動画は記録・動画・パロ側の位置に入る）。
  // 文の MEMO 行は既存の文タブと同じく ILLUST 真下へ分ける。
  // 既に MEMO セクションがある場合は MEMO 行を二重に出さない。
  // 本文のどこか（未知セクション内含む）に同じ childdb が既に
  // 埋め込まれている場合も生やさない。
  const hasChildDbLabel = (label) => {
    const walk = (items) => (items ?? []).some((it) =>
      (it?.type === "childdb" && String(it.label ?? "").trim() === label)
      || walk(it?.items)
      || (it?.tabs ?? []).some((t) => walk(t.items))
      || (it?.columns ?? []).some((c) => walk(c.items)));
    return [...sections.values()].some((sec) => walk(sec.items))
      || unknown.some((u) => walk(u.items));
  };
  const generatedPanels = [
    ["bun", "文", "TALK"],
    ["e", "絵", "ILLUST"],
    ["song", "曲", "曲"],
    ["record", "記録", "記録"],
    ["video", "動画", "動画"],
    ["parody", "パロ", "パロ"],
  ];
  for (const [key, srcLabel, displayLabel] of generatedPanels) {
    if (sections.has(key) || hasChildDbLabel(srcLabel)) continue;
    let rows = Array.isArray(childRows?.[srcLabel]) ? childRows[srcLabel] : [];
    if (!rows.length) continue;
    if (key === "bun") {
      if (sections.has("memo")) {
        const isMemo = (r) => r.k === "memo"
          || (String(r.href ?? "").startsWith("#memos/") && r.k !== "talk");
        rows = rows.filter((r) => !isMemo(r));
        if (!rows.length) continue;
      }
      const tabs = pcSplitTabsWithMemo([
        { label: "文", items: [{ type: "childdb", label: "文", rows }] },
      ]);
      for (const t of tabs) {
        const k = PC_UNI_TAB_KEYS[pcUniLabelOf(t)];
        if (k && !sections.has(k)) addSection(k, String(t.label ?? "").trim() || displayLabel, t.items);
        if (t.below && !sections.has("memo")) addSection("memo", "MEMO", t.below.items);
      }
    } else {
      addSection(key, displayLabel, [{ type: "childdb", label: srcLabel, rows }]);
    }
  }

  // 同卓者は既存形式に合わせ、関係パネル内のサブタブとして生やす
  // （関係欄自体が無い PC では関係パネルごと作る）。本文に同卓者の
  // childdb が既にある場合は生やさない。
  const coRows = Array.isArray(childRows?.["同卓者"]) ? childRows["同卓者"] : [];
  if (coRows.length && !hasChildDbLabel("同卓者")) {
    const coTab = { label: "同卓者", items: [{ type: "childdb", label: "同卓者", rows: coRows }] };
    const rel = sections.get("relation");
    const tabsItem = rel?.items.find((it) => it.type === "tabs" && !isSpoilerTabBlock(it.tabs));
    if (tabsItem) tabsItem.tabs.push(coTab);
    else if (rel) rel.items.push({ type: "divider" }, { type: "tabs", tabs: [coTab] });
    else addSection("relation", "関係", [{ type: "tabs", tabs: [coTab] }]);
  }

  // 振り分け先が1つも無いページ（例外型など）は従来表示のまま。
  if (!recognized) return talkFlowHtml(rest, { pcSplit: true });

  const panel = (key, opts = {}) => {
    const sec = sections.get(key);
    if (!sec) return "";
    const label = opts.label ?? sec.label;
    const bodyCls = `pc-uni-body${opts.solo ? " pc-uni-body--solo" : ""}`;
    const body = (key === "parody" ? parodyFlowHtml(sec.items) : null)
      ?? (key === "data" && opts.solo ? pcUniDataGroupHtml(sec.items) : null)
      ?? talkFlowHtml(sec.items, { pcSplit: true, rel: key === "relation" });
    return `<details class="pc-uni-panel pc-uni-panel--${key}" open>
      <summary class="pc-uni-title">${richTextHtml(label)}</summary>
      <div class="${bodyCls}">${body}</div>
    </details>`;
  };
  const hasData = sections.has("data");
  const hasDesc = sections.has("desc");
  let top = "";
  if (hasData && hasDesc) {
    top = `<div class="pc-uni-top">${panel("data")}${panel("desc")}</div>`;
  } else if (hasData) {
    top = panel("data", { solo: true });
  } else if (hasDesc) {
    top = panel("desc", { solo: true });
  }

  // 並び（まる決定 2026-12-16）：DATA｜せつめい → TALK左｜
  // ILLUST・MEMO右 → 関係 → 記録 → 曲 → パロ。区切り線は
  // グループ同士の間（CSS .pc-uni > * + *）。動画は記録の次。
  const worksRight = panel("e") + panel("memo");
  const works = sections.has("bun") && worksRight
    ? `<div class="pc-uni-works"><div class="pc-uni-works-talk">${panel("bun")}</div>`
      + `<div class="pc-uni-works-right">${worksRight}</div></div>`
    : panel("bun") + worksRight;
  const restPanels = [works, panel("relation"), panel("record"), panel("video"),
    panel("song"), panel("parody")].filter(Boolean).join("");
  const unknownHtml = unknown.map((u) => u.label
    ? `<details class="pc-uni-panel pc-uni-panel--unknown" open>
        <summary class="pc-uni-title">${richTextHtml(u.label)}</summary>
        <div class="pc-uni-body">${(["パロ", "パロディ"].includes(String(u.label).trim().normalize("NFKC")) ? parodyFlowHtml(u.items) : null) ?? talkFlowHtml(u.items, { pcSplit: true })}</div>
      </details>`
    : `<div class="pc-uni-unknown">${talkFlowHtml(u.items, { pcSplit: true })}</div>`).join("");

  // 固定順: DATA/せつめい → TALK｜ILLUST・MEMO → 関係 → 記録 →
  // 動画 → 曲 → パロ（まる決定 2026-12-16）。
  return `<div class="pc-uni">${top}${restPanels}${unknownHtml}</div>`;
}

// W2 では DATA・説明とも CSS の高さ上限＋個別スクロールで揃えるため、
// JS での高さ合わせは不要（app.js の呼び出し互換のため残す）。
function pcUniFitDesc() {}
// TALK カードの見出し（TALK タブと PC 詳細「文」パネルで共通）。
// 種別ラベル＋日付に、Notion プロパティ ᴘᴄ（名前、押すと PC 詳細へ）と
// ᴍᴇᴍᴏʀʏ（数式の結果）を添える。値が無い項目は出さない。
function talkHeadHtml({ genre, genreColor, date, pcNames, pcIds, pcIcons, pcColors, memory, locked, hideGenre }) {
  const g = genre || "Talk";
  const labelClass = notionColorClass(genreColor) || (g === "Daily" ? "talk-label--daily" : "talk-label--talk");
  // PC は名前ではなくアイコンで出す（押すと PC 詳細へ。名前は
  // aria-label / title に残す）。アイコンが無い古い JSON では名前表示。
  const entries = (pcIds ?? []).map((id, i) => ({
    id, name: (pcNames ?? [])[i] ?? "", icon: (pcIcons ?? [])[i] ?? "", color: (pcColors ?? [])[i] ?? "",
  })).filter((e) => e.id || e.name);
  if (!entries.length) (pcNames ?? []).filter(Boolean).forEach((name) => entries.push({ id: "", name, icon: "", color: "" }));
  const pc = entries.length
    ? `<span class="talk-pc">${entries.map((e) => {
        const label = e.name ? `${e.name}の詳細プロフィールを開く` : "PC詳細を開く";
        const style = /^#[0-9a-fA-F]{6}$/.test(e.color) ? ` style="--pc-color:${e.color}"` : "";
        const inner = e.icon
          ? `<img class="talk-pc-icon" src="${esc(e.icon)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`
          : richTextHtml(e.name);
        return e.id
          ? `<a class="talk-pc-link${e.icon ? " talk-pc-link--icon" : ""}" href="#pc/${esc(e.id)}" aria-label="${esc(label)}" title="${esc(e.name)}" data-tooltip="${esc(e.name)}"${style}>${inner}</a>`
          : `<span${style}>${inner}</span>`;
      }).join("")}</span>`
    : "";
  const mem = memory !== "" && memory != null
    ? `<span class="talk-memory">ᴍᴇᴍᴏʀʏ ${richTextHtml(String(memory))}</span>` : "";
  const d = date ? `<time>${esc(String(date).replace(/-/g, "/"))}</time>` : "";
  return `<p class="talk-head">${locked ? lockIcon() : ""}${hideGenre ? "" : `<span class="memo-label ${labelClass}">${esc(g)}</span>`}${d}${pc}${mem}</p>`;
}
// PC 詳細「文」パネルの TALK 1件分。TALK タブと同じカード表示で、
// 本文は flow そのまま（区切り線・コールアウト・画像・伏せタブも同じ）。
// 古い JSON（flow 無し）では冒頭文だけのカードになる。
function childDbTalkCardHtml(r) {
  if (r.locked && r.enc) {
    window.__encPayloads = window.__encPayloads ?? {};
    window.__encPayloads[r.id] = r.enc;
  }
  const head = talkHeadHtml({
    genre: r.sub, genreColor: r.gc, date: r.d,
    pcNames: r.pcn, pcIds: r.pci, pcIcons: r.picon, pcColors: r.pccol, memory: r.mem,
    locked: r.locked,
  });
  let body = r.locked
    ? lockBoxHtml("talk", r.id, `${r.sub || "Talk"} ${r.d || ""}`, r.hint, r.wimg)
    : Array.isArray(r.flow) && r.flow.length
      ? talkFlowHtml(r.flow)
      : (r.t ? `<p class="talk-text">${richTextHtml(r.t)}</p>` : "");
  // Notion側タブでワンクッション済みなら「表示する」は出さない（TALKタブと同じ）。
  if (r.cushion && !r.locked && body && !flowHasTabCushion(r.flow)) body = cushionGateHtml(body, r.wimg);
  return `<article class="talk-item talk-item--panel">${head}${body}</article>`;
}
function childDbTalkListHtml(rows) {
  return `<div class="childdb-talk-list">${(rows ?? []).map(childDbTalkCardHtml).join("")}</div>`;
}
// PC 詳細「パロ」欄の整理表示（案C：左バー＋チップグリッド、
// まる承認 2026-12-15）。パロは DB 紐づけ行の sub（作品ごとの
// プロパティを " / " でつないだ LaTeX 行）か、本文タブの行として来る。
// 「// 作品見出し」＋「ラベル枠＋値」の行構造を検出できた時だけ
// 見出し左バー＋ラベル付き薄枠2列グリッドに組み替える。色付き
// チップ（LaTeX colorbox / Notion色指定 rich）は値の原文のまま
// richTextHtml / flowRichHtml で描くので保持される。構造が違う形は
// null を返し、呼び出し側で従来表示にフォールバックする。
function parodyTrimText(s) {
  return String(s ?? "").replace(/^[\s　~〜]+|[\s　~〜]+$/gu, "");
}
function parodyHeadingOf(line) {
  if (line?.headingTitle) return parodyTrimText(line.headingTitle) || null;
  const raw = String(line?.text ?? "").replace(/^\s*\/\s+(?=\\)/u, "");
  const plain = parodyTrimText(latexPlainText(raw).replace(/[~〜]/gu, " "))
    .replace(/^▋\s*/u, "").replace(/[\s　]+/gu, " ");
  if (!plain.startsWith("//")) return null;
  const rest = parodyTrimText(plain.slice(2));
  return rest ? `// ${rest}` : null;
}
function parodyRichSlice(segments, offset) {
  if (!Array.isArray(segments) || !segments.length) return null;
  const out = [];
  let rest = offset;
  for (const seg of segments) {
    let t = String(seg?.t ?? "");
    if (rest > 0) {
      if (t.length <= rest) { rest -= t.length; continue; }
      t = t.slice(rest);
      rest = 0;
    }
    if (t) out.push(seg?.href ? { t, c: seg?.c ?? "default", href: seg.href }
      : { t, c: seg?.c ?? "default" });
  }
  return out.length ? out : null;
}
function parodyRowOf(line) {
  const raw = String(line?.text ?? "");
  // ラベル枠（\fcolorbox / \colorbox / \fbox / \boxed）＋値の行。
  const chip = raw.match(/^\s*(?:\\(?:bf|sf|rm|tt|scriptsize|footnotesize|small|tiny|normalsize|textbf|textsf|textrm)\s*(?:\{[^{}]*\})?\s*|\\color\{[^{}]*\}\s*)*\\(?:fcolorbox\{[^{}]*\}\{[^{}]*\}|colorbox\{[^{}]*\}|fbox|boxed)\{([^{}]*)\}[\s　]*(.*)$/su);
  if (chip) {
    const label = parodyTrimText(latexPlainText(chip[1]));
    if (label && !label.startsWith("//")) {
      return { label, value: chip[2].trim(), valueRich: null };
    }
    return null;
  }
  // 素の「ラベル：値」行（ラベルは空白・句読点なしの短い語だけ）。
  const plain = raw.trim();
  const colon = plain.match(/^([^\s　。、「」：:]{1,12})[\s　]*[：:][\s　]*(.*)$/su);
  if (colon && !plain.startsWith("//")) {
    const value = colon[2].trim();
    const offset = value ? raw.lastIndexOf(value) : raw.length;
    return { label: colon[1], value, valueRich: parodyRichSlice(line?.rich, offset) };
  }
  return null;
}
function parseParodyLines(lines) {
  const sections = [];
  let current = null;
  let headings = 0, rows = 0, notes = 0;
  const ensure = () => {
    if (!current) { current = { title: null, items: [] }; sections.push(current); }
    return current;
  };
  for (const line of lines ?? []) {
    const text = String(line?.text ?? "");
    if (!text.trim() && !line?.headingTitle) continue;
    const heading = parodyHeadingOf(line);
    if (heading) {
      headings += 1;
      current = { title: heading, items: [] };
      sections.push(current);
      continue;
    }
    const row = parodyRowOf(line);
    if (row) {
      rows += 1;
      ensure().items.push(row);
      continue;
    }
    // 値の続きらしい行（括弧・中点始まり／値が空）は直前の行へ足す。
    const prev = current?.items.at(-1);
    const plain = parodyTrimText(latexPlainText(text));
    if (prev && prev.label && (!prev.value || /^[［\[・、]/u.test(plain))) {
      prev.value = prev.value ? `${prev.value}\n${text.trim()}` : text.trim();
      if (prev.valueRich || line?.rich) {
        prev.valueRich = [...(prev.valueRich ?? []), { t: "\n", c: "default" },
          ...(line?.rich ?? [{ t: text.trim(), c: "default" }])];
      }
      continue;
    }
    notes += 1;
    ensure().items.push({ note: text.trim(), noteRich: line?.rich ?? null });
  }
  const usable = sections.filter((s) => s.items.length);
  if (!usable.length || !rows) return null;
  // 見出し＋ラベル行の構造が主でない形は従来表示に任せる。
  if (headings >= 1 && rows >= notes) return usable;
  if (!headings && rows >= 3 && !notes) return usable;
  return null;
}
const PARODY_BAR_COLORS = ["#ec407a", "#0066ff", "#00a651", "#f57c00", "#7c3aed", "#f03228"];
function parodyBarColor(title, index) {
  const t = String(title ?? "");
  if (/pok[eé]mon|ポケットモンスター/iu.test(t)) return "#ec407a";
  if (/fate/iu.test(t)) return "#0066ff";
  if (/limbus/iu.test(t)) return "#00a651";
  if (/その他/u.test(t)) return "#f57c00";
  return PARODY_BAR_COLORS[index % PARODY_BAR_COLORS.length];
}
function parodySectionsHtml(sections) {
  let titled = 0;
  const groups = sections.map((sec) => {
    const color = parodyBarColor(sec.title, sec.title ? titled++ : 0);
    const items = sec.items.map((it) => it.label
      ? `<div class="parody-item"><span class="parody-label">${esc(it.label)}</span><span class="parody-value">${it.valueRich ? flowRichHtml(it.valueRich, it.value) : richTextHtml(it.value)}</span></div>`
      : `<div class="parody-note">${it.noteRich ? flowRichHtml(it.noteRich, it.note) : richTextHtml(it.note)}</div>`).join("");
    // 項目が多い作品は4列、少ない作品は2列（まる希望 2026-12-16）。
    const gridCls = sec.items.length >= 9 ? "parody-grid parody-grid--4" : "parody-grid";
    return `<section class="parody-group" style="--parody-color:${color}">`
      + (sec.title ? `<h5 class="parody-group-title">${esc(sec.title)}</h5>` : "")
      + `<div class="${gridCls}">${items}</div></section>`;
  }).join("");
  return `<div class="parody-groups">${groups}</div>`;
}
function parodyTextHtml(text) {
  const lines = String(text ?? "").split("\n").map((t) => ({ text: t }));
  const sections = parseParodyLines(lines);
  return sections ? parodySectionsHtml(sections) : null;
}
// DB 紐づけ行（sub に作品プロパティ連結テキスト）1件分。
// 鍵付き・リンク・画像付きなど想定外の行は null で従来行に任せる。
function parodyChildRowHtml(r) {
  if (!r || r.locked || r.cushion || r.href || r.img || r.d) return null;
  const body = parodyTextHtml(r.sub);
  if (!body) return null;
  const title = parodyTrimText(latexPlainText(r.t ?? ""));
  const generic = ["", "ᴘᴀʀᴏᴅʏ", "parody", "パロ", "パロディ"].includes(title.toLowerCase());
  return (generic ? "" : `<p class="parody-row-title">${richTextHtml(r.t)}</p>`) + body;
}
function childDbParodyHtml(rows) {
  const parts = (rows ?? []).map((r) => parodyChildRowHtml(r) ?? childDbRowHtml(r));
  if (!(rows ?? []).some((r) => parodyChildRowHtml(r))) return null;
  return parts.join("");
}
// 本文 flow（タブ／コールアウト／カラム内含む）から行を取り出して
// 整理する。画像・動画・表・トグル（伏せ）等が混ざる形は null で
// 従来表示にフォールバックし、中身を落とさない。
function parodyFlowHtml(items) {
  const lines = [];
  let unsupported = false;
  const walk = (list) => {
    for (const it of list ?? []) {
      if (!it || it.type === "divider" || it.type === "spacer") continue;
      if (it.type === "text") {
        const text = String(it.text ?? "");
        if (/^heading_[123]$/.test(it.style ?? "")) {
          lines.push({ headingTitle: latexPlainText(text) });
        } else {
          const parts = text.split("\n");
          parts.forEach((part) => lines.push({
            text: part,
            rich: parts.length === 1 ? (it.rich ?? null) : null,
          }));
        }
      } else if (it.type === "callout") {
        if (String(it.text ?? "").trim()) lines.push({ text: it.text, rich: it.rich ?? null });
        walk(it.items);
      } else if (it.type === "columns") {
        for (const col of it.columns ?? []) walk(col.items);
      } else if (it.type === "tabs") {
        if (isSpoilerTabBlock(it.tabs)) { unsupported = true; continue; }
        for (const t of it.tabs ?? []) {
          const label = String(t.label ?? "").trim();
          if (label && !["パロ", "パロディ"].includes(label.normalize("NFKC"))) {
            lines.push({ headingTitle: label });
          }
          walk(t.items);
        }
      } else {
        unsupported = true;
      }
    }
  };
  walk(items);
  if (unsupported) return null;
  const sections = parseParodyLines(lines);
  return sections ? parodySectionsHtml(sections) : null;
}
function childDbHtml(rows, label) {

  const list = rows ?? [];
  const kind = childDbLabel(list, label);
  if (kind === "文") {
    // MEMO（感想・絵・動画の文）と TALK（壁打ち）を分ける。
    const isTalk = (r) => r.k === "talk"
      || (!r.href && (r.sub === "Talk" || r.sub === "Daily" || r.k == null));
    const memo = list.filter((r) => !isTalk(r));
    const talk = list.filter(isTalk);
    if (talk.length) {
      // TALK は TALK タブと同じカード表示。MEMO は従来の行一覧。
      return (memo.length ? `<h5 class="childdb-group">𝗠𝗘𝗠𝗢</h5>${childDbGridHtml(memo, "MEMO")}<h5 class="childdb-group">𝗧𝗔𝗟𝗞</h5>` : "")
        + childDbTalkListHtml(talk);
    }
    return childDbListHtml(list);
  }
  if (kind === "同卓者") return childDbNameGridHtml(list);
  if (kind === "絵" || kind === "記録" || kind === "MEMO") return childDbGridHtml(list, kind);
  if (kind === "曲") return childDbSongListHtml(list);
  if (kind === "パロ" || kind === "パロディ") return childDbParodyHtml(list) ?? childDbListHtml(list);
  if (kind === "タグ") return "";
  return childDbListHtml(list);
}


// PC 詳細「曲」：イメソン本文に埋め込まれた動画を左に、
// タイトル / MUSIC・ここがポイ を右に出す。埋め込みは
// 対応サービスのURLだけを検証して iframe 化し（自動再生なし・
// lazy）、それ以外はリンク表示に落とす。任意HTMLは埋め込まない。
function mediaEmbedUrl(raw) {
  let u;
  try { u = new URL(String(raw ?? "").trim()); } catch { return ""; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "";
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const path = u.pathname;
  if (["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"].includes(host)) {
    const id = u.searchParams.get("v")
      || path.match(/^\/(?:shorts|embed|live)\/([\w-]{6,20})/)?.[1] || "";
    return /^[\w-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : "";
  }
  if (host === "youtu.be") {
    const id = path.match(/^\/([\w-]{6,20})/)?.[1] || "";
    return id ? `https://www.youtube-nocookie.com/embed/${id}` : "";
  }
  if (["nicovideo.jp", "sp.nicovideo.jp"].includes(host) || host === "nico.ms") {
    const id = path.match(/\/(?:watch\/)?((?:sm|nm|so)\d{1,12})/)?.[1] || "";
    return id ? `https://embed.nicovideo.jp/watch/${id}` : "";
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = path.match(/\/(?:video\/)?(\d{5,12})/)?.[1] || "";
    return id ? `https://player.vimeo.com/video/${id}` : "";
  }
  if (host === "open.spotify.com") {
    const m = path.match(/^\/(?:intl-[\w-]+\/)?(track|album|playlist|episode|show)\/([A-Za-z0-9]{10,30})/);
    return m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}` : "";
  }
  if (host === "x.com" || host === "twitter.com" || host === "mobile.twitter.com") {
    const id = path.match(/^\/[^/]+\/status\/(\d{5,25})/)?.[1] || "";
    return id ? `https://platform.twitter.com/embed/Tweet.html?id=${id}` : "";
  }
  if (host === "soundcloud.com") {
    return `https://w.soundcloud.com/player/?url=${encodeURIComponent(u.href)}&auto_play=false&visual=true`;
  }
  return "";
}
function childDbSongRowHtml(r) {
  // 新JSONは a=MUSIC / cm=ここがポイ / v=本文の動画URL。
  // 古いJSONは sub（"MUSIC / ここがポイ"）から分ける。
  let artist = r.a ?? "";
  let comment = r.cm ?? "";
  if (!artist && !comment && r.sub) {
    const i = String(r.sub).indexOf(" / ");
    if (i >= 0) { artist = String(r.sub).slice(0, i); comment = String(r.sub).slice(i + 3); }
    else artist = String(r.sub);
  }
  const videoUrl = String(r.v ?? "").trim();
  const embed = videoUrl ? mediaEmbedUrl(videoUrl) : "";
  const media = /^(images\/|data:video\/)/.test(videoUrl)
    ? `<div class="childdb-song-media"><video class="flow-video-file" controls preload="metadata" playsinline src="${esc(videoUrl)}"></video></div>`
    : embed
    ? `<div class="childdb-song-media"><div class="flow-video"><iframe src="${esc(embed)}" title="${esc(r.t || "曲")}" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div></div>`
    : videoUrl && /^https?:\/\//i.test(videoUrl)
      ? `<div class="childdb-song-media childdb-song-media--link"><a class="flow-link" href="${esc(videoUrl)}" target="_blank" rel="noopener noreferrer">${richTextHtml(videoUrl)}</a></div>`
      : "";
  const head = [r.t, artist].filter(Boolean).map((x) => richTextHtml(x)).join(" / ");
  return `<div class="childdb-song${media ? "" : " childdb-song--nomedia"}">${media}<div class="childdb-song-main">
    ${head ? `<p class="childdb-song-head">${head}</p>` : ""}
    ${comment ? `<p class="childdb-song-comment">${richTextHtml(comment)}</p>` : ""}
  </div></div>`;
}
function childDbSongListHtml(rows) {
  return `<div class="childdb-songs">${(rows ?? []).map(childDbSongRowHtml).join("")}</div>`;
}

// PC 詳細のタグ（本文パネルは廃止。ポップアップは立ち絵右側の
// タグボタンから開く）：説明（無ければ概要）を一緒に出し、押すとページ移動
// ではなくポップアップでそのタグ（概要・説明・該当PC）を見せる。
// 説明は同期が childdb 行に埋め込む（古い JSON では出ないが、
// ポップアップは tags.json をその場で読み込むので開ける）。
function childDbTagRowHtml(r) {
  const cls = /^(default|gray|brown|orange|yellow|green|blue|purple|pink|red)$/.test(r.c || "") ? ` notion-color--${r.c}` : "";
  const desc = stripTagBoxLabel(r.desc) || stripTagBoxLabel(r.ov);
  return `<button type="button" class="childdb-row childdb-row--tag${cls}" data-tag-popup="${esc(r.t || "")}"${r.id ? ` data-tag-id="${esc(r.id)}"` : ""} title="タグの説明を見る">
    <span class="childdb-main"><span class="childdb-title"># ${richTextHtml(r.t || "")}</span>${r.sub ? `<span class="childdb-sub">${richTextHtml(r.sub)}</span>` : ""}${desc ? `<span class="childdb-tag-desc">${richTextHtml(desc)}</span>` : ""}</span>
  </button>`;
}
function childDbTagListHtml(rows) {
  return `<div class="childdb">${(rows ?? []).map(childDbTagRowHtml).join("")}</div>`;
}
let tagPopupReturnFocus = null;
function closeTagPopup() {
  document.querySelector(".tag-popup-backdrop")?.remove();
  document.body.classList.remove("tag-popup-open");
  tagPopupReturnFocus?.focus?.();
  tagPopupReturnFocus = null;
}
// 用語プレビューとタグポップアップで共通の関係者・関係セッション行。
// ポップアップ内では遷移時にポップアップを閉じる印を付ける。
function tagPersonRowHtml(person, inPopup = false) {
  return `<article class="tag-related-row" tabindex="0" data-person-popup-db="people" data-person-popup-id="${esc(person.id)}">
      ${personIconHtml(person, "card")}
      <span class="tag-related-name">${richTextHtml(person.title)}</span>
    </article>`;
}
function tagRecordRowHtml(r, inPopup = false) {
  const date = asString(r.display?.date);
  // 合言葉付き記録は日付だけ出し、詳細ページの合言葉入力へつなぐ。
  const inner = r.locked
    ? `<span class="tag-related-name">${lockedSessionTitleHtml(r)}</span>`
    : `<span class="tag-related-name">${richTextHtml(r.title)}</span>${date ? `<span class="tag-related-date">${esc(date)}</span>` : ""}`;
  return `<article class="tag-related-row" tabindex="0" data-person-popup-db="records" data-person-popup-id="${esc(r.id)}">${inner}</article>`;
}
// 用語のTALK。PC詳細「文」パネルと同じカード形式（まる指定
// 2026-12-18）。見出し（種別＋日付＋PCアイコン＋memory）＋本文flow。
// 鍵付きは合言葉ボックス、NSFW・ネタバレのワンクッションは
// TALKタブ／PC詳細と同じ cushionGateHtml（Notionタブで
// ワンクッション済みなら「表示する」は出さない）を維持する。
// カード全体クリックで詳細へは飛ばさない（本文内のタブ・
// ワンクッション・リンク操作と競合するため。PC詳細と同じ）。
function tagTalkCardHtml(talk) {
  const d = talk.display ?? {};
  if (talk.locked && talk.encrypted) {
    window.__encPayloads = window.__encPayloads ?? {};
    window.__encPayloads[talk.id] = talk.encrypted;
  }
  const head = talkHeadHtml({
    genre: asString(d.genre), genreColor: d.genreColor, date: asString(d.date || ""),
    pcNames: d.pcNames, pcIds: d.pc, pcIcons: d.pcIcons, pcColors: d.pcColors,
    memory: d.memory, locked: talk.locked,
  });
  let body = "";
  let flow = null;
  if (talk.locked) {
    body = lockBoxHtml("talk", talk.id, latexPlainText(talk.title) || `${asString(d.genre)} ${asString(d.date)}`, d.hint, d.warningImage);
  } else if (Array.isArray(d.flow) && d.flow.length) {
    flow = d.flow;
    body = talkFlowHtml(flow);
  } else if (asString(d.text)) {
    body = `<p class="talk-text">${richTextHtml(asString(d.text))}</p>`;
  }
  if (talk.cushion && !talk.locked && body && !flowHasTabCushion(flow)) body = cushionGateHtml(body, d.warningImage);
  return `<article class="talk-item talk-item--panel">${head}${body}</article>`;
}
// 用語の絵・イラストサムネ。ネタバレ・鍵付きは警告画像／ぼかし／
// 画像なしの既存ルール（memoThumbSrc）に従い、元画像URLを出さない。
function tagIllustCardHtml(m, inPopup = false) {
  const thumb = memoThumbSrc(m);
  const count = Number(m.display?.imageCount) || 0;
  return `<article class="tag-illust-card${m.cushion && !m.locked ? " cushion-card" : ""}" tabindex="0" data-person-popup-db="memos" data-person-popup-id="${esc(m.id)}" title="${esc(latexPlainText(m.title))}">
      <span class="tag-illust-thumb">${thumb.src ? `<img class="${thumb.blur ? "cushion-img" : ""}" src="${esc(thumb.src)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : `<span class="tag-illust-none">NO COVER</span>`}${!m.locked && count > 1 ? `<span class="memo-count-badge">#${count}</span>` : ""}</span>
      <span class="tag-illust-name">${lockedTitleHtml(m.title, m.locked)}</span>
    </article>`;
}
// 用語のMEMO・動画行。
function tagMemoRowHtml(m, inPopup = false) {
  const d = m.display ?? {};
  const date = asString(d.date);
  return `<article class="tag-related-row" tabindex="0" data-person-popup-db="memos" data-person-popup-id="${esc(m.id)}">
      <span class="tag-related-name">${lockedTitleHtml(m.title, m.locked)}</span>
      ${memoIsVideo(m) ? `<span class="badge">動画</span>` : ""}
      ${date ? `<span class="tag-related-date">${esc(date)}</span>` : ""}
    </article>`;
}
// 関係者→TALK→絵・イラスト→MEMO・動画（ある種類だけ、A案）。
function tagExtraSectionsHtml(related, inPopup = false) {
  const listCls = `tag-related-list${inPopup ? " tag-popup-related" : ""}`;
  return [
    related.people.length ? `<h4 class="tag-preview-pcs-head">関係者（${related.people.length}）</h4>
      <div class="${listCls}">${related.people.map((person) => tagPersonRowHtml(person, inPopup)).join("")}</div>` : "",
    related.talk.length ? `<h4 class="tag-preview-pcs-head">TALK（${related.talk.length}）</h4>
      <div class="childdb-talk-list tag-talk-list">${related.talk.map((talk) => tagTalkCardHtml(talk)).join("")}</div>` : "",
    related.illust.length ? `<h4 class="tag-preview-pcs-head">絵・イラスト（${related.illust.length}）</h4>
      <div class="tag-illust-grid${inPopup ? " tag-popup-related" : ""}">${related.illust.map((m) => tagIllustCardHtml(m, inPopup)).join("")}</div>` : "",
    related.memoVideo.length ? `<h4 class="tag-preview-pcs-head">MEMO・動画（${related.memoVideo.length}）</h4>
      <div class="${listCls}">${related.memoVideo.map((m) => tagMemoRowHtml(m, inPopup)).join("")}</div>` : "",
    related.records.length ? `<h4 class="tag-preview-pcs-head">関係セッション（${related.records.length}）</h4>
      <div class="${listCls}">${related.records.map((r) => tagRecordRowHtml(r, inPopup)).join("")}</div>` : "",
  ].filter(Boolean).join("");
}
function tagPopupHtml(t) {
  const d = t.display ?? {};
  const byId = new Map((data.pc ?? []).map((p) => [p.id, p]));
  const peopleById = new Map((data.people ?? []).map((p) => [p.id, p]));
  const recordById = new Map((data.records ?? []).map((r) => [r.id, r]));
  const memoById = new Map((data.memos ?? []).map((m) => [m.id, m]));
  const talkById = new Map((data.talk ?? []).map((x) => [x.id, x]));
  const byName = new Map();
  for (const p of data.pc ?? []) for (const name of asArray(p.display?.attributeTags)) {
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(p);
  }
  // PCだけでなく関係者・セッションへの紐づけ（display.relations）も
  // 参照し、種類ごとに振り分ける（2026-12-17 まる指定）。
  const ids = [...asArray(d.pcIds)];
  for (const v of Object.values(d.relations ?? {})) ids.push(...asArray(v));
  const related = { pc: [], people: [], records: [], talk: [], illust: [], memoVideo: [] };
  const seen = new Set();
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (byId.has(id)) related.pc.push(byId.get(id));
    else if (peopleById.has(id)) related.people.push(peopleById.get(id));
    else if (recordById.has(id)) related.records.push(recordById.get(id));
    else if (talkById.has(id)) related.talk.push(talkById.get(id));
    else if (memoById.has(id)) {
      const m = memoById.get(id);
      (memoIsImage(m) ? related.illust : related.memoVideo).push(m);
    }
  }
  // 名前一致の代替は、紐づけが一切無いタグだけに使う（関係者等への
  // 紐づけがある用語で、関係ないPCを拾わないため）。
  sortTagRelated(related);
  const linked = related.pc.length || ids.length
    ? related.pc
    : sortTagByName(byName.get(t.title) ?? []);
  const chips = [
    asString(d.group) ? `<span class="badge ${notionColorClass(Array.isArray(d.groupColor) ? d.groupColor[0] : d.groupColor)}">${richTextHtml(d.group)}</span>` : "",
    asString(d.sub) ? `<span class="badge ${notionColorClass(Array.isArray(d.subColor) ? d.subColor[0] : d.subColor)}">${richTextHtml(d.sub)}</span>` : "",
  ].join("");
  const box = (label, value) => {
    const text = stripTagBoxLabel(value);
    return text ? `<div class="tag-preview-box"><h4>${label}</h4><p>${richTextHtml(text)}</p></div>` : "";
  };
  const pcCard = (p) => {
    const src = p.locked ? "" : pcIconSrc(p);
    const color = pcColor(p);
    const style = color ? ` style="--pc-color:${esc(color)}"` : "";
    const inner = `${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : `<span class="pc-icon-none">?</span>`}<span class="pc-icon-name">${lockedTitleHtml(p.title, p.locked)}</span>`;
    return p.locked
      ? `<span class="tag-pc-card"${style} title="${esc(latexPlainText(p.title))}">${inner}</span>`
      : `<article class="tag-pc-card" tabindex="0"${style} data-person-popup-db="pc" data-person-popup-id="${esc(p.id)}" title="${esc(latexPlainText(p.title))}">${inner}</article>`;
  };
  // ある種類だけ出す。どれも無ければその旨だけ出す。
  const sections = [
    linked.length ? `<h4 class="tag-preview-pcs-head">該当PC（${linked.length}）</h4>
      <div class="tag-pc-grid tag-popup-pcs">${linked.map(pcCard).join("")}</div>` : "",
    tagExtraSectionsHtml(related, true),
  ].filter(Boolean).join("");
  return `<h3 class="tag-preview-name ${tagColorClass(t)}">${isYougoTag(t) ? yougoIconHtml(t) : `<span class="tag-card-hash" aria-hidden="true">#</span>`}${richTextHtml(t.title)}</h3>
    ${chips ? `<div class="badge-row tag-preview-chips">${chips}</div>` : ""}
    ${box("概要", d.overview)}${box("説明", d.description)}
    ${sections || `<p class="pc-preview-empty">紐づくPC・関係者・TALK・絵・セッションがありません。</p>`}
    <p class="tag-popup-foot"><a href="#tag" data-tag-popup-tag="${esc(t.id)}">TAGタブで見る →</a></p>`;
}
async function openTagPopup(name, id, trigger) {
  closeTagPopup();
  tagPopupReturnFocus = trigger ?? null;
  const backdrop = document.createElement("div");
  backdrop.className = "tag-popup-backdrop";
  backdrop.innerHTML = `<div class="tag-popup" role="dialog" aria-modal="true" aria-label="タグ ${esc(name)}">
    <button type="button" class="tag-popup-close" aria-label="閉じる">×</button>
    <div class="tag-popup-body"><p class="pc-preview-empty">読み込み中…</p></div></div>`;
  document.body.appendChild(backdrop);
  document.body.classList.add("tag-popup-open");
  backdrop.querySelector(".tag-popup-close").focus();
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest?.(".tag-popup-close, [data-tag-popup-close]")) closeTagPopup();
    const toTag = e.target.closest?.("[data-tag-popup-tag]");
    if (toTag) {
      tagSelectId = toTag.dataset.tagPopupTag;
      // TAGタブが描画済みでも再描画して該当大分類へ切り替えるための印。
      tagSelectJumpId = tagSelectId;
      closeTagPopup();
      // すでに #tag に居る場合はハッシュが変わらず遷移イベントが
      // 来ないので、その場で該当TAGを開いた状態へ描き直す。
      if (location.hash === "#tag" && typeof requestTabRender === "function") {
        requestTabRender("tag");
      }
    }
  });
  try { await ensureData(["tags", "pc"]); } catch { /* 下で未検出として出す */ }
  if (!backdrop.isConnected) return;
  const t = (data.tags ?? []).find((x) => (id && x.id === id) || x.title === name);
  // 関係者・セッションへの紐づけがあるタグだけ、その名前解決用
  // データも読み込む（無いタグでは重い記録データを読み込ませない）。
  const relationIds = Object.values(t?.display?.relations ?? {}).flatMap((v) => asArray(v));
  if (relationIds.length) {
    try { await ensureData(["people", "records", "memos", "talk"]); } catch { /* 取れた分だけで出す */ }
    if (!backdrop.isConnected) return;
  }
  backdrop.querySelector(".tag-popup-body").innerHTML = t
    ? tagPopupHtml(t)
    : `<h3 class="tag-preview-name"># ${richTextHtml(name)}</h3><p class="pc-preview-empty">タグの説明が見つかりませんでした。</p>`;
}
document.addEventListener("click", (e) => {
  const btn = e.target.closest?.("[data-tag-popup]");
  if (btn) openTagPopup(btn.dataset.tagPopup, btn.dataset.tagId || "", btn);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.querySelector(".tag-popup-backdrop")) closeTagPopup();
  // UPDATE の TAG カード（article）でも Enter／Space でポップアップを
  // 開けるように。preventDefault が無いと、開いたポップアップの
  // ×ボタンへ移ったフォーカスに Enter の既定動作（クリック）が働き、
  // 開いた直後に閉じてしまう。
  if (e.key === "Enter" || e.key === " ") {
    const card = e.target.closest?.("[data-tag-popup]");
    if (card && !e.target.closest?.("a, button, summary, input, select, textarea")) {
      e.preventDefault();
      if (!e.repeat) openTagPopup(card.dataset.tagPopup, card.dataset.tagId || "", card);
    }
  }
});

// 右側タブリスト（app.js の上限対策でこちらに置く）
// 狭い幅（900px以下）では右下ボタン＋ボトムシート（B案）に畳む。
function bindSideNav() {
  const side = document.getElementById("side-nav");
  const topNav = document.querySelector(".nav");
  const fab = document.getElementById("side-nav-fab");
  const backdrop = document.getElementById("side-nav-backdrop");
  if (!side || !topNav) return;
  const narrowMq = window.matchMedia("(max-width: 900px)");
  let current = false;
  let sheetOpen = false;
  let anim = null;
  const applyState = () => {
    const narrow = narrowMq.matches;
    if (!narrow) sheetOpen = false;
    if (!current) sheetOpen = false;
    side.classList.toggle("visible", current);
    side.classList.toggle("sheet-open", narrow && sheetOpen);
    const linksShown = narrow ? sheetOpen : current;
    side.setAttribute("aria-hidden", linksShown ? "false" : "true");
    side.querySelectorAll("a").forEach((a) => { a.tabIndex = linksShown ? 0 : -1; });
    if (fab) {
      fab.classList.toggle("visible", narrow && current && !sheetOpen);
      fab.tabIndex = narrow && current && !sheetOpen ? 0 : -1;
      fab.setAttribute("aria-expanded", sheetOpen ? "true" : "false");
      fab.setAttribute("aria-label", sheetOpen
        ? "タブ切り替えメニューを閉じる" : "タブ切り替えメニューを開く");
    }
    if (backdrop) {
      backdrop.hidden = !(narrow && sheetOpen);
      backdrop.classList.toggle("show", narrow && sheetOpen);
    }
  };
  const setSheetOpen = (open) => { sheetOpen = open; applyState(); };
  const setVisible = (visible) => {
    if (visible === current && anim === null) { applyState(); return; }
    current = visible;
    if (!visible) sheetOpen = false;
    const from = Number(getComputedStyle(side).opacity) || 0;
    const to = visible ? 1 : 0;
    applyState();
    // 狭い幅はCSS遷移（ボトムシート）で動かすためWAAPIは使わない。
    if (narrowMq.matches) return;
    if (typeof side.animate !== "function" || from === to) return;
    if (anim) anim.cancel();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const slide = (x) => `translate(${x}px, -50%)`;
    anim = side.animate(
      reduced
        ? [{ opacity: from }, { opacity: to }]
        : [
            { opacity: from, transform: slide(visible ? 12 : 0) },
            { opacity: to, transform: slide(visible ? 0 : 12) },
          ],
      { duration: reduced ? 250 : 550, easing: "ease", fill: "backwards" }
    );
    anim.onfinish = anim.oncancel = () => { anim = null; };
  };
  fab?.addEventListener("click", () => setSheetOpen(!sheetOpen));
  backdrop?.addEventListener("click", () => setSheetOpen(false));
  side.addEventListener("click", (e) => {
    if (e.target.closest?.("a")) setSheetOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sheetOpen) {
      setSheetOpen(false);
      fab?.focus();
    }
  });
  narrowMq.addEventListener?.("change", applyState);
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      for (const e of entries) setVisible(!e.isIntersecting && e.boundingClientRect.top < 0);
    }).observe(topNav);
  } else {
    const onScroll = () => setVisible(topNav.getBoundingClientRect().bottom < 0);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }
  applyState();
}

// ---- PCタブ：アイコン選択＋プレビュー（キャラセレクト風）----
// 左に小さい四角アイコンのグリッド、右に選択中 PC のプレビュー。
// アイコンを押すと選択（プレビュー更新）、ダブルクリック／Enter、
// プレビューのボタンで PC 詳細へ。選択は再描画をまたいで保持し、
// 絞り込みで消えたら先頭に戻す。
let pcSelectId = "";
let pcSelectItems = [];
// グリッドの顔アイコン：プロパティ「アイコン」優先、無ければ
// TOP用／立ち絵（heroImage）、それも無ければカバーを上寄せで切る。
// ただし PC タブのアイコン一覧（pcIconHtml）だけは、まる指定
// （2026-12-16）で「アイコン」未登録なら代替せず単色＋「？」にする。
// TAG タブの該当PCカード等は従来通りこの代替を使う。
function pcIconSrc(p) {
  const d = p.display ?? {};
  return asString(d.iconImage) || asString(d.heroImage) || asString(d.coverLocal);
}
// プレビューの大きい絵：各詳細ページのページカバー。
// カバーが無い／共通プレースホルダのときだけアイコンで代替する。
function pcPreviewSrc(p) {
  const d = p.display ?? {};
  return asString(d.pageCoverLocal) || asString(d.coverLocal) || asString(d.iconImage);
}
function pcSelectPick(items) {
  const found = (items ?? []).find((p) => p.id === pcSelectId);
  const picked = found ?? (items ?? [])[0] ?? null;
  pcSelectId = picked?.id ?? "";
  return picked;
}
function pcPreviewHtml(p) {
  if (!p) return `<p class="pc-preview-empty">該当する PC がありません。</p>`;
  const d = p.display ?? {};
  const color = pcColor(p);
  const style = color ? ` style="--pc-color:${esc(color)}"` : "";
  const src = p.locked ? "" : pcPreviewSrc(p);
  const reading = asString(d.reading);
  const badges = colorBadges(d.system, d.systemColors) + colorBadges(d.status, d.statusColors);
  const tags = asArray(d.attributeTags).slice(0, 8);
  const meta = [
    ["種族", asArray(d.species).join("・")], ["性別", asString(d.gender)],
    ["年齢", asString(d.age)], ["身長", asString(d.height)],
    ["誕生日", asString(d.birthdayLabel)], ["直近稼働", asString(d.lastPlayed)],
  ].filter(([, v]) => v && v !== "未記入");
  const num = pcSortValue(p);
  const illustInner = src ? `<img src="${esc(src)}" alt="" decoding="async" onerror="this.remove()">` : `<span class="pc-preview-noimg">NO IMAGE</span>`;
  // プレビュー画像クリックでも詳細へ（鍵付きは開かない）。a 要素なので
  // フォーカス＋Enter でも開ける。ボタンは従来通り残す。
  const illust = p.locked
    ? `<div class="pc-preview-illust"${style}>${illustInner}</div>`
    : `<a class="pc-preview-illust pc-preview-illust--link" href="#pc/${esc(p.id)}"${style}
        aria-label="${esc(latexPlainText(p.title))}の詳細プロフィールを開く" title="詳細プロフィールを開く">${illustInner}<span class="pc-preview-illust-hint" aria-hidden="true">詳細プロフィール →</span></a>`;
  return `
    <div class="pc-preview-head"><span class="pc-preview-selected">選択中 / SELECTED</span>${Number.isNaN(num) ? "" : `<span class="pc-preview-no">No. ${num}</span>`}</div>
    ${illust}
    ${reading ? `<p class="pc-preview-reading">${richTextHtml(reading)}</p>` : ""}
    <h3 class="pc-preview-name">${lockedTitleHtml(p.title, p.locked)}</h3>
    ${badges ? `<div class="badge-row pc-preview-badges">${badges}</div>` : ""}
    ${meta.length ? `<dl class="pc-preview-meta">${meta.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${richTextHtml(v)}</dd></div>`).join("")}</dl>` : ""}
    ${tags.length ? `<div class="badge-row pc-preview-tags">${colorBadges(tags, (d.attributeTagColors ?? []).slice(0, 8))}</div>` : ""}
    ${p.locked
      ? `<div class="pc-card-lock"><button type="button" class="lock-btn" data-title="${esc(latexPlainText(p.title))}" aria-label="パスワードを入力して開く">開く</button></div>`
      : `${asString(d.intro) ? `<p class="pc-preview-intro">${richTextHtml(d.intro)}</p>` : ""}
         <a class="pc-preview-btn" href="#pc/${esc(p.id)}"${style} title="${esc(latexPlainText(p.title))}">詳細プロフィール</a>`}`;
}
// 選択中チェック（PCカラーの面）の上に読める文字色を選ぶ。
function checkTextColor(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!m) return "#ffffff";
  const lin = [0, 2, 4].map((i) => {
    const x = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  return lum > 0.179 ? "#262626" : "#ffffff";
}
function pcIconHtml(p, selected) {
  // PC タブだけはプロパティ「アイコン」の画像そのものを使う。
  // 未登録（「画像なし」等のプレースホルダ含む）なら、立ち絵や
  // カバーで代替せず、単色背景＋「？」を表示する。
  const src = p.locked ? "" : asString(p.display?.iconImage);
  const color = pcColor(p);
  const style = color ? ` style="--pc-color:${esc(color)};--on-selected:${checkTextColor(color)}"` : "";
  const sys = asArray(p.display?.system).join(" / ");
  const num = pcSortValue(p);
  return `<button type="button" class="pc-icon${selected ? " pc-icon--selected" : ""}" data-pc-icon="${esc(p.id)}" data-system="${esc(sys)}" data-idno="${Number.isNaN(num) ? "---" : String(num).padStart(3, "0")}"${style}
      aria-pressed="${selected ? "true" : "false"}" title="${esc(latexPlainText(p.title))}">
    ${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'pc-icon-none',textContent:'?'}))">` : `<span class="pc-icon-none">?</span>`}
    <span class="pc-icon-name">${lockedTitleHtml(p.title, p.locked)}</span>
  </button>`;
}
// groups: [{ label|null, items }]。番号タブは 50 区切りラベル付き、
// 他は label null の1グループ。選択中プレビューは右に固定表示。
function renderPcSelect(list, groups) {
  const flat = groups.flatMap((g) => g.items);
  pcSelectItems = flat;
  const picked = pcSelectPick(flat);
  list.innerHTML = `
  <div class="pc-select">
    <div class="pc-select-left">
      <div class="pc-select-head"><span>キャラクター選択 — ${flat.length}名</span></div>
      <div class="pc-icon-scroll">
        ${groups.map((g) => `
          ${g.label ? `<div class="pc-icon-group-label">${esc(g.label)}（${g.items.length}件）</div>` : ""}
          <div class="pc-icon-grid">${g.items.map((p) => pcIconHtml(p, picked && p.id === picked.id)).join("")}</div>`).join("")
          || `<p class="pc-preview-empty">該当する PC がありません。</p>`}
      </div>
    </div>
    <aside class="pc-preview" aria-live="polite">${pcPreviewHtml(picked)}</aside>
  </div>`;
  if (list.dataset.pcSelectBound) return;
  list.dataset.pcSelectBound = "1";
  const apply = (item, focus) => {
    if (!item) return;
    pcSelectId = item.id;
    list.querySelectorAll(".pc-icon").forEach((b) => {
      const on = b.dataset.pcIcon === item.id;
      b.classList.toggle("pc-icon--selected", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      if (on && focus) { b.focus(); b.scrollIntoView({ block: "nearest" }); }
    });
    const preview = list.querySelector(".pc-preview");
    if (preview) preview.innerHTML = pcPreviewHtml(item);
  };
  list.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-pc-icon]");
    if (btn) apply(pcSelectItems.find((p) => p.id === btn.dataset.pcIcon), false);
  });
  list.addEventListener("dblclick", (e) => {
    const btn = e.target.closest?.("[data-pc-icon]");
    const item = btn && pcSelectItems.find((p) => p.id === btn.dataset.pcIcon);
    if (item && !item.locked) location.hash = `pc/${item.id}`;
  });
  list.addEventListener("keydown", (e) => {
    const btn = e.target.closest?.("[data-pc-icon]");
    if (!btn) return;
    const idx = pcSelectItems.findIndex((p) => p.id === btn.dataset.pcIcon);
    if (idx < 0) return;
    if (e.key === "Enter") {
      const item = pcSelectItems[idx];
      if (!item.locked) { e.preventDefault(); location.hash = `pc/${item.id}`; }
      return;
    }
    // 上下は見た目の列数ぶん移動する（先頭行のアイコン数で数える）。
    const icons = [...list.querySelectorAll(".pc-icon")];
    const firstTop = icons[0]?.offsetTop ?? 0;
    const cols = Math.max(1, icons.filter((b) => b.offsetTop === firstTop).length);
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
    if (!delta) return;
    e.preventDefault();
    const next = pcSelectItems[Math.min(pcSelectItems.length - 1, Math.max(0, idx + delta))];
    apply(next, true);
  });
}

// ---- TAGタブ：グループギャラリー選択＋プレビュー ----
// 左は大分類（中に小分類）のグループ付きタグカード、右は選択中タグの
// 概要・説明と紐づく PC 全員。紐づく PC は display.pcIds（PCリスト）が
// 正で、無い古い JSON では PC の属性タグ名から逆引きする。
let tagSelectId = "";
// ポップアップ「TAGタブで見る」で指定されたタグ。描画済みタブの
// 再描画判定（app.js）と、該当カードを視界へ寄せるのに使う。
let tagSelectJumpId = "";
// 「TAGタブで見る」で開いた該当PC0件のタグは、一覧の非表示ルール
// （該当PCがいないタグは出さない）より優先して出し続けるための印。
let tagSelectPinnedId = "";
let tagSelectItems = [];
// TAGタブのサブタブ（タグ／用語）ごとに選択を覚える。
let tagSelectMode = "tag";
const tagSelectIdByMode = { tag: "", yougo: "" };
let tagSelectPcById = new Map();
let tagSelectPcByTagName = new Map();
let tagSelectPeopleById = new Map();
let tagSelectRecordById = new Map();
let tagSelectMemoById = new Map();
let tagSelectTalkById = new Map();
// 小分類の縦タブ（案H、2026-12-16）の選択状態。
// キーは JSON 化した [モード, 大分類] で、最後に選んだ小分類を保つ。
const tagSubByMajor = {};
// 小分類ごとに最後に選んだタグ（キーは [モード, 大分類, 小分類]）。
const tagSelectIdBySub = {};
let tagSelectSub = "";
// 大分類タブ（案D、2026-12-16）の選択状態。タグ／用語で別々に保つ。
const tagMajorByMode = { tag: "", yougo: "" };
// 大分類ごとに最後に選んだタグ（キーは JSON 化した [モード, 大分類]）。
const tagSelectIdByMajor = {};
// 大分類タブ切り替え時の再描画用に、直近の renderTagSelect 引数を保つ。
let tagSelectRenderArgs = null;
// 概要・説明の冒頭にある LaTeX ラベル装飾
// （例: \sf\footnotesize\fbox{　𝗘𝘅𝗽𝗹𝗮𝗻𝗮𝘁𝗶𝗼𝗻　}）を取り除く。
// 箱の中身が英字だけのラベルらしいものに限り、本文は原文のまま残す。
// ラベルしか無い場合は空になり、呼び出し側で箱ごと出さない。
function stripTagBoxLabel(value) {
  let s = asString(value);
  const labelRe = /^\s*(?:\\(?:sf|footnotesize|small|scriptsize|tiny|normalsize|bfseries|mdseries)\s*)*(?:\\(?:fbox|boxed)\{([^}]*)\}|\\colorbox\{[^}]*\}\{([^}]*)\}|\\fcolorbox\{[^}]*\}\{[^}]*\}\{([^}]*)\})\s*/;
  for (;;) {
    const m = s.match(labelRe);
    if (!m) break;
    const inner = (m[1] ?? m[2] ?? m[3] ?? "").normalize("NFKC").replace(/[\s　]+/g, " ").trim();
    if (!/^[A-Za-z][A-Za-z ]*$/.test(inner)) break;
    s = s.slice(m[0].length);
  }
  return s.replace(/^[\s　]+/, "").replace(/[\s　]+$/, "");
}
function tagColorClass(t) {
  const d = t.display ?? {};
  const first = (v) => (Array.isArray(v) ? v[0] : v);
  return notionColorClass(first(d.iconColor) || first(d.subColor));
}
function tagSubColorClass(t) {
  const c = t?.display?.subColor;
  return notionColorClass(Array.isArray(c) ? c[0] : c);
}
// 用語の関連並び（2026-12-18 まる指定）：更新日時が無い関係者・PCは
// 50音順、日付がある記録・TALK・絵・MEMOは日付の新しい順（同日は50音順）。
function tagNameKey(item) {
  return latexPlainText(item?.title ?? "").trim();
}
function sortTagByName(items) {
  return [...items].sort((a, b) => tagNameKey(a).localeCompare(tagNameKey(b), "ja"));
}
function sortTagByDate(items) {
  const key = (item) => asString(item?.display?.date || item?.lastEdited || "");
  return [...items].sort((a, b) =>
    key(b).localeCompare(key(a))
    || tagNameKey(a).localeCompare(tagNameKey(b), "ja"));
}
function sortTagRelated(out) {
  out.pc = sortTagByName(out.pc);
  out.people = sortTagByName(out.people);
  out.records = sortTagByDate(out.records);
  out.talk = sortTagByDate(out.talk);
  out.illust = sortTagByDate(out.illust);
  out.memoVideo = sortTagByDate(out.memoVideo);
  return out;
}
function tagLinkedPcs(t) {
  const ids = t.display?.pcIds;
  if (Array.isArray(ids) && ids.length) {
    return sortTagByName(ids.map((id) => tagSelectPcById.get(id)).filter(Boolean));
  }
  return sortTagByName(tagSelectPcByTagName.get(t.title) ?? []);
}
function tagRelated(t) {
  const d = t.display ?? {};
  const ids = [...asArray(d.pcIds)];
  for (const v of Object.values(d.relations ?? {})) ids.push(...asArray(v));
  const out = { pc: [], people: [], records: [], talk: [], illust: [], memoVideo: [] };
  const seen = new Set();
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (tagSelectPcById.has(id)) out.pc.push(tagSelectPcById.get(id));
    else if (tagSelectPeopleById.has(id)) out.people.push(tagSelectPeopleById.get(id));
    else if (tagSelectRecordById.has(id)) out.records.push(tagSelectRecordById.get(id));
    else if (tagSelectTalkById.has(id)) out.talk.push(tagSelectTalkById.get(id));
    else if (tagSelectMemoById.has(id)) {
      const m = tagSelectMemoById.get(id);
      (memoIsImage(m) ? out.illust : out.memoVideo).push(m);
    }
  }
  return sortTagRelated(out);
}
function tagPcCount(t) {
  const linked = tagLinkedPcs(t);
  return linked.length || Number(t.display?.count) || 0;
}
function isYougoTag(t) {
  return asString(t.display?.group) === "用語";
}
// TAGタブの色分け案D（2026-12-16 まる選択）：色は選択中の大分類／
// 小分類だけに付け、非選択は無彩色にする。選択中の色は大分類ごとの
// 固定色（赤はナビ等に残し、TAG内では使わない）で、小分類は選択中の
// 大分類の色を継承する。用語側は大分類タブが無いのでピンクを固定色に
// する。未知の大分類は並び順で玩具カラーを回す。ダークはX1ネオン同調
// （色相そのまま・彩度明度統一）の色に差し替える（CSS側で切り替え）。
const TAG_MAJOR_COLORS = {
  "属性": ["#0066ff", "#428cfa"],
  "所属": ["#00a651", "#42faa4"],
  "固有": ["#7c3aed", "#b042fa"],
  "パロ": ["#e66a00", "#fa9e42"],
  "用語": ["#ec407a", "#fa42a4"],
};
const TAG_MAJOR_COLOR_CYCLE = Object.values(TAG_MAJOR_COLORS);
function tagMajorColorStyle(group, idx = 0) {
  const [light, dark] = TAG_MAJOR_COLORS[group]
    ?? TAG_MAJOR_COLOR_CYCLE[idx % TAG_MAJOR_COLOR_CYCLE.length];
  return ` style="--tag-sel-light:${light};--tag-sel-dark:${dark}"`;
}
// 用語アイコン（案C、2026-12-16 まる選択）：吹き出し・塗り＋横線、
// しっぽ右下。インラインSVGで、色はその用語の小分類のNotionラベル色
// に合わせる（まる指定 2026-12-16 21:35）。小分類色が無い場合だけ
// 従来の用語ピンク（ライト #ec407a／ダーク X1ネオン #fa42a4）。
// 横線は背景色で抜く。
function yougoIconHtml(t) {
  const cls = tagSubColorClass(t);
  return `<span class="tag-card-hash tag-card-hash--yougo${cls ? ` ${cls}` : ""}" aria-hidden="true"><svg class="yougo-icon" viewBox="0 0 24 24" focusable="false"><path d="M16 15.5 17.2 22 9.6 15.5Z" fill="currentColor"/><rect x="3" y="3" width="18" height="14" rx="4" fill="currentColor"/><path d="M7 7.5h10M7 11h7" fill="none" stroke-width="2.2" stroke-linecap="round"/></svg></span>`;
}
function tagCardHtml(t, selected) {
  // 用語は吹き出しアイコンで区別する。該当PC人数はカードに出さない
  // （2026-12-16 まる指定。用語タブと同じ形に揃える）。
  const yougo = isYougoTag(t);
  return `<button type="button" class="tag-card ${tagColorClass(t)}${selected ? " tag-card--selected" : ""}"
      data-tag-card="${esc(t.id)}" aria-pressed="${selected ? "true" : "false"}"
      title="${esc(latexPlainText(t.title))}">
    ${yougo ? yougoIconHtml(t) : `<span class="tag-card-hash" aria-hidden="true">#</span>`}
    <span class="tag-card-name">${richTextHtml(t.title)}</span>
  </button>`;
}
function tagPreviewHtml(t) {
  if (!t) return `<p class="pc-preview-empty">${tagSelectMode === "yougo" ? "用語" : "タグ"}がありません。</p>`;
  const d = t.display ?? {};
  const yougo = isYougoTag(t);
  const related = yougo ? tagRelated(t) : null;
  const linked = yougo ? related.pc : tagLinkedPcs(t);
  const chips = [
    asString(d.group) ? `<span class="badge ${notionColorClass(Array.isArray(d.groupColor) ? d.groupColor[0] : d.groupColor)}">${richTextHtml(d.group)}</span>` : "",
    asString(d.sub) ? `<span class="badge ${notionColorClass(Array.isArray(d.subColor) ? d.subColor[0] : d.subColor)}">${richTextHtml(d.sub)}</span>` : "",
  ].join("");
  const box = (label, value) => {
    const text = stripTagBoxLabel(value);
    return text
      ? `<div class="tag-preview-box"><h4>${label}</h4><p>${richTextHtml(text)}</p></div>` : "";
  };
  const pcCard = (p) => {
    const src = p.locked ? "" : pcIconSrc(p);
    const color = pcColor(p);
    const style = color ? ` style="--pc-color:${esc(color)}"` : "";
    const inner = `${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : `<span class="pc-icon-none">?</span>`}
      <span class="pc-icon-name">${lockedTitleHtml(p.title, p.locked)}</span>`;
    return p.locked
      ? `<span class="tag-pc-card"${style} title="${esc(latexPlainText(p.title))}">${inner}</span>`
      : `<article class="tag-pc-card" tabindex="0"${style} data-person-popup-db="pc" data-person-popup-id="${esc(p.id)}" title="${esc(latexPlainText(p.title))}">${inner}</article>`;
  };
  // 用語側は紐づく種類ごとに分けて出す（ある種類だけ）。
  // タグ側は従来通り該当PCのみ。
  const relatedSections = yougo
    ? [
        linked.length ? `<h4 class="tag-preview-pcs-head">該当PC（${linked.length}）</h4>
          <div class="tag-pc-grid">${linked.map(pcCard).join("")}</div>` : "",
        tagExtraSectionsHtml(related),
      ].filter(Boolean).join("")
      || `<p class="pc-preview-empty">紐づくPC・関係者・TALK・絵・セッションがありません。</p>`
    : `<h4 class="tag-preview-pcs-head">該当PC（${linked.length}）</h4>
       ${linked.length
         ? `<div class="tag-pc-grid">${linked.map(pcCard).join("")}</div>`
         : `<p class="pc-preview-empty">該当するPCがありません。</p>`}`;
  const total = yougo
    ? linked.length + related.people.length + related.records.length
      + related.talk.length + related.illust.length + related.memoVideo.length
    : tagPcCount(t);
  return `
    <div class="pc-preview-head"><span class="pc-preview-selected">選択中 / SELECTED</span><span class="pc-preview-no">${yougo ? `関連 ${total}件` : `PC ${total}件`}</span></div>
    <h3 class="tag-preview-name ${tagColorClass(t)}">${yougo ? yougoIconHtml(t) : `<span class="tag-card-hash" aria-hidden="true">#</span>`}${richTextHtml(t.title)}</h3>
    ${chips ? `<div class="badge-row tag-preview-chips">${chips}</div>` : ""}
    ${box("概要", d.overview)}
    ${box("説明", d.description)}
    ${relatedSections}`;
}
// groups: [[大分類, items], ...]（app.js の renderTags が並べた順）。
// 大分類はタブ化して一度に1つだけ表示し（案D）、小分類は左の縦タブ＋
// 右のタグ一覧にする（案H、2026-12-16 まる選択。タグ側・用語側とも）。
// バー・件数表示は付けない。小分類が空のものは「その他」タブに置く。
// 色は選択中の大分類／小分類だけ（案D）。「タグ／用語」サブタブは
// 無彩色（ライト黒・ダーク白）のベタ塗りで、赤はTAG内では使わない。
// 用語側は大分類が「用語」1つだけなので大分類タブは出さない。
// タグ側は該当PCがいないタグを非表示にし（空になった大分類タブも
// 出さない）、用語側は紐づきが無くてもそのまま表示する（同日まる指定）。
function renderTagSelect(list, groups, pcs, mode = "tag", extra = {}) {
  tagSelectRenderArgs = [list, groups, pcs, mode, extra];
  tagSelectMode = mode === "yougo" ? "yougo" : "tag";
  tagSelectPcById = new Map((pcs ?? []).map((p) => [p.id, p]));
  tagSelectPeopleById = new Map((extra.people ?? []).map((p) => [p.id, p]));
  tagSelectRecordById = new Map((extra.records ?? []).map((r) => [r.id, r]));
  tagSelectMemoById = new Map((extra.memos ?? []).map((m) => [m.id, m]));
  tagSelectTalkById = new Map((extra.talk ?? []).map((x) => [x.id, x]));
  tagSelectPcByTagName = new Map();
  for (const p of pcs ?? []) {
    for (const name of asArray(p.display?.attributeTags)) {
      if (!tagSelectPcByTagName.has(name)) tagSelectPcByTagName.set(name, []);
      tagSelectPcByTagName.get(name).push(p);
    }
  }
  // タグ側は該当PCがいないタグを非表示にする。用語側は紐づく人や
  // セッションが無くてもそのまま表示する。
  if (tagSelectMode === "tag") {
    groups = groups
      .map(([g, items]) => [g, items.filter((t) =>
        tagPcCount(t) > 0 || t.id === tagSelectJumpId || t.id === tagSelectPinnedId)])
      .filter(([, items]) => items.length);
  }
  const allItems = groups.flatMap(([, items]) => items);
  const groupById = new Map(groups.flatMap(([g, items]) => items.map((t) => [t.id, g])));
  // ポップアップから「TAGタブで見る」で来た選択は、そのタグの
  // サブタブ（タグ／用語）・大分類・小分類へ切り替えて開いた
  // 状態にする（2026-12-19 まる指定。用語でも同じ）。
  let major = tagMajorByMode[tagSelectMode];
  let jumped = false;
  let forcedPick = false;
  if (tagSelectJumpId) {
    if (groupById.has(tagSelectJumpId)) {
      tagSelectId = tagSelectJumpId;
      tagSelectIdByMode[tagSelectMode] = tagSelectJumpId;
      tagSelectPinnedId = tagSelectJumpId;
      major = groupById.get(tagSelectJumpId);
      jumped = true;
      forcedPick = true;
    }
    tagSelectJumpId = "";
  } else if (tagSelectId && tagSelectMode === "tag"
      && tagSelectId !== tagSelectIdByMode.tag && groupById.has(tagSelectId)) {
    tagSelectIdByMode.tag = tagSelectId;
    major = groupById.get(tagSelectId);
    forcedPick = true;
  }
  if (!groups.some(([g]) => g === major)) {
    major = groupById.get(tagSelectIdByMode[tagSelectMode]) ?? groups[0]?.[0] ?? "";
  }
  tagMajorByMode[tagSelectMode] = major;
  const majorItems = groups.find(([g]) => g === major)?.[1] ?? [];
  const subGroups = (items) => {
    const subs = new Map();
    for (const t of items) {
      const s = asString(t.display?.sub);
      if (!subs.has(s)) subs.set(s, []);
      subs.get(s).push(t);
    }
    // 属性タブだけ、16Type を一番下に、その上にアライメントを置く
    // （まる指定 2026-12-16）。他は従来通り五十音順。
    const rank = (s) => {
      if (major !== "属性") return 0;
      const n = String(s).normalize("NFKC");
      if (/16\s*Type/i.test(n)) return 2;
      if (n.includes("アライメント")) return 1;
      return 0;
    };
    return [...subs.entries()].sort(([a], [b]) =>
      (a === "" ? -1 : b === "" ? 1
        : rank(a) - rank(b) || a.localeCompare(b, "ja")));
  };
  const subs = subGroups(majorItems);
  const yougo = tagSelectMode === "yougo";
  // 小分類タブの選択：ジャンプ／外部選択時はそのタグの小分類、
  // それ以外は最後に選んだ小分類（無ければ選択中タグの小分類か先頭）。
  const subOf = (t) => asString(t.display?.sub);
  const candidate = majorItems.find((t) => t.id === tagSelectIdByMode[tagSelectMode]);
  const subKey = JSON.stringify([tagSelectMode, major]);
  let sub = tagSubByMajor[subKey];
  if (forcedPick && candidate) sub = subOf(candidate);
  if (!subs.some(([s]) => s === sub)) sub = candidate ? subOf(candidate) : subs[0]?.[0] ?? "";
  tagSubByMajor[subKey] = sub;
  tagSelectSub = sub;
  const subItems = subs.find(([s]) => s === sub)?.[1] ?? [];
  // 矢印キー移動の対象は表示中の小分類の中だけにする。
  tagSelectItems = subItems;
  const picked = subItems.find((t) => t.id === tagSelectIdByMode[tagSelectMode])
    ?? subItems[0] ?? null;
  tagSelectId = picked?.id ?? "";
  tagSelectIdByMode[tagSelectMode] = tagSelectId;
  if (picked) {
    tagSelectIdByMajor[JSON.stringify([tagSelectMode, major])] = picked.id;
    tagSelectIdBySub[JSON.stringify([tagSelectMode, major, sub])] = picked.id;
  }
  const gallery = (subItems) =>
    `<div class="tag-gallery">${subItems.map((t) => tagCardHtml(t, picked && t.id === picked.id)).join("")}</div>`;
  const majorTabs = groups.length > 1 ? `
      <div class="sub-tabs tag-major-tabs" role="tablist" aria-label="大分類">
        ${groups.map(([g], i) => `<button type="button" class="sub-tab${g === major ? " active" : ""}"${tagMajorColorStyle(g, i)}
          data-tag-major="${esc(g)}" role="tab" aria-selected="${g === major ? "true" : "false"}">${richTextHtml(g)}</button>`).join("")}
      </div>` : "";
  list.innerHTML = allItems.length ? `
  <div class="tag-select">
    <div class="tag-select-left">
      <div class="pc-select-head"><span>${yougo ? "用語" : "タグ"}選択</span></div>
      ${majorTabs}
      <div class="tag-h-layout">
        <div class="tag-sub-tabs" role="tablist" aria-label="小分類"${tagMajorColorStyle(major, Math.max(0, groups.findIndex(([g]) => g === major)))}>
          ${subs.map(([s, subItems]) => {
            // 小分類タブも Notion のラベル色に準じて色を付ける（まる指定）。
            const c = subItems?.[0]?.display?.subColor;
            const cls = notionColorClass(Array.isArray(c) ? c[0] : c);
            return `<button type="button" class="tag-sub-tab${cls ? ` ${cls}` : ""}${s === sub ? " active" : ""}"
            data-tag-sub="${esc(s)}" role="tab" aria-selected="${s === sub ? "true" : "false"}">${s ? richTextHtml(s) : "その他"}</button>`;
          }).join("")}
        </div>
        <div class="tag-sub-main">
          <h3 class="tag-sub-heading">${sub ? richTextHtml(sub) : "その他"}</h3>
          <div class="tag-scroll">${gallery(subItems)}</div>
        </div>
      </div>
    </div>
    <aside class="tag-preview" aria-live="polite">${tagPreviewHtml(picked)}</aside>
  </div>` : `<p>${yougo ? "用語" : "タグ"}がありません。</p>`;
  if (jumped) {
    // 左パネルのスクロール位置が前のままだと該当カードが見えないので寄せる。
    // 描画直後はレイアウトがずれることがあるので、確定後にもう一度寄せる。
    const align = () => {
      const sc = list.querySelector(".tag-scroll");
      const card = list.querySelector(".tag-card--selected");
      if (!sc || !card) return;
      const scRect = sc.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      sc.scrollTop = Math.max(0, sc.scrollTop + cardRect.top - scRect.top - 8);
    };
    align();
    requestAnimationFrame(() => requestAnimationFrame(align));
  }
  if (list.dataset.tagSelectBound) return;
  list.dataset.tagSelectBound = "1";
  const apply = (item, focus) => {
    if (!item) return;
    if (item.id !== tagSelectPinnedId) tagSelectPinnedId = "";
    tagSelectId = item.id;
    tagSelectIdByMode[tagSelectMode] = item.id;
    tagSelectIdByMajor[JSON.stringify([tagSelectMode, tagMajorByMode[tagSelectMode]])] = item.id;
    tagSelectIdBySub[JSON.stringify([tagSelectMode, tagMajorByMode[tagSelectMode], tagSelectSub])] = item.id;
    list.querySelectorAll(".tag-card").forEach((b) => {
      const on = b.dataset.tagCard === item.id;
      b.classList.toggle("tag-card--selected", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      if (on && focus) {
        b.focus();
        b.scrollIntoView({ block: "nearest" });
      }
    });
    const preview = list.querySelector(".tag-preview");
    if (preview) preview.innerHTML = tagPreviewHtml(item);
  };
  list.addEventListener("click", (e) => {
    const majorBtn = e.target.closest?.("[data-tag-major]");
    if (majorBtn) {
      const nextMajor = majorBtn.dataset.tagMajor;
      if (nextMajor === tagMajorByMode[tagSelectMode] || !tagSelectRenderArgs) return;
      tagMajorByMode[tagSelectMode] = nextMajor;
      // その大分類で最後に選んだタグ（無ければ先頭）を選択状態にする。
      // tagSelectId も揃えないと、再描画時にポップアップ経由の外部選択と
      // 誤判定して元の大分類へ戻ってしまう。
      tagSelectIdByMode[tagSelectMode] =
        tagSelectIdByMajor[JSON.stringify([tagSelectMode, nextMajor])] ?? "";
      tagSelectId = tagSelectIdByMode[tagSelectMode];
      renderTagSelect(...tagSelectRenderArgs);
      list.querySelector(`[data-tag-major="${CSS.escape(nextMajor)}"]`)?.focus();
      return;
    }
    const subBtn = e.target.closest?.("[data-tag-sub]");
    if (subBtn) {
      const nextSub = subBtn.dataset.tagSub;
      const majorNow = tagMajorByMode[tagSelectMode];
      if (nextSub === tagSelectSub || !tagSelectRenderArgs) return;
      tagSubByMajor[JSON.stringify([tagSelectMode, majorNow])] = nextSub;
      // その小分類で最後に選んだタグ（無ければ先頭）を選択状態にする。
      tagSelectIdByMode[tagSelectMode] =
        tagSelectIdBySub[JSON.stringify([tagSelectMode, majorNow, nextSub])] ?? "";
      tagSelectId = tagSelectIdByMode[tagSelectMode];
      renderTagSelect(...tagSelectRenderArgs);
      list.querySelector(`[data-tag-sub="${CSS.escape(nextSub)}"]`)?.focus();
      return;
    }
    const btn = e.target.closest?.("[data-tag-card]");
    if (btn) apply(tagSelectItems.find((t) => t.id === btn.dataset.tagCard), false);
  });
  list.addEventListener("keydown", (e) => {
    const btn = e.target.closest?.("[data-tag-card]");
    if (!btn) return;
    const idx = tagSelectItems.findIndex((t) => t.id === btn.dataset.tagCard);
    if (idx < 0) return;
    // 列数は見えているカードだけで数える。
    const cards = [...list.querySelectorAll(".tag-card")].filter((b) => b.offsetParent !== null);
    const firstTop = cards[0]?.offsetTop ?? 0;
    const cols = Math.max(1, cards.filter((b) => b.offsetTop === firstTop).length);
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
    if (!delta) return;
    e.preventDefault();
    apply(tagSelectItems[Math.min(tagSelectItems.length - 1, Math.max(0, idx + delta))], true);
  });
}
