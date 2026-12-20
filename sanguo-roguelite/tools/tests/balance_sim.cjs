// 平衡模擬：node tools/tests/balance_sim.cjs '[{"hp":1,"spd":1,"dmg":1,"rate":1,"growth":0.7,"boss":1}]'（倍率套用在 data 數值上；需先啟動 http.server 8765 與 playwright）
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const page = await b.newPage();
  await page.goto('http://localhost:8765/'); await page.waitForFunction(() => window.__game);
  const teams = { 'SR3': ['shu_fazheng','shu_weiyan','wei_xuhuang'], 'SR5': ['shu_fazheng','shu_weiyan','wei_xuhuang','wei_lejin','wu_lusu'], 'UR5': ['shu_guanyu','wei_caocao','wu_zhouyu','qun_lvbu','qun_zhangjiao'] };
  const configs = JSON.parse(process.argv[2]);
  for (const cfg of configs) {
    const out = [];
    for (const stageIdx of [0, 3]) for (const [name, ids] of Object.entries(teams)) {
      const r = await page.evaluate(({ ids, stageIdx, cfg }) => {
        const G = window.__game; const c = G.combat; const d = G.draft;
        return Promise.all([fetch('data/stages.json').then(r => r.json()), fetch('data/enemies.json').then(r => r.json())]).then(([st, en]) => {
          for (const k in en.enemies) { const e = en.enemies[k]; if (!e.boss) { e.hp *= cfg.hp; e.speed *= cfg.spd; e.damage *= cfg.dmg; } else { e.hp *= cfg.boss; } }
          c.data.enemies = en.enemies;
          const stage = st.stages[stageIdx]; stage.spawn.baseRate *= cfg.rate; stage.spawn.maxRate *= cfg.rate; stage.spawn.rateGrowth *= cfg.rate; stage.spawn.hpGrowthPerMin = cfg.growth;
          const team = ids.map((id, i) => ({ card: { uid: 1000 + i, heroId: id, stars: 1 }, hero: G.charById.get(id) }));
          d.reset(); c.setSpeed(1); c.setAutoCast(true);
          c.startRun({ team, leaderUid: 1000, stage });
          let steps = 0, minWall = 1;
          while (!c.outcome && steps < 60 * 400) { c.update(1 / 60); steps++; minWall = Math.min(minWall, c.wall.hp / c.wall.maxHp);
            while (c.pendingLevelUps > 0) { const o = d.roll(3); if (o.length) d.apply(o[Math.floor(Math.random()*o.length)].id, c); c.pendingLevelUps--; } }
          return `${c.outcome === 'victory' ? 'W' : 'L'}${c.time.toFixed(0)} wall${Math.round(c.wall.hp / c.wall.maxHp * 100)}% min${Math.round(minWall*100)}% lv${c.level}${c.boss&&c.boss.dead?' boss':''}`;
        });
      }, { ids, stageIdx, cfg });
      out.push(`s${stageIdx}/${name}:${r}`);
    }
    console.log(JSON.stringify(cfg)); console.log('   ' + out.join('  '));
  }
  await b.close();
})();
