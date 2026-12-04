// pendulum.js — the condense mechanic, shown while the rig is docked.
//
// A pendulum swings across an arc:  angle = AMPLITUDE · sin(2π · phase), where
// phase advances by dt / period (so the F2 period slider never makes it jump).
// A CHIME ZONE (centre angle ± width/2) is highlighted on the arc. Pressing
// SPACE grades the bob's distance from the zone centre:
//   inside the inner PERFECT_SHARE of the zone  -> PERFECT  (+34 purity)
//   anywhere else inside the zone              -> GOOD     (+20 purity)
//   outside the zone                            -> MISS     (−15 purity, +10 heat)
// PERFECT and GOOD ring the chime; CHIMES_PER_FRACTION chimes condense one
// fraction. Purity is the running total clamped to 0–100 when read, so an
// early MISS still costs 15 (it can't be "absorbed" by a purity of 0). A short
// lockout after each press stops SPACE-mashing.
//
// Pendulum holds the state; drawPendulumPanel() draws the brass overlay.

import { PENDULUM, LIVE, COLORS, CANVAS_W, CANVAS_H, font } from './config.js';
import { toRoman } from './node.js';

export const GRADE = Object.freeze({ PERFECT: 'PERFECT', GOOD: 'GOOD', MISS: 'MISS' });

const GRADE_COLOR = { PERFECT: '#ffe27a', GOOD: '#8ee08a', MISS: '#ff6b4a' };

export class Pendulum {
  /**
   * @param stage   fraction stage being condensed (1, 2, 3…)
   * @param period  seconds per full swing
   * @param chimeAngle, chimeWidth  zone centre and width in radians
   */
  constructor({ stage = 1, period = PENDULUM.PERIOD, chimeAngle = PENDULUM.CHIME_ANGLE, chimeWidth = PENDULUM.CHIME_WIDTH } = {}) {
    this.stage = stage;
    this.basePeriod = period;  // as configured; the live period includes LIVE.PENDULUM_PERIOD
    this.amplitude = PENDULUM.AMPLITUDE;
    this.chimeAngle = chimeAngle;
    this.baseWidth = chimeWidth;
    this.time = 0;             // s spent swinging
    this.phase = 0;            // swings completed (fractional)
    this.chimes = [];          // grades of the chimes rung so far (PERFECT / GOOD)
    this.rawPurity = 0;        // running total of purity changes (may dip below 0)
    this.misses = 0;
    this.lockout = 0;
    this.lastResult = null;    // { grade, age } for the flash text
    this.rings = [];           // chime ripples { age }
  }

  /** Venting while condensing: this stage loses `amount` purity. */
  vent(amount) { this.rawPurity -= amount; }

  /** Purity of this fraction, 0–100. */
  get purity() { return Math.max(0, Math.min(100, this.rawPurity)); }

  /** Live period and zone width (F2 multipliers applied). */
  get period() { return this.basePeriod * LIVE.PENDULUM_PERIOD; }
  get chimeWidth() { return this.baseWidth * LIVE.CHIME_WIDTH; }
  get angle() { return this.amplitude * Math.sin(2 * Math.PI * this.phase); }
  get complete() { return this.chimes.length >= PENDULUM.CHIMES_PER_FRACTION; }
  get halfWidth() { return this.chimeWidth / 2; }

  update(dt) {
    if (!this.complete) { this.time += dt; this.phase += dt / this.period; }
    this.lockout = Math.max(0, this.lockout - dt);
    if (this.lastResult) this.lastResult.age += dt;
    for (const r of this.rings) r.age += dt;
    this.rings = this.rings.filter((r) => r.age < 0.6);
  }

  /** Grade for the bob at `angle`: distance from the zone centre vs the zone size. */
  gradeAt(angle) {
    const d = Math.abs(angle - this.chimeAngle);
    if (d <= this.halfWidth * PENDULUM.PERFECT_SHARE) return GRADE.PERFECT;
    if (d <= this.halfWidth) return GRADE.GOOD;
    return GRADE.MISS;
  }

