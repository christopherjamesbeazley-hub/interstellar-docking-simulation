// HUD: text readouts (DOM) and the docking alignment display (2D canvas).

import { DEG, SHIP } from '../sim/config.js';
import { PHASE } from '../sim/simulation.js';

const $ = (id) => document.getElementById(id);
const PHASE_LABEL = { FREE: 'FREE FLIGHT', SOFT_CAPTURE: 'SOFT CAPTURE', READY_TO_LOCK: 'SEATED: READY FOR HARD LOCK', HARD_LOCKING: 'HARD LOCK IN PROGRESS', DOCKED: 'DOCKED', FAILED: 'ATTEMPT FAILED' };
const C = { c: '#7fe3ff', ok: '#57f29a', warn: '#ffbf47', bad: '#ff5a4f', dim: 'rgba(127,227,255,0.35)' };

export class Hud {
  constructor() {
    this.el = $('hud'); this.ctx = $('reticle').getContext('2d');
    this.rows = {}; document.querySelectorAll('#hud .row[data-k]').forEach((r) => (this.rows[r.dataset.k] = r));
    this.checks = {}; document.querySelectorAll('#checks li').forEach((r) => (this.checks[r.dataset.c] = r));
    this.steps = [...document.querySelectorAll('#steps li')];
    this.n = 0; this.lastWarn = '';
  }
  show(on) { this.el.classList.toggle('hidden', !on); }

  update(sim, ui) {
    this.drawReticle(sim);
    if (this.n++ % 4) return; // text at a quarter of the frame rate
    const t = sim.tel, tol = sim.tol, ph = sim.phase;
    const set = (id, v) => { $(id).textContent = v; };
    const phaseEl = $('phase');
    let label = PHASE_LABEL[ph];
    if (ph === PHASE.FREE) label = t.range > 30 ? 'APPROACH' : t.ready ? 'FINAL: GO FOR CAPTURE' : t.range > 6 ? 'PROXIMITY OPERATIONS' : 'FINAL APPROACH';
    phaseEl.textContent = label;
    phaseEl.className = ph === PHASE.DOCKED ? 'docked' : ph === PHASE.FAILED ? 'failed' : ph !== PHASE.FREE ? 'capture' : '';
    const mm = Math.floor(sim.t / 60), ss = sim.t - mm * 60;
    set('timer', `T+ ${String(mm).padStart(2, '0')}:${ss.toFixed(1).padStart(4, '0')}`);

    set('h-range', t.range < 10 ? t.range.toFixed(2) : t.range.toFixed(1));
    set('h-closing', (t.closing >= 0 ? '+' : '') + t.closing.toFixed(2));
    set('h-lat', t.lateral.toFixed(2));
    set('h-latrate', t.lateralRate.toFixed(2));
    set('h-rel', t.relSpeed.toFixed(2));
    set('h-xy', `${t.toPortBody.x.toFixed(1)} / ${t.toPortBody.y.toFixed(1)}`);
    set('h-att', (t.attitudeErr / DEG).toFixed(1));
    set('h-roll', t.checks.rollRate ? (t.rollErr / DEG).toFixed(1) : '···');
    set('h-rollrate', ((t.rollRateDiff >= 0 ? '+' : '') + (t.rollRateDiff / DEG).toFixed(2)));
    set('h-trans', (t.transRate / DEG).toFixed(2));
    set('h-ang', (t.angRateDiff / DEG).toFixed(2));
    set('h-spin', `${(sim.spin / DEG).toFixed(1)} / ${(t.shipRollRate / DEG).toFixed(1)}`);
    for (const k in this.rows) { this.rows[k].classList.toggle('ok', !!t.checks[k]); this.rows[k].classList.toggle('no', !t.checks[k]); }

    set('h-fuel', sim.fuel.toFixed(1)); set('h-used', (sim.fuelStart - sim.fuel).toFixed(1)); set('h-flow', sim.fuelFlow.toFixed(2));
    const ff = $('fuelfill'); ff.style.width = (100 * sim.fuel) / SHIP.fuelCapacity + '%'; ff.classList.toggle('low', t.warnFuel);

    const captured = ph !== PHASE.FREE && ph !== PHASE.FAILED;
    const rs = $('ready-state');
    rs.textContent = captured ? (ph === PHASE.DOCKED ? 'DOCKED' : 'CAPTURED') : t.ready ? 'READY TO DOCK' : 'NOT READY';
    rs.className = captured || t.ready ? 'yes' : 'no';
    const lim = { closing: `≤ ${tol.closingMax.toFixed(2)} m/s`, lateral: `≤ ${tol.latOffset.toFixed(2)} m`, lateralRate: `≤ ${tol.latRate.toFixed(2)} m/s`, attitude: `≤ ${(tol.attitude / DEG).toFixed(1)}°`, rollRate: `≤ ${(tol.rollRate / DEG).toFixed(1)}°/s`, rollIndex: `≤ ${(tol.rollIndex / DEG).toFixed(1)}°`, transRate: `≤ ${(tol.transRate / DEG).toFixed(1)}°/s` };
    for (const k in this.checks) { this.checks[k].classList.toggle('ok', captured || !!t.checks[k]); this.checks[k].lastElementChild.textContent = lim[k]; }

    // mission steps
    const done = [t.range < 30 || captured, (t.lateralRate < 0.1 && t.lateral < 1.5 && t.range < 40) || captured, t.checks.rollRate || captured, (t.checks.attitude && t.checks.rollIndex && t.checks.lateral) || captured, captured, ph === PHASE.DOCKED];
    let now = done.findIndex((d) => !d);
    this.steps.forEach((li, i) => { li.classList.toggle('done', done[i]); li.classList.toggle('now', i === now); });

    // warnings
    let w = '';
    if (ph === PHASE.FREE) {
      if (t.warnCollision) w += `<span class="w-red">COLLISION WARNING${t.nearest ? ' · ' + t.nearest.replace(/^(the|a) /, '').toUpperCase() : ''}</span>`;
      if (t.warnClosure) w += '<span class="w-red">CLOSURE RATE HIGH · BRAKE</span>';
      if (sim.fuel <= 0) w += '<span class="w-red">PROPELLANT EXHAUSTED</span>';
      else if (t.warnFuel) w += '<span class="w-amber">PROPELLANT LOW</span>';
    }
    if (w !== this.lastWarn) { $('warn').innerHTML = w; this.lastWarn = w; }

    $('m-cam').textContent = ui.camName; $('m-cam').classList.add('on');
    $('m-damp').classList.toggle('on', ui.damp); $('m-fine').classList.toggle('on', ui.fine);
    $('m-auto').classList.toggle('hidden', !ui.auto);
    const pr = $('prompt');
    pr.textContent = ui.prompt || ''; pr.classList.toggle('pulse', !!ui.pulse);
    $('hint').textContent = ui.hint || '';
  }

