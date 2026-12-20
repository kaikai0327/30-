// DOM 介面層：標題、編隊（選將＋選關）、招募、武將／升星、三選一、結算。
// 只負責顯示與回呼，不持有遊戲狀態；需要重繪時由回呼回傳最新資料。

import { rewardChip, artImg, POOL_CARDBACK, roleIcon, starRow } from './dom.js';
import { runReport } from './runReport.js';

/** v0.7.1：空狀態＝置中卷軸提示框（純 CSS 繪製，無圖檔）。 */
function scrollEmpty(title, hint) {
  const d = document.createElement('div');
  d.className = 'scroll-empty';
  const t = document.createElement('p');
  t.className = 'scroll-empty__title muted';
  t.textContent = title;
  d.append(t);
  if (hint) {
    const h = document.createElement('p');
    h.className = 'scroll-empty__hint';
    h.textContent = hint;
    d.append(h);
  }
  return d;
}

const RARITY_ORDER = { UR: 0, SSR: 1, SR: 2, TBD: 3 };
const ROLE_NAMES_FALLBACK = { vanguard: '猛將', strategist: '謀士', guard: '虎衛', tactician: '奇佐', medic: '醫官' };
const ROLE_ORDER = ['vanguard', 'guard', 'strategist', 'tactician', 'medic']; // v0.8：猛將／虎衛／謀士／奇佐／醫官

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function row(cls, ...children) {
  const n = el('div', cls);
  n.append(...children);
  return n;
}

