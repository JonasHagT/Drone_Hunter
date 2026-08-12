const TEXT_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

function isTypingTarget(target) {
  if (!target || !target.tagName) return false;
  return TEXT_TAGS.has(target.tagName) || target.isContentEditable === true;
}

export class Input {
  constructor(target = window) {
    this.keys = new Set();
    this._justPressed = new Set();
    this._target = target;
    this.enabled = false;
    /** When set, axis() returns this instead of keyboard (Claude / auto pilot). */
    this.override = null;

    this._onKeyDown = (e) => {
      // Typing in a form field must never be captured as flight input
      if (isTypingTarget(e.target)) return;
      if (!this.keys.has(e.code)) this._justPressed.add(e.code);
      this.keys.add(e.code);
      // Only steal scroll keys while actually flying
      if (this.enabled && ["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
        e.preventDefault();
      }
    };
    this._onKeyUp = (e) => {
      if (isTypingTarget(e.target)) return;
      this.keys.delete(e.code);
    };

    target.addEventListener("keydown", this._onKeyDown);
    target.addEventListener("keyup", this._onKeyUp);
  }

  bindCanvas(_canvas) {
    // keyboard-only controls — no pointer lock / mouse look
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this._justPressed.clear();
      this.override = null;
    }
  }

  setOverride(axis) {
    this.override = axis;
  }

  clearOverride() {
    this.override = null;
  }

  /** True once per key press (clears the edge). */
  consumePress(code) {
    if (!this._justPressed.has(code)) return false;
    this._justPressed.delete(code);
    return true;
  }

  /**
   * x = turn (A/D), z = forward/back (W/S), y = climb/descend
   */
  axis() {
    if (!this.enabled) return { x: 0, y: 0, z: 0 };
    if (this.override) {
      return {
        x: this.override.x || 0,
        y: this.override.y || 0,
        z: this.override.z || 0,
      };
    }
    let x = 0;
    let z = 0;
    let y = 0;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) x += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) x -= 1;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) z -= 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) z += 1;
    if (this.keys.has("Space")) y += 1;
    if (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight")) y -= 1;
    return { x, y, z };
  }

  dispose() {
    this._target.removeEventListener("keydown", this._onKeyDown);
    this._target.removeEventListener("keyup", this._onKeyUp);
  }
}
