// node.js — AlembicNode: a copper still the rig docks at.
//
// Each node has:
//   id, label       from the level ("A", "North Still")
//   x, y, radius    the apparatus (solid; its brass base is drawn by arena.js)
//   dock            { x, y } point the rig snaps to
//   dockRadius      dock zone: E docks when the rig's centre is inside it…
//                   …and the rig is slower than NODE.DOCK_MAX_SPEED
//   stage           the vapour fraction it handles: 1, 2, 3… (shown as I, II, III)
//   next            the next AlembicNode in the chain (or null for the last)
//   period, chimeAngle, chimeWidth   condense timing (pendulum.js)
//
// Drawing: a copper boiler with a domed still head, a swan neck into a cooling
// coil, and a glass receiving flask. The node glows when docking is possible
// and stays lit while docked.

import { drawBubbles } from './rig.js';
import { COLORS, NODE, font } from './config.js';

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export const toRoman = (n) => ROMAN[n] ?? String(n);

export class AlembicNode {
  /** @param data  an arena node: { id, label, x, y, radius, dock, stage?, next? } */
  constructor(data) {
    this.id = data.id;
    this.label = data.label ?? data.id;
    this.x = data.x;
    this.y = data.y;
    this.radius = data.radius;
    this.dock = { ...data.dock };
    this.dockRadius = data.dockRadius ?? NODE.DOCK_ZONE_RADIUS;
    this.stage = data.stage ?? 1;
    this.nextId = data.next ?? null;
    this.next = null;                 // linked after every node exists (see linkNodes)
    // Condense timing for this still (see pendulum.js); undefined = defaults.
    this.period = data.period;        // s per pendulum swing
    this.chimeAngle = data.chimeAngle;// rad: chime zone centre on the arc
    this.chimeWidth = data.chimeWidth;// rad: chime zone width (narrow = hard)
    this.condense = null;             // the fraction in progress here (a Pendulum), kept across undocking
    this.docked = false;
    this.canDock = false;             // set every frame by the game (drives the glow)
    this.isTarget = false;            // set every frame: the still the batch needs next
  }

  get stageLabel() { return toRoman(this.stage); }

  /** True when a rig at (x, y) moving at `speed` may dock here. */
  inDockZone(x, y) { return Math.hypot(x - this.dock.x, y - this.dock.y) <= this.dockRadius; }
  dockableBy(rig) { return this.inDockZone(rig.x, rig.y) && rig.speed < NODE.DOCK_MAX_SPEED; }

  /** Heading that makes a docked rig face the still. */
  get dockHeading() { return Math.atan2(this.y - this.dock.y, this.x - this.dock.x); }

  // ---------------------------------------------------------- drawing

  draw(ctx, time) {
    this.drawDockZone(ctx, time);
    this.drawStill(ctx, time);
    this.drawStageBadge(ctx);
    if (this.isTarget && !this.docked) this.drawTargetArrow(ctx, time);
  }

