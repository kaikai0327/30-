// 升星系統（v0.3.0）。規則：data/star_rules.json
//   1★→2★：同陣營 SR ×1
//   2★→3★：同名 ×1 ＋ 同陣營 SR ×1
//   3★→4★：同名 ×1 ＋ 同陣營 SSR ×1
//   4★→5★：同名 ×2 ＋ 同陣營 SSR ×1（解鎖覺醒外觀 appearanceStage = 1）
// 防誤吃：鎖定（locked）或上陣中（在 formation 內）的卡一律不可當材料；
//         「同陣營材料」不收同名卡（同名卡只算同名材料，避免一張卡被算兩次）。
// 背包格式（存檔）：roster = { cards: [{ uid, heroId, stars, locked, appearanceStage }], nextUid }

export class StarUpSystem {
  /**
   * @param {{ characters: Array<object>, rules: object }} deps
   */
  constructor({ characters, rules }) {
    this.byId = new Map(characters.map((c) => [c.id, c]));
    this.rules = rules;
  }

  maxStars() {
    return this.rules.maxStars ?? 5;
  }

  stepFor(stars) {
    return this.rules.steps[String(stars)] || null;
  }

  appearanceStageFor(stars) {
    let stage = 0;
    for (let s = 1; s < stars; s++) if (this.stepFor(s)?.awaken) stage = 1;
    return stage;
  }

  /** 卡片為何不能當材料；可用回傳 null。 */
  protectReason(card, { formation = [], targetUid } = {}) {
    if (card.uid === targetUid) return 'self';
    if (card.locked) return 'locked';
    if (formation.includes(card.uid)) return 'in_formation';
    return null;
  }

  /**
   * 檢查能否升星，並自動挑選材料（星數低者優先）。
   * @param {{cards:Array}} roster
   * @param {number} targetUid
   * @param {{ formation?: number[], materialUids?: number[] }} [opts] materialUids 指定材料時只用這些卡
   * @returns {{ ok:boolean, reason?:string, message:string, missing:Array<object>, plan:{same:number[], faction:number[]}, from?:number, to?:number, awaken?:boolean }}
   */
  check(roster, targetUid, opts = {}) {
    const formation = opts.formation || [];
    const target = roster.cards.find((c) => c.uid === targetUid);
    const empty = { same: [], faction: [] };
    if (!target) return { ok: false, reason: 'no_target', message: '找不到要升星的武將。', missing: [], plan: empty };
    const hero = this.byId.get(target.heroId);
    if (!hero) return { ok: false, reason: 'unknown_hero', message: '武將資料不存在。', missing: [], plan: empty };
    if (target.stars >= this.maxStars())
      return { ok: false, reason: 'max_stars', message: `${hero.name} 已達 ${this.maxStars()}★ 上限。`, missing: [], plan: empty };
    const step = this.stepFor(target.stars);
    if (!step) return { ok: false, reason: 'no_rule', message: '找不到升星規則。', missing: [], plan: empty };

    const ctx = { formation, targetUid };
    let pool = roster.cards.filter((c) => c.uid !== targetUid);
    if (opts.materialUids) {
      const set = new Set(opts.materialUids);
      pool = pool.filter((c) => set.has(c.uid));
    }
    pool.sort((a, b) => a.stars - b.stars || a.uid - b.uid);
    const used = new Set();
    const missing = [];
    const reqs = []; // v0.7：每一項材料需求的明細（含不足者與已滿足者）
    const plan = { same: [], faction: [] };

    // 同名材料
    if (step.same > 0) {
      const all = pool.filter((c) => c.heroId === target.heroId);
      const ok = all.filter((c) => !this.protectReason(c, ctx));
      plan.same = ok.slice(0, step.same).map((c) => c.uid);
      plan.same.forEach((u) => used.add(u));
      const r = this._req(`同名「${hero.name}」`, step.same, plan.same, all, ctx);
      reqs.push(r);
      if (plan.same.length < step.same) missing.push(r);
    }
    // 同陣營指定稀有度材料（不收同名）
    for (const req of step.faction || []) {
      const all = pool.filter((c) => {
        const h = this.byId.get(c.heroId);
        return h && !used.has(c.uid) && c.heroId !== target.heroId && h.faction === hero.faction && h.rarity === req.rarity;
      });
      const ok = all.filter((c) => !this.protectReason(c, ctx));
      const pick = ok.slice(0, req.count).map((c) => c.uid);
      pick.forEach((u) => used.add(u));
      plan.faction.push(...pick);
      const r = this._req(`同陣營 ${req.rarity}`, req.count, pick, all, ctx);
      reqs.push(r);
      if (pick.length < req.count) missing.push(r);
    }

    const base = { from: target.stars, to: target.stars + 1, awaken: !!step.awaken, plan, missing, reqs };
    if (missing.length) {
      return { ...base, ok: false, reason: 'missing_materials', message: `升星材料不足：${missing.map((m) => m.text).join('；')}` };
    }
    return { ...base, ok: true, message: `${hero.name} ${target.stars}★ → ${target.stars + 1}★${step.awaken ? '（解鎖覺醒外觀）' : ''}` };
  }

  _miss(label, need, have, all, ctx) {
    const locked = all.filter((c) => this.protectReason(c, ctx) === 'locked').length;
    const inForm = all.filter((c) => this.protectReason(c, ctx) === 'in_formation').length;
    const notes = [];
    if (locked) notes.push(`已鎖定 ${locked} 張`);
    if (inForm) notes.push(`上陣中 ${inForm} 張`);
    const text = `${label} 還差 ${need - have} 張${notes.length ? `（${notes.join('、')}，受保護不可使用）` : ''}`;
    return { label, need, have, locked, inFormation: inForm, text };
  }

  /** v0.7：需求明細＝_miss 的欄位＋候選卡清單（每張卡的狀態：use 將被使用／spare 可用備品／locked／in_formation）。 */
  _req(label, need, picked, all, ctx) {
    const base = this._miss(label, need, picked.length, all, ctx);
    const set = new Set(picked);
    const cards = all.map((c) => ({ uid: c.uid, heroId: c.heroId, stars: c.stars, status: set.has(c.uid) ? 'use' : this.protectReason(c, ctx) || 'spare' }));
    return { ...base, ok: picked.length >= need, cards };
  }

  /** 執行升星：成功才會移除材料並提升星數（原子操作）。 */
  apply(roster, targetUid, opts = {}) {
    const res = this.check(roster, targetUid, opts);
    if (!res.ok) return res;
    const consumed = new Set([...res.plan.same, ...res.plan.faction]);
    // 再保險一次：任何受保護卡出現在計畫中就中止
    for (const c of roster.cards) {
      if (consumed.has(c.uid) && this.protectReason(c, { formation: opts.formation || [], targetUid })) {
        return { ...res, ok: false, reason: 'protected', message: '材料中含受保護的卡，已中止。' };
      }
    }
    roster.cards = roster.cards.filter((c) => !consumed.has(c.uid));
    const target = roster.cards.find((c) => c.uid === targetUid);
    target.stars += 1;
    target.appearanceStage = this.appearanceStageFor(target.stars);
    return { ...res, consumed: [...consumed], card: target };
  }
}