  drawReticle(sim) {
    const g = this.ctx, S = 520, c = S / 2, R = 200, t = sim.tel, tol = sim.tol;
    g.clearRect(0, 0, S, S);
    g.lineWidth = 2; g.font = '600 15px Consolas, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const free = sim.phase === PHASE.FREE;

    // --- roll ring: fixed ship marks (inside) against the station's three index marks (outside)
    const rollOk = t.checks.rollIndex;
    g.strokeStyle = C.dim; g.beginPath(); g.arc(c, c, R + 18, 0, Math.PI * 2); g.stroke();
    for (let k = 0; k < 3; k++) {
      const a = -Math.PI / 2 + (k * 2 * Math.PI) / 3;
      g.strokeStyle = '#ffd24a'; g.lineWidth = 4; g.beginPath(); g.moveTo(c + Math.cos(a) * (R + 4), c + Math.sin(a) * (R + 4)); g.lineTo(c + Math.cos(a) * (R + 17), c + Math.sin(a) * (R + 17)); g.stroke();
      // station mark: appears rotated by -(rollErr) on screen (counter-clockwise positive)
      const b = a + t.rollErr;
      g.fillStyle = rollOk ? C.ok : C.c; g.beginPath();
      g.moveTo(c + Math.cos(b) * (R + 20), c + Math.sin(b) * (R + 20));
      g.lineTo(c + Math.cos(b - 0.045) * (R + 40), c + Math.sin(b - 0.045) * (R + 40));
      g.lineTo(c + Math.cos(b + 0.045) * (R + 40), c + Math.sin(b + 0.045) * (R + 40)); g.closePath(); g.fill();
    }
    g.lineWidth = 2;
    // spin-rate difference: arc arrow at the top
    const dr = t.rollRateDiff / DEG;
    if (Math.abs(dr) > 0.05 && free) {
      const len = Math.min(1.0, Math.abs(dr) / 12) * 0.9 + 0.06, dir = dr > 0 ? 1 : -1; // ship faster CCW than station -> station appears to drift clockwise
      g.strokeStyle = t.checks.rollRate ? C.ok : C.warn; g.lineWidth = 3; g.beginPath();
      g.arc(c, c, R + 50, -Math.PI / 2, -Math.PI / 2 + dir * len, dir < 0); g.stroke();
      const e = -Math.PI / 2 + dir * len, ex = c + Math.cos(e) * (R + 50), ey = c + Math.sin(e) * (R + 50);
      g.fillStyle = g.strokeStyle; g.beginPath(); g.arc(ex, ey, 5, 0, Math.PI * 2); g.fill(); g.lineWidth = 2;
    }

    // --- translation cue: where the port is relative to the boresight, metres, auto-ranging scale
    const range = t.range;
    const scale = range > 60 ? 20 : range > 20 ? 8 : range > 6 ? 2 : 0.5; // metres at full radius
    g.strokeStyle = C.dim; g.beginPath(); g.arc(c, c, R, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(c, c, R / 2, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(c - R, c); g.lineTo(c - 24, c); g.moveTo(c + 24, c); g.lineTo(c + R, c); g.moveTo(c, c - R); g.lineTo(c, c - 24); g.moveTo(c, c + 24); g.lineTo(c, c + R); g.stroke();
    g.fillStyle = C.c; g.fillText(`±${scale} m`, c + R * 0.72, c + R * 0.78);
    // capture tolerance circle
    const tr = (tol.latOffset / scale) * R;
    if (tr > 6) { g.strokeStyle = t.checks.lateral ? C.ok : C.dim; g.setLineDash([5, 5]); g.beginPath(); g.arc(c, c, tr, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
    let px = (t.toPortBody.x / scale) * R, py = (-t.toPortBody.y / scale) * R;
    const pm = Math.hypot(px, py), clip = pm > R;
    if (clip) { px *= R / pm; py *= R / pm; }
    const latOk = t.checks.lateral;
    g.strokeStyle = latOk ? C.ok : C.c; g.lineWidth = 3;
    g.beginPath(); g.arc(c + px, c + py, clip ? 7 : 14, 0, Math.PI * 2); g.stroke();
    if (!clip) { g.beginPath(); g.moveTo(c + px - 24, c + py); g.lineTo(c + px - 14, c + py); g.moveTo(c + px + 14, c + py); g.lineTo(c + px + 24, c + py); g.moveTo(c + px, c + py - 24); g.lineTo(c + px, c + py - 14); g.moveTo(c + px, c + py + 14); g.lineTo(c + px, c + py + 24); g.stroke(); }
    // drift vector: how the port will move across the display over the next 10 s
    const vx = (-t.velBody.x * 10 / scale) * R, vy = (t.velBody.y * 10 / scale) * R;
    if (Math.hypot(vx, vy) > 4 && free) { g.strokeStyle = t.checks.lateralRate ? C.ok : C.warn; g.lineWidth = 2; g.beginPath(); g.moveTo(c + px, c + py); g.lineTo(c + px + vx, c + py + vy); g.stroke(); }

    // --- attitude cue: direction the ship must point (amber), full radius = 20 deg
    const av = t.attVecBody, ang = Math.atan2(Math.hypot(av.x, av.y), -av.z), am = Math.hypot(av.x, av.y) || 1;
    let ar = (ang / (20 * DEG)) * R; if (ar > R) ar = R;
    const ax = c + (av.x / am) * ar, ay = c - (av.y / am) * ar;
    g.strokeStyle = t.checks.attitude ? C.ok : C.warn; g.lineWidth = 3;
    g.beginPath(); g.moveTo(ax - 13, ay - 13); g.lineTo(ax + 13, ay + 13); g.moveTo(ax + 13, ay - 13); g.lineTo(ax - 13, ay + 13); g.stroke();
    g.lineWidth = 1.5; g.setLineDash([3, 6]); g.beginPath(); g.arc(c, c, (tol.attitude / (20 * DEG)) * R, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);

    // boresight
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(c - 18, c); g.lineTo(c - 6, c); g.moveTo(c + 6, c); g.lineTo(c + 18, c); g.moveTo(c, c - 18); g.lineTo(c, c - 6); g.moveTo(c, c + 6); g.lineTo(c, c + 18); g.stroke();

    // --- closing-rate tape (left)
    const tx = c - R - 46, th = 2 * R * 0.8, ty0 = c + th / 2, vmax = 1.5;
    g.strokeStyle = C.dim; g.lineWidth = 2; g.strokeRect(tx - 5, c - th / 2, 10, th);
    g.fillStyle = 'rgba(87,242,154,0.45)'; const gh = (tol.closingMax / vmax) * th; g.fillRect(tx - 4, ty0 - gh, 8, gh);
    const cv = Math.max(-0.2, Math.min(vmax, t.closing)), cy = ty0 - (cv / vmax) * th;
    g.fillStyle = t.checks.closing ? C.ok : t.closing > tol.closingMax ? C.warn : C.c;
    g.beginPath(); g.moveTo(tx + 7, cy); g.lineTo(tx + 20, cy - 8); g.lineTo(tx + 20, cy + 8); g.closePath(); g.fill();
  }
}
