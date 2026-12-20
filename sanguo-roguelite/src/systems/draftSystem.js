// 局內肉鴿：兵法／錦囊三選一。
// 詞條定義來自 data/draft_cards.json（資料驅動），本系統只負責「加權抽選、堆疊上限、套用效果」。
// 效果格式：{ stat, op: 'add' | 'mul', value } 或 { op: 'healPct', value }。

export class DraftSystem {
  /**
   * @param {Array<object>} cards draft_cards.json 的 cards
   * @param {() => number} [rng]
   */
  constructor(cards, rng = Math.random) {
    this.cards = cards;
    this.byId = new Map(cards.map((c) => [c.id, c]));
    this.rng = rng;
    this.stacks = new Map();
    this.history = [];
  }

  reset() {
    this.stacks.clear();
    this.history.length = 0;
  }

  stackOf(id) {
    return this.stacks.get(id) || 0;
  }

  /** 加權不重複抽出 n 張（排除已達上限者）。可選數不足時回傳較少，全滿時回傳空陣列。 */
  roll(n = 3) {
    const pool = this.cards.filter((c) => this.stackOf(c.id) < (c.maxStacks ?? Infinity));
    const picks = [];
    while (picks.length < n && pool.length) {
      let total = 0;
      for (const c of pool) total += c.weight ?? 1;
      let r = this.rng() * total;
      let idx = pool.length - 1;
      for (let i = 0; i < pool.length; i++) {
        r -= pool[i].weight ?? 1;
        if (r <= 0) {
          idx = i;
          break;
        }
      }
      const [card] = pool.splice(idx, 1);
      picks.push({ ...card, stack: this.stackOf(card.id) });
    }
    return picks;
  }

  /** 套用到玩家（combatSystem 的 player），回傳新的堆疊數。 */
  apply(cardId, player) {
    const card = this.byId.get(cardId);
    if (!card) {
      console.warn(`[draft] 未知詞條 ${cardId}`);
      return 0;
    }
    const s = player.stats;
    for (const fx of card.effects || []) {
      if (fx.op === 'healPct') {
        player.hp = Math.min(s.maxHp, player.hp + s.maxHp * fx.value);
        continue;
      }
      if (!(fx.stat in s)) {
        console.warn(`[draft] ${cardId} 指向未知數值 ${fx.stat}，已略過`);
        continue;
      }
      if (fx.op === 'add') {
        s[fx.stat] += fx.value;
        if (fx.stat === 'maxHp') player.hp += fx.value; // 加上限同時補等量
      } else if (fx.op === 'mul') {
        s[fx.stat] *= fx.value;
      }
    }
    player.hp = Math.min(s.maxHp, player.hp);
    const n = this.stackOf(cardId) + 1;
    this.stacks.set(cardId, n);
    this.history.push(cardId);
    return n;
  }

  /** 結算用：目前 Build 清單 [{card, stack}]。 */
  getBuild() {
    return [...this.stacks.entries()].map(([id, stack]) => ({ card: this.byId.get(id), stack }));
  }
}
