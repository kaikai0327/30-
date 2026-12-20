// 核心狀態機與固定時間步長主迴圈。
// 狀態：title（v0.5 起為主城大廳）→ modes（副本選單）→ formation（編隊）→ battle ⇄ levelup_draft → result
//       title ⇄ gacha（招募）、title ⇄ roster（武將總覽／詳情養成）
// 邏輯以固定 1/60 秒更新（不同裝置、掉幀時結果一致），渲染每個畫面一次並帶入插值 alpha。

export { Pool } from './pool.js';

export const STATES = Object.freeze({
  TITLE: 'title',
  MODES: 'modes',
  FORMATION: 'formation',
  GACHA: 'gacha',
  ROSTER: 'roster',
  BATTLE: 'battle',
  LEVELUP_DRAFT: 'levelup_draft',
  RESULT: 'result',
});

/** 合法轉換表；不在表上的轉換會被拒絕並在 console 警告。 */
export const TRANSITIONS = Object.freeze({
  [STATES.TITLE]: [STATES.MODES, STATES.FORMATION, STATES.GACHA, STATES.ROSTER, STATES.BATTLE],
  [STATES.MODES]: [STATES.TITLE, STATES.FORMATION, STATES.BATTLE],
  [STATES.FORMATION]: [STATES.TITLE, STATES.MODES, STATES.BATTLE, STATES.ROSTER, STATES.GACHA],
  [STATES.GACHA]: [STATES.TITLE, STATES.ROSTER, STATES.FORMATION],
  [STATES.ROSTER]: [STATES.TITLE, STATES.GACHA, STATES.FORMATION],
  [STATES.BATTLE]: [STATES.LEVELUP_DRAFT, STATES.RESULT],
  [STATES.LEVELUP_DRAFT]: [STATES.BATTLE],
  [STATES.RESULT]: [STATES.FORMATION, STATES.MODES, STATES.TITLE, STATES.BATTLE], // v0.8：一鍵重試同關卡
});

const STATE_NAMES = new Set(Object.values(STATES));

export class StateMachine {
  constructor(context = {}) {
    this.ctx = context;
    this.handlers = new Map();
    this.currentName = null;
    this.current = null;
    this.listeners = new Set();
    this._changing = false;
    this._queued = null;
  }

  /** handlers: { enter(ctx, payload, prev), exit(ctx, next), update(ctx, dt), render(ctx, alpha) } */
  register(name, handlers) {
    if (!STATE_NAMES.has(name)) throw new Error(`未知狀態：${name}`);
    this.handlers.set(name, handlers);
    return this;
  }

  canChange(to) {
    if (this.currentName === null) return to === STATES.TITLE;
    return (TRANSITIONS[this.currentName] || []).includes(to);
  }

  /** 切換狀態；在 enter/exit 內呼叫時會排到本次切換完成後再執行。 */
  change(to, payload = {}) {
    if (this._changing) {
      this._queued = [to, payload];
      return true;
    }
    if (!this.canChange(to)) {
      console.warn(`[state] 拒絕轉換 ${this.currentName} → ${to}`);
      return false;
    }
    this._changing = true;
    const prev = this.currentName;
    this.current?.exit?.(this.ctx, to);
    this.currentName = to;
    this.current = this.handlers.get(to) || null;
    this.current?.enter?.(this.ctx, payload, prev);
    for (const fn of this.listeners) fn(to, prev);
    this._changing = false;
    if (this._queued) {
      const [next, p] = this._queued;
      this._queued = null;
      this.change(next, p);
    }
    return true;
  }

  is(name) {
    return this.currentName === name;
  }

  update(dt) {
    this.current?.update?.(this.ctx, dt);
  }

  render(alpha) {
    this.current?.render?.(this.ctx, alpha);
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export class GameLoop {
  /**
   * @param {{ update:(dt:number)=>void, render:(alpha:number)=>void, step?:number, maxFrameTime?:number, maxSteps?:number }} o
   */
  constructor({ update, render, step = 1 / 60, maxFrameTime = 0.25, maxSteps = 8 }) {
    this.update = update;
    this.render = render;
    this.step = step;
    this.maxFrameTime = maxFrameTime;
    this.maxSteps = maxSteps;
    this.running = false;
    this.acc = 0;
    this.last = 0;
    this.fps = 60;
    this._raf = 0;
    this._frame = this._frame.bind(this);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.acc = 0;
    this.last = performance.now();
    this._raf = requestAnimationFrame(this._frame);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this._raf);
  }

  _frame(now) {
    if (!this.running) return;
    let ft = (now - this.last) / 1000;
    this.last = now;
    if (ft > this.maxFrameTime) ft = this.maxFrameTime; // 切回分頁時不暴衝
    if (ft > 0) this.fps += (1 / ft - this.fps) * 0.05;
    this.acc += ft;
    let steps = 0;
    while (this.acc >= this.step && steps < this.maxSteps) {
      this.update(this.step);
      this.acc -= this.step;
      steps++;
    }
    if (steps >= this.maxSteps) this.acc = 0; // 裝置跟不上時丟棄積欠，避免死亡螺旋
    this.render(this.acc / this.step);
    this._raf = requestAnimationFrame(this._frame);
  }
}
