// Coffee beans, procedurally: an ellipsoid with one flattened face and a crease down it (an S-curve
// for arabica, straight for robusta), a mottled surface map, and a roast ramp from green through
// cinnamon to an oily French roast. The swarm floats in front of the glass, like the reference
// screen's beans but in real depth; the cherry splits open to show the two seeds inside.
//
// Bean frame: long axis z, width x, flat face toward -y. Sizes are in metres; the floating beans
// are hero-sized (about 3.5x a real 11 mm bean) so they read across the room.

import * as THREE from 'three';
import { clamp, lerp, rng, smooth } from './util.js';

export function beanGeometry(kind = 'arabica', detail = 1) {
  const g = new THREE.SphereGeometry(0.5, 40 * detail, 28 * detail);
  const p = g.attributes.position, v = new THREE.Vector3();
  const rob = kind === 'robusta';
  const W = rob ? 0.74 : 0.64, T = rob ? 0.56 : 0.5, L = rob ? 0.86 : 1;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).multiplyScalar(2); // unit sphere
    let { x, y, z } = v;
    // flat face below: squash the lower half
    if (y < 0) y *= 0.42;
    // crease on the flat face: S-shaped for arabica, straight for robusta
    const cx = rob ? 0 : 0.16 * Math.sin(z * Math.PI * 0.9);
    const d = x - cx;
    const along = Math.sqrt(Math.max(0, 1 - z * z));
    if (y < 0.05) {
      const groove = Math.exp(-(d * d) / (rob ? 0.005 : 0.0045)) * 0.34 * along;
      y += groove * (y < 0 ? 1 : 0.2);
    }
    // a slight belly and an asymmetric tip
    y += 0.05 * (1 - z * z) * (y > 0 ? 1 : 0);
    z *= 1 + 0.04 * x;
    p.setXYZ(i, x * W * 0.5, y * T * 0.5, z * L * 0.5);
  }
  g.computeVertexNormals();
  return g;
}

/** Roast colour ramp, r 0 (green) → 1 (French). */
const RAMP = [
  [0.0, 0x7f9157], [0.18, 0xb5ab68], [0.32, 0xc99a55], [0.45, 0xa3632f], [0.6, 0x7a4424], [0.78, 0x4d2816], [1.0, 0x24120a],
].map(([k, c]) => [k, new THREE.Color(c)]);
export function roastColor(r, out = new THREE.Color()) {
  r = clamp(r, 0, 1);
  for (let i = 1; i < RAMP.length; i++) {
    if (r <= RAMP[i][0]) { const [k0, c0] = RAMP[i - 1], [k1, c1] = RAMP[i]; return out.copy(c0).lerp(c1, (r - k0) / (k1 - k0)); }
  }
  return out.copy(RAMP[RAMP.length - 1][1]);
}

export const ROAST_STAGES = [
  { r: 0.0, name: 'Green', temp: 20, note: 'grassy, dense' },
  { r: 0.2, name: 'Yellow', temp: 160, note: 'toast & hay' },
  { r: 0.42, name: 'Light', temp: 200, note: 'bright, fruity' },
  { r: 0.6, name: 'Medium', temp: 215, note: 'caramel, nutty' },
  { r: 0.8, name: 'Dark', temp: 228, note: 'bold, cocoa' },
  { r: 1.0, name: 'French', temp: 240, note: 'smoky, oily' },
];
/** Bean temperature (°C) ↔ roast r, matched to the stages above. */
export function roastFromTemp(T) {
  const S = ROAST_STAGES;
  if (T <= S[0].temp) return 0;
  for (let i = 1; i < S.length; i++) if (T <= S[i].temp) return lerp(S[i - 1].r, S[i].r, (T - S[i - 1].temp) / (S[i].temp - S[i - 1].temp));
  return 1;
}

