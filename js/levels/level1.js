// level1.js — "The Quiet Attic" (tutorial).
//
// Open layout: two alembic nodes joined by a copper pipe, a few crates,
// one workbench and one charging pad. Coordinates are canvas pixels; the
// drivable floor is x 16–1008, y 72–624 (see ARENA in config.js).
//
//   obstacles     solid rectangles { type: 'crate' | 'workbench' | 'beam', x, y, w, h }
//   nodes         { id, label, x, y, stage, next?, dock? } apparatus centre;
//                 stage = the vapour fraction it processes (I, II, …), next =
//                 the following node in the chain; the docking pad defaults
//                 to ARENA.DOCK_OFFSET px below it
//   pipes         { from, to, via? } decorative copper pipes between nodes
//   chargingPads  { x, y, radius? }
//   weightLanes   cuckoo-weight drop lanes (none in Level 1)
//   spawn         rig start position and facing (radians, 0 = right)

import { LEVEL_TUNING } from '../config.js';

export default {
  id: 1,
  name: 'The Quiet Attic',
  tag: 'Tutorial',
  get timeLimit() { return LEVEL_TUNING[1].TIME_LIMIT; },
  get elixirsRequired() { return LEVEL_TUNING[1].ELIXIRS_REQUIRED; },

  spawn: { x: 140, y: 560, angle: -Math.PI / 2 },

  nodes: [
    // period: pendulum swing (s); chimeAngle / chimeWidth: chime zone (rad).
    { id: 'A', label: 'North Still', x: 300, y: 220, stage: 1, next: 'B', period: 1.6, chimeAngle: 0.3, chimeWidth: 0.3 },
    { id: 'B', label: 'East Still', x: 740, y: 300, stage: 2, period: 1.4, chimeAngle: -0.35, chimeWidth: 0.24 },
  ],
  pipes: [
    { from: 'A', to: 'B', via: [{ x: 520, y: 220 }, { x: 520, y: 300 }] },
  ],
  obstacles: [
    { type: 'crate', x: 120, y: 120, w: 56, h: 56 },
    { type: 'crate', x: 870, y: 110, w: 60, h: 60 },
    { type: 'crate', x: 450, y: 430, w: 64, h: 64 },
    { type: 'crate', x: 860, y: 480, w: 56, h: 56 },
    { type: 'workbench', x: 560, y: 92, w: 190, h: 44 },
  ],
  chargingPads: [
    { x: 600, y: 556 },
  ],
  weightLanes: [],
};
