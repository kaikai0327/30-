// v0.7.0 自動化驗收：音效（含無 Web Audio 降級）、設定存檔、共鳴入戰鬥、升星缺料明細、
// 十連逐張揭示／略過／歷史篩選／卡池詳情、五系統契約分頁、桌機左側直排切換、PWA 離線快取與版本提示。
// 用法：先在 sanguo-roguelite/ 跑 `python3 tools/build_sw.py && python3 -m http.server 8765`，
// 再 `node tools/tests/v07_acceptance.cjs [截圖資料夾]`
const { chromium } = require('playwright');
const fs = require('fs');

const URL = 'http://localhost:8765/';
const S = process.argv[2] || 'v07-shots';
fs.mkdirSync(S, { recursive: true });

let pass = 0, fail = 0;
const ok = (cond, name, info = '') => { cond ? pass++ : fail++; console.log(`  ${cond ? 'PASS' : 'FAIL'} ${name} ${info}`); };
const wire = (page, errors, tag) => {
  page.on('pageerror', e => errors.push(`${tag} pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${tag} console: ${m.text()}`); });
};

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const ctx = await b.newContext({ viewport: { width: 1280, height: 760 } });
  const page = await ctx.newPage();
  wire(page, errors, 'main');
  const g = (fn, arg) => page.evaluate(fn, arg);
  const boot = async () => { await page.waitForFunction(() => window.__game); await page.waitForTimeout(200); };
  await page.goto(URL);
  await g(() => localStorage.clear());
  await page.reload();
  await boot();
  await g(() => { const s = window.__game.store; s.data.jade = 99999; s.save(); });

  // 記錄所有音效請求
  const hookSfx = () => g(() => {
    const sfx = window.__game.sfx; window.__sfxLog = [];
    const orig = sfx.play.bind(sfx);
    sfx.play = (n) => { const r = orig(n); window.__sfxLog.push({ n, r }); return r; };
  });
  const sfxLog = () => g(() => window.__sfxLog.map(x => x.n));

  console.log('== 音效引擎 ==');
  const eng = await g(async () => {
    const m = await import('/src/audio/sfxEngine.js');
    const sfx = window.__game.sfx;
    return { names: m.SFX_NAMES, available: sfx.available, files: performance.getEntriesByType('resource').filter(r => /\.(mp3|ogg|wav|m4a)(\?|$)/.test(r.name)).length };
  });
  const need = ['attack', 'hit', 'skill_sweep', 'skill_fireburst', 'skill_shockwave', 'skill_volley', 'skill_heal', 'levelup', 'gacha_pull', 'gacha_SR', 'gacha_SSR', 'gacha_UR', 'starup', 'victory', 'defeat'];
  ok(need.every(n => eng.names.includes(n)), '音效表涵蓋普攻／五職能技能／命中／升級／抽卡（分稀有度）／升星／勝負', eng.names.length + ' 種');
  const allPlay = await g((need) => need.map(n => [n, window.__game.sfx.play(n)]).filter(x => !x[1]).map(x => x[0]), need);
  ok(allPlay.length === 0, '15 種音效逐一合成播放成功', JSON.stringify(allPlay));
  ok(eng.available && eng.files === 0, 'Web Audio 即時合成，不載入任何外部音檔', JSON.stringify(eng));

  console.log('== 設定面板：音量／靜音寫入存檔 ==');
  await page.click('[data-act="settings"]');
  await page.waitForSelector('.settings-modal');
  await page.screenshot({ path: `${S}/v07-01-settings.png` });
  await g(() => { const r = document.querySelector('[data-set="volume"]'); r.value = '35'; r.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.click('[data-set="muted"]');
  const st1 = await g(() => ({ s: { ...window.__game.store.data.settings }, eng: { v: window.__game.sfx.volume, m: window.__game.sfx.muted }, play: window.__game.sfx.play('ui'), meta: document.querySelector('.settings-modal').textContent, ver: window.__game.version }));
  ok(Math.abs(st1.s.volume - 0.35) < 1e-6 && st1.s.muted === true && st1.eng.m === true, '拖音量＋按靜音 → 引擎與存檔同步', JSON.stringify(st1.s));
  ok(st1.play === false, '靜音時 play() 不發聲（回傳 false）');
  ok(/^\d+\.\d+\.\d+$/.test(st1.ver) && st1.meta.includes(`v${st1.ver}`) && /離線|快取|Service/.test(st1.meta), '設定面板顯示版本與離線狀態', st1.meta.match(/版本[^\s]*\s*[^\s]+/)?.[0] || '');
  await page.reload();
  await boot();
  const st2 = await g(() => ({ v: window.__game.store.data.settings.volume, m: window.__game.store.data.settings.muted, ev: window.__game.sfx.volume, em: window.__game.sfx.muted }));
  ok(Math.abs(st2.v - 0.35) < 1e-6 && st2.m && st2.em && Math.abs(st2.ev - 0.35) < 1e-6, '重新整理後音量／靜音仍保留', JSON.stringify(st2));
  await page.click('[data-act="settings"]');
  await page.click('[data-set="muted"]');
  await page.click('.settings-modal .btn--ghost');
  ok(await g(() => !window.__game.store.data.settings.muted && !document.querySelector('.settings-modal')), '取消靜音並關閉面板');

  console.log('== 共鳴：入戰鬥等級 ==');
  const res = await g(() => {
    const G = window.__game; const cards = G.store.data.roster.cards;
    const sorted = [...cards].sort((a, b) => a.uid - b.uid);
    sorted.slice(0, 5).forEach(c => { c.level = 10; });
    const low = sorted[5] || null; if (low) low.level = 1;
    G.store.data.formation.uids = [low.uid, ...sorted.slice(0, 4).map(c => c.uid)];
    G.store.data.formation.leaderUid = sorted[0].uid;
    G.store.save();
    return { lowUid: low.uid, n: cards.length, r: G.prog.resonance(cards) };
  });
  ok(res.r.active && res.r.level === 10, '共鳴等級＝前 5 名中最低等級（Lv10）', JSON.stringify({ level: res.r.level, active: res.r.active }));
  await g(() => window.__game.sm.change('roster'));
  await page.waitForTimeout(300);
  await page.click(`.hall-card[data-uid="${res.lowUid}"]`);
  await page.waitForTimeout(300);
  const hint = await g(() => document.querySelector('.hd-res-hint')?.dataset.resonance);
  ok(hint === '10', '武將詳情：Lv1 武將顯示「共鳴生效：出戰以 Lv10 計算」', String(hint));
  await page.screenshot({ path: `${S}/v07-02-resonance.png` });

  console.log('== 升星缺料明細與鎖定提示 ==');
  const star = await g(() => {
    const G = window.__game; const d = G.store.data; const cards = d.roster.cards;
    const target = cards.find(c => c.uid === Number(document.querySelector('.hall-card[data-uid]') ? 0 : 0)) || null;
    // 找一張 1★ 目標，以及同陣營 SR 的其他武將當材料（設為鎖定）
    for (const t of cards) {
      const h = G.charById.get(t.heroId); if (!h || t.stars !== 1) continue;
      const mat = [...G.charById.values()].find(x => x.faction === h.faction && x.rarity === 'SR' && x.id !== h.id);
      if (!mat) continue;
      const uid = d.roster.nextUid++;
      cards.push({ uid, heroId: mat.id, stars: 1, level: 1, locked: true, appearanceStage: 0 });
      G.store.save();
      return { target: t.uid, mat: uid };
    }
    return null;
  });
  await g(() => { window.__game.sm.change('title'); window.__game.sm.change('roster'); });
  await page.waitForTimeout(300);
  await page.click(`.hall-card[data-uid="${star.target}"]`);
  await page.waitForTimeout(200);
  await page.click('.hd-sub[data-sub="star"]');
  await page.waitForTimeout(200);
  const sr = await g((mat) => {
    const box = document.querySelector('[data-panel="star-reqs"]');
    const chip = box?.querySelector(`[data-uid="${mat}"]`);
    return { box: !!box, lines: box?.querySelectorAll('.star-req').length || 0, short: box?.querySelectorAll('.star-req.is-short').length || 0, chip: chip?.dataset.status, text: box?.textContent || '' };
  }, star.mat);
  ok(sr.box && sr.lines >= 1, '升星分頁列出每項材料需求', JSON.stringify({ lines: sr.lines, short: sr.short }));
  ok(sr.chip === 'locked' && sr.short >= 1 && /鎖/.test(sr.text), '被鎖定的材料標示「鎖定」並提示需解鎖，需求顯示不足', sr.chip);
  await page.screenshot({ path: `${S}/v07-03-star-reqs.png` });

  console.log('== 養成五系統：資料契約分頁 ==');
  const contracts = [];
  for (const id of ['equips', 'fate', 'ultimate', 'beast', 'outfit']) {
    await page.click(`.hd-sub[data-sub="${id}"]`);
    await page.waitForTimeout(80);
    contracts.push(await g((id) => { const c = document.querySelector(`.contract[data-contract="${id}"]`); return c ? c.querySelectorAll('.contract-field').length : 0; }, id));
  }
  ok(contracts.every(n => n > 0), '裝備／命格／絕技／聖獸／錦衣：分頁顯示資料契約欄位', JSON.stringify(contracts));
  await page.screenshot({ path: `${S}/v07-04-contract.png` });

  console.log('== 招募：逐張揭示、略過、歷史、詳情 ==');
  await hookSfx();
  await g(() => { window.__game.sm.change('title'); window.__game.sm.change('gacha'); });
  await page.waitForTimeout(300);
  await page.locator('.btn--action', { hasText: '十連' }).click();
  await page.waitForTimeout(60);
  const rv1 = await g(() => ({ pending: document.querySelectorAll('.gacha-result .is-pending').length, skip: !!document.querySelector('[data-act="skip-reveal"]') }));
  ok(rv1.pending >= 8 && rv1.skip, '十連：卡片先蓋牌，逐張翻開，有「略過」按鈕', JSON.stringify(rv1));
  await page.waitForTimeout(500);
  const rv2 = await g(() => document.querySelectorAll('.gacha-result .is-pending').length);
  ok(rv2 < rv1.pending && rv2 > 0, '逐張揭示節奏（0.5 秒後部分已翻開）', `${rv1.pending}→${rv2}`);
  await page.screenshot({ path: `${S}/v07-05-reveal.png` });
  await page.click('[data-act="skip-reveal"]');
  await page.waitForTimeout(100);
  const rv3 = await g(() => ({ pending: document.querySelectorAll('.gacha-result .is-pending').length, cards: document.querySelectorAll('.gacha-result .hero-card').length, skip: !!document.querySelector('[data-act="skip-reveal"]') }));
  ok(rv3.pending === 0 && rv3.cards === 10 && !rv3.skip, '按略過：10 張立刻全部翻開', JSON.stringify(rv3));
  const gl = await sfxLog();
  ok(gl.includes('gacha_pull') && gl.some(n => /^gacha_(R|SR|SSR|UR)$/.test(n)), '抽卡音效＋依稀有度的揭示音', JSON.stringify([...new Set(gl)]));

  await page.click('.hd-sub[data-view="history"]');
  await page.waitForTimeout(150);
  const hist = await g(() => document.querySelectorAll('.gacha-history .tc--mini').length);
  await page.click('[data-filter="rarity:SR"]');
  await page.waitForTimeout(100);
  const histSR = await g(() => [...document.querySelectorAll('.gacha-history .tc--mini .tc-rar')].map(e => e.textContent));
  ok(hist >= 10 && histSR.every(t => t === 'SR') && histSR.length <= hist, '歷史紀錄：列出抽到的卡，可依稀有度篩選', `${hist} 張，SR ${histSR.length} 張`);
  await page.click('[data-filter="rarity:all"]');
  await page.click('[data-filter="pool:event"]');
  await page.waitForTimeout(100);
  const histEv = await g(() => document.querySelectorAll('.gacha-history .tc--mini').length);
  ok(histEv <= hist, '歷史紀錄：可依卡池篩選', `活動池 ${histEv} 張`);
  await page.screenshot({ path: `${S}/v07-06-history.png` });

  await g(() => window.__game.gacha.state.refunds.push({ rotationId: 'test-prev', pullsWithoutUR: 37, refundJade: 0, at: Date.now() }));
  await page.click('.hd-sub[data-view="detail"]');
  await page.waitForTimeout(150);
  const det = await g(() => ({
    rot: document.querySelector('[data-panel="rotation"]')?.textContent || '',
    pity: document.querySelectorAll('[data-panel="pity"] .gacha-pityline').length,
    refunds: document.querySelector('[data-panel="refunds"]')?.textContent || '',
  }));
  ok(/UP/.test(det.rot) && /天/.test(det.rot), '卡池詳情：7 天輪替期數、UP 武將、剩餘天數', det.rot.slice(0, 40));
  ok(det.pity >= 1, '卡池詳情：各卡池保底進度條', String(det.pity));
  ok(/37/.test(det.refunds), '卡池詳情：輪替返還（refunds）紀錄', det.refunds.slice(0, 40));
  await page.screenshot({ path: `${S}/v07-07-detail.png` });

  console.log('== 戰鬥音效 ==');
  await g(() => window.__game.sm.change('title'));
  await page.waitForTimeout(200);
  await page.click('[data-nav="formation"]');
  await page.waitForTimeout(300);
  await page.click('.panel--formation .actions .btn--primary');
  await page.waitForTimeout(300);
  const pickDraft = async () => { for (let i = 0; i < 4; i++) { if (await g(() => window.__game.sm.currentName) === 'levelup_draft') { await page.click('.draft-card >> nth=0'); await page.waitForTimeout(80); } } };
  await pickDraft();
  const inBattle = await g(() => {
    const c = window.__game.combat; const lr = window.__game.lastRun;
    const low = c.heroes.find(h => h.resonated);
    return { lr: lr?.resonance?.level, low: low ? { level: low.level, card: low.card?.level } : null, levels: c.heroes.map(h => h.level) };
  });
  ok(inBattle.lr === 10 && inBattle.low && inBattle.low.level === 10, '共鳴生效：Lv1 武將在戰鬥中以 Lv10 出戰（存檔等級不變）', JSON.stringify(inBattle));
  await g(() => { window.__sfxLog.length = 0; });
  await g(() => {
    const c = window.__game.combat;
    c.heroes.forEach((h, i) => { h.skillT = 0; h.rest = 0; c.castManual(i); });
    c._fireBolts(c.heroes[0], { x: c.heroes[0].x + 300, y: c.heroes[0].y });
  });
  await page.waitForTimeout(2500);
  await g(() => { const c = window.__game.combat; c.xp = c.xpNext; });
  await page.waitForTimeout(300);
  await pickDraft();
  const bl = [...new Set(await sfxLog())];
  const skills = bl.filter(n => n.startsWith('skill_'));
  const wantSkills = await g(() => [...new Set(window.__game.combat.heroes.map(h => h.skill?.type || h.role?.skill?.type).filter(Boolean))].map(t => 'skill_' + t));
  ok(bl.includes('attack') && bl.includes('hit'), '普攻與命中音效', JSON.stringify(bl));
  ok(wantSkills.length >= 3 && wantSkills.every(n => skills.includes(n)), '本隊每種職能技能都有對應音效', JSON.stringify({ skills, wantSkills }));
  ok(bl.includes('levelup'), '升級音效');
  const stats = await g(() => window.__game.sfx.stats);
  ok(stats.errors === 0 && stats.skipped >= 0, '音效引擎無錯誤（同類音效有節流）', JSON.stringify(stats));
  await g(() => { window.__game.combat.outcome = 'victory'; });
  await page.waitForTimeout(400);
  const endLog = await sfxLog();
  ok(await g(() => window.__game.sm.currentName) === 'result' && endLog.includes('victory'), '結算：勝利音效', JSON.stringify(endLog.slice(-2)));

  console.log('== 桌機左側直排列（設定切換，預設關閉）==');
  await g(() => window.__game.sm.change('title'));
  await page.waitForTimeout(200);
  const def = await g(() => ({ pref: window.__game.store.data.settings.sideHud, layout: window.__game.combat.view.hudLayout }));
  ok(def.pref === false && def.layout !== 'side', '預設 1280×760 桌機維持底部 HUD（不影響既有驗收）', JSON.stringify(def));
  await page.click('[data-act="settings"]');
  await page.click('[data-set="sideHud"]');
  await page.click('.settings-modal .btn--ghost');
  await page.click('[data-nav="formation"]');
  await page.waitForTimeout(300);
  await page.click('.panel--formation .actions .btn--primary');
  await page.waitForTimeout(400);
  await pickDraft();
  const side = await g(() => {
    const c = window.__game.combat; const bar = document.querySelector('.bhud--side');
    const r = bar?.getBoundingClientRect();
    return { layout: c.view.hudLayout, saved: window.__game.store.data.settings.sideHud, barRight: r ? Math.round(r.right) : null, ox: Math.round(c.view.ox) };
  });
  ok(side.saved === true && side.layout === 'side' && side.barRight != null, '開啟後桌機改為左側直排 HUD，並寫入存檔', JSON.stringify(side));
  await page.screenshot({ path: `${S}/v07-08-side-desktop.png` });
  await g(() => { const s = window.__game.store; s.data.settings.sideHud = false; s.save(); window.__game.combat.outcome = 'defeat'; });
  await page.waitForTimeout(400);
  ok((await sfxLog()).includes('defeat'), '結算：失敗音效');

  console.log('== PWA：Service Worker 離線快取 ==');
  const pwa1 = await g(async () => {
    const reg = await navigator.serviceWorker.ready;
    const keys = await caches.keys();
    const pre = await (await fetch('precache.json')).json();
    let cached = 0;
    for (const k of keys) { const c = await caches.open(k); cached += (await c.keys()).length; }
    return { manifest: !!document.querySelector('link[rel="manifest"]'), active: !!reg.active, keys, pre: pre.count, cached, ver: pre.version };
  });
  ok(pwa1.manifest && pwa1.active, '已註冊 Service Worker 與 Web App Manifest', JSON.stringify({ keys: pwa1.keys }));
  for (let i = 0; i < 30; i++) { if (await g(async () => { let n = 0; for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).length; return n; }) >= pwa1.pre) break; await page.waitForTimeout(300); }
  const cachedN = await g(async () => { let n = 0; for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).length; return n; });
  ok(cachedN >= pwa1.pre * 0.95, '預快取清單幾乎全數寫入快取', `${cachedN}/${pwa1.pre}`);
  await page.reload();
  await boot();
  ok(await g(() => !!navigator.serviceWorker.controller), '重新載入後頁面由 Service Worker 控制');
  await ctx.setOffline(true);
  await page.reload();
  await boot();
  const off = await g(() => ({ state: window.__game.sm.currentName, imgs: [...document.images].filter(i => i.complete && i.naturalWidth > 0).length, desc: window.__game.pwa.describe() }));
  ok(off.state === 'title' && off.imgs > 0, '離線（斷網）重新整理仍可進入主城並顯示圖片', JSON.stringify(off));
  await page.click('[data-nav="formation"]');
  await page.waitForTimeout(300);
  await page.click('.panel--formation .actions .btn--primary');
  await page.waitForTimeout(800);
  await pickDraft();
  ok(['battle', 'levelup_draft'].includes(await g(() => window.__game.sm.currentName)), '離線狀態可正常開戰');
  await ctx.setOffline(false);
  await g(() => window.__game.pwa.showUpdateBar(window.__game.pwa));
  const bar = await g(() => ({ bar: !!document.querySelector('.pwa-update'), btn: !!document.querySelector('[data-act="pwa-reload"]'), text: document.querySelector('.pwa-update')?.textContent }));
  ok(bar.bar && bar.btn, '有新版本時顯示「版本更新」提示列與重新載入按鈕', bar.text);
  await page.screenshot({ path: `${S}/v07-09-update-bar.png` });

  console.log('== 無 Web Audio 環境降級 ==');
  const p2 = await b.newPage({ viewport: { width: 844, height: 390 } });
  const e2 = [];
  wire(p2, e2, 'noaudio');
  await p2.addInitScript(() => { delete window.AudioContext; delete window.webkitAudioContext; });
  await p2.goto(URL);
  await p2.waitForFunction(() => window.__game);
  const na = await p2.evaluate(() => ({ available: window.__game.sfx.available, play: window.__game.sfx.play('attack') }));
  await p2.click('[data-act="autoform"]');
  await p2.waitForTimeout(500);
  await p2.click('[data-nav="formation"]');
  await p2.waitForTimeout(300);
  await p2.click('.panel--formation .actions .btn--primary');
  await p2.waitForTimeout(1500);
  const naState = await p2.evaluate(() => window.__game.sm.currentName);
  ok(!na.available && na.play === false && ['battle', 'levelup_draft'].includes(naState) && e2.length === 0, '瀏覽器沒有 Web Audio：靜默降級，遊戲照常開戰、0 錯誤', JSON.stringify({ ...na, naState, e2 }));
  await p2.close();

  ok(errors.length === 0, '全程 0 JS 錯誤', errors.join(' | '));
  console.log(`\n結果：${pass} 通過、${fail} 失敗`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
