// config.js — every constant and tuning number for Cuckoo Alembic.
// Groups are plain objects so later phases can tune them live; change values
// here rather than in game code.

// ------------------------------------------------------------------ canvas
export const CANVAS_W = 1024;
export const CANVAS_H = 640;
export const MAX_DT = 0.05;              // clamp frame delta (tab switches, hitches)

// ------------------------------------------------------------------ palette
// Brass, copper and dark wood; glass and vapour colours for the alembics.
export const COLORS = {
  // wood
  woodDark: '#1c120c',
  wood: '#2e1d12',
  woodMid: '#4a2f1c',
  woodLight: '#6b4527',
  woodGrain: 'rgba(0, 0, 0, 0.18)',
  // metals
  brass: '#c9a24a',
  brassLight: '#ecd08a',
  brassDark: '#7a5a1e',
  copper: '#b8693a',
  copperLight: '#e0955f',
  copperDark: '#6e3a1c',
  iron: '#3a3a40',
  steel: '#8a8f98',
  // glass, vapour, elixir
  glass: 'rgba(200, 235, 255, 0.25)',
  glassEdge: 'rgba(230, 248, 255, 0.7)',
  vapour: 'rgba(235, 240, 255, 0.55)',
  elixirPure: '#6fe3c4',
  elixirImpure: '#9a7a4a',
  // heat and power
  heatCool: '#4aa8d8',
  heatWarm: '#f0b030',
  heatHot: '#e8401c',
  batteryFull: '#7cd36a',
  batteryLow: '#e8a33a',
  batteryEmpty: '#d23a2a',
  // text and UI
  ink: '#f3e6c8',
  inkDim: '#d4c4a0',          // secondary text: solid, readable on dark wood
  shadow: 'rgba(0, 0, 0, 0.45)',
  danger: '#ff5a3c',
};

export const FONT_FAMILY = 'Georgia, "Palatino Linotype", "Book Antiqua", serif';
/** Canvas font string, e.g. font(24, 700). */
export const font = (size, weight = 400) => `${weight} ${size}px ${FONT_FAMILY}`;

// -------------------------------------------------------------------- arena
// The attic fills the canvas: a sloped roof band along the top, thin wall
// trims on the other sides; everything inside is the drivable floor.
export const ARENA = {
  ROOF_H: 72,                // px: slanted roof beams band (solid)
  WALL: 16,                  // px: left / right / bottom wall trim (solid)
  BOARD_H: 32,               // px: floorboard width
  NODE_RADIUS: 30,           // px: alembic apparatus (solid circle)
  DOCK_OFFSET: 64,           // px: default distance from a node to its docking pad
  DOCK_RADIUS: 26,           // px: docking pad ring
  PAD_RADIUS: 30,            // px: charging pad
  PIPE_WIDTH: 9,             // px: copper pipe on the floor (decorative, drivable)
};

// --------------------------------------------------------------- rig physics
// Units: pixels and seconds; angles in radians.
export const RIG = {
  RADIUS: 18,                // circular hitbox
  ACCEL: 420,                // px/s² with throttle
  BRAKE: 700,                // px/s² braking while still rolling forward
  REVERSE_ACCEL: 260,        // px/s² once stopped and still braking
  MAX_SPEED: 240,            // px/s forward
  MAX_REVERSE: 110,          // px/s backward (reverse is slower)
  FRICTION: 1.6,             // /s exponential slow-down when coasting (no throttle or brake)
  ROLL_DRAG: 0.35,           // /s light drag always applied
  GRIP: 10,                  // /s how fast sideways sliding dies out (lower = more drift)
  TURN_RATE: 3.0,            // rad/s at or above TURN_FULL_SPEED
  TURN_FULL_SPEED: 140,      // px/s: below this, steering scales down with speed
  STEER_VISUAL: 0.45,        // rad: front-wheel angle drawn at full steer
  WALL_BOUNCE: 0.3,          // fraction of the into-wall speed bounced back
  WALL_SCRAPE: 0.15,         // fraction of the along-wall speed lost on contact
  OVERSPEED_DECEL: 320,      // px/s² back down to top speed after a dash ends
  STEAM_SPEED: 0.6,          // fraction of MAX_SPEED above which the chimney trails steam
  STEAM_INTERVAL: 0.045,     // s between steam puffs at full speed
};


