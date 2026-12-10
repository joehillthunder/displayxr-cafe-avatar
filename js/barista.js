// "Be the barista": you steer Ella's hand to make the drink.
//
// An order comes in (latte, cappuccino, flat white or macchiato) and glowing lines on the glass cup
// show how far each layer should come up. First Ella holds a small glass jug with exactly one shot
// of espresso: move it over the cup and tip it to pour it all in. Then she picks up the jug of
// steamed milk, and how HIGH you pour decides what you get, as it does for a real barista:
//   - pour from high up: the milk dives under the crema (it lightens the coffee, adds MILK);
//   - pour low and close: the microfoam stays on top (adds FOAM), and in the middle of a cup with
//     crema it draws a heart; wiggle the jug side to side while you pour low and it becomes a rosetta.
// A caption beside the cup says which one you are pouring right now. Pour off the cup, or over the
// top, and it spills. Serve, and Ella scores the drink (three stars max), says what to change, and
// tips the cup toward you to show it off.
//
// The jug is IN her hand: you move her hand (it is an arm, so it eases and stays in reach), and the
// jug is placed from where her palm really is each frame, after her arm has moved, turned with her
// palm facing the handle. Tipping is limited to a natural ~57°. Liquid leaves the spout with a small
// sideways speed and falls under real gravity (9.8 m/s²), so the stream arcs; a gentle assist pulls
// the stream toward the middle of the cup when it is close.
//
// Controls (see input.js for the devices):
//   Ultraleap: your hand (right if you show both) moves her hand, life-size; tip your hand to the
//              left, as if pouring, to tip the jug (a pinch also pours, tipping further over time).
//   Controller: left stick moves the jug (up/down = height), RT tips it, A next / serve / next order.
//   Mouse:     move to place the jug, hold the button to tip it further, release to stop.
//
// Units: a cup holds 1.0. Call update() before Ella's update and post() after it.

import * as THREE from 'three';
import { Pitcher } from './props.js';
import { Stream, ArcStream } from './fx.js';
import { SPOT } from './set.js';
import { BOX } from './input.js';
import { clamp, lerp } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const GAME_CUP = V(-0.185, SPOT.y - 0.04, -0.11); // a little behind the glass, to Ella's side, inside her reach
const ELLA_X = 0.17; // she stands beside the cup and pours with her near (screen-left) hand, so her arm never crosses her face
const MAX_TIP = 1.0; // radians: a natural pour, never a jug turned on its side
const pct = (f) => Math.round(clamp(f, 0, 9) * 100);

export const ORDERS = {
  latte: { name: 'Latte', e: 0.25, m: 0.55, f: 0.12, art: true, sub: 'espresso · lots of milk · thin foam + art', say: 'A latte: a little espresso, lots of silky milk, and a thin layer of foam on top. A heart would be lovely!' },
  cappuccino: { name: 'Cappuccino', e: 0.28, m: 0.3, f: 0.34, art: false, sub: 'espresso · milk · a thick cap of foam', say: 'A cappuccino: espresso, some milk, and a thick, airy cap of foam.' },
  flatwhite: { name: 'Flat white', e: 0.32, m: 0.5, f: 0.08, art: true, sub: 'strong espresso · milk · very thin foam', say: 'A flat white: a strong shot, velvety milk, and only a whisper of foam.' },
  macchiato: { name: 'Macchiato', e: 0.3, m: 0, f: 0.14, art: false, sub: 'espresso · a spoon of foam, no milk', say: 'A macchiato: just espresso, marked with a spoonful of foam. No milk underneath!' },
};
const ORDER_CYCLE = ['latte', 'cappuccino', 'flatwhite', 'macchiato'];

const damp = (c, t, r, dt) => c + (t - c) * (1 - Math.exp(-r * dt));

