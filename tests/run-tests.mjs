// Headless verification suite. Run with:  npm test
// Exercises the same Simulation class the browser uses and writes docs/TEST_REPORT.md.

import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { Vector3, Quaternion, Euler } from 'three';
import { DT, DEG, G0, SHIP, STATION, TOL, MEAN_MOTION } from '../src/sim/config.js';
import { Simulation, PHASE, neutralInput } from '../src/sim/simulation.js';
import { Autopilot } from '../src/sim/autopilot.js';
import { TESTS } from '../src/sim/scenarios.js';
import { Recorder, verifyReplay } from '../src/sim/replay.js';
import { stationSdf } from '../src/sim/geometry.js';

const rows = [];
let failures = 0;
function check(group, name, pass, detail) {
  rows.push({ group, name, pass, detail });
  if (!pass) failures++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  [${group}] ${name}  ${detail}`);
}
const f = (x, n = 3) => Number(x).toFixed(n);

// ------------------------------------------------------------------ 1. required scenarios
const scenarioRows = [];
for (const T of TESTS) {
  const sim = new Simulation(T.cfg);
  const ap = new Autopilot(T.faults);
  const rec = new Recorder(sim.cfg, { scenario: T.id });
  while (!sim.done && sim.t < 900) { const inp = ap.update(sim); rec.record(sim, inp); sim.step(inp); rec.after(sim); }
  const r = sim.result || { code: 'TIMEOUT', success: false, title: 'no result in 900 s' };
  const ok = r.code === T.expect.code && r.success === T.expect.success;
  const c = r.contact || {};
  const detail = `outcome ${r.code}${r.sub ? ' (' + r.sub + ')' : ''} at t=${f(sim.t, 1)} s; contact: closing ${f(c.closing)} m/s, lateral ${f(c.lateral)} m, tilt ${f(c.attitudeErr / DEG, 2)} deg, roll idx ${f(c.rollErr / DEG, 2)} deg, spin diff ${f(c.rollRateDiff / DEG, 2)} deg/s; fuel ${f(r.fuelUsed ?? 0, 1)} kg`;
  check('Scenario', `${T.n}. ${T.name} -> expect ${T.expect.code}`, ok, detail);
  scenarioRows.push({ T, r, sim, c });
  // replay must reproduce the attempt bit-for-bit
  const v = verifyReplay(JSON.parse(JSON.stringify(rec.data)));
  check('Replay', `${T.n}. ${T.name}: deterministic replay`, v.exact && v.sameOutcome, `${rec.data.steps} steps, ${rec.data.inputs.length} input changes, ${rec.data.snaps.length} snapshots, max snapshot deviation ${v.maxDev} m, final state identical: ${v.exact}`);
  if (T.id === 'perfect') {
    const order = sim.events.map((e) => e.type).join(' > ');
    check('Docking stages', 'Soft capture precedes hard lock precedes docked', order === 'SOFT_CAPTURE > READY_TO_LOCK > HARD_LOCK_START > DOCKED', order);
  }
}

// ------------------------------------------------------------------ 2. capture envelope boundaries
function terminal(o = {}) {
  const spinDeg = o.spinDeg ?? 6, closing = o.closing ?? 0.1, gap0 = 0.2;
  const e = [o.pitch ?? 0, 0, o.roll ?? 0];
  const q = new Quaternion().setFromEuler(new Euler(e[0] * DEG, 0, e[2] * DEG, 'YXZ'));
  const nose = new Vector3(o.lat ?? 0, 0, STATION.portZ + gap0);
  const p = nose.clone().sub(new Vector3(0, 0, SHIP.noseZ).applyQuaternion(q));
  return new Simulation({
    spinDeg, autoHardLock: o.auto ?? true, tolScale: 1,
    // vy cancels the probe-tip velocity a pitch rate would otherwise cause, so each case isolates one quantity
    start: { p: p.toArray(), v: [o.latRate ?? 0, -5 * (o.wx ?? 0) * DEG * (o.comp ?? 1), -closing], eulerDeg: e, wDeg: [o.wx ?? 0, 0, spinDeg + (o.dRoll ?? 0)] },
  });
}
function run(sim, tmax = 60, input = neutralInput()) { while (!sim.done && sim.t < tmax) sim.step(input); return sim; }
const env = [
  ['nominal', {}, 'DOCKED'],
  ['closing 0.29 m/s (limit 0.30)', { closing: 0.29 }, 'DOCKED'],
  ['closing 0.32 m/s', { closing: 0.32 }, 'EXCESSIVE_APPROACH_VELOCITY'],
  ['lateral offset 0.18 m (limit 0.20)', { lat: 0.18 }, 'DOCKED'],
  ['lateral offset 0.23 m', { lat: 0.23 }, 'LATERAL_MISALIGNMENT'],
  ['lateral rate 0.10 m/s (limit 0.12)', { latRate: 0.10, lat: -0.05 }, 'DOCKED'],
  ['lateral rate 0.15 m/s', { latRate: 0.15, lat: -0.05 }, 'LATERAL_VELOCITY'],
  ['axis tilt 4 deg (limit 5)', { pitch: 4 }, 'DOCKED'],
  ['axis tilt 6 deg', { pitch: 6 }, 'DOCKING_ORIENTATION'],
  ['roll index error 5 deg (limit 6)', { roll: 5 }, 'DOCKED'],
  ['roll index error 8 deg', { roll: 8 }, 'DOCKING_ORIENTATION'],
  ['roll 125 deg = 5 deg from next petal index', { roll: 125 }, 'DOCKED'],
  ['spin mismatch 1.2 deg/s (limit 1.5)', { dRoll: 1.2 }, 'DOCKED'],
  ['spin mismatch 2.0 deg/s', { dRoll: 2.0 }, 'ANGULAR_RATE_MISMATCH'],
  ['pitch rate 1.2 deg/s (limit 1.5)', { wx: 1.2 }, 'DOCKED'],
  ['pitch rate 2.0 deg/s', { wx: 2.0 }, 'ANGULAR_RATE_MISMATCH'],
  ['non-rotating station, nominal', { spinDeg: 0 }, 'DOCKED'],
  ['60 deg/s station, matched', { spinDeg: 60 }, 'DOCKED'],
];
for (const [name, o, want] of env) {
  const s = run(terminal(o));
  const got = s.result ? s.result.code : 'NONE(' + s.phase + ')';
  check('Capture envelope', name + ' -> ' + want, got === want, 'got ' + got + (s.result && s.result.sub ? ' (' + s.result.sub + ')' : ''));
}
{
  // hard lock must wait for the pilot's command
  const s = run(terminal({ auto: false }), 30);
  check('Docking stages', 'No hard lock without the lock command', s.phase === PHASE.READY && !s.result, 'phase after 30 s with no input: ' + s.phase);
  const inp = neutralInput(); inp.lock = true;
  run(s, 60, inp);
  check('Docking stages', 'Lock command completes the hook sequence', s.result && s.result.code === 'DOCKED', `docked at t=${f(s.t, 1)} s; final interface gap ${f(s.tel.range * 1000, 3)} mm, tilt ${f(s.tel.attitudeErr / DEG, 4)} deg`);
}
{
  // property test: a seeded sweep of random contact states. Docking may succeed only if every tolerance held.
  let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  let n = 0, docked = 0, bad = 0, missed = 0;
  for (let i = 0; i < 400; i++) {
    const o = { closing: 0.02 + rnd() * 0.38, lat: (rnd() - 0.5) * 0.5, latRate: (rnd() - 0.5) * 0.3, pitch: (rnd() - 0.5) * 12, roll: Math.floor(rnd() * 3) * 120 + (rnd() - 0.5) * 16, dRoll: (rnd() - 0.5) * 4, wx: (rnd() - 0.5) * 4, comp: rnd() < 0.5 ? 1 : 0 };
    const s = run(terminal(o)); n++;
    if (!s.result) { missed++; continue; } // drifted past the port without touching: not a docking
    const c = s.result.contact, t = s.tol;
    const inside = c.closing <= t.closingMax && c.lateral <= t.latOffset && c.lateralRate <= t.latRate && c.attitudeErr <= t.attitude && Math.abs(c.rollErr) <= t.rollIndex && Math.abs(c.rollRateDiff) <= t.rollRate && c.transRate <= t.transRate;
    if (s.result.success) docked++;
    if (s.result.success !== inside) bad++;
  }
  check('Capture envelope', 'Randomised sweep: success if and only if all tolerances are met', bad === 0, `${n} random contact states, ${docked} docked, ${n - docked - missed} rejected at contact, ${missed} missed the port, ${bad} inconsistent`);
}

// ------------------------------------------------------------------ 3. physics invariants
{
  const s = new Simulation({ spinDeg: 0, start: { p: [0, 0, 500], wDeg: [20, 5, 40] } });
  const I = new Vector3(...SHIP.inertia);
  const L = () => s.w.clone().multiply(I).applyQuaternion(s.q);
  const E = () => 0.5 * (I.x * s.w.x ** 2 + I.y * s.w.y ** 2 + I.z * s.w.z ** 2);
  const L0 = L(), E0 = E(); let dL = 0, dE = 0;
  for (let i = 0; i < 120 / DT; i++) { s.step(neutralInput()); dL = Math.max(dL, L().sub(L0).length() / L0.length()); dE = Math.max(dE, Math.abs(E() - E0) / E0); }
  check('Physics', 'Torque-free tumble conserves angular momentum and rotational energy (120 s)', dL < 2e-5 && dE < 1e-8, `max |dL|/L = ${dL.toExponential(2)}, max |dE|/E = ${dE.toExponential(2)}`);
}
{
  const s = new Simulation({ spinDeg: 0, start: { p: [10, 20, 500], v: [0.3, -0.2, 0.1] } });
  for (let i = 0; i < 60 / DT; i++) s.step(neutralInput());
  const err = Math.hypot(s.p.x - (10 + 18), s.p.y - (20 - 12), s.p.z - (500 + 6));
  check('Physics', 'Unforced drift is straight and uniform (no hidden damping)', err < 1e-9 && Math.abs(s.v.x - 0.3) < 1e-15, `position error after 60 s = ${err.toExponential(2)} m`);
}
{
  const s = new Simulation({ spinDeg: 0, start: { p: [0, 0, 800] } });
  const m0 = s.mass, inp = neutralInput(); inp.tz = 1;
  for (let i = 0; i < 20 / DT; i++) s.step(inp);
  const ve = SHIP.isp * G0, dvIdeal = ve * Math.log(m0 / s.mass), dv = s.v.length();
  const used = m0 - s.mass, usedIdeal = (SHIP.transForce / ve) * 20;
  check('Physics', 'Translation burn matches the rocket equation', Math.abs(dv - dvIdeal) / dvIdeal < 1e-4 && Math.abs(used - usedIdeal) < 1e-9, `dv = ${f(dv, 5)} m/s vs ${f(dvIdeal, 5)} m/s ideal; propellant ${f(used, 4)} kg vs ${f(usedIdeal, 4)} kg`);
}
{
  const s = new Simulation({ spinDeg: 0, start: { p: [0, 0, 800] } });
  const inp = neutralInput(); inp.rz = 1;
  for (let i = 0; i < 5 / DT; i++) s.step(inp);
  const want = (SHIP.torque[2] / SHIP.inertia[2]) * 5;
  check('Physics', 'Roll thrusters produce w = (tau / I) t with no rotational drag', Math.abs(s.w.z - want) < 1e-9, `roll rate ${f(s.w.z / DEG, 4)} deg/s vs ${f(want / DEG, 4)} deg/s`);
  for (let i = 0; i < 30 / DT; i++) s.step(neutralInput());
  check('Physics', 'Rotation persists after the thrusters stop', Math.abs(s.w.z - want) < 1e-9, `roll rate 30 s later: ${f(s.w.z / DEG, 4)} deg/s`);
}
{
  const s = new Simulation({ spinDeg: 0, fuel: 1, start: { p: [0, 0, 800] } });
  const inp = neutralInput(); inp.tx = 1; inp.rz = 1;
  for (let i = 0; i < 10 / DT; i++) s.step(inp);
  const v1 = s.v.length(), w1 = s.w.z;
  for (let i = 0; i < 5 / DT; i++) s.step(inp);
  check('Physics', 'Empty tanks: thrusters stop responding', s.fuel === 0 && s.v.length() === v1 && s.w.z === w1, `fuel ${s.fuel} kg, velocity unchanged with full stick held`);
}
{
  const s = new Simulation({ spinDeg: 0, cw: true, debris: [], start: { p: [0, 50, 60] } });
  const T = 300; for (let i = 0; i < T / DT; i++) s.step(neutralInput());
  const n = MEAN_MOTION, Y = (4 - 3 * Math.cos(n * T)) * 50, Z = 60 + 6 * (Math.sin(n * T) - n * T) * 50;
  const err = Math.hypot(s.p.y - Y, s.p.z - Z);
  check('Physics', 'Optional orbital mode reproduces the Clohessy-Wiltshire drift solution', err < 5e-3, `after ${T} s: sim (${f(s.p.y)}, ${f(s.p.z)}) m vs analytic (${f(Y)}, ${f(Z)}) m, error ${err.toExponential(2)} m`);
}
{
  const s = new Simulation({ spinDeg: 0, start: { p: [0, 0, 800], wDeg: [3, -2, 0] } });
  const inp = neutralInput(); inp.damp = true;
  for (let i = 0; i < 15 / DT; i++) s.step(inp);
  check('Physics', 'Rate-damping assist nulls pitch/yaw using propellant, not friction', Math.hypot(s.w.x, s.w.y) < 2e-4 && s.fuel < s.fuelStart, `residual ${f(Math.hypot(s.w.x, s.w.y) / DEG, 4)} deg/s, propellant spent ${f(s.fuelStart - s.fuel, 3)} kg`);
}

// ------------------------------------------------------------------ 4. collision geometry
{
  const a = stationSdf(0, 0, 0).dist, b = stationSdf(25.2, 0, -2).dist, c = stationSdf(22 * Math.cos(-0.6), 22 * Math.sin(-0.6), -2).dist, d = stationSdf(0, 0, 12.5).dist;
  check('Collision', 'Signed distances: inside hub < 0, 1 m outside ring = 1, torn ring gap is open, 0.5 m off port face = 0.5', a < 0 && Math.abs(b - 1) < 1e-9 && c > 5 && Math.abs(d - 0.5) < 1e-9, `${f(a)}, ${f(b)}, ${f(c)}, ${f(d)}`);
  // ship parked where a spoke will sweep through it
  const s = new Simulation({ spinDeg: 6, start: { p: [12, -14, -2] } });
  run(s, 120);
  check('Collision', 'Rotating station structure sweeps into a stationary ship', s.result && s.result.code === 'COLLISION', s.result ? `${s.result.code} with ${s.result.part} at t=${f(s.t, 1)} s` : 'no collision');
  const s2 = new Simulation({ spinDeg: 6, start: { p: [0, 0, 40], v: [0, 0, 0] } });
  run(s2, 60);
  check('Collision', 'A ship holding station on the approach axis is never flagged', !s2.result && !s2.tel.warnCollision, `clearance ${f(s2.tel.clearance, 2)} m after 60 s`);
}


// ------------------------------------------------------------------ 5. keyboard-only flight
// A "key pilot" restricted to what the keyboard can produce: each axis is -1, 0 or +1 (or 20 % in
// fine mode), decisions change at most every 50 ms, rate damping on. It steers from the same
// cues the HUD shows the player (body-frame port bearing, drift, spin difference, roll index).
function keyPilot(sim, st) {
  const t = sim.tel, i = neutralInput(); i.damp = true;
  if (sim.phase !== PHASE.FREE) { i.lock = sim.phase === PHASE.READY; return i; }
  if (sim.stepCount % 6 !== 0) return st.last || i;
  const sg = (x, db) => (x > db ? 1 : x < -db ? -1 : 0);
  const fine = t.range < 12, k = fine ? 0.2 : 1;
  // roll: match the spin, then walk the index marks together
  const dr = t.rollRateDiff;
  if (Math.abs(dr) > 1.0 * DEG) i.rz = -Math.sign(dr) * (Math.abs(dr) > 4 * DEG ? 1 : 0.2);
  else { const want = Math.max(-0.8 * DEG, Math.min(0.8 * DEG, -0.3 * t.rollErr)); i.rz = sg(want - dr, 0.12 * DEG) * 0.2; }
  // pitch / yaw: bring the amber X to the centre
  const av = t.attVecBody;
  i.rx = sg(Math.max(-2 * DEG, Math.min(2 * DEG, 0.4 * av.y)) - sim.w.x, 0.15 * DEG) * (Math.abs(av.y) > 0.1 ? 1 : 0.2);
  i.ry = sg(Math.max(-2 * DEG, Math.min(2 * DEG, -0.4 * av.x)) - sim.w.y, 0.15 * DEG) * (Math.abs(av.x) > 0.1 ? 1 : 0.2);
  // translation in body axes: chase the port ring, then cancel the drift line
  const e = t.toPortBody, v = t.velBody, lim = fine ? 0.25 : 1.0, db = fine ? 0.012 : 0.05;
  i.tx = sg(Math.max(-lim, Math.min(lim, 0.25 * e.x)) - v.x, db) * k;
  i.ty = sg(Math.max(-lim, Math.min(lim, 0.25 * e.y)) - v.y, db) * k;
  let vc = Math.min(1.0, 0.1 + 0.06 * Math.max(0, t.gap - 3));
  if (t.gap < 6 && !t.ready && !st.go) vc = Math.max(-0.2, Math.min(0.2, (t.gap - 3) * 0.2));
  if (t.gap < 6 && t.checks.lateral && t.checks.attitude && t.checks.rollIndex && t.checks.transRate && t.lateralRate < 0.05) st.go = true;
  if (st.go && !(t.checks.lateral && t.checks.rollRate)) st.go = false;
  i.tz = sg(vc - t.closing, fine ? 0.012 : 0.05) * k;
  st.last = i; return i;
}
for (const [name, cfg] of [['non-rotating station', { spinDeg: 0, start: { p: [3, -2, 45], v: [0, 0, -0.25], eulerDeg: [2, -3, 0] } }], ['6 deg/s station with initial drift and tumble', { spinDeg: 6, start: { p: [14, -9, 150], v: [-0.25, 0.18, -0.9], eulerDeg: [5, -7, 12], wDeg: [0.5, -0.4, 0.3] } }], ['18 deg/s station', { spinDeg: 18, start: { p: [-22, 14, 190], v: [0.35, -0.22, -1.3], eulerDeg: [-8, 10, -30], wDeg: [-1.2, 0.9, 1.5] } }], ['60 deg/s (10 rpm) station', { spinDeg: 60, start: { p: [18, 20, 220], v: [-0.3, -0.35, -1.6], eulerDeg: [10, 8, 45], wDeg: [1.5, -1.5, -2] } }]]) {
  const s = new Simulation(cfg), st = {};
  while (!s.done && s.t < 1500) s.step(keyPilot(s, st));
  const r = s.result || { code: 'TIMEOUT(' + s.phase + ')', fuelUsed: s.fuelStart - s.fuel };
  check('Playability', `Keyboard-style digital inputs can complete a docking: ${name}`, r.code === 'DOCKED', `${r.code} at t=${f(s.t, 0)} s, propellant ${f(r.fuelUsed, 1)} kg` + (r.contact ? `, contact closing ${f(r.contact.closing, 2)} m/s` : ` gap ${f(s.tel.gap,2)} lat ${f(s.tel.lateral,2)} att ${f(s.tel.attitudeErr/DEG,1)} roll ${f(s.tel.rollErr/DEG,1)} dr ${f(s.tel.rollRateDiff/DEG,2)}`));
}

// ------------------------------------------------------------------ report
const groups = [...new Set(rows.map((r) => r.group))];
let md = `# Test report\n\nGenerated by \`npm test\` (tests/run-tests.mjs) on ${new Date().toISOString().slice(0, 10)}, Node ${process.version}.\n\n`;
md += `**${rows.length - failures} of ${rows.length} checks passed.**\n\n`;
md += `The suite drives the same \`Simulation\` class the browser build uses, at the same 120 Hz fixed step. The five required scenarios are flown from 60 m out by the guidance script (src/sim/autopilot.js) through the ordinary thruster-input interface; each failure case breaks exactly one part of the guidance.\n\n`;
md += `## Required scenarios\n\n| # | Scenario | What is done | Expected | Observed | Result |\n|---|---|---|---|---|---|\n`;
for (const { T, r, sim } of scenarioRows) md += `| ${T.n} | ${T.name} | ${T.description} | ${T.expect.code} | ${r.code}${r.sub ? ' (' + r.sub + ')' : ''}, t = ${f(sim.t, 1)} s | ${r.code === T.expect.code ? 'PASS' : 'FAIL'} |\n`;
md += `\nContact conditions at the moment the probe reached the capture latches (or at impact):\n\n| # | Closing (m/s) | Lateral offset (m) | Lateral rate (m/s) | Axis tilt (deg) | Roll index (deg) | Spin mismatch (deg/s) | Pitch/yaw rate (deg/s) | Propellant (kg) |\n|---|---|---|---|---|---|---|---|---|\n`;
for (const { T, r, c } of scenarioRows) md += `| ${T.n} | ${f(c.closing)} | ${f(c.lateral)} | ${f(c.lateralRate)} | ${f(c.attitudeErr / DEG, 2)} | ${f(c.rollErr / DEG, 2)} | ${f(c.rollRateDiff / DEG, 2)} | ${f(c.transRate / DEG, 2)} | ${f(r.fuelUsed, 1)} |\n`;
md += `\nLimits: closing ${TOL.closingMax} m/s, lateral offset ${TOL.latOffset} m, lateral rate ${TOL.latRate} m/s, tilt ${TOL.attitude / DEG} deg, roll index ${TOL.rollIndex / DEG} deg, spin mismatch ${TOL.rollRate / DEG} deg/s, pitch/yaw rate ${TOL.transRate / DEG} deg/s. In scenario 3 the roll index is not meaningful because the port is sweeping past the ship.\n`;
for (const g of groups) {
  md += `\n## ${g}\n\n| Check | Result | Detail |\n|---|---|---|\n`;
  for (const r of rows.filter((x) => x.group === g)) md += `| ${r.name} | ${r.pass ? 'PASS' : '**FAIL**'} | ${r.detail} |\n`;
}
const bc = new URL('./browser-checks.md', import.meta.url);
if (existsSync(bc)) md += '\n' + readFileSync(bc, 'utf8');
writeFileSync(new URL('../docs/TEST_REPORT.md', import.meta.url), md);
console.log(`\n${rows.length - failures}/${rows.length} passed`);
process.exit(failures ? 1 : 0);