  /**
   * SPACE: strike now. Returns null if ignored (lockout or fraction already
   * done), else { grade, purityDelta, heat, accuracy, complete }.
   */
  strike() {
    if (this.complete || this.lockout > 0) return null;
    this.lockout = PENDULUM.PRESS_LOCKOUT;
    const angle = this.angle;
    const grade = this.gradeAt(angle);
    const accuracy = Math.max(0, 1 - Math.abs(angle - this.chimeAngle) / this.halfWidth);   // 1 = dead centre
    let purityDelta = 0, heat = 0;
    if (grade === GRADE.PERFECT) purityDelta = PENDULUM.PERFECT_PURITY;
    else if (grade === GRADE.GOOD) purityDelta = PENDULUM.GOOD_PURITY;
    else { purityDelta = PENDULUM.MISS_PURITY; heat = PENDULUM.MISS_HEAT; this.misses++; }
    this.rawPurity += purityDelta;
    if (grade !== GRADE.MISS) { this.chimes.push(grade); this.rings.push({ age: 0 }); }
    this.lastResult = { grade, age: 0 };
    return { grade, purityDelta, heat, accuracy, complete: this.complete };
  }
}

// ==========================================================================
// Overlay panel (brass styling), placed beside the docked node
// ==========================================================================

export const PANEL_W = 240;
export const PANEL_H = 214;

