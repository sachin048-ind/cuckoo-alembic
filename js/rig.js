// rig.js — the player's alembic rig: a brass cart carrying a glass alembic.
//
// Top-down car-like physics (units: px, s, radians; heading 0 = facing right):
//   - velocity lives in world space; each frame it is split into a FORWARD
//     part (along the heading) and a SIDEWAYS part
//   - throttle accelerates forward up to MAX_SPEED; brake slows a forward-
//     rolling rig hard, then reverses up to the lower MAX_REVERSE
//   - coasting applies FRICTION, ROLL_DRAG always applies
//   - steering turns the heading at TURN_RATE, scaled by speed (no turning on
//     the spot) and mirrored when reversing, like a real cart
//   - turning leaves the old velocity pointing slightly off the new heading;
//     GRIP bleeds that sideways part away over a few frames = a slight drift
// Collisions: circular hitbox (RIG.RADIUS) resolved against the arena, with a
// little bounce off walls and scrape along them.

import { RIG, HEAT, NODE, COLORS } from './config.js';
import { resolveArenaCollisions } from './collision.js';

export class Rig {
  /** @param spawn  { x, y, angle } from the level */
  constructor({ x, y, angle = 0 }) {
    this.x = x;
    this.y = y;
    this.heading = angle;
    this.vx = 0;
    this.vy = 0;
    this.steer = 0;            // last steering input, -1..1 (for the wheel drawing)
    this.wheelSpin = 0;        // accumulated roll distance (spoke animation)
    this.steamTimer = 0;
    this.lastHits = [];
    this.impactCooldown = 0;
    this.jostle = null;        // set for one frame after a hard impact: { speed, x, y }
    this.flaskShake = 0;       // 0..1: the flask rattles in the heat warning zone (set by the game)
    this.heat = 0;             // 0..1 flask heat (set by the game): bubbles rise faster when hot
    this.stun = 0;             // s left stunned (no driving) after a weight hit
    this.invuln = 0;           // s of grace after a hit
    this.docked = false;       // locked at a node: no driving until undocked
    this.snap = null;          // docking glide { fromX, fromY, fromH, toX, toY, toH, t }
  }

  // ---------------------------------------------------------- docking

  /** Locks the rig to a dock point, gliding there over NODE.SNAP_TIME. */
  dockTo(point, heading) {
    this.docked = true;
    this.vx = 0;
    this.vy = 0;
    this.steer = 0;
    // Turn the short way round.
    const dh = Math.atan2(Math.sin(heading - this.heading), Math.cos(heading - this.heading));
    this.snap = { fromX: this.x, fromY: this.y, fromH: this.heading, toX: point.x, toY: point.y, toH: this.heading + dh, t: 0 };
  }

  undock() {
    this.docked = false;
    this.snap = null;
  }

  /** While docked: finish the snap glide; ignore all driving input. */
  updateDocked(dt) {
    this.jostle = null;
    this.lastHits = [];
    const s = this.snap;
    if (!s) return;
    s.t = Math.min(1, s.t + dt / NODE.SNAP_TIME);
    const k = 1 - (1 - s.t) ** 3;                 // ease-out
    this.x = s.fromX + (s.toX - s.fromX) * k;
    this.y = s.fromY + (s.toY - s.fromY) * k;
    this.heading = s.fromH + (s.toH - s.fromH) * k;
    if (s.t >= 1) this.snap = null;
  }

  get radius() { return RIG.RADIUS; }
  get speed() { return Math.hypot(this.vx, this.vy); }

  /** Signed speed along the heading (+ forward, − reverse). */
  get forwardSpeed() { return this.vx * Math.cos(this.heading) + this.vy * Math.sin(this.heading); }

  /** Sideways (drift) speed: positive = sliding to the rig's right. */
  get sideSpeed() { return -this.vx * Math.sin(this.heading) + this.vy * Math.cos(this.heading); }

