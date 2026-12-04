// weights.js — CuckooWeight hazards: heavy brass weights on chains hanging
// from the roof beams (Level 2).
//
// Two kinds, each with its OWN period and phase so the pattern rarely repeats
// (unsynchronised: e.g. 2.3 s, 3.1 s, 3.7 s; set in LEVEL_TUNING, config.js).
// Periods are scaled live by LIVE.WEIGHT_PERIOD (F2); the drop cycle is a
// step-by-step state machine, so changing it never skips a warning:
//
//   drop    idle (raised) for `period`
//           → WARNING (WARN_TIME): chain rattles, a shadow grows on the floor,
//             a cuckoo pops out of its little clock and calls
//           → FALL (FALL_TIME): lands; damages anything under it
//           → DROPPED for `down` s (1.5–3): a solid obstacle on its lane
//           → RAISE (RAISE_TIME): winched back up, harmless → idle …
//   swing   a pendulum weight sweeping back and forth across a horizontal lane
//           (cx ± amp at height y); always dangerous
//
// Each weight answers (all in canvas pixels):
//   damaging   true while it can hurt the rig (falling, or swinging)
//   solid      true while it should block like an obstacle (dropped)
//   x, y       current position of the weight on the floor plane
//   events     one-frame flags set by update(): warned, landed

import { WEIGHTS, LIVE, ARENA, COLORS } from './config.js';

const STATE = { IDLE: 'idle', WARNING: 'warning', FALLING: 'falling', DROPPED: 'dropped', RAISING: 'raising' };
const NEXT = { idle: 'warning', warning: 'falling', falling: 'dropped', dropped: 'raising', raising: 'idle' };

export class CuckooWeight {
  /**
   * @param def  { type: 'drop', x, y, period, phase?, down } or
   *             { type: 'swing', cx, y, amp, period, phase? }
   */
  constructor(def) {
    this.type = def.type ?? 'drop';
    this.basePeriod = def.period;
    this.phase = def.phase ?? 0;
    this.radius = def.radius ?? WEIGHTS.RADIUS;
    this.time = this.phase;           // own clock (animation), offset by the phase
    this.swing = 0;                   // swings completed (swing weights)
    this.events = { warned: false, landed: false };
    if (this.type === 'swing') {
      this.cx = def.cx;
      this.y = def.y;
      this.amp = def.amp;
      this.x = this.cx;
      this.hookX = def.cx;
    } else {
      this.x = def.x;
      this.y = def.y;                  // landing spot on its lane
      this.down = def.down ?? 2;
      this.hookX = def.x;
    }
    this.hookY = ARENA.ROOF_H - 4;
    this.state = STATE.IDLE;
    this.stateTime = 0;
    this.rattle = 0;
    this.advance(this.phase);         // start `phase` seconds into the pattern
    if (this.type === 'swing') this.swing = this.phase / this.period;
  }

  /** Idle time (drop) or full swing time (swing), with the F2 multiplier. */
  get period() { return this.basePeriod * LIVE.WEIGHT_PERIOD; }

  /** Length of each drop state, in order. */
  stateLength(state) {
    return { idle: this.period, warning: WEIGHTS.WARN_TIME, falling: WEIGHTS.FALL_TIME, dropped: this.down, raising: WEIGHTS.RAISE_TIME }[state];
  }

  /** Full drop cycle length. */
  get cycle() { return this.period + WEIGHTS.WARN_TIME + WEIGHTS.FALL_TIME + this.down + WEIGHTS.RAISE_TIME; }

  get damaging() { return this.type === 'swing' || this.state === STATE.FALLING; }
  get solid() { return this.state === STATE.DROPPED; }
  get warning() { return this.state === STATE.WARNING; }

  /** 0..1 progress through the current state (for the drawing). */
  get progress() {
    const len = this.stateLength(this.state);
    return len ? Math.min(1, this.stateTime / len) : 0;
  }

  /** Steps the drop cycle by dt, setting the one-frame events on the way. */
  advance(dt) {
    if (this.type === 'swing') return;
    this.stateTime += dt;
    for (let guard = 0; guard < 10 && this.stateTime >= this.stateLength(this.state); guard++) {
      this.stateTime -= this.stateLength(this.state);
      this.state = NEXT[this.state];
      if (this.state === STATE.WARNING) this.events.warned = true;
      if (this.state === STATE.FALLING) this.events.landed = true;
    }
  }

  update(dt) {
    this.events.warned = false;
    this.events.landed = false;
    this.time += dt;
    if (this.type === 'swing') {
      this.swing += dt / this.period;
      this.x = this.cx + this.amp * Math.sin(2 * Math.PI * this.swing);
      return;
    }
    this.advance(dt);
    this.rattle = this.state === STATE.WARNING ? Math.sin(this.time * 70) * 2.5 : 0;
  }

  /** True if this weight's landing spot is inside a node's dock zone. */
  coversDock(node) {
    return this.type === 'drop' && Math.hypot(this.x - node.dock.x, this.y - node.dock.y) < node.dockRadius + this.radius;
  }

  // ---------------------------------------------------------- drawing

