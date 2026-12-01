// Application shell: game loop, mode switching (menu / flight / replay) and UI wiring.

import { DT, DEG, STATION, SHIP } from './sim/config.js';
import { Simulation, PHASE, neutralInput } from './sim/simulation.js';
import { Autopilot } from './sim/autopilot.js';
import { MISSIONS, TESTS } from './sim/scenarios.js';
import { Recorder, ReplaySource, verifyReplay, validReplay } from './sim/replay.js';
import { World } from './render/world.js';
import { CameraRig, CAMERAS } from './render/cameras.js';
import { Hud } from './ui/hud.js';
import { Input } from './ui/input.js';
import { GameAudio } from './ui/audio.js';
import { VideoExporter, download } from './ui/video.js';
import { loadSettings, saveSettings, ACTIONS, DEFAULT_BINDINGS, keyLabel } from './ui/settings.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['menu', 'tests', 'controls', 'settings', 'pause', 'result'];
const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

class Game {
  constructor() {
    this.settings = loadSettings();
    this.world = new World($('view'), this.settings);
    this.rig = new CameraRig(this.world.camera, $('view'), this.settings);
    this.hud = new Hud();
    this.input = new Input(this.settings);
    this.audio = new GameAudio(this.settings);
    this.video = new VideoExporter();
    this.mode = 'menu'; this.paused = false; this.timeScale = 1; this.acc = 0; this.last = performance.now();
    this.screenStack = [];
    this.hooksDone = 0; this.evIdx = 0; this.silent = false;
    this.lastReplay = null;
    this.buildUI();
    this.attract();
    const q = new URLSearchParams(location.search);
    if (q.get('speed')) this.timeScale = Math.max(0.1, Math.min(16, +q.get('speed') || 1));
    const t = TESTS.find((x) => x.id === q.get('test')), m = MISSIONS.find((x) => x.id === q.get('mission'));
    if (t) this.startFlight(t.cfg, { faults: t.faults, name: `Scenario ${t.n}: ${t.name}` });
    else if (m) this.startMission(m);
    requestAnimationFrame((n) => this.loop(n));
  }

  // ------------------------------------------------------------------ modes
  attract() {
    this.mode = 'menu'; this.paused = false;
    this.sim = new Simulation({ spinDeg: 6, start: { p: [5, 3, 40], eulerDeg: [3, -8, 15] } });
    this.world.setDebris(this.sim.cfg.debris);
    this.autopilot = null; this.source = null; this.recorder = null;
    this.rig.reset(); this.rig.set('attract'); this.rig.autoOrbit = 0.03;
    this.input.enabled = false;
    this.hud.show(false); $('replaybar').classList.add('hidden'); document.body.classList.remove('replaying');
    this.setCamClass(); this.world.setShift(innerWidth > 900 ? 0.2 : 0);
    this.showOnly('menu');
  }

  startMission(m) {
    const s = this.settings;
    this.startFlight({ ...m, tolScale: (m.tolScale || 1) * s.tolScale, cw: s.cw, autoHardLock: s.autoHardLock }, { name: m.name });
  }

  startFlight(cfg, opts = {}) {
    this.sim = new Simulation(cfg);
    this.flight = { cfg: this.sim.cfg, opts };
    this.autopilot = opts.faults ? new Autopilot(opts.faults) : null;
    this.recorder = new Recorder(this.sim.cfg, { name: opts.name || cfg.name || 'Flight', recorded: new Date().toISOString(), pilot: opts.faults ? 'guidance script' : 'player', faults: opts.faults || null });
    this.source = null;
    this.world.setDebris(this.sim.cfg.debris);
    this.mode = 'flight'; this.paused = false; this.acc = 0; this.evIdx = 0; this.hooksDone = 0; this.resultAt = null; this.world.setShift(0);
    this.input.enabled = !this.autopilot; this.input.damp = this.settings.startDamp; this.input.fine = false; this.input.down.clear();
    this.rig.reset(); this.rig.autoOrbit = 0; this.rig.set(this.autopilot ? 'side' : 'cockpit'); this.setCamClass();
    this.hud.show(true); $('replaybar').classList.add('hidden'); document.body.classList.remove('replaying');
    this.showOnly(null);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // so Space/Enter never re-press a menu button
    this.audio.start();
  }

