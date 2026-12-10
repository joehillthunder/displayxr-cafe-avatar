// Boot: stage (life-size display rig), café set, Ella, the lesson director, HUD, pointer and keys.
//
// Input: Ultraleap hands (DisplayXR hand API), an Xbox controller, mouse/touch; see js/input.js.
// URL params: ?auto (attract: lessons loop by themselves), ?lesson=beans|roast|espresso|milk|aroma,
// ?mono (force 2D), ?quality=high|medium|low, ?framing=life|fit, ?screen=27 (panel inches, used
// until the 3D display reports its real size), ?mute (subtitles only), ?noassets (procedural Ella),
// ?skip=sec (fast-forward), ?kiosk (no intro card, no toolbar), ?depth=0..1.4

import * as THREE from 'three';
import { Stage } from './stage.js';
import { buildSet, ENV } from './set.js';
import { Ella } from './ella.js';
import { EllaSkin } from './ellaskin.js';
import { loadModel, dress } from './assets.js';
import { Director, LESSONS } from './lessons.js';
import { ROAST_STAGES } from './beans.js';
import { NOTES } from './props.js';
import { Audio, Voice } from './audio.js';
import { Input, HandViz } from './input.js';
import { HandCursor } from './handcursor.js';
import { PadGuide } from './padguide.js';
import { Juggle } from './juggle.js';
import { Barista, ORDERS } from './barista.js';

const P = new URLSearchParams(location.search);
const HEAD_SCALE = 0.7; // Tripo Ella scaled so her helmet is ~0.27 m wide
const EYE_Y = 1.5; // her eyes, world metres (the rig's centre height)
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ── HUD ──
let focusIx = 0; // the lesson the controller highlights on the rail
let padGuide = null; // the controller legend (js/padguide.js), made once the director exists
const hud = {
  subT: 0,
  fact(text, sec = 8) { $('fact-text').textContent = text; $('fact').classList.remove('off'); this.factT = sec; },
  subtitle(text) { $('sub-text').textContent = text; $('subtitle').classList.remove('off'); this.subT = 1.6 + text.length * 0.066; },
  toast(text) {
    const el = document.createElement('div'); el.className = 'toast'; el.textContent = text;
    $('toasts').prepend(el);
    setTimeout(() => el.classList.add('out'), 2600); setTimeout(() => el.remove(), 3200);
  },
  lesson(id) {
    document.body.dataset.lesson = id || '';
    document.querySelectorAll('.lesson').forEach((b) => b.classList.toggle('on', b.dataset.id === id));
    const L = LESSONS.find((l) => l.id === id);
    if (L) { focusIx = LESSONS.indexOf(L); this.focus(focusIx); } // the controller highlight follows the lesson playing
    $('ltitle').textContent = L ? `${L.icon} ${L.title}` : '';
    if (!id) this.controls(null);
  },
  inputChip(text, src) { const el = $('inchip'); el.textContent = text || ''; el.classList.toggle('off', !text); el.title = src ? `Driving the hands: ${src}` : 'Input'; },
  focus(ix) { document.querySelectorAll('.lesson').forEach((b, i) => b.classList.toggle('focus', i === ix)); },
  lessonDone(id) { document.querySelector(`.lesson[data-id="${id}"]`)?.classList.add('done'); },
  readout(rows, { slider } = {}) {
    const el = $('readout');
    if (!rows) { el.classList.add('off'); return; }
    el.classList.remove('off');
    el.innerHTML = rows.map((r) => `<div><small>${esc(r.k)}</small><b>${esc(r.v)}<i>${esc(r.u)}</i></b></div>`).join('');
    const rr = $('rng-roast');
    if (slider != null && rr && document.activeElement !== rr) rr.value = slider;
  },
  controls(id) {
    const C = {
      beans: [['arabica', '🫘 Arabica'], ['robusta', '🟤 Robusta'], ['cherry', '🍒 Split a cherry'], ['shower', '✨ Bean shower']],
      roast: 'slider',
      espresso: [['shot', '☕ Pull another shot']],
      milk: [['steam', '🥛 Steam milk again']],
      aroma: [['breathe', '♨️ Breathe in'], ...NOTES.map((n) => ['note:' + n.id, n.name])],
      juggle: [['juggle', '🔄 Restart'], ['recenter', '✋ Re-centre hands'], ['stopjuggle', '⏹ Stop']],
      barista: [['bnext', '▶ Next / Serve'], ...Object.entries(ORDERS).map(([k, o]) => ['border:' + k, o.name]), ['recenter', '✋ Re-centre'], ['stopjuggle', '⏹ Stop']],
    }[id];
    const box = $('controls');
    if (padGuide) padGuide.ctlIx = -1; // a new set of buttons: the controller highlight starts over
    if (!C) { box.innerHTML = ''; box.classList.add('off'); return; }
    box.classList.remove('off');
    if (C === 'slider') {
      box.innerHTML = `<label class="roast">🔥 Roast <span>Green</span><input id="rng-roast" type="range" min="20" max="240" step="1" value="20"><span>French</span></label>`;
      $('rng-roast').oninput = (e) => director.roastBy(parseFloat(e.target.value));
      return;
    }
    box.innerHTML = C.map(([a, t]) => `<button class="ctl" data-a="${a}">${esc(t)}</button>`).join('');
    box.querySelectorAll('.ctl').forEach((b) => (b.onclick = () => { start(); const [a, arg] = b.dataset.a.split(':'); ctlAction(a, arg); }));
  },
};

