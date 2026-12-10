// Ella, the robot barista (shared with displayxr-ella-barista): an original procedural avatar. A glossy white humanoid on a hover column
// behind the counter, with a brown barista apron, a headset mic, glowing ear rings and a black glass
// face screen whose eyes and mouth are drawn live (moods, blinks, gaze, lip flap while she talks).
//
// Motion is target-driven: the director sets where Ella stands (rail x), her lean and turn, where she
// looks, and where each hand should be; Ella eases toward the targets every frame. Arms are solved
// with analytic two-bone IK in world space (shoulder → elbow → wrist, elbows out and back), and a hand
// can hold a prop, which then follows the hand with the offset it had when grabbed.
//
// She looks at the viewer: on a 3D display that is the tracked eye position (the stage's eye cameras),
// in 2D it is the camera nudged toward the pointer.

import * as THREE from 'three';
import { clamp } from './util.js';

export const ELLA_Z = -0.36; // metres behind the glass: a life-size bust in the display's comfort zone
const L1 = 0.31, L2 = 0.29, PALM = 0.07;
const SHOULDER = (s) => new THREE.Vector3(s * 0.205, 0.41, 0); // in the waist frame
const WAIST_Y = 1.0;
const Y = new THREE.Vector3(0, 1, 0);

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _m = new THREE.Matrix4();
const _e = new THREE.Vector3(), _f = new THREE.Vector3(), _g = new THREE.Vector3(), _h = new THREE.Vector3(), _i = new THREE.Vector3(), _j = new THREE.Vector3(), _k = new THREE.Vector3(), _l = new THREE.Vector3(), _l2 = new THREE.Vector3();
const _k2 = new THREE.Vector3();
const _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4();

function damp(cur, target, rate, dt) { return cur + (target - cur) * (1 - Math.exp(-rate * dt)); }

export class Ella {
  constructor(scene) {
    this.scene = scene;
    this.x = 0; this.tx = 0;
    this.yaw = 0; this.tyaw = 0;
    this.lean = 0; this.tlean = 0;
    this.lookAt = new THREE.Vector3(0, 1.5, 2.5);
    this.lookTarget = null; // a Vector3 to look at, or null = the viewer
    this.viewer = new THREE.Vector3(0, 1.45, 2.6);
    this.mood = 'happy';
    this.talk = 0; // seconds of lip flap left
    this.blinkT = 2; this.blink = 0;
    this.t = 0;
    this.speed = 0; // hand speed, for the servo sound
    this.L1 = L1; this.L2 = L2; // arm segment lengths (the Tripo body brings its own)
    this.skin = null;
    this.build();
    this.hands = {};
    for (const s of [-1, 1]) {
      const key = s < 0 ? 'L' : 'R';
      const rest = this.restPos(s, new THREE.Vector3());
      this.hands[key] = { s, pos: rest.clone(), target: null, curl: 0.25, tcurl: 0.25, held: null, offset: new THREE.Vector3(), palm: null, rate: 7, ...this.arm[key] };
    }
    this.update(0.016);
  }

