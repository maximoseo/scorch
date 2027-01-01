import { afterEach, expect, it, vi } from 'vitest';
import { Synth } from './audio';
import { WEAPON_ORDER } from './sim/weapons';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('cancels queued notes across background, mute and mood changes and fades both loops', () => {
  vi.useFakeTimers();
  function node() {
    const param = { value: 0, setTargetAtTime: vi.fn(), setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
    return { gain: param, frequency: param, Q: param, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() };
  }
  const oscillators: ReturnType<typeof node>[] = [];
  const gains: ReturnType<typeof node>[] = [];
  class Context {
    sampleRate = 8;
    currentTime = 0;
    state = 'running';
    createGain() { const g = node(); gains.push(g); return g; }
    createBiquadFilter = node;
    createBufferSource = node;
    createBuffer() { return { getChannelData: () => new Float32Array(12) }; }
    createOscillator() { const osc = node(); oscillators.push(osc); return osc; }
    suspend() { this.state = 'suspended'; }
    resume() { this.state = 'running'; }
  }
  vi.stubGlobal('window', { AudioContext: Context, setInterval, clearInterval });
  const synth = new Synth();
  synth.setMood('battle');
  synth.unlock();
  synth.setEngine(1, 40);
  synth.setWind(8);
  vi.advanceTimersByTime(200);
  const notes = oscillators.slice(2);
  expect(notes.length).toBeGreaterThan(0);
  synth.suspend();
  expect(vi.getTimerCount()).toBe(0);
  for (const osc of notes) expect(osc.disconnect).toHaveBeenCalledOnce();
  synth.resume();
  synth.resume();
  expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(200);
  synth.setMood('win');
  for (const index of [3, 5]) expect(gains[index]!.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 0, 0.02);
  expect(oscillators.at(-1)!.disconnect).toHaveBeenCalledOnce();
  synth.enabled = false;
  expect(gains[0]!.gain.value).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

it('gives each weapon a distinct launch envelope', () => {
  const synth = new Synth();
  const calls: unknown[] = [];
  Object.assign(synth, { tone: (...args: unknown[]) => calls.push(args), noiseBurst: (...args: unknown[]) => calls.push(args) });
  const profiles = WEAPON_ORDER.map(id => {
    calls.length = 0;
    synth.fire(id);
    expect(calls.length).toBeGreaterThan(0);
    return JSON.stringify(calls);
  });
  expect(new Set(profiles).size).toBe(WEAPON_ORDER.length);
});
