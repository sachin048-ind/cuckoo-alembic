// level1.js — "The Quiet Attic": the guided intro.
//
// Two stills (A -> B), one charging pad, light obstacles and NO cuckoo
// weights. Goal: 3 pure elixirs in 180 s with 3 spare flasks. Chime zones
// are wider and the pendulums slower than later levels (easier timing).
// A non-blocking tip banner walks through every control (see tips.js).
//
// Coordinates are canvas pixels; the drivable floor is x 16–1008, y 72–624.
//   obstacles     solid rectangles { type: 'crate' | 'workbench' | 'beam', x, y, w, h }
//   nodes         { id, label, x, y, stage, next?, period, chimeAngle, chimeWidth, dock? }
//   pipes         { from, to, via? } decorative copper pipes between nodes
//   chargingPads  { x, y, radius? }
//   weightLanes   cuckoo-weight drop lanes (none here)
//   spawn         rig start position and facing (radians, 0 = right)
//   tips          ordered tips { id, text, final? } (ids are checked in tips.js)

import { LEVEL_TUNING } from '../config.js';

export default {
  id: 1,
  name: 'The Quiet Attic',
  tag: 'Tutorial',
  get timeLimit() { return LEVEL_TUNING[1].TIME_LIMIT; },
  get elixirsRequired() { return LEVEL_TUNING[1].ELIXIRS_REQUIRED; },
  get spares() { return LEVEL_TUNING[1].SPARES; },

  spawn: { x: 140, y: 560, angle: -Math.PI / 2 },

  nodes: [
    // Easier timing than Level 2: slow swings (s) and wide chime zones (rad).
    { id: 'A', label: 'North Still', x: 300, y: 220, stage: 1, next: 'B', period: 2.0, chimeAngle: 0.25, chimeWidth: 0.42 },
    { id: 'B', label: 'East Still', x: 740, y: 300, stage: 2, period: 1.8, chimeAngle: -0.3, chimeWidth: 0.36 },
  ],
  pipes: [
    { from: 'A', to: 'B', via: [{ x: 520, y: 220 }, { x: 520, y: 300 }] },
  ],
  // Light obstacles: a few crates and one workbench, nothing between the stills.
  obstacles: [
    { type: 'crate', x: 120, y: 120, w: 56, h: 56 },
    { type: 'crate', x: 860, y: 110, w: 60, h: 60 },
    { type: 'crate', x: 450, y: 440, w: 60, h: 60 },
    { type: 'workbench', x: 560, y: 92, w: 190, h: 44 },
  ],
  chargingPads: [
    { x: 600, y: 556 },
  ],
  weightLanes: [],   // no cuckoo weights in the intro

  tips: [
    { id: 'driveToA', text: 'Drive to the North Still (A): W / S throttle and brake, A / D steer' },
    { id: 'dockA', text: 'Slow down inside the glowing ring and press E to dock' },
    { id: 'chime', text: 'Press SPACE when the swinging bob is in the gold chime zone' },
    { id: 'driveToB', text: 'After 3 chimes press E to undock, then dock at the East Still (B)' },
    { id: 'vent', text: 'Watch your heat (right): click the VENT valve to cool the flask' },
    { id: 'dashSwap', text: 'Hold SHIFT while driving to dash, and press Q to swap battery cells' },
    { id: 'charge', text: 'Park on the charging pad: it refills the idle cell' },
    { id: 'goal', text: 'Now brew 3 pure elixirs (80%+) before the clock strikes!', final: true },
  ],
};
