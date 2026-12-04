// scoring.js — ScoreManager (every in-play point change) and level results.
//
// All point values come from SCORE in config.js:
//   chimes        PERFECT +50, GOOD +20, MISS −10, × the PERFECT combo multiplier
//   combo         consecutive PERFECTs: x1, x2, x3 (max); GOOD keeps it, MISS resets
//   elixirs       pure +500 + purity × 3; cloudy +100; ruined 0
//   penalties     flask crack −300, weight hit −50
//   swift legs    dock at the batch's next still within the target time:
//                 +100 × streak (consecutive swift legs, up to ×3); late = streak reset
// The total never drops below 0. Every award is logged by category so the
// level-complete screen can show a breakdown.
//
// evaluateLevel() then adds the level-end bonuses (time left, no cracks) and
// the star rating.

import { SCORE, STARS } from './config.js';

export class ScoreManager {
  constructor() {
    this.total = 0;
    this.byCategory = { chimes: 0, elixirs: 0, swift: 0, penalties: 0 };
    this.combo = 0;            // consecutive PERFECT chimes
    this.bestCombo = 0;
    this.swiftStreak = 0;      // consecutive swift deliveries
    this.leg = null;           // { to, startedAt, target } while a batch is on its way
    this.log = [];             // { category, points, reason }
  }

  /** Current chime multiplier from the combo (1..COMBO_MAX). */
  get multiplier() { return Math.max(1, Math.min(SCORE.COMBO_MAX, this.combo)); }

  add(points, category, reason) {
    const before = this.total;
    this.total = Math.max(0, this.total + points);
    const applied = this.total - before;
    this.byCategory[category] += applied;
    this.log.push({ category, points: applied, reason });
    return applied;
  }

  /** A chime grade. Returns { points, combo, multiplier } for the popup. */
  chime(grade) {
    if (grade === 'PERFECT') this.combo++;
    else if (grade === 'MISS') this.combo = 0;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    const base = SCORE[grade];
    const mult = grade === 'MISS' ? 1 : this.multiplier;
    const points = this.add(base * mult, 'chimes', `${grade}${mult > 1 ? ` x${mult}` : ''}`);
    return { points, base, combo: this.combo, multiplier: mult };
  }

  /** A finished batch, graded by classifyElixir(). Returns the points. */
  elixir(result, purity) {
    let points = 0;
    if (result.grade === 'PURE') points = SCORE.PURE_ELIXIR + Math.round(purity * SCORE.PURITY_MULT);
    else if (result.grade === 'CLOUDY') points = SCORE.CLOUDY_ELIXIR;
    return this.add(points, 'elixirs', `${result.label} (${Math.round(purity)}%)`);
  }

  crack() { this.combo = 0; this.leg = null; this.swiftStreak = 0; return this.add(SCORE.CRACK, 'penalties', 'flask cracked'); }
  weightHit() { return this.add(SCORE.WEIGHT_HIT, 'penalties', 'weight hit'); }

  /** Target time for carrying a batch from one dock to the next. */
  static legTarget(from, to) {
    const d = Math.hypot(to.dock.x - from.dock.x, to.dock.y - from.dock.y);
    return (SCORE.SWIFT_PATH_FACTOR * d) / SCORE.SWIFT_SPEED + SCORE.SWIFT_SLACK;
  }

  /** A stage finished at `from`; the clock starts for reaching `to`. */
  startLeg(from, to, now) {
    this.leg = { from, to, startedAt: now, target: ScoreManager.legTarget(from, to) };
  }

  /**
   * Docked at `node`. If it's the leg's destination, scores the delivery.
   * Returns null (not a leg end) or { swift, time, target, points, streak }.
   */
  dockedAt(node, now) {
    const leg = this.leg;
    if (!leg || leg.to !== node) return null;
    this.leg = null;
    const time = now - leg.startedAt;
    if (time > leg.target) {
      this.swiftStreak = 0;
      return { swift: false, time, target: leg.target, points: 0, streak: 0 };
    }
    this.swiftStreak = Math.min(SCORE.SWIFT_STREAK_MAX, this.swiftStreak + 1);
    const points = this.add(SCORE.SWIFT_LEG * this.swiftStreak, 'swift', `swift delivery x${this.swiftStreak}`);
    return { swift: true, time, target: leg.target, points, streak: this.swiftStreak };
  }

  /** The batch is gone (cracked): no leg to finish. */
  cancelLeg() { this.leg = null; }
}

// ==========================================================================
// Level results and stars
// ==========================================================================

/**
 * Level score = in-play points (ScoreManager total)
 *             + time bonus (+5 per whole second left)
 *             + no-crack bonus (+300 if no flask cracked)
 * Stars (1–3): 1 for finishing, +1 for average purity >= STARS.PURITY,
 * +1 for no cracks AND at least STARS.TIME_SHARE of the time left.
 */
export function evaluateLevel(s) {
  const timeLeft = Math.max(0, s.level.timeLimit - s.elapsed);
  const log = s.elixirLog;
  const avgPurity = log.length ? Math.round(log.reduce((a, e) => a + e.purity, 0) / log.length) : 0;
  const cracks = s.flask.cracks;
  const sc = s.scoring;
  const timeBonus = Math.floor(timeLeft) * SCORE.TIME_BONUS_PER_SEC;
  const noCrackBonus = cracks === 0 ? SCORE.NO_CRACK_BONUS : 0;
  let stars = 1;
  if (avgPurity >= STARS.PURITY) stars++;
  if (cracks === 0 && timeLeft >= s.level.timeLimit * STARS.TIME_SHARE) stars++;
  return {
    levelId: s.level.id,
    elixirs: s.elixirs,
    required: s.level.elixirsRequired,
    batches: log.length,
    avgPurity,
    timeLeft,
    cracks,
    elixirPoints: sc.total,                 // everything earned during play
    breakdown: { ...sc.byCategory },
    bestCombo: sc.bestCombo,
    timeBonus,
    noCrackBonus,
    score: sc.total + timeBonus + noCrackBonus,
    stars: Math.min(3, stars),
  };
}

/** Victory: the average of the levels' stars, rounded (1–3). */
export function runStars(results) {
  const list = results.filter(Boolean);
  if (!list.length) return 1;
  return Math.max(1, Math.min(3, Math.round(list.reduce((a, r) => a + r.stars, 0) / list.length)));
}
