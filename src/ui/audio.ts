// Soundscape, synthesised in code with the Web Audio API (no sound files, nothing to license).
//   ambience: wind (stronger in the open and in dust), river water by distance, birds by day near water and palms,
//             crickets at night, the camp fire
//   Sami:     footsteps by surface (sand, hard floor, shallow water), landings, swimming strokes, rowing
//   Ash:      hoofbeats by gait
//   events:   knocks, doors, splashes, coins, pouring water (matched from the game's sound captions)
//   combat:   swing whoosh, parry clang, hits, a stagger grunt-thud
//   UI:       soft clicks
// The context starts on the first click or key press (browsers require a gesture). Volume: localStorage 'doa.volume'.
export type Surface = 'sand' | 'hard' | 'water' | 'wood';

export interface SoundState {
  x: number;
  y: number;
  z: number;
  state: string;
  speed: number;
  grounded: boolean;
  landed: boolean;
  landingSpeed: number;
  jumped: boolean;
  wadeDepth: number;
  surface: Surface;
  crawling: boolean;
  ride: { gait: string; speed: number } | null;
  boatSpeed: number;
  dust: number;
  daylight: number;
  /** metres to the nearest open water (Infinity if none near) */
  water: number;
  /** 0 in a lane between walls … 1 on open ground */
  open: number;
  /** metres to a burning camp fire (Infinity if none) */
  fire: number;
  paused: boolean;
}

export function loadVolume(): number {
  try {
    const v = Number(localStorage.getItem('doa.volume'));
    return Number.isFinite(v) && localStorage.getItem('doa.volume') !== null ? Math.min(1, Math.max(0, v)) : 0.8;
  } catch {
    return 0.8;
  }
}
export function saveVolume(v: number) {
  try {
    localStorage.setItem('doa.volume', String(v));
  } catch {
    /* private mode */
  }
}

export class SoundScape {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private brown!: AudioBuffer;
  private wind?: { g: GainNode; f: BiquadFilterNode; hiss: GainNode };
  private river?: { g: GainNode; f: BiquadFilterNode };
  private fireBed?: GainNode;
  private stepDist = 0;
  private hoofT = 0;
  private hoofI = 0;
  private strokeT = 0;
  private t = 0;
  private nextBird = 2;
  private nextCricket = 0;
  private nextCrackle = 0;
  private windPhase = Math.random() * 10;
  volume = loadVolume();