  // ── model ──────────────────────────────────────────────────────────────────────────────────
  build() {
    const white = (this.white = new THREE.MeshPhysicalMaterial({ color: 0xf4f2ef, roughness: 0.28, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.12 }));
    const dark = (this.dark = new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.35, metalness: 0.6 }));
    const glow = (this.glow = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xff9a4a, emissiveIntensity: 2.2 }));
    const root = (this.root = new THREE.Group());
    root.position.set(0, 0, ELLA_Z);
    this.scene.add(root);

    // hover column (mostly hidden behind the counter) and a floor ring of light
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.9, 28), dark); col.position.y = 0.5;
    const ringL = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.008, 8, 40).rotateX(Math.PI / 2), glow); ringL.position.y = 0.3;
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.04, 36), dark); pad.position.y = 0.05;
    root.add(col, ringL, pad);

    const waist = (this.waist = new THREE.Group());
    waist.position.y = WAIST_Y;
    root.add(waist);
    const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.12, 28, 18), white); pelvis.scale.set(1, 0.55, 0.8);
    const hipRing = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.01, 8, 36).rotateX(Math.PI / 2), dark); hipRing.position.y = 0.03; hipRing.scale.set(1.08, 1, 0.82);
    waist.add(pelvis, hipRing);

    // torso: a lathe from waist to neck, flattened front-to-back
    const prof = [[0, 0.0], [0.1, 0.02], [0.112, 0.08], [0.122, 0.15], [0.148, 0.25], [0.163, 0.33], [0.158, 0.39], [0.128, 0.445], [0.07, 0.485], [0, 0.495]].map(([r, y]) => new THREE.Vector2(r, y));
    const torso = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), white); torso.scale.z = 0.78;
    waist.add(torso);
    // apron with straps and an embroidered name
    const apronTex = (() => {
      const c = document.createElement('canvas'); c.width = 512; c.height = 512;
      const g = c.getContext('2d');
      g.fillStyle = '#5a3420'; g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,220,190'},0.05)`; g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); }
      g.setLineDash([10, 8]); g.strokeStyle = '#e8b07a'; g.lineWidth = 4; g.strokeRect(150, 30, 212, 452);
      g.setLineDash([]);
      g.fillStyle = '#f3d6b5'; g.font = 'italic 700 74px "Segoe Script", cursive'; g.textAlign = 'center'; g.fillText('Ella', 256, 170);
      g.strokeStyle = '#f3d6b5'; g.lineWidth = 6;
      g.beginPath(); g.moveTo(222, 230); g.lineTo(228, 290); g.quadraticCurveTo(256, 302, 284, 290); g.lineTo(290, 230); g.closePath(); g.stroke();
      g.beginPath(); g.arc(300, 258, 14, -1.2, 1.2); g.stroke();
      for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(240 + i * 16, 220); g.bezierCurveTo(232 + i * 16, 205, 248 + i * 16, 196, 240 + i * 16, 182); g.stroke(); }
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(170, 360, 172, 90); g.strokeStyle = '#e8b07a'; g.setLineDash([8, 6]); g.lineWidth = 3; g.strokeRect(170, 360, 172, 90);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const apronMat = new THREE.MeshStandardMaterial({ map: apronTex, roughness: 0.92, side: THREE.DoubleSide });
    const apron = new THREE.Mesh(new THREE.CylinderGeometry(0.168, 0.2, 0.46, 32, 4, true, -1.15, 2.3), apronMat);
    apron.position.set(0, 0.08, 0.006); apron.scale.z = 0.86;
    waist.add(apron);
    for (const s of [-1, 1]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.17, 0.006), apronMat);
      strap.position.set(s * 0.075, 0.385, 0.117); strap.rotation.set(-0.35, 0, s * 0.42);
      waist.add(strap);
    }
    // chest light: pulses while she talks
    this.chestMat = new THREE.MeshStandardMaterial({ color: 0, emissive: 0xff7ab0, emissiveIntensity: 1.2 });
    const chest = new THREE.Mesh(new THREE.CircleGeometry(0.014, 24), this.chestMat);
    chest.position.set(0.075, 0.36, 0.128); chest.rotation.y = 0.35;
    waist.add(chest);
    // shoulders
    for (const s of [-1, 1]) {
      const sh = new THREE.Mesh(new THREE.SphereGeometry(0.058, 24, 16), white); sh.position.copy(SHOULDER(s));
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.006, 8, 30), glow); band.position.copy(SHOULDER(s)); band.position.x += s * 0.03; band.rotation.y = Math.PI / 2;
      waist.add(sh, band);
    }

    // neck + head
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.08, 20), dark); neck.position.y = 0.52;
    waist.add(neck);
    for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.004, 6, 24).rotateX(Math.PI / 2), white); r.position.y = 0.5 + i * 0.02; waist.add(r); }
    const head = (this.head = new THREE.Group());
    head.position.y = 0.56;
    head.rotation.order = 'YXZ';
    waist.add(head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.125, 40, 28), white); skull.position.y = 0.11; skull.scale.set(1, 1.06, 0.98);
    head.add(skull);
    // face screen: a front patch of a slightly larger sphere with a live canvas
    // A CPU-backed 2D canvas (willReadFrequently): uploading a GPU canvas to WebGL forces a readback and
    // stalls the woven frame. No shadowBlur either; the bloom pass makes the glow.
    this.faceCanvas = document.createElement('canvas'); this.faceCanvas.width = 512; this.faceCanvas.height = 320;
    this.faceCtx = this.faceCanvas.getContext('2d', { willReadFrequently: true });
    this.faceTex = new THREE.CanvasTexture(this.faceCanvas); this.faceTex.colorSpace = THREE.SRGBColorSpace;
    const faceMat = (this.faceMat = new THREE.MeshStandardMaterial({ color: 0x07080b, roughness: 0.12, metalness: 0.4, emissive: 0xffffff, emissiveMap: this.faceTex, emissiveIntensity: 1.7, envMapIntensity: 1.6 }));
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.1275, 40, 24, Math.PI / 2 - 0.95, 1.9, 0.95, 1.05), faceMat);
    face.position.y = 0.11; face.scale.set(1, 1.06, 0.98);
    head.add(face);
    // ears with glow rings, a headset boom mic, and a little antenna
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.03, 28).rotateZ(Math.PI / 2), white); ear.position.set(s * 0.126, 0.1, 0);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 8, 28).rotateY(Math.PI / 2), glow); ring.position.set(s * 0.142, 0.1, 0);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.006, 24).rotateZ(Math.PI / 2), dark); cap.position.set(s * 0.142, 0.1, 0);
      head.add(ear, ring, cap);
    }
    const boom = new THREE.CatmullRomCurve3([new THREE.Vector3(0.142, 0.09, 0.01), new THREE.Vector3(0.13, 0.04, 0.07), new THREE.Vector3(0.08, 0.02, 0.12), new THREE.Vector3(0.04, 0.025, 0.135)]);
    head.add(new THREE.Mesh(new THREE.TubeGeometry(boom, 20, 0.0035, 6), dark));
    const mic = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.012, 4, 8).rotateZ(Math.PI / 2), dark); mic.position.set(0.034, 0.025, 0.136); head.add(mic);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.004, 0.05, 8), dark); ant.position.set(0.04, 0.25, -0.02); ant.rotation.z = -0.25; head.add(ant);
    this.antTip = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 8), new THREE.MeshStandardMaterial({ color: 0, emissive: 0xff7ab0, emissiveIntensity: 2.5 }));
    this.antTip.position.set(0.047, 0.277, -0.02); head.add(this.antTip);

    // arms: built in world space (IK places them every frame)
    this.arm = {};
    const upperG = new THREE.CapsuleGeometry(0.04, L1 - 0.08, 6, 16).translate(0, L1 / 2, 0);
    const foreG = new THREE.CapsuleGeometry(0.034, L2 - 0.068, 6, 16).translate(0, L2 / 2, 0);
    for (const s of [-1, 1]) {
      const upper = new THREE.Mesh(upperG, white);
      const fore = new THREE.Mesh(foreG, white);
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.043, 16, 12), dark);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.007, 8, 20).rotateX(Math.PI / 2), glow); cuff.position.y = L2 - 0.035; fore.add(cuff);
      const hand = new THREE.Group();
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.066, 0.026), dark); palm.position.y = 0.035;
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.05, 0.01), white); back.position.set(0, 0.035, -0.016);
      hand.add(palm, back);
      const fingers = [];
      const segG = new THREE.BoxGeometry(0.014, 0.03, 0.016).translate(0, 0.015, 0);
      for (let f = 0; f < 4; f++) {
        const thumb = f === 3;
        const base = new THREE.Group();
        if (thumb) { base.position.set(-s * 0.033, 0.02, 0.006); base.rotation.z = s * 1.0; } else base.position.set((f - 1) * 0.02, 0.068, 0);
        const p1 = new THREE.Mesh(segG, dark);
        const mid = new THREE.Group(); mid.position.y = 0.03;
        const p2 = new THREE.Mesh(segG, white); p2.scale.set(0.9, 0.8, 0.9);
        mid.add(p2); base.add(p1, mid);
        hand.add(base);
        fingers.push({ base, mid, thumb });
      }
      for (const m of [upper, fore, elbow, palm, back]) m.castShadow = true;
      this.scene.add(upper, fore, elbow, hand);
      this.arm[s < 0 ? 'L' : 'R'] = { upper, fore, elbow, hand, fingers };
    }
    root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  }

  /**
   * Swap the procedural body for a rigged Tripo model (an EllaSkin): hide every procedural mesh,
   * take the model's arm lengths for the IK, and keep the same targets, face and behaviour.
   */
  useSkin(skin) {
    if (!skin?.ok) return false;
    this.skin = skin;
    this.L1 = skin.L1; this.L2 = skin.L2;
    for (const o of this.root.children) if (o !== skin.model) o.visible = false;
    for (const k of ['L', 'R']) for (const m of ['upper', 'fore', 'elbow', 'hand']) this.arm[k][m].visible = false;
    return true;
  }

  // ── posing helpers ─────────────────────────────────────────────────────────────────────────
  /** World point of a waist-frame point. */
  toWorld(v, out) { this.waist.updateWorldMatrix(true, false); return out.copy(v).applyMatrix4(this.waist.matrixWorld); }

  restPos(s, out) {
    const sw = Math.sin(this.t * 1.3 + s) * 0.006;
    return this.toWorld(_a.set(s * 0.19, 0.12 + sw, 0.17), out);
  }

  /** A resting hand must not sit inside the machine or grinder: pull `p` back toward the shoulder until clear. */
  clearOf(p, S) {
    if (!S || !this.obstacles?.length) return p;
    const boxes = this.obstacleBoxes();
    // props on the counter (not held) count too: a resting hand should not sit on the kettle
    const inProp = (q) => (this.restProps || []).some((pr) => {
      if (this.hands.L.held === pr || this.hands.R.held === pr) return false;
      const c = pr.group.position;
      return Math.abs(q.x - c.x) < 0.13 && Math.abs(q.z - c.z) < 0.1 && q.y < c.y + 0.24;
    });
    const from = _f.copy(p);
    for (let i = 0; i < 12 && (this.penetration(p, boxes, true) > 0 || inProp(p)); i++) p.lerpVectors(from, S, (i + 1) / 14);
    return p;
  }

  /** Point `hand` ('L' | 'R') at a world target, or back to rest with null. */
  reach(hand, target, { curl, rate, palm } = {}) {
    const h = this.hands[hand];
    h.target = target ? (h.target || new THREE.Vector3()).copy(target) : null;
    if (curl != null) h.tcurl = curl;
    h.rate = rate ?? 7;
    h.palm = palm || null;
  }

  grab(hand, prop) {
    const h = this.hands[hand];
    h.held = prop;
    prop.group.updateMatrixWorld();
    h.offset.copy(prop.group.position).sub(h.pos);
    h.offset0 = h.offset.clone(); h.yaw0 = prop.group.rotation.y;
    h.tcurl = 0.85;
  }

  release(hand) {
    const h = this.hands[hand];
    const p = h.held;
    h.held = null;
    h.tcurl = 0.25;
    return p;
  }

  /** Hand target that puts `prop`'s grip point at world `pos` (its group origin goes to pos). */
  gripTarget(prop, pos, out = new THREE.Vector3()) {
    return out.copy(prop.grip).applyQuaternion(prop.group.quaternion).add(pos);
  }

  say(text, mood) {
    this.talk = Math.max(this.talk, 0.9 + text.length * 0.062);
    if (mood) this.mood = mood;
  }

  // ── per frame ──────────────────────────────────────────────────────────────────────────────
  update(dt) {
    this.t += dt;
    this.x = damp(this.x, this.tx, 2.6, dt);
    // turn toward the work: the mean bearing of the hand targets (a barista faces what she handles)
    // (each hand's target brought in front of that hand's shoulder, so neither arm crosses her body)
    // (this.faceAt = { p, s } for one frame overrides: face where that hand is heading, e.g. while carrying)
    let sum = 0, n = 0;
    const aims = this.faceAt ? [{ target: this.faceAt.p, s: this.faceAt.s }] : ['L', 'R'].map((k) => this.hands?.[k]).filter((h) => h?.target);
    this.faceAt = null;
    for (const h of aims) {
      const vx = h.target.x - this.root.position.x, vz = Math.max(0.05, h.target.z - this.root.position.z);
      const dist = Math.hypot(vx, vz);
      sum += Math.atan2(vx, vz) - h.s * Math.asin(clamp(0.15 / dist, 0, 0.9)); n++;
    }
    const autoYaw = n ? clamp(sum / n, -1.15, 1.15) : 0;
    this.autoYaw = damp(this.autoYaw || 0, autoYaw, 2.5, dt);
    this.yaw = damp(this.yaw, this.tyaw + this.autoYaw, 3, dt);
    this.lean = damp(this.lean, this.tlean, 3, dt);
    this.root.position.x = this.x;
    this.root.position.y = (this.baseY || 0) + Math.sin(this.t * 1.6) * 0.004; // baseY: hover height (the life-size skin is lifted to eye level)
    this.root.rotation.y = this.yaw;
    // lean in when a hand target is beyond the arm's reach (worked out from last frame's shoulders),
    // the way a barista bends over the counter; shorter arms (the Tripo body) lean more
    let short = 0;
    for (const k of ['L', 'R']) {
      const h = this.hands?.[k];
      if (h?.target && h.S) short = Math.max(short, h.target.distanceTo(h.S) - (this.L1 + this.L2 + PALM * 0.8));
    }
    this.autoLean = damp(this.autoLean || 0, clamp(short * 5, 0, 0.5), 5, dt);
    this.waist.rotation.x = this.lean + this.autoLean + Math.sin(this.t * 1.1) * 0.006;
    this.waist.rotation.z = Math.sin(this.t * 0.7) * 0.01;
    this.root.updateMatrixWorld(true);

    // head: toward the look target (the viewer unless told otherwise), within comfortable limits
    const want = this.lookTarget || this.viewer;
    this.lookAt.lerp(want, 1 - Math.exp(-6 * dt));
    const hp = this.head.getWorldPosition(_a);
    const local = this.waist.worldToLocal(_b.copy(this.lookAt)).sub(this.head.position);
    const lyaw = Math.atan2(local.x, local.z);
    const lpitch = Math.atan2(local.y - 0.1, Math.hypot(local.x, local.z));
    const yaw = clamp(lyaw, -0.75, 0.75), pitch = clamp(lpitch, -0.55, 0.45);
    this.head.rotation.y = damp(this.head.rotation.y, yaw, 8, dt);
    this.head.rotation.x = damp(this.head.rotation.x, -pitch, 8, dt);
    this.head.rotation.z = Math.sin(this.t * 0.9) * 0.03 + (this.mood === 'happy' && this.talk > 0 ? Math.sin(this.t * 3) * 0.04 : 0);
    // what is left over after the head turn moves the pupils
    this.gaze = { x: clamp((lyaw - yaw) * 2 + Math.sin(this.t * 0.5) * 0.08, -1, 1), y: clamp((lpitch - pitch) * 2, -1, 1) };
    void hp;
    // the Tripo body (if loaded) takes the lean and the head turn before the arms are solved
    this.skin?.pose(this.waist.rotation.x, this.waist.rotation.z, this.head.rotation.y, this.head.rotation.x, this.head.rotation.z);

    // arms
    let speed = 0;
    for (const key of ['L', 'R']) {
      const h = this.hands[key];
      const tgt = h.target ? _c.copy(h.target) : this.clearOf(this.restPos(h.s, _c), h.S);
      const before = _d.copy(h.pos);
      h.pos.x = damp(h.pos.x, tgt.x, h.rate, dt); h.pos.y = damp(h.pos.y, tgt.y, h.rate, dt); h.pos.z = damp(h.pos.z, tgt.z, h.rate, dt);
      speed = Math.max(speed, before.distanceTo(h.pos) / Math.max(dt, 1e-4));
      h.curl = damp(h.curl, h.tcurl, 10, dt);
      this.solveArm(h);
      if (h.held) {
        // a held prop goes where the palm really is (not where it was asked to be), turning with the
        // prop's own yaw so a swung portafilter stays in the hand
        if (h.offset0) h.offset.copy(h.offset0).applyAxisAngle(Y, h.held.group.rotation.y - h.yaw0);
        h.held.group.position.copy(h.palmAt).add(h.offset);
      }
    }
    this.speed = speed;

    // face
    this.talk = Math.max(0, this.talk - dt);
    this.blinkT -= dt;
    if (this.blinkT < 0) { this.blink = 0.16; this.blinkT = 2.2 + Math.random() * 3; }
    this.blink = Math.max(0, this.blink - dt);
    this.faceAcc = (this.faceAcc || 0) + dt;
    if (this.faceAcc > 1 / 20) {
      this.faceAcc = 0;
      // redraw only when the picture changes
      const key = `${this.mood}|${Math.round((this.gaze?.x || 0) * 10)}|${Math.round((this.gaze?.y || 0) * 10)}|${this.blink > 0 ? Math.round(this.blink * 40) : 0}|${this.talk > 0 ? Math.round(this.t * 20) : 0}`;
      if (key !== this.faceKey) { this.faceKey = key; this.drawFace(); }
    }
    const pulse = this.talk > 0 ? 1.2 + Math.abs(Math.sin(this.t * 11)) * 2.4 : 1 + Math.sin(this.t * 2) * 0.3;
    this.chestMat.emissiveIntensity = pulse;
    this.antTip.material.emissiveIntensity = 1.5 + Math.sin(this.t * 3) * 1;
  }

  solveArm(h) {
    const S = this.skin ? this.skin.shoulderWorld(h.s, new THREE.Vector3()) : this.toWorld(SHOULDER(h.s), new THREE.Vector3());
    const L1 = this.L1, L2 = this.L2;
    h.S = (h.S || new THREE.Vector3()).copy(S);
    // each hand stays on its own side: a target past the midline is pulled back to it (in the root frame)
    const goal = _e.copy(h.pos);
    const loc = this.root.worldToLocal(_f.copy(goal));
    if (loc.x * h.s < -0.06) { loc.x = -0.06 * h.s; goal.copy(this.root.localToWorld(loc)); }
    // The palm centre sits PALM past the wrist along the forearm, so the wrist must stop short of the
    // target by PALM along the forearm, whose direction depends on the solution: three fixed-point
    // passes (the first guesses the shoulder → target line) put the palm on the target.
    const fd = _a.subVectors(goal, S).normalize();
    const E = new THREE.Vector3(), W = new THREE.Vector3();
    const pole = new THREE.Vector3(), dir = new THREE.Vector3();
    for (let it = 0; it < 3; it++) {
      const T = _b.copy(goal).addScaledVector(fd, -PALM);
      const toT = _c.subVectors(T, S);
      const d = clamp(toT.length(), 0.08, L1 + L2 - 0.002);
      dir.copy(toT).normalize();
      const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
      const hh = Math.sqrt(Math.max(0, L1 * L1 - a * a));
      // elbow: out, down and back by default; swung around the shoulder→wrist line when that would
      // put the upper arm or forearm through the machine, the grinder or Ella's own torso
      pole.set(h.s * 0.45, -0.85, -0.3).applyQuaternion(this.root.quaternion);
      pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      if (it === 0) h.poleA = this.choosePole(h, S, dir, pole, a, hh, d);
      const side = _d.crossVectors(dir, pole);
      pole.multiplyScalar(Math.cos(h.poleA)).addScaledVector(side, Math.sin(h.poleA));
      E.copy(S).addScaledVector(dir, a).addScaledVector(pole, hh);
      W.copy(S).addScaledVector(dir, d);
      fd.subVectors(W, E).normalize();
    }
    h.palmAt = (h.palmAt || new THREE.Vector3()).copy(W).addScaledVector(fd, PALM);
    h.hinge = (h.hinge || new THREE.Vector3()).crossVectors(pole, dir).normalize(); // elbow hinge axis
    h.err = h.palmAt.distanceTo(h.pos);
    if (this.measure) { // tests: worst depth of the final arm inside any obstacle (boxes not inflated)
      const boxes = this.obstacleBoxes();
      let worst = 0;
      for (let i = 1; i <= 8; i++) {
        for (const p of [_k.copy(S).lerp(E, 0.3 + 0.7 * i / 8), _k2.copy(E).lerp(W, i / 8)]) {
          for (let j = 0; j < boxes.length; j++) {
            const b = boxes[j], q = _l2.copy(p).applyMatrix4(b.inv), inf = j === boxes.torso ? 0.015 : 0.02;
            const dd = Math.min(b.half.x - inf - Math.abs(q.x), b.half.y - inf - Math.abs(q.y), b.half.z - inf - Math.abs(q.z));
            if (dd > worst && !(j === boxes.torso && p === _k && i < 3)) { worst = dd; h.penWhat = j === boxes.torso ? 'torso' : 'obstacle' + j; }
          }
        }
      }
      h.pen = worst;
    }
    if (this.skin) { this.skin.arm(h.s, E, W, S, h.hinge); return; }
    h.upper.position.copy(S);
    h.upper.quaternion.setFromUnitVectors(Y, _a.subVectors(E, S).normalize());
    h.elbow.position.copy(E);
    const fdir = new THREE.Vector3().subVectors(W, E).normalize();
    h.fore.position.copy(E);
    h.fore.quaternion.setFromUnitVectors(Y, fdir);
    // hand basis: fingers along the forearm, palm toward the body's midline (or as asked)
    const ref = h.palm ? _b.copy(h.palm) : _b.set(-h.s, -0.25, 0.35).applyQuaternion(this.root.quaternion);
    const x = _c.crossVectors(fdir, ref).normalize();
    const z = _d.crossVectors(x, fdir).normalize();
    _m.makeBasis(x, fdir, z);
    h.hand.quaternion.setFromRotationMatrix(_m);
    h.hand.position.copy(W);
    // how far the palm is from where the director asked (non-zero only when a target is out of reach)
    for (const f of h.fingers) {
      const c = f.thumb ? h.curl * 0.8 : h.curl;
      f.base.rotation.x = c * 1.1;
      f.mid.rotation.x = c * 1.2;
    }
  }

  /**
   * Pick the elbow's swing angle about the shoulder→wrist line: the default (0) unless that puts the
   * arm through an obstacle box (bar.obstacles, plus the torso), then the nearest clear angle.
   * Smoothed per hand so the elbow glides instead of popping.
   */
  choosePole(h, S, dir, pole, a, hh, d) {
    const boxes = this.obstacleBoxes();
    const side = _g.crossVectors(dir, pole);
    const cost = (ang) => {
      const pl = _h.copy(pole).multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang));
      const E = _i.copy(S).addScaledVector(dir, a).addScaledVector(pl, hh);
      const W = _j.copy(S).addScaledVector(dir, d);
      let pen = 0;
      for (let i = 1; i <= 6; i++) {
        const t = i / 6;
        pen += this.penetration(_k.copy(S).lerp(E, 0.3 + 0.7 * t), boxes, i < 3);
        pen += this.penetration(_k.copy(E).lerp(W, t * 0.85), boxes, false);
      }
      return pen * 60 + Math.abs(ang) * 0.25 + Math.abs(ang - (h.poleA || 0)) * 0.25;
    };
    let best = 0, bc = cost(0);
    for (let i = 1; i <= 7; i++) for (const sg of [-1, 1]) {
      const ang = sg * i * 0.32, c = cost(ang);
      if (c < bc) { bc = c; best = ang; }
    }
    h.poleCost = bc;
    const prev = h.poleA || 0;
    return prev + clamp(best - prev, -0.12, 0.12); // at most ~7° a frame
  }

  /** World→box matrices and half sizes for the bar's obstacles and Ella's torso, cached per frame. */
  obstacleBoxes() {
    if (this.boxesT === this.t) return this.boxes;
    this.boxesT = this.t;
    const list = (this.boxes ||= []);
    let n = 0;
    const put = (m, half, inflate) => {
      const b = (list[n++] ||= { inv: new THREE.Matrix4(), half: new THREE.Vector3() });
      b.inv.copy(m).invert(); b.half.copy(half).addScalar(inflate);
    };
    for (const [obj, centre, half] of this.obstacles || []) {
      obj.updateWorldMatrix(true, false);
      put(_m2.copy(obj.matrixWorld).multiply(_m3.makeTranslation(centre.x, centre.y, centre.z)), half, 0.035);
    }
    // torso: the waist frame (leans with her), from the hips to just under the shoulders
    this.waist.updateWorldMatrix(true, false);
    const tb = this.skin?.torso;
    if (tb && !tb.isEmpty()) { // measured from the body mesh (root space; the waist frame is at y = WAIST_Y)
      const c = tb.getCenter(_l), hs = tb.getSize(_l2).multiplyScalar(0.5);
      put(_m2.copy(this.waist.matrixWorld).multiply(_m3.makeTranslation(c.x, c.y - WAIST_Y, c.z)), hs, 0.02);
    } else put(_m2.copy(this.waist.matrixWorld).multiply(_m3.makeTranslation(0, 0.15, -0.01)), _l.set(0.13, 0.22, 0.11), 0.02);
    list.torso = n - 1;
    list.length = n;
    return list;
  }

  /** How deep a point sits inside the boxes (0 outside). `skipTorso` for points near the shoulder. */
  penetration(p, boxes, skipTorso) {
    let pen = 0;
    for (let i = 0; i < boxes.length; i++) {
      if (skipTorso && i === boxes.torso) continue;
      const b = boxes[i];
      const q = _l2.copy(p).applyMatrix4(b.inv);
      const dx = b.half.x - Math.abs(q.x), dy = b.half.y - Math.abs(q.y), dz = b.half.z - Math.abs(q.z);
      if (dx > 0 && dy > 0 && dz > 0) pen += Math.min(dx, dy, dz) * (i === boxes.torso ? 0.3 : 1);
    }
    return pen;
  }

  drawFace() {
    const g = this.faceCtx;
    const W = 512, H = 320;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const gx = (this.gaze?.x || 0) * 28, gy = -(this.gaze?.y || 0) * 18;
    const amber = '#ffb04a', pink = '#ff6fae';
    const mood = this.mood;
    const blink = this.blink > 0 ? Math.abs(Math.sin((this.blink / 0.16) * Math.PI)) : 0;
    g.fillStyle = amber; g.strokeStyle = amber; g.lineCap = 'round';
    const eye = (cx, cy, kind) => {
      cx += gx; cy += gy;
      if (kind === 'happy') {
        g.lineWidth = 16; g.beginPath(); g.arc(cx, cy + 14, 30, Math.PI * 1.12, Math.PI * 1.88); g.stroke();
      } else if (kind === 'focus') {
        const h = 22 * (1 - blink) + 3; g.beginPath(); g.roundRect(cx - 34, cy - h / 2, 68, h, 10); g.fill();
      } else if (kind === 'wow') {
        g.lineWidth = 10; g.beginPath(); g.arc(cx, cy, 34, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.arc(cx, cy, 14, 0, Math.PI * 2); g.fill();
      } else if (kind === 'love') {
        g.save(); g.fillStyle = pink; g.translate(cx, cy);
        g.beginPath(); g.moveTo(0, 26); g.bezierCurveTo(-46, -4, -26, -40, 0, -16); g.bezierCurveTo(26, -40, 46, -4, 0, 26); g.fill(); g.restore();
      } else {
        const h = 66 * (1 - blink) + 4;
        g.beginPath(); g.roundRect(cx - 24, cy - h / 2, 48, h, 22); g.fill();
        if (h > 30) { g.save(); g.fillStyle = 'rgba(255,255,255,0.75)'; g.beginPath(); g.arc(cx + 8, cy - h * 0.22, 7, 0, Math.PI * 2); g.fill(); g.restore(); }
      }
    };
    const k = mood === 'wink';
    eye(176, 140, mood === 'wink' ? 'neutral' : mood);
    eye(336, 140, k ? 'happy' : mood);
    // cheeks
    if (mood === 'happy' || mood === 'love' || mood === 'wink') {
      g.save(); g.fillStyle = 'rgba(255,110,170,0.45)';
      g.beginPath(); g.ellipse(120 + gx * 0.5, 200 + gy * 0.5, 30, 12, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(392 + gx * 0.5, 200 + gy * 0.5, 30, 12, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    }
    // mouth
    const mx = 256 + gx * 0.6, my = 236 + gy * 0.6;
    if (this.talk > 0) {
      const open = 0.25 + Math.abs(Math.sin(this.t * 13.1) * 0.6 + Math.sin(this.t * 7.3) * 0.4) * 0.75;
      g.beginPath(); g.ellipse(mx, my, 30 - open * 6, 5 + open * 20, 0, 0, Math.PI * 2); g.fill();
    } else if (mood === 'wow') {
      g.lineWidth = 8; g.beginPath(); g.arc(mx, my, 13, 0, Math.PI * 2); g.stroke();
    } else if (mood === 'focus') {
      g.lineWidth = 9; g.beginPath(); g.moveTo(mx - 22, my); g.lineTo(mx + 22, my); g.stroke();
    } else {
      g.lineWidth = 10; g.beginPath(); g.arc(mx, my - 22, 30, Math.PI * 0.2, Math.PI * 0.8); g.stroke();
    }
    this.faceTex.needsUpdate = true;
  }
}
