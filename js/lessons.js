// The director: owns the props and runs Ella's five coffee lessons as timelines of steps.
//
// A step is { say, mood, dur, look, point, begin(), tick(k, dt), end() }. Its duration is at least
// as long as Ella's line (read aloud ~15 characters a second). `look` and `point` are world points
// or functions returning one, re-read every frame, so Ella's eyes and hands follow moving props.
// No timers or promises: simulate(sec) fast-forwards deterministically (tests, ?skip=).
//
// Between lessons the beans orbit in front of the glass with golden smoke ribbons (the attract
// look of the reference kiosk). Idle for a while and Ella starts the next lesson by herself.

import * as THREE from 'three';
import { BeanSwarm, HeroBean, Cherry, ROAST_STAGES, roastFromTemp, roastColor } from './beans.js';
import { Cup, Pitcher, Portafilter, AromaNotes, NOTES } from './props.js';
import { Puffs, Wisps, Stream, Label } from './fx.js';
import { SPOT } from './set.js';
import { RIG } from './stage.js';
import { clamp, lerp, smooth } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const lineDur = (t) => 1.2 + t.length * 0.066;
const seg = (k, a, b) => clamp((k - a) / (b - a), 0, 1);

export const LESSONS = [
  { id: 'beans', name: 'Beans', icon: '🫘', title: 'From cherry to bean' },
  { id: 'roast', name: 'Roast', icon: '🔥', title: 'Green to brown' },
  { id: 'espresso', name: 'Espresso', icon: '☕', title: 'The perfect shot' },
  { id: 'milk', name: 'Milk foam', icon: '🥛', title: 'Silky microfoam' },
  { id: 'aroma', name: 'Aroma', icon: '♨️', title: "Coffee's perfume" },
  { id: 'juggle', name: 'Juggle', icon: '🤹', title: 'Juggle the beans', game: true },
  { id: 'barista', name: 'Barista', icon: '🎮', title: 'You are the barista', game: true },
];

const BEAN_FACTS = [
  'Coffee beans are not really beans. They are seeds: the pits of a coffee cherry.',
  'About one cherry in twenty grows a single round seed instead of two. It is called a peaberry.',
  'A double espresso takes roughly a hundred and twenty to a hundred and fifty roasted beans.',
  'One coffee tree gives only about a pound of roasted coffee a year.',
  'Coffee is grown in more than seventy countries, all in a band around the equator.',
  'Decaf is made while the beans are still green, before they are ever roasted.',
  'Green coffee keeps for about a year. Roasted beans taste best within a few weeks.',
  'Legend says an Ethiopian goat herder noticed his goats dancing after nibbling coffee cherries.',
];

// lesson layout (world metres; the glass is z = 0, Ella at x ≈ 0.17, z = −0.36)
const HERO = V(-0.14, 1.53, 0.05);
const CUP_TOP = () => SPOT.y + 0.068;

export class Director {
  constructor({ stage, ella, audio, voice, hud, quality }) {
    this.stage = stage; this.scene = stage.scene; this.ella = ella; this.audio = audio; this.voice = voice; this.hud = hud;
    const scene = this.scene;
    this.swarm = new BeanSwarm(scene, quality === 'low' ? 22 : 34);
    this.swarm.set('orbit', { center: V(RIG.x - 0.1, RIG.y - 0.03, 0.04) });
    this.heroA = new HeroBean(scene, 'arabica', 0.062);
    this.heroB = new HeroBean(scene, 'robusta', 0.062);
    this.cherry = new Cherry(scene, 0.036);
    this.cup = new Cup(scene);
    this.pitcher = new Pitcher(scene);
    this.pf = new Portafilter(scene);
    this.steam = new Puffs(scene, { max: quality === 'low' ? 160 : 320, opacity: 0.24 });
    this.wisps = new Wisps(scene, { count: quality === 'low' ? 3 : 5, color: 0xff9a3c, seed: 4 });
    this.wisps.set(0.9, 'swirl', V(RIG.x - 0.02, RIG.y + 0.0, -0.02));
    this.aroma = new Wisps(scene, { count: 4, color: 0xffb35a, seed: 9 });
    this.shots = [new Stream(scene, 0x5a2a0e, 0.0016, { emissive: 0x3a1404 }), new Stream(scene, 0x5a2a0e, 0.0016, { emissive: 0x3a1404 })];
    this.milkStream = new Stream(scene, 0xf6efe4, 0.0032);
    this.labels = [];
    this.set = null; // the café set (coaster), given by main
    this.label = (text, sub, o = {}) => { const l = new Label(scene, text, { sub, ...o }); this.labels.push(l); return l; };
    this.notes = new AromaNotes(scene, (n, s) => this.label(n, s, { h: 0.012, accent: '#ffb04a' }));
    this.stageLabels = ROAST_STAGES.map((s) => this.label(s.name, `${s.temp}°C`, { h: 0.0085, accent: '#ffb04a' }));
    this.L = {
      cherry: this.label('Coffee cherry', 'the fruit of the coffee plant'),
      seeds: this.label('Two seeds', 'flat faces pressed together'),
      arabica: this.label('Arabica', 'S-shaped crease · ~1.2% caffeine'),
      robusta: this.label('Robusta', 'straight crease · ~2.2% caffeine'),
      crema: this.label('Crema', 'CO₂ bubbles + coffee oils'),
      foam: this.label('Microfoam', 'proteins wrap each bubble'),
      fact: this.label('Tap or pinch a bean', 'for a coffee secret · push them around!', { h: 0.011 }),
    };
    this.lesson = null; this.steps = []; this.i = 0; this.stepT = 0;
    this.clock = 0; this.idleT = 0; this.auto = false; this.paused = false; this.timeScale = 1;
    this.temp = 20; this.roast = 0.62; this.lastCrack = 0;
    this.readout = null;
    this._v = new THREE.Vector3(); this._w = new THREE.Vector3();
    this.lessonIx = -1;
  }

