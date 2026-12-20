// v0.5.0 自動化驗證：主城大廳／副本矩陣／武將總覽與詳情／共鳴與養成純函式／掛機／存檔 v1→v2。
// 用法：先在 sanguo-roguelite/ 跑 `python3 -m http.server 8765`，再 `node tools/tests/v05_acceptance.cjs [截圖資料夾]`
const { chromium } = require('playwright');
const fs = require('fs');

const URL = 'http://localhost:8765/';
const S = process.argv[2] || 'v05-shots';
fs.mkdirSync(S, { recursive: true });

let pass = 0, fail = 0;
const ok = (cond, name, info = '') => { cond ? pass++ : fail++; console.log(`  ${cond ? 'PASS' : 'FAIL'} ${name} ${info}`); };

(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1280, height: 760 } });
  const errors = [];
  const watch = (p, tag) => {
    p.on('pageerror', e => errors.push(`${tag} pageerror: ` + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${tag} console: ` + m.text()); });
  };
  watch(page, 'desk');
  const g = (fn, arg) => page.evaluate(fn, arg);
  const st = () => g(() => window.__game.sm.currentName);
  await page.goto(URL);
  await page.waitForFunction(() => window.__game);

  console.log('== 純函式：共鳴／等級／花費／掛機 ==');
  const pure = await g(async () => {
    const m = await import('/src/systems/progressionSystem.js');
    const cfg = await (await fetch('/data/progression.json')).json();
    const mk = (lvs) => lvs.map((level, i) => ({ uid: i + 1, level, stars: 1 }));
    return {
      r4: m.computeResonance(mk([10, 9, 8, 7]), 5),
      r6: m.computeResonance(mk([30, 25, 20, 18, 12, 5]), 5),
      eff: [m.effectiveLevel({ level: 5 }, { active: true, level: 12 }), m.effectiveLevel({ level: 5 }, { active: false, level: 12 }), m.effectiveLevel({ level: 20 }, { active: true, level: 12 })],
      cap: [m.levelCap({ stars: 1 }, cfg), m.levelCap({ stars: 5 }, cfg)],
      cost: [m.levelUpCost(1, cfg), m.levelUpCost(2, cfg), m.totalSpent(3, cfg)],
      idle1h: m.idleIncome(0, 60 * 60000, cfg),
      idle20h: m.idleIncome(0, 20 * 3600000, cfg),
      exp: [m.playerExpToNext(1, cfg), m.playerExpToNext(3, cfg)],
    };
  });
  ok(!pure.r4.active && pure.r4.need === 1 && pure.r4.level === 0, '共鳴：武將不足 5 位時未啟動並顯示還差幾位', JSON.stringify({ a: pure.r4.active, need: pure.r4.need }));
  ok(pure.r6.active && pure.r6.level === 12, '共鳴：取前 5 高等級武將中的最低等級（30/25/20/18/12/5 → 12）', String(pure.r6.level));
  ok(pure.eff.join() === '12,5,20', '共鳴預留計算：effectiveLevel = max(自身, 共鳴)；未啟動用自身', pure.eff.join());
  ok(pure.cap.join() === '30,70', '等級上限 = 20 + 10×星數（1★=30、5★=70）', pure.cap.join());
  ok(pure.cost.join() === '120,134,254', '升級花費 120×1.12^(Lv-1)、累計花費', pure.cost.join());
  ok(pure.idle1h.copper === 1200 && pure.idle1h.jade === 12 && !pure.idle1h.capped, '掛機 1 小時：銅幣 1200、玉璽 12', JSON.stringify(pure.idle1h));
  ok(pure.idle20h.capped && pure.idle20h.copper === 14400 && pure.idle20h.minutes === 720, '掛機上限 12 小時', JSON.stringify(pure.idle20h));
  ok(pure.exp.join() === '100,220', '主公升級經驗 100 + 60×(Lv-1)', pure.exp.join());

  console.log('== 等級成長不影響 Lv1 平衡 ==');
  const grow = await g(async () => {
    const { buildHeroStats } = await import('/src/systems/bondSystem.js');
    const G = window.__game; const hero = G.charById.get('shu_guanyu');
    const roles = await (await fetch('/data/roles.json')).json(); const battle = await (await fetch('/data/battle.json')).json();
    const chars = await (await fetch('/data/characters.json')).json();
    const mk = (level, growthPerLevel) => buildHeroStats({ card: { stars: 1, level, appearanceStage: 0 }, hero, role: roles.roles[hero.role], rarityScale: chars.rarityScale, battle, isLeader: false, growthPerLevel });
    const base = mk(1, 0), lv1 = mk(1, 0.04), lv11 = mk(11, 0.04);
    return { same: base.maxHp === lv1.maxHp && base.damage === lv1.damage, ratio: +(lv11.maxHp / lv1.maxHp).toFixed(2) };
  });
  ok(grow.same, 'Lv1 數值與 v0.3 完全相同（平衡模擬結果不變）');
  ok(grow.ratio === 1.4, 'Lv11 生命 ×1.40（每級 +4%）', String(grow.ratio));

  console.log('== 模組 1：主城大廳 ==');
  ok(await st() === 'title' && await page.locator('.lobby').isVisible(), '開機進入主城大廳（取代舊標題頁）');
  const nav = await g(() => ({
    side: [...document.querySelectorAll('.lobby-side .lobby-nav')].map(b => b.dataset.nav + (b.classList.contains('is-soon') ? '*' : '')),
    bottom: [...document.querySelectorAll('.lobby-bottom .lobby-nav')].map(b => b.dataset.nav + (b.classList.contains('is-soon') ? '*' : '')),
  }));
  ok(nav.side.join() === 'heroes,gacha,codex,idle,rank*,friends*,mail*', '左側導覽：武將／招募／圖鑑／掛機（開放）＋排行榜／好友／信件（即將開放）', nav.side.join());
  ok(nav.bottom.join() === 'formation,starup,guild*,market*,home*', '底部導覽：編隊／升星（開放）＋幫會／坊市／家園（即將開放）', nav.bottom.join());
  ok(await page.locator('.lobby-start[data-act="start"]').isVisible() && await page.locator('[data-nav="gacha-card"]').isVisible() && await page.locator('[data-nav="modes-card"]').isVisible(), '右側：開始挑戰大卡＋招募／歷練快捷卡');
  ok(await page.locator('.lobby-title-slot').isVisible(), '左上稱號欄位（預留）');
  await page.screenshot({ path: S + '/v05-00-lobby-empty.png' });
  await page.click('[data-act="autoform"]');
  const lob = await g(() => { const G = window.__game; const d = G.store.data; const cards = d.formation.uids.map(u => G.store.card(u));
    return { n: d.formation.uids.length, ui: Number(document.querySelector('.lobby-power').dataset.power), calc: G.prog.teamPower(cards, d.formation.leaderUid), heroes: document.querySelectorAll('.lobby-hero').length, rings: document.querySelectorAll('.lobby-hero__ring').length, leader: document.querySelectorAll('.lobby-hero.is-leader').length }; });
  ok(lob.n === 5 && lob.heroes === 5 && lob.rings === 5 && lob.leader === 1, '一鍵推薦編隊：中央 5 位上陣武將＋陣營光圈、唯一主帥', JSON.stringify(lob));
  ok(lob.ui > 0 && lob.ui === lob.calc, '總戰力 = 目前編隊 teamPower', `${lob.ui}`);
  await page.click('[data-nav="rank"]');
  const t1 = await page.locator('.toast.is-show').innerText().catch(() => '');
  ok(/即將開放/.test(t1) && await st() === 'title', '未開放功能點擊只提示「即將開放」，不切換畫面', t1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: S + '/v05-01-lobby.png' });

  console.log('== 掛機收益 ==');
  const idle0 = await g(() => { const d = window.__game.store.data; d.idle.lastCollect = Date.now() - 60 * 60000; return { c: d.copper, j: d.jade }; });
  await page.click('[data-nav="heroes"]'); await page.click('[data-act="back"]'); // 重繪主城以更新紅點
  ok(await page.locator('[data-nav="idle"] .lobby-nav__dot').count() === 1, '有可收取收益時掛機按鈕出現紅點');
  await page.click('[data-nav="idle"]');
  await page.click('[data-act="collect-idle"]');
  const idle1 = await g(() => { const d = window.__game.store.data; return { c: d.copper, j: d.jade, last: Date.now() - d.idle.lastCollect }; });
  ok(idle1.c - idle0.c === 1200 && idle1.j - idle0.j === 12 && idle1.last < 5000, '收取 1 小時：銅幣 +1200、玉璽 +12，計時歸零', JSON.stringify({ dc: idle1.c - idle0.c, dj: idle1.j - idle0.j }));

  console.log('== 模組 2：副本矩陣（斜切海報） ==');
  await page.click('.lobby-start');
  ok(await st() === 'modes', '開始挑戰 → 副本選單');
  const tabs = await g(() => [...document.querySelectorAll('.modes-tab')].map(t => t.dataset.tab + (t.classList.contains('is-soon') ? '*' : '')));
  ok(tabs.join() === 'lilian,yanwu*,mijing*', '左側分頁：歷練（開放）／演武／秘境（預留）', tabs.join());
  const posters = await g(() => [...document.querySelectorAll('.poster')].map(p => ({ stage: p.dataset.stage, clip: getComputedStyle(p).clipPath, bg: !!p.querySelector('.poster__bg').style.backgroundImage, rw: p.querySelectorAll('.rw').length, title: p.querySelector('.poster__title').innerText })));
  ok(posters.length === 4 && posters.every(p => p.stage), '歷練：4 張海報對應既有 4 關', posters.map(p => p.stage).join(','));
  ok(posters.every(p => /polygon/.test(p.clip) && p.bg), '海報為斜切（clip-path polygon）＋關卡底圖', posters[0].clip);
  ok(posters.every(p => p.rw === 3 && p.title), '文字與獎勵圖示列（玉／銅／經）皆由前端疊上');
  await page.screenshot({ path: S + '/v05-02-modes.png' });
  await page.click('[data-tab="yanwu"]');
  const soon = await g(() => [...document.querySelectorAll('.poster')].map(p => p.classList.contains('is-soon')));
  ok(soon.length === 3 && soon.every(Boolean), '演武：3 張即將開放', String(soon.length));
  await page.click('.poster >> nth=0');
  ok(/即將開放/.test(await page.locator('.toast').innerText()) && await st() === 'modes', '點即將開放海報只提示');
  await page.click('[data-tab="lilian"]');

  console.log('== 出戰 → 結算獎勵 → 紀錄 ==');
  const before = await g(() => { const d = window.__game.store.data; return { j: d.jade, c: d.copper, lv: d.player.level, exp: d.player.exp }; });
  await page.click('.poster[data-stage="stage_wei_guandu"]');
  ok(await st() === 'battle' && await g(() => window.__game.combat.stage.id) === 'stage_wei_guandu', '點海報：隊伍已滿足時直接出戰該關');
  await g(() => { const c = window.__game.combat; c.time = c.stage.bossAt - 0.05; });
  await page.waitForTimeout(300);
  await g(() => { const c = window.__game.combat; if (c.boss) c._damage(c.heroes[0], c.boss, 1e8, 0, 0); });
  for (let i = 0; i < 20 && (await st()) !== 'result'; i++) { if ((await st()) === 'levelup_draft') await page.click('.draft-card >> nth=0'); await page.waitForTimeout(150); }
  const after = await g(() => { const d = window.__game.store.data; return { j: d.jade, c: d.copper, lv: d.player.level, exp: d.player.exp, rec: d.records.stage_wei_guandu }; });
  ok(after.j - before.j === 528 && after.c - before.c === 1650, '官渡勝利獎勵：玉璽 +528、銅幣 +1650（×1.1）', JSON.stringify({ dj: after.j - before.j, dc: after.c - before.c }));
  ok(after.lv === before.lv + 1 && after.exp === before.exp + 132 - 100, '主公經驗 +132 → 升到 Lv 2', JSON.stringify({ lv: after.lv, exp: after.exp }));
  ok(after.rec && after.rec.cleared && after.rec.clears === 1 && after.rec.plays === 1, '關卡紀錄：已通關、次數 1', JSON.stringify(after.rec));
  const rwChips = await page.locator('.result-rewards .rw').count();
  ok(rwChips === 3 && await page.locator('.result-rewards >> text=新紀錄').count() === 1, '結算畫面顯示獎勵圖示＋新紀錄');
  ok(await page.locator('.panel--result >> text=回主城').count() === 1 && await page.locator('.panel--result >> text=返回副本').count() === 1, '結算按鈕：回主城／返回副本／再戰');
  await page.screenshot({ path: S + '/v05-03-result.png' });
  await page.click('text=返回副本');
  ok(await st() === 'modes' && /已通關/.test(await page.locator('.poster[data-stage="stage_wei_guandu"] .poster__rec').innerText()), '返回副本：海報顯示已通關紀錄');
  await page.click('text=返回主城');
  ok(/最佳：通關/.test(await page.locator('.lobby-start__rec').innerText()), '主城開始挑戰卡顯示最佳紀錄（目前選中的關）');

  console.log('== 模組 3：武將總覽 ==');
  await page.click('[data-nav="heroes"]');
  ok(await st() === 'roster' && await page.locator('.hall').isVisible(), '武將 → 武將總覽');
  const hall = await g(() => ({ tabs: [...document.querySelectorAll('.hall-tab')].map(t => t.dataset.tab + (t.classList.contains('is-soon') ? '*' : '')),
    cards: document.querySelectorAll('.hall-card').length, owned: window.__game.store.data.roster.cards.length,
    tagged: document.querySelectorAll('.hall-card__tag:not(.hall-card__tag--soft)').length,
    hasParts: [...document.querySelectorAll('.hall-card')].every(c => c.querySelector('.rarity') && c.querySelector('.hall-card__role') && c.querySelector('.hall-card__stars') && /Lv/.test(c.innerText)),
    res: document.querySelector('.hall-res').innerText }));
  ok(hall.tabs.join() === 'heroes,codex,presets*,quick,dismiss*', '左側分頁：武將／圖鑑／隊伍預設＊／快捷升星／遣散＊', hall.tabs.join());
  ok(hall.cards === hall.owned && hall.hasParts, '卡片：稀有度、職能圖示、等級、星數', `${hall.cards}/${hall.owned}`);
  ok(hall.tagged === 5, '上陣中 5 張標示「上陣」', String(hall.tagged));
  ok(/共鳴/.test(hall.res), '標頭顯示武將共鳴狀態', hall.res);
  await page.screenshot({ path: S + '/v05-04-hall.png' });
  const filt = await g(async () => { document.querySelector('.hall-filter[data-role="vanguard"]').click(); await new Promise(r => setTimeout(r, 50));
    const G = window.__game; const ids = [...document.querySelectorAll('.hall-card')].map(c => c.dataset.hero);
    const out = { n: ids.length, allV: ids.every(id => G.charById.get(id).role === 'vanguard') };
    document.querySelector('.hall-filter[data-role="all"]').click(); return out; });
  ok(filt.n > 0 && filt.allV, '底部職能篩選（猛將）只顯示猛將', JSON.stringify(filt));
  await page.click('[data-tab="codex"]');
  const codex = await g(() => ({ n: document.querySelectorAll('.hall-card').length, dim: document.querySelectorAll('.hall-card.is-dim').length, sum: document.querySelector('.hall-codex-sum').innerText }));
  ok(codex.n === 48 && codex.dim > 0 && /已收集 \d+／48$/.test(codex.sum), '圖鑑：48 位全列，未擁有變暗、收集數以 48 計', JSON.stringify(codex));
  await page.click('[data-tab="presets"]');
  ok(/即將開放/.test(await page.locator('.toast').innerText()), '隊伍預設：即將開放');
  await page.click('[data-tab="heroes"]');

  console.log('== 模組 4：武將詳情 ==');
  const uid = await g(() => window.__game.store.data.formation.leaderUid);
  await page.click(`.hall-card[data-uid="${uid}"]`);
  const subs = await g(() => [...document.querySelectorAll('.hd-sub')].map(t => t.dataset.sub + (t.classList.contains('is-soon') ? '*' : '')));
  ok(subs.join() === 'hero,star,equips*,fate*,ultimate*,beast*,outfit*', '右側子分頁：武將／升星（開放）＋裝備／命格／絕技／聖獸／錦衣（預留）', subs.join());
  ok(await page.locator('.hd-stat[data-stat="atk"]').count() === 1 && await page.locator('.hd-stat[data-stat="hp"]').count() === 1 && await page.locator('.hd-stat[data-stat="def"]').count() === 1 && await page.locator('.hd-skill').count() === 3, '中間：攻擊／生命／防禦＋3 技能欄（招式／覺醒／天賦）');
  ok(await page.locator('.hd-team .hd-team__m').count() === 5 && await page.locator('[data-act="prev"]').count() === 1 && await page.locator('[data-act="reset"]').count() === 1, '左側：立繪、前後切換、重置、底部 5 人隊伍列');
  const lv0 = await g((u) => { const G = window.__game; const c = G.store.card(u); return { lv: c.level, copper: G.store.data.copper, hp: G.prog.statsOf(c).hp, p: Number(document.querySelector('.hd-power').dataset.power) }; }, uid);
  await page.click('[data-act="levelup5"]');
  const lv1 = await g((u) => { const G = window.__game; const c = G.store.card(u); return { lv: c.level, copper: G.store.data.copper, hp: G.prog.statsOf(c).hp, p: Number(document.querySelector('.hd-power').dataset.power), ui: document.querySelector('.hd-stat[data-stat="hp"] b').innerText }; }, uid);
  ok(lv1.lv === lv0.lv + 5 && lv0.copper - lv1.copper === 120 + 134 + 151 + 169 + 189, '升 5 級：等級 +5、銅幣依公式扣除', JSON.stringify({ lv: lv1.lv, spent: lv0.copper - lv1.copper }));
  ok(lv1.hp > lv0.hp && lv1.p > lv0.p, '升級後生命與戰力上升（畫面同步）', `${lv0.p}→${lv1.p}`);
  await page.screenshot({ path: S + '/v05-05-detail.png' });
  page.once('dialog', d => d.accept());
  await page.click('[data-act="reset"]');
  const rs = await g((u) => { const G = window.__game; return { lv: G.store.card(u).level, copper: G.store.data.copper }; }, uid);
  ok(rs.lv === 1 && rs.copper - lv1.copper === Math.floor(763 * 0.8), '重置：回 Lv1，返還 80% 銅幣', JSON.stringify({ refund: rs.copper - lv1.copper }));
  const capT = await g((u) => { const G = window.__game; const c = G.store.card(u); c.level = 30; const r = G.prog.levelUp(G.store.data, c, 1); c.level = 1; return r; }, uid);
  ok(!capT.ok && capT.reason === 'level_cap', '1★ 等級上限 30 擋下升級', capT.message);
  const poor = await g((u) => { const G = window.__game; const d = G.store.data; const keep = d.copper; d.copper = 10; const r = G.prog.levelUp(d, G.store.card(u), 1); d.copper = keep; return r; }, uid);
  ok(!poor.ok && poor.reason === 'insufficient_copper', '銅幣不足擋下升級', poor.message);
  await page.click('[data-sub="equips"]');
  const eq = await g((u) => ({ soon: !!document.querySelector('.hd-soon'), field: window.__game.store.card(u).equips === null && 'equips' in window.__game.store.card(u) }), uid);
  ok(eq.soon && eq.field, '裝備分頁顯示即將開放，存檔已有 card.equips 預留欄位');
  await page.click('[data-sub="star"]');
  ok(await page.locator('[data-act="starup"]').count() === 1 && await page.locator('.starup-msg').count() === 1, '升星分頁沿用 starUpSystem（含鎖定保護訊息）');
  const nm0 = await page.locator('.hd-name').innerText();
  await page.click('[data-act="next"]');
  const nm1 = await page.locator('.hd-name').innerText();
  await page.click('[data-act="prev"]');
  const nm2 = await page.locator('.hd-name').innerText();
  ok(nm0 !== nm1 && nm0 === nm2, '左側前後箭頭切換武將', `${nm0.split('\n')[0]} → ${nm1.split('\n')[0]} → ${nm2.split('\n')[0]}`);

  console.log('== 存檔 v1 → v2 升級 ==');
  await g(() => { localStorage.setItem('sanguo_roguelite_save_v1', JSON.stringify({ version: 1, jade: 777, roster: { cards: [{ uid: 1, heroId: 'shu_guanyu', stars: 2, locked: true, appearanceStage: 0 }], nextUid: 2 }, gacha: null, formation: { uids: [1], leaderUid: 1, stageId: null }, settings: { speed: 2, autoCast: false } })); });
  await page.reload(); await page.waitForFunction(() => window.__game);
  const mig = await g(() => { const d = window.__game.store.data; const c = d.roster.cards[0]; return { v: d.version, jade: d.jade, copper: d.copper, lv: c.level, stars: c.stars, locked: c.locked, rf: ['equips', 'fate', 'ultimate', 'beast', 'outfit'].every(k => c[k] === null), p: d.player.level, speed: d.settings.speed, rec: typeof d.records }; });
  ok(mig.v === 2 && mig.jade === 777 && mig.stars === 2 && mig.locked && mig.speed === 2, 'v1 存檔升級：玉璽、星數、鎖定、設定原樣保留', JSON.stringify(mig));
  ok(mig.copper === 5000 && mig.lv === 1 && mig.rf && mig.p === 1 && mig.rec === 'object', 'v1 存檔補上銅幣 5000、等級 1、5 個預留欄位、主公資料、紀錄');

  console.log('== 桌機／手機版面截圖 ==');
  for (const [name, vp] of [['phone', { width: 390, height: 844 }], ['landscape', { width: 844, height: 390 }]]) {
    const mp = await b.newPage({ viewport: vp, deviceScaleFactor: 1 });
    watch(mp, name);
    await mp.goto(URL); await mp.waitForFunction(() => window.__game);
    await mp.click('[data-act="autoform"]'); await mp.waitForTimeout(600);
    const lay = await mp.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const W = innerWidth; const start = r('.lobby-start'); const head = r('.lobby-head');
      return { startIn: start.left >= 0 && start.right <= W + 1, headIn: head.left >= 0 && head.right <= W + 1, overflowX: document.querySelector('.lobby').scrollWidth <= W + 1 };
    });
    ok(lay.startIn && lay.headIn && lay.overflowX, `${name} 主城：開始挑戰卡與主公資訊不超出畫面、無橫向溢出`, JSON.stringify(lay));
    await mp.screenshot({ path: S + `/v05-m-${name}-1-lobby.png` });
    await mp.click('.lobby-start'); await mp.waitForTimeout(600);
    await mp.screenshot({ path: S + `/v05-m-${name}-2-modes.png` });
    await mp.click('text=返回主城'); await mp.click('[data-nav="heroes"]'); await mp.waitForTimeout(300);
    await mp.screenshot({ path: S + `/v05-m-${name}-3-hall.png` });
    await mp.click('.hall-card >> nth=0'); await mp.waitForTimeout(300);
    await mp.screenshot({ path: S + `/v05-m-${name}-4-detail.png` });
    await mp.close();
  }

  ok(errors.length === 0, '全程 0 JS 錯誤', errors.join(' | '));
  console.log(`\n結果：${pass} 通過、${fail} 失敗`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
