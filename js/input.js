// input.js — Input manager: keyboard ACTIONS + mouse in canvas coordinates.
//
// Keyboard (the game asks about actions, never raw keys):
//   isDown('dash')         held right now?
//   wasPressed('pause')    pressed since the last endFrame()?
//   trigger(action)        inject a press (the HTML Restart button uses it)
//
// Mouse (input.mouse):
//   x, y                   position in CANVAS pixels (CSS scaling handled)
//   inside                 pointer is over the canvas
//   down                   left button held
//   clicked                left click happened this frame (cleared by endFrame)
//   click                  { x, y } of that click
//   over(x, y, w, h) / overCircle(cx, cy, r)   hover tests
//   setCursor(style)       e.g. 'pointer' while hovering something clickable
//
// endFrame() clears per-frame presses and clicks; call it once per update.

/** Action -> key codes (KeyboardEvent.code, layout-independent). */
export const KEY_BINDINGS = {
  throttle: ['KeyW', 'ArrowUp'],       // accelerate forward
  brake: ['KeyS', 'ArrowDown'],        // brake, then reverse
  left: ['KeyA', 'ArrowLeft'],         // steer
  right: ['KeyD', 'ArrowRight'],
  dash: ['ShiftLeft', 'ShiftRight'],
  condense: ['Space'],                 // strike on the pendulum chime
  dock: ['KeyE'],                      // dock at / undock from a node
  swapCell: ['KeyQ'],                  // swap the active battery cell
  pause: ['KeyP'],
  back: ['Escape'],                    // menu from pause / briefing / end screens (pauses while playing)
  restart: ['KeyR'],                   // instant restart
  mute: ['KeyM'],                      // toggle sound (remembered)
  confirm: ['Enter', 'NumpadEnter'],
  tuning: ['F2'],                      // live-tuning panel (balancing aid)
  debug: ['F3'],
  debugHitboxes: ['F4'],               // draw every hitbox
  debugWin: ['F6'],                    // debug shortcuts (only while F3 is open)
  debugLose: ['F7'],
};

// Browser defaults to suppress: arrow/space page scrolling, F3 "find next".
const PREVENT_DEFAULT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'F2', 'F3', 'F4', 'F6', 'F7']);

// ==========================================================================
// Mouse
// ==========================================================================

export class Mouse {
  /** @param canvas  the game canvas (positions are mapped into its pixel space) */
  constructor(canvas) {
    this.canvas = canvas;
    this.x = 0;
    this.y = 0;
    this.inside = false;
    this.down = false;
    this.clicked = false;
    this.click = null;
    if (!canvas?.addEventListener) return;

    canvas.addEventListener('pointermove', (e) => this.track(e));
    canvas.addEventListener('pointerleave', () => { this.inside = false; this.down = false; });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;               // left button only
      this.track(e);
      this.down = true;
      this.clicked = true;
      this.click = { x: this.x, y: this.y };
    });
    window.addEventListener('pointerup', (e) => { if (e.button === 0) this.down = false; });
  }

  /**
   * Converts client (CSS) coordinates to canvas pixels. The canvas is drawn
   * at 1024×640 but may be displayed smaller or larger by CSS.
   */
  toCanvas(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = this.canvas.width / (rect.width || this.canvas.width);
    const sy = this.canvas.height / (rect.height || this.canvas.height);
    return { x: (clientX - rect.left) * sx, y: (clientY - rect.top) * sy };
  }

  track(e) {
    const p = this.toCanvas(e.clientX, e.clientY);
    this.x = p.x;
    this.y = p.y;
    this.inside = p.x >= 0 && p.y >= 0 && p.x <= this.canvas.width && p.y <= this.canvas.height;
  }

  /** Hover test against a rectangle (canvas pixels). */
  over(x, y, w, h) {
    return this.inside && this.x >= x && this.x <= x + w && this.y >= y && this.y <= y + h;
  }

  /** Hover test against a circle (canvas pixels). */
  overCircle(cx, cy, r) {
    return this.inside && (this.x - cx) ** 2 + (this.y - cy) ** 2 <= r * r;
  }

  /** True if this frame's click landed inside the rectangle / circle. */
  clickedIn(x, y, w, h) {
    return this.clicked && this.click.x >= x && this.click.x <= x + w && this.click.y >= y && this.click.y <= y + h;
  }
  clickedInCircle(cx, cy, r) {
    return this.clicked && (this.click.x - cx) ** 2 + (this.click.y - cy) ** 2 <= r * r;
  }

  setCursor(style = 'default') {
    if (this.canvas?.style && this.canvas.style.cursor !== style) this.canvas.style.cursor = style;
  }

  endFrame() {
    this.clicked = false;
    this.click = null;
  }
}

// ==========================================================================
// Input (keyboard + mouse)
// ==========================================================================

export class Input {
  /**
   * @param canvas  game canvas, for mouse coordinates
   * @param target  where keyboard events are read (window)
   */
  constructor(canvas = null, target = window) {
    this.codeToActions = new Map();
    for (const [action, codes] of Object.entries(KEY_BINDINGS)) {
      for (const code of codes) {
        if (!this.codeToActions.has(code)) this.codeToActions.set(code, []);
        this.codeToActions.get(code).push(action);
      }
    }
    this.held = new Set();      // key codes currently down
    this.pressed = new Set();   // actions pressed this frame
    this.mouse = new Mouse(canvas);

    target.addEventListener('keydown', (e) => {
      // A focused slider (F2 panel) keeps its arrow keys; F2 itself still toggles.
      if (e.target?.tagName === 'INPUT' && e.code !== 'F2') return;
      if (PREVENT_DEFAULT.has(e.code)) e.preventDefault();
      const actions = this.codeToActions.get(e.code);
      if (!actions) return;
      this.held.add(e.code);
      if (!e.repeat) actions.forEach((a) => this.pressed.add(a));
    });
    target.addEventListener('keyup', (e) => this.held.delete(e.code));
    // Keys released while the window is unfocused would otherwise stay held.
    target.addEventListener('blur', () => this.clear());
  }

  /** True while any key bound to the action is held. */
  isDown(action) { return (KEY_BINDINGS[action] ?? []).some((c) => this.held.has(c)); }

  /** True if any of the actions was pressed this frame. */
  wasPressed(...actions) { return actions.some((a) => this.pressed.has(a)); }

  /** Injects an action press (as if its key was pressed this frame). */
  trigger(action) { this.pressed.add(action); }

  /** Makes a DOM button fire an action. */
  bindButton(el, action) {
    el?.addEventListener('click', () => { el.blur(); this.trigger(action); });
  }

  /** Call once at the end of every update. */
  endFrame() {
    this.pressed.clear();
    this.mouse.endFrame();
  }

  clear() {
    this.held.clear();
    this.pressed.clear();
    this.mouse.down = false;
  }
}
