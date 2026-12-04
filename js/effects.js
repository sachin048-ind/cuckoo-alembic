// effects.js — short-lived visual effects: steam puffs (the rig's chimney
// trail), impact sparks and floating texts. Screen shake and fades join later.
//
// Puffs are drawn under the rig (drawBelow) so the trail sits on the floor
// behind it.

import { font } from './config.js';

const MAX_PUFFS = 160;   // hard cap so a long dash can never flood the frame

export class Effects {
  constructor() { this.reset(); }

  reset() {
    this.puffs = [];
    this.sparks = [];
    this.texts = [];
  }

  /**
   * A steam puff at (x, y) drifting with (vx, vy) px/s. It grows, rises a
   * little (hot steam) and fades over `life` seconds.
   */
  steam(x, y, vx = 0, vy = 0, { life = 0.9, size = 5, grow = 16 } = {}) {
    if (this.puffs.length >= MAX_PUFFS) this.puffs.shift();
    this.puffs.push({ x, y, vx, vy, age: 0, life, size, grow, spin: Math.random() * Math.PI });
  }

  /** Copper/brass sparks bursting from a contact point. */
  impactSparks(x, y, count = 12) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, speed = 60 + Math.random() * 140;
      this.sparks.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, age: 0, life: 0.35 + Math.random() * 0.25 });
    }
  }

  /** Text that rises and fades (e.g. "+8°"). */
  floatText(x, y, text, color = '#ffffff') {
    this.texts.push({ x, y, text, color, age: 0, life: 1.1 });
  }

  update(dt) {
    for (const s of this.sparks) { s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= Math.exp(-4 * dt); s.vy *= Math.exp(-4 * dt); }
    this.sparks = this.sparks.filter((s) => s.age < s.life);
    for (const t of this.texts) { t.age += dt; t.y -= 32 * dt; }
    this.texts = this.texts.filter((t) => t.age < t.life);
    for (const p of this.puffs) {
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.exp(-2.5 * dt);     // air slows the puff…
      p.vy = p.vy * Math.exp(-2.5 * dt) - 14 * dt;   // …and it rises
    }
    this.puffs = this.puffs.filter((p) => p.age < p.life);
  }

  /** Steam trail: soft grey-white blobs, drawn under the rig. */
  drawBelow(ctx) {
    for (const p of this.puffs) {
      const t = p.age / p.life;
      const r = p.size + p.grow * t;
      ctx.save();
      ctx.globalAlpha = 0.42 * (1 - t) * (1 - t);
      ctx.fillStyle = '#e8ecf2';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.arc(p.x + Math.cos(p.spin) * r * 0.5, p.y + Math.sin(p.spin) * r * 0.5, r * 0.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /** Sparks and floating texts, drawn above the rig. */
  drawAbove(ctx) {
    for (const s of this.sparks) {
      const t = s.age / s.life;
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = t < 0.4 ? '#ffe9a0' : '#e0955f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const t of this.texts) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, 2 * (1 - t.age / t.life));
      ctx.font = font(16, 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
      ctx.restore();
    }
  }
}