// -------------------------------------------------------------------- nodes
export const NODE = {
  DOCK_ZONE_RADIUS: 34,      // px: E docks when the rig's centre is this close to the dock point
  DOCK_MAX_SPEED: 40,        // px/s: and it is moving slower than this
  SNAP_TIME: 0.15,           // s: the rig glides onto the dock point
};

// ------------------------------------------------------------------ battery
// Two cells: dashes drain the active cell; the idle cell slowly recharges.
export const BATTERY = {
  CAPACITY: 100,             // charge per cell (cells A and B)
  DRIVE_DRAIN: 0.5,          // /s from the active cell while throttle or brake is held
  DASH_DRAIN: 25,            // /s extra while dashing (Shift + throttle)
  CONDENSE_DRAIN: 2,         // /s while condensing at a node
  DASH_MULTIPLIER: 1.8,      // top speed and acceleration while dashing
  STALL_FACTOR: 0.2,         // both cells empty: crawl at 20% speed, no dash
  SWAP_COOLDOWN: 0.5,        // s between manual swaps (Q)
  PAD_RECHARGE: 15,          // /s into the INACTIVE cell while on a charging pad
  LOW_THRESHOLD: 20,         // "low battery" warning below this
};


// --------------------------------------------------------------------- heat
// Each flask has a temperature 0–100; at MAX it overheats (bursts).
export const HEAT = {
  MAX: 100,                  // the flask CRACKS here
  START: 20,                 // room temperature (a fresh flask)
  CONDENSE_RATE: 6,          // /s while docked and condensing
  DASH_RATE: 4,              // /s while dashing with a batch aboard
  COOLING: 3,                // /s whenever nothing is heating the flask
  IMPACT_HEAT: 8,            // jostling: a hard impact with a batch aboard
  IMPACT_SPEED: 140,         // px/s into a wall/obstacle that counts as a hard impact
  IMPACT_COOLDOWN: 0.25,     // s: one crash counts once (corners touch two surfaces)
  VENT_AMOUNT: 30,           // heat removed by venting (left-click the valve)
  VENT_PURITY_COST: 4,       // purity points the batch loses per vent
  VENT_COOLDOWN: 3,          // s between vents
  WARN_AT: 85,               // red warning: the flask shakes and hisses
  HISS_INTERVAL: 0.7,        // s between hisses while in the warning zone
  SPARES: 3,                 // spare flasks; a crack uses one, 0 left = game over
};


// ---------------------------------------------------------------- pendulum
// The chime swings; pressing condense near the bottom of the swing is best.
export const PENDULUM = {
  PERIOD: 1.6,               // s per full swing (left -> right -> left); nodes may override
  AMPLITUDE: 0.85,           // rad either side of straight down
  CHIME_ANGLE: 0.3,          // rad: default centre of the chime zone on the arc
  CHIME_WIDTH: 0.24,         // rad: default zone width (narrow = hard); nodes may override
  PERFECT_SHARE: 0.35,       // inner share of the zone that grades PERFECT
  CHIMES_PER_FRACTION: 3,    // PERFECT/GOOD chimes needed to condense one fraction
  PERFECT_PURITY: 34,        // purity added by a PERFECT chime
  GOOD_PURITY: 20,           // purity added by a GOOD chime
  MISS_PURITY: -15,          // impurity from a MISS (outside the zone)
  MISS_HEAT: 10,             // heat a MISS adds to the carried flask
  PRESS_LOCKOUT: 0.15,       // s after a press before SPACE counts again (no mashing)
};


