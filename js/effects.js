// effects.js — short-lived visual effects. This phase: steam puffs (the
// rig's chimney trail). Sparks, screen shake, popups and fades join later.
//
// Puffs are drawn under the rig (drawBelow) so the trail sits on the floor
// behind it.

const MAX_PUFFS = 160;   // hard cap so a long dash can never flood the frame

export class Effects {
  constructor() { this.reset(); }

  reset() { this.puffs = []; }

  /**
   * A steam puff at (x, y) drifting with (vx, vy) px/s. It grows, rises a
   * little (hot steam) and fades over `life` seconds.
   */
  steam(x, y, vx = 0, vy = 0, { life = 0.9, size = 5, grow = 16 } = {}) {
    if (this.puffs.length >= MAX_PUFFS) this.puffs.shift();
    this.puffs.push({ x, y, vx, vy, age: 0, life, size, grow, spin: Math.random() * Math.PI });
  }

  update(dt) {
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
}
