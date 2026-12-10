// Hand cursor: lets tracked (Ultraleap) hands use the page's own controls — the lesson rail, each
// lesson's buttons, the roast slider, the start button — which a hand otherwise cannot click.
//
// Each tracked hand gets a ring on screen. The virtual hand's box (BOX, the life-size window) is
// mapped onto the whole browser window, so the edges (rail on the left, buttons at the bottom) are
// in reach. Hover a control for a moment and pinch to press it; pinch on the roast slider and slide
// to drag it. While a hand hovers a control, `hand.ui` is true and the scene ignores its pinch (no
// bean pick, no pour), so a press never does two things.

import { BOX } from './input.js';
import { clamp } from './util.js';

const PICK = 'button, input[type=range], select, .lesson';
const DWELL = 0.18; // seconds over a control before a pinch counts (no accidental presses)

export class HandCursor {
  constructor({ input, onPress }) {
    this.input = input; this.onPress = onPress || (() => {});
    this.c = {};
    for (const k of ['L', 'R']) {
      const el = document.createElement('div');
      el.className = 'hcur';
      document.body.appendChild(el);
      this.c[k] = { el, x: 0, y: 0, hot: null, dwell: 0, drag: null, flash: 0 };
    }
  }

  update(dt) {
    const W = innerWidth, H = innerHeight;
    for (const k of ['L', 'R']) {
      const h = this.input.hands[k], c = this.c[k];
      const on = h.active && h.src === 'hand';
      if (!on) { this.release(c); h.ui = false; c.el.style.opacity = 0; this.hover(c, null); continue; }
      // the hand's place in the box, onto the whole window (a little overscan so edges are easy)
      const u = (h.p.x - BOX.x0) / (BOX.x1 - BOX.x0), v = (BOX.y1 - h.p.y) / (BOX.y1 - BOX.y0);
      const tx = clamp((u - 0.5) * 1.08 + 0.5, 0, 1) * W, ty = clamp((v - 0.5) * 1.08 + 0.5, 0, 1) * H;
      const e = c.x || c.y ? 1 - Math.exp(-dt * 22) : 1; // light smoothing against tracking jitter
      c.x += (tx - c.x) * e; c.y += (ty - c.y) * e;
      if (c.drag) { this.slide(c); h.ui = true; if (!h.pinch) this.release(c); }
      else {
        const t = document.elementFromPoint(c.x, c.y)?.closest(PICK) || null;
        if (t !== c.hot) { c.dwell = 0; this.hover(c, t); }
        else if (t) c.dwell += dt;
        h.ui = !!t;
        if (t && h.pinchEdge && c.dwell >= DWELL) this.press(c, t);
      }
      c.flash = Math.max(0, c.flash - dt * 4);
      const s = (c.hot || c.drag ? 1 : 0.7) * (h.pinch ? 0.75 : 1) * (1 + c.flash * 0.6);
      c.el.style.opacity = c.hot || c.drag ? 1 : 0.45;
      c.el.classList.toggle('hot', !!(c.hot || c.drag));
      c.el.style.transform = `translate(${c.x}px, ${c.y}px) translate(-50%, -50%) scale(${s})`;
    }
  }

  hover(c, t) {
    if (c.hot && c.hot !== t) c.hot.classList.remove('hhover');
    c.hot = t;
    if (t) t.classList.add('hhover');
  }

  press(c, t) {
    c.flash = 1;
    this.onPress();
    if (t.matches('input[type=range]')) { c.drag = t; t.classList.add('hhover'); this.slide(c); return; }
    t.click();
  }

  slide(c) {
    const t = c.drag, r = t.getBoundingClientRect();
    const k = clamp((c.x - r.left) / r.width, 0, 1);
    const min = +t.min || 0, max = +t.max || 100, step = +t.step || 1;
    t.value = Math.round((min + k * (max - min)) / step) * step;
    t.dispatchEvent(new Event('input', { bubbles: true }));
  }

  release(c) { if (c.drag) { c.drag.classList.remove('hhover'); c.drag = null; } }
}
