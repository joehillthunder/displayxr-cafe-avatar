// "Be the barista": you steer Ella's hands to make the drink.
//
// An order comes in (latte, cappuccino, flat white or macchiato) and glowing lines on the glass cup
// show how far each layer should come up. First Ella holds a small glass jug of espresso: move it
// over the cup and tip it to pour. Then she picks up the jug of steamed milk, and how HIGH you pour
// decides what you get, as it does for a real barista:
//   - pour from high up: the milk dives under the crema (it lightens the coffee, adds MILK);
//   - pour low and close: the microfoam stays on top (adds FOAM), and in the middle of a cup with
//     crema it draws a heart; wiggle the jug side to side while you pour low and it becomes a rosetta.
// Pour off the cup, or over the top, and it spills. Serve, and Ella scores the drink against the
// order (three stars max) and says what to change.
//
// Controls (see input.js for the devices):
//   Ultraleap: your hand (right if you show both) moves the jug, life-size; tip your hand to the
//              left, as if pouring, to tip the jug (a pinch also pours, slowly tipping further).
//   Controller: left stick moves the jug (up/down = height), RT tips it, A next / serve / next order.
//   Mouse:     move to place the jug, hold the button to tip it further, release to stop.
//
// Ella really holds the jugs: her hand goes to the handle every frame, and a jug is kept within her
// arm's reach (pulled back toward her shoulder if you ask for more). Units: a cup holds 1.0.

