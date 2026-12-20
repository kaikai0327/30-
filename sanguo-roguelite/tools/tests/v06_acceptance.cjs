// v0.6.0 自動化驗證：國風按鈕元件（美術＋缺圖回退）、職能圖示、戰鬥徽章（倍速／自動／暫停／靜音）、
// 受擊閃爍與治療綠字、手機橫放左側直排武將列、三選一已選槽位列。
// 用法：先在 sanguo-roguelite/ 跑 `python3 -m http.server 8765`，再 `node tools/tests/v06_acceptance.cjs [截圖資料夾]`
const { chromium } = require('playwright');
const fs = require('fs');

const URL = 'http://localhost:8765/';
const S = process.argv[2] || 'v06-shots';
fs.mkdirSync(S, { recursive: true });

let pass = 0, fail = 0;
const ok = (cond, name, info = '') => { cond ? pass++ : fail++; console.log(`  ${cond ? 'PASS' : 'FAIL'} ${name} ${info}`); };

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const watch = (p, tag) => {
    p.on('pageerror', e => errors.push(`${tag} pageerror: ` + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${tag} console: ` + m.text()); });
  };
  const page = await b.newPage({ viewport: { width: 1280, height: 760 } });
  watch(page, 'desk');
  const g = (fn, arg) => page.evaluate(fn, arg);
  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__game);

  console.log('== 按鈕美術載入 ==');
  const ui = await g(() => {
    const m = window.__game.assets.manifest.ui || {};
    const keys = Object.keys(m).filter(k => !k.startsWith('_'));
    const root = document.documentElement;
    return { n: keys.length, cls: keys.filter(k => root.classList.contains(`ui-${k}`)).length, v: getComputedStyle(root).getPropertyValue('--ui-btn_primary_jade').trim() };
  });
  ok(ui.n === 12 && ui.cls === 12, 'manifest ui 類別 12 項全部載入並掛上 ui-* 開關', JSON.stringify({ n: ui.n, cls: ui.cls }));
  ok(/^url\("https?:\/\/[^"]+\/assets\/ui\/btn_primary_jade\.webp"\)$/.test(ui.v), 'CSS 變數為絕對網址（避免以 styles/ 為基準解析）', ui.v);

  await page.click('[data-act="autoform"]');
  await page.waitForTimeout(400);
  await page.click('[data-nav="formation"]');
  await page.waitForTimeout(300);
  const fm = await g(() => {
    const bi = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).borderImageSource : null; };
    return {
      primary: bi('.panel--formation .actions .btn--primary'),
      action: bi('.panel--formation .actions .btn--action'),
      secondary: bi('.panel--formation .actions .btn--ghost'),
      tab: bi('.panel--formation .btn.tab'),
      stage: bi('.panel--formation .btn.stage-card'),
      roleImgs: document.querySelectorAll('.panel--formation .hero-grid .hero-card .hero-card__role img').length,
      cards: document.querySelectorAll('.panel--formation .hero-grid .hero-card').length,
    };
  });
  ok(/btn_primary_jade/.test(fm.primary), '主要按鈕（出征）＝翠玉底板', fm.primary);
  ok(/btn_action_gold/.test(fm.action), '重要按鈕（招募）＝琥珀金底板', fm.action);
  ok(/btn_secondary_paper/.test(fm.secondary), '次要按鈕（返回）＝宣紙底板', fm.secondary);
  ok(fm.tab === 'none' && fm.stage === 'none', '分頁與關卡卡片不套按鈕底板（切角宣紙樣式）', JSON.stringify({ tab: fm.tab, stage: fm.stage }));
  ok(fm.cards > 0 && fm.roleImgs === fm.cards, '編隊武將卡皆有職能圖示角標', `${fm.roleImgs}/${fm.cards}`);
  await page.screenshot({ path: `${S}/v06-01-formation.png` });

  console.log('== 互動狀態 ==');
  const states = await g(async () => {
    const btn = document.querySelector('.panel--formation .actions .btn--ghost');
    btn.disabled = true;
    await new Promise(r => setTimeout(r, 300)); // 等 filter 過場結束
    const d = getComputedStyle(btn).filter;
    btn.disabled = false;
    return { disabled: d };
  });
  ok(/grayscale/.test(states.disabled), '停用按鈕去飽和變灰', states.disabled);
  const css = await g(() => [...document.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch { return []; } })
    .flatMap(r => (r instanceof CSSMediaRule ? [...r.cssRules] : [r])).filter(r => r.selectorText && /\.btn:active/.test(r.selectorText) && !(r.parentRule instanceof CSSMediaRule)).map(r => r.style.transform).join('|'));
  ok(/scale\(0\.94\)/.test(css), '按下回饋 scale(0.94)', css);

  console.log('== 缺圖回退（國風漸層，不出現白底方框）==');
  const fb = await g(() => {
    const root = document.documentElement;
    const saved = [...root.classList].filter(c => c.startsWith('ui-'));
    saved.forEach(c => root.classList.remove(c));
    const cs = (sel) => { const e = document.querySelector(sel); const s = getComputedStyle(e); return { bi: s.borderImageSource, bg: s.backgroundImage, cp: s.clipPath }; };
    const r = { p: cs('.panel--formation .actions .btn--primary'), a: cs('.panel--formation .actions .btn--action'), s: cs('.panel--formation .actions .btn--ghost') };
    saved.forEach(c => root.classList.add(c));
    return r;
  });
  const good = (x) => x.bi === 'none' && /gradient/.test(x.bg) && /polygon/.test(x.cp);
  ok(good(fb.p) && good(fb.a) && good(fb.s), '三種按鈕在缺圖時皆為漸層＋切角', JSON.stringify(fb).slice(0, 160));

  console.log('== 招募與武將總覽 ==');
  await g(() => window.__game.sm.change('title'));
  await g(() => window.__game.sm.change('gacha'));
  await page.waitForTimeout(300);
  const gc = await page.locator('.btn--action', { hasText: /單抽|十連/ }).count();
  ok(gc === 2, '單抽／十連為重要按鈕（琥珀金）', String(gc));
  await g(() => window.__game.sm.change('title'));
  await g(() => window.__game.sm.change('roster'));
  await page.waitForTimeout(300);
  const hf = await g(() => ({ n: document.querySelectorAll('.hall-filter').length, img: document.querySelectorAll('.hall-filter img.hall-filter__ic, .hall-filter .hall-filter__ic img').length }));
  ok(hf.n === 6 && hf.img === 5, '武將篩選列 5 職能使用圖示', JSON.stringify(hf));
  await g(() => window.__game.sm.change('title'));

  console.log('== 戰鬥 HUD 徽章 ==');
  await page.waitForTimeout(200);
  await page.click('[data-nav="formation"]');
  await page.click('.panel--formation .actions .btn--primary');
  await page.waitForTimeout(600);
  const pickDraft = async () => { if (await g(() => window.__game.sm.currentName) === 'levelup_draft') { await page.click('.draft-card >> nth=0'); await page.waitForTimeout(100); } };
  await pickDraft();
  const badges = await g(() => [...document.querySelectorAll('.bhud-badge')].map(e => ({ act: e.dataset.act, img: !!e.querySelector('img'), on: e.classList.contains('is-on') })));
  ok(badges.map(x => x.act).join() === 'speed,auto,pause,mute' && badges.every(x => x.img), '四顆圖示徽章（倍速／自動／暫停／靜音）皆用 GPT 圖示', JSON.stringify(badges));
  await page.click('.bhud-badge[data-act="speed"]');
  await page.mouse.move(640, 300);
  await page.waitForTimeout(250);
  const sp = await g(() => ({ on: document.querySelector('.bhud-badge[data-act="speed"]').classList.contains('is-on'), label: document.querySelector('.bhud-badge[data-act="speed"] .bhud-badge__label').textContent, f: getComputedStyle(document.querySelector('.bhud-badge[data-act="speed"]')).boxShadow }));
  ok(sp.on && sp.label === 'x2' && /rgba\(255, 214, 120/.test(sp.f), '倍速開啟：發光＋x2 標示', JSON.stringify(sp).slice(0, 120));
  await page.click('.bhud-badge[data-act="speed"]');
  await page.mouse.move(640, 300);
  await page.waitForTimeout(250);
  const off = await g(() => getComputedStyle(document.querySelector('.bhud-badge[data-act="speed"]')).filter);
  ok(/grayscale/.test(off), '倍速關閉：暗灰', off);

  await pickDraft();
  await page.click('.bhud-badge[data-act="pause"]');
  const t0 = await g(() => window.__game.combat.time);
  await page.waitForTimeout(600);
  const ps = await g(() => ({ t: window.__game.combat.time, paused: window.__game.combat.paused, veil: !document.querySelector('.bhud-pause').hidden }));
  ok(ps.paused && ps.t === t0 && ps.veil, '暫停：戰鬥時間停止並顯示「暫停中」', JSON.stringify({ t0, ...ps }));
  const castBefore = await g(() => { const h = window.__game.combat.heroes[0]; h.skillT = 0; h.rest = 0; return h.casts; });
  await page.click('.hero-slot[data-idx="0"]');
  ok(await g(() => window.__game.combat.heroes[0].casts) === castBefore, '暫停中點頭像不會放招');
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(400);
  ok(await g(() => !window.__game.combat.paused && window.__game.combat.time > 0) && await g((t) => window.__game.combat.time > t, t0), 'P 鍵繼續，時間恢復流動');

  await pickDraft();
  await page.click('.bhud-badge[data-act="mute"]');
  const mu = await g(() => ({ s: window.__game.store.data.settings.muted, attr: document.documentElement.dataset.muted, on: document.querySelector('.bhud-badge[data-act="mute"]').classList.contains('is-on') }));
  ok(mu.s === true && mu.attr === 'true' && !mu.on, '靜音：存入設定、徽章轉暗', JSON.stringify(mu));

  console.log('== 受擊閃爍／治療綠字 ==');
  await pickDraft();
  await g(() => { const c = window.__game.combat; c.setPaused(true); c.heroes[1].hp = c.heroes[1].stats.maxHp * 0.5; });
  await page.waitForTimeout(250);
  ok(await g(() => document.querySelector('.hero-slot[data-idx="1"]').classList.contains('is-hit')), '武將掉血 → 頭像受擊閃爍');
  await g(() => { const h = window.__game.combat.heroes[1]; h.hp = h.stats.maxHp * 0.8; });
  await page.waitForTimeout(250);
  const heal = await g(() => document.querySelector('.hero-slot[data-idx="1"] .hero-slot__heal')?.textContent || '');
  ok(/^\+\d+$/.test(heal), '武將回血 → 綠色「+N」浮字', heal);
  const hc = await g(() => { const e = document.querySelector('.hero-slot[data-idx="1"] .hero-slot__heal'); return e ? getComputedStyle(e).color : ''; });
  ok(hc === 'rgb(57, 210, 122)', '治療字為綠色', hc);
  await page.screenshot({ path: `${S}/v06-02-battle-desk.png` });
  await g(() => window.__game.combat.setPaused(false));

  console.log('== 三選一已選槽位 ==');
  await g(() => { window.__game.combat.pendingLevelUps = 1; });
  await page.waitForFunction(() => window.__game.sm.currentName === 'levelup_draft');
  const firstId = await g(() => window.__game.draft.getBuild().map(x => x.card.id));
  await page.waitForTimeout(150);
  await page.click('.draft-card >> nth=0');
  await g(() => { window.__game.combat.pendingLevelUps = 1; });
  await page.waitForFunction(() => window.__game.sm.currentName === 'levelup_draft');
  await page.waitForTimeout(150);
  const ds = await g(() => {
    const build = window.__game.draft.getBuild();
    const chips = [...document.querySelectorAll('.draft-slot')].map(c => ({ id: c.dataset.id, stack: c.querySelector('.draft-slot__stack').textContent }));
    const rows = document.querySelectorAll('.draft-slots__row').length;
    return { build: build.map(x => ({ id: x.card.id, s: x.stack })), chips, rows };
  });
  const match = ds.build.length > 0 && ds.build.length === ds.chips.length && ds.build.every(x => ds.chips.some(c => c.id === x.id && c.stack.startsWith(String(x.s))));
  ok(ds.rows === 2 && match, '槽位列顯示已選兵法／錦囊與層數，與 Build 一致', JSON.stringify({ before: firstId.length, ...ds }).slice(0, 200));
  await page.screenshot({ path: `${S}/v06-03-draft-slots.png` });
  await page.click('.draft-card >> nth=0');

  console.log('== 重新整理後靜音保留 ==');
  await page.reload();
  await page.waitForFunction(() => window.__game);
  ok(await g(() => window.__game.store.data.settings.muted === true && document.documentElement.dataset.muted === 'true'), '靜音設定在重新整理後保留');

  console.log('== 手機橫放：左側直排武將列 ==');
  const mp = await b.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 });
  watch(mp, 'land');
  await mp.goto(URL); await mp.waitForFunction(() => window.__game);
  await mp.click('[data-act="autoform"]'); await mp.waitForTimeout(300);
  await mp.click('[data-nav="formation"]');
  await mp.locator('.panel--formation .actions .btn--primary').click();
  await mp.waitForTimeout(1200);
  if (await mp.evaluate(() => window.__game.sm.currentName) === 'levelup_draft') await mp.click('.draft-card >> nth=0');
  const lv = await mp.evaluate(() => {
    const c = window.__game.combat; const r = (e) => e.getBoundingClientRect();
    const bar = r(document.querySelector('.bhud-bar')); const side = r(document.querySelector('.bhud-side'));
    const slots = [...document.querySelectorAll('.hero-slot')].map(r);
    const field = { left: c.view.ox, right: c.view.ox + Math.min(1600, c.view.visW) * c.view.zoom, top: c.view.oy, bottom: c.view.oy + 900 * c.view.zoom };
    const inter = (a, b2) => !(a.right <= b2.left || b2.right <= a.left || a.bottom <= b2.top || b2.bottom <= a.top);
    return {
      side: document.querySelector('.bhud').classList.contains('bhud--side'),
      vertical: slots.every((s, i) => i === 0 || s.top >= slots[i - 1].bottom - 1),
      inView: slots.every(s => s.bottom <= innerHeight + 1 && s.top >= 0),
      barRight: Math.round(bar.right), fieldLeft: Math.round(field.left),
      badgeVsBar: inter(side, bar),
      centerFree: !inter(side, { left: field.left + (field.right - field.left) * 0.2, right: field.left + (field.right - field.left) * 0.8, top: field.top + 60, bottom: field.bottom }),
    };
  });
  ok(lv.side && lv.vertical && lv.inView, '橫放時武將列為左側直排、5 格全在畫面內', JSON.stringify(lv));
  ok(lv.fieldLeft >= lv.barRight - 4 && !lv.badgeVsBar && lv.centerFree, '武將列與徽章不遮擋中央交火區', JSON.stringify(lv));
  await mp.screenshot({ path: `${S}/v06-04-landscape.png` });
  await mp.close();

  ok(errors.length === 0, '全程 0 JS 錯誤', errors.join(' | '));
  console.log(`\n結果：${pass} 通過、${fail} 失敗`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
