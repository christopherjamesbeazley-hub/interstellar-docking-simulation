// Deterministic rigid-body docking simulation.
//
// World frame: inertial, origin at the station centre of mass, +Z along the station
// spin/docking axis (port faces +Z), +Y "up" (away from the planet).
// The station is a prescribed rotator (constant spin about +Z, treated as infinitely massive).
// The ship is a free rigid body driven only by its thrusters.
//
// The class has no dependency on rendering or the DOM so it runs unchanged under Node.

import { Vector3, Quaternion, Euler } from 'three';
import { DT, DEG, G0, SHIP, STATION, TOL, MEAN_MOTION, clamp } from './config.js';
import { stationSdf, DEFAULT_DEBRIS } from './geometry.js';
import { describeResult } from './results.js';

export const PHASE = {
  FREE: 'FREE',
  SOFT: 'SOFT_CAPTURE',
  READY: 'READY_TO_LOCK',
  LOCKING: 'HARD_LOCKING',
  DOCKED: 'DOCKED',
  FAILED: 'FAILED',
};

export function neutralInput() {
  return { tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, damp: false, lock: false };
}

export function normalizeCfg(cfg = {}) {
  const s = cfg.start || {};
  return {
    id: cfg.id || 'custom',
    name: cfg.name || 'Custom',
    spinDeg: cfg.spinDeg ?? 6,
    tolScale: cfg.tolScale ?? 1,
    cw: !!cfg.cw,
    autoHardLock: !!cfg.autoHardLock,
    fuel: cfg.fuel ?? SHIP.fuelCapacity,
    debris: cfg.debris || DEFAULT_DEBRIS,
    start: {
      p: s.p || [0, 0, 60],
      v: s.v || [0, 0, 0],
      eulerDeg: s.eulerDeg || [0, 0, 0], // pitch, yaw, roll
      wDeg: s.wDeg || [0, 0, 0],         // body rates
      thetaDeg: s.thetaDeg ?? 0,
    },
  };
}

const TWO_PI_3 = (2 * Math.PI) / STATION.rollSymmetry;
export function wrapIndex(a) {
  a %= TWO_PI_3;
  if (a > TWO_PI_3 / 2) a -= TWO_PI_3;
  if (a < -TWO_PI_3 / 2) a += TWO_PI_3;
  return a;
}

const Z_AXIS = new Vector3(0, 0, 1);
const [IX, IY, IZ] = SHIP.inertia;
const VE = SHIP.isp * G0;

// scratch objects (never hold state between steps)
const _v1 = new Vector3(), _v2 = new Vector3(), _v3 = new Vector3();
const _q1 = new Quaternion(), _q2 = new Quaternion();
const _k1 = new Vector3(), _k2 = new Vector3(), _k3 = new Vector3(), _k4 = new Vector3(), _wt = new Vector3();

function wdot(w, tx, ty, tz, out) {
  // Euler's rigid-body equations in principal body axes: I w' = tau - w x (I w)
  const Lx = IX * w.x, Ly = IY * w.y, Lz = IZ * w.z;
  out.x = (tx - (w.y * Lz - w.z * Ly)) / IX;
  out.y = (ty - (w.z * Lx - w.x * Lz)) / IY;
  out.z = (tz - (w.x * Ly - w.y * Lx)) / IZ;
  return out;
}

export class Simulation {
  constructor(cfg) {
    const c = (this.cfg = normalizeCfg(cfg));
    this.spin = c.spinDeg * DEG;
    this.tol = {};
    for (const k in TOL) this.tol[k] = TOL[k] * c.tolScale;
    this.p = new Vector3().fromArray(c.start.p);
    this.v = new Vector3().fromArray(c.start.v);
    const e = c.start.eulerDeg;
    this.q = new Quaternion().setFromEuler(new Euler(e[0] * DEG, e[1] * DEG, e[2] * DEG, 'YXZ'));
    this.w = new Vector3().fromArray(c.start.wDeg).multiplyScalar(DEG); // body frame
    this.theta = c.start.thetaDeg * DEG;
    this.fuel = c.fuel;
    this.fuelStart = c.fuel;
    this.stepCount = 0;
    this.t = 0;
    this.phase = PHASE.FREE;
    this.result = null;
    this.events = [];
    this.cmd = { tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0 }; // thruster commands actually applied
    this.fuelFlow = 0;
    this.cap = null;        // soft-capture mechanism state
    this.lockT = 0;
    this.fuelOutT = 0;
    this.maxClosing = 0;
    this.tel = {
      nose: new Vector3(), noseVel: new Vector3(), toPortBody: new Vector3(), velBody: new Vector3(),
      attVecBody: new Vector3(), clearance: 1e9, clearanceRate: 0, nearest: '', checks: {},
    };
    this._prevClear = null;
    this._updateTelemetry();
  }

