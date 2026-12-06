(function () {
  const L = window.AnimeLogger, R = window.AnimeRec, G = window.GenreJa, CFG = L.CONFIG, SITE = window.ANIME_SITE;
  const DATA = window.ANIME_ITEMS, vocab = DATA.genre_vocab, items = DATA.items;
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const popMax = Math.max(...items.map((i) => i.popularity));
  const $ = (id) => document.getElementById(id);
  const mode = window.AnimeStorage.detectMode(location);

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
  let page = 0, t = 0;

  function saveLocal() {
    localStorage.setItem("anime_rec_ratings", JSON.stringify(ratings));
    localStorage.setItem("anime_rec_shown", JSON.stringify([...shown]));
  }
  function meta(i) { return [i.year, G.labels(i.genres).slice(0, 3).join("・")].filter(Boolean).join(" ｜ "); }
  function starButtons(id, onPick) {
    const wrap = document.createElement("div"); wrap.className = "stars";
    ["未視聴", 1, 2, 3, 4, 5].forEach((v) => {
      const b = document.createElement("button"); b.textContent = v === "未視聴" ? v : "★" + v;
      if ((ratings[id] || "未視聴") === v) b.classList.add("on");
      b.onclick = () => { ratings[id] = v; saveLocal(); wrap.querySelectorAll("button").forEach((x) => x.classList.remove("on")); b.classList.add("on"); onPick && onPick(v); };
      wrap.appendChild(b);
    });
    return wrap;
  }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // 初回：人気の上位 80 作品から 20 作品を無作為に（MovieLens の初回の評点と同じ骨組み）。初回の評点も記録する
  function onboarding() {
    const pool = shuffle(items.slice(0, 80).slice());
    const list = $("onboardList"); list.innerHTML = "";
    pool.slice(0, CFG.onboardingCount).forEach((it) => {
      shown.add(it.id);
      const c = document.createElement("div"); c.className = "card";
      c.innerHTML = `<div class="title"></div><div class="meta"></div>`;
      c.querySelector(".title").textContent = it.title; c.querySelector(".meta").textContent = meta(it);
      c.appendChild(starButtons(it.id, (v) => {
        $("ratedCount").textContent = Object.values(ratings).filter((r) => r >= 1).length;
        S.outcome(base(), `onboard-${user}-${it.id}`, { item_id: it.id, page: 0, rating: v === "未視聴" ? null : v });
      }));
      list.appendChild(c);
    });
    saveLocal();
  }

  // 推薦の 1 頁：候補を採点し、ロガーで段を決め、1 候補 = 1 行で記録。段の中の並びは無作為（位置と段・スコアの交絡を断つ）
  function recommend() {
    page += 1;
    const u = R.userVec(ratings, byId, vocab);
    const pool = shuffle(items.filter((i) => i.genres.length && !shown.has(i.id) && !(ratings[i.id] >= 1)).slice(0, CFG.candidatePool));
    if (pool.length < 5) { $("upperList").innerHTML = "<p class='sub'>おすすめできる作品が尽きました。ありがとうございました。</p>"; $("lowerList").innerHTML = ""; return; }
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
      const c = document.createElement("div"); c.className = "card";
      c.innerHTML = `<div class="title"></div><div class="meta"></div>`;
      c.querySelector(".title").textContent = d.i.title; c.querySelector(".meta").textContent = meta(d.i);
      const row = document.createElement("div"); row.className = "row";
      const w = document.createElement("button"); w.textContent = "見たい";
      w.onclick = () => { w.classList.toggle("on"); S.outcome(base(), d.rowId, { item_id: d.i.id, page, click: 1, watchlist: w.classList.contains("on") ? 1 : 0 }); };
      row.appendChild(w); c.appendChild(row);
      c.appendChild(starButtons(d.i.id, (v) => S.outcome(base(), d.rowId, { item_id: d.i.id, page, click: 1, rating: v === "未視聴" ? null : v })));
      (k === 2 ? up : lo).appendChild(c);
    }));
    saveLocal(); S.flush();
    window.scrollTo(0, 0);
  }

  $("modeBadge").textContent = mode === "test" ? "テスト（記録は解析に使いません）" : "";
  $("contact").textContent = SITE.contact; $("study").textContent = SITE.studyName;
  $("agree").onclick = () => {
    if (!$("age").checked) { alert("18 歳以上の方のみご参加いただけます。"); return; }
    localStorage.setItem("anime_rec_consent", "1");
    S.outcome(base(), `consent-${user}`, { consent: 1 });
    $("consent").classList.add("hide"); $("onboard").classList.remove("hide"); onboarding();
  };
  $("toRec").onclick = () => { $("onboard").classList.add("hide"); $("rec").classList.remove("hide"); recommend(); };
  $("more").onclick = recommend;
  $("withdraw").onclick = () => {
    if (!confirm("この端末の記録の削除を依頼し、参加をやめます。よろしいですか？")) return;
    S.withdraw(base()); S.flush().then(() => {
      ["anime_rec_ratings", "anime_rec_shown", "anime_rec_consent", "anime_rec_all_v2"].forEach((k) => localStorage.removeItem(k));
      document.body.innerHTML = "<main><h1>参加を取り消しました</h1><p>記録の削除を依頼しました。ご協力ありがとうございました。</p></main>";
    });
  };
  $("csv").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([window.AnimeStorage.toCsv(S.all())], { type: "text/csv" })); a.download = "anime_rec_events.csv"; a.click(); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") S.flush(); });
  setInterval(() => S.flush(), 30000);
  window.__animeStore = S;   // 動作確認用
})();
