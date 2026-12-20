// 俯視 2.5D 割草戰鬥原型。
// - 移動：WASD／方向鍵／觸控搖桿（Input）
// - 自動攻擊：普攻投射物（冷卻）＋職能自動技能（冷卻）
// - 敵潮：依 stages.json 的生成率與波次權重，精英定時登場
// - 碰撞：空間雜湊格（SpatialHash）避免 O(n²)
// - 效能：所有動態物件走 Pool，且有同時存活上限；畫面外不繪製
// - 2.5D：依 y 排序繪製＋腳底橢圓陰影
// 本系統不直接切換遊戲狀態，只透過 pendingLevelUps / outcome 讓 main.js 的狀態機讀取。

import { Pool } from '../core/pool.js';

const TAU = Math.PI * 2;
const FONT = '"Noto Serif TC","Songti TC","PMingLiU","MingLiU",serif';

export const CAPS = Object.freeze({ enemies: 450, projectiles: 320, gems: 380, texts: 140, vfx: 90 });

/** 基礎數值；roles.json 的 stats 會覆蓋，draft 詞條也是改這些欄位。 */
export const BASE_STATS = Object.freeze({
  maxHp: 100,
  moveSpeed: 170,
  damage: 10,
  damageMult: 1,
  boltCooldown: 0.75,
  attackIntervalMult: 1,
  boltSpeed: 460,
  boltSize: 9,
  boltRange: 430,
  projectileCount: 1,
  pierce: 0,
  areaScale: 1,
  skillCooldownMult: 1,
  critChance: 0.08,
  critMult: 1.8,
  pickupRadius: 90,
  regen: 0,
  armor: 0,
});

const xpForLevel = (lv) => Math.round(5 + lv * 4 + Math.pow(lv, 1.5));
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
  e.id = 0; e.type = ''; e.def = null; e.x = 0; e.y = 0; e.r = 14; e.hp = 1; e.maxHp = 1;
  e.speed = 0; e.dmg = 0; e.xp = 1; e.kx = 0; e.ky = 0; e.flash = 0; e.dead = false; e.bob = 0;
}
function resetProjectile(p) {
  p.x = 0; p.y = 0; p.vx = 0; p.vy = 0; p.ang = 0; p.size = 8; p.damage = 0; p.pierce = 0;
  p.life = 0; p.dead = false; p.vfx = 'bolt_ink';
  if (p.hits) p.hits.length = 0; else p.hits = [];
}
function resetGem(g) {
  g.x = 0; g.y = 0; g.value = 1; g.magnet = false; g.dead = false; g.speed = 0;
}
function resetText(t) {
  t.x = 0; t.y = 0; t.vy = 0; t.t = 0; t.life = 0.7; t.text = ''; t.kind = 'normal'; t.dead = false;
}
function resetVfx(v) {
  v.key = ''; v.x = 0; v.y = 0; v.t = 0; v.life = 0.3; v.s0 = 1; v.s1 = 1; v.a0 = 1; v.rot = 0; v.dead = false;
}

export class CombatSystem {
  /**
   * @param {{ assets: import('../core/assetLoader.js').AssetLoader, input: import('../core/input.js').Input,
   *           data: { roles: object, enemies: object, rarityScale: object } }} deps
   */
  constructor({ assets, input, data }) {
    this.assets = assets;
    this.input = input;
    this.data = data;
    this.view = { w: 800, h: 600, zoom: 1 };

    this.enemies = new Pool(() => ({}), resetEnemy, { initial: 150, max: CAPS.enemies });
    this.projectiles = new Pool(() => ({}), resetProjectile, { initial: 80, max: CAPS.projectiles });
    this.gems = new Pool(() => ({}), resetGem, { initial: 120, max: CAPS.gems });
    this.texts = new Pool(() => ({}), resetText, { initial: 40, max: CAPS.texts });
    this.vfx = new Pool(() => ({}), resetVfx, { initial: 30, max: CAPS.vfx });

    this.grid = new SpatialHash(64);
    this._near = [];
    this._drawList = [];
    this._patternCache = new WeakMap();
    this._uid = 1;

    this.cam = { x: 0, y: 0 };
    this.shakeState = { t: 0, dur: 0, mag: 0, x: 0, y: 0 };
    this.player = null;
    this.stage = null;
    this.time = 0;
    this.outcome = null;
    this.pendingLevelUps = 0;
    this.spawnAcc = 0;
    this.eliteIdx = 0;
    this.banner = null;
    this.arena = null;
  }

