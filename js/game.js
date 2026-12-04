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

import { CANVAS_W, CANVAS_H, COLORS, MAX_DT, HEAT, BATTERY, ELIXIR, WEIGHTS, STALL_LOSE_TIME, SCORE, FX, font } from './config.js';
import { Input } from './input.js';
import { Arena } from './arena.js';
import { Rig } from './rig.js';
import { Effects, StateFade, drawHeatHaze } from './effects.js';
import { Flask } from './heat.js';
import { DualBattery } from './battery.js';
import { sfx, setMuted, isMuted } from './audio.js';
import { buildHudView, drawHud, VENT_VALVE } from './hud.js';
import { Tips, drawTipBanner } from './tips.js';
import { createWeights } from './weights.js';
import { ScoreManager, evaluateLevel, runStars } from './scoring.js';
import { loadBest, saveBest, loadMuted, saveMuted } from './storage.js';
import { TuningPanel } from './tuning.js';
import { circleCircleContact, applyContact } from './collision.js';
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
        if (g.input.wasPressed('confirm')) { g.newRun(); g.changeState(STATE.BRIEFING, { levelIndex: 0 }); }
      },
      render(ctx) {
        g.drawBackdrop(ctx);
        drawTitle(ctx, CANVAS_W / 2, 78);
        centerText(ctx, 'Brew pure elixirs in a clockwork attic before the cuckoo strikes', CANVAS_W / 2, 128, font(17), COLORS.ink);
        drawHowToPlay(ctx, 112, 152, 800, 330);
        if (Math.floor(g.clock * 1.6) % 2 === 0) {
          centerText(ctx, 'Press ENTER to start', CANVAS_W / 2, 516, font(26, 700), COLORS.brassLight);
        }
        // Best score per level (localStorage)
        const bests = LEVELS.map((L) => {
          const b = g.best[L.id];
          return b ? `Level ${L.id}: ${b.score} ${'★'.repeat(b.stars)}${'☆'.repeat(3 - b.stars)}` : `Level ${L.id}: —`;
        });
        centerText(ctx, `Best  ·  ${bests.join('   ·   ')}`, CANVAS_W / 2, 562, font(16), COLORS.brassLight);
        centerText(ctx, 'R: instant start  ·  P: pause  ·  M: mute  ·  F2: tuning  ·  F3: debug  ·  F4: hitboxes', CANVAS_W / 2, 600, font(14), COLORS.inkDim);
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
        centerText(ctx, `Time limit: ${L.timeLimit} s  ·  Flask spares: ${L.spares}`, CANVAS_W / 2, 345, font(20), COLORS.ink);
        if (L.tips) centerText(ctx, 'Tips will guide you step by step.', CANVAS_W / 2, 380, font(16), COLORS.inkDim);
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
          if (!condense.complete) g.emitNodeSteam(s.dockedNode, dt);
        }

        // Battery: Q swaps cells; driving / dashing drain the active cell;
        // a charging pad under the rig fills the inactive cell.
        if (I.wasPressed('swapCell') && s.battery.swap()) s.stats.swaps++;
        // A weight hit stuns the rig: no driving until it wears off.
        s.rig.stun = Math.max(0, s.rig.stun - dt);
        s.rig.invuln = Math.max(0, s.rig.invuln - dt);
        const canDrive = !docked && s.rig.stun <= 0;
        const throttle = canDrive && I.isDown('throttle'), brake = canDrive && I.isDown('brake');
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
          steer: canDrive ? (I.isDown('right') ? 1 : 0) - (I.isDown('left') ? 1 : 0) : 0,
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
        s.sparkCooldown = Math.max(0, s.sparkCooldown - dt);
        if (!hit && s.sparkCooldown <= 0) {           // medium knocks: a few sparks, no heat
          const knock = s.rig.lastHits.find((h) => h.impact >= FX.SCRAPE_SPARK_SPEED);
          if (knock) { s.effects.impactSparks(knock.x, knock.y, 5); s.sparkCooldown = FX.SCRAPE_SPARK_COOLDOWN; }
        }
        if (hit) {
          s.effects.impactSparks(hit.x, hit.y);
          if (carrying) {
            s.effects.floatText(s.rig.x, s.rig.y - 30, `+${HEAT.IMPACT_HEAT}° jostled`, COLORS.heatHot);
            cracked = s.flask.addHeat(HEAT.IMPACT_HEAT, g.clock) || cracked;
          }
        }
        if (cracked && g.crackFlask()) return;   // true = out of spares (game over)

        // Lose if both cells stay empty for STALL_LOSE_TIME continuous seconds.
        s.stallTime = s.battery.stalled ? s.stallTime + dt : 0;
        if (s.stallTime >= STALL_LOSE_TIME) { g.changeState(STATE.GAME_OVER, { reason: 'stall' }); return; }

        // Cuckoo weights (Level 2): unsynchronised drops and swings.
        if (g.updateWeights(dt)) return;          // true = a hit cracked the last flask
        g.unstickRig();                           // never left inside a solid (corners, dropped weights)

        // Counters the tips (and later the run log) read.
        if (dashing) s.stats.dashTime += dt;
        if (s.battery.charging) s.stats.chargeTime += dt;
        s.tips?.update(dt, s);

        // Warning zone: the rig's flask rattles (0..1) and hisses every so often.
        s.rig.flaskShake = carrying && s.flask.warning ? (s.flask.temp - HEAT.WARN_AT) / (HEAT.MAX - HEAT.WARN_AT) : 0;
        if (s.flask.warning && carrying) {
          s.hissTimer -= dt;
          if (s.hissTimer <= 0) { sfx.hiss(); s.hissTimer = HEAT.HISS_INTERVAL; }
        } else s.hissTimer = 0;

        s.rig.heat = carrying ? s.flask.temp / HEAT.MAX : 0;   // flask bubbles faster when hot

        // Ambient clock: tick-tock every second, twice as fast near the end.
        s.tickTimer -= dt;
        if (s.tickTimer <= 0) {
          sfx.tick(s.tickHigh = !s.tickHigh);
          s.tickTimer = s.timeLeft <= FX.TICK_FAST_BELOW ? FX.TICK_FAST : FX.TICK_INTERVAL;
        }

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
        centerText(ctx, 'P: resume  ·  R: restart  ·  M: mute  ·  Esc: menu', CANVAS_W / 2, 340, font(17), COLORS.ink);
      },
      exit() {},
    },

    // --------------------------------------------------- LEVEL_COMPLETE
    [STATE.LEVEL_COMPLETE]: {
      enter() {
        const s = g.session;
        const r = evaluateLevel(s);
        g.result = r;
        g.run.results[s.index] = r;
        g.newBest = saveBest(s.level.id, r);   // localStorage (try/catch inside)
        g.best = loadBest();
        sfx.levelComplete();
        g.logRunSummary('complete');
      },
      update() {
        const I = g.input;
        if (I.wasPressed('confirm')) g.nextLevel();
        else if (I.wasPressed('back')) g.changeState(STATE.MENU);
      },
      render(ctx) {
        g.renderPlaying(ctx);
        dim(ctx, 0.55);
        const r = g.result;
        const hasNext = g.session.index + 1 < LEVELS.length;
        drawPanel(ctx, 262, 84, 500, 520);
        centerText(ctx, `${g.session.level.name}: complete!`, CANVAS_W / 2, 122, font(30, 700), COLORS.brassLight);
        drawStars(ctx, CANVAS_W / 2, 166, r.stars, 20);
        const sign = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
        const b = r.breakdown;
        const rows = [
          ['Pure elixirs', `${r.elixirs} / ${r.required}  (${r.batches} batches, avg ${r.avgPurity}%)`],
          ['Chimes', `${sign(b.chimes)}  (best combo ${r.bestCombo})`],
          ['Elixirs', sign(b.elixirs)],
          ['Swift deliveries', sign(b.swift)],
          ['Penalties', b.penalties ? sign(b.penalties) : '0'],
          ['Time bonus', `${Math.floor(r.timeLeft)} s × ${SCORE.TIME_BONUS_PER_SEC} = +${r.timeBonus}`],
          ['No-crack bonus', r.noCrackBonus ? `+${r.noCrackBonus}` : `— (${r.cracks} cracked)`],
        ];
        rows.forEach(([k, v], i) => drawRow(ctx, k, v, 208 + i * 32));
        ctx.fillStyle = COLORS.brass;
        ctx.fillRect(312, 208 + rows.length * 32 - 14, 400, 2);
        drawRow(ctx, 'Level score', String(r.score), 208 + rows.length * 32 + 8, true);
        const best = g.best[g.session.level.id];
        centerText(ctx, g.newBest ? 'NEW BEST SCORE!' : `Best: ${best?.score ?? r.score}`, CANVAS_W / 2, 512, font(17, 700), g.newBest ? COLORS.elixirPure : COLORS.inkDim);
        centerText(ctx, hasNext ? `Press ENTER for Level ${g.session.level.id + 1}` : 'Press ENTER to finish',
          CANVAS_W / 2, 560, font(20, 700), COLORS.brassLight);
      },
      exit() {},
    },

    // -------------------------------------------------------- GAME_OVER
    [STATE.GAME_OVER]: {
      enter({ reason = 'time' } = {}) { g.gameOverReason = reason; sfx.gameOver(); g.logRunSummary(`lost: ${reason}`); },
      // Reasons: 'time' (clock hit 0), 'overheat' (every spare flask cracked),
      // 'stall' (both cells empty for STALL_LOSE_TIME seconds).
      update() {
        // R (global) restarts instantly; Enter or Esc goes to the menu.
        if (g.input.wasPressed('confirm', 'back')) g.changeState(STATE.MENU);
      },
      render(ctx) {
        g.renderPlaying(ctx);
        dim(ctx, 0.6, '#2a0a04');
        drawPanel(ctx, 287, 170, 450, 300);
        const [title, why] = {
          time: ['Out of time', 'The timer reached 0:00 before the quota was brewed.'],
          overheat: ['Every flask cracked', 'All your spare flasks cracked from the heat.'],
          stall: ['Stalled', `Both cells sat empty for ${STALL_LOSE_TIME} seconds.`],
        }[g.gameOverReason] ?? ['Game over', 'The brew is ruined.'];
        const s = g.session;
        centerText(ctx, title, CANVAS_W / 2, 230, font(40, 700), COLORS.danger);
        centerText(ctx, why, CANVAS_W / 2, 290, font(18), COLORS.ink);
        centerText(ctx, `Pure elixirs ${s.elixirs}/${s.level.elixirsRequired}  ·  score ${s.score}`, CANVAS_W / 2, 330, font(17), COLORS.inkDim);
        centerText(ctx, 'Press R to restart  ·  ENTER for the menu', CANVAS_W / 2, 400, font(20, 700), COLORS.brassLight);
      },
      exit() {},
    },

    // ---------------------------------------------------------- VICTORY
    [STATE.VICTORY]: {
      enter() {
        const results = LEVELS.map((_, i) => g.run.results[i] ?? null);
        g.victory = {
          results,
          stars: runStars(results),
          total: results.reduce((a, r) => a + (r?.score ?? 0), 0),
        };
        sfx.fanfare();
      },
      update() {
        if (g.input.wasPressed('confirm', 'back')) g.changeState(STATE.MENU);
      },
      render(ctx) {
        g.drawBackdrop(ctx);
        drawTitle(ctx, CANVAS_W / 2, 140);
        const v = g.victory;
        drawPanel(ctx, 262, 210, 500, 360);
        centerText(ctx, 'Every elixir brewed!', CANVAS_W / 2, 255, font(28, 700), COLORS.brassLight);
        drawStars(ctx, CANVAS_W / 2, 310, v.stars, 30);
        LEVELS.forEach((L, i) => {
          const r = v.results[i];
          drawRow(ctx, L.name, r ? `${r.score}  ${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)}` : '—', 370 + i * 34);
        });
        ctx.fillStyle = COLORS.brass;
        ctx.fillRect(312, 370 + LEVELS.length * 34 - 14, 400, 2);
        drawRow(ctx, 'Total score', String(v.total), 370 + LEVELS.length * 34 + 8, true);
        centerText(ctx, 'Press R to play again  ·  ENTER for the menu', CANVAS_W / 2, 535, font(17), COLORS.ink);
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
    this.run = { results: {} };  // level index -> evaluateLevel() result, this run
    this.best = loadBest();      // best score per level (localStorage)
    this.session = null;
    this.gameOverReason = null;
    this.fade = new StateFade();   // fades between states (survives restarts)
    this.tuning = new TuningPanel();   // F2 live-tuning sliders (DOM)
    setMuted(loadMuted());         // M: mute, remembered in localStorage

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
    // Fade in the new screen, except between PLAYING and PAUSED. The end
    // overlays fade from a lighter veil (the arena stays visible under them).
    const pauseSwap = [this.stateName, name].every((n) => n === STATE.PLAYING || n === STATE.PAUSED);
    if (this.stateName && !pauseSwap) {
      const overlay = name === STATE.LEVEL_COMPLETE || name === STATE.GAME_OVER;
      this.fade.start(FX.FADE_TIME, overlay ? { from: 0.7, color: name === STATE.GAME_OVER ? '#3a0a04' : '#fff3d0' } : {});
    }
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
    if (I.wasPressed('tuning')) this.tuning.toggle();
    if (I.wasPressed('mute')) { setMuted(!isMuted()); saveMuted(isMuted()); }
    this.fade.update(dt);
    if (I.wasPressed('restart')) this.restart();   // instant restart from any state
    else this.state.update(dt);
    I.endFrame();
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    this.state.render(ctx);
    this.fade.draw(ctx);
    if (isMuted()) drawMuteBadge(ctx);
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
      flask: new Flask({ spares: level.spares, scale: level.heatScale }),   // the flask carrying the batch
      tips: level.tips ? new Tips(level.tips) : null,   // Level 1 step-by-step banner
      stats: { chimes: 0, grades: { PERFECT: 0, GOOD: 0, MISS: 0 }, vents: 0, swaps: 0, autoSwitches: 0, dashTime: 0, chargeTime: 0, weightHits: 0 },   // for tips and the run log
      weights: createWeights(level),     // CuckooWeight hazards (none in Level 1)
      battery: new DualBattery(level.startCharge ? { cellA: level.startCharge[0], cellB: level.startCharge[1] } : {}),
      hissTimer: 0,
      sparkCooldown: 0,                  // medium-knock sparks
      tickTimer: 0, tickHigh: false,     // ambient tick-tock
      nodeSteamTimer: 0,                 // steam puffs from a condensing still
      stallTime: 0,                      // continuous seconds with both cells empty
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
      scoring: new ScoreManager(),       // every in-play point change (scoring.js)
      get score() { return this.scoring.total; },
      get timeLeft() { return Math.max(0, level.timeLimit - this.elapsed); },
    };
    this.bindBatteryEvents(session);
    return session;
  }

  /** Battery events become floating messages above the rig. */
  bindBatteryEvents(s) {
    const say = (text, color) => s.effects.floatText(s.rig.x, s.rig.y - 34, text, color);
    s.battery
      .on('low', (cell) => { say(`Cell ${cell} low!`, COLORS.batteryLow); sfx.lowBattery(); })
      .on('switch', (cell, reason) => {
        if (reason === 'auto') s.stats.autoSwitches++;
        say(reason === 'auto' ? `Cell empty: switched to ${cell}` : `Cell ${cell}`, COLORS.brassLight);
        s.effects.popup('BATTERY SWAP', COLORS.batteryFull, { size: 28, life: 1.1 });
      })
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
    // A weight warning, falling or lying on this dock: docking now would be
    // undone at once (or crush the rig), so refuse with a hint.
    if (node && s.weights.some((w) => w.coversDock(node) && (w.warning || w.damaging || w.solid))) {
      s.effects.floatText(s.rig.x, s.rig.y - 34, 'A weight is dropping on the dock!', COLORS.danger);
      return;
    }
    if (!node) {
      const near = s.nodes.find((n) => n.inDockZone(s.rig.x, s.rig.y));
      if (near) s.effects.floatText(s.rig.x, s.rig.y - 34, 'Too fast to dock', COLORS.batteryLow);
      return;
    }
    node.docked = true;
    node.canDock = false;
    s.dockedNode = node;
    s.rig.dockTo(node.dock, node.dockHeading);
    // Delivered the batch to its next still: swift legs score (streak up to x3).
    const leg = s.scoring.dockedAt(node, s.elapsed);
    if (leg?.swift) {
      s.effects.popup(`SWIFT DELIVERY +${leg.points}${leg.streak > 1 ? `  (streak x${leg.streak})` : ''}`, COLORS.batteryFull, { size: 28, life: 1.4 });
    } else if (leg) {
      s.effects.floatText(node.dock.x, node.dock.y - 40, `Delivered in ${leg.time.toFixed(1)} s (swift: ${leg.target.toFixed(1)} s)`, COLORS.inkDim);
    }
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
    const pts = s.scoring.chime(res.grade);
    sfx.chime(res.grade, pts.combo);               // pitch rises with the PERFECT combo
    s.effects.floatText(node.x, node.y - node.radius - 26,
      `${res.grade} ${pts.points >= 0 ? '+' : ''}${pts.points}${pts.multiplier > 1 ? ` x${pts.multiplier}` : ''} · ${sign}${res.purityDelta}%`, color);
    if (res.grade === GRADE.PERFECT) s.effects.popup('PERFECT CHIME', '#ffe27a');
    s.stats.grades[res.grade]++;
    if (res.grade !== GRADE.MISS) s.stats.chimes++;
    if (res.grade === GRADE.MISS) {
      s.effects.floatText(s.rig.x, s.rig.y - 34, `+${res.heat}° impurity`, COLORS.heatHot);
      if (s.flask.addHeat(res.heat, this.clock)) return this.crackFlask();
    }
    if (res.complete) {
      const done = s.batch.completeStage(condense.purity);
      if (!done) s.scoring.startLeg(node, s.batch.nextNode, s.elapsed);   // the swift-delivery clock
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
    const points = s.scoring.elixir(result, purity);
    if (result.counts) s.elixirs++;
    s.elixirLog.push({ grade: result.grade, purity: Math.round(purity) });
    const color = { [ELIXIR_GRADE.PURE]: COLORS.elixirPure, [ELIXIR_GRADE.CLOUDY]: COLORS.batteryLow, [ELIXIR_GRADE.RUINED]: COLORS.danger }[result.grade];
    s.effects.floatText(node.x, node.y - node.radius - 52, `${result.label}! ${Math.round(purity)}%${points ? ` +${points}` : ''}`, color);
    if (result.counts) s.effects.popup(`+PURE ELIXIR  +${points}`, COLORS.elixirPure, { size: 40, life: 1.8 });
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
    s.stats.vents++;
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
    s.scoring.crack();
    s.effects.floatText(s.rig.x, s.rig.y - 60, `${SCORE.CRACK}`, COLORS.danger);
    s.effects.impactSparks(s.rig.x, s.rig.y, 24);
    s.effects.shake(FX.SHAKE_CRACK, 0.5);
    s.effects.popup('FLASK CRACKED', COLORS.danger, { size: 38, life: 1.8 });
    s.effects.floatText(s.rig.x, s.rig.y - 40, last ? 'The last flask cracked!' : `Flask cracked! Batch lost · ${s.flask.spares} spare${s.flask.spares === 1 ? '' : 's'} left`, COLORS.danger);
    if (last) { this.changeState(STATE.GAME_OVER, { reason: 'overheat' }); return true; }
    return false;
  }

  /**
   * Cuckoo weights: advance their own clocks, call on the warning, force an
   * undock when one lands on the docked node's dock, block the rig while
   * dropped, and hit it while falling / swinging.
   * Returns true if a hit cracked the last flask (game over).
   */
  updateWeights(dt) {
    const s = this.session, rig = s.rig;
    for (const w of s.weights) {
      w.update(dt);
      if (w.events.warned) sfx.cuckoo();
      if (w.events.landed) {                       // thud + a shake that fades with distance
        sfx.thud();
        const d = Math.hypot(rig.x - w.x, rig.y - w.y);
        s.effects.shake(FX.SHAKE_LAND * Math.max(0.2, 1 - d / FX.SHAKE_LAND_RANGE), 0.3);
      }
      if (w.events.landed && s.dockedNode && w.coversDock(s.dockedNode)) {
        this.forceUndock('A weight dropped on the dock: forced to undock!');
      }
      // Dropped weights are solid obstacles.
      if (w.solid && !rig.docked) {
        const c = circleCircleContact(rig.x, rig.y, rig.radius, w.x, w.y, w.radius);
        if (c) applyContact(rig, c, 0.3);
      }
      // Falling / swinging weights hurt.
      if (w.damaging && rig.invuln <= 0 && Math.hypot(rig.x - w.x, rig.y - w.y) < rig.radius + w.radius) {
        if (this.hitByWeight(w)) return true;
      }
    }
    return false;
  }

  /** Knocked back, stunned 1 s, +20 heat (with a batch aboard). True = game over. */
  hitByWeight(w) {
    const s = this.session, rig = s.rig;
    if (rig.docked) this.forceUndock();
    // Shove away from the weight; dead centre: straight back from the rig's facing.
    let dx = rig.x - w.x, dy = rig.y - w.y, len = Math.hypot(dx, dy);
    if (len < 1) { dx = -Math.cos(rig.heading); dy = -Math.sin(rig.heading); len = 1; }
    rig.vx = (dx / len) * WEIGHTS.KNOCKBACK_SPEED;
    rig.vy = (dy / len) * WEIGHTS.KNOCKBACK_SPEED;
    rig.stun = WEIGHTS.STUN_TIME;
    rig.invuln = WEIGHTS.HIT_INVULN;
    s.stats.weightHits++;
    s.scoring.weightHit();
    sfx.clang();
    s.effects.impactSparks(rig.x, rig.y, 18);
    s.effects.shake(FX.SHAKE_HIT, 0.4);
    s.effects.popup('STRUCK BY A WEIGHT', COLORS.copperLight, { size: 28, life: 1.2 });
    if (s.batch) {
      s.effects.floatText(rig.x, rig.y - 34, `+${WEIGHTS.HIT_HEAT}° · stunned`, COLORS.heatHot);
      if (s.flask.addHeat(WEIGHTS.HIT_HEAT, this.clock)) return this.crackFlask();
    } else {
      s.effects.floatText(rig.x, rig.y - 34, 'Stunned!', COLORS.copperLight);
    }
    return false;
  }

  /** Steam puffs rising from a still's head (and coil) while it condenses. */
  emitNodeSteam(node, dt) {
    const s = this.session;
    if ((s.nodeSteamTimer -= dt) > 0) return;
    s.nodeSteamTimer = FX.NODE_STEAM_INTERVAL;
    s.effects.steam(node.x + (Math.random() - 0.5) * 8, node.y - node.radius * 0.3,
      (Math.random() - 0.5) * 24, -30 - Math.random() * 30, { life: 1.0, size: 4, grow: 14 });
    if (Math.random() < 0.4) {
      s.effects.steam(node.x + node.radius * 1.05, node.y - node.radius * 0.55,
        (Math.random() - 0.5) * 16, -20 - Math.random() * 20, { life: 0.7, size: 3, grow: 8 });
    }
  }

  /**
   * Safety net after all collisions: if the rig still overlaps a solid
   * (wedged between a dropped weight and a wall, or landed on by a weight),
   * move it to the nearest free spot (rings of 6 px, up to 240 px away).
   */
  unstickRig() {
    const s = this.session, rig = s.rig;
    if (rig.docked) return;
    const r = rig.radius;
    const blocked = (x, y, slack) => {
      const a = s.arena, b = a.bounds;
      if (x - r < b.x - slack || x + r > b.x + b.w + slack || y - r < b.y - slack || y + r > b.y + b.h + slack) return true;
      for (const o of a.obstacles) {
        const cx = Math.max(o.x, Math.min(x, o.x + o.w)), cy = Math.max(o.y, Math.min(y, o.y + o.h));
        if (Math.hypot(x - cx, y - cy) < r - slack) return true;
      }
      for (const n of a.nodes) if (Math.hypot(x - n.x, y - n.y) < r + n.radius - slack) return true;
      for (const w of s.weights) if (w.solid && Math.hypot(x - w.x, y - w.y) < r + w.radius - slack) return true;
      return false;
    };
    if (!blocked(rig.x, rig.y, 2)) return;      // touching is fine; only real overlaps
    for (let d = 6; d <= 240; d += 6) {
      const steps = Math.ceil((2 * Math.PI * d) / 6);
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const x = rig.x + Math.cos(a) * d, y = rig.y + Math.sin(a) * d;
        if (!blocked(x, y, -1)) { rig.x = x; rig.y = y; rig.vx = 0; rig.vy = 0; return; }
      }
    }
  }

  /** Undock without the player pressing E (a weight landed on the dock). */
  forceUndock(message = null) {
    const s = this.session, node = s.dockedNode;
    if (!node) return;
    if (node.condense?.complete) node.condense = null;
    node.docked = false;
    s.dockedNode = null;
    s.rig.undock();
    if (message) s.effects.floatText(s.rig.x, s.rig.y - 50, message, COLORS.danger);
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
  /**
   * INSTANT RESTART (R / Restart button): straight back into PLAYING with a
   * brand-new session, so the rig, batteries, flask heat and spares, nodes and
   * their stages, weights (back to their starting phases), timers, tips and
   * particles are all rebuilt. Held keys and the cursor are cleared too.
   * From the menu or after victory it starts a new run at Level 1; otherwise
   * it replays the current level (dropping its earlier result from the run).
   */
  restart() {
    const fromStart = !this.session || this.is(STATE.MENU) || this.is(STATE.VICTORY);
    if (fromStart) this.newRun();
    const index = fromStart ? 0 : this.session.index;
    delete this.run.results[index];
    this.input.clear();
    this.input.mouse.setCursor('default');
    this.result = null;
    this.session = this.createSession(index);
    this.changeState(STATE.PLAYING);
    this.fade.start(0.3, { from: 0.8 });   // a quick blink so the reset reads as one
  }

  /**
   * Level end (complete or lost): one summary block in the browser console,
   * for balancing: time left, chimes per grade, cracks, swaps, weight hits.
   */
  logRunSummary(outcome) {
    const s = this.session;
    if (!s) return;
    const st = s.stats, gr = st.grades;
    const strikes = gr.PERFECT + gr.GOOD + gr.MISS;
    const pct = (n) => (strikes ? Math.round((n / strikes) * 100) : 0);
    const purities = s.elixirLog.map((e) => `${e.purity}%`).join(' ') || '—';
    console.log([
      `[Cuckoo Alembic] Level ${s.level.id} "${s.level.name}": ${outcome}`,
      `  time left     ${s.timeLeft.toFixed(1)} s of ${s.level.timeLimit} s (played ${s.elapsed.toFixed(1)} s)`,
      `  elixirs       ${s.elixirs}/${s.level.elixirsRequired} pure · batches ${purities}`,
      `  chimes        PERFECT ${gr.PERFECT} (${pct(gr.PERFECT)}%) · GOOD ${gr.GOOD} (${pct(gr.GOOD)}%) · MISS ${gr.MISS} (${pct(gr.MISS)}%)`,
      `  cracks        ${s.flask.cracks} (spares left ${s.flask.spares})`,
      `  battery swaps ${st.swaps} (Q) + ${st.autoSwitches} auto · charging ${st.chargeTime.toFixed(1)} s · dashing ${st.dashTime.toFixed(1)} s`,
      `  vents         ${st.vents}`,
      `  weight hits   ${st.weightHits}`,
      `  score         ${s.score}`,
    ].join('\n'));
  }

  /** Forget the current run's level results (a new attempt from Level 1). */
  newRun() { this.run = { results: {} }; }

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
    ctx.fillStyle = '#0b0705';                     // behind the world while it shakes
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.save();
    s.effects.applyShake(ctx);                     // weights shake the world, not the HUD
    s.arena.render(ctx, this.clock);
    for (const n of s.nodes) n.draw(ctx, this.clock);   // stills, stage badges, dock glow
    s.effects.drawBelow(ctx);       // steam trail on the floor behind the rig
    s.rig.draw(ctx, this.clock, s.batch ? s.batch.color : null);
    for (const w of s.weights) w.draw(ctx, this.clock);   // hanging / falling / swinging weights
    if (s.dockedNode?.condense) drawPendulumPanel(ctx, s.dockedNode.condense, s.dockedNode, this.clock);
    s.effects.drawAbove(ctx);       // impact sparks, floating texts
    if (this.showHitboxes) this.renderHitboxes(ctx);
    ctx.restore();
    // Heat haze: shimmer over the rig from FX.HAZE_FROM°, red screen edges in the warning zone.
    if (s.batch) {
      const haze = Math.min(1, (s.flask.temp - FX.HAZE_FROM) / (HEAT.WARN_AT - FX.HAZE_FROM));
      drawHeatHaze(ctx, s.rig, haze, s.flask.warning, this.clock);
    }
    // HUD (reads state only) and the big popups on top.
    drawHud(ctx, buildHudView(s, this.clock, this.input.mouse), this.clock);
    if (s.tips) drawTipBanner(ctx, s.tips.view());
    s.effects.drawPopups(ctx);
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
    for (const l of a.weightLanes) {
      ctx.beginPath(); ctx.moveTo(l.x, l.y1); ctx.lineTo(l.x, l.y2); ctx.stroke();
      if (l.swing) { ctx.beginPath(); ctx.moveTo(l.swing.x1, l.swing.y); ctx.lineTo(l.swing.x2, l.swing.y); ctx.stroke(); }
    }
    ctx.setLineDash([]);
    for (const w of s.weights) {           // weights: red = damaging, orange = solid, grey = harmless
      ctx.strokeStyle = w.damaging ? '#ff2a2a' : w.solid ? '#ffa04a' : 'rgba(200, 200, 200, 0.5)';
      ctx.beginPath(); ctx.arc(w.x, w.y, w.radius, 0, Math.PI * 2); ctx.stroke();
    }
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
      if (p) lines.push(`pendulum ${(p.angle * 180 / Math.PI).toFixed(1)}° zone ${(p.chimeAngle * 180 / Math.PI).toFixed(0)}±${(p.halfWidth * 180 / Math.PI).toFixed(1)}° period ${p.period.toFixed(2)}s  chimes ${p.chimes.join(',') || '—'}  purity ${p.purity.toFixed(0)}  misses ${p.misses}`);
      const bt = s.batch;
      lines.push(`batch ${bt ? `stage ${bt.stage}/${bt.totalStages} purity ${bt.purity.toFixed(0)}% next ${bt.nextNode?.id ?? '—'}` : '—'}   elixirs ${s.elixirLog.map((e) => `${e.grade}:${e.purity}`).join(' ') || '—'}`);
      if (s.weights.length) lines.push(`weights ${s.weights.map((w) => (w.type === 'swing' ? 'swing' : w.state)).join(' ')}   rig stun ${r.stun.toFixed(2)} invuln ${r.invuln.toFixed(2)}`);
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

/** Three brass stars, `filled` of them lit. */
function drawStars(ctx, cx, cy, filled, size) {
  for (let i = 0; i < 3; i++) {
    const x = cx + (i - 1) * size * 2.4;
    const on = i < filled;
    ctx.save();
    ctx.translate(x, cy);
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const r = k % 2 === 0 ? size : size * 0.45;
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = on ? COLORS.brassLight : 'rgba(0, 0, 0, 0.45)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = on ? COLORS.copperDark : 'rgba(236, 208, 138, 0.35)';
    ctx.stroke();
    ctx.restore();
  }
}

/** "Label ............ value" row inside a panel. */
function drawRow(ctx, label, value, y, strong = false) {
  ctx.save();
  ctx.font = font(strong ? 20 : 17, strong ? 700 : 400);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = strong ? COLORS.brassLight : COLORS.inkDim;
  ctx.fillText(label, 312, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = strong ? COLORS.brassLight : COLORS.ink;
  ctx.fillText(value, 712, y);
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

/** Title-screen "How to Play": the goal in four lines, then the controls. */
function drawHowToPlay(ctx, x, y, w, h) {
  drawPanel(ctx, x, y, w, h);
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const pad = 30;
  ctx.font = font(18, 700); ctx.fillStyle = COLORS.brassLight;
  ctx.fillText('HOW TO PLAY', x + pad, y + 32);
  const goal = [
    'Drive the alembic rig to each still in order (I → II …) and press E to dock.',
    'Press SPACE as the pendulum bob crosses the gold zone: 3 chimes condense a stage.',
    'Finish every stage to brew an elixir. 80% purity or more is PURE; brew the quota in time.',
    'Vent the flask before it cracks, keep both battery cells charged, dodge the cuckoo weights.',
  ];
  ctx.font = font(15); ctx.fillStyle = COLORS.ink;
  goal.forEach((t, i) => {
    ctx.fillStyle = COLORS.copperLight; ctx.fillText('◆', x + pad, y + 64 + i * 26);
    ctx.fillStyle = COLORS.ink; ctx.fillText(t, x + pad + 20, y + 64 + i * 26);
  });
  ctx.fillStyle = COLORS.brass; ctx.fillRect(x + pad, y + 172, w - pad * 2, 2);
  ctx.font = font(18, 700); ctx.fillStyle = COLORS.brassLight;
  ctx.fillText('CONTROLS', x + pad, y + 196);
  const keys = [
    ['W / S  ↑ / ↓', 'throttle · brake'], ['E', 'dock · undock'],
    ['A / D  ← / →', 'steer'], ['SPACE', 'strike the chime'],
    ['SHIFT', 'dash (drains, heats)'], ['Q', 'swap battery cell'],
    ['Click VENT', 'cool the flask (−purity)'], ['P · R · M', 'pause · restart · mute'],
  ];
  keys.forEach(([k, what], i) => {
    const cx = x + pad + (i % 2) * 380, cy = y + 226 + Math.floor(i / 2) * 26;
    ctx.font = font(15, 700); ctx.fillStyle = COLORS.brassLight; ctx.fillText(k, cx, cy);
    ctx.font = font(15); ctx.fillStyle = COLORS.ink; ctx.fillText(what, cx + 140, cy);
  });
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

/** Small "muted" badge in the bottom wall strip (every state). */
function drawMuteBadge(ctx) {
  ctx.save();
  ctx.font = font(12, 700);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(11, 7, 5, 0.75)';
  ctx.fillRect(CANVAS_W / 2 - 58, CANVAS_H - 15, 116, 14);
  ctx.fillStyle = COLORS.inkDim;
  ctx.fillText('🔇 MUTED · M', CANVAS_W / 2, CANVAS_H - 8);
  ctx.restore();
}
