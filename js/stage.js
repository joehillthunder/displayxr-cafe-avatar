// The 3D stage, built for LIFE SIZE: a DISPLAY rig (the canvas is a window into the café) whose
// virtual display height equals the canvas's real, physical height. One world metre is then one real
// metre in front of or behind the glass, so Ella stands behind the screen at true human scale (a
// 27" 16:9 panel is 0.336 m tall: a head-and-shoulders bust, like someone behind a counter window)
// and the floating beans hang a few centimetres in front of it.
//
// Why a display rig and not a camera rig: a camera rig scales the scene to fit its frustum, so
// nothing on it has a real size. The display rig is a portal at world z = 0 (rig.z): the runtime
// hands back eye poses in the world, so Ella can look straight at the tracked viewer's eyes, and
// moving your head shows her from the side, like a real person.
//
// Comfort (Shibata zone at 0.65 m): about 0.18 m in front of the glass and 0.44 m behind it. Ella's
// face is ~0.34 m back, the café wall ~0.54 m back (dark and soft), the beans at most ~0.12 m out.
//
// Framing: 'life' (1:1, the default when the canvas is at least ~28 cm tall) or 'fit' (the 27"
// composition scaled to whatever canvas this is, for laptops and the 16" prototype). Key Z toggles.
//
// Layers: 0 world, 1 3D labels.

import * as THREE from 'three';
import { createInline3D, inline3dDisplayModesSupported } from '@displayxr/inline3d';
import { EyeCamera, displayRig } from '@displayxr/inline3d/three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { clamp } from './util.js';

/** The design window: a 27" 16:9 panel (Samsung Odyssey 3D class), metres. */
export const DESIGN = { w: 0.5977, h: 0.3362, diag: 27 };
/** Where the glass is in the world: centred in front of Ella's chest, eye height of a standing adult. */
export const RIG = new THREE.Vector3(0, 1.5, 0);
const VIEWER_M = 0.65; // nominal viewing distance, metres
const MAX_EYE_W = 2560;

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uContrast: { value: 0.18 }, uSat: { value: 1.1 }, uVignette: { value: 0.3 } },
  vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
