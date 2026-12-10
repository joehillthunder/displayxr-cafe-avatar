// Input: Ultraleap hands, an Xbox (standard-mapping) controller, and the mouse, folded into two
// VIRTUAL HANDS that live in a plane just in front of the glass (z ≈ +5 cm).
//
// Hands. The DisplayXR Browser exposes an Ultraleap tracker as standard WebXR Hand Input on the
// inline-3D session (`@displayxr/inline3d/hands` → watchHands). Joints arrive in the rig frame, in
// real metres. The real hands are 15–35 cm in front of the panel (too far out to draw where they
// are: that is past the comfort zone), so each hand is shown and used at a virtual spot: life-size
// sideways and up/down (move 10 cm, the virtual hand moves 10 cm), pulled back in depth to the
// juggling plane, and re-centred vertically when a game starts. Pinch (thumb-tip to index-tip,
// scaled by palm length) taps a floating bean.
//
// Controller (Gamepad API, standard mapping): left stick = left hand, right stick = right hand,
// A play the highlighted lesson · B stop · X bean shower · Y juggle · LB/RB previous/next lesson ·
// D-pad up/down highlight · D-pad left/right + A the lesson's own buttons (padguide.js) · Menu say hi ·
// View voice · RT roast the bean (Roast lesson) / breathe in (Aroma). Bean bounces rumble the controller.
// An on-screen guide (padguide.js) shows the buttons for whatever is on screen.
//
// Mouse: the pointer is the right hand (2D testing, or a touch screen).

import * as THREE from 'three';
import { watchHands, PinchDetector } from '@displayxr/inline3d/hands';
import { RIG } from './stage.js';
import { clamp } from './util.js';

export const PLANE_Z = 0.05; // the virtual hands' depth: just in front of the glass
export const BOX = { x0: -0.26, x1: 0.24, y0: 1.33, y1: 1.65 }; // where virtual hands may go (life-size window)
const TIPS = ['thumb-tip', 'index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip'];
// standard-mapping button indices
const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

function makeHand(side) {
  return {
    side, active: false, src: null, // 'hand' | 'pad' | 'mouse'
    p: new THREE.Vector3(side === 'L' ? -0.14 : 0.1, 1.42, PLANE_Z), v: new THREE.Vector3(), prev: new THREE.Vector3(),
    tips: TIPS.map(() => new THREE.Vector3()), tipsReal: false,
    pinch: false, pinchEdge: false, det: new PinchDetector(), lostT: 9,
  };
}

