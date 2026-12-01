// Scene assembly and per-frame synchronisation of the visuals with the simulation state.
// Two scenes are rendered: a far "sky" scene in kilometres (planet, sun, stars) and the
// near scene in metres (station, ship). Both share the camera orientation.

import * as THREE from 'three';
import { SHIP, STATION, DEG } from '../sim/config.js';
import { PHASE } from '../sim/simulation.js';
import { buildStation, buildShip, buildDebris } from './models.js';

const SUN_DIR = new THREE.Vector3(0.48, 0.42, 0.77).normalize();
const PLANET_R = 6371, ALT = 420;

const NOISE = /* glsl */ `
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < OCT; i++){ s += a * vnoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
`;

function makePlanet(quality) {
  const mat = new THREE.ShaderMaterial({
    defines: { OCT: quality === 'low' ? 4 : 7 },
    uniforms: { uSun: { value: SUN_DIR }, uSpin: { value: 0 }, uCloud: { value: 0 } },
    vertexShader: /* glsl */ `varying vec3 vDir; varying vec3 vWorld; void main(){ vDir = normalize(position); vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun; uniform float uSpin; uniform float uCloud; varying vec3 vDir; varying vec3 vWorld;
      ${NOISE}
      void main(){
        vec3 n = normalize(vDir);
        float c = cos(uSpin), s = sin(uSpin);
        vec3 p = vec3(n.x, c * n.y - s * n.z, s * n.y + c * n.z);            // surface slides beneath the orbit
        float h = fbm(p * 4.5 + 0.6 * vec3(fbm(p * 9.0), fbm(p * 9.0 + 4.1), fbm(p * 9.0 + 8.3)));
        float land = smoothstep(0.50, 0.53, h);
        vec3 ocean = mix(vec3(0.005, 0.03, 0.10), vec3(0.02, 0.17, 0.24), smoothstep(0.30, 0.52, h));
        vec3 ground = mix(vec3(0.10, 0.16, 0.07), vec3(0.36, 0.27, 0.15), smoothstep(0.54, 0.68, h));
        ground = mix(ground, vec3(0.75, 0.74, 0.72), smoothstep(0.70, 0.78, h));
        vec3 col = mix(ocean, ground, land);
        float ice = smoothstep(0.80, 0.90, abs(p.x) + 0.08 * fbm(p * 12.0));
        col = mix(col, vec3(0.86, 0.9, 0.95), ice);
        vec3 pc = p * 9.0 + vec3(uCloud, 0.0, uCloud * 0.6);
        float cl = fbm(pc + 0.9 * vec3(fbm(pc * 2.0 + 2.0), fbm(pc * 2.0 + 7.0), 0.0));
        float clouds = smoothstep(0.50, 0.66, cl);
        float ndl = dot(n, uSun);
        float day = smoothstep(-0.12, 0.30, ndl);
        vec3 v = normalize(cameraPosition - vWorld);
        float spec = pow(max(dot(reflect(-uSun, n), v), 0.0), 60.0) * (1.0 - land) * (1.0 - clouds);
        col = mix(col, vec3(1.0), clouds * 0.95);
        col = col * (0.03 + 1.25 * day * max(ndl, 0.0)) + vec3(1.0, 0.92, 0.8) * spec * 0.7 * day;
        float rim = pow(1.0 - max(dot(n, v), 0.0), 5.0);
        col += vec3(0.06, 0.13, 0.30) * day * (0.05 + 0.3 * (1.0 - max(dot(n, v), 0.0)));   // in-scattered haze
        col = mix(col, vec3(0.30, 0.55, 1.0) * (0.12 + day), rim * 0.8);
        col += vec3(1.0, 0.45, 0.2) * smoothstep(0.1, 0.0, abs(ndl)) * rim * 0.25;     // warm terminator
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const planet = new THREE.Mesh(new THREE.SphereGeometry(PLANET_R, 384, 192), mat);
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(PLANET_R + 90, 192, 96), new THREE.ShaderMaterial({
    uniforms: { uSun: { value: SUN_DIR } }, side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vWorld; void main(){ vN = normalize(position); vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `uniform vec3 uSun; varying vec3 vN; varying vec3 vWorld;
      void main(){ vec3 v = normalize(cameraPosition - vWorld); float d = max(dot(-vN, v), 0.0);
        float a = pow(1.0 - d, 5.0) * 0.0 + smoothstep(0.0, 0.16, d) * pow(1.0 - d, 6.0);
        float day = smoothstep(-0.25, 0.25, dot(vN, uSun));
        gl_FragColor = vec4(vec3(0.3, 0.55, 1.0) * a * (0.08 + day) * 2.2, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  const g = new THREE.Group(); g.add(planet, atmo); g.position.set(0, -(PLANET_R + ALT), 0);
  return { group: g, mat };
}

function makeStars() {
  let seed = 4242; const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const n = 5200, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z);
    pos.set([s * Math.cos(a) * 30000, z * 30000, s * Math.sin(a) * 30000], i * 3);
    const b = Math.pow(r(), 3.2) * 0.9 + 0.12, t = r();
    col.set([b * (0.8 + 0.2 * t), b * 0.9, b * (1.0 - 0.25 * t)], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.7, sizeAttenuation: false, vertexColors: true, depthWrite: false }));
}

function makeSun() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.06, 'rgba(255,250,235,1)'); gr.addColorStop(0.12, 'rgba(255,225,170,0.45)'); gr.addColorStop(0.4, 'rgba(255,190,120,0.08)'); gr.addColorStop(1, 'rgba(255,180,100,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true }));
  s.scale.set(9000, 9000, 1); s.position.copy(SUN_DIR).multiplyScalar(28000);
  return s;
}