  setView(w, h) {
    this.view.w = w;
    this.view.h = h;
    this.view.zoom = clamp(Math.min(w, h) / 720, 0.62, 1.1);
  }

  // ---- 固定構圖戰場（manifest bg.mode = "fixed"） -----------------------------

  /** 底圖為固定構圖時，戰場是有邊界的競技場；缺圖或非 fixed 時回傳 null（無限拼接地面）。 */
  _arenaFor(stage) {
    const rec = this.assets.get('bg', stage.bgKey);
    if (!rec.ok || rec.entry.mode !== 'fixed') return null;
    const scale = rec.entry.arenaScale || 1.6;
    const W = rec.nw * scale;
    const H = rec.nh * scale;
    return { rec, W, H, x0: -W / 2, x1: W / 2, y0: -H / 2, y1: H / 2, walkTop: -H / 2 + H * (rec.entry.walkTop || 0) };
  }

  _clampToArena(o, r) {
    const a = this.arena;
    if (!a) return;
    o.x = clamp(o.x, a.x0 + r, a.x1 - r);
    o.y = clamp(o.y, a.walkTop + r * 0.5, a.y1 - r * 0.5);
  }

  _clampCamera() {
    const a = this.arena;
    if (!a) return;
    const hw = this.view.w / 2 / this.view.zoom;
    const hh = this.view.h / 2 / this.view.zoom;
    this.cam.x = a.W <= hw * 2 ? 0 : clamp(this.cam.x, a.x0 + hw, a.x1 - hw);
    this.cam.y = a.H <= hh * 2 ? 0 : clamp(this.cam.y, a.y0 + hh, a.y1 - hh);
  }

  // ---- 開局 ---------------------------------------------------------------

  startRun({ hero, stage }) {
    const roles = this.data.roles;
    const role = roles[hero.role] || Object.values(roles)[0];
    const scale = this.data.rarityScale?.[hero.rarity] ?? 1;
    const stats = { ...BASE_STATS, ...(role.stats || {}) };
    stats.maxHp = Math.round(stats.maxHp * scale);
    stats.damage *= scale;

    this.player = {
      x: 0, y: 0, r: 18, hp: stats.maxHp, invuln: 0, facing: 1, moving: false, walkT: 0,
      stats, hero, role, skill: role.skill,
      level: 1, xp: 0, xpNext: xpForLevel(1), kills: 0, damageDealt: 0,
      boltTimer: 0.3, skillTimer: role.skill.cooldown * 0.5,
    };
    this.stage = stage;
    this.arena = this._arenaFor(stage);
    if (this.arena) {
      // 左守右攻構圖：我方從左側布陣區出發
      this.player.x = this.arena.x0 + this.arena.W * 0.3;
      this.player.y = (this.arena.walkTop + this.arena.y1) / 2;
    }
    this.time = 0;
    this.outcome = null;
    this.pendingLevelUps = 0;
    this.spawnAcc = 0;
    this.eliteIdx = 0;
    this.cam.x = this.player.x;
    this.cam.y = this.player.y;
    this._clampCamera();
    this.shakeState.t = this.shakeState.dur = 0;
    this.banner = { text: stage.name, t: 0, life: 2.2 };
    this.enemies.releaseAll();
    this.projectiles.releaseAll();
    this.gems.releaseAll();
    this.texts.releaseAll();
    this.vfx.releaseAll();
  }

  // ---- 更新 ---------------------------------------------------------------