  // ── public ────────────────────────────────────────────────────────────────────────────────
  play(id) {
    if (id === 'juggle') { this.startJuggle(); return; }
    if (id === 'barista') { this.startBarista(); return; }
    const fn = this['L_' + id];
    if (!fn) return;
    this.clear();
    this.lesson = id;
    this.lessonIx = LESSONS.findIndex((l) => l.id === id);
    this.steps = fn.call(this);
    this.i = -1; this.next();
    this.hud?.lesson(id);
  }

  greet() {
    this.clear();
    this.lesson = 'hello';
    this.steps = [
      { say: "Hi! I'm Ella, your coffee guide. I'm right here, life size, behind the glass.", mood: 'happy', wave: true },
      { say: 'Pick a lesson, or reach out and push the floating beans around. Pinch one for a coffee secret!', mood: 'wink', present: true, begin: () => this.L.fact.show(V(-0.13, 1.6, 0.06)) },
    ];
    this.i = -1; this.next();
    this.hud?.lesson(null);
  }

  /** A tapped bean: it floats out to you and Ella tells a fact. */
  tapBean(i) {
    this.idleT = 0;
    this.swarm.pop(i);
    this.audio.blip(520 + Math.random() * 300);
    if (this.lesson && this.lesson !== 'hello' && this.lesson !== 'fact') return; // don't talk over a lesson
    const fact = BEAN_FACTS[(this.factN = ((this.factN ?? -1) + 1) % BEAN_FACTS.length)];
    this.lesson = 'fact';
    this.steps = [{ say: fact, mood: 'wow', look: () => this.swarm.pos(i), point: () => this.swarm.pos(i) }];
    this.hud?.fact?.(fact, lineDur(fact) + 1.5);
    this.L.fact.hide();
    this.i = -1; this.next();
  }

  /** Lesson extras (the buttons under the lesson bar). */
  action(name, arg) {
    this.idleT = 0;
    const A = {
      arabica: () => this.speakShow([{ say: 'Arabica: oval, with an S-shaped crease. Sweet, bright and aromatic.', look: HERO, point: HERO, begin: () => { this.heroB.show(null, false); this.heroA.setKind('arabica'); this.heroA.setRoast(0.62); this.heroA.show(HERO); this.L.arabica.show(V(HERO.x, HERO.y + 0.075, HERO.z), HERO); this.L.robusta.hide(); } }]),
      robusta: () => this.speakShow([{ say: 'Robusta: rounder, a straight crease, and nearly twice the caffeine.', look: HERO, point: HERO, begin: () => { this.heroA.show(null, false); this.heroB.setRoast(0.62); this.heroB.show(HERO); this.L.robusta.show(V(HERO.x, HERO.y + 0.075, HERO.z), HERO); this.L.arabica.hide(); } }]),
      cherry: () => this.speakShow([
        { say: 'Here is a ripe coffee cherry.', look: HERO, point: HERO, begin: () => { this.heroA.show(null, false); this.heroB.show(null, false); this.L.arabica.hide(); this.L.robusta.hide(); this.cherry.show(HERO); this.cherry.split(false); } },
        { say: 'And inside: two seeds, face to face.', mood: 'wow', look: HERO, begin: () => this.cherry.split(true), dur: 3.5 },
      ]),
      shower: () => { this.swarm.set('shower'); this.audio.chime(); this.toastSay('Bean shower!'); this.showerT = 7; },
      roastTo: () => { this.setTemp(arg); },
      shot: () => this.play('espresso'),
      steam: () => this.play('milk'),
      breathe: () => this.speakShow([{ say: 'Lean in and breathe. Smell that?', mood: 'love', begin: () => { this.breatheT = 6; this.cup.show(SPOT); if (this.cup.fill < 0.3) { this.cup.fill = 0.55; this.cup.crema = 1; } } }]),
      note: () => { this.cup.show(SPOT); if (this.cup.fill < 0.3) { this.cup.fill = 0.55; this.cup.crema = 1; } this.releaseNote(arg); },
    };
    A[name]?.();
  }

  /** Run a short ad-hoc script without changing the lesson's props. */
  speakShow(steps) {
    this.steps = steps; this.i = -1; this.next();
  }

  toastSay(t) { this.hud?.toast(t); }