export class World {
  constructor(canvas, settings) {
    this.settings = settings;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = settings.quality !== 'low'; r.shadowMap.type = THREE.PCFShadowMap;
    r.autoClear = false;

    this.camera = new THREE.PerspectiveCamera(60, 1, 0.08, 6000);
    this.skyCam = new THREE.PerspectiveCamera(60, 1, 20, 80000);
    this.scene = new THREE.Scene();
    this.sky = new THREE.Scene();
    this.planet = makePlanet(settings.quality);
    this.sky.add(this.planet.group, makeStars(), makeSun());

    // lighting: sun, planet-shine from below, faint fill
    const sun = (this.sun = new THREE.DirectionalLight(0xfff3e2, 3.4));
    sun.position.copy(SUN_DIR).multiplyScalar(160); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = -34; sc.right = 34; sc.top = 34; sc.bottom = -34; sc.near = 60; sc.far = 260; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05;
    this.scene.add(sun, sun.target);
    this.scene.add(new THREE.HemisphereLight(0x0a0d18, 0x3a66a8, 0.9));
    this.scene.add(new THREE.AmbientLight(0x30343c, 0.25));

    this.station = buildStation(); this.scene.add(this.station.group);
    this.ship = buildShip(); this.scene.add(this.ship.group);
    this.debris = []; this.debrisGroup = new THREE.Group(); this.scene.add(this.debrisGroup);

    // approach corridor (visual docking aid, fixed to the docking axis, not rotating)
    this.aids = new THREE.Group(); this.scene.add(this.aids);
    this.gateMat = new THREE.MeshBasicMaterial({ color: 0x45d9ff, transparent: true, opacity: 0.4, depthWrite: false });
    for (const d of [2.5, 5, 10, 20, 40, 80]) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(1.0 + d * 0.035, 0.012 + d * 0.0012, 6, 64), this.gateMat); t.position.z = STATION.portZ + d; this.aids.add(t);
    }
    const lg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, STATION.portZ), new THREE.Vector3(0, 0, STATION.portZ + 160)]);
    const line = new THREE.Line(lg, new THREE.LineDashedMaterial({ color: 0x45d9ff, dashSize: 0.6, gapSize: 0.9, transparent: true, opacity: 0.45 })); line.computeLineDistances(); this.aids.add(line);

    // venting gas at the torn ring (purely visual)
    const vn = 260, vp = new Float32Array(vn * 3); this.vent = { n: vn, age: new Float32Array(vn), vel: new Float32Array(vn * 3) };
    for (let i = 0; i < vn; i++) this.vent.age[i] = Math.random() * 6;
    const vg = new THREE.BufferGeometry(); vg.setAttribute('position', new THREE.BufferAttribute(vp, 3));
    this.ventPts = new THREE.Points(vg, new THREE.PointsMaterial({ color: 0xcfe2ff, size: 0.16, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.ventPts.frustumCulled = false; this.station.group.add(this.ventPts);

    // impact sparks
    const sn = 220; this.sparks = { n: sn, vel: new Float32Array(sn * 3), life: 0 };
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sn * 3), 3));
    this.sparkPts = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffc070, size: 0.14, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.sparkPts.visible = false; this.sparkPts.frustumCulled = false; this.scene.add(this.sparkPts);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 60, 1.4); this.scene.add(this.flashLight);

    this._tmp = new THREE.Vector3();
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  setDebris(list) {
    this.debrisGroup.clear();
    this.debris = buildDebris(list);
    for (const d of this.debris) this.debrisGroup.add(d.m);
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, this.settings.quality === 'low' ? 1 : 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = this.skyCam.aspect = w / h;
    for (const c of [this.camera, this.skyCam]) { if (this.shift) c.setViewOffset(w, h, -this.shift * w, 0, w, h); else c.clearViewOffset(); c.updateProjectionMatrix(); }
  }

  /** Slide the picture sideways (fraction of the width) so the menu does not cover the subject. */
  setShift(f) { if (f !== this.shift) { this.shift = f; this.resize(); } }

  burst(pos) {
    const s = this.sparks, p = this.sparkPts.geometry.attributes.position;
    for (let i = 0; i < s.n; i++) {
      p.setXYZ(i, pos.x, pos.y, pos.z);
      const a = Math.random() * Math.PI * 2, z = Math.random() * 2 - 1, r = Math.sqrt(1 - z * z), v = 1 + Math.random() * 7;
      s.vel[i * 3] = r * Math.cos(a) * v; s.vel[i * 3 + 1] = r * Math.sin(a) * v; s.vel[i * 3 + 2] = z * v;
    }
    p.needsUpdate = true; s.life = 1.6; this.sparkPts.visible = true;
    this.flashLight.position.copy(pos); this.flashLight.intensity = 900;
  }

  /** Bring every visual in line with the simulation. `wall` is wall-clock seconds for cosmetic flicker only. */
  sync(sim, dt, wall, showAids, cockpit) {
    const st = this.station, sh = this.ship;
    st.group.rotation.z = sim.theta;
    sh.group.position.copy(sim.p); sh.group.quaternion.copy(sim.q);
    for (const d of this.debris) {
      d.m.position.set(d.d.p[0] + d.d.v[0] * sim.t, d.d.p[1] + d.d.v[1] * sim.t, d.d.p[2] + d.d.v[2] * sim.t);
      d.m.quaternion.setFromAxisAngle(d.ax, d.rate * sim.t);
    }
    // planet: orbital motion makes the surface slide by; clouds drift slowly
    this.planet.mat.uniforms.uSpin.value = 0.6 + sim.t * 0.00113;
    this.planet.mat.uniforms.uCloud.value = sim.t * 0.0006;

    // hooks, ring light, index lights
    for (let i = 0; i < st.hooks.length; i++) st.hooks[i].rotation.y = 0.95 * (1 - sim.hookEngagement(i));
    const ph = sim.phase, pulse = 0.5 + 0.5 * Math.sin(wall * 6);
    if (ph === PHASE.DOCKED) st.ringLightMat.color.setRGB(0.2, 1.0, 0.45);
    else if (ph === PHASE.LOCKING) st.ringLightMat.color.setRGB(0.3 + 0.7 * pulse, 0.9, 0.3);
    else if (ph === PHASE.SOFT || ph === PHASE.READY) st.ringLightMat.color.setRGB(1.0, 0.62 + 0.2 * pulse, 0.12);
    else if (ph === PHASE.FAILED) st.ringLightMat.color.setRGB(1.0, 0.1, 0.08);
    else st.ringLightMat.color.setRGB(0.87, 0.92, 1.0);
    const idxOk = sim.tel.checks.rollIndex;
    st.indexMat.color.setRGB(idxOk ? 0.3 : 0.31, idxOk ? 1.0 : 0.89, idxOk ? 0.5 : 1.0);
    for (const b of st.blinkers) b.m.visible = ((sim.t + b.ph) % b.per) / b.per < (b.duty || 0.5);
    st.sparkLight.intensity = Math.random() < 0.08 ? 300 + Math.random() * 500 : st.sparkLight.intensity * 0.8;
    sh.strobe.visible = sim.t % 1.5 < 0.08;
    sh.probe.visible = !cockpit; // the centreline camera looks along the probe; hide it from that view only

    // thrusters
    const c = sim.cmd; let total = 0;
    const fx = c.tx, fy = c.ty, fz = -c.tz;
    for (const p of sh.plumes) {
      let lv = Math.max(0, p.f.x * fx + p.f.y * fy + p.f.z * fz - 0.3) * 1.4 + Math.max(0, p.tq.x * c.rx + p.tq.y * c.ry + p.tq.z * c.rz - 0.3) * 1.4;
      lv = Math.min(1, lv);
      p.level += (lv - p.level) * Math.min(1, dt * 30);
      const on = p.level > 0.03;
      p.m.visible = p.c.visible = on;
      if (on) { const fl = 0.85 + Math.random() * 0.3; p.m.scale.set(1, (0.8 + 2.2 * p.level) * fl, 1); p.c.scale.set(1, (0.5 + 1.1 * p.level) * fl, 1); total += p.level; }
    }
    this.thrust = Math.min(1, total / 6);
    sh.thrLight.intensity = this.thrust * 260 * (0.8 + Math.random() * 0.4);
    sh.spot.intensity = sim.tel.range < 90 ? 9 : 0;

    // sun shadow frustum follows the action
    const mid = this._tmp.set(0, 0, STATION.portZ).lerp(sim.p, sim.p.length() < 70 ? 0.5 : 0);
    this.sun.target.position.copy(mid); this.sun.position.copy(mid).addScaledVector(SUN_DIR, 160);

    this.aids.visible = showAids && (ph === PHASE.FREE);
    if (this.aids.visible) {
      const ok = sim.tel.lateral < sim.tol.latOffset && sim.tel.attitudeErr < sim.tol.attitude;
      this.gateMat.color.setHex(ok ? 0x4dff9a : 0x45d9ff);
    }

    // venting gas
    const v = this.vent, vp = this.ventPts.geometry.attributes.position, a0 = (300 * Math.PI) / 180;
    for (let i = 0; i < v.n; i++) {
      v.age[i] += dt;
      if (v.age[i] > 6) {
        v.age[i] = Math.random() * 0.5;
        const k = Math.random() < 0.5 ? 0 : 1, a = k ? 288 * DEG + 0.03 : -0.03;
        vp.setXYZ(i, Math.cos(a) * 22 + (Math.random() - 0.5) * 2, Math.sin(a) * 22 + (Math.random() - 0.5) * 2, -2 + (Math.random() - 0.5) * 2);
        const dir = k ? 1 : -1, sp = 1 + Math.random() * 2.5;
        v.vel[i * 3] = -Math.sin(a) * dir * sp + (Math.random() - 0.5) * 0.8; v.vel[i * 3 + 1] = Math.cos(a) * dir * sp + (Math.random() - 0.5) * 0.8; v.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
      } else vp.setXYZ(i, vp.getX(i) + v.vel[i * 3] * dt, vp.getY(i) + v.vel[i * 3 + 1] * dt, vp.getZ(i) + v.vel[i * 3 + 2] * dt);
    }
    vp.needsUpdate = true; void a0;

    // sparks
    const s = this.sparks;
    if (s.life > 0) {
      s.life -= dt; const p = this.sparkPts.geometry.attributes.position;
      for (let i = 0; i < s.n; i++) p.setXYZ(i, p.getX(i) + s.vel[i * 3] * dt, p.getY(i) + s.vel[i * 3 + 1] * dt, p.getZ(i) + s.vel[i * 3 + 2] * dt);
      p.needsUpdate = true; this.sparkPts.material.opacity = Math.max(0, s.life / 1.6);
      if (s.life <= 0) this.sparkPts.visible = false;
    }
    this.flashLight.intensity *= Math.pow(0.02, dt);
  }

  render() {
    const r = this.renderer, cam = this.camera, sc = this.skyCam;
    sc.quaternion.copy(cam.quaternion); sc.position.copy(cam.position).multiplyScalar(0.001);
    if (sc.fov !== cam.fov) { sc.fov = cam.fov; sc.updateProjectionMatrix(); }
    r.clear();
    r.render(this.sky, sc);
    r.clearDepth();
    r.render(this.scene, cam);
  }
}
