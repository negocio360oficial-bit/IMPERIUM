/**
 * Sonido de IMPERIUM sintetizado con Web Audio (sin archivos de terceros):
 * efectos breves para las acciones y una música ambiental medieval generativa
 * (bordón + laúd en modo dórico). Todo es opcional y se recuerda por jugador.
 */

export type Sfx = 'click' | 'collect' | 'build' | 'complete' | 'quest' | 'error' | 'open';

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

  private noiseBurst(t: number, dur: number, gain: number, freq: number, q = 1) {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(this.sfxBus!);
    src.start(t);
  }

  play(name: Sfx) {
    if (!this.prefs.sfx) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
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
    }
  }

  // ── Música generativa ────────────────────────────────────────────────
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
}

export const audio = new AudioEngine();