  /** Everything off: props hidden, beans back to orbit, labels away. */
  clear() {
    this.cherry.show(null, false); this.heroA.show(null, false); this.heroB.show(null, false);
    this.cup.show(null, false); this.pitcher.show(null, false); this.pf.show(null, false);
    this.pitcher.twand = 0; this.pitcher.spinV = 0;
    this.shots.forEach((s) => s.set(null, null, false)); this.milkStream.set(null, null, false);
    for (const l of this.labels) l.hide();
    this.notes.clear();
    this.pendingNotes = [];
    this.swarm.set('orbit', { center: V(RIG.x - 0.1, RIG.y - 0.03, 0.04), scale: 1 });
    this.swarm.lineRoast?.(false);
    this.wisps.set(0.9, 'swirl');
    this.aroma.set(0, 'rise');
    this.steam.wind.set(0, 0, 0);
    this.readout = null; this.hud?.readout(null);
    this.ella.reach('L', null); this.ella.reach('R', null);
    this.ella.lookTarget = null;
    this.breatheT = 0; this.showerT = 0; this.userRoast = false;
    if (this.set) this.set.coasterOn = true;
    this.juggle?.stop();
    this.barista?.stop();
    this.hot = false;
    this.voice?.stop?.();
  }

  // ── the barista game ───────────────────────────────────────────────────────────────────────
  startBarista(order) {
    this.clear();
    this.lesson = 'barista';
    this.lessonIx = -1;
    this.hud?.lesson('barista');
    this.hud?.controls('barista');
    this.swarm.set('away', { scale: 0.5 });
    this.wisps.set(0.15);
    if (this.set) this.set.coasterOn = false;
    this.input?.recenter();
    this.barista.start(order);
  }

  // ── bean juggling ──────────────────────────────────────────────────────────────────────────
  startJuggle() {
    this.clear();
    this.lesson = 'juggle';
    this.lessonIx = -1;
    this.hud?.lesson('juggle');
    this.swarm.set('away', { scale: 0.5 });
    this.wisps.set(0.3);
    if (this.set) this.set.coasterOn = false;
    this.input?.recenter();
    this.juggle.start();
    this.hud?.readout(this.juggle.readout());
    this.hud?.controls('juggle');
    const how = { hand: 'Hold your hands up in front of the screen, palms up, and bounce the beans off them.',
      pad: 'Use the two sticks to move your hands under the beans.',
      mouse: 'Move the pointer under the bean to bounce it.' }[this.input?.source] || 'Use your hands, a controller, or the mouse to bounce the beans.';
    this.speakShow([{ say: "Let's juggle coffee beans! " + how, mood: 'happy', present: true }]);
  }

  /** Ella's running commentary on the juggling run (throttled, never over a line she is saying). */
  onJuggle(ev, n) {
    if (ev === 'bounce' || ev === 'drop') this.hud?.readout(this.juggle.readout());
    if (ev === 'stop' || ev === 'start') return;
    const now = this.clock;
    if (this.steps[this.i] || now - (this.lastJuggleLine || -9) < 3) return;
    const lines = {
      bounce: { 5: ['Nice rhythm!', 'happy'], 10: ['Ten in a row! That is a full espresso dose of skill.', 'wow'], 20: ['Twenty! You juggle like a barista in the morning rush.', 'love'],
        30: ['Thirty! Can I hire you?', 'love'], 50: ['Fifty juggles! Legendary.', 'wow'], 75: ['Seventy five! I am speechless. Well, almost.', 'wow'] }[n],
      more: [['Here comes another bean!', 'wink'], ['Three beans! Now we are brewing.', 'wow'], ['Four beans, wow!', 'wow'], ['Five beans. Barista master class!', 'love']][Math.max(0, n - 2)],
      drop: n >= 5 ? [n >= this.juggle.best && n > 8 ? `Oops! But ${n} was your best run yet!` : `Oops! ${n} juggles. Again!`, 'wink'] : (Math.random() < 0.3 ? ['Coffee on the floor! Try again.', 'wink'] : null),
    }[ev];
    if (!lines) return;
    this.lastJuggleLine = now;
    this.speakShow([{ say: lines[0], mood: lines[1], look: () => this.juggle.top() || this.stage.viewer, present: ev === 'bounce' && n >= 10, dur: 1.5 }]);
  }

  /**
   * Hands and the floating beans: an open hand (or a controller hand, or a dragged pointer) pushes
   * the beans around; the bean nearest your pinch point lights up, and a pinch picks it for its
   * explainer. Pinch near Ella to say hi.
   */
  handPicks() {
    const I = this.input, S = this.swarm;
    if (!I || this.juggle?.active || this.barista?.active) { S.hover = -1; return; }
    const free = S.mode === 'orbit' || S.mode === 'gather' || S.mode === 'shower';
    const pp = this._pp || (this._pp = new THREE.Vector3());
    let hover = -1, hd = 9;
    for (const k of ['L', 'R']) {
      const h = I.hands[k];
      if (!h.active) continue;
      const pushing = h.src === 'hand' || h.src === 'pad' || (h.src === 'mouse' && I.mouse.down);
      if (free && pushing && !h.pinch) S.push(h.p, h.v, 0.05);
      if (h.src === 'mouse') continue; // the pointer picks by clicking
      // the pinch point: between thumb and index tips (or the palm without tracked fingers)
      pp.copy(h.p);
      if (h.tipsReal) pp.addScaledVector(h.tips[0], 0.5).addScaledVector(h.tips[1], 0.5);
      const i = free ? S.nearest(pp, 0.08) : -1;
      if (i >= 0) { const d = S.pos(i).distanceTo(pp); if (d < hd) { hd = d; hover = i; } }
      if (h.ui) continue; // the hand is on a page control (handcursor.js)
      if (h.pinchEdge) {
        if (i >= 0) this.tapBean(i);
        else if (Math.hypot(pp.x - this.ella.x, pp.y - 1.5) < 0.12 && !this.steps.length) this.greet();
      }
    }
    S.hover = hover;
  }

