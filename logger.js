/* アニメの推薦サイトのロガー（研究の要）。ブラウザでも Node でも動く純粋な関数だけ。
 * 行動 = 推薦欄の段 slot ∈ {0: 出さない, 1: 下段, 2: 上段}（K=3、順序つき）。
 * 決定的なルール：slot_rule = スコア s の区間（閾値 t1 < t2）。
 * 探索（R145 の教訓）：s が閾値 t_k から幅 w 以内のときだけ、確率 epsB で境界の向こう側の段を出す。
 *   評価で使う閾値のずらしは、この帯の幅 w 以内に限る（手順書の草案に記載）。
 * p_slot は方策全体の確率から計算して記録する。 */
(function (root) {
  const CONFIG = {
    version: "anime-rec-v0.6.7",   // v0.6.7：v0.6.6 の題名の影の直しが、長い題名で 3 行目を見せてしまった退行（N4）と、低い画面でポスターの上が切れる件（N5）の修正だけ（CSS）。記録の決まりは同じ。v0.6.6：講評（CRITIC_v065_ja.md）の新しい見た目の不具合 3 件だけ（ホームの題名の影の四角、おすすめの下の帯の数をその場で直す、スマホのホームの手前のポスターを大きく）。記録の決まりは同じ。v0.6.5：講評（CRITIC_v064_ja.md）の 6 節の見た目の不具合 11 件だけ（板を閉じる動き、「いちおし」が奇数のときの最後の札を横長に、再読み込みでホームが上から、共有カードの 1〜2 枚、題名 1 行の札の空き、縦長の画面のホームの 1 枚目、好みの棒の見せ方、ほか）。新しい列・row_id の接頭辞・共有の値なし。段・探索・並び・候補の規則・再開の規則は同じ。見せ方が変わるので解析は版で分ける（DESIGN_v06_ja.md の v0.6.5 の節）。v0.6.4：講評（CRITIC_v063_ja.md）を受けた見た目だけの直し（札の題名・理由の行の高さを固定、吹き出しは 1 つずつ、知らせは 1 枚、同意の板の 4 点目を 2 行に分ける（文は同じ）・注意の字は読み上げ用だけ、あらすじは 4 行＋「続きを読む」（記録しない）、空のホーム、横長の共有カード、DVD のジャケットなど 10 作品のポスターと背景画像の URL の差し替え、TMDB の表記）。新しい列・row_id の接頭辞・共有の値なし。段・探索・並び・候補の規則・再開の規則は同じ。見せ方が変わるので解析は版で分ける（DESIGN_v06_ja.md の v0.6.4 の節）。v0.6.3：講評（CRITIC_v062_ja.md）を受けた見た目と操作の直しだけ（入口はポスターの壁＋「はじめる」→ 同意は下から出る板。同意の中身・チェック・18 歳以上・同意の行は同じ。説明の丸札と STEP をやめる、原作は絵のボタン、理由の行を大きく短く、研究の用の 3 つは「…」の板、終わりの画面の演出、日本語でないポスターの差し替え）。新しい列・row_id の接頭辞・共有の値なし。段・探索・並び・候補の規則・再開の規則は同じ。処置の見せ方が変わるので解析は版で分ける（DESIGN_v06_ja.md の v0.6.3 の節）。v0.6.2：再訪のホーム画面の作り直し（HOME_REDESIGN_SPEC_ja.md。見た目だけ。ホームに出すのは本人が星・見たいを付けた作品だけで impression は作らない。ホームからの星・見たいの変更は mylist-・page = -1）。新しい row_id の接頭辞なし。段・探索・並び・候補の規則・再開の規則は同じ。v0.6.1：想定外の動き（途中離脱・再読み込み・戻る・連打・オフライン・複数タブ）への対応（EDGE_CASES_ja.md）。新しい row_id の接頭辞なし。段・探索・並び・候補の規則は同じ。v0.6：マイリスト（row_id の頭 mylist-・book*-mylist-、page = -1）・星の後からの修正・「なぜおすすめ？」（星と作品の特徴だけ、どの段にも同じ規則）・自由記述メモは端末の中だけ・再訪の入口の選択（DESIGN_v06_ja.md）。段・探索・並び・候補の規則は v0.5.2 と同じ。v0.5.2：「原作で読んだ」の札（row_id の頭 book1-/book0-）と最初の頁の「見たい」、文字を減らした画面。v0.5.1：監査の修正（rating=0 は星を外した、番号の形、取り消しで番号も消す、多タブの同期、引き継ぎリンク・任意の 1 問、性的な描写が主な作品を候補から除外。AUDIT_v05_independent_ja.md）。段・探索・並びの規則は同じ。v0.5：見た目と使い心地だけ作り直し（DESIGN_v05_ja.md）。記録の意味・段・探索・並びの規則は v0.4.1 と同じ。v0.4：作品を TMDb の最新・定番に、見た目を大きなポスターに（UX_DESIGN_ja.md §v0.4）。段・探索・並びの規則は v0.2 と同じ。推薦の式だけ TMDb の特徴に合わせた（rec）
    thresholds: [0.35, 0.60],            // t1, t2（模擬の候補のスコアのおよそ 3 分位、R149 草案）
    explore: { local: { on: true, epsB: 0.5, w: 0.08 } },  // 模擬で探索の行 ≥ 2,000（README の根拠）,
    ruleVersion: 1,
    candidatesPerPage: 30,
    flushEvery: 20,                      // 送信のまとめの件数
    candidatePool: 240,                  // 候補 = まだ見ていないジャンルつき作品のうち人気の上位 240 から無作為に 30
    onboardingCount: 20,
    rec: { alpha: 1.4, beta: 1.0, delta: 0.5, gamma: -0.8 },   // s = σ(α·類似度 + β·人気(0〜1) + δ·評価 + γ)。模擬の利用者 300 人で段がおよそ 3 等分（0.35/0.29/0.36）、境界の帯 0.35 になるよう公開前に固定
  };

  function makeRng(seed) {                         // mulberry32
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function ruleSlot(s, cfg) {
    const [t1, t2] = cfg.thresholds;
    return s >= t2 ? 2 : s >= t1 ? 1 : 0;
  }

  // 方策全体の段の確率 probs[0..2] と内訳
  function slotProbs(s, cfg) {
    const slotRule = ruleSlot(s, cfg);
    const probs = [0, 0, 0];
    let pLocal = 0, slotLocal = null, boundary = null;
    const L = cfg.explore.local;
    if (L.on) {
      cfg.thresholds.forEach((t, k) => {
        const d = Math.abs(s - t);
        if (d < L.w && (boundary === null || d < boundary.d)) boundary = { k: k + 1, t, d };
      });
      if (boundary) {
        // 閾値 t_k の下側の段は k-1、上側は k。向こう側を出す
        slotLocal = slotRule >= boundary.k ? boundary.k - 1 : boundary.k;
        pLocal = L.epsB;
        probs[slotLocal] += pLocal;
      }
    }
    probs[slotRule] += 1 - pLocal;
    return { slotRule, probs, pLocal, slotLocal, boundary };
  }

  function chooseSlot(s, cfg, rng) {
    const sp = slotProbs(s, cfg);
    let slot = sp.slotRule, explore = 0;
    if (sp.pLocal > 0 && rng() < sp.pLocal) { slot = sp.slotLocal; explore = 1; }
    return { slot, slotRule: sp.slotRule, explore, pSlot: sp.probs[slot],
             boundaryK: sp.boundary ? sp.boundary.k : null };
  }

  root.AnimeLogger = { CONFIG, makeRng, ruleSlot, slotProbs, chooseSlot };
})(typeof window !== "undefined" ? window : module.exports);
