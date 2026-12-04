// hud.js — the brass-framed in-game HUD.
//
//   top bar      Level · Elixirs (pure / required) · Timer (mm:ss, red pulse
//                under 20 s) · Score · Flask spares
//   left         dual battery: two vertical cells, the active one highlighted,
//                a charging animation on the inactive one, STALL warning
//   right        heat thermometer with green / amber / red zones + the
//                clickable VENT valve
//   bottom-left  current batch: stage I / II / III progress and a purity bar
//
// Separation of concerns: buildHudView(session, clock, mouse) reads game state
// and decides every value shown (text, colours, zone, pulse, fades);
// drawHud(ctx, view, time) only draws that snapshot. Big floating popups
// ("PERFECT CHIME", "+PURE ELIXIR"…) live in effects.js.

import { CANVAS_W, CANVAS_H, COLORS, HEAT, BATTERY, STALL_LOSE_TIME, HUD, font } from './config.js';
import { toRoman } from './node.js';

// ------------------------------------------------------------- layout

export const TOP_BAR = { x: 6, y: 6, w: CANVAS_W - 12, h: 54 };
const LEFT = { x: 4, y: 84, w: 66, h: 214 };            // battery column
const RIGHT = { x: CANVAS_W - 70, y: 84, w: 66, h: 300 }; // heat column
const BATCH = { x: 76, y: CANVAS_H - 70, w: 300, h: 62 };   // batch panel

/** The VENT valve (left-click target), at the bottom of the heat column. */
export const VENT_VALVE = { x: RIGHT.x + RIGHT.w / 2, y: RIGHT.y + RIGHT.h - 34, r: 20 };

const { TIMER_DANGER, HEAT_AMBER } = HUD;   // config.js

const pad2 = (n) => String(n).padStart(2, '0');
const mmss = (sec) => { const t = Math.max(0, Math.ceil(sec)); return `${pad2(Math.floor(t / 60))}:${pad2(t % 60)}`; };
const inside = (x, y, r, box) => x + r > box.x && x - r < box.x + box.w && y + r > box.y && y - r < box.y + box.h;

// ==========================================================================
// View model: game state -> display values (no drawing here)
// ==========================================================================

