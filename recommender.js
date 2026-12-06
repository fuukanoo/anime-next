/* 内容ベースの簡単な推薦（式は CONFIG.rec に固定）。
 * 利用者のベクトル u_g = Σ (r_i − 3)·x_ig / Σ x_ig（評点 1〜5 の作品だけ、ジャンル g ごと）
 * 作品の類似度 sim_i = (u · x_i) / max(1, |x_i|)、スコア s_i = σ(α·sim_i + β·pop_i + γ) ∈ (0,1)。 */
(function (root) {
  function genreVec(item, vocab) { return vocab.map((g) => (item.genres.includes(g) ? 1 : 0)); }
  function userVec(ratings, itemsById, vocab) {
    const num = vocab.map(() => 0), den = vocab.map(() => 0);
    Object.entries(ratings).forEach(([id, r]) => {
      if (!(r >= 1)) return;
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
    return 1 / (1 + Math.exp(-(rec.alpha * sim + rec.beta * pop + rec.gamma)));
  }
  root.AnimeRec = { genreVec, userVec, score };
})(typeof window !== "undefined" ? window : module.exports);
