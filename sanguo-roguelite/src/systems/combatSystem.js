// 左守右攻・守線戰鬥（v0.3.0）。
// - 戰場：固定 1600×900 世界座標，對應 16:9 底圖；可走區為 laneTop～laneBottom
// - 我方：3～5 名武將固定站在左側 20～35%（近戰職能在前排、遠程在後排），面向右方，不可移動
// - 防線：最左側城柵，有總血量；敵人碰到防線會持續攻城，血量歸零即敗北
// - 敵軍：從右側生成、向左推進；碰到我方武將會被攔下近身交戰
// - 勝利：撐過關卡時間，或擊破敵軍主將（boss）
// - 攻擊：各武將自動普攻（由左往右的投射物）＋職能技能（自動放招，或關閉後點底部頭像手動施放）
// - 速度：x1／x2（以多次子步進實現，數值穩定）
// - 效能：所有動態物件走 Pool 並有上限；碰撞用空間雜湊
// 本系統不切換遊戲狀態，只透過 pendingLevelUps / outcome 讓 main.js 的狀態機讀取。

import { Pool } from '../core/pool.js';
import { TEAM_BASE, buildHeroStats, computeBonds } from './bondSystem.js';
import { effectiveLevel } from './progressionSystem.js';

const TAU = Math.PI * 2;
/** 敵兵繪製高度 = 碰撞半徑 × 此倍率（只影響外觀，不影響碰撞與平衡）。 */
const ENEMY_DRAW_SCALE = 3.6;
/** 普攻彈繪製尺寸 = 彈體半徑 × 此倍率。 */
const BOLT_DRAW_SCALE = 4.5;
const FONT = '"SG Serif","Noto Serif TC","Songti TC","PMingLiU","MingLiU",serif';

export const CAPS = Object.freeze({ enemies: 450, projectiles: 360, texts: 140, vfx: 110 });
export const HUD_RESERVE = Object.freeze({ top: 46, bottom: 112 });
/** 矮螢幕（手機橫放）使用精簡 HUD，留更多高度給戰場；需與 main.css 的 max-height 媒體查詢一致。 */
export const HUD_RESERVE_COMPACT = Object.freeze({ top: 30, bottom: 76, maxHeight: 520 });
// v0.6：手機橫放（矮且寬）時武將列改到左側直排，戰場往右讓出 left 寬度；對應 v06.css 的 .bhud--side
const ATK_FX = 0.14;
const CAST_FX = 0.5;
/** 前探→回位位移（px，向右為正）。 */
export function heroLunge(h) {
  if (h.castFx > 0) {
    const p = 1 - h.castFx / CAST_FX; // 0→1
    return p < 0.3 ? 16 * (p / 0.3) : p < 0.75 ? 16 - 20 * ((p - 0.3) / 0.45) : -4 * (1 - (p - 0.75) / 0.25);
  }
  if (h.atkFx > 0) return Math.sin((1 - h.atkFx / ATK_FX) * Math.PI) * 6;
  return 0;
}
export const HUD_RESERVE_SIDE = Object.freeze({ top: 30, bottom: 6, left: 96 });
// v0.7：桌機／平板可在設定開啟左側直排（預設關閉，不影響既有驗收）
export const HUD_RESERVE_SIDE_WIDE = Object.freeze({ top: 46, bottom: 8, left: 124 });
export const hudLayoutFor = (w, h, preferSide = false) => (w > h && (h <= HUD_RESERVE_COMPACT.maxHeight || preferSide) ? 'side' : 'bottom');

const xpForLevel = (lv) => Math.round(6 + lv * 5 + Math.pow(lv, 1.6));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

class SpatialHash {
  constructor(cell = 64) {
    this.cell = cell;
    this.map = new Map();
  }
  _k(cx, cy) {
    return (cx + 50000) * 100000 + (cy + 50000);
  }
  clear() {
    if (this.map.size > 4000) this.map.clear();
    else for (const arr of this.map.values()) arr.length = 0;
  }
  insert(o) {
    const k = this._k(Math.floor(o.x / this.cell), Math.floor(o.y / this.cell));
    let arr = this.map.get(k);
    if (!arr) this.map.set(k, (arr = []));
    arr.push(o);
  }
  query(x, y, r, out) {
    out.length = 0;
    const c = this.cell;
    const x0 = Math.floor((x - r) / c);
    const x1 = Math.floor((x + r) / c);
    const y0 = Math.floor((y - r) / c);
    const y1 = Math.floor((y + r) / c);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const arr = this.map.get(this._k(cx, cy));
        if (arr) for (let i = 0; i < arr.length; i++) out.push(arr[i]);
      }
    }
    return out;
  }
}

function resetEnemy(e) {
  e.id = 0; e.type = ''; e.def = null; e.x = 0; e.y = 0; e.r = 18; e.hp = 1; e.maxHp = 1;
  e.speed = 0; e.dmg = 0; e.xp = 1; e.kx = 0; e.ky = 0; e.flash = 0; e.dead = false; e.bob = 0;
  e.atkT = 0; e.state = 'march'; e.blocker = null;
}
function resetProjectile(p) {
  p.x = 0; p.y = 0; p.vx = 0; p.vy = 0; p.ang = 0; p.size = 8; p.damage = 0; p.pierce = 0;
  p.life = 0; p.dead = false; p.vfx = 'bolt_ink'; p.canSplit = false; p.knock = 40; p.owner = null;
  if (p.hits) p.hits.length = 0; else p.hits = [];
}
function resetText(t) {
  t.x = 0; t.y = 0; t.vy = 0; t.t = 0; t.life = 0.7; t.text = ''; t.kind = 'normal'; t.dead = false;
}
function resetVfx(v) {
  v.key = ''; v.x = 0; v.y = 0; v.t = 0; v.life = 0.3; v.s0 = 1; v.s1 = 1; v.a0 = 1; v.rot = 0; v.dead = false;
}

