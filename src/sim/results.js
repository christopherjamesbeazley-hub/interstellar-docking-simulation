// Turns an outcome code plus contact telemetry into a human-readable debrief.
import { DEG, SHIP } from './config.js';

const f2 = (x) => x.toFixed(2);
const deg = (x) => (x / DEG).toFixed(1);

const TEXT = {
  DOCKED: {
    title: 'HARD LOCK COMPLETE',
    detail: () => 'Soft capture was achieved inside every tolerance, the attenuator removed the residual motion, and all twelve structural hooks closed. The vehicles are now one rigid body.',
  },
  EXCESSIVE_APPROACH_VELOCITY: {
    title: 'CAPTURE FAILED: EXCESSIVE APPROACH VELOCITY',
    detail: (d, v) => `The probe reached the capture latches closing at ${f2(v.value)} m/s. The mechanism is rated for ${f2(v.limit)} m/s, so the latches could not absorb the impact. Brake earlier: the readout turns green once the closing rate is inside the limit.`,
  },
  LATERAL_VELOCITY: {
    title: 'CAPTURE FAILED: LATERAL VELOCITY',
    detail: (d, v) => `The probe was sliding sideways at ${f2(v.value)} m/s when it reached the drogue (limit ${f2(v.limit)} m/s). Null the lateral drift before committing to the final metre.`,
  },
  LATERAL_MISALIGNMENT: {
    title: 'CAPTURE FAILED: LATERAL MISALIGNMENT',
    detail: (d, v) => `The probe arrived ${f2(v.value)} m off the port centreline (limit ${f2(v.limit)} m) and struck the docking ring instead of entering the drogue.`,
  },
  DOCKING_ORIENTATION: {
    title: 'CAPTURE FAILED: INCORRECT DOCKING ORIENTATION',
    detail: (d, v) => v.sub === 'roll_index'
      ? `Spin rates were matched, but the ship was rolled ${deg(v.value)} deg away from the nearest guide-petal index (limit ${deg(v.limit)} deg), so the petals clashed instead of meshing. Nudge the roll rate briefly to walk the index marks together.`
      : `The ship's docking axis was tilted ${deg(v.value)} deg from the port axis (limit ${deg(v.limit)} deg). The probe entered the drogue at an angle and the capture latches could not engage.`,
  },
  ANGULAR_RATE_MISMATCH: {
    title: 'CAPTURE FAILED: ANGULAR VELOCITY MISMATCH',
    detail: (d, v) => v.sub === 'transverse'
      ? `The ship was still pitching/yawing at ${deg(v.value)} deg/s relative to the port (limit ${deg(v.limit)} deg/s). The probe was wrenched out of the drogue before the latches closed.`
      : `The ship's roll rate differed from the station's spin by ${deg(v.value)} deg/s (limit ${deg(v.limit)} deg/s). The spinning drogue sheared across the probe head and the latches could not hold. Match the station's spin before contact.`,
  },
  COLLISION: {
    title: 'COLLISION',
    detail: (d) => `The hull struck ${d.part || 'the station'} at ${f2(d.speed || 0)} m/s relative speed. The vehicle was outside the docking corridor: only the probe may touch the station, and only inside the port.`,
  },
  OUT_OF_RANGE: {
    title: 'MISSION ABORTED: OUT OF RANGE',
    detail: () => 'The ship drifted more than 2.5 km from the station and can no longer return on its remaining propellant budget.',
  },
  PROPELLANT_EXHAUSTED: {
    title: 'MISSION FAILED: PROPELLANT EXHAUSTED',
    detail: () => 'The RCS tanks are empty and the ship is not on a trajectory that reaches the port. Without thrust, nothing can change that.',
  },
};

export function describeResult(success, code, data, sim) {
  const entry = TEXT[code] || { title: code, detail: () => '' };
  const primary = (data.violations && data.violations[0]) || {};
  return {
    success,
    code,
    sub: data.sub || primary.sub || null,
    title: entry.title,
    detail: entry.detail(data, primary),
    t: sim.t,
    fuelUsed: sim.fuelStart - sim.fuel,
    fuelCapacity: SHIP.fuelCapacity,
    contact: data.contact || null,
    violations: data.violations || [],
    part: data.part || null,
    tol: { ...sim.tol },
  };
}