  update(dt) {
    const p = this.player;
    if (!p || this.outcome) return;
    const s = p.stats;
    this.time += dt;

    const mv = this.input.getMove();
    p.moving = mv.x !== 0 || mv.y !== 0;
    p.x += mv.x * s.moveSpeed * dt;
    p.y += mv.y * s.moveSpeed * dt;
    this._clampToArena(p, p.r);
    if (mv.x) p.facing = mv.x > 0 ? 1 : -1;
    if (p.moving) p.walkT += dt;
    p.invuln = Math.max(0, p.invuln - dt);
    if (s.regen > 0 && p.hp > 0) p.hp = Math.min(s.maxHp, p.hp + s.regen * dt);

    this._updateSpawning(dt);

    this.grid.clear();
    const ea = this.enemies.active;
    for (let i = 0; i < ea.length; i++) this.grid.insert(ea[i]);

    this._updateEnemies(dt);
    this._updateWeapons(dt);
    this._updateProjectiles(dt);
    this._updateGems(dt);
    this._updateFx(dt);
    this.enemies.sweep((e) => e.dead);

    const k = 1 - Math.pow(0.0005, dt);
    this.cam.x += (p.x - this.cam.x) * k;
    this.cam.y += (p.y - this.cam.y) * k;
    this._clampCamera();
    this._updateShake(dt);
    if (this.banner) {
      this.banner.t += dt;
      if (this.banner.t >= this.banner.life) this.banner = null;
    }

    if (p.hp <= 0) {
      p.hp = 0;
      this.outcome = 'defeat';
    } else if (this.time >= this.stage.duration) {
      this.outcome = 'victory';
    }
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

  _spawnEnemy(typeId) {
    const def = this.data.enemies[typeId];
    if (!def) return null;
    const e = this.enemies.acquire();
    if (!e) return null; // 已達上限：不再生成（效能護欄）
    const p = this.player;
    const ang = Math.random() * TAU;
    const dist = Math.hypot(this.view.w, this.view.h) / (2 * this.view.zoom) + 60;
    const hpScale = 1 + (this.stage.spawn.hpGrowthPerMin || 0) * (this.time / 60);
    e.id = this._uid++;
    e.type = typeId;
    e.def = def;
    e.x = p.x + Math.cos(ang) * dist;
    e.y = p.y + Math.sin(ang) * dist;
    e.r = def.radius;
    this._clampToArena(e, e.r);
    e.maxHp = e.hp = Math.round(def.hp * hpScale);
    e.speed = def.speed * (0.9 + Math.random() * 0.2);
    e.dmg = def.damage;
    e.xp = def.xp;
    e.bob = Math.random() * TAU;
    return e;
  }

  _updateEnemies(dt) {
    const p = this.player;
    const ea = this.enemies.active;
    const near = this._near;
    const decay = Math.exp(-8 * dt);
    const farLimit = (Math.hypot(this.view.w, this.view.h) / this.view.zoom) * 1.2;
    for (let i = 0; i < ea.length; i++) {
      const e = ea[i];
      if (e.dead) continue;
      let dx = p.x - e.x;
      let dy = p.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      // 落後太遠的敵人繞回玩家附近，維持壓力且不浪費上限
      if (d > farLimit) {
        const ang = Math.random() * TAU;
        const r = Math.hypot(this.view.w, this.view.h) / (2 * this.view.zoom) + 60;
        e.x = p.x + Math.cos(ang) * r;
        e.y = p.y + Math.sin(ang) * r;
        this._clampToArena(e, e.r);
        continue;
      }
      dx /= d;
      dy /= d;
      // 簡易分離，避免全部疊成一點
      let sx = 0;
      let sy = 0;
      this.grid.query(e.x, e.y, e.r * 2, near);
      let checked = 0;
      for (let j = 0; j < near.length && checked < 10; j++) {
        const o = near[j];
        if (o === e || o.dead) continue;
        checked++;
        const ox = e.x - o.x;
        const oy = e.y - o.y;
        const dd = ox * ox + oy * oy;
        const rr = (e.r + o.r) * 0.9;
        if (dd < rr * rr && dd > 0.0001) {
          const dl = Math.sqrt(dd);
          const push = (rr - dl) / rr;
          sx += (ox / dl) * push;
          sy += (oy / dl) * push;
        }
      }
      e.x += (dx * e.speed + sx * 120 + e.kx) * dt;
      e.y += (dy * e.speed + sy * 120 + e.ky) * dt;
      this._clampToArena(e, e.r);
      e.kx *= decay;
      e.ky *= decay;
      e.bob += dt * 8;
      if (e.flash > 0) e.flash -= dt;
      if (d < e.r + p.r && p.invuln <= 0) this._hurtPlayer(e.dmg);
    }
  }

  _hurtPlayer(dmg) {
    const p = this.player;
    const taken = Math.max(1, Math.round(dmg - p.stats.armor));
    p.hp -= taken;
    p.invuln = 0.6;
    this._shake(6, 0.25);
    this._addText(p.x, p.y - 46, `-${taken}`, 'hurt');
  }

  _updateWeapons(dt) {
    const p = this.player;
    const s = p.stats;
    p.boltTimer -= dt;
    if (p.boltTimer <= 0) {
      const target = this._nearestEnemy(p.x, p.y, s.boltRange);
      if (target) {
        const base = Math.atan2(target.y - p.y, target.x - p.x);
        const n = Math.max(1, Math.round(s.projectileCount));
        const spread = 0.16;
        const dmg = s.damage * s.damageMult;
        for (let i = 0; i < n; i++) {
          this._spawnProjectile(p.x, p.y - 16, base + (i - (n - 1) / 2) * spread, dmg, s.pierce);
        }
        p.boltTimer = s.boltCooldown * s.attackIntervalMult;
      } else {
        p.boltTimer = 0.1;
      }
    }
    p.skillTimer -= dt;
    if (p.skillTimer <= 0) {
      const used = this._castSkill();
      p.skillTimer = used ? p.skill.cooldown * s.skillCooldownMult : 0.25;
    }
  }

  _nearestEnemy(x, y, range) {
    let best = null;
    let bd = range * range;
    const ea = this.enemies.active;
    for (let i = 0; i < ea.length; i++) {
      const e = ea[i];
      if (e.dead) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  _spawnProjectile(x, y, ang, damage, pierce, vfx = 'bolt_ink') {
    const pr = this.projectiles.acquire();
    if (!pr) return null;
    const s = this.player.stats;
    pr.x = x;
    pr.y = y;
    pr.ang = ang;
    pr.vx = Math.cos(ang) * s.boltSpeed;
    pr.vy = Math.sin(ang) * s.boltSpeed;
    pr.size = s.boltSize * s.areaScale;
    pr.damage = damage;
    pr.pierce = pierce;
    pr.life = s.boltRange / s.boltSpeed + 0.4;
    pr.vfx = vfx;
    return pr;
  }

  _castSkill() {
    const p = this.player;
    const s = p.stats;
    const sk = p.skill;
    const dmg = s.damage * s.damageMult * (sk.damageMult || 1);
    const R = (sk.radius || 100) * s.areaScale;
    switch (sk.type) {
      case 'sweep': {
        if (!this._nearestEnemy(p.x, p.y, R * 1.3)) return false;
        this._hitCircle(p.x, p.y, R, dmg, sk.knockback || 120);
        this._addVfx(sk.vfx, p.x, p.y - 12, 0.32, R * 1.2, R * 2.2, 0.95);
        return true;
      }
      case 'fireburst': {
        const t = this._nearestEnemy(p.x, p.y, 420);
        if (!t) return false;
        this._hitCircle(t.x, t.y, R, dmg, sk.knockback || 80);
        this._addVfx(sk.vfx, t.x, t.y - 10, 0.45, R * 0.8, R * 2.3, 1);
        this._shake(3, 0.12);
        return true;
      }
      case 'shockwave': {
        if (!this._nearestEnemy(p.x, p.y, R * 1.2)) return false;
        this._hitCircle(p.x, p.y, R, dmg, sk.knockback || 240);
        this._addVfx(sk.vfx, p.x, p.y - 8, 0.4, R * 0.6, R * 2.2, 0.9);
        this._shake(4, 0.15);
        return true;
      }
      case 'volley': {
        if (!this._nearestEnemy(p.x, p.y, s.boltRange)) return false;
        const n = (sk.count || 12) + Math.max(0, Math.round(s.projectileCount) - 1) * 2;
        for (let i = 0; i < n; i++) this._spawnProjectile(p.x, p.y - 16, (i / n) * TAU, dmg, s.pierce + 1, sk.vfx);
        return true;
      }
      case 'heal': {
        const amount = Math.round(s.maxHp * (sk.healPct || 0.2));
        p.hp = Math.min(s.maxHp, p.hp + amount);
        this._addText(p.x, p.y - 52, `+${amount}`, 'heal');
        this._hitCircle(p.x, p.y, R, dmg, sk.knockback || 100);
        this._addVfx(sk.vfx, p.x, p.y - 10, 0.5, R * 0.8, R * 2.1, 0.85);
        return true;
      }
      default:
        return false;
    }
  }

  _hitCircle(x, y, R, dmg, knock) {
    const near = this.grid.query(x, y, R + 40, this._near);
    for (let i = 0; i < near.length; i++) {
      const e = near[i];
      if (e.dead) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const rr = R + e.r;
      if (dx * dx + dy * dy <= rr * rr) this._damage(e, dmg, Math.atan2(dy, dx), knock);
    }
  }

  _updateProjectiles(dt) {
    const pa = this.projectiles.active;
    const near = this._near;
    for (let i = 0; i < pa.length; i++) {
      const pr = pa[i];
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.life -= dt;
      if (pr.life <= 0) {
        pr.dead = true;
        continue;
      }
      this.grid.query(pr.x, pr.y, pr.size + 32, near);
      for (let j = 0; j < near.length; j++) {
        const e = near[j];
        if (e.dead || pr.hits.includes(e.id)) continue;
        const dx = e.x - pr.x;
        const dy = e.y - e.r * 0.6 - pr.y;
        const rr = e.r + pr.size;
        if (dx * dx + dy * dy > rr * rr) continue;
        this._damage(e, pr.damage, pr.ang, 70);
        pr.hits.push(e.id);
        if (pr.pierce-- <= 0) {
          pr.dead = true;
          break;
        }
      }
    }
    this.projectiles.sweep((pr) => pr.dead);
  }

  _damage(e, base, ang, knock) {
    const p = this.player;
    const s = p.stats;
    const crit = Math.random() < s.critChance;
    const dmg = Math.max(1, Math.round(base * (crit ? s.critMult : 1) * (0.9 + Math.random() * 0.2)));
    e.hp -= dmg;
    e.flash = 0.08;
    const kb = knock * (e.def.elite ? 0.15 : e.def.showHp ? 0.5 : 1);
    e.kx += Math.cos(ang) * kb;
    e.ky += Math.sin(ang) * kb;
    p.damageDealt += dmg;
    this._addText(e.x, e.y - e.r * 2.2, String(dmg), crit ? 'crit' : 'normal');
    this._addVfx('hit_spark', e.x, e.y - e.r, 0.18, e.r * 1.2, e.r * 2.6, 0.9);
    if (e.hp <= 0 && !e.dead) {
      e.dead = true;
      p.kills++;
      this._dropGem(e.x, e.y, e.xp);
      this._addVfx('ink_puff', e.x, e.y - e.r * 0.6, 0.35, e.r * 1.5, e.r * 3, 0.8);
      if (e.def.elite) this._shake(5, 0.25);
    }
  }

  _dropGem(x, y, value) {
    const g = this.gems.acquire();
    if (!g) {
      // 寶珠已滿：價值併入既有寶珠，不丟經驗
      const arr = this.gems.active;
      if (arr.length) arr[(Math.random() * arr.length) | 0].value += value;
      return;
    }
    g.x = x + (Math.random() - 0.5) * 8;
    g.y = y + (Math.random() - 0.5) * 8;
    g.value = value;
  }

  _updateGems(dt) {
    const p = this.player;
    const pr2 = p.stats.pickupRadius * p.stats.pickupRadius;
    const ga = this.gems.active;
    for (let i = 0; i < ga.length; i++) {
      const g = ga[i];
      const dx = p.x - g.x;
      const dy = p.y - 10 - g.y;
      const d2 = dx * dx + dy * dy;
      if (!g.magnet && d2 < pr2) g.magnet = true;
      if (g.magnet) {
        g.speed = Math.min(900, g.speed + 1400 * dt);
        const d = Math.sqrt(d2) || 1;
        g.x += (dx / d) * g.speed * dt;
        g.y += (dy / d) * g.speed * dt;
        if (d < p.r + 6) {
          g.dead = true;
          p.xp += g.value;
        }
      }
    }
    this.gems.sweep((g) => g.dead);
    while (p.xp >= p.xpNext) {
      p.xp -= p.xpNext;
      p.level++;
      p.xpNext = xpForLevel(p.level);
      this.pendingLevelUps++;
      this._addVfx('levelup_glow', p.x, p.y - 20, 0.6, 40, 160, 0.9);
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
    t.vy = kind === 'crit' ? 90 : 60;
    t.life = kind === 'crit' ? 0.9 : 0.65;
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
    v.rot = Math.random() * TAU;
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

  /** 非戰鬥畫面的背景（標題、選將）。 */
  renderBackdrop(ctx, t, bgKey) {
    const { w, h } = this.view;
    const rec = this.assets.get('bg', bgKey);
    ctx.save();
    if (rec.ok) {
      // 固定圖：等比填滿畫面，緩慢左右平移
      const s = Math.max(w / rec.nw, h / rec.nh) * 1.08;
      const dw = rec.nw * s;
      const dh = rec.nh * s;
      const pan = (Math.sin(t * 0.12) * 0.5 + 0.5) * (dw - w);
      ctx.drawImage(rec.image, -pan, (h - dh) / 2, dw, dh);
    } else {
      this._fillGround(ctx, bgKey, t * 18, t * 9, w / 2, h / 2, 1);
    }
    ctx.restore();
  }

  _fillGround(ctx, bgKey, camX, camY, halfW, halfH, zoom) {
    const a = this.arena;
    if (a && a.rec.entry === this.assets.get('bg', bgKey).entry) {
      ctx.fillStyle = this.assets.fallback.paper;
      ctx.fillRect(0, 0, this.view.w, this.view.h);
      ctx.translate(this.view.w / 2, this.view.h / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-camX, -camY);
      ctx.drawImage(a.rec.image, a.x0, a.y0, a.W, a.H);
      return;
    }
    const rec = this.assets.get('bg', bgKey);
    let pat = this._patternCache.get(rec.image);
    if (!pat) {
      pat = ctx.createPattern(rec.image, 'repeat');
      const tile = rec.entry.tileSize || rec.nw;
      if (pat && tile !== rec.nw && typeof DOMMatrix !== 'undefined') {
        pat.setTransform(new DOMMatrix().scale(tile / rec.nw));
      }
      this._patternCache.set(rec.image, pat);
    }
    ctx.translate(this.view.w / 2, this.view.h / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);
    ctx.fillStyle = pat || this.assets.fallback.paper;
    ctx.fillRect(camX - halfW - 2, camY - halfH - 2, halfW * 2 + 4, halfH * 2 + 4);
  }

  render(ctx) {
    const p = this.player;
    if (!p) return;
    const { w, h, zoom } = this.view;
    const camX = this.cam.x - this.shakeState.x;
    const camY = this.cam.y - this.shakeState.y;
    const halfW = w / 2 / zoom;
    const halfH = h / 2 / zoom;
    const L = camX - halfW - 80;
    const R = camX + halfW + 80;
    const T = camY - halfH - 80;
    const B = camY + halfH + 120;

    ctx.save();
    this._fillGround(ctx, this.stage.bgKey, camX, camY, halfW, halfH, zoom);

    // 經驗寶珠（地面層）
    const ga = this.gems.active;
    for (let i = 0; i < ga.length; i++) {
      const g = ga[i];
      if (g.x < L || g.x > R || g.y < T || g.y > B) continue;
      const big = g.value >= 4;
      const r = big ? 7 : 5;
      ctx.fillStyle = big ? '#c9962e' : '#3e9c84';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(g.x, g.y - r);
      ctx.lineTo(g.x + r * 0.75, g.y);
      ctx.lineTo(g.x, g.y + r);
      ctx.lineTo(g.x - r * 0.75, g.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 單位層：y 排序（2.5D）
    const list = this._drawList;
    list.length = 0;
    const ea = this.enemies.active;
    for (let i = 0; i < ea.length; i++) {
      const e = ea[i];
      if (!e.dead && e.x > L && e.x < R && e.y > T && e.y < B) list.push(e);
    }
    list.push(p);
    list.sort((a, b) => a.y - b.y);

    ctx.fillStyle = 'rgba(70,58,44,0.18)';
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      ctx.beginPath();
      ctx.ellipse(o.x, o.y, o.r * 1.1, o.r * 0.42, 0, 0, TAU);
      ctx.fill();
    }
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o === p) this._drawPlayer(ctx);
      else this._drawEnemy(ctx, o);
    }

    // 投射物
    const pa = this.projectiles.active;
    for (let i = 0; i < pa.length; i++) {
      const pr = pa[i];
      if (pr.x < L || pr.x > R || pr.y < T || pr.y > B) continue;
      this.assets.draw(ctx, 'vfx', pr.vfx, pr.x, pr.y, { size: pr.size * 3.2, rotation: pr.ang });
    }

    // 特效
    const va = this.vfx.active;
    for (let i = 0; i < va.length; i++) {
      const v = va[i];
      const k = v.t / v.life;
      const e = 1 - (1 - k) * (1 - k);
      this.assets.draw(ctx, 'vfx', v.key, v.x, v.y, {
        size: v.s0 + (v.s1 - v.s0) * e,
        alpha: v.a0 * (1 - k),
        rotation: v.rot,
      });
    }

    // 跳字（亮底高對比：深墨填色＋白描邊）
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const ta = this.texts.active;
    for (let i = 0; i < ta.length; i++) {
      const t = ta[i];
      const k = t.t / t.life;
      const pop = k < 0.15 ? 1 + (0.15 - k) * 3 : 1;
      const size = (t.kind === 'crit' ? 26 : t.kind === 'normal' ? 17 : 20) * pop;
      ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      ctx.font = `900 ${size}px ${FONT}`;
      ctx.lineWidth = t.kind === 'crit' ? 5 : 4;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle =
        t.kind === 'crit' ? '#c8452c' : t.kind === 'hurt' ? '#b0281a' : t.kind === 'heal' ? '#2f8f5b' : '#2b2a28';
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    this._drawHud(ctx);
    this.input.drawJoystick(ctx);
  }

  _drawEnemy(ctx, e) {
    const bob = Math.sin(e.bob) * 1.5;
    this.assets.draw(ctx, 'chars', e.def.assetKey, e.x, e.y + bob, {
      height: e.r * 2.6,
      flipX: e.x > this.player.x,
    });
    if (e.flash > 0) {
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(e.x, e.y - e.r * 1.1, e.r * 0.95, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (e.def.showHp && e.hp < e.maxHp) {
      const bw = e.r * 2;
      const by = e.y - e.r * 2.7;
      ctx.fillStyle = 'rgba(43,42,40,0.35)';
      ctx.fillRect(e.x - bw / 2, by, bw, 4);
      ctx.fillStyle = e.def.elite ? '#c8452c' : '#c9962e';
      ctx.fillRect(e.x - bw / 2, by, bw * Math.max(0, e.hp / e.maxHp), 4);
    }
  }

  _drawPlayer(ctx) {
    const p = this.player;
    const col = this.assets.factionColor(p.hero.faction);
    ctx.strokeStyle = col.fill;
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.r * 1.6, p.r * 0.62, 0, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
    const blink = p.invuln > 0 && Math.floor(p.invuln * 20) % 2 === 0;
    if (!blink) {
      const bob = p.moving ? -Math.abs(Math.sin(p.walkT * 12)) * 3 : Math.sin(this.time * 3) * 1;
      this.assets.draw(ctx, 'chars', p.hero.assetKey, p.x, p.y + bob, { height: 88, flipX: p.facing < 0 });
    }
    const bw = 46;
    const by = p.y + 10;
    ctx.fillStyle = 'rgba(43,42,40,0.35)';
    ctx.fillRect(p.x - bw / 2, by, bw, 5);
    ctx.fillStyle = p.hp / p.stats.maxHp < 0.3 ? '#c8452c' : '#3f9d6b';
    ctx.fillRect(p.x - bw / 2, by, bw * (p.hp / p.stats.maxHp), 5);
  }

  _drawHud(ctx) {
    const p = this.player;
    const { w, h } = this.view;
    // 經驗條（最上緣）
    ctx.fillStyle = 'rgba(43,42,40,0.12)';
    ctx.fillRect(0, 0, w, 7);
    ctx.fillStyle = '#3e9c84';
    ctx.fillRect(0, 0, w * Math.min(1, p.xp / p.xpNext), 7);

    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const outlined = (text, x, y, size, align, color = '#2b2a28') => {
      ctx.font = `800 ${size}px ${FONT}`;
      ctx.textAlign = align;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
    };
    const remain = Math.max(0, this.stage.duration - this.time);
    const mm = String(Math.floor(remain / 60)).padStart(2, '0');
    const ss = String(Math.floor(remain % 60)).padStart(2, '0');
    outlined(`${mm}:${ss}`, w / 2, 30, 26, 'center');
    outlined(`Lv ${p.level}`, w - 14, 26, 18, 'right');
    outlined(`擊破 ${p.kills}`, w - 14, 50, 14, 'right', '#4a4642');
    outlined(`敵 ${this.enemies.count}/${CAPS.enemies}`, w - 14, 70, 11, 'right', '#7a746c');

    // 底部：武將名＋生命＋技能冷卻
    const by = h - 30;
    const skillReady = 1 - Math.max(0, p.skillTimer) / (p.skill.cooldown * p.stats.skillCooldownMult);
    outlined(`${p.hero.name}・${p.skill.name}`, w / 2, by - 22, 15, 'center');
    const bw = Math.min(260, w * 0.6);
    ctx.fillStyle = 'rgba(43,42,40,0.18)';
    ctx.fillRect(w / 2 - bw / 2, by - 6, bw, 8);
    ctx.fillStyle = '#c8452c';
    ctx.fillRect(w / 2 - bw / 2, by - 6, bw * clamp(p.hp / p.stats.maxHp, 0, 1), 8);
    ctx.fillStyle = 'rgba(43,42,40,0.18)';
    ctx.fillRect(w / 2 - bw / 2, by + 6, bw, 4);
    ctx.fillStyle = '#3f6fb5';
    ctx.fillRect(w / 2 - bw / 2, by + 6, bw * clamp(skillReady, 0, 1), 4);

    if (this.banner) {
      const b = this.banner;
      const k = b.t / b.life;
      ctx.globalAlpha = k < 0.15 ? k / 0.15 : k > 0.75 ? (1 - k) / 0.25 : 1;
      outlined(b.text, w / 2, h * 0.32, 30, 'center', '#c8452c');
      ctx.globalAlpha = 1;
    }
  }

  // ---- 給 UI／結算用 -------------------------------------------------------

  getSummary() {
    const p = this.player;
    if (!p) return null;
    return {
      hero: p.hero,
      stage: this.stage,
      outcome: this.outcome,
      time: this.time,
      level: p.level,
      kills: p.kills,
      damage: Math.round(p.damageDealt),
    };
  }
}