export class CombatSystem {
  /**
   * @param {{ assets: import('../core/assetLoader.js').AssetLoader,
   *           data: { roles: object, enemies: object, rarityScale: object, battle: object, bonds: object } }} deps
   */
  constructor({ assets, data }) {
    this.assets = assets;
    this.data = data;
    const wd = data.battle.world;
    this.world = { w: wd.w, h: wd.h, laneTop: wd.h * wd.laneTop, laneBottom: wd.h * wd.laneBottom };
    this.view = { w: 800, h: 600, zoom: 1, ox: 0, oy: 0, visW: wd.w, hudLayout: 'bottom' };

    this.enemies = new Pool(() => ({}), resetEnemy, { initial: 150, max: CAPS.enemies });
    this.projectiles = new Pool(() => ({}), resetProjectile, { initial: 80, max: CAPS.projectiles });
    this.texts = new Pool(() => ({}), resetText, { initial: 40, max: CAPS.texts });
    this.vfx = new Pool(() => ({}), resetVfx, { initial: 30, max: CAPS.vfx });

    this.grid = new SpatialHash(64);
    this._near = [];
    this._drawList = [];
    this._patternCache = new WeakMap();
    this._uid = 1;

    this.shakeState = { t: 0, dur: 0, mag: 0, x: 0, y: 0 };
    this.heroes = [];
    this.wall = null;
    this.mods = { ...TEAM_BASE };
    this.bonds = null;
    this.stage = null;
    this.time = 0;
    this.outcome = null;
    this.outcomeReason = '';
    this.pendingLevelUps = 0;
    this.level = 1;
    this.xp = 0;
    this.xpNext = xpForLevel(1);
    this.kills = 0;
    this.damageDealt = 0;
    this.spawnAcc = 0;
    this.eliteIdx = 0;
    this.boss = null;
    this.bossSpawned = false;
    this.banner = null;
    this.speed = 1;
    this.autoCast = true;
    this.paused = false;
    /** 繪製圖層開關（截圖／除錯用）；vfx=false 時只畫乾淨人偶 */
    this.layers = { vfx: true };
    /** v0.7 音效掛勾：(name, info) => void；未設定時不發聲 */
    this.onSfx = null;
    /** v0.7 桌機是否也用左側直排武將列（設定頁切換） */
    this.sideHudPref = false;
  }

  _sfx(name, info) {
    if (this.onSfx) this.onSfx(name, info);
  }

  // ---- 版面 ---------------------------------------------------------------

  /** 依畫面大小把 1600×900 世界放進「頂部 HUD 與底部武將列之間」。直式畫面只顯示左側（防線＋前線）。 */
  setView(w, h) {
    const v = this.view;
    v.w = w;
    v.h = h;
    const W = this.world.w;
    const H = this.world.h;
    v.hudLayout = hudLayoutFor(w, h, this.sideHudPref);
    const rs = v.hudLayout === 'side' ? (h <= HUD_RESERVE_COMPACT.maxHeight ? HUD_RESERVE_SIDE : HUD_RESERVE_SIDE_WIDE) : h <= HUD_RESERVE_COMPACT.maxHeight ? HUD_RESERVE_COMPACT : HUD_RESERVE;
    const top = rs.top;
    const left = rs.left || 0;
    const availW = Math.max(200, w - left);
    const availH = Math.max(120, h - top - rs.bottom);
    const aspect = availW / availH;
    v.visW = clamp(H * aspect, 900, W);
    v.zoom = Math.min(availW / v.visW, availH / H);
    v.ox = left + (v.visW >= W ? (availW - W * v.zoom) / 2 : 0);
    v.oy = top + (availH - H * v.zoom) / 2;
  }

  /** 螢幕座標 → 世界座標（測試／點擊用）。 */
  toWorld(sx, sy) {
    const v = this.view;
    return { x: (sx - v.ox) / v.zoom, y: (sy - v.oy) / v.zoom };
  }

  // ---- 開局 ---------------------------------------------------------------

  /**
   * @param {{ team: Array<{card:object, hero:object}>, leaderUid?: number, stage: object }} o
   */
  startRun({ team, leaderUid, stage, resonance = null }) {
    const { battle, roles, rarityScale, bonds } = this.data;
    this.paused = false;
    this.enemies.releaseAll();
    this.projectiles.releaseAll();
    this.texts.releaseAll();
    this.vfx.releaseAll();

    this.stage = stage;
    this.time = 0;
    this.outcome = null;
    this.outcomeReason = '';
    this.pendingLevelUps = 0;
    this.level = 1;
    this.xp = 0;
    this.xpNext = xpForLevel(1);
    this.kills = 0;
    this.damageDealt = 0;
    this.spawnAcc = 0;
    this.eliteIdx = 0;
    this.boss = null;
    this.bossSpawned = false;
    this.banner = { text: `${stage.name}・守住防線！`, t: 0, life: 2.2 };

    this.bonds = computeBonds(
      team.map((m) => m.hero),
      bonds,
    );
    this.mods = { ...this.bonds.mods };

    // 陣型：近戰職能在前排，其餘在後排；各排平均分配可走區高度
    const W = this.world.w;
    const melee = new Set(battle.formation.meleeRoles || []);
    const front = [];
    const back = [];
    const leader = leaderUid ?? team[0]?.card.uid;
    this.heroes = team.map((m, i) => {
      const role = roles[m.hero.role];
      const isLeader = m.card.uid === leader;
      // v0.7 共鳴：等級低於共鳴等級者，以共鳴等級計算戰鬥屬性（存檔等級不變）
      const lv = effectiveLevel(m.card, resonance);
      const statCard = lv !== (m.card.level ?? 1) ? { ...m.card, level: lv } : m.card;
      const stats = buildHeroStats({ card: statCard, hero: m.hero, role, rarityScale, battle, isLeader, growthPerLevel: this.data.progression?.hero?.growthPerLevel ?? 0 });
      const h = {
        idx: i,
        uid: m.card.uid,
        card: m.card,
        level: lv,
        resonated: lv > (m.card.level ?? 1),
        hero: m.hero,
        role,
        skill: role?.skill || { type: 'none', name: '—', cooldown: 99 },
        stats,
        isLeader,
        x: 0,
        y: 0,
        r: 34,
        hp: stats.maxHp,
        boltT: 0.2 + i * 0.13,
        skillT: (role?.skill?.cooldown || 5) * (0.35 + i * 0.08),
        rest: 0,
        flash: 0,
        castFx: 0,
        atkFx: 0, // v0.6.1 普攻前探微動計時
        damageDealt: 0,
        healDone: 0, // v0.8 統計：實際治療量（武將＋防線）
        dmgTaken: 0, // v0.8 統計：實際承傷
        casts: 0,
      };
      (melee.has(m.hero.role) ? front : back).push(h);
      return h;
    });
    if (!front.length || !back.length) {
      // 全近戰或全遠程：拆成兩排避免擠在同一列
      const all = [...front, ...back];
      front.length = 0;
      back.length = 0;
      all.forEach((h, i) => (i % 2 === 0 ? front : back).push(h));
    }
    const place = (arr, x) => {
      const { laneTop, laneBottom } = this.world;
      const span = laneBottom - laneTop;
      arr.forEach((h, i) => {
        h.x = x;
        h.y = laneTop + ((i + 0.5) / arr.length) * span;
      });
    };
    place(front, W * battle.formation.frontX);
    place(back, W * battle.formation.backX);

    const baseWall = stage.wallHp ?? battle.wall.baseHp;
    this.wall = {
      x: W * battle.wall.x,
      baseMax: baseWall,
      maxHp: Math.round(baseWall * this.mods.wallMaxHpMult),
      hp: 0,
      flash: 0,
      dmgTaken: 0,
    };
    this.wall.hp = this.wall.maxHp;
  }

