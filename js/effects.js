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
    this.popups = [];
  }

  /**
   * Big centred popup ("PERFECT CHIME", "+PURE ELIXIR"…): pops in, rises and
   * fades. Several stack upwards.
   */
  popup(text, color = '#ffe27a', { size = 34, life = 1.4 } = {}) {
    this.popups.push({ text, color, size, life, age: 0 });
    if (this.popups.length > 4) this.popups.shift();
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
    for (const p of this.popups) p.age += dt;
    this.popups = this.popups.filter((p) => p.age < p.life);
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

  /** Big popups, drawn last (over the HUD). */
  drawPopups(ctx) {
    this.popups.forEach((p, i) => {
      const t = p.age / p.life;
      const scale = t < 0.12 ? 0.6 + (t / 0.12) * 0.55 : t < 0.24 ? 1.15 - ((t - 0.12) / 0.12) * 0.15 : 1;
      const y = 210 - (this.popups.length - 1 - i) * 44 - t * 30;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (1 - t) * 3);
      ctx.translate(512, y);
      ctx.scale(scale, scale);
      ctx.font = font(p.size, 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(28, 18, 12, 0.9)';
      ctx.strokeText(p.text, 0, 0);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    });
  }
}