export function buildHudView(s, clock, mouse) {
  const { level, battery: b, flask: f, rig } = s;
  const danger = s.timeLeft <= TIMER_DANGER;
  const heatZone = f.temp >= HEAT.WARN_AT ? 'red' : f.temp >= HEAT_AMBER ? 'amber' : 'green';
  const warn = !!s.batch && f.warning;

  // Stage progress: completed stages, the one being condensed now, the rest.
  let batch = null;
  if (s.batch) {
    const bt = s.batch;
    const condensing = s.dockedNode?.condense && s.dockedNode === bt.nextNode ? s.dockedNode.condense : null;
    batch = {
      stages: bt.chain.map((node, i) => ({
        label: toRoman(i + 1),
        state: i < bt.stage ? 'done' : i === bt.stage ? 'current' : 'todo',
        purity: i < bt.stage ? bt.stagePurities[i] : i === bt.stage && condensing ? condensing.purity : null,
        chimes: i === bt.stage && condensing ? `${condensing.chimes.length}/3` : '',
      })),
      purity: Math.round(bt.purity),
      purityFrac: bt.purity / 100,
      color: bt.color,
      next: bt.nextNode ? `${bt.nextNode.label} (${bt.nextNode.stageLabel})` : '',
      // Swift-delivery countdown while the batch is on its way to the next still.
      legLeft: s.scoring.leg ? s.scoring.leg.target - (s.elapsed - s.scoring.leg.startedAt) : null,
      hasStages: bt.stage > 0,
    };
  }

  return {
    level: `L${level.id} · ${level.name}`,
    elixirs: `${s.elixirs}/${level.elixirsRequired} pure`,
    elixirsDone: s.elixirs >= level.elixirsRequired,
    timer: { text: mmss(s.timeLeft), danger, pulse: danger ? (Math.sin(clock * 8) + 1) / 2 : 0 },
    score: String(s.score),
    combo: { count: s.scoring.combo, mult: s.scoring.multiplier, show: s.scoring.combo >= 2 },
    swiftStreak: s.scoring.swiftStreak,
    spares: { left: f.spares, total: level.spares ?? HEAT.SPARES },

    battery: {
      cells: ['A', 'B'].map((id) => {
        const v = b.level(id);
        return {
          id,
          frac: v / BATTERY.CAPACITY,
          active: id === b.activeCell,
          charging: b.charging && id === b.inactiveCell,
          color: v <= 0 ? COLORS.batteryEmpty : v < BATTERY.LOW_THRESHOLD ? COLORS.batteryLow : COLORS.batteryFull,
          text: String(Math.round(v)),
        };
      }),
      stalled: b.stalled,
      stallLeft: b.stalled ? Math.max(0, Math.ceil(STALL_LOSE_TIME - (s.stallTime ?? 0))) : null,
      dashing: !!s.dashing,
    },

    heat: {
      temp: Math.round(f.temp),
      frac: f.temp / HEAT.MAX,
      zone: heatZone,
      warning: warn,
      shake: warn ? Math.sin(clock * 60) * (1 + (f.temp - HEAT.WARN_AT) / 10) : 0,
      flash: warn && Math.floor(clock * 8) % 2 === 0,
      empty: !s.batch,
    },
    vent: {
      ...VENT_VALVE,
      ready: f.canVent,
      hover: mouse.overCircle(VENT_VALVE.x, VENT_VALVE.y, VENT_VALVE.r),
      cooldown: f.ventCooldown > 0 ? 1 - f.ventCooldown / HEAT.VENT_COOLDOWN : null,
      urgent: warn && f.canVent,
      spin: mouse.overCircle(VENT_VALVE.x, VENT_VALVE.y, VENT_VALVE.r) ? clock * 2 : 0,
    },

    batch,
    noBatchHint: s.batch ? '' : `No batch · start at ${s.chain[0]?.label ?? 'the stage I still'} (I)`,

    // Side panels fade while the rig drives underneath them.
    fade: {
      left: inside(rig.x, rig.y, rig.radius, LEFT) ? 0.35 : 1,
      right: inside(rig.x, rig.y, rig.radius, RIGHT) ? 0.35 : 1,
      batch: inside(rig.x, rig.y, rig.radius, BATCH) ? 0.35 : 1,
    },
  };
}

