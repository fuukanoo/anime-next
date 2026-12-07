/* 内容ベースの簡単な推薦 v0.4（式は CONFIG.rec に固定。TMDb の特徴：粗いジャンル・人気・評価）。
 * 利用者のベクトル u_g = Σ (r_i − 3)·x_ig / Σ x_ig（評点 1〜5 の作品だけ、ジャンル g ごと）
 * 類似度 sim_i = (u · x_i) / max(1, |x_i|)、人気 pop_i = log(1+popularity)/log(1+max)、評価 q_i = (vote − 7)/2（投票 20 件未満は 0）
 * スコア s_i = σ(α·sim_i + β·pop_i + δ·q_i + γ) ∈ (0,1)。 */
(function (root) {
  function genreVec(item, vocab) { return vocab.map((g) => (item.genres.includes(g) ? 1 : 0)); }
  function userVec(ratings, itemsById, vocab) {
    const num = vocab.map(() => 0), den = vocab.map(() => 0);
    Object.entries(ratings).forEach(([id, r]) => {
      if (!(r >= 1) || !itemsById[id]) return;
      const x = genreVec(itemsById[id], vocab);
      x.forEach((v, g) => { num[g] += (r - 3) * v; den[g] += v; });
    });
    return num.map((n, g) => (den[g] ? n / den[g] : 0));
  }
  function score(item, u, vocab, popMax, rec) {
    const x = genreVec(item, vocab);
    const nx = x.reduce((a, b) => a + b, 0);
    const sim = x.reduce((a, v, g) => a + v * u[g], 0) / Math.max(1, nx);
    const pop = Math.log(1 + item.popularity) / Math.log(1 + popMax);
    const q = (item.votes || 0) >= 20 ? ((item.vote || 7) - 7) / 2 : 0;
    return 1 / (1 + Math.exp(-(rec.alpha * sim + rec.beta * pop + (rec.delta || 0) * q + rec.gamma)));
  }
  // 「なぜおすすめ？」（v0.6）。利用者の星と作品の特徴（ジャンル・人気・評価）だけから決める。段・探索・スコアの順位は使わない
  // （どの段のどの札にも同じ規則で出すため、段の処置と交絡しない）。乱数も使わない（同じ入力なら同じ答え）。
  // 返す値：{kind:"like", genre, refs:[{id,rating}...]}（星 4 以上でジャンルが重なる作品。重なりの数→星→id の順で先頭が代表）
  //        {kind:"genre", genre} / {kind:"popular"} / {kind:"rated"} / {kind:"fresh"}（重なる作品がないときの代わり）
  function reason(item, ratings, itemsById, vocab, u, popMax) {
    const gs = item.genres || [];
    const refs = [];
    Object.entries(ratings).forEach(([id, r]) => {
      if (!(r >= 4) || id === item.id || !itemsById[id]) return;
      const shared = itemsById[id].genres.filter((g) => gs.includes(g));
      if (shared.length) refs.push({ id, rating: r, n: shared.length, shared });
    });
    const gscore = (g) => { const k = vocab.indexOf(g); return k >= 0 ? u[k] : -Infinity; };
    if (refs.length) {
      refs.sort((a, b) => b.n - a.n || b.rating - a.rating || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const shared = refs[0].shared.slice().sort((a, b) => gscore(b) - gscore(a) || vocab.indexOf(a) - vocab.indexOf(b));
      return { kind: "like", genre: shared[0], refs: refs.slice(0, 3).map((r) => ({ id: r.id, rating: r.rating })) };
    }
    const pg = gs.filter((g) => gscore(g) > 0).sort((a, b) => gscore(b) - gscore(a) || vocab.indexOf(a) - vocab.indexOf(b))[0];
    if (pg) return { kind: "genre", genre: pg };
    const pop = Math.log(1 + item.popularity) / Math.log(1 + popMax);
    if (pop >= 0.75) return { kind: "popular" };
    if ((item.votes || 0) >= 20 && (item.vote || 0) >= 8) return { kind: "rated" };
    return { kind: "fresh" };
  }
  root.AnimeRec = { genreVec, userVec, score, reason };
})(typeof window !== "undefined" ? window : module.exports);