  get mass() { return SHIP.dryMass + this.fuel; }
  get done() { return this.result !== null; }

  step(input) {
    if (this.phase === PHASE.FAILED) return;
    this.theta += this.spin * DT;
    if (this.phase === PHASE.FREE) this._stepFree(input);
    else this._stepCaptured(input);
    this.stepCount++;
    this.t = this.stepCount * DT;
    this._updateTelemetry();
    if (this.phase === PHASE.FREE) this._checkContact();
  }

  // ---------------------------------------------------------------- free flight
  _stepFree(input) {
    let tx = clamp(input.tx), ty = clamp(input.ty), tz = clamp(input.tz);
    let rx = clamp(input.rx), ry = clamp(input.ry), rz = clamp(input.rz);
    const w = this.w, T = SHIP.torque;

    // Optional rate-damping assist: the flight computer fires the pitch/yaw thrusters to null
    // transverse body rates when the pilot is not commanding that axis. It is real thrust and
    // costs propellant; roll is never touched (the pilot must match the station spin by hand).
    if (input.damp) {
      if (Math.abs(rx) < 1e-3) rx = Math.abs(w.x) < 1e-4 ? 0 : clamp((-w.x * IX) / (T[0] * 0.5));
      if (Math.abs(ry) < 1e-3) ry = Math.abs(w.y) < 1e-4 ? 0 : clamp((-w.y * IY) / (T[1] * 0.5));
    }

    // Propellant: mdot = thrust / (Isp g0), summed over the thruster sets in use.
    let mdot = ((Math.abs(tx) + Math.abs(ty) + Math.abs(tz)) * SHIP.transForce) / VE;
    mdot += (Math.abs(rx) * T[0]) / SHIP.torqueArm[0] / VE + (Math.abs(ry) * T[1]) / SHIP.torqueArm[1] / VE + (Math.abs(rz) * T[2]) / SHIP.torqueArm[2] / VE;
    let use = mdot * DT;
    if (this.fuel <= 0) { tx = ty = tz = rx = ry = rz = 0; use = 0; }
    else if (use > this.fuel) { const s = this.fuel / use; tx *= s; ty *= s; tz *= s; rx *= s; ry *= s; rz *= s; use = this.fuel; }
    const m = this.mass;
    this.fuel -= use;
    this.fuelFlow = use / DT;
    const c = this.cmd; c.tx = tx; c.ty = ty; c.tz = tz; c.rx = rx; c.ry = ry; c.rz = rz;

    // Translation (semi-implicit Euler). Thrust is fixed to the body, so it rotates with the ship.
    const a = _v1.set(tx * SHIP.transForce, ty * SHIP.transForce, -tz * SHIP.transForce).applyQuaternion(this.q).multiplyScalar(1 / m);
    if (this.cfg.cw) {
      // Clohessy-Wiltshire relative-motion terms: radial = +Y, along-track = +Z, cross-track = +X.
      const n = MEAN_MOTION, p = this.p, v = this.v;
      a.y += 3 * n * n * p.y + 2 * n * v.z;
      a.z += -2 * n * v.y;
      a.x += -n * n * p.x;
    }
    this.v.addScaledVector(a, DT);
    this.p.addScaledVector(this.v, DT);

    // Rotation: RK4 on Euler's equations, then an exact rotation by the mean body rate.
    const tqx = rx * T[0], tqy = ry * T[1], tqz = rz * T[2];
    const w0x = w.x, w0y = w.y, w0z = w.z;
    wdot(w, tqx, tqy, tqz, _k1);
    wdot(_wt.set(w0x + 0.5 * DT * _k1.x, w0y + 0.5 * DT * _k1.y, w0z + 0.5 * DT * _k1.z), tqx, tqy, tqz, _k2);
    wdot(_wt.set(w0x + 0.5 * DT * _k2.x, w0y + 0.5 * DT * _k2.y, w0z + 0.5 * DT * _k2.z), tqx, tqy, tqz, _k3);
    wdot(_wt.set(w0x + DT * _k3.x, w0y + DT * _k3.y, w0z + DT * _k3.z), tqx, tqy, tqz, _k4);
    w.x = w0x + (DT / 6) * (_k1.x + 2 * _k2.x + 2 * _k3.x + _k4.x);
    w.y = w0y + (DT / 6) * (_k1.y + 2 * _k2.y + 2 * _k3.y + _k4.y);
    w.z = w0z + (DT / 6) * (_k1.z + 2 * _k2.z + 2 * _k3.z + _k4.z);
    const mx = 0.5 * (w0x + w.x), my = 0.5 * (w0y + w.y), mz = 0.5 * (w0z + w.z);
    const rate = Math.hypot(mx, my, mz);
    if (rate > 1e-12) {
      _q1.setFromAxisAngle(_v2.set(mx / rate, my / rate, mz / rate), rate * DT);
      this.q.multiply(_q1).normalize();
    }
  }

