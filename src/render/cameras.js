// Camera rig: cockpit plus several external views. Mouse drag steers whichever view is
// active; the wheel zooms. Camera state never feeds back into the simulation.

import * as THREE from 'three';
import { SHIP, STATION } from '../sim/config.js';

export const CAMERAS = [
  { id: 'cockpit', name: 'COCKPIT' },
  { id: 'chase', name: 'CHASE' },
  { id: 'side', name: 'FLY-BY' },
  { id: 'port', name: 'PORT CAM' },
  { id: 'lock', name: 'LATCH CAM' },
];

const PORT = new THREE.Vector3(0, 0, STATION.portZ);
const UP = new THREE.Vector3(0, 1, 0);
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q1 = new THREE.Quaternion(), e1 = new THREE.Euler();

export class CameraRig {
  constructor(camera, el, settings) {
    this.cam = camera; this.settings = settings;
    this.mode = 'cockpit';
    this.autoOrbit = 0;
    this.shakeT = 0; this.kick = 0;
    this.reset();
    let drag = false, lx = 0, ly = 0;
    el.addEventListener('pointerdown', (e) => { drag = true; lx = e.clientX; ly = e.clientY; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointerup', () => { drag = false; });
    el.addEventListener('pointercancel', () => { drag = false; });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const s = 0.004 * this.settings.mouseSens, dx = (e.clientX - lx) * s, dy = (e.clientY - ly) * s * (this.settings.invertMouseY ? -1 : 1);
      lx = e.clientX; ly = e.clientY;
      const st = this.state[this.mode];
      if (this.mode === 'cockpit') { st.yaw = THREE.MathUtils.clamp(st.yaw + dx, -2.0, 2.0); st.pitch = THREE.MathUtils.clamp(st.pitch - dy, -1.2, 1.2); }
      else { st.az -= dx; st.el = THREE.MathUtils.clamp(st.el + dy, -1.45, 1.45); }
    });
    el.addEventListener('dblclick', () => { this.resetMode(this.mode); });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const st = this.state[this.mode], k = Math.exp(e.deltaY * 0.001);
      if (this.mode === 'cockpit') st.fov = THREE.MathUtils.clamp(st.fov * k, 20, 80);
      else st.dist = THREE.MathUtils.clamp(st.dist * k, st.min, st.max);
    }, { passive: false });
  }
  defaults() {
    return {
      cockpit: { yaw: 0, pitch: 0, fov: 62 },
      chase: { az: 0.45, el: 0.28, dist: 24, min: 9, max: 120 },
      side: { az: 1.25, el: 0.16, dist: 1, min: 0.4, max: 3 },
      port: { az: 0.75, el: 0.3, dist: 9, min: 4, max: 40 },
      attract: { az: 0.75, el: 0.2, dist: 82, min: 40, max: 200 },
      lock: { az: 0.85, el: 0.42, dist: 5.0, min: 2.2, max: 12 },
    };
  }
  reset() { this.state = this.defaults(); }
  resetMode(m) { this.state[m] = this.defaults()[m]; }
  set(mode) { if (this.state[mode]) this.mode = mode; }
  next() { const i = CAMERAS.findIndex((c) => c.id === this.mode); this.mode = CAMERAS[(i + 1) % CAMERAS.length].id; return this.mode; }

  update(sim, dt, danger, thrust) {
    const cam = this.cam, st = this.state[this.mode];
    let fov = 55;
    if (this.autoOrbit) st.az += this.autoOrbit * dt;
    const orbit = (target, dist, up) => {
      const ce = Math.cos(st.el);
      cam.position.set(Math.sin(st.az) * ce, Math.sin(st.el), Math.cos(st.az) * ce).multiplyScalar(dist).add(target);
      cam.up.copy(up || UP); cam.lookAt(target);
    };
    if (this.mode === 'cockpit') {
      cam.position.set(0, 0, SHIP.noseZ - 0.08).applyQuaternion(sim.q).add(sim.p);
      cam.quaternion.copy(sim.q).multiply(q1.setFromEuler(e1.set(st.pitch, -st.yaw, 0, 'YXZ')));
      fov = st.fov;
    } else if (this.mode === 'attract') {
      orbit(v1.set(0, 0, 6), st.dist); fov = 50;
    } else if (this.mode === 'chase') {
      orbit(sim.p, st.dist);
    } else if (this.mode === 'side') {
      v1.copy(sim.tel.nose).add(PORT).multiplyScalar(0.5);
      orbit(v1, Math.max(16, sim.tel.range * 0.95 + 14) * st.dist);
      fov = 50;
    } else if (this.mode === 'port') {
      const near = sim.tel.range < 40;
      v1.copy(PORT); if (near) v1.lerp(sim.tel.nose, 0.5);
      v2.copy(PORT); const ce = Math.cos(st.el);
      cam.position.set(Math.sin(st.az) * ce, Math.sin(st.el), Math.cos(st.az) * ce).multiplyScalar(st.dist).add(v2);
      cam.up.copy(UP); cam.lookAt(near ? v1 : sim.tel.nose);
      fov = 60;
    } else if (this.mode === 'lock') {
      // rides with the station, so the hooks stay in frame while the sky wheels past
      const ce = Math.cos(st.el);
      v1.set(Math.sin(st.az) * ce, Math.sin(st.el), Math.cos(st.az) * ce).multiplyScalar(st.dist).add(PORT);
      q1.setFromAxisAngle(v2.set(0, 0, 1), sim.theta);
      cam.position.copy(v1.sub(PORT).applyQuaternion(q1).add(PORT));
      cam.up.set(0, 1, 0).applyQuaternion(q1); cam.lookAt(PORT);
      fov = 48;
    }
    // shake: danger and thruster firing (cosmetic, wall-clock driven)
    this.shakeT += dt; this.kick *= Math.pow(0.03, dt);
    const amp = this.settings.shake * (0.0016 * thrust * (this.mode === 'cockpit' ? 1 : 0.3) + 0.011 * danger * danger + 0.06 * this.kick);
    if (amp > 1e-5) {
      const t = this.shakeT;
      cam.rotateX(amp * (Math.sin(t * 61.3) + Math.sin(t * 37.1 + 1.3)) * 0.5);
      cam.rotateY(amp * (Math.sin(t * 53.7 + 0.7) + Math.sin(t * 29.9 + 2.1)) * 0.5);
      cam.rotateZ(amp * 0.6 * Math.sin(t * 43.3 + 4.0));
    }
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }
}
