// effects.js — short-lived visual effects:
//   steam puffs (rig chimney, condensing stills, vents), impact sparks,
//   floating texts and big popups, screen shake (weights), the heat-haze
//   shimmer around an overheating flask, and StateFade (fades between states).
// Bubbling flasks and glowing coils are drawn by rig.js / node.js.
//
// Puffs are drawn under the rig (drawBelow) so the trail sits on the floor
// behind it.

import { FX, font } from './config.js';


export class Effects {
  constructor() { this.reset(); }

  reset() {
    this.puffs = [];
    this.sparks = [];
    this.texts = [];
    this.popups = [];
    this.shakeTime = 0;       // s of shake left
    this.shakeAmp = 0;        // px at the start of the shake
    this.shakeDur = 1;
  }

  /** Screen shake: `amp` px, fading out over `duration` s (strongest wins). */
  shake(amp, duration = 0.3) {
    if (amp < this.shakeAmp * (this.shakeTime / this.shakeDur)) return;
    this.shakeAmp = amp;
    this.shakeTime = duration;
    this.shakeDur = duration;
  }

  /** Offsets the WORLD drawing (call inside ctx.save(); the HUD isn't shaken). */
  applyShake(ctx) {
    if (this.shakeTime <= 0) return;
    const k = this.shakeTime / this.shakeDur;
    const a = this.shakeAmp * k * k;
    ctx.translate((Math.random() * 2 - 1) * a, (Math.random() * 2 - 1) * a);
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
    if (this.puffs.length >= FX.MAX_PUFFS) this.puffs.shift();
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
    this.shakeTime = Math.max(0, this.shakeTime - dt);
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

/**
 * Heat haze around the rig: wavy, rising shimmer lines (strength 0..1 from
 * 70° up) and, in the warning zone, a pulsing red glow at the screen edges.
 */
export function drawHeatHaze(ctx, rig, strength, warning, time) {
  if (strength <= 0) return;
  ctx.save();
  for (let i = 0; i < 5; i++) {
    const phase = (time * 0.9 + i / 5) % 1;            // each line rises and fades
    const y = rig.y - 14 - phase * 46;
    ctx.globalAlpha = strength * 0.35 * Math.sin(phase * Math.PI);
    ctx.strokeStyle = warning ? '#ffb090' : '#fff1d8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = -18; x <= 18; x += 3) {
      const wy = y + Math.sin(x * 0.35 + time * 9 + i) * 2.2;
      if (x === -18) ctx.moveTo(rig.x + x, wy); else ctx.lineTo(rig.x + x, wy);
    }
    ctx.stroke();
  }
  if (warning) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const g = ctx.createRadialGradient(w / 2, h / 2, h * 0.45, w / 2, h / 2, w * 0.7);
    g.addColorStop(0, 'rgba(255, 60, 20, 0)');
    g.addColorStop(1, `rgba(255, 60, 20, ${0.12 + Math.sin(time * 6) * 0.06})`);
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

/**
 * Fade transition between game states: a full-screen colour that starts at
 * opacity `from` and clears over `duration` (ease-out). Lives on the Game, so
 * it survives the session being rebuilt.
 */
export class StateFade {
  constructor() { this.fade = null; }
  start(duration = 0.4, { from = 1, color = '#0b0705' } = {}) { this.fade = { t: 0, duration, from, color }; }
  update(dt) { if (this.fade && (this.fade.t += dt) >= this.fade.duration) this.fade = null; }
  get active() { return !!this.fade; }
  draw(ctx) {
    if (!this.fade) return;
    const k = 1 - this.fade.t / this.fade.duration;
    ctx.save();
    ctx.globalAlpha = this.fade.from * k * k;
    ctx.fillStyle = this.fade.color;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
  }
}
