// 抽卡系統（v0.3.0）。
// 規格：data/gacha_pools.json
//   - 機率 UR 3% / SSR 17% / SR 80%
//   - 小保底：連續 ssrEvery 抽未出 SSR 以上 → 本抽必為 SSR 以上（UR 依原相對機率）
//   - 大保底：連續 urAt 抽未出 UR → 本抽必為 UR
//   - 活動池：7 天輪替 featured；UR 有 featuredShare 機率為 UP，歪了則下一隻 UR 必為 UP
//   - 輪替換期時，記錄上期未出 UR 的累積抽數到 refunds（返還比例待定，先只留紀錄）
// 本系統不碰貨幣與背包：只回傳結果與花費，由 main.js 扣款、入庫、存檔。
// 狀態可序列化（exportState / importState）以便存檔與雲端同步。

const DAY = 86400000;

function freshPity() {
  return { sinceSSR: 0, sinceUR: 0, guaranteeFeatured: false, total: 0 };
}

export class GachaSystem {
  /**
   * @param {{ characters: Array<object>, config: object, rng?: () => number, now?: () => number }} deps
   */
  constructor({ characters, config, rng = Math.random, now = () => Date.now() }) {
    this.config = config;
    this.rng = rng;
    this.now = now;
    this.byId = new Map(characters.map((c) => [c.id, c]));
    const phase = config.currentPhase ?? 1;
    // 卡池只收「已開放」且非預留欄位的武將
    this.eligible = characters.filter((c) => !c.placeholder && (c.unlockPhase ?? 1) <= phase);
    this.byRarity = { UR: [], SSR: [], SR: [] };
    for (const c of this.eligible) this.byRarity[c.rarity]?.push(c);
    this.state = { pity: {}, refunds: [], rotationId: null, history: [] };
  }

  exportState() {
    return JSON.parse(JSON.stringify(this.state));
  }

  importState(s) {
    if (!s || typeof s !== 'object') return;
    this.state = { pity: s.pity || {}, refunds: s.refunds || [], rotationId: s.rotationId ?? null, history: s.history || [] };
  }

  getPools() {
    return this.config.pools;
  }

  pool(poolId) {
    return this.config.pools.find((p) => p.id === poolId) || null;
  }

  pityOf(poolId) {
    if (!this.state.pity[poolId]) this.state.pity[poolId] = freshPity();
    return this.state.pity[poolId];
  }

  /** 目前輪替資訊：{ id, index, featured:[heroId], endsAt } */
  rotationInfo(poolId = 'event') {
    const p = this.pool(poolId);
    const rot = p?.rotation;
    if (!rot) return null;
    const start = Date.parse(`${rot.start}T00:00:00+08:00`);
    const period = (rot.days || 7) * DAY;
    const idx = Math.max(0, Math.floor((this.now() - start) / period));
    const list = rot.featured;
    return {
      id: `${poolId}#${idx}`,
      index: idx,
      featured: list[idx % list.length],
      endsAt: start + (idx + 1) * period,
    };
  }

  /** 輪替換期：記錄上期累積並重置活動池保底。回傳新紀錄或 null。 */
  checkRotation() {
    const info = this.rotationInfo('event');
    if (!info) return null;
    if (this.state.rotationId === info.id) return null;
    let record = null;
    const prev = this.state.pity.event;
    if (this.state.rotationId && prev && prev.total > 0) {
      const per = this.config.rotationRefund?.jadePerPityPull ?? 0;
      record = { rotationId: this.state.rotationId, pullsWithoutUR: prev.sinceUR, refundJade: prev.sinceUR * per, at: this.now() };
      this.state.refunds.push(record);
    }
    this.state.pity.event = freshPity();
    this.state.rotationId = info.id;
    return record;
  }

  cost(count) {
    const c = this.config.cost || {};
    return count >= 10 ? (c.ten ?? 1600) * Math.ceil(count / 10) : (c.single ?? 160) * count;
  }

  /**
   * @param {string} poolId
   * @param {number} count 1 或 10
   * @param {number} [jade] 若提供則檢查餘額
   * @returns {{ ok:boolean, reason?:string, cost:number, results:Array<{heroId:string, rarity:string, featured:boolean, pity:string|null}> }}
   */
  pull(poolId, count = 1, jade = Infinity) {
    const pool = this.pool(poolId);
    if (!pool) return { ok: false, reason: 'unknown_pool', cost: 0, results: [] };
    if (!this.eligible.length) return { ok: false, reason: 'empty_pool', cost: 0, results: [] };
    const cost = this.cost(count);
    if (jade < cost) return { ok: false, reason: 'insufficient_jade', cost, results: [] };
    if (pool.type === 'event') this.checkRotation();
    const results = [];
    for (let i = 0; i < count; i++) results.push(this._one(pool));
    for (const r of results) this.state.history.push({ pool: poolId, heroId: r.heroId, rarity: r.rarity, at: this.now() });
    if (this.state.history.length > 200) this.state.history.splice(0, this.state.history.length - 200);
    return { ok: true, cost, results };
  }

  _one(pool) {
    const cfg = this.config;
    const pity = this.pityOf(pool.id);
    const rates = cfg.rates;
    pity.total++;
    let rarity;
    let via = null;
    if (pity.sinceUR + 1 >= cfg.pity.urAt) {
      rarity = 'UR';
      via = 'ur';
    } else {
      const r = this.rng();
      if (r < rates.UR) rarity = 'UR';
      else if (r < rates.UR + rates.SSR) rarity = 'SSR';
      else rarity = 'SR';
      if (rarity === 'SR' && pity.sinceSSR + 1 >= cfg.pity.ssrEvery) {
        // 小保底：在 SSR+ 中依原相對機率決定 UR／SSR
        rarity = this.rng() < rates.UR / (rates.UR + rates.SSR) ? 'UR' : 'SSR';
        via = 'ssr';
      }
    }
    if (!this.byRarity[rarity].length) rarity = this.byRarity.SSR.length ? 'SSR' : 'SR';

    let hero;
    let featured = false;
    if (rarity === 'UR' && pool.type === 'event') {
      const info = this.rotationInfo(pool.id);
      const ups = (info?.featured || []).map((id) => this.byId.get(id)).filter((c) => c && this.eligible.includes(c));
      if (ups.length && (pity.guaranteeFeatured || this.rng() < (pool.featuredShare ?? 0.5))) {
        hero = ups[Math.floor(this.rng() * ups.length)];
        featured = true;
        pity.guaranteeFeatured = false;
      } else {
        const others = this.byRarity.UR.filter((c) => !ups.includes(c));
        hero = (others.length ? others : this.byRarity.UR)[Math.floor(this.rng() * (others.length || this.byRarity.UR.length))];
        if (ups.length) pity.guaranteeFeatured = true;
      }
    } else {
      const list = this.byRarity[rarity];
      hero = list[Math.floor(this.rng() * list.length)];
    }

    if (rarity === 'UR') {
      pity.sinceUR = 0;
      pity.sinceSSR = 0;
    } else {
      pity.sinceUR++;
      pity.sinceSSR = rarity === 'SSR' ? 0 : pity.sinceSSR + 1;
    }
    return { heroId: hero.id, rarity, featured, pity: via };
  }
}
