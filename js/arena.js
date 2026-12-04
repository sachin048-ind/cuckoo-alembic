// arena.js — the single-screen clockmaker's attic.
//
// An Arena is built from a level's data and exposes:
//   bounds         drivable floor rectangle (inside the roof band and walls)
//   obstacles[]    solid rectangles { type: 'crate' | 'workbench' | 'beam', x, y, w, h }
//   nodes[]        alembic nodes { id, label, x, y, radius, dock: { x, y } }
//   pipes[]        copper pipes { from, to, points: [{x,y}, ...] } (decorative)
//   chargingPads[] { x, y, radius }
//   weightLanes[]  cuckoo-weight lanes { x, y1, y2, swing? } (from level.weights)
//   render(ctx, time)
//
// Static art (floor, roof beams, gear decorations, obstacles, pipes, node
// bases, pads) is pre-rendered ONCE per level to an offscreen canvas; render()
// blits it and only animates the charging-pad glow on top.
// The alembic apparatus itself is drawn by node.js in a later phase.

import { CANVAS_W, CANVAS_H, COLORS, ARENA, font } from './config.js';

// ---------------------------------------------------------------- helpers

/** Deterministic 0..1 noise so wood grain never changes between frames. */
function hash(a, b = 0, c = 0) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function circle(g, x, y, r, fill) {
  g.fillStyle = fill;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

/** Brass cog with spokes. */
export function drawGear(g, x, y, radius, teeth, color, angle = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.fillStyle = color;
  g.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.84;
    const a0 = (i / (teeth * 2)) * Math.PI * 2, a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2;
    g.lineTo(Math.cos(a0) * r, Math.sin(a0) * r);
    g.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
  }
  g.closePath();
  g.fill();
  // Hollow rim with spokes
  g.fillStyle = 'rgba(0, 0, 0, 0.35)';
  g.beginPath();
  g.arc(0, 0, radius * 0.66, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = Math.max(2, radius * 0.12);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * radius * 0.66, Math.sin(a) * radius * 0.66); g.stroke();
  }
  circle(g, 0, 0, radius * 0.2, color);
  circle(g, 0, 0, radius * 0.08, COLORS.woodDark);
  g.restore();
}

// ============================================================ static art

function drawFloor(g, bounds) {
  const { BOARD_H } = ARENA;
  for (let y = bounds.y, row = 0; y < bounds.y + bounds.h; y += BOARD_H, row++) {
    const h = Math.min(BOARD_H, bounds.y + bounds.h - y);
    // Each row is split into planks of varying length.
    let x = bounds.x - hash(row, 1) * 180;
    for (let i = 0; x < bounds.x + bounds.w; i++) {
      const len = 160 + hash(row, i, 2) * 220;
      const tone = 0.85 + hash(row, i, 3) * 0.3;
      g.fillStyle = shade(row % 2 ? COLORS.wood : COLORS.woodMid, tone);
      g.fillRect(x, y, len, h);
      // Grain lines
      g.strokeStyle = 'rgba(0, 0, 0, 0.12)';
      g.lineWidth = 1;
      for (let k = 0; k < 3; k++) {
        const gy = y + 5 + hash(row, i, 10 + k) * (h - 10);
        g.beginPath();
        g.moveTo(x + 4, gy);
        g.bezierCurveTo(x + len * 0.3, gy + 2, x + len * 0.6, gy - 2, x + len - 4, gy + 1);
        g.stroke();
      }
      // Plank joint and nails
      g.fillStyle = 'rgba(0, 0, 0, 0.45)';
      g.fillRect(x + len - 1, y, 2, h);
      circle(g, x + len - 7, y + 6, 1.6, COLORS.iron);
      circle(g, x + len - 7, y + h - 6, 1.6, COLORS.iron);
      x += len;
    }
    g.fillStyle = 'rgba(0, 0, 0, 0.4)';
    g.fillRect(bounds.x, y + h - 2, bounds.w, 2);
  }
}

