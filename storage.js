/* 保存の層（この 1 か所だけが外に送る）。
 * 記録は追記だけのイベント：
 *   kind="impression"：1 候補の表示（出さない候補も）。row_id = user_hash-session-t
 *   kind="outcome"   ：表示への反応（click・watchlist・rating）。row_id で結びつける（行を書き換えない）
 *   kind="withdraw"  ：同意の取り消し（この端末の user_hash の全行の削除依頼）
 * 各イベントに event_id（一意）を付け、送信は flushEvery 件ごと・画面を離れるときにまとめて行い、
 * 失敗したら端末の中に保留して次回に再送する。受け側は event_id で重複を除く（何度送っても 1 回分）。
 * endpoint が空なら送らない（端末の中だけ）。mode="test" のイベントは解析から除く。 */
(function (root) {
  function makeStore(opts) {
    const st = opts.storage, fetchFn = opts.fetchFn, now = opts.now || (() => new Date());
    const QKEY = "anime_rec_queue_v2", AKEY = "anime_rec_all_v2";
    const read = (k) => { try { return JSON.parse(st.getItem(k) || "[]"); } catch (e) { return []; } };
    const write = (k, v) => { try { st.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
    let seq = 0, sending = false;
    const memQ = [];   // 端末への書き込みに失敗した（容量いっぱい等）未送信のイベントをメモリに持つ。画面を閉じるまでは送れる（EDGE_CASES_ja.md E-37）
    const rnd = () => Math.random().toString(36).slice(2, 6);
    const pendingAll = () => { const q = read(QKEY); if (!memQ.length) return q; const have = new Set(q.map((e) => e.event_id)); return q.concat(memQ.filter((e) => !have.has(e.event_id))); };
    function push(ev) {
      seq += 1;
      ev.event_id = ev.event_id || `${ev.user_hash}-${ev.session}-${ev.kind}-${now().getTime()}-${seq}-${rnd()}`;   // 末尾の乱数は、時計が戻った・同じ session を再読み込みで続けたときの衝突を避ける
      ev.mode = opts.mode; ev.ts = now().toISOString(); ev.tz_offset_min = -now().getTimezoneOffset();
      ev.config_version = opts.configVersion;
      const q = read(QKEY); q.push(ev); if (!write(QKEY, q)) memQ.push(ev);
      const a = read(AKEY); a.push(ev); if (!write(AKEY, a.slice(-3000))) write(AKEY, []);      // 端末の中の控え（書き出し用）。端末の容量を守るため最新 3,000 件まで（送信の待ち行列 QKEY が優先）
      if (q.length + memQ.length >= opts.flushEvery) flush();
      return ev;
    }
    const ep = () => (typeof opts.endpoint === "function" ? opts.endpoint() : opts.endpoint);
    async function flush() {
      if (!ep() || sending) return { sent: 0, pending: pendingAll().length };
      const q = pendingAll(); if (!q.length) return { sent: 0, pending: 0 };
      sending = true;
      const batch = q.slice(0, 100);   // keepalive の上限（約 64KB）に収めるため 100 件ずつ
      const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
      const tm = ac ? setTimeout(() => ac.abort(), opts.timeoutMs || 20000) : null;   // 受け口が返事をしないとき、送信中の印が残り続けて以後ずっと送れなくなるのを防ぐ（途中で切れても event_id で重複は除かれる）
      try {
        const res = await fetchFn(ep(), Object.assign({ method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ events: batch }), keepalive: true }, ac ? { signal: ac.signal } : {}));   // 画面を閉じる直前の送信も途中で切れないように
        const js = await res.json();
        if (!js || js.ok !== true) throw new Error("bad response");
        const sentIds = new Set(batch.map((e) => e.event_id));
        write(QKEY, read(QKEY).filter((e) => !sentIds.has(e.event_id)));
        for (let k = memQ.length - 1; k >= 0; k--) if (sentIds.has(memQ[k].event_id)) memQ.splice(k, 1);
        return { sent: batch.length, pending: pendingAll().length };
      } catch (e) {
        return { sent: 0, pending: pendingAll().length, error: String(e) };   // 保留して次回に再送
      } finally { if (tm) clearTimeout(tm); sending = false; }
    }
    // 全部送る（100 件ずつ。失敗したら止める）。再訪の最初・オンライン復帰・取り消しで使う
    async function drain(maxBatches) {
      let total = 0;
      for (let k = 0; k < (maxBatches || 30); k++) { const r = await flush(); if (!r.sent) return { sent: total, pending: r.pending, error: r.error }; total += r.sent; }
      return { sent: total, pending: pendingAll().length };
    }
    // 取り消し：その利用者の未送信イベント（取り消しの依頼そのもの以外）を、送る前に待ち行列から消す
    function dropWhere(fn) { write(QKEY, read(QKEY).filter((e) => !fn(e))); for (let k = memQ.length - 1; k >= 0; k--) if (fn(memQ[k])) memQ.splice(k, 1); }
    return {
      impression: (row) => push(Object.assign({ kind: "impression" }, row)),
      outcome: (base, rowId, patch) => push(Object.assign({ kind: "outcome", row_id: rowId }, base, patch)),
      withdraw: (base) => push(Object.assign({ kind: "withdraw" }, base)),
      flush, drain, dropWhere, pending: pendingAll, all: () => read(AKEY),
    };
  }
  function toCsv(rows) {
    const cols = [...rows.reduce((s, r) => { Object.keys(r).forEach((k) => s.add(k)); return s; }, new Set())];
    const esc = (v) => (v === null || v === undefined ? "" : String(v).replace(/"/g, '""'));
    return [cols.join(",")].concat(rows.map((r) => cols.map((c) => `"${esc(r[c])}"`).join(","))).join("\n");
  }
  function detectMode(loc) {
    if (/[?&]mode=test/.test(loc.search || "")) return "test";
    if (loc.protocol === "file:" || /^(localhost|127\.0\.0\.1)$/.test(loc.hostname || "")) return "test";
    return "prod";
  }
  root.AnimeStorage = { makeStore, toCsv, detectMode };
})(typeof window !== "undefined" ? window : module.exports);
