// tips.js — step-by-step tips shown as a non-blocking banner (Level 1).
//
// A level lists its tips in order: { id, text }. Each tip is complete when its
// check (below) is true for the session; the banner then shows "✓" briefly and
// moves to the next tip. Nothing is paused: the player can ignore the tips, and
// a tip already satisfied (e.g. they vented early) is skipped at once.
// A tip with `final: true` stays up for FINAL_TIME seconds, then the banner hides.
//
// Checks read session state and `s.stats` counters kept by game.js:
//   chimes (PERFECT/GOOD strikes), vents, swaps (manual Q), dashTime, chargeTime.

import { CANVAS_W, COLORS, font } from './config.js';

const DONE_FLASH = 1.2;    // s the ✓ shows before the next tip
const FINAL_TIME = 6;      // s the final tip stays up

/** Completion checks by tip id. */
const CHECKS = {
  driveToA: (s) => s.dockedNode === s.chain[0] || s.chain[0].inDockZone(s.rig.x, s.rig.y),
  dockA: (s) => s.dockedNode === s.chain[0],
  chime: (s) => s.stats.chimes >= 1,
  driveToB: (s) => s.dockedNode === s.chain[1],
  vent: (s) => s.stats.vents >= 1,
  dashSwap: (s) => s.stats.dashTime >= 0.3 && s.stats.swaps >= 1,
  charge: (s) => s.stats.chargeTime >= 1,
};

export class Tips {
  /** @param list  [{ id, text, final? }] from the level */
  constructor(list) {
    this.list = list;
    this.index = 0;
    this.flash = 0;       // > 0 while showing ✓ for the finished tip
    this.finalTime = 0;
    this.hidden = false;
  }

  get current() { return this.list[this.index] ?? null; }

  update(dt, session) {
    if (this.hidden || !this.current) return;
    const tip = this.current;
    if (this.flash > 0) {
      this.flash -= dt;
      if (this.flash <= 0) this.index++;
      return;
    }
    if (tip.final) {
      this.finalTime += dt;
      if (this.finalTime >= FINAL_TIME) this.hidden = true;
      return;
    }
    if (CHECKS[tip.id]?.(session)) this.flash = DONE_FLASH;
  }

  /** Display data for the banner (null = nothing to show). */
  view() {
    const tip = this.current;
    if (this.hidden || !tip) return null;
    const steps = this.list.filter((t) => !t.final).length;
    return {
      text: tip.text,
      step: tip.final ? null : `TIP ${Math.min(this.index + 1, steps)}/${steps}`,
      done: this.flash > 0,
      fade: tip.final ? Math.min(1, (FINAL_TIME - this.finalTime) / 1) : 1,
    };
  }
}

/** Brass banner under the top bar. Draws a Tips.view() snapshot. */
export function drawTipBanner(ctx, view) {
  if (!view) return;
  ctx.save();
  ctx.globalAlpha = view.fade;
  ctx.font = font(15, 700);
  const text = view.done ? `✓  ${view.text}` : view.text;
  const w = Math.min(CANVAS_W - 180, ctx.measureText(text).width + (view.step ? 130 : 50));
  const x = (CANVAS_W - w) / 2, y = 68, h = 32;
  ctx.fillStyle = view.done ? 'rgba(30, 70, 40, 0.92)' : 'rgba(40, 26, 16, 0.92)';
  ctx.beginPath();
  ctx.moveTo(x + 8, y); ctx.arcTo(x + w, y, x + w, y + h, 8); ctx.arcTo(x + w, y + h, x, y + h, 8);
  ctx.arcTo(x, y + h, x, y, 8); ctx.arcTo(x, y, x + w, y, 8); ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = view.done ? '#7ee081' : COLORS.brass;
  ctx.stroke();
  ctx.textBaseline = 'middle';
  if (view.step) {
    ctx.font = font(10, 700);
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.brassLight;
    ctx.fillText(view.step, x + 14, y + h / 2);
  }
  ctx.font = font(15, 700);
  ctx.textAlign = 'center';
  ctx.fillStyle = view.done ? '#bff5c0' : COLORS.ink;
  ctx.fillText(text, x + w / 2 + (view.step ? 34 : 0), y + h / 2 + 1, w - (view.step ? 100 : 30));
  ctx.restore();
}
