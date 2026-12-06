/* アニメの次の一本 v0.3（UX の作り直し、手本 MovieLens。設計は UX_DESIGN_ja.md）。
 * 記録の意味は v0.2 と同じ：表示 1 候補 = impression 1 行（出さない候補も）、反応は outcome を row_id で結ぶ。
 * 段の決め方・探索の確率・並びの無作為化は logger.js のまま（研究の要なので変えない）。
 * v0.3 で足した記録：詳細を開いた（click=1）、終わり（row_id=end-…）、続ける（row_id=continue-…）。 */
(function () {
  const L = window.AnimeLogger, R = window.AnimeRec, G = window.GenreJa, CFG = L.CONFIG, SITE = window.ANIME_SITE;
  const DATA = window.ANIME_ITEMS, vocab = DATA.genre_vocab, items = DATA.items;
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const popMax = Math.max(...items.map((i) => i.popularity));
  const $ = (id) => document.getElementById(id);
  const mode = window.AnimeStorage.detectMode(location);
  const MIN_RATED = 5, PAGE_GOAL = 3;

  function getUser() {
    let u = localStorage.getItem("anime_rec_user");
    if (!u) { u = Array.from(crypto.getRandomValues(new Uint8Array(8))).map((b) => b.toString(16).padStart(2, "0")).join(""); localStorage.setItem("anime_rec_user", u); }
    return u;
  }
  const user = getUser();
  const session = Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
  const seed = (parseInt(user.slice(0, 8), 16) ^ Date.now()) >>> 0;
  const rng = L.makeRng(seed);
  const S = window.AnimeStorage.makeStore({ storage: localStorage, fetchFn: fetch.bind(window), endpoint: () => SITE.endpoint,
    mode, flushEvery: CFG.flushEvery, configVersion: CFG.version });
  const qs = new URLSearchParams(location.search);
  const src = (qs.get("src") || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 20);          // 集客の経路（?src=x など）
  const ruleVersion = qs.get("cohort") === "pilot" ? 0 : CFG.ruleVersion;                  // 内部パイロットは rule_version=0
  const base = () => ({ user_hash: user, session, rule_version: ruleVersion, seed, src });
  const ratings = JSON.parse(localStorage.getItem("anime_rec_ratings") || "{}");
  const shown = new Set(JSON.parse(localStorage.getItem("anime_rec_shown") || "[]"));
  const wished = new Set(JSON.parse(localStorage.getItem("anime_rec_wished") || "[]"));
  let page = 0, t = 0, onboardPool = [], onboardShown = 0;

  function saveLocal() {
    localStorage.setItem("anime_rec_ratings", JSON.stringify(ratings));
    localStorage.setItem("anime_rec_shown", JSON.stringify([...shown]));
    localStorage.setItem("anime_rec_wished", JSON.stringify([...wished]));
  }
  const nRated = () => Object.values(ratings).filter((r) => r >= 1).length;
  const genres = (i) => G.labels(i.genres).slice(0, 3);
  function hue(i) { const g = genres(i)[0] || i.title; let h = 0; for (const ch of g) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; }
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

  // ポスターの位置：Commons の自由な画像があれば使い、なければ同じ大きさのジャンルの色のカード（配置を保つ）
  function poster(i, onOpen) {
    const p = el("div", "poster");
    p.style.background = `linear-gradient(160deg,hsl(${hue(i)},55%,52%),hsl(${(hue(i) + 40) % 360},50%,32%))`;
    if (i.img && i.img.thumb) { const im = el("img"); im.src = i.img.thumb; im.alt = i.title; im.loading = "lazy"; p.appendChild(im); }
    else if (i.extract) { p.appendChild(el("span", "syn", i.extract)); }   // 画像の代わりに、紹介文の冒頭を見せる（見たことのない作品の判断の材料）
    else { p.appendChild(el("span", "cap", i.title)); }
    if (genres(i)[0]) p.appendChild(el("span", "gen", genres(i)[0]));
    p.appendChild(el("span", "more", "詳しく"));
    p.title = "押すと詳しく見られます"; p.onclick = onOpen;
    return p;
  }
  // 星（MovieLens と同じく、押した星までが点く。同じ星をもう一度押すと消える＝未評価）
  const LBL = { 0: "見ていない・未評価", 1: "好きではない", 2: "いまひとつ", 3: "ふつう", 4: "好き", 5: "とても好き" };
  function stars(id, onPick) {
    const w = el("div", "stars"), lab = el("span", "lbl");
    const paint = () => { const v = ratings[id] >= 1 ? ratings[id] : 0; w.querySelectorAll("button").forEach((b, k) => b.classList.toggle("on", k < v)); lab.textContent = LBL[v]; };
    [1, 2, 3, 4, 5].forEach((v) => {
      const b = el("button", "", "★"); b.setAttribute("aria-label", `${v}（${LBL[v]}）`);
      b.onclick = (e) => { e.stopPropagation(); ratings[id] = ratings[id] === v ? null : v; saveLocal(); paint(); syncStars(id); onPick && onPick(ratings[id]); };
      w.appendChild(b);
    });
    w.appendChild(lab); w.dataset.item = id; w.__paint = paint; paint();
    return w;
  }
  function syncStars(id) { document.querySelectorAll(`.stars[data-item="${id}"]`).forEach((w) => w.__paint && w.__paint()); }
  function wishBtn(id, onToggle) {
    const b = el("button", "wish"); b.dataset.item = id;
    const paint = () => { const on = wished.has(id); b.classList.toggle("on", on); b.textContent = on ? "✓ 見たいに追加済み" : "＋ 見たい"; };
    b.onclick = (e) => { e.stopPropagation(); wished.has(id) ? wished.delete(id) : wished.add(id); saveLocal(); document.querySelectorAll(`.wish[data-item="${id}"]`).forEach((x) => x.__paint && x.__paint()); onToggle && onToggle(wished.has(id)); };
    b.__paint = paint; paint();
    return b;
  }
  function metaText(i) { return [i.year ? `${i.year}年` : "", i.eps ? `全${i.eps}話` : ""].filter(Boolean).join("・"); }
  function card(i, opts) {
    const c = el("div", "card");
    c.appendChild(poster(i, () => openDetail(i, opts)));
    const b = el("div", "body");
    b.appendChild(el("div", "title", i.title));
    b.appendChild(el("div", "meta", [metaText(i), genres(i).join("・")].filter(Boolean).join(" ｜ ")));
    if (opts.wish) b.appendChild(wishBtn(i.id, opts.onWish));
    b.appendChild(stars(i.id, opts.onRate));
    c.appendChild(b);
    return c;
  }
  // 作品の詳細（MovieLens の作品の頁にあたる）
  function openDetail(i, opts) {
    opts.onOpen && opts.onOpen();
    const d = $("det"); d.innerHTML = "";
    const left = el("div"); left.appendChild(poster(i, () => {}));
    if (i.img && i.img.thumb) {
      const cr = el("div", "small"); const a = el("a", "", "画像の出典");
      a.href = i.img.page; a.target = "_blank"; a.rel = "noopener";
      cr.append("画像：", a, `（${i.img.license}${i.img.artist ? "、" + i.img.artist : ""}）`); left.appendChild(cr);
    }
    const right = el("div");
    const x = el("button", "x", "閉じる ✕"); x.onclick = closeDetail; right.appendChild(x);
    right.appendChild(el("h3", "", i.title));
    right.appendChild(el("div", "meta", [metaText(i), genres(i).join("・")].filter(Boolean).join(" ｜ ")));
    if (i.extract) {
      right.appendChild(el("p", "", i.extract));
      const s = el("div", "small"); const a = el("a", "", "ウィキペディアで詳しく見る ↗"); a.href = i.wp_url; a.target = "_blank"; a.rel = "noopener";
      s.append(a, "（紹介文：ウィキペディア日本語版の記事の冒頭、CC BY-SA 4.0）"); right.appendChild(s);
    } else {
      right.appendChild(el("p", "small", "この作品の紹介文はまだありません。"));
    }
    const act = el("div"); act.style.cssText = "display:flex;flex-direction:column;gap:8px;margin-top:12px";
    if (opts.wish) act.appendChild(wishBtn(i.id, opts.onWish));
    act.appendChild(el("div", "small", "見たことがあれば星を："));
    act.appendChild(stars(i.id, opts.onRate));
    right.appendChild(act);
    d.append(left, right); $("modal").classList.remove("hide");
  }
  function closeDetail() { $("modal").classList.add("hide"); }
  $("modal").onclick = (e) => { if (e.target.id === "modal") closeDetail(); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDetail(); });

  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function setProgress(text, frac) {
    $("progWrap").classList.remove("hide"); $("progText").textContent = text; $("progFill").style.width = Math.min(100, Math.round(frac * 100)) + "%";
  }

  // 1) 最初の評点：人気の上位 80 作品から無作為に 20（MovieLens の新規の利用者の評点と同じ骨組み）。初回の評点も記録する
  function updateOnboard() {
    const n = nRated(), left = Math.max(0, MIN_RATED - n);
    $("toRec").disabled = n < MIN_RATED;
    $("onboardNote").textContent = left ? `あと ${left} 作品で、おすすめに進めます（いま ${n} 作品）` : `${n} 作品に星をつけました。おすすめに進めます`;
    setProgress(`星 ${Math.min(n, MIN_RATED)} / ${MIN_RATED}`, n / MIN_RATED);
  }
  function addOnboard(k) {
    const list = $("onboardList");
    onboardPool.slice(onboardShown, onboardShown + k).forEach((it) => {
      shown.add(it.id);
      list.appendChild(card(it, { onRate: (v) => { updateOnboard(); S.outcome(base(), `onboard-${user}-${it.id}`, { item_id: it.id, page: 0, rating: v >= 1 ? v : null }); } }));
    });
    onboardShown += k; saveLocal();
    if (onboardShown >= onboardPool.length) $("moreOnboard").classList.add("hide");
  }
  function onboarding() {
    onboardPool = shuffle(items.slice(0, 80).slice()); onboardShown = 0; $("onboardList").innerHTML = "";
    addOnboard(CFG.onboardingCount); updateOnboard();
  }

  // 2) おすすめの 1 頁：候補を採点し、ロガーで段を決め、1 候補 = 1 行で記録。段の中の並びは無作為（位置と段・スコアの交絡を断つ）
  function recommend() {
    page += 1;
    const u = R.userVec(ratings, byId, vocab);
    const pool = shuffle(items.filter((i) => i.genres.length && !shown.has(i.id) && !(ratings[i.id] >= 1)).slice(0, CFG.candidatePool));
    if (pool.length < 5) { finish("exhausted"); return; }
    const decided = pool.slice(0, CFG.candidatesPerPage).map((i) => {
      const s = +R.score(i, u, vocab, popMax, CFG.rec).toFixed(4); t += 1;  // 記録する値と段を決める値をそろえる（4 桁に丸めてから判定）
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
    [2, 1].forEach((k) => slots[k].forEach((d) => {
      const out = (patch) => S.outcome(base(), d.rowId, Object.assign({ item_id: d.i.id, page, click: 1 }, patch));
      (k === 2 ? up : lo).appendChild(card(d.i, {
        wish: true, onWish: (on) => out({ watchlist: on ? 1 : 0 }),
        onRate: (v) => out({ rating: v >= 1 ? v : null }),
        onOpen: () => out({}),                                   // 詳細を開いた = click
      }));
    }));
    $("upperList").parentElement.classList.toggle("hide", !slots[2].length);
    $("lowerList").parentElement.classList.toggle("hide", !slots[1].length);
    setProgress(`おすすめ ${Math.min(page, PAGE_GOAL)} / ${PAGE_GOAL} 頁`, page / PAGE_GOAL);
    const last = page >= PAGE_GOAL;
    $("more").textContent = last ? "さらに次のおすすめへ（任意）" : `次のおすすめへ（${page + 1} / ${PAGE_GOAL} 頁）`;
    $("finishBottom").className = last ? "primary" : "";
    $("more").className = last ? "" : "primary";
    $("recNote").textContent = last ? `${PAGE_GOAL} 頁を見終わりました。「これで終わる」で完了です（続けても大丈夫です）。` : `「見たい」${wished.size} 作品。終わるときは「これで終わる」を。`;
    saveLocal(); S.flush();
    window.scrollTo(0, 0);
  }

  // 3) 終わり（研究のために足した区切り）：終わりのイベントを記録し、お礼と「見たい」の一覧を見せる
  function finish(reason) {
    closeDetail();
    S.outcome(base(), `end-${user}-${session}-${page}`, { page, consent: 1 });   // row_id の接頭辞 end- が終わりの印（reason は画面だけ）
    S.flush();
    ["onboard", "rec"].forEach((s) => $(s).classList.add("hide")); $("thanks").classList.remove("hide");
    $("finishTop").classList.add("hide"); setProgress("完了", 1);
    const box = $("wishSummary"); box.innerHTML = "";
    const list = [...wished].map((id) => byId[id]).filter(Boolean);
    if (reason === "exhausted") box.appendChild(el("p", "lead", "おすすめできる作品が尽きました。"));
    if (list.length) {
      box.appendChild(el("p", "", `「見たい」に入れた作品（${list.length}）`));
      const ul = el("ul"); list.forEach((i) => { const li = el("li"); li.textContent = `${i.title}${i.year ? `（${i.year}年）` : ""}`;
        if (i.wp_url) { const a = el("a", "", " ↗"); a.href = i.wp_url; a.target = "_blank"; a.rel = "noopener"; li.appendChild(a); } ul.appendChild(li); });
      box.appendChild(ul);
    }
    window.scrollTo(0, 0);
  }

  $("modeBadge").textContent = mode === "test" ? "テスト（記録は解析に使いません）" : "";
  $("modeBadge").classList.toggle("hide", mode !== "test");
  $("contact").textContent = SITE.contact; $("study").textContent = SITE.studyName; $("pageGoal").textContent = PAGE_GOAL;
  $("age").onchange = () => { $("agree").disabled = !$("age").checked; };
  $("agree").onclick = () => {
    if (!$("age").checked) return;
    localStorage.setItem("anime_rec_consent", "1");
    S.outcome(base(), `consent-${user}`, { consent: 1 });
    $("consent").classList.add("hide"); $("onboard").classList.remove("hide"); onboarding(); window.scrollTo(0, 0);
  };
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
      ["anime_rec_ratings", "anime_rec_shown", "anime_rec_wished", "anime_rec_consent", "anime_rec_all_v2"].forEach((k) => localStorage.removeItem(k));
      document.body.innerHTML = "<main><h1>参加を取り消しました</h1><p>記録の削除を依頼しました。ご協力ありがとうございました。</p></main>";
    });
  }
  $("withdraw").onclick = withdraw; $("withdraw2").onclick = withdraw;
  $("csv").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([window.AnimeStorage.toCsv(S.all())], { type: "text/csv" })); a.download = "anime_rec_events.csv"; a.click(); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") S.flush(); });
  setInterval(() => S.flush(), 30000);
  window.__animeStore = S;   // 動作確認用
})();