  startReplay(data) {
    if (!validReplay(data)) { this.toast('NOT A VALID REPLAY FILE'); return; }
    this.replay = data; this.lastReplay = data;
    this.sim = new Simulation(data.cfg);
    this.source = new ReplaySource(data); this.autopilot = null; this.recorder = null;
    this.world.setDebris(this.sim.cfg.debris);
    this.world.setShift(0);
    this.mode = 'replay'; this.paused = false; this.rpPlaying = true; this.acc = 0; this.evIdx = 0; this.hooksDone = 0;
    this.input.enabled = false;
    this.rig.reset(); this.rig.autoOrbit = 0; this.rig.set('side'); this.setCamClass();
    this.hud.show(true); this.showOnly(null);
    document.body.classList.add('replaying'); $('replaybar').classList.remove('hidden');
    $('rp-seek').max = data.steps; $('rp-seek').value = 0; $('rp-cam').value = 'side'; $('rp-play').textContent = '❚❚';
    $('rp-name').textContent = (data.meta && data.meta.name) || '';
    const r = data.result, oc = $('rp-outcome');
    oc.textContent = r ? r.title : 'incomplete attempt'; oc.className = r && r.success ? 'ok' : 'bad';
    const v = verifyReplay(data);
    $('rp-verify').textContent = v.exact ? '✓ re-simulation matches the recording exactly' : v.sameOutcome ? `re-simulation deviates ${(v.maxDev * 1000).toFixed(2)} mm (different JS engine); same outcome` : 'warning: re-simulation diverges from the recording on this browser';
    $('rp-note').textContent = this.video.supported ? 'V or the camera list changes the view. “Record video” captures the replay from the start to a video file.' : 'Video capture is not available in this browser. The replay is deterministic, so you can record it with a screen recorder (Windows: Win+Alt+R, macOS: Shift+Cmd+5).';
    this.audio.start();
  }

  seek(step) {
    const data = this.replay; step = Math.max(0, Math.min(data.steps, step | 0));
    if (step < this.sim.stepCount) { this.sim = new Simulation(data.cfg); this.source.reset(); this.evIdx = 0; this.hooksDone = 0; }
    this.silent = true;
    while (this.sim.stepCount < step && this.sim.phase !== PHASE.FAILED) this.sim.step(this.source.update(this.sim));
    this.evIdx = this.sim.events.length; this.silent = false; this.acc = 0;
  }

  // ------------------------------------------------------------------ loop
  loop(now) {
    requestAnimationFrame((n) => this.loop(n));
    const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    if (!this.paused) this.advance(dt);
    const sim = this.sim, tel = sim.tel;
    const live = this.mode !== 'menu';
    this.rig.update(sim, dt, live ? tel.danger : 0, this.world.thrust || 0);
    this.world.sync(sim, this.paused ? 0 : dt, now / 1000, live && this.settings.aids, live && this.rig.mode === 'cockpit');
    this.world.render();
    if (this.video.active) {
      const r = sim.result;
      this.video.frame($('view'), [`PROJECT: DOCKING   T+${sim.t.toFixed(1)} s   range ${tel.range.toFixed(2)} m   closing ${tel.closing.toFixed(2)} m/s   spin diff ${(tel.rollRateDiff / DEG).toFixed(1)} deg/s   ${sim.phase}`, r ? r.title : '']);
    }
    if (live) {
      this.hud.update(sim, this.uiState());
      const alarm = this.paused || sim.phase !== PHASE.FREE ? 0 : tel.warnCollision ? 2 : tel.warnClosure ? 1 : 0;
      this.audio.update(this.paused ? 0 : this.world.thrust || 0, this.silent ? 0 : alarm, dt);
    } else this.audio.update(0, 0, dt);
    if (this.mode === 'replay') {
      $('rp-seek').value = sim.stepCount;
      $('rp-time').textContent = `${fmtT(sim.t)} / ${fmtT(this.replay.steps * DT)}`;
    }
    if (this.mode === 'flight' && this.resultAt && now >= this.resultAt) { this.resultAt = null; this.showResult(); }
  }

  advance(dt) {
    let scale = this.timeScale;
    if (this.mode === 'replay') { if (!this.rpPlaying) return; scale = +$('rp-speed').value; }
    this.acc += dt * scale;
    const max = Math.ceil(12 * Math.max(1, scale)); let n = 0;
    while (this.acc >= DT && n < max) { this.stepOnce(); this.acc -= DT; n++; }
    if (n === max) this.acc = 0; // never spiral: if the machine cannot keep up, simulated time slows instead
  }

