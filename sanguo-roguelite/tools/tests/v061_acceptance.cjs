// v0.6.1 自動化驗證：非戰鬥乾淨卡牌感（無常駐光環／粒子、統一卡牌元件位置）vs 戰鬥獨立 VFX 層（只在普攻／放招／命中產生）。
// 用法：先在 sanguo-roguelite/ 跑 `python3 -m http.server 8765`，再 `node tools/tests/v061_acceptance.cjs [截圖資料夾]`
const { chromium } = require('playwright');
const fs = require('fs');

const URL = 'http://localhost:8765/';
const S = process.argv[2] || 'v061-shots';
fs.mkdirSync(S, { recursive: true });

let pass = 0, fail = 0;
const ok = (cond, name, info = '') => { cond ? pass++ : fail++; console.log(`  ${cond ? 'PASS' : 'FAIL'} ${name} ${info}`); };

// 卡牌元件位置檢查（在頁面內執行）
const CARD_CHECK = (sel) => {
  const cards = [...document.querySelectorAll(sel)];
  const bad = [];
  for (const c of cards) {
    const art = c.querySelector('.tc-art').getBoundingClientRect();
    const r = c.querySelector('.tc-rar')?.getBoundingClientRect();
    const ro = c.querySelector('.tc-role')?.getBoundingClientRect();
    const mk = c.querySelector('.tc-mark')?.getBoundingClientRect();
    if (!r || r.left - art.left > 4 || r.top - art.top > 4) bad.push('rar');
    if (!ro || ro.left - art.left > 6 || art.bottom - ro.bottom > 6) bad.push('role');
    if (mk && (art.right - mk.right > 6 || mk.top - art.top > 6)) bad.push('mark');
    const glow = getComputedStyle(c).boxShadow.split(/,(?![^(]*\))/).filter(s => s.trim() !== 'none' && !/inset/.test(s));
    if (glow.length) bad.push('glow');
  }
  return { n: cards.length, marks: cards.filter(c => c.querySelector('.tc-mark')).length, stars: cards.filter(c => c.querySelector('.tc-stars')).length, bad: [...new Set(bad)] };
};
// 常駐無限動畫（呼吸縮放除外）
const LOOPS = () => document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations === Infinity && a.animationName !== 'tc-breathe').map(a => a.animationName || 'js');

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const page = await b.newPage({ viewport: { width: 1280, height: 760 } });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  const g = (fn, arg) => page.evaluate(fn, arg);
  await page.goto(URL);
  await g(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__game);
  await g(() => { const s = window.__game.store; s.data.jade = 99999; s.save(); });

  console.log('== 非戰鬥：主城站位 ==');
  await page.click('[data-act="autoform"]');
  await page.waitForTimeout(800);
  const lobby = await g(() => {
    const ring = document.querySelector('.lobby-hero__ring'); const cs = getComputedStyle(ring);
    const img = getComputedStyle(document.querySelector('.lobby-hero img'));
    return { shadow: cs.boxShadow, border: cs.borderTopStyle, anim: img.animationName, heroes: document.querySelectorAll('.lobby-hero').length };
  });
  ok(lobby.heroes === 5 && lobby.shadow === 'none' && lobby.border === 'none', '主城 5 人站位腳下無發光光圈（改平面地影）', JSON.stringify(lobby));
  ok(lobby.anim === 'tc-breathe', '人偶只保留極輕微呼吸縮放', lobby.anim);
  ok((await g(LOOPS)).length === 0, '主城沒有其他常駐循環特效', JSON.stringify(await g(LOOPS)));

  console.log('== 非戰鬥：統一卡牌元件 ==');
  await g(() => window.__game.sm.change('roster'));
  await page.waitForTimeout(400);
  const hall = await g(CARD_CHECK, '.hall-card.tc');
  ok(hall.n > 0 && hall.bad.length === 0, '武將總覽：左上稀有度、左下職能、右上上陣、無外發光', JSON.stringify(hall));
  ok(hall.marks === 5 && hall.stars === hall.n, '總覽：上陣標記 5 張、每張有星數列', JSON.stringify(hall));
  ok((await g(LOOPS)).length === 0, '武將總覽沒有常駐循環特效');
  await page.click('.hall-card >> nth=0');
  await page.waitForTimeout(300);
  const det = await g(() => { const a = document.querySelector('.hd-art').getBoundingClientRect(); const r = document.querySelector('.hd-art .tc-rar').getBoundingClientRect(); const ro = document.querySelector('.hd-art .tc-role').getBoundingClientRect(); return { rar: r.left - a.left < 6 && r.top - a.top < 6, role: ro.left - a.left < 10 && a.bottom - ro.bottom < 10, stars: !!document.querySelector('.hd-name .tc-stars') }; });
  ok(det.rar && det.role && det.stars, '詳情大圖：同一套角標位置＋星數列', JSON.stringify(det));

  await g(() => { window.__game.sm.change('title'); window.__game.sm.change('gacha'); });
  await page.waitForTimeout(300);
  await page.locator('.btn--action', { hasText: '十連' }).click();
  await page.waitForTimeout(500);
  const gacha = await g(CARD_CHECK, '.gacha-result .hero-card.tc');
  ok(gacha.n === 10 && gacha.bad.length === 0, '招募結果 10 張：統一卡牌元件、UR／SSR 只換框色不發光', JSON.stringify(gacha));
  await page.screenshot({ path: `${S}/v061-01-gacha.png` });

  await g(() => window.__game.sm.change('title'));
  await page.waitForTimeout(200);
  await page.click('[data-nav="formation"]');
  await page.waitForTimeout(300);
  const form = await g(CARD_CHECK, '.panel--formation .hero-grid .hero-card.tc');
  ok(form.n > 0 && form.bad.length === 0 && form.marks === 5, '編隊武將卡：統一位置、已上陣 5 張有朱印', JSON.stringify(form));
  await page.screenshot({ path: `${S}/v061-02-formation.png` });

  console.log('== 戰鬥：待機無特效，VFX 只在動作瞬間 ==');
  await page.click('.panel--formation .actions .btn--primary');
  await page.waitForTimeout(300);
  const pickDraft = async () => { for (let i = 0; i < 3; i++) { if (await g(() => window.__game.sm.currentName) === 'levelup_draft') { await page.click('.draft-card >> nth=0'); await page.waitForTimeout(80); } } };
  await pickDraft();
  const idle = await g(async () => {
    const c = window.__game.combat;
    c.setAutoCast(false);
    c.enemies.releaseAll(); c.projectiles.releaseAll(); c.vfx.releaseAll();
    c.heroes.forEach(h => { h.boltT = 99; h.skillT = 99; });
    c.spawnAcc = -99;
    await new Promise(r => setTimeout(r, 700));
    const lunges = c.heroes.map(h => h.castFx > 0 || h.atkFx > 0);
    return { vfx: c.vfx.active.length, proj: c.projectiles.active.length, moving: lunges.filter(Boolean).length };
  });
  ok(idle.vfx === 0 && idle.proj === 0 && idle.moving === 0, '戰鬥待機：VFX 層為空、無前探動作（不疊常駐粒子）', JSON.stringify(idle));
  const drawn = await g(() => {
    const c = window.__game.combat; let calls = 0; const orig = c._drawVfxLayer;
    c._drawVfxLayer = function (ctx) { calls++; return orig.call(this, ctx); };
    const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300; const ctx = cv.getContext('2d');
    c.render(ctx); const on = calls; c.layers.vfx = false; c.render(ctx); const off = calls - on; c.layers.vfx = true;
    c._drawVfxLayer = orig; return { on, off };
  });
  ok(drawn.on === 1 && drawn.off === 0, 'VFX 為獨立圖層，可單獨開關', JSON.stringify(drawn));

  const atk = await g(async () => {
    const m = await import('/src/systems/combatSystem.js');
    const c = window.__game.combat; const h = c.heroes[0];
    c._fireBolts(h, { x: h.x + 400, y: h.y });
    const a = { fx: h.atkFx > 0, proj: c.projectiles.active.length };
    c.update(0.05); const mid = m.heroLunge(h);
    return { ...a, mid: +mid.toFixed(1) };
  });
  ok(atk.fx && atk.proj > 0 && atk.mid > 0 && atk.mid <= 6, '普攻：前探微動（≤6px）＋投射物進 VFX 層', JSON.stringify(atk));
  await page.waitForTimeout(300);
  const cast = await g(async () => {
    const m = await import('/src/systems/combatSystem.js');
    const c = window.__game.combat; const h = c.heroes[1]; h.skillT = 0; h.rest = 0;
    const before = c.vfx.active.length;
    const okCast = c.castManual(1);
    const keys = c.vfx.active.map(v => v.key);
    const seq = [];
    for (let i = 0; i < 12; i++) { seq.push(+m.heroLunge(h).toFixed(1)); c.update(0.05); }
    return { okCast, added: c.vfx.active.length >= before, keys: [...new Set(keys)], peak: Math.max(...seq), back: seq[seq.length - 1] };
  });
  ok(cast.okCast && cast.keys.length > 0, '放招瞬間才在 VFX 層產生技能特效', JSON.stringify(cast));
  ok(cast.peak >= 12 && Math.abs(cast.back) <= 4, '放招：前探 → 回位（含小後座）', JSON.stringify({ peak: cast.peak, back: cast.back }));
  const flash = await g(() => {
    const c = window.__game.combat; let n = 0; const orig = c._flashSprite;
    c._flashSprite = function (...a) { n++; return orig.apply(this, a); };
    c.heroes[0].flash = 0.12;
    const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300; c.render(cv.getContext('2d'));
    c._flashSprite = orig; return n;
  });
  ok(flash >= 1, '受擊閃白：以角色本身像素提亮（不再畫白圓）', String(flash));
  await page.screenshot({ path: `${S}/v061-03-battle.png` });

  ok(errors.length === 0, '全程 0 JS 錯誤', errors.join(' | '));
  console.log(`\n結果：${pass} 通過、${fail} 失敗`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
