// game.js — Game: main loop, state machine and level sessions.
//
// Loop: requestAnimationFrame with delta time clamped to MAX_DT (50 ms), so a
// background tab or a hitch never teleports anything.
//
// States, each { enter(params), update(dt), render(ctx), exit() }:
//
//   MENU ─Enter─▶ BRIEFING ─Enter─▶ PLAYING ◀─P─▶ PAUSED
//                                     │ goal met ─▶ LEVEL_COMPLETE ─Enter─▶ BRIEFING (next) / VICTORY
//                                     │ failed   ─▶ GAME_OVER
//   Esc: back to the menu from briefing, pause and end screens (pauses while playing).
//   R (or the Restart button) restarts instantly from any state: the current
//   level straight into PLAYING (Level 1 from MENU / VICTORY).
//   The game pauses automatically when the window loses focus.
//
// A "session" holds everything for one attempt at one level; restarting
// builds a fresh one. Gameplay systems join the session in later phases.

import { CANVAS_W, CANVAS_H, COLORS, MAX_DT, HEAT, BATTERY, ELIXIR, font } from './config.js';
import { Input } from './input.js';
import { Arena } from './arena.js';
import { Rig } from './rig.js';
import { Effects } from './effects.js';
import { Flask } from './heat.js';
import { DualBattery } from './battery.js';
import { sfx } from './audio.js';
import { createNodes, toRoman } from './node.js';
import { Pendulum, drawPendulumPanel, GRADE } from './pendulum.js';
import { Batch, buildChain, classifyElixir, ELIXIR_GRADE } from './elixir.js';
import level1 from './levels/level1.js';
import level2 from './levels/level2.js';

export const LEVELS = [level1, level2];

export const STATE = Object.freeze({
  MENU: 'MENU',
  BRIEFING: 'BRIEFING',
  PLAYING: 'PLAYING',
  PAUSED: 'PAUSED',
  LEVEL_COMPLETE: 'LEVEL_COMPLETE',
  GAME_OVER: 'GAME_OVER',
  VICTORY: 'VICTORY',
});

// ==========================================================================
// States
// ==========================================================================

