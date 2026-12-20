// 武將總覽與養成（v0.5.0）。
// 總覽：左頁籤（武將／圖鑑／隊伍預設／快捷升星／遣散）＋卡片矩陣＋底部五職能篩選＋共鳴提示。
// 詳情：左大立繪（左右切換、戰力、重置、底部上陣列）｜中屬性＋三技能槽＋升級｜右垂直子分頁
//       （武將、升星已接通；裝備、命格、絕技、聖獸、錦衣為預留）。

import { el, row, button, stars, fmtNum, ROLE_ICON, toast, artImg, roleIcon, starRow } from './dom.js';

const RARITY_ORDER = { UR: 0, SSR: 1, SR: 2, TBD: 3 };
const SKILL_DESC = {
  sweep: '向前方橫掃，造成範圍傷害並大幅擊退。',
  fireburst: '鎖定敵群引爆火焰，造成高額範圍傷害。',
  shockwave: '震地衝擊波，強力擊退前排敵軍。',
  volley: '扇形齊射多支穿透羽箭。',
  heal: '全隊回復生命並修補防線。',
};
const OVERVIEW_TABS = [
  { id: 'heroes', name: '武將', live: true },
  { id: 'codex', name: '圖鑑', live: true },
  { id: 'presets', name: '隊伍預設', live: false },
  { id: 'quick', name: '快捷升星', live: true },
  { id: 'dismiss', name: '遣散', live: false },
];
const SUBTABS = [
  { id: 'hero', name: '武將', live: true },
  { id: 'star', name: '升星', live: true },
  { id: 'equips', name: '裝備', live: false },
  { id: 'fate', name: '命格', live: false },
  { id: 'ultimate', name: '絕技', live: false },
  { id: 'beast', name: '聖獸', live: false },
  { id: 'outfit', name: '錦衣', live: false },
];
const CODEX_MILESTONES = [12, 24, 36, 48]; // v0.8 收集里程碑（獎勵在 data/quests.json）
const ROLE_FILTERS = ['all', 'vanguard', 'strategist', 'guard', 'tactician', 'medic'];

/**
 * @param {import('./screens.js').Screens} screens
 * @param {object} o 見 main.js 的呼叫端
 */
