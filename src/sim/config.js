// Physical constants and vehicle definitions. Everything here is plain data so that
// a scenario configuration can be serialised into a replay file.

export const DEG = Math.PI / 180;
export const DT = 1 / 120;          // fixed physics timestep [s]
export const G0 = 9.80665;          // standard gravity, used only for Isp -> exhaust velocity

// Player vehicle "Petrel" (an original design).
// Body axes: +X right, +Y up, -Z forward (the docking probe is on the nose).
export const SHIP = {
  name: 'PETREL',
  dryMass: 8200,                    // kg
  fuelCapacity: 200,                // kg of RCS propellant
  inertia: [62000, 62000, 15000],   // principal moments about body X (pitch), Y (yaw), Z (roll) [kg m^2]
  transForce: 1250,                 // N available on each translation axis
  torque: [5000, 5000, 2500],       // N m available about each body axis
  torqueArm: [4.0, 4.0, 1.8],       // m, lever arm of the thruster couples (for propellant accounting)
  isp: 220,                         // s (monopropellant class RCS)
  noseZ: -5.0,                      // body Z of the docking interface plane
  // Collision hull: union of spheres in body coordinates.
  spheres: [
    { c: [0, 0, -4.2], r: 0.75 },
    { c: [0, 0, -3.0], r: 1.25 },
    { c: [0, 0, -1.2], r: 1.75 },
    { c: [0, 0, 0.9], r: 1.75 },
    { c: [0, 0, 2.9], r: 1.6 },
    { c: [0, 0, 4.3], r: 1.0 },
    { c: [2.6, 0, 2.8], r: 0.9 }, { c: [4.0, 0, 2.8], r: 0.9 }, { c: [5.4, 0, 2.8], r: 0.9 },
    { c: [-2.6, 0, 2.8], r: 0.9 }, { c: [-4.0, 0, 2.8], r: 0.9 }, { c: [-5.4, 0, 2.8], r: 0.9 },
  ],
};

// Station "Calder" (an original design). Station frame: spin axis and docking axis = +Z,
// centre of mass at the origin, docking port facing +Z.
export const STATION = {
  name: 'CALDER STATION',
  portZ: 12.0,          // z of the docking interface plane
  captureGap: 0.15,     // m: axial gap at which the probe head reaches the capture latches
  footprint: 1.6,       // m: lateral radius inside which the two docking rings can touch
  rollSymmetry: 3,      // three guide petals -> a valid roll index every 120 deg
  lockDuration: 6.0,    // s, hard-lock hook sequence
  hooks: 12,
};

// Soft-capture envelope (scaled by cfg.tolScale).
export const TOL = {
  closingMax: 0.30,     // m/s  axial closing speed
  latRate: 0.12,        // m/s  lateral speed of the probe
  latOffset: 0.20,      // m    lateral offset of the probe from the port centreline
  attitude: 5 * DEG,    // rad  angle between the two docking axes
  rollIndex: 6 * DEG,   // rad  roll error to the nearest petal index
  rollRate: 1.5 * DEG,  // rad/s difference in spin rate about the docking axis
  transRate: 1.5 * DEG, // rad/s relative pitch/yaw rate
};

export const MEAN_MOTION = 0.00113; // rad/s, ~92 min low orbit (only used when cfg.cw is on)

export function clamp(x, a = -1, b = 1) { return x < a ? a : x > b ? b : x; }
