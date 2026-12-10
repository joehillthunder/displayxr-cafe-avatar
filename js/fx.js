// Effects: steam puffs, golden aroma ribbons, liquid streams and 3D labels.
//
// Every effect is stereo-safe: geometry is real 3D (no screen-space sizes), puffs billboard in each
// eye's view space from a shared world position, and ribbons lie in fixed planes facing +z, so the
// two eyes always agree. All blending is additive or alpha with depthWrite off, drawn after the
// opaque scene.

import * as THREE from 'three';
import { clamp, rng } from './util.js';

const GLSL_NOISE = /* glsl */`
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
`;

// ── steam puffs ───────────────────────────────────────────────────────────────────────────────
/**
 * Soft, curling puffs. CPU particles (position, velocity, age) written into an instanced quad
 * each frame; the shader turns each quad toward the eye and fades a noise-shaped blob. `emit()`
 * takes a world point and options; `wind` pushes everything (the "breathe in" drift toward you).
 */
export class Puffs {
  constructor(scene, { max = 360, color = 0xfff1e0, opacity = 0.16, additive = true } = {}) {
    this.max = max;
    this.n = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.age = new Float32Array(max); this.life = new Float32Array(max); this.size = new Float32Array(max);
    this.grow = new Float32Array(max); this.seed = new Float32Array(max); this.tint = new Float32Array(max);
    this.wind = new THREE.Vector3();
    this.t = 0;
    const g = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(1, 1);
    g.index = q.index; g.attributes.position = q.attributes.position; g.attributes.uv = q.attributes.uv;
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aDat = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iDat', this.aDat);
    g.instanceCount = 0;
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uWarm: { value: new THREE.Color(0xffb062) }, uOpacity: { value: opacity }, uTime: { value: 0 } },
      vertexShader: /* glsl */`
attribute vec3 iPos; attribute vec4 iDat; // size, alpha, rotation, seed/tint
varying vec2 vUv; varying float vA; varying float vSeed;
void main() {
  vUv = uv; vA = iDat.y; vSeed = iDat.w;
  vec4 mv = viewMatrix * vec4(iPos, 1.0);
  float c = cos(iDat.z), s = sin(iDat.z);
  vec2 q = mat2(c, -s, s, c) * position.xy * iDat.x;
  mv.xy += q;
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: GLSL_NOISE + /* glsl */`
uniform vec3 uColor, uWarm; uniform float uOpacity, uTime;
varying vec2 vUv; varying float vA; varying float vSeed;
void main() {
  vec2 d = vUv - 0.5;
  float r = length(d) * 2.0;
  float n = fbm(vUv * 3.0 + vec2(fract(vSeed) * 17.0, uTime * 0.15));
  float a = smoothstep(1.0, 0.15, r + (n - 0.5) * 0.9) * vA * uOpacity;
  if (a < 0.002) discard;
  vec3 col = mix(uColor, uWarm, step(1.0, vSeed) * 0.85);
  gl_FragColor = vec4(col * a, a);
}`,
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  emit(pos, { vel, spread = 0.004, size = 0.02, grow = 0.04, life = 2.6, warm = false } = {}) {
    if (this.n >= this.max) return;
    const i = this.n++, j = i * 3;
    this.p[j] = pos.x + (Math.random() - 0.5) * spread; this.p[j + 1] = pos.y; this.p[j + 2] = pos.z + (Math.random() - 0.5) * spread;
    this.v[j] = (vel?.x || 0) + (Math.random() - 0.5) * 0.008; this.v[j + 1] = vel?.y ?? 0.035; this.v[j + 2] = (vel?.z || 0) + (Math.random() - 0.5) * 0.008;
    this.age[i] = 0; this.life[i] = life * (0.8 + Math.random() * 0.4); this.size[i] = size; this.grow[i] = grow;
    this.seed[i] = Math.random() * 6.28; this.tint[i] = warm ? 1 : 0;
  }

  update(dt) {
    this.t += dt;
    this.mat.uniforms.uTime.value = this.t;
    const { p, v, age, life } = this;
    for (let i = 0; i < this.n; i++) {
      age[i] += dt;
      if (age[i] >= life[i]) { // swap-remove
        const last = --this.n;
        if (i !== last) {
          for (let k = 0; k < 3; k++) { p[i * 3 + k] = p[last * 3 + k]; v[i * 3 + k] = v[last * 3 + k]; }
          age[i] = age[last]; life[i] = life[last]; this.size[i] = this.size[last]; this.grow[i] = this.grow[last]; this.seed[i] = this.seed[last]; this.tint[i] = this.tint[last];
        }
        i--; continue;
      }
      const j = i * 3, s = this.seed[i], a = age[i];
      // curl-ish wobble, buoyancy, drag and the wind
      v[j] += (Math.sin(a * 1.7 + s) * 0.02 + this.wind.x) * dt;
      v[j + 1] += 0.012 * dt;
      v[j + 2] += (Math.cos(a * 1.3 + s * 1.7) * 0.016 + this.wind.z) * dt;
      const drag = Math.exp(-0.6 * dt);
      v[j] *= drag; v[j + 2] *= drag;
      p[j] += v[j] * dt; p[j + 1] += v[j + 1] * dt; p[j + 2] += v[j + 2] * dt;
      const k = a / life[i];
      this.aPos.array[j] = p[j]; this.aPos.array[j + 1] = p[j + 1]; this.aPos.array[j + 2] = p[j + 2];
      const d = i * 4;
      this.aDat.array[d] = this.size[i] + this.grow[i] * a;
      this.aDat.array[d + 1] = Math.min(1, k * 6) * (1 - k) * (1 - k);
      this.aDat.array[d + 2] = s + a * 0.4 * (s > 3 ? 1 : -1);
      this.aDat.array[d + 3] = this.tint[i] + (s / 6.28) * 0.99;
    }
    this.geo.instanceCount = this.n;
    this.aPos.needsUpdate = this.aDat.needsUpdate = true;
  }
}

// ── aroma ribbons ─────────────────────────────────────────────────────────────────────────────
/**
 * The golden smoke ribbons of the reference poster: a strip along a cubic Bézier, displaced by
 * travelling waves, with streaky fbm alpha scrolling along it. The strip's width runs along
 * cross(tangent, +z), so the ribbon faces the viewer in both eyes the same way.
 */
const RIBBON_VS = /* glsl */`
uniform vec3 P0, P1, P2, P3; uniform float uTime, uWidth, uWave, uSeed, uGrow;
varying vec2 vUv; varying float vS;
vec3 bez(float t) { float u = 1.0 - t; return u*u*u*P0 + 3.0*u*u*t*P1 + 3.0*u*t*t*P2 + t*t*t*P3; }
void main() {
  float s = uv.x * uGrow; vS = uv.x; vUv = uv;
  vec3 p = bez(s);
  vec3 tg = normalize(bez(min(1.0, s + 0.01)) - bez(max(0.0, s - 0.01)));
  vec3 side = normalize(cross(tg, vec3(0.0, 0.0, 1.0)) + vec3(0.0001));
  float w = uWidth * sin(3.14159 * uv.x) * (0.55 + 0.45 * sin(uv.x * 7.0 + uTime * 0.7 + uSeed));
  p += side * (uv.y - 0.5) * w;
  p += side * sin(s * 9.0 - uTime * 1.1 + uSeed) * uWave;
  p.z += sin(s * 6.0 - uTime * 0.8 + uSeed * 2.0) * uWave * 1.4;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const RIBBON_FS = GLSL_NOISE + /* glsl */`
uniform vec3 uColor; uniform float uTime, uAlpha, uSeed;
varying vec2 vUv; varying float vS;
void main() {
  float edge = 1.0 - abs(vUv.y - 0.5) * 2.0;
  float streak = fbm(vec2(vUv.x * 7.0 - uTime * 0.35 + uSeed, vUv.y * 3.0 + uSeed));
  float core = smoothstep(0.6, 1.0, edge) * 0.6;
  float a = (smoothstep(0.0, 0.7, edge) * smoothstep(0.32, 0.75, streak) + core * streak) * smoothstep(0.0, 0.18, vS) * smoothstep(1.0, 0.7, vS) * uAlpha;
  gl_FragColor = vec4(uColor * a, a);
}`;

export class Ribbon {
  constructor(scene, pts, { color = 0xffa24a, width = 0.03, wave = 0.01, alpha = 0.55, seed = Math.random() * 10, segs = 96 } = {}) {
    this.u = {
      P0: { value: pts[0].clone() }, P1: { value: pts[1].clone() }, P2: { value: pts[2].clone() }, P3: { value: pts[3].clone() },
      uTime: { value: 0 }, uWidth: { value: width }, uWave: { value: wave }, uSeed: { value: seed }, uGrow: { value: 1 },
      uColor: { value: new THREE.Color(color).multiplyScalar(1.6) }, uAlpha: { value: alpha },
    };
    this.alpha = alpha; this.target = alpha; this.cur = 0;
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: RIBBON_VS, fragmentShader: RIBBON_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, segs, 1).translate(0.5, 0.5, 0), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    scene.add(this.mesh);
  }
  setPoints(pts) { for (let i = 0; i < 4; i++) this.u['P' + i].value.copy(pts[i]); }
  update(dt, t) {
    this.cur += (this.target - this.cur) * (1 - Math.exp(-2 * dt));
    this.u.uAlpha.value = this.cur;
    this.u.uTime.value = t;
    this.mesh.visible = this.cur > 0.004;
  }
}

/** A drifting set of ribbons around an anchor (the poster swirl, or aroma rising from a cup). */
export class Wisps {
  constructor(scene, { count = 5, color = 0xffa24a, seed = 3 } = {}) {
    const R = rng(seed);
    this.list = [];
    this.anchor = new THREE.Vector3();
    this.mode = 'swirl';
    this.level = 0;
    for (let i = 0; i < count; i++) {
      const r = new Ribbon(scene, [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], { color: new THREE.Color(color).offsetHSL((R() - 0.5) * 0.03, 0, (R() - 0.5) * 0.1), width: 0.02 + R() * 0.035, wave: 0.006 + R() * 0.01, alpha: 0, seed: R() * 20 });
      r.k = { ph: R() * 6.28, sp: 0.08 + R() * 0.1, len: 0.2 + R() * 0.18, h: (R() - 0.5) * 0.16, z: R() * 0.08, dir: R() < 0.5 ? -1 : 1 };
      this.list.push(r);
    }
    this._p = [0, 0, 0, 0].map(() => new THREE.Vector3());
  }
  /** level 0..1 fades them in; mode 'swirl' (wide sweeps across the front) or 'rise' (up from the anchor, drifting toward the viewer by `toward`). */
  set(level, mode, anchor, toward = 0) { this.level = level; if (mode) this.mode = mode; if (anchor) this.anchor.copy(anchor); this.toward = toward; }
  update(dt, t) {
    const A = this.anchor, P = this._p;
    this.list.forEach((r, i) => {
      const k = r.k, ph = k.ph + t * k.sp;
      if (this.mode === 'rise') {
        const sx = Math.sin(ph) * 0.02, tw = this.toward || 0;
        P[0].set(A.x + sx, A.y, A.z);
        P[1].set(A.x + Math.sin(ph * 1.3) * 0.05 + sx, A.y + 0.07, A.z + 0.02 + tw * 0.04);
        P[2].set(A.x + Math.cos(ph * 0.9) * 0.07 * k.dir, A.y + 0.15, A.z + 0.03 + tw * 0.09);
        P[3].set(A.x + Math.sin(ph * 0.7) * 0.1 * k.dir, A.y + 0.24 + k.h * 0.3, A.z + 0.02 + tw * 0.14);
      } else {
        const L = k.len, y = A.y + k.h + Math.sin(ph * 0.8) * 0.03;
        P[0].set(A.x - L * k.dir, y - 0.06, A.z + k.z);
        P[1].set(A.x - L * 0.3 * k.dir, y + 0.13 + Math.sin(ph) * 0.06, A.z + k.z + 0.04);
        P[2].set(A.x + L * 0.3 * k.dir, y - 0.13 + Math.cos(ph * 1.2) * 0.06, A.z + k.z + 0.02);
        P[3].set(A.x + L * k.dir, y + 0.05, A.z + k.z - 0.02);
      }
      r.setPoints(P);
      r.target = this.level * (0.35 + 0.25 * Math.sin(ph * 2.1 + i)) ;
      r.update(dt, t);
    });
  }
}

// ── liquid stream ─────────────────────────────────────────────────────────────────────────────
/** A falling stream between two points: a thin tube that thins as it falls, wobbling slightly. */
export class Stream {
  constructor(scene, color, radius = 0.0025, { emissive = 0 } = {}) {
    this.r = radius;
    this.mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.1, emissive, emissiveIntensity: emissive ? 0.25 : 0 });
    this.mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.7, 1, 12, 8, true).translate(0, -0.5, 0), this.mat);
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    this.flow = 0; this.target = 0;
    this._d = new THREE.Vector3();
  }
  set(a, b, on) {
    this.target = on ? 1 : 0;
    if (!a || !b) return;
    const d = this._d.subVectors(b, a);
    this.mesh.position.copy(a);
    this.mesh.scale.set(this.r, d.length(), this.r);
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.normalize());
  }
  update(dt, t) {
    this.flow += (this.target - this.flow) * (1 - Math.exp(-8 * dt));
    this.mesh.visible = this.flow > 0.03;
    const w = this.r * this.flow * (1 + Math.sin(t * 40) * 0.08);
    this.mesh.scale.x = this.mesh.scale.z = w;
  }
}

