// level2.js — "Cuckoo Hour" (hard).
//
// Layout (floor x 16–1008, y 72–624):
//
//    A (I) ─────────── pad₂ ─────────── C (III)        top half
//   ══╤gate══════╤gate═════╤gate═════╤gate══════╤gate══  beam wall y 330–356
//    D (IV) ─────── swing lane + pad₁ ───── B (II)     bottom half
//
// - Four stills in the corners, chained A → B → C → D: every leg crosses the
//   middle wall (A→B and C→D diagonally, B→C on the right, D→A back to start).
// - The wall's only openings are five gates, and a drop weight hangs over
//   EVERY gate (a dropped weight seals its gate). The fastest route is
//   always through a weight lane: pick the gate and time the drop.
// - A sixth weight swings across the bottom half, through both diagonals.
// - Both charging pads sit in risky spots: one in the swing lane, one right
//   above the centre gate's drop.
// - Batteries matter: legs are long (dashing drains 25/s and heats the
//   flask), condensing drains 2/s, and the cells start at 70 / 50, so even a
//   perfect run (~140 charge) needs a pad visit; a realistic one needs several.
// - Chime zones narrow and pendulums speed up stage by stage.

import { LEVEL_TUNING } from '../config.js';

const T = LEVEL_TUNING[2];
const WALL_Y = 330, WALL_H = 26;
const GATE_Y = WALL_Y + WALL_H / 2;

export default {
  id: 2,
  name: 'Cuckoo Hour',
  tag: 'Hard',
  get timeLimit() { return T.TIME_LIMIT; },          // 240 s
  get elixirsRequired() { return T.ELIXIRS_REQUIRED; }, // 5 pure
  get spares() { return T.SPARES; },                 // 3
  get startCharge() { return T.START_CHARGE; },     // [cell A, cell B]

  spawn: { x: 512, y: 590, angle: -Math.PI / 2 },

  // Stage I → IV: faster swings and narrower chime zones at later stages.
  nodes: [
    { id: 'A', label: 'Rafter Still', x: 150, y: 170, stage: 1, next: 'B', period: 1.5, chimeAngle: 0.28, chimeWidth: 0.24 },
    { id: 'B', label: 'Gear Still', x: 870, y: 470, stage: 2, next: 'C', period: 1.3, chimeAngle: -0.32, chimeWidth: 0.21 },
    { id: 'C', label: 'Clock Still', x: 870, y: 170, stage: 3, next: 'D', period: 1.1, chimeAngle: 0.36, chimeWidth: 0.18 },
    { id: 'D', label: 'Cellar Still', x: 150, y: 470, stage: 4, period: 0.95, chimeAngle: -0.4, chimeWidth: 0.15 },
  ],
  pipes: [
    { from: 'A', to: 'B', via: [{ x: 150, y: 104 }, { x: 994, y: 104 }, { x: 994, y: 470 }] },
    { from: 'C', to: 'D', via: [{ x: 994, y: 170 }, { x: 994, y: 606 }, { x: 30, y: 606 }, { x: 30, y: 470 }] },
  ],

  // The middle wall: beam segments with five gates (≈ 64–94 px, too narrow to
  // pass a dropped weight). Plus a few crates in each half.
  obstacles: [
    { type: 'beam', x: 110, y: WALL_Y, w: 150, h: WALL_H },   // gates: 16–110 | 260–340 | 480–544 | 690–770 | 920–1008
    { type: 'beam', x: 340, y: WALL_Y, w: 140, h: WALL_H },
    { type: 'beam', x: 544, y: WALL_Y, w: 146, h: WALL_H },
    { type: 'beam', x: 770, y: WALL_Y, w: 150, h: WALL_H },
    { type: 'crate', x: 330, y: 140, w: 54, h: 54 },
    { type: 'crate', x: 640, y: 140, w: 54, h: 54 },
    { type: 'crate', x: 330, y: 500, w: 54, h: 54 },
    { type: 'crate', x: 640, y: 500, w: 54, h: 54 },
  ],

  // Risky pads: inside the swing lane, and right above the centre gate's drop.
  chargingPads: [
    { x: 512, y: 430 },
    { x: 512, y: 268 },
  ],

  // Six unsynchronised weights: one over every gate + one swinging.
  weights: [
    { type: 'drop', x: 63, y: GATE_Y, period: 2.7, phase: 1.3, down: 2.2 },    // far-left gate (D ↔ A)
    { type: 'drop', x: 300, y: GATE_Y, period: 2.3, phase: 0.2, down: 2.6 },   // left gate (A → B, D → A)
    { type: 'drop', x: 512, y: GATE_Y, period: 3.1, phase: 2.4, down: 1.6 },   // centre gate (A → B, C → D)
    { type: 'drop', x: 730, y: GATE_Y, period: 3.7, phase: 0.9, down: 3.0 },   // right gate (C → D, B → C)
    { type: 'drop', x: 964, y: GATE_Y, period: 4.1, phase: 3.3, down: 1.8 },   // far-right gate (B ↔ C)
    { type: 'swing', cx: 512, y: 430, amp: 190, period: 2.9, phase: 0.6 },     // bottom half, over pad₁
  ],
};
