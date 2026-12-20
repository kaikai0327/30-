// 左上角缺圖提示：顯示「缺圖 N/總數」，點開列出每一張尚未放入的 GPT 圖（分類、key、應放路徑）。

const CATEGORY_NAMES = { chars: '角色', bg: '底圖', vfx: '特效', cards: '卡面' };

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export class AssetBadge {
  constructor(root) {
    this.root = root;
    this.open = false;
    this.report = null;
  }

  render(report) {
    this.report = report;
    const missing = report.missing.length;
    const root = this.root;
    root.hidden = false;
    root.replaceChildren();
    root.className = `asset-badge ${missing ? 'is-missing' : 'is-ok'}${this.open ? ' is-open' : ''}`;

    const head = el('button', 'asset-badge__head', missing ? `缺圖 ${missing}/${report.total}` : `素材齊全 ${report.total}/${report.total}`);
    head.type = 'button';
    head.title = '點擊展開缺圖清單';
    head.addEventListener('click', () => {
      this.open = !this.open;
      this.render(this.report);
    });
    root.append(head);
    if (!this.open) return;

    const body = el('div', 'asset-badge__body');
    if (report.manifestError) body.append(el('p', 'asset-badge__warn', `manifest 讀取失敗：${report.manifestError}（全部使用佔位圖）`));
    for (const [cat, info] of Object.entries(report.byCategory)) {
      const items = report.missing.filter((m) => m.category === cat);
      const sec = el('section', 'asset-badge__sec');
      sec.append(el('h4', null, `${CATEGORY_NAMES[cat] || cat}　${info.loaded}/${info.total}`));
      if (items.length) {
        const ul = el('ul');
        for (const m of items) {
          const li = el('li');
          li.append(el('code', null, m.key), document.createTextNode(` → ${m.path ? `assets/${m.path}` : '（未設定路徑）'}`));
          li.title = m.reason;
          ul.append(li);
        }
        sec.append(ul);
      }
      body.append(sec);
    }
    body.append(el('p', 'asset-badge__hint', '依路徑放入 .webp 或 .png 後重新整理即可替換，不需改程式。'));
    root.append(body);
  }
}
