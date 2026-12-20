// 進入點：載入資產與資料 → 建立系統 → 註冊狀態 → 啟動主迴圈。

import { AssetLoader } from './core/assetLoader.js';
import { GameLoop, StateMachine, STATES } from './core/gameLoop.js';
import { Input } from './core/input.js';
import { CombatSystem } from './systems/combatSystem.js';
import { DraftSystem } from './systems/draftSystem.js';
import { GachaSystem } from './systems/gachaSystem.js';
import { StarUpSystem } from './systems/starUpSystem.js';
import { AssetBadge } from './ui/assetBadge.js';
import { Screens } from './ui/screens.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const bootEl = document.getElementById('boot');

async function loadJSON(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

async function boot() {
  const assets = new AssetLoader('assets/manifest.json');
  const badge = new AssetBadge(document.getElementById('asset-badge'));
  assets.onReportChange = (r) => badge.render(r);

  const [report, characters, roles, factions, enemies, stages, draftCards] = await Promise.all([
    assets.load((done, total) => {
      bootEl.textContent = `載入素材 ${done}/${total}`;
    }),
    loadJSON('data/characters.json'),
    loadJSON('data/roles.json'),
    loadJSON('data/factions.json'),
    loadJSON('data/enemies.json'),
    loadJSON('data/stages.json'),
    loadJSON('data/draft_cards.json'),
  ]);
  badge.render(report);

  const input = new Input(canvas);
  const combat = new CombatSystem({
    assets,
    input,
    data: { roles: roles.roles, enemies: enemies.enemies, rarityScale: characters.rarityScale },
  });
  const draft = new DraftSystem(draftCards.cards);
  const screens = new Screens(document.getElementById('screen'), assets);
  // 預留對接點：之後接抽卡／升星 UI 與存檔
  const gacha = new GachaSystem({ characters: characters.characters });
  const starUp = new StarUpSystem({ characters: characters.characters });

  // 畫布尺寸（上限 2x DPR，兼顧清晰與效能）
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

  const selection = { heroId: null, stageId: null };
  let idleT = 0;
  const sm = new StateMachine({});

  sm.register(STATES.TITLE, {
    enter() {
      input.enabled = false;
      screens.showTitle({ onStart: () => sm.change(STATES.STAGE_SELECT) });
    },
    update(_c, dt) {
      idleT += dt;
    },
    render() {
      combat.renderBackdrop(ctx, idleT, 'concept_wu_huoshao');
    },
  });

  sm.register(STATES.STAGE_SELECT, {
    enter() {
      input.enabled = false;
      screens.showStageSelect({
        characters: characters.characters,
        roles: roles.roles,
        factions,
        stages: stages.stages,
        initial: selection,
        onBack: () => sm.change(STATES.TITLE),
        onConfirm: ({ hero, stage }) => {
          selection.heroId = hero.id;
          selection.stageId = stage.id;
          sm.change(STATES.BATTLE, { newRun: true, hero, stage });
        },
      });
    },
    update(_c, dt) {
      idleT += dt;
    },
    render() {
      combat.renderBackdrop(ctx, idleT, stages.stages[0].bgKey);
    },
  });

  sm.register(STATES.BATTLE, {
    enter(_c, payload) {
      screens.hide();
      input.reset();
      input.enabled = true;
      if (payload.newRun) {
        draft.reset();
        combat.startRun({ hero: payload.hero, stage: payload.stage });
      }
    },
    update(_c, dt) {
      combat.update(dt);
      if (combat.outcome) sm.change(STATES.RESULT);
      else if (combat.pendingLevelUps > 0) sm.change(STATES.LEVELUP_DRAFT);
    },
    render() {
      combat.render(ctx);
    },
  });

  sm.register(STATES.LEVELUP_DRAFT, {
    enter() {
      input.enabled = false;
      input.reset();
      const options = draft.roll(3);
      if (!options.length) {
        // 全部詞條已滿：直接回戰場
        combat.pendingLevelUps = 0;
        sm.change(STATES.BATTLE, { newRun: false });
        return;
      }
      screens.showDraft({
        level: combat.player.level - combat.pendingLevelUps + 1,
        options,
        onPick: (id) => {
          draft.apply(id, combat.player);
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
      input.enabled = false;
      screens.showResult({
        summary: combat.getSummary(),
        build: draft.getBuild(),
        onRetry: () => sm.change(STATES.STAGE_SELECT),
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

  // 除錯用：在 console 輸入 __game 查看
  window.__game = { assets, report, sm, combat, draft, gacha, starUp, loop };
}

boot().catch((err) => {
  console.error(err);
  bootEl.classList.add('is-error');
  bootEl.textContent = `啟動失敗：${err.message}（請確認是用本機伺服器開啟，而非直接雙擊 index.html）`;
});
