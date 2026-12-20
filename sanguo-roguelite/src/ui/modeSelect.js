// 副本／模式選單（v0.5.0）：左側垂直分頁（歷練／演武／秘境）＋右側斜切國風海報卡列。
// 卡面底圖沿用戰場底圖（manifest bg），標題、章節、難度、最佳紀錄與獎勵數字全部由前端疊加。

import { el, button, fmtNum, fmtTime, rewardChip, toast } from './dom.js';

/**
 * @param {import('./screens.js').Screens} screens
 * @param {{ modes:object, stages:Array, getView:()=>{jade:number, copper:number, records:object, selectedStageId:string|null},
 *           onPick:(stageId:string)=>void, onFormation:()=>void, onBack:()=>void, initialTab?:string }} o
 */
export function showModeSelect(screens, { modes, stages, getView, onPick, onFormation, onBack, initialTab }) {
  const assets = screens.assets;
  let tabId = initialTab || modes.tabs[0].id;
  const root = el('div', 'modes');

  const render = () => {
    const v = getView();
    const tab = modes.tabs.find((t) => t.id === tabId) || modes.tabs[0];

    const head = el('div', 'modes-head');
    head.append(
      button('返回主城', 'btn--ghost btn--mini', onBack),
      el('h2', 'section-title', '副本'),
      el('span', 'cur cur--jade', `玉璽 ${fmtNum(v.jade)}`),
      el('span', 'cur cur--copper', `銅幣 ${fmtNum(v.copper)}`),
      button('編隊', 'btn--mini', onFormation),
    );

    const tabs = el('nav', 'modes-tabs');
    for (const t of modes.tabs) {
      const b = el('button', `modes-tab${t.id === tab.id ? ' is-active' : ''}${t.status !== 'live' ? ' is-soon' : ''}`);
      b.type = 'button';
      b.dataset.tab = t.id;
      b.append(el('strong', null, t.name), el('span', null, t.sub));
      if (t.status !== 'live') b.append(el('em', null, '即將開放'));
      b.addEventListener('click', () => {
        tabId = t.id;
        render();
      });
      tabs.append(b);
    }

    const list = el('div', 'poster-row');
    tab.cards.forEach((c, i) => {
      const live = c.status !== 'coming_soon' && !!c.stageId;
      const stage = live ? stages.find((s) => s.id === c.stageId) : null;
      const card = el('button', `poster${live ? '' : ' is-soon'}${stage && v.selectedStageId === stage.id ? ' is-selected' : ''}`);
      card.type = 'button';
      card.dataset.mode = c.id;
      if (stage) card.dataset.stage = stage.id;
      card.style.setProperty('--i', String(i));
      const bg = el('span', 'poster__bg');
      const url = assets.url('bg', c.posterKey);
      if (url) bg.style.backgroundImage = `url("${url}")`;
      const top = el('span', 'poster__chapter', c.chapter || '');
      const title = el('strong', 'poster__title', c.title);
      card.append(bg, el('span', 'poster__shade'), top, title);
      if (live) {
        const rec = v.records[stage.id];
        card.append(el('span', 'poster__diff', '難度 ' + '◆'.repeat(c.difficulty || 1)));
        const recText = !rec ? '尚未挑戰' : rec.cleared ? `已通關・最佳 ${fmtTime(rec.bestTime)}` : `未通關・堅守 ${fmtTime(rec.bestTime)}`;
        card.append(el('span', `poster__rec${rec?.cleared ? ' is-clear' : ''}`, recText));
        const rw = el('span', 'poster__rewards');
        const win = c.rewards?.victory || {};
        for (const k of ['jade', 'copper', 'exp']) if (win[k]) rw.append(rewardChip(k, win[k]));
        card.append(rw);
        card.addEventListener('click', () => onPick(stage.id));
      } else {
        card.append(el('span', 'poster__soon', '即將開放'));
        card.addEventListener('click', () => toast(root, `「${c.title}」即將開放`));
      }
      list.append(card);
    });

    const body = el('div', 'modes-body');
    body.append(tabs, list);
    root.replaceChildren(head, body);
  };

  render();
  screens._mount('screen--modes', root);
  screens._setKeys((e) => {
    if (e.code === 'Escape') onBack();
  });
}
