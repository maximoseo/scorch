import type { WeaponId } from './sim/weapons';

export type Mood = 'menu' | 'battle' | 'win';

/**
 * Procedural WebAudio engine — no audio assets. Music and effects have separate
 * volume buses; everything suspends when the app goes to the background.
 */
export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private music: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  private engineOsc: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private windSrc: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private musicTimer: number | null = null;
  private mood: Mood | null = null;
  private step = 0;
  private nextNote = 0;

  enabled = true;
  musicVol = 0.7;
  sfxVol = 0.9;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.6;
      this.master.connect(this.ctx.destination);
      this.sfx = this.ctx.createGain();
      this.sfx.gain.value = this.sfxVol;
      this.sfx.connect(this.master);
      this.music = this.ctx.createGain();
      this.music.gain.value = this.musicVol * 0.16;
      this.music.connect(this.master);
      const len = Math.floor(this.ctx.sampleRate * 1.5);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noise = buf;
      this.buildLoops();
      if (this.mood) this.startScheduler();
    } catch {
      this.ctx = null;
    }
  }

  setVolumes(music: number, sfx: number): void {
    this.musicVol = music;
    this.sfxVol = sfx;
    if (this.music) this.music.gain.value = music * 0.16;
    if (this.sfx) this.sfx.gain.value = sfx;
  }

  private buildLoops(): void {
    if (!this.ctx || !this.sfx || !this.noise) return;
    // engine idle
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 52;
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineOsc2.frequency.value = 104;
    const g2 = this.ctx.createGain();
    g2.gain.value = 0.4;
    this.engineOsc.connect(lp);
    this.engineOsc2.connect(g2);
    g2.connect(lp);
    lp.connect(this.engineGain);
    this.engineGain.connect(this.sfx);
    this.engineOsc.start();
    this.engineOsc2.start();
    // wind
    this.windSrc = this.ctx.createBufferSource();
    this.windSrc.buffer = this.noise;
    this.windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 500;
    this.windFilter.Q.value = 0.7;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    this.windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.sfx);
    this.windSrc.start();
  }

  setEngine(throttle: number, speed: number): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc || !this.engineOsc2) return;
    const t = this.ctx.currentTime;
    const target = this.enabled ? 0.035 + throttle * 0.1 : 0;
    this.engineGain.gain.setTargetAtTime(target, t, 0.08);
    this.engineOsc.frequency.setTargetAtTime(48 + speed * 0.5, t, 0.1);
    this.engineOsc2.frequency.setTargetAtTime(96 + speed * 1.0, t, 0.1);
  }

  setWind(w: number): void {
    if (!this.ctx || !this.windGain || !this.windFilter) return;
    const t = this.ctx.currentTime;
    const mag = Math.abs(w);
    this.windGain.gain.setTargetAtTime(this.enabled ? (mag / 12) * 0.1 : 0, t, 0.25);
    this.windFilter.frequency.setTargetAtTime(360 + mag * 55, t, 0.25);
  }

  private now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  private tone(freq: number, endFreq: number, dur: number, type: OscillatorType, vol: number, delay = 0, bus: 'sfx' | 'music' = 'sfx'): void {
    if (!this.ctx || !this.enabled) return;
    const out = bus === 'music' ? this.music : this.sfx;
    if (!out) return;
    const t = this.now() + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noiseBurst(dur: number, vol: number, filterFreq: number, delay = 0, q = 0.8, type: BiquadFilterType = 'lowpass'): void {
    if (!this.ctx || !this.sfx || !this.noise || !this.enabled) return;
    const t = this.now() + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(filterFreq, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, filterFreq * 0.25), t + dur);
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfx);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  click(): void {
    this.tone(660, 420, 0.07, 'triangle', 0.12);
  }

  turret(): void {
    this.tone(220, 340, 0.09, 'sawtooth', 0.05);
  }

  drive(): void {
    this.noiseBurst(0.12, 0.05, 700, 0, 0.6, 'bandpass');
  }

  fire(weapon: WeaponId = 'baby'): void {
    switch (weapon) {
      case 'nuke':
      case 'babyNuke':
        this.tone(180, 50, 0.4, 'sawtooth', 0.34);
        this.noiseBurst(0.5, 0.4, 1400);
        break;
      case 'heavy':
        this.tone(160, 55, 0.3, 'sawtooth', 0.32);
        this.noiseBurst(0.32, 0.34, 1500);
        break;
      case 'airstrike':
        this.tone(900, 300, 0.5, 'sawtooth', 0.16);
        this.noiseBurst(0.5, 0.2, 2400, 0, 1, 'bandpass');
        break;
      case 'homing':
        this.tone(500, 900, 0.25, 'square', 0.16);
        this.noiseBurst(0.2, 0.22, 2000);
        break;
      case 'dirt':
      case 'drill':
      case 'digger':
        this.tone(140, 70, 0.22, 'triangle', 0.26);
        this.noiseBurst(0.2, 0.24, 900);
        break;
      case 'roller':
      case 'bouncer':
        this.tone(300, 160, 0.18, 'triangle', 0.24);
        this.noiseBurst(0.16, 0.2, 1600);
        break;
      case 'napalm':
        this.noiseBurst(0.35, 0.3, 2600, 0, 0.8, 'bandpass');
        this.tone(240, 120, 0.25, 'sawtooth', 0.2);
        break;
      case 'emp':
      case 'shield':
        this.tone(420, 880, 0.28, 'sine', 0.18);
        break;
      case 'mirv':
      case 'funky':
        this.tone(260, 90, 0.22, 'sawtooth', 0.26);
        this.noiseBurst(0.22, 0.26, 1800);
        break;
      default:
        this.tone(220, 70, 0.22, 'sawtooth', 0.28);
        this.noiseBurst(0.22, 0.3, 1800);
    }
  }

  explode(radius: number, weapon: string): void {
    const power = Math.min(1, 0.35 + radius / 180);
    this.noiseBurst(0.45 + power * 0.7, 0.28 + power * 0.45, 320 + (1 - power) * 1500);
    this.tone(140, 34, 0.5 + power * 0.5, 'sine', 0.5 * power + 0.15);
    // debris crackle
    this.noiseBurst(0.3, 0.12, 3200, 0.08, 1.2, 'highpass');
    if (weapon === 'nuke' || weapon === 'babyNuke') {
      this.noiseBurst(1.5, 0.5, 220, 0.06);
      this.tone(60, 24, 1.4, 'sine', 0.55, 0.05);
    } else if (weapon === 'napalm') {
      this.noiseBurst(0.9, 0.22, 1100, 0.05);
    } else if (weapon === 'dirt') {
      this.noiseBurst(0.4, 0.2, 600, 0.02);
      this.tone(90, 50, 0.3, 'triangle', 0.2, 0.02);
    } else if (weapon === 'emp') {
      this.tone(1200, 200, 0.3, 'square', 0.16);
    } else if (weapon === 'drill' || weapon === 'digger') {
      this.noiseBurst(0.5, 0.2, 500, 0.04);
    }
  }

  split(): void {
    this.tone(920, 1500, 0.12, 'triangle', 0.14);
    this.tone(1200, 760, 0.16, 'triangle', 0.1, 0.05);
  }

  shield(): void {
    this.tone(420, 880, 0.28, 'sine', 0.18);
    this.tone(880, 1320, 0.3, 'sine', 0.12, 0.08);
  }

  pickup(): void {
    this.tone(520, 780, 0.12, 'triangle', 0.16);
    this.tone(780, 1040, 0.14, 'triangle', 0.12, 0.08);
  }

  damage(): void {
    this.tone(180, 110, 0.12, 'square', 0.12);
  }

  victory(): void {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, i) => this.tone(n, n, 0.28, 'triangle', 0.22, i * 0.12));
  }

  defeat(): void {
    const notes = [392, 330, 262, 196];
    notes.forEach((n, i) => this.tone(n, n * 0.96, 0.32, 'sawtooth', 0.14, i * 0.14));
  }

  turn(): void {
    this.tone(520, 660, 0.1, 'sine', 0.07);
  }

  /* ------------------------------------------------------------- music */

  setMood(mood: Mood | null): void {
    if (this.mood === mood) return;
    this.mood = mood;
    this.stopScheduler();
    if (mood && this.ctx) this.startScheduler();
  }

  private startScheduler(): void {
    if (!this.ctx || this.musicTimer !== null) return;
    this.step = 0;
    this.nextNote = this.ctx.currentTime + 0.1;
    this.musicTimer = window.setInterval(() => this.schedule(), 120);
  }

  private stopScheduler(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private schedule(): void {
    if (!this.ctx || !this.mood) return;
    const beat = this.mood === 'battle' ? 0.5 : 0.7;
    while (this.nextNote < this.ctx.currentTime + 0.35) {
      this.playStep(this.step, this.nextNote - this.ctx.currentTime, beat);
      this.nextNote += beat;
      this.step++;
    }
  }

  private playStep(step: number, delay: number, beat: number): void {
    const scales: Record<Mood, number[]> = {
      menu: [220, 261.6, 329.6, 392, 440],
      battle: [110, 130.8, 164.8, 196, 220],
      win: [261.6, 329.6, 392, 523.3, 659.3],
    };
    const scale = scales[this.mood ?? 'menu'];
    const bar = Math.floor(step / 4) % 4;
    const roots = [0, 3, 1, 2];
    const root = scale[roots[bar]!]!;
    if (step % 4 === 0) {
      // soft pad chord
      this.tone(root, root, beat * 3.6, 'triangle', 0.5, delay, 'music');
      this.tone(root * 1.5, root * 1.5, beat * 3.6, 'triangle', 0.32, delay, 'music');
      this.tone(root * 2, root * 2, beat * 3.6, 'sine', 0.22, delay, 'music');
    }
    // gentle arpeggio pluck
    const note = scale[(step * 2 + bar) % scale.length]! * 2;
    this.tone(note, note, beat * 0.8, 'sine', 0.28, delay, 'music');
  }

  /* -------------------------------------------------------- lifecycle */

  suspend(): void {
    this.stopScheduler();
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    if (this.mood && this.ctx) this.startScheduler();
  }
}

export function vibrate(ms: number | number[], enabled: boolean): void {
  if (!enabled) return;
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(ms);
    } catch {
      /* ignore */
    }
  }
}