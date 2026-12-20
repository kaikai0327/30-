// 存檔（v0.5.0，SAVE_VERSION 2；v1 存檔自動升級）：localStorage 為主，預留雲端同步介面。
// 存檔內容：玉璽（抽卡貨幣）、銅幣（養成貨幣）、玩家等級、武將背包（卡片實例，含等級與 v0.5 預留欄位）、
//           抽卡保底狀態、編隊、掛機時間、各關最佳紀錄、隊伍預設（預留）、設定。
// 雲端：傳入 cloud adapter（{ push(data) → Promise, pull() → Promise<data|null> }）即可；
//       預設 NullCloud 不做事。之後要接 Firebase／自架 API 只需實作同介面。

export const SAVE_KEY = 'sanguo_roguelite_save_v1';
const SAVE_VERSION = 2;
/** v0.5 預留欄位：裝備、命格、絕技、聖獸、錦衣（coming_soon，先建空結構）。 */
export const RESERVED_CARD_FIELDS = ['equips', 'fate', 'ultimate', 'beast', 'outfit'];

export function newCard(uid, heroId) {
  const c = { uid, heroId, stars: 1, level: 1, locked: false, appearanceStage: 0 };
  for (const f of RESERVED_CARD_FIELDS) c[f] = null;
  return c;
}

function upgradeCard(c) {
  if (c.level == null) c.level = 1;
  for (const f of RESERVED_CARD_FIELDS) if (!(f in c)) c[f] = null;
  return c;
}

export class NullCloud {
  async push() {
    return { ok: false, reason: 'cloud_not_configured' };
  }
  async pull() {
    return null;
  }
}

function defaultData({ starterJade = 0, starterCopper = 0, starterHeroes = [] } = {}) {
  const cards = starterHeroes.map((heroId, i) => newCard(i + 1, heroId));
  return {
    version: SAVE_VERSION,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    jade: starterJade,
    copper: starterCopper,
    player: { name: '主公', level: 1, exp: 0, title: null, avatarHeroId: null },
    idle: { lastCollect: Date.now() },
    records: {},
    teamPresets: [],
    roster: { cards, nextUid: cards.length + 1 },
    gacha: null,
    formation: { uids: [], leaderUid: null, stageId: null },
    settings: { speed: 1, autoCast: true, muted: false, volume: 0.7, sideHud: false, devBadge: false },
  };
}

export class SaveStore {
  /**
   * @param {{ storage?: Storage, cloud?: object, defaults?: { starterJade?: number, starterHeroes?: string[] } }} [o]
   */
  constructor({ storage = globalThis.localStorage, cloud = new NullCloud(), defaults = {} } = {}) {
    this.storage = storage;
    this.cloud = cloud;
    this.defaults = defaults;
    this.data = null;
    this.lastError = null;
  }

  load() {
    let raw = null;
    try {
      raw = this.storage?.getItem(SAVE_KEY);
    } catch (e) {
      this.lastError = e;
    }
    let data = null;
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch (e) {
        this.lastError = e;
        console.warn('[save] 存檔損毀，改用新存檔', e);
      }
    }
    this.data = this._migrate(data) || defaultData(this.defaults);
    return this.data;
  }

  _migrate(d) {
    if (!d || typeof d !== 'object' || !d.roster) return null;
    const base = defaultData({ starterCopper: this.defaults.starterCopper || 0 });
    // v1 → v2：補銅幣、玩家、掛機、紀錄、卡片等級與預留欄位（舊資料一律保留）
    return {
      ...base,
      ...d,
      version: SAVE_VERSION,
      copper: d.copper ?? base.copper,
      player: { ...base.player, ...(d.player || {}) },
      idle: { ...base.idle, ...(d.idle || {}) },
      records: d.records || {},
      teamPresets: d.teamPresets || [],
      roster: { cards: (d.roster.cards || []).map(upgradeCard), nextUid: d.roster.nextUid || 1 },
      formation: { ...base.formation, ...(d.formation || {}) },
      settings: { ...base.settings, ...(d.settings || {}) },
    };
  }

  save() {
    if (!this.data) return false;
    this.data.updatedAt = Date.now();
    // 任何途徑塞進背包的卡（含舊格式）都在寫入前補齊 v2 欄位，確保記憶體與存檔一致
    for (const c of this.data.roster?.cards || []) upgradeCard(c);
    try {
      this.storage?.setItem(SAVE_KEY, JSON.stringify(this.data));
      return true;
    } catch (e) {
      this.lastError = e;
      console.warn('[save] 寫入失敗', e);
      return false;
    }
  }

  reset() {
    try {
      this.storage?.removeItem(SAVE_KEY);
    } catch {
      /* 忽略 */
    }
    this.data = defaultData(this.defaults);
    this.save();
    return this.data;
  }

  // ---- 背包操作 ----

  addCard(heroId) {
    const r = this.data.roster;
    const card = newCard(r.nextUid++, heroId);
    r.cards.push(card);
    return card;
  }

  card(uid) {
    return this.data.roster.cards.find((c) => c.uid === uid) || null;
  }

  setLocked(uid, locked) {
    const c = this.card(uid);
    if (c) c.locked = !!locked;
    return c;
  }

  /** 移除已不存在的卡（例如被當材料後）並修正主帥。 */
  sanitizeFormation() {
    const f = this.data.formation;
    f.uids = f.uids.filter((u) => this.card(u));
    if (!f.uids.includes(f.leaderUid)) f.leaderUid = f.uids[0] ?? null;
    return f;
  }

  /** 記錄關卡最佳成績（勝利優先、再比用時短；未勝利則比存活久）。回傳是否刷新。 */
  recordRun(stageId, { outcome, time, kills, wallPct }) {
    const cur = this.data.records[stageId];
    const win = outcome === 'victory';
    const better =
      !cur ||
      (win && !cur.cleared) ||
      (win && cur.cleared && time < cur.bestTime) ||
      (!win && !cur.cleared && time > cur.bestTime);
    const next = {
      cleared: (cur?.cleared ?? false) || win,
      plays: (cur?.plays ?? 0) + 1,
      clears: (cur?.clears ?? 0) + (win ? 1 : 0),
      bestTime: better ? time : cur.bestTime,
      bestKills: Math.max(cur?.bestKills ?? 0, kills),
      bestWallPct: better ? wallPct : cur.bestWallPct,
    };
    this.data.records[stageId] = next;
    return better;
  }

  // ---- 雲端（預留） ----

  async syncUp() {
    return this.cloud.push(this.data);
  }

  async syncDown() {
    const remote = await this.cloud.pull();
    if (remote && (remote.updatedAt || 0) > (this.data?.updatedAt || 0)) {
      this.data = this._migrate(remote) || this.data;
      this.save();
      return { ok: true, replaced: true };
    }
    return { ok: true, replaced: false };
  }
}
