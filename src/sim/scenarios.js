// Mission presets (flown by the player) and verification scenarios (flown by the guidance script).

export const MISSIONS = [
  {
    id: 'training', name: 'TRAINING', spinDeg: 0, tolScale: 1.5,
    blurb: 'Station stabilised. Learn translation and alignment with nothing spinning.',
    start: { p: [3, -2, 45], v: [0, 0, -0.25], eulerDeg: [2, -3, 0], wDeg: [0, 0, 0] },
  },
  {
    id: 'standard', name: 'STANDARD', spinDeg: 6, tolScale: 1,
    blurb: 'Station spinning at 1 rpm. Arrest your drift, match the spin, index the petals.',
    start: { p: [14, -9, 150], v: [-0.25, 0.18, -0.9], eulerDeg: [5, -7, 12], wDeg: [0.5, -0.4, 0.3] },
  },
  {
    id: 'hard', name: 'HARD', spinDeg: 18, tolScale: 1,
    blurb: '3 rpm. Body-fixed thrusters now sweep around quickly: plan every pulse.',
    start: { p: [-22, 14, 190], v: [0.35, -0.22, -1.3], eulerDeg: [-8, 10, -30], wDeg: [-1.2, 0.9, 1.5] },
  },
  {
    id: 'extreme', name: 'RUNAWAY', spinDeg: 60, tolScale: 1,
    blurb: '10 rpm runaway spin. Gyroscopic coupling is severe. This is the hard one.',
    start: { p: [18, 20, 220], v: [-0.3, -0.35, -1.6], eulerDeg: [10, 8, 45], wDeg: [1.5, -1.5, -2] },
  },
];

const base = (spinDeg) => ({
  spinDeg, tolScale: 1,
  start: { p: [6, -4, 60], v: [-0.1, 0.05, -0.4], eulerDeg: [4, -5, 20], wDeg: [0.4, -0.3, 0.2] },
});

export const TESTS = [
  {
    id: 'perfect', n: 1, name: 'Perfect docking',
    description: 'Guidance arrests drift, matches the 6 deg/s spin, indexes the petals and contacts at 0.08 m/s.',
    cfg: base(6), faults: {},
    expect: { success: true, code: 'DOCKED' },
  },
  {
    id: 'overspeed', n: 2, name: 'Excessive approach velocity',
    description: 'Everything aligned, but the braking phase is skipped and the probe arrives at 0.9 m/s.',
    cfg: base(6), faults: { finalSpeed: 0.9, brake: false, gates: false },
    expect: { success: false, code: 'EXCESSIVE_APPROACH_VELOCITY' },
  },
  {
    id: 'spin', n: 3, name: 'Angular velocity mismatch',
    description: 'A slow, centred, well-pointed approach, but the ship never spins up to match the station.',
    cfg: base(6), faults: { rollMatch: false, gates: false },
    expect: { success: false, code: 'ANGULAR_RATE_MISMATCH' },
  },
  {
    id: 'orientation', n: 4, name: 'Incorrect docking orientation',
    description: 'Spin matched and probe on the centreline, but the docking axis is held 9 deg off in pitch.',
    cfg: base(6), faults: { attitudeBiasDeg: [9, 0], gates: false },
    expect: { success: false, code: 'DOCKING_ORIENTATION' },
  },
  {
    id: 'collision', n: 5, name: 'Collision caused by poor alignment',
    description: 'The approach is flown 1.9 m off the centreline and yawed 12 deg; the nose misses the port and hits the collar.',
    cfg: base(6), faults: { lateralBias: [1.7, -0.8], attitudeBiasDeg: [0, 12], gates: false },
    expect: { success: false, code: 'COLLISION' },
  },
];
