// heat.js — flask temperatures.
//
// This phase: the flask the rig carries. Hard impacts jostle it (+HEAT.IMPACT_HEAT)
// and it cools back towards HEAT.START over time. Reaching HEAT.MAX overheats
// it. Condensing, venting (mouse) and the stills' own flasks build on this
// class in the heat phase.

import { HEAT } from './config.js';

export class Flask {
  constructor(label = 'Carried flask') {
    this.label = label;
    this.temp = HEAT.START;
    this.overheated = false;
    this.lastHeatAt = -Infinity;   // clock time of the last heat gain (for the glow)
  }

  /** 0..1 share of the way to overheating (for gauges). */
  get level() { return this.temp / HEAT.MAX; }
  get warning() { return this.temp >= HEAT.WARN_AT; }

  /** Adds heat; returns true if this pushed the flask over the limit. */
  addHeat(amount, now = 0) {
    if (this.overheated) return false;
    this.temp = Math.min(HEAT.MAX, this.temp + amount);
    this.lastHeatAt = now;
    if (this.temp >= HEAT.MAX) {
      this.overheated = true;
      return true;
    }
    return false;
  }

  /** Passive cooling towards room temperature. */
  update(dt) {
    if (this.overheated) return;
    this.temp = Math.max(HEAT.START, this.temp - HEAT.COOLING * dt);
  }
}