  /** Bobbing brass arrow over the still the current batch needs next. */
  drawTargetArrow(ctx, time) {
    const x = this.x, y = this.y - this.radius - 38 + Math.sin(time * 4) * 4;
    ctx.save();
    ctx.fillStyle = COLORS.brassLight;
    ctx.strokeStyle = COLORS.copperDark;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 10, y - 8); ctx.lineTo(x + 10, y - 8); ctx.lineTo(x + 10, y); ctx.lineTo(x + 16, y);
    ctx.lineTo(x, y + 14); ctx.lineTo(x - 16, y); ctx.lineTo(x - 10, y);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  /** Dock zone ring: hidden normally, pulsing when dockable, lit while docked. */
  drawDockZone(ctx, time) {
    if (!this.canDock && !this.docked) return;
    const pulse = this.docked ? 1 : (Math.sin(time * 6) + 1) / 2;
    ctx.save();
    const glow = ctx.createRadialGradient(this.dock.x, this.dock.y, 4, this.dock.x, this.dock.y, this.dockRadius + 10);
    glow.addColorStop(0, `rgba(255, 210, 110, ${0.10 + pulse * 0.18})`);
    glow.addColorStop(1, 'rgba(255, 210, 110, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(this.dock.x, this.dock.y, this.dockRadius + 10, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = this.docked ? COLORS.brassLight : `rgba(236, 208, 138, ${0.5 + pulse * 0.5})`;
    ctx.lineWidth = this.docked ? 3 : 2 + pulse * 2;
    ctx.beginPath(); ctx.arc(this.dock.x, this.dock.y, this.dockRadius, 0, Math.PI * 2); ctx.stroke();
    // Prompt
    const text = this.docked ? 'Docked · E to undock' : 'E · dock';
    ctx.font = font(13, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ty = this.dock.y + this.dockRadius + 14;
    const w = ctx.measureText(text).width + 14;
    ctx.fillStyle = 'rgba(20, 12, 6, 0.85)';
    ctx.fillRect(this.dock.x - w / 2, ty - 9, w, 18);
    ctx.fillStyle = COLORS.brassLight;
    ctx.fillText(text, this.dock.x, ty + 0.5);
    ctx.restore();
  }

  /** Copper boiler, still head, swan neck, coil and receiving flask. */
  drawStill(ctx, time) {
    const { x, y, radius: r } = this;
    const lit = this.canDock || this.docked;
    ctx.save();

    // Burner glow under the boiler (brighter while docked)
    if (this.docked) {
      const flame = 0.5 + Math.sin(time * 14) * 0.15;
      const g = ctx.createRadialGradient(x, y, 2, x, y, r + 6);
      g.addColorStop(0, `rgba(255, 150, 40, ${flame})`);
      g.addColorStop(1, 'rgba(255, 80, 20, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r + 6, 0, Math.PI * 2); ctx.fill();
    }

    // Boiler: copper sphere with rivet band
    const boiler = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, 2, x, y, r * 0.85);
    boiler.addColorStop(0, COLORS.copperLight);
    boiler.addColorStop(0.55, COLORS.copper);
    boiler.addColorStop(1, COLORS.copperDark);
    ctx.fillStyle = boiler;
    ctx.beginPath(); ctx.arc(x, y, r * 0.78, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = COLORS.copperDark;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.fillStyle = COLORS.brassDark;
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, 1.4, 0, Math.PI * 2); ctx.fill();
    }

    // Domed still head (helmet) with a brass cap
    const head = ctx.createRadialGradient(x - 4, y - 5, 1, x, y, r * 0.4);
    head.addColorStop(0, COLORS.copperLight);
    head.addColorStop(1, COLORS.copperDark);
    ctx.fillStyle = head;
    ctx.beginPath(); ctx.arc(x, y, r * 0.36, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = lit ? COLORS.brassLight : COLORS.brass;
    ctx.beginPath(); ctx.arc(x, y, r * 0.14, 0, Math.PI * 2); ctx.fill();

    // Swan neck to the coil (to the upper right)
    const cx = x + r * 1.05, cy = y - r * 0.55;
    ctx.strokeStyle = COLORS.copper;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x + r * 0.25, y - r * 0.2);
    ctx.quadraticCurveTo(x + r * 0.7, y - r * 0.9, cx, cy - 6);
    ctx.stroke();

    // Cooling coil: a copper spiral seen from above. While condensing it glows
    // hot orange, pulsing, under the copper.
    const brewing = this.docked && this.condense && !this.condense.complete;
    const spiral = () => {
      ctx.beginPath();
      for (let t = 0; t <= Math.PI * 5; t += 0.2) {
        const rr = 3 + t * 0.55;
        const px = cx + Math.cos(t) * rr, py = cy + Math.sin(t) * rr;
        if (t === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
    };
    if (brewing) {
      const glow = 0.55 + Math.sin(time * 5) * 0.25;
      ctx.save();
      ctx.shadowColor = `rgba(255, 140, 40, ${glow})`;
      ctx.shadowBlur = 14;
      ctx.strokeStyle = `rgba(255, 150, 60, ${glow})`;
      ctx.lineWidth = 5;
      spiral();
      ctx.stroke();
      ctx.restore();
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.copperLight;
    spiral();
    ctx.stroke();
    ctx.lineCap = 'butt';

    // Receiving flask (to the right), with condensed liquid
    const fx = x + r * 1.15, fy = y + r * 0.45;
    ctx.strokeStyle = COLORS.copper;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(cx + 2, cy + 8); ctx.lineTo(fx, fy - 8); ctx.stroke();
    ctx.fillStyle = 'rgba(111, 227, 196, 0.55)';
    ctx.beginPath(); ctx.arc(fx, fy + 2, 7, 0, Math.PI); ctx.fill();
    ctx.fillStyle = COLORS.glass;
    ctx.beginPath(); ctx.arc(fx, fy, 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = COLORS.glassEdge;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(fx, fy, 9, 0, Math.PI * 2); ctx.stroke();
    if (this.docked) drawBubbles(ctx, fx, fy + 2, 6, time, brewing ? 4 : 2, brewing ? 1.6 : 0.5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.beginPath(); ctx.arc(fx - 3, fy - 3, 2, 0, Math.PI * 2); ctx.fill();

    // A wisp of vapour from the head while docked
    if (this.docked) {
      for (let i = 0; i < 3; i++) {
        const t = (time * 0.8 + i / 3) % 1;
        ctx.globalAlpha = 0.35 * (1 - t);
        ctx.fillStyle = COLORS.vapour;
        ctx.beginPath(); ctx.arc(x + Math.sin(t * 6 + i) * 4, y - r * 0.3 - t * 26, 4 + t * 6, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  /** Brass plate with the fraction stage (I, II, III…) above the still. */
  drawStageBadge(ctx) {
    const lit = this.canDock || this.docked;
    const bx = this.x - this.radius * 0.95, by = this.y - this.radius * 1.05;
    ctx.save();
    ctx.fillStyle = COLORS.shadow;
    ctx.beginPath(); ctx.arc(bx + 2, by + 2, 13, 0, Math.PI * 2); ctx.fill();
    const plate = ctx.createRadialGradient(bx - 4, by - 4, 1, bx, by, 13);
    plate.addColorStop(0, COLORS.brassLight);
    plate.addColorStop(1, lit ? COLORS.brass : COLORS.brassDark);
    ctx.fillStyle = plate;
    ctx.beginPath(); ctx.arc(bx, by, 13, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = COLORS.copperDark;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#2b1a0c';
    ctx.font = font(this.stageLabel.length > 2 ? 10 : 12, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.stageLabel, bx, by + 1);
    ctx.restore();
  }
}

/** Builds AlembicNodes from arena node data and links each to its `next`. */
export function createNodes(arenaNodes) {
  const nodes = arenaNodes.map((n) => new AlembicNode(n));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    n.next = n.nextId ? byId.get(n.nextId) ?? null : null;
    if (n.nextId && !n.next) console.warn(`Node ${n.id}: next "${n.nextId}" not found`);
  }
  return nodes;
}
