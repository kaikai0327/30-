// DOM 介面層：標題、選將／選關、三選一、結算。只負責顯示與回呼，不持有遊戲狀態。

const RARITY_ORDER = { UR: 0, SSR: 1, SR: 2 };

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

  showTitle({ onStart }) {
    const panel = el('div', 'panel panel--title');
    panel.append(
      el('p', 'eyebrow', 'Phase 1 原型'),
      el('h1', 'title', '三國・割草錄'),
      el('p', 'subtitle', '兵法錦囊三選一・陣營羈絆・明亮國風彩墨'),
      button('開始出征', 'btn--primary', onStart),
      el('p', 'hint', 'WASD／方向鍵移動・手機按住拖曳為搖桿・自動攻擊'),
    );
    this._mount('screen--title', panel);
    this._setKeys((e) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onStart();
      }
    });
  }

  /**
   * @param {{ characters:Array, roles:object, factions:{order:string[], factions:object}, stages:Array,
   *           initial?:{heroId?:string, stageId?:string}, onConfirm:(sel:{hero:object, stage:object})=>void, onBack:()=>void }} o
   */
  showStageSelect({ characters, roles, factions, stages, initial = {}, onConfirm, onBack }) {
    let filter = 'all';
    let heroId = initial.heroId || characters[0]?.id;
    let stageId = initial.stageId || stages[0]?.id;

    const panel = el('div', 'panel panel--select');
    const tabs = el('div', 'tabs');
    const grid = el('div', 'hero-grid');
    const info = el('div', 'hero-info');
    const stageList = el('div', 'stage-list');
    const startBtn = button('出陣', 'btn--primary', () => {
      const hero = characters.find((c) => c.id === heroId);
      const stage = stages.find((s) => s.id === stageId);
      if (hero && stage) onConfirm({ hero, stage });
    });

    const tabDefs = [['all', '全部'], ...factions.order.map((f) => [f, factions.factions[f]?.name || f])];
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

    const renderInfo = () => {
      const h = characters.find((c) => c.id === heroId);
      if (!h) return info.replaceChildren();
      const role = roles[h.role];
      info.replaceChildren(
        el('strong', null, `${h.name}`),
        el('span', `rarity rarity--${h.rarity}`, h.rarity),
        el('span', 'muted', `${factions.factions[h.faction]?.name || h.faction}・${role?.name || h.role}・技能：${role?.skill?.name || '—'}`),
      );
    };

    const renderGrid = () => {
      const list = characters
        .filter((c) => filter === 'all' || c.faction === filter)
        .sort((a, b) => (RARITY_ORDER[a.rarity] ?? 9) - (RARITY_ORDER[b.rarity] ?? 9));
      grid.replaceChildren(
        ...list.map((c) => {
          const card = el('button', `hero-card${c.id === heroId ? ' is-selected' : ''}`);
          card.type = 'button';
          card.style.setProperty('--fc', this.assets.factionColor(c.faction).fill);
          const img = el('img');
          img.alt = c.name;
          img.src = this.assets.url('chars', c.portraitKey || c.assetKey);
          img.loading = 'lazy';
          card.append(img, el('span', 'hero-card__name', c.name), el('span', `rarity rarity--${c.rarity}`, c.rarity));
          card.addEventListener('click', () => {
            heroId = c.id;
            renderGrid();
            renderInfo();
          });
          return card;
        }),
      );
    };

    const renderStages = () => {
      stageList.replaceChildren(
        ...stages.map((s) => {
          const b = button('', `stage-card${s.id === stageId ? ' is-selected' : ''}`, () => {
            stageId = s.id;
            renderStages();
          });
          b.append(el('strong', null, s.name), el('span', 'muted', `${s.desc || ''}`));
          return b;
        }),
      );
    };

    renderTabs();
    renderGrid();
    renderInfo();
    renderStages();
    panel.append(
      el('h2', 'section-title', '選擇武將'),
      tabs,
      grid,
      info,
      el('h2', 'section-title', '選擇戰場'),
      stageList,
      row('actions', button('返回', 'btn--ghost', onBack), startBtn),
    );
    this._mount('screen--select', panel);
    this._setKeys((e) => {
      if (e.code === 'Enter') startBtn.click();
      else if (e.code === 'Escape') onBack();
    });
    return { getSelection: () => ({ heroId, stageId }) };
  }

  /** @param {{ level:number, options:Array, onPick:(id:string)=>void }} o */
  showDraft({ level, options, onPick }) {
    const panel = el('div', 'panel panel--draft');
    const row = el('div', 'draft-row');
    options.forEach((c, i) => {
      const card = el('button', `draft-card draft-card--${c.type}`);
      card.type = 'button';
      const img = el('img');
      img.alt = '';
      img.src = this.assets.url('cards', c.assetKey);
      const max = c.maxStacks >= 99 ? '' : ` / ${c.maxStacks}`;
      card.append(
        el('span', 'draft-card__key', String(i + 1)),
        img,
        el('span', 'draft-card__type', c.type === 'jinnang' ? '錦囊' : '兵法'),
        el('strong', 'draft-card__name', c.name),
        el('span', 'draft-card__desc', c.desc),
        el('span', 'draft-card__stack', `Lv ${c.stack} → ${c.stack + 1}${max}`),
      );
      card.addEventListener('click', () => onPick(c.id));
      row.append(card);
    });
    panel.append(el('p', 'eyebrow', `升至 Lv ${level}`), el('h2', 'section-title', '擇一兵法／錦囊'), row);
    this._mount('screen--draft', panel);
    this._setKeys((e) => {
      const n = Number(e.key);
      if (n >= 1 && n <= options.length) onPick(options[n - 1].id);
    });
  }

  /** @param {{ summary:object, build:Array, onRetry:()=>void, onTitle:()=>void }} o */
  showResult({ summary, build, onRetry, onTitle }) {
    const win = summary.outcome === 'victory';
    const panel = el('div', `panel panel--result ${win ? 'is-win' : 'is-lose'}`);
    const stats = el('dl', 'stats');
    const rows = [
      ['武將', summary.hero.name],
      ['戰場', summary.stage.name],
      ['存活', fmtTime(summary.time)],
      ['等級', `Lv ${summary.level}`],
      ['擊破', String(summary.kills)],
      ['總傷害', summary.damage.toLocaleString()],
    ];
    for (const [k, v] of rows) stats.append(el('dt', null, k), el('dd', null, v));
    const chips = el('div', 'chips');
    if (build.length) {
      for (const b of build) chips.append(el('span', `chip chip--${b.card.type}`, `${b.card.name} ×${b.stack}`));
    } else {
      chips.append(el('span', 'muted', '本局未取得兵法'));
    }
    panel.append(
      el('h1', 'title', win ? '凱旋' : '兵敗'),
      stats,
      el('h2', 'section-title', '本局 Build'),
      chips,
      row('actions', button('回標題', 'btn--ghost', onTitle), button('再戰', 'btn--primary', onRetry)),
    );
    this._mount('screen--result', panel);
    this._setKeys((e) => {
      if (e.code === 'Enter') onRetry();
    });
  }
}