function createStates(g) {
  return {
    // ------------------------------------------------------------- MENU
    [STATE.MENU]: {
      enter() { g.session = null; },
      update() {
        if (g.input.wasPressed('confirm')) g.changeState(STATE.BRIEFING, { levelIndex: 0 });
      },
      render(ctx) {
        g.drawBackdrop(ctx);
        drawTitle(ctx, CANVAS_W / 2, 230);
        if (Math.floor(g.clock * 1.6) % 2 === 0) {
          centerText(ctx, 'Press ENTER', CANVAS_W / 2, 360, font(28, 700), COLORS.brassLight);
        }
        centerText(ctx, 'R: instant start  ·  P: pause  ·  F3: debug  ·  F4: hitboxes', CANVAS_W / 2, 560, font(15), COLORS.inkDim);
      },
      exit() {},
    },

    // --------------------------------------------------------- BRIEFING
    // Level goals before play. A fresh session is built here.
    [STATE.BRIEFING]: {
      enter({ levelIndex = 0 } = {}) { g.session = g.createSession(levelIndex); },
      update() {
        const I = g.input;
        if (I.wasPressed('confirm')) g.changeState(STATE.PLAYING);
        else if (I.wasPressed('back')) g.changeState(STATE.MENU);
      },
      render(ctx) {
        g.drawBackdrop(ctx);
        const L = g.session.level;
        drawPanel(ctx, 262, 150, 500, 340);
        centerText(ctx, `Level ${L.id} · ${L.tag}`, CANVAS_W / 2, 200, font(16, 700), COLORS.copperLight);
        centerText(ctx, L.name, CANVAS_W / 2, 245, font(40, 700), COLORS.brassLight);
        centerText(ctx, `Brew ${L.elixirsRequired} pure elixirs`, CANVAS_W / 2, 310, font(20), COLORS.ink);
        centerText(ctx, `Time limit: ${L.timeLimit} s`, CANVAS_W / 2, 345, font(20), COLORS.ink);
        centerText(ctx, 'Press ENTER to begin  ·  Esc: menu', CANVAS_W / 2, 440, font(20, 700), COLORS.brassLight);
      },
      exit() {},
    },

    // ---------------------------------------------------------- PLAYING
    [STATE.PLAYING]: {
      enter() {},
      update(dt) {
        const s = g.session, I = g.input;
        if (I.wasPressed('pause', 'back')) { g.changeState(STATE.PAUSED); return; }

        // Debug shortcuts to reach the end screens (only with F3 open).
        if (g.debug && I.wasPressed('debugWin')) { g.completeLevel(); return; }
        if (g.debug && I.wasPressed('debugLose')) { g.changeState(STATE.GAME_OVER, { reason: 'overheat' }); return; }

        // E: dock at a node (inside its dock zone, slower than 40 px/s) or undock.
        if (I.wasPressed('dock')) g.toggleDock();
        const docked = !!s.dockedNode;
        for (const n of s.nodes) n.canDock = !docked && n.dockableBy(s.rig);
        // Mark the still the batch needs next (stage I when there is no batch).
        const target = s.batch ? s.batch.nextNode : s.chain[0];
        for (const n of s.nodes) n.isTarget = n === target;

        // The quota is met: a short pause on the "PURE ELIXIR" moment, then complete.
        if (s.completeTimer !== null && (s.completeTimer -= dt) <= 0) { g.completeLevel(); return; }

        // Mouse: left-click the vent valve on the HUD.
        const m = I.mouse;
        const overValve = m.overCircle(VENT_VALVE.x, VENT_VALVE.y, VENT_VALVE.r);
        m.setCursor(overValve ? 'pointer' : 'default');
        if (m.clickedInCircle(VENT_VALVE.x, VENT_VALVE.y, VENT_VALVE.r)) g.ventFlask();

        // Condensing while docked: SPACE strikes on the pendulum's chime zone.
        const condense = docked ? s.dockedNode.condense : null;
        if (condense) {
          condense.update(dt);
          if (I.wasPressed('condense') && g.strike(condense)) return;   // true = game over
        }

        // Battery: Q swaps cells; driving / dashing drain the active cell;
        // a charging pad under the rig fills the inactive cell.
        if (I.wasPressed('swapCell')) s.battery.swap();
        const throttle = !docked && I.isDown('throttle'), brake = !docked && I.isDown('brake');
        const dashing = !docked && I.isDown('dash') && throttle && s.battery.canDash();
        s.battery.update(dt, {
          driving: throttle || brake,
          dashing,
          condensing: !!condense && !condense.complete,
          onPad: g.rigOnChargingPad(),
        });

        // Drive the rig (power: 1.8× while dashing, 0.2× when stalled).
        const controls = {
          throttle,
          brake,
          steer: (I.isDown('right') ? 1 : 0) - (I.isDown('left') ? 1 : 0),
          power: s.battery.powerFactor(dashing),
        };
        s.dashing = dashing;
        if (docked) s.rig.updateDocked(dt);          // driving is locked while docked
        else s.rig.update(dt, controls, s.arena, s.effects);
        s.effects.update(dt);

        // Flask heat (only builds while a batch is aboard): condensing +6/s,
        // dashing +4/s, otherwise it cools −3/s.
        const carrying = !!s.batch;
        let cracked = s.flask.update(dt, {
          carrying,
          condensing: !!condense && !condense.complete,
          dashing,
        }, g.clock);

        // Hard impacts: sparks always; +HEAT.IMPACT_HEAT if a batch is aboard.
        const hit = s.rig.jostle;
        if (hit) {
          s.effects.impactSparks(hit.x, hit.y);
          if (carrying) {
            s.effects.floatText(s.rig.x, s.rig.y - 30, `+${HEAT.IMPACT_HEAT}° jostled`, COLORS.heatHot);
            cracked = s.flask.addHeat(HEAT.IMPACT_HEAT, g.clock) || cracked;
          }
        }
        if (cracked && g.crackFlask()) return;   // true = out of spares (game over)

        // Warning zone: hiss every so often.
        if (s.flask.warning && carrying) {
          s.hissTimer -= dt;
          if (s.hissTimer <= 0) { sfx.hiss(); s.hissTimer = HEAT.HISS_INTERVAL; }
        } else s.hissTimer = 0;

        s.elapsed += dt;
        if (s.timeLeft <= 0) g.changeState(STATE.GAME_OVER, { reason: 'time' });
      },
      render(ctx) { g.renderPlaying(ctx); },
      exit() {},
    },

    // ----------------------------------------------------------- PAUSED
    [STATE.PAUSED]: {
      enter() { g.input.clear(); },   // forget held driving keys
      update() {
        const I = g.input;
        if (I.wasPressed('pause')) g.changeState(STATE.PLAYING);
        else if (I.wasPressed('back')) g.changeState(STATE.MENU);
      },
      render(ctx) {
        g.renderPlaying(ctx);
        dim(ctx, 0.55);
        drawPanel(ctx, 337, 210, 350, 220);
        centerText(ctx, 'Paused', CANVAS_W / 2, 265, font(40, 700), COLORS.brassLight);
        centerText(ctx, 'P: resume  ·  R: restart  ·  Esc: menu', CANVAS_W / 2, 340, font(17), COLORS.ink);
      },
      exit() {},
    },

    // --------------------------------------------------- LEVEL_COMPLETE
    [STATE.LEVEL_COMPLETE]: {
      enter() {},
      update() {
        const I = g.input;
        if (I.wasPressed('confirm')) g.nextLevel();
        else if (I.wasPressed('back')) g.changeState(STATE.MENU);
      },
      render(ctx) {
        g.renderPlaying(ctx);
        dim(ctx, 0.5);
        const hasNext = g.session.index + 1 < LEVELS.length;
        drawPanel(ctx, 287, 170, 450, 300);
        centerText(ctx, 'Level complete!', CANVAS_W / 2, 235, font(40, 700), COLORS.brassLight);
        centerText(ctx, `Pure elixirs: ${g.session.elixirs}/${g.session.level.elixirsRequired}   ·   Score: ${g.session.score}`, CANVAS_W / 2, 290, font(20), COLORS.ink);
        centerText(ctx, `Time left: ${formatTime(g.session.timeLeft)}`, CANVAS_W / 2, 325, font(20), COLORS.ink);
        centerText(ctx, hasNext ? 'Press ENTER for the next level' : 'Press ENTER to finish',
          CANVAS_W / 2, 400, font(20, 700), COLORS.brassLight);
      },
      exit() {},
    },

    // -------------------------------------------------------- GAME_OVER
    [STATE.GAME_OVER]: {
      enter({ reason = 'time' } = {}) { g.gameOverReason = reason; },
      update() {
        // R (global) restarts instantly; Enter or Esc goes to the menu.
        if (g.input.wasPressed('confirm', 'back')) g.changeState(STATE.MENU);
      },
      render(ctx) {
        g.renderPlaying(ctx);
        dim(ctx, 0.6, '#2a0a04');
        drawPanel(ctx, 287, 170, 450, 300);
        const why = {
          time: 'The clock struck the hour before you finished.',
          overheat: 'Your last spare flask cracked from the heat.',
          battery: 'Both battery cells ran dry.',
        }[g.gameOverReason] ?? 'The brew is ruined.';
        centerText(ctx, 'Game over', CANVAS_W / 2, 235, font(40, 700), COLORS.danger);
        centerText(ctx, why, CANVAS_W / 2, 300, font(18), COLORS.ink);
        centerText(ctx, 'Press R to restart', CANVAS_W / 2, 400, font(20, 700), COLORS.brassLight);
      },
      exit() {},
    },

    // ---------------------------------------------------------- VICTORY
    [STATE.VICTORY]: {
      enter() {},
      update() {
        if (g.input.wasPressed('confirm', 'back')) g.changeState(STATE.MENU);
      },
      render(ctx) {
        g.drawBackdrop(ctx);
        drawTitle(ctx, CANVAS_W / 2, 200);
        drawPanel(ctx, 287, 280, 450, 190);
        centerText(ctx, 'Every elixir brewed!', CANVAS_W / 2, 330, font(30, 700), COLORS.brassLight);
        centerText(ctx, 'Press R to play again  ·  ENTER for the menu', CANVAS_W / 2, 410, font(17), COLORS.ink);
      },
      exit() {},
    },
  };
}