export class Barista {
  constructor(director) {
    this.d = director;
    const scene = director.scene;
    this.cup = director.cup;
    this.milkJug = director.pitcher;
    // the espresso jug: a small glass jug (the pitcher model, smaller, full of espresso)
    const sj = (this.shotJug = new Pitcher(scene));
    sj.size = 0.62;
    sj.milkMat.color.set(0x2a1207); sj.milkMat.sheen = 0; sj.milkMat.roughness = 0.15; sj.milkMat.clearcoat = 1;
    sj.swirl.material = new THREE.MeshPhysicalMaterial({ color: 0xb8702f, roughness: 0.4 });
    sj.bub.visible = false;
    this.streams = { shot: new ArcStream(scene, 0x4a2008, 0.0024, { emissive: 0x2a1004 }), milk: new ArcStream(scene, 0xf6efe4, 0.0034) };
    this.over = new Stream(scene, 0xc89a6a, 0.0018);
    this.active = false;
    this.orderIx = -1;
    const lab = (t, s, o) => director.label(t, s, o);
    this.labels = Object.fromEntries(Object.entries(ORDERS).map(([k, o]) => [k, lab(o.name, o.sub, { h: 0.013, accent: '#ffb04a' })]));
    this.stars = [1, 2, 3].map((n) => lab('★'.repeat(n) + '☆'.repeat(3 - n), ['Keep practising', 'Nice drink!', 'Perfect!'][n - 1], { h: 0.018, accent: '#ffd36b' }));
    this.now = { milk: lab('Pouring milk', 'from high up: it sinks under the crema', { h: 0.011, accent: '#e8c79a' }), foam: lab('Pouring foam', 'low and close: it floats on top', { h: 0.011, accent: '#ffffff' }) };
    this.cursor = { u: 0.75, v: 0.6 }; // controller: the jug moves by rate, not by stick position
    this.ramp = 0;
    this.best = +(localStorage.getItem('cafe.baristaBest') || 0);
    this._v = V(0, 0, 0); this._w = V(0, 0, 0); this._g = V(0, 0, 0); this._p = V(0, 0, 0);
  }

  get order() { return ORDERS[this.orderKey]; }