  // ── runner ────────────────────────────────────────────────────────────────────────────────
  next() {
    const prev = this.steps[this.i];
    prev?.end?.();
    this.i++;
    const s = this.steps[this.i];
    this.stepT = 0;
    if (!s) { this.steps = []; this.endLesson(); return; }
    s.T = Math.max(s.dur || 0, s.say ? lineDur(s.say) : 0) || 1;
    if (s.mood) this.ella.mood = s.mood;
    if (s.say) { this.ella.say(s.say, s.mood); this.hud?.subtitle(s.say); this.voice?.speak(s.say); }
    s.begin?.();
  }

  endLesson() {
    const was = this.lesson;
    if (this.juggle?.active || this.barista?.active) { this.idleT = 0; return; } // a game outlives its intro line
    this.lesson = null;
    this.ella.reach('L', null); this.ella.reach('R', null); this.ella.lookTarget = null;
    this.ella.mood = 'happy';
    this.idleT = 0;
    if (was && was !== 'hello' && was !== 'fact') this.hud?.lessonDone?.(was);
  }

  simulate(sec, step = 1 / 30) { for (let t = 0; t < sec; t += step) this.update(step, true); }

  update(dt, sim = false) {
    if (this.paused) dt = 0;
    dt *= this.timeScale;
    this.clock += dt;
    const s = this.steps[this.i];
    if (s) {
      this.stepT += dt;
      const k = clamp(this.stepT / s.T, 0, 1);
      s.tick?.(k, dt);
      this.drive(s, k);
      if (this.stepT >= s.T) this.next();
    } else if (this.barista?.active) {
      const quiet = this.input ? this.input.t - this.input.lastInputT : 0;
      this.idleT = 0;
      if (quiet > 60 && this.barista.phase !== 'done') { this.barista.stop(); this.lesson = null; this.hud?.lesson(null); this.cup.show(null, false); }
    } else if (this.juggle?.active) {
      // nobody is playing any more: stop after 40 s without input
      const quiet = this.input ? this.input.t - this.input.lastInputT : 0;
      this.idleT = 0;
      if (quiet > 40) { this.juggle.stop(); this.lesson = null; this.hud?.lesson(null); }
    } else {
      this.idleT += dt;
      // attract: start the next lesson by herself after a while, or always with ?auto
      if ((this.auto && this.idleT > 4) || this.idleT > 45) { this.idleT = 0; const ls = LESSONS.filter((l) => !l.game); this.play(ls[(Math.max(-1, this.lessonIx) + 1) % ls.length].id); }
    }
    if (this.pendingNotes?.length) {
      this.pendingNotes = this.pendingNotes.filter((n) => { if (this.clock >= n.at) { this.releaseNote(n.id); return false; } return true; });
    }
    if (this.showerT > 0) { this.showerT -= dt; if (this.showerT <= 0) this.swarm.set('orbit'); }
    this.ambient(dt);
    if (this.juggle?.active) {
      this.juggle.update(dt);
      if (!s) { const top = this.juggle.top(); this.ella.lookTarget = top ? (this._jl || (this._jl = new THREE.Vector3())).copy(top) : null; }
    }
    this.barista?.update(dt, !!this.steps[this.i]);
    this.ella.viewer.copy(this.stage.viewer);
    this.ella.update(dt);
    this.barista?.post(dt); // the jug follows her real palm
    // props and effects
    const t = this.clock;
    this.swarm.update(dt); this.heroA.update(dt); this.heroB.update(dt); this.cherry.update(dt);
    this.cup.update(dt); this.pitcher.update(dt, t); this.pf.update(dt, t);
    this.shots.forEach((x) => x.update(dt, t)); this.milkStream.update(dt, t);
    this.steam.update(dt); this.wisps.update(dt, t); this.aroma.update(dt, t);
    this.notes.update(dt);
    this.handPicks();
    for (const l of this.labels) l.update(dt);
    void sim;
  }

