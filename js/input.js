// input.js — keyboard input as named ACTIONS.
//
// The game asks about actions, never raw keys:
//   isDown('dash')        held right now?
//   wasPressed('pause')   pressed since the last endFrame()?
//   endFrame()            clears the per-frame presses
// trigger(action) injects a press (used by the HTML Restart button).
// Mouse input (vent a flask, select a node) is added in a later phase.

/** Action -> key codes (KeyboardEvent.code, layout-independent). */
export const KEY_BINDINGS = {
  up: ['KeyW', 'ArrowUp'],          // drive forward
  down: ['KeyS', 'ArrowDown'],      // reverse / brake
  left: ['KeyA', 'ArrowLeft'],      // steer
  right: ['KeyD', 'ArrowRight'],
  dash: ['ShiftLeft', 'ShiftRight'],
  condense: ['Space'],
  confirm: ['Enter', 'NumpadEnter'],
  pause: ['KeyP', 'Escape'],
  restart: ['KeyR'],
  quit: ['KeyQ'],                   // to the menu from the pause screen
  debug: ['F3'],
  debugWin: ['F6'],                 // debug shortcuts (only while F3 is open)
  debugLose: ['F7'],
};

// Browser defaults to suppress: page scrolling and F3 "find next".
const PREVENT_DEFAULT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'F3', 'F6', 'F7']);

export class Input {
  constructor(target = window) {
    this.codeToActions = new Map();
    for (const [action, codes] of Object.entries(KEY_BINDINGS)) {
      for (const code of codes) {
        if (!this.codeToActions.has(code)) this.codeToActions.set(code, []);
        this.codeToActions.get(code).push(action);
      }
    }
    this.held = new Set();      // key codes currently down
    this.pressed = new Set();   // actions pressed this frame

    target.addEventListener('keydown', (e) => {
      if (PREVENT_DEFAULT.has(e.code)) e.preventDefault();
      const actions = this.codeToActions.get(e.code);
      if (!actions) return;
      this.held.add(e.code);
      if (!e.repeat) actions.forEach((a) => this.pressed.add(a));
    });
    target.addEventListener('keyup', (e) => this.held.delete(e.code));
    target.addEventListener('blur', () => this.clear());
  }

  isDown(action) { return (KEY_BINDINGS[action] ?? []).some((c) => this.held.has(c)); }
  wasPressed(...actions) { return actions.some((a) => this.pressed.has(a)); }
  trigger(action) { this.pressed.add(action); }

  /** Makes a DOM button fire an action. */
  bindButton(el, action) {
    el?.addEventListener('click', () => { el.blur(); this.trigger(action); });
  }

  endFrame() { this.pressed.clear(); }
  clear() { this.held.clear(); this.pressed.clear(); }
}
