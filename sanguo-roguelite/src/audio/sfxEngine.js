// 音效引擎（v0.7.0）：全部用 Web Audio API 即時合成，不依賴任何外部音檔。
//   - 瀏覽器不支援 AudioContext、或建立失敗 → 自動降級為無聲（所有 play() 回傳 false，不丟錯）。
//   - 音量／靜音由呼叫端寫入存檔（settings.volume、settings.muted），這裡只負責套用。
//   - 自動播放政策：AudioContext 在第一次使用者操作（pointerdown／keydown）時才建立或 resume。
//   - 高頻事件（普攻、命中）有最小間隔與同時發聲上限，避免割草時爆音與吃效能。
// 音色以五聲音階（宮商角徵羽）為主，貼近國風。

const PENTA = [261.63, 293.66, 329.63, 392.0, 440.0]; // C D E G A
const note = (i, oct = 0) => PENTA[((i % 5) + 5) % 5] * 2 ** (oct + Math.floor(i / 5));

/** 每種音效：最小間隔（秒）。未列出者 0.03。 */
const MIN_GAP = { attack: 0.07, hit: 0.05, skill_volley: 0.15 };
const MAX_VOICES = 24;

export const SFX_NAMES = Object.freeze([
  'attack', 'hit',
  'skill_sweep', 'skill_fireburst', 'skill_shockwave', 'skill_volley', 'skill_heal',
  'levelup', 'gacha_pull', 'gacha_SR', 'gacha_SSR', 'gacha_UR', 'starup', 'victory', 'defeat', 'ui',
]);

export class SfxEngine {
  /**
   * @param {{ volume?:number, muted?:boolean, AudioCtx?:any, target?:EventTarget }} [o]
   */
  constructor({ volume = 0.7, muted = false, AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext, target = globalThis.window } = {}) {
    this.AudioCtx = AudioCtx || null;
    this.available = !!this.AudioCtx;
    this.ctx = null;
    this.master = null;
    this.volume = clamp01(volume);
    this.muted = !!muted;
    this.voices = 0;
    this.last = Object.create(null);
    /** 統計（測試／除錯用）：requested＝被呼叫次數；played＝實際排程發聲次數 */
    this.stats = { requested: Object.create(null), played: Object.create(null), skipped: 0, errors: 0 };
    if (this.available && target?.addEventListener) {
      const unlock = () => this.unlock();
      target.addEventListener('pointerdown', unlock, { passive: true });
      target.addEventListener('keydown', unlock);
    }
  }

  /** 建立／喚醒 AudioContext。失敗則降級為無聲。 */
  unlock() {
    if (!this.available) return false;
    try {
      if (!this.ctx) {
        this.ctx = new this.AudioCtx();
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
        this._noise = this._makeNoise();
        this._applyGain();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume?.().catch(() => {});
      return true;
    } catch (e) {
      this.available = false;
      this.stats.errors++;
      return false;
    }
  }

  setVolume(v) {
    this.volume = clamp01(v);
    this._applyGain();
    return this.volume;
  }

  setMuted(m) {
    this.muted = !!m;
    this._applyGain();
    return this.muted;
  }

  _applyGain() {
    if (!this.master) return;
    const g = this.muted ? 0 : this.volume * this.volume; // 平方曲線，聽感較線性
    this.master.gain.setTargetAtTime(g, this.ctx.currentTime, 0.02);
  }

  /**
   * 播放一個音效。
   * @param {string} name SFX_NAMES 之一（未知名稱忽略）
   * @returns {boolean} 是否實際發聲
   */
  play(name, o = {}) {
    this.stats.requested[name] = (this.stats.requested[name] || 0) + 1;
    if (this.muted || this.volume <= 0 || !this.available) return false;
    if (!this.ctx && !this.unlock()) return false;
    const now = this.ctx.currentTime;
    const gap = MIN_GAP[name] ?? 0.03;
    if (now - (this.last[name] ?? -1) < gap || this.voices >= MAX_VOICES) {
      this.stats.skipped++;
      return false;
    }
    const fn = RECIPES[name];
    if (!fn) return false;
    this.last[name] = now;
    try {
      const dur = fn(this, now, o) || 0.3;
      this.voices++;
      setTimeout(() => (this.voices = Math.max(0, this.voices - 1)), (dur + 0.05) * 1000);
      this.stats.played[name] = (this.stats.played[name] || 0) + 1;
      return true;
    } catch (e) {
      this.stats.errors++;
      return false;
    }
  }

  // ---- 合成積木 -----------------------------------------------------------

  _makeNoise() {
    const len = Math.floor(this.ctx.sampleRate * 0.6);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _env(t, dur, peak, attack = 0.005) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.master);
    return g;
  }

  tone(t, { f = 440, f1 = null, dur = 0.2, type = 'sine', gain = 0.3, attack = 0.005 } = {}) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    o.connect(this._env(t, dur, gain, attack));
    o.start(t);
    o.stop(t + dur + 0.02);
    return dur;
  }

  noise(t, { dur = 0.15, type = 'bandpass', f = 1200, f1 = null, q = 1, gain = 0.3, attack = 0.003 } = {}) {
    const s = this.ctx.createBufferSource();
    s.buffer = this._noise;
    const flt = this.ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.setValueAtTime(f, t);
    if (f1) flt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    flt.Q.value = q;
    s.connect(flt);
    flt.connect(this._env(t, dur, gain, attack));
    s.start(t, Math.random() * 0.3);
    s.stop(t + dur + 0.02);
    return dur;
  }
}