  setSpeed(n) {
    this.speed = n >= 2 ? 2 : 1;
    return this.speed;
  }

  setAutoCast(on) {
    this.autoCast = !!on;
    return this.autoCast;
  }

  /** v0.6：暫停（戰鬥時間、生成、技能冷卻全部停住；HUD 仍可操作）。 */
  setPaused(on) {
    this.paused = !!on;
    return this.paused;
  }

  // ---- 局內兵法錦囊（DraftSystem.apply 的目標介面） ------------------------

  get stats() {
    return this.mods;
  }

  applyInstant(op, value) {
    if (op === 'wallHealPct') {
      const add = this.wall.maxHp * value;
      this.wall.hp = Math.min(this.wall.maxHp, this.wall.hp + add);
      this._addText(this.wall.x + 30, this.world.laneTop + 40, `+${Math.round(add)}`, 'heal');
    } else if (op === 'healTeamPct') {
      for (const h of this.heroes) {
        h.hp = Math.min(h.stats.maxHp, h.hp + h.stats.maxHp * value);
        if (h.rest > 0 && h.hp >= h.stats.maxHp * 0.5) h.rest = 0;
      }
    }
  }

  onStatsChanged(stat) {
    if (stat === 'wallMaxHpMult') {
      const next = Math.round(this.wall.baseMax * this.mods.wallMaxHpMult);
      this.wall.hp += Math.max(0, next - this.wall.maxHp);
      this.wall.maxHp = next;
    }
  }

  // ---- 更新 ---------------------------------------------------------------

  update(dt) {
    if (!this.stage || this.outcome || this.paused) return;
    for (let i = 0; i < this.speed && !this.outcome; i++) this._step(dt);
    this._updateShake(dt);
  }

  _step(dt) {
    this.time += dt;
    this._updateSpawning(dt);

    this.grid.clear();
    const ea = this.enemies.active;
    for (let i = 0; i < ea.length; i++) if (!ea[i].dead) this.grid.insert(ea[i]);

    this._updateHeroes(dt);
    this._updateEnemies(dt);
    this._updateProjectiles(dt);
    this._updateFx(dt);
    this.enemies.sweep((e) => e.dead);
    if (this.wall.flash > 0) this.wall.flash -= dt;

    if (this.banner) {
      this.banner.t += dt;
      if (this.banner.t >= this.banner.life) this.banner = null;
    }

    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this._sfx('levelup');
      this.xpNext = xpForLevel(this.level);
      this.pendingLevelUps++;
      for (const h of this.heroes) this._addVfx('levelup_glow', h.x, h.y - 50, 0.6, 40, 150, 0.8);
    }

