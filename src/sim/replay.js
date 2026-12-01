// Replay = scenario configuration + every change of the input frame, time-stamped by physics
// step. Because the simulation uses a fixed timestep and no randomness, feeding the same inputs
// to a fresh Simulation reproduces the attempt exactly. State snapshots (10 Hz) are stored as
// well so a replay can be audited, and so divergence on a different JS engine is detectable.

import { DT } from './config.js';
import { Simulation, neutralInput } from './simulation.js';

export const SNAP_EVERY = 12; // physics steps between state snapshots (10 Hz)

const pack = (i) => [i.tx, i.ty, i.tz, i.rx, i.ry, i.rz, (i.damp ? 1 : 0) | (i.lock ? 2 : 0)];
const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4] && a[5] === b[5] && a[6] === b[6];

export class Recorder {
  constructor(cfg, meta = {}) {
    this.data = { format: 'project-docking-replay', version: 1, dt: DT, cfg, meta, inputs: [], snaps: [], steps: 0, result: null, final: null, events: [] };
    this.last = null;
  }
  /** Call immediately before sim.step(input). */
  record(sim, input) {
    if (this.data.result) return;
    const p = pack(input);
    if (!this.last || !same(p, this.last)) { this.data.inputs.push([sim.stepCount, sim.stepCount * DT, ...p]); this.last = p; }
  }
  /** Call immediately after sim.step(). */
  after(sim) {
    if (this.data.result) return;
    if (sim.stepCount % SNAP_EVERY === 0) this.data.snaps.push(sim.stateVector());
    if (sim.result && !this.data.result) this.finish(sim);
  }
  finish(sim) {
    this.data.steps = sim.stepCount;
    this.data.result = sim.result;
    this.data.final = sim.stateVector();
    this.data.events = sim.events.slice();
  }
}

/** Plays recorded inputs back, step-indexed. */
export class ReplaySource {
  constructor(data) { this.data = data; this.i = 0; this.cur = neutralInput(); }
  reset() { this.i = 0; this.cur = neutralInput(); }
  update(sim) {
    const inp = this.data.inputs;
    while (this.i < inp.length && inp[this.i][0] <= sim.stepCount) {
      const r = inp[this.i++];
      this.cur = { tx: r[2], ty: r[3], tz: r[4], rx: r[5], ry: r[6], rz: r[7], damp: !!(r[8] & 1), lock: !!(r[8] & 2) };
    }
    return this.cur;
  }
}

/** Re-simulate a replay headlessly; returns the sim and whether it matches the recording bit-for-bit. */
export function verifyReplay(data) {
  const sim = new Simulation(data.cfg);
  const src = new ReplaySource(data);
  let maxDev = 0;
  while (sim.stepCount < data.steps) {
    sim.step(src.update(sim));
    if (sim.stepCount % SNAP_EVERY === 0) {
      const s = data.snaps[sim.stepCount / SNAP_EVERY - 1];
      if (s) maxDev = Math.max(maxDev, Math.hypot(s[1] - sim.p.x, s[2] - sim.p.y, s[3] - sim.p.z));
    }
  }
  const fin = sim.stateVector();
  const exact = !!data.final && fin.every((x, i) => x === data.final[i]);
  return { sim, exact, maxDev, sameOutcome: !!sim.result && !!data.result && sim.result.code === data.result.code };
}

export function validReplay(d) {
  return d && d.format === 'project-docking-replay' && Array.isArray(d.inputs) && d.cfg && typeof d.steps === 'number';
}