function clamp01(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.7;
}

/** 各音效配方：回傳總長度（秒）。 */
const RECIPES = {
  // 普攻：短促墨筆破風
  attack: (e, t) => e.noise(t, { dur: 0.06, type: 'highpass', f: 2500, gain: 0.08 }),
  // 命中：悶擊＋木質點擊
  hit: (e, t) => {
    e.tone(t, { f: 150, f1: 60, dur: 0.08, type: 'sine', gain: 0.22 });
    e.noise(t, { dur: 0.03, type: 'bandpass', f: 1800, q: 2, gain: 0.08 });
    return 0.09;
  },
  // 猛將 橫掃千軍：刀風由低到高
  skill_sweep: (e, t) => {
    e.noise(t, { dur: 0.28, type: 'bandpass', f: 400, f1: 2600, q: 1.5, gain: 0.32, attack: 0.02 });
    e.tone(t, { f: 220, f1: 330, dur: 0.2, type: 'triangle', gain: 0.08 });
    return 0.3;
  },
  // 謀士 火計：爆燃＋低頻轟鳴
  skill_fireburst: (e, t) => {
    e.noise(t, { dur: 0.45, type: 'lowpass', f: 2200, f1: 300, gain: 0.38, attack: 0.01 });
    e.tone(t, { f: 90, f1: 45, dur: 0.4, type: 'sawtooth', gain: 0.08 });
    return 0.46;
  },
  // 虎衛 虎嘯震地：深沉震波
  skill_shockwave: (e, t) => {
    e.tone(t, { f: 110, f1: 32, dur: 0.55, type: 'sine', gain: 0.5, attack: 0.01 });
    e.noise(t, { dur: 0.25, type: 'lowpass', f: 600, f1: 120, gain: 0.25 });
    return 0.56;
  },
  // 奇佐 萬箭齊發：連續短促弦音
  skill_volley: (e, t) => {
    for (let i = 0; i < 6; i++) e.noise(t + i * 0.045, { dur: 0.05, type: 'bandpass', f: 3200 - i * 150, q: 4, gain: 0.12 });
    e.tone(t, { f: 660, f1: 440, dur: 0.12, type: 'triangle', gain: 0.06 });
    return 0.32;
  },
  // 醫官 青囊回春：五聲上行鈴音
  skill_heal: (e, t) => {
    [0, 2, 4, 5].forEach((k, i) => e.tone(t + i * 0.07, { f: note(k, 1), dur: 0.35, type: 'triangle', gain: 0.12, attack: 0.01 }));
    return 0.6;
  },
  levelup: (e, t) => {
    [0, 1, 2, 3, 4, 5].forEach((k, i) => e.tone(t + i * 0.05, { f: note(k, 1), dur: 0.22, type: 'square', gain: 0.05 }));
    return 0.5;
  },
  gacha_pull: (e, t) => {
    e.noise(t, { dur: 0.35, type: 'bandpass', f: 300, f1: 3000, q: 2, gain: 0.18, attack: 0.05 });
    return 0.36;
  },
  gacha_SR: (e, t) => e.tone(t, { f: note(3, 1), dur: 0.25, type: 'triangle', gain: 0.1 }),
  gacha_SSR: (e, t) => {
    [0, 2, 4].forEach((k) => e.tone(t, { f: note(k, 1), dur: 0.7, type: 'triangle', gain: 0.1, attack: 0.01 }));
    return 0.7;
  },
  gacha_UR: (e, t) => {
    e.tone(t, { f: 98, f1: 90, dur: 1.2, type: 'sine', gain: 0.35, attack: 0.01 }); // 鑼
    [0, 2, 4, 5, 7].forEach((k, i) => e.tone(t + 0.1 + i * 0.06, { f: note(k, 1), dur: 0.9, type: 'triangle', gain: 0.09 }));
    return 1.2;
  },
  starup: (e, t) => {
    [2, 4, 5, 7, 9].forEach((k, i) => e.tone(t + i * 0.06, { f: note(k, 1), dur: 0.3, type: 'sine', gain: 0.14 }));
    e.noise(t + 0.3, { dur: 0.3, type: 'highpass', f: 6000, gain: 0.05 });
    return 0.65;
  },
  victory: (e, t) => {
    [0, 2, 4, 5, 4, 7].forEach((k, i) => e.tone(t + i * 0.13, { f: note(k, 1), dur: 0.3, type: 'triangle', gain: 0.14 }));
    e.tone(t + 0.8, { f: 98, dur: 1.0, type: 'sine', gain: 0.25 });
    return 1.8;
  },
  defeat: (e, t) => {
    [4, 3, 1, 0].forEach((k, i) => e.tone(t + i * 0.2, { f: note(k, 0), dur: 0.4, type: 'sine', gain: 0.14 }));
    return 1.2;
  },
  ui: (e, t) => e.tone(t, { f: 880, f1: 660, dur: 0.05, type: 'triangle', gain: 0.05 }),
};
