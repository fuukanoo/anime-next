/* アニメの次の一本 v0.6.5（講評 CRITIC_v064_ja.md の 6 節の見た目の不具合 11 件だけ：板を閉じる動き・「いちおし」が奇数のときの最後の札・再読み込みでホームが上から始まる・
 * 縦長の共有カードの 1〜2 枚・題名 1 行の札の空き・縦長の画面のホームの 1 枚目・好みの棒の見せ方・横長のカードの境目・終わりの画面の 8px・橙の枠・上の帯の濃さ。記録の決まりは 1 行も変えていない。DESIGN_v06_ja.md の v0.6.5 の節）。
 * v0.6.4（講評 CRITIC_v063_ja.md を受けた見た目だけの直し：札の高さ揃え・吹き出しは 1 つずつ・知らせは 1 枚・同意の板がずれない・あらすじは 4 行＋「続きを読む」・
 * 空のホーム・横長の共有カード・ポスターと背景画像の差し替え・小さな手応え。記録の決まりは 1 行も変えていない。DESIGN_v06_ja.md の v0.6.4 の節）。
 * v0.6.3（講評 CRITIC_v062_ja.md を受けた見た目と操作の直し：入口はポスターの壁＋「はじめる」→ 同意は下から出る板（中身・チェック・記録は同じ）、
 * 説明の丸札と STEP の表示をやめる、原作はポスターの上の絵のボタン、星の当たりを広げる、研究の用の 3 つは「…」の板、終わりの画面は名前を間をおいて出す。
 * 記録の決まり（logger.js・rng の列・段・探索・p_slot・候補・pos・27 列・row_id・再開の規則）は 1 行も変えていない。飾りの乱数は Math.random だけ。DESIGN_v06_ja.md の v0.6.3 の節）。
 * v0.6.2（再訪のホームは Letterboxd のホーム＋ Netflix の「続きを見る」の構造。HOME_REDESIGN_SPEC_ja.md）。v0.6（マイリスト・星の後からの修正・「なぜおすすめ？」・小さな返事。設計は DESIGN_v06_ja.md。v0.5 は Letterboxd の構造、v0.6 の手触りは Duolingo）。
 * v0.6 の記録：マイリスト（と検索・完了画面）での星・見たい・原作の変更は row_id の頭が mylist- / book1-mylist- / book0-mylist-、page = -1
 * （page 0 の最初の評点、page ≥ 1 の推薦への反応と混ざらない）。自由記述のメモは localStorage だけに置き、S（送信・CSV）には一切渡さない。
 * 「なぜおすすめ？」は星と作品の特徴だけから、どの段の札にも同じ規則で出す（段・探索・スコアの順位は使わない）。
 * 記録の意味は v0.2〜v0.4.1 と同じ：表示 1 候補 = impression 1 行（出さない候補も）、反応は outcome を row_id で結ぶ。
 * 段の決め方・探索の確率・並びの無作為化は logger.js のまま（研究の要なので変えない）。v0.5 の飾り（入口の背景の選び方など）は
 * rng を使わず Math.random を使う（rng の列を v0.4.1 と同じに保つ）。
 * 記録：詳細を開いた（click=1）、見たい（watchlist）、星（rating）、終わり（row_id=end-…）、続ける（continue-…）、共有（share-…）。 */
