// timing.js — joins a level's layout with its timing from LEVEL_TUNING
// (config.js), so the level files hold positions only.

/** Adds period / chimeAngle / chimeWidth from tuning.STILLS[id] to each node. */
export function withStillTiming(tuning, nodes) {
  return nodes.map((n) => {
    const t = tuning.STILLS?.[n.id];
    if (!t) throw new Error(`No STILLS timing for still ${n.id} in LEVEL_TUNING`);
    return { ...n, period: t.PERIOD, chimeAngle: t.CHIME_ANGLE, chimeWidth: t.CHIME_WIDTH };
  });
}

/** Adds period / phase / down from tuning.WEIGHTS[i] to each weight (same order). */
export function withWeightTiming(tuning, weights) {
  return weights.map((w, i) => {
    const t = tuning.WEIGHTS?.[i];
    if (!t) throw new Error(`No WEIGHTS timing #${i} in LEVEL_TUNING`);
    return { ...w, period: t.PERIOD, phase: t.PHASE ?? 0, ...(t.DOWN !== undefined ? { down: t.DOWN } : {}) };
  });
}