  /** Ella's eyes and hands for this step. */
  drive(s, k) {
    const E = this.ella;
    const at = (x) => (typeof x === 'function' ? x() : x);
    E.lookTarget = s.look ? (E._lt || (E._lt = new THREE.Vector3())).copy(at(s.look)) : null;
    if (this.barista?.active) return; // the player has her hands
    const x = E.x;
    if (s.wave) {
      const w = Math.sin(this.stepT * 7) * 0.035;
      E.reach('R', V(x + 0.24 + w, 1.66, -0.2), { curl: 0.05, rate: 9 });
      E.reach('L', null);
    } else if (s.present) {
      const o = smooth(seg(k, 0, 0.25)) * (1 - smooth(seg(k, 0.8, 1)));
      E.reach('L', V(x - 0.16 - o * 0.06, 1.3 + o * 0.03, -0.18), { curl: 0.1 });
      E.reach('R', V(x + 0.16 + o * 0.06, 1.3 + o * 0.03, -0.18), { curl: 0.1 });
    } else if (s.point) {
      // reach toward the thing, stopping short so the hand never covers it
      const p = at(s.point);
      const S = E.hands.L.S || V(x - 0.17, 1.38, -0.36);
      const d = this._v.subVectors(p, S);
      const len = d.length();
      // a near-straight arm toward it (reads as pointing / presenting, not a raised fist)
      const reach = (E.L1 + E.L2) * 0.96;
      const tgt = this._w.copy(S).addScaledVector(d, Math.min(len - 0.06, reach) / len);
      tgt.y = lerp(tgt.y, S.y - 0.02, 0.6); // an open-hand present at about shoulder height
      tgt.z = Math.min(tgt.z, -0.06); // the hand stays behind the props
      E.reach('L', tgt, { curl: 0.55, rate: 5 });
      E.reach('R', null);
    } else {
      E.reach('L', null); E.reach('R', null);
    }
  }

  /** Always-on behaviour: the hot cup steams, the poster smoke drifts, crack sounds while roasting. */
  ambient(dt) {
    if (this.cup.vis > 0.5 && this.cup.fill > 0.25 && this.hot !== false) {
      const p = this.cup.surface(this._v);
      const rate = this.breatheT > 0 ? 34 : 12;
      if (Math.random() < dt * rate) this.steam.emit(p, { size: 0.016, grow: 0.06, life: 3.2, vel: V(0, 0.03, 0.01), spread: 0.03, warm: Math.random() < 0.35 });
    }
    if (this.breatheT > 0) {
      this.breatheT -= dt;
      this.steam.wind.set(0.004, 0, 0.06);
      this.aroma.set(1, 'rise', this.cup.surface(this._v), 1);
      if (this.breatheT <= 0) { this.steam.wind.set(0, 0, 0); if (this.lesson !== 'aroma') this.aroma.set(0); }
    }
  }

  /** The visitor roasts (slider, trigger, hand): Ella's narration stops driving the temperature. */
  roastBy(T) { this.userRoast = true; this.idleT = 0; this.setTemp(T); this.heroA.show(null, true); }

  setTemp(T) {
    const prev = this.temp;
    this.temp = clamp(T, 20, 240);
    this.roast = roastFromTemp(this.temp);
    this.heroA.setRoast(this.roast);
    for (const c of [196, 224]) if (prev < c && this.temp >= c) this.crack(c);
    const st = [...ROAST_STAGES].reverse().find((x) => this.roast >= x.r - 1e-6) || ROAST_STAGES[0];
    this.readout = [
      { k: 'Bean temp', v: Math.round(this.temp), u: '°C' },
      { k: 'Roast', v: st.name, u: '' },
      { k: 'Tastes', v: st.note, u: '' },
    ];
    this.hud?.readout(this.readout, { slider: this.temp });
  }

  crack(c) {
    this.heroA.crack();
    const p = this.heroA.pos;
    for (let i = 0; i < 8; i++) this.steam.emit(p, { size: 0.006, grow: 0.03, life: 1.6, vel: V((Math.random() - 0.5) * 0.06, 0.03, (Math.random() - 0.2) * 0.05), spread: 0.02, warm: true });
    for (let i = 0; i < (c === 196 ? 6 : 10); i++) this.audio.tone(900 + Math.random() * 1600, 0.04, { type: 'square', gain: 0.05, at: i * (0.05 + Math.random() * 0.12) });
  }

  releaseNote(id) {
    const i = NOTES.findIndex((n) => n.id === id);
    if (i < 0) return;
    const from = this.cup.surface(V());
    // an arc in front of the glass, spread across the window, never in front of Ella's face
    const row = Math.floor(i / 3);
    const to = V(-0.215 + (i % 3) * 0.1 + row * 0.05, row ? 1.49 : 1.58, 0.06 + (i % 2) * 0.02);
    this.notes.release(id, from, to);
    this.audio.blip(700 + i * 90);
  }

