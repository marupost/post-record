/* POST LOG production animation/design layer (2026-12-22).
   Maru approved the local preview's final settings on 2026-12-22 03:47 JST:
   heading B / PC name C / tab A parallelogram pill / PC preview fade A /
   PC detail dialogue-first + side cards A (benben) / cushion opening B /
   profile video-matched + fixed height / Voice card / DATA label D /
   fonts: Zu-Den-Pippi headings+filter, BIZ UDPGothic body,
   Shippori Mincho B1 dialogue, card titles split (BIZ bold / WDXL names) /
   overall 90% / body 14px / heading -10% / underline filter /
   small parallelogram tags / parallelogram detail buttons /
   reaction number-pop only. Detail entrance OFF.
   Derived from the preview overlay with the control panel, embedded-data
   fetch rewriting and non-chosen variants removed. Settings below are
   fixed; there is no panel in production. */
(() => {
  const EASE = "cubic-bezier(.37,0,.22,1)";
  const settings = {
    heading: true,   // 見出しB
    name: true,      // PC名C
    tab: true,       // タブA 平行四辺形ピル
    pcFade: true,    // PCプレビュー フェードA
    dialogue: true,  // PC詳細C 台詞先行（台詞＋左右カード）
    open: true,      // 開封改B
    profile: true,   // PROFILE改B
    jMode: "off",   // まる設定 2026-12-22: OFF   // 詳細入口の頻度: every | list | once | off
    // 詳細入口スタイル: j | j-soft | h | n | d | fade | off |
    //   新案 new-diamonds | new-corners-2a..2e | new-chars | new-chip |
    //   new-dots | new-stagger | new-zoom | new-leftbar | new-stamp |
    //   new-thread
    // まる 2026-12-21 06:05: 詳細入口アニメーションは無くてもいい
    // 気がしてきた、とのことで初期設定はOFF。全スタイルはパネルに
    // 残して比べられる。頻度設定はスタイルを選んだとき用に残す。
    entranceStyle: "off",
    // 形スタイル: current | chamfer-weak | chamfer-strong | para |
    //   mix-a | mix-b | mix-c | mix-d
    // まる 2026-12-21 06:06「丸角四角が多いから直したい」、
    // 06:15「全体的にカクカクより、一部丸みを残してカード自体を
    // カクカクに」。初期は混在A（カードだけカクカク、小物は丸いまま）。
    shape: "current", // まる設定 2026-12-22: 現行（丸角）
    // サイズ・余白 (2026-12-21 06:24 まる「全体的に大きい、カードの
    // 隙間が少なく窮屈、大きいフォントは本当に大きい、本文も少し
    // 大きい」). Current site is already ~90% scale (2026-12-16 B+E),
    // so scale 100 = current; presets shrink further from current.
    sizePreset: "custom", // まる設定 2026-12-22 // current | sukkiri | more | gap-only | custom
    sizeScale: "90",      // 100 | 95 | 90 | 85 (relative to current)
    gapAdd: "0",           // 0 | 4 | 8 | 12 (px added to card gaps)
    bodyFont: "14",        // detail body text px (まる希望 2026-12-22: 13.5→14)
    headingScale: "90",   // 100 | 90 | 80
    // Free tweaks (2026-12-21 06:39): fonts / filter tabs / hover shape.
    // Defaults = current site (WDXL heading, Zen Maru body, Shippori
    // dialogue; sticker dot font never changes).
    fontHeading: "zuden", fontBody: "biz-udp", fontDialogue: "shippori", // まる設定 2026-12-22: 図電ピッピ/BIZ UDPGothic/Shippori
    filterStyle: "underline", // まる設定 2026-12-22 01:07訂正: 下線だけ // current|para|diamond|underline|frameless|compact
    filterFont: "heading", // まる希望 2026-12-22 01:27: 検索・フィルターも図電ピッピ（見出し追随） // heading|body
    cardTitleFont: "split", // まる決定 2026-12-22 02:06: 分け案採用（長い題名BIZ太字／名前・小見出しWDXL）。OGPは現行WDXL焼き込みで独立 // body|wdxl|split|dialogue|heading|heading-roomy
    hoverStyle: "off",      // off|chamfer-grow|para-tilt|diamond-corner|lift-morph
    // Card / tag / button patterns (2026-12-21 07:41 まる「カードの
    // パターン色々欲しい。タグの間隔を縮める、背景なしで文字に色付け
    // して斜線で区切る。画像のボタン（一覧へ／共有／詳細だけ）も
    // 変更できると嬉しい」). Independent of shape style, combinable.
    cardStyle: "current", // current|square-tint|square-frame|square-hard|tint-round
    tagStyle: "para-small", // まる設定: 小さい平行四辺形  // current|slash|color-only|para-small|tint-square|underline
    tagGap: "tight",    // まる設定: 詰める    // current|tight|tighter|wide
    btnStyle: "para",    // まる設定: 平行四辺形  // current|para|chamfer|square|tint|white|black|text
    // Dialogue blend over standing art (2026-12-21 07:50 まる
    // 「台詞、立ち絵の上に乗算とかオーバーレイとかで載るように
    // なったりしないかな」). current = shadow text under the art.
    dialogueBlend: "current", // current|auto-multiply-screen|auto-overlay|multiply|overlay|screen|soft-light|difference
    // Dialogue placement/size (2026-12-21 09:36 まる「台詞フォントが
    // 全部大きいから、立ち絵の前に出すと結構被っちゃう。どうしたら
    // 自動的にいい感じに配置できるかな」). current = existing slots.
    dialoguePlace: "current", // current|small|sides|auto|faint(new fill)|faint-old|limit|bubble-*
    // Readable dialogue frame (2026-12-21 11:34 まる: background
    // quotes are hard to read, so put readable quote bars somewhere
    // in the PC detail body; reference shape recreated in generic
    // CSS only, no sample asset copied).
    quoteFrame: "off",       // off|hero-under|left-card|body-top|bottom-fixed
    quoteFrameStyle: "black", // black|grey|white|pc-tint|theme-tint|left-bar|pc-color(legacy)
    // Blend-in variants (2026-12-21 11:55 まる: cool but assertive/
    // large; smaller, speech emoji instead of icon, softer colours).
    quoteFrameSize: "current", // current|small|tiny
    quoteFrameMark: "icon",    // icon|emoji|diamond|dot|none
    // Game-effect-style micro animations (2026-12-21 20:00 まる
    // shared a 3x3 game-effects video and asked for calm variants
    // in the preview panel; generic CSS/WAAPI only, nothing copied).
    // All default OFF so the preview is unchanged until she picks.
    fxReaction: "num", // まる設定: 数字ポップ // off|num(+1 pop)|heart(pixel heart+1)|sparkle
    fxTab: "off",      // off|sparkle|confetti
    fxLoading: "off",  // off|dots(5x5 wave)|ring(pixel ring)
    fxHover: "off",    // off|hop|sparkle
    // Voice card (2026-12-21 23:31 まる: speech/speaker icons like a
    // social-game voice sample; hover/click shows the line; a new
    // "Voice" card above 最近のシナリオ with the icons lined up).
    // Default ON in the preview so she can see it immediately;
    // OFF restores the previous preview.
    voiceStyle: "speaker", // off|speaker|speech|pill|icon|minimal
    voiceMode: "hover", // まる設定: ホバー中心（タップでも固定）     // both(hover preview+click pin)|click|hover
    voicePlace: "above-history", // above-history|left-top|hero-under|right-bottom
    voiceLine: "hover-bubble", // hover-bubble|card|black|bubble
    // PC detail side cards (2026-12-22 02:13 まる「今は左右から
    // フェードインだよね？上からカードをべんべんと置くような形は？」).
    // benben = drop-and-place one by one, alternating left/right.
    pcCardAnim: "benben", // benben|soft|pop|slide|stamp|side|flip|rise|fan|jelly|reveal|diagonal|glow|off
    // Profile design (2026-12-22 02:51 まる shared a video: chamfered
    // white panel, yellow diamond avatar, compact left-aligned
    // parallelogram tabs with the active one yellow, PROFILE label
    // sliding to the top-right while a yellow frame draws around the
    // panel and then fades, leaving the label). 2026-12-22 02:58
    // maru: Zu-Den-Pippi places stay as they were (name/panel title
    // keep --display) and no yellow diamond behind the icon, so
    // video = real icon, no diamond; video-icon = diamond comparison.
    profileStyle: "video", // video|video-icon|current
    // Profile height (2026-12-22 03:04 まる「プロフィールを開いて
    // タブを切り替えると、内容量に応じてちょっとガクガクしちゃう。
    // タブを切り替えても位置がずれないように」): the centred dialog
    // resized with each tab's content, moving head/tabs up to ~160px.
    // fixed = dialog height fixed, only the tab panel scrolls;
    // top = top edge anchored, bottom grows/shrinks; current = before.
    profileHeight: "fixed", // fixed|top|current
    // DATA category labels (2026-12-22 03:10 まる: black labels in
    // PC detail DATA are hard to read; parallelogram like the rest?).
    // Short LaTeX colorbox chips in the DATA panel only get tagged
    // .anim-data-label; long highlights keep their original look.
    dataLabel: "para-black", // para-pc|para-red|para-white|para-black|tint-round|text|current
    // 2026-12-22 03:21 まる chose D (original colour, larger).
    // 2026-12-22 00:27 まる: hover-only speech bubble with a tail;
    // 00:28 Voice surroundings in the PC colour.
  };
  // Lazy Google Fonts: only families the site does not already load.
  function loadFont() {} // fonts load via index.html / anim.css @font-face
  function applyFree() {
    const d = document.documentElement.dataset;
    d.fontHeading = settings.fontHeading;
    d.fontBody = settings.fontBody;
    d.fontDialogue = settings.fontDialogue;
    d.filter = settings.filterStyle;
    d.filterFont = settings.filterFont;
    d.cardTitleFont = settings.cardTitleFont;
    d.hover = settings.hoverStyle;
    d.card = settings.cardStyle;
    d.tag = settings.tagStyle;
    d.tagGap = settings.tagGap;
    d.btn = settings.btnStyle;
    d.dialogueBlend = settings.dialogueBlend;
    d.dialoguePlace = settings.dialoguePlace;
    d.quoteFrame = settings.quoteFrame;
    d.quoteFrameStyle = settings.quoteFrameStyle;
    d.quoteFrameSize = settings.quoteFrameSize;
    d.quoteFrameMark = settings.quoteFrameMark;
    d.fxReaction = settings.fxReaction;
    d.fxTab = settings.fxTab;
    d.fxLoading = settings.fxLoading;
    d.fxHover = settings.fxHover;
    d.voiceStyle = settings.voiceStyle;
    d.voiceMode = settings.voiceMode;
    d.voicePlace = settings.voicePlace;
    d.voiceLine = settings.voiceLine;
    d.pcCardAnim = settings.pcCardAnim;
    d.profileStyle = settings.profileStyle;
    d.profileHeight = settings.profileHeight;
    d.dataLabel = settings.dataLabel;
    [settings.fontHeading, settings.fontBody, settings.fontDialogue].forEach(loadFont);
    if (settings.cardTitleFont === "wdxl" || settings.cardTitleFont === "split")
      loadFont("wdxl"); // 2026-12-22 01:47 個性案（OGP現行書体）
  }
  const SIZE_PRESETS = {
    current:    { sizeScale: "100", gapAdd: "0",  bodyFont: "14.5", headingScale: "100" },
    sukkiri:    { sizeScale: "90",  gapAdd: "8",  bodyFont: "13.5", headingScale: "90" },
    more:       { sizeScale: "85",  gapAdd: "12", bodyFont: "13",   headingScale: "80" },
    "gap-only": { sizeScale: "100", gapAdd: "12", bodyFont: "14.5", headingScale: "100" },
  };
  function applySize() {
    const d = document.documentElement.dataset;
    d.sizeScale = settings.sizeScale;
    d.gapAdd = settings.gapAdd;
    d.bodyFont = settings.bodyFont;
    d.headingScale = settings.headingScale;
  }
  // Apply before first paint of the app so the default shape is
  // already in place (panel selector can switch it live).
  document.documentElement.dataset.shape = settings.shape;
  applySize();
  applyFree();
  let jOnceUsed = false;
  const isDetailHash = (h) =>
    /^#(pc|records|memos|people|others-children)\/[0-9a-f-]{36}$/i.test(h || "");
  // Whether the current detail was reached from a list/tab (not from
  // another detail). Direct load into a detail does not count as list.
  let prevHash = location.hash;
  let enteredFromList = false;
  addEventListener("hashchange", () => {
    enteredFromList = isDetailHash(location.hash) && !isDetailHash(prevHash);
    prevHash = location.hash;
  });

  function borderDraw(host, label, kind, ms, force = false) {
    if (!settings[kind]) return;
    if (!host) return;
    if (force) host.querySelectorAll(":scope > .anim-frame, :scope > .anim-label")
      .forEach(el => el.remove());
    if (host.querySelector(":scope > .anim-frame")) return;
    // 2026-12-24 まる承認（大胆カラー段階⑥）: OPENラベルは
    // PROFILEと同じくずっと残す。周りの枠線は出さず、左から
    // スライドしてフェードイン（約0.98秒）。上下移動は入れない
    // （2026-12-25 まる報告: 上下にはねて見えたため）。
    // 鍵付き成功時も同じ経路で同じ表示になる。
    if (kind === "open") {
      if (host.dataset.animOpened) return;
      host.dataset.animOpened = "1";
      const cs = getComputedStyle(host);
      if (cs.position === "static") host.style.position = "relative";
      const lab = document.createElement("span");
      lab.className = "anim-label anim-label--open"; lab.textContent = label;
      lab.setAttribute("aria-hidden", "true");
      host.appendChild(lab);
      // まるのPCは reduced-motion 設定でも、選んだ開封の動きは
      // 見せる（2026-12-25 まる報告: 鍵付き成功時のOPEN
      // アニメーションが無くなっていた）。PROFILEラベルと同じく
      // reduced-motion でもスライドさせる。
      {
        const w = Math.max(host.clientWidth, 50);
        const slide = Math.min(300, Math.max(120, w * .34));
        lab.animate([
          { opacity: 0, transform: `translate(${-slide}px, 0)` },
          { opacity: 1, transform: `translate(${-slide * .45}px, 0)`, offset: .38 },
          { opacity: 1, transform: "translate(0, 0)" },
        ], { duration: 980, delay: 60, easing: EASE, fill: "backwards" });
      }
      return;
    }
    const cs = getComputedStyle(host);
    if (cs.position === "static") host.style.position = "relative";
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "anim-frame"); svg.setAttribute("aria-hidden", "true");
    const color = "var(--anim-profile)";
    const w = Math.max(host.clientWidth, 50), h = Math.max(host.clientHeight, 50);
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.innerHTML = `<rect x="2" y="2" width="${w - 4}" height="${h - 4}" style="stroke:${color}"/>`;
    host.appendChild(svg);
    const rect = svg.querySelector("rect");
    requestAnimationFrame(() => {
      try {
        const len = rect.getTotalLength();
        rect.style.strokeDasharray = len;
        rect.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
          { duration: ms, easing: EASE, fill: "forwards" });
      } catch (e) { /* geometry unsupported: label still shows */ }
    });
    const lab = document.createElement("span");
    lab.className = "anim-label anim-label--" + kind; lab.textContent = label;
    lab.setAttribute("aria-hidden", "true");
    host.appendChild(lab);
    lab.animate([
      { opacity: 0, transform: "translateY(8px)" },
      { opacity: 1, transform: "translateY(0)", offset: .35 },
      { opacity: 1, transform: "translateY(0)" }
    ], { duration: ms, easing: EASE, fill: "forwards" });
  }


  function profileOpen(host, force = false) {
    if (!host || !host.open) return;
    if (settings.profileStyle === "current") {
      borderDraw(host, "PROFILE", "profile", 1250, force);
      return;
    }
    if (!settings.profile) return;
    if (force) host.querySelectorAll(":scope > .anim-frame, :scope > .anim-label")
      .forEach(el => el.remove());
    if (host.querySelector(":scope > .anim-frame")) return;
    buildProfileHead();
    // Video timing: panel + backdrop fade in with a tiny rise, the
    // PROFILE label slides right along the top edge, a yellow frame
    // draws clockwise around the chamfered panel, holds, then fades
    // away leaving only the label.
    // TALKと同じドロップダウン式に、入口下へ降りてくる動き
    // （2026-12-28 まる希望）。黄色いPROFILEラベルと黄枠の
    // 描画アニメーションは下のまま維持する。
    host.animate([
      { opacity: 0, transform: "translateY(-18px)" },
      { opacity: 1, transform: "translateY(0)" },
    ], { duration: 280, easing: EASE, fill: "backwards" });
    const parts = host.querySelectorAll(
      ".anim-profile-head, .profile-tabs, .profile-tab-panel");
    parts.forEach((el, i) => el.animate([
      { opacity: 0, transform: "translateY(10px)" },
      { opacity: 1, transform: "translateY(0)" },
    ], { duration: 520, delay: 90 + i * 90, easing: EASE, fill: "backwards" }));
    const w = Math.max(host.clientWidth, 50), h = Math.max(host.clientHeight, 50);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "anim-frame anim-frame--profile-video");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.setAttribute("preserveAspectRatio", "none");
    const c = 26, i2 = 10;
    svg.innerHTML = `<polygon points="${i2},${i2} ${w-c},${i2} ${w-i2},${c} ${w-i2},${h-c} ${w-c},${h-i2} ${i2},${h-i2}"/>`;
    host.appendChild(svg);
    const poly = svg.querySelector("polygon");
    requestAnimationFrame(() => {
      try {
        const len = poly.getTotalLength();
        poly.style.strokeDasharray = len;
        poly.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
          { duration: 950, delay: 140, easing: EASE, fill: "backwards" });
      } catch (e) { /* geometry unsupported: label still shows */ }
    });
    svg.animate([
      { opacity: 0 }, { opacity: 1, offset: .16 },
      { opacity: 1, offset: .78 }, { opacity: 0 },
    ], { duration: 1750, easing: EASE, fill: "forwards" })
      .finished.then(() => svg.remove()).catch(() => svg.remove());
    const lab = document.createElement("span");
    lab.className = "anim-label anim-label--profile";
    lab.textContent = "PROFILE"; lab.setAttribute("aria-hidden", "true");
    host.appendChild(lab);
    const slide = Math.min(300, Math.max(120, w * .34));
    lab.animate([
      { opacity: 0, transform: `translate(${-slide}px, 6px)` },
      { opacity: 1, transform: `translate(${-slide * .45}px, 0)`, offset: .38 },
      { opacity: 1, transform: "translate(0, 0)" },
    ], { duration: 980, delay: 60, easing: EASE, fill: "backwards" });
  }

  let lastHeadingKey = "";
  function headingB(panel, force = false) {
    if (!settings.heading || !panel) return;
    // All section headings in the panel (TOP has several), plus the
    // detail title. .pc-name is excluded: it has PC名C instead.
    const heads = [...panel.querySelectorAll(
        panel.id === "tab-detail" ? "h2.detail-title" : ".section h2")]
      .filter(h => !h.classList.contains("pc-name"));
    if (!heads.length) return;
    const key = panel.id + "|" + location.hash;
    if (!force && key === lastHeadingKey) return;
    lastHeadingKey = key;
    heads.forEach((h, i) => h.animate([
      { clipPath: "inset(0 100% 0 0)", transform: "translateX(-10px)", opacity: .4 },
      { clipPath: "inset(0 0 0 0)", transform: "translateX(0)", opacity: 1 }
    ], { duration: 1000, delay: i * 90, easing: EASE, fill: "backwards" }));
  }
  function nameC(el) {
    if (!settings.name || !el) return;
    const base = getComputedStyle(el).letterSpacing;
    el.animate([{ letterSpacing: ".38em", opacity: .35 },
      { letterSpacing: base === "normal" ? "0em" : base, opacity: 1 }],
      { duration: 900, easing: EASE });
  }

  let lastPreviewName = "", lastDetailKey = "", lastPcHeadKey = "";
  function pcPreviewFade(force = false) {
    const name = document.querySelector(".pc-preview-name");
    if (!name || (!force && name.textContent === lastPreviewName)) return;
    lastPreviewName = name.textContent;
    // 2026-12-22 04:46 まる: PCプレビュー画面の名前が左右から
    // 中央に寄るアニメーション (PC名C) はなくていい。画像・メタの
    // フェードAはそのまま。PC詳細の名前アニメは残す。
    if (!settings.pcFade) return;
    const img = document.querySelector(".pc-preview-illust img");
    if (img) img.animate([{ opacity: .15, transform: "scale(1.025)" },
      { opacity: 1, transform: "scale(1)" }], { duration: 800, easing: EASE });
    document.querySelectorAll(".pc-preview-meta, .pc-preview-badges, .pc-preview-tags, .pc-preview-intro")
      .forEach((el, i) => el.animate([{ opacity: 0, transform: "translateY(10px)" },
        { opacity: 1, transform: "translateY(0)" }],
        { duration: 700, delay: 120 + i * 90, easing: EASE, fill: "backwards" }));
  }
  // PC detail head is rendered twice by app.js: first from pc.json
  // (no dialogue), then replaced once the detail JSON arrives.
  // Animating the first render loses the dialogue/cards, so wait
  // until #detail's data-detail-pending clears (body rendered).
  let pcHeadToken = 0;
  function pcHeadEnter(panel, force = false) {
    const hero = panel.querySelector(".pc-hero");
    if (!hero) return;
    const box = document.getElementById("detail");
    // Reserve the stage from the first (pre-body) render: hide cards,
    // quotes and art until body + centre image are ready, so dialogue-
    // first does not play over a blank stage and the art does not jump
    // when its size / wide-illust class settles (audit 2026-12-21).
    if (!force && box && box.dataset.detailPending) {
      hero.classList.add("anim-pc-prep"); return;
    }
    const nameEl = panel.querySelector(".pc-name");
    const key = location.hash + "|" + (nameEl ? nameEl.textContent : "");
    if (!force && key === lastPcHeadKey) return;
    lastPcHeadKey = key;
    if (!force && settings.dialogue) {
      hero.classList.add("anim-pc-prep");
      const token = ++pcHeadToken;
      const img = hero.querySelector(
        '.pc-illust-stack .illust-card[data-offset="0"] img, .pc-illust-stack img');
      const ready = img && !img.complete
        ? Promise.race([
            new Promise(r => { img.addEventListener("load", r, { once: true });
                               img.addEventListener("error", r, { once: true }); }),
            new Promise(r => setTimeout(r, 1400))])
        : Promise.resolve();
      ready.then(() => requestAnimationFrame(() => requestAnimationFrame(() => {
        if (token !== pcHeadToken || !hero.isConnected) return;
        hero.classList.remove("anim-pc-prep");
        pcHeadAnimate(panel);
      })));
      return;
    }
    hero.classList.remove("anim-pc-prep");
    pcHeadAnimate(panel);
  }
  function pcHeadAnimate(panel) {
    const nameEl = panel.querySelector(".pc-name");
    nameC(nameEl);
    if (!settings.dialogue) return;
    // C dialogue-first: whole quotes first, then left/right cards.
    // Fade each quote to its own CSS opacity (slot quotes are .3 /
    // active .78 etc.) so nothing flashes brighter than its rest state.
    panel.querySelectorAll(".pc-quote").forEach((q, i) => {
      if (q.hidden) return;
      const rest = getComputedStyle(q).opacity;
      q.animate([{ opacity: 0, filter: "blur(6px)" }, { opacity: rest, filter: "blur(0)" }],
        { duration: 900, delay: i * 110, easing: EASE, fill: "backwards" });
    });
    animatePcCards(panel, 520);
  }
  // Side-card entrance variants. Cards are placed one by one,
  // alternating left/right columns top-to-bottom (左1→右1→左2→右2…)
  // so it reads as setting cards down around the standing art.
  // The Voice card (.pc-float-card in the left column) joins in.
  // Transform/opacity only: layout never moves, art never jumps.
  function animatePcCards(panel, baseDelay = 520) {
    const mode = settings.pcCardAnim;
    if (mode === "off" || !panel) return;
    const left = [...panel.querySelectorAll(".pc-hero-col--left .pc-float-card")];
    const right = [...panel.querySelectorAll(".pc-hero-col--right .pc-float-card")];
    const seq = [];
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      if (left[i]) seq.push({ el: left[i], side: -1, row: i });
      if (right[i]) seq.push({ el: right[i], side: 1, row: i });
    }
    const narrow = innerWidth <= 900;
    const drop = narrow ? 0.55 : 1; // shorter fall on stacked mobile layout
    seq.forEach(({ el, side, row }, i) => {
      const tilt = side * (i % 2 ? 1 : -1); // alternate lean as placed
      let frames, timing;
      if (mode === "side") { // 今まで: left/right fade, pairs together
        frames = [{ opacity: 0, transform: `translateX(${side * 26}px)` },
                  { opacity: 1, transform: "translateX(0)" }];
        timing = { duration: 800, delay: baseDelay + row * 110, easing: EASE };
      } else if (mode === "soft") { // ふわっと置く: gentle, no tilt
        frames = [
          { opacity: 0, transform: `translateY(${-24 * drop}px) scale(1.012)` },
          { opacity: 1, transform: "translateY(2px) scale(.998)", offset: .72 },
          { opacity: 1, transform: "translateY(0) scale(1)" }];
        timing = { duration: 640, delay: baseDelay + i * 105,
                   easing: "cubic-bezier(.22,.9,.32,1)" };
      } else if (mode === "pop") { // ぽんっと弾む: toy-like bounce + squash
        frames = [
          { opacity: 0, transform: `translateY(${-64 * drop}px) rotate(${tilt * 3}deg) scale(1.05)` },
          { opacity: 1, transform: `translateY(${5 * drop}px) rotate(${tilt * -1}deg) scale(1.015,.965)`, offset: .52 },
          { opacity: 1, transform: `translateY(${-4 * drop}px) rotate(${tilt * .6}deg) scale(.995,1.012)`, offset: .74 },
          { opacity: 1, transform: "translateY(0) rotate(0deg) scale(1)" }];
        timing = { duration: 560, delay: baseDelay + i * 150,
                   easing: "cubic-bezier(.28,1.25,.4,1)" };
      } else if (mode === "slide") { // 上からすっと: plain slide-down fade
        frames = [{ opacity: 0, transform: `translateY(${-34 * drop}px)` },
                  { opacity: 1, transform: "translateY(0)" }];
        timing = { duration: 620, delay: baseDelay + i * 95, easing: EASE };
      } else if (mode === "stamp") { // スタンプ置き: press down from larger
        frames = [
          { opacity: 0, transform: `translateY(${-18 * drop}px) rotate(${tilt * 2.4}deg) scale(1.13)` },
          { opacity: 1, transform: `translateY(${2 * drop}px) rotate(${tilt * -.5}deg) scale(.985)`, offset: .68 },
          { opacity: 1, transform: "translateY(0) rotate(0deg) scale(1)" }];
        timing = { duration: 380, delay: baseDelay + i * 130,
                   easing: "cubic-bezier(.3,1.15,.4,1)" };
      } else if (mode === "flip") { // G カードめくり: turn over from the art side
        frames = [
          { opacity: 0, transform: `perspective(900px) rotateY(${side * -68}deg) translateX(${side * -14}px)`, transformOrigin: side < 0 ? "100% 50%" : "0% 50%" },
          { opacity: 1, transform: "perspective(900px) rotateY(6deg)", transformOrigin: side < 0 ? "100% 50%" : "0% 50%", offset: .72 },
          { opacity: 1, transform: "perspective(900px) rotateY(0deg)" }];
        timing = { duration: 620, delay: baseDelay + i * 120, easing: "cubic-bezier(.22,.9,.3,1)" };
      } else if (mode === "rise") { // H 下から積む: stack up from below
        frames = [
          { opacity: 0, transform: `translateY(${38 * drop}px) rotate(${tilt * 1.2}deg)` },
          { opacity: 1, transform: `translateY(${-3 * drop}px) rotate(${tilt * -.4}deg)`, offset: .7 },
          { opacity: 1, transform: "translateY(0) rotate(0deg)" }];
        timing = { duration: 580, delay: baseDelay + i * 115, easing: "cubic-bezier(.22,.95,.32,1)" };
      } else if (mode === "fan") { // I 扇ひらき: swing open from bottom corner
        frames = [
          { opacity: 0, transform: `rotate(${side * 9}deg) translateY(${16 * drop}px)`, transformOrigin: side < 0 ? "100% 100%" : "0% 100%" },
          { opacity: 1, transform: `rotate(${side * -1.2}deg)`, transformOrigin: side < 0 ? "100% 100%" : "0% 100%", offset: .72 },
          { opacity: 1, transform: "rotate(0deg)" }];
        timing = { duration: 660, delay: baseDelay + i * 125, easing: "cubic-bezier(.2,.9,.3,1)" };
      } else if (mode === "jelly") { // J ぷるん: in-place jelly scale, no travel
        frames = [
          { opacity: 0, transform: "scale(.82,.9)" },
          { opacity: 1, transform: "scale(1.035,.965)", offset: .48 },
          { opacity: 1, transform: "scale(.992,1.018)", offset: .72 },
          { opacity: 1, transform: "scale(1,1)" }];
        timing = { duration: 560, delay: baseDelay + i * 130, easing: "cubic-bezier(.28,1.2,.4,1)" };
      } else if (mode === "reveal") { // K 横にひらく: clip reveal from art side (paint)
        frames = [
          { opacity: 1, clipPath: side < 0 ? "inset(0 0 0 100%)" : "inset(0 100% 0 0)", transform: `translateX(${side * -8}px)` },
          { opacity: 1, clipPath: "inset(0 0 0 0)", transform: "translateX(0)" }];
        timing = { duration: 640, delay: baseDelay + i * 120, easing: "cubic-bezier(.3,.85,.3,1)" };
      } else if (mode === "diagonal") { // L 斜めシュッ: diagonal slide with slight skew
        frames = [
          { opacity: 0, transform: `translate(${side * 44}px,${-30 * drop}px) skewX(${side * -5}deg)` },
          { opacity: 1, transform: `translate(${side * -4}px,${2 * drop}px) skewX(${side * 1.2}deg)`, offset: .7 },
          { opacity: 1, transform: "translate(0,0) skewX(0deg)" }];
        timing = { duration: 520, delay: baseDelay + i * 110, easing: "cubic-bezier(.2,.95,.3,1)" };
      } else if (mode === "glow") { // M 順に点灯: calm fade + brightness settle (paint)
        frames = [
          { opacity: 0, filter: "brightness(1.35)", transform: "scale(.995)" },
          { opacity: 1, filter: "brightness(1.08)", transform: "scale(1)", offset: .55 },
          { opacity: 1, filter: "brightness(1)", transform: "scale(1)" }];
        timing = { duration: 720, delay: baseDelay + i * 150, easing: EASE };
      } else { // benben ★推し: drop, land with a small settle, next card
        frames = [
          { opacity: 0, transform: `translateY(${-52 * drop}px) rotate(${tilt * 2.2}deg) scale(1.03)` },
          { opacity: 1, transform: `translateY(${4 * drop}px) rotate(${tilt * -.7}deg) scale(1.006,.992)`, offset: .56 },
          { opacity: 1, transform: `translateY(${-2 * drop}px) rotate(${tilt * .35}deg) scale(1)`, offset: .78 },
          { opacity: 1, transform: "translateY(0) rotate(0deg) scale(1)" }];
        timing = { duration: 460, delay: baseDelay + i * 140,
                   easing: "cubic-bezier(.24,1.12,.36,1)" };
      }
      el.animate(frames, { ...timing, fill: "backwards" });
    });
  }

  /* ---- dialogue placement (preview only) ----
     Auto-avoid: measure hero / left+right cards / standing-art
     content box (img rect corrected for object-fit:contain using
     natural aspect) and each whole quote's length, then greedily
     place quotes (active first) into candidate empty zones scored
     by area minus overlap with cards (heavy), estimated face box
     (art top-centre, heavy), art body (light: blend in front is
     OK there) and already-placed quotes. Font size is capped by
     quote length and zone fit. Limits: image transparency and the
     real face position are unknown (no face detection), so a wide
     pose / hair / props can still be crossed; zones are bounding
     boxes only. Quotes are never split. */
  let dialogueLayoutKey = "", limitTimer = null, limitStart = 0;
  function clearQuoteLayout(quotes) {
    quotes.forEach(q => {
      for (const prop of ["left","right","top","bottom","width","max-width",
          "height","max-height","font-size","writing-mode","transform","opacity",
          "visibility","text-align","justify-content","align-items","padding",
          "position","box-sizing"]) q.style.removeProperty(prop);
      delete q.dataset.animPlaced;
      if (q.dataset.animOrigHtml) {
        q.innerHTML = q.dataset.animOrigHtml;
        delete q.dataset.animOrigHtml;
      }
      q.querySelectorAll(".pc-quote-col").forEach(c => {
        c.style.removeProperty("max-height"); c.style.removeProperty("height");
        c.style.removeProperty("display");
      });
    });
  }
  function layoutDialogue(force = false) {
    const hero = document.querySelector("#tab-detail.active .pc-hero");
    const box = hero && hero.querySelector(".pc-quotes");
    if (!hero || !box) return;
    const quotes = [...box.querySelectorAll(".pc-quote")].filter(q => !q.hidden);
    if (!quotes.length) return;
    const mode = settings.dialoguePlace;
    // Bubbles must sit above the side cards, but .pc-quotes lives in
    // .pc-stage (z-index:1 stacking context) so no z-index inside it
    // can pass the card columns (z-index:6). Move the quotes layer
    // to hero level for bubble modes, back to the stage otherwise.
    const stage = hero.querySelector(".pc-stage");
    if (mode.startsWith("bubble-") && box.parentElement !== hero)
      hero.appendChild(box);
    else if (!mode.startsWith("bubble-") && stage &&
             box.parentElement !== stage)
      stage.appendChild(box);
    const img = hero.querySelector(
      '.pc-illust-stack .illust-card[data-offset="0"] img, .pc-illust-stack img');
    const key = [mode, location.hash, hero.clientWidth, hero.clientHeight,
      img ? img.currentSrc || img.src : "", quotes.length,
      settings.sizeScale].join("|");
    if (!force && key === dialogueLayoutKey) return;
    dialogueLayoutKey = key;
    clearInterval(limitTimer); limitTimer = null;
    clearQuoteLayout(quotes);
    if (mode === "current" || mode === "small" || mode === "sides" ||
        mode === "faint-old" || mode.startsWith("bubble-")) return; // CSS-only
    if (mode === "faint") { layoutFaintFill(hero, box, quotes); return; }
    const scale = (parseFloat(settings.sizeScale) || 100) / 100;
    if (mode === "limit") {
      const applyLimit = () => {
        if (hero.matches(":hover")) return;
        quotes.forEach((q, i) => {
          const on = quotes.length <= 3 ||
            ((i - limitStart + quotes.length) % quotes.length) < 3;
          q.style.opacity = on ? "" : "0";
          q.style.visibility = on ? "" : "hidden";
        });
        limitStart = (limitStart + 1) % Math.max(1, quotes.length);
      };
      applyLimit();
      if (quotes.length > 3) limitTimer = setInterval(applyLimit, 6000);
      return;
    }
    if (mode !== "auto") return;
    // Geometry in CSS px relative to hero (rects are visual px under
    // the preview zoom, so divide by scale).
    const hr = hero.getBoundingClientRect();
    const rel = (r) => ({ x: (r.left - hr.left) / scale,
      y: (r.top - hr.top) / scale, w: r.width / scale, h: r.height / scale });
    const H = rel(hr), W = H.w, HH = H.h;
    const cards = [...hero.querySelectorAll(".pc-float-card")]
      .map(c => rel(c.getBoundingClientRect()));
    const leftCards = cards.filter(c => c.x + c.w / 2 < W / 2);
    const rightCards = cards.filter(c => c.x + c.w / 2 >= W / 2);
    const leftEdge = leftCards.length
      ? Math.max(...leftCards.map(c => c.x + c.w)) + 8 : W * .18;
    const rightEdge = rightCards.length
      ? Math.min(...rightCards.map(c => c.x)) - 8 : W * .82;
    let art = { x: W * .36, y: 50, w: W * .28, h: HH - 90 };
    if (img && img.naturalWidth) {
      const ir = rel(img.getBoundingClientRect());
      const boxRatio = ir.w / Math.max(1, ir.h);
      const natRatio = img.naturalWidth / img.naturalHeight;
      if (natRatio > boxRatio) { // letterboxed top/bottom
        const h = ir.w / natRatio;
        art = { x: ir.x, y: ir.y + (ir.h - h) / 2, w: ir.w, h };
      } else { // pillarboxed left/right (transparent margins)
        const w = ir.h * natRatio;
        art = { x: ir.x + (ir.w - w) / 2, y: ir.y, w, h: ir.h };
      }
    }
    const face = { x: art.x + art.w * .3, y: art.y + art.h * .01,
      w: art.w * .4, h: art.h * .23 };
    const sticker = hero.querySelector(".pc-sticker");
    const obstacles = [...cards, ...(sticker && sticker.offsetParent
      ? [rel(sticker.getBoundingClientRect())] : [])];
    const cx = art.x + art.w / 2;
    const zones = [
      { x: leftEdge, y: 64, w: art.x - 12 - leftEdge, h: HH - 110, align: "left" },
      { x: art.x + art.w + 12, y: 64, w: rightEdge - art.x - art.w - 12, h: HH - 110, align: "right" },
      { x: leftEdge, y: 44, w: cx - 46 - leftEdge, h: HH * .4, align: "left" },
      { x: cx + 46, y: 44, w: rightEdge - cx - 46, h: HH * .4, align: "right" },
      { x: leftEdge, y: HH * .56, w: cx - 36 - leftEdge, h: HH * .4, align: "left" },
      { x: cx + 36, y: HH * .56, w: rightEdge - cx - 36, h: HH * .4, align: "right" },
      { x: leftEdge + 16, y: 40, w: rightEdge - leftEdge - 32, h: 128, align: "center" },
      { x: leftEdge + 16, y: HH - 150, w: rightEdge - leftEdge - 32, h: 132, align: "center" },
    ].filter(z => z.w >= 52 && z.h >= 70);
    const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
      Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const qr = rel(box.getBoundingClientRect());
    const placed = [];
    const ordered = [...quotes].sort((a, b) =>
      (b.classList.contains("is-active") ? 1 : 0) -
      (a.classList.contains("is-active") ? 1 : 0));
    for (const q of ordered) {
      const text = (q.getAttribute("aria-label") || q.textContent || "").trim();
      const len = Math.max(4, [...text].length);
      const wasVertical = q.classList.contains("pc-quote--vertical") ||
        !!q.querySelector(".pc-quote-col");
      const cap = q.classList.contains("is-active") ? 36 : 28;
      let best = null;
      for (const z of zones) {
        for (const vertical of [true, false]) {
          for (let size = cap; size >= 16; size -= 2) {
            let w, h;
            if (vertical) {
              const perCol = Math.max(4, Math.floor(z.h / (size * 1.5)));
              const cols = Math.ceil(len / perCol);
              w = cols * size * 1.55; h = Math.min(z.h, perCol * size * 1.5);
            } else {
              const perLine = Math.max(4, Math.floor(z.w / size));
              const lines = Math.ceil(len / perLine);
              w = Math.min(z.w, perLine * size); h = lines * size * 1.45;
            }
            if (w > z.w + 2 || h > z.h + 2) continue;
            const x = z.align === "right" ? z.x + z.w - w
              : z.align === "center" ? z.x + (z.w - w) / 2 : z.x;
            const rect = { x, y: z.y, w, h };
            const score = size * 900 + (vertical === wasVertical ? 4000 : 0)
              - overlap(rect, face) * 6
              - obstacles.reduce((s, o) => s + overlap(rect, o), 0) * 5
              - placed.reduce((s, o) => s + overlap(rect, o), 0) * 3
              - overlap(rect, art) * .45;
            if (!best || score > best.score)
              best = { score, rect, size, vertical, zone: z };
            break; // largest size that fits this zone/orientation
          }
        }
      }
      if (!best) { // no zone fits: keep whole quote, small, bottom strip
        q.style.fontSize = "16px"; q.style.opacity = ".35";
        continue;
      }
      const { rect, size, vertical } = best;
      q.style.left = (rect.x - qr.x) + "px";
      q.style.top = (rect.y - qr.y) + "px";
      q.style.right = "auto"; q.style.bottom = "auto";
      q.style.width = rect.w + "px";
      q.style.maxWidth = rect.w + "px";
      q.style.maxHeight = rect.h + "px";
      q.style.fontSize = size + "px";
      q.style.writingMode = vertical ? "vertical-rl" : "horizontal-tb";
      q.style.transform = "none";
      q.style.textAlign = vertical ? "left" : "center";
      q.dataset.animPlaced = `${Math.round(rect.x)},${Math.round(rect.y)},` +
        `${Math.round(rect.w)}x${Math.round(rect.h)}@${size}` +
        (vertical ? "v" : "h");
      placed.push(rect);
    }
  }

  /* 薄く背景寄り・新 (2026-12-21 10:52 まる: 背景を文字で埋める、
     少なければ文字を大きく、重なりは少しだけ、サイズに差をつける).
     Behind art/cards (CSS z-index:1, faint opacity, theme blend kept).
     Whole quotes, original vertical/horizontal mix preserved.
     Sizing: solve a base size so the summed quote bounding-box area
     (len * size^2 * 1.38) reaches ~105% of the hero area, with per-
     quote weights (active largest, short quotes boosted, deterministic
     variation) so few quotes grow large and many shrink with variety.
     Placement: greedy, active first, over candidate anchors scored by
     newly covered background cells (56px grid) minus overlap with
     already-placed quotes (slight overlap allowed, heavy overlap
     penalised extra) and a small pull toward an assigned region so
     quotes spread over the whole stage instead of clustering. */
  function layoutFaintFill(hero, box, quotes) {
    const scale = (parseFloat(settings.sizeScale) || 100) / 100;
    const hr = hero.getBoundingClientRect();
    const W = hr.width / scale, HH = hr.height / scale;
    const qr0 = box.getBoundingClientRect();
    const qx = (qr0.left - hr.left) / scale, qy = (qr0.top - hr.top) / scale;
    const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
      Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const items = quotes.map((q, i) => {
      const text = (q.getAttribute("aria-label") || q.textContent || "").trim();
      return { q, i, len: Math.max(4, [...text].length),
        active: q.classList.contains("is-active"),
        slot: q.classList.contains("pc-quote--slot"),
        vertical: q.classList.contains("pc-quote--vertical") ||
          !!q.querySelector(".pc-quote-col") };
    });
    // Frame clamp (2026-12-21 11:13 まる: 台詞は全部枠内に収めて
    // ほしい。見切れても最初と最後の文は枠内). Frame = hero inset
    // by a small margin. Every quote (first/last included) is shifted
    // back inside; if the rendered content itself is larger than the
    // frame, the font (and box) shrinks until it fits. Content is
    // measured from the element + descendants + text ranges, since
    // columns/glyphs can spill past the element box.
    const margin = 10;
    const frame = { x: margin, y: margin,
      w: Math.max(80, W - margin * 2), h: Math.max(80, HH - margin * 2) };
    const contentRect = (q) => {
      const hr2 = hero.getBoundingClientRect();
      let c = null;
      const grow = (r) => {
        if (!r || (!r.width && !r.height)) return;
        const a = { x: (r.left - hr2.left) / scale,
          y: (r.top - hr2.top) / scale, w: r.width / scale, h: r.height / scale };
        if (!c) { c = { ...a }; return; }
        const x = Math.min(c.x, a.x), y = Math.min(c.y, a.y);
        c = { x, y, w: Math.max(c.x + c.w, a.x + a.w) - x,
          h: Math.max(c.y + c.h, a.y + a.h) - y };
      };
      grow(q.getBoundingClientRect());
      q.querySelectorAll("*").forEach(el => grow(el.getBoundingClientRect()));
      try {
        const range = document.createRange();
        range.selectNodeContents(q);
        [...range.getClientRects()].forEach(grow);
      } catch (e) { /* element/descendant union is enough */ }
      return c || { x: frame.x, y: frame.y, w: 0, h: 0 };
    };
    const clampQuote = (q) => {
      for (let guard = 0; guard < 16; guard++) {
        const c = contentRect(q);
        const overX = Math.max(frame.x - c.x, c.x + c.w - (frame.x + frame.w), 0);
        const overY = Math.max(frame.y - c.y, c.y + c.h - (frame.y + frame.h), 0);
        if (overX <= .5 && overY <= .5) return c;
        if (c.w > frame.w + .5 || c.h > frame.h + .5) {
          const ratio = Math.min(frame.w / Math.max(1, c.w),
            frame.h / Math.max(1, c.h)) * .985;
          const size = parseFloat(q.style.fontSize) ||
            parseFloat(getComputedStyle(q).fontSize) || 20;
          q.style.fontSize = Math.max(12, size * ratio) + "px";
          for (const prop of ["width", "maxWidth", "height", "maxHeight"]) {
            const v = parseFloat(q.style[prop]);
            if (v) q.style[prop] = (v * ratio) + "px";
          }
          continue;
        }
        const dx = c.x < frame.x ? frame.x - c.x
          : c.x + c.w > frame.x + frame.w ? frame.x + frame.w - (c.x + c.w) : 0;
        const dy = c.y < frame.y ? frame.y - c.y
          : c.y + c.h > frame.y + frame.h ? frame.y + frame.h - (c.y + c.h) : 0;
        const left = parseFloat(q.style.left);
        const top = parseFloat(q.style.top);
        q.style.left = ((Number.isFinite(left) ? left : c.x - qx) + dx) + "px";
        q.style.top = ((Number.isFinite(top) ? top : c.y - qy) + dy) + "px";
        q.style.right = "auto"; q.style.bottom = "auto";
      }
      return contentRect(q);
    };
    // Single quote: one big block of columns filling the stage.
    if (items.length === 1 && !items[0].slot) {
      const it = items[0];
      // Area-based size (few chars = huge, long quote wraps into
      // more columns) so one quote still fills the background.
      const size = Math.max(26, Math.min(128,
        Math.sqrt(frame.w * frame.h * .92 / (it.len * 1.38))));
      // Re-chunk the single quote's lines into enough columns to
      // spread across the stage at this size (typesetting wrap only;
      // the quote stays one whole block, original DOM restored by
      // clearQuoteLayout when leaving this mode).
      const lines = [...it.q.querySelectorAll(".pc-quote-col")]
        .map(c => c.textContent);
      if (lines.length) {
        if (!it.q.dataset.animOrigHtml)
          it.q.dataset.animOrigHtml = it.q.innerHTML;
        const maxCols = Math.max(2, Math.floor(frame.w / (size * .95)));
        const per = Math.max(2,
          Math.min(Math.floor(frame.h / (size * 1.14)),
            Math.round(frame.h / (size * 1.14) * .72) || 2),
          Math.ceil(it.len / maxCols));
        const chunks = [];
        for (const line of lines) {
          const chars = [...line];
          for (let i = 0; i < chars.length; i += per)
            chunks.push(chars.slice(i, i + per).join(""));
        }
        it.q.innerHTML = chunks.map(c =>
          `<span class="pc-quote-col" aria-hidden="true">${c}</span>`).join("");
      }
      it.q.style.position = "absolute";
      it.q.style.left = (frame.x - qx) + "px";
      it.q.style.top = (frame.y - qy) + "px";
      it.q.style.right = "auto"; it.q.style.bottom = "auto";
      it.q.style.fontSize = size + "px";
      it.q.style.width = frame.w + "px"; it.q.style.height = frame.h + "px";
      it.q.style.maxWidth = frame.w + "px";
      it.q.style.maxHeight = frame.h + "px";
      it.q.style.boxSizing = "border-box";
      it.q.style.justifyContent = "space-between";
      it.q.style.padding = "0 3%";
      it.q.style.alignItems = "center";
      const finalRect = clampQuote(it.q);
      it.q.dataset.animPlaced = `fill-single@${Math.round(
        parseFloat(it.q.style.fontSize) || size)}:` +
        `${Math.round(finalRect.x)},${Math.round(finalRect.y)},` +
        `${Math.round(finalRect.w)}x${Math.round(finalRect.h)}`;
      return;
    }
    const vary = [1, .82, 1.1, .72, 1.2, .9, .66, 1.02];
    for (const it of items) {
      const shortBoost = Math.max(.8, Math.min(1.3, Math.sqrt(20 / it.len)));
      it.weight = (it.active ? 1.32 : vary[it.i % vary.length]) * shortBoost;
    }
    const target = frame.w * frame.h * 1.02;
    const denom = 1.38 * items.reduce((s, it) => s + it.len * it.weight ** 2, 0);
    const base = Math.sqrt(target / Math.max(1, denom));
    for (const it of items) {
      it.size = Math.max(19, Math.min(78, base * it.weight));
      const area = it.len * it.size ** 2 * 1.38;
      const r = it.vertical
        ? Math.max(.3, Math.min(.78, .34 + (it.len % 5) * .1))
        : it.len > 48 ? 1.25
        : Math.max(1.5, Math.min(3.1, 1.55 + (it.len % 4) * .45));
      it.w = Math.min(frame.w * .74, Math.sqrt(area * r));
      it.h = Math.min(frame.h * .94, area / it.w);
      it.w = Math.min(frame.w * .74, area / it.h);
      // Shrink the font (bbox kept) until the whole quote can wrap in.
      for (let guard = 0; guard < 24; guard++) {
        const cap = it.vertical
          ? Math.floor(it.w / (it.size * 1.5)) * Math.floor(it.h / (it.size * 1.16))
          : Math.floor(it.w / it.size) * Math.floor(it.h / (it.size * 1.4));
        if (cap >= it.len * 1.04 || it.size <= 17) break;
        it.size *= .94;
      }
    }
    const cell = 56, cols = Math.ceil(W / cell), rows = Math.ceil(HH / cell);
    const covered = new Uint8Array(cols * rows);
    const regions = [[.2,.16],[.8,.16],[.2,.84],[.8,.84],
      [.12,.5],[.88,.5],[.5,.1],[.5,.9]];
    const placed = [];
    const ordered = [...items].sort((a, b) =>
      (b.active - a.active) || (b.w * b.h - a.w * a.h));
    for (const it of ordered) {
      const [rx, ry] = regions[it.i % regions.length];
      const stepX = Math.max(28, W / 30), stepY = Math.max(28, HH / 22);
      let best = null;
      const xs = [], ys = [];
      const maxX = frame.x + frame.w - it.w, maxY = frame.y + frame.h - it.h;
      for (let x = frame.x; x <= maxX + 1; x += stepX) xs.push(Math.min(x, maxX));
      for (let y = frame.y; y <= maxY + 1; y += stepY) ys.push(Math.min(y, maxY));
      if (!xs.length) xs.push(frame.x); if (!ys.length) ys.push(frame.y);
      for (const x of xs) for (const y of ys) {
        const rect = { x, y, w: it.w, h: it.h };
        let fresh = 0;
        const c0 = Math.max(0, Math.floor(x / cell)), c1 = Math.min(cols - 1, Math.floor((x + it.w) / cell));
        const r0 = Math.max(0, Math.floor(y / cell)), r1 = Math.min(rows - 1, Math.floor((y + it.h) / cell));
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++)
          if (!covered[r * cols + c]) fresh++;
        let ov = 0, heavy = 0;
        for (const p of placed) {
          const o = overlap(rect, p); ov += o;
          heavy += Math.max(0, o - .12 * Math.min(rect.w * rect.h, p.w * p.h));
        }
        const dist = Math.hypot(x + it.w / 2 - rx * W, y + it.h / 2 - ry * HH);
        const score = fresh * cell * cell - ov * 1.7 - heavy * 4 - dist * 10;
        if (!best || score > best.score) best = { score, rect };
      }
      const q = it.q;
      q.style.left = (best.rect.x - qx) + "px";
      q.style.top = (best.rect.y - qy) + "px";
      q.style.right = "auto"; q.style.bottom = "auto";
      q.style.width = best.rect.w + "px";
      q.style.maxWidth = best.rect.w + "px";
      q.style.maxHeight = best.rect.h + "px";
      q.style.fontSize = it.size + "px";
      q.style.writingMode = it.vertical ? "vertical-rl" : "horizontal-tb";
      q.style.transform = "none";
      q.style.textAlign = it.vertical ? "left" : "center";
      // Larger quotes sit fainter so the fill stays background.
      q.style.opacity = it.active ? ".42"
        : String(Math.max(.15, Math.min(.27, 15 / it.size)));
      // Rendered glyphs/columns can spill past the candidate box:
      // shift/shrink until the whole quote is inside the frame.
      const rect = clampQuote(q);
      const c0 = Math.max(0, Math.floor(rect.x / cell)), c1 = Math.min(cols - 1, Math.floor((rect.x + rect.w) / cell));
      const r0 = Math.max(0, Math.floor(rect.y / cell)), r1 = Math.min(rows - 1, Math.floor((rect.y + rect.h) / cell));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++)
        covered[r * cols + c] = 1;
      placed.push(rect);
      q.dataset.animPlaced = `fill:${Math.round(rect.x)},${Math.round(rect.y)},` +
        `${Math.round(rect.w)}x${Math.round(rect.h)}@${Math.round(
          parseFloat(q.style.fontSize) || it.size)}` +
        (it.vertical ? "v" : "h");
    }
    box.dataset.animFill = String(Math.round(
      covered.reduce((s, v) => s + v, 0) / covered.length * 100));
  }

  /* ---- readable dialogue frame (preview only) ----
     Generic CSS recreation of the shape まる referenced (green-ring
     circle icon + black/carbon slanted bar with a green top accent);
     the watermarked sample asset itself is not copied or used.
     Quotes come from the shadow-text .pc-quote aria-labels (whole
     quotes, all of them incl. ones hidden in the background layer),
     icon from embedded pc.json display.iconImage. */
  const quoteIconCache = new Map();
  let quoteFrameKey = "";
  function quoteFrameIcon(id) {
    if (!id || quoteIconCache.has(id)) return quoteIconCache.get(id) || "";
    quoteIconCache.set(id, "");
    loadEmbedded().then((map) => {
      const list = map && map["data/pc.json"];
      const item = Array.isArray(list) && list.find((x) => x.id === id);
      const d = (item && item.display) || {};
      const src = d.iconImage || d.iconLocal || d.heroImage || d.coverLocal || "";
      quoteIconCache.set(id, src ? ORIGIN + src.replace(/^\//, "") : "");
      if (src) { buildQuoteFrame(true); buildVoice(true); }
    }).catch(() => {});
    return "";
  }
  function buildQuoteFrame(force = false) {
    const existing = document.querySelector(".anim-quote-frame");
    const remove = () => { if (existing) existing.remove(); quoteFrameKey = ""; };
    const m = /^#pc\/([0-9a-f-]{36})$/i.exec(location.hash || "");
    const panel = document.getElementById("tab-detail");
    const hero = panel && panel.classList.contains("active") &&
      panel.querySelector(".pc-hero");
    if (settings.quoteFrame === "off" || !m || !hero) { remove(); return; }
    const quotes = [...hero.querySelectorAll(".pc-quote")]
      .map((q) => (q.getAttribute("aria-label") || "").trim()).filter(Boolean);
    if (!quotes.length) { remove(); return; }
    const icon = quoteFrameIcon(m[1]);
    const name = (panel.querySelector(".pc-name") || {}).textContent || "";
    const key = [location.hash, settings.quoteFrame, settings.quoteFrameStyle,
      settings.quoteFrameSize, settings.quoteFrameMark,
      icon, quotes.join("\u0001")].join("|");
    // Resolve the insertion parent for the chosen placement.
    let parent = null, before = null;
    if (settings.quoteFrame === "hero-under") {
      parent = hero.parentElement; before = hero.nextSibling;
    } else if (settings.quoteFrame === "left-card") {
      parent = hero.querySelector(".pc-hero-col--left");
    } else if (settings.quoteFrame === "body-top") {
      const box = document.getElementById("detail");
      if (box && box.dataset.detailPending) return; // body not rendered yet
      parent = document.getElementById("detail-body");
      before = parent && parent.firstChild;
    } else if (settings.quoteFrame === "bottom-fixed") {
      parent = document.body;
    }
    if (!parent) { remove(); return; }
    if (!force && existing && quoteFrameKey === key &&
        existing.parentElement === parent) return;
    quoteFrameKey = key;
    const frame = existing || document.createElement("section");
    frame.className = "anim-quote-frame anim-quote-frame--" + settings.quoteFrame;
    frame.setAttribute("aria-label", (name ? name + "の" : "") + "セリフ");
    const pcColor = getComputedStyle(hero).getPropertyValue("--pc-color").trim();
    if (pcColor) frame.style.setProperty("--pc-color", pcColor);
    const markHtml = () => {
      switch (settings.quoteFrameMark) {
        case "emoji": return `<span class="anim-qf-mark anim-qf-mark--emoji" aria-hidden="true">💬</span>`;
        case "diamond": return `<span class="anim-qf-mark anim-qf-mark--diamond" aria-hidden="true"></span>`;
        case "dot": return `<span class="anim-qf-mark anim-qf-mark--dot" aria-hidden="true"></span>`;
        case "none": return "";
        default: return `<span class="anim-qf-icon">${icon
          ? `<img src="${icon}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`
          : `<span class="anim-qf-initial">${(name.trim()[0] || "?")}</span>`}</span>`;
      }
    };
    frame.innerHTML = quotes.map((text, i) =>
      `<div class="anim-qf-row${i === 0 ? " is-first" : ""}">` + markHtml() +
      `<span class="anim-qf-bar"><span class="anim-qf-text"></span></span></div>`
    ).join("");
    // Text via textContent so quote text is never parsed as HTML.
    frame.querySelectorAll(".anim-qf-text").forEach((el, i) => {
      el.textContent = quotes[i];
    });
    if (frame.parentElement !== parent || before)
      parent.insertBefore(frame, before || null);
  }

  /* ---- Voice card (preview only, 2026-12-21 23:31 まる) ----
     Social-game voice-sample style: a "Voice" card (default above
     最近のシナリオ in the left column) with one icon per quote.
     Hover/focus previews the line, click pins it (click again hides
     it); touch tap pins too. Quotes are the same whole quotes as the
     shadow text / readable frame, never split. No audio: the icon
     only reveals the text. */
  let voiceKey = "";
  let voiceHash = "";
  let voicePinned = -1; // icons only until hover/click (まる案)
  let voiceLinePrev = "";
  let voiceOutsideHide = null;
  let voiceOutsideBound = false;
  const VOICE_SPEAKER =
    `<svg class="anim-voice-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false">` +
    `<path class="anim-voice-svg-fill" d="M4 9.5v5h3.2L12 19V5L7.2 9.5H4z"/>` +
    `<path class="anim-voice-svg-line" d="M15.2 9.2a4 4 0 0 1 0 5.6M17.8 6.8a7.4 7.4 0 0 1 0 10.4"/></svg>`;
  const VOICE_SPEECH =
    `<svg class="anim-voice-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false">` +
    `<path class="anim-voice-svg-fill" d="M4 4.5h16v11H11l-4.6 4v-4H4z"/>` +
    `<circle class="anim-voice-svg-dot" cx="8.4" cy="10" r="1.25"/>` +
    `<circle class="anim-voice-svg-dot" cx="12" cy="10" r="1.25"/>` +
    `<circle class="anim-voice-svg-dot" cx="15.6" cy="10" r="1.25"/></svg>`;
  function buildVoice(force = false) {
    const existing = document.querySelector(".anim-voice");
    const remove = () => {
      if (existing) existing.remove();
      document.querySelectorAll(".anim-voice-line--floating")
        .forEach((el) => el.remove());
      voiceKey = "";
    };
    const m = /^#pc\/([0-9a-f-]{36})$/i.exec(location.hash || "");
    const panel = document.getElementById("tab-detail");
    const hero = panel && panel.classList.contains("active") &&
      panel.querySelector(".pc-hero");
    if (settings.voiceStyle === "off" || !m || !hero) { remove(); return; }
    const quotes = [...hero.querySelectorAll(".pc-quote")]
      .map((q) => {
        const text = q.querySelector(".pc-quote-text");
        const cols = [...q.querySelectorAll(".pc-quote-col")];
        const raw = text ? text.textContent
          : cols.length ? cols.map((c) => c.textContent).join("\n")
          : (q.getAttribute("aria-label") || "");
        return raw.trim();
      }).filter(Boolean);
    if (!quotes.length) { remove(); return; }
    if (voiceHash !== location.hash) { voiceHash = location.hash; voicePinned = -1; }
    if (voicePinned >= quotes.length) voicePinned = -1;
    const icon = settings.voiceStyle === "icon" ? quoteFrameIcon(m[1]) : "";
    const name = (panel.querySelector(".pc-name") || {}).textContent || "";
    const key = [location.hash, settings.voiceStyle, settings.voiceMode,
      settings.voicePlace, settings.voiceLine, icon,
      quotes.join("\u0001")].join("|");
    let parent = null, before = null;
    const left = hero.querySelector(".pc-hero-col--left");
    if (settings.voicePlace === "above-history") {
      const slot = document.getElementById("pc-history-slot");
      parent = (slot && slot.parentElement) || left;
      before = slot && slot.parentElement === parent ? slot : null;
    } else if (settings.voicePlace === "left-top") {
      parent = left; before = left && left.firstChild;
    } else if (settings.voicePlace === "hero-under") {
      parent = hero.parentElement; before = hero.nextSibling;
    } else if (settings.voicePlace === "right-bottom") {
      parent = hero.querySelector(".pc-hero-col--right");
    }
    if (!parent) { remove(); return; }
    if (!force && existing && voiceKey === key &&
        existing.parentElement === parent) return;
    voiceKey = key;
    // Floating hover bubble lives on <body> (the card's chamfer
    // clip-path would clip it); drop the stale one on rebuild.
    document.querySelectorAll(".anim-voice-line--floating")
      .forEach((el) => el.remove());
    const card = existing || document.createElement("section");
    card.className = "anim-voice pc-float-card anim-voice--" + settings.voicePlace;
    card.setAttribute("aria-label", (name ? name + "の" : "") + "セリフ（Voice）");
    const pcColor = getComputedStyle(hero).getPropertyValue("--pc-color").trim();
    if (pcColor) card.style.setProperty("--pc-color", pcColor);
    const no = (i) => String(i + 1).padStart(2, "0");
    const btnInner = (i) => {
      switch (settings.voiceStyle) {
        case "speech":
          return VOICE_SPEECH + `<span class="anim-voice-no">${no(i)}</span>`;
        case "pill":
          return VOICE_SPEAKER + `<span class="anim-voice-pill-label">VOICE ${no(i)}</span>`;
        case "icon":
          return `<span class="anim-voice-face">${icon
            ? `<img src="${icon}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`
            : `<span class="anim-voice-initial">${(name.trim()[0] || "?")}</span>`}</span>` +
            `<span class="anim-voice-badge">${VOICE_SPEAKER}</span>` +
            `<span class="anim-voice-no">${no(i)}</span>`;
        case "minimal":
          return `<span class="anim-voice-diamond" aria-hidden="true"></span>` +
            `<span class="anim-voice-pill-label">${no(i)}</span>`;
        default:
          return VOICE_SPEAKER + `<span class="anim-voice-no">${no(i)}</span>`;
      }
    };
    card.innerHTML =
      `<h3 class="pc-card-title">Voice</h3>` +
      `<div class="anim-voice-icons" role="group" aria-label="セリフを選ぶ">` +
      quotes.map((text, i) =>
        `<button type="button" class="anim-voice-btn" data-voice-i="${i}" ` +
        `aria-label="セリフ${i + 1}を表示" aria-pressed="false">${btnInner(i)}</button>`
      ).join("") + `</div>` +
      `<div class="anim-voice-line" aria-live="polite">` +
      `<span class="anim-voice-line-no"></span>` +
      `<p class="anim-voice-text"></p></div>`;
    const line = card.querySelector(".anim-voice-line");
    const lineNo = card.querySelector(".anim-voice-line-no");
    const lineText = card.querySelector(".anim-voice-text");
    const btns = [...card.querySelectorAll(".anim-voice-btn")];
    // 2026-12-22 00:27 まる: the line is a speech bubble with a tail,
    // shown only while hovering (focus counts as hovering; touch tap
    // toggles, since touch has no hover). Click-mode keeps pinning.
    const hoverBubble = settings.voiceLine === "hover-bubble";
    if (hoverBubble && voiceLinePrev !== "hover-bubble") voicePinned = -1;
    voiceLinePrev = settings.voiceLine;
    if (hoverBubble) {
      // Move the bubble out of the card: shape patterns clip the card
      // (clip-path), which would cut the bubble. Fixed on <body>,
      // PC-colour vars copied over.
      line.classList.add("anim-voice-line--floating");
      line.style.setProperty("--voice-pc", pcColor || "#f5b301");
      document.body.appendChild(line);
    }
    const placeBubble = (btn) => {
      if (!btn) return;
      const scale = (parseFloat(settings.sizeScale) || 100) / 100;
      line.classList.remove("is-below");
      line.style.left = "0px"; line.style.top = "0px"; line.style.bottom = "";
      const btnRect = btn.getBoundingClientRect();
      const w = line.offsetWidth, h = line.offsetHeight;
      const center = (btnRect.left + btnRect.width / 2) / scale;
      let left = center - w / 2;
      // Keep inside the hero (it clips visually) and the viewport.
      const heroEl = card.closest(".pc-hero");
      const bounds = heroEl ? heroEl.getBoundingClientRect()
        : { left: 0, right: innerWidth, top: 0 };
      const minLeft = Math.max(8, bounds.left + 8) / scale;
      const maxLeft = Math.min(innerWidth - 8, bounds.right - 8) / scale - w;
      left = Math.max(minLeft, Math.min(left, Math.max(minLeft, maxLeft)));
      line.style.left = left + "px";
      const tail = Math.max(18, Math.min(w - 18, center - left));
      line.style.setProperty("--voice-tail-left", tail + "px");
      if (btnRect.top - h * scale - 14 < Math.max(8, bounds.top + 8)) {
        line.classList.add("is-below");
        line.style.top = (btnRect.bottom / scale + 14) + "px";
      } else {
        line.style.top = (btnRect.top / scale - h - 14) + "px";
      }
    };
    const show = (i) => {
      btns.forEach((b, j) => {
        b.classList.toggle("is-active", j === i);
        b.setAttribute("aria-pressed", String(j === voicePinned));
      });
      if (i < 0) { line.hidden = true; return; }
      line.hidden = false;
      lineNo.textContent = no(i);
      lineText.textContent = quotes[i];
      if (hoverBubble) placeBubble(btns[i]);
      line.classList.remove("is-pop");
      void line.offsetWidth;
      line.classList.add("is-pop");
    };
    let lastPointer = "";
    btns.forEach((b, i) => {
      b.addEventListener("pointerdown", (e) => { lastPointer = e.pointerType || ""; });
      b.addEventListener("keydown", () => { lastPointer = "keyboard"; });
      if (settings.voiceMode !== "click") {
        b.addEventListener("mouseenter", () => show(i));
        b.addEventListener("focus", () => show(i));
        if (hoverBubble) {
          b.addEventListener("mouseleave", () => {
            if (voicePinned < 0) show(-1);
          });
          b.addEventListener("blur", () => {
            if (voicePinned < 0) show(-1);
          });
        }
      }
      b.addEventListener("click", () => {
        if (hoverBubble && settings.voiceMode !== "click" &&
            lastPointer !== "touch") {
          voicePinned = -1; show(i); return; // hover only: no pinning
        }
        voicePinned = voicePinned === i ? -1 : i;
        show(voicePinned);
      });
    });
    voiceOutsideHide = () => { voicePinned = -1; show(-1); };
    if (!voiceOutsideBound) {
      voiceOutsideBound = true;
      document.addEventListener("pointerdown", (e) => {
        if (settings.voiceLine === "hover-bubble" && voicePinned >= 0 &&
            !(e.target.closest && e.target.closest(".anim-voice")) &&
            voiceOutsideHide) voiceOutsideHide();
      });
    }
    card.addEventListener("mouseleave", () => show(voicePinned));
    card.addEventListener("focusout", (e) => {
      if (!card.contains(e.relatedTarget)) show(voicePinned);
    });
    if (card.parentElement !== parent || before)
      parent.insertBefore(card, before || null);
    show(voicePinned);
  }

  function detailEnter(force = false) {
    const panel = document.getElementById("tab-detail");
    if (!panel || !panel.classList.contains("active")) return;
    const title = panel.querySelector(".pc-name, .detail-title");
    if (!title) return; // shell only; wait for async render
    const key = location.hash + "|" + title.textContent;
    if (force || key !== lastDetailKey) {
      lastDetailKey = key;
      headingB(panel, force);
    }
    pcHeadEnter(panel, force);
  }
  function movePill(animate = true) {
    const nav = document.querySelector(".nav");
    const active = nav && nav.querySelector("a.active");
    if (!nav || !active) return;
    let pill = nav.querySelector(".anim-nav-pill");
    if (!pill) {
      pill = document.createElement("span");
      pill.className = "anim-nav-pill"; pill.setAttribute("aria-hidden", "true");
      nav.prepend(pill);
    }
    if (!settings.tab) { pill.style.opacity = "0"; return; }
    const nr = nav.getBoundingClientRect(), ar = active.getBoundingClientRect();
    // Whole-scale preview uses CSS zoom on <html>: rects are visual px,
    // but pill width/transform are CSS px inside the zoomed tree, so
    // divide by the scale or the pill drifts left the further right
    // the tab is (audit 2026-12-21 08:31, worst at TAG).
    const scale = (parseFloat(settings.sizeScale) || 100) / 100;
    if (!animate) pill.style.transition = "none";
    pill.style.width = (ar.width / scale) + "px";
    pill.style.height = (ar.height / scale) + "px";
    // Header nav scrolls horizontally on phones: the pill lives in
    // nav content coordinates, so add scrollLeft (already CSS px)
    // or it lands left of the active tab by the scrolled amount.
    pill.style.transform =
      `translate(${(ar.left - nr.left) / scale + nav.scrollLeft}px, ${(ar.top - nr.top) / scale}px)`;
    pill.style.left = "0"; pill.style.top = "0"; pill.style.opacity = "1";
    if (!animate) requestAnimationFrame(() => pill.style.transition = "");
  }

  const fxDark = () => document.documentElement.dataset.theme !== "light";
  const fxColors = () => fxDark()
    ? ["#ffd94a", "#ff9a3d", "#b7d94a", "#ff8fb3", "#6fc7ff"]
    : ["#f5b301", "#ff7a1a", "#57c400", "#ff5d8f", "#2ea6ff"];
  function fxLayer() {
    let layer = document.querySelector(".anim-fx-layer");
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "anim-fx-layer";
      layer.setAttribute("aria-hidden", "true");
      document.body.appendChild(layer);
    }
    return layer;
  }
  function fxEl(cls, x, y) {
    const el = document.createElement("span");
    el.className = cls;
    el.style.left = x + "px";
    el.style.top = y + "px";
    fxLayer().appendChild(el);
    return el;
  }
  // Damage-number style "+1": pops, rises, fades.
  function fxNumPop(x, y, text = "+1") {
    const el = fxEl("anim-fx-num", x, y);
    el.textContent = text;
    el.style.color = fxColors()[1];
    el.animate([
      { transform: "translate(-50%,-50%) scale(.5)", opacity: 0 },
      { transform: "translate(-50%,-90%) scale(1.18)", opacity: 1, offset: .35 },
      { transform: "translate(-50%,-150%) scale(1)", opacity: 1, offset: .6 },
      { transform: "translate(-50%,-230%) scale(.96)", opacity: 0 },
    ], { duration: 580, easing: "cubic-bezier(.2,.9,.3,1)" })
      .onfinish = () => el.remove();
  }
  // Tag short category chips in the DATA panel (職業/出身/一人称…)
  // so the label variants restyle only those, never long colour-box
  // highlights or dialogue in other panels.
  function tagDataLabels() {
    document.querySelectorAll(".pc-uni-panel--data :is(.latex-colorbox,.latex-fbox):not(.anim-data-label)")
      .forEach((el) => {
        const t = el.textContent.replace(/[\s　]+/gu, "");
        if (t && t.length <= 10 && !/[。、！？「」『』]/u.test(t))
          el.classList.add("anim-data-label");
      });
  }

  // PROFILE layout (2026-12-21 07:44 まる screenshot): yellow diamond
  // avatar with the real icon image inside (object-fit:contain, art
  // never cropped), big "maru / post" name + small description from
  // the real PROFILE toggle text, parallelogram tabs, chamfered
  // popup. PROFILE改B frame-draw + corner label unchanged.
  function buildProfileHead() {
    const dialog = document.getElementById("profile-dialog");
    if (!dialog) return;
    const sticker = document.getElementById("profile-hero-sticker");
    const triggerImg = document.getElementById("profile-trigger-img");
    const src = (sticker && sticker.getAttribute("src"))
      || (triggerImg && triggerImg.getAttribute("src")) || "";
    let head = dialog.querySelector(":scope > .anim-profile-head");
    if (!head) {
      head = document.createElement("div");
      head.className = "anim-profile-head";
      head.innerHTML =
        `<div class="anim-profile-avatar"><img alt="" decoding="async"><span class="anim-profile-avatar-text">まる</span></div>` +
        `<div class="anim-profile-id">` +
        `<p class="anim-profile-name"></p>` +
        `<p class="anim-profile-desc"></p></div>`;
      const hero = document.getElementById("profile-hero");
      dialog.insertBefore(head, hero || dialog.querySelector(".top-profile-body"));
    }
    const img = head.querySelector("img");
    if (src && img.getAttribute("src") !== src) img.src = src;
    // Name/description from the real PROFILE toggle's first text:
    // 「まる｜ポスト（maru/post）\n最近ではほぼ名乗ってないけど…」
    const panel = document.getElementById("profile-panel-0");
    const first = panel && panel.querySelector(".profile-tab-panel-body");
    const lines = first ? first.innerText.split("\n").map(x => x.trim()).filter(Boolean) : [];
    const nameEl = head.querySelector(".anim-profile-name");
    const descEl = head.querySelector(".anim-profile-desc");
    const rawName = lines[0] || "まる｜ポスト（maru/post）";
    const m = rawName.match(/[（(]([^）)]+)[）)]/);
    const name = m ? m[1].replace("/", " / ") : rawName;
    if (nameEl.textContent !== name) nameEl.textContent = name;
    const desc = (lines[1] || "").split("。")[0] + ((lines[1] || "").includes("。") ? "。" : "");
    if (descEl.textContent !== desc) descEl.textContent = desc;
  }

  document.addEventListener("DOMContentLoaded", () => {
    movePill(false);
    headingB(document.querySelector(".tab-panel.active"));
    let ticking = false;
    const scan = () => {
      if (ticking) return; ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        movePill(true); pcPreviewFade(); detailEnter(); buildProfileHead(); layoutDialogue(); buildQuoteFrame(); buildVoice(); tagDataLabels();
        const active = document.querySelector(".tab-panel.active");
        if (active && active.id !== "tab-detail") {
          headingB(active);
          // Leaving a detail re-arms its entry animations, so
          // revisiting the same PC/detail animates again.
          lastDetailKey = ""; lastPcHeadKey = "";
        }
        if (active && active.id !== "tab-pc") lastPreviewName = "";
      });
    };
    new MutationObserver((muts) => {
      for (const m of muts) {
      }
      scan();
    }).observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ["class", "src", "hidden", "open", "data-detail-pending"] });
    addEventListener("hashchange", scan);
    addEventListener("resize", () => { movePill(false); layoutDialogue(true); });
    document.fonts && document.fonts.ready.then(() => movePill(false));

    // Reaction number-pop (まる設定): +1 pops above the real
    // reaction chip/picker button that was pressed.
    document.addEventListener("click", (e) => {
      const btn = e.target.closest &&
        e.target.closest(".rx-chip, .rx-picker-btn, .rx-row button");
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      fxNumPop(r.left + r.width / 2, r.top + r.height / 2 - 6);
    }, true);

    // Opening B: cushion reveal + lock unlock success.
    document.addEventListener("click", (e) => {
      const btn = e.target.closest && e.target.closest(".cushion-reveal");
      if (!btn) return;
      const gate = btn.closest(".cushion-gate");
      setTimeout(() => {
        const body = gate && gate.querySelector(".cushion-body");
        if (body && !body.hidden) borderDraw(gate, "OPEN　開封", "open", 1400);
      }, 60);
    }, true);
    // 2026-12-22 04:46 まる: パスワード入力した際のOPEN
    // アニメーションが出ていない。詳細ページの合言葉フォーム
    // (#memo-lock-form / #session-lock-form) は成功すると本文に
    // 置き換わるので、フォームがあった本文箱を覚えておき、
    // フォームが消えて本文が出たら同じ開封アニメーションを出す。
    // 間違えた場合はフォームが残るので出ない。
    const lockHosts = new Set();
    const scanLockForms = () => {
      document.querySelectorAll("#memo-lock-form, #session-lock-form")
        .forEach(f => {
          const h = f.closest("#detail-body") || f.parentElement;
          if (h) lockHosts.add(h);
        });
      for (const h of [...lockHosts]) {
        if (!h.isConnected) { lockHosts.delete(h); continue; }
        if (h.querySelector("#memo-lock-form, #session-lock-form")) continue;
        lockHosts.delete(h);
        if (h.children.length || h.textContent.trim())
          borderDraw(h, "OPEN　開封", "open", 1400);
      }
    };
    // 一覧などから合言葉ダイアログで記録を開く経路: 成功すると
    // ダイアログが閉じて詳細本文が描かれる。送信直後で、エラーが
    // 出ておらずダイアログが閉じていたら、詳細本文に開封を出す。
    let lockSubmitAt = 0;
    document.addEventListener("click", (e) => {
      if (e.target.closest && e.target.closest("#lock-submit"))
        lockSubmitAt = Date.now();
    }, true);
    const scanDialogUnlock = () => {
      if (!lockSubmitAt || Date.now() - lockSubmitAt > 6000) return;
      const dlg = document.getElementById("lock-dialog");
      const err = document.getElementById("lock-error");
      if (!dlg || dlg.open || (err && !err.hidden)) return;
      if (!/^#records\/[0-9a-f-]{36}$/i.test(location.hash || "")) return;
      const body = document.getElementById("detail-body");
      if (!body || body.querySelector("#session-lock-form")) return;
      if (!body.children.length && !body.textContent.trim()) return;
      lockSubmitAt = 0;
      borderDraw(body, "OPEN　開封", "open", 1400);
    };
    new MutationObserver(() => {
      scanLockForms();
      scanDialogUnlock();
      document.querySelectorAll(".lock-body-target").forEach(t => {
        if (t.children.length && !t.dataset.animOpened &&
            !t.querySelector(":scope > .anim-frame"))
          borderDraw(t, "OPEN　開封", "open", 1400);
      });
      buildProfileHead();
      const dlg = document.getElementById("profile-dialog");
      if (dlg && dlg.open && !dlg.querySelector(":scope > .anim-frame, :scope > .anim-label"))
        profileOpen(dlg);
      if (dlg && !dlg.open) dlg.querySelectorAll(":scope > .anim-frame, :scope > .anim-label")
        .forEach(el => el.remove());
    }).observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ["open", "hidden"] });
  });
})();