// ------------------------------------------------------------ cuckoo weights
export const WEIGHTS = {
  RADIUS: 20,                // px: weight hitbox (circle)
  WARN_TIME: 0.8,            // s: chain rattles, shadow grows, cuckoo pops out
  FALL_TIME: 0.12,           // s: the drop itself (damages whatever is under it)
  RAISE_TIME: 0.5,           // s: winched back up (harmless)
  HIT_HEAT: 20,              // heat added to the flask (with a batch aboard)
  STUN_TIME: 1.0,            // s the rig cannot drive after a hit
  HIT_INVULN: 1.4,           // s of grace after a hit (no double hits from one swing)
  KNOCKBACK_SPEED: 280,      // px/s shove away from the weight
};


// ------------------------------------------------------------------ elixirs
export const ELIXIR = {
  PURE_THRESHOLD: 80,        // final purity >= this: PURE ELIXIR (counts toward the quota)
  CLOUDY_THRESHOLD: 50,      // >= this: Cloudy (small score, doesn't count); below: Ruined
  COMPLETE_DELAY: 1.5,       // s between the final pure elixir and LEVEL_COMPLETE
};

// ------------------------------------------------------------------ scoring
// Every point value in the game lives here (see ScoreManager in scoring.js).
export const SCORE = {
  // Chimes (× the PERFECT combo multiplier, up to COMBO_MAX)
  PERFECT: 50,
  GOOD: 20,
  MISS: -10,
  COMBO_MAX: 3,              // consecutive PERFECTs: x1, x2, x3 (MISS resets)
  // Elixirs
  PURE_ELIXIR: 500,          // + purity × PURITY_MULT (purity 0–100)
  PURITY_MULT: 3,
  CLOUDY_ELIXIR: 100,
  // Penalties
  CRACK: -300,               // a flask cracked
  WEIGHT_HIT: -50,           // struck by a cuckoo weight
  // Swift delivery: dock at the batch's next still within the target time
  //   target = SWIFT_PATH_FACTOR × straight distance / SWIFT_SPEED + SWIFT_SLACK
  SWIFT_LEG: 100,            // × streak (consecutive swift legs, up to SWIFT_STREAK_MAX)
  SWIFT_STREAK_MAX: 3,
  SWIFT_PATH_FACTOR: 1.4,    // routes bend around obstacles / through gates
  SWIFT_SPEED: 240,          // px/s (top speed without dashing)
  SWIFT_SLACK: 2,            // s for undocking and docking
  // Level end
  TIME_BONUS_PER_SEC: 5,     // per whole second left
  NO_CRACK_BONUS: 300,       // level finished without cracking a flask
};


// Star rating (1–3): finishing = 1 star, +1 for average purity >= PURITY,
// +1 for no cracks AND at least TIME_SHARE of the time left. Victory shows
// the run's average, rounded.
export const STARS = { PURITY: 90, TIME_SHARE: 0.25 };

// Losing by stalling: both cells empty for this many continuous seconds.
export const STALL_LOSE_TIME = 10;