// ==========================================================================
// Game
// ==========================================================================

export class Game {
  constructor(canvas) {
    this.ctx = canvas.getContext('2d');
    this.input = new Input(canvas);   // keyboard + mouse (canvas coordinates)
    this.input.bindButton(document.getElementById('restart-btn'), 'restart');

    this.clock = 0;              // global animation clock (seconds)
    this.session = null;
    this.gameOverReason = null;

    // F3 debug overlay
    this.debug = false;
    this.showHitboxes = false;   // F4
    this.fps = 0;
    this.fpsFrames = 0;
    this.fpsTimer = 0;
    this.frameMs = 0;
    this.lastDt = 0;

    // Pause automatically when the tab is hidden or the window loses focus.
    window.addEventListener('blur', () => this.autoPause());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.autoPause(); });

    this.states = createStates(this);
    this.stateName = null;
    this.state = null;
    this.changeState(STATE.MENU);
  }

  // -------------------------------------------------------------- loop

  /** Starts the requestAnimationFrame loop. */
  start() {
    let last = null;
    const frame = (now) => {
      const raw = last === null ? 0 : (now - last) / 1000;
      last = now;
      this.trackFps(raw);
      this.update(Math.min(raw, MAX_DT));   // clamp to 50 ms
      this.render();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  trackFps(raw) {
    this.frameMs = raw * 1000;
    this.fpsFrames++;
    this.fpsTimer += raw;
    if (this.fpsTimer >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsTimer);
      this.fpsFrames = 0;
      this.fpsTimer = 0;
    }
  }

  changeState(name, params = {}) {
    this.state?.exit();
    this.stateName = name;
    this.state = this.states[name];
    this.state.enter(params);
  }

  is(name) { return this.stateName === name; }

  update(dt) {
    this.clock += dt;
    this.lastDt = dt;
    const I = this.input;
    if (I.wasPressed('debug')) this.debug = !this.debug;
    if (I.wasPressed('debugHitboxes')) this.showHitboxes = !this.showHitboxes;
    if (I.wasPressed('restart')) this.restart();   // instant restart from any state
    else this.state.update(dt);
    I.endFrame();
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    this.state.render(ctx);
    if (this.debug) this.renderDebug(ctx);
  }

  // ---------------------------------------------------------- sessions

  createSession(index) {
    const level = LEVELS[index];
    const arena = new Arena(level);   // static art is pre-rendered once per level
    const problems = arena.validate();
    if (problems.length) console.warn(`Level ${level.id} layout:`, problems);
    const session = {
      index,
      level,
      arena,
      rig: new Rig(level.spawn),
      flask: new Flask(),       // the flask the rig carries (heat system grows in its phase)
      battery: new DualBattery(),
      hissTimer: 0,
      nodes: createNodes(arena.nodes),   // AlembicNodes, linked I -> II -> …
      get chain() { return this._chain ??= buildChain(this.nodes); },
      dockedNode: null,
      batch: null,                       // the Batch the rig carries (elixir.js), or null
      elixirLog: [],                     // finished batches { grade, purity }
      completeTimer: null,               // counts down to LEVEL_COMPLETE once the quota is met
      dashing: false,
      effects: new Effects(),   // steam trail etc. (per session, so restarts start clean)
      elapsed: 0,
      elixirs: 0,        // pure elixirs brewed (gameplay arrives in later phases)
      score: 0,
      get timeLeft() { return Math.max(0, level.timeLimit - this.elapsed); },
    };
    this.bindBatteryEvents(session);
    return session;
  }

  /** Battery events become floating messages above the rig. */
  bindBatteryEvents(s) {
    const say = (text, color) => s.effects.floatText(s.rig.x, s.rig.y - 34, text, color);
    s.battery
      .on('low', (cell) => say(`Cell ${cell} low!`, COLORS.batteryLow))
      .on('switch', (cell, reason) => say(reason === 'auto' ? `Cell empty: switched to ${cell}` : `Cell ${cell}`, COLORS.brassLight))
      .on('stall', () => say('STALLED: find a charging pad', COLORS.batteryEmpty))
      .on('recover', (cell) => say(`Power restored (cell ${cell})`, COLORS.batteryFull))
      .on('swapDenied', (why) => { if (why === 'empty') say(`Cell ${s.battery.inactiveCell} is empty`, COLORS.batteryEmpty); });
  }

  /** E: dock at the node whose zone the (slow) rig is in, or undock. */
  toggleDock() {
    const s = this.session;
    if (s.dockedNode) {
      const node = s.dockedNode;
      if (node.condense?.complete) node.condense = null;   // collected: next docking starts fresh
      node.docked = false;
      s.dockedNode = null;
      s.rig.undock();
      return;
    }
    const node = s.nodes.find((n) => n.dockableBy(s.rig));
    if (!node) {
      const near = s.nodes.find((n) => n.inDockZone(s.rig.x, s.rig.y));
      if (near) s.effects.floatText(s.rig.x, s.rig.y - 34, 'Too fast to dock', COLORS.batteryLow);
      return;
    }
    node.docked = true;
    node.canDock = false;
    s.dockedNode = node;
    s.rig.dockTo(node.dock, node.dockHeading);
    // Resume an unfinished stage here, or start one if the batch rules allow:
    // no batch -> only the stage I still starts one; with a batch -> only its next still.
    if (node.condense) return;
    if (!s.batch && node === s.chain[0]) s.batch = new Batch(s.chain);
    if (!s.batch || s.batch.nextNode !== node) {
      const need = s.batch ? s.batch.nextNode : s.chain[0];
      const why = s.batch ? `Your batch needs ${need.label} (${need.stageLabel})` : `Start a batch at ${need.label} (I)`;
      s.effects.floatText(node.x, node.y - node.radius - 26, why, COLORS.batteryLow);
      return;
    }
    node.condense = new Pendulum({
      stage: node.stage, period: node.period, chimeAngle: node.chimeAngle, chimeWidth: node.chimeWidth,
    });
  }

  /**
   * SPACE while docked. PERFECT / GOOD ring the chime (+purity); a MISS adds
   * impurity and heats the carried flask. Returns true if the flask overheated.
   */
  strike(condense) {
    const s = this.session;
    const res = condense.strike();
    if (!res) return false;
    const node = s.dockedNode;
    const color = { PERFECT: '#ffe27a', GOOD: '#8ee08a', MISS: '#ff6b4a' }[res.grade];
    const sign = res.purityDelta > 0 ? '+' : '';
    s.effects.floatText(node.x, node.y - node.radius - 26, `${res.grade} ${sign}${res.purityDelta}`, color);
    if (res.grade === GRADE.MISS) {
      s.effects.floatText(s.rig.x, s.rig.y - 34, `+${res.heat}° impurity`, COLORS.heatHot);
      if (s.flask.addHeat(res.heat, this.clock)) return this.crackFlask();
    }
    if (res.complete) {
      const done = s.batch.completeStage(condense.purity);
      if (done) this.finishElixir(node);
      else {
        const next = s.batch.nextNode;
        s.effects.floatText(node.x, node.y - node.radius - 48,
          `Stage ${toRoman(condense.stage)} done (${Math.round(condense.purity)}%) → ${next.label} (${next.stageLabel})`, COLORS.elixirPure);
      }
    }
    return false;
  }

  /** The last stage finished: grade the batch, score it, empty the flask. */
  finishElixir(node) {
    const s = this.session;
    const purity = s.batch.purity;
    const result = classifyElixir(purity);
    s.score += result.score;
    if (result.counts) s.elixirs++;
    s.elixirLog.push({ grade: result.grade, purity: Math.round(purity) });
    const color = { [ELIXIR_GRADE.PURE]: COLORS.elixirPure, [ELIXIR_GRADE.CLOUDY]: COLORS.batteryLow, [ELIXIR_GRADE.RUINED]: COLORS.danger }[result.grade];
    s.effects.floatText(node.x, node.y - node.radius - 52, `${result.label}! ${Math.round(purity)}%${result.score ? ` +${result.score}` : ''}`, color);
    s.batch = null;
    if (s.elixirs >= s.level.elixirsRequired && s.completeTimer === null) s.completeTimer = ELIXIR.COMPLETE_DELAY;
  }

  /**
   * Left-click on the vent valve: −30 heat, the batch loses 10 purity, 3 s
   * cooldown. Does nothing on cooldown or when the flask is already cool.
   */
  ventFlask() {
    const s = this.session;
    if (!s.flask.vent()) {
      if (s.flask.ventCooldown > 0) s.effects.floatText(VENT_VALVE.x, VENT_VALVE.y + 34, `Valve ${s.flask.ventCooldown.toFixed(1)} s`, COLORS.inkDim);
      return false;
    }
    sfx.vent();
    const c = s.rig.chimney;
    for (let i = 0; i < 14; i++) s.effects.steam(c.x, c.y, (Math.random() - 0.5) * 160, -40 - Math.random() * 120, { life: 1.1, size: 6, grow: 22 });
    s.effects.floatText(s.rig.x, s.rig.y - 34, `Vented −${HEAT.VENT_AMOUNT}°${s.batch ? ` · −${HEAT.VENT_PURITY_COST} purity` : ''}`, COLORS.heatCool);
    if (s.batch) {
      s.batch.vent(HEAT.VENT_PURITY_COST);
      s.dockedNode?.condense?.vent?.(HEAT.VENT_PURITY_COST);   // the stage being condensed loses it too
    }
    return true;
  }

  /**
   * The flask hit 100: it cracks, the batch is lost (and any stage in progress)
   * and a spare flask is used. Returns true if that was the last spare.
   */
  crackFlask() {
    const s = this.session;
    sfx.crack();
    for (const n of s.nodes) n.condense = null;
    s.batch = null;
    const last = s.flask.crack();
    s.effects.impactSparks(s.rig.x, s.rig.y, 24);
    s.effects.floatText(s.rig.x, s.rig.y - 40, last ? 'The last flask cracked!' : `Flask cracked! Batch lost · ${s.flask.spares} spare${s.flask.spares === 1 ? '' : 's'} left`, COLORS.danger);
    if (last) { this.changeState(STATE.GAME_OVER, { reason: 'overheat' }); return true; }
    return false;
  }

  /** True while the rig's centre is on a charging pad. */
  rigOnChargingPad() {
    const { rig, arena } = this.session;
    return arena.chargingPads.some((p) => Math.hypot(rig.x - p.x, rig.y - p.y) <= p.radius);
  }

  /**
   * R / Restart button: straight back into play on a fresh session.
   * The current level from any in-level state; Level 1 from MENU / VICTORY.
   */
  restart() {
    const fromStart = !this.session || this.is(STATE.MENU) || this.is(STATE.VICTORY);
    const index = fromStart ? 0 : this.session.index;
    this.session = this.createSession(index);
    this.changeState(STATE.PLAYING);
  }

  completeLevel() { this.changeState(STATE.LEVEL_COMPLETE); }

  nextLevel() {
    const next = this.session.index + 1;
    if (next < LEVELS.length) this.changeState(STATE.BRIEFING, { levelIndex: next });
    else this.changeState(STATE.VICTORY);
  }

  autoPause() {
    if (this.is(STATE.PLAYING)) this.changeState(STATE.PAUSED);
  }

  // ---------------------------------------------------------- drawing

  /** The attic backdrop (placeholder until the arena phase). */
  drawBackdrop(ctx) {
    if (!this.backdrop) this.backdrop = buildBackdrop();
    ctx.drawImage(this.backdrop, 0, 0);
  }

  renderPlaying(ctx) {
    const s = this.session;
    s.arena.render(ctx, this.clock);
    for (const n of s.nodes) n.draw(ctx, this.clock);   // stills, stage badges, dock glow
    s.effects.drawBelow(ctx);       // steam trail on the floor behind the rig
    // The flask shakes in the warning zone.
    s.rig.flaskShake = s.batch && s.flask.warning ? (s.flask.temp - HEAT.WARN_AT) / (HEAT.MAX - HEAT.WARN_AT) : 0;
    s.rig.draw(ctx, this.clock, s.batch ? s.batch.color : null);
    if (s.dockedNode?.condense) drawPendulumPanel(ctx, s.dockedNode.condense, s.dockedNode, this.clock);
    s.effects.drawAbove(ctx);       // impact sparks, floating texts
    if (this.showHitboxes) this.renderHitboxes(ctx);
    // Temporary flask readout (the full HUD comes later).
    drawFlaskGauge(ctx, s.flask, !!s.batch, this.input.mouse, this.clock);
    drawBatteryGauge(ctx, s.battery, 200, 22, this.clock);
    const bt = s.batch;
    centerText(ctx, `Elixirs ${s.elixirs}/${s.level.elixirsRequired}${bt ? `  ·  batch ${toRoman(bt.stage) || '—'} ${Math.round(bt.purity)}%` : ''}`,
      CANVAS_W / 2, 62, font(14, 700), COLORS.brassLight);
    // Temporary timer readout (the full HUD comes later).
    const warn = s.timeLeft <= 15;
    centerText(ctx, formatTime(s.timeLeft), CANVAS_W / 2, 40, font(28, 700), warn ? COLORS.danger : COLORS.brassLight);
  }

  /**
   * F4: every hitbox. Floor bounds (blue), obstacle rects (red), node
   * apparatus circles (orange), docking pads and charging pads (dashed,
   * not solid), weight lanes (magenta), the rig circle (green) and this
   * frame's contact normals (yellow).
   */
  renderHitboxes(ctx) {
    const s = this.session;
    if (!s) return;
    const a = s.arena, r = s.rig;
    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#4aa8ff';
    ctx.strokeRect(a.bounds.x, a.bounds.y, a.bounds.w, a.bounds.h);
    ctx.strokeStyle = '#ff4a4a';
    ctx.fillStyle = 'rgba(255, 74, 74, 0.15)';
    for (const o of a.obstacles) { ctx.fillRect(o.x, o.y, o.w, o.h); ctx.strokeRect(o.x, o.y, o.w, o.h); }
    ctx.strokeStyle = '#ffa04a';
    for (const n of a.nodes) { ctx.beginPath(); ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2); ctx.stroke(); }
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#d0d0d0';
    for (const n of s.nodes) { ctx.beginPath(); ctx.arc(n.dock.x, n.dock.y, n.dockRadius, 0, Math.PI * 2); ctx.stroke(); }
    for (const p of a.chargingPads) { ctx.beginPath(); ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2); ctx.stroke(); }
    ctx.strokeStyle = '#ff4aff';
    for (const l of a.weightLanes) { ctx.beginPath(); ctx.moveTo(l.x, l.y1); ctx.lineTo(l.x, l.y2); ctx.stroke(); }
    ctx.setLineDash([]);
    ctx.strokeStyle = '#4aff6a';
    ctx.beginPath(); ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x + Math.cos(r.heading) * r.radius, r.y + Math.sin(r.heading) * r.radius); ctx.stroke();
    ctx.strokeStyle = '#ffe94a';
    for (const h of r.lastHits) {
      ctx.beginPath(); ctx.moveTo(h.x, h.y); ctx.lineTo(h.x + h.nx * 22, h.y + h.ny * 22); ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = '12px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('F4 hitboxes: solid = obstacles / nodes / bounds, dashed = pads (not solid)', CANVAS_W - 22, CANVAS_H - 22);
    ctx.restore();
  }

  /** F3 overlay: FPS, frame time, state and key session variables. */
  renderDebug(ctx) {
    const s = this.session;
    const lines = [
      `FPS ${this.fps}   frame ${this.frameMs.toFixed(1)} ms   dt ${(this.lastDt * 1000).toFixed(1)} ms`,
      `state ${this.stateName}`,
    ];
    if (s) {
      lines.push(`level ${s.level.id} "${s.level.name}"`);
      lines.push(`elapsed ${s.elapsed.toFixed(2)} s   left ${s.timeLeft.toFixed(2)} s`);
      lines.push(`elixirs ${s.elixirs}/${s.level.elixirsRequired}   score ${s.score}`);
      const r = s.rig;
      lines.push(`rig speed ${r.speed.toFixed(0)} px/s (fwd ${r.forwardSpeed.toFixed(0)}, drift ${r.sideSpeed.toFixed(0)})   heading ${(r.heading * 180 / Math.PI).toFixed(0)}°   puffs ${s.effects.puffs.length}`);
      lines.push(`flask ${s.flask.temp.toFixed(1)}° / ${HEAT.MAX}  spares ${s.flask.spares}  vent cd ${s.flask.ventCooldown.toFixed(1)} s  impact cd ${r.impactCooldown.toFixed(2)} s`);
      lines.push(`nodes ${s.nodes.map((n) => `${n.id}:${n.stageLabel}${n.next ? '→' + n.next.id : ''}${n.canDock ? '*' : ''}`).join(' ')}   docked ${s.dockedNode ? s.dockedNode.id : '—'}`);
      const p = s.dockedNode?.condense;
      if (p) lines.push(`pendulum ${(p.angle * 180 / Math.PI).toFixed(1)}° zone ${(p.chimeAngle * 180 / Math.PI).toFixed(0)}±${(p.halfWidth * 180 / Math.PI).toFixed(1)}° period ${p.period}s  chimes ${p.chimes.join(',') || '—'}  purity ${p.purity.toFixed(0)}  misses ${p.misses}`);
      const bt = s.batch;
      lines.push(`batch ${bt ? `stage ${bt.stage}/${bt.totalStages} purity ${bt.purity.toFixed(0)}% next ${bt.nextNode?.id ?? '—'}` : '—'}   elixirs ${s.elixirLog.map((e) => `${e.grade}:${e.purity}`).join(' ') || '—'}`);
      const b = s.battery;
      lines.push(`battery A ${b.cellA.toFixed(1)}  B ${b.cellB.toFixed(1)}  active ${b.activeCell}  swap cd ${b.swapCooldown.toFixed(2)}${s.dashing ? '  DASH' : ''}${b.charging ? '  CHARGING' : ''}${b.stalled ? '  STALLED' : ''}`);
      const a = s.arena;
      lines.push(`arena: ${a.obstacles.length} obstacles, ${a.nodes.length} nodes, ${a.chargingPads.length} pads, ${a.weightLanes.length} lanes`);
    }
    const m = this.input.mouse;
    lines.push(`mouse ${m.inside ? `${Math.round(m.x)}, ${Math.round(m.y)}` : 'outside'}${m.down ? '  (down)' : ''}`);
    if (this.is(STATE.PLAYING)) lines.push('F6 win level · F7 lose (debug)');

    ctx.save();
    ctx.font = '12px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
    ctx.fillRect(8, 8, w, lines.length * 16 + 10);
    ctx.fillStyle = this.fps >= 55 ? '#8ef08a' : this.fps >= 30 ? '#ffd35a' : '#ff6b5a';
    lines.forEach((l, i) => ctx.fillText(l, 16, 13 + i * 16));
    ctx.restore();
  }
}