export function showHeroHall(screens, o) {
  const { characters, roles, factions, prog } = o;
  const assets = screens.assets;
  const st = {
    view: o.initialUid != null ? 'detail' : 'overview',
    tab: o.initialTab || 'heroes',
    role: 'all',
    uid: o.initialUid ?? null,
    sub: o.initialSub || 'hero',
    flash: null,
    faction: 'all', // v0.8 圖鑑陣營頁籤
  };
  const root = el('div', 'hall');

  const roleName = (r) => (r === 'all' ? '全部' : roles[r]?.name || r);
  const sortCards = (cards) =>
    cards
      .map((c) => ({ c, h: characters.get(c.heroId) }))
      .filter(({ h }) => h)
      .sort((a, b) => prog.powerOf(b.c) - prog.powerOf(a.c) || (RARITY_ORDER[a.h.rarity] ?? 9) - (RARITY_ORDER[b.h.rarity] ?? 9) || a.c.uid - b.c.uid);
  const filtered = (v) => sortCards(v.cards).filter(({ h }) => st.role === 'all' || h.role === st.role);

  const heroTile = (c, h, v, extra = {}) => {
    const t = el('button', `hall-card tc${c?.locked ? ' is-locked' : ''}${extra.dim ? ' is-dim' : ''}`);
    t.type = 'button';
    t.style.setProperty('--fc', assets.factionColor(h.faction).fill);
    t.dataset.hero = h.id;
    if (c) t.dataset.uid = String(c.uid);
    const img = el('img');
    img.alt = h.name;
    img.loading = 'lazy';
    img.src = assets.url('chars', h.portraitKey || h.assetKey);
    // v0.6.1 統一卡牌元件（與編隊／招募卡同一套位置）
    const art = el('span', 'tc-art');
    art.append(img, el('span', `rarity rarity--${h.rarity} tc-rar`, h.rarity === 'TBD' ? '待定' : h.rarity), roleIcon(assets, h.role, 'hall-card__role tc-role'));
    if (c && v.formation.uids.includes(c.uid)) art.append(el('span', 'hall-card__tag tc-mark', '上陣'));
    if (c?.locked) art.append(el('span', 'hall-card__lock tc-lock', '鎖'));
    if (extra.label) art.append(el('span', 'hall-card__tag hall-card__tag--soft', extra.label));
    t.append(art);
    const foot = el('span', 'hall-card__foot tc-name');
    foot.append(el('b', null, h.name));
    if (c) foot.append(el('span', null, `Lv ${c.level ?? 1}`));
    t.append(foot);
    if (c) t.append(starRow(c.stars, 'hall-card__stars', c.appearanceStage ? ' 覺' : ''));
    return t;
  };

  /** v0.7.1：升星緊湊配置。上：材料進度條＋保護提示；中：候選卡縮圖列（可勾選）；下：消耗預覽＋升星鍵。 */
  const STATUS_TXT = { use: '將消耗', spare: '可用', locked: '鎖定', in_formation: '上陣中' };
  const thumb = (c, status, onClick) => {
    const h = o.characters.get(c.heroId);
    const t = el('button', `star-chip star-chip--${status}`);
    t.type = 'button';
    t.dataset.uid = String(c.uid);
    t.dataset.status = status;
    if (h) t.style.setProperty('--fc', assets.factionColor(h.faction).fill);
    const im = el('img');
    im.alt = h?.name || '';
    im.loading = 'lazy';
    im.src = assets.url('chars', h?.portraitKey || h?.assetKey);
    t.append(im, el('span', 'star-chip__name', h?.name || c.heroId), el('span', 'star-chip__st', `${c.stars}★・${STATUS_TXT[status] || status}`));
    t.title = `${h?.name || ''} ${c.stars}★：${STATUS_TXT[status] || status}`;
    if (onClick) t.addEventListener('click', onClick);
    return t;
  };
  const starReqTable = (chk, full, card) => {
    const box = el('div', 'star-reqs');
    box.dataset.panel = 'star-reqs';
    if (!full.reqs?.length) return box;
    const bars = el('div', 'star-bars');
    const cands = el('div', 'star-cands');
    const used = new Set([...(chk.plan?.same || []), ...(chk.plan?.faction || [])]);
    full.reqs.forEach((r, i) => {
      const sel = chk.reqs?.[i] || r;
      const have = Math.min(sel.have, sel.need);
      const ok = have >= sel.need;
      const line = el('div', `star-req${ok ? ' is-ok' : ' is-short'}`);
      line.dataset.label = r.label;
      const head = el('div', 'star-req__head');
      head.append(
        el('strong', null, r.label),
        el('span', 'star-req__count', `${have}／${sel.need}`),
        el('span', 'star-req__state', ok ? '已備齊' : `還差 ${sel.need - have}`),
      );
      if (r.locked) head.append(el('span', 'star-req__flag star-req__flag--lock', `鎖定 ${r.locked}`));
      if (r.inFormation) head.append(el('span', 'star-req__flag star-req__flag--form', `上陣 ${r.inFormation}`));
      const bar = el('div', 'star-req__bar');
      const fill = el('i');
      fill.style.width = `${sel.need ? Math.round((have / sel.need) * 100) : 100}%`;
      bar.append(fill);
      line.append(head, bar);
      if (r.locked) line.append(el('p', 'star-req__tip', '鎖定的卡受保護不會被吃；要當材料請先到該卡詳情「解除鎖定」。'));
      if (r.inFormation) line.append(el('p', 'star-req__tip', '上陣中的卡受保護；先從編隊移除才能當材料。'));
      bars.append(line);

      const sec = el('div', 'star-cand');
      sec.append(el('span', 'star-cand__label', r.label));
      const row_ = el('div', 'star-req__cards');
      for (const c of r.cards) {
        const protectedSt = c.status === 'locked' || c.status === 'in_formation';
        const status = protectedSt ? c.status : used.has(c.uid) ? 'use' : 'spare';
        row_.append(thumb(c, status, () => {
          if (protectedSt) return toast(root, c.status === 'locked' ? '這張卡已鎖定：到該卡詳情解除鎖定後才能當材料。' : '這張卡在上陣中：先從編隊移除才能當材料。');
          if (st.pickFor !== card.uid || !st.pick) { st.pick = new Set(used); st.pickFor = card.uid; }
          if (st.pick.has(c.uid)) st.pick.delete(c.uid);
          else st.pick.add(c.uid);
          st.flash = null;
          render();
        }));
      }
      if (!r.cards.length) row_.append(el('span', 'star-empty', '背包中沒有符合條件的卡'));
      sec.append(row_);
      cands.append(sec);
    });
    box.append(bars, el('h4', 'star-sec', '候選材料（點選加入／移出，受保護的卡不可選）'), cands);
    return box;
  };

  /** v0.8：獸靈錄（data/lore.json；文字與立繪留空時顯示「待補」，不影響戰鬥） */
  const loreView = (hero) => {
    const L = o.lore?.heroes?.[hero.id] || {};
    const box = el('section', 'hd-lore');
    box.dataset.panel = 'lore';
    box.append(el('h3', 'hd-h', '獸靈錄'));
    const grid = el('div', 'hd-lore__grid');
    const field = (key, label, val) => {
      const r = el('div', `hd-lore__f${val ? '' : ' is-empty'}`);
      r.dataset.field = key;
      r.append(el('span', null, label), el('b', null, val || '待補'));
      return r;
    };
    grid.append(field('beast', '獸靈物種', L.beast), field('rank', '階級', L.rank));
    const bio = el('p', `hd-lore__bio${L.bio ? '' : ' is-empty'}`, L.bio || '小傳待補：文字填入 data/lore.json 後自動顯示。');
    bio.dataset.field = 'bio';
    const quotes = el('ul', 'hd-lore__quotes');
    quotes.dataset.field = 'quotes';
    for (const q of L.quotes?.length ? L.quotes : []) quotes.append(el('li', null, `「${q}」`));
    if (!L.quotes?.length) quotes.append(el('li', 'is-empty', '專屬台詞待補'));
    box.append(grid, bio, quotes);
    if (L.art) {
      const im = el('img', 'hd-lore__art');
      im.alt = `${hero.name} 獸靈`;
      im.loading = 'lazy';
      im.src = `assets/${L.art}`;
      im.addEventListener('error', () => im.remove());
      box.prepend(im);
    }
    return box;
  };

  /** v0.7：五系統資料契約檢視（data/gear_contract.json） */
  const contractView = (sys, card, v) => {
    const box = el('div', 'contract');
    box.dataset.contract = sys.id;
    const u = sys.unlock || {};
    const cond = [u.playerLevel ? `主公 Lv ${u.playerLevel}` : null, u.stars ? `${u.stars}★` : null].filter(Boolean).join('、') || '—';
    box.append(el('p', null, `開放條件：${cond}`));
    if (sys.slots) box.append(el('p', 'muted', `欄位：${sys.slots.map((x) => x.name).join('／')}`));
    const tbl = el('div', 'contract-fields');
    for (const f of sys.fields || []) {
      const r = el('div', 'contract-field');
      r.append(el('code', null, `card.${sys.saveField}.${f.key}`), el('span', 'contract-type', f.type), el('span', null, f.desc));
      tbl.append(r);
    }
    const cur = card[sys.saveField];
    box.append(
      tbl,
      el('p', 'muted contract-cur', `目前存檔值：card.${sys.saveField} = ${cur == null ? 'null（尚未開放）' : JSON.stringify(cur)}`),
      el('p', 'muted', `範例：${JSON.stringify(sys.example)}`),
    );
    return box;
  };

  const header = (v, title, backFn) => {
    const head = el('div', 'hall-head');
    const back = button(backFn === o.onBack ? '返回主城' : '返回總覽', 'btn--ghost btn--mini', backFn);
    back.dataset.act = backFn === o.onBack ? 'back' : 'back-overview';
    const res = v.resonance;
    const resEl = el('span', `hall-res${res.active ? ' is-on' : ''}`, res.active ? `武將共鳴 Lv ${res.level}` : `共鳴未啟動（還差 ${res.need} 位武將）`);
    resEl.dataset.resonance = String(res.level);
    resEl.title = '共鳴等級＝帳號內等級最高的前 5 位武將中的最低等級';
    head.append(back, el('h2', 'section-title', title), resEl, el('span', 'cur cur--jade', `玉璽 ${fmtNum(v.jade)}`), el('span', 'cur cur--copper', `銅幣 ${fmtNum(v.copper)}`));
    return head;
  };

  // ---- 總覽 ----
  const renderOverview = (v) => {
    const tabs = el('nav', 'hall-tabs');
    for (const t of OVERVIEW_TABS) {
      const b = el('button', `hall-tab${st.tab === t.id ? ' is-active' : ''}${t.live ? '' : ' is-soon'}`, t.name);
      b.type = 'button';
      b.dataset.tab = t.id;
      b.addEventListener('click', () => {
        if (!t.live) return toast(root, `「${t.name}」即將開放`);
        st.tab = t.id;
        render();
      });
      tabs.append(b);
    }
    const main = el('div', 'hall-main');
    const grid = el('div', 'hall-grid');
    if (st.tab === 'heroes') {
      const list = filtered(v);
      if (!list.length) grid.append(el('p', 'muted', '這個職能還沒有武將。'));
      for (const { c, h } of list) {
        const t = heroTile(c, h, v);
        t.addEventListener('click', () => openDetail(c.uid));
        grid.append(t);
      }
    } else if (st.tab === 'codex') {
      const owned = new Map();
      for (const { c, h } of sortCards(v.cards)) if (!owned.has(h.id)) owned.set(h.id, c);
      const all = [...characters.values()]
        .filter((h) => st.role === 'all' || h.role === st.role)
        .filter((h) => st.faction === 'all' || h.faction === st.faction)
        .sort((a, b) => (a.placeholder ? 1 : 0) - (b.placeholder ? 1 : 0) || (RARITY_ORDER[a.rarity] ?? 9) - (RARITY_ORDER[b.rarity] ?? 9) || a.id.localeCompare(b.id));
      const released = [...characters.values()].filter((h) => !h.placeholder);
      const have = released.filter((h) => owned.has(h.id)).length;
      const pending = characters.size - released.length;
      // v0.8：收集進度條＋里程碑、陣營頁籤（蜀／魏／吳／群）
      const prog_ = el('div', 'codex-progress');
      prog_.dataset.have = String(have);
      prog_.dataset.total = String(released.length);
      const track = el('div', 'codex-progress__track');
      const fill = el('i');
      fill.style.width = `${released.length ? (have / released.length) * 100 : 0}%`;
      track.append(fill);
      for (const m of CODEX_MILESTONES) {
        if (m > released.length) continue;
        const tick = el('span', `codex-progress__tick${have >= m ? ' is-done' : ''}`, String(m));
        tick.style.left = `${(m / released.length) * 100}%`;
        tick.dataset.milestone = String(m);
        tick.title = `收集 ${m} 位：可在「任務與成就」領取獎勵`;
        track.append(tick);
      }
      prog_.append(el('strong', 'codex-progress__label', `已解鎖 ${have}/${released.length}`), track);
      const ftabs = el('nav', 'codex-factions');
      for (const fid of ['all', ...(factions.order || [])]) {
        const inF = released.filter((h) => fid === 'all' || h.faction === fid);
        const got = inF.filter((h) => owned.has(h.id)).length;
        const b = el('button', `hd-sub codex-faction${st.faction === fid ? ' is-active' : ''}`);
        b.type = 'button';
        b.dataset.faction = fid;
        if (fid !== 'all') b.style.setProperty('--fc', assets.factionColor(fid).fill);
        b.append(el('span', null, fid === 'all' ? '全部' : factions.factions[fid]?.name || fid), el('small', null, `${got}/${inF.length}`));
        b.addEventListener('click', () => {
          st.faction = fid;
          render();
        });
        ftabs.append(b);
      }
      main.append(prog_, ftabs);
      main.append(el('p', 'hall-codex-sum', `已收集 ${have}／${released.length}${pending ? `（另有第 2 批 ${pending} 位待開放）` : ''}`));
      for (const h of all) {
        const c = owned.get(h.id);
        const t = heroTile(c || null, h, v, { dim: !c, label: h.placeholder ? '第 2 批' : c ? null : '未獲得' });
        t.addEventListener('click', () => {
          if (c) openDetail(c.uid);
          else toast(root, h.placeholder ? '第 2 批武將，尚未開放' : `${h.name}：尚未獲得，可從招募取得`);
        });
        grid.append(t);
      }
    } else if (st.tab === 'quick') {
      const ready = sortCards(v.cards).filter(({ c }) => o.starCheck(c.uid).ok);
      if (!ready.length) grid.append(el('p', 'muted', '目前沒有材料齊全、可升星的武將。'));
      for (const { c, h } of ready) {
        const chk = o.starCheck(c.uid);
        const box = el('div', 'hall-quick');
        const t = heroTile(c, h, v);
        t.addEventListener('click', () => openDetail(c.uid, 'star'));
        const go = button(`升星 ${chk.from}★→${chk.to}★`, 'btn--action btn--mini', () => {
          const r = o.onStarUp(c.uid);
          toast(root, r.ok ? `升星成功：${r.message}` : r.message);
          render();
        });
        go.dataset.act = 'quick-starup';
        box.append(t, go);
        grid.append(box);
      }
    }
    main.append(grid);
    const filters = el('nav', 'hall-filters');
    for (const r of ROLE_FILTERS) {
      const b = el('button', `hall-filter${st.role === r ? ' is-active' : ''}`);
      b.type = 'button';
      b.dataset.role = r;
      b.append(r === 'all' ? el('i', null, '全') : roleIcon(assets, r, 'hall-filter__ic'), el('span', null, roleName(r)));
      b.addEventListener('click', () => {
        st.role = r;
        render();
      });
      filters.append(b);
    }
    const body = el('div', 'hall-body');
    body.append(tabs, main);
    root.replaceChildren(header(v, '武將', o.onBack), body, filters);
  };

  // ---- 詳情 ----
  const openDetail = (uid, sub = 'hero') => {
    st.view = 'detail';
    st.uid = uid;
    st.sub = sub;
    st.flash = null;
    st.pick = null;
    render();
  };

  const renderDetail = (v) => {
    const card = v.cards.find((c) => c.uid === st.uid);
    if (!card) {
      st.view = 'overview';
      return renderOverview(v);
    }
    const hero = characters.get(card.heroId);
    const role = roles[hero.role];
    const isLeader = v.formation.leaderUid === card.uid;
    const list = filtered(v);
    const idx = list.findIndex((x) => x.c.uid === card.uid);

    // 左：立繪
    const left = el('div', 'hd-left');
    left.style.setProperty('--fc', assets.factionColor(hero.faction).fill);
    const art = el('div', 'hd-art');
    const img = el('img');
    img.alt = hero.name;
    img.src = assets.url('chars', hero.portraitKey || hero.assetKey);
    const step = (d) => {
      if (!list.length) return;
      const n = list[(Math.max(0, idx) + d + list.length) % list.length];
      openDetail(n.c.uid, st.sub);
    };
    const prev = button('‹', 'hd-arrow hd-arrow--l', () => step(-1));
    prev.setAttribute('aria-label', '上一位');
    prev.dataset.act = 'prev';
    const next = button('›', 'hd-arrow hd-arrow--r', () => step(1));
    next.setAttribute('aria-label', '下一位');
    next.dataset.act = 'next';
    art.classList.add('tc-art');
    art.style.setProperty('--fc', assets.factionColor(hero.faction).fill);
    art.append(img, prev, next, el('span', `rarity rarity--${hero.rarity} tc-rar`, hero.rarity), roleIcon(assets, hero.role, 'hd-role tc-role'));
    const name = el('div', 'hd-name');
    name.append(
      el('strong', null, hero.name),
      el('span', 'muted', `${factions.factions[hero.faction]?.name || hero.faction}・${role?.name || hero.role}`),
      starRow(card.stars, 'hd-stars', card.appearanceStage ? '　覺醒' : ''),
    );
    const power = el('div', 'hd-power');
    power.dataset.power = String(prog.powerOf(card, { isLeader }));
    power.append(el('span', null, '戰力'), el('b', null, fmtNum(prog.powerOf(card, { isLeader }))));
    const reset = button('重置', 'btn--mini', () => {
      if (!window.confirm(`把 ${hero.name} 重置為 Lv 1？會返還部分銅幣。`)) return;
      st.flash = o.onReset(card.uid);
      render();
    });
    reset.dataset.act = 'reset';
    const lock = button(card.locked ? '解除鎖定' : '鎖定', 'btn--mini', () => {
      o.onToggleLock(card.uid);
      render();
    });
    lock.dataset.act = 'lock';
    const team = el('div', 'hd-team');
    for (const uid of v.formation.uids) {
      const c = v.cards.find((x) => x.uid === uid);
      const h = c && characters.get(c.heroId);
      if (!h) continue;
      const b = el('button', `hd-team__m${uid === card.uid ? ' is-active' : ''}`);
      b.type = 'button';
      b.style.setProperty('--fc', assets.factionColor(h.faction).fill);
      const im = el('img');
      im.alt = h.name;
      im.src = assets.url('chars', h.portraitKey || h.assetKey);
      b.append(im);
      b.title = h.name;
      b.addEventListener('click', () => openDetail(uid, st.sub));
      team.append(b);
    }
    if (!v.formation.uids.length) team.append(el('span', 'muted', '尚未編隊'));
    left.append(art, name, row('hd-left__actions', power, lock, reset), el('span', 'hd-team__label', '上陣'), team);

    // 中：依子分頁
    const mid = el('div', 'hd-mid');
    if (st.sub === 'hero') {
      const s = prog.statsOf(card, { isLeader });
      const info = prog.levelInfo(card);
      const nextS = info.atCap ? null : prog.statsOf({ ...card, level: info.level + 1 }, { isLeader });
      const stat = (label, val, nv, key) => {
        const r = el('div', 'hd-stat');
        r.dataset.stat = key;
        r.append(el('span', null, label), el('b', null, fmtNum(val)));
        if (nv != null && Math.floor(nv) > Math.floor(val)) r.append(el('em', null, `+${Math.floor(nv) - Math.floor(val)}`));
        return r;
      };
      const stats = el('div', 'hd-stats');
      stats.append(stat('攻擊', s.atk, nextS?.atk, 'atk'), stat('生命', s.hp, nextS?.hp, 'hp'), stat('防禦', s.def, nextS?.def, 'def'));
      const skills = el('div', 'hd-skills');
      const slot = (kind, title, desc, open, iconKey = null) => {
        const d = el('div', `hd-skill${open ? '' : ' is-locked'}`);
        const ic = el('i', null, kind);
        const art = iconKey && artImg(assets, 'icons', iconKey);
        if (art) {
          ic.replaceChildren(art);
          ic.classList.add('has-art');
          ic.title = kind;
        }
        d.append(ic, el('strong', null, title), el('span', null, desc));
        return d;
      };
      skills.append(
        slot('招式', role?.skill?.name || '—', SKILL_DESC[role?.skill?.type] || '', true, role?.skill?.type ? `icon_skill_${role.skill.type}` : null),
        slot('覺醒', card.appearanceStage ? '覺醒・外觀已解鎖' : '覺醒', card.appearanceStage ? '5★ 覺醒，覺醒外觀圖交付後自動套用。' : '升到 5★ 解鎖。', !!card.appearanceStage),
        slot('天賦', '天賦', '即將開放。', false),
      );
      const lvRow = el('div', 'hd-level');
      lvRow.append(el('span', 'hd-level__lv', `Lv ${info.level}／${info.cap}`));
      if (info.atCap) lvRow.append(el('span', 'muted', '已達上限（升星可提高上限）'));
      else {
        lvRow.append(el('span', 'hd-level__cost', `升級需 銅幣 ${fmtNum(info.cost)}`));
        const up = button('升級', 'btn--action', () => {
          st.flash = o.onLevelUp(card.uid, 1);
          render();
        });
        up.dataset.act = 'levelup';
        up.disabled = v.copper < info.cost;
        const up5 = button('升 5 級', 'btn--action', () => {
          st.flash = o.onLevelUp(card.uid, 5);
          render();
        });
        up5.dataset.act = 'levelup5';
        up5.disabled = v.copper < info.cost;
        lvRow.append(up, up5);
      }
      mid.append(el('h3', 'hd-h', '屬性'), stats, el('h3', 'hd-h', '技能'), skills, lvRow, loreView(hero));
      if (v.resonance.active && (card.level ?? 1) < v.resonance.level) {
        const hint = el('p', 'hd-res-hint', `共鳴生效：此武將出戰時以 Lv ${v.resonance.level} 計算戰鬥屬性（存檔等級 Lv ${card.level ?? 1} 不變）`);
        hint.dataset.resonance = String(v.resonance.level);
        mid.append(hint);
      }
    } else if (st.sub === 'star') {
      mid.classList.add('hd-mid--star');
      const manual = st.pickFor === card.uid && st.pick ? [...st.pick] : null;
      const full = o.starCheck(card.uid);
      const chk = manual ? o.starCheck(card.uid, manual) : full;
      const up = button(chk.to ? `升星 ${chk.from}★→${chk.to}★` : '已滿星', 'btn--action', () => {
        st.flash = o.onStarUp(card.uid, manual || undefined);
        if (st.flash?.ok) st.pick = null;
        render();
      });
      up.dataset.act = 'starup';
      up.disabled = !chk.ok;
      const inForm = v.formation.uids.includes(card.uid);
      const top = el('div', 'star-top');
      const head = el('div', 'star-head');
      const cap0 = prog.levelInfo(card).cap;
      const cap1 = chk.to ? prog.levelInfo({ ...card, stars: chk.to }).cap : cap0;
      head.append(
        el('h3', 'hd-h', '升星'),
        el('p', 'hd-stars hd-stars--big', stars(card.stars)),
        el('span', 'star-head__to', chk.to ? `→ ${chk.to}★　等級上限 ${cap0} → ${cap1}${chk.awaken ? '　解鎖覺醒外觀' : ''}` : '已達最高星級'),
      );
      const prot = [inForm ? '上陣中（本卡不會被當材料）' : '', card.locked ? '已鎖定（本卡不會被當材料）' : ''].filter(Boolean).join('　');
      top.append(head, el('p', `starup-msg ${chk.ok ? 'is-ok' : 'is-warn'}`, chk.message));
      if (chk.to) {
        const s0 = prog.statsOf(card, { isLeader });
        const s1 = prog.statsOf({ ...card, stars: chk.to }, { isLeader });
        const gain = el('div', 'star-gain');
        gain.dataset.panel = 'star-gain';
        for (const [label, a, b2] of [['攻擊', s0.atk, s1.atk], ['生命', s0.hp, s1.hp], ['防禦', s0.def, s1.def], ['等級上限', cap0, cap1]]) {
          const g = el('div', 'star-gain__i');
          g.append(el('span', null, label), el('b', null, fmtNum(a)), el('em', null, `→ ${fmtNum(b2)}`));
          gain.append(g);
        }
        top.append(gain);
      }
      if (prot) top.append(el('p', 'star-prot', prot));
      mid.append(top, starReqTable(chk, full, card));
      // 底部固定：消耗預覽＋升星主按鈕
      const foot = el('div', 'star-foot');
      const cost = el('div', 'star-cost');
      cost.dataset.panel = 'star-cost';
      const planUids = [...(chk.plan?.same || []), ...(chk.plan?.faction || [])];
      cost.append(el('span', 'star-cost__label', `消耗預覽 ${planUids.length} 張${manual ? '（手動選材）' : '（自動選材）'}`));
      const costRow = el('div', 'star-cost__cards');
      for (const u of planUids) {
        const c = v.cards.find((x) => x.uid === u);
        if (c) costRow.append(thumb(c, 'use'));
      }
      if (!planUids.length) costRow.append(el('span', 'star-empty', chk.to ? '尚無可用材料' : '—'));
      cost.append(costRow);
      const auto = button('自動選材', 'btn--ghost', () => {
        st.pick = null;
        render();
      });
      auto.dataset.act = 'star-auto';
      auto.disabled = !manual;
      foot.append(cost, row('star-foot__btns', auto, up));
      mid.append(el('p', 'star-rule', '材料規則：鎖定或上陣中的卡一律不會被吃；同陣營材料不收同名卡。等級上限隨星數提高。'), foot);
    } else {
      const t = SUBTABS.find((x) => x.id === st.sub);
      mid.append(el('h3', 'hd-h', t.name), el('div', 'hd-soon', '即將開放'));
      const sys = o.contract?.systems?.find((x) => x.id === t.id);
      if (sys) mid.append(contractView(sys, card, v));
      else mid.append(el('p', 'muted', `已在存檔建立預留欄位 card.${t.id}，功能開放後直接接上。`));
    }
    if (st.flash) {
      const nt = el('p', `notice ${st.flash.ok ? 'is-ok' : ''}`, st.flash.ok && st.sub === 'star' ? `升星成功：${st.flash.message}` : st.flash.message);
      const tp = mid.querySelector('.star-top');
      if (tp) tp.append(nt);
      else mid.append(nt);
    }

    // 右：子分頁
    const subs = el('nav', 'hd-subs');
    for (const t of SUBTABS) {
      const b = el('button', `hd-sub${st.sub === t.id ? ' is-active' : ''}${t.live ? '' : ' is-soon'}`, t.name);
      b.type = 'button';
      b.dataset.sub = t.id;
      b.addEventListener('click', () => {
        st.sub = t.id;
        st.flash = null;
        render();
      });
      subs.append(b);
    }

    const body = el('div', 'hd-body');
    body.append(left, mid, subs);
    root.replaceChildren(
      header(v, '武將詳情', () => {
        st.view = 'overview';
        render();
      }),
      body,
    );
  };

  const render = () => {
    const v = o.getView();
    if (st.view === 'detail') renderDetail(v);
    else renderOverview(v);
  };

  render();
  screens._mount('screen--hall', root);
  screens._setKeys((e) => {
    if (e.code !== 'Escape') return;
    if (st.view === 'detail') {
      st.view = 'overview';
      render();
    } else o.onBack();
  });
  return { refresh: render };
}
