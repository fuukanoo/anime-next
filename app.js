/* アニメの次の一本 v0.6.2（再訪のホームは Letterboxd のホーム＋ Netflix の「続きを見る」の構造。HOME_REDESIGN_SPEC_ja.md）。v0.6（マイリスト・星の後からの修正・「なぜおすすめ？」・小さな返事。設計は DESIGN_v06_ja.md。v0.5 は Letterboxd の構造、v0.6 の手触りは Duolingo）。
 * v0.6 の記録：マイリスト（と検索・完了画面）での星・見たい・原作の変更は row_id の頭が mylist- / book1-mylist- / book0-mylist-、page = -1
 * （page 0 の最初の評点、page ≥ 1 の推薦への反応と混ざらない）。自由記述のメモは localStorage だけに置き、S（送信・CSV）には一切渡さない。
 * 「なぜおすすめ？」は星と作品の特徴だけから、どの段の札にも同じ規則で出す（段・探索・スコアの順位は使わない）。
 * 記録の意味は v0.2〜v0.4.1 と同じ：表示 1 候補 = impression 1 行（出さない候補も）、反応は outcome を row_id で結ぶ。
 * 段の決め方・探索の確率・並びの無作為化は logger.js のまま（研究の要なので変えない）。v0.5 の飾り（入口の背景の選び方など）は
 * rng を使わず Math.random を使う（rng の列を v0.4.1 と同じに保つ）。
 * 記録：詳細を開いた（click=1）、見たい（watchlist）、星（rating）、終わり（row_id=end-…）、続ける（continue-…）、共有（share-…）。 */
