// battery.js — DualBattery: two cells (A and B), one active at a time.
//
//   drain (active cell only)   driving 0.5/s · dashing +25/s · condensing 2/s
//   auto-switch                the active cell hits 0 -> switch to the other
//   manual swap (Q)            0.5 s cooldown; refused if the other cell is empty
//   charging pad               recharges the INACTIVE cell only (15/s) while
//                              the rig sits on it: drive on one cell while the
//                              other charges
//   stall                      both cells at 0: the rig crawls at 20% speed
//
// Events (subscribe with on(name, fn)):
//   'low'       (cell)          the active cell dropped below LOW_THRESHOLD
//   'switch'    (cell, reason)  active cell changed ('manual' | 'auto')
//   'stall'     ()              both cells empty
//   'recover'   (cell)          power is back after a stall
//   'swapDenied'(reason)        manual swap refused ('cooldown' | 'empty')

import { BATTERY } from './config.js';

const OTHER = { A: 'B', B: 'A' };

export class DualBattery {
  constructor({ cellA = BATTERY.CAPACITY, cellB = BATTERY.CAPACITY, active = 'A' } = {}) {
    this.cellA = cellA;
    this.cellB = cellB;
    this.activeCell = active;
    this.swapCooldown = 0;
    this.stalled = false;
    this.charging = false;          // true while a pad is charging the inactive cell
    this.listeners = {};
    this.lowWarned = { A: cellA < BATTERY.LOW_THRESHOLD, B: cellB < BATTERY.LOW_THRESHOLD };
  }

  // ------------------------------------------------------------ events
  on(name, fn) { (this.listeners[name] ??= []).push(fn); return this; }
  emit(name, ...args) { for (const fn of this.listeners[name] ?? []) fn(...args); }

  // ----------------------------------------------------------- queries
  get inactiveCell() { return OTHER[this.activeCell]; }
  level(cell) { return cell === 'A' ? this.cellA : this.cellB; }
  get active() { return this.level(this.activeCell); }
  get inactive() { return this.level(this.inactiveCell); }
  get total() { return this.cellA + this.cellB; }

  /** Speed multiplier for the rig: stalled crawl, dash boost or normal. */
  powerFactor(dashing) {
    if (this.stalled) return BATTERY.STALL_FACTOR;
    return dashing ? BATTERY.DASH_MULTIPLIER : 1;
  }

  /** Dashing needs charge in the active cell (it can't start while stalled). */
  canDash() { return !this.stalled && this.active > 0; }

  // ---------------------------------------------------------- mutation
  set(cell, value) {
    const v = Math.max(0, Math.min(BATTERY.CAPACITY, value));
    if (cell === 'A') this.cellA = v; else this.cellB = v;
  }

  /** Q: swap the active cell. Returns true if it swapped. */
  swap() {
    if (this.swapCooldown > 0) { this.emit('swapDenied', 'cooldown'); return false; }
    if (this.inactive <= 0) { this.emit('swapDenied', 'empty'); return false; }
    this.switchTo(this.inactiveCell, 'manual');
    this.swapCooldown = BATTERY.SWAP_COOLDOWN;
    return true;
  }

  switchTo(cell, reason) {
    this.activeCell = cell;
    this.emit('switch', cell, reason);
  }

  /**
   * @param dt     seconds
   * @param usage  { driving, dashing, condensing, onPad }
   */
  update(dt, { driving = false, dashing = false, condensing = false, onPad = false } = {}) {
    this.swapCooldown = Math.max(0, this.swapCooldown - dt);

    // Drain the active cell.
    const drain = (driving ? BATTERY.DRIVE_DRAIN : 0)
      + (dashing && this.canDash() ? BATTERY.DASH_DRAIN : 0)
      + (condensing ? BATTERY.CONDENSE_DRAIN : 0);
    if (drain > 0) this.set(this.activeCell, this.active - drain * dt);

    // A charging pad only fills the INACTIVE cell.
    this.charging = onPad && this.inactive < BATTERY.CAPACITY;
    if (this.charging) this.set(this.inactiveCell, this.inactive + BATTERY.PAD_RECHARGE * dt);

    // Empty active cell: switch to the other one if it has any charge.
    if (this.active <= 0 && this.inactive > 0) this.switchTo(this.inactiveCell, 'auto');

    this.checkLow();
    this.checkStall();
  }

  /** 'low' fires once each time a cell crosses below the threshold. */
  checkLow() {
    for (const cell of ['A', 'B']) {
      const low = this.level(cell) < BATTERY.LOW_THRESHOLD;
      if (low && !this.lowWarned[cell] && cell === this.activeCell) this.emit('low', cell);
      if (low && cell === this.activeCell) this.lowWarned[cell] = true;
      if (!low) this.lowWarned[cell] = false;
    }
  }

  checkStall() {
    const empty = this.cellA <= 0 && this.cellB <= 0;
    if (empty && !this.stalled) { this.stalled = true; this.emit('stall'); }
    else if (!empty && this.stalled) { this.stalled = false; this.emit('recover', this.activeCell); }
  }
}
