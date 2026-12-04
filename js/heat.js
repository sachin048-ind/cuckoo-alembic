// heat.js — the heat of the flask carrying the batch (0–100).
//
// Heat only builds while a batch is aboard (an empty flask just cools):
//   docked and condensing          +6/s   (HEAT.CONDENSE_RATE)
//   a MISS chime                   +10    (PENDULUM.MISS_HEAT)
//   a hard collision               +8     (HEAT.IMPACT_HEAT)
//   dashing                        +4/s   (HEAT.DASH_RATE)
// Otherwise it cools at −3/s (HEAT.COOLING) towards room temperature.
//
// VENT (left-click the valve on the HUD): −30 heat at once, but the batch
// loses 10 purity; 3 s cooldown.
// At >= 85 the flask is in the WARNING zone (shakes, hisses).
// At 100 it CRACKS: the batch is lost and a spare flask is used. When the
// last spare is used (0 left), it's game over.

import { HEAT } from './config.js';

export class Flask {
  /**
   * @param spares  spare flasks for the level
   * @param scale   per-level multipliers on the HEAT rates { CONDENSE, DASH, COOLING }
   *                (LEVEL_TUNING[n].HEAT_SCALE; 1 = as in HEAT, so the F2 sliders still apply)
   */
  constructor({ spares = HEAT.SPARES, scale = null } = {}) {
    this.scale = { CONDENSE: 1, DASH: 1, COOLING: 1, ...scale };
    this.temp = HEAT.START;
    this.spares = spares;
    this.ventCooldown = 0;
    this.cracks = 0;
    this.lastHeatAt = -Infinity;     // clock time of the last heat gain (for glow)
  }

  get level() { return this.temp / HEAT.MAX; }
  get warning() { return this.temp >= HEAT.WARN_AT; }
  get canVent() { return this.ventCooldown <= 0 && this.temp > HEAT.START; }

  /** Adds heat; returns true if the flask reached the cracking point. */
  addHeat(amount, now = 0) {
    this.temp = Math.min(HEAT.MAX, this.temp + amount);
    if (amount > 0) this.lastHeatAt = now;
    return this.temp >= HEAT.MAX;
  }

  /**
   * @param dt     seconds
   * @param state  { carrying, condensing, dashing } (heat only builds while carrying)
   * @returns true if it reached the cracking point this frame
   */
  update(dt, { carrying = false, condensing = false, dashing = false } = {}, now = 0) {
    this.ventCooldown = Math.max(0, this.ventCooldown - dt);
    let rate = 0;
    if (carrying && condensing) rate += HEAT.CONDENSE_RATE * this.scale.CONDENSE;
    if (carrying && dashing) rate += HEAT.DASH_RATE * this.scale.DASH;
    if (rate > 0) return this.addHeat(rate * dt, now);
    this.temp = Math.max(HEAT.START, this.temp - HEAT.COOLING * this.scale.COOLING * dt);
    return false;
  }

  /** Vents steam: −VENT_AMOUNT heat. Returns false if on cooldown / already cool. */
  vent() {
    if (!this.canVent) return false;
    this.temp = Math.max(HEAT.START, this.temp - HEAT.VENT_AMOUNT);
    this.ventCooldown = HEAT.VENT_COOLDOWN;
    return true;
  }

  /**
   * The flask cracked: use a spare and start cool again.
   * @returns true if that was the last spare (game over)
   */
  crack() {
    this.cracks++;
    this.spares = Math.max(0, this.spares - 1);
    this.temp = HEAT.START;
    this.ventCooldown = 0;
    return this.spares === 0;
  }
}
