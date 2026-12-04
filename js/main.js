// main.js — entry point. Phase 1: grab the canvas and draw a placeholder
// title screen to confirm the setup works (later phases start the Game here).

import { CANVAS_W, CANVAS_H, COLORS, font } from './config.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

/** A simple brass cog, drawn with canvas shapes only. */
function drawCog(x, y, radius, teeth, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.82;
    const a0 = (i / (teeth * 2)) * Math.PI * 2, a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2;
    ctx.lineTo(Math.cos(a0) * r, Math.sin(a0) * r);
    ctx.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = COLORS.woodDark;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPlaceholder() {
  // Dark wood background with grain lines
  const bg = ctx.createRadialGradient(CANVAS_W / 2, CANVAS_H / 2, 60, CANVAS_W / 2, CANVAS_H / 2, CANVAS_W * 0.7);
  bg.addColorStop(0, COLORS.woodMid);
  bg.addColorStop(1, COLORS.woodDark);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.strokeStyle = COLORS.woodGrain;
  ctx.lineWidth = 2;
  for (let y = 12; y < CANVAS_H; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(CANVAS_W * 0.3, y + 6, CANVAS_W * 0.6, y - 6, CANVAS_W, y + 3);
    ctx.stroke();
  }

  // Decorative cogs
  drawCog(150, 150, 70, 12, COLORS.brassDark);
  drawCog(230, 215, 40, 9, COLORS.copperDark);
  drawCog(CANVAS_W - 160, CANVAS_H - 150, 80, 14, COLORS.brassDark);

  // Brass title with a copper shadow
  const cx = CANVAS_W / 2, cy = CANVAS_H / 2;
  const brass = ctx.createLinearGradient(0, cy - 40, 0, cy + 20);
  brass.addColorStop(0, COLORS.brassLight);
  brass.addColorStop(0.55, COLORS.brass);
  brass.addColorStop(1, COLORS.brassDark);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(64, 700);
  ctx.fillStyle = COLORS.copperDark;
  ctx.fillText('Cuckoo Alembic', cx + 3, cy - 12 + 4);
  ctx.fillStyle = brass;
  ctx.fillText('Cuckoo Alembic', cx, cy - 12);

  ctx.font = font(18, 400);
  ctx.fillStyle = COLORS.inkDim;
  ctx.fillText('setup OK · canvas 1024 × 640', cx, cy + 44);
}

drawPlaceholder();
