// tuning.js — F2 live-tuning panel (a balancing aid, not part of play).
//
// A small brass panel of range sliders built in code. Each slider writes
// straight into a config.js object, and the game reads those values every
// frame, so changes apply immediately to the level in progress:
//   pendulum period ×, chime zone width ×, weight period ×   (LIVE multipliers)
//   heat: condense rate, dash rate, cooling                   (HEAT)
//   battery: drive drain, dash drain, condense drain          (BATTERY)
// "Reset" restores the values from config.js; "Log values" prints the current
// numbers to the console so good settings can be copied back into config.js.
// Nothing is saved: a page reload returns to config.js.

import { LIVE, HEAT, BATTERY } from './config.js';

const SLIDERS = [
  { group: 'Pendulum' },
  { label: 'Swing period ×', obj: LIVE, key: 'PENDULUM_PERIOD', min: 0.5, max: 2, step: 0.05, fmt: (v) => `×${v.toFixed(2)}` },
  { label: 'Chime zone width ×', obj: LIVE, key: 'CHIME_WIDTH', min: 0.5, max: 2, step: 0.05, fmt: (v) => `×${v.toFixed(2)}` },
  { group: 'Heat (°/s)' },
  { label: 'Condensing', obj: HEAT, key: 'CONDENSE_RATE', min: 0, max: 15, step: 0.5, fmt: (v) => `+${v}` },
  { label: 'Dashing', obj: HEAT, key: 'DASH_RATE', min: 0, max: 12, step: 0.5, fmt: (v) => `+${v}` },
  { label: 'Cooling', obj: HEAT, key: 'COOLING', min: 0, max: 8, step: 0.25, fmt: (v) => `−${v}` },
  { group: 'Battery drain (/s)' },
  { label: 'Driving', obj: BATTERY, key: 'DRIVE_DRAIN', min: 0, max: 3, step: 0.1, fmt: (v) => v.toFixed(1) },
  { label: 'Dashing', obj: BATTERY, key: 'DASH_DRAIN', min: 0, max: 60, step: 1, fmt: (v) => String(v) },
  { label: 'Condensing', obj: BATTERY, key: 'CONDENSE_DRAIN', min: 0, max: 8, step: 0.25, fmt: (v) => String(v) },
  { group: 'Cuckoo weights (Level 2)' },
  { label: 'Weight period ×', obj: LIVE, key: 'WEIGHT_PERIOD', min: 0.5, max: 2, step: 0.05, fmt: (v) => `×${v.toFixed(2)}` },
];

export class TuningPanel {
  /** @param doc  the document (the panel is skipped where there is no DOM, e.g. tests) */
  constructor(doc = globalThis.document) {
    this.el = null;
    this.rows = [];
    this.defaults = SLIDERS.filter((s) => s.obj).map((s) => [s, s.obj[s.key]]);
    if (!doc?.body || typeof doc.createElement !== 'function') return;
    this.build(doc);
  }

  get open() { return !!this.el && !this.el.hidden; }

  toggle() { if (this.el) this.el.hidden = !this.el.hidden; }

  build(doc) {
    const el = doc.createElement('aside');
    el.className = 'tuning-panel';
    el.hidden = true;
    el.setAttribute('aria-label', 'Live tuning');
    const title = doc.createElement('h2');
    title.textContent = 'Live tuning · F2';
    el.append(title);

    for (const s of SLIDERS) {
      if (s.group) {
        const h = doc.createElement('h3');
        h.textContent = s.group;
        el.append(h);
        continue;
      }
      const row = doc.createElement('label');
      row.className = 'tuning-row';
      const name = doc.createElement('span');
      name.textContent = s.label;
      const input = doc.createElement('input');
      Object.assign(input, { type: 'range', min: s.min, max: s.max, step: s.step, value: s.obj[s.key] });
      const out = doc.createElement('output');
      out.textContent = s.fmt(s.obj[s.key]);
      input.addEventListener('input', () => {
        s.obj[s.key] = Number(input.value);
        out.textContent = s.fmt(s.obj[s.key]);
      });
      // Hand the keyboard back to the game once a drag ends.
      input.addEventListener('change', () => input.blur());
      row.append(name, input, out);
      el.append(row);
      this.rows.push({ s, input, out });
    }

    const buttons = doc.createElement('div');
    buttons.className = 'tuning-buttons';
    const reset = doc.createElement('button');
    reset.type = 'button';
    reset.textContent = 'Reset';
    reset.addEventListener('click', () => { this.reset(); reset.blur(); });
    const log = doc.createElement('button');
    log.type = 'button';
    log.textContent = 'Log values';
    log.addEventListener('click', () => { console.log(this.describe()); log.blur(); });
    buttons.append(reset, log);
    el.append(buttons);

    doc.body.append(el);
    this.el = el;
  }

  /** Back to the config.js values. */
  reset() {
    for (const [s, v] of this.defaults) s.obj[s.key] = v;
    for (const r of this.rows) { r.input.value = r.s.obj[r.s.key]; r.out.textContent = r.s.fmt(r.s.obj[r.s.key]); }
  }

  /** Current values, ready to paste into config.js. */
  describe() {
    return ['[Cuckoo Alembic] tuning values:',
      ...SLIDERS.filter((s) => s.obj).map((s) => `  ${s.obj === LIVE ? 'LIVE' : s.obj === HEAT ? 'HEAT' : 'BATTERY'}.${s.key} = ${s.obj[s.key]}`)].join('\n');
  }
}