  stepOnce() {
    const sim = this.sim;
    if (this.mode === 'flight') {
      if (sim.phase === PHASE.FAILED) return;
      const inp = this.autopilot ? this.autopilot.update(sim) : this.input.frame();
      this.recorder.record(sim, inp);
      sim.step(inp);
      this.recorder.after(sim);
    } else if (this.mode === 'replay') {
      if (sim.stepCount >= this.replay.steps || sim.phase === PHASE.FAILED) { this.replayEnded(); return; }
      sim.step(this.source.update(sim));
    } else {
      sim.step(neutralInput());
      if (sim.done) this.attract();
    }
    this.handleEvents();
  }

  handleEvents() {
    const sim = this.sim, ev = sim.events;
    while (this.evIdx < ev.length) {
      const e = ev[this.evIdx++];
      if (this.silent) continue;
      if (e.type === 'SOFT_CAPTURE') { this.toast('SOFT CAPTURE'); this.audio.thud(0.7); this.rig.kick = 0.25; }
      else if (e.type === 'READY_TO_LOCK') { this.toast('RINGS SEATED'); this.audio.tone(740, 0.12, 0.12, 'sine'); }
      else if (e.type === 'HARD_LOCK_START') { this.toast('HARD LOCK: HOOKS DRIVING'); if (this.settings.cuts) { this.rig.set('lock'); this.setCamClass(); } }
      else if (e.type === 'DOCKED') { this.toast('HARD LOCK COMPLETE'); this.audio.chime(); if (this.mode === 'flight') this.resultAt = performance.now() + 3800; }
      else if (e.type === 'FAIL') {
        this.world.burst(sim.tel.nose); this.audio.crash(); this.rig.kick = 1;
        const f = $('flash'); f.className = e.code === 'COLLISION' ? 'on' : 'on red'; requestAnimationFrame(() => requestAnimationFrame(() => (f.className = e.code === 'COLLISION' ? '' : 'red')));
        this.toast(sim.result.title, 4000);
        if (this.mode === 'flight') this.resultAt = performance.now() + 2400;
      }
    }
    if (sim.phase === PHASE.LOCKING || sim.phase === PHASE.DOCKED) {
      let done = 0; for (let i = 0; i < STATION.hooks; i++) if (sim.hookEngagement(i) >= 1) done++;
      if (done > this.hooksDone && !this.silent) { this.audio.thud(0.45); this.rig.kick = Math.max(this.rig.kick, 0.12); }
      this.hooksDone = done;
    }
  }

  replayEnded() {
    if (!this.rpPlaying) return;
    this.rpPlaying = false; $('rp-play').textContent = '▶';
    const r = this.sim.result || this.replay.result; if (r) $('rp-note').textContent = `Debrief: ${r.detail}`;
    if (this.video.active) this.stopVideo();
  }

  // ------------------------------------------------------------------ HUD state
  uiState() {
    const sim = this.sim, t = sim.tel, b = this.settings.bindings, k = (a) => keyLabel(b[a][0]);
    const ui = { camName: (CAMERAS.find((c) => c.id === this.rig.mode) || {}).name, damp: this.input.damp, fine: this.input.fine, auto: !!this.autopilot, prompt: '', pulse: false, hint: '' };
    if (this.mode === 'replay') { ui.damp = this.source.cur.damp; ui.fine = false; ui.hint = 'Replay: re-simulated from the recorded inputs.'; }
    const ph = sim.phase;
    if (ph === PHASE.SOFT) ui.prompt = 'SOFT CAPTURE · ATTENUATING RESIDUAL MOTION';
    else if (ph === PHASE.READY) { ui.prompt = sim.cfg.autoHardLock || this.mode !== 'flight' || this.autopilot ? 'RINGS SEATED' : `PRESS ${k('lock')} TO ENGAGE HARD LOCK`; ui.pulse = true; }
    else if (ph === PHASE.LOCKING) ui.prompt = `HOOKS ENGAGED ${this.hooksDone} / ${STATION.hooks}`;
    else if (ph === PHASE.DOCKED) ui.prompt = 'HARD LOCK COMPLETE';
    if (this.mode === 'flight' && ph === PHASE.FREE) {
      if (this.autopilot) ui.hint = `Guidance script demonstration. ${k('camera')} changes camera; ${k('pause')} for the menu.`;
      else if (t.ready) { ui.prompt = 'GO FOR CAPTURE'; ui.hint = `Ease forward with ${k('forward')}. Contact below ${sim.tol.closingMax.toFixed(2)} m/s.`; }
      else if (t.range > 30) ui.hint = `${k('forward')}/${k('backward')} thrust forward/back. Nothing slows you down but your own thrusters: brake early.`;
      else if (!(t.lateralRate < 0.1 && t.lateral < 1.5)) ui.hint = `Steer the ring onto the crosshair with ${k('left')}/${k('right')} and ${k('up')}/${k('down')}, then cancel the drift line.`;
      else if (!t.checks.rollRate) ui.hint = `Hold ${t.rollRateDiff < 0 ? k('rollLeft') : k('rollRight')} until “Spin rate Δ” reads zero. The station will appear to stop turning.`;
      else if (!t.checks.attitude) ui.hint = 'Use the arrow keys to bring the amber X to the centre.';
      else if (!t.checks.rollIndex) ui.hint = `Tap ${k('rollLeft')}/${k('rollRight')} to walk the triangles onto the yellow marks, then cancel the tap.`;
      else if (!t.checks.lateral) ui.hint = 'Fine lateral corrections: bring the ring inside the dashed circle.';
      else ui.hint = `${k('fine')} toggles fine control for the last metre.`;
    }
    return ui;
  }

