// elixir.js — the batch the rig carries, and the elixir it becomes.
//
// Flow along a level's node chain (e.g. Level 1: A (I) → B (II)):
//   1. dock at the stage I still with no batch -> a new Batch starts
//   2. condense 3 chimes there -> stage I complete
//   3. drive to the linked next still and condense stage II … and so on
//   4. when the last stage completes, the batch becomes an ELIXIR graded by
//      its purity (the average of its stage results):
//        >= ELIXIR.PURE_THRESHOLD (80)    PURE ELIXIR   counts toward the quota
//        >= ELIXIR.CLOUDY_THRESHOLD (50)  Cloudy        small score, doesn't count
//        below                            Ruined        nothing
// The rig's flask changes colour as stages progress (and muddies with impurity).
//
// A batch is { stage, purity (0–100), color }: stage = the last COMPLETED
// stage (0 = just started, nothing condensed yet).

import { ELIXIR, SCORE } from './config.js';

/** Liquid colour after each completed stage (index = stage). */
export const STAGE_COLORS = [
  '#d8eef2',   // 0: fresh batch, barely tinted
  '#f0c060',   // I: golden distillate
  '#e0784a',   // II: amber-copper
  '#c04a8a',   // III: rose
  '#7a5ad8',   // IV: violet
];
const PURE_COLOR = '#6fe3c4';     // a finished pure elixir glows teal
const MUD = [122, 96, 64];        // impurity tint

export const ELIXIR_GRADE = Object.freeze({ PURE: 'PURE', CLOUDY: 'CLOUDY', RUINED: 'RUINED' });

const hexToRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

/** Stage colour muddied towards brown by impurity (purity 100 = clean). */
export function liquidColor(stage, purity) {
  const base = hexToRgb(STAGE_COLORS[Math.min(stage, STAGE_COLORS.length - 1)]);
  const [r, g, b] = mix(base, MUD, Math.max(0, Math.min(1, (100 - purity) / 100)) * 0.75);
  return `rgb(${r}, ${g}, ${b})`;
}

export class Batch {
  /** @param chain  AlembicNodes in stage order (chain[0] is stage I) */
  constructor(chain) {
    this.chain = chain;
    this.stagePurities = [];      // purity of each completed stage
    this.ventPenalty = 0;         // purity lost to venting (subtracted from the average)
  }

  /** Last completed stage (0 = none yet). */
  get stage() { return this.stagePurities.length; }
  get totalStages() { return this.chain.length; }
  get complete() { return this.stage >= this.totalStages; }

  /** Average of the completed stages, minus venting losses (0 before any stage). */
  get purity() {
    if (!this.stagePurities.length) return 0;
    const avg = this.stagePurities.reduce((a, b) => a + b, 0) / this.stagePurities.length;
    return Math.max(0, avg - this.ventPenalty);
  }

  /** Venting lets vapour escape: the batch loses `amount` purity. */
  vent(amount) { this.ventPenalty += amount; }

  /** The still that must condense the next stage (null when complete). */
  get nextNode() { return this.chain[this.stage] ?? null; }

  /** Flask liquid colour: by stage, muddied by impurity; teal once pure and complete. */
  get color() {
    if (this.complete && this.purity >= ELIXIR.PURE_THRESHOLD) return PURE_COLOR;
    return liquidColor(this.stage, this.stage ? this.purity : 100);
  }

  /** Records a finished stage. Returns true if that was the last one. */
  completeStage(purity) {
    this.stagePurities.push(Math.max(0, Math.min(100, purity)));
    return this.complete;
  }

  /** { stage, purity, color } snapshot (the batch the rig carries). */
  toJSON() { return { stage: this.stage, purity: Math.round(this.purity), color: this.color }; }
}

/** Grades a finished batch. */
export function classifyElixir(purity) {
  if (purity >= ELIXIR.PURE_THRESHOLD) {
    return {
      grade: ELIXIR_GRADE.PURE, label: 'PURE ELIXIR', counts: true,
      score: Math.round(SCORE.ELIXIR_BASE + SCORE.PURITY_BONUS * (purity / 100)),
    };
  }
  if (purity >= ELIXIR.CLOUDY_THRESHOLD) {
    return { grade: ELIXIR_GRADE.CLOUDY, label: 'Cloudy elixir', counts: false, score: ELIXIR.CLOUDY_SCORE };
  }
  return { grade: ELIXIR_GRADE.RUINED, label: 'Ruined batch', counts: false, score: 0 };
}

/**
 * The level's chain in stage order, starting from the stage I node and
 * following `next` links. Warns if the chain is broken or out of order.
 */
export function buildChain(nodes) {
  const first = nodes.find((n) => n.stage === 1);
  const chain = [];
  for (let n = first; n && !chain.includes(n); n = n.next) chain.push(n);
  chain.forEach((n, i) => { if (n.stage !== i + 1) console.warn(`Chain: node ${n.id} has stage ${n.stage}, expected ${i + 1}`); });
  return chain;
}
