// Procedural models for the station and the ship. Original geometry built from primitives;
// dimensions come from the same constants the collision code uses.

import * as THREE from 'three';
import { SHIP, STATION } from '../sim/config.js';
import { HUB, COLLAR, RING, SPOKES, STUB, MAST, WINGS } from '../sim/geometry.js';

function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function panelTex(base, seed, repeat) {
  const r = rng(seed);
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const s = r();
      g.fillStyle = s > 0.5 ? `rgba(255,255,255,${(s - 0.5) * 0.16})` : `rgba(0,0,0,${(0.5 - s) * 0.22})`;
      const ww = r() > 0.8 ? 128 : 64;
      g.fillRect(x * 64, y * 64, ww, 64);
    }
    g.strokeStyle = 'rgba(0,0,0,0.38)'; g.lineWidth = 2;
    for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.stroke(); g.beginPath(); g.moveTo(0, i * 64); g.lineTo(w, i * 64); g.stroke(); }
    g.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = 0; i < 160; i++) g.fillRect(Math.floor(r() * 8) * 64 + 6 + r() * 52, Math.floor(r() * 8) * 64 + 6, 2, 2);
    for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(20,20,25,${0.1 + r() * 0.25})`; g.fillRect(r() * w, r() * h, 20 + r() * 60, 3 + r() * 5); }
  }, repeat);
}
function solarTex(repeat) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#0b1a3a'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#10275a' : '#0d2150'; g.fillRect(x * 32 + 1, y * 32 + 1, 30, 30); }
    g.strokeStyle = '#8fa3c8'; g.lineWidth = 1;
    for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, h); g.stroke(); }
  }, repeat);
}
function windowTex(seed, repeat) {
  const r = rng(seed);
  return canvasTex(1024, 128, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (let x = 8; x < w - 20; x += 22) {
      if (r() < 0.25) continue;
      g.fillStyle = r() < 0.85 ? `rgba(255,${200 + r() * 40},${140 + r() * 60},${0.5 + r() * 0.5})` : 'rgba(150,210,255,0.9)';
      g.fillRect(x, 54, 12, 7);
      if (r() < 0.4) g.fillRect(x, 74, 12, 5);
    }
  }, repeat);
}

/** Cylinder / frustum along Z. rFront is the radius at zFront (the smaller z). */
function cylZ(rFront, rBack, zFront, zBack, mat, opts = {}) {
  const geo = new THREE.CylinderGeometry(rBack, rFront, zBack - zFront, opts.seg || 40, 1, !!opts.open, opts.t0 || 0, opts.tl || Math.PI * 2);
  geo.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(geo, mat);
  m.position.z = (zFront + zBack) / 2;
  m.castShadow = m.receiveShadow = true;
  return m;
}
function glow(color, r = 0.08) {
  return new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), new THREE.MeshBasicMaterial({ color }));
}

export function buildStation() {
  const g = new THREE.Group();
  const r = rng(77);
  const hull = new THREE.MeshStandardMaterial({ map: panelTex('#c3c7cc', 11, [6, 3]), roughness: 0.55, metalness: 0.5 });
  const hullRing = new THREE.MeshStandardMaterial({ map: panelTex('#b9bdc4', 12, [48, 3]), roughness: 0.6, metalness: 0.45, emissive: 0xffffff, emissiveMap: windowTex(5, [10, 1]), emissiveIntensity: 1.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x353a42, roughness: 0.55, metalness: 0.75 });
  const scorched = new THREE.MeshStandardMaterial({ color: 0x1b1a1a, roughness: 0.9, metalness: 0.3 });
  const foil = new THREE.MeshStandardMaterial({ color: 0xb08a3c, roughness: 0.38, metalness: 0.9 });
  const solar = new THREE.MeshStandardMaterial({ map: solarTex([10, 3]), roughness: 0.3, metalness: 0.6 });

  // hub
  g.add(cylZ(HUB.r, HUB.r, HUB.z0, HUB.z1, hull, { seg: 56 }));
  for (const z of [-7.4, -4.5, -0.2, 3.5, 7.4]) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(HUB.r + 0.04, 0.13, 8, 56), dark); t.position.z = z; t.castShadow = true; g.add(t);
  }
  for (let i = 0; i < 6; i++) { // equipment boxes
    const a = (i / 6) * Math.PI * 2 + 0.4, b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 1.6 + r() * 1.2), i % 2 ? foil : dark);
    b.position.set(Math.cos(a) * (HUB.r + 0.2), Math.sin(a) * (HUB.r + 0.2), 2 + (r() - 0.5) * 8); b.rotation.z = a + Math.PI / 2; b.castShadow = true; g.add(b);
  }

  // docking collar and port
  const PZ = STATION.portZ;
  g.add(cylZ(COLLAR.r - 0.2, COLLAR.r - 0.2, COLLAR.z0, PZ - 0.35, foil, { open: true }));
  g.add(cylZ(COLLAR.r, COLLAR.r, PZ - 0.35, PZ, dark, { open: true }));
  const lip = new THREE.Mesh(new THREE.RingGeometry(COLLAR.r - 0.2, COLLAR.r, 48), dark); lip.position.z = PZ - 0.35; lip.rotation.y = Math.PI; g.add(lip);
  const face = new THREE.Mesh(new THREE.RingGeometry(0.72, COLLAR.r, 48), new THREE.MeshStandardMaterial({ color: 0x8d939c, roughness: 0.5, metalness: 0.7 }));
  face.position.z = PZ; face.receiveShadow = true; g.add(face);
  const drogueMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.35, metalness: 0.85, side: THREE.DoubleSide });
  g.add(cylZ(0.12, 0.72, PZ - 0.7, PZ, drogueMat, { open: true }));
  const ringM = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.06, 10, 48), dark); ringM.position.z = PZ; g.add(ringM);
  const ringLightMat = new THREE.MeshBasicMaterial({ color: 0xdfeaff });
  const ringLight = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.035, 8, 64), ringLightMat); ringLight.position.z = PZ + 0.01; g.add(ringLight);
  // stand-off alignment target at the bottom of the drogue
  const tgtMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.01), tgtMat), c2 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.2, 0.01), tgtMat);
  c1.position.z = c2.position.z = PZ - 0.68; g.add(c1, c2);
  // guide petals + index lights (three-fold symmetry)
  const indexMat = new THREE.MeshBasicMaterial({ color: 0x4fe3ff });
  const petalMat = new THREE.MeshStandardMaterial({ color: 0xd8dbe0, roughness: 0.4, metalness: 0.7 });
  for (let k = 0; k < 3; k++) {
    const a = Math.PI / 2 + (k * 2 * Math.PI) / 3;
    const holder = new THREE.Group(); holder.rotation.z = a; g.add(holder);
    const petal = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.3), petalMat);
    petal.position.set(0.9, 0, PZ + 0.13); petal.rotation.y = 0.35; petal.castShadow = true; holder.add(petal);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.03), indexMat); bar.position.set(1.28, 0, PZ + 0.02); holder.add(bar);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), indexMat); lamp.position.set(1.44, 0, PZ + 0.04); holder.add(lamp);
  }
  // structural hooks
  const hookMat = new THREE.MeshStandardMaterial({ color: 0xe0902a, roughness: 0.45, metalness: 0.6, emissive: 0x3a1c00 });
  const hooks = [];
  for (let i = 0; i < STATION.hooks; i++) {
    const a = ((i + 0.5) / STATION.hooks) * Math.PI * 2;
    const holder = new THREE.Group(); holder.rotation.z = a; holder.position.set(Math.cos(a) * 1.04, Math.sin(a) * 1.04, PZ - 0.02);
    const pivot = new THREE.Group(); holder.add(pivot);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.13, 0.3), hookMat); arm.position.z = 0.15; pivot.add(arm);
    const claw = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.13, 0.06), hookMat); claw.position.set(-0.05, 0, 0.3); pivot.add(claw);
    pivot.rotation.y = 0.95;
    g.add(holder); hooks.push(pivot);
  }

  // habitat ring (72 degrees torn away)
  const torus = new THREE.Mesh(new THREE.TorusGeometry(RING.R, RING.r, 20, 140, RING.arc), hullRing);
  torus.position.z = RING.z; torus.castShadow = torus.receiveShadow = true; g.add(torus);
  for (const a of SPOKES) {
    const L = RING.R - RING.r - HUB.r + 0.4;
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, L, 16), hull);
    const mid = HUB.r + L / 2 - 0.2; s.position.set(Math.cos(a) * mid, Math.sin(a) * mid, RING.z); s.rotation.z = a - Math.PI / 2; s.castShadow = true; g.add(s);
  }
  { // broken spoke
    const a = STUB.angle, L = STUB.len;
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, L, 16), hull);
    const mid = HUB.r + L / 2; s.position.set(Math.cos(a) * mid, Math.sin(a) * mid, RING.z); s.rotation.z = a - Math.PI / 2; s.castShadow = true; g.add(s);
  }
  // torn ends: scorched caps and bent ribs
  const tornAt = [[0, -1], [RING.arc, 1]];
  const sparkLight = new THREE.PointLight(0xffa040, 0, 40, 1.6);
  for (const [a, dir] of tornAt) {
    const end = new THREE.Group(); end.position.set(Math.cos(a) * RING.R, Math.sin(a) * RING.R, RING.z); end.rotation.z = a; g.add(end);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(RING.r * 0.98, 24), scorched); cap.rotation.x = (dir * Math.PI) / 2 * -1; cap.material.side = THREE.DoubleSide; end.add(cap);
    for (let i = 0; i < 9; i++) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.2 + r() * 2.4, 0.12), scorched);
      const b = r() * Math.PI * 2, rr = RING.r * (0.5 + r() * 0.5);
      rib.position.set(Math.cos(b) * rr, dir * 0.6, Math.sin(b) * rr); rib.rotation.set((r() - 0.5) * 1.2, 0, (r() - 0.5) * 1.2); end.add(rib);
    }
    const ember = glow(0xff7a20, 0.16); ember.position.set((r() - 0.5) * 2, dir * 0.3, (r() - 0.5) * 2); end.add(ember);
  }
  sparkLight.position.set(Math.cos(RING.arc + 0.05) * RING.R, Math.sin(RING.arc + 0.05) * RING.R, RING.z); g.add(sparkLight);
  { const e = glow(0xff9a40, 0.2); const a = STUB.angle, d = HUB.r + STUB.len + 0.1; e.position.set(Math.cos(a) * d, Math.sin(a) * d, RING.z); g.add(e); }

  // aft mast, solar arrays, dish
  g.add(cylZ(MAST.r, MAST.r, MAST.z0, MAST.z1, dark, { seg: 16 }));
  for (const w of WINGS) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w.h[0] * 2, 0.22, w.h[2] * 2), solar); m.position.fromArray(w.c); m.castShadow = m.receiveShadow = true; g.add(m);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(3, 0.3, 0.3), dark); strut.position.set(Math.sign(w.c[0]) * 1.8, 0, w.c[2]); g.add(strut);
  }
  const dish = new THREE.Mesh(new THREE.SphereGeometry(1.6, 24, 12, 0, Math.PI * 2, 0, 1.0), new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.4, metalness: 0.6, side: THREE.DoubleSide }));
  dish.rotation.x = Math.PI / 2; dish.position.z = MAST.z0 + 1.4; g.add(dish);

  // navigation lights
  const blinkers = [];
  for (let i = 0; i < 6; i++) {
    const a = 0.25 + i * 0.9; if (a > RING.arc - 0.1) break;
    const l = glow(i % 2 ? 0x35ff7a : 0xff3a3a, 0.22); l.position.set(Math.cos(a) * (RING.R + RING.r + 0.1), Math.sin(a) * (RING.R + RING.r + 0.1), RING.z); g.add(l); blinkers.push({ m: l, ph: i * 0.37, per: 1.6 });
  }
  const strobe = glow(0xffffff, 0.16); strobe.position.set(0, HUB.r + 0.3, 6); g.add(strobe); blinkers.push({ m: strobe, ph: 0, per: 2.0, duty: 0.08 });
  const portLight = new THREE.PointLight(0xcfe4ff, 30, 30, 1.8); portLight.position.set(0, 0, PZ + 2.2); g.add(portLight);

  return { group: g, hooks, ringLightMat, indexMat, blinkers, sparkLight, portLight };
}

export function buildShip() {
  const g = new THREE.Group();
  const hull = new THREE.MeshStandardMaterial({ map: panelTex('#d6d8db', 21, [5, 2]), roughness: 0.5, metalness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x30343b, roughness: 0.5, metalness: 0.75 });
  const foil = new THREE.MeshStandardMaterial({ color: 0xb58d3e, roughness: 0.36, metalness: 0.9 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x0a1118, roughness: 0.08, metalness: 0.9, emissive: 0x1a2a3a, emissiveIntensity: 0.6 });
  const solar = new THREE.MeshStandardMaterial({ map: solarTex([5, 2]), roughness: 0.3, metalness: 0.6 });
  const stripe = new THREE.MeshStandardMaterial({ color: 0xc8442b, roughness: 0.5, metalness: 0.3 });
  const NZ = SHIP.noseZ;

  g.add(cylZ(0.95, 1.7, -4.4, -1.6, hull));                 // crew cone
  g.add(cylZ(1.7, 1.7, -1.6, 2.0, hull));                   // mid body
  g.add(cylZ(1.72, 1.72, -1.5, -1.2, stripe, { open: true }));
  g.add(cylZ(1.56, 1.56, 2.0, 4.1, foil));                  // service module
  g.add(cylZ(1.56, 0.9, 4.1, 4.5, dark));
  g.add(cylZ(0.35, 0.78, 4.5, 5.15, dark, { open: true })); // engine bell (inhibited during proximity operations)
  g.add(cylZ(1.04, 1.46, -4.15, -2.6, glass, { open: true, t0: Math.PI - 1.15, tl: 2.3 })); // windows, top side
  // docking tunnel, ring, probe, petals
  g.add(cylZ(0.8, 0.95, NZ, -4.4, dark, { open: true }));
  const fl = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.98, 40), dark); fl.position.z = NZ + 0.02; fl.rotation.y = Math.PI; g.add(fl);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.06, 10, 48), new THREE.MeshStandardMaterial({ color: 0xb9bec6, roughness: 0.35, metalness: 0.85 })); ring.position.z = NZ; g.add(ring);
  const probe = new THREE.Group();
  probe.add(cylZ(0.05, 0.05, NZ - 0.35, NZ + 0.1, new THREE.MeshStandardMaterial({ color: 0xcfd3d8, roughness: 0.3, metalness: 0.9 }), { seg: 10 }));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), dark); head.position.z = NZ - 0.36; probe.add(head);
  g.add(probe);
  const petalMat = new THREE.MeshStandardMaterial({ color: 0xd8dbe0, roughness: 0.4, metalness: 0.7 });
  const markMat = new THREE.MeshBasicMaterial({ color: 0xffd24a });
  for (let k = 0; k < 3; k++) {
    const a = Math.PI / 2 + Math.PI / 3 + (k * 2 * Math.PI) / 3;
    const holder = new THREE.Group(); holder.rotation.z = a; g.add(holder);
    const petal = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.3), petalMat); petal.position.set(0.9, 0, NZ - 0.13); petal.rotation.y = -0.35; holder.add(petal);
    // index marks sit at the same angles as the station's index lights when roll error is zero
    const h2 = new THREE.Group(); h2.rotation.z = Math.PI / 2 + (k * 2 * Math.PI) / 3; g.add(h2);
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.03), markMat); mark.position.set(1.08, 0, NZ + 0.2); h2.add(mark);
  }
  // solar wings
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.06, 1.6), solar); w.position.set(s * 3.95, 0, 2.8); w.castShadow = w.receiveShadow = true; g.add(w);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.1), dark); strut.position.set(s * 1.65, 0, 2.8); g.add(strut);
  }
  // antenna
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, 1.0), new THREE.MeshStandardMaterial({ color: 0xdfe2e6, roughness: 0.4, metalness: 0.5, side: THREE.DoubleSide }));
  dish.position.set(0, -1.95, 1.0); g.add(dish);
  // nav lights
  const red = glow(0xff3030, 0.07); red.position.set(-6.2, 0, 2.8); const green = glow(0x30ff70, 0.07); green.position.set(6.2, 0, 2.8);
  const strobe = glow(0xffffff, 0.06); strobe.position.set(0, 1.75, 1.5); g.add(red, green, strobe);

  // RCS quads and plumes
  // plume cones fade from the nozzle outward (additive blending, so black = transparent)
  const fadeCone = (r) => {
    const geo = new THREE.ConeGeometry(r, 1, 14, 4, true); geo.translate(0, -0.5, 0); geo.rotateX(Math.PI);
    const p = geo.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const k = Math.pow(1 - Math.min(1, Math.max(0, p.getY(i))), 1.6); col.set([k, k, k], i * 3); }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  };
  const plumeGeo = fadeCone(0.26), coreGeo = fadeCone(0.1);
  const plumeMat = new THREE.MeshBasicMaterial({ color: 0x6fa8ff, vertexColors: true, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xeaf4ff, vertexColors: true, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const plumes = [];
  const Y = new THREE.Vector3(0, 1, 0);
  for (const [z, rad, axial] of [[-1.35, 1.78, -1], [3.3, 1.62, 1]]) {
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2, ca = Math.cos(a), sa = Math.sin(a);
      const block = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.46), dark); block.position.set(ca * rad, sa * rad, z); block.rotation.z = a; g.add(block);
      const dirs = [new THREE.Vector3(ca, sa, 0), new THREE.Vector3(-sa, ca, 0), new THREE.Vector3(sa, -ca, 0), new THREE.Vector3(0, 0, axial)];
      for (const d of dirs) {
        const pos = new THREE.Vector3(ca * (rad + 0.1), sa * (rad + 0.1), z).addScaledVector(d, 0.2);
        const m = new THREE.Mesh(plumeGeo, plumeMat), c = new THREE.Mesh(coreGeo, coreMat);
        for (const x of [m, c]) { x.position.copy(pos); x.quaternion.setFromUnitVectors(Y, d); x.visible = false; x.frustumCulled = false; g.add(x); }
        const f = d.clone().multiplyScalar(-1);
        const tq = new THREE.Vector3().crossVectors(pos, f); if (tq.length() > 1e-6) tq.normalize();
        plumes.push({ m, c, f, tq, level: 0 });
      }
    }
  }
  const thrLight = new THREE.PointLight(0xa8ccff, 0, 25, 1.5); g.add(thrLight);
  const spot = new THREE.SpotLight(0xfff4e0, 0, 160, 0.32, 0.7, 1); spot.position.set(0, 0.6, -4.4); spot.target.position.set(0, 0, -40); g.add(spot, spot.target);
  g.traverse((o) => { if (o.isMesh && o.material.isMeshStandardMaterial) { o.castShadow = true; o.receiveShadow = true; } });
  return { group: g, plumes, thrLight, spot, strobe, probe };
}

export function buildDebris(list) {
  const r = rng(9);
  const mat = new THREE.MeshStandardMaterial({ color: 0x6a6d72, roughness: 0.8, metalness: 0.5, flatShading: true });
  return list.map((d) => {
    const geo = new THREE.IcosahedronGeometry(d.r, 0);
    geo.scale(0.7 + r() * 0.3, 0.6 + r() * 0.4, 0.7 + r() * 0.3);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.castShadow = true;
    return { m, d, ax: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), rate: 0.1 + r() * 0.3 };
  });
}