(function () {
  // v0.6.5：再読み込みでブラウザが前の位置に戻すのをやめる（ホームが途中から始まるのを防ぐ）。画面ごとの位置は showView が持つ（マイリストから戻ると元の位置）
  try { if ("scrollRestoration" in history) history.scrollRestoration = "manual"; } catch (e) { /* 無視 */ }
  // v0.6.5：橙の枠はキーボードで動かしたときだけ（触った・押したあとは html.ptr。見た目だけ）
  document.addEventListener("pointerdown", () => document.documentElement.classList.add("ptr"), { capture: true, passive: true });
  document.addEventListener("keydown", (e) => { if (e.key === "Tab" || e.key.indexOf("Arrow") === 0) document.documentElement.classList.remove("ptr"); }, true);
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
          const mm = {}; Object.keys(d.m).forEach((k) => { if (/^[\w:-]{1,40}$/.test(k) && typeof d.m[k] === "string") mm[k] = d.m[k].slice(0, 200); });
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
    // おすすめの下の帯の数を、押したその場で直す（表示だけ。講評 v0.6.5 の N2）
    try { const rn = document.getElementById("recNote"); if (rn && /^見たい /.test(rn.textContent)) rn.textContent = `見たい ${wished.size} 作品 ・ 星 ${nRated()} 作品`; } catch (e) { /* 表示だけなので無視 */ }
    localStorage.setItem("anime_rec_memo_v1", JSON.stringify(memos));
    localStorage.setItem("anime_rec_ts_v1", JSON.stringify(tsMap));
  }
  const nRated = () => Object.values(ratings).filter((r) => r >= 1).length;
  const genres = (i) => G.labels(i.genres).slice(0, 2);
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  const metaText = (i) => [i.year ? `${i.year}` : "", i.kind === "movie" ? "映画" : "", genres(i)[0] || ""].filter(Boolean).join(" ・ ");   // v0.6.3：年・（映画のときだけ）映画・分野 1 つ。「…」で切れない長さに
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
    o = o || {}; const box = $("toasts"), tt = el("div", "toast"); if (o.icon) tt.appendChild(icon(o.icon)); tt.appendChild(el("span", "", msg));
    // 下の固定の帯（星の数・次へ）に重ならないよう、帯の上端より 12px 上に出す
    const ft = document.querySelector(`#${cur} .foot`), fr = ft && ft.offsetParent ? ft.getBoundingClientRect() : null;
    box.style.bottom = fr && fr.top < window.innerHeight ? (window.innerHeight - fr.top + 12) + "px" : "";
    const close = () => { tt.classList.add("out"); setTimeout(() => tt.remove(), 230); };
    if (o.undo) { const b = el("button", "", "元に戻す"); b.onclick = () => { o.undo(); tt.remove(); }; tt.appendChild(b); }
    if (o.action) { const b = el("button", "", o.action[0]); b.onclick = () => { o.action[1](); tt.remove(); }; tt.appendChild(b); }
    box.innerHTML = ""; box.appendChild(tt);   // v0.6.4：出すのは常に 1 枚（新しいもので置き換える）
    // 節目の知らせ（準備 OK！など）は、下の帯の中（スマホは点の行、PC は帯の中央）に出して、ポスターに重ねない
    if (o.dock && fr && fr.top < window.innerHeight) { const nt = ft.querySelector(".note"), r = (window.innerWidth < 760 && nt ? nt : ft).getBoundingClientRect();
      tt.classList.add("dock"); box.style.bottom = Math.max(4, window.innerHeight - (r.top + r.height / 2) - tt.offsetHeight / 2) + "px"; }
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
    if (n === MIN_RATED && !fired.has("5")) { fired.add("5"); burst(node, 18); buzz([12, 40, 12]); toast("準備 OK！", { icon: "star", dock: true });
      const b = $("toRec"); if (b && cur === "onboard") { b.classList.remove("glow"); void b.offsetWidth; b.classList.add("glow"); } }
    else if (n === 10 && !fired.has("10")) { fired.add("10"); burst(node, 18); toast("10 作品！好みがはっきりしてきました", { icon: "star", dock: true }); }
    else if (n === 20 && !fired.has("20")) { fired.add("20"); burst(node, 22); toast("20 作品、すごい！", { icon: "star", dock: true }); }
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
    if (i.orig && opts.onBook && opts.bookOn) p.appendChild(bookBtn(i, opts.onBook));   // 原作で読んだ（札のポスターだけ。ホームの列・詳細には出さない＝ v0.6.2 と同じ場所）
    p.__paint = () => p.classList.toggle("rated", ratings[i.id] >= 1); p.__paint();
    p.setAttribute("role", "button"); p.tabIndex = 0; p.setAttribute("aria-label", `${i.title}（詳しく見る）`);
    p.onclick = () => openDetail(i, opts);
    p.onkeydown = (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === p) { e.preventDefault(); openDetail(i, opts); } };
    return p;
  }
  // 星（押した星までが点く。同じ星をもう一度押すと消える＝未評価）
  const LBL = { 0: "", 1: "好きではない", 2: "いまひとつ", 3: "ふつう", 4: "好き", 5: "とても好き" };
  function stars(id, onPick) {
    const w = el("div", "stars"), lab = el("span", "lbl"); w.dataset.item = id; w.setAttribute("role", "group"); w.setAttribute("aria-label", "星の評価");
    const paint = () => { const v = ratings[id] >= 1 ? ratings[id] : 0; w.querySelectorAll("button").forEach((b, k) => { b.classList.toggle("on", k < v); b.setAttribute("aria-pressed", k + 1 === v ? "true" : "false"); }); lab.textContent = LBL[v]; };
    [1, 2, 3, 4, 5].forEach((v) => {
      const b = el("button"); b.appendChild(icon("star")); b.setAttribute("aria-label", `星 ${v}（${LBL[v]}）`);
      b.onclick = (e) => { e.stopPropagation(); if (dbl("s:" + id + ":" + v)) return; const prev = ratings[id] >= 1 ? ratings[id] : null; ratings[id] = prev === v ? null : v; touch(id); saveLocal();
        repaintItem(id); onPick && onPick(ratings[id]); updateBadge();
        if (ratings[id] >= 1) {   // 押した星まで順に灯る。5 つ目は紙吹雪
          [...w.querySelectorAll("button")].forEach((bt, k) => { if (k < v) pop(bt, k * 45); });
          // v0.6.4 の手応え（飾り。記録とは無関係）：星の数だけ短く震える・札のポスターが 1 回弾む・5 つそろうと列が光る
          buzz(Array.from({ length: v * 2 - 1 }, (_, k) => (k % 2 ? 34 : k === v * 2 - 2 ? 14 : 7)));
          const cp = w.parentElement && w.parentElement.classList.contains("card") ? w.parentElement.querySelector(".poster") : null;
          if (cp && !reduced()) { cp.classList.remove("bounce"); void cp.offsetWidth; cp.classList.add("bounce"); }
          w.classList.toggle("full", v === 5); if (v === 5) burst(b, 12);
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
  // v0.6.3：札の下の丸札をやめ、ポスターの左下の本の絵のボタンにした（見た目 32px・当たり 44px）。記録は同じ（row_id の頭 book1-／book0-）
  function bookBtn(i, onBook) {
    const b = el("button", "bookB"), nm = i.orig === "novel" ? "原作小説を読んだ" : "原作漫画を読んだ"; b.dataset.item = i.id; b.title = nm;
    const c = el("i"); c.appendChild(icon("book")); b.appendChild(c);
    const paint = () => { const on = bookRead.has(i.id); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); b.setAttribute("aria-label", nm); };
    b.onclick = (e) => { e.stopPropagation(); if (dbl("b:" + i.id)) return; bookRead.has(i.id) ? bookRead.delete(i.id) : bookRead.add(i.id); saveLocal();
      touch(i.id); saveLocal(); document.querySelectorAll(`.bookB[data-item="${i.id}"]`).forEach((x) => x.__paint && x.__paint()); onBook && onBook(bookRead.has(i.id)); pop(c); buzz(8);
      if (bookRead.has(i.id)) toast("原作で読んだ、に追加"); };
    b.__paint = paint; paint(); return b;
  }
  // 初回 1 回だけの吹き出し（説明の丸札の代わり。飾りで、記録とは無関係。出したかどうかは端末の中だけ）
  const COACH_KEY = "anime_rec_coach_v1";
  function coachOnce(key, fn) { const seen = safeJson(COACH_KEY); if (seen[key]) return; seen[key] = 1; localStorage.setItem(COACH_KEY, JSON.stringify(seen)); fn(); }
  // v0.6.4：同時に出すのは 1 つだけ。1 つ約 2.5 秒、消えてから次。板が開いている間・見えていない間は待つ
  const coachQ = []; let coachBusy = false;
  function bubble(host, text, cls) { if (!host) return; coachQ.push({ host, text, cls, n: 0 }); coachNext(); }
  function coachNext() {
    if (coachBusy) return; const c = coachQ.shift(); if (!c) return;
    if (!c.host.isConnected) { coachNext(); return; }
    if (c.host.offsetParent === null || document.documentElement.classList.contains("lock")) {
      coachBusy = true; if (++c.n < 60) coachQ.unshift(c); setTimeout(() => { coachBusy = false; coachNext(); }, 500); return; }
    coachBusy = true; const b = el("span", "coach " + c.cls, c.text); b.setAttribute("aria-hidden", "true"); c.host.appendChild(b);
    let gone = false;
    const rm = () => { if (gone) return; gone = true; document.removeEventListener("click", rm, true); b.classList.add("out"); setTimeout(() => { b.remove(); coachBusy = false; coachNext(); }, 260); };
    setTimeout(rm, 2850); document.addEventListener("click", rm, true);
  }
  // 「なぜおすすめ？」：短い版（札）と長い版（詳細）。reason は R.reason の返り値。どの段の札にも同じ形で出す
  const shortT = (t, n) => (t.length > n ? t.slice(0, n) + "…" : t);
  const WHY_IC = { genre: "star-line", popular: "fire", rated: "star-line", fresh: "spark" };
  const whyShort = (r) => r.kind === "genre" ? `${G.label(r.genre)}が好みに近い` : r.kind === "popular" ? "いま人気" : r.kind === "rated" ? "評価が高い" : "新しい出会い";
  function whyEl(r) {   // v0.6.3：字と小さなポスターを大きく、文を短く（作品名は小さなポスターと title・読み上げに）。どの段の札にも同じ形
    const w = el("div", "why"), tx = el("span", "tx"), th = el("span", "th"); th.setAttribute("aria-hidden", "true");
    if (r.kind === "like") {
      const ref = byId[r.refs[0].id];
      if (ref.poster) th.appendChild(img(ref.poster, "", th));
      tx.appendChild(el("b", "", "★" + r.refs[0].rating));
      if (!ref.poster) tx.appendChild(document.createTextNode(`『${shortT(ref.title, 7)}』`));
      tx.appendChild(document.createTextNode("と同じ ")); tx.appendChild(el("em", "", G.label(r.genre)));
      w.title = `星${r.refs[0].rating}の『${ref.title}』と同じ ${G.label(r.genre)}`; tx.setAttribute("aria-label", w.title);
    } else {
      th.classList.add("ic"); th.appendChild(icon(WHY_IC[r.kind] || "spark"));
      tx.textContent = whyShort(r);
    }
    w.appendChild(th); w.appendChild(tx); return w;
  }
  function whyFull(r) {
    if (r.kind === "like") return `星をつけた ${r.refs.map((x) => `『${byId[x.id].title}』（★${x.rating}）`).join("")} と、「${G.label(r.genre)}」が共通しています。`;
    if (r.kind === "genre") return `あなたの星から、「${G.label(r.genre)}」が好みに近そうです。`;
    if (r.kind === "popular") return "いま見ている人が多い作品です。";
    if (r.kind === "rated") return "TMDB の評価が高い作品です。";
    return "まだ出会っていないタイプの作品です。";
  }
  // 詳細の中の理由：小さなポスター（星つき）＋ 1 行。全文は読み上げと title に残す
  function whyFullEl(r) {
    const p = el("div", "whyFull"), refs = el("span", "refs"), tx = el("span"); p.title = whyFull(r); p.setAttribute("role", "note"); p.setAttribute("aria-label", whyFull(r)); refs.setAttribute("aria-hidden", "true");
    if (r.kind === "like") {
      r.refs.forEach((x) => { const it = byId[x.id], c = el("span", "ref"); if (it.poster) c.appendChild(img(it.poster, "", c)); c.appendChild(el("b", "", "★" + x.rating)); refs.appendChild(c); });
      tx.appendChild(document.createTextNode("と同じ ")); tx.appendChild(el("em", "", G.label(r.genre)));
    } else { const c = el("span", "ref ic"); c.appendChild(icon(WHY_IC[r.kind] || "spark")); refs.appendChild(c); tx.textContent = whyFull(r); }
    p.appendChild(refs); p.appendChild(tx); return p;
  }
  // v0.6.5：題名が 1 行の札は、2 行ぶんとの差を情報行の下に回す（星の行の位置は v0.6.4 と同じ。見た目だけ）
  const titleRO = "ResizeObserver" in window ? new ResizeObserver((es) => es.forEach((e) => {
    const t = e.target, c = t.parentElement; if (!t.isConnected || !c) { titleRO.unobserve(t); return; }
    const h = e.contentRect.height; if (!h) return;
    const cs = getComputedStyle(t), lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.45;
    c.style.setProperty("--tpad", Math.max(0, lh * 2 - h).toFixed(2) + "px");
  })) : null;
  if (titleRO) document.documentElement.classList.add("tfit");
  function card(i, opts) {
    const c = el("div", "card");
    c.appendChild(poster(i, Object.assign({}, opts, { bookOn: true })));
    const tt = el("div", "title", i.title); c.appendChild(tt); if (titleRO) titleRO.observe(tt);
    c.appendChild(el("div", "meta", metaText(i)));
    if (opts.reason) c.appendChild(whyEl(opts.reason));
    c.appendChild(stars(i.id, opts.onRate));
    if (opts.memo) {   // マイリストの札：自分用メモの先頭（この端末だけ）
      const m = el("div", "memoLine"); m.dataset.item = i.id; m.appendChild(icon("pen")); const sp = el("span"); m.appendChild(sp);
      m.__paint = () => { const v = memos[i.id] || ""; sp.textContent = v; m.classList.toggle("hide", !v); }; m.__paint(); c.appendChild(m);
    }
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
    const LOWRES = new Set(window.ANIME_BACKDROP_LOWRES || []);   // 元の画像が小さい背景画像の作品（tools/fix_backdrops.py が作る一覧。表示だけに使う）
  // 作品の詳細：背景画像 → ポスターと題名 → 見たい・星の枠 → あらすじ → TMDB
  let lastFocus = null, sheetPushed = false, skipPop = 0;
  function openDetail(i, opts) {
    opts.onOpen && opts.onOpen();
    // 戻る（Android の戻るキー・iOS の左端スワイプ）で、サイトを出ずに詳細の板だけ閉じる（EDGE_CASES_ja.md E-12）
    if (!sheetPushed) { try { history.pushState({ sheet: 1 }, ""); sheetPushed = true; } catch (e) { /* 無視 */ } }
    lastFocus = document.activeElement;
    const d = $("det"); d.innerHTML = ""; d.scrollTop = 0; d.style.transform = ""; d.style.setProperty("--tint", "40,44,52");
    d.appendChild(el("div", "grab"));
    const x = el("button", "x"); x.appendChild(icon("x")); x.setAttribute("aria-label", "閉じる"); x.onclick = () => closeDetail(); d.appendChild(x);
    const useBd = i.backdrop && !LOWRES.has(i.id);   // 元の画像が小さい背景画像は使わず、ポスターのぼかしを敷く（v0.6.4）
    const bd = el("div", "bd"); const bsrc = useBd ? i.backdrop : (i.poster_lg || i.poster || i.backdrop);
    if (!useBd) bd.classList.add("soft");
    if (bsrc) { const bi = img(bsrc, ""); bi.loading = "eager"; bd.appendChild(bi); }
    d.appendChild(bd); tintFrom(i.poster, d);
    const inn = el("div", "dhead");
    const pp = el("div", "poster"); if (i.poster_lg || i.poster) { const pi = img(i.poster_lg || i.poster, i.title, pp); pi.loading = "eager"; pp.appendChild(pi); } else pp.classList.add("ok");
    const head = el("div");
    head.appendChild(el("span", "eyebrow", [i.kind === "movie" ? "映画" : "TV アニメ", i.year].filter(Boolean).join(" ・ ")));
    head.appendChild(el("h3", "", i.title));
    if (i.title_orig && i.title_orig !== i.title) head.appendChild(el("div", "orig", i.title_orig));
    const meta = el("div", "meta", genres(i).join("・"));
    head.appendChild(meta);
    if (i.votes >= 20) { const tm = el("div", "tm"); tm.appendChild(icon("star")); tm.appendChild(el("b", "", i.vote.toFixed(1))); tm.appendChild(el("span", "", "TMDB の評価")); tm.setAttribute("aria-label", `TMDB の評価 ${i.vote.toFixed(1)}`); head.appendChild(tm); }   // v0.6.4：分野の行の折り返しに入らないよう 1 行に独立
    inn.append(pp, head); d.appendChild(inn);
    const body = el("div", "body");
    const panel = el("div", "panel");
    if (opts.wish) {
      const b = el("button", "wish"); b.dataset.item = i.id; b.appendChild(icon("mark")); const t = el("span"); b.appendChild(t);
      b.__paint = () => { const on = wished.has(i.id); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); t.textContent = on ? "見たい済み" : "見たい"; };
      b.onclick = () => { toggleWish(i.id, opts.onWish); pop(b.firstChild); }; b.__paint(); panel.appendChild(b);
    } else panel.style.gridTemplateColumns = "1fr";
    const rate = el("div", "rate"), re = el("span", "eyebrow", "見た？"), sm = el("span", "seen"); sm.dataset.item = i.id;
    sm.__paint = () => { sm.textContent = ratings[i.id] >= 1 ? "見た ✓" : ""; }; sm.__paint(); re.appendChild(sm);
    rate.appendChild(re); rate.appendChild(stars(i.id, opts.onRate)); panel.appendChild(rate);
    body.appendChild(panel);
    // v0.6.3：見たい・星 → あらすじ → 理由 → メモ（たたんだ 1 行。書いてあれば開いておく）
    // v0.6.4：あらすじは 4 行まで。「続きを読む」は見た目を開くだけ（何も記録しない。click は板を開いたときの 1 回だけ）
    const ov = el("p", "ov clamp", i.overview || "あらすじはまだ登録されていません。"), ovMore = el("button", "ovMore link hide", "続きを読む"); ovMore.setAttribute("aria-expanded", "false");
    ovMore.onclick = () => { ov.classList.remove("clamp"); ovMore.classList.add("hide"); ovMore.setAttribute("aria-expanded", "true"); };
    body.appendChild(ov); body.appendChild(ovMore);
    if (opts.reason) body.appendChild(whyFullEl(opts.reason));
    // 自分用メモ：端末の localStorage だけ。送信・CSV には入らない
    const mt = el("button", "memoT"); mt.appendChild(icon("pen")); mt.appendChild(el("span", "", "メモを書く")); mt.setAttribute("aria-expanded", "false");
    const mm = el("div", "memo"), ml = el("label", "eyebrow"); ml.appendChild(icon("pen")); ml.appendChild(document.createTextNode("メモ（この端末にだけ保存・送信されません）"));
    const ta = el("textarea"); ta.maxLength = 200; ta.rows = 2; ta.placeholder = "感想をひとこと（自分用）"; ta.value = memos[i.id] || ""; ta.setAttribute("aria-label", `${i.title} の自分用メモ`);
    let tm = null; ta.oninput = () => { const v = ta.value.trim(); if (v) memos[i.id] = ta.value.slice(0, 200); else delete memos[i.id]; touch(i.id); clearTimeout(tm); tm = setTimeout(() => { saveLocal(); repaintItem(i.id); }, 250); };
    ta.onblur = () => { clearTimeout(tm); saveLocal(); repaintItem(i.id); };
    mm.appendChild(ml); mm.appendChild(ta);
    const openMemo = (focus) => { mt.classList.add("hide"); mm.classList.remove("hide"); mt.setAttribute("aria-expanded", "true"); if (focus) { try { ta.focus(); } catch (e) { /* 無視 */ } } };
    mt.onclick = () => openMemo(true); if (memos[i.id]) openMemo(false); else mm.classList.add("hide");
    body.appendChild(mt); body.appendChild(mm);
    const s = el("p", "src"); const a = el("a", "", "TMDB で予告・配信を調べる ↗"); a.href = i.page; a.target = "_blank"; a.rel = "noopener"; s.appendChild(a); body.appendChild(s);
    d.appendChild(body);
    const m = $("modal"); m.__tok = (m.__tok || 0) + 1; m.classList.remove("hide", "out"); document.documentElement.classList.add("lock");
    if (ov.scrollHeight > ov.clientHeight + 2) ovMore.classList.remove("hide"); else ov.classList.remove("clamp");   // 4 行に収まるときはボタンを出さない
    // 板を流すと背景画像が少し遅れて動く（飾り）。動きを減らす設定では動かさない
    const bim = bd.querySelector("img"); d.onscroll = bim && !reduced() && useBd ? () => { bim.style.transform = `translateY(${Math.min(60, d.scrollTop * 0.28)}px) scale(1.04)`; } : null;
    setTimeout(() => x.focus({ preventScroll: true }), 30);
  }
  // 板を閉じる共通の手順（詳細・同意・「…」）。戻るで開いた履歴を 1 つ戻す。同時に開く板は 1 枚だけ
  function closeLayer(m, fromPop) {
    if (m.classList.contains("hide") || m.classList.contains("out")) return false;
    if (sheetPushed) { sheetPushed = false; if (fromPop !== true) { skipPop += 1; try { history.back(); } catch (e) { skipPop -= 1; } } }
    document.documentElement.classList.remove("lock");
    // v0.6.5：閉じる動き（うすくなる＋下がる）が終わってから隠す。閉じる途中でもう一度開かれたら隠さない（tok で見分ける）。何も記録しない
    const inner = m.firstElementChild, tok = m.__tok = (m.__tok || 0) + 1;
    const done = () => { if (m.__tok !== tok || (!reduced() && !m.classList.contains("out"))) return; m.__tok = tok + 1; m.classList.add("hide"); m.classList.remove("out"); if (inner) inner.style.transform = ""; };
    if (reduced()) done(); else { m.classList.add("out"); const onEnd = (e) => { if (e.target !== m) return; m.removeEventListener("animationend", onEnd); done(); }; m.addEventListener("animationend", onEnd); setTimeout(() => { m.removeEventListener("animationend", onEnd); done(); }, 320); }
    lastFocus && lastFocus.focus && lastFocus.focus({ preventScroll: true });
    return true;
  }
  function closeDetail(fromPop) {
    if (!closeLayer($("modal"), fromPop)) return;
    if (homeDirty) setTimeout(homeRefresh, 340);   // ホームから開いた詳細で星・見たいを変えたら、板が閉じてからホームを描き直す
  }
  // v0.6.3：下から出る板（同意・「…」）。詳細の板と同じ作り（戻る・Esc・外側のタップ・下へ引く、で閉じる）
  const SHEETS = ["consentSheet", "menuSheet"];
  function openSheet(id) {
    const m = $(id); if (!m.classList.contains("hide") && !m.classList.contains("out")) return;
    if (!sheetPushed) { try { history.pushState({ sheet: 1 }, ""); sheetPushed = true; } catch (e) { /* 無視 */ } }
    lastFocus = document.activeElement;
    m.__tok = (m.__tok || 0) + 1; m.classList.remove("hide", "out"); m.firstElementChild.style.transform = ""; m.firstElementChild.scrollTop = 0; document.documentElement.classList.add("lock");
  }
  const closeSheet = (id, fromPop) => closeLayer($(id), fromPop);
  const closeAll = (fromPop) => { closeDetail(fromPop); SHEETS.forEach((id) => closeSheet(id, fromPop)); };
  ["modal"].concat(SHEETS).forEach((id) => { $(id).addEventListener("click", (e) => { if (e.target.id === id) closeAll(); }); });
  $("consentClose").onclick = () => closeSheet("consentSheet"); $("menuClose").onclick = () => closeSheet("menuSheet");
  window.addEventListener("popstate", () => { if (skipPop > 0) { skipPop -= 1; return; } if (sheetPushed) closeAll(true); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAll(); });
  // 下から出る板は、上端で下へ引くと閉じる
  function swipe(d, close) {
    let y0 = null, dy = 0;
    d.addEventListener("touchstart", (e) => { y0 = d.scrollTop <= 0 ? e.touches[0].clientY : null; dy = 0; d.style.transition = "none"; }, { passive: true });
    d.addEventListener("touchmove", (e) => { if (y0 === null) return; dy = Math.max(0, e.touches[0].clientY - y0); if (dy > 0) d.style.transform = `translateY(${dy}px)`; }, { passive: true });
    d.addEventListener("touchend", () => { d.style.transition = ""; if (y0 !== null && dy > 110) close(); else d.style.transform = ""; y0 = null; });
  }
  swipe($("det"), closeDetail); SHEETS.forEach((id) => swipe($(id).firstElementChild, () => closeSheet(id)));

  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  // 上の帯の進み具合。おすすめの頁は点（v0.6.3：「STEP n／3」と「おすすめ n／3」で 3 が 2 種類あったのをやめ、点だけに）。読み上げ用の文は残す
  function setProgress(text, frac, dots) {
    $("progWrap").classList.remove("hide"); $("progFill").style.width = Math.min(100, Math.round(frac * 100)) + "%";
    const tx = $("progText"), dd = $("progDots"); tx.textContent = text; tx.classList.toggle("sr", !!dots); dd.classList.toggle("hide", !dots); dd.innerHTML = "";
    if (dots) { dd.setAttribute("aria-label", text); for (let k = 1; k <= dots[1]; k++) dd.appendChild(el("i", k <= dots[0] ? "on" : "")); }
  }

  // 入口（v0.6.3）：人気の作品のポスターの壁（飾り。並びは評価の数の順で決まっていて乱数は使わない。記録・推薦とは無関係）。
  // 列の中身を 2 回並べ、半分だけ動かして継ぎ目なく流す。スマホで見えない列の画像は読み込まない（lazy）
  (function hero() {
    const wall = $("heroWall"); if (!wall) return;
    const COLS = 10, PER = 4;
    const WALL_SKIP = new Set(["mv:9323"]);   // 入口の飾りに向かないポスター（裸の描写）。候補・推薦には影響しない
    const ps = items.filter((i) => i.poster && i.tags.includes("popular") && !WALL_SKIP.has(i.id)).sort((a, b) => (b.votes || 0) - (a.votes || 0)).slice(0, COLS * PER);
    for (let c = 0; c < COLS; c++) {
      const col = el("div", "col"), mine = ps.filter((_, k) => k % COLS === c);
      mine.concat(mine).forEach((i) => { const p = el("div", "poster"), im = img(i.poster, "", p); if (c < 3) im.loading = "eager"; p.appendChild(im); col.appendChild(p); });
      wall.appendChild(col);
    }
  })();

  // 画面の切り替え（v0.6）。マイリストはどの画面からでも開け、閉じると元の画面（と、その位置）に戻る
  const VIEWS = ["consent", "home", "onboard", "rec", "thanks", "mylist"];
  let cur = "consent", prevView = null; const scrollPos = {};
  function showView(v) {
    if (cur === v) return;
    scrollPos[cur] = window.scrollY; if (v === "mylist") prevView = cur;
    VIEWS.forEach((x) => $(x).classList.toggle("hide", x !== v)); cur = v; document.body.dataset.view = v;
    $("menuBtn").classList.toggle("hide", v === "consent");   // 「…」（別の端末で続ける・記録の保存・参加を取り消す）は、同意のあとのどの画面でも下にある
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
    const ph = mlTab === "want" ? "見たい作品を探す" : mlTab === "seen" ? "見た作品を探して星を" : "原作を読んだ作品を探す";
    $("mlSearch").placeholder = ph; $("mlSearch").setAttribute("aria-label", ph);
    $("mlShare").parentElement.classList.toggle("hide", mlTab !== "want");   // v0.6.4：「見たいリストを共有」は「見たい」のときだけ
    if (!ids.length) {
      const e = el("div", "empty"); e.appendChild(icon(mlTab === "want" ? "mark" : mlTab === "seen" ? "star-line" : "book"));
      e.appendChild(el("div", "", mlTab === "want" ? "気になる作品のしおりを押すと、ここに集まります" : mlTab === "seen" ? "星をつけた作品がここに並びます" : "原作で読んだ作品がここに並びます"));
      const b = el("button", "primary", mlTab === "book" ? "見た作品から選ぶ" : "おすすめを見る");
      b.onclick = mlTab === "book" ? () => { mlTab = "seen"; renderMylist(); } : goRec; e.appendChild(b); g.appendChild(e);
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
  function countUp(node, to, dec) {   // 数字が 0 から上がる（飾り）。動きを減らす設定では最初から最後の値
    const fmt = (v) => v.toFixed(dec || 0);
    if (reduced() || !window.requestAnimationFrame) { node.textContent = fmt(to); return; }
    const t0 = performance.now(), dur = 800;
    const step = (now) => { const k = Math.min(1, (now - t0) / dur); node.textContent = fmt(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    node.textContent = fmt(0); requestAnimationFrame(step);
  }
  const NARROW = matchMedia("(max-width: 600px) and (orientation: portrait)");
  try { NARROW.addEventListener("change", () => { if (cur === "home") renderHome(); }); } catch (e) { /* 古い端末：次に描くときに反映 */ }
  function renderHome() {
    homeDirty = false;
    const keep = document.activeElement && $("home").contains(document.activeElement) ? document.activeElement.dataset.item : null;
    const want = mlIds("want"), seen = mlIds("seen");
    // 1 枚目：いちばん新しい「見たい」の作品の場面の画像。見たいがなければ、星の高い「見た」作品の画像だけを敷く
    const hi = want.length ? byId[want[0]] : null;
    const fb = hi || seen.map((id) => byId[id]).filter((i) => i.backdrop && !LOWRES.has(i.id)).sort((a, b) => ratings[b.id] - ratings[a.id])[0] || null;
    // v0.6.4：元の画像が小さい背景画像（粗く拡大される）は使わず、ポスターのぼかしを敷いて手前にポスターを置く
    // v0.6.5：縦長の画面（幅 600px 以下の縦持ち）では横長の画像の 4 割ほどしか入らず、粗い拡大・顔の切れになるので、同じくポスターのぼかし＋手前にポスター
    const sharp = !!fb && !!fb.backdrop && !LOWRES.has(fb.id) && !NARROW.matches;
    const bd = $("hBd"), bsrc = fb ? (sharp ? fb.backdrop : (fb.poster_lg || fb.poster || fb.backdrop || "")) : "";
    const hp = $("hPoster"), hpSrc = fb && !sharp && fb.poster ? fb.poster : "";
    if (hp.dataset.src !== hpSrc) { hp.innerHTML = ""; hp.dataset.src = hpSrc; if (hpSrc) { const pi = img(hpSrc, "", hp); pi.loading = "eager"; hp.appendChild(pi); } }
    bd.parentElement.classList.toggle("bare", !bsrc);   // 敷く画像がないときは、空の黒い面を作らない
    if (bd.dataset.src !== bsrc) {
      bd.innerHTML = ""; bd.dataset.src = bsrc; bd.classList.toggle("soft", !!fb && !sharp);
      // 縦長の画面では横長の画像を高さに合わせて切り出すので、実際に要る幅は画面の幅の約 2.2 倍。それに合う大きさ（w1280）を選ばせる
      if (bsrc) { const im = img(bsrc, ""); im.loading = "eager"; if (sharp) { im.srcset = `${fb.backdrop} 780w, ${fb.backdrop.replace("/w780/", "/w1280/")} 1280w`; im.sizes = "(max-width: 600px) 220vw, (max-width: 1000px) 130vw, 100vw"; } bd.appendChild(im); }
    }
    $("hEye").textContent = hi ? "次はこれ？" : "おかえり";
    $("hTitle").textContent = hi ? hi.title : "次の一本へ。";
    $("hMeta").textContent = hi ? metaText(hi) : "";
    $("hCredit").textContent = hi || !fb ? "" : fb.title;
    const hit = $("hHit"); hit.classList.toggle("hide", !hi);
    if (hi) { hit.dataset.item = hi.id; hit.setAttribute("aria-label", `『${hi.title}』を詳しく見る`); hit.onclick = () => openDetail(hi, mylistOpts(hi)); }
    $("goMylist").classList.toggle("hide", !want.length && !seen.length);   // 何もないときは、押すものを帯 1 つに（マイリストは上の帯にある）
    $("homeCount").textContent = ""; $("goMylist").setAttribute("aria-label", `マイリスト（見たい ${want.length} 作品）`);
    // おすすめへの帯：途中の頁があれば「前回の続き k 頁目」。左のポスターは本人が高い星をつけた作品（おすすめの候補ではない）
    const resume = canRestore(), lack = Math.max(0, MIN_RATED - nRated());   // 星が足りないとき（ホームで星を外した）は、帯の先は最初の評点（goRec の規則のまま）
    $("bandMain").textContent = lack ? "星をつけよう" : resume ? "前回の続き" : "おすすめの続き";
    const sub = $("bandSub"); sub.innerHTML = "";
    if (lack) { sub.appendChild(icon("star")); sub.appendChild(el("span", "", `あと ${lack} 作品`));   // v0.6.4：輪郭だけの星 5 つの代わりに、帯の中に点 5 つ
      const pp = el("i", "pips"); for (let k = 1; k <= MIN_RATED; k++) pp.appendChild(el("i", k <= nRated() ? "on" : "")); sub.appendChild(pp); }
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
    // v0.6.3：空の箱・空の図は出さない。見たいが空なら「探して追加」1 つだけ。星が 5 つに満たない間は、好みの図の代わりに鍵のかかった名前の影と、灯った星
    // （星も見たいも 0 のときは、見出し・帯・鍵の影だけ＝絵 1 つと押すもの 1 つ）
    fill("hWant", want, false).appendChild(addTile());
    fill("hSeen", seen, true);
    const locked = nRated() < MIN_RATED;
    $("hWantSec").classList.toggle("hide", !want.length && !seen.length);
    $("hSeenSec").classList.toggle("hide", !seen.length);
    $("hTasteSec").classList.toggle("hide", locked); $("hLock").classList.toggle("hide", !locked);
    $("home").classList.toggle("locked", locked);
    const allBtn = (id, n, tab) => { const b = $(id); b.textContent = n ? `すべて ${n} →` : ""; b.classList.toggle("hide", !n); b.setAttribute("aria-label", `${tab === "want" ? "見たい" : "見た"}をすべて見る（${n} 作品）`); b.onclick = () => openMylist(tab); };
    allBtn("hWantAll", want.length, "want"); allBtn("hSeenAll", seen.length, "seen");
    if (!locked) renderTaste(seen, want.length); else { $("hTaste").innerHTML = ""; if (tasteIO) { tasteIO.disconnect(); tasteIO = null; } }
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
    left.appendChild(el("div", "tType", ty ? ty.name : ""));
    const bars = el("div", "tBars");
    (top.length ? top : [null, null, null]).forEach((g, k) => {
      const row = el("div", "tBar" + (g && g === tg ? " me" : "")), tl = el("div", "tl"), tr = el("div", "tr"), tf = el("i", "tf");
      tl.appendChild(el("span", "", g ? G.label(g) : "—"));
      if (g) { const v = el("span"); v.appendChild(icon("star")); v.appendChild(document.createTextNode(`${(sum[g] / cnt[g]).toFixed(1)} × ${cnt[g]}`)); v.setAttribute("aria-label", `星の平均 ${(sum[g] / cnt[g]).toFixed(1)}、${cnt[g]} 作品`); tl.appendChild(v); }
      tf.style.setProperty("--w", g ? Math.max(6, Math.round(sum[g] / smax * 100)) + "%" : [56, 38, 24][k] + "%"); row.style.setProperty("--c", g ? (GCOL[g] || "var(--sub)") : "var(--line)");
      tr.appendChild(tf); row.appendChild(tl); row.appendChild(tr); bars.appendChild(row);
    });
    left.appendChild(bars);
    if (tg) { bars.classList.add("hasMe"); left.appendChild(el("p", "tCap", "棒の長さ＝★の合計（平均 × 作品数）")); }   // v0.6.5：見せ方だけ（名前のもとの分野を濃く、長さの意味を添える）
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
  let dotsLit = MIN_RATED;   // 灯ったばかりの点だけ弾ませる（飾り）
  function updateOnboard() {
    const n = nRated(), left = Math.max(0, MIN_RATED - n);
    $("toRec").disabled = n < MIN_RATED;
    const note = $("onboardNote"); note.textContent = "";
    const dots = el("span", "dots"); for (let k = 0; k < MIN_RATED; k++) dots.appendChild(el("i", k < n ? (k === n - 1 && n > dotsLit ? "on new" : "on") : "")); dotsLit = n;
    note.appendChild(dots); if (left) note.appendChild(el("span", "", `あと ${left}`));   // そろったら点だけ（「準備 OK！」の知らせと言葉が重ならないように）
    note.setAttribute("aria-label", left ? `星 ${n} 作品。あと ${left} 作品で、おすすめに進めます` : "準備 OK。おすすめに進めます");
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
    // 初回 1 回の吹き出し：本の絵のボタンの意味（原作を読んだ）
    coachOnce("book", () => { const b = document.querySelector("#onboard .bookB"); if (b) bubble(b.parentElement, "原作を読んだ", "cBook"); });
  }
  let onboardBuilt = false;
  const renderOnboardIfNeeded = () => { if (!onboardBuilt) onboarding(); };

  // 2) おすすめの 1 頁：候補を採点し、ロガーで段を決め、1 候補 = 1 行で記録。段の中の並びは無作為（位置と段・スコアの交絡を断つ）
  // おすすめの札の描画（新しい頁も、再開した頁も同じ作り）。list = [{ i, rowId, slot }]（上段 → 下段、段の中は pos の順）。impression は作らない
  function paintCards(list, pg, u) {
    const up = $("upperList"), lo = $("lowerList"); up.innerHTML = ""; lo.innerHTML = "";
    list.forEach((d) => {
      const out = (patch) => S.outcome(base(), d.rowId, Object.assign({ item_id: d.i.id, page: pg }, patch));   // click=1 は詳細を開いたときだけ（星・見たいと区別）
      const box = d.slot === 2 ? up : lo, cd = card(d.i, {
        wish: true, tag: d.i.fresh ? "今期" : null, memo: false, reason: R.reason(d.i, ratings, byId, vocab, u, popMax),   // 理由は星と作品の特徴だけから（段・探索・スコアの順位は使わない）。どの段の札にも出す
        onWish: (on) => out({ watchlist: on ? 1 : 0 }),
        onRate: (v) => out({ rating: v >= 1 ? v : 0 }), onOpen: () => out({ click: 1 }),
        onBook: (on) => S.outcome(base(), `book${on ? 1 : 0}-${d.rowId}`, { item_id: d.i.id, page: pg }),
      });
      cd.style.setProperty("--i", Math.min(box.children.length, 7)); box.appendChild(cd);   // 札が順に出る（飾り。DOM の順 = pos の順はそのまま）
    });
    $("upperList").parentElement.classList.toggle("hide", !list.some((d) => d.slot === 2));
    $("lowerList").parentElement.classList.toggle("hide", !list.some((d) => d.slot === 1));
    recRendered = true;
    setProgress(`おすすめ ${Math.min(pg, PAGE_GOAL)} / ${PAGE_GOAL}`, pg / PAGE_GOAL, [Math.min(pg, PAGE_GOAL), PAGE_GOAL]);
    const last = pg >= PAGE_GOAL;
    const mb = $("more"); mb.textContent = last ? "さらに次へ（任意）" : "次のおすすめ"; if (!last) mb.appendChild(icon("arrow"));
    // 初回 1 回の吹き出し（説明の丸札の代わり）：1 枚目の札に「見たい」と「タップであらすじ」
    coachOnce("rec", () => { const p1 = document.querySelector("#rec .card > .poster"); if (p1) { bubble(p1.parentElement, "見たい", "cWish"); bubble(p1, "タップであらすじ", "cOpen"); } });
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
  // 共有カード用：TMDB は Origin のない取得に CORS の見出しを付けず、長く端末に保存させる。そのため、ページの <img> が先に CORS なしで読んだ画像を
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
  const CREDIT = "This product uses the TMDB API but is not endorsed or certified by TMDB.";
  function tinyBlur(ctx, im, x, y, w, h, alpha) {   // ポスターをごく小さく縮めてから広げる＝どの端末でも効くぼかし
    const t = document.createElement("canvas"); t.width = 6; t.height = 9; t.getContext("2d").drawImage(im, 0, 0, 6, 9);
    ctx.save(); ctx.globalAlpha = alpha; ctx.imageSmoothingEnabled = true; ctx.drawImage(t, x, y, w, h); ctx.restore();
  }
  function drawPoster(ctx, im, i, x, y, pw, ph, r) {
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.7)"; ctx.shadowBlur = pw * 0.18; ctx.shadowOffsetY = pw * 0.05; rr(ctx, x, y, pw, ph, r); ctx.fillStyle = "#1f232b"; ctx.fill(); ctx.restore();
    ctx.save(); rr(ctx, x, y, pw, ph, r); ctx.clip();
    if (im) ctx.drawImage(im, x, y, pw, ph); else { ctx.fillStyle = "#eceae6"; ctx.textAlign = "left"; ctx.font = `800 ${Math.round(pw * 0.14)}px ${SERIF}`; ctx.fillText(i.title.slice(0, 7), x + pw * 0.08, y + ph - pw * 0.12); }
    ctx.restore();
    ctx.save(); rr(ctx, x + 0.5, y + 0.5, pw - 1, ph - 1, r); ctx.strokeStyle = "rgba(255,255,255,.14)"; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
  }
  // v0.6.3：スマホ（幅 600px 以下）では縦長（1080×1350）、それ以外は横長（1200×630）。画像の取り方（CORS つきの別 URL）は同じ
  async function drawShare(ty, picks, stats) {
    const c = $("share"), vert = matchMedia("(max-width: 600px)").matches;
    c.width = vert ? 1080 : 1200; c.height = vert ? 1350 : 630; $("cardFrame").classList.toggle("v", vert);
    const ctx = c.getContext("2d"), W = c.width, H = c.height, M = vert ? 84 : 72;
    ctx.fillStyle = "#0c0d10"; ctx.fillRect(0, 0, W, H);
    const ims = await Promise.all(picks.slice(0, 5).map((i) => loadImg(i.poster)));
    await fontsReady(ty.name + ty.line + "わたしのアニメの好みのタイプ次の一本作品に星見たい好きなジャンル" + ty.genres.join(""));
    ctx.fillStyle = "#0c0d10"; ctx.fillRect(0, 0, W, H);
    const seal = (x, y, sz) => { ctx.save(); ctx.translate(x, y); ctx.rotate(-0.05); ctx.fillStyle = "#e4472a"; rr(ctx, -sz / 2, -sz / 2, sz, sz, sz * 0.18); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = `800 ${Math.round(sz * 0.62)}px ${SERIF}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("次", 0, sz * 0.05); ctx.restore();
      ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; };
    if (vert) {
      if (ims[0]) { tinyBlur(ctx, ims[0], -W * 0.2, -H * 0.1, W * 1.4, H * 1.2, 0.5);
        const fade = ctx.createLinearGradient(0, 0, 0, H); fade.addColorStop(0, "rgba(12,13,16,.72)"); fade.addColorStop(0.45, "rgba(12,13,16,.5)"); fade.addColorStop(0.8, "rgba(12,13,16,.7)"); fade.addColorStop(1, "rgba(12,13,16,.96)");
        ctx.fillStyle = fade; ctx.fillRect(0, 0, W, H); }
      seal(M + 30, 112, 60); ctx.fillStyle = "#eceae6"; ctx.font = `800 36px ${SERIF}`; ctx.fillText("アニメの次の一本", M + 82, 125);
      ctx.fillStyle = "#a9adb5"; ctx.font = `600 30px ${SANS}`; ctx.fillText("わ た し の ア ニ メ の 好 み", M, 262);
      ctx.fillStyle = "#eceae6"; fitFont(ctx, ty.name, 800, 136, SERIF, W - 2 * M); ctx.fillText(ty.name, M - 4, 400);
      ctx.fillStyle = "#ff6b47"; ctx.fillRect(M, 440, 64, 5);
      ctx.fillStyle = "#d5d8dd"; fitFont(ctx, ty.line, 500, 40, SANS, W - 2 * M); ctx.fillText(ty.line, M, 518);
      let gx = M; ctx.font = `600 28px ${SANS}`;
      ty.genres.forEach((g) => { ctx.fillStyle = GCOL[g] || "#a9adb5"; ctx.beginPath(); ctx.arc(gx + 9, 578, 9, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "#a9adb5"; ctx.fillText(G.label(g), gx + 28, 588); gx += 28 + ctx.measureText(G.label(g)).width + 34; });
      // ポスターを扇形に大きく（外側から描いて、真ん中をいちばん上に）
      // v0.6.5：1〜2 枚のときは大きくして空きを埋める（出す作品・順は同じ。大きさと間隔だけ）
      const n = Math.min(5, picks.length), mid = (n - 1) / 2, big = n <= 2, pw = n === 1 ? 324 : n === 2 ? 300 : 250, ph = pw * 1.5, baseY = big ? 1112 : 1058, step = n === 2 ? 336 : 152;
      [...Array(n).keys()].sort((a, b) => Math.abs(b - mid) - Math.abs(a - mid)).forEach((k) => {
        const o = k - mid; ctx.save(); ctx.translate(W / 2 + o * step, baseY + o * o * 14); ctx.rotate(o * (n === 2 ? 0.07 : 0.115));
        drawPoster(ctx, ims[k], picks[k], -pw / 2, -ph, pw, ph, 10); ctx.restore(); });
      // 数字 2 つ（横に並べる）と、下端 1 行の権利表記（ポスターに重ねない）
      const cells = [[stats.rated, "作品に星"], [stats.wished, "作品を見たい"]]; let nx = M;
      cells.forEach(([v, lab]) => { ctx.fillStyle = "#eceae6"; ctx.font = `800 84px ${SERIF}`; ctx.fillText(String(v), nx, 1244); const w = ctx.measureText(String(v)).width;
        ctx.fillStyle = "#a9adb5"; ctx.font = `600 28px ${SANS}`; ctx.fillText(lab, nx + w + 14, 1238); nx += w + 14 + ctx.measureText(lab).width + 56; });
      ctx.fillStyle = "#7d828c"; fitFont(ctx, CREDIT, 400, 20, SANS, W - 2 * M); ctx.fillText(CREDIT, M, H - 36);
      return;
    }
    // 横長（v0.6.4）：左に名前・説明・分野（色つきの点）・数字 2 つ、右半分に縦長と同じ扇形のポスター（出す作品・順は同じ）
    if (ims[0]) { tinyBlur(ctx, ims[0], W * 0.36, -H * 0.35, W * 0.8, H * 1.7, 0.42);
      const fade = ctx.createLinearGradient(W * 0.37, 0, W, 0); fade.addColorStop(0, "#0c0d10"); fade.addColorStop(0.12, "rgba(12,13,16,.94)"); fade.addColorStop(0.5, "rgba(12,13,16,.6)"); fade.addColorStop(1, "rgba(12,13,16,.4)");   // v0.6.5：ぼかした絵の左端（0.36 W）を塗りの下に入れて、縦の境目を出さない
      ctx.fillStyle = fade; ctx.fillRect(0, 0, W, H); }
    const LW = 490;   // 左の柱の幅
    seal(M + 22, 74, 44); ctx.fillStyle = "#eceae6"; ctx.font = `800 26px ${SERIF}`; ctx.fillText("アニメの次の一本", M + 60, 84);
    ctx.fillStyle = "#a9adb5"; ctx.font = `600 21px ${SANS}`; ctx.fillText("わ た し の ア ニ メ の 好 み", M, 172);
    ctx.fillStyle = "#eceae6"; fitFont(ctx, ty.name, 800, 84, SERIF, LW); ctx.fillText(ty.name, M - 3, 262);
    ctx.fillStyle = "#ff6b47"; ctx.fillRect(M, 290, 44, 4);
    ctx.fillStyle = "#d5d8dd"; fitFont(ctx, ty.line, 500, 27, SANS, LW); ctx.fillText(ty.line, M, 340);
    let gx = M; ctx.font = `600 19px ${SANS}`;
    ty.genres.forEach((g) => { const lab = G.label(g), w = ctx.measureText(lab).width; if (gx + 20 + w > M + LW + 6) return;
      ctx.fillStyle = GCOL[g] || "#a9adb5"; ctx.beginPath(); ctx.arc(gx + 6, 381, 6, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "#a9adb5"; ctx.fillText(lab, gx + 20, 388); gx += 20 + w + 24; });
    let nx = M;
    [[stats.rated, "作品に星"], [stats.wished, "作品を見たい"]].forEach(([v, lab]) => { ctx.fillStyle = "#eceae6"; ctx.font = `800 68px ${SERIF}`; ctx.fillText(String(v), nx, 508); const w = ctx.measureText(String(v)).width;
      ctx.fillStyle = "#a9adb5"; ctx.font = `600 20px ${SANS}`; ctx.fillText(lab, nx + w + 10, 503); nx += w + 10 + ctx.measureText(lab).width + 40; });
    { const n = Math.min(5, picks.length), mid = (n - 1) / 2, pw = 184, ph = 276, cx = 890, baseY = 490;
      [...Array(n).keys()].sort((p, q) => Math.abs(q - mid) - Math.abs(p - mid)).forEach((k) => {
        const o = k - mid; ctx.save(); ctx.translate(cx + o * 90, baseY + o * o * 11); ctx.rotate(o * 0.115);
        drawPoster(ctx, ims[k], picks[k], -pw / 2, -ph, pw, ph, 8); ctx.restore(); }); }
    ctx.fillStyle = "#7d828c"; ctx.font = `400 13px ${SANS}`; ctx.fillText(CREDIT, M, H - 26);
  }

  // 4) 終わり：終わりのイベント、好みのタイプ、共有カード、「見たい」の一覧
  let settleTm = null;
  async function finish(reason) {
    if (cur === "thanks") return;   // 連打で終わりの行が二重にできるのを防ぐ
    closeDetail(); flowState.ended = true; saveFlow();
    S.outcome(base(), `end-${user}-${session}-${page}`, { page, consent: 1 });
    S.flush();
    showView("thanks"); setProgress("完了", 1);
    const ty = myType();
    // v0.6.3：名前の出し方に間を作る。本人が高い星をつけた作品のポスターが集まる → 0.8 秒 → 名前が 1 字ずつ → 紙吹雪。動きを減らす設定ではすぐ出る（CSS）
    const fan = $("typeFan"); fan.innerHTML = "";
    const favs = Object.keys(ratings).filter((id) => ratings[id] >= 1 && byId[id] && byId[id].poster).sort((a, b) => ratings[b] - ratings[a] || (tsMap[b] || 0) - (tsMap[a] || 0)).slice(0, 5).map((id) => byId[id]);
    favs.forEach((i, k) => { const o = k - (favs.length - 1) / 2, p = el("div", "poster"), im = img(i.poster, "", p); im.loading = "eager"; p.appendChild(im);
      p.style.setProperty("--x", o * 48 + "px"); p.style.setProperty("--y", o * o * 5 + "px"); p.style.setProperty("--r", o * 8 + "deg"); p.style.setProperty("--d", k * 70 + "ms");
      p.style.zIndex = String(10 - Math.round(Math.abs(o) * 2)); fan.appendChild(p); });
    const tn = $("typeName"); tn.innerHTML = ""; tn.setAttribute("role", "heading"); tn.setAttribute("aria-level", "1"); tn.setAttribute("aria-label", ty.name);
    let nk = 0, ws = null;
    [...ty.name].forEach((ch) => { if (!ws) { ws = el("span", "w"); ws.setAttribute("aria-hidden", "true"); tn.appendChild(ws); }
      const c = el("span", "c", ch); c.style.setProperty("--k", nk++); ws.appendChild(c); if (ch === "・" || ch === " ") ws = null; });
    const beat = 0.95 + nk * 0.075;
    $("thanks").style.setProperty("--late", (beat + 0.35).toFixed(2) + "s");
    if (!reduced()) setTimeout(() => { if (cur === "thanks") { burst(tn, 26); buzz([10, 30, 14]); } }, beat * 1000);
    // v0.6.4：名前が出きったら上の名前を小さくして、カード（名前が大きく入っている）と「友達に送る」を上げる
    const th = $("thanks"); th.classList.remove("settled"); clearTimeout(settleTm); settleTm = setTimeout(() => { if (cur === "thanks") th.classList.add("settled"); }, reduced() ? 0 : (beat + 1.5) * 1000);
    $("typeLine").textContent = ty.line;
    const tg = $("typeGenres"); tg.innerHTML = "";
    ty.genres.forEach((g) => { const sp = el("span"), dot = el("i"); dot.style.setProperty("--c", GCOL[g] || "var(--sub)"); sp.appendChild(dot); sp.appendChild(document.createTextNode(G.label(g))); tg.appendChild(sp); });
    const list = [...wished].map((id) => byId[id]).filter(Boolean);
    const picks = (list.length ? list : lastUpper.map((id) => byId[id]).filter(Boolean)).slice(0, 5);
    const text = `アニメの好みのタイプは「${ty.name}」でした。次に見たいのは ${picks.slice(0, 3).map((i) => "『" + i.title + "』").join("")}`;
    const mark = (how) => S.outcome(base(), `share-${user}-${session}-${how}`, { page, consent: 1 });   // 共有の記録は v0.6.2 と同じ（how = x / save / native。新しい値は足していない）
    // いちばんのボタン：共有の仕組みがある端末（スマホ）では「友達に送る」（記録は従来の native）。ない端末では従来どおり X
    const nat = typeof navigator.share === "function"; let shareFile = null;
    $("shareNative").classList.toggle("hide", !nat); $("shareX").classList.toggle("primary", !nat);
    $("shareX").onclick = () => { mark("x"); window.open("https://twitter.com/intent/tweet?" + new URLSearchParams({ text, url: shareUrl(), hashtags: "アニメの次の一本" }), "_blank", "noopener"); };
    $("shareSave").onclick = () => { mark("save"); try { $("share").toBlob((b) => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "anime_type.png"; a.click(); }); } catch (e) { alert("画像を作れませんでした。画面を長押しして保存してください。"); } };
    $("shareNative").onclick = () => { mark("native");
      const withFile = shareFile && navigator.canShare && navigator.canShare({ files: [shareFile] });
      try { navigator.share(withFile ? { files: [shareFile], text, url: shareUrl() } : { text, url: shareUrl() }).catch(() => {}); } catch (e) { /* 対応しない端末 */ } };
    const box = $("wishSummary"); box.innerHTML = "";
    $("continue").classList.toggle("hide", reason === "exhausted");   // 尽きたあとに「もう少し」を押しても何も出ないので隠す（E-36）
    if (reason === "exhausted") box.appendChild(el("p", "lead", "おすすめできる作品が尽きました。"));
    if (list.length) {   // v0.6.3：見たいに入れた作品は横の 1 列（ポスターだけ。押すと詳細。そこでの星・見たいの変更は mylist-・page = -1 のまま）
      const sh = el("div", "sh"); sh.appendChild(el("h2", "", "見たいに入れた作品")); sh.appendChild(el("span", "", `${list.length} 作品`)); box.appendChild(sh);
      const g = el("div", "hRow"); list.forEach((i) => { const w = el("div", "hp"); w.appendChild(poster(i, Object.assign(mylistOpts(i), { noHeart: true }))); g.appendChild(w); }); box.appendChild(g);
    }
    window.scrollTo(0, 0);
    await drawShare(ty, picks, { rated: nRated(), wished: list.length });
    try { $("share").toBlob((b) => { shareFile = b ? new File([b], "anime_type.png", { type: "image/png" }) : null; }); } catch (e) { /* 画像が読めないときは文とリンクだけ共有 */ }
  }

  $("modeBadge").textContent = mode === "test" ? "テスト（記録は解析に使いません）" : "";
  $("modeBadge").classList.toggle("hide", mode !== "test");
  $("contact").textContent = SITE.contact; $("study").textContent = SITE.studyName;
  // v0.6.3：入口の「はじめる」は同意の板を開くだけ（何も記録しない）。同意の行は、板の中でチェックを入れて「同意して始める」を押したときだけ（v0.6.2 と同じ行）
  $("start").onclick = () => { if (cur !== "consent") return; $("agreeHint").textContent = ""; openSheet("consentSheet"); };
  $("age").onchange = () => { const on = $("age").checked, b = $("agree"); b.classList.toggle("off", !on); b.setAttribute("aria-disabled", on ? "false" : "true"); $("agreeHint").textContent = ""; $("ageRow").classList.remove("need");
    if (on) { buzz(8); b.classList.remove("pulse"); void b.offsetWidth; b.classList.add("pulse"); } };
  $("age").onchange();   // ブラウザが再読み込みでチェックだけ復元しても、ボタンの見た目を合わせる（E-05）
  $("agree").onclick = () => {
    if (cur !== "consent") return;   // 連打で同意の行・最初の評点の画面が二重にできるのを防ぐ（E-16）
    if (!$("age").checked) {   // 押せない理由を、揺れと一言で示す
      $("agreeHint").textContent = "先に「18 歳以上で、内容に同意します」にチェックを入れてください";
      const r = $("ageRow"); r.classList.remove("shake"); void r.offsetWidth; r.classList.add("shake", "need"); buzz([20, 40, 20]); return;   // v0.6.4：字は読み上げ用だけ（板がずれない）。チェックの箱の枠が 2 回光る
    }
    localStorage.setItem("anime_rec_consent", "1");
    S.outcome(base(), `consent-${user}`, { consent: 1 });
    closeSheet("consentSheet"); showView("onboard"); logTransfer(); setupFirstQ(); onboarding(); updateBadge();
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
       "anime_rec_user", "anime_rec_visits", "anime_rec_book_v1", "anime_rec_firstq", "anime_rec_xfer_pending", "anime_rec_memo_v1", "anime_rec_ts_v1", FLOW_KEY, COACH_KEY].forEach((k) => localStorage.removeItem(k));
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
  // v0.6.3：研究の用の 3 つは「…」の板 1 か所に（同意のあとのどの画面でも下にある）
  $("menuBtn").onclick = () => { $("xferBox").classList.add("hide"); openSheet("menuSheet"); };
  $("xfer").onclick = () => showTransfer("xferBox");
  $("withdraw").onclick = withdraw;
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
