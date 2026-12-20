// v0.7.1 自動化驗收：獨立國風字體載入、去工程化（素材徽章改開發者開關、印章／卷軸樣式）、
// 升星雙欄緊湊配置（進度條／候選縮圖勾選／底部消耗預覽）、招募紀錄／詳情／設定收斂寬度與空狀態、手機版不溢出。
// 用法：先在 sanguo-roguelite/ 跑 `python3 -m http.server 8765`，再 `node tools/tests/v071_acceptance.cjs [截圖資料夾]`
const { chromium } = require('playwright');
const fs = require('fs');

const URL = 'http://localhost:8765/';
const S = process.argv[2] || 'v071-shots';
fs.mkdirSync(S, { recursive: true });

let pass = 0, fail = 0;
const ok = (cond, name, info = '') => { cond ? pass++ : fail++; console.log(`  ${cond ? 'PASS' : 'FAIL'} ${name} ${info}`); };
const wire = (page, errors, tag) => {
  page.on('pageerror', e => errors.push(`${tag} pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${tag} console: ${m.text()}`); });
};

// 準備升星場景：1★ 目標＋3 張同陣營 SR（第 1 張鎖定）
const SETUP_STAR = () => {
  const G = window.__game, d = G.store.data, cards = d.roster.cards;
  d.jade = 99999; d.copper = 99999;
  for (const t of cards) {
    const h = G.charById.get(t.heroId);
    if (t.stars !== 1 || d.formation.uids.includes(t.uid)) continue;
    const mats = [...G.charById.values()].filter(x => x.faction === h.faction && x.rarity === 'SR' && x.id !== h.id).slice(0, 3);
    if (mats.length < 3) continue;
    const uids = mats.map((m, i) => { const uid = d.roster.nextUid++; cards.push({ uid, heroId: m.id, stars: 1, level: 1, locked: i === 0, appearanceStage: 0 }); return uid; });
    G.store.save();
    return { target: t.uid, locked: uids[0], spare: uids.slice(1) };
  }
  return null;
};
(async () => {
  const b = await chromium.launch();
  const errors = [];
  const page = await b.newPage({ viewport: { width: 1280, height: 760 } });
  wire(page, errors, 'desktop');
  const g = (fn, arg) => page.evaluate(fn, arg);
  await page.goto(URL);
  await g(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__game);
  await g(() => document.fonts.ready);

  console.log('== 獨立國風字體 ==');
  const fonts = await g(async () => {
    await document.fonts.load('700 20px "SG Title"', '三國');
    await document.fonts.load('700 20px "SG Serif"', '戰力');
    await document.fonts.load('400 16px "SG Serif"', '材料');
    await document.fonts.load('400 14px "SG Round"', '上陣');
    const faces = [...document.fonts].filter(f => /^"?SG /.test(f.family)).map(f => ({ fam: f.family.replace(/"/g, ''), w: f.weight, st: f.status }));
    const files = performance.getEntriesByType('resource').filter(r => /\/styles\/fonts\/.+\.woff2$/.test(r.name)).map(r => ({ n: r.name.split('/').pop(), kb: Math.round((r.encodedBodySize || r.transferSize || 0) / 1024) }));
    return {
      faces, files,
      check: ['700 20px "SG Title"', '700 20px "SG Serif"', '400 16px "SG Serif"', '400 14px "SG Round"'].map(s => document.fonts.check(s, '三國')),
    };
  });
  ok(fonts.faces.length >= 4 && fonts.faces.every(f => f.st === 'loaded'), '4 組自託管字型（書法標題／明體 400・700／圓體）全部載入成功', JSON.stringify(fonts.faces));
  ok(fonts.check.every(Boolean), 'document.fonts.check：標題、數值、內文、小標籤字型皆可用', JSON.stringify(fonts.check));
  const totalKB = fonts.files.reduce((a, f) => a + f.kb, 0);
  ok(fonts.files.length >= 1 && totalKB < 2048, '字型為自託管 woff2 子集（合計 < 2MB）', `${fonts.files.length} 檔 ${totalKB}KB`);

  await page.click('[data-act="autoform"]');
  await page.waitForTimeout(400);
  const fam1 = await g(() => { const fam = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).fontFamily : null; }; return { body: getComputedStyle(document.body).fontFamily, start: fam('.lobby-start') || fam('.btn') }; });
  ok(/^"?SG Serif/.test(fam1.body) && !/^sans-serif$/.test(fam1.body), '內文字體＝SG Serif（明體），不靠系統 sans-serif', fam1.body);
  ok(/SG Title/.test(fam1.start), '主城「開始挑戰」等按鈕使用書法標題字', fam1.start);
  const weights = await g(() => {
    const cs = (sel) => { const e = document.querySelector(sel); if (!e) return null; const c = getComputedStyle(e); return { fam: c.fontFamily.split(',')[0], w: c.fontWeight, ls: c.letterSpacing }; };
    return { btn: cs('.lobby-start') || cs('.btn'), nav: cs('.lobby-nav'), num: cs('.lobby-cur b') || cs('.lobby-cur') };
  });
  ok(weights.btn && +weights.btn.w >= 700 && weights.num && /SG Serif/.test(weights.num.fam), '標題／按鈕／數值各有字重與字距設定', JSON.stringify(weights));

  console.log('== 去工程化：素材徽章改開發者開關 ==');
  const badge0 = await g(() => { const e = document.querySelector('.asset-badge'); return { display: e ? getComputedStyle(e).display : 'none', text: e?.textContent || '' }; });
  ok(badge0.display === 'none', '主城預設不顯示「素材齊全 138/138」徽章', JSON.stringify(badge0));
  await page.click('[data-act="settings"]');
  await page.waitForSelector('.settings-modal');
  const setBox = await g(() => { const r = document.querySelector('.settings-box').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), meta: document.querySelector('.settings-meta').textContent, toggle: !!document.querySelector('[data-set="devBadge"]') }; });
  ok(setBox.toggle && /素材齊全|缺圖/.test(setBox.meta), '素材狀態收進設定面板（開發者開關＋版本列）', setBox.meta);
  ok(setBox.w <= 430, '設定面板收窄（≤ 430px）', JSON.stringify(setBox));
  await page.screenshot({ path: `${S}/v071-01-settings.png` });
  await page.click('[data-set="devBadge"]');
  await page.click('.settings-modal .btn--ghost');
  const badge1 = await g(() => ({ display: getComputedStyle(document.querySelector('.asset-badge')).display, saved: window.__game.store.data.settings.devBadge }));
  ok(badge1.display !== 'none' && badge1.saved === true, '開啟開發者開關後徽章出現，並寫入存檔', JSON.stringify(badge1));
  await page.click('[data-act="settings"]');
  await page.click('[data-set="devBadge"]');
  await page.click('.settings-modal .btn--ghost');

  console.log('== 印章／卷軸樣式 ==');
  await g(() => window.__game.sm.change('roster'));
  await page.waitForTimeout(300);
  const seal = await g(() => {
    const m = document.querySelector('.hall-card .tc-mark'); const t = document.querySelector('.hall-tab');
    const mc = getComputedStyle(m), tc = getComputedStyle(t);
    return { markFam: mc.fontFamily.split(',')[0], markRot: mc.transform !== 'none', markBg: mc.backgroundColor, tabClip: tc.clipPath, tabRods: (tc.boxShadow.match(/inset/g) || []).length, tabFam: tc.fontFamily.split(',')[0] };
  });
  ok(/SG Title/.test(seal.markFam) && seal.markRot, '「上陣」改為斜蓋朱印（書法字）', JSON.stringify(seal));
  ok(seal.tabClip === 'none' && seal.tabRods >= 4 && /SG Title/.test(seal.tabFam), '分頁改為卷軸樣式（兩端木軸＋金線）', JSON.stringify(seal));

  console.log('== 升星：雙欄緊湊配置 ==');
  const sc = await g(SETUP_STAR);
  await g(() => { window.__game.sm.change('title'); window.__game.sm.change('roster'); });
  await page.waitForTimeout(300);
  await page.click(`.hall-card[data-uid="${sc.target}"]`);
  await page.waitForTimeout(200);
  await page.click('.hd-sub[data-sub="star"]');
  await page.waitForTimeout(300);
  const LAYOUT = () => {
    const R = (s) => document.querySelector(s)?.getBoundingClientRect();
    const left = R('.hd-left'), mid = R('.hd-mid'), top = R('.star-top'), reqs = R('.star-reqs'), foot = R('.star-foot'), cands = R('.star-cands');
    const kids = [...document.querySelector('.hd-mid').children].map(e => e.getBoundingClientRect()).filter(r => r.height > 0);
    let covered = 0; let last = mid.top;
    for (const r of kids.sort((a, b) => a.top - b.top)) { const t0 = Math.max(r.top, last), t1 = Math.min(r.bottom, mid.bottom); if (t1 > t0) covered += t1 - t0; last = Math.max(last, r.bottom); }
    const maxGap = (() => { let m = 0, prev = mid.top; for (const r of kids) { m = Math.max(m, r.top - prev); prev = Math.max(prev, r.bottom); } return Math.round(Math.max(m, mid.bottom - prev)); })();
    return {
      twoCol: left.right <= mid.left && Math.abs(left.top - mid.top) < 4,
      order: top.bottom <= reqs.top + 1 && reqs.bottom <= foot.top + 1,
      footAtBottom: Math.round(mid.bottom - foot.bottom), fill: +(covered / (mid.height - 24)).toFixed(2), maxGap,
      bars: document.querySelectorAll('.star-req__bar i').length, thumbs: document.querySelectorAll('.star-cands .star-chip img').length,
      cost: document.querySelectorAll('.star-cost .star-chip').length, gain: document.querySelectorAll('.star-gain__i').length,
      tray: Math.round(cands.height), hx: document.documentElement.scrollWidth - innerWidth,
    };
  };
  const L1 = await g(LAYOUT);
  ok(L1.twoCol, '左側保留立繪與戰力，右側為升星內容（雙欄）', JSON.stringify({ twoCol: L1.twoCol }));
  ok(L1.order && L1.bars >= 1 && L1.gain === 4, '右上：星級＋屬性預覽＋材料進度條＋保護提示', JSON.stringify({ order: L1.order, bars: L1.bars, gain: L1.gain }));
  ok(L1.thumbs >= 3, '中段：候選卡縮圖列（含立繪）', `${L1.thumbs} 張`);
  ok(L1.cost >= 1 && Math.abs(L1.footAtBottom) <= 4, '底部固定：消耗預覽＋升星主按鈕', JSON.stringify({ cost: L1.cost, footAtBottom: L1.footAtBottom }));
  ok(L1.fill >= 0.9 && L1.maxGap <= 48, '右欄無大塊留白（內容覆蓋 ≥ 90%、最大空隙 ≤ 48px）', JSON.stringify({ fill: L1.fill, maxGap: L1.maxGap }));
  await page.screenshot({ path: `${S}/v071-02-star.png` });

  console.log('== 升星：候選卡勾選 ==');
  const chipSt = (uid) => g((uid) => document.querySelector(`.star-cands [data-uid="${uid}"]`)?.dataset.status, uid);
  const auto0 = await g(() => [...document.querySelectorAll('.star-cost .star-chip')].map(e => +e.dataset.uid));
  await page.click(`.star-cands [data-uid="${sc.locked}"]`);
  await page.waitForTimeout(100);
  const lockToast = await g(() => document.querySelector('.hall .toast')?.textContent || '');
  ok((await chipSt(sc.locked)) === 'locked' && /鎖定/.test(lockToast), '點鎖定卡：不可選，提示解除鎖定方式', lockToast);
  const other = sc.spare.find(u => !auto0.includes(u));
  await page.click(`.star-cands [data-uid="${auto0[0]}"]`); // 移出自動選的
  await page.waitForTimeout(100);
  const s1 = await g(() => ({ dis: document.querySelector('[data-act="starup"]').disabled, auto: !document.querySelector('[data-act="star-auto"]').disabled, label: document.querySelector('.star-cost__label').textContent }));
  ok(s1.dis && s1.auto && /手動/.test(s1.label), '移出材料 → 進度不足、升星鍵停用、可按「自動選材」', JSON.stringify(s1));
  await page.click(`.star-cands [data-uid="${other}"]`); // 改選另一張
  await page.waitForTimeout(100);
  const s2 = await g(() => ({ dis: document.querySelector('[data-act="starup"]').disabled, cost: [...document.querySelectorAll('.star-cost .star-chip')].map(e => +e.dataset.uid) }));
  ok(!s2.dis && s2.cost.length === 1 && s2.cost[0] === other && (await chipSt(other)) === 'use', '手動改選另一張 → 消耗預覽更新、可升星', JSON.stringify(s2));
  await page.click('[data-act="starup"]');
  await page.waitForTimeout(200);
  const after = await g(({ target, other, keep }) => { const c = window.__game.store.data.roster.cards; return { stars: c.find(x => x.uid === target)?.stars, otherGone: !c.some(x => x.uid === other), keepAlive: c.some(x => x.uid === keep), notice: document.querySelector('.star-top .notice')?.textContent || '' }; }, { target: sc.target, other, keep: auto0[0] });
  ok(after.stars === 2 && after.otherGone && after.keepAlive && /升星成功/.test(after.notice), '升星只吃手動選的卡，自動推薦的那張保留', JSON.stringify(after));
  await page.screenshot({ path: `${S}/v071-03-star-done.png` });

  console.log('== 招募紀錄／卡池詳情：收斂寬度＋卷軸空狀態 ==');
  await g(() => { window.__game.sm.change('title'); window.__game.sm.change('gacha'); });
  await page.waitForTimeout(300);
  const pullW = await g(() => Math.round(document.querySelector('.panel--gacha').getBoundingClientRect().width));
  await page.click('.hd-sub[data-view="history"]');
  await page.waitForTimeout(150);
  const he = await g(() => {
    const p = document.querySelector('.panel--gacha').getBoundingClientRect(); const e = document.querySelector('.scroll-empty'); const r = e?.getBoundingClientRect();
    return { w: Math.round(p.width), empty: !!e, center: r ? Math.round(Math.abs((r.left + r.right) / 2 - (p.left + p.right) / 2)) : null, text: e?.textContent || '' };
  });
  ok(he.w <= 760 && he.w < pullW, '紀錄分頁收斂最大寬度（≤ 760px）', `${pullW} → ${he.w}`);
  ok(he.empty && he.center <= 12 && /尚無招募紀錄/.test(he.text), '空紀錄＝置中卷軸提示框', JSON.stringify(he));
  await page.screenshot({ path: `${S}/v071-04-history-empty.png` });
  await page.click('.hd-sub[data-view="detail"]');
  await page.waitForTimeout(150);
  const de = await g(() => ({ w: Math.round(document.querySelector('.panel--gacha').getBoundingClientRect().width), empty: !!document.querySelector('[data-panel="refunds"] .scroll-empty'), boxes: document.querySelectorAll('.gacha-box').length }));
  ok(de.w <= 760 && de.empty && de.boxes === 3, '卡池詳情收斂寬度，返還空狀態用卷軸提示框', JSON.stringify(de));
  await page.screenshot({ path: `${S}/v071-05-detail.png` });

  console.log('== 戰鬥：只調外觀，不動數值 ==');
  await g(() => window.__game.sm.change('title'));
  await page.waitForTimeout(200);
  await page.click('[data-nav="formation"]');
  await page.waitForTimeout(300);
  await page.click('.panel--formation .actions .btn--primary');
  await page.waitForTimeout(1200);
  const bt = await g(() => { const c = window.__game.combat; return { state: window.__game.sm.currentName, layout: c.view.hudLayout, vfx: c.layers.vfx, hudFam: getComputedStyle(document.querySelector('.bhud') || document.body).fontFamily.split(',')[0] }; });
  ok(['battle', 'levelup_draft'].includes(bt.state) && bt.layout === 'bottom' && bt.vfx === true && /SG/.test(bt.hudFam), '戰鬥：左守右攻／VFX 圖層／預設底部 HUD 不變，HUD 改用品牌字體', JSON.stringify(bt));
  await page.screenshot({ path: `${S}/v071-06-battle.png` });

  console.log('== 手機直式：升星不溢出 ==');
  const m = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  wire(m, errors, 'mobile');
  await m.goto(URL);
  await m.waitForFunction(() => window.__game);
  const sc2 = await m.evaluate(SETUP_STAR);
  await m.evaluate((uid) => { window.__game.sm.change('roster'); }, sc2.target);
  await m.waitForTimeout(300);
  await m.click(`.hall-card[data-uid="${sc2.target}"]`);
  await m.waitForTimeout(200);
  await m.click('.hd-sub[data-sub="star"]');
  await m.waitForTimeout(300);
  const mm = await m.evaluate(() => {
    const foot = document.querySelector('.star-foot').getBoundingClientRect(); const btn = document.querySelector('[data-act="starup"]').getBoundingClientRect();
    return { hx: document.documentElement.scrollWidth - innerWidth, btnIn: btn.right <= innerWidth + 1 && btn.left >= -1, footW: Math.round(foot.width) };
  });
  ok(mm.hx <= 0 && mm.btnIn, '手機直式：升星頁無橫向溢出、升星鍵完整可見', JSON.stringify(mm));
  await m.screenshot({ path: `${S}/v071-07-mobile-star.png` });
  await m.close();

  ok(errors.length === 0, '全程 0 JS 錯誤', errors.join(' | '));
  console.log(`\n結果：${pass} 通過、${fail} 失敗`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