  // ── lessons ───────────────────────────────────────────────────────────────────────────────
  L_beans() {
    const C = HERO;
    return [
      { say: 'Every coffee bean starts life as the seed of a bright red fruit: the coffee cherry.', mood: 'happy', look: C, point: C,
        begin: () => { if (this.set) this.set.coasterOn = false; this.swarm.set('away', { scale: 0.7 }); this.wisps.set(0.35); this.cherry.show(C); this.cherry.split(false); this.L.cherry.show(V(C.x, C.y + 0.07, C.z), V(C.x, C.y + 0.035, C.z)); } },
      { say: 'Inside, two seeds grow face to face. That is why every coffee bean has one flat side.', mood: 'wow', look: C, point: C,
        begin: () => { this.cherry.split(true); this.L.cherry.hide(); this.L.seeds.show(V(C.x, C.y + 0.085, C.z), V(C.x, C.y + 0.05, C.z + 0.02)); this.audio.blip(880); } },
      { say: 'Most coffee comes from two species. Arabica is oval, with a wavy S-shaped crease: sweeter, brighter, more aromatic.', mood: 'happy', look: () => this.heroA.pos, point: () => this.heroA.pos,
        begin: () => { this.cherry.show(null, false); this.L.seeds.hide(); this.heroA.setKind('arabica'); this.heroA.setRoast(0.72); this.heroA.show(V(C.x - 0.05, C.y, C.z)); this.L.arabica.show(V(C.x - 0.05, C.y + 0.07, C.z), V(C.x - 0.05, C.y + 0.03, C.z)); } },
      { say: 'Robusta is smaller and rounder, with a straight crease. Bolder, more bitter, and nearly twice the caffeine.', mood: 'focus', look: () => this.heroB.pos, point: () => this.heroB.pos,
        begin: () => { this.heroB.setRoast(0.72); this.heroB.show(V(C.x + 0.07, C.y - 0.01, C.z)); this.L.robusta.show(V(C.x + 0.07, C.y - 0.085, C.z + 0.01), V(C.x + 0.07, C.y - 0.04, C.z)); } },
      { say: 'Coffee grows in the bean belt, around the equator. The higher it grows, the slower it ripens, and the more flavour it packs.', mood: 'happy', present: true,
        begin: () => { this.heroA.show(null, false); this.heroB.show(null, false); this.L.arabica.hide(); this.L.robusta.hide(); this.swarm.set('gather', { center: V(-0.1, 1.52, 0.06), scale: 1 }); this.wisps.set(0.8); } },
      { say: 'Tap any floating bean, and I will tell you a coffee secret.', mood: 'wink',
        begin: () => { this.swarm.set('orbit'); this.L.fact.show(V(-0.2, 1.645, 0.06)); } },
    ];
  }

  L_roast() {
    const C = V(-0.16, 1.53, 0.045);
    const line = V(-0.02, 1.405, 0.07);
    // Ella's demo roast, until you touch the slider (or the trigger): then the bean is yours
    const ramp = (a, b) => (k) => { if (!this.userRoast) this.setTemp(lerp(a, b, k)); };
    return [
      { say: 'Fresh from the farm, coffee beans are green, dense and grassy. Roasting is where the flavour is born.', mood: 'happy', look: C, point: C,
        begin: () => {
          this.wisps.set(0.25);
          if (this.set) this.set.coasterOn = false;
          this.swarm.set('line', { center: line, n: 6, scale: 0.85 });
          this.swarm.lineRoast(true);
          ROAST_STAGES.forEach((s, i) => this.stageLabels[i].show(V(line.x + (i - 2.5) * 0.075, line.y + 0.036, line.z)));
          this.heroA.setKind('arabica'); this.heroA.show(C); this.setTemp(20);
          this.hud?.controls('roast');
        } },
      { say: 'As they heat up, the beans dry out and turn yellow, smelling of toast and hay.', look: C, point: C, tick: ramp(20, 160), mood: 'focus' },
      { say: 'From about one fifty degrees, sugars and amino acids brown together. That is the Maillard reaction, building hundreds of flavours.', look: C, tick: ramp(160, 192), mood: 'happy' },
      { say: 'Listen! First crack, at about one ninety six. Steam and carbon dioxide burst the bean open, like popcorn.', look: C, point: C, tick: ramp(192, 204), mood: 'wow' },
      { say: 'Stop here for a light roast: bright and fruity. Keep going for medium: caramel and toasted nuts.', look: C, tick: ramp(204, 216), mood: 'happy' },
      { say: 'Second crack, near two twenty four. Oils rise to the surface: a dark roast, bold and smoky.', look: C, point: C, tick: ramp(216, 232), mood: 'wow' },
      { say: 'By now the bean has swollen to nearly twice its size, and lost about fifteen percent of its weight, mostly water.', look: C, mood: 'focus' },
      { say: 'Your turn. Drag the roast slider and roast your own bean.', mood: 'wink', present: true },
    ];
  }

