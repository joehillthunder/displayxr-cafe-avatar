// The lesson props, all procedural and all real size (a 90 ml glass espresso cup is ~7 cm tall):
//  - Cup: a clear glass cup with a handle like the one on the reference screen. Coffee fills it from
//    the bottom; the top disc shows crema (tiger-striped) or latte art drawn as it is poured.
//  - Pitcher: a clear glass milk jug, so you can watch the foam layer grow while the milk is
//    steamed; a whirlpool texture spins on the surface and bubbles shrink from big to micro.
//  - Portafilter + steam wand: float above the cup / into the pitcher when needed.
//  - Aroma notes: little 3D tokens (chocolate, caramel, citrus, berry, jasmine, hazelnut) that drift
//    out of the steam toward the viewer.
//
// No transmission materials (an extra scene pass per eye): glass is a thin transparent lathe drawn
// after the liquid.

import * as THREE from 'three';
import { clamp, lerp, rng, smooth } from './util.js';

const glassMat = () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.09, clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6, specularIntensity: 1 });

function damp(cur, target, rate, dt) { return cur + (target - cur) * (1 - Math.exp(-rate * dt)); }

/** A canvas texture for a liquid surface that the caller redraws. CPU-backed (see CLAUDE.md). */
function surfaceCanvas(n = 512) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d', { willReadFrequently: true });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return { c, g, t, n };
}