// ------------------------------------------------------------------- levels
// Per-level tuning. The level files (levels/*.js) hold only the layout
// (positions, obstacles, pads); every timing / difficulty number is here.
//   STILLS   per still id: PERIOD (s per pendulum swing), CHIME_ANGLE (rad,
//            zone centre), CHIME_WIDTH (rad, narrow = hard)
//   WEIGHTS  in the level's weight order: PERIOD (s idle / s per swing),
//            PHASE (s head start, desynchronises them), DOWN (s a dropped
//            weight stays down)
export const LEVEL_TUNING = {
  // Guided intro: slow swings, wide zones, no weights.
  1: {
    TIME_LIMIT: 105, ELIXIRS_REQUIRED: 3, SPARES: 3,
    STILLS: {
      A: { PERIOD: 2.4, CHIME_ANGLE: 0.25, CHIME_WIDTH: 0.55 },
      B: { PERIOD: 2.2, CHIME_ANGLE: -0.3, CHIME_WIDTH: 0.52 },
    },
  },
  // Hard: 4-still chain, weights on every route. Cells start part-drained so
  // even a perfect run must visit a charging pad. Swings speed up and zones
  // narrow stage by stage.
  2: {
    TIME_LIMIT: 240, ELIXIRS_REQUIRED: 5, SPARES: 3, START_CHARGE: [70, 50],
    // × the HEAT rates: the stills run hotter and the attic is warm, so heat
    // ratchets up stage by stage and has to be vented at the right moment.
    HEAT_SCALE: { CONDENSE: 1.6, DASH: 1.5, COOLING: 0.7 },
    STILLS: {
      A: { PERIOD: 1.8, CHIME_ANGLE: 0.28, CHIME_WIDTH: 0.54 },
      B: { PERIOD: 1.6, CHIME_ANGLE: -0.32, CHIME_WIDTH: 0.53 },
      C: { PERIOD: 1.45, CHIME_ANGLE: 0.36, CHIME_WIDTH: 0.51 },
      D: { PERIOD: 1.3, CHIME_ANGLE: -0.4, CHIME_WIDTH: 0.50 },
    },
    WEIGHTS: [
      { PERIOD: 2.7, PHASE: 1.3, DOWN: 2.2 },   // far-left gate
      { PERIOD: 2.3, PHASE: 0.2, DOWN: 2.6 },   // left gate
      { PERIOD: 3.1, PHASE: 2.4, DOWN: 1.6 },   // centre gate
      { PERIOD: 3.7, PHASE: 0.9, DOWN: 3.0 },   // right gate
      { PERIOD: 4.1, PHASE: 3.3, DOWN: 1.8 },   // far-right gate
      { PERIOD: 2.9, PHASE: 0.6 },              // swing (s per full swing)
    ],
  },
};

// F2 live-tuning multipliers (1 = as configured). The sliders change these
// and the HEAT / BATTERY rates directly; nothing here is saved.
export const LIVE = {
  PENDULUM_PERIOD: 1,        // × every still's swing period
  CHIME_WIDTH: 1,            // × every chime zone width
  WEIGHT_PERIOD: 1,          // × every weight's idle time / swing period
};

// HUD thresholds and tip timings.
export const HUD = {
  TIMER_DANGER: 20,          // s: the timer turns red and pulses below this
  HEAT_AMBER: 50,            // thermometer zones: green < 50 ≤ amber < WARN_AT ≤ red
};
export const TIPS = {
  DONE_FLASH: 1.2,           // s the ✓ shows before the next tip
  FINAL_TIME: 6,             // s the final tip stays up
};

// Feedback: screen shake, sparks, heat haze, fades and the ambient clock.
export const FX = {
  MAX_PUFFS: 160,         // hard cap on steam puffs so a long dash can never flood the frame
  SHAKE_LAND: 6,          // px: a weight landing next to the rig (fades with distance)
  SHAKE_LAND_RANGE: 500,  // px: beyond this a landing barely shakes
  SHAKE_HIT: 10,          // px: struck by a weight
  SHAKE_CRACK: 13,        // px: the flask cracks
  SCRAPE_SPARK_SPEED: 70, // px/s into a wall: medium knocks throw a few sparks
  SCRAPE_SPARK_COOLDOWN: 0.15,
  NODE_STEAM_INTERVAL: 0.12, // s between steam puffs from a condensing still
  HAZE_FROM: 70,          // ° flask heat where the shimmer starts (full at HEAT.WARN_AT)
  FADE_TIME: 0.45,        // s: fade between states (none for pause)
  TICK_INTERVAL: 1.0,     // s: tick-tock while playing
  TICK_FAST: 0.5,         // s: under TICK_FAST_BELOW seconds left
  TICK_FAST_BELOW: 20,
};