  /**
   * @param dt        seconds
   * @param controls  { throttle, brake, steer, power } (booleans, steer -1..1,
   *                  power = speed/accel multiplier from the battery)
   * @param arena     for collisions
   * @param effects   optional, for the steam trail
   */
  update(dt, controls, arena, effects = null) {
    const fx = Math.cos(this.heading), fy = Math.sin(this.heading);   // forward
    const rx = -fy, ry = fx;                                          // right
    let fwd = this.vx * fx + this.vy * fy;
    let side = this.vx * rx + this.vy * ry;

    // --- forward / reverse. `power` scales top speed and acceleration:
    //     1 normal, BATTERY.DASH_MULTIPLIER while dashing, BATTERY.STALL_FACTOR stalled.
    const power = controls.power ?? 1;
    const maxFwd = RIG.MAX_SPEED * power;
    const maxRev = RIG.MAX_REVERSE * Math.min(1, power);     // dashing doesn't boost reverse
    fwd *= Math.exp(-RIG.ROLL_DRAG * dt);                    // light rolling drag first
    if (controls.throttle && !controls.brake) {
      if (fwd < maxFwd) fwd = Math.min(maxFwd, fwd + RIG.ACCEL * power * dt);
    } else if (controls.brake && !controls.throttle) {
      if (fwd > 0) fwd = Math.max(0, fwd - RIG.BRAKE * dt);                         // brake first…
      else if (fwd > -maxRev) fwd = Math.max(-maxRev, fwd - RIG.REVERSE_ACCEL * Math.min(1, power) * dt);   // …then reverse
    } else {
      fwd *= Math.exp(-RIG.FRICTION * dt);                                         // coasting
    }
    // Above the current top speed (a dash just ended, or the battery stalled):
    // ease back down instead of snapping.
    if (fwd > maxFwd) fwd = Math.max(maxFwd, fwd - RIG.OVERSPEED_DECEL * dt);
    if (fwd < -maxRev) fwd = Math.min(-maxRev, fwd + RIG.OVERSPEED_DECEL * dt);

    // --- sideways slide fades with grip (this is the drift)
    side *= Math.exp(-RIG.GRIP * dt);

    this.vx = fx * fwd + rx * side;
    this.vy = fy * fwd + ry * side;

    // --- steering: scales with speed, mirrored in reverse
    this.steer = controls.steer;
    const turnScale = Math.min(1, Math.abs(fwd) / RIG.TURN_FULL_SPEED);
    this.heading += controls.steer * RIG.TURN_RATE * turnScale * Math.sign(fwd) * dt;
    this.heading = Math.atan2(Math.sin(this.heading), Math.cos(this.heading));   // keep in (−π, π]

    // --- move and collide
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.lastHits = resolveArenaCollisions(this, RIG.RADIUS, arena, { bounce: RIG.WALL_BOUNCE, scrape: RIG.WALL_SCRAPE });
    this.detectHardImpact(dt);

    this.wheelSpin += fwd * dt;
    if (effects) this.emitSteam(dt, effects);
  }

  /**
   * A crash counts as hard when the speed INTO the surface is at least
   * HEAT.IMPACT_SPEED (sliding along a wall doesn't count). One crash is
   * reported once, even if the rig touched two surfaces in a corner.
   */
  detectHardImpact(dt) {
    this.jostle = null;
    this.impactCooldown = Math.max(0, this.impactCooldown - dt);
    let strongest = null;
    for (const h of this.lastHits) if (!strongest || h.impact > strongest.impact) strongest = h;
    if (!strongest || strongest.impact < HEAT.IMPACT_SPEED || this.impactCooldown > 0) return;
    this.impactCooldown = HEAT.IMPACT_COOLDOWN;
    this.jostle = { speed: strongest.impact, x: strongest.x, y: strongest.y };
  }

  /** Puffs from the rear chimney while moving fast (thicker while dashing). */
  emitSteam(dt, effects) {
    const ratio = this.speed / RIG.MAX_SPEED;
    if (ratio < RIG.STEAM_SPEED) { this.steamTimer = 0; return; }
    this.steamTimer -= dt;
    // Faster = puffs closer together.
    const interval = RIG.STEAM_INTERVAL / Math.max(0.5, (ratio - RIG.STEAM_SPEED) / (1 - RIG.STEAM_SPEED) + 0.5);
    while (this.steamTimer <= 0) {
      this.steamTimer += interval;
      const c = this.chimney;
      const jitter = () => (Math.random() - 0.5) * 30;
      effects.steam(c.x, c.y, -this.vx * 0.25 + jitter(), -this.vy * 0.25 + jitter());
    }
  }

  /** World position of the chimney at the back of the cart. */
  get chimney() {
    const back = -16;
    return { x: this.x + Math.cos(this.heading) * back, y: this.y + Math.sin(this.heading) * back };
  }

  // ---------------------------------------------------------- drawing

