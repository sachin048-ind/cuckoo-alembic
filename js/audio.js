// audio.js — synthesised sound effects (Web Audio API, no files).
//
// So far: the flask's warning hiss, the vent whoosh, the crack, the cuckoo
// call and the weight clang. The full
// sound set (chimes, cuckoo calls, engine…) joins in the audio phase.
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

export const sfx = {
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
  /** Steam hiss from an overheating flask. */
  hiss: () => noise(0.45, { type: 'highpass', freq: 4200, volume: 0.12 }),
  /** Venting: a falling whoosh of steam. */
  vent: () => noise(0.6, { type: 'bandpass', freq: 2600, q: 0.8, volume: 0.3, slideTo: 500 }),
  /** Glass cracking: sharp high crack + a low thud. */
  crack: () => {
    noise(0.08, { type: 'highpass', freq: 5000, volume: 0.5 });
    noise(0.12, { type: 'highpass', freq: 3500, volume: 0.35, delay: 0.06 });
    tone(140, 0.35, { volume: 0.25, slideTo: 50 });
  },
};
