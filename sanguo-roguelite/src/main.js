// 進入點：載入資產與資料 → 讀存檔 → 建立系統 → 註冊狀態 → 啟動主迴圈。

import { AssetLoader } from './core/assetLoader.js';
import { GameLoop, StateMachine, STATES } from './core/gameLoop.js';
import { SaveStore } from './core/saveStore.js';
import { computeBonds } from './systems/bondSystem.js';
import { CombatSystem } from './systems/combatSystem.js';
import { DraftSystem } from './systems/draftSystem.js';
import { GachaSystem } from './systems/gachaSystem.js';
import { StarUpSystem } from './systems/starUpSystem.js';
import { AssetBadge } from './ui/assetBadge.js';
import { BattleHud } from './ui/battleHud.js';
import { Screens } from './ui/screens.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const bootEl = document.getElementById('boot');

// 戰後獎勵（暫定，待 Gemini 定數值）
const REWARD = { victory: 480, defeat: 120 };

async function loadJSON(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

async function boot() {
  const assets = new AssetLoader('assets/manifest.json');
  const badge = new AssetBadge(document.getElementById('asset-badge'));
  assets.onReportChange = (r) => badge.render(r);

  const [report, characters, roles, factions, enemies, stages, draftCards, battle, bonds, gachaCfg, starRules] = await Promise.all([
    assets.load((done, total) => {
      bootEl.textContent = `載入素材 ${done}/${total}`;
    }),
    loadJSON('data/characters.json'),
    loadJSON('data/roles.json'),
    loadJSON('data/factions.json'),
    loadJSON('data/enemies.json'),
    loadJSON('data/stages.json'),
    loadJSON('data/draft_cards.json'),
    loadJSON('data/battle.json'),
    loadJSON('data/bonds.json'),
    loadJSON('data/gacha_pools.json'),
    loadJSON('data/star_rules.json'),
  ]);
  badge.render(report);

  const charById = new Map(characters.characters.map((c) => [c.id, c]));
  const store = new SaveStore({ defaults: { starterJade: gachaCfg.starterJade, starterHeroes: gachaCfg.starterHeroes } });
  const save = store.load();
  // 存檔裡若有已移除的武將 id，略過不顯示（不刪資料）
  const ownedCards = () => store.data.roster.cards.filter((c) => charById.has(c.heroId));

  const combat = new CombatSystem({
    assets,
    data: { roles: roles.roles, enemies: enemies.enemies, rarityScale: characters.rarityScale, battle, bonds },
  });
  const draft = new DraftSystem(draftCards.cards);
  const gacha = new GachaSystem({ characters: characters.characters, config: gachaCfg });
  gacha.importState(save.gacha);
  const starUp = new StarUpSystem({ characters: characters.characters, rules: starRules });
  const screens = new Screens(document.getElementById('screen'), assets);
  const hud = new BattleHud(document.getElementById('battle-hud'), assets);
  combat.setSpeed(save.settings.speed);
  combat.setAutoCast(save.settings.autoCast);

  const persist = () => {
    store.data.gacha = gacha.exportState();
    store.save();
  };
  // 輪替換期檢查（記錄返還）
  const refund = gacha.checkRotation();
  if (refund?.refundJade) store.data.jade += refund.refundJade;
  persist();

  // 畫布尺寸（上限 2x DPR）
  const view = { w: 0, h: 0, dpr: 1 };
  const resize = () => {
    view.dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.w = window.innerWidth;
    view.h = window.innerHeight;
    canvas.width = Math.round(view.w * view.dpr);
    canvas.height = Math.round(view.h * view.dpr);
    canvas.style.width = `${view.w}px`;
    canvas.style.height = `${view.h}px`;
    combat.setView(view.w, view.h);
    assets.pixelBudget = view.dpr * combat.view.zoom;
  };
  window.addEventListener('resize', resize);
  resize();

  let idleT = 0;
  let lastRun = null;
  const sm = new StateMachine({});
  const idle = { update: (_c, dt) => (idleT += dt) };

  sm.register(STATES.TITLE, {
    ...idle,
    enter() {
      screens.showTitle({
        jade: store.data.jade,
        onSortie: () => sm.change(STATES.FORMATION),
        onGacha: () => sm.change(STATES.GACHA),
        onRoster: () => sm.change(STATES.ROSTER),
      });
    },
    render() {
      combat.renderBackdrop(ctx, idleT, 'concept_wu_huoshao');
    },
  });

  sm.register(STATES.FORMATION, {
    ...idle,
    enter() {
      store.sanitizeFormation();
      screens.showFormation({
        characters: charById,
        roles: roles.roles,
        factions,
        stages: stages.stages,
        cards: ownedCards(),
        formation: store.data.formation,
        team: battle.team,
        bondsOf: (heroes) => computeBonds(heroes, bonds),
        onChange: (f) => {
          store.data.formation = f;
          persist();
        },
        onConfirm: (f) => {
          store.data.formation = f;
          persist();
          const stage = stages.stages.find((s) => s.id === f.stageId) || stages.stages[0];
          const team = f.uids.map((uid) => {
            const card = store.card(uid);
            return { card, hero: charById.get(card.heroId) };
          });
          lastRun = { team, leaderUid: f.leaderUid, stage };
          sm.change(STATES.BATTLE, { newRun: true, ...lastRun });
        },
        onBack: () => sm.change(STATES.TITLE),
        onGacha: () => sm.change(STATES.GACHA),
      });
    },
    render() {
      const st = stages.stages.find((s) => s.id === store.data.formation.stageId) || stages.stages[0];
      combat.renderBackdrop(ctx, idleT, st.bgKey);
    },
  });

  sm.register(STATES.GACHA, {
    ...idle,
    enter() {
      screens.showGacha({
        characters: charById,
        getView: () => {
          const rot = gacha.rotationInfo('event');
          return {
            jade: store.data.jade,
            config: gachaCfg,
            pity: gacha.state.pity,
            pools: gacha.getPools().map((p) => (p.type === 'event' && rot ? { ...p, featured: rot.featured, endsAt: rot.endsAt } : p)),
          };
        },
        onPull: (poolId, count) => {
          const owned = new Set(store.data.roster.cards.map((c) => c.heroId));
          const res = gacha.pull(poolId, count, store.data.jade);
          if (!res.ok) {
            const message = res.reason === 'insufficient_jade' ? `玉璽不足：需要 ${res.cost}，目前 ${store.data.jade}。` : `無法招募（${res.reason}）`;
            return { ...res, message };
          }
          store.data.jade -= res.cost;
          const results = res.results.map((r) => {
            const isNew = !owned.has(r.heroId);
            owned.add(r.heroId);
            store.addCard(r.heroId);
            return { ...r, isNew };
          });
          persist();
          return { ...res, results };
        },
        onBack: () => sm.change(STATES.TITLE),
        onRoster: () => sm.change(STATES.ROSTER),
      });
    },
    render() {
      combat.renderBackdrop(ctx, idleT, 'concept_wu_huoshao');
    },
  });

  sm.register(STATES.ROSTER, {
    ...idle,
    enter() {
      const formationUids = () => store.data.formation.uids;
      const roster = () => ({ cards: ownedCards(), nextUid: store.data.roster.nextUid });
      screens.showRoster({
        characters: charById,
        roles: roles.roles,
        factions,
        getView: () => ({ cards: ownedCards(), formationUids: formationUids() }),
        check: (uid) => starUp.check(roster(), uid, { formation: formationUids() }),
        onToggleLock: (uid) => {
          const c = store.card(uid);
          store.setLocked(uid, !c.locked);
          persist();
        },
        onStarUp: (uid) => {
          const res = starUp.apply(store.data.roster, uid, { formation: formationUids() });
          if (res.ok) {
            store.sanitizeFormation();
            persist();
          }
          return res;
        },
        onBack: () => sm.change(STATES.TITLE),
        onFormation: () => sm.change(STATES.FORMATION),
      });
    },
    render() {
      combat.renderBackdrop(ctx, idleT, stages.stages[1]?.bgKey || stages.stages[0].bgKey);
    },
  });

  sm.register(STATES.BATTLE, {
    enter(_c, payload) {
      screens.hide();
      if (payload.newRun) {
        draft.reset();
        combat.startRun({ team: payload.team, leaderUid: payload.leaderUid, stage: payload.stage });
      }
      hud.show({
        combat,
        onSpeed: (n) => {
          store.data.settings.speed = combat.setSpeed(n);
          persist();
        },
        onAuto: (on) => {
          store.data.settings.autoCast = combat.setAutoCast(on);
          persist();
        },
      });
    },
    exit() {
      hud.hide();
    },
    update(_c, dt) {
      combat.update(dt);
      hud.update(dt);
      if (combat.outcome) sm.change(STATES.RESULT);
      else if (combat.pendingLevelUps > 0) sm.change(STATES.LEVELUP_DRAFT);
    },
    render() {
      combat.render(ctx);
    },
  });

  sm.register(STATES.LEVELUP_DRAFT, {
    enter() {
      const options = draft.roll(3);
      if (!options.length) {
        combat.pendingLevelUps = 0;
        sm.change(STATES.BATTLE, { newRun: false });
        return;
      }
      screens.showDraft({
        level: combat.level - combat.pendingLevelUps + 1,
        options,
        onPick: (id) => {
          draft.apply(id, combat);
          combat.pendingLevelUps--;
          sm.change(STATES.BATTLE, { newRun: false });
        },
      });
    },
    render() {
      combat.render(ctx);
    },
  });

  sm.register(STATES.RESULT, {
    enter() {
      const summary = combat.getSummary();
      const jade = summary.outcome === 'victory' ? REWARD.victory : REWARD.defeat;
      store.data.jade += jade;
      persist();
      screens.showResult({
        summary,
        build: draft.getBuild(),
        rewards: { jade },
        onRetry: () => sm.change(STATES.FORMATION),
        onTitle: () => sm.change(STATES.TITLE),
      });
    },
    render() {
      combat.render(ctx);
    },
  });

  const loop = new GameLoop({
    update: (dt) => sm.update(dt),
    render: (alpha) => {
      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      ctx.clearRect(0, 0, view.w, view.h);
      sm.render(alpha);
    },
  });

  bootEl.remove();
  sm.change(STATES.TITLE);
  loop.start();

  // 除錯／自動化測試用：在 console 輸入 __game 查看
  window.__game = { assets, report, sm, combat, draft, gacha, starUp, store, hud, charById, get lastRun() { return lastRun; } };
}

boot().catch((err) => {
  console.error(err);
  bootEl.classList.add('is-error');
  bootEl.textContent = `啟動失敗：${err.message}（請確認是用本機伺服器開啟，而非直接雙擊 index.html）`;
});
