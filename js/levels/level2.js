// level2.js — "Cuckoo Hour" (hard).
//
// PROVISIONAL layout so the level loads; its own phase designs it properly.
// Introduces the unsynchronised cuckoo weights (see weights.js).

import { LEVEL_TUNING } from '../config.js';

export default {
  id: 2,
  name: 'Cuckoo Hour',
  tag: 'Hard',
  get timeLimit() { return LEVEL_TUNING[2].TIME_LIMIT; },
  get elixirsRequired() { return LEVEL_TUNING[2].ELIXIRS_REQUIRED; },
  get spares() { return LEVEL_TUNING[2].SPARES; },

  spawn: { x: 512, y: 580, angle: -Math.PI / 2 },

  nodes: [
    { id: 'A', label: 'West Still', x: 170, y: 200, stage: 1, next: 'B', period: 1.5, chimeAngle: 0.25, chimeWidth: 0.22 },
    { id: 'B', label: 'Clock Still', x: 512, y: 230, stage: 2, next: 'C', period: 1.2, chimeAngle: -0.3, chimeWidth: 0.18 },
    { id: 'C', label: 'East Still', x: 860, y: 200, stage: 3, period: 1.0, chimeAngle: 0.4, chimeWidth: 0.16 },
  ],
  pipes: [
    { from: 'A', to: 'B', via: [{ x: 170, y: 150 }, { x: 512, y: 150 }] },
    { from: 'B', to: 'C', via: [{ x: 512, y: 150 }, { x: 860, y: 150 }] },
  ],
  obstacles: [
    { type: 'beam', x: 300, y: 360, w: 150, h: 26 },
    { type: 'beam', x: 580, y: 360, w: 150, h: 26 },
    { type: 'workbench', x: 60, y: 420, w: 160, h: 46 },
    { type: 'workbench', x: 810, y: 420, w: 160, h: 46 },
    { type: 'crate', x: 380, y: 480, w: 56, h: 56 },
    { type: 'crate', x: 600, y: 480, w: 56, h: 56 },
  ],
  chargingPads: [
    { x: 120, y: 560 },
    { x: 900, y: 560 },
  ],
  // Cuckoo weights, unsynchronised (own periods and phases):
  //   drop   { x, y } landing spot, `period` idle time, `down` seconds on the floor
  //   swing  sweeps cx ± amp along height y with its own period
  weights: [
    { type: 'drop', x: 340, y: 300, period: 2.3, phase: 0.4, down: 2.0 },
    { type: 'drop', x: 512, y: 300, period: 3.1, phase: 1.9, down: 1.6 },   // over the Clock Still's dock
    { type: 'drop', x: 800, y: 330, period: 3.7, phase: 0.9, down: 2.6 },
    { type: 'swing', cx: 512, y: 450, amp: 150, period: 2.9, phase: 0.6 },   // between the beams and the crates, clear of the spawn
  ],
};
