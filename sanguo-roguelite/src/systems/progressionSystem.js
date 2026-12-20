// 養成系統（v0.5.0）：武將等級、戰力、共鳴、掛機收益、玩家等級。
// 數值來自 data/progression.json。除了 levelUp／resetLevel／collectIdle／addPlayerExp 會改傳入的存檔資料外，
// 其餘皆為純函式，方便測試與之後搬到伺服器端。

import { buildHeroStats } from './bondSystem.js';

// ---- 純函式 ----------------------------------------------------------------

/**
 * 武將共鳴等級：取帳號內等級最高的前 topN 位武將中的「最低等級」。
 * 武將不足 topN 位時回傳 0（尚未啟動共鳴）。
 * @param {Array<{level?:number}>} cards
 * @param {number} [topN=5]
 * @returns {{ level:number, active:boolean, top:Array<object>, need:number }}
 */
export function computeResonance(cards, topN = 5) {
  const sorted = [...cards].sort((a, b) => (b.level ?? 1) - (a.level ?? 1) || (b.stars ?? 1) - (a.stars ?? 1) || a.uid - b.uid);
  const top = sorted.slice(0, topN);
  if (top.length < topN) return { level: 0, active: false, top, need: topN - top.length };
  return { level: Math.min(...top.map((c) => c.level ?? 1)), active: true, top, need: 0 };
}

/** 預留計算：共鳴生效後，非前 N 名武將的等級視為 max(自身等級, 共鳴等級)。 */
export function effectiveLevel(card, resonance) {
  const own = card.level ?? 1;
  if (!resonance?.active) return own;
  return Math.max(own, resonance.level);
}

export function levelCap(card, cfg) {
  return cfg.hero.levelCapBase + cfg.hero.levelCapPerStar * (card.stars ?? 1);
}

/** 從 level 升到 level+1 的銅幣花費。 */
export function levelUpCost(level, cfg) {
  return Math.round(cfg.hero.costBase * Math.pow(cfg.hero.costGrowth, level - 1));
}

/** 從 Lv1 升到 level 已花費的總銅幣。 */
export function totalSpent(level, cfg) {
  let sum = 0;
  for (let lv = 1; lv < level; lv++) sum += levelUpCost(lv, cfg);
  return sum;
}

export function playerExpToNext(level, cfg) {
  return cfg.player.expBase + cfg.player.expPerLevel * (level - 1);
}

/**
 * 掛機收益（純計算）。
 * @returns {{ minutes:number, capped:boolean, copper:number, jade:number }}
 */
export function idleIncome(lastCollect, now, cfg, mult = 1) {
  const capMin = cfg.idle.capHours * 60;
  const raw = Math.max(0, (now - lastCollect) / 60000);
  const minutes = Math.min(raw, capMin);
  return {
    minutes,
    capped: raw >= capMin,
    copper: Math.floor(minutes * cfg.idle.copperPerMin * mult),
    jade: Math.floor(minutes * cfg.idle.jadePerMin * mult),
    mult,
    capMinutes: capMin,
    msToCap: Math.max(0, (capMin - raw) * 60000),
    perHour: { copper: Math.floor(60 * cfg.idle.copperPerMin * mult), jade: +(60 * cfg.idle.jadePerMin * mult).toFixed(1) },
  };
}

/** v0.8：依最高通關進度（已通關關卡數）計算掛機加成倍率，設上限防膨脹。 */
export function idleMultiplier(records, cfg) {
  const cleared = Object.values(records || {}).filter((r) => r?.cleared).length;
  const per = cfg.idle.progressBonusPerClear ?? 0;
  const max = cfg.idle.progressBonusMax ?? 0;
  return { cleared, mult: +(1 + Math.min(max, cleared * per)).toFixed(3) };
}

// ---- 有狀態的包裝 -----------------------------------------------------------

export class ProgressionSystem {
  /**
   * @param {{ config:object, characters:Map<string,object>, roles:object, rarityScale:object, battle:object, now?:()=>number }} deps
   */
  constructor({ config, characters, roles, rarityScale, battle, now = () => Date.now() }) {
    this.cfg = config;
    this.characters = characters;
    this.roles = roles;
    this.rarityScale = rarityScale;
    this.battle = battle;
    this.now = now;
  }

