// Bean juggling: keep the coffee beans in the air by bouncing them off your palms.
//
// The beans fly in a plane just in front of the glass (PLANE_Z), under a gentle, café-slow gravity
// (0.9 m/s²: at true life size a 34 cm window would be fallen through in a quarter of a second
// with real gravity). A bean that drops onto a virtual hand while falling pops back up into an arc
// aimed at the other hand, so a two-handed cascade comes naturally; moving the hand up into the bean
// throws it higher. One bean to start, more as the run grows (up to five). A bean that falls past the
// bottom of the window is a drop: the run resets and the bean comes back in from the top.
//
// Works with Ultraleap hands (two palms), a controller (two sticks) or the mouse (one hand: beans
// then bounce back toward the middle).

import * as THREE from 'three';
import { beanGeometry, beanMaterial } from './beans.js';
import { PLANE_Z, BOX } from './input.js';
import { clamp } from './util.js';

const G = 0.8; // m/s²
const CATCH_R = 0.06; // palm radius for a bounce, metres (forgiving: real tracking jitters)
const ASSIST_R = 0.12; // a falling bean drifts toward a palm this close (sideways)
const FLOOR = 1.29; // below the window: a drop
const STEPS = [0, 6, 15, 30, 50]; // juggles at which bean n+1 joins
const MAX = 5;

export class Juggle {
  constructor(scene, { audio, input, onEvent }) {
    this.scene = scene; this.audio = audio; this.input = input; this.onEvent = onEvent || (() => {});
    this.geo = beanGeometry('arabica', 2);
    this.mat = beanMaterial(0.78);
    this.beans = [];
    this.active = false;
    this.best = +(localStorage.getItem('cafe.juggleBest') || 0);
    this.run = 0; this.total = 0; this.drops = 0;
    this.t = 0;
    this._v = new THREE.Vector3();
  }

  start() {
    this.stop();
    this.active = true;
    this.run = 0; this.total = 0; this.drops = 0; this.t = 0;
    this.spawn(0);
    this.onEvent('start');
  }

  stop() {
    for (const b of this.beans) this.scene.remove(b.mesh);
    this.beans = [];
    if (this.active) this.onEvent('stop');
    this.active = false;
  }

  spawn(delay = 0.6) {
    if (this.beans.length >= MAX) return;
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.scale.setScalar(0.04);
    mesh.castShadow = true;
    mesh.visible = false;
    this.scene.add(mesh);
    const b = { mesh, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion().random(), spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), w: 3, wait: delay, glow: 0 };
    this.drop(b, delay);
    this.beans.push(b);
  }

  /** (Re)enter a bean from above the window, over a hand if there is one. */
  drop(b, wait = 0.8) {
    const hs = this.hands();
    const h = hs.length ? hs[(this.beans.indexOf(b) + this.total) % hs.length] : null;
    b.p.set(h ? h.p.x : -0.05 + (Math.random() - 0.5) * 0.1, BOX.y1 + 0.04, PLANE_Z);
    b.v.set(0, -0.05, 0);
    b.wait = wait;
    b.mesh.visible = false;
  }

  hands() { return ['L', 'R'].map((k) => this.input.hands[k]).filter((h) => h.active); }

  /** The highest bean in the air (Ella watches it). */
  top() {
    let best = null;
    for (const b of this.beans) if (b.wait <= 0 && (!best || b.p.y > best.p.y)) best = b;
    return best?.p || null;
  }

  update(dt) {
    if (!this.active) return;
    this.t += dt;
    const hs = this.hands();
    for (const b of this.beans) {
      if (b.wait > 0) { b.wait -= dt; b.mesh.visible = b.wait <= 0; continue; }
      b.v.y -= G * dt;
      // a falling bean drifts gently toward the nearest palm below it, so near-misses still land
      if (b.v.y < 0) {
        let nh = null, nd = ASSIST_R;
        for (const h of hs) { const d = Math.abs(b.p.x - h.p.x); if (d < nd && b.p.y > h.p.y - 0.02) { nd = d; nh = h; } }
        if (nh) b.v.x += ((nh.p.x - b.p.x) * 6 - b.v.x) * Math.min(1, dt * 3);
      }
      b.p.addScaledVector(b.v, dt);
      // side walls of the window: a soft bounce back in
      if (b.p.x < BOX.x0) { b.p.x = BOX.x0; b.v.x = Math.abs(b.v.x) * 0.6; }
      if (b.p.x > BOX.x1) { b.p.x = BOX.x1; b.v.x = -Math.abs(b.v.x) * 0.6; }
      // palms: a falling bean that lands on a hand bounces up toward the other hand
      if (b.v.y < 0) {
        for (const h of hs) {
          // a generous 9 cm band around the palm: a hand moving up fast can't skip over the bean
          const dx = b.p.x - h.p.x, dy = b.p.y - (h.p.y + 0.012);
          if (Math.abs(dx) < CATCH_R && dy < 0.03 && dy > -0.06) { this.bounce(b, h, hs); break; }
        }
      }
      if (b.p.y < FLOOR) this.miss(b);
      b.glow = Math.max(0, b.glow - dt * 2);
      b.q.premultiply(new THREE.Quaternion().setFromAxisAngle(b.spin, dt * b.w));
      b.mesh.position.copy(b.p);
      b.mesh.quaternion.copy(b.q);
      b.mesh.scale.setScalar(0.04 * (1 + b.glow * 0.25));
    }
    // more beans as the run grows
    const want = Math.min(MAX, 1 + STEPS.filter((s) => s > 0 && this.run >= s).length);
    if (this.beans.length < want) { this.spawn(0.3); this.onEvent('more', this.beans.length); }
  }

  bounce(b, h, hs) {
    // apex 16–24 cm over the palm, higher if the hand was moving up into the bean
    const vy = clamp(0.56 + Math.max(0, h.v.y) * 0.45, 0.5, 0.82);
    const T = (2 * vy) / G;
    const other = hs.find((o) => o !== h);
    const cx = (BOX.x0 + BOX.x1) / 2;
    // two hands: toward the other one; one hand: back over the same hand, drifting a little toward the middle
    const tx = other ? other.p.x : h.p.x + (cx - h.p.x) * 0.15 + (Math.random() - 0.5) * 0.03;
    b.v.set(clamp((tx - b.p.x) / T + h.v.x * 0.15, -0.3, 0.3), vy, 0);
    b.p.y = h.p.y + 0.02;
    b.w = 4 + Math.random() * 5;
    b.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    b.glow = 1;
    this.run++; this.total++;
    if (this.run > this.best) { this.best = this.run; localStorage.setItem('cafe.juggleBest', this.best); }
    this.audio.tone(520 + Math.min(this.run, 30) * 22, 0.09, { type: 'triangle', gain: 0.09 });
    this.input.rumble(0.35, 50);
    this.onEvent('bounce', this.run, b.p);
  }

  miss(b) {
    this.drops++;
    const lost = this.run;
    this.run = 0;
    this.audio.thunk?.() ?? this.audio.tone(200, 0.15, { type: 'triangle', gain: 0.12, slide: -100 });
    this.input.rumble(0.8, 140);
    // back to one bean after a drop, so a new run starts easy
    while (this.beans.length > 1) { const x = this.beans.pop(); this.scene.remove(x.mesh); }
    this.drop(this.beans[0] || b, 1.0);
    this.onEvent('drop', lost);
  }

  readout() {
    return [
      { k: 'Juggles', v: this.run, u: '' },
      { k: 'Best', v: this.best, u: '' },
      { k: 'Beans', v: this.beans.length, u: '' },
    ];
  }
}