// ── a falling stream with real gravity ─────────────────────────────────────────────────────────
/**
 * Liquid leaving a spout with a small sideways speed and falling under g = 9.8 m/s²: a tube along
 * the parabola, rebuilt each frame while it flows (12 segments; cheap). `set` returns the landing
 * point at height `landY`.
 */
export class ArcStream {
  constructor(scene, color, radius = 0.0025, { emissive = 0 } = {}) {
    this.r = radius;
    this.mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.1, emissive, emissiveIntensity: emissive ? 0.25 : 0 });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.mesh.visible = false; this.mesh.renderOrder = 2; this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.flow = 0; this.target = 0;
    this.pts = Array.from({ length: 9 }, () => new THREE.Vector3());
    this.land = new THREE.Vector3();
  }
  /** Where liquid leaving `a` with sideways speed (vx, vz) lands at height landY (no drawing). */
  landing(a, vx, vz, landY, out = this.land) {
    const v0 = 0.04, dy = Math.max(0, a.y - landY);
    const T = (-v0 + Math.sqrt(v0 * v0 + 2 * 9.8 * dy)) / 9.8;
    return out.set(a.x + vx * T, landY, a.z + vz * T);
  }
  set(a, vx, vz, landY, on, flowK = 1) {
    this.target = on ? 1 : 0;
    if (!a) return null;
    const v0 = 0.04, dy = Math.max(0.002, a.y - landY);
    const T = (-v0 + Math.sqrt(v0 * v0 + 2 * 9.8 * dy)) / 9.8;
    this.pts.forEach((p, i) => { const t = (i / (this.pts.length - 1)) * T; p.set(a.x + vx * t, a.y - v0 * t - 4.9 * t * t, a.z + vz * t); });
    this.land.copy(this.pts[this.pts.length - 1]);
    if (this.flow > 0.03 || on) {
      this.mesh.geometry.dispose();
      const r = this.r * Math.max(0.35, Math.sqrt(flowK));
      this.mesh.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(this.pts), 12, r, 7, false);
    }
    return this.land;
  }
  update(dt) {
    this.flow += (this.target - this.flow) * (1 - Math.exp(-10 * dt));
    this.mesh.visible = this.flow > 0.03;
    this.mesh.scale.setScalar(1); // thickness lives in the geometry
  }
}