// ==========================================================================
// Drawing helpers (screens are drawn on the canvas, no DOM overlays)
// ==========================================================================

/**
 * Temporary dual-battery gauge (the full HUD comes later): two bars, the
 * active cell outlined in brass, a bolt on the cell being charged.
 */
function drawBatteryGauge(ctx, b, x, y, time) {
  ctx.save();
  ctx.font = font(13, 700);
  ctx.textBaseline = 'middle';
  for (const [i, cell] of ['A', 'B'].entries()) {
    const by = y + i * 18, v = b.level(cell) / BATTERY.CAPACITY;
    const active = cell === b.activeCell;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(x, by, 120, 12);
    ctx.fillStyle = b.level(cell) < BATTERY.LOW_THRESHOLD ? (b.level(cell) <= 0 ? COLORS.batteryEmpty : COLORS.batteryLow) : COLORS.batteryFull;
    ctx.fillRect(x + 1, by + 1, 118 * v, 10);
    ctx.lineWidth = active ? 2 : 1;
    ctx.strokeStyle = active ? COLORS.brassLight : 'rgba(255, 255, 255, 0.25)';
    ctx.strokeRect(x, by, 120, 12);
    ctx.fillStyle = active ? COLORS.brassLight : COLORS.inkDim;
    ctx.textAlign = 'right';
    ctx.fillText(cell, x - 6, by + 6);
    if (!active && b.charging && Math.floor(time * 4) % 2 === 0) {
      ctx.textAlign = 'left';
      ctx.fillStyle = COLORS.brassLight;
      ctx.fillText('⚡', x + 124, by + 6);
    }
  }
  if (b.stalled) {
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.batteryEmpty;
    ctx.fillText('STALLED', x + 140, y + 15);
  }
  ctx.restore();
}