// ── stage, set, Ella ──
const quality = P.get('quality') || localStorage.getItem('cafe.quality') || 'high';
const stage = new Stage($('scene'), { screenInches: parseFloat(P.get('screen')) || 27, framing: P.get('framing') || localStorage.getItem('cafe.framing') || 'auto' });
stage.post = quality === 'low' ? null : { enabled: true, samples: quality === 'high' ? 4 : 0, strength: 0.35, radius: 0.55, threshold: 1.0, grade: quality === 'high' };
stage.maxEyeW = quality === 'low' ? 1600 : quality === 'medium' ? 2048 : 2560;
stage.sizeToCanvas();
const set = buildSet(stage, quality);
const ella = new Ella(stage.scene);
ella.x = ella.tx = 0.17;
const audio = new Audio();
const voice = new Voice();
const director = new Director({ stage, ella, audio, voice, hud, quality });
director.auto = P.has('auto');
director.set = set;
const input = new Input({ stage, hud, onAction: (a) => padAction(a) });
const juggle = new Juggle(stage.scene, { audio, input, onEvent: (ev, n) => director.onJuggle(ev, n) });
const handViz = new HandViz(stage.scene);
const handCursor = new HandCursor({ input, onPress: () => { start(); audio.blip?.(700); } });
director.input = input; director.juggle = juggle;
const barista = (director.barista = new Barista(director));
padGuide = new PadGuide({ input, director, juggle, barista });
let padPressed = false;
// the room environment is a bright studio: scale every material's reflections once
const seen = new Set();
stage.scene.traverse((o) => { for (const m of [].concat(o.material || [])) if (!seen.has(m)) { seen.add(m); m.envMapIntensity = (m.envMapIntensity ?? 1) * ENV; } });
window.cafe = { stage, ella, director, audio, voice, set, input, juggle, barista, hc: handCursor };

// Ella's Tripo body (shared with the robot-barista demo); the procedural Ella stays if it fails
const ready = (async () => {
  if (P.has('noassets')) return;
  const m = await loadModel('ella');
  if (!m) return;
  dress(m, ENV);
  // LIFE SIZE: the Tripo body has a big cartoon helmet, so scale it by the head (a 27 cm wide helmet,
  // like a real motorcycle helmet) rather than by height, then hover her so her eyes are at eye level
  const skin = new EllaSkin(ella, m, { shoulderY: 1.38 * HEAD_SCALE });
  if (!ella.useSkin(skin)) { m.parent?.remove(m); return; }
  ella.baseY = EYE_Y - skin.headY - 0.06;
  // line the procedural frames (waist, head) up with the smaller body: hand rest poses and the look-at
  // maths are measured from them
  const rootInv = new THREE.Matrix4().copy(ella.root.matrixWorld).invert();
  const hipsY = skin.b.hips.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInv).y;
  ella.waist.position.y = hipsY;
  ella.head.position.y = skin.headY - hipsY;
  console.info(`[cafe] Ella skin: head bone y ${skin.headY.toFixed(3)}, hover ${ella.baseY.toFixed(3)}`);
})();
window.cafe.ready = ready;