// ── labels ────────────────────────────────────────────────────────────────────────────────────
/**
 * A floating 3D caption: a canvas card on a plane facing +z, with an optional leader line to the
 * thing it names. Real size (height in metres) so it reads at the same physical size as the bean
 * it labels. Layer 1.
 */
export const LABEL_SCALE = 1.45; // every caption 45% bigger than first built: readable from a step back on the 27" panel

export class Label {
  constructor(scene, text, { h = 0.018, color = '#ffd9a8', sub = '', accent = '#ff6fae' } = {}) {
    h *= LABEL_SCALE;
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    const F = 96;
    g.font = `700 ${F}px "Segoe UI", sans-serif`;
    const w1 = g.measureText(text).width;
    g.font = `500 ${F * 0.66}px "Segoe UI", sans-serif`;
    const w2 = sub ? g.measureText(sub).width : 0;
    const W = Math.ceil(Math.max(w1, w2) + F * 0.9), H = Math.ceil(sub ? F * 2.05 : F * 1.45);
    c.width = W; c.height = H;
    g.fillStyle = 'rgba(14,9,7,0.92)'; g.beginPath(); g.roundRect(2, 2, W - 4, H - 4, F * 0.36); g.fill();
    g.strokeStyle = accent; g.lineWidth = 3; g.globalAlpha = 0.65; g.beginPath(); g.roundRect(2, 2, W - 4, H - 4, F * 0.36); g.stroke(); g.globalAlpha = 1;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = color; g.font = `700 ${F}px "Segoe UI", sans-serif`; g.fillText(text, W / 2, sub ? F * 0.72 : H / 2);
    if (sub) { g.fillStyle = 'rgba(250,238,222,0.95)'; g.font = `500 ${F * 0.66}px "Segoe UI", sans-serif`; g.fillText(sub, W / 2, F * 1.5); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const hh = sub ? h * 1.4 : h;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(hh * W / H, hh), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, opacity: 0 }));
    this.mesh.layers.set(1);
    this.mesh.renderOrder = 10;
    this.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0, depthWrite: false }));
    this.line.layers.set(1);
    this.line.frustumCulled = false;
    scene.add(this.mesh, this.line);
    this.o = 0; this.target = 0;
    this.anchor = null;
    this.width = hh * W / H;
  }
  /** Show at `pos`, with a leader to `anchor` (or none). */
  show(pos, anchor = null) {
    this.mesh.position.copy(pos);
    // keep the whole card on the 27" window and clear of the lesson rail on the left
    const minX = -0.215 + this.width / 2, maxX = 0.29 - this.width / 2;
    this.mesh.position.x = clamp(pos.x, minX, Math.max(minX, maxX));
    this.anchor = anchor; this.target = 1; return this;
  }
  hide() { this.target = 0; return this; }
  update(dt) {
    this.o += (this.target - this.o) * (1 - Math.exp(-6 * dt));
    this.mesh.material.opacity = this.o;
    this.mesh.visible = this.o > 0.01;
    const a = this.anchor;
    this.line.visible = !!a && this.o > 0.01;
    if (a) {
      const pa = this.line.geometry.attributes.position;
      const m = this.mesh.position;
      // the leader leaves the card's nearest edge
      const ex = clamp(a.x, m.x - this.width / 2, m.x + this.width / 2);
      const hh = this.mesh.geometry.parameters.height / 2;
      pa.setXYZ(0, ex, m.y + (a.y < m.y ? -hh : hh), m.z); pa.setXYZ(1, a.x, a.y, a.z); pa.needsUpdate = true;
      this.line.material.opacity = this.o * 0.8;
    }
  }
}
