const MOVE_KEYS = {
  KeyW: "up", ArrowUp: "up",
  KeyS: "down", ArrowDown: "down",
  KeyA: "left", ArrowLeft: "left",
  KeyD: "right", ArrowRight: "right"
};

export class Input {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.opts = opts || {};
    this.keys = new Set();
    this.move = { x: 0, y: 0 };
    this.facing = { x: 0, y: -1 };
    this.dashBuffer = 0;
    this.dashPoint = { x: 0, y: 0, valid: false, at: -999 };
    this.pointer = { x: 0, y: 0, down: false, kind: "mouse", active: false };
    this.stick = { active: false, id: null, ox: 0, oy: 0, dx: 0, dy: 0, mag: 0 };
    this.stickEl = null;
    this.knobEl = null;
    this.isTouch = false;
    this.onPause = null;
    this.onAnyInput = null;
    this.time = 0;
    this._bind();
  }

  attachStick(el, knob) { this.stickEl = el; this.knobEl = knob; }

  _bind() {
    const c = this.canvas;
    window.addEventListener("keydown", (e) => {
      const m = MOVE_KEYS[e.code];
      if (m || e.code === "Space" || e.code === "ShiftLeft" || e.code === "KeyJ") {
        if (e.code === "Space" || m) e.preventDefault();
      }
      this.isTouch = false;
      if (this.onAnyInput) this.onAnyInput();
      if (e.code === "Escape" || e.code === "KeyP") {
        if (this.onPause) this.onPause();
        return;
      }
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === "Space" || e.code === "ShiftLeft" || e.code === "KeyJ") {
        this.dashBuffer = 0.14;
        this.dashPoint.valid = false;
      }
    }, { passive: false });

    window.addEventListener("keyup", (e) => { this.keys.delete(e.code); });

    window.addEventListener("blur", () => {
      this.keys.clear();
      this.move.x = 0; this.move.y = 0;
      this.dashBuffer = 0;
      this._endStick();
    });

    c.addEventListener("contextmenu", (e) => e.preventDefault());

    c.addEventListener("pointerdown", (e) => {
      this.isTouch = e.pointerType === "touch";
      if (this.onAnyInput) this.onAnyInput();
      this.pointer.kind = this.isTouch ? "touch" : "mouse";
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
      this.pointer.down = true;
      this.pointer.active = true;
      document.body.classList.toggle("touch", this.isTouch);
      if (this.isTouch) {
        const rightSide = e.clientX > window.innerWidth * 0.52;
        if (!rightSide && !this.stick.active) {
          this._startStick(e);
        } else {
          this._requestDash(e.clientX, e.clientY);
        }
      } else {
        this._requestDash(e.clientX, e.clientY);
      }
      try { c.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
    }, { passive: false });

    c.addEventListener("pointermove", (e) => {
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
      this.pointer.active = true;
      if (this.isTouch && this.stick.active && e.pointerId === this.stick.id) {
        const dx = e.clientX - this.stick.ox;
        const dy = e.clientY - this.stick.oy;
        const max = 58;
        const len = Math.hypot(dx, dy);
        const cl = len > max ? max / len : 1;
        this.stick.dx = dx * cl / max;
        this.stick.dy = dy * cl / max;
        this.stick.mag = Math.min(1, len / max);
        this._drawStick();
      }
    }, { passive: true });

    const up = (e) => {
      this.pointer.down = false;
      if (this.isTouch && this.stick.active && e.pointerId === this.stick.id) this._endStick();
    };
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    window.addEventListener("pointerup", up);

    window.addEventListener("touchstart", () => { document.body.classList.add("touch"); }, { passive: true, once: true });
  }

  _startStick(e) {
    this.stick.active = true;
    this.stick.id = e.pointerId;
    this.stick.ox = e.clientX;
    this.stick.oy = e.clientY;
    this.stick.dx = 0; this.stick.dy = 0; this.stick.mag = 0;
    if (this.stickEl) {
      this.stickEl.classList.remove("hidden");
      this.stickEl.style.left = e.clientX + "px";
      this.stickEl.style.top = e.clientY + "px";
    }
    this._drawStick();
  }

  _drawStick() {
    if (!this.knobEl) return;
    this.knobEl.style.transform = "translate(" + (this.stick.dx * 46) + "px," + (this.stick.dy * 46) + "px)";
  }

  _endStick() {
    this.stick.active = false;
    this.stick.id = null;
    this.stick.dx = 0; this.stick.dy = 0; this.stick.mag = 0;
    if (this.stickEl) this.stickEl.classList.add("hidden");
  }

  _requestDash(x, y) {
    this.dashBuffer = 0.16;
    this.dashPoint.x = x;
    this.dashPoint.y = y;
    this.dashPoint.valid = true;
    this.dashPoint.at = this.time;
  }

  getAimRequest() {
    return this.dashPoint.valid && this.time - this.dashPoint.at < 0.3 ? this.dashPoint : null;
  }

  poll(dt) {
    this.time += dt;
    let x = 0, y = 0;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) x -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) x += 1;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) y -= 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) y += 1;
    if (this.stick.active) { x += this.stick.dx; y += this.stick.dy; }

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < pads.length; i++) {
      const g = pads[i];
      if (!g) continue;
      const ax = g.axes[0] || 0;
      const ay = g.axes[1] || 0;
      if (Math.abs(ax) > 0.22 || Math.abs(ay) > 0.22) { x += ax; y += ay; }
      const btn = g.buttons[0] || g.buttons[5];
      if (btn && btn.pressed && !this._padDash) { this.dashBuffer = 0.14; this.dashPoint.valid = false; }
      this._padDash = !!(btn && btn.pressed);
    }

    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    this.move.x = x; this.move.y = y;
    if (len > 0.12) {
      const l = Math.hypot(x, y) || 1;
      this.facing.x = x / l; this.facing.y = y / l;
    }
    if (this.dashBuffer > 0) this.dashBuffer -= dt;
  }

  consumeDash() {
    if (this.dashBuffer > 0) { this.dashBuffer = 0; return true; }
    return false;
  }
}