  /** Call from a user gesture. Safe to call repeatedly. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    // 2 s of white noise and of brown (integrated) noise, looped or sliced by every sound
    const n = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
    this.brown = ctx.createBuffer(1, n, ctx.sampleRate);
    const w = this.noise.getChannelData(0),
      b = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      w[i] = Math.random() * 2 - 1;
      last = (last + 0.02 * w[i]) / 1.02;
      b[i] = last * 3.5;
    }
    this.buildBeds();
  }

  setVolume(v: number) {
    this.volume = v;
    saveVolume(v);
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  private loop(buf: AudioBuffer) {
    const s = this.ctx!.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.loopStart = Math.random();
    s.start(0, Math.random() * 1.5);
    return s;
  }

  private buildBeds() {
    const ctx = this.ctx!;
    // wind: brown noise through a moving band-pass, plus a thin high hiss for blown sand
    {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 420;
      f.Q.value = 0.7;
      const g = ctx.createGain();
      g.gain.value = 0;
      this.loop(this.brown).connect(f).connect(g).connect(this.master);
      const hf = ctx.createBiquadFilter();
      hf.type = 'highpass';
      hf.frequency.value = 3200;
      const hiss = ctx.createGain();
      hiss.gain.value = 0;
      this.loop(this.noise).connect(hf).connect(hiss).connect(this.master);
      this.wind = { g, f, hiss };
    }
    // river: low rumble plus a burbling band
    {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 900;
      const g = ctx.createGain();
      g.gain.value = 0;
      const src = this.loop(this.noise);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 520;
      bp.Q.value = 1.4;
      src.connect(f).connect(g);
      src.connect(bp).connect(g);
      g.connect(this.master);
      this.river = { g, f };
    }
    // fire bed: soft low roar
    {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 380;
      const g = ctx.createGain();
      g.gain.value = 0;
      this.loop(this.brown).connect(f).connect(g).connect(this.master);
      this.fireBed = g;
    }
  }

  // ── building blocks ─────────────────────────────────────────────────
  private burst(o: { type?: BiquadFilterType; freq: number; q?: number; dur: number; gain: number; attack?: number; at?: number; pan?: number; brown?: boolean; sweepTo?: number }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + (o.at ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = o.brown ? this.brown : this.noise;
    const f = ctx.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.frequency.setValueAtTime(o.freq, t0);
    if (o.sweepTo) f.frequency.exponentialRampToValueAtTime(o.sweepTo, t0 + o.dur);
    f.Q.value = o.q ?? 1;
    const g = ctx.createGain();
    const a = o.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.gain, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    let out: AudioNode = g;
    if (o.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = o.pan;
      g.connect(p);
      out = p;
    }
    src.connect(f).connect(g);
    out.connect(this.master);
    src.start(t0, Math.random() * 1.5, o.dur + 0.05);
  }
  private tone(o: { freq: number; to?: number; dur: number; gain: number; type?: OscillatorType; at?: number; attack?: number; pan?: number }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + (o.at ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.freq, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.gain, t0 + (o.attack ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    let out: AudioNode = g;
    if (o.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = o.pan;
      g.connect(p);
      out = p;
    }
    osc.connect(g);
    out.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + o.dur + 0.05);
  }

  // ── one-shots ───────────────────────────────────────────────────────
  step(s: Surface, weight = 1, crawl = false) {
    const v = 0.85 + Math.random() * 0.3;
    if (crawl) return this.burst({ type: 'bandpass', freq: 1800 * v, q: 0.6, dur: 0.22, gain: 0.05 * weight, attack: 0.05 });
    if (s === 'sand') {
      this.burst({ type: 'lowpass', freq: 900 * v, dur: 0.12, gain: 0.22 * weight, brown: true });
      this.burst({ type: 'bandpass', freq: 2600 * v, q: 0.8, dur: 0.07, gain: 0.05 * weight, at: 0.01 });
    } else if (s === 'hard') {
      this.burst({ type: 'bandpass', freq: 1300 * v, q: 1.6, dur: 0.06, gain: 0.16 * weight });
      this.burst({ type: 'lowpass', freq: 260, dur: 0.07, gain: 0.25 * weight, brown: true });
    } else if (s === 'wood') {
      this.burst({ type: 'bandpass', freq: 700 * v, q: 3, dur: 0.09, gain: 0.18 * weight });
      this.tone({ freq: 180 * v, to: 120, dur: 0.08, gain: 0.08 * weight });
    } else {
      this.burst({ type: 'bandpass', freq: 1100 * v, q: 0.7, dur: 0.25, gain: 0.18 * weight, attack: 0.02, sweepTo: 2600 });
      this.burst({ type: 'lowpass', freq: 400, dur: 0.18, gain: 0.12 * weight, brown: true });
    }
  }
  land(speed: number, s: Surface) {
    const w = Math.min(1.6, speed / 5);
    this.burst({ type: 'lowpass', freq: 220, dur: 0.2, gain: 0.35 * w, brown: true });
    this.step(s, 1.2 * w);
  }
  splash(big = 1) {
    this.burst({ type: 'bandpass', freq: 900, q: 0.6, dur: 0.6 * big, gain: 0.3 * big, attack: 0.01, sweepTo: 3000 });
    this.burst({ type: 'lowpass', freq: 300, dur: 0.5 * big, gain: 0.25 * big, brown: true });
    for (let i = 0; i < 5; i++) this.tone({ freq: 600 + Math.random() * 900, to: 1400 + Math.random() * 900, dur: 0.06, gain: 0.03, at: 0.1 + Math.random() * 0.4 });
  }
  stroke() {
    this.burst({ type: 'bandpass', freq: 700, q: 0.8, dur: 0.45, gain: 0.12, attack: 0.08, sweepTo: 1800 });
  }
  hoof(weight = 1, ground: Surface = 'sand') {
    const v = 0.9 + Math.random() * 0.2;
    this.burst({ type: 'lowpass', freq: 240 * v, dur: 0.14, gain: 0.35 * weight, brown: true });
    this.burst({ type: 'bandpass', freq: (ground === 'hard' ? 2200 : 1200) * v, q: 2, dur: 0.05, gain: (ground === 'hard' ? 0.14 : 0.06) * weight });
  }
  knock() {
    for (let i = 0; i < 3; i++) {
      this.burst({ type: 'bandpass', freq: 520, q: 4, dur: 0.08, gain: 0.3, at: i * 0.24 });
      this.tone({ freq: 140, to: 90, dur: 0.1, gain: 0.12, at: i * 0.24 });
    }
  }
  door() {
    this.tone({ freq: 210, to: 260, dur: 0.5, gain: 0.04, type: 'sawtooth', attack: 0.1 });
    this.burst({ type: 'bandpass', freq: 380, q: 3, dur: 0.14, gain: 0.2, at: 0.45 });
  }
  coins() {
    for (let i = 0; i < 4; i++) this.tone({ freq: 2800 + Math.random() * 1400, dur: 0.18, gain: 0.05, at: i * 0.07 + Math.random() * 0.03 });
  }
  pour() {
    this.burst({ type: 'bandpass', freq: 900, q: 1.2, dur: 1.1, gain: 0.12, attack: 0.1, sweepTo: 1700 });
  }
  eat() {
    for (let i = 0; i < 3; i++) this.burst({ type: 'bandpass', freq: 1500, q: 1, dur: 0.06, gain: 0.07, at: i * 0.18 });
  }
  whoosh(strength = 1) {
    this.burst({ type: 'bandpass', freq: 500, q: 1.1, dur: 0.28, gain: 0.18 * strength, attack: 0.08, sweepTo: 1600 });
  }
  clang() {
    for (const f of [820, 1347, 2210, 3120]) this.tone({ freq: f * (0.98 + Math.random() * 0.04), dur: 0.7, gain: 0.07, type: 'triangle' });
    this.burst({ type: 'highpass', freq: 3000, dur: 0.06, gain: 0.25 });
  }
  hit() {
    this.burst({ type: 'lowpass', freq: 300, dur: 0.16, gain: 0.45, brown: true });
    this.burst({ type: 'bandpass', freq: 900, q: 1.5, dur: 0.06, gain: 0.15 });
  }
  grunt(low = true) {
    this.tone({ freq: low ? 120 : 190, to: low ? 85 : 140, dur: 0.22, gain: 0.07, type: 'sawtooth', attack: 0.02 });
  }
  click() {
    this.tone({ freq: 1500, dur: 0.035, gain: 0.04, type: 'triangle' });
  }
  /** Sound captions from the game (knocks, doors, splashes, coins) become sounds. */
  fromCaption(text: string) {
    const s = text.toLowerCase();
    if (/knock/.test(s)) this.knock();
    else if (/door|bar is drawn|unbar/.test(s)) this.door();
    else if (/splash|plunge|into the river|into the water/.test(s)) this.splash();
    else if (/dirham|coin|you pay|pays you/.test(s)) this.coins();
    else if (/fill the skin|drinks long|you drink|pour/.test(s)) this.pour();
    else if (/you eat/.test(s)) this.eat();
  }

