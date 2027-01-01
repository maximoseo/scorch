/** Tiny WebAudio synth — no audio assets, unlocked on the first user gesture. */
export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  enabled = true;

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
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 1.2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noise = buf;
    } catch {
      this.ctx = null;
    }
  }

  private now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  private tone(
    freq: number,
    endFreq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    delay = 0,
  ): void {
    if (!this.ctx || !this.master || !this.enabled) return;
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
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noiseBurst(dur: number, vol: number, filterFreq: number, delay = 0, q = 0.8): void {
    if (!this.ctx || !this.master || !this.noise || !this.enabled) return;
    const t = this.now() + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, filterFreq * 0.25), t + dur);
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  click(): void {
    this.tone(660, 420, 0.07, 'triangle', 0.12);
  }

  fire(): void {
    this.tone(220, 70, 0.22, 'sawtooth', 0.28);
    this.noiseBurst(0.22, 0.3, 1800);
  }

  explode(radius: number, weapon: string): void {
    const power = Math.min(1, 0.35 + radius / 180);
    this.noiseBurst(0.45 + power * 0.7, 0.28 + power * 0.45, 320 + (1 - power) * 1500);
    this.tone(140, 34, 0.5 + power * 0.5, 'sine', 0.5 * power + 0.15);
    if (weapon === 'nuke' || weapon === 'babyNuke') {
      this.noiseBurst(1.5, 0.5, 220, 0.06);
      this.tone(60, 24, 1.4, 'sine', 0.55, 0.05);
    }
    if (weapon === 'napalm') {
      this.noiseBurst(0.9, 0.22, 1100, 0.05);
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
