// 進入點：載入資產與資料 → 讀存檔 → 建立系統 → 註冊狀態 → 啟動主迴圈。

import { AssetLoader } from './core/assetLoader.js';
import { GameLoop, StateMachine, STATES } from './core/gameLoop.js';
import { SaveStore } from './core/saveStore.js';
import { computeBonds } from './systems/bondSystem.js';
import { ProgressionSystem, playerExpToNext } from './systems/progressionSystem.js';
import { CombatSystem } from './systems/combatSystem.js';
import { DraftSystem } from './systems/draftSystem.js';
import { GachaSystem } from './systems/gachaSystem.js';
import { StarUpSystem } from './systems/starUpSystem.js';
import { AssetBadge } from './ui/assetBadge.js';
import { BattleHud } from './ui/battleHud.js';
import { Screens } from './ui/screens.js';
import { showLobby } from './ui/lobby.js';
import { showModeSelect } from './ui/modeSelect.js';
import { showHeroHall } from './ui/heroHall.js';
import { applyUiArt } from './ui/dom.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const bootEl = document.getElementById('boot');

// 戰後獎勵改由 data/modes.json 各副本卡設定（v0.5.0）

async function loadJSON(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

async function boot() {
  const assets = new AssetLoader('assets/manifest.json');
  const badge = new AssetBadge(document.getElementById('asset-badge'));
  assets.onReportChange = (r) => badge.render(r);

  const [report, characters, roles, factions, enemies, stages, draftCards, battle, bonds, gachaCfg, starRules, progCfg, modes, lobbyNav] = await Promise.all([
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
    loadJSON('data/progression.json'),
    loadJSON('data/modes.json'),
    loadJSON('data/lobby.json'),
  ]);
  badge.render(report);
  applyUiArt(assets);

  const charById = new Map(characters.characters.map((c) => [c.id, c]));
  const store = new SaveStore({ defaults: { starterJade: gachaCfg.starterJade, starterHeroes: gachaCfg.starterHeroes, starterCopper: progCfg.starter.copper } });
  const save = store.load();
  document.documentElement.dataset.muted = String(!!save.settings.muted);
  // 存檔裡若有已移除的武將 id，略過不顯示（不刪資料）
  const ownedCards = () => store.data.roster.cards.filter((c) => charById.has(c.heroId));

  const combat = new CombatSystem({
    assets,
    data: { roles: roles.roles, enemies: enemies.enemies, rarityScale: characters.rarityScale, battle, bonds, progression: progCfg },
  });
  const draft = new DraftSystem(draftCards.cards);
  const gacha = new GachaSystem({ characters: characters.characters, config: gachaCfg });
  gacha.importState(save.gacha);
  const starUp = new StarUpSystem({ characters: characters.characters, rules: starRules });
  const prog = new ProgressionSystem({ config: progCfg, characters: charById, roles: roles.roles, rarityScale: characters.rarityScale, battle });
  const modeCardOf = (stageId) => modes.tabs.flatMap((t) => t.cards).find((c) => c.stageId === stageId) || null;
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

  const currentStage = () => stages.stages.find((x) => x.id === store.data.formation.stageId) || stages.stages[0];
  const teamCards = () => store.sanitizeFormation().uids.map((u) => store.card(u)).filter(Boolean);
  const hallOpts = { initialTab: 'heroes' };
  /** 依目前編隊直接出戰；隊伍不足時改進編隊畫面。 */
  const sortie = (stageId) => {
    if (stageId) store.data.formation.stageId = stageId;
    persist();
    const f = store.sanitizeFormation();
    if (f.uids.length < battle.team.min) return sm.change(STATES.FORMATION);
    const stage = currentStage();
    const team = f.uids.map((uid) => ({ card: store.card(uid), hero: charById.get(store.card(uid).heroId) }));
    lastRun = { team, leaderUid: f.leaderUid, stage };
    sm.change(STATES.BATTLE, { newRun: true, ...lastRun });
  };

  sm.register(STATES.TITLE, {
    ...idle,
    enter() {
      showLobby(screens, {
        nav: lobbyNav,
        getView: () => {
          const d = store.data;
          const cards = teamCards();
          const leader = cards.find((c) => c.uid === d.formation.leaderUid) || cards[0];
          const st = currentStage();
          const mc = modeCardOf(st.id);
          return {
            player: { ...d.player, expNext: playerExpToNext(d.player.level, progCfg) },
            avatar: leader ? charById.get(leader.heroId) : null,
            power: prog.teamPower(cards, d.formation.leaderUid),
            jade: d.jade,
            copper: d.copper,
            team: cards.map((c) => ({ card: c, hero: charById.get(c.heroId), isLeader: c.uid === d.formation.leaderUid })),
            stage: { name: st.name, chapter: mc ? `${mc.chapter}・${mc.title}` : '歷練' },
            record: d.records[st.id] || null,
            idle: prog.idlePreview(d),
          };
        },
        onAction: (a) => {
          if (a === 'heroes' || a === 'codex' || a === 'starup') {
            hallOpts.initialTab = a === 'codex' ? 'codex' : a === 'starup' ? 'quick' : 'heroes';
            sm.change(STATES.ROSTER);
          } else if (a === 'gacha') sm.change(STATES.GACHA);
          else if (a === 'formation') sm.change(STATES.FORMATION);
          else if (a === 'modes') sm.change(STATES.MODES);
          else if (a === 'autoform') {
            const f = prog.recommendFormation(ownedCards(), battle.team.max);
            store.data.formation = { ...store.data.formation, ...f };
            persist();
          }
        },
        onStart: () => sm.change(STATES.MODES),
        onCollectIdle: () => {
          const got = prog.collectIdle(store.data);
          persist();
          return got;
        },
      });
    },
    render() {
      combat.renderBackdrop(ctx, idleT, currentStage().bgKey);
    },
  });

  sm.register(STATES.MODES, {
    ...idle,
    enter() {
      showModeSelect(screens, {
        modes,
        stages: stages.stages,
        getView: () => ({ jade: store.data.jade, copper: store.data.copper, records: store.data.records, selectedStageId: store.data.formation.stageId }),
        onPick: (stageId) => sortie(stageId),
        onFormation: () => sm.change(STATES.FORMATION),
        onBack: () => sm.change(STATES.TITLE),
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
      const opts = { ...hallOpts };
      hallOpts.initialTab = 'heroes';
      showHeroHall(screens, {
        characters: charById,
        roles: roles.roles,
        factions,
        prog,
        initialTab: opts.initialTab,
        getView: () => {
          const cards = ownedCards();
          return {
            cards,
            formation: store.data.formation,
            jade: store.data.jade,
            copper: store.data.copper,
            resonance: prog.resonance(cards),
          };
        },
        starCheck: (uid) => starUp.check(roster(), uid, { formation: formationUids() }),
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
        onLevelUp: (uid, times) => {
          const res = prog.levelUp(store.data, store.card(uid), times);
          if (res.ok) persist();
          return res;
        },
        onReset: (uid) => {
          const res = prog.resetLevel(store.data, store.card(uid));
          if (res.ok) persist();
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
        settings: store.data.settings,
        onPause: (on) => combat.setPaused(on),
        onMute: (on) => {
          // 目前尚無音效系統：先存偏好，日後音效模組讀 settings.muted
          store.data.settings.muted = !!on;
          document.documentElement.dataset.muted = String(!!on);
          persist();
        },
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
        build: draft.getBuild(),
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
      const win = summary.outcome === 'victory';
      const mc = modeCardOf(summary.stage.id);
      const rw = (mc?.rewards && (win ? mc.rewards.victory : mc.rewards.defeat)) || { jade: win ? 480 : 120, copper: 0, exp: 0 };
      const d = store.data;
      d.jade += rw.jade || 0;
      d.copper += rw.copper || 0;
      const levelUps = prog.addPlayerExp(d, rw.exp || 0);
      const newRecord = store.recordRun(summary.stage.id, {
        outcome: summary.outcome,
        time: summary.time,
        kills: summary.kills,
        wallPct: summary.wall.maxHp ? summary.wall.hp / summary.wall.maxHp : 0,
      });
      persist();
      screens.showResult({
        summary,
        build: draft.getBuild(),
        rewards: { ...rw, newRecord, playerLevelUps: levelUps, playerLevel: d.player.level },
        onRetry: () => sm.change(STATES.FORMATION),
        onModes: () => sm.change(STATES.MODES),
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
  window.__game = { assets, report, sm, combat, draft, gacha, starUp, store, hud, charById, prog, modes, get lastRun() { return lastRun; } };
}

boot().catch((err) => {
  console.error(err);
  bootEl.classList.add('is-error');
  bootEl.textContent = `啟動失敗：${err.message}（請確認是用本機伺服器開啟，而非直接雙擊 index.html）`;
});