  start(key) { this.active = true; this.newOrder(key); }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.shotJug.show(null, false); this.milkJug.show(null, false);
    this.cup.targets(null); this.cup.group.rotation.x = 0;
    Object.values(this.streams).forEach((s) => s.set(null, 0, 0, 0, false)); this.over.set(null, null, false);
    [...Object.values(this.labels), ...this.stars, ...Object.values(this.now)].forEach((l) => l.hide());
    this.d.ella.tx = 0.17;
    if (this.d.set) this.d.set.signOn = true;
    this.d.ella.reach('L', null); this.d.ella.reach('R', null);
  }

  newOrder(key) {
    this.orderIx = key ? ORDER_CYCLE.indexOf(key) : (this.orderIx + 1) % ORDER_CYCLE.length;
    this.orderKey = ORDER_CYCLE[this.orderIx];
    const o = this.order, c = this.cup;
    c.reset(); c.show(GAME_CUP); c.pos.copy(GAME_CUP); c.group.rotation.x = 0; c.targets([o.e, o.e + o.m, o.e + o.m + o.f]);
    this.d.hot = true;
    [...Object.values(this.labels), ...this.stars, ...Object.values(this.now)].forEach((l) => l.hide());
    this.labels[this.orderKey].show(this.cardPos(), V(GAME_CUP.x - 0.02, GAME_CUP.y + 0.08, GAME_CUP.z));
    this.d.ella.tx = ELLA_X;
    if (this.d.set) this.d.set.signOn = false;
    this.spill = 0; this.pouredT = 0; this.quietT = 0; this.doneT = 0; this.heart = 0; this.rosetta = 0; this.overSaid = false;
    this.phase = 'shot';
    // the espresso jug holds exactly the shot, so the espresso layer is easy; the milk jug holds a
    // little more than the order needs
    this.rem = { shot: o.e, milk: o.m + o.f + 0.08 };
    this.cap = { ...this.rem };
    this.setJug('shot');
    this.d.speakShow([{ say: `Your order: ${o.say} First, the espresso: tip the jug over the cup and pour it all in.`, mood: 'happy', look: () => this.cup.surface(V(0, 0, 0)) }]);
    this.hudUpdate(true);
  }

  cardPos() { return V(GAME_CUP.x - 0.01, GAME_CUP.y + 0.24, GAME_CUP.z + 0.1); }

  setJug(which) {
    const J = which === 'shot' ? this.shotJug : this.milkJug, other = which === 'shot' ? this.milkJug : this.shotJug;
    other.show(null, false); other.ttilt = 0;
    if (which === 'milk') { J.reset(); J.foamH = 0.07; J.bubSize = 0.15; J.spinV = 1.5; J.temp = 60; }
    J.tyaw = J.yaw = 0; J.tpitch = J.pitch = 0.08; J.ttilt = J.tilt = 0;
    J.show(null, true);
    this.jug = J; this.which = which;
    this.hand = 'L';
    this.d.ella.reach('R', null);
    this.spT = null;
    this.cursor = { u: 0.78, v: 0.55 };
  }

  /** A / Next / Serve: whatever the next step is. */
  advance() {
    if (!this.active) return;
    if (this.phase === 'shot') this.toMilk();
    else if (this.phase === 'milk') this.serve();
    else this.newOrder();
  }

  toMilk() {
    this.phase = 'milk';
    this.streams.shot.set(null, 0, 0, 0, false);
    this.quietT = 0; this.pouredT = 0;
    this.setJug('milk');
    const o = this.order;
    const tip = o.m < 0.05 ? 'Just a spoon of foam: bring the jug down low and close, and pour only a little.'
      : o.f > 0.25 ? 'Pour from high up for milk, then come down low and close to build a thick cap of foam.'
        : 'Pour from high up so the milk dives under the crema, then come down low and close for the foam. Aim for the middle to draw a heart!';
    this.d.speakShow([{ say: `Now the milk. ${tip}`, mood: 'focus', look: () => this.cup.surface(V(0, 0, 0)) }]);
  }

  serve() {
    this.phase = 'done'; this.doneT = 0;
    Object.values(this.streams).forEach((s) => s.set(null, 0, 0, 0, false));
    Object.values(this.now).forEach((l) => l.hide());
    this.jug.ttilt = 0;
    const o = this.order, c = this.cup;
    const eE = c.fill - o.e, eM = c.milkFill - o.m, eF = c.foamFill - o.f;
    let score = 100 - 130 * (Math.abs(eE) + Math.abs(eM) + Math.abs(eF)) - 120 * this.spill;
    if (o.art) score += c.art > 0.6 ? 8 : -4;
    score = Math.round(clamp(score, 0, 100));
    const stars = score >= 80 ? 3 : score >= 55 ? 2 : 1;
    this.stars[stars - 1].show(V(GAME_CUP.x + 0.01, GAME_CUP.y + 0.17, GAME_CUP.z + 0.1));
    this.labels[this.orderKey].hide();
    c.targets(null);
    if (score > this.best) { this.best = score; localStorage.setItem('cafe.baristaBest', score); }
    const misses = [
      [Math.abs(eE), eE < 0 ? 'a little more espresso' : 'a little less espresso'],
      [Math.abs(eM), eM < 0 ? 'more milk: pour from higher up so it sinks' : 'less milk: come down low sooner'],
      [Math.abs(eF), eF < 0 ? 'more foam: pour lower and closer' : 'less foam: pour from higher up'],
      [this.spill * 1.2, 'keep the stream inside the cup'],
    ].sort((a, b) => b[0] - a[0]);
    const art = c.art > 0.6 ? (c.artKind === 'rosetta' ? ' And a rosetta, wow!' : ' And look at that heart!') : '';
    const line = stars === 3 ? `Perfect ${o.name}! ${score} points.${art}`
      : stars === 2 ? `Nice ${o.name}, ${score} points.${art} Next time, ${misses[0][1]}.`
        : `${score} points. Let's try again: ${misses[0][1]}.`;
    this.d.speakShow([{ say: line, mood: stars === 3 ? 'love' : stars === 2 ? 'happy' : 'wink', look: () => this.cup.surface(V(0, 0, 0)) }]);
    this.d.audio.chime?.();
    this.d.input?.rumble(stars === 3 ? 0.6 : 0.3, 200);
    this.score = score;
    this.last = { order: this.orderKey, e: +c.fill.toFixed(3), m: +c.milkFill.toFixed(3), f: +c.foamFill.toFixed(3), art: +c.art.toFixed(2), spill: +this.spill.toFixed(3), score }; // for tests
    this.hudUpdate(true);
  }

  // ── per frame, part 1 (before Ella moves): where her hand should go ───────────────────────────
  update(dt, speaking) {
    if (!this.active) return;
    const E = this.d.ella, I = this.d.input, J = this.jug, c = this.cup;
    const cupTop = GAME_CUP.y + c.H;
    this.speaking = speaking;
    if (this.phase === 'done') {
      this.doneT += dt;
      // she puts the jug down out of shot, then presents the drink: the cup tips toward you and comes
      // a little closer, so the art shows
      if (this.doneT > 0.8) { J.show(null, false); E.reach(this.hand, null); }
      const k = clamp((this.doneT - 0.6) / 1.2, 0, 1) * (1 - clamp((this.doneT - 9) / 0.8, 0, 1));
      c.group.rotation.x = 0.5 * k * k * (3 - 2 * k);
      c.pos.set(GAME_CUP.x, GAME_CUP.y + 0.03 * k, GAME_CUP.z + 0.07 * k);
      if (this.doneT > 10 && !speaking) this.newOrder();
      if (!speaking) E.lookTarget = this.d.stage.viewer;
      return;
    }

    // 1. what the player asks for: a pour point (spout) and a tip
    let u = this.cursor.u, v = this.cursor.v;
    const src = I?.source;
    const hand = I ? (I.hands.R.active ? I.hands.R : I.hands.L) : null;
    if (src === 'pad') {
      u = this.cursor.u = clamp(u + (I.ls?.[0] || 0) * 0.5 * dt, 0, 1);
      v = this.cursor.v = clamp(v - (I.ls?.[1] || 0) * 0.5 * dt, 0, 1);
    } else if ((src === 'hand' || src === 'mouse') && hand.active) {
      u = this.cursor.u = (hand.p.x - BOX.x0) / (BOX.x1 - BOX.x0);
      v = this.cursor.v = (hand.p.y - BOX.y0) / (BOX.y1 - BOX.y0);
    }
    const held = src === 'mouse' ? I.mouse.down : src === 'hand' ? hand.pinch && !hand.ui : false;
    this.ramp = held ? Math.min(1, this.ramp + dt * 0.8) : Math.max(0, this.ramp - dt * 2.5);
    let tip = this.ramp * MAX_TIP;
    if (I?.pad) tip = Math.max(tip, (I.rt || 0) * MAX_TIP);
    if (src === 'hand') tip = Math.max(tip, clamp(((hand.roll || 0) - (hand.roll0 || 0) - 0.12) / 0.75, 0, 1) * MAX_TIP);

    // across the cup, and from down inside it (just above the coffee) to 8 cm above the rim
    let sx = lerp(GAME_CUP.x - 0.08, GAME_CUP.x + 0.1, clamp(u, 0, 1));
    let sy = cupTop + lerp(-0.05, 0.06, clamp(v, 0, 1));
    // assist: close to the cup, the stream is drawn toward its middle (aiming at where it LANDS)
    const lead = this.lead || 0;
    const off = sx + lead - GAME_CUP.x; // where the stream would land, relative to the cup's middle
    if (Math.abs(off) < 0.06) sx -= off * 0.75 * (1 - Math.abs(off) / 0.06);
    const overCup = Math.abs(sx - GAME_CUP.x) < c.rT;
    if (overCup) sy = Math.max(sy, c.surface(this._w).y + 0.008);
    else if (Math.abs(sx - GAME_CUP.x) < c.rT + 0.012) sy = Math.max(sy, cupTop + 0.004);
    if (!this.spT) this.spT = V(sx, sy, GAME_CUP.z);
    this.spT.set(sx, sy, GAME_CUP.z);
    J.ttilt = tip; J.tilt = damp(J.tilt, tip, 5, dt);

    // 2. the jug pose that puts its spout there → where her hand (the handle) must go
    this.place(J, this.spT);
    const corner = this._w.set(-J.rB, 0, 0).applyMatrix4(J.group.matrixWorld);
    // the jug can't go down into the cup: an upright jug over the cup rides on the rim (tipping it
    // brings the spout down), so the stream stays where you aimed it
    if (corner.y < cupTop + 0.002 && Math.abs(corner.x - GAME_CUP.x) < c.rT + 0.003) { J.pos.y += cupTop + 0.002 - corner.y; this.placeAt(J); }
    const grip = this.gripWorld(J, this._g);
    const S = E.hands[this.hand].S;
    if (S) { // within her reach
      const maxD = (E.L1 + E.L2) * 0.96 + 0.05, d = grip.distanceTo(S);
      if (d > maxD) grip.sub(S).multiplyScalar(maxD / d).add(S);
    }
    // her palm faces the handle (toward the jug), turning as the jug tips
    const palm = (this._palm || (this._palm = V(0, 0, 0))).set(-Math.cos(J.tilt), -Math.sin(J.tilt), 0.2).normalize();
    E.reach(this.hand, grip, { curl: 0.9, rate: 11, palm });
    if (!speaking) E.lookTarget = (E._bl || (E._bl = V(0, 0, 0))).copy(c.surface(this._w));
  }

  // ── per frame, part 2 (after Ella moves): the jug in her palm, and the pour ──────────────────
  post(dt) {
    if (!this.active) return;
    const t = this.d.clock;
    const J = this.jug, c = this.cup, E = this.d.ella;
    if (this.phase === 'done') { this.shotJug.update(dt, t); this.streamsUpdate(dt); return; }
    const h = E.hands[this.hand];
    if (h.palmAt) {
      // the jug goes where her palm really is: grip point on the palm
      J.pos.set(0, 0, 0); this.placeAt(J);
      const g0 = this.gripWorld(J, this._g);
      J.pos.copy(h.palmAt).sub(g0); this.placeAt(J);
    }
    const cupTop = GAME_CUP.y + c.H;
    const sp = J.spoutWorld(this._v);

    // pour: liquid reaches the lip once the jug is tipped past a fill-dependent angle
    const kind = this.which, rem = this.rem[kind], cap = Math.max(1e-3, this.cap[kind]);
    const full = rem / cap;
    const thr = 0.12 + 0.62 * (1 - full); // a full jug pours at a slight tip, an emptier one needs more
    const rate = kind === 'shot' ? 0.11 : 0.16;
    const fk = rem > 0.001 ? clamp((J.tilt - thr) / 0.3, 0, 1) : 0;
    const amt = Math.min(rem, rate * fk * dt);
    this.rem[kind] -= amt;
    J.level = lerp(0.08, kind === 'shot' ? 0.62 : 0.5, this.rem[kind] / cap);
    if (kind === 'milk') J.foamH = 0.07 * clamp(this.rem.milk / 0.15, 0, 1);
    // the stream leaves the spout sideways (out of the spout, toward −x) and falls under gravity
    const vx = -(0.05 + 0.1 * fk), vz = 0;
    const surf = c.surface(this._w);
    const atSurf = this.streams[kind].landing(sp, vx, vz, surf.y, this._p);
    this.lead = atSurf.x - sp.x;
    const dIn = Math.hypot(atSurf.x - GAME_CUP.x, atSurf.z - GAME_CUP.z);
    const inside = dIn < c.rAt(c.levelH()) - 0.002 && sp.y > surf.y;
    this.streams[kind].set(sp, vx, vz, inside ? surf.y : GAME_CUP.y - 0.16, amt > 0, fk);
    // the spout's sideways speed (wiggle = rosetta)
    const svx = (sp.x - (this.lastSpX ?? sp.x)) / Math.max(dt, 1e-3); this.lastSpX = sp.x;
    this.wig = damp(this.wig || 0, Math.abs(svx), 6, dt);
    const hgt = sp.y - surf.y;
    if (amt > 0) {
      this.pouredT += dt; this.quietT = 0;
      this.pourSound(dt, kind, fk);
      if (inside) this.deposit(kind, amt, hgt, dIn);
      else { this.spill += amt; this.spillT = (this.spillT || 0) - dt; if (this.spillT <= 0) { this.spillT = 2.5; this.d.toastSay('Spilling! Keep it over the cup'); this.d.input?.rumble(0.5, 120); } }
    } else this.quietT += dt;
    // which one are you pouring right now? (the order card steps aside while you pour milk)
    if (kind === 'milk' && amt > 0 && inside) {
      const foam = hgt < 0.032;
      this.labels[this.orderKey].hide();
      this.now[foam ? 'foam' : 'milk'].show(this.cardPos()); this.now[foam ? 'milk' : 'foam'].hide();
      this.nowT = 1.2;
    } else if ((this.nowT = (this.nowT || 0) - dt) <= 0) { Object.values(this.now).forEach((l) => l.hide()); if (this.phase !== 'done' && this.labels[this.orderKey].target === 0) this.labels[this.orderKey].show(this.cardPos(), V(GAME_CUP.x - 0.02, GAME_CUP.y + 0.08, GAME_CUP.z)); }
    this.overflow(cupTop);

    // move on by itself when you stop pouring (so hands-only play needs no buttons)
    const o = this.order;
    if (this.phase === 'shot' && this.pouredT > 0.3 && ((this.rem.shot < 0.004 && this.quietT > 0.6) || (this.quietT > 1.8 && c.fill >= o.e - 0.03))) this.toMilk();
    else if (this.phase === 'milk' && this.pouredT > 0.5 && this.quietT > 2.4 && (c.milkFill + c.foamFill >= (o.m + o.f) * 0.75 || this.rem.milk < 0.01)) this.serve();
    this.shotJug.update(dt, t);
    this.streamsUpdate(dt);
    this.hudUpdate();
  }

  /** Jug pose with its spout at `sp` (rotation from its tilt). */
  place(J, sp) {
    J.pos.set(0, 0, 0); this.placeAt(J);
    J.pos.copy(sp).sub(J.spoutWorld(this._v)); this.placeAt(J);
  }
  placeAt(J) { J.group.position.copy(J.pos); J.group.rotation.set(J.pitch, J.yaw, J.tilt); J.group.scale.setScalar(J.size || 1); J.group.updateMatrixWorld(); }
  gripWorld(J, out) { return out.set(J.rB + 0.026, J.H * 0.52, 0).applyMatrix4(J.group.matrixWorld); }

  deposit(kind, amt, h, dIn) {
    const c = this.cup;
    if (kind === 'shot') { c.fill += amt; c.crema = clamp(c.fill / 0.12, 0, 1); return; }
    // milk vs foam by height: high = milk dives under the crema, low and close = foam on top
    const ff = clamp((0.045 - h) / 0.025, 0, 1);
    c.milkFill += amt * (1 - ff); c.foamFill += amt * ff;
    c.mix = clamp(c.milkFill / (c.fill + c.milkFill + 1e-3), 0, 1) * (1 - c.art * 0.3);
    if (ff > 0.4 && c.crema > 0.5) {
      const centred = dIn < c.rT * 0.55;
      const gain = amt * ff * (centred ? 7 : 1.5);
      if (this.wig > 0.07) this.rosetta += gain; else this.heart += gain;
      c.art = clamp(c.art + gain, 0, 1);
      c.artKind = this.rosetta > this.heart ? 'rosetta' : 'heart';
    }
    c.cover = clamp((c.foamFill - 0.12) / 0.2, 0, 1) * (1 - 0.5 * c.art);
  }

  overflow(cupTop) {
    const c = this.cup, tot = c.fill + c.milkFill + c.foamFill;
    const on = tot > 1;
    if (on) {
      const ex = tot - 1; this.spill += ex;
      if (c.foamFill >= ex) c.foamFill -= ex; else if (c.milkFill >= ex) c.milkFill -= ex; else c.fill -= ex;
      if (!this.overSaid) { this.overSaid = true; this.d.toastSay('Whoa, it is overflowing!'); }
    }
    const a = this._g.set(GAME_CUP.x - c.rT - 0.002, cupTop, GAME_CUP.z + 0.01);
    this.over.set(a, V(a.x - 0.002, GAME_CUP.y - 0.14, a.z), on);
  }

  pourSound(dt, kind, k) {
    this.sndT = (this.sndT || 0) - dt;
    if (this.sndT > 0) return;
    this.sndT = 0.22;
    this.d.audio.noiseBurst(0.3, { type: 'bandpass', freq: kind === 'shot' ? 700 : 1100, q: 1.5, gain: 0.03 + 0.05 * k, attack: 0.05, release: 0.15 });
  }

  streamsUpdate(dt) {
    Object.values(this.streams).forEach((s) => s.update(dt)); this.over.update(dt, this.d.clock);
  }

  hudUpdate(force) {
    this.hudT = (this.hudT || 0) - 1;
    if (!force && this.hudT > 0) return;
    this.hudT = 6;
    const c = this.cup, o = this.order;
    const rows = [
      { k: 'Espresso', v: `${pct(c.fill)} / ${pct(o.e)}`, u: '%' },
      { k: 'Milk', v: `${pct(c.milkFill)} / ${pct(o.m)}`, u: '%' },
      { k: 'Foam', v: `${pct(c.foamFill)} / ${pct(o.f)}`, u: '%' },
      { k: 'Spilled', v: pct(this.spill), u: '%' },
    ];
    if (this.phase === 'done') rows.push({ k: 'Score', v: `${this.score}`, u: ` best ${this.best}` });
    this.d.hud?.readout(rows);
  }
}
