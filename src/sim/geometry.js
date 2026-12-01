// Station collision geometry as signed-distance primitives in the station (rotating) frame.
// The same numbers are used by the renderer to build the visible model, so what you see is
// what you can hit.

export const HUB = { r: 3.0, z0: -8, z1: 8 };
export const COLLAR = { r: 1.5, z0: 8, z1: 12 };
export const RING = { R: 22, r: 2.2, z: -2, arc: (288 * Math.PI) / 180 }; // habitat ring, 72 deg torn away
export const SPOKES = [40, 130, 220].map((d) => (d * Math.PI) / 180);
export const STUB = { angle: (318 * Math.PI) / 180, len: 9 };            // broken spoke
export const MAST = { r: 0.6, z0: -17, z1: -8 };
export const WINGS = [
  { c: [11.5, 0, -13], h: [8.5, 0.3, 2.6] },
  { c: [-11.5, 0, -13], h: [8.5, 0.3, 2.6] },
];

function sdCylZ(x, y, z, r, z0, z1) {
  const dr = Math.hypot(x, y) - r;
  const dz = Math.abs(z - (z0 + z1) / 2) - (z1 - z0) / 2;
  const ox = Math.max(dr, 0), oz = Math.max(dz, 0);
  return Math.hypot(ox, oz) + Math.min(Math.max(dr, dz), 0);
}
function sdCapsule(x, y, z, ax, ay, az, bx, by, bz, r) {
  const pax = x - ax, pay = y - ay, paz = z - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  let h = (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz);
  h = h < 0 ? 0 : h > 1 ? 1 : h;
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - r;
}
function sdBox(x, y, z, c, h) {
  const dx = Math.abs(x - c[0]) - h[0], dy = Math.abs(y - c[1]) - h[1], dz = Math.abs(z - c[2]) - h[2];
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dy, dz), 0);
}
function sdTorusArc(x, y, z) {
  let a = Math.atan2(y, x);
  if (a < 0) a += 2 * Math.PI;
  if (a <= RING.arc) return Math.hypot(Math.hypot(x, y) - RING.R, z - RING.z) - RING.r;
  const e = RING.arc;
  const d0 = Math.hypot(x - RING.R, y, z - RING.z);
  const d1 = Math.hypot(x - RING.R * Math.cos(e), y - RING.R * Math.sin(e), z - RING.z);
  return Math.min(d0, d1) - RING.r;
}

const out = { dist: 0, name: '' };
/** Signed distance from a point (station frame) to the nearest station structure. */
export function stationSdf(x, y, z) {
  let d = sdCylZ(x, y, z, HUB.r, HUB.z0, HUB.z1), name = 'the central hub';
  let t = sdCylZ(x, y, z, COLLAR.r, COLLAR.z0, COLLAR.z1);
  if (t < d) { d = t; name = 'the docking collar'; }
  t = sdTorusArc(x, y, z);
  if (t < d) { d = t; name = 'the habitat ring'; }
  for (const a of SPOKES) {
    t = sdCapsule(x, y, z, HUB.r * Math.cos(a), HUB.r * Math.sin(a), RING.z, (RING.R - RING.r) * Math.cos(a), (RING.R - RING.r) * Math.sin(a), RING.z, 0.7);
    if (t < d) { d = t; name = 'a ring spoke'; }
  }
  t = sdCapsule(x, y, z, HUB.r * Math.cos(STUB.angle), HUB.r * Math.sin(STUB.angle), RING.z, (HUB.r + STUB.len) * Math.cos(STUB.angle), (HUB.r + STUB.len) * Math.sin(STUB.angle), RING.z, 0.7);
  if (t < d) { d = t; name = 'the broken spoke'; }
  t = sdCylZ(x, y, z, MAST.r, MAST.z0, MAST.z1);
  if (t < d) { d = t; name = 'the aft mast'; }
  for (const w of WINGS) {
    t = sdBox(x, y, z, w.c, w.h);
    if (t < d) { d = t; name = 'a solar array'; }
  }
  out.dist = d; out.name = name;
  return out;
}

// Loose debris from the damaged ring section. It drifts ballistically in the inertial frame:
// position = p + v * t. Kept well clear of the approach corridor at t = 0.
export const DEFAULT_DEBRIS = [
  { p: [19, -13, 6], v: [0.035, -0.02, 0.012], r: 0.9 },
  { p: [24, -7, -9], v: [0.05, 0.01, -0.02], r: 1.3 },
  { p: [14, -20, 2], v: [-0.01, -0.045, 0.02], r: 0.7 },
  { p: [27, -16, -1], v: [0.06, -0.035, 0.0], r: 1.1 },
  { p: [10, -15, 16], v: [0.012, -0.02, 0.03], r: 0.5 },
];