  /**
   * Brass cart + glass alembic, rotated by the heading.
   * @param liquid  flask liquid colour (the batch), or null for an empty flask
   */
  draw(ctx, time = 0, liquid = null) {
    if (this.invuln > 0 && this.stun <= 0 && Math.floor(time * 14) % 2 === 0) return;   // grace blink
    ctx.save();
    ctx.translate(this.x, this.y);

    // Shadow (not rotated: light comes from above-left)
    ctx.fillStyle = COLORS.shadow;
    ctx.beginPath();
    ctx.ellipse(4, 6, 24, 18, this.heading, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(this.heading);

    // Wheels: rear fixed, front turned by the steering input
    const spokeOffset = (this.wheelSpin / 3) % 6;
    const wheel = (x, y, angle) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillStyle = '#1c1612';
      ctx.fillRect(-7, -3.5, 14, 7);
      ctx.fillStyle = COLORS.brassDark;                     // tread bars move as it rolls
      for (let s = -7 + spokeOffset; s < 7; s += 6) ctx.fillRect(s, -3.5, 1.5, 7);
      ctx.restore();
    };
    const steerAngle = this.steer * RIG.STEER_VISUAL;
    wheel(-12, -15, 0); wheel(-12, 15, 0);
    wheel(12, -15, steerAngle); wheel(12, 15, steerAngle);

    // Cart body: brass with copper trim and rivets
    const body = ctx.createLinearGradient(0, -14, 0, 14);
    body.addColorStop(0, COLORS.brassLight);
    body.addColorStop(0.5, COLORS.brass);
    body.addColorStop(1, COLORS.brassDark);
    ctx.fillStyle = body;
    roundRect(ctx, -22, -13, 42, 26, 6);
    ctx.fill();
    ctx.strokeStyle = COLORS.copperDark;
    ctx.lineWidth = 2;
    ctx.stroke();
    for (const [rx, ry] of [[-18, -9], [-18, 9], [16, -9], [16, 9]]) circle(ctx, rx, ry, 1.6, COLORS.copperDark);

    // Front bumper plate
    ctx.fillStyle = COLORS.copper;
    roundRect(ctx, 18, -10, 6, 20, 2);
    ctx.fill();

    // Rear chimney (steam comes out here)
    circle(ctx, -16, 0, 5, COLORS.iron);
    circle(ctx, -16, 0, 2.5, '#0d0a08');

    // Glass alembic: round flask, liquid, still head and beak (pointing back)
    const flask = ctx.createRadialGradient(-2, -4, 1, 2, 0, 11);
    flask.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
    flask.addColorStop(0.35, 'rgba(200, 235, 255, 0.35)');
    flask.addColorStop(1, 'rgba(160, 210, 235, 0.25)');
    const slosh = Math.sin(time * 4 + this.wheelSpin * 0.05) * 1.5;
    // Heat warning: the flask rattles and glows red.
    const rattle = this.flaskShake > 0 ? (0.8 + this.flaskShake * 1.6) : 0;
    ctx.save();
    if (rattle) {
      ctx.translate(Math.sin(time * 55) * rattle, Math.cos(time * 47) * rattle);
      ctx.fillStyle = `rgba(255, 60, 30, ${0.25 + Math.sin(time * 12) * 0.15})`;
      ctx.beginPath(); ctx.arc(3, 0, 15, 0, Math.PI * 2); ctx.fill();
    }
    if (liquid) {
      // Batch liquid (its colour shows the stage and purity), sloshing as it drives
      ctx.globalAlpha = 0.45;
      circle(ctx, 3, 0, 10, liquid);
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = liquid;
      ctx.beginPath(); ctx.arc(3, 0, 10, -0.4 + slosh * 0.05, Math.PI + 0.4 + slosh * 0.05); ctx.fill();
      ctx.globalAlpha = 1;
      drawBubbles(ctx, 3, 0, 9, time, 3 + Math.round(this.heat * 5), 0.6 + this.heat * 2.4);
    }
    circle(ctx, 3, 0, 10, flask);                                  // glass over it
    ctx.strokeStyle = COLORS.glassEdge;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(3, 0, 10, 0, Math.PI * 2); ctx.stroke();
    // Neck to the still head, then the beak bending to the back
    ctx.strokeStyle = 'rgba(220, 245, 255, 0.8)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-6, 0); ctx.quadraticCurveTo(-11, -2, -12, -9);
    ctx.stroke();
    ctx.lineCap = 'butt';
    circle(ctx, 3, 0, 3.5, 'rgba(255, 255, 255, 0.7)');            // still-head cap
    circle(ctx, 1, -3, 2, 'rgba(255, 255, 255, 0.9)');             // highlight
    ctx.restore();                                                  // end of the (rattling) flask

    ctx.restore();

    // Stunned: little sparks circling over the cart.
    if (this.stun > 0) {
      for (let i = 0; i < 3; i++) {
        const a = time * 6 + (i * Math.PI * 2) / 3;
        circle(ctx, this.x + Math.cos(a) * 16, this.y - 26 + Math.sin(a) * 5, 2.6, i % 2 ? '#ffe27a' : '#ffffff');
      }
    }
  }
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

function circle(ctx, x, y, r, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Bubbling liquid: `count` bubbles rising inside a round flask of radius r at
 * (x, y), at `speed` flask-heights per second. Deterministic from `time`, so
 * there is no particle state to keep. Shared with node.js.
 */
export function drawBubbles(ctx, x, y, r, time, count, speed) {
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  for (let i = 0; i < count; i++) {
    const seed = i * 7.31;
    const t = (time * speed + seed * 0.137) % 1;            // 0 = bottom, 1 = surface
    const bx = x + Math.sin(seed * 3.7) * r * 0.55 + Math.sin(time * 5 + seed) * 1.2;
    const by = y + r * 0.8 - t * r * 1.4;
    ctx.globalAlpha = 0.25 + 0.6 * Math.sin(t * Math.PI);
    ctx.beginPath(); ctx.arc(bx, by, 0.8 + t * 1.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
