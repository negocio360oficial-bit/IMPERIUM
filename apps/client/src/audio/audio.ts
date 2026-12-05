/**
 * Sonido de IMPERIUM sintetizado con Web Audio (sin archivos de terceros):
 * efectos breves para las acciones y una música ambiental medieval generativa
 * (bordón + laúd en modo dórico). Todo es opcional y se recuerda por jugador.
 */

export type Sfx =
  | 'click'
  | 'collect'
  | 'build'
  | 'complete'
  | 'quest'
  | 'error'
  | 'open'
  // Batalla
  | 'ram'
  | 'arrows'
  | 'clash'
  | 'collapse'
  | 'horn'
  | 'catapult'
  | 'impact'
  | 'victory'
  | 'defeat';

/** 'peace' = música del reino; 'battle' = tambores de guerra (mientras ves una batalla). */
export type MusicMode = 'peace' | 'battle';

const KEY = 'imperium.audio.v1';

export interface AudioPrefs {
  sfx: boolean;
  music: boolean;
  volume: number;
}

function loadPrefs(): AudioPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { sfx: true, music: true, volume: 0.7, ...JSON.parse(raw) };
  } catch {
    /* almacenamiento no disponible */
  }
  return { sfx: true, music: true, volume: 0.7 };
}

class AudioEngine {
  prefs: AudioPrefs = loadPrefs();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private musicTimer: number | null = null;
  private nextNote = 0;
  private step = 0;
  private melodyIdx = 3;
  private droneNodes: AudioScheduledSourceNode[] = [];
  private mode: MusicMode = 'peace';
  private crowd: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private lastSfx: Partial<Record<Sfx, number>> = {};
  private listeners = new Set<() => void>();

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setPrefs(p: Partial<AudioPrefs>) {
    this.prefs = { ...this.prefs, ...p };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.prefs));
    } catch {
      /* sin persistencia */
    }
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.prefs.volume, this.ctx.currentTime, 0.05);
    if (this.prefs.music) this.startMusic();
    else this.stopMusic();
    this.listeners.forEach((f) => f());
  }

  /** Debe llamarse tras un gesto del usuario (política de reproducción automática). */
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.prefs.volume;
      this.master.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.55;
      this.sfxBus.connect(this.master);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.0;
      this.musicBus.connect(this.master);
      this.reverb = this.ctx.createConvolver();
      this.reverb.buffer = this.impulse(2.4);
      const wet = this.ctx.createGain();
      wet.gain.value = 0.35;
      this.reverb.connect(wet);
      wet.connect(this.master);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    if (this.prefs.music) this.startMusic();
  }

  private impulse(seconds: number) {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    return buf;
  }

  /** Nota pulsada tipo laúd/arpa. */
  private pluck(freq: number, t: number, dur: number, gain: number, bus: AudioNode, bright = 2600) {
    const ctx = this.ctx!;
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.type = 'triangle';
    o2.type = 'sawtooth';
    o1.frequency.value = freq;
    o2.frequency.value = freq * 1.002;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(bright, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(300, freq * 1.5), t + dur * 0.6);
    const g = ctx.createGain();
    const g2 = ctx.createGain();
    g2.gain.value = 0.18;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o1.connect(f);
    o2.connect(g2).connect(f);
    f.connect(g);
    g.connect(bus);
    if (this.reverb) g.connect(this.reverb);
    o1.start(t);
    o2.start(t);
    o1.stop(t + dur + 0.05);
    o2.stop(t + dur + 0.05);
  }

  private noiseBurst(t: number, dur: number, gain: number, freq: number, q = 1, bus?: AudioNode, type: BiquadFilterType = 'bandpass') {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(bus ?? this.sfxBus!);
    src.start(t);
  }

  /** Golpe grave (tambor, ariete, impacto). */
  private thump(t: number, freq: number, gain: number, dur: number, bus: AudioNode) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq * 2.2, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.06);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Metal brillante (choque de espadas). */
  private metal(t: number, gain: number) {
    const ctx = this.ctx!;
    for (const f of [1870, 2740, 4120, 5390]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f * (0.96 + Math.random() * 0.08);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain * 0.25, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18 + Math.random() * 0.12);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1500;
      o.connect(hp).connect(g).connect(this.sfxBus!);
      if (this.reverb) g.connect(this.reverb);
      o.start(t);
      o.stop(t + 0.35);
    }
    this.noiseBurst(t, 0.05, gain * 0.6, 5000, 1.5);
  }

  /** Cuerno de guerra (dos sierras desafinadas con filtro). */
  private hornCall(t: number, notes: [number, number][], gain: number, bus: AudioNode) {
    const ctx = this.ctx!;
    for (const [freq, dur] of notes) {
      for (const det of [1, 1.006]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq * det * 0.97, t);
        o.frequency.linearRampToValueAtTime(freq * det, t + 0.08);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(500, t);
        f.frequency.linearRampToValueAtTime(1500, t + 0.15);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(gain, t + 0.09);
        g.gain.setValueAtTime(gain, t + dur - 0.12);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(f).connect(g).connect(bus);
        if (this.reverb) g.connect(this.reverb);
        o.start(t);
        o.stop(t + dur + 0.05);
      }
      t += dur;
    }
  }

  play(name: Sfx) {
    if (!this.prefs.sfx) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    // Los sonidos de batalla repetitivos no se amontonan.
    const gap: Partial<Record<Sfx, number>> = { arrows: 0.25, clash: 0.09, ram: 0.3, impact: 0.2 };
    const last = this.lastSfx[name] ?? -1;
    if (gap[name] && ctx.currentTime - last < gap[name]!) return;
    this.lastSfx[name] = ctx.currentTime;
    const t = ctx.currentTime + 0.01;
    const bus = this.sfxBus;
    const n = (semi: number) => 440 * Math.pow(2, semi / 12);
    switch (name) {
      case 'click':
        this.pluck(n(3), t, 0.12, 0.25, bus, 3000);
        break;
      case 'open':
        this.pluck(n(-2), t, 0.25, 0.22, bus);
        this.pluck(n(5), t + 0.05, 0.3, 0.18, bus);
        break;
      case 'collect':
        // Monedas: tintineos ascendentes
        [12, 16, 19, 24].forEach((s, i) => this.pluck(n(s), t + i * 0.055, 0.35, 0.22, bus, 6000));
        this.noiseBurst(t, 0.12, 0.25, 6000, 2);
        break;
      case 'build':
        // Martillazos
        [0, 0.16, 0.32].forEach((d) => {
          this.noiseBurst(t + d, 0.09, 0.9, 900, 3);
          this.pluck(n(-17), t + d, 0.1, 0.3, bus, 800);
        });
        break;
      case 'complete':
        // Pequeña fanfarria
        [[0, 0], [4, 0.12], [7, 0.24], [12, 0.36]].forEach(([s, d]) => this.pluck(n(s! - 5), t + d!, 0.6, 0.28, bus, 3500));
        this.pluck(n(-17), t + 0.36, 0.9, 0.25, bus, 1200);
        break;
      case 'quest':
        [[0, 0], [7, 0.1], [12, 0.2], [16, 0.3], [19, 0.4]].forEach(([s, d]) => this.pluck(n(s!), t + d!, 0.7, 0.24, bus, 5000));
        break;
      case 'error':
        this.pluck(n(-10), t, 0.18, 0.3, bus, 900);
        this.pluck(n(-13), t + 0.1, 0.25, 0.3, bus, 900);
        break;
      case 'ram':
        this.thump(t, 48, 0.9, 0.5, bus);
        this.noiseBurst(t, 0.25, 0.7, 320, 1.2);
        this.noiseBurst(t + 0.01, 0.12, 0.3, 1400, 2);
        break;
      case 'arrows':
        // Silbido de una andanada
        for (let i = 0; i < 4; i++) this.noiseBurst(t + i * 0.04 + Math.random() * 0.05, 0.35, 0.12, 2800 + Math.random() * 1500, 6);
        break;
      case 'clash':
        this.metal(t, 0.5 + Math.random() * 0.3);
        break;
      case 'catapult':
        this.noiseBurst(t, 0.18, 0.5, 600, 1);
        this.thump(t, 70, 0.4, 0.3, bus);
        this.noiseBurst(t + 0.05, 0.6, 0.18, 900, 0.7, bus, 'lowpass');
        break;
      case 'impact':
        this.thump(t, 40, 1, 0.8, bus);
        this.noiseBurst(t, 0.7, 0.8, 250, 0.8, bus, 'lowpass');
        this.noiseBurst(t + 0.05, 0.4, 0.35, 2200, 1.5);
        break;
      case 'collapse':
        // Derrumbe: varios golpes y una avalancha de piedra
        [0, 0.12, 0.3, 0.45, 0.7].forEach((d, i) => this.thump(t + d, 34 + i * 4, 1 - i * 0.12, 0.9, bus));
        this.noiseBurst(t, 2.2, 1, 180, 0.6, bus, 'lowpass');
        this.noiseBurst(t + 0.1, 1.6, 0.5, 1200, 0.8);
        break;
      case 'horn':
        this.hornCall(t, [[n(-26), 0.5], [n(-21), 1.3]], 0.16, bus);
        break;
      case 'victory':
        this.hornCall(t, [[n(-21), 0.3], [n(-17), 0.3], [n(-14), 0.3], [n(-9), 1.4]], 0.14, bus);
        [0, 0.3, 0.6, 0.9].forEach((d) => this.thump(t + d, 60, 0.5, 0.4, bus));
        [[0, 0.9], [4, 1.0], [7, 1.1], [12, 1.2]].forEach(([s, d]) => this.pluck(n(s! - 5), t + d!, 1.5, 0.2, bus, 4000));
        break;
      case 'defeat':
        this.hornCall(t, [[n(-21), 0.6], [n(-22), 0.6], [n(-26), 1.8]], 0.13, bus);
        [0, 0.9].forEach((d) => this.thump(t + d, 45, 0.5, 0.9, bus));
        break;
    }
  }

  // ── Música generativa ────────────────────────────────────────────────
  /** Cambia la música (con fundido): de paz a batalla y al revés. */
  setMusicMode(mode: MusicMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    if (mode === 'battle') this.startCrowd();
    else this.stopCrowd();
    if (!this.ctx || !this.musicBus || this.musicTimer === null) return;
    const ctx = this.ctx;
    // Pequeño silencio de transición y reinicio de la frase.
    this.musicBus.gain.cancelScheduledValues(ctx.currentTime);
    this.musicBus.gain.setTargetAtTime(0.05, ctx.currentTime, 0.25);
    this.musicBus.gain.setTargetAtTime(mode === 'battle' ? 0.55 : 0.42, ctx.currentTime + 0.8, 0.8);
    this.nextNote = ctx.currentTime + 0.9;
    this.step = 0;
    if (mode === 'battle') {
      this.hornCall(ctx.currentTime + 0.9, [[110, 0.6], [146.83, 1.4]], 0.12, this.musicBus);
    }
  }

  /** Fragor de la batalla de fondo (ruido filtrado que respira). */
  private startCrowd() {
    if (!this.ctx || this.crowd || !this.prefs.sfx) return;
    const ctx = this.ctx;
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = last * 0.97 + (Math.random() * 2 - 1) * 0.03;
      d[i] = last * 6;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 520;
    f.Q.value = 0.6;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(0.22, ctx.currentTime, 1.5);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.18;
    const lg = ctx.createGain();
    lg.gain.value = 0.08;
    lfo.connect(lg).connect(gain.gain);
    src.connect(f).connect(gain).connect(this.sfxBus!);
    src.start();
    lfo.start();
    this.crowd = { src, gain };
  }

  private stopCrowd() {
    if (!this.ctx || !this.crowd) return;
    const c = this.crowd;
    this.crowd = null;
    c.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.5);
    window.setTimeout(() => c.src.stop(), 2500);
  }

  private startMusic() {
    if (!this.ctx || !this.musicBus || this.musicTimer !== null) return;
    const ctx = this.ctx;
    this.musicBus.gain.cancelScheduledValues(ctx.currentTime);
    this.musicBus.gain.setTargetAtTime(0.42, ctx.currentTime, 1.5);
    // Bordón: D2 + A2 suaves con trémolo lento
    for (const f of [73.42, 110]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      const g = ctx.createGain();
      g.gain.value = 0.05;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07 + Math.random() * 0.05;
      const lg = ctx.createGain();
      lg.gain.value = 0.025;
      lfo.connect(lg).connect(g.gain);
      o.connect(lp).connect(g).connect(this.musicBus);
      o.start();
      lfo.start();
      this.droneNodes.push(o, lfo);
    }
    this.nextNote = ctx.currentTime + 0.3;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 150);
  }

  private stopMusic() {
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
    if (this.ctx && this.musicBus) this.musicBus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4);
    const nodes = this.droneNodes;
    this.droneNodes = [];
    window.setTimeout(() => nodes.forEach((n) => n.stop()), 1500);
  }

  private scheduleMusic() {
    if (this.mode === 'battle') return this.scheduleBattle();
    const ctx = this.ctx!;
    const beat = 60 / 76 / 2; // corcheas a 76 ppm
    // Re dórico: D E F G A B C
    const scale = [0, 2, 3, 5, 7, 9, 10, 12, 14, 15, 17, 19];
    const root = 146.83; // D3
    const f = (deg: number, oct = 0) => root * Math.pow(2, (scale[((deg % 12) + 12) % 12]! + oct * 12) / 12);
    while (this.nextNote < ctx.currentTime + 0.6) {
      const t = this.nextNote;
      const bar = Math.floor(this.step / 8) % 8;
      const pos = this.step % 8;
      // Arpegio de acompañamiento (cambia cada compás)
      const chordRoots = [0, 0, 3, 4, 0, 5, 3, 4];
      const cr = chordRoots[bar]!;
      if (pos % 2 === 0) {
        const tones = [cr, cr + 2, cr + 4, cr + 7];
        this.pluck(f(tones[(pos / 2) % 4]!, -1), t, 1.4, 0.07, this.musicBus!, 1400);
      }
      // Melodía: paseo aleatorio por la escala, con silencios
      if (Math.random() < (pos === 0 ? 0.9 : 0.42)) {
        const move = [-2, -1, -1, 0, 1, 1, 2][Math.floor(Math.random() * 7)]!;
        this.melodyIdx = Math.max(0, Math.min(11, this.melodyIdx + move));
        const long = Math.random() < 0.3;
        this.pluck(f(this.melodyIdx), t, long ? 1.6 : 0.8, 0.085, this.musicBus!, 2400);
      }
      this.step++;
      this.nextNote += beat;
      // Respiro entre frases
      if (this.step % 64 === 0) this.nextNote += beat * 8;
    }
  }

  /** Música de batalla: tambores de guerra, ostinato grave y metales (Re frigio, 132 ppm). */
  private scheduleBattle() {
    const ctx = this.ctx!;
    const bus = this.musicBus!;
    const beat = 60 / 132 / 2; // semicorcheas a 132
    const root = 73.42; // D2
    const f = (semi: number) => root * Math.pow(2, semi / 12);
    while (this.nextNote < ctx.currentTime + 0.6) {
      const t = this.nextNote;
      const bar = Math.floor(this.step / 8) % 8;
      const pos = this.step % 8;
      // Tambores: patrón de marcha con redobles al final de cada 4 compases.
      if (pos === 0 || pos === 3 || pos === 6) this.thump(t, 52, pos === 0 ? 0.75 : 0.45, 0.45, bus);
      if (pos === 4) this.noiseBurst(t, 0.12, 0.35, 1800, 0.8, bus);
      if (bar % 4 === 3 && pos >= 4) this.noiseBurst(t, 0.08, 0.22, 2200, 0.8, bus);
      // Ostinato grave (cuerdas pulsadas)
      const ost = [0, 0, 1, 0, 3, 0, 1, -2];
      const shift = [0, 0, 1, 1, 0, 0, 3, -2][bar]!;
      this.pluck(f(ost[pos]! + shift + 12), t, 0.25, 0.09, bus, 900);
      // Metales: acordes largos cada dos compases
      if (pos === 0 && bar % 2 === 0) {
        const chord = [[0, 7, 12], [1, 8, 13], [0, 7, 12], [-2, 5, 10]][(bar / 2) % 4]!;
        for (const c of chord) this.hornCall(t, [[f(c + 12), beat * 14]], 0.035, bus);
      }
      this.step++;
      this.nextNote += beat;
    }
  }
}

export const audio = new AudioEngine();