/** Multiplies a #rrggbb colour's brightness. */
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${c(n >> 16)}, ${c((n >> 8) & 255)}, ${c(n & 255)})`;
}

/** Sloped ceiling along the top edge with slanted rafters and a ridge beam. */
function drawRoof(g, lanes) {
  const H = ARENA.ROOF_H;
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#120b07');
  sky.addColorStop(1, '#2a1a10');
  g.fillStyle = sky;
  g.fillRect(0, 0, CANVAS_W, H);
  // Slanted rafters lean towards the centre (an A-frame seen from inside).
  for (let x = -40; x < CANVAS_W + 40; x += 96) {
    const lean = (x - CANVAS_W / 2) * 0.08;
    g.fillStyle = COLORS.woodMid;
    g.beginPath();
    g.moveTo(x - lean, 0); g.lineTo(x + 26 - lean, 0); g.lineTo(x + 26, H); g.lineTo(x, H);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.06)';
    g.beginPath();
    g.moveTo(x - lean, 0); g.lineTo(x + 6 - lean, 0); g.lineTo(x + 6, H); g.lineTo(x, H);
    g.closePath();
    g.fill();
  }
  // Ridge beam (bottom edge of the roof band)
  const beam = g.createLinearGradient(0, H - 18, 0, H);
  beam.addColorStop(0, COLORS.woodLight);
  beam.addColorStop(1, COLORS.wood);
  g.fillStyle = beam;
  g.fillRect(0, H - 18, CANVAS_W, 18);
  g.fillStyle = 'rgba(0, 0, 0, 0.5)';
  g.fillRect(0, H, CANVAS_W, 4);
  for (let x = 30; x < CANVAS_W; x += 120) {
    circle(g, x, H - 9, 3, COLORS.brassDark);
    circle(g, x, H - 9, 1.5, COLORS.brassLight);
  }
  // Brass hooks where cuckoo weights hang (Level 2 lanes)
  for (const lane of lanes) {
    g.strokeStyle = COLORS.brass;
    g.lineWidth = 3;
    g.beginPath(); g.arc(lane.x, H - 4, 6, 0, Math.PI); g.stroke();
  }
}

function drawWalls(g, bounds) {
  const trim = (x, y, w, h, vertical) => {
    const grad = vertical ? g.createLinearGradient(x, 0, x + w, 0) : g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, COLORS.woodLight);
    grad.addColorStop(1, COLORS.woodDark);
    g.fillStyle = grad;
    g.fillRect(x, y, w, h);
  };
  trim(0, ARENA.ROOF_H, bounds.x, CANVAS_H - ARENA.ROOF_H, true);
  trim(bounds.x + bounds.w, ARENA.ROOF_H, CANVAS_W - bounds.x - bounds.w, CANVAS_H - ARENA.ROOF_H, true);
  trim(0, bounds.y + bounds.h, CANVAS_W, CANVAS_H - bounds.y - bounds.h, false);
  // Inner shadow along the floor edges
  g.fillStyle = 'rgba(0, 0, 0, 0.35)';
  g.fillRect(bounds.x, bounds.y, bounds.w, 6);
  g.fillRect(bounds.x, bounds.y, 5, bounds.h);
  g.fillRect(bounds.x + bounds.w - 5, bounds.y, 5, bounds.h);
}

/** Gear decorations on the roof band and in the corners. */
function drawDecorations(g) {
  const H = ARENA.ROOF_H;
  drawGear(g, 70, H / 2, 30, 12, COLORS.brassDark, 0.2);
  drawGear(g, 118, H / 2 + 14, 18, 9, COLORS.copperDark, 0.5);
  drawGear(g, CANVAS_W - 80, H / 2, 32, 14, COLORS.brassDark, 0.1);
  drawGear(g, CANVAS_W - 132, H / 2 + 12, 17, 9, COLORS.copperDark, 0.9);
  drawGear(g, CANVAS_W / 2, 8, 26, 12, COLORS.brassDark, 0.3);
}

function drawCrate(g, o) {
  const { x, y, w, h } = o;
  g.fillStyle = COLORS.shadow;
  g.fillRect(x + 5, y + 6, w, h);
  g.fillStyle = '#8a5a2e';
  g.fillRect(x, y, w, h);
  g.strokeStyle = '#5e3a1a';
  g.lineWidth = 2;
  for (let py = y + h / 3; py < y + h - 2; py += h / 3) { g.beginPath(); g.moveTo(x, py); g.lineTo(x + w, py); g.stroke(); }
  g.lineWidth = 4;
  g.beginPath(); g.moveTo(x + 3, y + 3); g.lineTo(x + w - 3, y + h - 3); g.stroke();      // cross brace
  g.lineWidth = 3;
  g.strokeStyle = '#4a2c12';
  g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
  for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {           // iron corners
    g.fillStyle = COLORS.iron;
    g.fillRect(cx - (cx > x ? 8 : 0), cy - (cy > y ? 8 : 0), 8, 8);
  }
}

function drawWorkbench(g, o) {
  const { x, y, w, h } = o;
  g.fillStyle = COLORS.shadow;
  g.fillRect(x + 6, y + 8, w, h);
  const top = g.createLinearGradient(0, y, 0, y + h);
  top.addColorStop(0, '#7a4e2a');
  top.addColorStop(1, '#5a3618');
  g.fillStyle = top;
  roundRect(g, x, y, w, h, 4);
  g.fill();
  g.strokeStyle = '#3a220e';
  g.lineWidth = 2;
  g.stroke();
  g.strokeStyle = 'rgba(0, 0, 0, 0.2)';
  g.lineWidth = 1;
  for (let py = y + 8; py < y + h - 4; py += 9) { g.beginPath(); g.moveTo(x + 4, py); g.lineTo(x + w - 4, py); g.stroke(); }
  // Tools and jars on the bench
  const seed = x + y;
  for (let i = 0; i < Math.floor(w / 50); i++) {
    const tx = x + 18 + i * 50 + hash(seed, i) * 14, ty = y + h / 2;
    if (hash(seed, i, 1) < 0.5) {
      circle(g, tx, ty, 7, 'rgba(200, 235, 255, 0.35)');                                // jar
      g.strokeStyle = COLORS.glassEdge; g.lineWidth = 1.2;
      g.beginPath(); g.arc(tx, ty, 7, 0, Math.PI * 2); g.stroke();
      circle(g, tx, ty + 2, 4, hash(seed, i, 2) < 0.5 ? COLORS.elixirPure : COLORS.copperLight);
    } else {
      g.strokeStyle = COLORS.steel; g.lineWidth = 3; g.lineCap = 'round';               // wrench
      g.beginPath(); g.moveTo(tx - 10, ty + 5); g.lineTo(tx + 8, ty - 5); g.stroke();
      g.lineCap = 'butt';
      circle(g, tx + 9, ty - 6, 4, COLORS.steel);
      circle(g, tx + 10, ty - 7, 1.8, '#5a3618');
    }
  }
}

function drawBeam(g, o) {
  const { x, y, w, h } = o;
  g.fillStyle = COLORS.shadow;
  g.fillRect(x + 5, y + 7, w, h);
  const horizontal = w >= h;
  const grad = horizontal ? g.createLinearGradient(0, y, 0, y + h) : g.createLinearGradient(x, 0, x + w, 0);
  grad.addColorStop(0, '#5a3a20');
  grad.addColorStop(0.5, '#3e2614');
  grad.addColorStop(1, '#2a180c');
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  g.strokeStyle = 'rgba(0, 0, 0, 0.3)';
  g.lineWidth = 1;
  for (let k = 1; k < 4; k++) {
    g.beginPath();
    if (horizontal) { g.moveTo(x, y + (h * k) / 4); g.lineTo(x + w, y + (h * k) / 4 + 1); }
    else { g.moveTo(x + (w * k) / 4, y); g.lineTo(x + (w * k) / 4 + 1, y + h); }
    g.stroke();
  }
  // Brass bolt plates at the ends
  const plates = horizontal ? [[x + 8, y + h / 2], [x + w - 8, y + h / 2]] : [[x + w / 2, y + 8], [x + w / 2, y + h - 8]];
  for (const [bx, by] of plates) {
    circle(g, bx, by, 5, COLORS.brassDark);
    circle(g, bx, by, 2.5, COLORS.brassLight);
  }
}

function drawPipe(g, pipe) {
  const pts = pipe.points;
  if (pts.length < 2) return;
  const path = () => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); };
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(0, 0, 0, 0.4)';
  g.lineWidth = ARENA.PIPE_WIDTH + 4;
  g.save(); g.translate(2, 3); path(); g.stroke(); g.restore();
  g.strokeStyle = COLORS.copperDark;
  g.lineWidth = ARENA.PIPE_WIDTH;
  path(); g.stroke();
  g.strokeStyle = COLORS.copper;
  g.lineWidth = ARENA.PIPE_WIDTH - 3;
  path(); g.stroke();
  g.strokeStyle = 'rgba(255, 220, 180, 0.55)';                         // highlight
  g.lineWidth = 1.5;
  g.save(); g.translate(-1.5, -1.5); path(); g.stroke(); g.restore();
  // Brass collars at the joints
  for (const p of pts.slice(1, -1)) circle(g, p.x, p.y, ARENA.PIPE_WIDTH * 0.75, COLORS.brass);
}

/** Node base: brass platform, docking-pad ring and a name plate. */
function drawNodeBase(g, node) {
  circle(g, node.x + 4, node.y + 6, node.radius + 8, COLORS.shadow);
  const plate = g.createRadialGradient(node.x - 8, node.y - 8, 4, node.x, node.y, node.radius + 8);
  plate.addColorStop(0, COLORS.brassLight);
  plate.addColorStop(0.6, COLORS.brass);
  plate.addColorStop(1, COLORS.brassDark);
  circle(g, node.x, node.y, node.radius + 8, plate);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    circle(g, node.x + Math.cos(a) * (node.radius + 3), node.y + Math.sin(a) * (node.radius + 3), 2, COLORS.copperDark);
  }
  circle(g, node.x, node.y, node.radius - 2, COLORS.iron);                // burner well (apparatus drawn by node.js)
  // Docking pad: dashed brass ring on the floor
  const d = node.dock;
  g.strokeStyle = COLORS.brass;
  g.lineWidth = 3;
  g.setLineDash([7, 6]);
  g.beginPath(); g.arc(d.x, d.y, ARENA.DOCK_RADIUS, 0, Math.PI * 2); g.stroke();
  g.setLineDash([]);
  // Name plate between node and pad
  g.font = font(11, 700);
  const label = node.label.toUpperCase();
  const w = g.measureText(label).width + 12;
  const ly = (node.y + d.y) / 2 + (d.y >= node.y ? 4 : -4);
  g.fillStyle = 'rgba(20, 12, 6, 0.8)';
  roundRect(g, node.x - w / 2, ly - 8, w, 16, 3);
  g.fill();
  g.fillStyle = COLORS.brassLight;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, node.x, ly + 0.5);
}

function drawChargingPad(g, pad) {
  circle(g, pad.x + 3, pad.y + 4, pad.radius, COLORS.shadow);
  const steel = g.createRadialGradient(pad.x - 6, pad.y - 6, 3, pad.x, pad.y, pad.radius);
  steel.addColorStop(0, '#b8bcc4');
  steel.addColorStop(1, '#4a4e56');
  circle(g, pad.x, pad.y, pad.radius, steel);
  g.strokeStyle = COLORS.copper;                                         // copper coil
  g.lineWidth = 2;
  for (let r = pad.radius - 6; r > 8; r -= 5) { g.beginPath(); g.arc(pad.x, pad.y, r, 0, Math.PI * 2); g.stroke(); }
  g.fillStyle = COLORS.brassLight;                                       // lightning bolt
  g.beginPath();
  g.moveTo(pad.x + 3, pad.y - 13); g.lineTo(pad.x - 7, pad.y + 2); g.lineTo(pad.x - 1, pad.y + 2);
  g.lineTo(pad.x - 4, pad.y + 13); g.lineTo(pad.x + 7, pad.y - 3); g.lineTo(pad.x + 1, pad.y - 3);
  g.closePath();
  g.fill();
}

const OBSTACLE_ART = { crate: drawCrate, workbench: drawWorkbench, beam: drawBeam };

// ============================================================== Arena

const staticCache = new Map();   // level id -> offscreen canvas

export class Arena {
  /** @param level  level data (obstacles, nodes, pipes, chargingPads, weightLanes) */
  constructor(level) {
    this.level = level;
    const { WALL, ROOF_H, NODE_RADIUS, DOCK_OFFSET, PAD_RADIUS } = ARENA;
    this.bounds = { x: WALL, y: ROOF_H, w: CANVAS_W - WALL * 2, h: CANVAS_H - ROOF_H - WALL };

    this.obstacles = (level.obstacles ?? []).map((o) => ({ ...o }));
    this.nodes = (level.nodes ?? []).map((n) => ({
      ...n,
      radius: n.radius ?? NODE_RADIUS,
      dock: n.dock ?? { x: n.x, y: n.y + DOCK_OFFSET },
    }));
    const byId = new Map(this.nodes.map((n) => [n.id, n]));
    this.pipes = (level.pipes ?? []).map((p) => ({
      ...p,
      points: [byId.get(p.from), ...(p.via ?? []), byId.get(p.to)].filter(Boolean).map(({ x, y }) => ({ x, y })),
    }));
    this.chargingPads = (level.chargingPads ?? []).map((p) => ({ ...p, radius: p.radius ?? PAD_RADIUS }));
    // Lanes of the cuckoo weights (roof hooks, F4 view): from level.weights.
    this.weightLanes = (level.weights ?? []).map((w) => (w.type === 'swing'
      ? { x: w.cx, y1: ROOF_H, y2: w.y, swing: { x1: w.cx - w.amp, x2: w.cx + w.amp, y: w.y } }
      : { x: w.x, y1: ROOF_H, y2: w.y }));
  }

  /** Offscreen canvas with every static element, built once per level. */
  get staticLayer() {
    const key = this.level.id;
    if (!staticCache.has(key)) staticCache.set(key, this.buildStaticLayer());
    return staticCache.get(key);
  }

  buildStaticLayer() {
    const c = document.createElement('canvas');
    c.width = CANVAS_W;
    c.height = CANVAS_H;
    const g = c.getContext('2d');
    drawFloor(g, this.bounds);
    for (const pipe of this.pipes) drawPipe(g, pipe);
    for (const pad of this.chargingPads) drawChargingPad(g, pad);
    for (const node of this.nodes) drawNodeBase(g, node);
    for (const o of this.obstacles) (OBSTACLE_ART[o.type] ?? drawCrate)(g, o);
    drawWalls(g, this.bounds);
    drawRoof(g, this.weightLanes);
    drawDecorations(g);
    return c;
  }

  /** Static layer + animated charging-pad glow. */
  render(ctx, time = 0) {
    ctx.drawImage(this.staticLayer, 0, 0);
    for (const pad of this.chargingPads) {
      const pulse = (Math.sin(time * 3 + pad.x * 0.01) + 1) / 2;
      ctx.save();
      ctx.globalAlpha = 0.25 + pulse * 0.35;
      ctx.strokeStyle = COLORS.batteryFull;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pad.x, pad.y, pad.radius + 3 + pulse * 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Light sanity checks for level authors (logged, never thrown). */
  validate() {
    const problems = [];
    const inside = (x, y, m = 0) => x - m >= this.bounds.x && y - m >= this.bounds.y
      && x + m <= this.bounds.x + this.bounds.w && y + m <= this.bounds.y + this.bounds.h;
    const inRect = (x, y, r, o) => x + r > o.x && x - r < o.x + o.w && y + r > o.y && y - r < o.y + o.h;
    for (const o of this.obstacles) if (!inside(o.x, o.y) || !inside(o.x + o.w, o.y + o.h)) problems.push(`obstacle outside floor: ${JSON.stringify(o)}`);
    for (const n of this.nodes) {
      if (!inside(n.x, n.y, n.radius)) problems.push(`node ${n.id} outside floor`);
      if (!inside(n.dock.x, n.dock.y, ARENA.DOCK_RADIUS)) problems.push(`node ${n.id} dock outside floor`);
      for (const o of this.obstacles) {
        if (inRect(n.x, n.y, n.radius, o)) problems.push(`node ${n.id} overlaps ${o.type}`);
        if (inRect(n.dock.x, n.dock.y, ARENA.DOCK_RADIUS, o)) problems.push(`node ${n.id} dock blocked by ${o.type}`);
      }
    }
    for (const p of this.chargingPads) {
      if (!inside(p.x, p.y, p.radius)) problems.push('charging pad outside floor');
      for (const o of this.obstacles) if (inRect(p.x, p.y, p.radius, o)) problems.push(`charging pad blocked by ${o.type}`);
    }
    return problems;
  }
}