  // ---------------------------------------------------------------- contact logic
  _checkContact() {
    const tel = this.tel;
    if (tel.gap <= STATION.captureGap && tel.gap > -0.6 && tel.lateral <= STATION.footprint) {
      this._evaluateCapture();
    } else if (tel.clearance <= 0) {
      this._fail('COLLISION', { part: tel.nearest, speed: tel.contactSpeed });
    } else if (tel.range > 2500) {
      this._fail('OUT_OF_RANGE', {});
    } else if (this.fuel <= 0) {
      this.fuelOutT += DT;
      // With dry tanks the attempt is over once the ship is no longer coasting toward the port.
      if (this.fuelOutT > 5 && (tel.closing <= 0 || this.fuelOutT > 240)) this._fail('PROPELLANT_EXHAUSTED', {});
    }
  }

  _contactSnapshot() {
    const t = this.tel;
    return {
      closing: t.closing, lateralRate: t.lateralRate, lateral: t.lateral, attitudeErr: t.attitudeErr,
      rollErr: t.rollErr, rollRateDiff: t.rollRateDiff, transRate: t.transRate,
    };
  }

  _evaluateCapture() {
    const t = this.tel, tol = this.tol, v = [];
    if (t.closing > tol.closingMax) v.push({ code: 'EXCESSIVE_APPROACH_VELOCITY', key: 'closing', value: t.closing, limit: tol.closingMax });
    if (t.lateralRate > tol.latRate) v.push({ code: 'LATERAL_VELOCITY', key: 'lateralRate', value: t.lateralRate, limit: tol.latRate });
    if (t.lateral > tol.latOffset) v.push({ code: 'LATERAL_MISALIGNMENT', key: 'lateral', value: t.lateral, limit: tol.latOffset });
    if (t.attitudeErr > tol.attitude) v.push({ code: 'DOCKING_ORIENTATION', key: 'attitudeErr', sub: 'attitude', value: t.attitudeErr, limit: tol.attitude });
    const rollRateBad = Math.abs(t.rollRateDiff) > tol.rollRate;
    if (rollRateBad) v.push({ code: 'ANGULAR_RATE_MISMATCH', key: 'rollRateDiff', sub: 'roll', value: Math.abs(t.rollRateDiff), limit: tol.rollRate });
    if (t.transRate > tol.transRate) v.push({ code: 'ANGULAR_RATE_MISMATCH', key: 'transRate', sub: 'transverse', value: t.transRate, limit: tol.transRate });
    // A roll index only means something once the spin rates agree and the axes are roughly parallel.
    if (!rollRateBad && t.attitudeErr < 20 * DEG && Math.abs(t.rollErr) > tol.rollIndex) {
      v.push({ code: 'DOCKING_ORIENTATION', key: 'rollErr', sub: 'roll_index', value: Math.abs(t.rollErr), limit: tol.rollIndex });
    }
    const contact = this._contactSnapshot();
    if (v.length) {
      for (const x of v) x.ratio = x.value / x.limit;
      v.sort((a, b) => b.ratio - a.ratio);
      this._fail(v[0].code, { sub: v[0].sub, violations: v, contact });
      return;
    }
    this._beginSoftCapture(contact);
  }