export class Input {
  constructor({ stage, onAction, hud }) {
    this.stage = stage; this.onAction = onAction || (() => {}); this.hud = hud;
    this.hands = { L: makeHand('L'), R: makeHand('R') };
    this.raw = { L: null, R: null }; // last tracked-hand samples (copied: palm, tips, pinch distance)
    this.offset = new THREE.Vector3(0, 0, 0); // real → virtual (y, z; x stays life-size)
    this.calibrated = false;
    this.gate = 'unknown'; this.trackedN = 0;
    this.pad = null; this.padPrev = []; this.padSeen = false;
    this.mouse = { on: false, down: false, p: new THREE.Vector3(0.1, 1.42, PLANE_Z), t: 0 };
    this.source = null;
    this.lastInputT = 0; this.t = 0;
    this._ray = new THREE.Raycaster(); this._plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -PLANE_Z); this._v = new THREE.Vector3();
    addEventListener('gamepadconnected', (e) => { this.hud?.toast(`🎮 ${e.gamepad.id.split('(')[0].trim() || 'Controller'} connected`); this.status(); });
    addEventListener('gamepaddisconnected', () => { this.hud?.toast('🎮 Controller disconnected'); this.status(); });
    stage.canvas.addEventListener('pointerdown', () => { this.mouse.down = true; this.mouse.t = this.t; this.mouse.on = true; });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) stage.canvas.addEventListener(ev, () => { this.mouse.down = false; });
    stage.canvas.addEventListener('pointermove', (e) => {
      const b = stage.canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -(((e.clientY - b.top) / b.height) * 2 - 1));
      this._ray.setFromCamera(ndc, stage.pickCamera);
      if (this._ray.ray.intersectPlane(this._plane, this._v)) { this.mouse.p.copy(this._v); this.mouse.t = this.t; this.mouse.on = true; }
    });
  }

  /** After the stage has a session: start watching hands (inert without a tracker). */
  start() {
    if (!this.stage.wall?.supported) { this.status(); return; }
    try {
      this.watch = watchHands(this.stage.wall, (f) => this.onHands(f), {
        onChange: ({ added, removed }) => { if (added.length) this.hud?.toast(`✋ ${added.length} hand${added.length > 1 ? 's' : ''} found`); void removed; },
      });
    } catch (e) { console.warn('[cafe] hands unavailable', e); }
    this.status();
    setInterval(() => console.info(`[cafe] input source=${this.source} hands gate=${this.gate} tracked=${this.trackedN} pad=${!!this.pad}`), 5000);
  }

  onHands(f) {
    this.gate = f.gate; this.trackedN = f.hands;
    for (const [k, s] of [['L', f.left], ['R', f.right]]) {
      if (!s || !s.tracked) { this.raw[k] = null; continue; }
      const r = this.raw[k] || (this.raw[k] = { palm: new THREE.Vector3(), tips: TIPS.map(() => new THREE.Vector3()), dist: 1, palmLen: 0.09 });
      const w = s.wrist, m = s.joint('middle-finger-phalanx-proximal') || w;
      r.palm.set((w[0] + m[0]) / 2, (w[1] + m[1]) / 2, (w[2] + m[2]) / 2);
      TIPS.forEach((n, i) => { const j = s.joint(n); if (j) r.tips[i].set(j[0], j[1], j[2]); });
      r.dist = r.tips[0].distanceTo(r.tips[1]);
      r.palmLen = s.palmLength || 0.09;
      // hand roll: the knuckle line's slope across the screen (left side down = positive), for pouring
      const ki = s.joint('index-finger-phalanx-proximal'), kp = s.joint('pinky-finger-phalanx-proximal');
      if (ki && kp) { const [A, B] = ki[0] < kp[0] ? [ki, kp] : [kp, ki]; r.roll = Math.atan2(B[1] - A[1], Math.max(0.01, B[0] - A[0])); }
    }
    // Joints come in the rig frame. If this runtime reports them relative to the glass rather than
    // in the posed world (a wrist far below the rig's eye height), shift them onto the rig.
    for (const k of ['L', 'R']) { const r = this.raw[k]; if (r && r.palm.y < RIG.y - 0.7) { r.palm.add(RIG); r.tips.forEach((t) => t.add(RIG)); } }
  }

  /** Map real hands so the current palms sit at a comfortable height in the juggling plane. */
  recenter() {
    const rs = ['L', 'R'].map((k) => this.raw[k]).filter(Boolean);
    if (!rs.length) { this.calibrated = false; return; }
    const y = rs.reduce((a, r) => a + r.palm.y, 0) / rs.length, z = rs.reduce((a, r) => a + r.palm.z, 0) / rs.length;
    this.offset.set(0, 1.43 - y, PLANE_Z - z);
    for (const k of ['L', 'R']) this.hands[k].roll0 = this.raw[k]?.roll || 0;
    this.calibrated = true;
  }

  status() {
    const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean);
    const bits = [];
    if (this.trackedN) bits.push(`✋ ${this.trackedN}`);
    else if (this.watch) bits.push(this.gate === 'available' || this.gate === 'unknown' ? '✋ –' : `✋ off (${this.gate})`);
    if (pads.length) bits.push('🎮');
    this.hud?.inputChip?.(bits.join(' '), this.source);
  }

  /** Per frame: poll the controller, resolve each virtual hand's position and source. */
  update(dt) {
    this.t += dt;
    const pads = [...(navigator.getGamepads?.() || [])].filter((g) => g && g.connected);
    const pad = (this.pad = pads[0] || null);
    let padMoved = false;
    if (pad) {
      const b = pad.buttons.map((x) => x.pressed), pr = this.padPrev;
      const edge = (i) => b[i] && !pr[i];
      for (const [name, i] of Object.entries(BTN)) if (edge(i)) { this.onAction('pad:' + name); this.lastInputT = this.t; }
      this.padPrev = b;
      const ax = pad.axes, dz = (v) => (Math.abs(v) < 0.15 ? 0 : v);
      this.ls = [dz(ax[0] || 0), dz(ax[1] || 0)]; this.rs = [dz(ax[2] || 0), dz(ax[3] || 0)];
      this.rt = pad.buttons[BTN.RT]?.value || 0;
      padMoved = this.ls.some(Boolean) || this.rs.some(Boolean) || b.some(Boolean);
      if (padMoved) this.padActiveT = this.t;
      if (!this.padSeen) { this.padSeen = true; this.status(); }
    }
    const handsOn = !!(this.raw.L || this.raw.R);
    if (handsOn && !this.calibrated) this.recenter();
    // which source drives the virtual hands: real hands > a controller used in the last 8 s > mouse
    const padRecent = pad && this.padActiveT != null && this.t - this.padActiveT < 8;
    const mouseRecent = this.mouse.on && this.t - this.mouse.t < 6;
    const src = handsOn ? 'hand' : padRecent ? 'pad' : mouseRecent ? 'mouse' : null;
    if (src !== this.source) { this.source = src; this.status(); }
    if (src) this.lastInputT = Math.max(this.lastInputT, src === 'mouse' ? this.mouse.t : this.t);

    const k = 1 - Math.exp(-14 * dt);
    for (const side of ['L', 'R']) {
      const h = this.hands[side];
      h.prev.copy(h.p);
      h.pinchEdge = false;
      let target = null;
      if (src === 'hand') {
        const r = this.raw[side];
        if (r) {
          target = this._v.copy(r.palm).add(this.offset);
          // the real fingers, carried over to the virtual palm (life-size hand shape)
          r.tips.forEach((t, i) => h.tips[i].copy(t).sub(r.palm));
          h.tipsReal = true;
          h.roll = r.roll || 0;
          const sc = r.palmLen > 0.03 ? r.palmLen / 0.095 : 1;
          const was = h.pinch;
          h.pinch = h.det.update(true, r.dist, 0.025 * sc, 0.04 * sc);
          h.pinchEdge = h.pinch && !was;
        } else { h.det.update(false, 1, 0.025, 0.04); h.pinch = false; }
      } else if (src === 'pad') {
        const [sx, sy] = side === 'L' ? this.ls : this.rs;
        const cx = side === 'L' ? -0.14 : 0.1;
        target = this._v.set(cx + sx * 0.13, 1.43 - sy * 0.12, PLANE_Z);
        h.tipsReal = false;
      } else if (src === 'mouse' && side === 'R') {
        target = this._v.copy(this.mouse.p);
        h.tipsReal = false;
      }
      h.active = !!target; h.src = target ? src : null;
      if (target) {
        target.x = clamp(target.x, BOX.x0, BOX.x1); target.y = clamp(target.y, BOX.y0, BOX.y1); target.z = PLANE_Z;
        h.p.lerp(target, src === 'mouse' ? 1 : k);
        h.lostT = 0;
      } else h.lostT += dt;
      h.v.subVectors(h.p, h.prev).divideScalar(Math.max(dt, 1e-3));
    }
  }

  rumble(strength = 0.4, ms = 60) {
    const a = this.pad?.vibrationActuator;
    try { a?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength * 0.6, weakMagnitude: strength }); } catch { /* not supported */ }
  }
}