// ── lesson bar ──
$('lessons').innerHTML = LESSONS.map((l, i) => `<button class="lesson${l.game ? ' game' : ''}" data-id="${l.id}"><span>${l.icon}</span><b>${l.name}</b><kbd>${i + 1}</kbd></button>`).join('');
document.querySelectorAll('.lesson').forEach((b) => (b.onclick = () => { start(); director.play(b.dataset.id); }));

// ── toolbar ──
const actions = {
  voice() {
    voice.enabled = !voice.enabled; if (!voice.enabled) voice.stop();
    $('b-voice').classList.toggle('on', voice.enabled); $('b-voice').textContent = voice.enabled ? '🔊' : '🔇';
    hud.toast(voice.enabled ? 'Ella speaks out loud' : 'Subtitles only');
  },
  framing() {
    const next = stage.mode === 'life' ? 'fit' : 'life';
    stage.setFraming(next); localStorage.setItem('cafe.framing', next);
    frameLabel();
    hud.toast(next === 'life' ? `Life size: 1 m in the scene = 1 m in front of you (${(stage.physH * 100).toFixed(1)} cm tall window)` : 'Fit: the 27" composition scaled to this screen');
  },
  hud() { document.body.classList.toggle('nohud'); },
  async stereo() { const ok = await stage.setStereo(!stage.stereo); if (!ok) hud.toast('3D needs the DisplayXR browser and a 3D display'); },
  pause() { director.paused = !director.paused; hud.toast(director.paused ? '⏸ Paused' : '▶ Running'); },
  auto() { director.auto = !director.auto; $('b-auto').classList.toggle('on', director.auto); hud.toast(director.auto ? 'Attract mode: lessons loop by themselves' : 'Attract mode off'); },
};
function frameLabel() { $('b-frame').textContent = stage.mode === 'life' ? '1:1 Life size' : '⤢ Fit'; }
stage.onResize = () => frameLabel();
$('b-voice').onclick = actions.voice;
$('b-frame').onclick = actions.framing;
$('b-hud').onclick = actions.hud;
$('b-3d').onclick = actions.stereo;
$('b-auto').onclick = actions.auto;
$('b-hi').onclick = () => { start(); director.greet(); };
$('sel-quality').value = quality;
$('sel-quality').onchange = (e) => { localStorage.setItem('cafe.quality', e.target.value); location.reload(); };
frameLabel();

function ctlAction(a, arg) {
  if (a === 'juggle') director.startJuggle();
  else if (a === 'recenter') { input.recenter(); hud.toast(input.calibrated ? '✋ Hands re-centred' : 'No hands tracked'); }
  else if (a === 'bnext') barista.advance();
  else if (a === 'border') { if (barista.active) barista.newOrder(arg); else director.startBarista(arg); }
  else if (a === 'stopjuggle') { director.clear(); director.lesson = null; hud.lesson(null); }
  else director.action(a, arg);
}

// ── Xbox controller ──
function padAction(a) {
  start();
  padPressed = true;
  const n = LESSONS.length;
  switch (a) {
    case 'pad:UP': focusIx = (focusIx + n - 1) % n; hud.focus(focusIx); audio.blip(560); break;
    case 'pad:DOWN': focusIx = (focusIx + 1) % n; hud.focus(focusIx); audio.blip(620); break;
    case 'pad:A': if (padGuide.press()) break; if (barista.active) barista.advance(); else { hud.focus(focusIx); director.play(LESSONS[focusIx].id); } break;
    case 'pad:LB': case 'pad:RB': {
      const cur = Math.max(0, LESSONS.findIndex((l) => l.id === director.lesson));
      focusIx = (cur + (a === 'pad:RB' ? 1 : n - 1)) % n; hud.focus(focusIx); director.play(LESSONS[focusIx].id); break;
    }
    case 'pad:B': director.clear(); director.lesson = null; hud.lesson(null); break;
    case 'pad:X': if (barista.active) barista.newOrder(); else director.action('shower'); break;
    case 'pad:Y': if (juggle.active) { director.clear(); director.lesson = null; hud.lesson(null); } else director.startJuggle(); break;
    case 'pad:MENU': director.greet(); break;
    case 'pad:VIEW': actions.voice(); break;
    case 'pad:LEFT': case 'pad:RIGHT': if (padGuide.step(a === 'pad:RIGHT' ? 1 : -1)) audio.blip(a === 'pad:RIGHT' ? 660 : 600); break;
  }
}
/** Analog triggers: RT roasts the bean in the Roast lesson, and breathes in during Aroma. */
let rtWas = 0;
function padAnalog() {
  const rt = input.pad ? input.rt || 0 : 0;
  if (director.lesson === 'roast' && rt > 0.04 && Math.abs(rt - rtWas) > 0.004) director.roastBy(20 + 220 * rt);
  if (director.lesson === 'aroma' && rt > 0.6 && rtWas <= 0.6) director.action('breathe');
  rtWas = rt;
}