import * as THREE from 'three';
import { Pitcher } from './props.js';
import { Stream } from './fx.js';
import { SPOT } from './set.js';
import { BOX } from './input.js';
import { clamp, lerp } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const GAME_CUP = V(-0.15, SPOT.y - 0.02, -0.11); // a little behind the glass, to Ella's side, inside her reach
const ELLA_X = 0.14; // she stands beside the cup and pours with her near (screen-left) hand, so her arm never crosses her face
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
    this.streams = { shot: new Stream(scene, 0x4a2008, 0.0022, { emissive: 0x2a1004 }), milk: new Stream(scene, 0xf6efe4, 0.003) };
    this.over = new Stream(scene, 0xc89a6a, 0.0018);
    this.active = false;
    this.orderIx = -1;
    this.labels = Object.fromEntries(Object.entries(ORDERS).map(([k, o]) => [k, director.label(o.name, o.sub, { h: 0.013, accent: '#ffb04a' })]));
    this.stars = [1, 2, 3].map((n) => director.label('★'.repeat(n) + '☆'.repeat(3 - n), ['Keep practising', 'Nice drink!', 'Perfect!'][n - 1], { h: 0.02, accent: '#ffd36b' }));
    this.cursor = { u: 0.75, v: 0.6 }; // controller: the jug moves by rate, not by stick position
    this.ramp = 0;
    this.best = +(localStorage.getItem('cafe.baristaBest') || 0);
    this._v = V(0, 0, 0); this._w = V(0, 0, 0); this._g = V(0, 0, 0);
  }

  get order() { return ORDERS[this.orderKey]; }

  start(key) {
    this.active = true;
    this.newOrder(key);
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.shotJug.show(null, false); this.milkJug.show(null, false);
    this.cup.targets(null);
    Object.values(this.streams).forEach((s) => s.set(null, null, false)); this.over.set(null, null, false);
    Object.values(this.labels).forEach((l) => l.hide()); this.stars.forEach((l) => l.hide());
    this.d.ella.tx = 0.17;
    if (this.d.set) this.d.set.signOn = true;
    this.d.ella.reach('L', null); this.d.ella.reach('R', null);
  }

  newOrder(key) {
    this.orderIx = key ? ORDER_CYCLE.indexOf(key) : (this.orderIx + 1) % ORDER_CYCLE.length;
    this.orderKey = ORDER_CYCLE[this.orderIx];
    const o = this.order, c = this.cup;
    c.reset(); c.show(GAME_CUP); c.targets([o.e, o.e + o.m, o.e + o.m + o.f]);
    this.d.hot = true;
    Object.values(this.labels).forEach((l) => l.hide()); this.stars.forEach((l) => l.hide());
    this.labels[this.orderKey].show(V(GAME_CUP.x - 0.02, GAME_CUP.y + 0.235, GAME_CUP.z + 0.1), V(GAME_CUP.x - 0.02, GAME_CUP.y + 0.08, GAME_CUP.z));
    c.group.rotation.x = 0;
    this.d.ella.tx = ELLA_X;
    if (this.d.set) this.d.set.signOn = false;
    this.spill = 0; this.pouredT = 0; this.quietT = 0; this.doneT = 0; this.heart = 0; this.rosetta = 0;
    this.phase = 'shot';
    this.rem = { shot: o.e + 0.06, milk: 1.0 };
    this.cap = { ...this.rem };
    this.setJug('shot');
    this.d.speakShow([{ say: `Your order: ${o.say} First, the espresso. Tip the jug over the cup.`, mood: 'happy', look: () => this.cup.surface(V(0, 0, 0)) }]);
    this.hudUpdate(true);
  }

  setJug(which) {
    const J = which === 'shot' ? this.shotJug : this.milkJug, other = which === 'shot' ? this.milkJug : this.shotJug;
    other.show(null, false); other.ttilt = 0;
    if (which === 'milk') { J.reset(); J.foamH = 0.07; J.bubSize = 0.15; J.spinV = 1.5; J.temp = 60; }
    J.tyaw = J.yaw = 0; J.tpitch = J.pitch = 0.1; J.ttilt = J.tilt = 0;
    J.pos.set(GAME_CUP.x + 0.15, GAME_CUP.y + 0.04, GAME_CUP.z);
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
    this.streams.shot.set(null, null, false);
    this.quietT = 0; this.pouredT = 0;
    this.setJug('milk');
    const o = this.order;
    const tip = o.m < 0.05 ? 'Just a spoon of foam: pour low and close, and only a little.'
      : o.f > 0.25 ? 'Pour from high up for milk, then come in low and close to build a thick cap of foam.'
        : 'Pour from high up so the milk dives under the crema, then come in low and close for the foam. Aim for the middle to draw a heart!';
    this.d.speakShow([{ say: `Now the milk. ${tip}`, mood: 'focus', look: () => this.cup.surface(V(0, 0, 0)) }]);
  }

  serve() {
    this.phase = 'done'; this.doneT = 0;
    this.streams.milk.set(null, null, false); this.streams.shot.set(null, null, false);
    this.jug.ttilt = 0;
    const o = this.order, c = this.cup;
    const eE = c.fill - o.e, eM = c.milkFill - o.m, eF = c.foamFill - o.f;
    let score = 100 - 160 * (Math.abs(eE) + Math.abs(eM) + Math.abs(eF)) - 160 * this.spill;
    if (o.art) score += c.art > 0.6 ? 8 : -6;
    score = Math.round(clamp(score, 0, 100));
    const stars = score >= 85 ? 3 : score >= 60 ? 2 : 1;
    this.stars[stars - 1].show(V(GAME_CUP.x + 0.02, GAME_CUP.y + 0.16, GAME_CUP.z + 0.1));
    this.labels[this.orderKey].hide();
    c.targets(null);
    if (score > this.best) { this.best = score; localStorage.setItem('cafe.baristaBest', score); }
    // the most useful tip: the biggest miss
    const misses = [
      [Math.abs(eE), eE < 0 ? 'a little more espresso' : 'a little less espresso'],
      [Math.abs(eM), eM < 0 ? 'more milk: pour from higher up so it sinks' : 'less milk'],
      [Math.abs(eF), eF < 0 ? 'more foam: pour lower and closer' : 'less foam: pour from higher up'],
      [this.spill * 1.2, 'keep the stream inside the cup'],
    ].sort((a, b) => b[0] - a[0]);
    const art = c.art > 0.6 ? (c.artKind === 'rosetta' ? ' And a rosetta, wow!' : ' And look at that heart!') : '';
    const line = stars === 3 ? `Perfect ${o.name}! ${score} points.${art}`
      : stars === 2 ? `Nice ${o.name}, ${score} points.${art} Next time, ${misses[0][1]}.`
        : `${score} points. Let's try again: ${misses[0][1]}.`;
    this.d.speakShow([{ say: line, mood: stars === 3 ? 'love' : stars === 2 ? 'happy' : 'wink', look: () => this.cup.surface(V(0, 0, 0)), present: false }]);
    this.d.audio.chime?.();
    this.d.input?.rumble(stars === 3 ? 0.6 : 0.3, 200);
    this.score = score;
    this.last = { order: this.orderKey, e: +c.fill.toFixed(3), m: +c.milkFill.toFixed(3), f: +c.foamFill.toFixed(3), art: +c.art.toFixed(2), spill: +this.spill.toFixed(3), score }; // for tests
    this.hudUpdate(true);
  }

  // ── per frame ──────────────────────────────────────────────────────────────────────────────
  update(dt, speaking) {
    if (!this.active) return;
    const E = this.d.ella, I = this.d.input, J = this.jug, c = this.cup;
    const cupTop = GAME_CUP.y + c.H;
    if (this.phase === 'done') {
      this.doneT += dt;
      if (this.doneT > 1) J.show(null, false);
      if (this.doneT > 1) E.reach(this.hand, null);
      // present the drink: the cup tips toward you and comes a little closer, so the art shows
      const k = clamp((this.doneT - 0.6) / 1.2, 0, 1) * (1 - clamp((this.doneT - 9) / 0.8, 0, 1));
      c.group.rotation.x = 0.5 * k * k * (3 - 2 * k);
      c.pos.set(GAME_CUP.x, GAME_CUP.y + 0.03 * k, GAME_CUP.z + 0.07 * k);
      if (this.doneT > 10 && !speaking) this.newOrder();
      if (!speaking) E.lookTarget = this.d.stage.viewer;
      this.streamsUpdate(dt);
      return;
    }

    // 1. where the player wants the jug, and how far tipped
    let u = this.cursor.u, v = this.cursor.v, tip = 0;
    const src = I?.source;
    if (src === 'pad') {
      u = this.cursor.u = clamp(u + (I.ls?.[0] || 0) * 0.55 * dt, 0, 1);
      v = this.cursor.v = clamp(v - (I.ls?.[1] || 0) * 0.55 * dt, 0, 1);
    } else if (src === 'hand' || src === 'mouse') {
      const h = I.hands.R.active ? I.hands.R : I.hands.L;
      if (h.active) { u = this.cursor.u = (h.p.x - BOX.x0) / (BOX.x1 - BOX.x0); v = this.cursor.v = (h.p.y - BOX.y0) / (BOX.y1 - BOX.y0); }
    }
    const held = src === 'mouse' ? I.mouse.down : src === 'hand' ? (I.hands.R.active ? I.hands.R : I.hands.L).pinch : false;
    this.ramp = held ? Math.min(1, this.ramp + dt * 0.7) : Math.max(0, this.ramp - dt * 2.5);
    tip = this.ramp * 1.45;
    if (I?.pad) tip = Math.max(tip, (I.rt || 0) * 1.45);
    if (src === 'hand') {
      const h = I.hands.R.active ? I.hands.R : I.hands.L;
      tip = Math.max(tip, clamp(((h.roll || 0) - (h.roll0 || 0) - 0.12) / 0.85, 0, 1) * 1.45);
    }
    // You place the SPOUT (the pour point): across the cup, and up to 11 cm above its rim. The jug tips about the spout, so tipping never moves the stream and height means height.
    const sx = lerp(GAME_CUP.x - 0.07, GAME_CUP.x + 0.11, clamp(u, 0, 1));
    // over the cup the spout may dip inside, down to just above the coffee (as a barista pours art)
    let sy = cupTop + lerp(-0.05, 0.11, clamp(v, 0, 1));
    const overCup = Math.abs(sx - GAME_CUP.x) < c.rT - 0.004;
    if (overCup) sy = Math.max(sy, c.surface(this._w).y + 0.006);
    else if (Math.abs(sx - GAME_CUP.x) < c.rT + 0.012) sy = Math.max(sy, cupTop + 0.004);
    if (!this.spT) this.spT = V(sx, sy, GAME_CUP.z);
    this.spT.x = damp(this.spT.x, sx, 12, dt); this.spT.y = damp(this.spT.y, sy, 12, dt); this.spT.z = GAME_CUP.z;
    J.ttilt = tip; J.tilt = damp(J.tilt, tip, 6, dt);
    const place = () => { J.group.position.copy(J.pos); J.group.rotation.set(J.pitch, J.yaw, J.tilt); J.group.scale.setScalar(J.size || 1); J.group.updateMatrixWorld(); };
    J.pos.set(0, 0, 0); place();
    J.pos.copy(this.spT).sub(J.spoutWorld(this._v)); place();

    // a jug hanging below the rim can't sit inside the cup: it slides out to the side
    // (the test point is the jug's base corner nearest the cup: tipped, it swings up and away)
    const corner = this._w.set(-J.rB, 0, 0).applyMatrix4(J.group.matrixWorld);
    if (corner.y < cupTop + 0.002 && Math.abs(corner.x - GAME_CUP.x) < c.rT + 0.003) { J.pos.x += GAME_CUP.x + c.rT + 0.003 - corner.x; place(); }

    // keep it in Ella's reach (pulled back toward her shoulder if you ask for more)
    const grip = this._g.set(J.rB + 0.026, J.H * 0.52, 0).applyMatrix4(J.group.matrixWorld);
    const S = E.hands[this.hand].S;
    if (S) {
      const maxD = (E.L1 + E.L2) * 0.97 + 0.05, d = grip.distanceTo(S);
      if (d > maxD) { const pull = this._w.subVectors(S, grip).normalize().multiplyScalar(d - maxD); J.pos.add(pull); place(); grip.add(pull); }
    }
    const sp = J.spoutWorld(this._v);
    const dIn = Math.hypot(sp.x - GAME_CUP.x, sp.z - GAME_CUP.z);
    E.reach(this.hand, grip, { curl: 0.85, rate: 18 });
    if (!speaking) E.lookTarget = (E._bl || (E._bl = V(0, 0, 0))).copy(c.surface(this._w));

    // 3. pour: liquid reaches the lip once the jug is tipped past a fill-dependent angle
    const kind = this.which, rem = this.rem[kind], cap = this.cap[kind];
    const thr = 0.25 + 1.0 * (1 - rem / cap);
    const rate = kind === 'shot' ? 0.12 : 0.2;
    const flow = rem > 0.001 ? rate * clamp((J.tilt - thr) / 0.4, 0, 1) : 0;
    const amt = Math.min(rem, flow * dt);
    this.rem[kind] -= amt;
    J.level = lerp(0.08, kind === 'shot' ? 0.62 : 0.5, this.rem[kind] / cap);
    if (kind === 'milk') J.foamH = 0.07 * clamp(this.rem.milk / 0.15, 0, 1);
    const inside = dIn < c.rT - 0.004;
    const surf = c.surface(this._w);
    const land = inside ? surf : V(sp.x, GAME_CUP.y - 0.16, sp.z);
    this.streams[kind].set(sp, land, amt > 0);
    // the spout's sideways speed (wiggle = rosetta)
    const vx = (sp.x - (this.lastSpX ?? sp.x)) / Math.max(dt, 1e-3); this.lastSpX = sp.x;
    this.wig = damp(this.wig || 0, Math.abs(vx), 6, dt);
    if (amt > 0) {
      this.pouredT += dt; this.quietT = 0;
      this.pourSound(dt, kind, flow / rate);
      if (inside) this.deposit(kind, amt, sp.y - surf.y, dIn);
      else { this.spill += amt; this.spillT = (this.spillT || 0) - dt; if (this.spillT <= 0) { this.spillT = 2.5; this.d.toastSay('Spilling! Keep it over the cup'); this.d.input?.rumble(0.5, 120); } }
    } else this.quietT += dt;
    this.overflow();

    // 4. move on by itself when you stop pouring (so hands-only play needs no buttons)
    const o = this.order;
    if (this.phase === 'shot' && this.pouredT > 0.5 && this.quietT > 1.6 && (c.fill >= o.e - 0.03 || this.rem.shot < 0.005)) this.toMilk();
    else if (this.phase === 'milk' && this.pouredT > 0.5 && this.quietT > 2.4 && (c.milkFill + c.foamFill >= (o.m + o.f) * 0.75 || this.rem.milk < 0.01)) this.serve();
    this.streamsUpdate(dt);
    this.hudUpdate();
  }

  deposit(kind, amt, h, dIn) {
    const c = this.cup;
    if (kind === 'shot') {
      c.fill += amt; c.crema = clamp(c.fill / 0.12, 0, 1);
      return;
    }
    // milk vs foam by height: high = milk dives under the crema, low and close = foam on top
    const ff = clamp((0.055 - h) / 0.035, 0, 1);
    c.milkFill += amt * (1 - ff); c.foamFill += amt * ff;
    c.mix = clamp(c.milkFill / (c.fill + c.milkFill + 1e-3), 0, 1) * (1 - c.art * 0.3);
    if (ff > 0.4 && c.crema > 0.5) {
      const centred = dIn < c.rT * 0.5;
      const gain = amt * ff * (centred ? 7 : 1.5);
      if (this.wig > 0.07) this.rosetta += gain; else this.heart += gain;
      c.art = clamp(c.art + gain, 0, 1);
      c.artKind = this.rosetta > this.heart ? 'rosetta' : 'heart';
    }
    c.cover = clamp((c.foamFill - 0.12) / 0.2, 0, 1) * (1 - 0.5 * c.art);
  }

  overflow() {
    const c = this.cup, tot = c.fill + c.milkFill + c.foamFill;
    const on = tot > 1;
    if (on) {
      const ex = tot - 1; this.spill += ex;
      if (c.foamFill >= ex) c.foamFill -= ex; else if (c.milkFill >= ex) c.milkFill -= ex; else c.fill -= ex;
      if (!this.overSaid) { this.overSaid = true; this.d.toastSay('Whoa, it is overflowing!'); }
    }
    const a = this._g.set(GAME_CUP.x - c.rT - 0.002, GAME_CUP.y + c.H, GAME_CUP.z + 0.01);
    this.over.set(a, V(a.x - 0.002, GAME_CUP.y - 0.14, a.z), on);
  }

  pourSound(dt, kind, k) {
    this.sndT = (this.sndT || 0) - dt;
    if (this.sndT > 0) return;
    this.sndT = 0.22;
    this.d.audio.noiseBurst(0.3, { type: 'bandpass', freq: kind === 'shot' ? 700 : 1100, q: 1.5, gain: 0.03 + 0.05 * k, attack: 0.05, release: 0.15 });
  }

  streamsUpdate(dt) {
    const t = this.d.clock;
    this.shotJug.update(dt, t);
    Object.values(this.streams).forEach((s) => s.update(dt, t)); this.over.update(dt, t);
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
