// 共用 DOM 小工具（v0.5.0 起各畫面模組共用）。

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export function row(cls, ...children) {
  const n = el('div', cls);
  n.append(...children);
  return n;
}

export function button(label, cls, onClick) {
  const b = el('button', `btn ${cls || ''}`.trim(), label);
  b.type = 'button';
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

export const stars = (n) => '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n));

/** v0.6.1 卡牌元件：星數列（文字內容與 stars() 相同，已得星亮金、未得星淡化）。 */
export function starRow(n, cls = '', suffix = '') {
  const s = el('span', `tc-stars ${cls}`.trim());
  for (let i = 0; i < 5; i++) s.append(el('i', i < n ? 'on' : null, i < n ? '★' : '☆'));
  if (suffix) s.append(el('b', null, suffix));
  return s;
}

export const fmtNum = (n) => Math.floor(n).toLocaleString();

export function fmtTime(sec) {
  const s = Math.floor(sec);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const ROLE_ICON = { vanguard: '猛', strategist: '謀', guard: '衛', tactician: '奇', medic: '醫' };

/** 畫面內短暫提示（例如「即將開放」）。 */
export function toast(root, text, ms = 1600) {
  let t = root.querySelector('.toast');
  if (!t) {
    t = el('div', 'toast');
    t.setAttribute('role', 'status');
    root.append(t);
  }
  t.textContent = text;
  t.classList.add('is-show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('is-show'), ms);
  return t;
}

/** 獎勵圖示（前端疊字，不寫死在底圖上）。kind: jade | copper | exp */
export function rewardChip(kind, amount) {
  const names = { jade: '玉', copper: '銅', exp: '經' };
  const c = el('span', `rw rw--${kind}`);
  c.append(el('i', null, names[kind] || '?'), el('b', null, `×${fmtNum(amount)}`));
  return c;
}

/** 選配美術：有真圖才回傳 <img>，缺圖回傳 null（呼叫端保留文字版）。 */
export function artImg(assets, cat, key, cls = null) {
  const r = assets?.get(cat, key);
  if (!r || !r.ok) return null;
  const img = el('img', cls);
  img.src = r.url;
  img.alt = '';
  img.draggable = false;
  return img;
}

/** 招募池 → 卡背 key（v0.5.2 暫定：常駐＝點將台、限時＝秘籍閣）。 */
export const POOL_CARDBACK = { standard: 'cardback_dianjiang', event: 'cardback_mijige' };

/**
 * v0.6.0：把 manifest 的 ui 類素材變成 CSS 變數與 <html> class，按鈕樣式據此切換。
 * 有圖 → --ui-<key>: url(...) ＋ class ui-<key>；缺圖 → 不加，CSS 走國風漸層 fallback。
 */
export function applyUiArt(assets, root = document.documentElement) {
  const keys = Object.keys(assets.manifest?.ui || {}).filter((k) => !k.startsWith('_'));
  const on = [];
  for (const key of keys) {
    const r = assets.get('ui', key);
    root.classList.toggle(`ui-${key}`, !!r.ok);
    if (r.ok) {
      // 必須用絕對網址：CSS 變數裡的相對 url() 會以「使用它的樣式表」為基準解析（styles/ 底下），導致 404
      root.style.setProperty(`--ui-${key}`, `url("${new URL(r.url, document.baseURI).href}")`);
      on.push(key);
    } else root.style.removeProperty(`--ui-${key}`);
  }
  return on;
}

/** 職能小圖示（有圖用圖，缺圖用單字）。 */
export function roleIcon(assets, role, cls = 'role-ic') {
  const span = el('span', cls);
  span.dataset.role = role;
  const img = artImg(assets, 'ui', `icon_role_${role}`);
  if (img) {
    span.classList.add('has-art');
    span.append(img);
    span.title = ROLE_NAMES[role] || role;
  } else span.textContent = ROLE_ICON[role] || '?';
  return span;
}

export const ROLE_NAMES = { vanguard: '猛將', strategist: '謀士', guard: '虎衛', tactician: '奇佐', medic: '醫官' };

/**
 * v0.8：彈窗共用鍵盤處理（捕獲階段）。有開啟中的彈窗（[data-modal]）時：
 * Esc 關閉最上層彈窗（優先呼叫其 _close）；Enter／數字鍵等不再傳給底下的畫面，避免誤觸開戰。
 */
export function installModalKeys() {
  if (window.__modalKeys) return;
  window.__modalKeys = true;
  window.addEventListener(
    'keydown',
    (e) => {
      const list = [...document.querySelectorAll('[data-modal]')].filter((m) => m.isConnected && m.getClientRects().length > 0);
      const top = list[list.length - 1];
      if (!top) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (typeof top._close === 'function') top._close();
        else top.remove();
        return;
      }
      const tag = e.target?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT') return;
      if (e.key !== 'Tab' && !(e.key === 'Enter' && top.contains(e.target))) e.stopImmediatePropagation();
    },
    true,
  );
}