  // ── per-frame ───────────────────────────────────────────────────────
  update(dt: number, s: SoundState) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.t += dt;
    const now = ctx.currentTime;
    const mute = s.paused ? 0.25 : 1;
    // wind: gusts on a slow wander; more on open ground and in dust
    this.windPhase += dt * (0.15 + s.dust * 0.4);
    const gust = 0.55 + 0.45 * Math.sin(this.windPhase) * Math.sin(this.windPhase * 0.37 + 1.3);
    const windLevel = (0.035 + 0.06 * s.open + s.dust * 0.22) * (0.6 + 0.4 * gust) * (0.5 + 0.5 * Math.max(0.3, s.daylight)) * mute;
    this.wind!.g.gain.setTargetAtTime(windLevel, now, 0.3);
    this.wind!.f.frequency.setTargetAtTime(300 + 400 * gust + s.dust * 300, now, 0.4);
    this.wind!.hiss.gain.setTargetAtTime((0.004 + s.dust * 0.05) * gust * mute, now, 0.3);
    // river
    const rv = s.water < 60 ? Math.min(1, 6 / Math.max(3, s.water)) * 0.11 : 0;
    this.river!.g.gain.setTargetAtTime(rv * mute, now, 0.5);
    this.river!.f.frequency.setTargetAtTime(700 + 250 * Math.sin(this.t * 0.6), now, 0.3);
    // fire
    const fireLevel = s.fire < 25 ? Math.min(1, 3 / Math.max(1.5, s.fire)) : 0;
    this.fireBed!.gain.setTargetAtTime(fireLevel * 0.12 * mute, now, 0.3);
    if (fireLevel > 0.02 && this.t > this.nextCrackle) {
      this.nextCrackle = this.t + 0.05 + Math.random() * 0.35;
      this.burst({ type: 'highpass', freq: 2500 + Math.random() * 2000, dur: 0.02 + Math.random() * 0.03, gain: 0.08 * fireLevel * (0.4 + Math.random()), pan: Math.random() - 0.5 });
    }
    if (s.paused) return;
    // birds by day near water and greenery, crickets at night
    if (s.daylight > 0.35 && this.t > this.nextBird) {
      this.nextBird = this.t + 1.5 + Math.random() * (s.water < 40 ? 4 : 12);
      if (s.dust < 0.3) this.birdCall();
    }
    if (s.daylight < 0.15 && this.t > this.nextCricket) {
      this.nextCricket = this.t + 0.4 + Math.random() * 0.9;
      const pan = Math.random() * 1.6 - 0.8;
      const f = 4300 + Math.random() * 700;
      for (let i = 0; i < 3 + Math.floor(Math.random() * 3); i++) this.tone({ freq: f, dur: 0.028, gain: 0.018, at: i * 0.055, pan });
    }
    // Sami's body
    if (s.landed && s.landingSpeed > 2.2) this.land(s.landingSpeed, s.surface);
    if (s.jumped) this.burst({ type: 'lowpass', freq: 500, dur: 0.1, gain: 0.08, brown: true });
    if (s.state === 'ground' && s.grounded && s.speed > 0.25) {
      const stride = s.crawling ? 0.45 : s.speed < 2 ? 0.72 : s.speed < 4.5 ? 0.95 : 1.25;
      this.stepDist += s.speed * dt;
      if (this.stepDist > stride) {
        this.stepDist = 0;
        const surface: Surface = s.wadeDepth > 0.08 ? 'water' : s.surface;
        this.step(surface, Math.min(1.4, 0.6 + s.speed / 6), s.crawling);
      }
    }
    if (s.state === 'swim' || s.state === 'underwater') {
      this.strokeT += dt * (0.6 + s.speed * 0.5);
      if (this.strokeT > 1) {
        this.strokeT = 0;
        if (s.state === 'swim') this.stroke();
      }
    }
    if (s.state === 'boat' && Math.abs(s.boatSpeed) > 0.2) {
      this.strokeT += dt * (0.5 + Math.abs(s.boatSpeed) * 0.25);
      if (this.strokeT > 1) {
        this.strokeT = 0;
        this.stroke();
      }
    }
    // hoofbeats: beats per second follow the gait's footfall pattern
    if (s.ride && s.ride.speed > 0.2) {
      const g = s.ride.gait;
      const pattern = g === 'gallop' ? [0, 0.1, 0.5, 0.6] : g === 'canter' ? [0, 0.33, 0.36, 0.66] : g === 'trot' ? [0, 0.5] : [0, 0.25, 0.5, 0.75];
      const strideM = g === 'gallop' ? 5.5 : g === 'canter' ? 3.4 : g === 'trot' ? 2.6 : 1.6;
      const prev = this.hoofT;
      this.hoofT = (this.hoofT + (s.ride.speed / strideM) * dt) % 1;
      for (const p of pattern) {
        const crossed = prev <= this.hoofT ? prev < p && p <= this.hoofT : p > prev || p <= this.hoofT;
        if (crossed) this.hoof(g === 'gallop' ? 1.2 : g === 'walk' ? 0.7 : 1, s.surface);
      }
      this.hoofI++;
    }
  }

  private birdCall() {
    const pan = Math.random() * 1.4 - 0.7;
    const kind = Math.random();
    const base = 2400 + Math.random() * 1800;
    if (kind < 0.5) {
      // sparrow-like chirps
      const n = 2 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) this.tone({ freq: base, to: base * 1.4, dur: 0.07, gain: 0.02, at: i * 0.12, pan });
    } else if (kind < 0.8) {
      // falling whistle (bulbul-like)
      this.tone({ freq: base * 1.2, to: base * 0.8, dur: 0.25, gain: 0.018, pan });
      this.tone({ freq: base * 0.9, to: base * 1.1, dur: 0.18, gain: 0.016, at: 0.3, pan });
    } else {
      // dove: soft low coo
      for (let i = 0; i < 3; i++) this.tone({ freq: 480, to: 440, dur: 0.35, gain: 0.03, at: i * 0.5, attack: 0.08, pan });
    }
  }
}