function button(label, cls, onClick) {
  const b = el('button', `btn ${cls || ''}`.trim(), label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function fmtTime(sec) {
  const s = Math.floor(sec);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const stars = (n) => '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n));

export class Screens {
  /** @param {HTMLElement} root @param {import('../core/assetLoader.js').AssetLoader} assets */
  constructor(root, assets) {
    this.root = root;
    this.assets = assets;
    this._key = null;
  }

  _mount(cls, ...children) {
    this._setKeys(null);
    this.root.hidden = false;
    this.root.className = `screen ${cls}`;
    this.root.replaceChildren(...children);
  }

  _setKeys(fn) {
    if (this._key) window.removeEventListener('keydown', this._key);
    this._key = fn;
    if (fn) window.addEventListener('keydown', fn);
  }

  hide() {
    this._setKeys(null);
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  _portrait(hero, cls = '') {
    const img = el('img', cls);
    img.alt = hero.name;
    img.src = this.assets.url('chars', hero.portraitKey || hero.assetKey);
    img.loading = 'lazy';
    return img;
  }

  /**
   * v0.6.1 統一卡牌元件：陣營色框、左上稀有度、左下職能圖示、右上「上陣」、底部星數列。
   * 人偶只放乾淨立繪，不加任何常駐光環或粒子。
   */
  _heroCard(hero, card, { selected = false, deployed = false, badge = null, onClick } = {}) {
    const b = el('button', `hero-card tc${selected ? ' is-selected' : ''}${card?.locked ? ' is-locked' : ''}`);
    b.type = 'button';
    b.dataset.hero = hero.id;
    if (card) b.dataset.uid = String(card.uid);
    b.style.setProperty('--fc', this.assets.factionColor(hero.faction).fill);
    const art = el('span', 'tc-art');
    art.append(this._portrait(hero), el('span', `rarity rarity--${hero.rarity} tc-rar`, hero.rarity), roleIcon(this.assets, hero.role, 'hero-card__role tc-role'));
    if (deployed) art.append(el('span', 'hero-card__deploy tc-mark', '上陣'));
    if (card?.locked) art.append(el('span', 'hero-card__lock tc-lock', '鎖'));
    if (badge) art.append(el('span', 'hero-card__badge tc-badge', badge));
    b.append(art, el('span', 'hero-card__name tc-name', hero.name));
    if (card) b.append(starRow(card.stars, 'hero-card__stars'));
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }

  /** @param {{ jade:number, onSortie:()=>void, onGacha:()=>void, onRoster:()=>void, notice?:string }} o */
  showTitle({ jade, onSortie, onGacha, onRoster, notice }) {
    const panel = el('div', 'panel panel--title');
    panel.append(
      el('p', 'eyebrow', 'v0.3.0・左守右攻'),
      el('h1', 'title', '幻想三國：獸靈錄'),
      el('p', 'subtitle', '多將守線・兵法錦囊三選一・陣營羈絆'),
      row('title-menu', button('出征', 'btn--primary', onSortie), button('招募', 'btn--action', onGacha), button('武將', '', onRoster)),
      el('p', 'hint', `玉璽 ${jade.toLocaleString()}・編隊 3～5 人出陣・武將固定站位自動攻擊`),
    );
    if (notice) panel.append(el('p', 'notice', notice));
    this._mount('screen--title', panel);
    this._setKeys((e) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onSortie();
      }
    });
  }

  /**
   * 編隊＋選關。
   * @param {{ characters:Map<string,object>, roles:object, factions:object, stages:Array, cards:Array,
   *           formation:{uids:number[], leaderUid:number|null, stageId:string|null}, team:{min:number,max:number},
   *           bondsOf:(heroes:Array)=>object, bondsData:object,
   *           onChange:(f:object)=>void, onConfirm:(f:object)=>void, onBack:()=>void, onGacha:()=>void }} o
   */
  showFormation({ characters, roles, factions, stages, cards, formation, team, bondsOf, onChange, onConfirm, onBack, onGacha, presets = null, onSavePreset = null }) {
    const f = {
      uids: formation.uids.filter((u) => cards.some((c) => c.uid === u)).slice(0, team.max),
      leaderUid: formation.leaderUid,
      stageId: formation.stageId || stages[0]?.id,
    };
    if (!f.uids.includes(f.leaderUid)) f.leaderUid = f.uids[0] ?? null;
    let filter = 'all';
    const panel = el('div', 'panel panel--formation');
    const slotsEl = el('div', 'formation-slots');
    const bondEl = el('div', 'bond-list');
    const tabs = el('div', 'tabs');
    const grid = el('div', 'hero-grid');
    const stageList = el('div', 'stage-list');
    const msg = el('p', 'muted formation-msg');
    const startBtn = button('出陣', 'btn--primary', () => {
      if (f.uids.length < team.min) return;
      onConfirm({ ...f });
    });
    const cardOf = (uid) => cards.find((c) => c.uid === uid);
    const heroOf = (uid) => characters.get(cardOf(uid)?.heroId);

    // 同名武將只列一張（星數高者優先）
    const best = new Map();
    for (const c of cards) {
      const cur = best.get(c.heroId);
      if (!cur || c.stars > cur.stars) best.set(c.heroId, c);
    }

    const commit = () => {
      onChange({ ...f });
      renderAll();
    };

    // v0.8：3 組守線編隊預設（存檔 teamPresets），一鍵套用／儲存
    const coverEl = el('div', 'role-cover');
    const presetEl = el('div', 'preset-bar');
    const PRESET_NAMES = ['預設一', '預設二', '預設三'];
    const samePreset = (p) => p && p.uids.length === f.uids.length && p.uids.every((u, i) => u === f.uids[i]) && p.leaderUid === f.leaderUid;
    const renderPresets = () => {
      if (!presets) return;
      presetEl.replaceChildren(
        el('span', 'preset-bar__label', '編隊預設'),
        ...PRESET_NAMES.map((name, i) => {
          const p = presets[i];
          const valid = p ? p.uids.filter((u) => cardOf(u)) : [];
          const box = el('div', `preset${p ? '' : ' is-empty'}${samePreset(p) ? ' is-current' : ''}`);
          box.dataset.preset = String(i);
          const faces = el('span', 'preset__faces');
          for (const u of valid.slice(0, 5)) {
            const h = heroOf(u);
            const im = el('img');
            im.alt = h?.name || '';
            im.src = this.assets.url('chars', h?.portraitKey || h?.assetKey);
            faces.append(im);
          }
          const load = button(p ? `${name}（${valid.length}人）` : `${name}（空）`, 'btn--mini preset__load', () => {
            if (!p || !valid.length) return (msg.textContent = `${name} 尚未儲存。`);
            f.uids = valid.slice(0, team.max);
            f.leaderUid = valid.includes(p.leaderUid) ? p.leaderUid : f.uids[0];
            commit();
            msg.textContent = `已切換為 ${name}。`;
          });
          load.dataset.act = 'preset-load';
          load.disabled = !p;
          const saveB = button('存', 'btn--mini preset__save', () => {
            if (f.uids.length < team.min) return (msg.textContent = `至少 ${team.min} 人才能儲存預設。`);
            presets[i] = { name, uids: [...f.uids], leaderUid: f.leaderUid };
            onSavePreset?.(i, presets[i]);
            renderPresets();
            msg.textContent = `已儲存到 ${name}。`;
          });
          saveB.dataset.act = 'preset-save';
          saveB.setAttribute('aria-label', `儲存目前隊伍到${name}`);
          box.append(faces, load, saveB);
          return box;
        }),
      );
    };

    const toggle = (card) => {
      const sameHero = f.uids.find((u) => cardOf(u)?.heroId === card.heroId);
      if (sameHero != null) {
        f.uids = f.uids.filter((u) => u !== sameHero);
        if (f.leaderUid === sameHero) f.leaderUid = f.uids[0] ?? null;
      } else if (f.uids.length < team.max) {
        f.uids.push(card.uid);
        if (f.leaderUid == null) f.leaderUid = card.uid;
      } else {
        msg.textContent = `隊伍已滿 ${team.max} 人，請先移除一位。`;
        return;
      }
      commit();
    };

    const renderSlots = () => {
      const nodes = [];
      for (let i = 0; i < team.max; i++) {
        const uid = f.uids[i];
        const slot = el('div', `formation-slot${uid == null ? ' is-empty' : ''}${uid === f.leaderUid ? ' is-leader' : ''}`);
        if (uid != null) {
          const h = heroOf(uid);
          const c = cardOf(uid);
          slot.style.setProperty('--fc', this.assets.factionColor(h.faction).fill);
          const lead = button(uid === f.leaderUid ? '主帥' : '設為主帥', 'btn--mini', () => {
            f.leaderUid = uid;
            commit();
          });
          const rm = button('×', 'btn--mini btn--x', () => toggle(c));
          rm.setAttribute('aria-label', `移除 ${h.name}`);
          slot.append(this._portrait(h), el('span', 'formation-slot__name', h.name), starRow(c.stars, 'hero-card__stars'), lead, rm);
        } else {
          slot.append(el('span', 'muted', i < team.min ? '必選' : '可選'));
        }
        nodes.push(slot);
      }
      slotsEl.replaceChildren(...nodes);
      const heroes = f.uids.map(heroOf).filter(Boolean);
      const b = bondsOf(heroes);
      bondEl.replaceChildren(
        ...(b.active.length
          ? b.active.map((a) => {
              const chip = el('div', 'bond-chip');
              chip.style.setProperty('--fc', this.assets.factionColor(a.faction).fill);
              chip.append(
                el('strong', null, `${factions.factions[a.faction]?.name || a.faction} ×${a.count}`),
                el('span', null, a.labels.join('；') + (a.aura ? `；光環「${a.aura.name}」：${a.aura.desc}` : '')),
              );
              return chip;
            })
          : [el('span', 'muted', '同陣營 2 人以上可觸發羈絆')]),
      );
      // v0.8：五職能覆蓋
      const have = new Set(heroes.map((h) => h.role));
      coverEl.replaceChildren(
        el('span', 'role-cover__label', `職能 ${have.size}/5`),
        ...ROLE_ORDER.map((r) => {
          const c = el('span', `role-cover__i${have.has(r) ? ' is-on' : ''}`);
          c.dataset.role = r;
          c.dataset.on = String(have.has(r));
          c.append(roleIcon(this.assets, r, 'role-cover__ic'), el('span', null, roles[r]?.name || ROLE_NAMES_FALLBACK[r] || r));
          return c;
        }),
      );
      renderPresets();
      startBtn.disabled = f.uids.length < team.min;
      msg.textContent = f.uids.length < team.min ? `還需 ${team.min - f.uids.length} 位武將才能出陣（${team.min}～${team.max} 人）。` : '';
    };

    const tabDefs = [['all', '全部'], ...factions.order.map((x) => [x, factions.factions[x]?.name || x])];
    const renderTabs = () => {
      tabs.replaceChildren(
        ...tabDefs.map(([id, name]) => {
          const b = button(name, `tab${filter === id ? ' is-active' : ''}`, () => {
            filter = id;
            renderTabs();
            renderGrid();
          });
          if (id !== 'all') b.style.setProperty('--fc', this.assets.factionColor(id).fill);
          return b;
        }),
      );
    };

    const renderGrid = () => {
      const list = [...best.values()]
        .map((c) => ({ c, h: characters.get(c.heroId) }))
        .filter(({ h }) => h && (filter === 'all' || h.faction === filter))
        .sort((a, b) => (RARITY_ORDER[a.h.rarity] ?? 9) - (RARITY_ORDER[b.h.rarity] ?? 9) || b.c.stars - a.c.stars);
      if (!list.length) {
        grid.replaceChildren(el('p', 'muted', '這個陣營還沒有武將，去招募吧。'));
        return;
      }
      grid.replaceChildren(
        ...list.map(({ c, h }) => {
          const inTeam = f.uids.some((u) => cardOf(u)?.heroId === h.id);
          const node = this._heroCard(h, c, { selected: inTeam, deployed: inTeam, onClick: () => toggle(c) });
          node.title = `${h.name}・${roles[h.role]?.name || ROLE_NAMES_FALLBACK[h.role] || h.role}`;
          return node;
        }),
      );
    };

    const renderStages = () => {
      stageList.replaceChildren(
        ...stages.map((s) => {
          const b = button('', `stage-card${s.id === f.stageId ? ' is-selected' : ''}`, () => {
            f.stageId = s.id;
            commit();
          });
          b.dataset.stage = s.id;
          b.append(el('strong', null, s.name), el('span', 'muted', `${s.desc || ''}（防線 ${s.wallHp}）`));
          return b;
        }),
      );
    };

    const renderAll = () => {
      renderSlots();
      renderGrid();
      renderStages();
    };

    renderTabs();
    renderAll();
    panel.append(
      el('h2', 'section-title', `出陣隊伍（${team.min}～${team.max} 人，前排猛將／虎衛，後排其餘）`),
      ...(presets ? [presetEl] : []),
      slotsEl,
      coverEl,
      bondEl,
      el('h2', 'section-title', '已擁有武將'),
      tabs,
      grid,
      el('h2', 'section-title', '選擇戰場'),
      stageList,
      msg,
      row('actions', button('返回', 'btn--ghost', onBack), button('招募', 'btn--action', onGacha), startBtn),
    );
    this._mount('screen--formation', panel);
    this._setKeys((e) => {
      if (e.code === 'Enter') startBtn.click();
      else if (e.code === 'Escape') onBack();
    });
  }

  /**
   * 招募。
   * @param {{ characters:Map<string,object>, getView:()=>object, onPull:(poolId:string, count:number)=>object, onBack:()=>void, onRoster:()=>void }} o
   *   getView() → { jade, pools:[{id,name,type,featured?:string[],endsAt?:number}], pity:{[poolId]:{sinceSSR,sinceUR,guaranteeFeatured}}, config }
   */
  /**
   * 招募（v0.7：十連逐張揭示＋略過、紀錄篩選、輪替／保底／返還面板）。
   * @param {{ characters:Map<string,object>, getView:()=>object, onPull:(pool:string,n:number)=>object,
   *           onReveal?:(r:object)=>void, onBack:()=>void, onRoster:()=>void }} o
   */
  showGacha({ characters, getView, onPull, onReveal = () => {}, onBack, onRoster }) {
    let poolId = 'standard';
    let last = null;
    let view = 'pull'; // pull | history | detail
    let revealed = 0;
    let timer = null;
    const hist = { rarity: 'all', pool: 'all' };
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const RARITY_RANK = { SR: 1, SSR: 2, UR: 3 };
    const stopReveal = () => {
      clearTimeout(timer);
      timer = null;
    };
    const panel = el('div', 'panel panel--gacha');
    const body = el('div');
    let resultEl = null;

    // ---- 逐張揭示 ----
    const flip = (i) => {
      const node = resultEl?.children[i];
      if (!node) return;
      node.classList.remove('is-pending');
      node.classList.add('is-revealed');
      node.querySelector('.tc-cover')?.remove();
    };
    const step = () => {
      if (!last?.ok || revealed >= last.results.length) return finish();
      const r = last.results[revealed];
      flip(revealed);
      onReveal(r);
      revealed++;
      if (revealed >= last.results.length) return finish();
      // SSR 以上多停一拍
      timer = setTimeout(step, RARITY_RANK[r.rarity] >= 2 ? 520 : 200);
    };
    const finish = () => {
      stopReveal();
      panel.querySelector('[data-act="skip-reveal"]')?.remove();
      panel.classList.remove('is-revealing');
    };
    const skip = () => {
      if (!last?.ok) return;
      stopReveal();
      const rest = last.results.slice(revealed);
      for (let i = revealed; i < last.results.length; i++) flip(i);
      revealed = last.results.length;
      // 略過時只播一次最高稀有度的揭示音
      const best = rest.reduce((a, b) => (!a || RARITY_RANK[b.rarity] > RARITY_RANK[a.rarity] ? b : a), null);
      if (best) onReveal(best);
      finish();
    };

    const resultCard = (r, pending) => {
      const h = characters.get(r.heroId);
      const c = this._heroCard(h, null, { badge: r.isNew ? 'NEW' : r.featured ? 'UP' : null });
      c.classList.add(`pull--${r.rarity}`);
      c.dataset.rarity = r.rarity;
      if (pending) {
        c.classList.add('is-pending');
        const cover = el('span', `tc-cover tc-cover--${poolId}`);
        const back = artImg(this.assets, 'cards', POOL_CARDBACK[poolId], 'tc-cover__img');
        if (back) cover.append(back);
        else cover.append(el('span', 'tc-cover__seal', '令'));
        c.append(cover);
      }
      return c;
    };

    const fmtDate = (t) => {
      const d = new Date(t);
      return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };

    const renderPull = (v, pool, pity) => {
      const tabs = row(
        'tabs',
        ...v.pools.map((p) => {
          const b = button(p.name, `tab${p.id === pool.id ? ' is-active' : ''}`, () => {
            poolId = p.id;
            last = null;
            stopReveal();
            render();
          });
          b.dataset.pool = p.id;
          const back = artImg(this.assets, 'cards', POOL_CARDBACK[p.id], 'tab__back');
          if (back) {
            b.prepend(back);
            b.classList.add('tab--art');
          }
          return b;
        }),
      );
      const info = el('div', 'gacha-info');
      info.append(el('p', null, `玉璽 ${v.jade.toLocaleString()}・單抽 ${v.config.cost.single}・十連 ${v.config.cost.ten}`));
      info.append(el('p', 'muted', `機率 UR ${(v.config.rates.UR * 100).toFixed(0)}%／SSR ${(v.config.rates.SSR * 100).toFixed(0)}%／SR ${(v.config.rates.SR * 100).toFixed(0)}%`));
      info.append(
        el(
          'p',
          'muted gacha-pity',
          `小保底：再 ${v.config.pity.ssrEvery - pity.sinceSSR} 抽必出 SSR 以上・大保底：再 ${v.config.pity.urAt - pity.sinceUR} 抽必出 UR`,
        ),
      );
      if (pool.type === 'event' && pool.featured) {
        const names = pool.featured.map((id) => characters.get(id)?.name || id).join('、');
        const days = Math.max(0, Math.ceil((pool.endsAt - Date.now()) / 86400000));
        info.append(el('p', 'gacha-featured', `本期 UP：${names}（剩 ${days} 天）${pity.guaranteeFeatured ? '・下一隻 UR 必為 UP' : ''}`));
      }
      const btns = row('actions', button('單抽', 'btn--action', () => doPull(1)), button('十連', 'btn--action', () => doPull(10)));
      if (timer) {
        const sk = button('略過', 'btn--ghost', skip);
        sk.dataset.act = 'skip-reveal';
        btns.prepend(sk);
      }
      const result = el('div', 'gacha-result');
      resultEl = result;
      if (last?.ok && last.results.length >= 10) {
        result.classList.add('gacha-result--ten');
        const glow = this.assets.get('bg', 'gacha_glow');
        if (glow.ok) result.style.backgroundImage = `url("${glow.url}")`;
      }
      if (last) {
        if (!last.ok) result.append(el('p', 'notice', last.message));
        else result.append(...last.results.map((r, i) => resultCard(r, i >= revealed)));
      }
      return [tabs, info, btns, result];
    };

    const renderHistory = (v) => {
      const all = [...(v.history || [])].reverse();
      const pick = (key, opts) =>
        row(
          `gacha-filter gacha-filter--${key}`,
          ...opts.map(([id, name]) => {
            const b = button(name, `hd-sub${hist[key] === id ? ' is-active' : ''}`, () => {
              hist[key] = id;
              render();
            });
            b.dataset.filter = `${key}:${id}`;
            return b;
          }),
        );
      const list = all.filter((x) => (hist.rarity === 'all' || x.rarity === hist.rarity) && (hist.pool === 'all' || x.pool === hist.pool));
      const counts = { UR: 0, SSR: 0, SR: 0 };
      for (const x of all) counts[x.rarity] = (counts[x.rarity] || 0) + 1;
      const grid = el('div', 'gacha-history');
      for (const x of list.slice(0, 60)) {
        const h = characters.get(x.heroId);
        if (!h) continue;
        const c = this._heroCard(h, null, {});
        c.classList.add('tc--mini', `pull--${x.rarity}`);
        c.dataset.rarity = x.rarity;
        c.dataset.pool = x.pool;
        c.append(el('span', 'tc-time', fmtDate(x.at)));
        grid.append(c);
      }
      if (!list.length) grid.append(scrollEmpty(all.length ? '沒有符合篩選的紀錄。' : '尚無招募紀錄。', all.length ? '換個篩選條件試試' : '到「招募」分頁抽第一張吧'));
      return [
        el('p', 'muted', `最近 ${all.length} 筆（最多保留 200 筆）・UR ${counts.UR}／SSR ${counts.SSR}／SR ${counts.SR}`),
        pick('rarity', [['all', '全部'], ['UR', 'UR'], ['SSR', 'SSR'], ['SR', 'SR']]),
        pick('pool', [['all', '全部卡池'], ...v.pools.map((p) => [p.id, p.name])]),
        el('p', 'muted gacha-history__count', `符合 ${list.length} 筆${list.length > 60 ? '（顯示最近 60 筆）' : ''}`),
        grid,
      ];
    };

    const renderDetail = (v) => {
      const out = [];
      const rot = v.rotation;
      const ev = v.pools.find((p) => p.type === 'event');
      if (rot && ev?.rotation) {
        const names = (ids) => (ids || []).map((id) => characters.get(id)?.name || id).join('、');
        const list = ev.rotation.featured;
        const days = ev.rotation.days || 7;
        const start = rot.endsAt - days * 86400000;
        const left = Math.max(0, rot.endsAt - Date.now());
        const box = el('div', 'gacha-box gacha-rot');
        box.dataset.panel = 'rotation';
        box.append(
          el('h3', 'hd-h', `限時招募・第 ${rot.index + 1} 期（每 ${days} 天輪替）`),
          el('p', null, `本期 UP：${names(rot.featured)}`),
          el('p', 'muted', `${fmtDate(start)} ～ ${fmtDate(rot.endsAt)}・剩 ${Math.floor(left / 86400000)} 天 ${Math.floor((left % 86400000) / 3600000)} 小時`),
          el('p', 'muted', `下期 UP：${names(list[(rot.index + 1) % list.length])}`),
        );
        out.push(box);
      }
      const pityBox = el('div', 'gacha-box gacha-pitybox');
      pityBox.dataset.panel = 'pity';
      pityBox.append(el('h3', 'hd-h', '保底進度'));
      for (const p of v.pools) {
        const pt = v.pity[p.id] || { sinceSSR: 0, sinceUR: 0, guaranteeFeatured: false, total: 0 };
        const bar = (label, n, max) => {
          const b = el('div', 'gacha-bar');
          const fill = el('i');
          fill.style.width = `${Math.min(100, (n / max) * 100).toFixed(1)}%`;
          b.append(el('span', null, `${label} ${n}/${max}`), el('span', 'gacha-bar__track'));
          b.lastChild.append(fill);
          return b;
        };
        const line = el('div', 'gacha-pityline');
        line.dataset.pool = p.id;
        line.append(
          el('strong', null, `${p.name}（累計 ${pt.total || 0} 抽）`),
          bar('小保底', pt.sinceSSR, v.config.pity.ssrEvery),
          bar('大保底', pt.sinceUR, v.config.pity.urAt),
        );
        if (p.type === 'event') line.append(el('span', `gacha-guar${pt.guaranteeFeatured ? ' is-on' : ''}`, pt.guaranteeFeatured ? '下一隻 UR 必為 UP' : 'UP 保底未觸發（UR 歪了才觸發）'));
        pityBox.append(line);
      }
      out.push(pityBox);
      const ref = el('div', 'gacha-box gacha-refunds');
      ref.dataset.panel = 'refunds';
      ref.append(el('h3', 'hd-h', '輪替返還紀錄'));
      const refunds = [...(v.refunds || [])].reverse();
      if (!refunds.length) ref.append(scrollEmpty('尚無返還紀錄。', '輪替換期時，若上期有未出 UR 的累積抽數會記錄在這裡。'));
      for (const r of refunds) ref.append(el('p', 'gacha-refund', `${r.rotationId}・未出 UR ${r.pullsWithoutUR} 抽・返還玉璽 ${r.refundJade}・${fmtDate(r.at)}`));
      ref.append(el('p', 'muted', `目前返還比例：每抽 ${v.config.rotationRefund?.jadePerPityPull ?? 0} 玉璽（沿用 v0.3 待定值）`));
      out.push(ref);
      return out;
    };

    const render = () => {
      const v = getView();
      const pool = v.pools.find((p) => p.id === poolId) || v.pools[0];
      const pity = v.pity[pool.id] || { sinceSSR: 0, sinceUR: 0, guaranteeFeatured: false };
      const views = el('nav', 'gacha-views');
      for (const [id, name] of [['pull', '招募'], ['history', '紀錄'], ['detail', '卡池詳情']]) {
        const b = button(name, `hd-sub${view === id ? ' is-active' : ''}`, () => {
          if (view === 'pull' && id !== 'pull') skip();
          view = id;
          render();
        });
        b.dataset.view = id;
        views.append(b);
      }
      const content = view === 'history' ? renderHistory(v) : view === 'detail' ? renderDetail(v) : renderPull(v, pool, pity);
      body.replaceChildren(views, ...content);
      panel.dataset.gview = view; // v0.7.1：紀錄／詳情收斂寬度
    };
    const doPull = (n) => {
      stopReveal();
      last = onPull(poolId, n);
      revealed = 0;
      render();
      if (!last?.ok) return;
      if (reduced || last.results.length < 2) {
        skip();
        return;
      }
      panel.classList.add('is-revealing');
      timer = setTimeout(step, 120);
      render(); // 顯示「略過」
    };
    render();
    panel.append(
      el('h2', 'section-title', '招募'),
      body,
      row('actions', button('返回', 'btn--ghost', () => (stopReveal(), onBack())), button('武將／升星', '', () => (stopReveal(), onRoster()))),
    );
    this._mount('screen--gacha', panel);
    this._setKeys((e) => {
      if (e.code === 'Escape') onBack();
      else if ((e.code === 'Space' || e.code === 'Enter') && timer) {
        e.preventDefault();
        skip();
      }
    });
  }

  /**
   * 武將背包＋升星。
   * @param {{ characters:Map<string,object>, roles:object, factions:object, getView:()=>{cards:Array, formationUids:number[]},
   *           check:(uid:number)=>object, onToggleLock:(uid:number)=>void, onStarUp:(uid:number)=>object, onBack:()=>void, onFormation:()=>void }} o
   */
  showRoster({ characters, roles, factions, getView, check, onToggleLock, onStarUp, onBack, onFormation }) {
    let selected = null;
    let filter = 'all';
    let flash = null;
    const panel = el('div', 'panel panel--roster');
    const body = el('div');
    const render = () => {
      const { cards, formationUids } = getView();
      if (selected != null && !cards.some((c) => c.uid === selected)) selected = null;
      const tabDefs = [['all', '全部'], ...factions.order.map((x) => [x, factions.factions[x]?.name || x])];
      const tabs = row(
        'tabs',
        ...tabDefs.map(([id, name]) => {
          const b = button(name, `tab${filter === id ? ' is-active' : ''}`, () => {
            filter = id;
            render();
          });
          if (id !== 'all') b.style.setProperty('--fc', this.assets.factionColor(id).fill);
          return b;
        }),
      );
      const list = cards
        .map((c) => ({ c, h: characters.get(c.heroId) }))
        .filter(({ h }) => h && (filter === 'all' || h.faction === filter))
        .sort((a, b) => (RARITY_ORDER[a.h.rarity] ?? 9) - (RARITY_ORDER[b.h.rarity] ?? 9) || a.h.id.localeCompare(b.h.id) || b.c.stars - a.c.stars);
      const grid = el('div', 'hero-grid');
      grid.append(
        ...list.map(({ c, h }) =>
          this._heroCard(h, c, {
            selected: c.uid === selected,
            deployed: formationUids.includes(c.uid),
            onClick: () => {
              selected = c.uid;
              flash = null;
              render();
            },
          }),
        ),
      );
      const detail = el('div', 'roster-detail');
      if (selected != null) {
        const c = cards.find((x) => x.uid === selected);
        const h = characters.get(c.heroId);
        const role = roles[h.role];
        const chk = check(c.uid);
        const lockBtn = button(c.locked ? '解除鎖定' : '鎖定', 'btn--mini', () => {
          onToggleLock(c.uid);
          render();
        });
        lockBtn.dataset.act = 'lock';
        const upBtn = button(chk.to ? `升星 ${chk.from}★→${chk.to}★` : '已滿星', 'btn--action', () => {
          flash = onStarUp(c.uid);
          render();
        });
        upBtn.dataset.act = 'starup';
        upBtn.disabled = !chk.ok;
        detail.append(
          this._portrait(h, 'roster-detail__img'),
          row(
            'roster-detail__info',
            el('strong', null, `${h.name}　${stars(c.stars)}${c.appearanceStage ? '　覺醒' : ''}`),
            el('span', 'muted', `${factions.factions[h.faction]?.name}・${h.rarity}・${role?.name || h.role}・技能「${role?.skill?.name || '—'}」`),
            el('span', 'muted', `${formationUids.includes(c.uid) ? '上陣中（不可當材料）' : ''}${c.locked ? '已鎖定（不可當材料）' : ''}`),
            el('p', `starup-msg ${chk.ok ? 'is-ok' : 'is-warn'}`, chk.message),
            row('actions actions--left', lockBtn, upBtn),
          ),
        );
        if (flash) detail.append(el('p', `notice ${flash.ok ? 'is-ok' : ''}`, flash.ok ? `升星成功：${flash.message}` : flash.message));
      } else {
        detail.append(el('p', 'muted', '點選武將查看詳情、鎖定或升星。鎖定與上陣中的卡不會被當成材料。'));
      }
      body.replaceChildren(detail, tabs, grid);
    };
    render();
    panel.append(
      el('h2', 'section-title', '武將・升星'),
      body,
      row('actions', button('返回', 'btn--ghost', onBack), button('編隊出征', 'btn--primary', onFormation)),
    );
    this._mount('screen--roster', panel);
    this._setKeys((e) => {
      if (e.code === 'Escape') onBack();
    });
  }

  /** v0.6：已選兵法／錦囊槽位列（目前層數；本次選項可升層的會高亮）。 */
  _draftSlots(build, options) {
    const wrap = el('div', 'draft-slots');
    const offered = new Set(options.map((o) => o.id));
    for (const [type, label] of [['bingfa', '兵法'], ['jinnang', '錦囊']]) {
      const items = build.filter((b) => b.card && b.card.type === type);
      const line = el('div', `draft-slots__row draft-slots__row--${type}`);
      line.append(el('span', 'draft-slots__label', `已選${label}`));
      const list = el('div', 'draft-slots__list');
      if (!items.length) list.append(el('span', 'draft-slots__empty', '尚未選取'));
      for (const { card, stack } of items) {
        const chip = el('span', `draft-slot${offered.has(card.id) ? ' is-offered' : ''}`);
        chip.dataset.id = card.id;
        chip.title = `${card.name}：${card.desc}`;
        const thumb = el('span', 'draft-slot__thumb');
        const img = el('img');
        img.alt = '';
        img.src = this.assets.url('cards', card.assetKey);
        thumb.append(img);
        const max = card.maxStacks >= 99 ? '' : `/${card.maxStacks}`;
        chip.append(thumb, el('span', 'draft-slot__name', card.name), el('b', 'draft-slot__stack', `${stack}${max}`));
        list.append(chip);
      }
      line.append(list);
      wrap.append(line);
    }
    return wrap;
  }

  /** @param {{ level:number, options:Array, build?:Array<{card:object, stack:number}>, onPick:(id:string)=>void }} o */
  showDraft({ level, options, build = [], onPick }) {
    const panel = el('div', 'panel panel--draft');
    const row = el('div', 'draft-row');
    options.forEach((c, i) => {
      const card = el('button', `draft-card draft-card--${c.type}`);
      card.type = 'button';
      const img = el('img');
      img.alt = '';
      img.src = this.assets.url('cards', c.assetKey);
      const max = c.maxStacks >= 99 ? '' : ` / ${c.maxStacks}`;
      // 卡面上方留白處疊上類別與卡名（GPT 卡面預留字位）；手機版改顯示在旁邊
      const typeName = c.type === 'jinnang' ? '錦囊' : '兵法';
      const art = el('div', 'draft-card__art');
      const over = el('div', 'draft-card__over');
      over.append(el('span', 'draft-card__type', typeName), el('strong', 'draft-card__name', c.name));
      art.append(img, over);
      const body = el('div', 'draft-card__body');
      body.append(
        el('span', 'draft-card__type draft-card__inline', typeName),
        el('strong', 'draft-card__name draft-card__inline', c.name),
        el('span', 'draft-card__desc', c.desc),
        el('span', 'draft-card__stack', `Lv ${c.stack} → ${c.stack + 1}${max}`),
      );
      card.append(el('span', 'draft-card__key', String(i + 1)), art, body);
      card.addEventListener('click', () => onPick(c.id));
      row.append(card);
    });
    panel.append(el('p', 'eyebrow', `升至 Lv ${level}`), el('h2', 'section-title', '擇一兵法／錦囊'), row, this._draftSlots(build, options));
    this._mount('screen--draft', panel);
    this._setKeys((e) => {
      const n = Number(e.key);
      if (n >= 1 && n <= options.length) onPick(options[n - 1].id);
    });
  }

  /** @param {{ summary:object, build:Array, rewards?:{jade:number,copper?:number,exp?:number,newRecord?:boolean,playerLevelUps?:number,playerLevel?:number}, onRetry:()=>void, onTitle:()=>void, onModes?:()=>void }} o */
  showResult({ summary, build, rewards, onRetry, onTitle, onModes, onRetrySame = null }) {
    const win = summary.outcome === 'victory';
    const panel = el('div', `panel panel--result ${win ? 'is-win' : 'is-lose'}`);
    const stats = el('dl', 'stats');
    const rows = [
      ['戰場', summary.stage.name],
      ['結果', summary.reason || (win ? '勝利' : '敗北')],
      ['時間', fmtTime(summary.time)],
      ['防線', `${summary.wall.hp}/${summary.wall.maxHp}`],
      ['等級', `Lv ${summary.level}`],
      ['擊破', String(summary.kills)],
      ['總傷害', summary.damage.toLocaleString()],
    ];
    for (const [k, v] of rows) stats.append(el('dt', null, k), el('dd', null, v));
    const rw = el('div', 'result-rewards');
    if (rewards) {
      for (const k of ['jade', 'copper', 'exp']) if (rewards[k]) rw.append(rewardChip(k, rewards[k]));
      if (rewards.newRecord) rw.append(el('span', 'chip chip--record', '新紀錄'));
      if (rewards.playerLevelUps > 0) rw.append(el('span', 'chip chip--record', `主公升至 Lv ${rewards.playerLevel}`));
    }
    const team = el('div', 'chips');
    for (const t of summary.team) team.append(el('span', 'chip', `${t.isLeader ? '帥・' : ''}${t.name} ${t.damage.toLocaleString()}`));
    const chips = el('div', 'chips');
    if (build.length) {
      for (const b of build) chips.append(el('span', `chip chip--${b.card.type}`, `${b.card.name} ×${b.stack}`));
    } else {
      chips.append(el('span', 'muted', '本局未取得兵法'));
    }
    // v0.8：傷害／治療／承傷占比（精簡版預設顯示，「檢視本局傷害報告」展開完整數值）
    const report = runReport({ summary, build, factionColor: (f) => this.assets.factionColor(f).fill, compact: true });
    const reportBtn = button('檢視本局傷害報告', 'btn--ghost', () => {
      const full = report.classList.toggle('run-report--compact') === false;
      reportBtn.textContent = full ? '收合傷害報告' : '檢視本局傷害報告';
      reportBtn.setAttribute('aria-expanded', String(full));
      if (full) report.scrollIntoView({ block: 'nearest' });
    });
    reportBtn.dataset.act = 'show-report';
    reportBtn.setAttribute('aria-expanded', 'false');
    const retrySame = onRetrySame ? button('一鍵重試同關卡', 'btn--action', onRetrySame) : null;
    if (retrySame) retrySame.dataset.act = 'retry-same';
    panel.append(
      el('h1', 'title', win ? '凱旋' : '兵敗'),
      rw,
      stats,
      el('h2', 'section-title', '武將傷害'),
      team,
      el('h2', 'section-title', '本局 Build'),
      chips,
      el('h2', 'section-title', '戰況統計'),
      report,
      row(
        'actions',
        button('回主城', 'btn--ghost', onTitle),
        ...(onModes ? [button('返回副本', 'btn--ghost', onModes)] : []),
        reportBtn,
        ...(retrySame ? [retrySame] : []),
        button('再戰', 'btn--primary', onRetry),
      ),
    );
    this._mount('screen--result', panel);
    this._setKeys((e) => {
      if (e.code === 'Enter') onRetry();
      else if (e.code === 'KeyR' && onRetrySame) onRetrySame();
    });
  }
}
