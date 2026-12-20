// v0.3.0 自動化驗證（v0.5.0 起改走主城大廳／武將大廳的入口，52 項斷言內容不變）：多人左守右攻戰鬥／防線扣血敗北／升星鎖定防誤吃（＋招募、存檔、詞條、手機版面）
// 用法：先在專案根目錄啟動 python3 -m http.server 8765，再執行 node tools/tests/v3_acceptance.cjs <截圖資料夾>（需 playwright）。
// 注意：測試會改寫該網址下的 localStorage 存檔。
const { chromium } = require('playwright');
const S = process.argv[2] || '.';
const URL = 'http://localhost:8765/';
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  PASS', name, extra); } else { fail++; console.log('  FAIL', name, extra); } };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 760 } });
  const page = await ctx.newPage();
  const errors = [], warns = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text());
    if (m.type() === 'warning' && !/\[assets\]/.test(m.text())) warns.push(m.text());
  });
  const st = () => page.evaluate(() => window.__game.sm.currentName);
  await page.goto(URL);
  await page.waitForFunction(() => window.__game);
  const g = (fn, arg) => page.evaluate(fn, arg);

  console.log('== 資料：48 武將／預留欄位 ==');
  const roster = await g(() => { const c = [...window.__game.charById.values()]; return { n: c.length, ph: c.filter(x => x.placeholder).length, per: ['shu','wei','wu','qun'].map(f => c.filter(x => x.faction === f).length), eligible: window.__game.gacha.eligible.length }; });
  ok(roster.n === 48 && roster.ph === 0 && roster.per.every(n => n === 12), '48 位（每陣營 12；v0.5.1 第 2 批已定名，預留 0）', JSON.stringify(roster));
  ok(roster.eligible === 48, '卡池收入已開放批次（currentPhase 2 → 48 位）', String(roster.eligible));
  const phAsset = await g(() => { const a = window.__game.assets; const r = a.get('chars', 'char_test_not_registered'); return { ok: r.ok, fb: !!r.image }; });
  ok(!phAsset.ok && phAsset.fb, '未登記／缺圖的武將走 fallback 不報錯');

  console.log('== 測試 1：多人左守右攻戰鬥 ==');
  await page.click('[data-nav="formation"]');
  ok(await st() === 'formation', '進入編隊');
  const startBtn = page.locator('.panel--formation .actions .btn--primary');
  ok(await startBtn.isDisabled(), '未滿 3 人不可出陣');
  const cards = page.locator('.panel--formation .hero-grid .hero-card');
  for (let i = 0; i < 4; i++) await cards.nth(i).click();
  await page.locator('.formation-slot').nth(1).locator('text=設為主帥').click();
  await page.click('.stage-card[data-stage="stage_shu_cuiye"]');
  await page.screenshot({ path: S + '/v3-01-formation.png' });
  ok(!(await startBtn.isDisabled()), '4 人可出陣');
  await startBtn.click();
  ok(await st() === 'battle', '進入戰鬥');
  const W = 1600;
  const pos0 = await g(() => window.__game.combat.heroes.map(h => ({ x: h.x, y: h.y, n: h.hero.name, role: h.hero.role, leader: h.isLeader })));
  ok(pos0.length === 4, '上陣 4 名武將', pos0.map(p => p.n + (p.leader ? '(帥)' : '')).join('、'));
  ok(pos0.every(p => p.x >= W * 0.2 && p.x <= W * 0.35), '武將站位在左側 20%～35%', pos0.map(p => Math.round(p.x / W * 100) + '%').join(','));
  ok(pos0.filter(p => p.leader).length === 1, '唯一主帥');
  await page.keyboard.down('KeyD'); await page.keyboard.down('KeyW');
  // 讓戰鬥跑一陣子（三選一自動挑第一張）
  let drafts = 0; let projSample = null; let spawnMin = Infinity;
  for (let i = 0; i < 30; i++) {
    const s = await st();
    if (s === 'levelup_draft') { await page.click('.draft-card >> nth=0'); drafts++; continue; }
    const snap = await g(() => { const c = window.__game.combat; return { proj: c.projectiles.active.filter(p => !p.dead && p.canSplit !== undefined).map(p => p.vx), ex: c.enemies.active.filter(e => !e.dead).map(e => e.x), t: c.time }; });
    if (snap.proj.length && !projSample) projSample = snap.proj;
    if (i === 8) await page.screenshot({ path: S + '/v3-02-battle.png' });
    await page.waitForTimeout(250);
  }
  await page.keyboard.up('KeyD'); await page.keyboard.up('KeyW');
  const pos1 = await g(() => window.__game.combat.heroes.map(h => ({ x: h.x, y: h.y })));
  ok(pos1.every((p, i) => p.x === pos0[i].x && p.y === pos0[i].y), '按 WASD 武將不移動（固定站位）');
  ok(projSample && projSample.every(vx => vx > 0), '普攻彈道全部由左往右', projSample ? `${projSample.length} 發` : '無');
  const bt = await g(() => { const c = window.__game.combat; return { kills: c.kills, t: c.time.toFixed(1), wall: `${Math.ceil(c.wall.hp)}/${c.wall.maxHp}`, spawnX: c.spawnX(), lv: c.level, casts: c.heroes.map(h => h.casts), slots: document.querySelectorAll('.hero-slot').length }; });
  ok(bt.kills > 0, '有擊破敵軍', JSON.stringify(bt));
  ok(bt.slots === 4, '底部武將列 4 格');
  ok(bt.casts.some(n => n > 0), '自動放招有施放技能');
  // 新生成敵人位置在右側
  const newSpawn = await g(() => { const c = window.__game.combat; const e = c._spawnEnemy('grunt'); return e ? e.x : null; });
  ok(newSpawn > 1500 * (await g(() => window.__game.combat.view.visW)) / 1600, '敵人從右側生成', String(Math.round(newSpawn)));
  // 側邊面板
  await page.click('.bhud-toggle[data-act="speed"]');
  ok(await g(() => window.__game.combat.speed) === 2, 'x2 倍速開啟');
  const t0 = await g(() => window.__game.combat.time); await page.waitForTimeout(1000); const t1 = await g(() => window.__game.combat.time);
  ok(t1 - t0 > 1.5, 'x2 時遊戲時間約兩倍流逝', (t1 - t0).toFixed(2) + 's/1s');
  await page.click('.bhud-toggle[data-act="auto"]');
  ok(await g(() => window.__game.combat.autoCast) === false, '自動放招關閉');
  // 手動放招：把第 1 位冷卻清零後點頭像
  await g(() => { const h = window.__game.combat.heroes[0]; h.skillT = 0; h.rest = 0; });
  const before = await g(() => window.__game.combat.heroes[0].casts);
  await page.waitForTimeout(150);
  ok(await g(() => window.__game.combat.heroes[0].casts) === before, '關閉自動時不會自己放招');
  await page.click('.hero-slot[data-idx="0"]');
  ok(await g(() => window.__game.combat.heroes[0].casts) === before + 1, '點擊頭像手動放招');
  await page.screenshot({ path: S + '/v3-03-hud.png' });
  // 調息中
  await g(() => { const c = window.__game.combat; c.pendingLevelUps = 0; c.xp = 0; c._hurtHero(c.heroes[1], 99999); });
  await page.waitForTimeout(300);
  if ((await st()) === 'levelup_draft') { await page.click('.draft-card >> nth=0'); drafts++; }
  ok(/調息中/.test(await page.locator('.hero-slot[data-idx="1"] .hero-slot__status').innerText()), '武將倒下顯示「調息中」');
  if (!drafts) { await g(() => { window.__game.combat.xp += 999; }); await page.waitForTimeout(200); if ((await st()) === 'levelup_draft') { await page.click('.draft-card >> nth=0'); drafts++; } }
  ok(drafts > 0, '三選一可正常挑選', `drafts=${drafts}`);

  console.log('== 詞條：守線卡皆有效 ==');
  const draftCheck = await g(() => {
    const { draft, combat } = window.__game; const out = {};
    const wb = combat.wall.maxHp;
    for (const c of draft.cards) { draft.apply(c.id, combat); }
    out.ids = draft.cards.map(c => c.id).join(',');
    out.noMove = !draft.cards.some(c => /神行|moveSpeed|pickup/.test(JSON.stringify(c)));
    out.wallUp = combat.wall.maxHp > wb; out.split = combat.mods.split; out.pierce = combat.mods.pierce; out.kb = combat.mods.knockbackMult;
    return out;
  });
  ok(draftCheck.noMove, '已移除移動類詞條');
  ok(draftCheck.wallUp && draftCheck.split >= 1 && draftCheck.pierce >= 1 && draftCheck.kb > 1, '防線堅固／分裂／穿透／擊退生效', JSON.stringify(draftCheck));
  ok(!warns.some(w => /\[draft\]/.test(w)), '詞條無未知數值警告', warns.filter(w => /\[draft\]/.test(w)).join('|'));

  console.log('== 測試 2：防線扣血敗北 ==');
  for (let i = 0; i < 20 && (await st()) === 'levelup_draft'; i++) { await g(() => { window.__game.combat.pendingLevelUps = 1; window.__game.combat.xp = 0; }); await page.click('.draft-card >> nth=0'); }
  ok(await st() === 'battle', '回到戰鬥（清空待選三選一）');
  await g(() => { const c = window.__game.combat; for (const h of c.heroes) h.rest = 9999; c.xp = 0; c.xpNext = 1e9; c.pendingLevelUps = 0; c.projectiles.releaseAll(); c.wall.hp = 300; c.setSpeed(2);
    for (let i = 0; i < 25; i++) { const e = c._spawnEnemy('brute'); if (e) { e.x = c.wall.x + 10 + e.r + Math.random() * 20; } } });
  const w0 = await g(() => window.__game.combat.wall.hp);
  await page.waitForTimeout(2000);
  const w1 = await g(() => window.__game.combat.wall.hp);
  const dbg = await g(() => { const c = window.__game.combat; return { p: c.pendingLevelUps, xp: c.xp, xn: c.xpNext, lv: c.level, s: window.__game.sm.currentName, out: c.outcome, t: c.time.toFixed(1), n: c.enemies.count, near: c.enemies.active.filter(e => e.x < 400).map(e => e.state + ':' + Math.round(e.x)).slice(0, 4) }; });
  ok(w1 < w0, '敵軍攻城時防線扣血', `${w0} → ${Math.round(w1)} ${JSON.stringify(dbg)}`);
  await page.screenshot({ path: S + '/v3-04-siege.png' });
  for (let i = 0; i < 40 && (await st()) !== 'result'; i++) { if ((await st()) === 'levelup_draft') await page.click('.draft-card >> nth=0'); await page.waitForTimeout(250); }
  const res = await g(() => ({ s: window.__game.sm.currentName, sum: window.__game.combat.getSummary() }));
  ok(res.s === 'result' && res.sum.outcome === 'defeat' && res.sum.wall.hp === 0, '防線歸零 → 敗北', `${res.sum.outcome}/${res.sum.reason}`);
  ok(/兵敗/.test(await page.locator('.panel--result .title').innerText()) && await page.locator('.bhud').isHidden(), '結算畫面顯示「兵敗」且 HUD 收起');
  await page.screenshot({ path: S + '/v3-05-defeat.png' });

  console.log('== 勝利條件：擊破主將 ==');
  await page.click('text=再戰');
  await page.locator('.panel--formation .actions .btn--primary').click();
  await g(() => { const c = window.__game.combat; c.time = c.stage.bossAt - 0.05; });
  await page.waitForTimeout(300);
  const boss = await g(() => { const c = window.__game.combat; return c.boss ? { hp: c.boss.hp, x: Math.round(c.boss.x) } : null; });
  ok(!!boss, '主將依時間登場', JSON.stringify(boss));
  await page.screenshot({ path: S + '/v3-06-boss.png' });
  await g(() => { const c = window.__game.combat; c._damage(c.heroes[0], c.boss, 1e7, 0, 0); });
  for (let i = 0; i < 10 && (await st()) !== 'result'; i++) { if ((await st()) === 'levelup_draft') await page.click('.draft-card >> nth=0'); await page.waitForTimeout(150); }
  const vic = await g(() => window.__game.combat.getSummary());
  ok(vic.outcome === 'victory' && /主將/.test(vic.reason), '擊破主將 → 勝利', vic.reason);
  await page.click('text=回主城');

  console.log('== 招募＋存檔 ==');
  const jade0 = await g(() => window.__game.store.data.jade);
  const n0 = await g(() => window.__game.store.data.roster.cards.length);
  await page.click('[data-nav="gacha"]');
  await page.click('.panel--gacha button:has-text("十連")');
  const after = await g(() => ({ jade: window.__game.store.data.jade, n: window.__game.store.data.roster.cards.length, pity: window.__game.gacha.state.pity.standard }));
  ok(after.jade === jade0 - 1600 && after.n === n0 + 10, '十連扣 1600 玉璽、入庫 10 張', JSON.stringify(after));
  ok(await page.locator('.gacha-result .hero-card').count() === 10, '顯示 10 張結果');
  await page.screenshot({ path: S + '/v3-07-gacha.png' });
  await page.click('.panel--gacha .tabs >> text=限時招募');
  ok(/本期 UP/.test(await page.locator('.gacha-featured').innerText()), '活動池顯示本期 UP 與剩餘天數');
  // 保底（純邏輯，用固定亂數）
  const pity = await g(() => {
    const G = window.__game.gacha.constructor; const all = [...window.__game.charById.values()];
    const cfg = JSON.parse(JSON.stringify(window.__game.gacha.config));
    const gg = new G({ characters: all, config: cfg, rng: () => 0.99 });
    const r1 = gg.pull('standard', 10).results.map(r => r.rarity);
    const g2 = new G({ characters: all, config: cfg, rng: () => 0.99 });
    let urAt = -1; for (let i = 1; i <= 80; i++) { const r = g2.pull('standard', 1).results[0]; if (r.rarity === 'UR') { urAt = i; break; } }
    const g3 = new G({ characters: all, config: cfg, rng: () => 0.001 });
    const ev = g3.pull('event', 1).results[0];
    const short = g3.pull('standard', 1, 10);
    return { tenth: r1[9], firstNine: r1.slice(0, 9).every(x => x === 'SR'), urAt, evFeatured: ev.featured, short: short.reason };
  });
  ok(pity.firstNine && pity.tenth !== 'SR', '小保底：第 10 抽必出 SSR 以上', pity.tenth);
  ok(pity.urAt === 80, '大保底：第 80 抽必出 UR', String(pity.urAt));
  ok(pity.evFeatured === true && pity.short === 'insufficient_jade', '活動池 UP 判定／玉璽不足會擋下');
  // 機率抽樣
  const dist = await g(() => { const G = window.__game.gacha.constructor; const gg = new G({ characters: [...window.__game.charById.values()], config: { ...window.__game.gacha.config, pity: { ssrEvery: 1e9, urAt: 1e9 } } }); const c = { UR: 0, SSR: 0, SR: 0 }; for (let i = 0; i < 20000; i++) c[gg.pull('standard', 1).results[0].rarity]++; return c; });
  ok(Math.abs(dist.UR / 20000 - 0.03) < 0.006 && Math.abs(dist.SSR / 20000 - 0.17) < 0.012, '抽樣機率接近 3%／17%／80%', JSON.stringify(dist));

  console.log('== 測試 3：升星鎖定防誤吃 ==');
  // 佈置背包：關羽 2★（目標）、關羽 1★（鎖定）、法正 SR（上陣中）、魏延 SR（鎖定）
  await g(() => {
    const s = window.__game.store;
    s.data.roster.cards = [
      { uid: 100, heroId: 'shu_guanyu', stars: 2, locked: false, appearanceStage: 0 },
      { uid: 101, heroId: 'shu_guanyu', stars: 1, locked: true, appearanceStage: 0 },
      { uid: 102, heroId: 'shu_fazheng', stars: 1, locked: false, appearanceStage: 0 },
      { uid: 103, heroId: 'shu_weiyan', stars: 1, locked: true, appearanceStage: 0 },
      { uid: 104, heroId: 'wei_xuhuang', stars: 1, locked: false, appearanceStage: 0 },
      { uid: 105, heroId: 'wu_lusu', stars: 1, locked: false, appearanceStage: 0 },
    ];
    s.data.roster.nextUid = 200;
    s.data.formation = { uids: [102, 104, 105], leaderUid: 102, stageId: 'stage_shu_cuiye' };
    s.save();
  });
  await page.click('.panel--gacha >> text=武將／升星');
  ok(await st() === 'roster', '進入武將頁');
  const openStar = async (uid) => {
    if (await page.locator('[data-act="back-overview"]').count()) await page.click('[data-act="back-overview"]');
    await page.click(`.hall-card[data-uid="${uid}"]`);
    await page.click('[data-sub="star"]');
  };
  await openStar(100);
  const msg1 = await page.locator('.starup-msg').innerText();
  ok(await page.locator('[data-act="starup"]').isDisabled(), '材料受保護時升星按鈕停用');
  ok(/同名/.test(msg1) && /已鎖定 1 張/.test(msg1) && /上陣中 1 張/.test(msg1), '缺料訊息清楚標示鎖定與上陣', msg1);
  await page.screenshot({ path: S + '/v3-08-starup-blocked.png' });
  // 直接呼叫 API 嘗試硬塞受保護材料
  const forced = await g(() => { const { starUp, store } = window.__game; const before = store.data.roster.cards.length;
    const r = starUp.apply(store.data.roster, 100, { formation: store.data.formation.uids, materialUids: [101, 102] });
    return { ok: r.ok, n: store.data.roster.cards.length === before, stars: store.card(100).stars }; });
  ok(!forced.ok && forced.n && forced.stars === 2, '指定鎖定／上陣卡當材料會被拒絕，背包不變');
  // 解鎖同名卡（UI），仍缺同陣營 SR（法正上陣、魏延鎖定）
  await openStar(101);
  await page.click('[data-act="lock"]');
  await openStar(100);
  const msg2 = await page.locator('.starup-msg').innerText();
  ok(/同陣營 SR 還差 1 張/.test(msg2) && !/同名/.test(msg2), '解鎖同名後只剩同陣營 SR 不足', msg2);
  // 補一張可用的蜀 SR
  await g(() => { window.__game.store.addCard('shu_madai'); window.__game.store.save(); });
  await openStar(100);
  ok(!(await page.locator('[data-act="starup"]').isDisabled()), '材料齊全可升星');
  await page.click('[data-act="starup"]');
  const after3 = await g(() => { const s = window.__game.store; return { stars: s.card(100)?.stars, uids: s.data.roster.cards.map(c => c.uid).sort((a, b) => a - b) }; });
  ok(after3.stars === 3, '關羽升至 3★', JSON.stringify(after3));
  ok(after3.uids.includes(102) && after3.uids.includes(103) && !after3.uids.includes(101), '上陣中（法正）與鎖定（魏延）未被吃掉，只消耗未保護材料');
  await page.screenshot({ path: S + '/v3-09-starup-done.png' });
  // 4★→5★ 覺醒（純邏輯）
  const awaken = await g(() => { const { starUp } = window.__game; const r = { cards: [
    { uid: 1, heroId: 'wu_zhouyu', stars: 4, locked: false }, { uid: 2, heroId: 'wu_zhouyu', stars: 1, locked: false },
    { uid: 3, heroId: 'wu_zhouyu', stars: 1, locked: false }, { uid: 4, heroId: 'wu_sunquan', stars: 1, locked: false } ] };
    const x = starUp.apply(r, 1, {}); return { ok: x.ok, stars: r.cards[0].stars, ap: r.cards[0].appearanceStage, left: r.cards.length }; });
  ok(awaken.ok && awaken.stars === 5 && awaken.ap === 1 && awaken.left === 1, '4★→5★ 消耗同名×2＋同陣營 SSR×1 並解鎖覺醒外觀', JSON.stringify(awaken));

  console.log('== 重新整理後存檔保留 ==');
  const snapshot = await g(() => JSON.stringify({ j: window.__game.store.data.jade, r: window.__game.store.data.roster.cards, f: window.__game.store.data.formation, p: window.__game.gacha.state.pity }));
  await page.reload();
  await page.waitForFunction(() => window.__game);
  const snapshot2 = await g(() => JSON.stringify({ j: window.__game.store.data.jade, r: window.__game.store.data.roster.cards, f: window.__game.store.data.formation, p: window.__game.gacha.state.pity }));
  ok(snapshot === snapshot2, '玉璽／背包星數／編隊／保底在重新整理後保留');

  console.log('== 手機版面 ==');
  for (const [name, vp] of [['portrait', { width: 390, height: 844 }], ['landscape', { width: 844, height: 390 }]]) {
    const mp = await b.newPage({ viewport: vp, deviceScaleFactor: 1 });
    mp.on('pageerror', e => errors.push(`${name} pageerror: ` + e.message));
    await mp.goto(URL); await mp.waitForFunction(() => window.__game);
    await mp.click('[data-nav="formation"]');
    const cs = mp.locator('.panel--formation .hero-grid .hero-card');
    for (let i = 0; i < 5; i++) await cs.nth(i).click();
    await mp.locator('.panel--formation .actions .btn--primary').click();
    await mp.waitForTimeout(2500);
    if (await mp.evaluate(() => window.__game.sm.currentName) === 'levelup_draft') await mp.click('.draft-card >> nth=0');
    const v = await mp.evaluate(() => { const c = window.__game.combat; const s = document.querySelector('.bhud-bar').getBoundingClientRect(); return { layout: c.view.hudLayout, visW: Math.round(c.view.visW), zoom: c.view.zoom.toFixed(2), heroes: c.heroes.length, barTop: Math.round(s.top), barRight: Math.round(s.right), fieldLeft: Math.round(c.view.ox), heroBottom: Math.round(c.view.oy + 900 * c.view.zoom) }; });
    // v0.6：直式＝底部武將列（戰場底 ≤ 列頂）；橫放＝左側直排（戰場左緣 ≥ 列右緣）
    const clear = v.layout === 'side' ? v.fieldLeft >= v.barRight - 4 : v.heroBottom <= v.barTop + 4;
    ok(v.heroes === 5 && clear && (name === 'landscape') === (v.layout === 'side'), `${name} 5 人出陣、戰場不被武將列遮住`, JSON.stringify(v));
    await mp.screenshot({ path: S + `/v3-10-mobile-${name}.png` });
    await mp.close();
  }

  ok(errors.length === 0, '全程 0 JS 錯誤', errors.join(' | '));
  console.log(`\n結果：${pass} 通過、${fail} 失敗`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