uniform sampler2D tDiffuse; uniform float uContrast, uSat, uVignette; varying vec2 vUv;
void main() {
  vec4 t = texture2D(tDiffuse, vUv);
  vec3 c = clamp(t.rgb, 0.0, 1.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c += vec3(-0.01, 0.0, 0.02) * (1.0 - smoothstep(0.0, 0.45, l)) + vec3(0.04, 0.015, -0.03) * smoothstep(0.45, 1.0, l);
  c = mix(vec3(l), c, uSat);
  vec2 d = vUv - 0.5;
  c *= 1.0 - uVignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), t.a);
}`,
};

export class Stage {
  constructor(canvas, { screenInches = DESIGN.diag, framing = 'auto' } = {}) {
    this.canvas = canvas;
    this.woven = false;
    this.stereo = true;
    this.depth = 1; // display-rig ipdFactor: 1 = true geometry
    this.framing = framing;
    this.screenInches = screenInches;
    this.metrics = null; // handle.displayMetrics() once woven
    this.onTick = () => {};
    this.onModeChange = () => {};
    this.frames = 0;
    this.viewer = new THREE.Vector3(RIG.x, RIG.y, VIEWER_M); // tracked mid-eye, world
    this.pointer = new THREE.Vector2(); // 2D parallax

    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(1); // getViewport() reports backing-store pixels
    r.autoClear = false;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false; // one shadow pass per frame, shared by both eyes

    this.scene = new THREE.Scene();
    this.mono = new THREE.PerspectiveCamera(30, 16 / 9, 0.02, 20);
    this.mono.matrixAutoUpdate = false;
    this.eyes = [new EyeCamera(THREE), new EyeCamera(THREE)];
    for (const c of [this.mono, ...this.eyes.map((e) => e.camera)]) { c.layers.enable(0); c.layers.enable(1); }
    this.rigOut = {};
    window.addEventListener('resize', () => this.sizeToCanvas());
    canvas.addEventListener('pointermove', (e) => {
      const b = canvas.getBoundingClientRect();
      this.pointer.set(((e.clientX - b.left) / b.width) * 2 - 1, -(((e.clientY - b.top) / b.height) * 2 - 1));
    });
  }

  // ── physical size ─────────────────────────────────────────────────────────────────────────
  /** The canvas's physical height, metres: measured on a 3D display, else from ?screen= inches. */
  get physH() {
    const m = this.metrics?.canvasSizeM;
    if (m && m[1] > 0.05) return m[1];
    const sh = screen.height || this.canvas.clientHeight || 1080;
    const panelH = this.screenInches * 0.0254 * (9 / Math.hypot(16, 9));
    return panelH * clamp((this.canvas.clientHeight || sh) / sh, 0.05, 1);
  }

  get aspect() { return (this.canvas.clientWidth || 16) / (this.canvas.clientHeight || 9); }

  /** 'life' or 'fit', resolved. */
  get mode() {
    if (this.framing === 'life' || this.framing === 'fit') return this.framing;
    return this.physH >= 0.28 ? 'life' : 'fit';
  }

  /** Virtual display height: the physical height (1:1), or the 27" window scaled onto this canvas. */
  get vdh() {
    if (this.mode === 'life') return this.physH;
    return Math.max(DESIGN.h, DESIGN.w / this.aspect);
  }

  /** World metres per real metre (1 at life size). */
  get scale() { return this.vdh / this.physH; }

  setFraming(f) { this.framing = f; this.sizeToCanvas(); }

  setDepth(v) { this.depth = clamp(v, 0, 1.4); }

  rig() {
    return displayRig({ virtualDisplayHeight: this.vdh, position: RIG, ipdFactor: this.depth, parallaxFactor: 1, out: this.rigOut });
  }

  // ── session ───────────────────────────────────────────────────────────────────────────────
  async start() {
    this.sizeToCanvas();
    try { this.wall = await createInline3D({ lazy: false }); } catch (e) { console.warn('[cafe] inline-3D unavailable', e); }
    if (!this.wall?.supported) {
      console.info('[cafe] no inline-3D session: rendering 2D');
      this.monoLoop();
      return { woven: false, firstWoven: Promise.resolve({ woven: false }) };
    }
    this.woven = true;
    this.sizeToCanvas();
    this.handle = this.wall.addScene(this.canvas, (views, layer) => this.xrFrame(views, layer), {
      viewRig: this.rig(),
      onLayerLost: () => {
        console.warn('[cafe] 3D layer lost: falling back to 2D');
        this.woven = false; this.sizeToCanvas(); this.monoLoop(); this.onModeChange(false);
      },
    });
    this.wall.on?.('renderingmodechange', (e) => { this.stereo = e.viewCount !== 1; this.onModeChange(this.stereo); });
    window.addEventListener('pagehide', () => this.wall?.close());
    this.handle.firstWoven?.then?.(() => this.readMetrics());
    setTimeout(() => this.readMetrics(), 1500);
    setInterval(() => {
      const s = this.handle?.stats?.();
      if (s) console.info(`[cafe] frames=${s.frames} wovenState=${this.handle.wovenState ?? 'n/a'} buffer=${this.canvas.width}x${this.canvas.height} vdh=${this.vdh.toFixed(3)} (${this.mode})`);
    }, 5000);
    return { woven: true, firstWoven: this.handle.firstWoven };
  }

  async readMetrics() {
    try {
      const m = await this.handle?.displayMetrics?.();
      if (m?.canvasSizeM?.[1] > 0) {
        this.metrics = m;
        console.info(`[cafe] canvas ${(m.canvasSizeM[0] * 100).toFixed(1)} x ${(m.canvasSizeM[1] * 100).toFixed(1)} cm (${m.source?.size}), framing ${this.mode}`);
        this.sizeToCanvas();
      }
    } catch (e) { console.warn('[cafe] displayMetrics', e); }
  }

  get displayModesSupported() { return this.woven && inline3dDisplayModesSupported(); }

  async setStereo(on) {
    if (!this.displayModesSupported) return false;
    await this.wall.setStereoEnabled(on);
    this.stereo = on; this.onModeChange(on);
    return true;
  }

  sizeToCanvas() {
    const dpr = window.devicePixelRatio || 1;
    let w = Math.max(1, Math.round((this.canvas.clientWidth || 960) * dpr));
    let h = Math.max(1, Math.round((this.canvas.clientHeight || 540) * dpr));
    const s = Math.min(1, (this.maxEyeW || MAX_EYE_W) / w);
    w = Math.floor(w * s); h = Math.floor(h * s);
    const bw = this.woven ? w * 2 : w; // woven: a double-width side-by-side store
    if (this.canvas.width !== bw || this.canvas.height !== h) this.renderer.setSize(bw, h, false);
    this.onResize?.();
  }

  step() {
    const now = performance.now();
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    this.onTick(dt);
    this.frames++;
  }

  xrFrame(views, layer) {
    if (!views || views.length < 2 || !layer) return;
    const vps = views.map((v) => layer.getViewport(v));
    if (vps.some((vp) => !vp || vp.width <= 0 || vp.height <= 0)) return;
    // the tracked viewer: the mean of the eye positions, in world metres
    const m0 = views[0].transform.matrix, m1 = views[views.length - 1].transform.matrix;
    this.viewer.set((m0[12] + m1[12]) / 2, (m0[13] + m1[13]) / 2, (m0[14] + m1[14]) / 2);
    this.step();
    this.handle.setViewRig(this.rig());
    this.scene.updateMatrixWorld();
    const r = this.renderer;
    r.shadowMap.needsUpdate = true;
    r.setScissorTest(false); r.clear(); r.setScissorTest(true);
    for (let i = 0; i < 2; i++) {
      const vp = vps[i];
      r.setViewport(vp.x, vp.y, vp.width, vp.height);
      r.setScissor(vp.x, vp.y, vp.width, vp.height);
      this.eyes[i].setFromView(views[i]);
      this.renderEye(this.eyes[i].camera, vp);
    }
    r.setScissorTest(false);
  }

  /**
   * 2D: the same portal, seen from one eye. An off-axis frustum through the canvas rectangle at
   * z = 0 from a viewer 0.65 m (scaled) in front, nudged by the pointer for a little look-around.
   */
  updateMono(dt) {
    const H = this.vdh, W = H * this.aspect, D = VIEWER_M * this.scale;
    this.monoP = this.monoP || new THREE.Vector2();
    this.monoP.lerp(this.pointer, 1 - Math.exp(-3 * dt));
    const ex = this.monoP.x * 0.07 * this.scale, ey = this.monoP.y * 0.04 * this.scale;
    const n = 0.02, f = 20, k = n / D;
    const c = this.mono;
    c.projectionMatrix.makePerspective((-W / 2 - ex) * k, (W / 2 - ex) * k, (H / 2 - ey) * k, (-H / 2 - ey) * k, n, f);
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    c.matrix.makeTranslation(RIG.x + ex, RIG.y + ey, RIG.z + D);
    c.matrixWorld.copy(c.matrix);
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
    this.viewer.set(RIG.x + ex, RIG.y + ey, RIG.z + D);
  }

  /** The camera the pointer picks with: the mono camera, or the left eye when woven. */
  get pickCamera() { return this.woven ? this.eyes[0].camera : this.mono; }

  renderEye(camera, vp) {
    const P = this.post;
    if (!P?.enabled) { this.renderer.render(this.scene, camera); return; }
    const key = `${vp.width}x${vp.height}:${P.samples}:${!!P.grade}`;
    if (key !== this.composerKey) {
      this.composerKey = key;
      this.composer?.dispose?.();
      const rt = new THREE.WebGLRenderTarget(vp.width, vp.height, { type: THREE.HalfFloatType, samples: P.samples });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.setPixelRatio(1);
      this.renderPass = new RenderPass(this.scene, camera);
      this.composer.addPass(this.renderPass);
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(vp.width, vp.height), P.strength, P.radius, P.threshold);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
      if (P.grade) this.composer.addPass(new ShaderPass(GradeShader));
      this.composer.setSize(vp.width, vp.height);
    }
    this.renderPass.camera = camera;
    this.composer.render();
  }

  monoLoop() {
    if (this.monoRunning) return;
    this.monoRunning = true;
    const loop = () => {
      if (this.woven) { this.monoRunning = false; return; }
      requestAnimationFrame(loop);
      const now = performance.now();
      this.updateMono(this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60);
      this.step();
      const r = this.renderer;
      r.shadowMap.needsUpdate = true;
      r.setViewport(0, 0, this.canvas.width, this.canvas.height);
      r.clear();
      this.renderEye(this.mono, { x: 0, y: 0, width: this.canvas.width, height: this.canvas.height });
    };
    requestAnimationFrame(loop);
  }
}
