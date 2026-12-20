// 輸入：WASD／方向鍵，以及觸控（或滑鼠拖曳）虛擬搖桿。getMove() 回傳長度 ≤ 1 的移動向量。

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
};

export class Input {
  constructor(canvas, { joystickRadius = 56 } = {}) {
    this.canvas = canvas;
    this.radius = joystickRadius;
    this.dirs = { up: false, down: false, left: false, right: false };
    this.joy = { active: false, id: -1, ox: 0, oy: 0, x: 0, y: 0 };
    this.enabled = true;
    this._move = { x: 0, y: 0 };

    this._onKeyDown = (e) => {
      const d = KEYMAP[e.code];
      if (!d) return;
      this.dirs[d] = true;
      if (e.code.startsWith('Arrow')) e.preventDefault();
    };
    this._onKeyUp = (e) => {
      const d = KEYMAP[e.code];
      if (d) this.dirs[d] = false;
    };
    this._onBlur = () => this.reset();
    this._onPointerDown = (e) => {
      if (!this.enabled || this.joy.active) return;
      const p = this._local(e);
      this.joy = { active: true, id: e.pointerId, ox: p.x, oy: p.y, x: p.x, y: p.y };
      canvas.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    };
    this._onPointerMove = (e) => {
      if (!this.joy.active || e.pointerId !== this.joy.id) return;
      const p = this._local(e);
      this.joy.x = p.x;
      this.joy.y = p.y;
    };
    this._onPointerUp = (e) => {
      if (e.pointerId !== this.joy.id) return;
      this.joy.active = false;
      this.joy.id = -1;
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    canvas.addEventListener('pointerdown', this._onPointerDown);
    canvas.addEventListener('pointermove', this._onPointerMove);
    canvas.addEventListener('pointerup', this._onPointerUp);
    canvas.addEventListener('pointercancel', this._onPointerUp);
  }

  _local(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  reset() {
    for (const k in this.dirs) this.dirs[k] = false;
    this.joy.active = false;
    this.joy.id = -1;
  }

  getMove() {
    const m = this._move;
    m.x = 0;
    m.y = 0;
    if (!this.enabled) return m;
    if (this.joy.active) {
      const dx = this.joy.x - this.joy.ox;
      const dy = this.joy.y - this.joy.oy;
      const d = Math.hypot(dx, dy);
      if (d > 6) {
        const k = Math.min(1, d / this.radius) / d;
        m.x = dx * k;
        m.y = dy * k;
      }
      return m;
    }
    m.x = (this.dirs.right ? 1 : 0) - (this.dirs.left ? 1 : 0);
    m.y = (this.dirs.down ? 1 : 0) - (this.dirs.up ? 1 : 0);
    if (m.x && m.y) {
      m.x *= Math.SQRT1_2;
      m.y *= Math.SQRT1_2;
    }
    return m;
  }

  /** 在螢幕座標（CSS px）畫搖桿。 */
  drawJoystick(ctx) {
    if (!this.joy.active) return;
    const { ox, oy, x, y } = this.joy;
    let dx = x - ox;
    let dy = y - oy;
    const d = Math.hypot(dx, dy);
    if (d > this.radius) {
      dx = (dx / d) * this.radius;
      dy = (dy / d) * this.radius;
    }
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.strokeStyle = 'rgba(43,42,40,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ox, oy, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = 'rgba(43,42,40,0.55)';
    ctx.beginPath();
    ctx.arc(ox + dx, oy + dy, this.radius * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointercancel', this._onPointerUp);
  }
}
