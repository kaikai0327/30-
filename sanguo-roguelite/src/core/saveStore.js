// 存檔（v0.3.0）：localStorage 為主，預留雲端同步介面。
// 存檔內容：玉璽（抽卡貨幣）、武將背包（卡片實例）、抽卡保底狀態、編隊、設定。
// 雲端：傳入 cloud adapter（{ push(data) → Promise, pull() → Promise<data|null> }）即可；
//       預設 NullCloud 不做事。之後要接 Firebase／自架 API 只需實作同介面。

export const SAVE_KEY = 'sanguo_roguelite_save_v1';
const SAVE_VERSION = 1;

export class NullCloud {
  async push() {
    return { ok: false, reason: 'cloud_not_configured' };
  }
  async pull() {
    return null;
  }
}

function defaultData({ starterJade = 0, starterHeroes = [] } = {}) {
  const cards = starterHeroes.map((heroId, i) => ({ uid: i + 1, heroId, stars: 1, locked: false, appearanceStage: 0 }));
  return {
    version: SAVE_VERSION,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    jade: starterJade,
    roster: { cards, nextUid: cards.length + 1 },
    gacha: null,
    formation: { uids: [], leaderUid: null, stageId: null },
    settings: { speed: 1, autoCast: true },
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
    const base = defaultData();
    return {
      ...base,
      ...d,
      roster: { cards: d.roster.cards || [], nextUid: d.roster.nextUid || 1 },
      formation: { ...base.formation, ...(d.formation || {}) },
      settings: { ...base.settings, ...(d.settings || {}) },
    };
  }

  save() {
    if (!this.data) return false;
    this.data.updatedAt = Date.now();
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
    const card = { uid: r.nextUid++, heroId, stars: 1, locked: false, appearanceStage: 0 };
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