let started = false;
function start() {
  audio.start();
  $('intro').classList.add('hidden');
  if (started) return;
  started = true;
  voice.enabled = !P.has('mute');
  $('b-voice').classList.toggle('on', voice.enabled); $('b-voice').textContent = voice.enabled ? '🔊' : '🔇';
  if (!director.lesson && !P.has('lesson')) director.greet();
}
$('b-start').onclick = start;
$('intro').onclick = (e) => { if (e.target === $('intro')) start(); };

// ── pointer: tap a floating bean, or Ella ──
const ray = new THREE.Raycaster();
ray.layers.enable(0);
stage.canvas.addEventListener('pointerdown', (e) => {
  start();
  const b = stage.canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -(((e.clientY - b.top) / b.height) * 2 - 1));
  const cam = stage.pickCamera;
  cam.updateMatrixWorld?.();
  ray.setFromCamera(ndc, cam);
  const i = director.swarm.pick(ray);
  if (i >= 0) { director.tapBean(i); return; }
  if (ray.intersectObject(ella.root, true).length && !director.steps.length) director.greet();
});

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  const k = e.key.toLowerCase();
  if (k === 'enter' || k === 'escape') { start(); return; }
  audio.start();
  if (/^[1-7]$/.test(k)) { start(); director.play(LESSONS[+k - 1].id); }
  else if (k === 'j') { start(); director.play('juggle'); }
  else if (k === 'g') { start(); director.play('barista'); }
  else if (k === 'enter' && barista.active) barista.advance();
  else if (k === 'w') { start(); director.greet(); }
  else if (k === 'v') actions.voice();
  else if (k === 'z') actions.framing();
  else if (k === 'h') actions.hud();
  else if (k === 'a') actions.auto();
  else if (k === 'b') { start(); director.action('shower'); }
  else if (k === ' ') { e.preventDefault(); actions.pause(); }
});

// ── URL params ──
if (P.has('kiosk')) document.body.classList.add('kiosk');
if (P.has('auto') || P.has('kiosk')) { $('intro').classList.add('hidden'); $('b-auto').classList.toggle('on', director.auto); }
if (P.has('depth')) stage.setDepth(parseFloat(P.get('depth')));
if (P.has('lesson')) { $('intro').classList.add('hidden'); director.play(P.get('lesson')); }
if (P.has('skip')) director.simulate(parseFloat(P.get('skip')));

stage.onTick = (dt) => {
  input.update(dt);
  handCursor.update(dt); // before the director: a hand on a control doesn't also pick a bean or pour
  padGuide.update(dt, padPressed); padPressed = false;
  padAnalog();
  director.update(dt);
  handViz.update(dt, input, { bowl: juggle.active, hidden: barista.active });
  set.update(director.clock, dt);
  if (hud.subT > 0) { hud.subT -= dt; if (hud.subT <= 0) $('subtitle').classList.add('off'); }
  if (hud.factT > 0) { hud.factT -= dt; if (hud.factT <= 0) $('fact').classList.add('off'); }
};

(async () => {
  if (P.has('mono')) stage.monoLoop();
  else {
    const r = await stage.start();
    input.start();
    $('mode').textContent = r.woven ? '3D' : '2D';
    stage.onModeChange = (on) => { $('mode').textContent = on ? '3D' : '2D'; };
    r.firstWoven?.then?.((w) => console.info('[cafe] firstWoven', JSON.stringify(w)));
  }
  await ready;
  $('loading').classList.add('hidden');
})().catch((e) => {
  console.error(e);
  $('loading').textContent = 'Failed to start: ' + e.message;
});
void ROAST_STAGES;
