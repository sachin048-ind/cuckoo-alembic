# Cuckoo Alembic (G0768)

A single-screen steampunk driving game. You pilot a brass **alembic rig** around a clockwork attic, dock at copper stills and condense fractions by striking a swinging **pendulum chime** at the right moment. Carry each batch from still to still until it becomes an elixir. Along the way you manage the flask's heat, juggle a two-cell battery and dodge falling **cuckoo weights**.

Built with **HTML5 Canvas and vanilla JavaScript (ES modules)**. No frameworks, no game engine, no image or sound files: everything is drawn with canvas shapes and every sound is synthesised with the Web Audio API.

## How to run

ES modules don't load from `file://`, so serve the folder with any static server:

```bash
cd cuckoo-alembic
npx serve .          # then open the URL it prints (usually http://localhost:3000)
# or
python -m http.server 8000   # then open http://localhost:8000
```

Sound starts after your first key press or click (browsers block audio until then).

## Goal

Brew the level's quota of **pure elixirs** (80% purity or more) before the clock runs out.

| Level | Name | Quota | Time | Notes |
|---|---|---|---|---|
| 1 | The Quiet Attic | 3 pure | 105 s | Guided tutorial: 2 stills, tips walk you through every control, no weights |
| 2 | Cuckoo Hour (hard) | 5 pure | 240 s | 4 stills in a chain across a beam wall, 5 drop weights over the gates and 1 swinging weight. Cells start part-drained and the stills run hotter |

## Controls

| Key | Action |
|---|---|
| W / ↑ | Throttle |
| S / ↓ | Brake, then reverse |
| A / D, ← / → | Steer |
| Shift | Dash: faster, but drains the battery and heats a carried flask |
| E | Dock at a still (slowly, inside the glowing ring) / undock |
| Space | Strike the pendulum chime while docked |
| Q | Swap the active battery cell |
| Mouse click on **VENT** | Vent the flask (cools it, costs a little purity) |
| P / Esc | Pause (Esc on other screens: back to the menu) |
| R | Instant restart (also the ⟲ Restart button) |
| M | Mute / unmute (remembered) |
| Enter | Confirm on menus |
| F2 | Live-tuning panel (sliders, balancing aid) |
| F3 / F4 | Debug overlay / hitboxes (F6 / F7 win or lose while F3 is open) |

## Rules

- **Batches and stills.** Dock at the stage I still to start a batch. Each still condenses one stage, and the batch must visit the stills in order (I → II → III → IV). A glowing arrow marks the next one. When the last stage finishes, the batch becomes an elixir.
- **Condensing.** While docked, a pendulum swings across a gold chime zone. Press Space:
  - in the inner band: **PERFECT**, +34 purity;
  - anywhere else in the zone: **GOOD**, +20 purity;
  - outside the zone: **MISS**, −15 purity and +10 heat.

  Three PERFECT or GOOD chimes complete the stage. Later stills swing faster.
- **Purity.** An elixir's purity is the average of its stages, minus a small cost for each vent:
  - 80% or more is **PURE** and counts toward the quota;
  - 50–79% is Cloudy;
  - below 50% is Ruined.
- **Heat.** A carried flask heats up while condensing, dashing, missing a chime, crashing hard or being hit by a weight. It cools slowly on its own. At 85° it shakes and hisses, and at 100° it **cracks**: you lose the batch and one spare flask. Losing the last spare ends the level. Venting removes 30° and has a 3 s cooldown.
- **Battery.** The rig runs on two cells, A and B. Driving, dashing and condensing drain the active cell, and you can swap cells with Q. A charging pad refills the *idle* cell while you park on it. With both cells empty the rig crawls; staying empty for 10 s loses the level.
- **Cuckoo weights (Level 2).** A weight's chain rattles, its shadow grows and a cuckoo calls, then it drops:
  - a falling weight stuns you, knocks you back and heats the flask;
  - a dropped weight blocks its gate for a few seconds;
  - a weight landing on your dock forces you to undock, and you can't dock while one is about to drop.

  The swinging weight sweeps the bottom half all the time.
- **Losing.** The clock reaches 0, every flask cracks, or you stall for 10 s.

## Scoring

| Event | Points |
|---|---|
| PERFECT / GOOD / MISS chime | +50 / +20 / −10, PERFECT combo multiplies chime points ×2, ×3 (max) |
| Pure elixir | +500 + purity × 3 |
| Cloudy elixir | +100 |
| Swift delivery (next still reached within the target time) | +100 × streak (up to ×3) |
| Flask cracked | −300 |
| Hit by a weight | −50 |
| Level end | +5 per second left, +300 if no flask cracked |

**Stars:** you get 1 star for finishing, +1 for average purity of 90% or more, and +1 for no cracks with at least 25% of the time left. The best score and stars for each level are saved in `localStorage`.

At every level end, won or lost, the browser console prints a **run summary**: time left, chimes per grade, cracks, battery swaps, vents and weight hits.

## Tuning

Every gameplay number lives in `js/config.js`, including each level's pendulum timings, weight timings, time limit, starting charge and heat scale (`LEVEL_TUNING`). Press **F2** in game for live sliders: pendulum period, chime zone width, heat rates, battery drain and weight periods. **Log values** prints the current numbers so you can copy them back into the config.

## File structure

```
cuckoo-alembic/
├── index.html          canvas + Restart button
├── css/style.css       page frame, buttons, F2 panel
└── js/
    ├── main.js         boot: audio unlock, new Game().start()
    ├── game.js         loop, state machine (menu, briefing, playing, paused,
    │                   level complete, game over, victory), sessions, rules wiring
    ├── config.js       every tuning constant and colour
    ├── input.js        keyboard actions + mouse in canvas coordinates
    ├── arena.js        attic floor, obstacles, pipes, pads (pre-rendered)
    ├── collision.js    circle vs rect / circle contacts and push-out
    ├── rig.js          the alembic rig: driving, docking, drawing, flask bubbles
    ├── node.js         copper stills: dock zones, coils, stage badges
    ├── pendulum.js     the chime mechanic and its overlay panel
    ├── elixir.js       batches, stage chain, purity grading, liquid colour
    ├── heat.js         flask heat, venting, cracking, spares
    ├── battery.js      dual cell battery, swaps, pads, stalling
    ├── weights.js      cuckoo weights (drop + swing)
    ├── scoring.js      ScoreManager, level results, stars
    ├── hud.js          HUD view model + drawing (read-only)
    ├── tips.js         Level 1 tutorial tips
    ├── effects.js      steam, sparks, popups, screen shake, heat haze, fades
    ├── audio.js        synthesised sound effects, mute
    ├── storage.js      best scores + mute in localStorage (try/catch)
    ├── tuning.js       F2 live-tuning panel
    └── levels/
        ├── level1.js   layout of "The Quiet Attic"
        ├── level2.js   layout of "Cuckoo Hour"
        └── timing.js   joins layouts with their LEVEL_TUNING timings
```
