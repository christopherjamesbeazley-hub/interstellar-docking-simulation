// Scripted guidance used by the verification scenarios and the in-game demonstration.
// It flies through exactly the same input interface as the player (six thruster axes in
// [-1, 1] plus the hard-lock button), so it cannot do anything a pilot could not.
//
// "Faults" deliberately break one part of the guidance to reproduce each failure mode.

import { Vector3, Quaternion } from 'three';
import { DEG, SHIP, clamp } from './config.js';
import { PHASE, neutralInput } from './simulation.js';

const Zax = new Vector3(0, 0, 1), Xax = new Vector3(1, 0, 0), Yax = new Vector3(0, 1, 0);
const qd = new Quaternion(), qe = new Quaternion(), qt = new Quaternion(), qi = new Quaternion();
const wd = new Vector3(), a = new Vector3();
const [IX, IY, IZ] = SHIP.inertia;
const quant = (x) => Math.round(clamp(x) * 50) / 50; // 2 % throttle resolution

export class Autopilot {
  constructor(faults = {}) {
    this.f = {
      rollMatch: true,        // spin up to match the station
      finalSpeed: 0.08,       // m/s closing speed at contact
      brake: true,            // decelerate on the way in
      gates: true,            // hold at 5 m until everything is aligned
      attitudeBiasDeg: [0, 0],// pitch, yaw pointing error
      lateralBias: [0, 0],    // m, aim point offset from the centreline
      ...faults,
    };
    this.holdRoll = null;
    this.committed = false;
  }

  update(sim) {
    const out = neutralInput();
    if (sim.phase !== PHASE.FREE) { out.lock = sim.phase === PHASE.READY; return out; }
    const f = this.f, tel = sim.tel, w = sim.w;

    // ---- attitude: PD on the rotation-vector error with gyroscopic feed-forward
    let rollTarget;
    if (f.rollMatch) rollTarget = tel.shipRoll - tel.rollErr;
    else { if (this.holdRoll === null) this.holdRoll = tel.shipRoll; rollTarget = this.holdRoll; }
    qd.setFromAxisAngle(Zax, rollTarget);
    if (f.attitudeBiasDeg[0]) qd.multiply(qt.setFromAxisAngle(Xax, f.attitudeBiasDeg[0] * DEG));
    if (f.attitudeBiasDeg[1]) qd.multiply(qt.setFromAxisAngle(Yax, f.attitudeBiasDeg[1] * DEG));
    qi.copy(sim.q).invert();
    qe.copy(qi).multiply(qd);
    if (qe.w < 0) { qe.x *= -1; qe.y *= -1; qe.z *= -1; qe.w *= -1; }
    const sv = Math.hypot(qe.x, qe.y, qe.z);
    const k = sv > 1e-9 ? (2 * Math.atan2(sv, qe.w)) / sv : 2;
    const ex = qe.x * k, ey = qe.y * k, ez = qe.z * k;
    wd.set(0, 0, f.rollMatch ? sim.spin : 0).applyQuaternion(qi);
    const KP = 1.0, KD = 2.0;
    const Lx = IX * w.x, Ly = IY * w.y, Lz = IZ * w.z;
    out.rx = quant((IX * (KP * ex + KD * (wd.x - w.x)) + (w.y * Lz - w.z * Ly)) / SHIP.torque[0]);
    out.ry = quant((IY * (KP * ey + KD * (wd.y - w.y)) + (w.z * Lx - w.x * Lz)) / SHIP.torque[1]);
    out.rz = quant((IZ * (KP * ez + KD * (wd.z - w.z)) + (w.x * Ly - w.y * Lx)) / SHIP.torque[2]);

    // ---- translation: braking-aware velocity profile on the probe tip, resolved into body axes
    const aMax = SHIP.transForce / sim.mass;
    const aimErr = Math.hypot(tel.nose.x - f.lateralBias[0], tel.nose.y - f.lateralBias[1]);
    const aligned = (m) => aimErr < 0.06 * m && tel.lateralRate < 0.03 * m && tel.attitudeErr < 1.5 * DEG * m &&
      Math.abs(tel.rollErr) < 2 * DEG * m && Math.abs(tel.rollRateDiff) < 0.4 * DEG * m && tel.transRate < 0.4 * DEG * m;
    if (!this.committed && aligned(1)) this.committed = true;
    else if (this.committed && !aligned(2.5)) this.committed = false;

    const lat = (e, v) => {
      const m = Math.abs(e);
      const vdes = -Math.sign(e) * Math.min(1.0, Math.sqrt(2 * 0.4 * aMax * m), 0.5 * m);
      return (vdes - v) * 1.5;
    };
    a.x = lat(tel.nose.x - f.lateralBias[0], tel.noseVel.x);
    a.y = lat(tel.nose.y - f.lateralBias[1], tel.noseVel.y);
    let vClose;
    if (!f.brake) vClose = f.finalSpeed;
    else vClose = Math.min(1.2, f.finalSpeed + Math.sqrt(2 * 0.35 * aMax * Math.max(tel.gap - 1.0, 0)));
    if (f.gates && tel.gap < 8 && !this.committed) vClose = clamp((tel.gap - 5) * 0.25, -0.25, 0.25);
    a.z = (-vClose - tel.noseVel.z) * 1.5;
    const mag = a.length();
    if (mag > 0.95 * aMax) a.multiplyScalar((0.95 * aMax) / mag);
    a.applyQuaternion(qi).multiplyScalar(sim.mass / SHIP.transForce);
    out.tx = quant(a.x); out.ty = quant(a.y); out.tz = quant(-a.z);
    return out;
  }
}
