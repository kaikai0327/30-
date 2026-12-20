// v0.8.0 任務與成就（data/quests.json）。存檔欄位 save.quests：
//   { day:'YYYY-MM-DD', daily:{ counters:{}, claimed:[] }, totals:{}, claimed:[] }
// 每日任務以本機日期換日重置；成就累計、一次性領取。clears／collect 由存檔即時計算，不另外累加。

const localDay = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function freshQuestState(now = Date.now()) {
  return { day: localDay(now), daily: { counters: {}, claimed: [] }, totals: {}, claimed: [] };
}

export class QuestSystem {
  /** @param {{ config: object, now?: () => number }} o */
  constructor({ config, now = () => Date.now() }) {
    this.cfg = config || { daily: [], achievements: [] };
    this.now = now;
  }

  /** 補齊存檔欄位並處理換日；回傳是否剛換日。 */
  ensure(save) {
    if (!save.quests || typeof save.quests !== 'object') save.quests = freshQuestState(this.now());
    const q = save.quests;
    q.daily ||= { counters: {}, claimed: [] };
    q.daily.counters ||= {};
    q.daily.claimed ||= [];
    q.totals ||= {};
    q.claimed ||= [];
    const today = localDay(this.now());
    if (q.day !== today) {
      q.day = today;
      q.daily = { counters: {}, claimed: [] };
      return true;
    }
    return false;
  }

  /** 記錄事件（pull／battle／kills／starup／idle／levelup）。 */
  track(save, metric, n = 1) {
    if (!n) return;
    this.ensure(save);
    const q = save.quests;
    q.daily.counters[metric] = (q.daily.counters[metric] || 0) + n;
    q.totals[metric] = (q.totals[metric] || 0) + n;
  }

  _metric(save, kind, metric) {
    if (metric === 'clears') return Object.values(save.records || {}).filter((r) => r?.cleared).length;
    if (metric === 'collect') return new Set((save.roster?.cards || []).map((c) => c.heroId)).size;
    const q = save.quests;
    return (kind === 'daily' ? q.daily.counters[metric] : q.totals[metric]) || 0;
  }

  /** @returns {Array<{id,kind,name,desc,target,progress,done,claimed,claimable,reward}>} */
  list(save) {
    this.ensure(save);
    const q = save.quests;
    const rows = [];
    for (const [kind, defs, claimed] of [['daily', this.cfg.daily || [], q.daily.claimed], ['achievement', this.cfg.achievements || [], q.claimed]]) {
      for (const d of defs) {
        const progress = Math.min(d.target, this._metric(save, kind, d.metric));
        const done = progress >= d.target;
        const got = claimed.includes(d.id);
        rows.push({ ...d, kind, progress, done, claimed: got, claimable: done && !got });
      }
    }
    return rows;
  }

  claimableCount(save) {
    return this.list(save).filter((r) => r.claimable).length;
  }

  /**
   * 領取一項（grant 由呼叫端發放：玉璽／銅幣／主公經驗）。
   * @returns {{ ok:boolean, reward?:object, reason?:string }}
   */
  claim(save, id, grant) {
    const row = this.list(save).find((r) => r.id === id);
    if (!row) return { ok: false, reason: 'unknown' };
    if (row.claimed) return { ok: false, reason: 'claimed' };
    if (!row.done) return { ok: false, reason: 'not_done' };
    (row.kind === 'daily' ? save.quests.daily.claimed : save.quests.claimed).push(id);
    grant(row.reward || {});
    return { ok: true, reward: row.reward || {} };
  }

  claimAll(save, grant) {
    const got = { jade: 0, copper: 0, exp: 0, n: 0 };
    for (const r of this.list(save).filter((x) => x.claimable)) {
      const res = this.claim(save, r.id, grant);
      if (!res.ok) continue;
      got.n++;
      for (const k of ['jade', 'copper', 'exp']) got[k] += res.reward[k] || 0;
    }
    return got;
  }

  /** 距每日重置（本機午夜）毫秒數 */
  msToReset() {
    const d = new Date(this.now());
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    return next - d;
  }
}
