// 戰鬥 DOM HUD（v0.3.0）：
//   底部武將列：頭像、技能冷卻環、狀態（就緒／冷卻／調息中）、生命條；點擊頭像＝手動放招
//   側邊面板（v0.6 改為圖示徽章）：倍速、自動放招、暫停、靜音
//   v0.6：手機橫放時武將列改為左側直排（.bhud--side）；受擊閃爍、治療綠字
// 快捷鍵：1～5 施放對應武將技能、F 倍速、A 自動放招、P／空白 暫停、M 靜音。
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
   * @param {{ combat: import('../systems/combatSystem.js').CombatSystem, settings: {muted?:boolean},
   *           onSpeed:(n:number)=>void, onAuto:(on:boolean)=>void, onPause?:(on:boolean)=>void, onMute?:(on:boolean)=>void }} o
   */
  show({ combat, settings = {}, onSpeed, onAuto, onPause = (on) => combat.setPaused(on), onMute = () => {}, report = null }) {
    this.combat = combat;
    this.settings = settings;
    const side = el('div', 'bhud-side');
    // v0.6：四顆獨立圖示徽章（有美術用 GPT 圖示，沒有就用國風字徽），開＝發光、關＝暗灰
    const badge = (act, iconKey, glyph, title) => {
      const b = el('button', 'bhud-toggle bhud-badge');
      b.type = 'button';
      b.dataset.act = act;
      b.title = title;
      const ic = artImg(this.assets, 'ui', iconKey, 'bhud-badge__ic');
      b.append(ic || el('span', 'bhud-badge__ic bhud-badge__glyph', glyph), el('span', 'bhud-badge__label', ''));
      return b;
    };
    const speedBtn = badge('speed', 'icon_speed_toggle', '速', '倍速（S／F）');
    const autoBtn = badge('auto', 'icon_auto_cast', '自', '自動放招（A）');
    const pauseBtn = badge('pause', 'icon_pause', '停', '暫停（P／空白鍵）');
    const muteBtn = badge('mute', 'icon_audio', '音', '靜音（M）');
    // v0.8：暫停面板＝標題＋本局 Build 與傷害／治療／承傷占比（report() 由 main 提供）
    const pauseVeil = el('div', `bhud-pause${report ? ' bhud-pause--panel' : ''}`);
    const pauseTitle = el('div', 'bhud-pause__title', '暫停中');
    const pauseBody = el('div', 'bhud-pause__body');
    pauseVeil.append(pauseTitle);
    if (report) {
      const resume = el('button', 'btn btn--primary bhud-pause__resume', '繼續（空白鍵）');
      resume.type = 'button';
      resume.dataset.act = 'resume';
      resume.addEventListener('click', () => pauseBtn.click());
      pauseVeil.append(pauseBody, resume);
    }
    let lastPaused = false;
    const set = (b, on, label) => {
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
      b.lastChild.textContent = label;
    };
    const sync = () => {
      set(speedBtn, combat.speed >= 2, combat.speed >= 2 ? 'x2' : 'x1');
      set(autoBtn, combat.autoCast, combat.autoCast ? '自動' : '手動');
      set(pauseBtn, combat.paused, combat.paused ? '繼續' : '暫停');
      set(muteBtn, !settings.muted, settings.muted ? '靜音' : '音效');
      pauseVeil.hidden = !combat.paused;
      if (report && combat.paused && !lastPaused) pauseBody.replaceChildren(report());
      lastPaused = combat.paused;
      this.root.classList.toggle('is-paused', combat.paused);
    };
    speedBtn.addEventListener('click', () => { onSpeed(combat.speed >= 2 ? 1 : 2); sync(); });
    autoBtn.addEventListener('click', () => { onAuto(!combat.autoCast); sync(); });
    pauseBtn.addEventListener('click', () => { onPause(!combat.paused); sync(); });
    muteBtn.addEventListener('click', () => { onMute(!settings.muted); sync(); });
    side.append(speedBtn, autoBtn, pauseBtn, muteBtn);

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
      const fx = el('span', 'hero-slot__fx'); // 治療綠字浮出層
      b.append(ring, key, name, skill, status, hp, fx);
      b.addEventListener('click', () => {
        if (combat.paused) return;
        if (combat.castManual(i)) b.classList.add('is-cast');
        setTimeout(() => b.classList.remove('is-cast'), 220);
      });
      bar.append(b);
      return { b, ring, status, hpFill, fx, last: '', hp: h.hp, healAcc: 0 };
    });

    this.root.replaceChildren(side, bar, pauseVeil);
    this.root.hidden = false;
    this._sync = sync;
    sync();
    this._setKeys((e) => {
      if (e.repeat) return;
      const n = Number(e.key);
      if (n >= 1 && n <= this.slots.length) this.slots[n - 1].b.click();
      else if (e.code === 'KeyF' || e.code === 'KeyS') speedBtn.click();
      else if (e.code === 'KeyA') autoBtn.click();
      else if (e.code === 'KeyP' || e.code === 'Space') { e.preventDefault(); pauseBtn.click(); }
      else if (e.code === 'KeyM') muteBtn.click();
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
    this.root.classList.toggle('bhud--side', c.view.hudLayout === 'side');
    c.heroes.forEach((h, i) => {
      const s = this.slots[i];
      if (!s) return;
      // 受擊閃爍／治療綠字：比對上次刷新時的生命值
      const dHp = h.hp - s.hp;
      s.hp = h.hp;
      if (dHp < -0.5) this._flash(s.b, 'is-hit', 260);
      if (dHp > 0) s.healAcc += dHp;
      if (s.healAcc >= Math.max(3, h.stats.maxHp * 0.02)) {
        this._heal(s, Math.round(s.healAcc));
        s.healAcc = 0;
      }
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

  _flash(node, cls, ms) {
    node.classList.remove(cls);
    void node.offsetWidth; // 重新觸發動畫
    node.classList.add(cls);
    clearTimeout(node[`_t_${cls}`]);
    node[`_t_${cls}`] = setTimeout(() => node.classList.remove(cls), ms);
  }

  _heal(s, n) {
    if (s.fx.childElementCount >= 3) s.fx.firstChild.remove();
    const t = el('i', 'hero-slot__heal', `+${n}`);
    s.fx.append(t);
    setTimeout(() => t.remove(), 900);
  }

  hide() {
    this._setKeys(null);
    this.root.hidden = true;
    this.root.classList.remove('is-paused', 'bhud--side');
    this.root.replaceChildren();
    this.slots = [];
    this.combat = null;
  }
}