// ── the virtual hands, drawn ─────────────────────────────────────────────────────────────────
/**
 * Each hand: a glowing ring palm with fingertip dots (your real finger layout when tracked, a
 * relaxed cupped hand otherwise). In the juggling game the palm becomes a shallow amber bowl.
 */
export class HandViz {
  constructor(scene) {
    this.g = {};
    const rimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.3, 0.55), toneMapped: false, transparent: true, opacity: 0.9, depthWrite: false });
    const bowlMat = new THREE.MeshPhysicalMaterial({ color: 0xffb35a, roughness: 0.25, transparent: true, opacity: 0.2, emissive: 0x6a3006, emissiveIntensity: 0.35, depthWrite: false, side: THREE.DoubleSide });
    const tipMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.5, 1.2), toneMapped: false, transparent: true, opacity: 0.85, depthWrite: false });
    const prof = [];
    for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI * 0.42; prof.push(new THREE.Vector2(Math.sin(a) * 0.042, (1 - Math.cos(a)) * 0.042 - 0.006)); }
    for (const side of ['L', 'R']) {
      const grp = new THREE.Group();
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0022, 8, 40).rotateX(Math.PI / 2), rimMat);
      const bowl = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), bowlMat);
      const tips = TIPS.map(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 12, 8), tipMat); grp.add(m); return m; });
      grp.add(rim, bowl);
      grp.renderOrder = 8; rim.renderOrder = bowl.renderOrder = 8;
      grp.visible = false;
      scene.add(grp);
      this.g[side] = { grp, rim, bowl, tips, vis: 0 };
    }
    // a relaxed, cupped hand for controller / mouse (offsets from the palm, metres)
    this.defaultTips = (s) => [[-0.045 * s, 0.01, 0.01], [-0.022 * s, 0.05, 0.0], [0.0, 0.056, 0.0], [0.02 * s, 0.05, 0.0], [0.038 * s, 0.04, 0.0]].map((a) => new THREE.Vector3(...a));
  }
  update(dt, input, { bowl = false, hidden = false } = {}) {
    for (const side of ['L', 'R']) {
      const h = input.hands[side], v = this.g[side];
      v.vis += ((h.active && !hidden ? 1 : 0) - v.vis) * (1 - Math.exp(-8 * dt));
      v.grp.visible = v.vis > 0.02;
      if (!v.grp.visible) continue;
      v.grp.position.copy(h.p);
      v.bowl.visible = bowl; v.bowl.scale.setScalar(Math.max(0.01, v.vis));
      v.rim.scale.setScalar((h.pinch ? 0.7 : 1) * Math.max(0.01, v.vis));
      v.rim.position.y = bowl ? 0.012 : 0;
      const def = h.tipsReal ? null : this.defaultTips(side === 'L' ? 1 : -1);
      v.tips.forEach((m, i) => {
        const o = def ? def[i] : h.tips[i];
        m.position.set(o.x, o.y, clamp(o.z, -0.03, 0.03)); // keep fingers in a thin slab (comfort)
        m.visible = !bowl || !!h.tipsReal;
      });
    }
  }
}
