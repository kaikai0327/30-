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
