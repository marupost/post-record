/* POST LOG 大胆カラーリデザイン 段階①背景＋段階②カード/タグ＋段階③名前プレート
 * （2026-12-24 まる許可）
 * 段階①: 端っこモチーフ（Lループ）とPC詳細の巨大台詞の形決め。
 * 段階②: 色指定のないタグへのパレット色割り当て、PC選択枠の移動、
 * Voice吹き出しの長さ別クラス。台詞本文・鍵付き判定には触れない
 * （表示済みDOMの文字数だけ見る）。 */
(function () {
  "use strict";
  var PERIOD = 980;
  var motifs = [
    ['<svg viewBox="0 0 64 64"><path d="M40 6l14 14-26 26H14V32z" fill="#FED435" stroke="#2B2B2B" stroke-width="3" stroke-linejoin="round"/><path d="M40 6l6-2 14 14-6 6z" fill="#D94F8A" stroke="#2B2B2B" stroke-width="3" stroke-linejoin="round"/><path d="M14 32v14h14L14 32z" fill="#FAFAF8" stroke="#2B2B2B" stroke-width="3" stroke-linejoin="round"/><path d="M14 46l8-2-6 6z" fill="#2B2B2B"/><path d="M34 12l14 14M28 18l14 14" stroke="#FA973F" stroke-width="3"/></svg>', 'mirror:30', '96px', -8],
    ['<svg viewBox="0 0 64 64"><rect x="5" y="22" width="54" height="20" rx="3" fill="#00A5C3" stroke="#2B2B2B" stroke-width="3"/><path d="M13 22v10M21 22v7M29 22v10M37 22v7M45 22v10M53 22v7" stroke="#FAFAF8" stroke-width="3"/><circle cx="13" cy="37" r="2" fill="#FAFAF8"/><circle cx="29" cy="37" r="2" fill="#FAFAF8"/><circle cx="45" cy="37" r="2" fill="#FAFAF8"/></svg>', 'calc(100vw - 82px)', '150px', 10],
    ['<svg viewBox="0 0 64 64"><path d="M32 7c3 0 5 2 7 5l14 28c2 4-1 9-6 9H17c-5 0-8-5-6-9L25 12c2-3 4-5 7-5z" fill="#FAFAF8" stroke="#2B2B2B" stroke-width="3" stroke-linejoin="round"/><rect x="23" y="34" width="18" height="15" rx="2" fill="#1E8A6E" stroke="#2B2B2B" stroke-width="3"/><circle cx="26" cy="24" r="1.8" fill="#7D8791"/><circle cx="38" cy="27" r="1.8" fill="#7D8791"/></svg>', 'mirror:26', '330px', 6],
    ['<svg viewBox="0 0 64 64"><path d="M25 6c-3 4 3 6 0 10M38 6c-3 4 3 6 0 10" fill="none" stroke="#00A5C3" stroke-width="3" stroke-linecap="round"/><path d="M14 20h32v24c0 6-4 10-10 10H24c-6 0-10-4-10-10z" fill="#D65468" stroke="#2B2B2B" stroke-width="3" stroke-linejoin="round"/><path d="M46 26h4c6 0 9 4 9 9s-3 9-9 9h-4" fill="none" stroke="#2B2B2B" stroke-width="4"/><path d="M14 28h32" stroke="#FAFAF8" stroke-width="4"/></svg>', 'calc(100vw - 78px)', '380px', -6],
    ['<svg viewBox="0 0 64 64"><g transform="translate(2 4) scale(.92)" fill="none" stroke-linecap="round"><path d="M22 42L39 25" stroke="#2B2B2B" stroke-width="17"/><path d="M55 8A14 14 0 1 0 57 27" stroke="#2B2B2B" stroke-width="15"/><circle cx="15" cy="49" r="7.5" stroke="#2B2B2B" stroke-width="11"/><path d="M22 42L39 25" stroke="#FA973F" stroke-width="12"/><path d="M55 8A14 14 0 1 0 57 27" stroke="#FA973F" stroke-width="10"/><circle cx="15" cy="49" r="7.5" stroke="#FA973F" stroke-width="7"/><circle cx="15" cy="49" r="3.6" fill="#FAFAF8" stroke="none"/></g></svg>', 'mirror:28', '560px', 12],
    ['<svg viewBox="0 0 64 64"><ellipse cx="32" cy="53" rx="24" ry="6" fill="#00A5C3" stroke="#2B2B2B" stroke-width="3"/><path d="M17 28h30l-4 20H21z" fill="#FED435" stroke="#2B2B2B" stroke-width="3" stroke-linejoin="round"/><path d="M17 28c5 5 10-3 15 2s10-3 15-2l-2-7H19z" fill="#6B5A52" stroke="#2B2B2B" stroke-width="3" stroke-linejoin="round"/><circle cx="32" cy="14" r="6" fill="#D65468" stroke="#2B2B2B" stroke-width="3"/><path d="M32 9c2-4 6-5 9-4" fill="none" stroke="#1E8A6E" stroke-width="3" stroke-linecap="round"/></svg>', 'calc(100vw - 80px)', '620px', -10],
    ['<svg viewBox="0 0 64 64"><path d="M44 14v30a13 13 0 0 1-26 0V16a9 9 0 0 1 18 0v26a5 5 0 0 1-10 0V20" fill="none" stroke="#8356C7" stroke-width="6" stroke-linecap="round"/></svg>', 'mirror:22', '790px', 14],
    ['<svg viewBox="0 0 64 64"><path d="M20 6v20c0 6 4 9 9 10v22a4 4 0 0 0 8 0V36c5-1 9-4 9-10V6" fill="none" stroke="#1E8A6E" stroke-width="5" stroke-linecap="round"/><path d="M29 6v18M38 6v18" stroke="#1E8A6E" stroke-width="5" stroke-linecap="round"/></svg>', 'calc(100vw - 74px)', '850px', 8]
  ];
  function initMotifs() {
    if (document.getElementById("bold-motifs")) return;
    var box = document.createElement("div");
    box.id = "bold-motifs";
    box.setAttribute("aria-hidden", "true");
    var track = document.createElement("div");
    track.className = "bold-motif-track";
    box.appendChild(track);
    document.body.appendChild(box);
    /* 画面固定＋overflow:hidden の箱の中で、980px周期の帯を
       スクロール量ぶんだけずらしてループさせる。箱は本文の高さに
       寄与しないので、フッターでスクロールが止まる。
       zoom 90% 下では transform のpxも縮むため、ずらし量を
       zoomで割って本文のスクロールと速度を合わせる。 */
    var built = "";
    /* YOU詳細の背景アイコン置き換え（2026-12-29 まる希望）。
       詳細レイアウトに個別アイコンが付いている間だけ、端っこ
       モチーフ（鉛筆・おにぎり等）をその人のNotionアイコンに
       差し替える。既定アイコンの人・他のページでは属性が無いため
       今まで通りのモチーフに戻る。名前横のアイコンとは別物。 */
    function currentBgIcon() {
      var el = document.querySelector(
        "#tab-detail.active .person-detail-layout[data-person-bg-icon]," +
        "#tab-detail.active .person-detail-layout[data-person-bg-emoji]");
      if (!el) return null;
      if (el.dataset.personBgIcon) return { type: "img", value: el.dataset.personBgIcon };
      if (el.dataset.personBgEmoji) return { type: "emoji", value: el.dataset.personBgEmoji };
      return null;
    }
    function build() {
      var bg = currentBgIcon();
      var key = window.innerHeight + "x" + window.innerWidth + "|" +
        (bg ? bg.type + ":" + bg.value : "");
      if (key === built) return;
      built = key;
      var zoom = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
      var periods = Math.ceil(window.innerHeight / zoom / PERIOD) + 1;
      /* 左モチーフは右モチーフの鏡像位置に置く。右は calc(100vw - Npx)
         指定のため zoom 90% 下では実寸で右端から大きく内側に入る一方、
         左の素のpx指定は端に寄って左右非対称になっていた。
         右端からの実寸の空き gapR = W(1-zoom) + zoom*(gap+52-幅) を
         左のCSS left（実寸はzoom倍）に換算する。 */
      var motifW = window.matchMedia("(max-width:900px)").matches ? 36 : 52;
      function mirrorLeft(gap) {
        return (window.innerWidth * (1 - zoom) / zoom + gap + 52 - motifW) + "px";
      }
      track.textContent = "";
      for (var k = 0; k < periods; k++) {
        motifs.forEach(function (m) {
          var el = document.createElement("div");
          el.className = "bold-motif";
          el.style.left = m[1].indexOf("mirror:") === 0
            ? mirrorLeft(parseInt(m[1].slice(7), 10)) : m[1];
          el.style.top = (parseInt(m[2], 10) + k * PERIOD) + "px";
          el.style.transform = "rotate(" + m[3] + "deg)";
          if (bg && bg.type === "img") {
            el.classList.add("bold-motif--person-icon");
            var img = document.createElement("img");
            img.src = bg.value;
            img.alt = "";
            img.decoding = "async";
            el.appendChild(img);
          } else if (bg && bg.type === "emoji") {
            el.classList.add("bold-motif--person-icon", "bold-motif--person-emoji");
            var span = document.createElement("span");
            span.textContent = bg.value;
            el.appendChild(span);
          } else {
            el.innerHTML = m[0];
          }
          track.appendChild(el);
        });
      }
    }
    var ticking = false;
    function update() {
      ticking = false;
      var zoom = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
      var off = (window.scrollY / zoom) % PERIOD;
      track.style.transform = "translate3d(0," + (-off) + "px,0)";
    }
    function request() {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }
    build();
    update();
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", function () { build(); request(); });
    /* 詳細ページの切り替えで背景アイコンを出し入れする。
       build() はキー（画面サイズ＋アイコン）が同じなら何もしないため、
       自分の描き直しで再発火しても止まる。 */
    new MutationObserver(function () { build(); })
      .observe(document.getElementById("tab-detail") || document.body,
        { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    window.addEventListener("hashchange", function () { build(); });
  }
  function classifyHero(hero) {
    if (!hero) return;
    /* 台詞ボックスは移動しない（anim.jsがstageへ戻すため、
       往復移動でフェードが再始動し台詞が透明になる）。 */
    if (hero.dataset.boldStage1) return;
    hero.dataset.boldStage1 = "1";
    var quotes = hero.querySelectorAll(".pc-quote");
    if (!quotes.length) {
      var name = hero.querySelector(".pc-name");
      var text = name ? name.textContent.trim() : "";
      /* 鍵付き等で名前が伏せられている場合は何も出さない */
      if (text && !/[＊*・]{3,}/.test(text)) {
        var stage = hero;
        var giant = document.createElement("div");
        giant.className = "bold-giant-name";
        giant.setAttribute("aria-hidden", "true");
        giant.textContent = text;
        stage.appendChild(giant);
      }
      return;
    }
    var total = 0;
    quotes.forEach(function (q) { total += (q.getAttribute("aria-label") || q.textContent || "").length; });
    var d3 = quotes.length >= 3 || (quotes.length === 2 && total >= 60);
    hero.classList.add(d3 ? "bold-d3" : "bold-d1");
  }

  /* 台詞は見本らしく大きく。全文を無理に収めると小さくなりすぎる
     ため、横はヒーロー幅の1.5倍（スマホ1.3倍）まで許して端や
     カード・立ち絵の後ろで見切れる前提で大きさを決める。
     見本の固定サイズが上限、長文でも下限までは保つ。 */
  function lineEm(line) {
    var em = 0;
    for (var ch of line) em += /[\x00-\xff\uFF61-\uFF9F]/.test(ch) ? 0.55 : 1;
    return Math.max(em, 1);
  }
  function fitQuotes(hero) {
    var W = hero.offsetWidth, H = hero.offsetHeight;
    if (!W || !H) return;
    /* .pc-quotes は中央ステージの中にあるため、そのままだと
       左端がずれて右が切れる。ヒーロー全面に広げ直す。 */
    var box = hero.querySelector(".pc-quotes");
    if (box && box.parentElement) {
      var zoom = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
      var hr = hero.getBoundingClientRect(), br = box.parentElement.getBoundingClientRect();
      box.style.left = ((hr.left - br.left) / zoom) + "px";
      box.style.top = ((hr.top - br.top) / zoom) + "px";
      box.style.right = "auto"; box.style.bottom = "auto";
      box.style.width = W + "px"; box.style.height = H + "px";
    }
    var d3 = hero.classList.contains("bold-d3");
    hero.querySelectorAll(".pc-quote").forEach(function (q, i) {
      if (q.hidden || getComputedStyle(q).display === "none") return;
      var cols = q.querySelectorAll(".pc-quote-col");
      var lines = cols.length
        ? Array.from(cols).map(function (c) { return c.textContent; })
        : q.textContent.split("\n");
      lines = lines.filter(function (l) { return l.trim(); });
      if (!lines.length) return;
      var base = d3 ? [150, 118, 104][i] || 104 : (i === 0 ? 168 : 118);
      if (W < 1000) base *= 0.72;
      if (W < 640) base *= 0.7;
      var band = d3 ? [0.44, 0.4, 0.38][i] || 0.38 : (i === 0 ? 0.66 : 0.5);
      var maxEm = Math.max.apply(null, lines.map(lineEm));
      var crop = W < 640 ? 1.3 : 1.5;
      var size = Math.min(base, (W * crop) / maxEm, (H * band) / (lines.length * 1.06));
      var floor = Math.min(base, W < 640 ? 38 : 56);
      q.style.fontSize = Math.max(floor, Math.floor(size)) + "px";
    });
    var giant = hero.querySelector(".bold-giant-name");
    if (giant) {
      var base2 = W < 640 ? 95 : W < 1000 ? 137 : 190;
      giant.style.fontSize = Math.max(48, Math.floor(Math.min(base2, (W * 1.3) / lineEm(giant.textContent)))) + "px";
    }
  }
  function fitHero(hero) {
    /* zoom 90% と右ナビ余白でずれる全幅を実測で合わせる */
    var zoom = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
    hero.style.width = (window.innerWidth / zoom) + "px";
    hero.style.marginLeft = "0px";
    var rect = hero.getBoundingClientRect();
    hero.style.marginLeft = (-rect.left / zoom) + "px";
  }

  /* ---- 段階②: 色指定のないタグにパレット色を割り当てる（PC詳細TAGカードは見本の並び順循環をCSSで） ----
   * Notion色クラスがあるものはCSS側のパレット置換に任せる。
   * ないものは文字のハッシュで循環色（隣と同じ色は避ける）。 */
  var TAG_CYCLE = [["#00A5C3","#FAFAF8"],["#8356C7","#FAFAF8"],["#FED435","#2B2B2B"],
    ["#1E8A6E","#FAFAF8"],["#D65468","#FAFAF8"],["#7D8791","#FAFAF8"],
    ["#FA973F","#2B2B2B"],["#D94F8A","#FAFAF8"],["#3A5167","#FAFAF8"],["#6B5A52","#FAFAF8"]];
  function tagHash(t){var h=0;for(var i=0;i<t.length;i++)h=(h*31+t.charCodeAt(i))>>>0;return h;}
  function colourTags(){
    var prev = "";
    document.querySelectorAll(
      ".session-tag,.memo-label--tag,.memo-card-hover-tags .badge," +
      ".badge-row .badge,.detail-tags .badge,.bold-badges .badge"
    ).forEach(function (chip) {
      if ((chip.className || "").indexOf("notion-color--") >= 0) { prev = ""; return; }
      if (chip.dataset.boldTag) { prev = chip.dataset.boldTag; return; }
      var idx = tagHash((chip.textContent || "").trim()) % TAG_CYCLE.length;
      var pair = TAG_CYCLE[idx];
      if (pair[0] === prev) pair = TAG_CYCLE[(idx + 3) % TAG_CYCLE.length];
      prev = pair[0];
      chip.dataset.boldTag = pair[0];
      chip.style.background = pair[0];
      chip.style.color = pair[1];
    });
  }
  /* ---- 段階②: PC選択枠（PCカラー、なしは青。ぬるっと移動） ---- */
  var selectFrame = null, framePlaced = false;
  function moveSelectFrame(animate) {
    var sel = document.querySelector(".pc-icon--selected");
    if (!sel || !sel.offsetParent && getComputedStyle(sel).display === "none") {
      if (selectFrame) selectFrame.style.opacity = "0";
      framePlaced = false;
      return;
    }
    if (!selectFrame) {
      selectFrame = document.createElement("div");
      selectFrame.className = "pc-select-frame";
      selectFrame.setAttribute("aria-hidden", "true");
      document.body.appendChild(selectFrame);
    }
    var zoom = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
    var r = sel.getBoundingClientRect();
    if (!r.width) { selectFrame.style.opacity = "0"; framePlaced = false; return; }
    /* 枠は fixed 配置のため、一覧の内側スクロールで選択アイコンが
       切り取られても枠だけ外に浮いて残る。一覧の表示範囲で枠も
       同じだけ切り取り、範囲外なら隠す。 */
    var scroller = sel.closest(".pc-icon-scroll");
    if (scroller) {
      var sr = scroller.getBoundingClientRect();
      if (r.bottom <= sr.top || r.top >= sr.bottom ||
          r.right <= sr.left || r.left >= sr.right) {
        selectFrame.style.opacity = "0";
        framePlaced = false;
        return;
      }
      var clipTop = Math.max(0, (sr.top - r.top) / zoom);
      var clipRight = Math.max(0, (r.right - sr.right) / zoom);
      var clipBottom = Math.max(0, (r.bottom - sr.bottom) / zoom);
      var clipLeft = Math.max(0, (sr.left - r.left) / zoom);
      selectFrame.style.clipPath = (clipTop || clipRight || clipBottom || clipLeft)
        ? "inset(" + clipTop + "px " + clipRight + "px " + clipBottom + "px " + clipLeft + "px)"
        : "";
    } else {
      selectFrame.style.clipPath = "";
    }
    var color = (sel.style.getPropertyValue("--pc-color") || "").trim() || "#00A5C3";
    selectFrame.classList.toggle("no-anim", !(animate && framePlaced));
    selectFrame.style.width = (r.width / zoom) + "px";
    selectFrame.style.height = (r.height / zoom) + "px";
    selectFrame.style.transform =
      "translate(" + (r.left / zoom) + "px," + (r.top / zoom) + "px)";
    selectFrame.style.borderColor = color;
    selectFrame.style.opacity = "1";
    framePlaced = true;
  }
  /* ---- 段階②: Voice吹き出しの形を台詞の長さで変える ---- */
  function voiceBubbleShape() {
    document.querySelectorAll(".anim-voice-line").forEach(function (el) {
      var t = el.querySelector(".anim-voice-text");
      var tx = ((t ? t.textContent : el.textContent) || "").trim();
      var len = tx.length;
      var mx = Math.max.apply(null, tx.split("\n").map(function (l) {
        return l.trim().length;
      }));
      var kind = (mx <= 14 && len <= 24) ? "short" : len <= 42 ? "mid" : "long";
      if (el.dataset.boldLen !== kind) el.dataset.boldLen = kind;
    });
  }
  /* ---- 段階②: DATA / TAG カードに見出しチップを足す ----
   * 本番DOMにはこの2枚だけ見出しが無い（見本では DATA / TAG チップ）。 */
  function headingChips() {
    document.querySelectorAll(".pc-card-personal,.pc-card-tags").forEach(function (card) {
      if (card.querySelector(".pc-card-title")) return;
      var t = document.createElement("h3");
      t.className = "pc-card-title";
      t.textContent = card.classList.contains("pc-card-tags") ? "TAG" : "DATA";
      card.insertBefore(t, card.firstChild);
    });
  }
  /* ---- 段階③: 名前プレート（下中央N4、バッジは名前の下） ----
   * 表示済みDOM（名前・読み・バッジ）から作る。鍵付き等で名前が
   * 伏せられている場合は作らない（元の名前カードも隠れたまま）。 */
  function nameplate(hero) {
    var nameEl = hero.querySelector(".pc-card-name .pc-name");
    var name = nameEl ? nameEl.textContent.trim() : "";
    var old = hero.querySelector(".bold-nameplate");
    if (!name || /[\u{1F512}\uFF0A*\u30FB]{1}/u.test(name) && /[＊*・]{3,}|🔒/.test(name)) {
      if (old) old.remove();
      return;
    }
    var readingEl = hero.querySelector(".pc-card-name .pc-reading");
    var reading = readingEl ? readingEl.textContent.trim() : "";
    var badgeRow = hero.querySelector(".pc-card-name .badge-row");
    var badges = badgeRow && badgeRow.textContent.trim() ? badgeRow.innerHTML : "";
    var key = name + "\u0001" + reading + "\u0001" + (badgeRow ? badgeRow.textContent.trim() : "");
    if (old && old.dataset.boldKey === key) return;
    if (old) old.remove();
    var plate = document.createElement("div");
    plate.className = "bold-nameplate";
    plate.setAttribute("aria-hidden", "true");
    plate.dataset.boldKey = key;
    if (reading) {
      var small = document.createElement("small");
      small.textContent = reading;
      plate.appendChild(small);
    }
    plate.appendChild(document.createTextNode(name));
    if (badges) {
      var bc = document.createElement("div");
      bc.className = "bold-badges";
      bc.innerHTML = badges;
      plate.appendChild(bc);
    }
    /* プレートは立ち絵スタック内へ（スマホで絵の下端に重ねるため）。
     * 立ち絵が無いPCはステージ直下に置く。 */
    (hero.querySelector(".pc-illust-stack") || hero.querySelector(".pc-stage") || hero).appendChild(plate);
  }
  function scan() {
    document.querySelectorAll(".pc-hero").forEach(function (h) { classifyHero(h); fitHero(h); fitQuotes(h); nameplate(h); });
    headingChips();
    colourTags();
    voiceBubbleShape();
    moveSelectFrame(false);
  }
  /* 1行固定ヘッダー C1: スマホでタブが横スクロールになるため、
   * 選択中タブが見える位置までタブ列だけを寄せる（ページは動かさない）。 */
  function scrollActiveTab() {
    var nav = document.querySelector(".site-header .nav");
    var a = nav && nav.querySelector("a.active");
    if (!nav || !a || nav.scrollWidth <= nav.clientWidth) return;
    // Already fully visible (the usual tap case): do not jump the
    // tab row, or the sliding selection pill loses its motion.
    if (a.offsetLeft >= nav.scrollLeft &&
        a.offsetLeft + a.offsetWidth <= nav.scrollLeft + nav.clientWidth) return;
    var left = a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2;
    nav.scrollTo({ left: Math.max(0, left), behavior: "auto" });
  }
  /* トップに戻るボタン A 36px（2026-12-26 まる決定）。
   * リアクションバーがある時はその真上、ない時は下端へずらす。
   * バーの高さはパネル開閉で変わるため実測して --btt-bottom に入れる。 */
  function initBackToTop() {
    var btn = document.getElementById("back-to-top");
    if (!btn) return;
    function place() {
      var dock = document.querySelector(".rx-dock");
      var bottom = dock ? 14 + dock.offsetHeight + 8 : 14;
      if (btn._bttBottom !== bottom) {
        btn._bttBottom = bottom;
        btn.style.setProperty("--btt-bottom", "calc(" + bottom + "px + env(safe-area-inset-bottom,0px))");
      }
    }
    function toggle() {
      btn.classList.toggle("is-visible", window.scrollY > 600);
      place();
    }
    btn.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    window.addEventListener("scroll", toggle, { passive: true });
    window.addEventListener("resize", place);
    new MutationObserver(place).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class"] });
    toggle();
  }
  function init() {
    initMotifs();
    initBackToTop();
    scrollActiveTab();
    window.addEventListener("hashchange", function () {
      setTimeout(scrollActiveTab, 60);
    });
    scan();
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", scan);
    /* 内側一覧のスクロールは bubble しないため capture で拾う。 */
    window.addEventListener("scroll", function () { moveSelectFrame(false); }, { passive: true, capture: true });
    document.addEventListener("click", function () {
      requestAnimationFrame(function () { moveSelectFrame(true); });
    }, true);
    /* anim.js の台詞レイアウトが inline font-size を消すことがあるため、
       定期的に再計算して大きさを戻す（競合で上限サイズのままにしない）。 */
    setInterval(scan, 1200);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
