// 主城大廳（v0.5.0，取代原本的標題頁）。
// 版面（橫向）：左上玩家資訊｜右上貨幣｜左側直排導覽｜中央 5 將同框｜右側「開始挑戰」主卡＋快捷卡｜底部導覽列。
// 直式手機：由上到下堆疊，導覽列改為可橫向捲動。

import { el, row, button, fmtNum, fmtTime, toast } from './dom.js';

/**
 * @param {import('./screens.js').Screens} screens
 * @param {{
 *   nav: { side: Array, bottom: Array },
 *   getView: () => {
 *     player:{name:string, level:number, exp:number, expNext:number, title:string|null},
 *     avatar: object|null, power:number, jade:number, copper:number,
 *     team: Array<{hero:object, card:object, isLeader:boolean}>,
 *     stage: {name:string, chapter?:string}, record: object|null,
 *     idle: {minutes:number, capped:boolean, copper:number, jade:number}
 *   },
 *   onAction: (action:string) => void,
 *   onStart: () => void,
 *   onCollectIdle: () => {copper:number, jade:number, minutes:number}
 * }} o
 */
export function showLobby(screens, { nav, getView, onAction, onStart, onCollectIdle }) {
  const assets = screens.assets;
  const root = el('div', 'lobby');
  let modal = null;

  const navButton = (item, cls) => {
    const b = el('button', `lobby-nav ${cls}${item.status !== 'live' ? ' is-soon' : ''}`);
    b.type = 'button';
    b.dataset.nav = item.id;
    b.append(el('span', 'lobby-nav__glyph', item.name.slice(0, 1)), el('span', 'lobby-nav__name', item.name));
    if (item.status !== 'live') b.append(el('span', 'lobby-nav__soon', '即將開放'));
    b.addEventListener('click', () => {
      if (item.status !== 'live') toast(root, `「${item.name}」即將開放`);
      else if (item.action === 'idle') openIdle();
      else onAction(item.action);
    });
    return b;
  };

  const openIdle = () => {
    const v = getView();
    modal?.remove();
    modal = el('div', 'lobby-modal');
    const box = el('div', 'panel lobby-modal__box');
    const collect = button('收取', 'btn--action', () => {
      const got = onCollectIdle();
      modal.remove();
      modal = null;
      toast(root, got.copper || got.jade ? `收取 銅幣 +${fmtNum(got.copper)}、玉璽 +${fmtNum(got.jade)}` : '目前沒有可收取的收益');
      render();
    });
    collect.dataset.act = 'collect-idle';
    box.append(
      el('h2', 'section-title', '掛機收益'),
      el('p', null, `已累積 ${fmtTime(v.idle.minutes * 60)}${v.idle.capped ? '（已達上限 12 小時）' : ''}`),
      el('p', 'lobby-modal__gain', `銅幣 +${fmtNum(v.idle.copper)}　玉璽 +${fmtNum(v.idle.jade)}`),
      el('p', 'muted', '離線也會累積，上限 12 小時。'),
      row('actions', button('關閉', 'btn--ghost', () => (modal.remove(), (modal = null))), collect),
    );
    modal.append(box);
    root.append(modal);
  };

  const render = () => {
    const v = getView();
    // 左上：玩家
    const head = el('div', 'lobby-head');
    const av = el('div', 'lobby-avatar');
    if (v.avatar) {
      const img = el('img');
      img.alt = v.avatar.name;
      img.src = assets.url('chars', v.avatar.portraitKey || v.avatar.assetKey);
      av.append(img);
      av.style.setProperty('--fc', assets.factionColor(v.avatar.faction).fill);
    }
    const info = el('div', 'lobby-head__info');
    const lv = el('div', 'lobby-head__name');
    lv.append(el('strong', null, v.player.name), el('span', 'lobby-lv', `Lv ${v.player.level}`));
    const expBar = el('div', 'lobby-exp');
    const fill = el('i');
    fill.style.width = `${Math.min(100, (v.player.exp / v.player.expNext) * 100).toFixed(1)}%`;
    expBar.append(fill);
    const power = el('div', 'lobby-power');
    power.dataset.power = String(v.power);
    power.append(el('span', null, '戰力'), el('b', null, fmtNum(v.power)));
    info.append(lv, expBar, power, el('div', 'lobby-title-slot', v.player.title || '稱號（預留）'));
    head.append(av, info);

    // 右上：貨幣
    const cur = el('div', 'lobby-cur');
    cur.append(el('span', 'cur cur--jade', `玉璽 ${fmtNum(v.jade)}`), el('span', 'cur cur--copper', `銅幣 ${fmtNum(v.copper)}`));
    // v0.7：設定（音量／靜音／桌機左側直排）
    const gear = el('button', 'lobby-gear', '設');
    gear.type = 'button';
    gear.dataset.act = 'settings';
    gear.title = '設定';
    gear.setAttribute('aria-label', '設定');
    gear.addEventListener('click', () => onAction('settings'));
    cur.append(gear);

    // 左側導覽
    const side = el('nav', 'lobby-side');
    side.setAttribute('aria-label', '主城功能');
    for (const item of nav.side) {
      const b = navButton(item, 'lobby-nav--side');
      if (item.id === 'idle' && (v.idle.copper > 0 || v.idle.jade > 0)) b.append(el('span', 'lobby-nav__dot', ''));
      side.append(b);
    }

    // 中央舞台：5 將同框
    const stage = el('div', 'lobby-stage');
    if (!v.team.length) {
      const auto = button('一鍵推薦編隊', 'btn--primary', () => {
        onAction('autoform');
        render();
      });
      auto.dataset.act = 'autoform';
      const box = el('div', 'lobby-empty');
      box.append(el('p', null, '尚未編隊'), auto, button('手動編隊', 'btn--ghost', () => onAction('formation')));
      stage.append(box);
    } else {
      const line = el('div', 'lobby-stage__line');
      v.team.forEach((m, i) => {
        const slot = el('div', `lobby-hero${m.isLeader ? ' is-leader' : ''}`);
        slot.style.setProperty('--fc', assets.factionColor(m.hero.faction).fill);
        slot.style.setProperty('--i', String(i));
        const img = el('img');
        img.alt = m.hero.name;
        img.src = assets.url('chars', m.hero.assetKey);
        const tag = el('span', 'lobby-hero__tag', `${m.isLeader ? '帥・' : ''}${m.hero.name}`);
        slot.append(el('span', 'lobby-hero__ring'), img, tag);
        line.append(slot);
      });
      stage.append(line);
    }

    // 右側：開始挑戰＋快捷卡
    const right = el('div', 'lobby-right');
    const start = el('button', 'lobby-start');
    start.type = 'button';
    start.dataset.act = 'start';
    const rec = v.record;
    const recText = !rec ? '尚未挑戰' : rec.cleared ? `最佳：通關 ${fmtTime(rec.bestTime)}・擊破 ${fmtNum(rec.bestKills)}` : `最佳：堅守 ${fmtTime(rec.bestTime)}・擊破 ${fmtNum(rec.bestKills)}`;
    start.append(
      el('span', 'lobby-start__eyebrow', v.stage.chapter || '歷練'),
      el('strong', 'lobby-start__title', '開始挑戰'),
      el('span', 'lobby-start__stage', v.stage.name),
      el('span', 'lobby-start__rec', recText),
    );
    start.addEventListener('click', onStart);
    const quick = el('div', 'lobby-quick');
    const q1 = el('button', 'lobby-qcard');
    q1.type = 'button';
    q1.dataset.nav = 'gacha-card';
    q1.append(el('strong', null, '招募'), el('span', null, '常駐／限時'));
    q1.addEventListener('click', () => onAction('gacha'));
    const q2 = el('button', 'lobby-qcard');
    q2.type = 'button';
    q2.dataset.nav = 'modes-card';
    q2.append(el('strong', null, '歷練・遊歷'), el('span', null, '副本選單'));
    q2.addEventListener('click', () => onAction('modes'));
    quick.append(q1, q2);
    right.append(start, quick);

    // 底部導覽
    const bottom = el('nav', 'lobby-bottom');
    bottom.setAttribute('aria-label', '常駐導覽');
    for (const item of nav.bottom) bottom.append(navButton(item, 'lobby-nav--bottom'));

    root.replaceChildren(head, cur, side, stage, right, bottom);
    if (modal) root.append(modal);
  };

  render();
  screens._mount('screen--lobby', root);
  screens._setKeys((e) => {
    if (e.code === 'Enter') onStart();
  });
  return { refresh: render };
}