/** Panel position: beside the node, on the side with more room, kept on screen. */
export function panelRect(node) {
  const right = node.x < CANVAS_W / 2;
  let x = right ? node.x + node.radius + 60 : node.x - node.radius - 60 - PANEL_W;
  let y = node.y - PANEL_H / 2;
  x = Math.max(24, Math.min(CANVAS_W - PANEL_W - 24, x));
  y = Math.max(80, Math.min(CANVAS_H - PANEL_H - 24, y));
  return { x, y, w: PANEL_W, h: PANEL_H };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Draws the condense panel: title, arc track with the chime zone (inner
 * PERFECT band), the swinging pendulum, chime pips, purity bar and the last
 * grade.
 */
export function drawPendulumPanel(ctx, p, node, time) {
  const { x, y, w, h } = panelRect(node);
  ctx.save();

  // Panel: dark wood, double brass frame, copper rivets
  ctx.fillStyle = COLORS.shadow;
  roundRect(ctx, x + 5, y + 7, w, h, 10); ctx.fill();
  const wood = ctx.createLinearGradient(0, y, 0, y + h);
  wood.addColorStop(0, 'rgba(74, 47, 28, 0.96)');
  wood.addColorStop(1, 'rgba(36, 22, 13, 0.96)');
  ctx.fillStyle = wood;
  roundRect(ctx, x, y, w, h, 10); ctx.fill();
  ctx.lineWidth = 4; ctx.strokeStyle = COLORS.brass; ctx.stroke();
  ctx.lineWidth = 1; ctx.strokeStyle = COLORS.brassLight;
  roundRect(ctx, x + 6, y + 6, w - 12, h - 12, 7); ctx.stroke();
  for (const [rx, ry] of [[x + 12, y + 12], [x + w - 12, y + 12], [x + 12, y + h - 12], [x + w - 12, y + h - 12]]) {
    ctx.fillStyle = COLORS.copper; ctx.beginPath(); ctx.arc(rx, ry, 3, 0, Math.PI * 2); ctx.fill();
  }

  // Title
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(15, 700);
  ctx.fillStyle = COLORS.brassLight;
  ctx.fillText(`Condense · Fraction ${toRoman(p.stage)}`, x + w / 2, y + 22);

  // Pendulum geometry: pivot near the top, arc below
  const px = x + w / 2, py = y + 40, L = 92;
  const at = (a, len = L) => ({ x: px + Math.sin(a) * len, y: py + Math.cos(a) * len });

  // Arc track
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
  ctx.lineWidth = 12;
  ctx.beginPath(); ctx.arc(px, py, L, Math.PI / 2 - p.amplitude, Math.PI / 2 + p.amplitude); ctx.stroke();
  ctx.strokeStyle = COLORS.brassDark;
  ctx.lineWidth = 8;
  ctx.stroke();

  // Chime zone: GOOD band, then the PERFECT core (angles measured from straight down)
  const zoneArc = (half, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(px, py, L, Math.PI / 2 - p.chimeAngle - half, Math.PI / 2 - p.chimeAngle + half);
    ctx.stroke();
  };
  const glow = 0.75 + Math.sin(time * 5) * 0.25;
  zoneArc(p.halfWidth, `rgba(142, 224, 138, ${0.55 * glow})`, 12);
  zoneArc(p.halfWidth * PENDULUM.PERFECT_SHARE, `rgba(255, 226, 122, ${glow})`, 14);
  ctx.lineCap = 'butt';

  // Bell icon at the zone centre, with ripples when a chime rings
  const bell = at(p.chimeAngle, L + 20);
  for (const r of p.rings) {
    ctx.strokeStyle = `rgba(255, 226, 122, ${1 - r.age / 0.6})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(bell.x, bell.y, 6 + r.age * 40, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = COLORS.brassLight;
  ctx.beginPath();
  ctx.moveTo(bell.x - 6, bell.y + 4); ctx.quadraticCurveTo(bell.x - 6, bell.y - 7, bell.x, bell.y - 7);
  ctx.quadraticCurveTo(bell.x + 6, bell.y - 7, bell.x + 6, bell.y + 4); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(bell.x, bell.y + 5, 1.8, 0, Math.PI * 2); ctx.fill();

  // Rod and bob
  const bob = at(p.angle);
  ctx.strokeStyle = COLORS.steel;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(bob.x, bob.y); ctx.stroke();
  ctx.fillStyle = COLORS.brass;
  ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill();
  const bobGrad = ctx.createRadialGradient(bob.x - 3, bob.y - 3, 1, bob.x, bob.y, 10);
  bobGrad.addColorStop(0, COLORS.brassLight);
  bobGrad.addColorStop(1, COLORS.brassDark);
  ctx.fillStyle = bobGrad;
  ctx.beginPath(); ctx.arc(bob.x, bob.y, 9, 0, Math.PI * 2); ctx.fill();

  // Chime pips (3), coloured by grade
  const pipY = y + h - 58;
  for (let i = 0; i < PENDULUM.CHIMES_PER_FRACTION; i++) {
    const cx = x + w / 2 + (i - (PENDULUM.CHIMES_PER_FRACTION - 1) / 2) * 26;
    const g = p.chimes[i];
    ctx.fillStyle = g ? GRADE_COLOR[g] : 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath(); ctx.arc(cx, pipY, 8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = COLORS.brass; ctx.lineWidth = 1.5; ctx.stroke();
  }

  // Purity bar
  const bx = x + 26, by = y + h - 40, bw = w - 52;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
  ctx.fillRect(bx, by, bw, 10);
  ctx.fillStyle = p.purity >= 80 ? COLORS.elixirPure : p.purity >= 50 ? COLORS.batteryLow : COLORS.elixirImpure;
  ctx.fillRect(bx, by, (bw * p.purity) / 100, 10);
  ctx.strokeStyle = COLORS.brass; ctx.lineWidth = 1; ctx.strokeRect(bx, by, bw, 10);
  ctx.font = font(12, 700);
  ctx.fillStyle = COLORS.ink;
  ctx.fillText(`Purity ${Math.round(p.purity)}%`, x + w / 2, by + 22);

  // Last grade flash, or the prompt
  if (p.complete) {
    ctx.font = font(13, 700);
    ctx.fillStyle = COLORS.elixirPure;
    ctx.fillText('Fraction condensed! E to undock', x + w / 2, y + h - 76);
  } else if (p.lastResult && p.lastResult.age < 0.7) {
    const k = p.lastResult.age / 0.7;
    ctx.font = font(22 + (1 - k) * 6, 700);
    ctx.globalAlpha = 1 - k * 0.6;
    ctx.fillStyle = GRADE_COLOR[p.lastResult.grade];
    ctx.fillText(`${p.lastResult.grade}!`, x + w / 2, y + h - 80);
    ctx.globalAlpha = 1;
  } else {
    ctx.font = font(12);
    ctx.fillStyle = COLORS.inkDim;
    ctx.fillText('SPACE when the bob is on the chime', x + w / 2, y + h - 78);
  }
  ctx.restore();
}