  _fail(code, data) {
    this.phase = PHASE.FAILED;
    this.result = describeResult(false, code, { ...data, contact: data.contact || this._contactSnapshot() }, this);
    this.events.push({ t: this.t, type: 'FAIL', code, msg: this.result.title });
  }

  // ---------------------------------------------------------------- capture mechanism
  _beginSoftCapture(contact) {
    const t = this.tel;
    const index = t.shipRoll - t.rollErr - this.theta; // multiple of 120 deg: which petal set we engaged
    const qT = _q1.setFromAxisAngle(Z_AXIS, this.theta + index);
    const qTi = _q2.copy(qT).invert();
    const qRel = qTi.clone().multiply(this.q);
    if (qRel.w < 0) { qRel.x *= -1; qRel.y *= -1; qRel.z *= -1; qRel.w *= -1; }
    const sv = Math.hypot(qRel.x, qRel.y, qRel.z);
    const ang = 2 * Math.atan2(sv, qRel.w);
    const phi = new Vector3(qRel.x, qRel.y, qRel.z).multiplyScalar(sv > 1e-12 ? ang / sv : 2);
    const phiDot = this.w.clone().applyQuaternion(qRel); // ship rate in target frame
    phiDot.z -= this.spin;                                 // minus station rate
    const d = t.nose.clone().sub(_v1.set(0, 0, STATION.portZ)).applyQuaternion(qTi);
    const dDot = t.noseVel.clone().applyQuaternion(qTi);
    dDot.x -= -this.spin * d.y; dDot.y -= this.spin * d.x; // subtract omega x d
    this.cap = { index, phi, phiDot, d, dDot, contact, t0: this.t };
    this.phase = PHASE.SOFT;
    this.cmd.tx = this.cmd.ty = this.cmd.tz = this.cmd.rx = this.cmd.ry = this.cmd.rz = 0;
    this.fuelFlow = 0;
    this.events.push({ t: this.t, type: 'SOFT_CAPTURE', msg: 'Soft capture: probe latched' });
  }