  draw(ctx, time) {
    if (this.type === 'swing') this.drawSwing(ctx, time);
    else this.drawDrop(ctx, time);
    this.drawCuckoo(ctx, time);
  }

  /** Brass weight seen from above: a ribbed cylinder cap. */
  drawWeight(ctx, x, y, scale = 1) {
    const r = this.radius * scale;
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, 1, x, y, r);
    g.addColorStop(0, COLORS.brassLight);
    g.addColorStop(0.6, COLORS.brass);
    g.addColorStop(1, COLORS.brassDark);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = COLORS.copperDark;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r * 0.7, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, r * 0.35, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = COLORS.iron;                    // hook eye on top
    ctx.beginPath(); ctx.arc(x, y, r * 0.15, 0, Math.PI * 2); ctx.fill();
  }

  drawChain(ctx, x1, y1, x2, y2, jitter = 0) {
    ctx.save();
    ctx.strokeStyle = COLORS.steel;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo((x1 + x2) / 2 + jitter * 2, (y1 + y2) / 2, x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  drawDrop(ctx) {
    const { x, y } = this;
    const raisedY = this.hookY + 22;      // a raised weight hangs just under the beam
    // Floor shadow: faint while idle, growing dark during the warning
    let shadow = 0.12, shadowR = this.radius * 0.6;
    if (this.state === STATE.WARNING) { shadow = 0.15 + this.progress * 0.45; shadowR = this.radius * (0.6 + this.progress * 0.5); }
    if (this.state === STATE.FALLING || this.state === STATE.DROPPED) { shadow = 0.5; shadowR = this.radius * 1.1; }
    ctx.fillStyle = `rgba(0, 0, 0, ${shadow})`;
    ctx.beginPath(); ctx.ellipse(x + 3, y + 5, shadowR, shadowR * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    if (this.state === STATE.WARNING) {
      ctx.strokeStyle = `rgba(255, 90, 60, ${0.4 + Math.sin(this.time * 18) * 0.3})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.arc(x, y, this.radius + 4, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    // Where the weight is: raised (near the beam), falling, dropped, raising
    let wy = raisedY, scale = 0.7;
    if (this.state === STATE.FALLING) { wy = raisedY + (y - raisedY) * this.progress; scale = 0.7 + 0.3 * this.progress; }
    if (this.state === STATE.DROPPED) { wy = y; scale = 1; }
    if (this.state === STATE.RAISING) { wy = y + (raisedY - y) * this.progress; scale = 1 - 0.3 * this.progress; }
    this.drawChain(ctx, this.hookX, this.hookY, x, wy - this.radius * scale, this.rattle);
    this.drawWeight(ctx, x + this.rattle, wy, scale);
    if (this.state === STATE.DROPPED && this.stateTime < 0.25) {        // dust ring on impact
      const k = this.stateTime / 0.25;
      ctx.strokeStyle = `rgba(200, 180, 150, ${0.6 * (1 - k)})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, this.radius + 6 + k * 24, 0, Math.PI * 2); ctx.stroke();
    }
  }

  drawSwing(ctx) {
    ctx.strokeStyle = 'rgba(255, 90, 60, 0.18)';                       // the swept lane
    ctx.lineWidth = this.radius * 2;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(this.cx - this.amp, this.y); ctx.lineTo(this.cx + this.amp, this.y); ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath(); ctx.ellipse(this.x + 3, this.y + 5, this.radius, this.radius * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    this.drawChain(ctx, this.hookX, this.hookY, this.x, this.y - this.radius);
    this.drawWeight(ctx, this.x, this.y);
  }

  /** Tiny cuckoo clock on the roof beam; the bird pops out during the warning. */
  drawCuckoo(ctx, time) {
    if (this.type === 'swing') return;
    const hx = this.hookX, hy = 22;
    ctx.save();
    ctx.fillStyle = COLORS.woodLight;                                   // the clock house
    ctx.beginPath(); ctx.moveTo(hx - 12, hy - 2); ctx.lineTo(hx, hy - 12); ctx.lineTo(hx + 12, hy - 2); ctx.closePath(); ctx.fill();
    ctx.fillRect(hx - 10, hy - 2, 20, 16);
    ctx.fillStyle = '#120b07';
    ctx.fillRect(hx - 4, hy + 2, 8, 8);                                 // little door
    if (this.state === STATE.WARNING) {
      const out = Math.min(1, this.progress * 3) * (this.progress > 0.8 ? (1 - this.progress) * 5 : 1);
      const by = hy + 6 + out * 14;
      ctx.strokeStyle = COLORS.brassDark; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(hx, hy + 6); ctx.lineTo(hx, by); ctx.stroke();
      ctx.fillStyle = '#8a5a33';                                        // the bird
      ctx.beginPath(); ctx.ellipse(hx, by + 4, 6, 4.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f0b030';                                        // beak (open/close)
      ctx.beginPath(); ctx.moveTo(hx + 5, by + 3); ctx.lineTo(hx + 10, by + 4 + Math.sin(time * 20) * 1.5); ctx.lineTo(hx + 5, by + 6); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(hx + 2, by + 2, 1.3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

/** Builds a level's weights (empty when it has none). */
export function createWeights(level) {
  return (level.weights ?? []).map((def) => new CuckooWeight(def));
}
