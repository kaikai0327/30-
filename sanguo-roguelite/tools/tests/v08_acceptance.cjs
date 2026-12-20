// v0.8.0《幻想三國：獸靈錄》自動化驗收：編隊預設與職能覆蓋、暫停／結算戰況統計、一鍵重試、桌機快捷鍵、
// 圖鑑收集進度與陣營頁籤、獸靈錄欄位、任務與成就（紅點／領取／換日）、掛機進度加成與倒數、
// 存檔匯出／匯入（校驗＋確認＋備份）、彈窗 Esc、手機直橫式與桌機版面（無溢出、觸控 ≥44px）、更名。
// 用法：先在 sanguo-roguelite/ 跑 `python3 -m http.server 8765`，再 `node tools/tests/v08_acceptance.cjs [截圖資料夾]`
const { chromium } = require('playwright');
const fs = require('fs');

const URL = 'http://localhost:8765/';
const S = process.argv[2] || 'v08-shots';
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
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  wire(page, errors, 'desktop');
  const g = (fn, arg) => page.evaluate(fn, arg);
  const st = () => g(() => window.__game.sm.currentName);
  const boot = async () => { await page.waitForFunction(() => window.__game); await page.waitForTimeout(150); };
  await page.goto(URL);
  await g(() => localStorage.clear());
  await page.reload();
  await boot();

  console.log('== 更名 ==');
  const names = await g(async () => ({ title: document.title, app: (await (await fetch('manifest.webmanifest')).json()).name }));
  ok(names.title === '幻想三國：獸靈錄' && names.app === '幻想三國：獸靈錄', '頁面標題與 PWA 名稱改為《幻想三國：獸靈錄》', JSON.stringify(names));

  console.log('== 任務與成就：紅點 ==');
  const dot0 = await g(() => ({ n: window.__game.quests.claimableCount(window.__game.store.data), dots: document.querySelectorAll('.lobby-quest .reddot').length, entries: document.querySelectorAll('.lobby-quest').length }));
  ok(dot0.entries === 2 && dot0.n === 0 && dot0.dots === 0, '主城右上與底欄各有任務入口；沒有可領取時不顯示紅點', JSON.stringify(dot0));
  await g(() => { const G = window.__game; G.store.data.jade = 99999; G.store.save(); G.sm.change('gacha'); });
  await page.waitForTimeout(200);
  await page.locator('.btn--action', { hasText: '十連' }).click();
  await page.waitForTimeout(60);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  ok(await g(() => document.querySelectorAll('.gacha-result .is-pending').length) === 0, '十連揭示時按 Enter 略過動畫');
  await g(() => window.__game.sm.change('title'));
  await page.waitForTimeout(200);
  const dot1 = await g(() => [...document.querySelectorAll('.lobby-quest .reddot')].map(e => e.textContent));
  ok(dot1.length === 2 && +dot1[0] >= 1, '完成「每日招募」後兩個入口都出現紅點（含數量）', JSON.stringify(dot1));
  await page.click('.lobby-quest--top');
  await page.waitForSelector('.quest-modal');
  const qrow = await g(() => ({ st: document.querySelector('[data-quest="d_pull"]').dataset.state, tabs: [...document.querySelectorAll('[data-qtab]')].map(t => t.dataset.qtab), reset: document.querySelector('.quest-reset').textContent }));
  ok(qrow.st === 'claimable' && qrow.tabs.join() === 'daily,achievement' && /每日重置 \d\d:\d\d:\d\d/.test(qrow.reset), '任務面板：每日／成就分頁、可領取狀態、每日重置倒數', JSON.stringify(qrow));
  await page.screenshot({ path: `${S}/v08-01-quests.png` });
  const j0 = await g(() => window.__game.store.data.jade);
  await page.click('[data-quest="d_pull"] [data-act="quest-claim"]');
  const j1 = await g(() => ({ jade: window.__game.store.data.jade, st: document.querySelector('[data-quest="d_pull"]').dataset.state, saved: JSON.parse(localStorage.getItem('sanguo_roguelite_save_v1')).quests.daily.claimed }));
  ok(j1.jade - j0 === 80 && j1.st === 'claimed' && j1.saved.includes('d_pull'), '領取後發放玉璽 +80 並寫入存檔', JSON.stringify({ d: j1.jade - j0, ...j1 }));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  const after = await g(() => ({ modal: !!document.querySelector('.quest-modal'), dots: document.querySelectorAll('.lobby-quest .reddot').length, n: window.__game.quests.claimableCount(window.__game.store.data) }));
  ok(!after.modal && after.dots === (after.n ? 2 : 0), 'Esc 關閉任務面板；紅點隨可領取數更新', JSON.stringify(after));
  const day = await g(() => { const G = window.__game; const d = G.store.data; d.quests.day = '2000-01-01'; const r = G.quests.ensure(d); return { r, claimed: d.quests.daily.claimed.length, pull: d.quests.daily.counters.pull || 0, totals: d.quests.totals.pull }; });
  ok(day.r && day.claimed === 0 && day.pull === 0 && day.totals >= 1, '換日：每日任務重置，成就累計保留', JSON.stringify(day));
  const ach = await g(() => { const G = window.__game; const d = G.store.data; G.quests.track(d, 'kills', 1200); G.quests.track(d, 'starup', 1); const rows = G.quests.list(d); const j = d.jade; const got = G.quests.claimAll(d, (rw) => { d.jade += rw.jade || 0; d.copper += rw.copper || 0; }); return { kills1k: rows.find(r => r.id === 'a_kills_1k').claimable, got, dj: d.jade - j }; });
  ok(ach.kills1k && ach.got.n >= 3 && ach.dj === ach.got.jade, '成就：累計擊破／升星達標可領，一鍵領取發放', JSON.stringify(ach));

  console.log('== 掛機收益：進度加成、上限、倒數 ==');
  const idle = await g(async () => {
    const m = await import('/src/systems/progressionSystem.js');
    const cfg = window.__game.prog.cfg;
    const recs2 = { a: { cleared: true }, b: { cleared: true } };
    const recs9 = Object.fromEntries([...Array(9)].map((_, i) => [`s${i}`, { cleared: true }]));
    return { m0: m.idleMultiplier({}, cfg).mult, m2: m.idleMultiplier(recs2, cfg).mult, m9: m.idleMultiplier(recs9, cfg).mult, base1h: m.idleIncome(0, 3600e3, cfg).copper, cap: m.idleIncome(0, 30 * 3600e3, cfg, 1.5) };
  });
  ok(idle.m0 === 1 && idle.base1h === 1200, '未通關時收益與 v0.5 相同（1 小時銅幣 1200）', JSON.stringify({ m0: idle.m0, base1h: idle.base1h }));
  ok(idle.m2 === 1.2 && idle.m9 === 1.5 && idle.cap.minutes === 720 && idle.cap.copper === 21600, '依通關數加成（每關 +10%、上限 +50%）＋ 12 小時上限防膨脹', JSON.stringify({ m2: idle.m2, m9: idle.m9, cap: idle.cap.copper }));
  await g(() => { const d = window.__game.store.data; d.records = { ...d.records, x1: { cleared: true }, x2: { cleared: true } }; d.idle.lastCollect = Date.now() - 3 * 3600e3; window.__game.sm.change('roster'); window.__game.sm.change('title'); });
  await page.click('[data-nav="idle"]');
  await page.waitForTimeout(1200);
  const im = await g(() => ({ gain: document.querySelector('.lobby-modal__gain').textContent, mult: document.querySelector('.idle-bonus').dataset.mult, cd: document.querySelector('[data-panel="idle-countdown"]').textContent }));
  ok(/銅幣 \+4,320/.test(im.gain) && im.mult === '1.2' && /距收益滿倉 0[89]:\d\d:\d\d/.test(im.cd), '掛機面板：3 小時×1.2 倍＝銅幣 4,320，顯示滿倉倒數', JSON.stringify(im));
  await page.screenshot({ path: `${S}/v08-02-idle.png` });
  await page.keyboard.press('Enter'); // 彈窗開啟時 Enter 不可誤觸「開始挑戰」
  await page.waitForTimeout(150);
  ok(await st() === 'title', '彈窗開啟時按 Enter 不會觸發底下的開始挑戰');
  await page.click('[data-act="collect-idle"]');
  await page.waitForTimeout(100);
  ok(await g(() => window.__game.store.data.quests.daily.counters.idle) === 1, '一鍵領取掛機收益並計入每日任務');

  console.log('== 編隊預設與職能覆蓋 ==');
  await page.click('[data-act="autoform"]').catch(() => {});
  await g(() => { const G = window.__game; const f = G.prog.recommendFormation(G.store.data.roster.cards, 5); G.store.data.formation = { ...G.store.data.formation, ...f }; G.store.save(); G.sm.change('formation'); });
  await page.waitForTimeout(300);
  const teamA = await g(() => [...window.__game.store.data.formation.uids]);
  await page.click('.preset[data-preset="0"] [data-act="preset-save"]');
  // 換成另一組 3 人再存到預設二
  await g(() => { const G = window.__game; const all = G.store.data.roster.cards.map(c => c.uid); const used = new Set(G.store.data.formation.uids); const rest = all.filter(u => !used.has(u)); return rest; });
  await page.click('.formation-slot .btn--x >> nth=0');
  await page.click('.formation-slot .btn--x >> nth=0');
  await page.waitForTimeout(100);
  const cover = await g(() => ({ on: document.querySelectorAll('.role-cover__i[data-on="true"]').length, all: document.querySelectorAll('.role-cover__i').length, label: document.querySelector('.role-cover__label').textContent, roles: new Set(window.__game.store.data.formation.uids.map(u => window.__game.charById.get(window.__game.store.card(u).heroId).role)).size, bonds: document.querySelectorAll('.bond-list > *').length }));
  ok(cover.all === 5 && cover.on === cover.roles && cover.label === `職能 ${cover.roles}/5` && cover.bonds >= 1, '五職能（猛將／虎衛／謀士／奇佐／醫官）覆蓋狀況＋陣營羈絆即時顯示', JSON.stringify(cover));
  await page.click('.preset[data-preset="1"] [data-act="preset-save"]');
  const teamB = await g(() => [...window.__game.store.data.formation.uids]);
  await page.click('.preset[data-preset="0"] [data-act="preset-load"]');
  await page.waitForTimeout(100);
  const sw = await g(() => ({ uids: window.__game.store.data.formation.uids, cur: document.querySelector('.preset.is-current')?.dataset.preset, saved: JSON.parse(localStorage.getItem('sanguo_roguelite_save_v1')).teamPresets.filter(Boolean).length }));
  ok(teamB.length === 3 && JSON.stringify(sw.uids) === JSON.stringify(teamA) && sw.cur === '0' && sw.saved === 2, '3 組預設：儲存兩組後一鍵切回預設一（寫入存檔）', JSON.stringify({ teamA, teamB, ...sw }));
  await page.screenshot({ path: `${S}/v08-03-presets.png` });
  await page.click('.preset[data-preset="1"] [data-act="preset-load"]');
  ok(JSON.stringify(await g(() => window.__game.store.data.formation.uids)) === JSON.stringify(teamB), '再一鍵切到預設二');
  await page.click('.preset[data-preset="0"] [data-act="preset-load"]');

  console.log('== 戰鬥：快捷鍵、暫停統計 ==');
  await page.click('.panel--formation .actions .btn--primary');
  await page.waitForTimeout(300);
  const pickDraft = async () => { for (let i = 0; i < 4; i++) { if (await st() === 'levelup_draft') { await page.click('.draft-card >> nth=0'); await page.waitForTimeout(100); } } };
  await g(() => { const c = window.__game.combat; c.xp = c.xpNext; });
  await page.waitForTimeout(300);
  await pickDraft();
  await g(() => { const c = window.__game.combat; c.setAutoCast(false); c.heroes.forEach(h => { h.skillT = 0; h.rest = 0; }); });
  const k0 = await g(() => ({ casts: window.__game.combat.heroes[0].casts, speed: window.__game.combat.speed, auto: window.__game.combat.autoCast }));
  await page.keyboard.press('1');
  await page.keyboard.press('KeyS');
  await page.keyboard.press('KeyA');
  await page.waitForTimeout(100);
  const k1 = await g(() => ({ casts: window.__game.combat.heroes[0].casts, speed: window.__game.combat.speed, auto: window.__game.combat.autoCast }));
  ok(k1.casts === k0.casts + 1 && k1.speed !== k0.speed && k1.auto !== k0.auto, '快捷鍵：1 放招、S 倍速、A 自動放招', JSON.stringify({ k0, k1 }));
  await page.keyboard.press('KeyS');
  await g(() => { const c = window.__game.combat; c.setAutoCast(true); c.heroes.forEach((h, i) => { h.skillT = 0; h.rest = 0; c.castManual(i); }); });
  for (let i = 0; i < 40; i++) { // 等到實際打出傷害（升級抽卡時自動選第一張）
    await pickDraft();
    if (await g(() => window.__game.combat.getSummary().team.some(t => t.damage > 0))) break;
    await page.waitForTimeout(250);
  }
  await pickDraft();
  await page.keyboard.press('Space');
  await page.waitForTimeout(150);
  const pz = await g(() => {
    const p = document.querySelector('.bhud-pause--panel');
    const charts = [...p.querySelectorAll('.rr-chart')].map(c => ({ m: c.dataset.metric, rows: c.querySelectorAll('.rr-row').length, sum: [...c.querySelectorAll('.rr-row')].reduce((a, r) => a + +r.dataset.pct, 0) }));
    return { paused: window.__game.combat.paused, visible: !p.hidden, charts, build: p.querySelectorAll('[data-panel="run-build"] .chip').length, groups: [...p.querySelectorAll('.rr-build__label')].map(e => e.textContent) };
  });
  const dmg = pz.charts.find(c => c.m === 'damage');
  ok(pz.paused && pz.visible && pz.charts.map(c => c.m).join() === 'damage,heal,taken' && dmg.rows === 5 && Math.abs(dmg.sum - 100) < 1, 'Space 暫停：顯示傷害／治療／承傷占比長條圖（合計 100%）', JSON.stringify(pz.charts));
  ok(pz.build >= 1 && /兵法/.test(pz.groups[0]) && /錦囊/.test(pz.groups[1]), '暫停面板列出本局兵法／錦囊組合', JSON.stringify(pz.groups));
  await page.screenshot({ path: `${S}/v08-04-pause.png` });
  await page.keyboard.press('Space');
  ok(await g(() => !window.__game.combat.paused), '再按 Space 繼續');

  console.log('== 結算：統計、報告、一鍵重試同關 ==');
  const stage0 = await g(() => window.__game.combat.stage.id);
  await g(() => { window.__game.combat.outcome = 'defeat'; });
  await page.waitForTimeout(400);
  const rs = await g(() => ({ st: window.__game.sm.currentName, rep: !!document.querySelector('.panel--result [data-panel="run-report"]'), compact: document.querySelector('.panel--result .run-report').classList.contains('run-report--compact'), btns: [...document.querySelectorAll('.panel--result .actions button')].map(b => b.dataset.act || b.textContent) }));
  ok(rs.st === 'result' && rs.rep && rs.compact && rs.btns.includes('retry-same') && rs.btns.includes('show-report'), '結算：戰況統計長條圖＋「檢視本局傷害報告」＋「一鍵重試同關卡」', JSON.stringify(rs));
  await page.click('[data-act="show-report"]');
  const full = await g(() => ({ compact: document.querySelector('.panel--result .run-report').classList.contains('run-report--compact'), vals: document.querySelectorAll('.panel--result .rr-val').length, exp: document.querySelector('[data-act="show-report"]').getAttribute('aria-expanded') }));
  ok(!full.compact && full.vals >= 15 && full.exp === 'true', '檢視傷害報告：展開每位武將的數值與百分比', JSON.stringify(full));
  await page.screenshot({ path: `${S}/v08-05-result.png` });
  const before = await g(() => window.__game.lastRun.team.map(t => t.card.uid));
  await page.click('[data-act="retry-same"]');
  await page.waitForTimeout(300);
  const rt = await g(() => ({ st: window.__game.sm.currentName, stage: window.__game.combat.stage.id, team: window.__game.lastRun.team.map(t => t.card.uid), time: window.__game.combat.time }));
  ok(['battle', 'levelup_draft'].includes(rt.st) && rt.stage === stage0 && JSON.stringify(rt.team) === JSON.stringify(before) && rt.time < 2, '一鍵重試：同關卡、同隊伍直接重開', JSON.stringify(rt));
  await g(() => { window.__game.combat.outcome = 'defeat'; });
  await page.waitForTimeout(400);
  await g(() => window.__game.sm.change('title'));

  console.log('== 圖鑑：收集進度與陣營頁籤、獸靈錄 ==');
  await page.click('[data-nav="codex"]');
  await page.waitForTimeout(300);
  const cx = await g(() => {
    const p = document.querySelector('.codex-progress');
    const owned = new Set(window.__game.store.data.roster.cards.map(c => c.heroId)).size;
    return { have: +p.dataset.have, total: +p.dataset.total, label: p.querySelector('.codex-progress__label').textContent, owned, ticks: p.querySelectorAll('[data-milestone]').length, tabs: [...document.querySelectorAll('[data-faction]')].map(t => t.dataset.faction), n: document.querySelectorAll('.hall-card').length };
  });
  ok(cx.total === 48 && cx.have === cx.owned && cx.label === `已解鎖 ${cx.owned}/48` && cx.ticks === 4, '圖鑑收集進度條「已解鎖 X/48」＋ 12／24／36／48 里程碑', JSON.stringify(cx));
  ok(cx.tabs.join() === 'all,shu,wei,wu,qun' && cx.n === 48, '陣營頁籤：全部／蜀／魏／吳／群', cx.tabs.join());
  await page.click('[data-faction="wei"]');
  await page.waitForTimeout(150);
  const wei = await g(() => { const cards = [...document.querySelectorAll('.hall-card')]; return { n: cards.length, allWei: cards.every(c => window.__game.charById.get(c.dataset.hero)?.faction === 'wei') }; });
  ok(wei.n === 12 && wei.allWei, '切到「魏」只列 12 位魏國武將', JSON.stringify(wei));
  await page.screenshot({ path: `${S}/v08-06-codex.png` });
  await page.click('[data-tab="heroes"]');
  await page.click('.hall-card >> nth=0');
  await page.waitForTimeout(200);
  const lore0 = await g(() => { const L = document.querySelector('[data-panel="lore"]'); return L ? [...L.querySelectorAll('[data-field]')].map(e => e.dataset.field + ':' + (e.classList.contains('is-empty') || !!e.querySelector('.is-empty'))) : null; });
  ok(lore0 && lore0.length === 4 && lore0.every(x => x.endsWith('true')), '武將詳情預留「獸靈物種／階級／小傳／專屬台詞」（未填顯示待補）', JSON.stringify(lore0));

  // 填入文字後自動顯示（攔截 data/lore.json）
  const ctx2 = await b.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  const p2 = await ctx2.newPage();
  wire(p2, errors, 'lore');
  await p2.route('**/data/lore.json', async (route) => {
    const res = await route.fetch(); const j = await res.json();
    for (const id of Object.keys(j.heroes)) Object.assign(j.heroes[id], { beast: '青鸞', rank: '天階', bio: '測試小傳。', quotes: ['測試台詞'] });
    route.fulfill({ response: res, json: j });
  });
  await p2.goto(URL);
  await p2.waitForFunction(() => window.__game);
  await p2.evaluate(() => window.__game.sm.change('roster'));
  await p2.click('.hall-card >> nth=0');
  await p2.waitForTimeout(200);
  const lore1 = await p2.evaluate(() => document.querySelector('[data-panel="lore"]').textContent);
  ok(/青鸞/.test(lore1) && /天階/.test(lore1) && /測試小傳/.test(lore1) && /測試台詞/.test(lore1), '在 data/lore.json 填入文字即顯示（不改程式、不影響戰鬥）', lore1.slice(0, 40));
  await ctx2.close();

  console.log('== 存檔匯出／匯入 ==');
  await g(() => window.__game.sm.change('title'));
  await page.waitForTimeout(200);
  await page.click('[data-act="settings"]');
  await page.click('[data-act="save-export"]');
  const code = await g(() => document.querySelector('.save-io__text').value);
  ok(/^SGR2:[A-Za-z0-9+/=]+$/.test(code), '匯出存檔：產生 Base64 代碼（可一鍵複製）', `${code.length} 字元`);
  await page.screenshot({ path: `${S}/v08-07-export.png` });
  await page.click('[data-act="save-import"]');
  await page.fill('.save-io__text', 'SGR2:not-valid');
  await page.click('[data-act="save-validate"]');
  const bad = await g(() => ({ msg: document.querySelector('.save-io__hint').textContent, confirm: !!document.querySelector('[data-panel="save-confirm"]') }));
  await page.fill('.save-io__text', JSON.stringify({ version: 2, jade: -5, roster: { cards: [] } }));
  await page.click('[data-act="save-validate"]');
  const bad2 = await g(() => document.querySelector('.save-io__hint').textContent);
  ok(/無法解讀/.test(bad.msg) && !bad.confirm && /貨幣數值異常/.test(bad2), '匯入格式校驗：亂碼與異常數值都會被擋下', JSON.stringify({ bad: bad.msg, bad2 }));
  const modCode = await g(() => { const d = JSON.parse(JSON.stringify(window.__game.store.data)); d.jade = 12345; d.player.level = 7; const bytes = new TextEncoder().encode(JSON.stringify(d)); let s = ''; bytes.forEach(x => (s += String.fromCharCode(x))); return 'SGR2:' + btoa(s); });
  await page.fill('.save-io__text', modCode);
  await page.click('[data-act="save-validate"]');
  const cf = await g(() => document.querySelector('[data-panel="save-confirm"]')?.textContent || '');
  ok(/確定要覆蓋/.test(cf) && /玉璽 12,345/.test(cf) && /主公 Lv 7/.test(cf), '通過校驗後跳出確認視窗（顯示匯入內容摘要）', cf.slice(0, 60));
  await page.screenshot({ path: `${S}/v08-08-import-confirm.png` });
  const oldJade = await g(() => window.__game.store.data.jade);
  await Promise.all([page.waitForEvent('load'), page.click('[data-act="save-import-confirm"]')]);
  await boot();
  const imp = await g(() => ({ jade: window.__game.store.data.jade, lv: window.__game.store.data.player.level, backup: JSON.parse(localStorage.getItem('sanguo_roguelite_save_backup') || 'null')?.jade }));
  ok(imp.jade === 12345 && imp.lv === 7 && imp.backup === oldJade, '確認匯入後重新載入生效；舊存檔自動備份', JSON.stringify(imp));

  console.log('== 彈窗 Esc ==');
  await page.click('[data-act="settings"]');
  await page.keyboard.press('Escape');
  const esc1 = await g(() => !document.querySelector('.settings-modal'));
  await page.click('[data-nav="idle"]');
  await page.keyboard.press('Escape');
  const esc2 = await g(() => !document.querySelector('.lobby-modal'));
  ok(esc1 && esc2, '設定、掛機、任務彈窗皆可按 Esc 關閉', JSON.stringify({ esc1, esc2 }));

  console.log('== 響應式與觸控 ==');
  const PROBE = () => {
    const vw = innerWidth;
    const btns = [...document.querySelectorAll('button, input[type=range]')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden'; });
    const small = btns.filter(b => { const r = b.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map(b => `${b.className.split(' ')[0]}:${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`);
    const over = [...document.querySelectorAll('#screen *, .bhud *')].filter(e => { const r = e.getBoundingClientRect(); if (!r.width) return false; let p = e.parentElement; while (p) { const o = getComputedStyle(p).overflowX; if (o !== 'visible') { const pr = p.getBoundingClientRect(); if (pr.right <= vw + 1 && pr.left >= -1) return false; } p = p.parentElement; } return r.right > vw + 1 || r.left < -1; });
    return { sw: document.documentElement.scrollWidth - vw, small: small.slice(0, 6), nSmall: small.length, over: over.length };
  };
  for (const [name, opt, touch] of [['手機直式 390×844', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, true], ['手機橫式 844×390', { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }, true], ['桌機 1280×720', { viewport: { width: 1280, height: 720 } }, false]]) {
    const c2 = await b.newContext(opt); const m = await c2.newPage();
    wire(m, errors, name);
    await m.goto(URL);
    await m.waitForFunction(() => window.__game);
    await m.evaluate(() => { const G = window.__game; G.store.data.jade = 9999; const f = G.prog.recommendFormation(G.store.data.roster.cards, 5); G.store.data.formation = { ...G.store.data.formation, ...f }; G.store.save(); G.sm.change('roster'); G.sm.change('title'); });
    const res = {};
    const steps = [
      ['主城', async () => {}],
      ['任務', async () => m.click('.lobby-quest >> nth=0')],
      ['設定', async () => { await m.keyboard.press('Escape'); await m.click('[data-act="settings"]'); }],
      ['編隊', async () => { await m.keyboard.press('Escape'); await m.evaluate(() => window.__game.sm.change('formation')); }],
      ['圖鑑', async () => m.evaluate(() => { window.__game.sm.change('title'); window.__game.sm.change('roster'); document.querySelector('[data-tab="codex"]').click(); })],
      ['招募', async () => m.evaluate(() => { window.__game.sm.change('title'); window.__game.sm.change('gacha'); })],
      ['戰鬥', async () => { await m.evaluate(() => { window.__game.sm.change('title'); window.__game.sm.change('formation'); }); await m.click('.panel--formation .actions .btn--primary'); await m.waitForTimeout(500); }],
      ['結算', async () => { await m.evaluate(() => { window.__game.combat.outcome = 'defeat'; }); await m.waitForTimeout(400); }],
    ];
    for (const [k, fn] of steps) { await fn(); await m.waitForTimeout(200); res[k] = await m.evaluate(PROBE); }
    const bad = Object.entries(res).filter(([, r]) => r.sw > 0 || r.over > 0).map(([k]) => k);
    ok(bad.length === 0, `${name}：8 個畫面皆無水平溢出`, bad.join(','));
    if (touch) {
      const smallAt = Object.entries(res).filter(([, r]) => r.nSmall > 0).map(([k, r]) => `${k}:${r.small.join('/')}`);
      ok(smallAt.length === 0, `${name}：所有按鈕觸控區 ≥ 44px`, smallAt.join(' | '));
    }
    await m.screenshot({ path: `${S}/v08-09-${name.split(' ')[0]}-result.png` });
    await c2.close();
  }

  ok(errors.length === 0, '全程 0 JS 錯誤', errors.join(' | '));
  console.log(`\n結果：${pass} 通過、${fail} 失敗`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