    if (this.wall.hp <= 0) {
      this.wall.hp = 0;
      this.outcome = 'defeat';
      this.outcomeReason = '防線失守';
    } else if (this.boss && this.boss.dead) {
      this.outcome = 'victory';
      this.outcomeReason = '擊破敵軍主將';
    } else if (this.time >= this.stage.duration) {
      this.outcome = 'victory';
      this.outcomeReason = '堅守至時限';
    }
  }

  /** 目前波次（1 起算）與總波數；主將登場後顯示主將波。 */
  waveInfo() {
    const waves = this.stage?.waves || [];
    let idx = 0;
    for (let i = 0; i < waves.length; i++) if (this.time >= waves[i].from) idx = i;
    const total = waves.length + (this.stage?.bossAt != null ? 1 : 0);
    if (this.bossSpawned) return { index: total, total, boss: true };
    return { index: idx + 1, total, boss: false };
  }

  _updateSpawning(dt) {
    const sp = this.stage.spawn;
    const rate = Math.min(sp.maxRate, sp.baseRate + sp.rateGrowth * this.time);
    this.spawnAcc += rate * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      this._spawnEnemy(this._pickWaveType());
    }
    const elites = this.stage.elites || [];
    while (this.eliteIdx < elites.length && this.time >= elites[this.eliteIdx]) {
      this.eliteIdx++;
      if (this._spawnEnemy('elite')) this.banner = { text: '精英來襲！', t: 0, life: 1.6 };
    }
    if (!this.bossSpawned && this.stage.bossAt != null && this.time >= this.stage.bossAt) {
      this.bossSpawned = true;
      this.boss = this._spawnEnemy('boss', this.world.laneTop + (this.world.laneBottom - this.world.laneTop) / 2);
      this.banner = { text: '敵軍主將來襲！擊破即勝', t: 0, life: 2.2 };
      this._shake(6, 0.4);
    }
  }

  _pickWaveType() {
    const waves = this.stage.waves;
    let wave = waves[0];
    for (const w of waves) if (this.time >= w.from) wave = w;
    let total = 0;
    for (const k in wave.types) total += wave.types[k];
    let r = Math.random() * total;
    for (const k in wave.types) {
      r -= wave.types[k];
      if (r <= 0) return k;
    }
    return Object.keys(wave.types)[0];
  }

  /** 從右側（畫面可見區右緣外）生成。 */
  _spawnEnemy(typeId, y) {
    const def = this.data.enemies[typeId];
    if (!def) return null;
    const e = this.enemies.acquire();
    if (!e) return null; // 已達上限：不再生成（效能護欄）
    const { laneTop, laneBottom } = this.world;
    const hpScale = 1 + (this.stage.spawn.hpGrowthPerMin || 0) * (this.time / 60);
    e.id = this._uid++;
    e.type = typeId;
    e.def = def;
    e.r = def.radius;
    e.x = this.spawnX() + Math.random() * 60;
    e.y = y ?? laneTop + e.r + Math.random() * (laneBottom - laneTop - e.r * 2);
    e.maxHp = e.hp = Math.round(def.hp * (def.boss ? 1 : hpScale));
    e.speed = def.speed * (0.9 + Math.random() * 0.2);
    e.dmg = def.damage;
    e.xp = def.xp;
    e.bob = Math.random() * TAU;
    e.atkT = def.attackInterval ?? 1;
    return e;
  }

  spawnX() {
    return Math.min(this.world.w, this.view.visW) + 40;
  }

  _updateHeroes(dt) {
    const m = this.mods;
    for (const h of this.heroes) {
      if (h.flash > 0) h.flash -= dt;
      if (h.castFx > 0) h.castFx -= dt;
      if (h.atkFx > 0) h.atkFx -= dt;
      if (h.rest > 0) {
        // 調息中：不攻擊、不擋敵，緩慢回血
        h.rest -= dt;
        h.hp = Math.min(h.stats.maxHp, h.hp + h.stats.maxHp * 0.06 * dt);
        if (h.rest <= 0) {
          h.rest = 0;
          h.hp = Math.max(h.hp, h.stats.maxHp * 0.5);
          this._addText(h.x, h.y - 120, '歸陣', 'heal');
        }
        continue;
      }
      if (m.heroRegenPct > 0) h.hp = Math.min(h.stats.maxHp, h.hp + h.stats.maxHp * m.heroRegenPct * dt);

      // 普攻
      h.boltT -= dt;
      if (h.boltT <= 0) {
        const target = this._pickTarget(h);
        if (target) {
          h.boltT = h.stats.boltCooldown * m.attackIntervalMult;
          this._fireBolts(h, target);
        } else {
          h.boltT = 0.1;
        }
      }

      // 技能
      if (h.skillT > 0) h.skillT -= dt;
      if (h.skillT <= 0) {
        h.skillT = 0;
        if (this.autoCast && this._skillWorthCasting(h)) this._castSkill(h);
      }
    }
  }

  skillCooldown(h) {
    return (h.skill.cooldown || 5) * this.mods.skillCooldownMult;
  }

  /** 底部頭像點擊：手動施放（技能冷卻完成且武將未調息才可）。 */
  castManual(idx) {
    const h = this.heroes[idx];
    if (!h || h.rest > 0 || h.skillT > 0 || this.outcome) return false;
    this._castSkill(h);
    return true;
  }

  /** 威脅度：越接近防線越優先，再考慮與武將的垂直距離。 */
  _pickTarget(h) {
    const ea = this.enemies.active;
    const maxX = this.spawnX() - 20;
    let best = null;
    let bestScore = Infinity;
    for (let i = 0; i < ea.length; i++) {
      const e = ea[i];
      if (e.dead || e.x > maxX) continue;
      const dx = e.x - h.x;
      if (dx < -40 || dx > h.stats.range) continue;
      const score = e.x + Math.abs(e.y - h.y) * 0.6 - (e.def.boss ? 150 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  _fireBolts(h, target) {
    const m = this.mods;
    const n = Math.max(1, Math.round(h.stats.projectileCount + m.projectileBonus));
    const base = Math.atan2(target.y - (h.y - 50), Math.max(30, target.x - h.x));
    const spread = 0.13;
    const dmg = h.stats.damage * m.damageMult;
    h.atkFx = ATK_FX;
    this._sfx('attack');
    for (let i = 0; i < n; i++) {
      const ang = base + (i - (n - 1) / 2) * spread;
      this._spawnProjectile(h, h.x + 24, h.y - 50, ang, dmg, m.pierce, 'bolt_ink', true);
    }
  }

  _spawnProjectile(owner, x, y, ang, damage, pierce, vfx = 'bolt_ink', canSplit = false, speedMult = 1) {
    const p = this.projectiles.acquire();
    if (!p) return null;
    const sp = owner.stats.boltSpeed * speedMult;
    p.owner = owner;
    p.x = x;
    p.y = y;
    p.ang = ang;
    p.vx = Math.cos(ang) * sp;
    p.vy = Math.sin(ang) * sp;
    p.size = owner.stats.boltSize * Math.sqrt(this.mods.areaScale);
    p.damage = damage;
    p.pierce = pierce;
    p.life = (owner.stats.range + 200) / sp;
    p.vfx = vfx;
    p.canSplit = canSplit && this.mods.split > 0;
    p.knock = 50 * this.mods.knockbackMult;
    return p;
  }

  _skillWorthCasting(h) {
    const t = h.skill.type;
    if (t === 'heal') {
      if (this.wall.hp < this.wall.maxHp * 0.92) return true;
      return this.heroes.some((o) => o.rest === 0 && o.hp < o.stats.maxHp * 0.75);
    }
    const reach = t === 'sweep' || t === 'shockwave' ? (h.skill.radius || 120) * this.mods.areaScale * 2.2 : h.stats.range;
    const ea = this.enemies.active;
    const maxX = this.spawnX() - 20;
    for (let i = 0; i < ea.length; i++) {
      const e = ea[i];
      if (e.dead || e.x > maxX) continue;
      if (e.x - h.x < reach && Math.abs(e.y - h.y) < reach) return true;
    }
    return false;
  }

  _castSkill(h) {
    const sk = h.skill;
    const m = this.mods;
    h.skillT = this.skillCooldown(h);
    h.castFx = CAST_FX;
    this._sfx(`skill_${sk.type}`, { hero: h.hero.id });
    h.casts++;
    const R = (sk.radius || 120) * m.areaScale;
    const dmg = h.stats.damage * m.damageMult * (sk.damageMult || 1);
    const knock = (sk.knockback || 0) * m.knockbackMult;
    this._addText(h.x, h.y - 140, sk.name, 'skill');
    switch (sk.type) {
      case 'sweep': {
        const cx = h.x + R * 0.9;
        this._hitCircle(h, cx, h.y, R, dmg, knock);
        this._addVfx(sk.vfx || 'slash_ink', cx, h.y - 30, 0.35, R * 1.2, R * 2.3, 0.95);
        this._shake(4, 0.18);
        break;
      }
      case 'fireburst': {
        const t = this._pickTarget(h);
        const cx = t ? t.x : h.x + 400;
        const cy = t ? t.y : h.y;
        this._hitCircle(h, cx, cy, R, dmg, knock);
        this._addVfx(sk.vfx || 'fire_burst', cx, cy - 20, 0.5, R * 0.8, R * 2.4, 1);
        this._shake(5, 0.22);
        break;
      }
      case 'shockwave': {
        const cx = h.x + R * 0.6;
        this._hitCircle(h, cx, h.y, R, dmg, knock);
        this._addVfx(sk.vfx || 'shield_ring', cx, h.y - 10, 0.45, R * 0.6, R * 2.4, 0.9);
        this._shake(6, 0.25);
        break;
      }
      case 'volley': {
        const t = this._pickTarget(h);
        const base = t ? Math.atan2(t.y - (h.y - 50), Math.max(40, t.x - h.x)) : 0;
        const n = sk.count || 9;
        for (let i = 0; i < n; i++) {
          const ang = base + (i / Math.max(1, n - 1) - 0.5) * 0.9;
          this._spawnProjectile(h, h.x + 24, h.y - 50, ang, dmg, m.pierce + 1, sk.vfx || 'arrow_ink', false, 1.15);
        }
        break;
      }
      case 'heal': {
        const pct = sk.healPct || 0.2;
        for (const o of this.heroes) {
          const add = o.stats.maxHp * pct;
          const before = o.hp;
          o.hp = Math.min(o.stats.maxHp, o.hp + add);
          h.healDone += Math.max(0, o.hp - before);
          if (o.rest > 0 && o.hp >= o.stats.maxHp * 0.5) o.rest = 0;
          this._addVfx(sk.vfx || 'heal_ring', o.x, o.y - 40, 0.5, 30, 110, 0.8);
        }
        if (sk.wallHealPct) {
          const add = this.wall.maxHp * sk.wallHealPct;
          const wb = this.wall.hp;
          this.wall.hp = Math.min(this.wall.maxHp, this.wall.hp + add);
          h.healDone += Math.max(0, this.wall.hp - wb);
          this._addText(this.wall.x + 30, this.world.laneTop + 40, `+${Math.round(add)}`, 'heal');
        }
        if (sk.damageMult) this._hitCircle(h, h.x + R, h.y, R, dmg, knock);
        break;
      }
      default:
        break;
    }
  }

  _hitCircle(owner, x, y, R, dmg, knock) {
    const near = this.grid.query(x, y, R + 50, this._near);
    for (let i = 0; i < near.length; i++) {
      const e = near[i];
      if (e.dead) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      if (dx * dx + dy * dy <= (R + e.r) * (R + e.r)) {
        // 擊退一律往右（遠離防線）
        const ang = Math.atan2(dy * 0.5, Math.max(20, Math.abs(dx) + 20));
        this._damage(owner, e, dmg, ang, knock);
      }
    }
  }

  _updateEnemies(dt) {
    const ea = this.enemies.active;
    const near = this._near;
    const decay = Math.exp(-7 * dt);
    const { laneTop, laneBottom } = this.world;
    const wallX = this.wall.x;
    for (let i = 0; i < ea.length; i++) {
      const e = ea[i];
      if (e.dead) continue;
      if (e.flash > 0) e.flash -= dt;
      e.bob += dt * 8;

      // 擊退
      e.x += e.kx * dt;
      e.y += e.ky * dt;
      e.kx *= decay;
      e.ky *= decay;
      const knocked = Math.abs(e.kx) > 30;

      // 被武將攔截？
      let blocker = null;
      for (const h of this.heroes) {
        if (h.rest > 0) continue;
        const reachY = (h.r + e.r) * 0.95;
        if (Math.abs(e.y - h.y) < reachY && e.x > h.x - h.r && e.x - h.x < h.r + e.r + 4) {
          blocker = h;
          break;
        }
      }

      if (blocker) {
        e.state = 'fight';
        if (e.x < blocker.x + blocker.r + e.r) e.x = blocker.x + blocker.r + e.r;
      } else if (e.x - e.r <= wallX + 6) {
        e.state = 'siege';
        e.x = wallX + 6 + e.r;
      } else {
        e.state = 'march';
        if (!knocked) e.x -= e.speed * dt;
      }

      // 攻擊
      if (e.state !== 'march' && !knocked) {
        e.atkT -= dt;
        if (e.atkT <= 0) {
          e.atkT = e.def.attackInterval ?? 1;
          if (e.state === 'fight') this._hurtHero(blocker, e.dmg);
          else this._hurtWall(e.dmg, e);
        }
      }

      // 分離（只推開，不改行進方向）
      const q = this.grid.query(e.x, e.y, e.r * 2, near);
      for (let j = 0; j < q.length; j++) {
        const o = q[j];
        if (o === e || o.dead) continue;
        const dx = e.x - o.x;
        const dy = e.y - o.y;
        const rr = e.r + o.r;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0 && d2 < rr * rr) {
          const d = Math.sqrt(d2);
          const push = ((rr - d) / rr) * 60 * dt;
          e.y += (dy / d) * push * 1.4;
          if (e.state === 'march') e.x += (dx / d) * push * 0.6;
        }
      }
      e.y = clamp(e.y, laneTop + e.r * 0.5, laneBottom - e.r * 0.3);
      if (e.x > this.world.w + 300) e.x = this.world.w + 300;
    }
  }

  _hurtHero(h, raw) {
    if (!h || h.rest > 0) return;
    const dmg = Math.max(1, Math.round(raw - h.stats.armor));
    h.dmgTaken += Math.min(dmg, Math.max(0, h.hp));
    h.hp -= dmg;
    h.flash = 0.12;
    this._addText(h.x + 10, h.y - 110, `-${dmg}`, 'hurt');
    if (h.hp <= 0) {
      h.hp = 0;
      h.rest = 8;
      this._addText(h.x, h.y - 130, '調息中', 'skill');
      this._shake(3, 0.15);
    }
  }

  _hurtWall(dmg, e) {
    const w = this.wall;
    w.hp -= dmg;
    w.dmgTaken += dmg;
    w.flash = 0.12;
    this._addVfx('hit_spark', w.x + 8, e.y - e.r, 0.18, 20, 46, 0.8);
    if (Math.random() < 0.5) this._addText(w.x + 26, e.y - e.r * 2.2, `-${dmg}`, 'hurt');
    if (dmg >= 20) this._shake(3, 0.12);
  }

  _updateProjectiles(dt) {
    const pa = this.projectiles.active;
    const near = this._near;
    const W = this.world.w;
    for (let i = 0; i < pa.length; i++) {
      const p = pa[i];
      if (p.dead) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0 || p.x > W + 200 || p.y < -100 || p.y > this.world.h + 100) {
        p.dead = true;
        continue;
      }
      const q = this.grid.query(p.x, p.y, p.size + 50, near);
      for (let j = 0; j < q.length; j++) {
        const e = q[j];
        if (e.dead || p.hits.includes(e.id)) continue;
        const dx = e.x - p.x;
        const dy = e.y - e.r - p.y;
        const rr = e.r + p.size;
        if (dx * dx + dy * dy > rr * rr) continue;
        p.hits.push(e.id);
        this._damage(p.owner, e, p.damage, p.ang, p.knock);
        if (p.canSplit) {
          p.canSplit = false;
          const k = this.mods.split;
          for (let s = 1; s <= k; s++) {
            for (const sign of [-1, 1]) {
              const c = this._spawnProjectile(p.owner, p.x, p.y, p.ang + sign * 0.35 * s, p.damage * 0.5, 0, p.vfx, false, 0.9);
              if (c) c.hits.push(e.id);
            }
          }
        }
        if (p.pierce > 0) p.pierce--;
        else {
          p.dead = true;
          break;
        }
      }
    }
    this.projectiles.sweep((p) => p.dead);
  }

  _damage(owner, e, base, ang, knock) {
    const m = this.mods;
    const crit = Math.random() < m.critChance;
    const dmg = Math.max(1, Math.round(base * (crit ? m.critMult : 1) * (0.9 + Math.random() * 0.2)));
    e.hp -= dmg;
    e.flash = 0.08;
    this._sfx('hit');
    const kb = knock * (e.def.boss ? 0.05 : e.def.elite ? 0.15 : e.def.showHp ? 0.5 : 1);
    e.kx += Math.cos(ang) * kb;
    e.ky += Math.sin(ang) * kb * 0.4;
    this.damageDealt += dmg;
    if (owner) owner.damageDealt += dmg;
    this._addText(e.x, e.y - e.r * 2.4, String(dmg), crit ? 'crit' : 'normal');
    this._addVfx('hit_spark', e.x, e.y - e.r, 0.18, e.r * 1.2, e.r * 2.6, 0.9);
    if (e.hp <= 0 && !e.dead) {
      e.dead = true;
      this.kills++;
      this.xp += e.xp;
      this._addVfx('ink_puff', e.x, e.y - e.r * 0.6, 0.35, e.r * 1.5, e.r * 3, 0.8);
      if (e.def.elite) this._shake(e.def.boss ? 10 : 5, e.def.boss ? 0.5 : 0.25);
    }
  }

  _updateFx(dt) {
    const ta = this.texts.active;
    for (let i = 0; i < ta.length; i++) {
      const t = ta[i];
      t.t += dt;
      t.y -= t.vy * dt;
      t.vy *= Math.exp(-4 * dt);
      if (t.t >= t.life) t.dead = true;
    }
    this.texts.sweep((t) => t.dead);
    const va = this.vfx.active;
    for (let i = 0; i < va.length; i++) {
      const v = va[i];
      v.t += dt;
      if (v.t >= v.life) v.dead = true;
    }
    this.vfx.sweep((v) => v.dead);
  }

  _addText(x, y, text, kind) {
    const t = this.texts.acquire();
    if (!t) return;
    t.x = x + (Math.random() - 0.5) * 10;
    t.y = y;
    t.text = text;
    t.kind = kind;
    t.vy = kind === 'crit' ? 90 : kind === 'skill' ? 40 : 60;
    t.life = kind === 'crit' ? 0.9 : kind === 'skill' ? 1.1 : 0.65;
  }

  _addVfx(key, x, y, life, s0, s1, a0) {
    const v = this.vfx.acquire();
    if (!v) return;
    v.key = key;
    v.x = x;
    v.y = y;
    v.life = life;
    v.s0 = s0;
    v.s1 = s1;
    v.a0 = a0;
    // 有方向的特效（橫掃向右、升級向上）不隨機旋轉；見 manifest vfx.orient
    const orient = this.assets.get('vfx', key).entry?.orient;
    v.rot = orient ? 0 : Math.random() * TAU;
  }

  _shake(mag, dur) {
    const st = this.shakeState;
    const left = st.dur > 0 ? st.mag * Math.max(0, 1 - st.t / st.dur) : 0;
    if (mag >= left) {
      st.mag = mag;
      st.dur = dur;
      st.t = 0;
    }
  }

  _updateShake(dt) {
    const st = this.shakeState;
    st.x = st.y = 0;
    if (st.dur <= 0 || st.t >= st.dur) return;
    st.t += dt;
    const k = st.mag * Math.max(0, 1 - st.t / st.dur);
    st.x = (Math.random() * 2 - 1) * k;
    st.y = (Math.random() * 2 - 1) * k;
  }

  // ---- 渲染 ---------------------------------------------------------------

  /** 非戰鬥畫面的背景（標題、編隊、抽卡）。 */
  renderBackdrop(ctx, t, bgKey) {
    const { w, h } = this.view;
    const rec = this.assets.get('bg', bgKey);
    ctx.save();
    if (rec.ok) {
      const s = Math.max(w / rec.nw, h / rec.nh) * 1.08;
      const dw = rec.nw * s;
      const dh = rec.nh * s;
      const pan = (Math.sin(t * 0.12) * 0.5 + 0.5) * (dw - w);
      ctx.drawImage(rec.image, -pan, (h - dh) / 2, dw, dh);
    } else {
      let pat = this._patternCache.get(rec.image);
      if (!pat) {
        pat = ctx.createPattern(rec.image, 'repeat');
        this._patternCache.set(rec.image, pat);
      }
      ctx.translate(-((t * 18) % rec.nw), 0);
      ctx.fillStyle = pat || this.assets.fallback.paper;
      ctx.fillRect(0, 0, w + rec.nw, h);
    }
    ctx.restore();
  }

  _drawGround(ctx) {
    const { w: W, h: H } = this.world;
    const rec = this.assets.get('bg', this.stage.bgKey);
    if (rec.ok) {
      // 底圖略大於 16:9 時等比填滿世界框
      const s = Math.max(W / rec.nw, H / rec.nh);
      ctx.drawImage(rec.image, (W - rec.nw * s) / 2, (H - rec.nh * s) / 2, rec.nw * s, rec.nh * s);
    } else {
      let pat = this._patternCache.get(rec.image);
      if (!pat) {
        pat = ctx.createPattern(rec.image, 'repeat');
        this._patternCache.set(rec.image, pat);
      }
      ctx.fillStyle = pat || this.assets.fallback.paper;
      ctx.fillRect(0, 0, W, H);
    }
    // 遠景區淡化，讓可走區更清楚
    const g = ctx.createLinearGradient(0, 0, 0, this.world.laneTop);
    g.addColorStop(0, 'rgba(244,236,216,0.0)');
    g.addColorStop(1, 'rgba(244,236,216,0.25)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, this.world.laneTop);
  }

  _drawWall(ctx) {
    const w = this.wall;
    const { laneTop, laneBottom } = this.world;
    const ratio = w.hp / w.maxHp;
    const art = this.assets.get('bg', 'wall_palisade');
    if (art.ok) {
      // 美術版木柵（選配）：底部對齊可走區下緣，高度涵蓋整條防線
      const hgt = laneBottom - laneTop + 140;
      const wid = (art.nw / art.nh) * hgt;
      ctx.drawImage(art.image, w.x - wid / 2, laneBottom + 20 - hgt, wid, hgt);
      if (w.flash > 0 || ratio < 0.3) {
        ctx.globalAlpha = w.flash > 0 ? 0.35 : 0.15;
        ctx.fillStyle = '#c8452c';
        ctx.fillRect(w.x - wid / 2, laneBottom + 20 - hgt, wid, hgt);
        ctx.globalAlpha = 1;
      }
      return;
    }
    // 地面陰影帶
    ctx.fillStyle = 'rgba(43,42,40,0.12)';
    ctx.fillRect(w.x - 30, laneTop - 10, 44, laneBottom - laneTop + 20);
    // 木柵：受損越重缺口越多
    const n = 22;
    const step = (laneBottom - laneTop + 40) / n;
    for (let i = 0; i < n; i++) {
      const broken = ((i * 7919) % 100) / 100 > ratio + 0.05;
      const y0 = laneTop - 40 + i * step;
      const hgt = broken ? 34 : 86;
      const x = w.x - 14 + (i % 2) * 6;
      ctx.fillStyle = w.flash > 0 ? '#c8452c' : broken ? '#8f7b62' : '#6b5338';
      ctx.fillRect(x, y0 + 40 - hgt * 0.5, 14, hgt * 0.5 + step);
      ctx.fillStyle = '#2b2a28';
      ctx.beginPath();
      ctx.moveTo(x, y0 + 40 - hgt * 0.5);
      ctx.lineTo(x + 7, y0 + 40 - hgt * 0.5 - 12);
      ctx.lineTo(x + 14, y0 + 40 - hgt * 0.5);
      ctx.fill();
    }
    // 橫木
    ctx.fillStyle = '#4a3826';
    ctx.fillRect(w.x - 20, laneTop + 10, 10, laneBottom - laneTop - 20);
    // 軍旗
    ctx.fillStyle = '#c8452c';
    ctx.fillRect(w.x - 40, laneTop - 70, 34, 24);
    ctx.fillStyle = '#2b2a28';
    ctx.fillRect(w.x - 42, laneTop - 74, 3, 90);
  }

  render(ctx) {
    if (!this.stage) return;
    const v = this.view;
    const { w: W, h: H } = this.world;
    ctx.save();
    ctx.fillStyle = '#e9e0c9';
    ctx.fillRect(0, 0, v.w, v.h);
    ctx.translate(v.ox + this.shakeState.x, v.oy + this.shakeState.y);
    ctx.scale(v.zoom, v.zoom);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, Math.min(W, v.visW), H);
    ctx.clip();

    this._drawGround(ctx);
    this._drawWall(ctx);

    // v0.6.1：戰鬥待機不畫常駐特效（原羈絆光環脈動已移除；羈絆效果照常生效，顯示在編隊頁）

    // 單位層：依 y 排序
    const list = this._drawList;
    list.length = 0;
    const R = this.spawnX() + 80;
    const ea = this.enemies.active;
    for (let i = 0; i < ea.length; i++) if (!ea[i].dead && ea[i].x < R) list.push(ea[i]);
    for (const h of this.heroes) list.push(h);
    list.sort((a, b) => a.y - b.y);
    ctx.fillStyle = 'rgba(70,58,44,0.2)';
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      ctx.beginPath();
      ctx.ellipse(o.x, o.y, o.r * 1.1, o.r * 0.4, 0, 0, TAU);
      ctx.fill();
    }
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o.hero) this._drawHero(ctx, o);
      else this._drawEnemy(ctx, o);
    }

    // 獨立 VFX 圖層（投射物＋特效）：只在普攻、施放技能、命中時產生，待機時此層為空
    if (this.layers.vfx) this._drawVfxLayer(ctx);

    // 跳字
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const ta = this.texts.active;
    for (let i = 0; i < ta.length; i++) {
      const t = ta[i];
      const k = t.t / t.life;
      const pop = k < 0.15 ? 1 + (0.15 - k) * 3 : 1;
      const size = (t.kind === 'crit' ? 34 : t.kind === 'skill' ? 30 : t.kind === 'normal' ? 22 : 24) * pop;
      ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      ctx.font = `900 ${size}px ${FONT}`;
      ctx.lineWidth = t.kind === 'crit' || t.kind === 'skill' ? 6 : 5;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle =
        t.kind === 'crit' ? '#c8452c' : t.kind === 'hurt' ? '#b0281a' : t.kind === 'heal' ? '#2f8f5b' : t.kind === 'skill' ? '#3f6fb5' : '#2b2a28';
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    ctx.restore();

    this._drawHud(ctx);
  }

  _drawEnemy(ctx, e) {
    const bob = e.state === 'march' ? -Math.abs(Math.sin(e.bob)) * 3 : Math.sin(e.bob * 0.5) * 1.5;
    const lunge = e.state !== 'march' && e.atkT < 0.15 ? -8 : 0;
    // 敵人一律面向左（防線方向）；manifest facing:"left" 表示原圖已面向左，不需翻轉
    const flip = this.assets.get('chars', e.def.assetKey).entry?.facing !== 'left';
    this.assets.draw(ctx, 'chars', e.def.assetKey, e.x + lunge, e.y + bob, { height: e.r * ENEMY_DRAW_SCALE, flipX: flip });
    if (e.flash > 0) this._flashSprite(ctx, e.def.assetKey, e.x + lunge, e.y + bob, { height: e.r * ENEMY_DRAW_SCALE, flipX: flip }, 0.9);
    if (e.def.showHp && e.hp < e.maxHp) {
      const bw = e.r * 2.2;
      const by = e.y - e.r * (ENEMY_DRAW_SCALE + 0.3);
      ctx.fillStyle = 'rgba(43,42,40,0.35)';
      ctx.fillRect(e.x - bw / 2, by, bw, 6);
      ctx.fillStyle = e.def.elite ? '#c8452c' : '#c9962e';
      ctx.fillRect(e.x - bw / 2, by, bw * Math.max(0, e.hp / e.maxHp), 6);
    }
  }

  /** v0.6.1：獨立 VFX 圖層。待機期間 projectiles／vfx 皆為空，不會有常駐粒子。 */
  _drawVfxLayer(ctx) {
    // 投射物
    const pa = this.projectiles.active;
    for (let i = 0; i < pa.length; i++) {
      const pr = pa[i];
      this.assets.draw(ctx, 'vfx', pr.vfx, pr.x, pr.y, { size: pr.size * BOLT_DRAW_SCALE, rotation: pr.ang });
    }

    // 特效
    const va = this.vfx.active;
    for (let i = 0; i < va.length; i++) {
      const fx = va[i];
      const k = fx.t / fx.life;
      const e = 1 - (1 - k) * (1 - k);
      this.assets.draw(ctx, 'vfx', fx.key, fx.x, fx.y, { size: fx.s0 + (fx.s1 - fx.s0) * e, alpha: fx.a0 * (1 - k), rotation: fx.rot });
    }
  }

  /** 受擊閃白：用 lighter 疊一次同一張圖，只亮角色本身的像素（不再畫白圓）。 */
  _flashSprite(ctx, key, x, y, opt, amount) {
    const prev = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    this.assets.draw(ctx, 'chars', key, x, y, { ...opt, alpha: Math.min(1, amount) });
    ctx.globalCompositeOperation = prev;
  }

  _drawHero(ctx, h) {
    const col = this.assets.factionColor(h.hero.faction);
    const resting = h.rest > 0;
    ctx.strokeStyle = col.fill;
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.55; // 靜態陣營腳圈（辨識用，不脈動）
    ctx.beginPath();
    ctx.ellipse(h.x, h.y, h.r * 1.4, h.r * 0.5, 0, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = resting ? 0.45 : 1;
    // v0.6.1 微動：待機只有 1px 呼吸；普攻前探 6px、放招前探 16px 後回位（後段帶一點後座）
    const bob = resting ? 0 : Math.sin(this.time * 2 + h.idx) * 1;
    const height = this.data.battle.heroHeight || 128;
    const dx = heroLunge(h);
    this.assets.draw(ctx, 'chars', h.hero.assetKey, h.x + dx, h.y + bob, { height });
    if (h.flash > 0) this._flashSprite(ctx, h.hero.assetKey, h.x + dx, h.y + bob, { height }, (h.flash / 0.12) * 0.8);
    ctx.globalAlpha = 1;
    // 生命條
    const bw = 70;
    const by = h.y + 12;
    ctx.fillStyle = 'rgba(43,42,40,0.35)';
    ctx.fillRect(h.x - bw / 2, by, bw, 7);
    ctx.fillStyle = resting ? '#8a8378' : h.hp / h.stats.maxHp < 0.3 ? '#c8452c' : '#3f9d6b';
    ctx.fillRect(h.x - bw / 2, by, bw * (h.hp / h.stats.maxHp), 7);
    // 主帥旗
    if (h.isLeader) {
      const fx = h.x - 30;
      const fy = h.y - height - 6;
      ctx.fillStyle = '#2b2a28';
      ctx.fillRect(fx, fy, 3, 40);
      ctx.fillStyle = '#c8452c';
      ctx.fillRect(fx + 3, fy, 28, 22);
      ctx.fillStyle = '#fff8ee';
      ctx.font = `900 17px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('帥', fx + 17, fy + 12);
    }
    if (resting) {
      ctx.font = `900 22px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#fff';
      ctx.strokeText('調息中', h.x, h.y - height * 0.55);
      ctx.fillStyle = '#5b5650';
      ctx.fillText('調息中', h.x, h.y - height * 0.55);
    }
  }

  _drawHud(ctx) {
    const { w } = this.view;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const outlined = (text, x, y, size, align, color = '#2b2a28') => {
      ctx.font = `800 ${size}px ${FONT}`;
      ctx.textAlign = align;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
    };

    // 最上緣：軍功（經驗）條
    ctx.fillStyle = 'rgba(43,42,40,0.12)';
    ctx.fillRect(0, 0, w, 5);
    ctx.fillStyle = '#3e9c84';
    ctx.fillRect(0, 0, w * Math.min(1, this.xp / this.xpNext), 5);

    // 右上：時間／波次／擊破
    const remain = Math.max(0, this.stage.duration - this.time);
    const mm = String(Math.floor(remain / 60)).padStart(2, '0');
    const ss = String(Math.floor(remain % 60)).padStart(2, '0');
    const wv = this.waveInfo();
    const compact = w < 560;
    outlined(`${mm}:${ss}`, w - 14, 22, compact ? 20 : 24, 'right');
    outlined(`${wv.boss ? '主將波' : `第 ${wv.index}/${wv.total} 波`}・擊破 ${this.kills}・Lv ${this.level}`, w - 14, 44, compact ? 11 : 13, 'right', '#4a4642');

    // 上方中央：防線血量
    const bw = Math.min(compact ? 150 : 300, w * 0.36);
    const bx = compact ? Math.max(140, w * 0.42 - bw / 2) : w / 2 - bw / 2; // 避開左上角缺圖 badge
    const ratio = clamp(this.wall.hp / this.wall.maxHp, 0, 1);
    outlined('防線', bx - 8, 18, 14, 'right', '#6b5338');
    ctx.fillStyle = 'rgba(43,42,40,0.25)';
    ctx.fillRect(bx, 11, bw, 14);
    ctx.fillStyle = ratio < 0.3 ? '#c8452c' : '#c9962e';
    ctx.fillRect(bx, 11, bw * ratio, 14);
    ctx.strokeStyle = '#2b2a28';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx, 11, bw, 14);
    outlined(`${Math.ceil(this.wall.hp)}/${this.wall.maxHp}`, bx + bw / 2, 18, 11, 'center');

    // 主將血條
    if (this.boss && !this.boss.dead) {
      const r = this.boss.hp / this.boss.maxHp;
      ctx.fillStyle = 'rgba(43,42,40,0.25)';
      ctx.fillRect(bx, 31, bw, 8);
      ctx.fillStyle = '#7d2615';
      ctx.fillRect(bx, 31, bw * r, 8);
      outlined(this.boss.def.name, bx - 8, 35, 11, 'right', '#7d2615');
    }

    if (this.banner) {
      const b = this.banner;
      const k = b.t / b.life;
      ctx.globalAlpha = k < 0.15 ? k / 0.15 : k > 0.75 ? (1 - k) / 0.25 : 1;
      outlined(b.text, w / 2, this.view.h * 0.3, compact ? 22 : 30, 'center', '#c8452c');
      ctx.globalAlpha = 1;
    }
  }

  // ---- 給 UI／結算用 -------------------------------------------------------

  heroStatus(h) {
    if (h.rest > 0) return { kind: 'rest', text: `調息中 ${Math.ceil(h.rest)}s`, cd: 1 };
    const cd = this.skillCooldown(h);
    if (h.skillT > 0) return { kind: 'cd', text: `${h.skillT.toFixed(1)}s`, cd: h.skillT / cd };
    return { kind: 'ready', text: this.autoCast ? '就緒' : '點擊施放', cd: 0 };
  }

  getSummary() {
    if (!this.stage) return null;
    return {
      team: this.heroes.map((h) => ({ name: h.hero.name, heroId: h.hero.id, role: h.hero.role, faction: h.hero.faction, damage: Math.round(h.damageDealt), heal: Math.round(h.healDone), taken: Math.round(h.dmgTaken), casts: h.casts, isLeader: h.isLeader })),
      wallTaken: Math.round(this.wall.dmgTaken || 0),
      stage: this.stage,
      outcome: this.outcome,
      reason: this.outcomeReason,
      time: this.time,
      level: this.level,
      kills: this.kills,
      damage: Math.round(this.damageDealt),
      wall: { hp: Math.ceil(this.wall.hp), maxHp: this.wall.maxHp },
      bonds: this.bonds?.active || [],
    };
  }
}