/** The vent valve on the HUD (left-click target), top right of the roof band. */
export const VENT_VALVE = { x: CANVAS_W - 46, y: 36, r: 20 };

/**
 * Temporary flask HUD (the full HUD comes later): heat bar with the warning
 * line, spare flasks, and the clickable vent valve with its cooldown ring.
 */
function drawFlaskGauge(ctx, flask, carrying, mouse, time) {
  const x = CANVAS_W - 250, y = 14;
  const warn = flask.warning && carrying;
  const shake = warn ? Math.sin(time * 60) * 1.5 : 0;
  ctx.save();
  ctx.font = font(12, 700);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = warn ? COLORS.danger : COLORS.ink;
  ctx.fillText(`FLASK ${Math.round(flask.temp)}°${carrying ? '' : ' (empty)'}`, x + shake, y + 6);
  // Heat bar with the warning mark at HEAT.WARN_AT
  const bw = 140, by = y + 16;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillRect(x + shake, by, bw, 12);
  const t = flask.temp / HEAT.MAX;
  ctx.fillStyle = t >= HEAT.WARN_AT / HEAT.MAX ? COLORS.heatHot : t >= 0.5 ? COLORS.heatWarm : COLORS.heatCool;
  if (warn && Math.floor(time * 8) % 2) ctx.fillStyle = '#ffffff';
  ctx.fillRect(x + 1 + shake, by + 1, (bw - 2) * t, 10);
  ctx.fillStyle = COLORS.danger;
  ctx.fillRect(x + bw * (HEAT.WARN_AT / HEAT.MAX), by - 2, 2, 16);
  ctx.strokeStyle = COLORS.brass;
  ctx.strokeRect(x + shake, by, bw, 12);
  // Spare flasks (little bulbs)
  for (let i = 0; i < HEAT.SPARES; i++) {
    ctx.fillStyle = i < flask.spares ? COLORS.glassEdge : 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath(); ctx.arc(x + 8 + i * 16, by + 26, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(x + 6 + i * 16, by + 18, 4, 4);
  }
  // Vent valve: brass hand-wheel; glows when usable, cooldown ring otherwise
  const { x: vx, y: vy, r } = VENT_VALVE;
  const hover = mouse.overCircle(vx, vy, r);
  if (flask.canVent && (hover || warn)) {
    ctx.fillStyle = `rgba(255, 210, 110, ${hover ? 0.35 : 0.2 + Math.sin(time * 8) * 0.1})`;
    ctx.beginPath(); ctx.arc(vx, vy, r + 6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = flask.canVent ? COLORS.brassLight : COLORS.brassDark;
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(vx, vy, r - 4, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 3;
  for (let k = 0; k < 3; k++) {
    const a = k * (Math.PI / 3) + time * (hover ? 2 : 0);
    ctx.beginPath(); ctx.moveTo(vx - Math.cos(a) * (r - 4), vy - Math.sin(a) * (r - 4)); ctx.lineTo(vx + Math.cos(a) * (r - 4), vy + Math.sin(a) * (r - 4)); ctx.stroke();
  }
  ctx.fillStyle = COLORS.copper;
  ctx.beginPath(); ctx.arc(vx, vy, 5, 0, Math.PI * 2); ctx.fill();
  if (flask.ventCooldown > 0) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(vx, vy, r + 2, -Math.PI / 2, -Math.PI / 2 + (1 - flask.ventCooldown / HEAT.VENT_COOLDOWN) * Math.PI * 2); ctx.stroke();
  }
  ctx.font = font(10, 700);
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.inkDim;
  ctx.fillText('VENT', vx, vy + r + 9);
  ctx.restore();
}

const formatTime = (sec) => {
  const t = Math.max(0, Math.ceil(sec));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

function centerText(ctx, text, x, y, fontStr, color) {
  ctx.font = fontStr;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.shadow;
  ctx.fillText(text, x + 2, y + 2);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function dim(ctx, alpha, color = '#000000') {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.restore();
}

/** Brass-framed dark-wood panel with corner rivets. */
function drawPanel(ctx, x, y, w, h) {
  ctx.save();
  ctx.fillStyle = COLORS.shadow;
  ctx.fillRect(x + 6, y + 8, w, h);
  const wood = ctx.createLinearGradient(0, y, 0, y + h);
  wood.addColorStop(0, COLORS.woodMid);
  wood.addColorStop(1, COLORS.wood);
  ctx.fillStyle = wood;
  ctx.fillRect(x, y, w, h);
  ctx.lineWidth = 6;
  ctx.strokeStyle = COLORS.brass;
  ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = COLORS.brassLight;
  ctx.strokeRect(x + 9, y + 9, w - 18, h - 18);
  for (const [rx, ry] of [[x + 14, y + 14], [x + w - 14, y + 14], [x + 14, y + h - 14], [x + w - 14, y + h - 14]]) {
    ctx.fillStyle = COLORS.copper;
    ctx.beginPath(); ctx.arc(rx, ry, 4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawTitle(ctx, x, y) {
  ctx.save();
  ctx.font = font(72, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.copperDark;
  ctx.fillText('Cuckoo Alembic', x + 3, y + 4);
  const brass = ctx.createLinearGradient(0, y - 40, 0, y + 30);
  brass.addColorStop(0, COLORS.brassLight);
  brass.addColorStop(0.55, COLORS.brass);
  brass.addColorStop(1, COLORS.brassDark);
  ctx.fillStyle = brass;
  ctx.fillText('Cuckoo Alembic', x, y);
  ctx.restore();
}

/** Pre-rendered attic placeholder: wood floor boards, rafters, vignette. */
function buildBackdrop() {
  const c = document.createElement('canvas');
  c.width = CANVAS_W;
  c.height = CANVAS_H;
  const g = c.getContext('2d');
  // Floor boards
  for (let y = 0, i = 0; y < CANVAS_H; y += 40, i++) {
    g.fillStyle = i % 2 ? COLORS.wood : COLORS.woodMid;
    g.fillRect(0, y, CANVAS_W, 40);
    g.fillStyle = COLORS.woodGrain;
    g.fillRect(0, y + 38, CANVAS_W, 2);
    for (let x = (i * 137) % 260; x < CANVAS_W; x += 260) g.fillRect(x, y, 2, 40);   // board joints
  }
  // Rafter shadows
  g.fillStyle = 'rgba(0, 0, 0, 0.22)';
  for (let x = 120; x < CANVAS_W; x += 260) g.fillRect(x, 0, 34, CANVAS_H);
  // Vignette
  const v = g.createRadialGradient(CANVAS_W / 2, CANVAS_H / 2, CANVAS_H * 0.35, CANVAS_W / 2, CANVAS_H / 2, CANVAS_W * 0.7);
  v.addColorStop(0, 'rgba(0, 0, 0, 0)');
  v.addColorStop(1, 'rgba(0, 0, 0, 0.6)');
  g.fillStyle = v;
  g.fillRect(0, 0, CANVAS_W, CANVAS_H);
  return c;
}