  /** 面板屬性：攻擊、生命、防禦（與戰鬥同一套公式）。 */
  statsOf(card, { isLeader = false } = {}) {
    const hero = this.characters.get(card.heroId);
    const s = buildHeroStats({
      card,
      hero,
      role: this.roles[hero.role],
      rarityScale: this.rarityScale,
      battle: this.battle,
      isLeader,
      growthPerLevel: this.cfg.hero.growthPerLevel,
    });
    return { atk: Math.round(s.damage * 10) / 10, hp: s.maxHp, def: s.armor };
  }

  powerOf(card, opts) {
    const s = this.statsOf(card, opts);
    const p = this.cfg.power;
    return Math.round(s.hp * p.hp + s.atk * p.atk + s.def * p.def);
  }

  /** 隊伍戰力：只算目前上陣武將。 */
  teamPower(cards, leaderUid) {
    return cards.reduce((sum, c) => sum + this.powerOf(c, { isLeader: c.uid === leaderUid }), 0);
  }

  /** 推薦編隊：同一武將只取一張，依戰力取前 max 名，最高者為主帥。 */
  recommendFormation(cards, max = 5) {
    const best = new Map();
    for (const c of cards) {
      const p = this.powerOf(c);
      const cur = best.get(c.heroId);
      if (!cur || p > cur.p) best.set(c.heroId, { c, p });
    }
    const top = [...best.values()].sort((a, b) => b.p - a.p).slice(0, max);
    return { uids: top.map((x) => x.c.uid), leaderUid: top[0]?.c.uid ?? null };
  }

  resonance(cards) {
    return computeResonance(cards, this.cfg.resonance.topN);
  }

  levelInfo(card) {
    const level = card.level ?? 1;
    const cap = levelCap(card, this.cfg);
    return { level, cap, atCap: level >= cap, cost: level >= cap ? null : levelUpCost(level, this.cfg) };
  }

  /**
   * 升級（times 次，花銅幣；遇上限或銅幣不足就停）。會改 save.copper 與 card.level。
   * @returns {{ ok:boolean, gained:number, spent:number, reason?:string, message:string }}
   */
  levelUp(save, card, times = 1) {
    let gained = 0;
    let spent = 0;
    let reason = null;
    for (let i = 0; i < times; i++) {
      const info = this.levelInfo(card);
      if (info.atCap) {
        reason = 'level_cap';
        break;
      }
      if (save.copper < info.cost) {
        reason = 'insufficient_copper';
        break;
      }
      save.copper -= info.cost;
      card.level = info.level + 1;
      spent += info.cost;
      gained++;
    }
    const msgs = {
      level_cap: `已達等級上限 Lv ${levelCap(card, this.cfg)}（升星可提高上限）`,
      insufficient_copper: `銅幣不足：升到 Lv ${(card.level ?? 1) + 1} 需要 ${levelUpCost(card.level ?? 1, this.cfg)}`,
    };
    if (!gained) return { ok: false, gained, spent, reason, message: msgs[reason] };
    return { ok: true, gained, spent, reason, message: `升至 Lv ${card.level}（花費銅幣 ${spent}）${reason ? `；${msgs[reason]}` : ''}` };
  }

  /** 重置等級：回到 Lv1，返還 refundRate 的已花銅幣。 */
  resetLevel(save, card) {
    const level = card.level ?? 1;
    if (level <= 1) return { ok: false, refund: 0, message: '已是 Lv 1，無需重置' };
    const refund = Math.floor(totalSpent(level, this.cfg) * this.cfg.hero.refundRate);
    card.level = 1;
    save.copper += refund;
    return { ok: true, refund, message: `已重置為 Lv 1，返還銅幣 ${refund}` };
  }

  idlePreview(save) {
    const m = idleMultiplier(save.records, this.cfg);
    return { ...idleIncome(save.idle.lastCollect, this.now(), this.cfg, m.mult), cleared: m.cleared };
  }

  collectIdle(save) {
    const inc = this.idlePreview(save);
    save.copper += inc.copper;
    save.jade += inc.jade;
    save.idle.lastCollect = this.now();
    return inc;
  }

  /** 玩家經驗；回傳升了幾級。 */
  addPlayerExp(save, exp) {
    const p = save.player;
    p.exp += exp;
    let ups = 0;
    while (p.exp >= playerExpToNext(p.level, this.cfg)) {
      p.exp -= playerExpToNext(p.level, this.cfg);
      p.level++;
      ups++;
    }
    return ups;
  }
}
