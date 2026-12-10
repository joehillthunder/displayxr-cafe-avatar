// Controller guide: an on-screen legend of the Xbox controller's buttons for whatever is on screen
// (lesson menu, Roast, Aroma, juggling, the barista game), with Xbox-coloured button glyphs and a
// one-line tip. It shows while the controller is the input in use, big for a few seconds the first
// time, then compact; it hides when hands or the mouse take over.
//
// It also owns the D-pad LEFT/RIGHT "control focus": the lesson's own buttons along the bottom
// (Arabica, Pull a shot, the aroma notes, the barista orders...) get a highlight, and A presses the
// highlighted one. The focus lapses after a few seconds, so A goes back to its normal job.

const G = (k) => `<span class="pg g-${k.toLowerCase()}">${k}</span>`;
const PILL = (k) => `<span class="pg pill">${k}</span>`;
const STICK = (k) => `<span class="pg stick">${k}</span>`;
const DPAD = (d) => `<span class="pg dpad">${d}</span>`;

export class PadGuide {
  constructor({ input, director, juggle, barista }) {
    Object.assign(this, { input, director, juggle, barista });
    this.el = document.getElementById('padguide');
    this.key = ''; this.bigT = 0; this.seen = false; this.lastPadT = -99;
    this.ctlIx = -1; this.ctlT = 0;
  }

  /** The bottom-bar controls of the current lesson, in order. */
  controls() { return [...document.querySelectorAll('#controls:not(.off) .ctl, #controls:not(.off) #rng-roast')]; }

  /** D-pad left/right: move the highlight along the lesson's buttons. */
  step(dir) {
    const cs = this.controls();
    if (!cs.length) return false;
    this.ctlIx = this.ctlIx < 0 ? (dir > 0 ? 0 : cs.length - 1) : (this.ctlIx + dir + cs.length) % cs.length;
    this.ctlT = 6;
    this.paint(cs);
    return true;
  }

  /** A: press the highlighted control, if any. Returns true when it took the press. */
  press() {
    const cs = this.controls();
    if (this.ctlT <= 0 || this.ctlIx < 0 || !cs[this.ctlIx]) return false;
    const c = cs[this.ctlIx];
    if (c.id === 'rng-roast') { this.ctlT = 6; return true; } // the slider: RT roasts it
    c.click();
    this.ctlT = 2.5; // keep the highlight a moment (press again for another note), then lapse
    return true;
  }

  paint(cs = this.controls()) {
    cs.forEach((c, i) => c.classList.toggle('pfocus', this.ctlT > 0 && i === this.ctlIx));
  }

  context() {
    const d = this.director;
    if (this.barista.active) return 'barista';
    if (this.juggle.active) return 'juggle';
    if (d.lesson === 'roast') return 'roast';
    if (d.lesson === 'aroma') return 'aroma';
    if (d.lesson && d.lesson !== 'hello' && d.lesson !== 'fact') return 'lesson';
    return 'menu';
  }

  rows(ctx) {
    const nav = [[DPAD('▲▼'), 'Choose a lesson'], [G('A'), 'Play it'], [PILL('LB') + PILL('RB'), 'Previous / next lesson']];
    const ctl = this.controls().length ? [[DPAD('◀▶') + G('A'), 'Lesson buttons along the bottom']] : [];
    const tail = [[G('X'), 'Bean shower'], [G('Y'), 'Juggle beans'], [G('B'), 'Stop'], [PILL('☰'), 'Say hi to Ella']];
    switch (ctx) {
      case 'barista': return {
        tip: this.barista.phase === 'shot' ? 'Hold the jug over the cup and squeeze RT to pour the espresso.'
          : 'Milk: pour from high up. Foam: come down low and close. Aim for the middle for a heart!',
        rows: [[STICK('L'), 'Move the jug (spout)'], [PILL('RT'), 'Squeeze to tip and pour'], [G('A'), 'Next step / serve'],
          [G('X'), 'New order'], [DPAD('◀▶') + G('A'), 'Pick a drink'], [G('B'), 'Stop the game']] };
      case 'juggle': return {
        tip: 'Each stick moves one hand. Get under a falling bean and it bounces to the other hand.',
        rows: [[STICK('L') + STICK('R'), 'Move your two hands'], [G('Y'), 'Stop juggling'], [DPAD('◀▶') + G('A'), 'Restart / Stop'], [G('B'), 'Back to the menu']] };
      case 'roast': return {
        tip: 'Squeeze RT slowly: the further you squeeze, the hotter the roast. Listen for the cracks!',
        rows: [[PILL('RT'), 'Roast the bean'], ...nav.slice(2), ...tail.slice(2)] };
      case 'aroma': return {
        tip: 'Squeeze RT to breathe in, or pick a scent with ◀▶ and A.',
        rows: [[PILL('RT'), 'Breathe in'], [DPAD('◀▶') + G('A'), 'Release a scent'], ...nav.slice(2), ...tail.slice(2)] };
      case 'lesson': return { tip: 'Ella is teaching. Use ◀▶ and A for this lesson\'s extras.', rows: [...ctl, ...nav, ...tail] };
      default: return { tip: 'Pick a lesson, or press Y to juggle coffee beans!', rows: [...nav, ...tail] };
    }
  }

  update(dt, padPressed) {
    const I = this.input;
    if (padPressed) { this.lastPadT = I.t; if (!this.seen) { this.seen = true; this.bigT = 9; } }
    if (this.ctlT > 0) { this.ctlT -= dt; if (this.ctlT <= 0) this.paint(); }
    this.bigT = Math.max(0, this.bigT - dt);
    // shown while the controller is what's being used (it drives the hands, or a button went recently)
    const on = !!I.pad && I.source !== 'hand' && I.source !== 'mouse' || (!!I.pad && I.t - this.lastPadT < 12 && I.source !== 'hand');
    this.el.classList.toggle('off', !on);
    this.el.classList.toggle('big', on && this.bigT > 0);
    if (!on) return;
    const ctx = this.context(), { tip, rows } = this.rows(ctx);
    const key = ctx + '|' + tip + '|' + rows.length;
    if (key === this.key) return;
    this.key = key;
    this.el.innerHTML = `<h4>🎮 Controller</h4><p class="tip">${tip}</p>` +
      rows.map(([g, t]) => `<div class="row"><span class="gl">${g}</span><span>${t}</span></div>`).join('');
  }
}