  L_espresso() {
    const cupP = SPOT.clone();
    const pfP = V(SPOT.x, CUP_TOP() + 0.05, SPOT.z);
    let tShot = 0;
    const shot = (k) => {
      const c = this.cup;
      c.fill = 0.48 * smooth(k);
      c.crema = clamp(k * 1.6, 0, 1);
      tShot = 27 * k;
      this.readout = [{ k: 'Pressure', v: 9, u: 'bar' }, { k: 'Time', v: tShot.toFixed(0), u: 's' }, { k: 'Out', v: Math.round(36 * k), u: 'g' }];
      this.hud?.readout(this.readout);
      const surf = c.surface(this._v);
      for (let i = 0; i < 2; i++) this.shots[i].set(this.pf.spoutWorld(i, this._w), V(surf.x + (i - 0.5) * 0.008, surf.y, surf.z), k < 0.97);
      if (Math.random() < 0.15) this.audio.noiseBurst(0.3, { type: 'lowpass', freq: 420, gain: 0.03 });
    };
    return [
      { say: "Let's pull an espresso. Hot water, about ninety three degrees, is pushed through finely ground coffee.", mood: 'happy', look: cupP, point: pfP,
        begin: () => {
          this.swarm.set('away', { scale: 0.6 }); this.wisps.set(0.2);
          this.cup.reset(); this.cup.show(cupP); this.pf.show(pfP); this.hot = true;
          this.readout = [{ k: 'Water', v: 93, u: '°C' }, { k: 'Dose', v: 18, u: 'g' }, { k: 'Pressure', v: 0, u: 'bar' }];
          this.hud?.readout(this.readout); this.hud?.controls('espresso');
        } },
      { say: 'Nine bars of pressure. That is nine times the air pressure around us right now.', mood: 'focus', look: pfP,
        tick: (k) => { this.readout[2].v = Math.round(9 * smooth(k)); this.hud?.readout(this.readout); },
        begin: () => this.audio.pump(3) },
      { say: 'A classic double: eighteen grams of coffee in, about thirty six grams out, in twenty five to thirty seconds.', mood: 'focus', look: cupP, dur: 9, tick: shot,
        begin: () => this.audio.pump(8.5), end: () => this.shots.forEach((s) => s.set(null, null, false)) },
      { say: 'See the golden foam? That is crema: tiny bubbles of carbon dioxide wrapped in coffee oils.', mood: 'wow', look: () => this.cup.surface(V()), point: () => this.cup.surface(V()),
        begin: () => { this.pf.show(null, false); this.L.crema.show(V(SPOT.x + 0.01, CUP_TOP() + 0.06, SPOT.z + 0.03), V(SPOT.x, CUP_TOP() - 0.012, SPOT.z + 0.02)); } },
      { say: 'Too fast tastes sour. Too slow tastes bitter. Baristas tune the grind until it is just right.', mood: 'happy', present: true, begin: () => this.L.crema.hide() },
    ];
  }

  L_milk() {
    const P = this.pitcher;
    const home = SPOT.clone();
    let hissT = 0;
    const hiss = (dt, rate) => { hissT -= dt; if (hissT <= 0) { hissT = 0.9; this.audio.noiseBurst(1.0, { type: 'highpass', freq: rate, gain: 0.07, attack: 0.1, release: 0.2 }); } };
    const puff = () => { if (Math.random() < 0.5) this.steam.emit(P.surface(this._v), { size: 0.008, grow: 0.04, life: 2, vel: V(0, 0.04, 0.008), spread: 0.02 }); };
    const temp = (a, b) => (k) => { P.temp = lerp(a, b, k); this.readout = [{ k: 'Milk', v: Math.round(P.temp), u: '°C' }, { k: 'Phase', v: this.milkPhase, u: '' }, { k: 'Volume', v: '+' + Math.round((P.level + P.foamH - 0.42) / 0.42 * 100), u: '%' }]; this.hud?.readout(this.readout); };
    return [
      { say: 'Now, milk. Start cold, about four degrees. Cold milk gives you more time to build a silky texture.', mood: 'happy', look: home, point: home,
        begin: () => {
          this.swarm.set('away', { scale: 0.6 }); this.wisps.set(0.2);
          P.reset(); P.show(home); this.milkPhase = 'Cold'; temp(4, 4)(0); this.hud?.controls('milk');
        } },
      { say: 'First, stretching. The steam wand sits just under the surface, sipping in air with a gentle hiss, like tearing paper.', mood: 'focus', look: () => P.surface(V()), dur: 7.5,
        begin: () => { P.twand = 1; P.wandDepth = 0; P.spinV = 3; this.milkPhase = 'Stretch'; },
        tick: (k, dt) => { P.foamH = 0.15 * smooth(k); P.bubSize = 1; temp(4, 35)(k); hiss(dt, 3800); puff(); } },
      { say: 'Milk proteins wrap around every air bubble and hold it, like tiny balloons.', mood: 'wow', look: () => P.surface(V()), point: () => P.surface(V()),
        begin: () => this.L.foam.show(V(home.x, home.y + 0.165, home.z + 0.05), V(home.x - 0.01, home.y + 0.075, home.z + 0.02)),
        tick: (k, dt) => { temp(35, 40)(k); hiss(dt, 3200); puff(); } },
      { say: 'Then I sink the tip and spin a whirlpool. It folds big bubbles into microfoam, smooth and glossy, like wet paint.', mood: 'focus', look: () => P.surface(V()), dur: 7.5,
        begin: () => { P.wandDepth = 1; P.spinV = 10; this.milkPhase = 'Texture'; this.L.foam.hide(); },
        tick: (k, dt) => { P.bubSize = lerp(1, 0.12, smooth(k)); P.level = lerp(0.42, 0.47, k); temp(40, 62)(k); hiss(dt, 1600); puff(); } },
      { say: 'Stop at fifty five to sixty five degrees: that is where milk tastes sweetest. Past seventy, it starts to taste scorched.', mood: 'happy', look: () => P.surface(V()),
        begin: () => { P.twand = 0; P.spinV = 2; this.milkPhase = 'Done'; temp(62, 62)(1); },
        // lift the jug up and to the side, ready to pour into the cup that will sit on the coaster
        tick: (k) => { P.pos.lerpVectors(home, V(home.x + 0.1, home.y + 0.1, home.z - 0.02), smooth(seg(k, 0.4, 1))); P.tyaw = 0; P.tpitch = 0.12; } },
      { say: 'Now pour it into the espresso, close and steady, and finish with a heart.', mood: 'love', look: () => this.cup.surface(V()), dur: 8,
        begin: () => {
          this.cup.reset(); this.cup.fill = 0.4; this.cup.crema = 1; this.cup.artKind = 'heart'; this.cup.show(SPOT); this.hot = true;
          P.ttilt = 0; P.tyaw = 0; P.tpitch = 0.12;
        },
        tick: (k) => {
          // the pitcher lifts beside the cup, tips its spout over the centre, and pours
          const surf = this.cup.surface(V());
          const lift = smooth(seg(k, 0, 0.18));
          P.ttilt = lerp(0, 1.15, smooth(seg(k, 0.12, 0.35))) * (1 - smooth(seg(k, 0.9, 1)));
          const sp = P.spoutWorld(this._v);
          const want = this._w.set(surf.x, surf.y + 0.045 - smooth(seg(k, 0.35, 0.6)) * 0.02 + smooth(seg(k, 0.75, 0.9)) * 0.03, surf.z);
          P.pos.x += (want.x - sp.x) * 0.25 * lift; P.pos.y += (want.y - sp.y) * 0.25 * lift; P.pos.z += (want.z - sp.z) * 0.25 * lift;
          const pouring = k > 0.3 && k < 0.92;
          this.milkStream.set(P.spoutWorld(V()), surf, pouring);
          if (pouring) { this.cup.milkFill = 0.42 * seg(k, 0.3, 0.92); this.cup.art = seg(k, 0.4, 0.92); P.level = lerp(0.47, 0.12, seg(k, 0.3, 0.92)); P.foamH = lerp(0.15, 0.04, seg(k, 0.3, 0.92)); }
        },
        end: () => { this.milkStream.set(null, null, false); } },
      { say: 'That is latte art. Tap Steam milk to watch it again.', mood: 'happy', present: true,
        begin: () => { P.show(null, false); P.ttilt = 0; P.tyaw = 0.5; P.tpitch = 0.32; } },
    ];
  }

