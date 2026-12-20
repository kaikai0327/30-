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
  modal._close = close; // v0.8：Esc 關閉
  // v0.8：存檔匯出／匯入（含格式校驗與確認視窗；匯入前自動備份舊存檔）
  const saveBox = el('div', 'settings-save');
  saveBox.dataset.panel = 'save-io';
  const ioArea = el('div', 'save-io');
  const exportBtn = button('匯出存檔', 'btn--mini', () => {
    const code = o.onExport();
    const ta = el('textarea', 'save-io__text');
    ta.readOnly = true;
    ta.value = code;
    ta.rows = 3;
    ta.setAttribute('aria-label', '存檔代碼');
    const copy = button('複製', 'btn--mini btn--action', async () => {
      let ok = false;
      try {
        await navigator.clipboard.writeText(code);
        ok = true;
      } catch {
        ta.select();
        try {
          ok = document.execCommand('copy');
        } catch {
          ok = false;
        }
      }
      hint.textContent = ok ? `已複製（${code.length.toLocaleString()} 字元），請貼到安全的地方保存。` : '無法自動複製，請手動全選後複製。';
    });
    copy.dataset.act = 'save-copy';
    const hint = el('p', 'settings-hint save-io__hint', '這是 Base64 存檔代碼；換裝置或清除快取前請先複製保存。');
    ioArea.replaceChildren(ta, row('save-io__btns', copy), hint);
    ta.focus();
    ta.select();
  });
  exportBtn.dataset.act = 'save-export';
  const importBtn = button('匯入存檔', 'btn--mini', () => {
    const ta = el('textarea', 'save-io__text');
    ta.rows = 3;
    ta.placeholder = '貼上匯出代碼（SGR2: 開頭）或 JSON';
    ta.setAttribute('aria-label', '貼上存檔代碼');
    const msg = el('p', 'settings-hint save-io__hint', '匯入會覆蓋目前進度（舊存檔會自動備份一份）。');
    const check = button('檢查', 'btn--mini btn--action', () => {
      const r = o.onValidate(ta.value);
      if (!r.ok) {
        msg.textContent = `✕ ${r.error}`;
        msg.classList.add('is-error');
        return;
      }
      msg.classList.remove('is-error');
      // 確認視窗
      const cf = el('div', 'save-confirm');
      cf.dataset.panel = 'save-confirm';
      cf.setAttribute('role', 'alertdialog');
      const sm = r.summary;
      cf.append(
        el('strong', null, '確定要覆蓋目前存檔嗎？'),
        el('p', null, `匯入內容：主公 Lv ${sm.level}・武將 ${sm.cards} 張・玉璽 ${sm.jade.toLocaleString()}・銅幣 ${sm.copper.toLocaleString()}${sm.updatedAt ? `・${new Date(sm.updatedAt).toLocaleString()}` : ''}`),
      );
      const yes = button('確認匯入', 'btn--mini btn--primary', () => {
        const res = o.onImport(r.data);
        if (!res.ok) {
          msg.textContent = `✕ 匯入失敗：${res.error || '寫入錯誤'}`;
          cf.remove();
        }
      });
      yes.dataset.act = 'save-import-confirm';
      const no = button('取消', 'btn--mini btn--ghost', () => cf.remove());
      no.dataset.act = 'save-import-cancel';
      cf.append(row('save-io__btns', no, yes));
      ioArea.querySelector('.save-confirm')?.remove();
      ioArea.append(cf);
      yes.focus();
    });
    check.dataset.act = 'save-validate';
    ioArea.replaceChildren(ta, row('save-io__btns', check), msg);
    ta.focus();
  });
  importBtn.dataset.act = 'save-import';
  const saveLine = el('div', 'settings-line');
  saveLine.append(el('span', 'settings-label', '存檔備份'), row('save-io__btns', exportBtn, importBtn));
  saveBox.append(saveLine, ioArea);

  box.append(
    el('h2', 'section-title', '設定'),
    volLine,
    toggle('muted', '靜音', o.sfxAvailable ? '' : '此瀏覽器不支援 Web Audio，音效自動停用'),
    toggle('sideHud', '桌機左側直排武將列', '寬螢幕戰鬥時武將列改到左側（手機橫放一律左側）'),
    toggle('devBadge', '素材檢查徽章', o.assetInfo ? `開發者用：在角落顯示「${o.assetInfo()}」（預設隱藏）` : '開發者用：在角落顯示素材檢查徽章（預設隱藏）'),
    ...(o.onExport ? [saveBox] : []),
    el('p', 'muted settings-meta', `幻想三國：獸靈錄・版本 v${o.version}・${o.offline()}${o.assetInfo ? `・${o.assetInfo()}` : ''}`),
    row('actions', button('關閉', 'btn--ghost', close)),
  );
  modal.append(box);
  modal.addEventListener('click', (e) => e.target === modal && close());
  host.append(modal);
  return modal;
}