// ==========================================================================
// Drawing: view -> pixels (no game logic)
// ==========================================================================

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Dark-wood panel with a brass frame and copper corner rivets. */
function brassPanel(ctx, { x, y, w, h }, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const wood = ctx.createLinearGradient(0, y, 0, y + h);
  wood.addColorStop(0, 'rgba(52, 33, 20, 0.95)');
  wood.addColorStop(1, 'rgba(22, 14, 9, 0.95)');
  ctx.fillStyle = wood;
  roundRect(ctx, x, y, w, h, 8); ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = COLORS.brass; ctx.stroke();
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(236, 208, 138, 0.45)';
  roundRect(ctx, x + 4, y + 4, w - 8, h - 8, 6); ctx.stroke();
  for (const [rx, ry] of [[x + 7, y + 7], [x + w - 7, y + 7], [x + 7, y + h - 7], [x + w - 7, y + h - 7]]) {
    ctx.fillStyle = COLORS.copper; ctx.beginPath(); ctx.arc(rx, ry, 2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

/** Small HUD caption: at least 10 px, with a dark drop shadow for contrast. */
function label(ctx, text, x, y, size = 10, color = COLORS.brassLight, align = 'left') {
  ctx.font = font(Math.max(10, size), 700);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
  ctx.fillText(text, x + 1, y + 1);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function value(ctx, text, x, y, size = 18, color = COLORS.ink, align = 'left') {
  ctx.font = font(size, 700);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.fillText(text, x + 1, y + 1);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** Small glass flask icon (spares). */
function flaskIcon(ctx, x, y, full) {
  ctx.fillStyle = full ? 'rgba(200, 235, 255, 0.55)' : 'rgba(255, 255, 255, 0.1)';
  ctx.strokeStyle = full ? COLORS.glassEdge : 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(x, y + 4, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillRect(x - 2.5, y - 8, 5, 6);
  ctx.strokeRect(x - 2.5, y - 8, 5, 6);
}

function drawTopBar(ctx, v) {
  const { x, y, w, h } = TOP_BAR;
  brassPanel(ctx, TOP_BAR);
  const mid = y + h / 2;
  // Level
  label(ctx, 'LEVEL', x + 16, mid - 12);
  value(ctx, v.level, x + 16, mid + 8, 16, COLORS.brassLight);
  // Elixirs
  label(ctx, 'ELIXIRS', x + 270, mid - 12);
  value(ctx, v.elixirs, x + 270, mid + 8, 18, v.elixirsDone ? COLORS.elixirPure : COLORS.ink);
  // Timer (centre), red + pulsing under 20 s
  label(ctx, 'TIME', w / 2 + x, mid - 14, 10, undefined, 'center');
  ctx.save();
  if (v.timer.danger) {
    const scale = 1 + v.timer.pulse * 0.12;
    ctx.translate(w / 2 + x, mid + 8);
    ctx.scale(scale, scale);
    ctx.shadowColor = COLORS.danger;
    ctx.shadowBlur = 6 + v.timer.pulse * 10;
    value(ctx, v.timer.text, 0, 0, 26, COLORS.danger, 'center');
  } else {
    value(ctx, v.timer.text, w / 2 + x, mid + 8, 26, COLORS.brassLight, 'center');
  }
  ctx.restore();
  // Combo (consecutive PERFECT chimes) and swift-delivery streak
  if (v.combo.show) {
    label(ctx, 'COMBO', x + 400, mid - 12, 10, '#ffe27a');
    value(ctx, `${v.combo.count}  ·  x${v.combo.mult}`, x + 400, mid + 8, 17, '#ffe27a');
  }
  if (v.swiftStreak > 0) label(ctx, `SWIFT x${v.swiftStreak}`, x + w - 300, mid + 26 - 4, 9, COLORS.batteryFull);
  // Score
  label(ctx, 'SCORE', x + w - 300, mid - 12);
  value(ctx, v.score, x + w - 300, mid + 8, 18);
  // Spares
  label(ctx, 'FLASK SPARES', x + w - 150, mid - 12);
  for (let i = 0; i < v.spares.total; i++) flaskIcon(ctx, x + w - 140 + i * 24, mid + 6, i < v.spares.left);
}

function drawBattery(ctx, v, time) {
  brassPanel(ctx, LEFT, v.fade.left);
  ctx.save();
  ctx.globalAlpha = v.fade.left;
  label(ctx, 'BATTERY', LEFT.x + LEFT.w / 2, LEFT.y + 16, 9, undefined, 'center');
  const cw = 20, ch = 140, top = LEFT.y + 34;
  v.battery.cells.forEach((c, i) => {
    const cx = LEFT.x + 10 + i * (cw + 6);
    // Cell body
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(cx, top, cw, ch);
    // Charge (fills from the bottom)
    const fillH = (ch - 4) * c.frac;
    ctx.fillStyle = c.color;
    ctx.fillRect(cx + 2, top + ch - 2 - fillH, cw - 4, fillH);
    // Charging: a bright band climbing up the inactive cell
    if (c.charging) {
      const band = (time * 0.8) % 1;
      const gy = top + ch - 2 - band * (ch - 4);
      const g = ctx.createLinearGradient(0, gy - 16, 0, gy + 4);
      g.addColorStop(0, 'rgba(255, 255, 255, 0)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0.6)');
      ctx.fillStyle = g;
      ctx.fillRect(cx + 2, Math.max(top + 2, gy - 16), cw - 4, 20);
      label(ctx, '⚡', cx + cw / 2, top - 8, 12, COLORS.brassLight, 'center');
    }
    // Terminal cap and frame; the active cell gets a thick brass outline
    ctx.fillStyle = COLORS.steel;
    ctx.fillRect(cx + 6, top - 4, cw - 12, 4);
    ctx.lineWidth = c.active ? 3 : 1;
    ctx.strokeStyle = c.active ? COLORS.brassLight : 'rgba(255, 255, 255, 0.25)';
    ctx.strokeRect(cx, top, cw, ch);
    label(ctx, c.id, cx + cw / 2, top + ch + 12, 13, c.active ? COLORS.brassLight : COLORS.inkDim, 'center');
    label(ctx, c.text, cx + cw / 2, top + ch + 26, 9, COLORS.inkDim, 'center');
  });
  if (v.battery.dashing) label(ctx, 'DASH', LEFT.x + LEFT.w / 2, LEFT.y + LEFT.h - 8, 9, COLORS.copperLight, 'center');
  ctx.restore();
  // STALL warning (never faded)
  if (v.battery.stalled && Math.floor(time * 3) % 2 === 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(120, 10, 0, 0.85)';
    roundRect(ctx, LEFT.x, LEFT.y + LEFT.h + 6, 150, 24, 5); ctx.fill();
    label(ctx, `STALL · lose in ${v.battery.stallLeft}s`, LEFT.x + 75, LEFT.y + LEFT.h + 18, 11, '#ffffff', 'center');
    ctx.restore();
  }
}

function drawHeat(ctx, v, time) {
  brassPanel(ctx, RIGHT, v.fade.right);
  ctx.save();
  ctx.globalAlpha = v.fade.right;
  const h = v.heat;
  label(ctx, 'HEAT', RIGHT.x + RIGHT.w / 2 + h.shake, RIGHT.y + 16, 9, h.warning ? COLORS.danger : undefined, 'center');
  // Thermometer: tube with zone bands, mercury, bulb
  const tx = RIGHT.x + RIGHT.w / 2 - 7 + h.shake, top = RIGHT.y + 30, th = 170, tw = 14;
  const zoneY = (t) => top + th - (t / HEAT.MAX) * th;
  const bands = [[0, HEAT_AMBER, 'rgba(90, 190, 90, 0.35)'], [HEAT_AMBER, HEAT.WARN_AT, 'rgba(240, 176, 48, 0.4)'], [HEAT.WARN_AT, HEAT.MAX, 'rgba(232, 64, 28, 0.45)']];
  for (const [a, b2, col] of bands) { ctx.fillStyle = col; ctx.fillRect(tx - 6, zoneY(b2), tw + 12, zoneY(a) - zoneY(b2)); }
  ctx.fillStyle = 'rgba(230, 245, 255, 0.18)';
  roundRect(ctx, tx, top, tw, th + 6, 7); ctx.fill();
  ctx.strokeStyle = COLORS.glassEdge; ctx.lineWidth = 1.5; ctx.stroke();
  const mercury = { green: '#5cc46a', amber: COLORS.heatWarm, red: COLORS.heatHot }[h.zone];
  ctx.fillStyle = h.flash ? '#ffffff' : mercury;
  ctx.fillRect(tx + 4, zoneY(h.temp), tw - 8, top + th - zoneY(h.temp) + 4);
  ctx.beginPath(); ctx.arc(tx + tw / 2, top + th + 12, 11, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = COLORS.glassEdge; ctx.stroke();
  // Tick at the warning line
  ctx.fillStyle = COLORS.danger;
  ctx.fillRect(tx - 8, zoneY(HEAT.WARN_AT) - 1, tw + 16, 2);
  value(ctx, `${h.temp}°`, RIGHT.x + RIGHT.w / 2 + h.shake, top + th + 36, 15, h.warning ? COLORS.danger : COLORS.ink, 'center');
  if (h.empty) label(ctx, 'empty', RIGHT.x + RIGHT.w / 2, top + th + 52, 9, COLORS.inkDim, 'center');
  ctx.restore();

  // VENT valve: brass hand-wheel (glows when usable, cooldown ring otherwise)
  const vt = v.vent;
  ctx.save();
  ctx.globalAlpha = Math.max(v.fade.right, 0.6);
  if (vt.ready && (vt.hover || vt.urgent)) {
    ctx.fillStyle = `rgba(255, 210, 110, ${vt.hover ? 0.38 : 0.2 + Math.sin(time * 8) * 0.12})`;
    ctx.beginPath(); ctx.arc(vt.x, vt.y, vt.r + 7, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = vt.ready ? COLORS.brassLight : COLORS.brassDark;
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(vt.x, vt.y, vt.r - 4, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 3;
  for (let k = 0; k < 3; k++) {
    const a = k * (Math.PI / 3) + vt.spin;
    const ex = Math.cos(a) * (vt.r - 4), ey = Math.sin(a) * (vt.r - 4);
    ctx.beginPath(); ctx.moveTo(vt.x - ex, vt.y - ey); ctx.lineTo(vt.x + ex, vt.y + ey); ctx.stroke();
  }
  ctx.fillStyle = COLORS.copper;
  ctx.beginPath(); ctx.arc(vt.x, vt.y, 5, 0, Math.PI * 2); ctx.fill();
  if (vt.cooldown !== null) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(vt.x, vt.y, vt.r + 2, -Math.PI / 2, -Math.PI / 2 + vt.cooldown * Math.PI * 2); ctx.stroke();
  }
  label(ctx, 'VENT', vt.x, vt.y + vt.r + 10, 10, vt.ready ? COLORS.brassLight : COLORS.inkDim, 'center');
  ctx.restore();
}

function drawBatchPanel(ctx, v) {
  brassPanel(ctx, BATCH, v.fade.batch);
  ctx.save();
  ctx.globalAlpha = v.fade.batch;
  const { x, y, w } = BATCH;
  label(ctx, 'BATCH', x + 14, y + 15);
  if (!v.batch) {
    label(ctx, v.noBatchHint, x + 14, y + 38, 11, COLORS.inkDim);
    ctx.restore();
    return;
  }
  const bt = v.batch;
  // Stage chips: done (filled), current (outlined, pulsing via chimes text), todo (dim)
  bt.stages.forEach((st, i) => {
    const cx = x + 72 + i * 34, cy = y + 15;
    ctx.fillStyle = st.state === 'done' ? COLORS.brass : st.state === 'current' ? 'rgba(236, 208, 138, 0.2)' : 'rgba(0, 0, 0, 0.4)';
    ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = st.state === 'current' ? 2 : 1;
    ctx.strokeStyle = st.state === 'todo' ? 'rgba(255, 255, 255, 0.25)' : COLORS.brassLight;
    ctx.stroke();
    label(ctx, st.label, cx, cy + 1, 10, st.state === 'done' ? '#2b1a0c' : COLORS.ink, 'center');
    if (st.chimes) label(ctx, st.chimes, cx + 16, cy - 8, 8, COLORS.brassLight);
  });
  if (bt.next) {
    const swift = bt.legLeft !== null && bt.legLeft > 0;
    const tail = bt.legLeft === null ? '' : swift ? `  ⏱ ${bt.legLeft.toFixed(1)}s` : '  (late)';
    label(ctx, `→ ${bt.next}${tail}`, x + 72 + bt.stages.length * 34 - 6, y + 15, 10, swift ? COLORS.batteryFull : COLORS.inkDim);
  }
  // Purity bar in the batch colour
  const bx = x + 14, by = y + 32, bw = w - 70;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillRect(bx, by, bw, 12);
  ctx.fillStyle = bt.color;
  if (bt.hasStages) ctx.fillRect(bx + 1, by + 1, (bw - 2) * bt.purityFrac, 10);
  ctx.fillStyle = COLORS.danger;                       // the PURE threshold mark (80%)
  ctx.fillRect(bx + bw * 0.8, by - 2, 2, 16);
  ctx.strokeStyle = COLORS.brass; ctx.lineWidth = 1; ctx.strokeRect(bx, by, bw, 12);
  value(ctx, bt.hasStages ? `${bt.purity}%` : '—', x + w - 16, by + 6, 14, bt.purity >= 80 ? COLORS.elixirPure : COLORS.ink, 'right');
  ctx.restore();
}

/** Draws the whole HUD from a buildHudView() snapshot. */
export function drawHud(ctx, view, time) {
  drawTopBar(ctx, view);
  drawBattery(ctx, view, time);
  drawHeat(ctx, view, time);
  drawBatchPanel(ctx, view);
}