  _stepCaptured(input) {
    const c = this.cap;
    // The capture mechanism is modelled as a critically damped spring/attenuator acting on the
    // relative pose in the station frame, while the probe retracts and draws the rings together.
    const WN = 2.2, WZ = 1.3;
    if (this.phase === PHASE.SOFT || this.phase === PHASE.READY || this.phase === PHASE.LOCKING) {
      const d = c.d, dd = c.dDot, f = c.phi, fd = c.phiDot;
      dd.x += (-WN * WN * d.x - 2 * WN * dd.x) * DT; d.x += dd.x * DT;
      dd.y += (-WN * WN * d.y - 2 * WN * dd.y) * DT; d.y += dd.y * DT;
      dd.z += (-WZ * WZ * d.z - 2 * WZ * dd.z) * DT; d.z += dd.z * DT;
      if (d.z < 0) { d.z = 0; if (dd.z < 0) dd.z = 0; } // ring faces meet; no interpenetration
      fd.x += (-WN * WN * f.x - 2 * WN * fd.x) * DT; f.x += fd.x * DT;
      fd.y += (-WN * WN * f.y - 2 * WN * fd.y) * DT; f.y += fd.y * DT;
      fd.z += (-WN * WN * f.z - 2 * WN * fd.z) * DT; f.z += fd.z * DT;
    }
    if (this.phase === PHASE.SOFT) {
      if (c.d.length() < 0.004 && c.dDot.length() < 0.004 && c.phi.length() < 0.2 * DEG && c.phiDot.length() < 0.1 * DEG) {
        this.phase = PHASE.READY;
        this.events.push({ t: this.t, type: 'READY_TO_LOCK', msg: 'Rings seated: ready for hard lock' });
      }
    }
    if (this.phase === PHASE.READY && (input.lock || this.cfg.autoHardLock)) {
      this.phase = PHASE.LOCKING;
      this.lockT = 0;
      this.events.push({ t: this.t, type: 'HARD_LOCK_START', msg: 'Hard lock: hooks driving' });
    } else if (this.phase === PHASE.LOCKING) {
      this.lockT += DT;
      if (this.lockT >= STATION.lockDuration) {
        this.phase = PHASE.DOCKED;
        c.d.set(0, 0, 0); c.dDot.set(0, 0, 0); c.phi.set(0, 0, 0); c.phiDot.set(0, 0, 0);
        this.result = describeResult(true, 'DOCKED', { contact: c.contact }, this);
        this.events.push({ t: this.t, type: 'DOCKED', msg: 'Hard lock complete' });
      }
    }
    // Rebuild the ship pose from the station pose and the mechanism state.
    const qT = _q1.setFromAxisAngle(Z_AXIS, this.theta + c.index);
    const ang = c.phi.length();
    const qRel = ang > 1e-12 ? _q2.setFromAxisAngle(_v2.copy(c.phi).multiplyScalar(1 / ang), ang) : _q2.identity();
    this.q.copy(qT).multiply(qRel);
    this.w.copy(c.phiDot); this.w.z += this.spin;
    this.w.applyQuaternion(_q2.invert());
    const nose = _v1.copy(c.d).applyQuaternion(qT); nose.z += STATION.portZ;
    const pNew = nose.sub(_v3.set(0, 0, SHIP.noseZ).applyQuaternion(this.q));
    this.v.copy(pNew).sub(this.p).multiplyScalar(1 / DT);
    this.p.copy(pNew);
  }

  /** 0..1 engagement of hook i during the hard-lock sequence (hooks drive in six staggered pairs). */
  hookEngagement(i) {
    if (this.phase === PHASE.DOCKED) return 1;
    if (this.phase !== PHASE.LOCKING) return 0;
    const pair = i % (STATION.hooks / 2);
    const start = 0.4 + pair * 0.75;
    return clamp((this.lockT - start) / 1.2, 0, 1);
  }

