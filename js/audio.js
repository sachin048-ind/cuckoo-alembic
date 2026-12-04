// audio.js — every sound is synthesised with the Web Audio API (no files):
//   chime (pitch rises with the PERFECT combo), tick-tock ambient clock,
//   cuckoo call, metallic clang / floor thud for weights, steam hiss and vent,
//   low-battery beep, crack-and-shatter, level-complete arpeggio, victory
//   fanfare and game-over line.
// Browsers block audio until the player interacts, so the AudioContext is only
// created on the first key press / click (initAudioUnlock); before that every
// sound is silently skipped.

let ctx = null;
let master = null;
let noiseBuffer = null;
let muted = false;

function unlock() {
  if (!ctx) {
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuffer.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

/** Call once at boot: audio starts on the first key press / click. */
export function initAudioUnlock(target = window) {
  const events = ['keydown', 'pointerdown'];
  const handler = () => { unlock(); if (ctx) events.forEach((e) => target.removeEventListener(e, handler, true)); };
  events.forEach((e) => target.addEventListener(e, handler, true));
}

export function setMuted(v) { muted = v; if (master) master.gain.value = v ? 0 : 0.8; }
export function isMuted() { return muted; }

const ready = () => !!ctx && !muted;
export const audioStarted = () => !!ctx;

/** Filtered noise burst with an attack/decay envelope. */
function noise(duration, { type = 'bandpass', freq = 3000, q = 1, volume = 0.2, delay = 0, slideTo = null } = {}) {
  if (!ready()) return;
  const t0 = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(freq, t0);
  if (slideTo) filter.frequency.exponentialRampToValueAtTime(slideTo, t0 + duration);
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  src.connect(filter).connect(gain).connect(master);
  src.start(t0, Math.random() * 0.5);
  src.stop(t0 + duration + 0.05);
}

function tone(freq, duration, { type = 'sine', volume = 0.1, delay = 0, slideTo = null } = {}) {
  if (!ready()) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + duration);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(gain).connect(master);
  osc.start(t0);
  osc.stop(t0 + duration + 0.05);
}

/** Bell-like strike: a sine fundamental plus two inharmonic partials. */
function bell(freq, duration, volume, delay = 0) {
  tone(freq, duration, { type: 'sine', volume, delay });
  tone(freq * 2.76, duration * 0.6, { type: 'sine', volume: volume * 0.35, delay });
  tone(freq * 5.4, duration * 0.3, { type: 'sine', volume: volume * 0.15, delay });
}

export const sfx = {
  /**
   * Pendulum chime. PERFECT rings a bright bell whose pitch rises 2 semitones
   * per combo step (up to 4 steps); GOOD a softer, lower bell; MISS a dull clonk.
   */
  chime: (grade, combo = 0) => {
    if (grade === 'MISS') { tone(150, 0.18, { type: 'square', volume: 0.08, slideTo: 90 }); noise(0.1, { type: 'lowpass', freq: 500, volume: 0.15 }); return; }
    const steps = grade === 'PERFECT' ? Math.min(4, Math.max(0, combo - 1)) : 0;
    const base = grade === 'PERFECT' ? 880 : 660;
    bell(base * 2 ** ((steps * 2) / 12), grade === 'PERFECT' ? 1.1 : 0.7, grade === 'PERFECT' ? 0.16 : 0.1);
  },
  /** Ambient clock: alternating tick (high) / tock (low). */
  tick: (high) => {
    noise(0.03, { type: 'bandpass', freq: high ? 3200 : 1900, q: 6, volume: 0.07 });
    tone(high ? 1400 : 1000, 0.03, { type: 'triangle', volume: 0.025 });
  },
  /** "Cu-ckoo": two soft falling notes (a weight is about to drop). */
  cuckoo: () => {
    tone(784, 0.22, { type: 'triangle', volume: 0.16 });
    tone(622, 0.32, { type: 'triangle', volume: 0.16, delay: 0.24 });
  },
  /** A brass weight striking: inharmonic metallic partials. */
  clang: () => {
    [220, 587, 931, 1460].forEach((f, i) => tone(f, 0.6 - i * 0.1, { type: 'sine', volume: 0.12 / (i + 1) }));
    noise(0.08, { type: 'bandpass', freq: 1800, volume: 0.25 });
  },
  /** A weight thudding onto the floor (not on the rig). */
  thud: () => { tone(95, 0.25, { type: 'sine', volume: 0.18, slideTo: 45 }); noise(0.1, { type: 'lowpass', freq: 400, volume: 0.15 }); },
  /** Steam hiss from an overheating flask. */
  hiss: () => noise(0.45, { type: 'highpass', freq: 4200, volume: 0.12 }),
  /** Venting: a hissing whoosh of steam. */
  vent: () => {
    noise(0.7, { type: 'highpass', freq: 3800, volume: 0.18 });
    noise(0.6, { type: 'bandpass', freq: 2600, q: 0.8, volume: 0.25, slideTo: 500 });
  },
  /** Low battery: two short square beeps. */
  lowBattery: () => { tone(1320, 0.08, { type: 'square', volume: 0.06 }); tone(1320, 0.08, { type: 'square', volume: 0.06, delay: 0.14 }); },
  /** Glass cracking and shattering: sharp crack, a spray of tinkles, a low thud. */
  crack: () => {
    noise(0.08, { type: 'highpass', freq: 5000, volume: 0.5 });
    noise(0.12, { type: 'highpass', freq: 3500, volume: 0.35, delay: 0.06 });
    for (let i = 0; i < 6; i++) tone(2400 + Math.random() * 2600, 0.12, { type: 'sine', volume: 0.05, delay: 0.08 + i * 0.045 });
    tone(140, 0.35, { volume: 0.25, slideTo: 50 });
  },
  /** Level complete: a short rising arpeggio. */
  levelComplete: () => [523, 659, 784, 1047].forEach((f, i) => bell(f, 0.5, 0.1, i * 0.1)),
  /** Victory fanfare: arpeggio, then a held major chord with a bell on top. */
  fanfare: () => {
    [392, 523, 659, 784].forEach((f, i) => tone(f, 0.18, { type: 'square', volume: 0.05, delay: i * 0.12 }));
    [523, 659, 784, 1047].forEach((f) => tone(f, 1.2, { type: 'triangle', volume: 0.06, delay: 0.5 }));
    bell(2093, 1.4, 0.06, 0.55);
  },
  /** Game over: a falling minor line. */
  gameOver: () => [392, 349, 311, 262].forEach((f, i) => tone(f, 0.32, { type: 'triangle', volume: 0.08, delay: i * 0.18 })),
};