  // ------------------------------------------------------------------ UI helpers
  toast(msg, ms = 2600) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(this.toastT); this.toastT = setTimeout(() => t.classList.remove('on'), ms); }
  setCamClass() { document.body.classList.toggle('cam-cockpit', this.rig.mode === 'cockpit' && this.mode !== 'menu'); if (this.mode === 'replay') $('rp-cam').value = this.rig.mode; }
  showOnly(id) { for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id); this.screenStack = id ? [id] : []; }
  open(id) { for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id); this.screenStack.push(id); if (id === 'controls') this.renderBindings(); }
  close() { this.screenStack.pop(); const id = this.screenStack[this.screenStack.length - 1] || null; for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id); }

  pause(on) {
    if (this.mode !== 'flight' || this.sim.done) return;
    this.paused = on; this.input.down.clear();
    if (on) this.showOnly('pause'); else this.showOnly(null);
  }

  showResult() {
    const r = this.sim.result; if (!r) return;
    const b = $('r-badge'); b.textContent = r.success ? 'SUCCESS' : 'FAILURE'; b.className = r.success ? 'ok' : 'bad';
    $('r-title').textContent = r.title; $('r-detail').textContent = r.detail;
    const c = r.contact, tol = r.tol, bad = new Set(r.violations.map((v) => v.key));
    const rows = [
      ['Closing speed', c.closing, tol.closingMax, 'm/s', 1, 'closing'], ['Lateral offset', c.lateral, tol.latOffset, 'm', 1, 'lateral'], ['Lateral speed', c.lateralRate, tol.latRate, 'm/s', 1, 'lateralRate'],
      ['Axis alignment error', c.attitudeErr, tol.attitude, '°', DEG, 'attitudeErr'], ['Spin-rate mismatch', Math.abs(c.rollRateDiff), tol.rollRate, '°/s', DEG, 'rollRateDiff'],
      ['Roll index error', Math.abs(c.rollErr), tol.rollIndex, '°', DEG, 'rollErr'], ['Pitch/yaw rate', c.transRate, tol.transRate, '°/s', DEG, 'transRate'],
    ];
    const atContact = r.code !== 'COLLISION' && r.code !== 'OUT_OF_RANGE' && r.code !== 'PROPELLANT_EXHAUSTED';
    let h = `<tr><th>${atContact ? 'At probe contact' : 'At the end of the attempt'}</th><th>Measured</th><th>Limit</th></tr>`;
    for (const [n, v, l, u, d, key] of rows) {
      const na = key === 'rollErr' && Math.abs(c.rollRateDiff) > tol.rollRate;
      const cls = !atContact ? '' : bad.has(key) ? 'bad' : 'ok';
      h += `<tr><td>${n}</td><td class="${cls}">${na ? 'n/a (port sweeping)' : (v / d).toFixed(2) + ' ' + u}</td><td>${(l / d).toFixed(2)} ${u}</td></tr>`;
    }
    $('r-table').innerHTML = h;
    $('r-stats').textContent = `Elapsed ${fmtT(r.t)}  ·  propellant used ${r.fuelUsed.toFixed(1)} kg of ${SHIP.fuelCapacity} kg  ·  station spin ${this.sim.cfg.spinDeg} °/s`;
    this.lastReplay = this.recorder.data;
    this.showOnly('result');
  }

  saveReplay(data) {
    if (!data) return;
    const name = `docking-replay-${(data.meta && data.meta.recorded ? data.meta.recorded : new Date().toISOString()).replace(/[:.]/g, '-').slice(0, 19)}.json`;
    download(new Blob([JSON.stringify(data)], { type: 'application/json' }), name);
  }
  async stopVideo() { await this.video.stop('docking-replay'); $('rp-rec').classList.remove('on'); $('rp-rec').textContent = '● Record video'; this.toast('VIDEO SAVED TO DOWNLOADS'); }

  renderBindings() {
    const box = $('bindings'); box.innerHTML = '';
    for (const [id, label] of ACTIONS) {
      const row = document.createElement('div'); row.className = 'bind'; row.innerHTML = `<span>${label}</span>`;
      for (const slot of [0, 1]) {
        const btn = document.createElement('button'); btn.textContent = keyLabel(this.settings.bindings[id][slot]);
        btn.onclick = () => {
          btn.classList.add('listen'); btn.textContent = 'press…';
          this.input.capture = (code) => {
            const b = this.settings.bindings;
            if (code === 'Delete' || code === 'Backspace') b[id][slot] = '';
            else if (code !== 'Escape') { for (const k in b) for (const s of [0, 1]) if (b[k][s] === code) b[k][s] = ''; b[id][slot] = code; }
            saveSettings(this.settings); this.renderBindings();
          };
        };
        row.appendChild(btn);
      }
      box.appendChild(row);
    }
  }

  buildUI() {
    const s = this.settings;
    // missions
    const box = $('missions');
    for (const m of MISSIONS) {
      const b = document.createElement('button');
      b.innerHTML = `<b>${m.name}</b><small>${m.spinDeg} °/s (${(m.spinDeg / 6).toFixed(m.spinDeg % 6 ? 1 : 0)} rpm) · from ${Math.round(Math.hypot(...m.start.p))} m</small><span>${m.blurb}</span>`;
      b.onclick = () => this.startMission(m); box.appendChild(b);
    }
    const cs = $('c-spin'), cr = $('c-range');
    cs.oninput = () => ($('c-spin-o').textContent = `${cs.value} °/s`); cr.oninput = () => ($('c-range-o').textContent = `${cr.value} m`);
    $('c-go').onclick = () => { const R = +cr.value; this.startMission({ id: 'custom', name: `CUSTOM ${cs.value} °/s`, spinDeg: +cs.value, tolScale: 1, start: { p: [0.09 * R, -0.06 * R, R], v: [-0.0015 * R, 0.001 * R, -Math.min(1.4, 0.2 + R * 0.005)], eulerDeg: [4, -6, 10], wDeg: [0.4, -0.3, 0.2] } }); };
    // verification scenarios
    const tl = $('testlist');
    for (const T of TESTS) {
      const d = document.createElement('div'); d.className = 'test';
      d.innerHTML = `<b>${T.n}. ${T.name}</b><span>${T.description}</span><em>expected outcome: ${T.expect.code.replace(/_/g, ' ')}</em>`;
      const b = document.createElement('button'); b.textContent = 'Watch'; b.onclick = () => this.startFlight(T.cfg, { faults: T.faults, name: `Scenario ${T.n}: ${T.name}` });
      d.appendChild(b); tl.appendChild(d);
    }
    document.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => this.open(b.dataset.open)));
    document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => this.close()));
    $('bind-reset').onclick = () => { s.bindings = JSON.parse(JSON.stringify(DEFAULT_BINDINGS)); saveSettings(s); this.renderBindings(); };
    // settings
    const bindSel = (id, key, parse) => { const el = $(id); el.value = typeof s[key] === 'boolean' ? (s[key] ? '1' : '0') : String(s[key]); el.onchange = el.oninput = () => { s[key] = parse(el.value); saveSettings(s); }; };
    const bool = (v) => v === '1';
    bindSel('s-tol', 'tolScale', Number); bindSel('s-autolock', 'autoHardLock', bool); bindSel('s-cw', 'cw', bool); bindSel('s-damp', 'startDamp', bool);
    bindSel('s-aids', 'aids', bool); bindSel('s-cuts', 'cuts', bool); bindSel('s-invp', 'invertPitch', bool); bindSel('s-invm', 'invertMouseY', bool);
    bindSel('s-sens', 'mouseSens', Number); bindSel('s-shake', 'shake', Number); bindSel('s-vol', 'volume', Number); bindSel('s-quality', 'quality', String);
    // pause / result
    $('pz-resume').onclick = () => this.pause(false);
    $('pz-restart').onclick = $('r-retry').onclick = () => this.startFlight(this.flight.cfg, this.flight.opts);
    $('pz-menu').onclick = $('r-menu').onclick = () => this.attract();
    $('r-replay').onclick = () => this.startReplay(this.lastReplay);
    $('r-save').onclick = () => this.saveReplay(this.lastReplay);
    // replay bar
    for (const c of CAMERAS) { const o = document.createElement('option'); o.value = c.id; o.textContent = c.name; $('rp-cam').appendChild(o); }
    $('rp-cam').onchange = () => { this.rig.set($('rp-cam').value); this.setCamClass(); };
    $('rp-play').onclick = () => { if (!this.rpPlaying && this.sim.stepCount >= this.replay.steps) this.seek(0); this.rpPlaying = !this.rpPlaying; $('rp-play').textContent = this.rpPlaying ? '❚❚' : '▶'; };
    $('rp-restart').onclick = () => { this.seek(0); this.rpPlaying = true; $('rp-play').textContent = '❚❚'; };
    $('rp-seek').oninput = () => this.seek(+$('rp-seek').value);
    $('rp-save').onclick = () => this.saveReplay(this.replay);
    $('rp-exit').onclick = () => { if (this.video.active) this.stopVideo(); this.attract(); };
    $('rp-fly').onclick = () => { if (this.video.active) this.stopVideo(); this.startFlight(this.replay.cfg, { name: (this.replay.meta && this.replay.meta.name) || 'Flight' }); };
    $('rp-rec').onclick = () => {
      if (!this.video.supported) { this.toast('VIDEO CAPTURE NOT AVAILABLE IN THIS BROWSER'); return; }
      if (this.video.active) { this.stopVideo(); return; }
      this.seek(0); this.rpPlaying = true; $('rp-play').textContent = '❚❚';
      this.video.start($('view')); $('rp-rec').classList.add('on'); $('rp-rec').textContent = '■ Stop & save';
    };
    const fs = () => {
      if (document.fullscreenElement) { document.exitFullscreen(); return; }
      const p = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
      // In Chromium fullscreen the Keyboard Lock API lets the game receive Ctrl+W etc. instead of the browser.
      if (p && p.then) p.then(() => navigator.keyboard && navigator.keyboard.lock && navigator.keyboard.lock().catch(() => {})).catch(() => {});
    };
    document.querySelectorAll('.fs-btn').forEach((b) => (b.onclick = fs));
    $('load-replay').onclick = () => $('replay-file').click();
    $('replay-file').onchange = (e) => {
      const f = e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => { let d = null; try { d = JSON.parse(rd.result); } catch (err) { d = null; } this.startReplay(d); };
      rd.readAsText(f); e.target.value = '';
    };
    // actions from the keyboard
    this.input.onAction = (a) => {
      if (a === 'pause') {
        if (this.mode === 'flight' && !this.sim.done) { if (this.screenStack.length > 1) this.close(); else this.pause(!this.paused); }
        else if (this.mode === 'replay') $('rp-play').onclick();
        else if (this.screenStack.length > 1) this.close();
        return;
      }
      if (this.mode === 'menu' || this.paused) return;
      if (a === 'camera') { this.rig.next(); this.setCamClass(); }
      else if (a === 'aids') { this.settings.aids = !this.settings.aids; saveSettings(this.settings); this.toast(this.settings.aids ? 'DOCKING AIDS ON' : 'DOCKING AIDS OFF', 1200); }
      else if (this.mode === 'flight' && !this.autopilot) {
        if (a === 'damp') { this.input.damp = !this.input.damp; this.toast(this.input.damp ? 'RATE DAMPING ON' : 'RATE DAMPING OFF', 1200); }
        else if (a === 'fine') { this.input.fine = !this.input.fine; this.toast(this.input.fine ? 'FINE CONTROL 20 %' : 'FULL AUTHORITY', 1200); }
      }
    };
    addEventListener('keydown', (e) => {
      if (this.mode === 'menu' || this.input.capture) return;
      const m = /^Digit([1-5])$/.exec(e.code); if (m) { this.rig.set(CAMERAS[+m[1] - 1].id); this.setCamClass(); }
    });
    addEventListener('beforeunload', (e) => { if (this.mode === 'flight' && !this.sim.done && !this.autopilot && this.sim.t > 3) { e.preventDefault(); e.returnValue = ''; } });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.mode === 'flight' && !this.autopilot) this.pause(true); });
  }
}

window.__docking = new Game();