(function () {
  // 端末の記録が使えないとき（プライベートモード・容量・拒否）も止まらないよう、使えなければメモリの代わりを使う（監査 M-1）
  // v0.6.1：localStorage → sessionStorage → メモリ の順に代わりを使い、どれになったかを storageKind に持つ（EDGE_CASES_ja.md E-30〜E-32）
  let storageKind = "local";
  const rawStore = (() => {
    const probe = (get) => { const s = get(), k = "__anime_rec_probe"; s.setItem(k, "1"); s.removeItem(k); return s; };
    try { return probe(() => window.localStorage); } catch (e) { /* 次へ */ }
    try { const s = probe(() => window.sessionStorage); storageKind = "session"; return s; } catch (e) { /* 次へ */ }
    storageKind = "memory"; const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } };
  })();
  let storeFailShown = false;
  function storeWarn(msg) { const b = document.getElementById("storeWarn"); if (b) { b.textContent = msg; b.classList.remove("hide"); } }
  // 送信の層（S）には素の保存先を渡す（書き込みの失敗を検知して、未送信をメモリに残すため）。アプリ本体の読み書きは、失敗しても画面を止めない
  const localStorage = {
    getItem: (k) => { try { return rawStore.getItem(k); } catch (e) { return null; } },
    setItem: (k, v) => { try { rawStore.setItem(k, v); } catch (e) { if (!storeFailShown) { storeFailShown = true; storeWarn("この端末の保存容量がいっぱいです。途中経過が残らないかもしれません。"); } } },
    removeItem: (k) => { try { rawStore.removeItem(k); } catch (e) { /* 無視 */ } },
  };
  if (storageKind !== "local") storeWarn(storageKind === "session" ? "この環境では端末に記録を残せません。タブを閉じると最初からになります（通常のブラウザなら続きから再開できます）。" : "この環境では端末に記録を残せません。画面を閉じると最初からになります（通常のブラウザでお試しください）。");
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
        if (d.m && typeof d.m === "object") {   // 自分用のメモ（長すぎないときだけリンクに入っている）。文字列・200 字までに整えて取り込む
          const mm = {}; Object.keys(d.m).forEach((k) => { if (/^[\w-]{1,40}$/.test(k) && typeof d.m[k] === "string") mm[k] = d.m[k].slice(0, 200); });
          localStorage.setItem("anime_rec_memo_v1", JSON.stringify(mm));
        }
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
  // v0.6.1：訪問・session は「再読み込みでは増えない」。同じタブ（sessionStorage）で、前回の操作から 30 分以内・同じ版なら同じ session を続ける
  // （t・page は続きから）。それ以外（タブを閉じた・30 分以上あいた・版が変わった）は新しい訪問・新しい session。EDGE_CASES_ja.md E-04・E-09・E-42
  const safeJson = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || "{}"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; } };
  const FLOW_KEY = "anime_rec_flow_v1", SESSION_GAP_MS = 30 * 60 * 1000;
  const newSessionId = (v) => "v" + v + "-" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
  const sessGet = () => { try { return JSON.parse(window.sessionStorage.getItem("anime_rec_sess") || "null"); } catch (e) { return null; } };
  const sessSet = (o) => { try { window.sessionStorage.setItem("anime_rec_sess", JSON.stringify(o)); } catch (e) { /* 無視 */ } };
  const flow0 = (() => { const f = safeJson(FLOW_KEY); return f.u === user ? f : {}; })();
  let lastActive = Date.now();
  let session, visitNo, page = 0, t = 0;
  (function initSession() {
    const ss = sessGet();
    if (ss && ss.id && flow0.session === ss.id && flow0.version === CFG.version && flow0.ended !== true && Date.now() - (flow0.lastTs || 0) < SESSION_GAP_MS) {
      session = ss.id; visitNo = ss.v | 0 || 1; page = flow0.page | 0; t = flow0.t | 0; return;
    }
    visitNo = (parseInt(localStorage.getItem("anime_rec_visits") || "0", 10) || 0) + 1;
    localStorage.setItem("anime_rec_visits", String(visitNo));
    session = newSessionId(visitNo); sessSet({ id: session, v: visitNo });
    page = flow0.ended === false ? flow0.page | 0 : 0;   // 前回おすすめの途中で離れたなら、頁の番号は続きから（完了していれば 1 から）
  })();
  const flowState = { ended: flow0.ended === true, lastPage: flow0.lastPage || null };
  function saveFlow() {
    localStorage.setItem(FLOW_KEY, JSON.stringify({ u: user, session, version: CFG.version, page, t, lastTs: lastActive, ended: flowState.ended, lastPage: flowState.lastPage }));
  }
  function rollSession() {   // 30 分以上あけて同じ画面に戻ったとき：新しい訪問として数える
    visitNo = (parseInt(localStorage.getItem("anime_rec_visits") || "0", 10) || 0) + 1;
    localStorage.setItem("anime_rec_visits", String(visitNo));
    session = newSessionId(visitNo); sessSet({ id: session, v: visitNo }); t = 0; saveFlow();
  }
  const seed = (parseInt(user.slice(0, 8), 16) ^ Date.now()) >>> 0;
  const rng = L.makeRng(seed);
  const S = window.AnimeStorage.makeStore({ storage: rawStore, fetchFn: fetch.bind(window), endpoint: () => SITE.endpoint,
    mode, flushEvery: CFG.flushEvery, configVersion: CFG.version });
  const qs = new URLSearchParams(location.search);
  const src = (qs.get("src") || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 20);
  const ruleVersion = qs.get("cohort") === "pilot" ? 0 : CFG.ruleVersion;
  const base = () => ({ user_hash: user, session, rule_version: ruleVersion, seed, src });
  const safeArr = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  const ratings = safeJson("anime_rec_ratings_v4");
  const shown = new Set(safeArr("anime_rec_shown_v4"));
  const wished = new Set(safeArr("anime_rec_wished_v4"));
  const bookRead = new Set(safeArr("anime_rec_book_v1"));   // 原作（漫画・小説）で読んだ作品（v0.5.2）
  const memos = safeJson("anime_rec_memo_v1");   // 自分用のメモ { 作品の番号: 文字列 }。この端末の localStorage だけ。S（送信の層）・CSV には絶対に渡さない（v0.6）
  const tsMap = safeJson("anime_rec_ts_v1");     // 最後に触った時刻（マイリストの並び用。端末の中だけ）
  let onboardPool = [], onboardShown = 0, lastUpper = [], recRendered = false;

  // 多タブ（監査 I-3）：別のタブが保存したら、このタブの星・表示済み・見たいをその最新の全体に合わせる（後から保存したタブが先の評価を消さない）
  function applyKey(key, newValue) {
    const e = { key, newValue };
    try {
      if (e.key === "anime_rec_ratings_v4" && e.newValue) { const r = JSON.parse(e.newValue); Object.keys(ratings).forEach((k) => { if (!(k in r)) delete ratings[k]; }); Object.assign(ratings, r); }
      if (e.key === "anime_rec_shown_v4" && e.newValue) JSON.parse(e.newValue).forEach((x) => shown.add(x));
      if (e.key === "anime_rec_book_v1" && e.newValue) { bookRead.clear(); JSON.parse(e.newValue).forEach((x) => bookRead.add(x)); }
      if (e.key === "anime_rec_wished_v4" && e.newValue) { wished.clear(); JSON.parse(e.newValue).forEach((x) => wished.add(x)); }
      if (e.key === "anime_rec_memo_v1" && e.newValue) { Object.keys(memos).forEach((k) => delete memos[k]); Object.assign(memos, JSON.parse(e.newValue)); }
      if (e.key === "anime_rec_ts_v1" && e.newValue) Object.assign(tsMap, JSON.parse(e.newValue));
      updateBadge(); homeRefresh();
    } catch (err) { /* 壊れた値は無視 */ }
  }
  window.addEventListener("storage", (e) => applyKey(e.key, e.newValue));
  // 戻る・進むで bfcache から復元されたとき：止まっていた間に別のタブが保存した内容に合わせる
  function resync() { ["anime_rec_ratings_v4", "anime_rec_shown_v4", "anime_rec_book_v1", "anime_rec_wished_v4", "anime_rec_memo_v1", "anime_rec_ts_v1"].forEach((k) => { const v = localStorage.getItem(k); if (v) applyKey(k, v); }); }
  function saveLocal() {
    localStorage.setItem("anime_rec_ratings_v4", JSON.stringify(ratings));
    localStorage.setItem("anime_rec_shown_v4", JSON.stringify([...shown]));
    localStorage.setItem("anime_rec_wished_v4", JSON.stringify([...wished]));
    localStorage.setItem("anime_rec_book_v1", JSON.stringify([...bookRead]));
    localStorage.setItem("anime_rec_memo_v1", JSON.stringify(memos));
    localStorage.setItem("anime_rec_ts_v1", JSON.stringify(tsMap));
  }
  const nRated = () => Object.values(ratings).filter((r) => r >= 1).length;
  const genres = (i) => G.labels(i.genres).slice(0, 2);
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  const metaText = (i) => [i.year ? `${i.year}` : "", i.kind === "movie" ? "映画" : "TV", genres(i).join("・")].filter(Boolean).join(" ・ ");
  const SVGNS = "http://www.w3.org/2000/svg";
  function icon(name, cls) { const s = document.createElementNS(SVGNS, "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); if (cls) s.setAttribute("class", cls);
    const u = document.createElementNS(SVGNS, "use"); u.setAttribute("href", "#i-" + name); s.appendChild(u); return s; }
  const pop = (e, delay) => { e.classList.remove("pop"); e.style.animationDelay = delay ? delay + "ms" : ""; void e.offsetWidth; e.classList.add("pop"); };
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* 対応しない端末 */ } };
  const repaintItem = (id) => document.querySelectorAll(`[data-item="${id}"]`).forEach((x) => x.__paint && x.__paint());
  const touch = (id) => { tsMap[id] = Date.now(); };
  // 連打よけ：同じ操作（同じ作品の同じ星・見たい・原作）が 450ms 以内にもう一度来たら無視する。ダブルタップで意図せず星が外れる／見たいが戻るのを防ぐ（EDGE_CASES_ja.md E-17・E-18）。
  // 故意に外すときの 2 回目は 450ms より後なので通る。「元に戻す」は別の経路。
  const lastTap = {};
  const dbl = (key, ms) => { const n = Date.now(); if (lastTap[key] && n - lastTap[key] < (ms || 450)) return true; lastTap[key] = n; return false; };
  // 下から出る短い知らせ（飾り。研究の記録とは無関係）。undo があれば「元に戻す」を 1 タップで
  function toast(msg, o) {
    o = o || {}; const box = $("toasts"), tt = el("div", "toast"); tt.appendChild(el("span", "", msg));
    const close = () => { tt.classList.add("out"); setTimeout(() => tt.remove(), 230); };
    if (o.undo) { const b = el("button", "", "元に戻す"); b.onclick = () => { o.undo(); tt.remove(); }; tt.appendChild(b); }
    if (o.action) { const b = el("button", "", o.action[0]); b.onclick = () => { o.action[1](); tt.remove(); }; tt.appendChild(b); }
    box.appendChild(tt); while (box.children.length > 2) box.firstChild.remove();
    setTimeout(close, o.ms || 3400);
  }
  // 小さな紙吹雪（飾りなので Math.random。logger の rng は使わない）。動きを減らす設定のときは出さない
  function burst(node, n) {
    if (reduced() || !node || !node.getBoundingClientRect) return;
    const r = node.getBoundingClientRect(), box = el("div", "confetti"); box.style.left = (r.left + r.width / 2) + "px"; box.style.top = (r.top + r.height / 2) + "px";
    const cols = ["#f4b740", "#ff6b47", "#eceae6", "#7bd0a6", "#6aa8ff"];
    for (let k = 0; k < (n || 14); k++) {
      const p = el("i"); p.style.background = cols[k % cols.length]; box.appendChild(p);
      const a = Math.random() * Math.PI * 2, d = 40 + Math.random() * 60;
      p.animate([{ transform: "translate(0,0) rotate(0)", opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d - 24}px) rotate(${Math.random() * 540}deg)`, opacity: 0 }],
        { duration: 650 + Math.random() * 250, easing: "cubic-bezier(.2,.8,.2,1)", fill: "forwards" });
    }
    document.body.appendChild(box); setTimeout(() => box.remove(), 1000);
  }
  const wantCount = () => [...wished].filter((id) => byId[id] && !(ratings[id] >= 1)).length;
  function updateBadge(bump) {
    const n = wantCount(), b = $("mylistBadge"); if (!b) return;
    b.textContent = n; b.classList.toggle("zero", n === 0); $("mylistBtn").setAttribute("aria-label", `マイリスト（見たい ${n} 作品）`);
    if (bump) { b.classList.remove("bump"); void b.offsetWidth; b.classList.add("bump"); }
  }
  const fired = new Set();
  function milestone(n, node) {   // 星の数の節目（急かさない短い声かけだけ）
    if (n === MIN_RATED && !fired.has("5")) { fired.add("5"); burst(node, 18); buzz([12, 40, 12]); toast("準備 OK！おすすめに進めます"); }
    else if (n === 10 && !fired.has("10")) { fired.add("10"); burst(node, 18); toast("10 作品！好みがはっきりしてきました"); }
    else if (n === 20 && !fired.has("20")) { fired.add("20"); burst(node, 22); toast("20 作品、すごい！"); }
  }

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
  function toggleWish(id, onToggle, silent) {
    if (!silent && dbl("w:" + id)) return;
    wished.has(id) ? wished.delete(id) : wished.add(id); touch(id); saveLocal();
    repaintItem(id); updateBadge(true); buzz(8);
    onToggle && onToggle(wished.has(id));
    if (silent) return;
    const nm = byId[id] ? `『${byId[id].title.length > 12 ? byId[id].title.slice(0, 12) + "…" : byId[id].title}』` : "";
    if (wished.has(id)) toast(`マイリストに追加 ${nm}`, { action: ["見る", () => openMylist("want")] });
    else toast("マイリストから外しました", { undo: () => toggleWish(id, onToggle, true) });
  }
  function poster(i, opts) {
    const p = el("div", "poster"); p.dataset.item = i.id;
    if (i.poster) p.appendChild(img(i.poster, i.title, p)); else { p.classList.add("ok"); p.appendChild(el("span", "cap", i.title)); }
    if (opts.tag) p.appendChild(el("span", "tag", opts.tag));
    if (opts.wish && !opts.noHeart) p.appendChild(heart(i.id, opts.onWish));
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
      b.onclick = (e) => { e.stopPropagation(); if (dbl("s:" + id + ":" + v)) return; const prev = ratings[id] >= 1 ? ratings[id] : null; ratings[id] = prev === v ? null : v; touch(id); saveLocal();
        repaintItem(id); onPick && onPick(ratings[id]); updateBadge();
        if (ratings[id] >= 1) {   // 押した星まで順に灯る。5 つ目は紙吹雪
          [...w.querySelectorAll("button")].forEach((bt, k) => { if (k < v) pop(bt, k * 45); });
          buzz(v === 5 ? [10, 30, 14] : 8); if (v === 5) burst(b, 12);
          milestone(nRated(), b);
        } else {
          buzz(6);
          toast("星を外しました", { undo: () => { ratings[id] = prev; touch(id); saveLocal(); repaintItem(id); onPick && onPick(prev); updateBadge(); } });
        } };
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
    b.onclick = (e) => { e.stopPropagation(); if (dbl("b:" + i.id)) return; bookRead.has(i.id) ? bookRead.delete(i.id) : bookRead.add(i.id); saveLocal();
      touch(i.id); saveLocal(); document.querySelectorAll(`.book[data-item="${i.id}"]`).forEach((x) => x.__paint && x.__paint()); onBook && onBook(bookRead.has(i.id)); pop(b); buzz(8);
      if (bookRead.has(i.id)) toast("原作で読んだ、に追加"); };
    b.__paint = paint; paint(); return b;
  }
  // 「なぜおすすめ？」：短い版（札）と長い版（詳細）。reason は R.reason の返り値。どの段の札にも同じ形で出す
  const shortT = (t, n) => (t.length > n ? t.slice(0, n) + "…" : t);
  function whyEl(r) {
    const w = el("div", "why"), tx = el("span", "tx");
    if (r.kind === "like") {
      const ref = byId[r.refs[0].id], th = el("span", "th"); th.setAttribute("aria-hidden", "true");
      if (ref.poster) th.appendChild(img(ref.poster, "", th)); w.appendChild(th);
      tx.appendChild(el("b", "", "★" + r.refs[0].rating)); tx.appendChild(document.createTextNode(`『${shortT(ref.title, 7)}』と同じ${G.label(r.genre)}`));
      w.title = `星${r.refs[0].rating}の『${ref.title}』と同じ ${G.label(r.genre)}`;
    } else {
      w.classList.add("chip");
      tx.textContent = r.kind === "genre" ? `${G.label(r.genre)}が好みに近い` : r.kind === "popular" ? "いま人気" : r.kind === "rated" ? "評価が高い" : "新しい出会い";
    }
    w.appendChild(tx); return w;
  }
  function whyFull(r) {
    if (r.kind === "like") return `星をつけた ${r.refs.map((x) => `『${byId[x.id].title}』（★${x.rating}）`).join("")} と、「${G.label(r.genre)}」が共通しています。`;
    if (r.kind === "genre") return `あなたの星から、「${G.label(r.genre)}」が好みに近そうです。`;
    if (r.kind === "popular") return "いま見ている人が多い作品です。";
    if (r.kind === "rated") return "TMDb の評価が高い作品です。";
    return "まだ出会っていないタイプの作品です。";
  }
  function card(i, opts) {
    const c = el("div", "card");
    c.appendChild(poster(i, opts));
    c.appendChild(el("div", "title", i.title));
    c.appendChild(el("div", "meta", metaText(i)));
    if (opts.reason) c.appendChild(whyEl(opts.reason));
    c.appendChild(stars(i.id, opts.onRate));
    if (opts.memo) {   // マイリストの札：自分用メモの先頭（この端末だけ）
      const m = el("div", "memoLine"); m.dataset.item = i.id; m.appendChild(icon("pen")); const sp = el("span"); m.appendChild(sp);
      m.__paint = () => { const v = memos[i.id] || ""; sp.textContent = v; m.classList.toggle("hide", !v); }; m.__paint(); c.appendChild(m);
    }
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
  let lastFocus = null, sheetPushed = false, skipPop = 0;
  function openDetail(i, opts) {
    opts.onOpen && opts.onOpen();
    // 戻る（Android の戻るキー・iOS の左端スワイプ）で、サイトを出ずに詳細の板だけ閉じる（EDGE_CASES_ja.md E-12）
    if (!sheetPushed) { try { history.pushState({ sheet: 1 }, ""); sheetPushed = true; } catch (e) { /* 無視 */ } }
    lastFocus = document.activeElement;
    const d = $("det"); d.innerHTML = ""; d.scrollTop = 0; d.style.transform = ""; d.style.setProperty("--tint", "40,44,52");
    d.appendChild(el("div", "grab"));
    const x = el("button", "x"); x.appendChild(icon("x")); x.setAttribute("aria-label", "閉じる"); x.onclick = () => closeDetail(); d.appendChild(x);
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
    const rate = el("div", "rate"), re = el("span", "eyebrow", "見たことがあれば、星を"), sm = el("span", "seen"); sm.dataset.item = i.id;
    sm.__paint = () => { sm.textContent = ratings[i.id] >= 1 ? "見た ✓" : ""; }; sm.__paint(); re.appendChild(sm);
    rate.appendChild(re); rate.appendChild(stars(i.id, opts.onRate)); panel.appendChild(rate);
    body.appendChild(panel);
    if (opts.reason) body.appendChild(el("p", "whyFull", whyFull(opts.reason)));
    // 自分用メモ：端末の localStorage だけ。送信・CSV には入らない
    const mm = el("div", "memo"), ml = el("label", "eyebrow"); ml.appendChild(icon("pen")); ml.appendChild(document.createTextNode("メモ（この端末にだけ保存・送信されません）"));
    const ta = el("textarea"); ta.maxLength = 200; ta.rows = 2; ta.placeholder = "感想をひとこと（自分用）"; ta.value = memos[i.id] || ""; ta.setAttribute("aria-label", `${i.title} の自分用メモ`);
    let tm = null; ta.oninput = () => { const v = ta.value.trim(); if (v) memos[i.id] = ta.value.slice(0, 200); else delete memos[i.id]; touch(i.id); clearTimeout(tm); tm = setTimeout(() => { saveLocal(); repaintItem(i.id); }, 250); };
    ta.onblur = () => { clearTimeout(tm); saveLocal(); repaintItem(i.id); };
    mm.appendChild(ml); mm.appendChild(ta); body.appendChild(mm);
    body.appendChild(el("p", "ov", i.overview || "あらすじはまだ登録されていません。"));
    const s = el("p", "src"); const a = el("a", "", "TMDb で詳しく見る ↗"); a.href = i.page; a.target = "_blank"; a.rel = "noopener"; s.appendChild(a); body.appendChild(s);
    d.appendChild(body);
    const m = $("modal"); m.classList.remove("hide", "out"); document.documentElement.classList.add("lock");
    setTimeout(() => x.focus({ preventScroll: true }), 30);
  }
  function closeDetail(fromPop) {
    const m = $("modal"); if (m.classList.contains("hide")) return;
    if (sheetPushed) { sheetPushed = false; if (fromPop !== true) { skipPop += 1; try { history.back(); } catch (e) { skipPop -= 1; } } }
    document.documentElement.classList.remove("lock");
    const done = () => { m.classList.add("hide"); m.classList.remove("out"); $("det").style.transform = ""; };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) done(); else { m.classList.add("out"); setTimeout(done, 210); }
    lastFocus && lastFocus.focus && lastFocus.focus({ preventScroll: true });
    if (homeDirty) setTimeout(homeRefresh, 240);   // ホームから開いた詳細で星・見たいを変えたら、板が閉じてからホームを描き直す
  }
  $("modal").onclick = (e) => { if (e.target.id === "modal") closeDetail(); };
  window.addEventListener("popstate", () => { if (skipPop > 0) { skipPop -= 1; return; } if (sheetPushed) closeDetail(true); });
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

  // 画面の切り替え（v0.6）。マイリストはどの画面からでも開け、閉じると元の画面（と、その位置）に戻る
  const VIEWS = ["consent", "home", "onboard", "rec", "thanks", "mylist"];
  let cur = "consent", prevView = null; const scrollPos = {};
  function showView(v) {
    if (cur === v) return;
    scrollPos[cur] = window.scrollY; if (v === "mylist") prevView = cur;
    VIEWS.forEach((x) => $(x).classList.toggle("hide", x !== v)); cur = v;
    $("mylistBtn").classList.toggle("hide", v === "consent"); $("mylistBtn").classList.toggle("on", v === "mylist"); $("mylistBtn").setAttribute("aria-pressed", v === "mylist" ? "true" : "false");
    $("finishTop").classList.toggle("hide", v !== "rec");
    if (v === "mylist") window.scrollTo(0, 0); else if (scrollPos[v]) window.scrollTo(0, scrollPos[v]); else window.scrollTo(0, 0);
  }

  // マイリスト：見たい（星のまだない見たい）・見た（星のある作品）・原作で読んだ。変更は row_id の頭 mylist-、page = -1 で記録する
  let mlTab = "want", mlTimer = null;
  const touchedItem = (id) => { shown.add(id); saveLocal(); };   // 自分で触った作品は、あとのおすすめの候補から外す（星・見たいを自分で付けた作品と同じ扱い）
  const mylistOpts = (i) => ({
    wish: true, memo: true,
    onRate: (v) => { touchedItem(i.id); S.outcome(base(), `mylist-${user}-${i.id}`, { item_id: i.id, page: -1, rating: v >= 1 ? v : 0 }); scheduleMylist(i, v >= 1 ? "rate" : "unrate"); },
    onWish: (on) => { touchedItem(i.id); S.outcome(base(), `mylist-${user}-${i.id}`, { item_id: i.id, page: -1, watchlist: on ? 1 : 0 }); scheduleMylist(i, on ? "wish" : "unwish"); },
    onBook: (on) => { touchedItem(i.id); S.outcome(base(), `book${on ? 1 : 0}-mylist-${user}-${i.id}`, { item_id: i.id, page: -1 }); scheduleMylist(i, "book"); },
  });
  const mlIds = (tab) => {
    const ids = tab === "want" ? [...wished].filter((id) => !(ratings[id] >= 1)) : tab === "seen" ? Object.keys(ratings).filter((id) => ratings[id] >= 1) : [...bookRead];
    return ids.filter((id) => byId[id]).sort((a, b) => (tsMap[b] || 0) - (tsMap[a] || 0) || (ratings[b] || 0) - (ratings[a] || 0));
  };
  function scheduleMylist(i, what) {   // 星・見たいを変えたら、少し待ってから並べ直す（札が急に消えて慌てないように）
    if (what === "rate" && wished.has(i.id) && mlTab === "want" && cur === "mylist") toast("見たに移しました");
    homeDirty = true;
    clearTimeout(mlTimer); mlTimer = setTimeout(() => { if (cur === "mylist") renderMylist(); else homeRefresh(); }, 900);
  }
  function renderMylist() {
    const counts = { want: mlIds("want").length, seen: mlIds("seen").length, book: mlIds("book").length };
    document.querySelectorAll("#mylist .seg button").forEach((b) => { b.querySelector("b").textContent = counts[b.dataset.tab]; b.setAttribute("aria-pressed", b.dataset.tab === mlTab ? "true" : "false"); });
    const g = $("mlGrid"); g.innerHTML = "";
    const ids = mlIds(mlTab);
    if (!ids.length) {
      const e = el("div", "empty"); e.appendChild(icon("mark"));
      e.appendChild(el("div", "", mlTab === "want" ? "見たい作品はまだありません。気になる作品のしおりを押すと、ここに集まります" : mlTab === "seen" ? "星をつけた作品がここに並びます。見た作品を上で探して、すぐ記録もできます" : "原作で読んだ作品がここに並びます"));
      const b = el("button", "primary", "おすすめを見る"); b.onclick = goRec; e.appendChild(b); g.appendChild(e);
      g.style.display = "block";
    } else { g.style.display = ""; ids.forEach((id) => g.appendChild(card(byId[id], mylistOpts(byId[id])))); }
    updateBadge();
  }
  function openMylist(tab) {
    if (tab) mlTab = tab; else if (!mlIds(mlTab).length) mlTab = mlIds("want").length ? "want" : mlIds("seen").length ? "seen" : mlTab;
    $("mlSearch").value = ""; $("mlSearchRes").innerHTML = "";
    if (cur !== "mylist") showView("mylist");
    renderMylist();
  }
  function closeMylist() {
    closeDetail(); const to = prevView && prevView !== "mylist" ? prevView : (nRated() >= MIN_RATED ? "home" : "onboard");
    if (to === "home") renderHome(); if (to === "onboard") renderOnboardIfNeeded(); showView(to);
  }
  document.querySelectorAll("#mylist .seg button").forEach((b) => { b.onclick = () => { mlTab = b.dataset.tab; renderMylist(); buzz(6); }; });
  $("mylistBtn").onclick = () => { if (cur === "mylist") closeMylist(); else { closeDetail(); openMylist(); } };
  $("mlBack").onclick = closeMylist;
  // 見た作品をすぐ記録：題名で探して、そのまま星・見たい
  $("mlSearch").oninput = () => {
    const q = $("mlSearch").value.trim().toLowerCase(), box = $("mlSearchRes"); box.innerHTML = ""; if (!q) return;
    const hit = items.filter((i) => i.title.toLowerCase().includes(q) || (i.title_orig || "").toLowerCase().includes(q)).sort((a, b) => (b.votes || 0) - (a.votes || 0)).slice(0, 6);
    if (!hit.length) { box.style.display = "block"; box.appendChild(el("p", "lead", "見つかりませんでした")); return; }
    box.style.display = ""; hit.forEach((i) => box.appendChild(card(i, mylistOpts(i))));
  };
  // 見たいリストを共有（題名だけ。メモは含めない）。記録は share-…-list（page = -1）
  $("mlShare").onclick = () => {
    const ids = mlIds("want").slice(0, 5), n = mlIds("want").length;
    const text = n ? `次に見たいアニメ：${ids.map((id) => "『" + byId[id].title + "』").join("")}${n > 5 ? `ほか ${n - 5} 作品` : ""}` : "アニメの次の一本で、次に見たい作品を探しています";
    S.outcome(base(), `share-${user}-${session}-list`, { page: -1, consent: 1 });
    if (navigator.share) navigator.share({ text, url: shareUrl() }).catch(() => {});
    else (navigator.clipboard ? navigator.clipboard.writeText(text + " " + shareUrl()) : Promise.reject()).then(() => toast("コピーしました"), () => toast("コピーできませんでした"));
  };
  const canRestore = () => { const lp = flowState.lastPage; return !flowState.ended && !!lp && Array.isArray(lp.rows) && lp.rows.length > 0 && lp.page === page && !recRendered; };
  // ===== 再訪のホーム（v0.6.2。HOME_REDESIGN_SPEC_ja.md）=====
  // 出すのは本人が星・見たいを付けた作品だけ。おすすめの候補は出さない（impression を作らない）。ここから開いた詳細での星・見たいの変更は
  // マイリストと同じ記録（mylistOpts：row_id の頭 mylist-、page = -1）。飾りの動きは rng を使わない。
  const GCOL = { "アクション・冒険": "#ff6b47", "SF・ファンタジー": "#7f8cff", "コメディ": "#f4b740", "ドラマ": "#4fb7a3", "恋愛": "#f08bb0", "ミステリー": "#9a7bd8",
    "サスペンス": "#5aa7e8", "犯罪": "#8d99a8", "ホラー": "#c9524a", "ファミリー": "#8fcf6b", "戦争・歴史": "#b89a6a", "音楽": "#e58a3c" };
  const HOME_ROW_MAX = 15;
  let homeDirty = false, tasteSeen = false, tasteIO = null;
  function homeRefresh() {   // ホームの表示中だけ描き直す。詳細の板が開いている間は、閉じるまで待つ
    if (cur !== "home") { homeDirty = false; return; }
    if (!$("modal").classList.contains("hide")) { homeDirty = true; return; }
    renderHome();
  }
  function starLine(v) { const s = el("div", "hs"); s.setAttribute("role", "img"); s.setAttribute("aria-label", `星 ${v}`); for (let k = 0; k < 5; k++) s.appendChild(icon("star", k < v ? "on" : "")); return s; }
  function ghost(name) { const g = el("div", "hGhost"); g.setAttribute("aria-hidden", "true"); g.appendChild(icon(name)); return g; }
  function countUp(node, to, dec) {   // 数字が 0 から上がる（飾り）。動きを減らす設定では最初から最後の値
    const fmt = (v) => v.toFixed(dec || 0);
    if (reduced() || !window.requestAnimationFrame) { node.textContent = fmt(to); return; }
    const t0 = performance.now(), dur = 800;
    const step = (now) => { const k = Math.min(1, (now - t0) / dur); node.textContent = fmt(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    node.textContent = fmt(0); requestAnimationFrame(step);
  }
  function renderHome() {
    homeDirty = false;
    const keep = document.activeElement && $("home").contains(document.activeElement) ? document.activeElement.dataset.item : null;
    const want = mlIds("want"), seen = mlIds("seen");
    // 1 枚目：いちばん新しい「見たい」の作品の場面の画像。見たいがなければ、星の高い「見た」作品の画像だけを敷く
    const hi = want.length ? byId[want[0]] : null;
    const fb = hi || seen.map((id) => byId[id]).filter((i) => i.backdrop).sort((a, b) => ratings[b.id] - ratings[a.id])[0] || null;
    const bd = $("hBd"), bsrc = fb ? (fb.backdrop || fb.poster_lg || fb.poster || "") : "";
    bd.parentElement.classList.toggle("bare", !bsrc);   // 敷く画像がないときは、空の黒い面を作らない
    if (bd.dataset.src !== bsrc) {
      bd.innerHTML = ""; bd.dataset.src = bsrc; bd.classList.toggle("soft", !!fb && !fb.backdrop);
      if (bsrc) { const im = img(bsrc, ""); im.loading = "eager"; if (fb.backdrop) { im.srcset = `${fb.backdrop} 780w, ${fb.backdrop.replace("/w780/", "/w1280/")} 1280w`; im.sizes = "100vw"; } bd.appendChild(im); }
    }
    $("hEye").textContent = hi ? "次はこれ？" : "おかえり";
    $("hTitle").textContent = hi ? hi.title : "次の一本へ。";
    $("hMeta").textContent = hi ? metaText(hi) : "";
    $("hCredit").textContent = hi || !fb ? "" : fb.title;
    const hit = $("hHit"); hit.classList.toggle("hide", !hi);
    if (hi) { hit.dataset.item = hi.id; hit.setAttribute("aria-label", `『${hi.title}』を詳しく見る`); hit.onclick = () => openDetail(hi, mylistOpts(hi)); }
    $("homeCount").textContent = want.length || ""; $("goMylist").setAttribute("aria-label", `マイリスト（見たい ${want.length} 作品）`);
    // おすすめへの帯：途中の頁があれば「前回の続き k 頁目」。左のポスターは本人が高い星をつけた作品（おすすめの候補ではない）
    const resume = canRestore(), lack = Math.max(0, MIN_RATED - nRated());   // 星が足りないとき（ホームで星を外した）は、帯の先は最初の評点（goRec の規則のまま）
    $("bandMain").textContent = lack ? "星をつけよう" : resume ? "前回の続き" : "おすすめの続き";
    const sub = $("bandSub"); sub.innerHTML = "";
    if (lack) { sub.appendChild(icon("star")); sub.appendChild(el("span", "", `あと ${lack} 作品`)); }
    else if (resume) { const pp = el("i", "pips"); for (let k = 1; k <= Math.max(PAGE_GOAL, page); k++) pp.appendChild(el("i", k <= page ? "on" : "")); sub.appendChild(pp); sub.appendChild(el("span", "", `${page} 頁目`)); }
    else { sub.appendChild(icon("star")); sub.appendChild(el("span", "", `${nRated()} 作品から`)); }
    $("goRec").setAttribute("aria-label", lack ? `星をつける（おすすめまで、あと ${lack} 作品）` : resume ? `おすすめへ（前回の続き ${page} 頁目）` : `おすすめの続きへ（星 ${nRated()} 作品から）`);
    const stack = $("bandStack"); stack.innerHTML = "";
    seen.map((id) => byId[id]).filter((i) => i.poster).sort((a, b) => ratings[b.id] - ratings[a.id]).slice(0, 3)
      .forEach((i) => { const p = el("span", "poster"); p.appendChild(img(i.poster, "", p)); stack.appendChild(p); });
    // 横の列：見たい（新しい順、最後に「＋ 探して追加」）と、見た（星をポスターの下に小さく）
    const fill = (boxId, ids, withStars, empty) => {
      const box = $(boxId); box.innerHTML = ""; box.scrollLeft = 0;
      ids.slice(0, HOME_ROW_MAX).forEach((id, k) => {
        const i = byId[id], w = el("div", "hp"); w.style.animationDelay = Math.min(k, 8) * 45 + "ms";
        w.appendChild(poster(i, Object.assign(mylistOpts(i), { noHeart: true })));
        if (withStars) w.appendChild(starLine(ratings[id])); box.appendChild(w);
      });
      return box;
    };
    const addTile = () => { const b = el("button", "hAdd"), pl = el("span", "plus"); pl.appendChild(icon("plus")); b.appendChild(pl); b.appendChild(el("span", "", "探して追加"));
      b.onclick = () => { openMylist("want"); setTimeout(() => { try { $("mlSearch").focus(); } catch (e) { /* 無視 */ } }, 60); }; return b; };
    const wb = fill("hWant", want, false);
    if (!want.length) { wb.appendChild(addTile()); wb.appendChild(ghost("mark")); wb.appendChild(ghost("mark")); } else wb.appendChild(addTile());
    const sb = fill("hSeen", seen, true);
    if (!seen.length) { sb.appendChild(ghost("star-line")); sb.appendChild(ghost("star-line")); sb.appendChild(ghost("star-line")); }
    const allBtn = (id, n, tab) => { const b = $(id); b.textContent = n ? `すべて ${n} →` : ""; b.classList.toggle("hide", !n); b.setAttribute("aria-label", `${tab === "want" ? "見たい" : "見た"}をすべて見る（${n} 作品）`); b.onclick = () => openMylist(tab); };
    allBtn("hWantAll", want.length, "want"); allBtn("hSeenAll", seen.length, "seen");
    renderTaste(seen, want.length);
    updateBadge();
    if (keep) { const f = $("home").querySelector(`[data-item="${keep}"]`); f && f.focus && f.focus({ preventScroll: true }); }
  }
  // 好みの図：タイプの名前（完了画面と同じ決め方）、ジャンルの横棒 3 本（星の合計＝平均×数）、数字 3 つ、星の分布。表示だけで、記録・推薦には使わない
  function renderTaste(seen, nWant) {
    const box = $("hTaste"); box.innerHTML = "";
    const sum = {}, cnt = {}, hist = [0, 0, 0, 0, 0]; let tot = 0;
    seen.forEach((id) => { const r = ratings[id]; tot += r; hist[r - 1] += 1; byId[id].genres.forEach((g) => { sum[g] = (sum[g] || 0) + r; cnt[g] = (cnt[g] || 0) + 1; }); });
    // 棒は星の合計（平均×数）の大きい順に 3 本。ただしタイプの名前のもとになったジャンル（完了画面・共有カードと同じ決め方＝星の平均がいちばん高い）は
    // 必ず 1 本目に置き、印を付ける（名前と棒が食い違って見えないように）。棒の長さはどれも星の合計
    const ty = seen.length ? myType() : null, tg = ty && ty.genres.length && sum[ty.genres[0]] ? ty.genres[0] : null;
    const bySum = Object.keys(sum).sort((a, b) => sum[b] - sum[a] || vocab.indexOf(a) - vocab.indexOf(b));
    const top = (tg ? [tg].concat(bySum.filter((g) => g !== tg)) : bySum).slice(0, 3), smax = Math.max(1, ...top.map((g) => sum[g]));
    const left = el("div"), right = el("div");
    left.appendChild(el("div", "tType", ty ? ty.name : "これから"));
    const bars = el("div", "tBars");
    (top.length ? top : [null, null, null]).forEach((g, k) => {
      const row = el("div", "tBar" + (g && g === tg ? " me" : "")), tl = el("div", "tl"), tr = el("div", "tr"), tf = el("i", "tf");
      tl.appendChild(el("span", "", g ? G.label(g) : "—"));
      if (g) { const v = el("span"); v.appendChild(icon("star")); v.appendChild(document.createTextNode(`${(sum[g] / cnt[g]).toFixed(1)} × ${cnt[g]}`)); v.setAttribute("aria-label", `星の平均 ${(sum[g] / cnt[g]).toFixed(1)}、${cnt[g]} 作品`); tl.appendChild(v); }
      tf.style.setProperty("--w", g ? Math.max(6, Math.round(sum[g] / smax * 100)) + "%" : [56, 38, 24][k] + "%"); row.style.setProperty("--c", g ? (GCOL[g] || "var(--sub)") : "var(--line)");
      tr.appendChild(tf); row.appendChild(tl); row.appendChild(tr); bars.appendChild(row);
    });
    left.appendChild(bars);
    const nums = el("div", "tNums"), cells = [];
    [[seen.length, 0, "見た", null], [nWant, 0, "見たい", null], [seen.length ? tot / seen.length : 0, 1, "平均", "star"]].forEach(([v, dec, lab, ic]) => {
      const d = el("div"), b = el("b", "", ic && !seen.length ? "–" : v.toFixed(dec)), sp = el("span"); if (ic) sp.appendChild(icon(ic)); sp.appendChild(document.createTextNode(lab));
      d.appendChild(b); d.appendChild(sp); nums.appendChild(d); if (!(ic && !seen.length)) cells.push([b, v, dec]);
    });
    right.appendChild(nums);
    const hmax = Math.max(1, ...hist), h = el("div", "tHist"), hl = el("div", "tHistL");
    h.setAttribute("role", "img"); h.setAttribute("aria-label", "星の分布：" + hist.map((n, k) => `星 ${k + 1} が ${n} 作品`).join("、"));
    hist.forEach((n, k) => { const c = el("i", n === hmax && n > 0 ? "top" : ""); c.style.setProperty("--h", Math.round(n / hmax * 100) + "%"); h.appendChild(c);
      const l = el("span"); l.setAttribute("aria-hidden", "true"); for (let j = 0; j <= k; j++) l.appendChild(icon("star")); hl.appendChild(l); });
    right.appendChild(h); right.appendChild(hl);
    box.appendChild(left); box.appendChild(right);
    // 見えたときに棒が伸び、数字が上がる（1 回だけ。描き直しのときは最初から伸びた状態）
    const reveal = () => { tasteSeen = true; box.classList.add("in"); cells.forEach(([b, v, dec]) => countUp(b, v, dec)); };
    if (tasteIO) { tasteIO.disconnect(); tasteIO = null; }
    if (tasteSeen || reduced() || !("IntersectionObserver" in window)) { tasteSeen = true; box.classList.add("in"); }
    else { box.classList.remove("in"); tasteIO = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { tasteIO.disconnect(); tasteIO = null; reveal(); } }, { threshold: 0.3 }); tasteIO.observe(box); }
  }
  function goRec() {
    // 星が 5 作品に満たないのに、マイリストの空の表示などから来たとき：最初の評点に戻す（星 0 のままおすすめを作らない。E-35）
    if (nRated() < MIN_RATED) { closeDetail(); renderOnboardIfNeeded(); showView("onboard"); toast(`おすすめの前に、あと ${MIN_RATED - nRated()} 作品に星を`); return; }
    if (recRendered) { showView("rec"); return; }   // すでにおすすめの画面があるなら、新しい頁は作らずそこへ戻る
    const w = $("welcome");
    // 途中で離れた頁があれば、同じ札のまま再開する（新しい頁・impression は作らない）。なければ新しい頁
    if (restoreLastPage()) {
      showView("rec"); if (w) { w.textContent = `前回の続きです（おすすめ ${page} 頁目。星 ${nRated()} 作品）`; w.classList.remove("hide"); }
      saveFlow(); return;
    }
    showView("rec"); if (w) { w.textContent = `おかえりなさい。前回の続きからどうぞ（星 ${nRated()} 作品）`; w.classList.toggle("hide", visitNo < 2); }
    recommend();
  }
  $("goMylist").onclick = () => openMylist(); $("goRec").onclick = goRec; $("thanksList").onclick = () => openMylist();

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
    // 再訪・再読み込みで、前につけた星・見たい・原作が見えなくなるのを防ぐ：触った作品を先頭に出し、同じ作品が格子に二重に出ないよう除く（rng は使わない。E-02・E-03）
    const prior = items.filter((i) => !freshIds.has(i.id) && (ratings[i.id] >= 1 || wished.has(i.id) || bookRead.has(i.id)));
    if (prior.length) { const ps = new Set(prior.map((i) => i.id)); onboardPool = onboardPool.filter((i) => !ps.has(i.id));
      const list = $("onboardList"); prior.forEach((it) => { shown.add(it.id); list.appendChild(card(it, onboardOpts(it))); }); }
    addOnboard(CFG.onboardingCount); updateOnboard();
    onboardBuilt = true;
  }
  let onboardBuilt = false;
  const renderOnboardIfNeeded = () => { if (!onboardBuilt) onboarding(); };

  // 2) おすすめの 1 頁：候補を採点し、ロガーで段を決め、1 候補 = 1 行で記録。段の中の並びは無作為（位置と段・スコアの交絡を断つ）
  // おすすめの札の描画（新しい頁も、再開した頁も同じ作り）。list = [{ i, rowId, slot }]（上段 → 下段、段の中は pos の順）。impression は作らない
  function paintCards(list, pg, u) {
    const up = $("upperList"), lo = $("lowerList"); up.innerHTML = ""; lo.innerHTML = "";
    list.forEach((d) => {
      const out = (patch) => S.outcome(base(), d.rowId, Object.assign({ item_id: d.i.id, page: pg }, patch));   // click=1 は詳細を開いたときだけ（星・見たいと区別）
      (d.slot === 2 ? up : lo).appendChild(card(d.i, {
        wish: true, tag: d.i.fresh ? "今期" : null, memo: false, reason: R.reason(d.i, ratings, byId, vocab, u, popMax),   // 理由は星と作品の特徴だけから（段・探索・スコアの順位は使わない）。どの段の札にも出す
        onWish: (on) => out({ watchlist: on ? 1 : 0 }),
        onRate: (v) => out({ rating: v >= 1 ? v : 0 }), onOpen: () => out({ click: 1 }),
        onBook: (on) => S.outcome(base(), `book${on ? 1 : 0}-${d.rowId}`, { item_id: d.i.id, page: pg }),
      }));
    });
    $("upperList").parentElement.classList.toggle("hide", !list.some((d) => d.slot === 2));
    $("lowerList").parentElement.classList.toggle("hide", !list.some((d) => d.slot === 1));
    recRendered = true;
    setProgress(`おすすめ ${Math.min(pg, PAGE_GOAL)} / ${PAGE_GOAL}`, pg / PAGE_GOAL);
    const last = pg >= PAGE_GOAL;
    $("more").textContent = last ? "さらに次へ（任意）" : `次のおすすめ ${pg + 1}/${PAGE_GOAL}`;
    $("finishBottom").className = last ? "primary" : "";
    $("more").className = last ? "" : "primary";
    $("recNote").textContent = last ? "おつかれさまでした。「これで終わる」で好みのタイプが見られます" : `見たい ${wished.size} 作品 ・ 星 ${nRated()} 作品`;
  }
  let recAt = 0;
  function recommend() {
    // 連打・二重呼び出しよけ：直前の頁から 0.9 秒以内の呼び出しは無視する（見ていない頁の impression を作らない。EDGE_CASES_ja.md E-19）
    const nowMs = Date.now(); if (nowMs - recAt < 900) return; recAt = nowMs;
    // 同じ session を複製したタブ（「タブを複製」）でも row_id の t が重ならないよう、保存済みの t・page より先へ進める（E-24）
    { const f = safeJson(FLOW_KEY); if (f.u === user && f.session === session) { t = Math.max(t, f.t | 0); page = Math.max(page, f.page | 0); } }
    page += 1; flowState.ended = false;
    const u = R.userVec(ratings, byId, vocab);
    const pool = shuffle(items.filter((i) => i.genres.length && !shown.has(i.id) && !(ratings[i.id] >= 1)).slice(0, CFG.candidatePool));
    if (pool.length < 5) { page -= 1; finish("exhausted"); return; }   // 尽きたときは、表示のない頁の番号を進めない（終わりの行の page は最後に表示した頁）
    const decided = pool.slice(0, CFG.candidatesPerPage).map((i) => {
      const s = +R.score(i, u, vocab, popMax, CFG.rec).toFixed(4); t += 1;   // 記録する値と段を決める値をそろえる（4 桁に丸めてから判定）
      return { i, s, t, ch: L.chooseSlot(s, CFG, rng) };
    });
    const slots = { 1: shuffle(decided.filter((d) => d.ch.slot === 1)), 2: shuffle(decided.filter((d) => d.ch.slot === 2)) };
    decided.forEach((d) => {
      shown.add(d.i.id);
      const pos = d.ch.slot === 0 ? null : slots[d.ch.slot].indexOf(d) + 1;
      const rowId = `${user}-${session}-${d.t}`;
      S.impression(Object.assign(base(), { row_id: rowId, t: d.t, page, item_id: d.i.id, score: d.s, slot_rule: d.ch.slotRule,
        explore: d.ch.explore, slot: d.ch.slot, p_slot: d.ch.pSlot, boundary_k: d.ch.boundaryK, pos }));
      d.rowId = rowId;
    });
    lastUpper = slots[2].map((d) => d.i.id).concat(lastUpper).slice(0, 12);
    const list = slots[2].concat(slots[1]).map((d) => ({ i: d.i, rowId: d.rowId, slot: d.ch.slot }));
    paintCards(list, page, u);
    // 途中で離れても同じ頁を再開できるよう、表示した札（段の中の順）を端末に残す（送信しない。再開しても impression は作らない）
    flowState.lastPage = { page, session, rows: list.map((d) => [d.rowId, d.i.id, d.slot]) };
    saveLocal(); saveFlow(); S.flush(); window.scrollTo(0, 0);
  }
  // 途中で離れた頁を、同じ札のまま作り直す（新しい impression は作らない。反応は元の row_id に結ぶ）。作れなければ false
  function restoreLastPage() {
    const lp = flowState.lastPage; if (flowState.ended || !lp || !Array.isArray(lp.rows) || !lp.rows.length || lp.page !== page) return false;
    const list = lp.rows.map((r) => ({ rowId: r[0], i: byId[r[1]], slot: r[2] })).filter((d) => d.i && /^[\w-]+$/.test(d.rowId || ""));
    if (list.length !== lp.rows.length) return false;
    paintCards(list, lp.page, R.userVec(ratings, byId, vocab)); return true;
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
    if (cur === "thanks") return;   // 連打で終わりの行が二重にできるのを防ぐ
    closeDetail(); flowState.ended = true; saveFlow();
    S.outcome(base(), `end-${user}-${session}-${page}`, { page, consent: 1 });
    S.flush();
    showView("thanks"); setProgress("完了", 1);
    const ty = myType(); $("typeName").textContent = ty.name; $("typeLine").textContent = ty.line + (ty.genres.length ? `（好きなジャンル：${ty.genres.join("・")}）` : "");
    const list = [...wished].map((id) => byId[id]).filter(Boolean);
    const picks = (list.length ? list : lastUpper.map((id) => byId[id]).filter(Boolean)).slice(0, 5);
    await drawShare(ty, picks, { rated: nRated(), wished: list.length });
    const box = $("wishSummary"); box.innerHTML = "";
    $("continue").classList.toggle("hide", reason === "exhausted");   // 尽きたあとに「もう少し」を押しても何も出ないので隠す（E-36）
    if (reason === "exhausted") box.appendChild(el("p", "lead", "おすすめできる作品が尽きました。"));
    else $("continue").classList.remove("hide");
    if (list.length) {
      const sh = el("div", "sh"); sh.appendChild(el("h2", "", "見たいに入れた作品")); sh.appendChild(el("span", "", `${list.length} 作品`)); box.appendChild(sh);
      const g = el("div", "wlist"); list.forEach((i) => g.appendChild(card(i, mylistOpts(i)))); box.appendChild(g);   // v0.6：ここでの星・見たいの変更も mylist-（page = -1）で記録する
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
  $("age").onchange = () => { const on = $("age").checked; $("agree").classList.toggle("off", !on); $("agree").setAttribute("aria-disabled", on ? "false" : "true"); $("agreeHint").textContent = ""; if (on) buzz(8); };
  $("age").onchange();   // ブラウザが再読み込みでチェックだけ復元しても、ボタンの見た目を合わせる（E-05）
  $("agree").onclick = () => {
    if (cur !== "consent") return;   // 連打で同意の行・最初の評点の画面が二重にできるのを防ぐ（E-16）
    if (!$("age").checked) {   // 押せない理由を、揺れと一言で示す
      $("agreeHint").textContent = "先に「18 歳以上で、内容に同意します」にチェックを入れてください";
      const r = $("ageRow"); r.classList.remove("shake"); void r.offsetWidth; r.classList.add("shake"); buzz([20, 40, 20]); return;
    }
    localStorage.setItem("anime_rec_consent", "1");
    S.outcome(base(), `consent-${user}`, { consent: 1 });
    showView("onboard"); logTransfer(); setupFirstQ(); onboarding(); updateBadge();
  };
  // 再訪：同意済みなら同意の画面を飛ばす。星が 5 作品以上あれば、前回の星を引き継いでおすすめの続きから（見た作品は出さない）。
  if (localStorage.getItem("anime_rec_consent") === "1" && $("age")) {
    setTimeout(() => { logTransfer(); setupFirstQ(); }, 0);
    updateBadge();
    // v0.6：星が 5 作品以上の再訪は、マイリストかおすすめかを選ぶ画面から（おすすめを選ぶまで推薦の表示 = impression は作らない）。
    // ?go=mylist（ホーム画面のショートカット用）ならマイリストを直接開く
    if (nRated() >= MIN_RATED) { renderHome(); showView("home"); } else { showView("onboard"); onboarding(); }
    if (qs.get("go") === "mylist") openMylist();
  }
  $("moreOnboard").onclick = () => addOnboard(10);
  $("toRec").onclick = () => { if (cur !== "onboard" || nRated() < MIN_RATED) return; showView("rec"); recommend(); };
  $("more").onclick = recommend;
  $("finishTop").onclick = () => finish("user");
  $("finishBottom").onclick = () => finish("user");
  $("continue").onclick = () => {
    if (cur !== "thanks") return;
    S.outcome(base(), `continue-${user}-${session}-${page}`, { page, consent: 1 });
    showView("rec"); recommend();
  };
  let withdrawn = false;
  function withdraw() {
    if (!confirm("この端末の記録の削除を依頼し、参加をやめます。よろしいですか？")) return;
    S.withdraw(base());
    S.dropWhere((e) => e.user_hash === user && e.kind !== "withdraw");   // この利用者の未送信の行は送らずに捨てる（取り消しの依頼だけ送る）
    S.drain().then(() => {
      // 番号・訪問の回数も消す（監査 F-2）。もう一度参加するときは新しい番号になり、取り消した番号の行と混ざらない。
      // 送信の待ち行列は消さない（取り消しの依頼そのものが未送信なら、次の訪問で送るため）。
      ["anime_rec_ratings_v4", "anime_rec_shown_v4", "anime_rec_wished_v4", "anime_rec_consent", "anime_rec_all_v2",
       "anime_rec_user", "anime_rec_visits", "anime_rec_book_v1", "anime_rec_firstq", "anime_rec_xfer_pending", "anime_rec_memo_v1", "anime_rec_ts_v1", FLOW_KEY].forEach((k) => localStorage.removeItem(k));
      try { window.sessionStorage.removeItem("anime_rec_sess"); } catch (e) { /* 無視 */ }
      withdrawn = true;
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
  let memoOmitted = false;
  function transferLink() {
    const d = { u: user, n: visitNo, c: localStorage.getItem("anime_rec_consent") === "1" ? 1 : 0, r: ratings, w: [...wished], s: [...shown], b: [...bookRead] };
    const mj = JSON.stringify(memos); memoOmitted = false;
    if (mj.length > 2 && mj.length <= 1500) d.m = memos; else if (mj.length > 1500) memoOmitted = true;   // メモはリンクが長くなりすぎないときだけ運ぶ（送信はされない。リンクは自分で渡す）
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
    box.appendChild(btn);
    if (memoOmitted) box.appendChild(el("div", "", "メモが長いため、リンクには入りません（この端末に残ります）。"));
    box.classList.remove("hide");
  }
  $("xfer") && ($("xfer").onclick = () => showTransfer("xferBox"));
  $("xfer2") && ($("xfer2").onclick = () => showTransfer("xferBox2"));
  $("xfer3").onclick = () => showTransfer("xferBox3");
  $("withdraw").onclick = withdraw; $("withdraw2").onclick = withdraw; $("withdraw3").onclick = withdraw;
  $("csv").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([window.AnimeStorage.toCsv(S.all())], { type: "text/csv" })); a.download = "anime_rec_events.csv"; a.click(); };
  // 離脱・復帰まわり（EDGE_CASES_ja.md）：閉じる・隠す・ロックのときに送る＋流れの状態を保存／戻ってきたら未送信を全部送る／オンライン復帰で送る
  const activity = () => { lastActive = Date.now(); };
  ["pointerdown", "keydown", "touchstart", "scroll"].forEach((ev) => document.addEventListener(ev, activity, { capture: true, passive: true }));
  const persistNow = () => { if (!withdrawn) saveFlow(); };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { persistNow(); S.flush(); }
    else if (!withdrawn) {   // 戻ってきた：30 分以上あいていたら新しい訪問。未送信は全部送る
      if (Date.now() - lastActive > SESSION_GAP_MS) { rollSession(); lastActive = Date.now(); persistNow(); }
      S.drain();
    }
  });
  window.addEventListener("pagehide", () => { persistNow(); S.flush(); });   // iOS の Safari で閉じるとき
  window.addEventListener("pageshow", (e) => { if (e.persisted) { resync(); updateBadge(); if (Date.now() - lastActive > SESSION_GAP_MS) { rollSession(); lastActive = Date.now(); } S.drain(); } });   // 戻る・進むの bfcache からの復元
  window.addEventListener("online", () => S.drain());
  setInterval(() => { S.flush(); if (document.visibilityState === "visible") persistNow(); }, 30000);
  setTimeout(() => S.drain(), 0);   // 前回の訪問で送れなかった（閉じる直前・圏外）イベントを、開いた直後に送る
  persistNow();
  window.__animeStore = S;
  window.__animeBooted = true;
})();