  // ---------------------------------------------------------------- telemetry
  _updateTelemetry() {
    const t = this.tel, q = this.q;
    const noseOff = _v1.set(0, 0, SHIP.noseZ).applyQuaternion(q);
    t.nose.copy(this.p).add(noseOff);
    const wWorld = _v2.copy(this.w).applyQuaternion(q);
    t.noseVel.copy(wWorld).cross(noseOff).add(this.v);
    const dx = t.nose.x, dy = t.nose.y, dz = t.nose.z - STATION.portZ;
    t.gap = dz;
    t.lateral = Math.hypot(dx, dy);
    t.range = Math.hypot(dx, dy, dz);
    t.closing = -t.noseVel.z;
    t.lateralRate = Math.hypot(t.noseVel.x, t.noseVel.y);
    t.relSpeed = t.noseVel.length();
    t.rangeRate = t.range > 1e-6 ? (dx * t.noseVel.x + dy * t.noseVel.y + dz * t.noseVel.z) / t.range : 0;
    // orientation
    const fwd = _v3.set(0, 0, -1).applyQuaternion(q);
    t.attitudeErr = Math.acos(clamp(-fwd.z));
    const up = _v3.set(0, 1, 0).applyQuaternion(q);
    t.shipRoll = Math.atan2(-up.x, up.y);
    t.rollErr = wrapIndex(t.shipRoll - this.theta);
    t.rollRateDiff = wWorld.z - this.spin;
    t.transRate = Math.hypot(wWorld.x, wWorld.y);
    t.shipRollRate = wWorld.z;
    t.angRateDiff = Math.hypot(wWorld.x, wWorld.y, wWorld.z - this.spin);
    // pilot's-eye quantities (body frame)
    const qi = _q1.copy(q).invert();
    t.toPortBody.set(-dx, -dy, -dz).applyQuaternion(qi);
    t.velBody.copy(t.noseVel).applyQuaternion(qi);
    t.attVecBody.set(0, 0, -1).applyQuaternion(qi);

    // clearance to structure
    this._clearance();
    if (this._prevClear !== null) t.clearanceRate = (t.clearance - this._prevClear) / DT;
    this._prevClear = t.clearance;

    // readiness
    const tol = this.tol, c = t.checks;
    c.closing = t.closing <= tol.closingMax && t.closing > -0.02;
    c.lateral = t.lateral <= tol.latOffset;
    c.lateralRate = t.lateralRate <= tol.latRate;
    c.attitude = t.attitudeErr <= tol.attitude;
    c.rollRate = Math.abs(t.rollRateDiff) <= tol.rollRate;
    c.transRate = t.transRate <= tol.transRate;
    c.rollIndex = c.rollRate && Math.abs(t.rollErr) <= tol.rollIndex;
    t.ready = c.closing && c.lateral && c.lateralRate && c.attitude && c.rollRate && c.transRate && c.rollIndex;

    // warnings
    const inCorridor = t.lateral < 1.0 && t.attitudeErr < 12 * DEG && t.gap > 0; // nose-to-port proximity is expected here
    const aMax = SHIP.transForce / this.mass;
    const stopDist = t.closing > 0 ? (t.closing * t.closing) / (2 * aMax) : 0;
    t.warnClosure = this.phase === PHASE.FREE && t.closing > tol.closingMax && t.gap > 0 && t.gap < 400 && stopDist * 1.4 + 0.5 > t.gap && t.lateral < 30;
    const ttc = t.clearanceRate < -0.02 ? t.clearance / -t.clearanceRate : Infinity;
    t.ttc = ttc;
    t.warnCollision = this.phase === PHASE.FREE && !inCorridor && (t.clearance < 2.5 || ttc < 9);
    t.warnFuel = this.fuel < 0.15 * SHIP.fuelCapacity;
    let danger = 0;
    if (t.warnCollision) danger = Math.max(danger, clamp(1.2 - Math.min(t.clearance / 4, ttc / 9), 0.3, 1));
    if (t.warnClosure) danger = Math.max(danger, clamp(0.3 + t.closing / 2, 0, 1));
    t.danger = this.phase === PHASE.FREE ? danger : 0;
  }

  _clearance() {
    const t = this.tel;
    const pr = this.p.length();
    if (pr > 90) { t.clearance = pr - 45; t.nearest = ''; t.contactSpeed = 0; return; }
    const cs = Math.cos(this.theta), sn = Math.sin(this.theta);
    let best = 1e9, name = '', bx = 0, by = 0;
    for (const s of SHIP.spheres) {
      const c = _v3.set(s.c[0], s.c[1], s.c[2]).applyQuaternion(this.q).add(this.p);
      const lx = c.x * cs + c.y * sn, ly = -c.x * sn + c.y * cs;
      const r = stationSdf(lx, ly, c.z);
      if (r.dist - s.r < best) { best = r.dist - s.r; name = r.name; bx = c.x; by = c.y; }
      for (const d of this.cfg.debris) {
        const dd = Math.hypot(c.x - d.p[0] - d.v[0] * this.t, c.y - d.p[1] - d.v[1] * this.t, c.z - d.p[2] - d.v[2] * this.t) - d.r - s.r;
        if (dd < best) { best = dd; name = 'drifting debris'; bx = 1e9; }
      }
    }
    t.clearance = best; t.nearest = name;
    // speed of the hull relative to the (moving) structure surface at the closest sphere
    if (bx > 1e8) t.contactSpeed = this.v.length();
    else t.contactSpeed = Math.hypot(this.v.x + this.spin * by, this.v.y - this.spin * bx, this.v.z);
  }

  /** Compact numeric state, used for replay snapshots and determinism checks. */
  stateVector() {
    const p = this.p, v = this.v, q = this.q, w = this.w;
    return [this.t, p.x, p.y, p.z, v.x, v.y, v.z, q.x, q.y, q.z, q.w, w.x, w.y, w.z, this.fuel, this.theta];
  }
}
