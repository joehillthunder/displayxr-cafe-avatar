// Boot: stage (life-size display rig), café set, Ella, the lesson director, HUD, pointer and keys.
//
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

const P = new URLSearchParams(location.search);
const HEAD_SCALE = 0.7; // Tripo Ella scaled so her helmet is ~0.27 m wide
const EYE_Y = 1.5; // her eyes, world metres (the rig's centre height)
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ── HUD ──
const hud = {
  subT: 0,
  subtitle(text) { $('sub-text').textContent = text; $('subtitle').classList.remove('off'); this.subT = 1.6 + text.length * 0.066; },
  toast(text) {
    const el = document.createElement('div'); el.className = 'toast'; el.textContent = text;
    $('toasts').prepend(el);
    setTimeout(() => el.classList.add('out'), 2600); setTimeout(() => el.remove(), 3200);
  },
  lesson(id) {
    document.querySelectorAll('.lesson').forEach((b) => b.classList.toggle('on', b.dataset.id === id));
    const L = LESSONS.find((l) => l.id === id);
    $('ltitle').textContent = L ? `${L.icon} ${L.title}` : '';
    if (!id) this.controls(null);
  },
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
    }[id];
    const box = $('controls');
    if (!C) { box.innerHTML = ''; box.classList.add('off'); return; }
    box.classList.remove('off');
    if (C === 'slider') {
      box.innerHTML = `<label class="roast">🔥 Roast <span>Green</span><input id="rng-roast" type="range" min="20" max="240" step="1" value="20"><span>French</span></label>`;
      $('rng-roast').oninput = (e) => { director.idleT = 0; director.setTemp(parseFloat(e.target.value)); director.heroA.show(null, true); };
      return;
    }
    box.innerHTML = C.map(([a, t]) => `<button class="ctl" data-a="${a}">${esc(t)}</button>`).join('');
    box.querySelectorAll('.ctl').forEach((b) => (b.onclick = () => { start(); const [a, arg] = b.dataset.a.split(':'); director.action(a, arg); }));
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
// the room environment is a bright studio: scale every material's reflections once
const seen = new Set();
stage.scene.traverse((o) => { for (const m of [].concat(o.material || [])) if (!seen.has(m)) { seen.add(m); m.envMapIntensity = (m.envMapIntensity ?? 1) * ENV; } });
window.cafe = { stage, ella, director, audio, voice, set };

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
$('lessons').innerHTML = LESSONS.map((l, i) => `<button class="lesson" data-id="${l.id}"><span>${l.icon}</span><b>${l.name}</b><kbd>${i + 1}</kbd></button>`).join('');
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
  if (/^[1-5]$/.test(k)) { start(); director.play(LESSONS[+k - 1].id); }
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
  director.update(dt);
  set.update(director.clock, dt);
  if (hud.subT > 0) { hud.subT -= dt; if (hud.subT <= 0) $('subtitle').classList.add('off'); }
};

(async () => {
  if (P.has('mono')) stage.monoLoop();
  else {
    const r = await stage.start();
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
