// All-synth sound: servo whine that follows Ella's hand speed, grinder, pump, steam, pours, a ready
// chime and UI blips over a soft café murmur. No audio files. The context starts on the first user
// gesture (browsers require it); before that every call is a no-op. Voice: the browser's speech synthesis.

export class Audio {
  constructor() { this.ctx = null; this.volume = 0.7; }

  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.master.gain.value = this.volume; this.master.connect(ctx.destination);
    // noise buffer shared by grinder, steam, pours and murmur
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // servo: two detuned saws through a band-pass, gain driven by joint speed
    this.servoGain = ctx.createGain(); this.servoGain.gain.value = 0;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 3;
    this.servoOsc = [ctx.createOscillator(), ctx.createOscillator()];
    this.servoOsc.forEach((o, i) => { o.type = 'sawtooth'; o.frequency.value = 180 + i * 3; o.connect(bp); o.start(); });
    bp.connect(this.servoGain); this.servoGain.connect(this.master);
    this.servoBp = bp;
    // café murmur: brown-ish noise, low-passed, very quiet
    const mur = ctx.createBufferSource(); mur.buffer = this.noise; mur.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const mg = ctx.createGain(); mg.gain.value = 0.05;
    mur.connect(lp); lp.connect(mg); mg.connect(this.master); mur.start();
  }

  set vol(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  /** Per frame: servo pitch/loudness from the arm's joint speed (rad/s). */
  update(jointSpeed, speedScale) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, s = Math.min(1, jointSpeed / 2.5);
    this.servoGain.gain.setTargetAtTime(0.035 * s, t, 0.05);
    this.servoOsc.forEach((o, i) => o.frequency.setTargetAtTime(150 + s * 260 * Math.max(0.4, speedScale) + i * 3, t, 0.05));
  }

  noiseBurst(dur, { type = 'bandpass', freq = 1200, q = 1, gain = 0.2, attack = 0.02, release = 0.15, sweep = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    if (sweep) f.frequency.linearRampToValueAtTime(freq + sweep, t + dur);
    const g = ctx.createGain(); g.gain.value = 0;
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.setValueAtTime(gain, t + Math.max(attack, dur - release));
    g.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.05);
  }

  tone(freq, dur, { type = 'sine', gain = 0.12, at = 0, slide = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + at;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    if (slide) o.frequency.linearRampToValueAtTime(freq + slide, t + dur);
    const g = ctx.createGain(); g.gain.value = 0;
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  grind(sec) { this.noiseBurst(sec, { freq: 2400, q: 0.8, gain: 0.22, sweep: -800 }); this.tone(95, sec, { type: 'sawtooth', gain: 0.05 }); }
  pump(sec) { this.tone(58, sec, { type: 'square', gain: 0.05 }); this.noiseBurst(sec, { type: 'lowpass', freq: 500, gain: 0.08 }); }
  steam(sec) { this.noiseBurst(sec, { type: 'highpass', freq: 3500, gain: 0.12, sweep: -1500, release: 0.4 }); }
  pour(sec) { this.noiseBurst(sec, { freq: 900, q: 2, gain: 0.08, sweep: 600 }); }
  ice() { this.tone(1800 + Math.random() * 900, 0.06, { type: 'triangle', gain: 0.08 }); }
  click() { this.tone(2200, 0.04, { type: 'square', gain: 0.04 }); }
  thunk() { this.tone(220, 0.12, { type: 'triangle', gain: 0.12, slide: -120 }); }
  blip(f = 660) { this.tone(f, 0.12, { gain: 0.08 }); }
  chime() { [784, 988, 1319].forEach((f, i) => this.tone(f, 0.6, { gain: 0.1, at: i * 0.12 })); }
  alarm() { [0, 0.22].forEach((at) => this.tone(880, 0.18, { type: 'square', gain: 0.07, at, slide: -300 })); }
}

/** Ella's voice: the browser's speech synthesis, a bright voice if one is installed. Off = subtitles only. */
export class Voice {
  constructor() {
    this.on = !!window.speechSynthesis;
    this.voice = null;
    const pick = () => {
      const vs = window.speechSynthesis?.getVoices?.() || [];
      const en = vs.filter((v) => /^en/i.test(v.lang));
      const pref = [/aria/i, /jenny/i, /ava/i, /samantha/i, /zira/i, /female/i, /google us english/i, /google uk english female/i];
      for (const re of pref) { const v = en.find((x) => re.test(x.name)); if (v) { this.voice = v; return; } }
      this.voice = en[0] || null;
    };
    pick();
    window.speechSynthesis?.addEventListener?.('voiceschanged', pick);
  }
  speak(text) {
    if (!this.on || !this.enabled || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text);
    if (this.voice) u.voice = this.voice;
    u.rate = 1.04; u.pitch = 1.18; u.volume = 0.9;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }
  stop() { window.speechSynthesis?.cancel(); }
}
