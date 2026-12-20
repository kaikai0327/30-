// 存檔（v0.5.0，SAVE_VERSION 2；v1 存檔自動升級）：localStorage 為主，預留雲端同步介面。
// 存檔內容：玉璽（抽卡貨幣）、銅幣（養成貨幣）、玩家等級、武將背包（卡片實例，含等級與 v0.5 預留欄位）、
//           抽卡保底狀態、編隊、掛機時間、各關最佳紀錄、隊伍預設（預留）、設定。
// 雲端：傳入 cloud adapter（{ push(data) → Promise, pull() → Promise<data|null> }）即可；
//       預設 NullCloud 不做事。之後要接 Firebase／自架 API 只需實作同介面。

export const SAVE_KEY = 'sanguo_roguelite_save_v1';
export const BACKUP_KEY = 'sanguo_roguelite_save_backup'; // v0.8：匯入前自動備份
const EXPORT_PREFIX = 'SGR2:';

function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64decode(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** v0.8：匯入格式校驗；回傳錯誤訊息或 null。 */
export function validateSave(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return '格式錯誤：不是存檔物件';
  if (d.version != null && (typeof d.version !== 'number' || d.version > SAVE_VERSION_MAX)) return `版本不支援（${d.version}）`;
  if (!d.roster || !Array.isArray(d.roster.cards)) return '缺少武將背包（roster.cards）';
  if (d.roster.cards.length > 5000) return '武將數量異常';
  for (const c of d.roster.cards) {
    if (!c || typeof c.uid !== 'number' || typeof c.heroId !== 'string') return '武將卡資料損毀（缺 uid／heroId）';
    if (c.stars != null && !(c.stars >= 1 && c.stars <= 5)) return '武將星數異常';
  }
  for (const k of ['jade', 'copper']) if (d[k] != null && !(Number.isFinite(d[k]) && d[k] >= 0)) return `貨幣數值異常（${k}）`;
  return null;
}
const SAVE_VERSION = 2;
const SAVE_VERSION_MAX = 2;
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
    quests: null, // v0.8 任務與成就（questSystem.ensure 補齊）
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
      teamPresets: Array.isArray(d.teamPresets) ? d.teamPresets : [],
      quests: d.quests || null,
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

  // ---- v0.8 匯入／匯出（換裝置、清快取前備份） ----

  /** 匯出代碼：'SGR2:' + Base64(UTF-8 JSON) */
  exportCode() {
    this.save();
    return EXPORT_PREFIX + b64encode(JSON.stringify(this.data));
  }

  /**
   * 解析匯出代碼或原始 JSON，並做格式校驗（不寫入）。
   * @returns {{ ok:boolean, data?:object, error?:string, summary?:object }}
   */
  parseImport(text) {
    const t = String(text || '').trim();
    if (!t) return { ok: false, error: '內容是空的' };
    let raw = null;
    try {
      if (t.startsWith('{')) raw = JSON.parse(t);
      else raw = JSON.parse(b64decode(t.startsWith(EXPORT_PREFIX) ? t.slice(EXPORT_PREFIX.length) : t));
    } catch {
      return { ok: false, error: '無法解讀：請貼上完整的匯出代碼（SGR2: 開頭）或 JSON' };
    }
    const err = validateSave(raw);
    if (err) return { ok: false, error: err };
    const data = this._migrate(raw);
    return {
      ok: true,
      data,
      summary: { jade: data.jade, copper: data.copper, cards: data.roster.cards.length, level: data.player?.level ?? 1, updatedAt: data.updatedAt || null },
    };
  }

  /** 覆蓋目前存檔（先把舊存檔備份到 BACKUP_KEY）。 */
  importData(data) {
    const err = validateSave(data);
    if (err) return { ok: false, error: err };
    try {
      if (this.data) this.storage?.setItem(BACKUP_KEY, JSON.stringify(this.data));
    } catch {
      /* 備份失敗不阻擋 */
    }
    this.data = this._migrate(data);
    return { ok: this.save() };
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
