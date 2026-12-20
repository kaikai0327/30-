// v0.8：局內 Build 檢視與傷害報告（暫停面板、結算面板共用）。純 DOM／CSS 長條圖，不需外部套件。

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const fmt = (n) => Math.round(n).toLocaleString();

const METRICS = [
  ['damage', '傷害占比'],
  ['heal', '治療占比'],
  ['taken', '承傷占比'],
];

/**
 * @param {{ summary: object, build: Array<{card:{name:string,type:string}, stack:number}>, factionColor?: (f:string)=>string, compact?: boolean }} o
 * @returns {HTMLElement} .run-report
 */
export function runReport({ summary, build = [], factionColor = () => '#888', compact = false }) {
  const root = el('div', `run-report${compact ? ' run-report--compact' : ''}`);
  root.dataset.panel = 'run-report';
  const team = summary?.team || [];
  const charts = el('div', 'rr-charts');
  for (const [key, title] of METRICS) {
    const total = team.reduce((a, t) => a + (t[key] || 0), 0);
    const box = el('section', 'rr-chart');
    box.dataset.metric = key;
    box.append(el('h4', 'rr-chart__h', `${title}${total ? `・共 ${fmt(total)}` : ''}`));
    const rows = [...team].sort((a, b) => (b[key] || 0) - (a[key] || 0));
    for (const t of rows) {
      const v = t[key] || 0;
      const pct = total ? (v / total) * 100 : 0;
      const r = el('div', 'rr-row');
      r.dataset.hero = t.heroId || t.name;
      r.dataset.pct = pct.toFixed(1);
      const bar = el('span', 'rr-bar');
      const fill = el('i');
      fill.style.width = `${pct.toFixed(1)}%`;
      fill.style.setProperty('--fc', factionColor(t.faction));
      bar.append(fill);
      r.append(el('span', 'rr-name', `${t.isLeader ? '帥・' : ''}${t.name}`), bar, el('span', 'rr-val', `${fmt(v)}・${pct.toFixed(0)}%`));
      box.append(r);
    }
    if (!total) box.append(el('p', 'rr-none', key === 'heal' ? '本局沒有治療' : key === 'taken' ? '武將尚未承傷' : '尚未造成傷害'));
    charts.append(box);
  }
  root.append(charts);
  if (summary?.wallTaken != null) root.append(el('p', 'rr-wall', `防線承傷 ${fmt(summary.wallTaken)}`));

  // 本局兵法／錦囊組合
  const bf = build.filter((b) => b.card?.type === 'bingfa');
  const jn = build.filter((b) => b.card?.type === 'jinnang');
  const combo = el('div', 'rr-build');
  combo.dataset.panel = 'run-build';
  const group = (name, list, cls) => {
    const g = el('div', `rr-build__g rr-build__g--${cls}`);
    g.append(el('span', 'rr-build__label', `${name} ${list.reduce((a, b) => a + b.stack, 0)}`));
    if (!list.length) g.append(el('span', 'rr-none', '—'));
    for (const b of list) g.append(el('span', `chip chip--${b.card.type}`, `${b.card.name} ×${b.stack}`));
    return g;
  };
  combo.append(group('兵法', bf, 'bingfa'), group('錦囊', jn, 'jinnang'));
  root.append(combo);
  return root;
}
