/* アニメの次の一本 v0.5（見た目と使い心地だけを作り直し。手本は Letterboxd の構造。設計は DESIGN_v05_ja.md）。
 * 記録の意味は v0.2〜v0.4.1 と同じ：表示 1 候補 = impression 1 行（出さない候補も）、反応は outcome を row_id で結ぶ。
 * 段の決め方・探索の確率・並びの無作為化は logger.js のまま（研究の要なので変えない）。v0.5 の飾り（入口の背景の選び方など）は
 * rng を使わず Math.random を使う（rng の列を v0.4.1 と同じに保つ）。
 * 記録：詳細を開いた（click=1）、見たい（watchlist）、星（rating）、終わり（row_id=end-…）、続ける（continue-…）、共有（share-…）。 */
(function () {
  // 端末の記録が使えないとき（プライベートモード・容量・拒否）も止まらないよう、使えなければメモリの代わりを使う（監査 M-1）
  const localStorage = (() => {
    try { const s = window.localStorage, k = "__anime_rec_probe"; s.setItem(k, "1"); s.removeItem(k); return s; }
    catch (e) { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; }
  })();
  const L = window.AnimeLogger, R = window.AnimeRec, G = window.GenreJa, CFG = L.CONFIG, SITE = window.ANIME_SITE;
  const DATA = window.ANIME_ITEMS, vocab = DATA.genre_vocab, items = DATA.items;
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const popMax = Math.max(...items.map((i) => i.popularity));
  const $ = (id) => document.getElementById(id);
  const mode = window.AnimeStorage.detectMode(location);
  const MIN_RATED = 5, PAGE_GOAL = 3;

  // 引き継ぎリンク（#k=…）：別の端末で同じ人として続ける。番号・星・見たい・表示済み・同意だけを運ぶ（個人情報なし）。
  // フラグメントなのでサーバーには送られない。読んだらアドレスから消す（再読み込みで二重に取り込まない）。
  (function importTransfer() {
    const m = /[#&]k=([A-Za-z0-9_-]+)/.exec(location.hash || ""); if (!m) return;
    try {
      const d = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, "+").replace(/_/g, "/")))));
      if (!/^[0-9a-f]{16}$/.test(d.u || "") || !/[a-df]/.test(d.u)) throw new Error("bad");
      const cur = localStorage.getItem("anime_rec_user");
      const hasOwn = Object.keys(JSON.parse(localStorage.getItem("anime_rec_ratings_v4") || "{}")).length > 0;
      if (cur && cur !== d.u && hasOwn && !confirm("この端末の記録の代わりに、引き継いだ記録で続けますか？")) return;
      if (cur !== d.u) {
        localStorage.setItem("anime_rec_user", d.u);
        localStorage.setItem("anime_rec_ratings_v4", JSON.stringify(d.r || {}));
        localStorage.setItem("anime_rec_wished_v4", JSON.stringify(d.w || []));
        localStorage.setItem("anime_rec_shown_v4", JSON.stringify(d.s || []));
        localStorage.setItem("anime_rec_book_v1", JSON.stringify(d.b || []));
        localStorage.setItem("anime_rec_visits", String(Math.max(parseInt(localStorage.getItem("anime_rec_visits") || "0", 10) || 0, d.n | 0)));
        if (d.c === 1) localStorage.setItem("anime_rec_consent", "1");
        localStorage.setItem("anime_rec_firstq", "xfer");
        localStorage.setItem("anime_rec_xfer_pending", "1");
      }
    } catch (e) { /* 壊れたリンクは無視して、この端末のまま */ }
    finally { history.replaceState(null, "", location.pathname + location.search); }
  })();

  function getUser() {
    // 番号は 16 桁の hex。Sheets が数として読まないよう、a〜d・f の文字を必ず 1 つ以上含むものだけを使う（監査 F-1。全桁が数字や「数字＋e 1 つ」を避ける）
    const ok = (x) => /^[0-9a-f]{16}$/.test(x || "") && /[a-df]/.test(x);
    let u = localStorage.getItem("anime_rec_user");
    if (!ok(u)) { do { u = Array.from(crypto.getRandomValues(new Uint8Array(8))).map((b) => b.toString(16).padStart(2, "0")).join(""); } while (!ok(u)); localStorage.setItem("anime_rec_user", u); }
    return u;
  }
  const user = getUser();
  // 再訪：同じ端末の user_hash は localStorage に残る。訪問の回数を session の文字列の頭に入れる（受け口の 27 列を変えずに、解析で
  // 「同じ人の何回目の訪問か」が分かる）。端末をまたぐ同一人物は識別しない（個人情報を取らないため）。初回からの日数は ts から計算できる。
  const visitNo = (parseInt(localStorage.getItem("anime_rec_visits") || "0", 10) || 0) + 1;
  localStorage.setItem("anime_rec_visits", String(visitNo));
  const session = "v" + visitNo + "-" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
  const seed = (parseInt(user.slice(0, 8), 16) ^ Date.now()) >>> 0;
  const rng = L.makeRng(seed);
  const S = window.AnimeStorage.makeStore({ storage: localStorage, fetchFn: fetch.bind(window), endpoint: () => SITE.endpoint,
    mode, flushEvery: CFG.flushEvery, configVersion: CFG.version });
  const qs = new URLSearchParams(location.search);
  const src = (qs.get("src") || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 20);
  const ruleVersion = qs.get("cohort") === "pilot" ? 0 : CFG.ruleVersion;
  const base = () => ({ user_hash: user, session, rule_version: ruleVersion, seed, src });
  const ratings = JSON.parse(localStorage.getItem("anime_rec_ratings_v4") || "{}");
  const shown = new Set(JSON.parse(localStorage.getItem("anime_rec_shown_v4") || "[]"));
  const wished = new Set(JSON.parse(localStorage.getItem("anime_rec_wished_v4") || "[]"));
  const bookRead = new Set(JSON.parse(localStorage.getItem("anime_rec_book_v1") || "[]"));   // 原作（漫画・小説）で読んだ作品（v0.5.2）
  let page = 0, t = 0, onboardPool = [], onboardShown = 0, lastUpper = [];

  // 多タブ（監査 I-3）：別のタブが保存したら、このタブの星・表示済み・見たいをその最新の全体に合わせる（後から保存したタブが先の評価を消さない）
  window.addEventListener("storage", (e) => {
    try {
      if (e.key === "anime_rec_ratings_v4" && e.newValue) { const r = JSON.parse(e.newValue); Object.keys(ratings).forEach((k) => { if (!(k in r)) delete ratings[k]; }); Object.assign(ratings, r); }
      if (e.key === "anime_rec_shown_v4" && e.newValue) JSON.parse(e.newValue).forEach((x) => shown.add(x));
      if (e.key === "anime_rec_book_v1" && e.newValue) { bookRead.clear(); JSON.parse(e.newValue).forEach((x) => bookRead.add(x)); }
      if (e.key === "anime_rec_wished_v4" && e.newValue) { wished.clear(); JSON.parse(e.newValue).forEach((x) => wished.add(x)); }
    } catch (err) { /* 壊れた値は無視 */ }
  });
  function saveLocal() {
    localStorage.setItem("anime_rec_ratings_v4", JSON.stringify(ratings));
    localStorage.setItem("anime_rec_shown_v4", JSON.stringify([...shown]));
    localStorage.setItem("anime_rec_wished_v4", JSON.stringify([...wished]));
    localStorage.setItem("anime_rec_book_v1", JSON.stringify([...bookRead]));
  }
  const nRated = () => Object.values(ratings).filter((r) => r >= 1).length;
  const genres = (i) => G.labels(i.genres).slice(0, 2);
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  const metaText = (i) => [i.year ? `${i.year}` : "", i.kind === "movie" ? "映画" : "TV", genres(i).join("・")].filter(Boolean).join(" ・ ");
  const SVGNS = "http://www.w3.org/2000/svg";
  function icon(name, cls) { const s = document.createElementNS(SVGNS, "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); if (cls) s.setAttribute("class", cls);
    const u = document.createElementNS(SVGNS, "use"); u.setAttribute("href", "#i-" + name); s.appendChild(u); return s; }
  const pop = (e) => { e.classList.remove("pop"); void e.offsetWidth; e.classList.add("pop"); };

  // 画像：届いたら静かに出す（届くまではポスターの形の影）。届かなければ題名を出す
  function img(src, alt, holder) {
    const im = el("img"); im.crossOrigin = "anonymous"; im.alt = alt || ""; im.loading = "lazy"; im.decoding = "async";
    im.onload = () => { im.classList.add("in"); holder && holder.classList.add("ok"); };
    im.onerror = () => { im.remove(); if (holder) { holder.classList.add("ok"); if (!holder.querySelector(".cap")) holder.appendChild(el("span", "cap", alt || "")); } };
    im.src = src; return im;
  }
  // 見たい（しおりの形）。記録は toggleWish → onToggle のまま
  function heart(id, onToggle) {
    const b = el("button", "heart"); b.dataset.item = id; b.title = "見たい"; b.appendChild(icon("mark"));
    const paint = () => { const on = wished.has(id); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); b.setAttribute("aria-label", on ? "見たいから外す" : "見たい"); };
    b.onclick = (e) => { e.stopPropagation(); toggleWish(id, onToggle); pop(b); };
    b.__paint = paint; paint(); return b;
  }
  function toggleWish(id, onToggle) {
    wished.has(id) ? wished.delete(id) : wished.add(id); saveLocal();
    document.querySelectorAll(`[data-item="${id}"]`).forEach((x) => x.__paint && x.__paint());
    onToggle && onToggle(wished.has(id));
  }
  function poster(i, opts) {
    const p = el("div", "poster"); p.dataset.item = i.id;
    if (i.poster) p.appendChild(img(i.poster, i.title, p)); else { p.classList.add("ok"); p.appendChild(el("span", "cap", i.title)); }
    if (opts.tag) p.appendChild(el("span", "tag", opts.tag));
    if (opts.wish) p.appendChild(heart(i.id, opts.onWish));
    p.__paint = () => p.classList.toggle("rated", ratings[i.id] >= 1); p.__paint();
    p.setAttribute("role", "button"); p.tabIndex = 0; p.setAttribute("aria-label", `${i.title}（詳しく見る）`);
    p.onclick = () => openDetail(i, opts);
    p.onkeydown = (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === p) { e.preventDefault(); openDetail(i, opts); } };
    return p;
  }
  // 星（押した星までが点く。同じ星をもう一度押すと消える＝未評価）
  const LBL = { 0: "未評価", 1: "好きではない", 2: "いまひとつ", 3: "ふつう", 4: "好き", 5: "とても好き" };
  function stars(id, onPick) {
    const w = el("div", "stars"), lab = el("span", "lbl"); w.dataset.item = id; w.setAttribute("role", "group"); w.setAttribute("aria-label", "星の評価");
    const paint = () => { const v = ratings[id] >= 1 ? ratings[id] : 0; w.querySelectorAll("button").forEach((b, k) => { b.classList.toggle("on", k < v); b.setAttribute("aria-pressed", k + 1 === v ? "true" : "false"); }); lab.textContent = LBL[v]; };
    [1, 2, 3, 4, 5].forEach((v) => {
      const b = el("button"); b.appendChild(icon("star")); b.setAttribute("aria-label", `星 ${v}（${LBL[v]}）`);
      b.onclick = (e) => { e.stopPropagation(); ratings[id] = ratings[id] === v ? null : v; saveLocal();
        document.querySelectorAll(`[data-item="${id}"]`).forEach((x) => x.__paint && x.__paint()); onPick && onPick(ratings[id]); pop(b); };
      w.appendChild(b);
    });
    w.appendChild(lab); w.__paint = paint; paint();
    return w;
  }
  // 原作で読んだ（v0.5.2）：漫画・小説が原作の作品だけ。アニメを見ていなくても、原作の好みとして星をつけられる
  function bookChip(i, onBook) {
    const b = el("button", "book"); b.dataset.item = i.id;
    b.appendChild(icon("book")); b.appendChild(el("span", "", i.orig === "novel" ? "原作小説を読んだ" : "原作漫画を読んだ"));
    const paint = () => { const on = bookRead.has(i.id); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); };
    b.onclick = (e) => { e.stopPropagation(); bookRead.has(i.id) ? bookRead.delete(i.id) : bookRead.add(i.id); saveLocal();
      document.querySelectorAll(`.book[data-item="${i.id}"]`).forEach((x) => x.__paint && x.__paint()); onBook && onBook(bookRead.has(i.id)); pop(b); };
    b.__paint = paint; paint(); return b;
  }
  function card(i, opts) {
    const c = el("div", "card");
    c.appendChild(poster(i, opts));
    c.appendChild(el("div", "title", i.title));
    c.appendChild(el("div", "meta", metaText(i)));
    c.appendChild(stars(i.id, opts.onRate));
    if (i.orig && opts.onBook) c.appendChild(bookChip(i, opts.onBook));
    return c;
  }
  // ポスターの平均の色（詳細の背景にうすく敷く）。読めないときは既定の色のまま
  function tintFrom(src, node) {
    if (!src) return;
    loadImg(src).then((im) => { if (!im) return; try {
      const c = document.createElement("canvas"); c.width = 8; c.height = 12; const x = c.getContext("2d"); x.drawImage(im, 0, 0, 8, 12);
      const d = x.getImageData(0, 0, 8, 12).data; let r = 0, g = 0, b = 0, n = 0;
      for (let k = 0; k < d.length; k += 4) { r += d[k]; g += d[k + 1]; b += d[k + 2]; n++; }
      const f = (v) => Math.round(Math.min(110, v / n * 0.55));   // 暗く抑えて、文字の見やすさ（AA）を保つ
      node.style.setProperty("--tint", `${f(r)},${f(g)},${f(b)}`);
    } catch (e) { /* 汚染された画像は使わない */ } });
  }
  // 作品の詳細：背景画像 → ポスターと題名 → 見たい・星の枠 → あらすじ → TMDb
  let lastFocus = null;
  function openDetail(i, opts) {
    opts.onOpen && opts.onOpen();
    lastFocus = document.activeElement;
    const d = $("det"); d.innerHTML = ""; d.scrollTop = 0; d.style.transform = ""; d.style.setProperty("--tint", "40,44,52");
    d.appendChild(el("div", "grab"));
    const x = el("button", "x"); x.appendChild(icon("x")); x.setAttribute("aria-label", "閉じる"); x.onclick = closeDetail; d.appendChild(x);
    const bd = el("div", "bd"); const bsrc = i.backdrop || i.poster_lg || i.poster;
    if (!i.backdrop) bd.classList.add("soft");
    if (bsrc) { const bi = img(bsrc, ""); bi.loading = "eager"; bd.appendChild(bi); }
    d.appendChild(bd); tintFrom(i.poster, d);
    const inn = el("div", "dhead");
    const pp = el("div", "poster"); if (i.poster_lg || i.poster) { const pi = img(i.poster_lg || i.poster, i.title, pp); pi.loading = "eager"; pp.appendChild(pi); } else pp.classList.add("ok");
    const head = el("div");
    head.appendChild(el("span", "eyebrow", [i.kind === "movie" ? "映画" : "TV アニメ", i.year].filter(Boolean).join(" ・ ")));
    head.appendChild(el("h3", "", i.title));
    if (i.title_orig && i.title_orig !== i.title) head.appendChild(el("div", "orig", i.title_orig));
    const meta = el("div", "meta", genres(i).join("・"));
    if (i.votes >= 20) { meta.append(" ・ TMDb の評価 "); meta.appendChild(el("b", "", i.vote.toFixed(1))); }
    head.appendChild(meta);
    inn.append(pp, head); d.appendChild(inn);
    const body = el("div", "body");
    const panel = el("div", "panel");
    if (opts.wish) {
      const b = el("button", "wish"); b.dataset.item = i.id; b.appendChild(icon("mark")); const t = el("span"); b.appendChild(t);
      b.__paint = () => { const on = wished.has(i.id); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); t.textContent = on ? "見たい済み" : "見たい"; };
      b.onclick = () => { toggleWish(i.id, opts.onWish); pop(b.firstChild); }; b.__paint(); panel.appendChild(b);
    } else panel.style.gridTemplateColumns = "1fr";
    const rate = el("div", "rate"); rate.appendChild(el("span", "eyebrow", "見たことがあれば、星を")); rate.appendChild(stars(i.id, opts.onRate)); panel.appendChild(rate);
    body.appendChild(panel);
    body.appendChild(el("p", "ov", i.overview || "あらすじはまだ登録されていません。"));
    const s = el("p", "src"); const a = el("a", "", "TMDb で詳しく見る ↗"); a.href = i.page; a.target = "_blank"; a.rel = "noopener"; s.appendChild(a); body.appendChild(s);
    d.appendChild(body);
    const m = $("modal"); m.classList.remove("hide", "out"); document.documentElement.classList.add("lock");
    setTimeout(() => x.focus({ preventScroll: true }), 30);
  }
  function closeDetail() {
    const m = $("modal"); if (m.classList.contains("hide")) return;
    document.documentElement.classList.remove("lock");
    const done = () => { m.classList.add("hide"); m.classList.remove("out"); $("det").style.transform = ""; };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) done(); else { m.classList.add("out"); setTimeout(done, 210); }
    lastFocus && lastFocus.focus && lastFocus.focus({ preventScroll: true });
  }
  $("modal").onclick = (e) => { if (e.target.id === "modal") closeDetail(); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDetail(); });
  // 下から出る板は、上端で下へ引くと閉じる
  (function swipe() {
    const d = $("det"); let y0 = null, dy = 0;
    d.addEventListener("touchstart", (e) => { y0 = d.scrollTop <= 0 ? e.touches[0].clientY : null; dy = 0; d.style.transition = "none"; }, { passive: true });
    d.addEventListener("touchmove", (e) => { if (y0 === null) return; dy = Math.max(0, e.touches[0].clientY - y0); if (dy > 0) d.style.transform = `translateY(${dy}px)`; }, { passive: true });
    d.addEventListener("touchend", () => { d.style.transition = ""; if (y0 !== null && dy > 110) closeDetail(); else d.style.transform = ""; y0 = null; });
  })();

  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function setProgress(text, frac) { $("progWrap").classList.remove("hide"); $("progText").textContent = text; $("progFill").style.width = Math.min(100, Math.round(frac * 100)) + "%"; }

  // 入口：人気の作品の場面の画像を 1 枚（飾りなので Math.random。rng は使わない）と、ポスターの列
  (function hero() {
    const cand = items.filter((i) => i.backdrop && i.tags.includes("popular")).sort((a, b) => (b.votes || 0) - (a.votes || 0)).slice(0, 8);
    const h = cand[Math.floor(Math.random() * cand.length)];
    if (h) {
      const im = img(h.backdrop, ""); im.loading = "eager"; im.fetchPriority = "high";
      im.srcset = `${h.backdrop} 780w, ${h.backdrop.replace("/w780/", "/w1280/")} 1280w`; im.sizes = "100vw";
      $("heroBd").appendChild(im); $("heroCredit").textContent = h.title;
    }
    const st = $("heroStrip");
    items.filter((i) => i.poster && i !== h && i.tags.includes("popular")).sort((a, b) => (b.votes || 0) - (a.votes || 0)).slice(0, 6)
      .forEach((i) => { const p = el("div", "poster"); p.style.cursor = "default"; p.appendChild(img(i.poster, "", p)); st.appendChild(p); });
  })();

  // 1) 最初の評点：今期・最近の新作（横の列）＋定番・人気（格子）。初回の評点も記録する（v0.2 と同じ outcome）
  function updateOnboard() {
    const n = nRated(), left = Math.max(0, MIN_RATED - n);
    $("toRec").disabled = n < MIN_RATED;
    const note = $("onboardNote"); note.textContent = "";
    const dots = el("span", "dots"); for (let k = 0; k < MIN_RATED; k++) dots.appendChild(el("i", k < n ? "on" : ""));
    note.appendChild(dots); note.appendChild(document.createTextNode(left ? `あと ${left}` : "準備 OK"));
    setProgress(`星 ${Math.min(n, MIN_RATED)} / ${MIN_RATED}`, n / MIN_RATED);
  }
  const onboardOpts = (it) => ({ onRate: (v) => { updateOnboard(); S.outcome(base(), `onboard-${user}-${it.id}`, { item_id: it.id, page: 0, rating: v >= 1 ? v : 0 }); },
    // v0.5.2：最初の頁でも「見たい」と「原作で読んだ」。row_id の頭で区別する（列は増やさない）
    wish: true, onWish: (on) => S.outcome(base(), `onboard-${user}-${it.id}`, { item_id: it.id, page: 0, watchlist: on ? 1 : 0 }),
    onBook: (on) => S.outcome(base(), `book${on ? 1 : 0}-onboard-${user}-${it.id}`, { item_id: it.id, page: 0 }) });
  function addOnboard(k) {
    const list = $("onboardList");
    onboardPool.slice(onboardShown, onboardShown + k).forEach((it) => { shown.add(it.id); list.appendChild(card(it, onboardOpts(it))); });
    onboardShown += k; saveLocal(); $("onboardCount").textContent = `${Math.min(onboardShown, onboardPool.length)} 作品`;
    if (onboardShown >= onboardPool.length) $("moreOnboard").classList.add("hide");
  }
  function onboarding() {
    const fresh = items.filter((i) => i.fresh).sort((a, b) => (b.votes || 0) - (a.votes || 0)).slice(0, 16);  // 今期は評価の数（見た人の多さ）順：見たことのある作品が先に来て星をつけやすい
    const row = $("seasonRow"); row.innerHTML = "";
    fresh.forEach((it) => { shown.add(it.id); const o = onboardOpts(it); o.tag = "今期"; row.appendChild(card(it, o)); });
    const freshIds = new Set(fresh.map((i) => i.id));
    onboardPool = shuffle(items.filter((i) => !freshIds.has(i.id) && (i.tags.includes("classic") || i.tags.includes("popular"))).slice(0, 90));
    onboardShown = 0; $("onboardList").innerHTML = "";
    addOnboard(CFG.onboardingCount); updateOnboard();
  }

  // 2) おすすめの 1 頁：候補を採点し、ロガーで段を決め、1 候補 = 1 行で記録。段の中の並びは無作為（位置と段・スコアの交絡を断つ）
  function recommend() {
    page += 1;
    const u = R.userVec(ratings, byId, vocab);
    const pool = shuffle(items.filter((i) => i.genres.length && !shown.has(i.id) && !(ratings[i.id] >= 1)).slice(0, CFG.candidatePool));
    if (pool.length < 5) { finish("exhausted"); return; }
    const decided = pool.slice(0, CFG.candidatesPerPage).map((i) => {
      const s = +R.score(i, u, vocab, popMax, CFG.rec).toFixed(4); t += 1;   // 記録する値と段を決める値をそろえる（4 桁に丸めてから判定）
      return { i, s, t, ch: L.chooseSlot(s, CFG, rng) };
    });
    const slots = { 1: shuffle(decided.filter((d) => d.ch.slot === 1)), 2: shuffle(decided.filter((d) => d.ch.slot === 2)) };
    const up = $("upperList"), lo = $("lowerList"); up.innerHTML = ""; lo.innerHTML = "";
    decided.forEach((d) => {
      shown.add(d.i.id);
      const pos = d.ch.slot === 0 ? null : slots[d.ch.slot].indexOf(d) + 1;
      const rowId = `${user}-${session}-${d.t}`;
      S.impression(Object.assign(base(), { row_id: rowId, t: d.t, page, item_id: d.i.id, score: d.s, slot_rule: d.ch.slotRule,
        explore: d.ch.explore, slot: d.ch.slot, p_slot: d.ch.pSlot, boundary_k: d.ch.boundaryK, pos }));
      d.rowId = rowId;
    });
    lastUpper = slots[2].map((d) => d.i.id).concat(lastUpper).slice(0, 12);
    [2, 1].forEach((k) => slots[k].forEach((d) => {
      const out = (patch) => S.outcome(base(), d.rowId, Object.assign({ item_id: d.i.id, page }, patch));   // click=1 は詳細を開いたときだけ（星・見たいと区別）
      (k === 2 ? up : lo).appendChild(card(d.i, {
        wish: true, tag: d.i.fresh ? "今期" : null, onWish: (on) => out({ watchlist: on ? 1 : 0 }),
        onRate: (v) => out({ rating: v >= 1 ? v : 0 }), onOpen: () => out({ click: 1 }),
        onBook: (on) => S.outcome(base(), `book${on ? 1 : 0}-${d.rowId}`, { item_id: d.i.id, page }),
      }));
    }));
    $("upperList").parentElement.classList.toggle("hide", !slots[2].length);
    $("lowerList").parentElement.classList.toggle("hide", !slots[1].length);
    setProgress(`おすすめ ${Math.min(page, PAGE_GOAL)} / ${PAGE_GOAL}`, page / PAGE_GOAL);
    const last = page >= PAGE_GOAL;
    $("more").textContent = last ? "さらに次へ（任意）" : `次のおすすめ ${page + 1}/${PAGE_GOAL}`;
    $("finishBottom").className = last ? "primary" : "";
    $("more").className = last ? "" : "primary";
    $("recNote").textContent = last ? "おつかれさまでした。「これで終わる」で好みのタイプが見られます" : `見たい ${wished.size} 作品 ・ 星 ${nRated()} 作品`;
    saveLocal(); S.flush(); window.scrollTo(0, 0);
  }

  // 3) 好みのタイプ（星の平均がいちばん高いジャンル。表示だけで、研究の記録には使わない）
  function myType() {
    const u = R.userVec(ratings, byId, vocab); let best = -1, bi = -1;
    u.forEach((v, k) => { if (v > best) { best = v; bi = k; } });
    const g = best > 0 ? vocab[bi] : null; const top = vocab.map((v, k) => [v, u[k]]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]);
    return Object.assign(G.type(g), { genres: top });
  }
  const shareUrl = () => location.origin + location.pathname + "?src=share";
  // 共有カード用：TMDb は Origin のない取得に CORS の見出しを付けず、長く端末に保存させる。そのため、ページの <img> が先に CORS なしで読んだ画像を
  // canvas 用に読み直すと保存済みの応答が使われ、CORS で失敗して四角だけになっていた（v0.4 の不具合）。canvas 用は別の URL（?c=1）で必ず CORS つきで取る。
  function loadImg(src) { return new Promise((res) => { if (!src) return res(null); const im = new Image(); im.crossOrigin = "anonymous"; const done = (v) => { clearTimeout(tm); res(v); }; const tm = setTimeout(() => done(null), 8000); im.onload = () => done(im); im.onerror = () => done(null); im.src = src + (src.includes("?") ? "&" : "?") + "c=1"; }); }
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  // 共有カード（1200×630）。手本の「振り返り」の作り：大きな名前、数字、重ねたポスターの束。明朝の見出しは読み込みを待ってから描く
  const SERIF = "'Shippori Mincho B1','Hiragino Mincho ProN','Yu Mincho',serif", SANS = "system-ui,'Hiragino Sans','Noto Sans JP',sans-serif";
  function fontsReady(text) {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.race([Promise.all([document.fonts.load(`800 80px "Shippori Mincho B1"`, text), document.fonts.load(`600 30px "Shippori Mincho B1"`, text)]).catch(() => {}),
      new Promise((r) => setTimeout(r, 2500))]);
  }
  function fitFont(ctx, text, weight, size, family, maxW) { let s = size; do { ctx.font = `${weight} ${s}px ${family}`; s -= 2; } while (ctx.measureText(text).width > maxW && s > 24); }
  async function drawShare(ty, picks, stats) {
    const c = $("share"), ctx = c.getContext("2d"), W = c.width, H = c.height, M = 72;
    const ims = await Promise.all(picks.slice(0, 5).map((i) => loadImg(i.poster)));
    await fontsReady(ty.name + ty.line + "わたしのアニメの好みのタイプ次の一本作品に星見たい好きなジャンル" + ty.genres.join(""));
    ctx.fillStyle = "#0c0d10"; ctx.fillRect(0, 0, W, H);
    // 1 枚目のポスターをごく小さく縮めてから広げる＝どの端末でも効くぼかし。右上にうすく敷く
    if (ims[0]) { const t = document.createElement("canvas"); t.width = 6; t.height = 9; t.getContext("2d").drawImage(ims[0], 0, 0, 6, 9);
      ctx.save(); ctx.globalAlpha = 0.38; ctx.imageSmoothingEnabled = true; ctx.drawImage(t, W * 0.42, -H * 0.35, W * 0.75, H * 1.6); ctx.restore();
      const fade = ctx.createLinearGradient(W * 0.38, 0, W, 0); fade.addColorStop(0, "#0c0d10"); fade.addColorStop(0.55, "rgba(12,13,16,.55)"); fade.addColorStop(1, "rgba(12,13,16,.35)");
      ctx.fillStyle = fade; ctx.fillRect(0, 0, W, H); }
    // 印と名前
    ctx.save(); ctx.translate(M + 22, 74); ctx.rotate(-0.05); ctx.fillStyle = "#e4472a"; rr(ctx, -22, -22, 44, 44, 8); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = `800 27px ${SERIF}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("次", 0, 2); ctx.restore();
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#eceae6"; ctx.font = `800 26px ${SERIF}`; ctx.fillText("アニメの次の一本", M + 60, 84);
    // 好みのタイプ
    ctx.fillStyle = "#a9adb5"; ctx.font = `600 22px ${SANS}`; ctx.fillText("わ た し の ア ニ メ の 好 み", M, 170);
    ctx.fillStyle = "#eceae6"; fitFont(ctx, ty.name, 800, 84, SERIF, W - 2 * M); ctx.fillText(ty.name, M - 4, 262);
    ctx.fillStyle = "#ff6b47"; ctx.fillRect(M, 292, 40, 3);
    ctx.fillStyle = "#c9ccd2"; fitFont(ctx, ty.line, 500, 26, SANS, 640); ctx.fillText(ty.line, M, 340);
    // ポスターの束（少しずつ重ねる）
    const pw = 132, ph = 198, step = 100, y0 = 400; let x = M;
    if (picks.length) { ctx.fillStyle = "#858a94"; ctx.font = `600 16px ${SANS}`; ctx.fillText(stats.wished ? "次に見たい作品" : "いちおしの作品", M, y0 - 14); }
    picks.slice(0, 5).forEach((i, k) => {
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.7)"; ctx.shadowBlur = 24; ctx.shadowOffsetX = -6; rr(ctx, x, y0, pw, ph, 5); ctx.fillStyle = "#1f232b"; ctx.fill(); ctx.restore();
      ctx.save(); rr(ctx, x, y0, pw, ph, 5); ctx.clip();
      if (ims[k]) ctx.drawImage(ims[k], x, y0, pw, ph); else { ctx.fillStyle = "#eceae6"; ctx.font = `800 18px ${SERIF}`; ctx.fillText(i.title.slice(0, 7), x + 12, y0 + ph - 18); }
      ctx.restore();
      ctx.save(); rr(ctx, x + 0.5, y0 + 0.5, pw - 1, ph - 1, 5); ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
      x += step;
    });
    // 数字（右下）
    const nx = W - M, items2 = [[stats.rated, "作品に星"], [stats.wished, "作品を見たい"]];
    ctx.textAlign = "right";
    items2.forEach(([n, lab], k) => { const yy = 470 + k * 96;
      ctx.fillStyle = "#eceae6"; ctx.font = `800 64px ${SERIF}`; ctx.fillText(String(n), nx - 150, yy);
      ctx.fillStyle = "#a9adb5"; ctx.font = `600 20px ${SANS}`; ctx.textAlign = "left"; ctx.fillText(lab, nx - 138, yy - 4); ctx.textAlign = "right"; });
    if (ty.genres.length) { ctx.fillStyle = "#858a94"; ctx.font = `500 18px ${SANS}`; ctx.fillText("好きなジャンル  " + ty.genres.join(" ・ "), nx, 405); }
    ctx.fillStyle = "#6f747e"; ctx.font = `400 13px ${SANS}`;
    ctx.fillText("画像・作品情報：TMDb（This product uses the TMDB API but is not endorsed or certified by TMDB.）", nx, H - 26); ctx.textAlign = "left";
  }

  // 4) 終わり：終わりのイベント、好みのタイプ、共有カード、「見たい」の一覧
  async function finish(reason) {
    closeDetail();
    S.outcome(base(), `end-${user}-${session}-${page}`, { page, consent: 1 });
    S.flush();
    ["onboard", "rec"].forEach((s) => $(s).classList.add("hide")); $("thanks").classList.remove("hide");
    $("finishTop").classList.add("hide"); setProgress("完了", 1);
    const ty = myType(); $("typeName").textContent = ty.name; $("typeLine").textContent = ty.line + (ty.genres.length ? `（好きなジャンル：${ty.genres.join("・")}）` : "");
    const list = [...wished].map((id) => byId[id]).filter(Boolean);
    const picks = (list.length ? list : lastUpper.map((id) => byId[id]).filter(Boolean)).slice(0, 5);
    await drawShare(ty, picks, { rated: nRated(), wished: list.length });
    const box = $("wishSummary"); box.innerHTML = "";
    if (reason === "exhausted") box.appendChild(el("p", "lead", "おすすめできる作品が尽きました。"));
    if (list.length) {
      const sh = el("div", "sh"); sh.appendChild(el("h2", "", "見たいに入れた作品")); sh.appendChild(el("span", "", `${list.length} 作品`)); box.appendChild(sh);
      const g = el("div", "wlist"); list.forEach((i) => g.appendChild(card(i, { wish: true }))); box.appendChild(g);
    }
    const text = `アニメの好みのタイプは「${ty.name}」でした。次に見たいのは ${picks.slice(0, 3).map((i) => "『" + i.title + "』").join("")}`;
    const mark = (how) => S.outcome(base(), `share-${user}-${session}-${how}`, { page, consent: 1 });
    $("shareX").onclick = () => { mark("x"); window.open("https://twitter.com/intent/tweet?" + new URLSearchParams({ text, url: shareUrl(), hashtags: "アニメの次の一本" }), "_blank", "noopener"); };
    $("shareSave").onclick = () => { mark("save"); try { $("share").toBlob((b) => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "anime_type.png"; a.click(); }); } catch (e) { alert("画像を作れませんでした。画面を長押しして保存してください。"); } };
    try {
      $("share").toBlob((b) => {
        const f = b && new File([b], "anime_type.png", { type: "image/png" });
        if (f && navigator.canShare && navigator.canShare({ files: [f] })) {
          $("shareNative").classList.remove("hide");
          $("shareNative").onclick = () => { mark("native"); navigator.share({ files: [f], text, url: shareUrl() }).catch(() => {}); };
        }
      });
    } catch (e) { /* 画像が読めないときは共有ボタンだけ */ }
    window.scrollTo(0, 0);
  }

  $("modeBadge").textContent = mode === "test" ? "テスト（記録は解析に使いません）" : "";
  $("modeBadge").classList.toggle("hide", mode !== "test");
  $("contact").textContent = SITE.contact; $("study").textContent = SITE.studyName; $("pageGoal").textContent = PAGE_GOAL;
  $("age").onchange = () => { $("agree").disabled = !$("age").checked; };
  $("start").onclick = () => { $("consentBox").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); };
  $("agree").onclick = () => {
    if (!$("age").checked) return;
    localStorage.setItem("anime_rec_consent", "1");
    S.outcome(base(), `consent-${user}`, { consent: 1 });
    $("consent").classList.add("hide"); $("onboard").classList.remove("hide"); logTransfer(); setupFirstQ(); onboarding(); window.scrollTo(0, 0);
  };
  // 再訪：同意済みなら同意の画面を飛ばす。星が 5 作品以上あれば、前回の星を引き継いでおすすめの続きから（見た作品は出さない）。
  if (localStorage.getItem("anime_rec_consent") === "1" && $("age")) {
    $("consent").classList.add("hide");
    setTimeout(() => { logTransfer(); setupFirstQ(); }, 0);
    if (nRated() >= MIN_RATED) {
      $("rec").classList.remove("hide"); $("finishTop").classList.remove("hide");
      $("welcome") && ($("welcome").textContent = `おかえりなさい。前回の続きからどうぞ（星 ${nRated()} 作品）`);
      $("welcome") && $("welcome").classList.remove("hide");
      recommend();
    } else { $("onboard").classList.remove("hide"); onboarding(); }
  }
  $("moreOnboard").onclick = () => addOnboard(10);
  $("toRec").onclick = () => { $("onboard").classList.add("hide"); $("rec").classList.remove("hide"); $("finishTop").classList.remove("hide"); recommend(); };
  $("more").onclick = recommend;
  $("finishTop").onclick = () => finish("user");
  $("finishBottom").onclick = () => finish("user");
  $("continue").onclick = () => {
    S.outcome(base(), `continue-${user}-${session}-${page}`, { page, consent: 1 });
    $("thanks").classList.add("hide"); $("rec").classList.remove("hide"); $("finishTop").classList.remove("hide"); recommend();
  };
  function withdraw() {
    if (!confirm("この端末の記録の削除を依頼し、参加をやめます。よろしいですか？")) return;
    S.withdraw(base()); S.flush().then(() => {
      // 番号・訪問の回数も消す（監査 F-2）。もう一度参加するときは新しい番号になり、取り消した番号の行と混ざらない。
      // 送信の待ち行列は消さない（取り消しの依頼そのものが未送信なら、次の訪問で送るため）。
      ["anime_rec_ratings_v4", "anime_rec_shown_v4", "anime_rec_wished_v4", "anime_rec_consent", "anime_rec_all_v2",
       "anime_rec_user", "anime_rec_visits", "anime_rec_book_v1", "anime_rec_firstq", "anime_rec_xfer_pending"].forEach((k) => localStorage.removeItem(k));
      document.body.innerHTML = "<main style='padding:80px 16px;max-width:640px'><h1>参加を取り消しました</h1><p class='lead'>記録の削除を依頼しました。ご協力ありがとうございました。</p></main>";
    });
  }
  // 引き継ぎの記録：同意のあとに 1 行（row_id の頭が transfer-）。解析では、この user_hash が端末をまたいだと分かる
  function logTransfer() {
    if (localStorage.getItem("anime_rec_xfer_pending") !== "1") return;
    localStorage.removeItem("anime_rec_xfer_pending");
    S.outcome(base(), `transfer-${user}-${session}`, { page, consent: 1 });
  }
  // 1 タップの任意の質問（初回の訪問だけ。row_id の頭が selfreport-first- / selfreport-other-）。答えなくても先に進める
  function setupFirstQ() {
    const box = $("firstQ"); if (!box) return;
    if (visitNo !== 1 || localStorage.getItem("anime_rec_firstq")) return;
    box.classList.remove("hide");
    box.querySelectorAll("button").forEach((b) => { b.onclick = () => {
      const a = b.dataset.a === "other" ? "other" : "first";
      localStorage.setItem("anime_rec_firstq", a);
      S.outcome(base(), `selfreport-${a}-${user}-${session}`, { page, consent: 1 });
      box.innerHTML = ""; box.appendChild(el("span", "done", "ありがとうございます。"));
    }; });
  }
  function transferLink() {
    const d = { u: user, n: visitNo, c: localStorage.getItem("anime_rec_consent") === "1" ? 1 : 0, r: ratings, w: [...wished], s: [...shown], b: [...bookRead] };
    const k = btoa(unescape(encodeURIComponent(JSON.stringify(d)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return location.origin + location.pathname + location.search + "#k=" + k;
  }
  function showTransfer(boxId) {
    const box = $(boxId); if (!box) return;
    const url = transferLink();
    box.innerHTML = "";
    box.appendChild(el("div", "", "このリンクを別の端末（またはブラウザ）で開くと、いまの星と見たいを引き継いで、同じ人として続けられます。名前やメールは使いません。リンクを知っている人は誰でも続きを開けるので、人には渡さないでください。"));
    const inp = el("input"); inp.readOnly = true; inp.value = url; inp.setAttribute("aria-label", "引き継ぎリンク"); inp.onfocus = () => inp.select(); box.appendChild(inp);
    const btn = el("button", "", "リンクをコピー"); btn.onclick = () => {
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => { btn.textContent = "コピーしました"; }, () => { inp.focus(); inp.select(); });
    };
    box.appendChild(btn); box.classList.remove("hide");
  }
  $("xfer") && ($("xfer").onclick = () => showTransfer("xferBox"));
  $("xfer2") && ($("xfer2").onclick = () => showTransfer("xferBox2"));
  $("withdraw").onclick = withdraw; $("withdraw2").onclick = withdraw;
  $("csv").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([window.AnimeStorage.toCsv(S.all())], { type: "text/csv" })); a.download = "anime_rec_events.csv"; a.click(); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") S.flush(); });
  window.addEventListener("pagehide", () => S.flush());   // iOS の Safari で閉じるとき
  setInterval(() => S.flush(), 30000);
  window.__animeStore = S;
})();