  L_aroma() {
    const cupP = SPOT.clone();
    const rel = (ids) => () => ids.forEach((id, j) => this.releaseNoteLater(id, j * 0.8));
    return [
      { say: 'Smell this. Roasted coffee holds more than eight hundred aroma compounds.', mood: 'love', look: () => this.cup.surface(V()), point: () => this.cup.surface(V()),
        begin: () => {
          this.swarm.set('away', { scale: 0.6 }); this.wisps.set(0.15);
          this.cup.reset(); this.cup.fill = 0.55; this.cup.crema = 1; this.cup.show(cupP); this.hot = true;
          this.aroma.set(1, 'rise', this.cup.surface(V()), 0);
          this.hud?.controls('aroma');
        } },
      { say: 'Most of what you taste is really smell. Aromas reach your nose from the cup, and from the back of your mouth as you sip.', mood: 'happy', present: true },
      { say: 'Medium roasts smell of chocolate, caramel and toasted nuts.', mood: 'happy', look: V(-0.17, 1.58, 0.08), begin: rel(['chocolate', 'caramel', 'hazelnut']) },
      { say: 'Light roasts from the highlands can burst with citrus, berries, even jasmine.', mood: 'wow', look: V(-0.17, 1.61, 0.08), begin: rel(['citrus', 'berry', 'jasmine']) },
      { say: 'Lean in and breathe. The steam is drifting right out to you.', mood: 'love', dur: 6, begin: () => { this.breatheT = 6; } },
      { say: 'Ground coffee starts losing its aroma within minutes. That is why we grind right before brewing.', mood: 'focus', present: true,
        end: () => this.aroma.set(0.5, 'rise', this.cup.surface(V()), 0) },
    ];
  }

  /** Release a note after `delay` seconds of show time (deterministic: counted in update). */
  releaseNoteLater(id, delay) {
    (this.pendingNotes || (this.pendingNotes = [])).push({ id, at: this.clock + delay });
  }
}

// The roast line-up: six beans, each its own roast colour (instance colours over a white material).
BeanSwarm.prototype.lineRoast = function (on) {
  const c = new THREE.Color();
  if (on) {
    this.savedColor = this.savedColor || this.mat.color.clone();
    this.mat.color.set(0xffffff); this.mat.roughness = 0.5; this.mat.clearcoat = 0.4;
    for (let i = 0; i < this.count; i++) this.mesh.setColorAt(i, i < ROAST_STAGES.length ? roastColor(ROAST_STAGES[i].r, c) : c.setScalar(0.25));
  } else if (this.savedColor) {
    this.setRoast(0.62);
    for (let i = 0; i < this.count; i++) this.mesh.setColorAt(i, c.setScalar(0.85 + ((i * 37) % 30) / 100));
    this.savedColor = null;
  }
  this.mesh.instanceColor.needsUpdate = true;
};