// ── glass cup ─────────────────────────────────────────────────────────────────────────────────
export class Cup {
  constructor(scene) {
    this.group = new THREE.Group();
    this.H = 0.068; this.rB = 0.026; this.rT = 0.036; this.base = 0.006;
    const prof = [];
    for (let i = 0; i <= 16; i++) {
      const k = i / 16, y = this.base * 0.6 + k * (this.H - this.base * 0.6);
      prof.push(new THREE.Vector2(lerp(this.rB, this.rT, Math.pow(k, 0.8)) + 0.0015, y));
    }
    prof.unshift(new THREE.Vector2(0, 0), new THREE.Vector2(this.rB + 0.003, 0), new THREE.Vector2(this.rB + 0.0035, this.base * 0.6));
    const glass = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), glassMat());
    glass.renderOrder = 3;
    const thick = new THREE.Mesh(new THREE.CylinderGeometry(this.rB + 0.0025, this.rB + 0.003, this.base, 40), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.3, clearcoat: 1, depthWrite: false }));
    thick.position.y = this.base / 2; thick.renderOrder = 3;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(this.rT + 0.0015, 0.0012, 8, 48).rotateX(Math.PI / 2), glassMat());
    rim.position.y = this.H; rim.material.opacity = 0.45; rim.renderOrder = 3;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0035, 10, 28, Math.PI * 1.25), glassMat());
    handle.material.opacity = 0.32;
    handle.rotation.z = -Math.PI * 0.62; handle.position.set(this.rT + 0.006, this.H * 0.55, 0); handle.renderOrder = 3;
    // coffee: a tapered column whose top follows the fill
    this.coffeeMat = new THREE.MeshPhysicalMaterial({ color: 0x2a1207, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05 });
    this.coffee = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40, 1, false).translate(0, 0.5, 0), this.coffeeMat);
    this.coffee.renderOrder = 1;
    // milk layer for a flat white (between coffee and the top)
    this.milkMat = new THREE.MeshStandardMaterial({ color: 0xc89a6a, roughness: 0.5 });
    this.milk = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40, 1, false).translate(0, 0.5, 0), this.milkMat);
    this.milk.renderOrder = 1;
    // foam layer (the barista game: milk poured low and close stays on top as foam)
    this.foamMat = new THREE.MeshPhysicalMaterial({ color: 0xf7efe2, roughness: 0.8, sheen: 1, sheenColor: new THREE.Color(0xffffff) });
    this.foam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40, 1, false).translate(0, 0.5, 0), this.foamMat);
    this.foam.renderOrder = 1;
    // target lines for an order (espresso / milk / foam), glowing rings just outside the glass
    this.rings = [0xff9a3c, 0xe8c79a, 0xffffff].map((c) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.025, 6, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.6), toneMapped: false, transparent: true, opacity: 0.75, depthWrite: false }));
      m.visible = false; m.renderOrder = 4; this.group.add(m); return m;
    });
    // the top: crema / art, a disc with a live texture
    this.S = surfaceCanvas(512);
    this.top = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ map: this.S.t, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2 }));
    this.top.renderOrder = 2;
    this.group.add(this.coffee, this.milk, this.foam, this.top, thick, glass, rim, handle);
    this.group.traverse((o) => { if (o.isMesh && o !== glass && o !== rim && o !== handle) o.castShadow = true; });
    this.fill = 0; this.milkFill = 0; this.foamFill = 0; this.cover = 0; this.mix = 0; this.crema = 0; this.art = 0; this.artKind = 'heart';
    this.vis = 0; this.tvis = 0;
    this.pos = new THREE.Vector3();
    this.group.visible = false;
    this.drawTop(true);
    scene.add(this.group);
  }
  show(pos, on = true) { if (pos) this.pos.copy(pos); this.tvis = on ? 1 : 0; }
  reset() { this.fill = 0; this.milkFill = 0; this.foamFill = 0; this.cover = 0; this.mix = 0; this.crema = 0; this.art = 0; this.artKind = 'heart'; this.targets(null); this.drawTop(true); }
  /** Show target lines at cumulative fill fractions [espresso, +milk, +foam] (null hides them). */
  targets(list) {
    this.rings.forEach((m, i) => {
      const f = list && list[i];
      m.visible = f != null && f > 0.01 && (i === 0 || f - list[i - 1] > 0.01);
      if (!m.visible) return;
      const h = this.base + (this.H - this.base - 0.006) * f, r = this.rAt(h - this.base) + 0.0022;
      m.position.y = h; m.scale.set(r, 0.06, r);
    });
  }
  /** World point at the liquid surface centre (where streams land and steam rises). */
  surface(out = new THREE.Vector3()) { return out.set(0, this.base + this.levelH(), 0).applyMatrix4(this.group.matrixWorld); }
  levelH() { return (this.H - this.base - 0.006) * clamp(this.fill + this.milkFill + this.foamFill, 0, 1); }
  rAt(h) { return lerp(this.rB, this.rT, Math.pow(clamp(h / (this.H - this.base), 0, 1), 0.8)); }

  drawTop(force) {
    const key = `${(this.crema * 20) | 0}|${(this.art * 60) | 0}|${this.artKind}|${(this.cover * 20) | 0}|${(this.mix * 10) | 0}`;
    if (!force && key === this.topKey) return;
    this.topKey = key;
    const { g, n, t } = this.S;
    const R = rng(9);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#24100a'; g.fillRect(0, 0, n, n);
    // crema: golden brown with a darker rim and tiger flecks
    if (this.crema > 0) {
      g.globalAlpha = clamp(this.crema, 0, 1);
      const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
      r.addColorStop(0, '#d79a52'); r.addColorStop(0.7, '#b8702f'); r.addColorStop(1, '#6e3a16');
      g.fillStyle = r; g.fillRect(0, 0, n, n);
      for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${R() < 0.6 ? '90,40,12' : '245,200,140'},${0.15 + R() * 0.25})`; g.beginPath(); g.ellipse(R() * n, R() * n, 2 + R() * 10, 1 + R() * 3, R() * 3, 0, 6.3); g.fill(); }
      g.globalAlpha = 1;
    }
    // milk poured from high mixes under the crema and lightens it
    if (this.mix > 0) { g.globalAlpha = clamp(this.mix * 0.75, 0, 0.7); g.fillStyle = '#c89a6a'; g.fillRect(0, 0, n, n); g.globalAlpha = 1; }
    // a cap of foam (cappuccino): white from the middle out, a brown ring left at the rim
    if (this.cover > 0) {
      const rr = (n / 2) * (0.35 + 0.6 * clamp(this.cover, 0, 1));
      const f = g.createRadialGradient(n / 2, n / 2, rr * 0.6, n / 2, n / 2, rr);
      f.addColorStop(0, '#f8efe2'); f.addColorStop(1, 'rgba(248,239,226,0)');
      g.fillStyle = f; g.beginPath(); g.arc(n / 2, n / 2, rr, 0, 6.3); g.fill();
    }
    // latte art: a heart (or rosetta) that grows as milk is poured
    if (this.art > 0) {
      const a = smooth(clamp(this.art, 0, 1));
      g.save(); g.translate(n / 2, n / 2);
      g.fillStyle = '#f6ebdc';
      if (this.artKind === 'rosetta') {
        for (let i = 0; i < 7; i++) {
          const k = clamp(a * 7 - i, 0, 1);
          if (k <= 0) continue;
          const y = 150 - i * 44, w = (150 - i * 15) * k;
          g.beginPath(); g.ellipse(0, y, w, 26 * k, 0, Math.PI, 0); g.lineTo(w * 0.86, y + 8); g.ellipse(0, y + 8, w * 0.86, 18 * k, 0, 0, Math.PI, true); g.fill();
        }
        g.fillRect(-4, -170 * a, 8, 330 * a);
      } else {
        const s = 0.25 + 0.75 * a;
        g.scale(s, s);
        g.beginPath(); g.moveTo(0, 150); g.bezierCurveTo(-260, -30, -120, -220, 0, -90); g.bezierCurveTo(120, -220, 260, -30, 0, 150); g.fill();
        // the pull-through line
        if (a > 0.85) { g.strokeStyle = '#c7884a'; g.lineWidth = 10; g.globalAlpha = (a - 0.85) / 0.15; g.beginPath(); g.moveTo(0, -150); g.lineTo(0, 110); g.stroke(); }
      }
      g.restore();
    }
    t.needsUpdate = true;
  }

  update(dt) {
    this.vis = damp(this.vis, this.tvis, 4, dt);
    this.group.visible = this.vis > 0.01;
    this.group.position.copy(this.pos);
    this.group.scale.setScalar(smooth(clamp(this.vis, 0, 1)));
    const b = this.base, hc = (this.H - b - 0.006) * clamp(this.fill, 0, 1), hm = (this.H - b - 0.006) * clamp(this.milkFill, 0, 1);
    this.coffee.visible = hc > 0.0005;
    this.coffee.position.y = b;
    const rc = this.rAt(hc);
    this.coffee.scale.set(rc, hc || 0.0001, rc);
    this.coffee.geometry.parameters; // tapered by scaling: close enough at these sizes
    this.milk.visible = hm > 0.0005;
    this.milk.position.y = b + hc;
    const rm = this.rAt(hc + hm);
    this.milk.scale.set(rm, hm || 0.0001, rm);
    const hf = (this.H - b - 0.006) * clamp(this.foamFill, 0, 1);
    this.foam.visible = hf > 0.0005;
    this.foam.position.y = b + hc + hm;
    const rf = this.rAt(hc + hm + hf);
    this.foam.scale.set(rf, hf || 0.0001, rf);
    const top = this.levelH();
    this.top.visible = top > 0.002;
    this.top.position.y = b + top + 0.0004;
    const rt = this.rAt(top) - 0.0004;
    this.top.scale.set(rt, 1, rt);
    this.drawTop();
  }
}

// ── milk pitcher ──────────────────────────────────────────────────────────────────────────────
export class Pitcher {
  constructor(scene) {
    this.group = new THREE.Group();
    this.H = 0.105; this.rB = 0.036; this.rT = 0.03;
    const prof = [new THREE.Vector2(0, 0), new THREE.Vector2(this.rB, 0)];
    for (let i = 1; i <= 16; i++) { const k = i / 16; prof.push(new THREE.Vector2(this.rB + Math.sin(k * Math.PI * 0.8) * 0.004 - k * (this.rB - this.rT), k * this.H)); }
    const glass = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), glassMat());
    glass.material.opacity = 0.14; glass.renderOrder = 3;
    // the spout: a small pinched lip at the front-left
    const spout = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.022, 16, 1, true, -0.9, 1.8).rotateZ(Math.PI / 2.4), glassMat());
    spout.position.set(-this.rT - 0.004, this.H - 0.002, 0); spout.renderOrder = 3;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 10, 28, Math.PI), glassMat());
    handle.material.opacity = 0.3; handle.rotation.z = -Math.PI / 2; handle.position.set(this.rB - 0.002, this.H * 0.52, 0); handle.renderOrder = 3;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(this.rT, 0.0013, 8, 48).rotateX(Math.PI / 2), glassMat());
    rim.position.y = this.H; rim.material.opacity = 0.5;
    // milk (liquid) and foam (stretched air) layers
    this.milkMat = new THREE.MeshPhysicalMaterial({ color: 0xf4efe6, roughness: 0.35, sheen: 0.5, sheenColor: new THREE.Color(0xffffff) });
    this.milk = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40).translate(0, 0.5, 0), this.milkMat);
    this.foamMat = new THREE.MeshPhysicalMaterial({ color: 0xfffaf2, roughness: 0.75, sheen: 1, sheenColor: new THREE.Color(0xffffff), transparent: true, opacity: 0.96 });
    this.foam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40).translate(0, 0.5, 0), this.foamMat);
    this.milk.renderOrder = this.foam.renderOrder = 1;
    // the whirlpool on top
    this.S = surfaceCanvas(256);
    this.swirl = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ map: this.S.t, roughness: 0.25, clearcoat: 0.8 }));
    this.swirl.renderOrder = 2;
    this.drawSwirl();
    // bubbles in the foam: big while stretching, micro once textured
    this.bubN = 60;
    this.bub = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.55, clearcoat: 1, depthWrite: false }), this.bubN);
    this.bub.renderOrder = 2;
    const R = rng(21);
    this.bubs = Array.from({ length: this.bubN }, () => ({ a: R() * 6.28, r: R(), h: R(), s: 0.5 + R() * 0.8, ph: R() * 6.28 }));
    this.group.add(this.milk, this.foam, this.swirl, this.bub, glass, spout, handle, rim);
    this.group.traverse((o) => { if (o === this.milk || o === this.foam) o.castShadow = true; });
    // a steam wand, entering from above-right at an angle
    const steel = new THREE.MeshStandardMaterial({ color: 0xd9dde2, metalness: 1, roughness: 0.18 });
    this.wand = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.2, 14).translate(0, 0.1, 0), steel);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 12, 8), steel);
    const knuckle = new THREE.Mesh(new THREE.SphereGeometry(0.007, 14, 10), steel); knuckle.position.y = 0.2;
    this.wand.add(tube, tip, knuckle);
    this.wand.rotation.z = -0.35;
    this.wand.visible = false;
    scene.add(this.wand);
    this.level = 0.42; this.foamH = 0; this.bubSize = 1; this.spin = 0; this.spinV = 0; this.temp = 4;
    this.vis = 0; this.tvis = 0; this.wandOn = 0; this.twand = 0; this.wandDepth = 0;
    this.tilt = 0; this.ttilt = 0; this.yaw = 0.5; this.tyaw = 0.5; this.pitch = 0.32; this.tpitch = 0.32;
    this.pos = new THREE.Vector3();
    this.group.visible = false;
    this._m = new THREE.Matrix4(); this._v = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3();
    scene.add(this.group);
  }
  show(pos, on = true) { if (pos) this.pos.copy(pos); this.tvis = on ? 1 : 0; }
  reset() { this.level = 0.42; this.foamH = 0; this.bubSize = 1; this.temp = 4; this.spinV = 0; this.ttilt = 0; this.tyaw = 0.5; this.tpitch = 0.32; }
  drawSwirl() {
    const { g, n, t } = this.S;
    g.fillStyle = '#fbf6ee'; g.fillRect(0, 0, n, n);
    g.translate(n / 2, n / 2);
    for (let i = 0; i < 5; i++) {
      g.strokeStyle = `rgba(200,185,160,${0.35 - i * 0.04})`; g.lineWidth = 7 - i;
      g.beginPath();
      for (let a = 0; a < 14; a += 0.08) { const r = a * 9 + i * 4; g.lineTo(Math.cos(a + i * 1.25) * r, Math.sin(a + i * 1.25) * r); }
      g.stroke();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    t.needsUpdate = true;
  }
  /** Top-of-milk world point (where the wand tip goes). */
  surface(out = new THREE.Vector3()) { return out.set(0, (this.level + this.foamH) * this.H, 0).applyMatrix4(this.group.matrixWorld); }
  /** The spout lip, world. */
  spoutWorld(out = new THREE.Vector3()) { return out.set(-this.rT - 0.012, this.H - 0.004, 0).applyMatrix4(this.group.matrixWorld); }

  update(dt, t) {
    this.vis = damp(this.vis, this.tvis, 4, dt);
    this.group.visible = this.vis > 0.01;
    this.tilt = damp(this.tilt, this.ttilt, 2.5, dt);
    this.group.position.copy(this.pos);
    this.yaw = damp(this.yaw, this.tyaw, 2.5, dt); this.pitch = damp(this.pitch, this.tpitch, 2.5, dt);
    this.group.rotation.set(this.pitch, this.yaw, this.tilt); // tipped toward you while steaming so the whirlpool shows; spout to −x to pour
    this.group.scale.setScalar((this.size || 1) * smooth(clamp(this.vis, 0, 1)));
    const H = this.H, lv = this.level * H, fh = this.foamH * H;
    const r = (h) => lerp(this.rB, this.rT, clamp(h / H, 0, 1)) - 0.0012;
    this.milk.scale.set(r(lv / 2), Math.max(0.0001, lv), r(lv / 2));
    this.foam.visible = fh > 0.0008;
    this.foam.position.y = lv;
    this.foam.scale.set(r(lv + fh / 2), Math.max(0.0001, fh), r(lv + fh / 2));
    this.swirl.position.y = lv + fh + 0.0004;
    const rs = r(lv + fh); this.swirl.scale.set(rs, 1, rs);
    this.spin += this.spinV * dt;
    this.swirl.rotation.y = -this.spin;
    // bubbles live in the foam band and ride the whirlpool
    for (let i = 0; i < this.bubN; i++) {
      const b = this.bubs[i];
      const a = b.a + this.spin * (0.6 + b.r * 0.4);
      const rr = rs * (0.2 + b.r * 0.75);
      const y = lv + Math.max(fh, 0.004) * b.h + Math.sin(t * 2 + b.ph) * 0.0005;
      const s = (0.0007 + 0.0022 * this.bubSize) * b.s * (fh > 0.001 || this.wandOn > 0.5 ? 1 : 0);
      this._m.compose(this._v.set(Math.cos(a) * rr, y, Math.sin(a) * rr), this._q, this._s.set(s, s, s));
      this.bub.setMatrixAt(i, this._m);
    }
    this.bub.instanceMatrix.needsUpdate = true;
    // wand: tip just under the surface (stretch) or deeper and off-centre (texture)
    this.wandOn = damp(this.wandOn, this.twand, 5, dt);
    this.wand.visible = this.wandOn > 0.02 && this.group.visible;
    if (this.wand.visible) {
      this.group.updateMatrixWorld();
      const p = this._v.set(-0.009, (this.level + this.foamH) * H - 0.004 - this.wandDepth * 0.02, 0.006).applyMatrix4(this.group.matrixWorld);
      this.wand.position.copy(p);
      this.wand.position.y += (1 - this.wandOn) * 0.12;
    }
  }
}

// ── portafilter ───────────────────────────────────────────────────────────────────────────────
export class Portafilter {
  constructor(scene) {
    const steel = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, metalness: 1, roughness: 0.22 });
    const black = new THREE.MeshStandardMaterial({ color: 0x18120f, roughness: 0.45 });
    this.group = new THREE.Group();
    const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.027, 0.024, 36), steel);
    const ears = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.003, 8, 36).rotateX(Math.PI / 2), steel); ears.position.y = 0.011;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.007, 0.04, 12).rotateZ(Math.PI / 2), steel); neck.position.set(0.048, 0.002, 0);
    const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.075, 6, 14).rotateZ(Math.PI / 2 - 0.12), black); handle.position.set(0.11, -0.004, 0);
    this.spouts = [-1, 1].map((s) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.0045, 0.014, 10), steel); m.position.set(0, -0.018, s * 0.008); return m; });
    const under = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.01, 20), steel); under.position.y = -0.014;
    // a top of tamped grounds
    const puck = new THREE.Mesh(new THREE.CircleGeometry(0.028, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a1f10, roughness: 0.95 })); puck.position.y = 0.0121;
    this.group.add(basket, ears, neck, handle, under, puck, ...this.spouts);
    this.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.group.rotation.y = -0.5;
    this.group.visible = false;
    this.vis = 0; this.tvis = 0; this.pos = new THREE.Vector3();
    scene.add(this.group);
  }
  show(pos, on = true) { if (pos) this.pos.copy(pos); this.tvis = on ? 1 : 0; }
  spoutWorld(i, out = new THREE.Vector3()) { this.group.updateMatrixWorld(); return this.spouts[i].getWorldPosition(out).add(new THREE.Vector3(0, -0.007, 0)); }
  update(dt, t) {
    this.vis = damp(this.vis, this.tvis, 4, dt);
    this.group.visible = this.vis > 0.01;
    this.group.position.set(this.pos.x, this.pos.y + (1 - this.vis) * 0.05 + Math.sin(t * 1.4) * 0.001, this.pos.z);
    this.group.scale.setScalar(smooth(clamp(this.vis, 0, 1)));
  }
}

// ── aroma notes ───────────────────────────────────────────────────────────────────────────────
export const NOTES = [
  { id: 'chocolate', name: 'Chocolate', sub: 'medium & dark roasts' },
  { id: 'caramel', name: 'Caramel', sub: 'browned sugars' },
  { id: 'citrus', name: 'Citrus', sub: 'bright light roasts' },
  { id: 'berry', name: 'Berry', sub: 'natural-process' },
  { id: 'jasmine', name: 'Jasmine', sub: 'floral highlands' },
  { id: 'hazelnut', name: 'Hazelnut', sub: 'nutty, toasty' },
];

function noteToken(id) {
  const g = new THREE.Group();
  const M = (o) => new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 0.6, ...o });
  if (id === 'chocolate') {
    const m = M({ color: 0x3b1d10, roughness: 0.3 });
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.011, 0.006), m); b.position.set((i - 0.5) * 0.012, (j - 0.5) * 0.012, 0); g.add(b); }
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 0.003), m); base.position.z = -0.003; g.add(base);
  } else if (id === 'caramel') {
    const m = M({ color: 0xc8701e, roughness: 0.08, clearcoat: 1, emissive: 0x3a1600, emissiveIntensity: 0.5 });
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.009, 20, 14), m);
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.0085, 0.016, 20), m); c.position.y = 0.011;
    g.add(s, c);
  } else if (id === 'citrus') {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = '#f39a1e'; x.beginPath(); x.arc(64, 64, 64, 0, 7); x.fill();
    x.fillStyle = '#fff2cf'; x.beginPath(); x.arc(64, 64, 56, 0, 7); x.fill();
    x.fillStyle = '#ffb732';
    for (let i = 0; i < 9; i++) { x.beginPath(); x.moveTo(64, 64); x.arc(64, 64, 52, (i / 9) * 6.283 + 0.05, ((i + 1) / 9) * 6.283 - 0.05); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const side = M({ color: 0xf39a1e }), face = M({ map: t, roughness: 0.4, emissive: 0x402000, emissiveIntensity: 0.3 });
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.004, 32).rotateX(Math.PI / 2), [side, face, face]));
  } else if (id === 'berry') {
    const m = M({ color: 0x6b0f2a, roughness: 0.2, clearcoat: 1 });
    for (const [x, y, z] of [[0, 0, 0], [0.008, 0.004, -0.002], [-0.007, 0.005, 0.001], [0.002, -0.008, 0.002], [-0.003, 0.012, -0.003]]) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 16, 12), m); s.position.set(x, y, z); g.add(s); }
  } else if (id === 'jasmine') {
    const pm = M({ color: 0xfffaf0, roughness: 0.5, sheen: 1, sheenColor: new THREE.Color(0xffffff) });
    for (let i = 0; i < 5; i++) { const p = new THREE.Mesh(new THREE.SphereGeometry(0.008, 16, 10), pm); p.scale.set(0.55, 1, 0.18); const a = (i / 5) * Math.PI * 2; p.position.set(Math.sin(a) * 0.008, Math.cos(a) * 0.008, 0); p.rotation.z = -a; g.add(p); }
    const c = new THREE.Mesh(new THREE.SphereGeometry(0.003, 12, 8), M({ color: 0xffd23a, emissive: 0x553300, emissiveIntensity: 0.6 })); c.position.z = 0.002; g.add(c);
  } else if (id === 'hazelnut') {
    const nut = new THREE.Mesh(new THREE.SphereGeometry(0.01, 20, 14), M({ color: 0x8a5428, roughness: 0.45 })); nut.scale.set(1, 1.1, 1);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.35), M({ color: 0xc9a46a, roughness: 0.8 })); cap.position.y = 0.002;
    g.add(nut, cap);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

/** The six tokens: each rises from a source point, drifts toward the viewer, hangs, and fades. */
export class AromaNotes {
  constructor(scene, makeLabel) {
    this.items = NOTES.map((n, i) => {
      const token = noteToken(n.id);
      token.visible = false;
      scene.add(token);
      return { ...n, token, label: makeLabel(n.name, n.sub), k: -1, i, from: new THREE.Vector3(), to: new THREE.Vector3() };
    });
    this.t = 0;
  }
  /** Release note `id` from `from` toward `to` (both world). */
  release(id, from, to) {
    const it = this.items.find((x) => x.id === id);
    if (!it) return;
    it.from.copy(from); it.to.copy(to); it.k = 0;
  }
  clear() { for (const it of this.items) { if (it.k >= 0 && it.k < 0.92) it.k = 0.92; } }
  update(dt) {
    this.t += dt;
    for (const it of this.items) {
      const tk = it.token;
      if (it.k < 0) { tk.visible = false; it.label.hide(); continue; }
      it.k = Math.min(1, it.k + dt / 9); // 9 s life
      const rise = smooth(clamp(it.k / 0.25, 0, 1));
      const fade = 1 - smooth(clamp((it.k - 0.88) / 0.12, 0, 1));
      tk.visible = fade > 0.01;
      tk.position.lerpVectors(it.from, it.to, rise);
      tk.position.y += Math.sin(this.t * 1.3 + it.i) * 0.004;
      tk.rotation.set(Math.sin(this.t * 0.8 + it.i) * 0.4, this.t * 0.9 + it.i, 0);
      tk.scale.setScalar(Math.max(0.001, rise * fade) * 1.25);
      if (rise > 0.6 && fade > 0.5) it.label.show(tk.position.clone().add(new THREE.Vector3(0, 0.03, 0)), null); else it.label.hide();
      if (it.k >= 1) it.k = -1;
    }
  }
}
