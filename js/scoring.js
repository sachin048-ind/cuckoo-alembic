// scoring.js — level results and star ratings.
//
// Level score = elixir points earned during play (session.score)
//             + time bonus (+5 per whole second left)
//             + no-crack bonus (+300 if no flask cracked)
// Stars (1–3): 1 for finishing, +1 for average purity >= STARS.PURITY,
// +1 for no cracks AND at least STARS.TIME_SHARE of the time left.

import { SCORE, STARS } from './config.js';

export function evaluateLevel(s) {
  const timeLeft = Math.max(0, s.level.timeLimit - s.elapsed);
  const log = s.elixirLog;
  const avgPurity = log.length ? Math.round(log.reduce((a, e) => a + e.purity, 0) / log.length) : 0;
  const cracks = s.flask.cracks;
  const elixirPoints = s.score;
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
    elixirPoints,
    timeBonus,
    noCrackBonus,
    score: elixirPoints + timeBonus + noCrackBonus,
    stars: Math.min(3, stars),
  };
}

/** Victory: the average of the levels' stars, rounded (1–3). */
export function runStars(results) {
  const list = results.filter(Boolean);
  if (!list.length) return 1;
  return Math.max(1, Math.min(3, Math.round(list.reduce((a, r) => a + r.stars, 0) / list.length)));
}
