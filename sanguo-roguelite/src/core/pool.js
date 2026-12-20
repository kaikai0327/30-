// 物件池：敵人、投射物、經驗寶珠、跳字、特效全部重複使用，避免大量 new 造成 GC 卡頓。
// active 為存活物件陣列（順序不保證）；回收時用「與最後一個交換」O(1) 移除。

export class Pool {
  /**
   * @param {() => object} create 建立新物件
   * @param {(o: object) => void} reset 取用前重設欄位
   * @param {{ initial?: number, max?: number }} [opts] max 為同時存活上限（效能護欄）
   */
  constructor(create, reset, { initial = 0, max = Infinity } = {}) {
    this._create = create;
    this._reset = reset;
    this.max = max;
    this.free = [];
    this.active = [];
    for (let i = 0; i < initial; i++) this.free.push(create());
  }

  get count() {
    return this.active.length;
  }

  get full() {
    return this.active.length >= this.max;
  }

  /** 取用一個物件；達上限時回傳 null，呼叫端需自行略過。 */
  acquire() {
    if (this.active.length >= this.max) return null;
    const o = this.free.pop() || this._create();
    this._reset(o);
    this.active.push(o);
    return o;
  }

  releaseAt(i) {
    const o = this.active[i];
    const last = this.active.pop();
    if (i < this.active.length) this.active[i] = last;
    this.free.push(o);
  }

  /** 由後往前掃描，回收符合條件的物件。 */
  sweep(isDead) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      if (isDead(this.active[i])) this.releaseAt(i);
    }
  }

  releaseAll() {
    while (this.active.length) this.free.push(this.active.pop());
  }
}
