// 設定面板（v0.7.0）：音量、靜音、桌機左側直排武將列、版本與離線快取狀態。
// 只負責畫面；數值由 onChange(key, value) 交給 main.js 寫入存檔並套用。

import { el, row, button } from './dom.js';

/**
 * @param {HTMLElement} host
 * @param {{ settings:{volume:number, muted:boolean, sideHud:boolean}, version:string,
 *           offline: () => string, sfxAvailable:boolean,
 *           onChange:(key:string, value:any)=>void, onTest:()=>void, onClose?:()=>void }} o
 */
export function openSettings(host, o) {
  host.querySelector('.settings-modal')?.remove();
  const modal = el('div', 'settings-modal lobby-modal');
  modal.dataset.modal = 'settings';
  const box = el('div', 'panel lobby-modal__box settings-box');
  const s = o.settings;

  const vol = el('input', 'settings-range');
  vol.type = 'range';
  vol.min = '0';
  vol.max = '100';
  vol.step = '5';
  vol.value = String(Math.round((s.volume ?? 0.7) * 100));
  vol.dataset.set = 'volume';
  const volVal = el('b', 'settings-val', `${vol.value}%`);
  vol.addEventListener('input', () => {
    volVal.textContent = `${vol.value}%`;
    o.onChange('volume', Number(vol.value) / 100);
  });

  const toggle = (key, label, hint) => {
    const b = el('button', `settings-toggle${s[key] ? ' is-on' : ''}`);
    b.type = 'button';
    b.dataset.set = key;
    b.setAttribute('aria-pressed', String(!!s[key]));
    const knob = el('span', 'settings-toggle__knob');
    b.append(knob, el('span', 'settings-toggle__txt', s[key] ? '開' : '關'));
    b.addEventListener('click', () => {
      const on = !b.classList.contains('is-on');
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
      b.lastChild.textContent = on ? '開' : '關';
      o.onChange(key, on);
    });
    const line = el('div', 'settings-line');
    line.append(el('span', 'settings-label', label), b);
    if (hint) line.append(el('span', 'settings-hint', hint));
    return line;
  };

  const volLine = el('div', 'settings-line');
  volLine.append(el('span', 'settings-label', '音效音量'), vol, volVal);
  const test = button('試聽', 'btn--mini', () => o.onTest());
  test.dataset.act = 'sfx-test';
  volLine.append(test);

  const close = () => {
    modal.remove();
    o.onClose?.();
  };
  box.append(
    el('h2', 'section-title', '設定'),
    volLine,
    toggle('muted', '靜音', o.sfxAvailable ? '' : '此瀏覽器不支援 Web Audio，音效自動停用'),
    toggle('sideHud', '桌機左側直排武將列', '寬螢幕戰鬥時武將列改到左側（手機橫放一律左側）'),
    toggle('devBadge', '素材檢查徽章', o.assetInfo ? `開發者用：在角落顯示「${o.assetInfo()}」（預設隱藏）` : '開發者用：在角落顯示素材檢查徽章（預設隱藏）'),
    el('p', 'muted settings-meta', `版本 v${o.version}・${o.offline()}${o.assetInfo ? `・${o.assetInfo()}` : ''}`),
    row('actions', button('關閉', 'btn--ghost', close)),
  );
  modal.append(box);
  modal.addEventListener('click', (e) => e.target === modal && close());
  host.append(modal);
  return modal;
}