let mottle = null;
function mottleTex() {
  if (mottle) return mottle;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d', { willReadFrequently: true });
  const R = rng(11);
  g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '40,40,40'},${0.04 + R() * 0.06})`; g.beginPath(); g.ellipse(R() * 256, R() * 256, 2 + R() * 9, 1 + R() * 4, R() * 3, 0, 6.3); g.fill(); }
  mottle = new THREE.CanvasTexture(c); mottle.wrapS = mottle.wrapT = THREE.RepeatWrapping; mottle.colorSpace = THREE.SRGBColorSpace;
  return mottle;
}

export function beanMaterial(r = 0.62) {
  const m = new THREE.MeshPhysicalMaterial({ map: mottleTex(), bumpMap: mottleTex(), bumpScale: 0.6, roughness: 0.5, clearcoat: 0.6, clearcoatRoughness: 0.25, sheen: 0.3, sheenColor: new THREE.Color(0xffc690) });
  setRoast(m, r);
  return m;
}
export function setRoast(m, r) {
  roastColor(r, m.color);
  // light roasts are dry and matte, dark roasts glisten with oil
  m.roughness = lerp(0.72, 0.28, smooth(clamp((r - 0.4) / 0.6, 0, 1)));
  m.clearcoat = lerp(0.05, 1, smooth(clamp((r - 0.55) / 0.45, 0, 1)));
  m.sheen = lerp(0.45, 0.1, r);
}

// ── the swarm ─────────────────────────────────────────────────────────────────────────────────
/**
 * Floating beans, instanced. Each bean eases toward a goal pose from the current formation:
 *  - 'orbit'  a slow ring of beans drifting across the front of the glass (the attract look)
 *  - 'gather' a tight cloud around a point (lessons)
 *  - 'line'   n beans in a row (the roast line-up)
 *  - 'shower' beans tumble down past the viewer and wrap round again
 *  - 'away'   tucked to the sides, small
 * `pick(raycaster)` returns the bean index under the pointer; `pop(i)` brings that bean forward.
 */
export class BeanSwarm {
  constructor(scene, count = 36, { size = 0.036 } = {}) {
    this.count = count; this.size = size;
    const R = rng(5);
    this.geoA = beanGeometry('arabica');
    this.mat = beanMaterial(0.62);
    this.mesh = new THREE.InstancedMesh(this.geoA, this.mat, count);
    this.mesh.castShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.b = [];
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const s = 0.85 + R() * 0.3;
      this.b.push({
        p: new THREE.Vector3(R() - 0.5, 1.4 + R() * 0.2, 0.05), q: new THREE.Quaternion().random(), s, cur: 0,
        goal: new THREE.Vector3(), spin: new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize(), spinR: 0.2 + R() * 0.5,
        ph: R() * 6.28, a: R() * 6.28, rad: R(), hgt: R(), dep: R(), pop: 0, roastJ: (R() - 0.5) * 0.12, fall: R(),
        o: new THREE.Vector3(), ov: new THREE.Vector3(), r: new THREE.Vector3(), hl: 0, // pushed offset + its velocity, rendered position, highlight
      });
      col.setScalar(0.85 + R() * 0.3);
      this.mesh.setColorAt(i, col);
    }
    this.mode = 'orbit';
    this.center = new THREE.Vector3(0, 1.44, 0.06);
    this.lineN = 6;
    this.scale = 1; this.tscale = 1;
    this.t = 0;
    this.hover = -1; this.hoverWas = -1;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._e = new THREE.Euler();
    scene.add(this.mesh);
  }

  set(mode, opts = {}) {
    this.mode = mode;
    if (opts.center) this.center.copy(opts.center);
    if (opts.n) this.lineN = opts.n;
    if (opts.scale) this.tscale = opts.scale;
  }

  goalFor(b, i, t) {
    const C = this.center, g = b.goal;
    switch (this.mode) {
      case 'gather': {
        const a = b.a + t * 0.25 * (i % 2 ? 1 : -1);
        const r = 0.04 + b.rad * 0.08;
        return g.set(C.x + Math.cos(a) * r * 1.4, C.y + (b.hgt - 0.5) * 0.12 + Math.sin(t * 0.8 + b.ph) * 0.006, C.z + Math.sin(a) * r * 0.5);
      }
      case 'line': {
        const n = this.lineN;
        if (i < n) return g.set(C.x + (i - (n - 1) / 2) * 0.075, C.y + Math.sin(t * 1.2 + i) * 0.003, C.z);
        return g.set(C.x + (b.rad - 0.5) * 0.9, C.y - 0.5 - b.hgt * 0.1, C.z - 0.1); // parked well below the window
      }
      case 'shower': {
        const y = 1.78 - ((t * (0.07 + b.fall * 0.06) + b.hgt) % 1) * 0.55;
        return g.set((b.rad - 0.5) * 0.62 + Math.sin(t * 0.7 + b.ph) * 0.02, y, 0.02 + b.dep * 0.12);
      }
      case 'away': {
        const sx = i % 2 ? 1 : -1;
        return g.set(sx * (0.36 + b.rad * 0.1), 1.36 + b.hgt * 0.3, -0.05);
      }
      default: { // orbit: a wide, slow figure across the front of the glass
        const a = b.a + t * (0.06 + b.rad * 0.05);
        return g.set(C.x - 0.02 + Math.cos(a) * (0.07 + b.rad * 0.09), C.y + Math.sin(a * 2 + b.ph) * 0.06 + (b.hgt - 0.5) * 0.09, C.z + 0.02 + b.dep * 0.08 + Math.sin(a) * 0.025);
      }
    }
  }

  /** Bean i's world position (for Ella's pointing and labels). */
  pos(i) { return this.b[i].r; }

  /**
   * A hand (or pointer) at world `p` moving at `v` pushes the beans it touches: they are shoved out of
   * its way and carry some of its speed, then float back to their orbit on a soft spring.
   */
  push(p, v, r = 0.05) {
    for (const b of this.b) {
      const dx = b.r.x - p.x, dy = b.r.y - p.y, d = Math.hypot(dx, dy);
      if (d >= r || d < 1e-4) continue;
      const k = 1 - d / r, nx = dx / d, ny = dy / d;
      b.o.x += nx * (r - d) * 0.6; b.o.y += ny * (r - d) * 0.6; // out of the hand
      b.ov.x += nx * k * 0.7 + v.x * k * 0.35; b.ov.y += ny * k * 0.7 + v.y * k * 0.35; b.ov.z += k * 0.1;
    }
  }

  /** The bean nearest `p` on screen (x, y) within `r`, or −1. */
  nearest(p, r = 0.07) {
    let best = -1, bd = r;
    this.b.forEach((b, i) => { const d = Math.hypot(b.r.x - p.x, b.r.y - p.y); if (d < bd) { bd = d; best = i; } });
    return best;
  }

  pop(i) { const b = this.b[i]; if (b) { b.pop = 4; } }

  pick(raycaster) {
    const hit = raycaster.intersectObject(this.mesh, false)[0];
    return hit ? hit.instanceId : -1;
  }

  setRoast(r) { setRoast(this.mat, r); }

  update(dt) {
    this.t += dt;
    const t = this.t;
    this.scale += (this.tscale - this.scale) * (1 - Math.exp(-2 * dt));
    const k = 1 - Math.exp(-(this.mode === 'shower' ? 6 : 1.8) * dt);
    for (let i = 0; i < this.count; i++) {
      const b = this.b[i];
      const g = this.goalFor(b, i, t);
      if (b.pop > 0) { // a picked bean floats toward the viewer, spins, and goes back
        b.pop -= dt;
        const u = Math.sin(clamp(b.pop / 4, 0, 1) * Math.PI);
        g.lerp(this._s.set(this.center.x * 0.4 - 0.05, 1.5, 0.13), smooth(Math.min(1, u * 1.6)));
      }
      // a shower bean jumping back to the top teleports instead of flying up through the others
      if (this.mode === 'shower' && b.p.y - g.y < -0.3) b.p.copy(g);
      b.p.lerp(g, k);
      // pushed offset: a soft spring back to the orbit, gently damped, kept to a modest range
      b.ov.addScaledVector(b.o, -7 * dt).multiplyScalar(Math.exp(-2.2 * dt));
      b.o.addScaledVector(b.ov, dt);
      if (b.o.lengthSq() > 0.0144) b.o.setLength(0.12);
      b.r.copy(b.p).add(b.o);
      b.hl += ((i === this.hover ? 1 : 0) - b.hl) * (1 - Math.exp(-10 * dt));
      this._q.setFromAxisAngle(b.spin, dt * (b.spinR + (b.pop > 0 ? 2.5 : 0)));
      b.q.premultiply(this._q);
      const s = this.size * b.s * this.scale * (1 + (b.pop > 0 ? 0.6 * Math.sin(clamp(b.pop / 4, 0, 1) * Math.PI) : 0)) * (1 + b.hl * 0.45);
      this._m.compose(b.r, b.q, this._s.set(s, s, s));
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    // the highlighted bean glows a little (instance colour), the last one goes back
    if (this.hover !== this.hoverWas) {
      const c = new THREE.Color();
      if (this.hoverWas >= 0 && this.hoverWas < this.count) this.mesh.setColorAt(this.hoverWas, c.setScalar(this.hoverCol ?? 1));
      if (this.hover >= 0) { this.mesh.getColorAt(this.hover, c); this.hoverCol = c.r; this.mesh.setColorAt(this.hover, c.setRGB(2.2, 1.7, 1.2)); }
      this.hoverWas = this.hover;
      this.mesh.instanceColor.needsUpdate = true;
    }
  }
}

// ── one big bean ──────────────────────────────────────────────────────────────────────────────
/** A single hero bean for the roast and species lessons, with its own material and swell. */
export class HeroBean {
  constructor(scene, kind = 'arabica', len = 0.07) {
    this.len = len;
    this.mat = beanMaterial(0);
    this.geos = { arabica: beanGeometry('arabica', 2), robusta: beanGeometry('robusta', 2) };
    this.mesh = new THREE.Mesh(this.geos[kind], this.mat);
    this.mesh.castShadow = true;
    this.group = new THREE.Group();
    this.group.add(this.mesh);
    this.group.visible = false;
    this.vis = 0; this.tvis = 0;
    this.swell = 1; this.tswell = 1;
    this.pos = new THREE.Vector3(); this.tpos = new THREE.Vector3();
    this.spin = 0.5; this.t = 0;
    this.tilt = 0.5;
    this.shake = 0;
    scene.add(this.group);
  }
  setKind(kind) { this.mesh.geometry = this.geos[kind]; }
  show(pos, on = true) { if (pos) { this.tpos.copy(pos); if (!this.group.visible) this.pos.copy(pos); } this.tvis = on ? 1 : 0; }
  setRoast(r) { setRoast(this.mat, r); this.tswell = 1 + 0.4 * smooth(clamp((r - 0.2) / 0.7, 0, 1)); }
  crack() { this.shake = 0.25; }
  update(dt) {
    this.t += dt;
    this.vis += (this.tvis - this.vis) * (1 - Math.exp(-4 * dt));
    this.swell += (this.tswell - this.swell) * (1 - Math.exp(-3 * dt));
    this.pos.lerp(this.tpos, 1 - Math.exp(-3 * dt));
    this.group.visible = this.vis > 0.01;
    const s = this.len * this.swell * smooth(clamp(this.vis, 0, 1));
    this.group.scale.setScalar(s);
    this.shake = Math.max(0, this.shake - dt);
    const j = this.shake > 0 ? (Math.random() - 0.5) * 0.004 : 0;
    this.group.position.set(this.pos.x + j, this.pos.y + Math.sin(this.t * 1.3) * 0.004, this.pos.z);
    // long axis up-ish, rocking so the creased flat face mostly faces you, then the round back
    this.group.rotation.set(0, Math.sin(this.t * this.spin) * 0.85, 0.35 + Math.sin(this.t * 0.7) * 0.08);
    this.mesh.rotation.set(-Math.PI / 2, 0, 0);
  }
}

// ── the coffee cherry ─────────────────────────────────────────────────────────────────────────
/**
 * A ripe coffee cherry that opens like a clam: two glossy red halves with cream pulp faces swing
 * apart and two parchment-coloured seeds, flat faces together, rise out and turn to show the crease.
 */
export class Cherry {
  constructor(scene, r = 0.034) {
    this.r = r;
    this.group = new THREE.Group();
    const skin = new THREE.MeshPhysicalMaterial({ color: 0xa3101c, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08, sheen: 0.4, sheenColor: new THREE.Color(0xff7060) });
    const pulp = new THREE.MeshStandardMaterial({ color: 0x3e2414, roughness: 0.95 });
    this.halves = [];
    for (const s of [-1, 1]) {
      const hinge = new THREE.Group(); // each half slides out sideways and turns its cut face toward you
      const h = new THREE.Group();
      const shell = new THREE.Mesh(new THREE.SphereGeometry(r, 36, 24, s < 0 ? -Math.PI / 2 : Math.PI / 2, Math.PI), skin); // x < 0 / x > 0 halves
      const face = new THREE.Mesh(new THREE.CircleGeometry(r * 0.98, 36), pulp);
      face.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
      shell.castShadow = true;
      h.add(shell, face);
      h.scale.set(1, 1.08, 0.95);
      hinge.add(h);
      this.group.add(hinge);
      this.halves.push({ hinge, s });
    }
    // the navel and a short stem
    const navel = new THREE.Mesh(new THREE.SphereGeometry(r * 0.16, 12, 8), new THREE.MeshStandardMaterial({ color: 0x3a1a10, roughness: 0.8 }));
    navel.position.set(0, -r * 1.02, 0);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.08, r * 0.12, r * 0.5, 8), new THREE.MeshStandardMaterial({ color: 0x4f6b2a, roughness: 0.7 }));
    stem.position.set(0, r * 1.15, 0);
    this.navel = navel; this.stem = stem;
    this.group.add(navel, stem);
    // two seeds (green coffee in parchment), flat faces together along x
    const seedMat = new THREE.MeshStandardMaterial({ color: 0xc9c089, roughness: 0.75 });
    const g = beanGeometry('arabica', 2);
    this.seeds = [-1, 1].map((s) => {
      const inner = new THREE.Mesh(g, seedMat);
      inner.scale.setScalar(r * 1.25);
      inner.rotation.x = Math.PI / 2; // long axis up, flat face (−y) toward −z
      inner.castShadow = true;
      const m = new THREE.Group();
      m.add(inner);
      this.group.add(m);
      return { m, s };
    });
    this.group.visible = false;
    this.vis = 0; this.tvis = 0;
    this.open = 0; this.topen = 0;
    this.pos = new THREE.Vector3(); this.t = 0;
    scene.add(this.group);
  }
  show(pos, on = true) { if (pos) this.pos.copy(pos); this.tvis = on ? 1 : 0; if (!on) this.topen = 0; }
  split(on = true) { this.topen = on ? 1 : 0; }
  update(dt) {
    this.t += dt;
    this.vis += (this.tvis - this.vis) * (1 - Math.exp(-4 * dt));
    this.open += (this.topen - this.open) * (1 - Math.exp(-2.2 * dt));
    this.group.visible = this.vis > 0.01;
    const o = smooth(clamp(this.open, 0, 1));
    this.group.position.set(this.pos.x, this.pos.y + Math.sin(this.t * 1.2) * 0.003, this.pos.z);
    this.group.scale.setScalar(smooth(clamp(this.vis, 0, 1)));
    this.group.rotation.y = (1 - o) * this.t * 0.5 + o * 0; // turns slowly while closed, faces you when open
    for (const h of this.halves) { h.hinge.position.set(h.s * o * this.r * 1.7, 0, -o * this.r * 0.3); h.hinge.rotation.y = h.s * o * 1.15; }
    this.navel.visible = o < 0.1; this.stem.position.y = this.r * 1.15 + o * 0.01;
    for (const s of this.seeds) {
      // rise out of the fruit and part a little, turning to show the flat face and crease
      // closed: flat faces pressed together (facing ±x); open: they part and turn their flat, creased faces to you
      s.m.position.set(s.s * (this.r * 0.24 + o * this.r * 0.75), o * this.r * 0.35, o * this.r * 0.9);
      s.m.rotation.set(0, s.s * (Math.PI / 2) * (1 + o * 0.85), 0);
    }
  }
}
