// 戰鬥 DOM HUD（v0.3.0）：
//   底部武將列：頭像、技能冷卻環、狀態（就緒／冷卻／調息中）、生命條；點擊頭像＝手動放招
//   側邊面板：x2 倍速、自動放招 開關
// 快捷鍵：1～5 施放對應武將技能、F 切換倍速、A 切換自動放招。
// 每秒只刷新約 10 次，且只在數值改變時寫 DOM。

import { artImg } from './dom.js';

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export class BattleHud {
  /** @param {HTMLElement} root @param {import('../core/assetLoader.js').AssetLoader} assets */
  constructor(root, assets) {
    this.root = root;
    this.assets = assets;
    this.slots = [];
    this._acc = 0;
    this._key = null;
  }

  /**
   * @param {{ combat: import('../systems/combatSystem.js').CombatSystem, onSpeed:(n:number)=>void, onAuto:(on:boolean)=>void }} o
   */
  show({ combat, onSpeed, onAuto }) {
    this.combat = combat;
    const side = el('div', 'bhud-side');
    const speedBtn = el('button', 'bhud-toggle', '');
    speedBtn.type = 'button';
    speedBtn.dataset.act = 'speed';
    const autoBtn = el('button', 'bhud-toggle', '');
    autoBtn.type = 'button';
    autoBtn.dataset.act = 'auto';
    const sync = () => {
      speedBtn.textContent = combat.speed >= 2 ? '倍速 x2' : '倍速 x1';
      speedBtn.classList.toggle('is-on', combat.speed >= 2);
      speedBtn.setAttribute('aria-pressed', String(combat.speed >= 2));
      autoBtn.textContent = combat.autoCast ? '自動放招：開' : '自動放招：關';
      autoBtn.classList.toggle('is-on', combat.autoCast);
      autoBtn.setAttribute('aria-pressed', String(combat.autoCast));
    };
    speedBtn.addEventListener('click', () => {
      onSpeed(combat.speed >= 2 ? 1 : 2);
      sync();
    });
    autoBtn.addEventListener('click', () => {
      onAuto(!combat.autoCast);
      sync();
    });
    side.append(speedBtn, autoBtn);
    sync();

    const bar = el('div', 'bhud-bar');
    this.slots = combat.heroes.map((h, i) => {
      const b = el('button', `hero-slot${h.isLeader ? ' is-leader' : ''}`);
      b.type = 'button';
      b.dataset.idx = String(i);
      b.style.setProperty('--fc', this.assets.factionColor(h.hero.faction).fill);
      const ring = el('span', 'hero-slot__ring');
      const img = el('img');
      img.alt = h.hero.name;
      img.src = this.assets.url('chars', h.hero.portraitKey || h.hero.assetKey);
      ring.append(img);
      const key = el('span', 'hero-slot__key', String(i + 1));
      const name = el('span', 'hero-slot__name', `${h.isLeader ? '帥・' : ''}${h.hero.name}`);
      const skill = el('span', 'hero-slot__skill', h.skill.name);
      const ic = artImg(this.assets, 'icons', `icon_skill_${h.skill.type}`, 'hero-slot__skillicon');
      if (ic) skill.prepend(ic);
      const status = el('span', 'hero-slot__status', '');
      const hp = el('span', 'hero-slot__hp');
      const hpFill = el('i');
      hp.append(hpFill);
      b.append(ring, key, name, skill, status, hp);
      b.addEventListener('click', () => {
        if (combat.castManual(i)) b.classList.add('is-cast');
        setTimeout(() => b.classList.remove('is-cast'), 220);
      });
      bar.append(b);
      return { b, ring, status, hpFill, last: '' };
    });

    this.root.replaceChildren(side, bar);
    this.root.hidden = false;
    this._sync = sync;
    this._setKeys((e) => {
      if (e.repeat) return;
      const n = Number(e.key);
      if (n >= 1 && n <= this.slots.length) this.slots[n - 1].b.click();
      else if (e.code === 'KeyF') speedBtn.click();
      else if (e.code === 'KeyA') autoBtn.click();
    });
    this.update(1);
  }

  _setKeys(fn) {
    if (this._key) window.removeEventListener('keydown', this._key);
    this._key = fn;
    if (fn) window.addEventListener('keydown', fn);
  }

  update(dt) {
    if (this.root.hidden || !this.combat) return;
    this._acc += dt;
    if (this._acc < 0.1) return;
    this._acc = 0;
    const c = this.combat;
    c.heroes.forEach((h, i) => {
      const s = this.slots[i];
      if (!s) return;
      const st = c.heroStatus(h);
      const hp = h.hp / h.stats.maxHp;
      const sig = `${st.kind}|${st.text}|${st.cd.toFixed(2)}|${hp.toFixed(2)}`;
      if (sig === s.last) return;
      s.last = sig;
      s.ring.style.setProperty('--cd', st.cd.toFixed(3));
      s.status.textContent = st.text;
      s.b.dataset.state = st.kind;
      s.hpFill.style.width = `${Math.max(0, hp * 100).toFixed(1)}%`;
    });
  }

  hide() {
    this._setKeys(null);
    this.root.hidden = true;
    this.root.replaceChildren();
    this.slots = [];
    this.combat = null;
  }
}
