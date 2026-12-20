// v0.8.0 任務與成就面板（每日／成就分頁、進度條、單項與一鍵領取）。資料與發獎由 main.js 透過 questSystem 處理。

import { el, row, button, fmtNum, rewardChip } from './dom.js';

const hms = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');
};

/**
 * @param {HTMLElement} host
 * @param {{ getRows:()=>Array<object>, msToReset:()=>number, onClaim:(id:string)=>object, onClaimAll:()=>object, onClose?:()=>void, tab?:string }} o
 */
export function openQuests(host, o) {
  host.querySelector('.quest-modal')?.remove();
  const modal = el('div', 'quest-modal lobby-modal');
  modal.dataset.modal = 'quests';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', '任務與成就');
  const box = el('div', 'panel lobby-modal__box quest-box');
  let tab = o.tab || 'daily';
  let note = '';
  const reset = el('span', 'quest-reset');
  const timer = setInterval(() => {
    if (!modal.isConnected) return clearInterval(timer);
    reset.textContent = `每日重置 ${hms(o.msToReset())}`;
  }, 1000);
  const close = () => {
    clearInterval(timer);
    modal.remove();
    o.onClose?.();
  };
  modal._close = close;

  const render = () => {
    const rows = o.getRows();
    const count = (k) => rows.filter((r) => r.kind === k && r.claimable).length;
    const tabs = el('nav', 'quest-tabs');
    for (const [id, name] of [['daily', '每日任務'], ['achievement', '成就']]) {
      const b = button('', `hd-sub${tab === id ? ' is-active' : ''}`, () => {
        tab = id;
        note = '';
        render();
      });
      b.dataset.qtab = id;
      b.append(el('span', null, name));
      if (count(id)) b.append(el('span', 'reddot', String(count(id))));
      tabs.append(b);
    }
    reset.textContent = `每日重置 ${hms(o.msToReset())}`;
    const list = el('div', 'quest-list');
    for (const r of rows.filter((x) => x.kind === tab)) {
      const state = r.claimed ? 'claimed' : r.claimable ? 'claimable' : 'todo';
      const it = el('div', `quest-row is-${state}`);
      it.dataset.quest = r.id;
      it.dataset.state = state;
      const info = el('div', 'quest-row__info');
      const bar = el('div', 'quest-row__bar');
      const fill = el('i');
      fill.style.width = `${Math.min(100, (r.progress / r.target) * 100).toFixed(1)}%`;
      bar.append(fill);
      info.append(el('strong', null, r.name), el('span', 'quest-row__desc', r.desc), bar, el('span', 'quest-row__num', `${fmtNum(r.progress)}／${fmtNum(r.target)}`));
      const rw = el('div', 'quest-row__rw');
      for (const k of ['jade', 'copper', 'exp']) if (r.reward?.[k]) rw.append(rewardChip(k, r.reward[k]));
      const act = button(r.claimed ? '已領取' : r.claimable ? '領取' : '未完成', r.claimable ? 'btn--action btn--mini' : 'btn--mini', () => {
        const res = o.onClaim(r.id);
        note = res.ok ? `已領取「${r.name}」` : '尚未完成';
        render();
      });
      act.dataset.act = 'quest-claim';
      act.disabled = !r.claimable;
      it.append(info, rw, act);
      list.append(it);
    }
    const all = button(`一鍵領取（${rows.filter((r) => r.claimable).length}）`, 'btn--action', () => {
      const got = o.onClaimAll();
      note = got.n ? `領取 ${got.n} 項：玉璽 +${fmtNum(got.jade)}、銅幣 +${fmtNum(got.copper)}${got.exp ? `、經驗 +${fmtNum(got.exp)}` : ''}` : '沒有可領取的獎勵';
      render();
    });
    all.dataset.act = 'quest-claim-all';
    all.disabled = !rows.some((r) => r.claimable);
    const head = el('div', 'quest-head');
    head.append(el('h2', 'section-title', '任務與成就'), reset);
    const closeBtn = button('關閉', 'btn--ghost', close);
    closeBtn.dataset.act = 'close';
    box.replaceChildren(head, tabs, list, el('p', 'quest-note muted', note), row('actions', closeBtn, all));
  };
  render();
  modal.append(box);
  modal.addEventListener('click', (e) => e.target === modal && close());
  host.append(modal);
  return { modal, refresh: render };
}
