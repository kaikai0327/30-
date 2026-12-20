// 抽卡系統（Phase 1 空殼，尚未接入 UI 與存檔）。
// 收到抽卡規格（機率、保底、常駐／活動池、7 天輪替）後在此實作；介面先固定，方便 UI 先串。
//
// 預計資料：data/gacha_pools.json
//   { pools: [{ id, name, type: 'standard'|'event', rates: { UR, SSR, SR },
//               featured: [characterId], pity: { hard, softStart }, window?: { start, end } }] }
//
// 預計回傳：
//   pull(poolId, count) → { ok: true, results: [{ characterId, rarity, isNew, isFeatured }], pity }
//   失敗 → { ok: false, reason: 'unknown_pool' | 'not_enough_currency' | 'not_implemented' }

export class GachaSystem {
  /**
   * @param {{ characters: Array<object>, pools?: Array<object>, rng?: () => number }} deps
   */
  constructor({ characters, pools = [], rng = Math.random }) {
    this.characters = characters;
    this.pools = pools;
    this.rng = rng;
  }

  /** 目前可抽的卡池（之後依時間窗過濾活動池）。 */
  getPools() {
    return this.pools;
  }

  /** @returns {{ ok: boolean, reason?: string, results: Array<object> }} */
  pull(poolId, count = 1) {
    void poolId;
    void count;
    return { ok: false, reason: 'not_implemented', results: [] };
  }
}
