// main.js — entry point: grabs the canvas, draws a placeholder title for the
// very first frame (so a blank canvas means setup is broken), then starts the
// Game loop.

import { CANVAS_W, CANVAS_H, COLORS, font } from './config.js';
import { Game } from './game.js';
import { initAudioUnlock } from './audio.js';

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
  const bg = ctx.createRadialGradient(CANVAS_W / 2, CANVAS_H / 2, 60, CANVAS_W / 2, CANVAS_H / 2, CANVAS_W * 0.7);
  bg.addColorStop(0, COLORS.woodMid);
  bg.addColorStop(1, COLORS.woodDark);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  drawCog(150, 150, 70, 12, COLORS.brassDark);
  drawCog(CANVAS_W - 160, CANVAS_H - 150, 80, 14, COLORS.brassDark);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(64, 700);
  ctx.fillStyle = COLORS.brass;
  ctx.fillText('Cuckoo Alembic', CANVAS_W / 2, CANVAS_H / 2 - 12);
  ctx.font = font(18);
  ctx.fillStyle = COLORS.inkDim;
  ctx.fillText('loading…', CANVAS_W / 2, CANVAS_H / 2 + 44);
}

drawPlaceholder();

// Sound starts on the first key press / click (browser autoplay rules).
initAudioUnlock();

const game = new Game(canvas);
game.start();
