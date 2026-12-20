// 陣營羈絆與上陣武將數值（v0.3.0）。
// 羈絆（data/bonds.json）：依上陣同陣營人數累進生效
//   2 同：全隊攻速與冷卻效率 +10%
//   3 同：技能範圍與傷害 +20%，並啟動該陣營戰場光環
//   4 同：全隊暴擊 +15%、防線最大血量 +25%
// 一隊最多 5 人，因此最多只會有一個陣營達到 3 人以上。

/** 全隊共用數值（羈絆、局內兵法錦囊都改這裡）。 */
export const TEAM_BASE = Object.freeze({
  damageMult: 1,
  attackIntervalMult: 1,
  skillCooldownMult: 1,
  areaScale: 1,
  projectileBonus: 0,
  pierce: 0,
  split: 0,
  knockbackMult: 1,
  critChance: 0.08,
  critMult: 1.8,
  wallMaxHpMult: 1,
  heroRegenPct: 0,
});

/** 單一武將基礎數值；roles.json 的 stats 覆蓋。 */
export const HERO_BASE = Object.freeze({
  maxHp: 300,
  damage: 10,
  boltCooldown: 0.8,
  boltSpeed: 640,
  boltSize: 10,
  range: 1500,
  projectileCount: 1,
  armor: 0,
});

function applyMods(target, mods) {
  for (const [stat, m] of Object.entries(mods || {})) {
    if (!(stat in target)) continue;
    if (m.mul != null) target[stat] *= m.mul;
    if (m.add != null) target[stat] += m.add;
  }
}

/**
 * @param {Array<{faction:string}>} heroes 上陣武將（角色資料）
 * @param {object} bonds data/bonds.json
 * @returns {{ counts:object, active:Array<{faction:string,count:number,labels:string[],aura:object|null}>, mods:object }}
 */
export function computeBonds(heroes, bonds) {
  const counts = {};
  for (const h of heroes) counts[h.faction] = (counts[h.faction] || 0) + 1;
  const mods = { ...TEAM_BASE };
  const active = [];
  for (const [faction, count] of Object.entries(counts)) {
    const tiers = (bonds?.tiers || []).filter((t) => count >= t.count);
    if (!tiers.length) continue;
    let aura = null;
    for (const t of tiers) {
      applyMods(mods, t.mods);
      if (t.aura && bonds.auras?.[faction]) aura = bonds.auras[faction];
    }
    if (aura) applyMods(mods, aura.mods);
    active.push({ faction, count, labels: tiers.map((t) => `${t.count} 同：${t.label}`), aura });
  }
  return { counts, active, mods };
}

/**
 * 由卡片實例組出戰鬥用武將數值。
 * 稀有度倍率作用在 maxHp 與 damage；星級每升一星 +starBonusPerStar；等級每升一級 +growthPerLevel；主帥額外傷害加成。
 */
export function buildHeroStats({ card, hero, role, rarityScale, battle, isLeader, growthPerLevel = 0 }) {
  const s = { ...HERO_BASE, ...(role?.stats || {}) };
  const rs = rarityScale?.[hero.rarity] ?? 1;
  const star = 1 + (battle?.starBonusPerStar ?? 0.1) * Math.max(0, (card?.stars ?? 1) - 1);
  // v0.5：武將等級成長（Lv1 = ×1，不影響既有平衡基準）
  const lv = 1 + growthPerLevel * Math.max(0, (card?.level ?? 1) - 1);
  s.maxHp = Math.round(s.maxHp * rs * star * lv);
  s.damage = s.damage * rs * star * lv;
  if (isLeader) s.damage *= 1 + (battle?.leaderBonus?.damageMult ?? 0);
  return s;
}
