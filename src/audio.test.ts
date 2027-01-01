import { afterEach, expect, it, vi } from 'vitest';
import { Synth } from './audio';
import { WEAPON_ORDER } from './sim/weapons';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('runs engine and wind only in audible battles and cancels queued notes', () => {
  vi.useFakeTimers();
  function node() {
    const param = { value: 0, setTargetAtTime: vi.fn(), setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
    return { gain: param, frequency: param, Q: param, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() };
  }
  class Context {
    sampleRate = 8;
    currentTime = 0;
    state = 'running';
    createGain = node;
    createBiquadFilter = node;
    createBufferSource = node;
    createBuffer() { return { getChannelData: () => new Float32Array(12) }; }
    createOscillator = node;
    suspend() { this.state = 'suspended'; }
    resume() { this.state = 'running'; }
  }
  vi.stubGlobal('window', { AudioContext: Context, setInterval, clearInterval });
  const synth = new Synth();
  const frame = () => { synth.setEngine(1, 40); synth.setWind(8); };
  const sources = () => [synth['engineOsc'], synth['engineOsc2'], synth['windSrc']];
  const expectStopped = (loops: ReturnType<typeof sources>) => {
    for (const loop of loops) {
      expect(loop!.stop).toHaveBeenCalledOnce();
      expect(loop!.disconnect).toHaveBeenCalledOnce();
    }
    expect(sources()).toEqual([null, null, null]);
  };

  synth.setMood('menu');
  synth.unlock();
  frame();
  expect(sources()).toEqual([null, null, null]);
  synth.setMood('battle');
  frame();
  const initial = sources();
  frame();
  expect(sources()).toEqual(initial);
  for (const loop of initial) expect(loop!.start).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(200);
  const notes = [...synth['notes']];
  expect(notes.length).toBeGreaterThan(0);
  synth.suspend();
  frame();
  expectStopped(initial);
  expect(vi.getTimerCount()).toBe(0);
  for (const osc of notes) expect(osc.disconnect).toHaveBeenCalledOnce();

  synth.resume();
  synth.resume();
  expect(vi.getTimerCount()).toBe(1);
  frame();
  const resumed = sources();
  vi.advanceTimersByTime(200);
  const queued = [...synth['notes']];
  expect(queued.length).toBeGreaterThan(0);
  synth.setMood('win');
  expectStopped(resumed);
  for (const note of queued) expect(note.disconnect).toHaveBeenCalledOnce();

  synth.setMood('battle');
  frame();
  const playing = sources();
  synth.enabled = false;
  frame();
  expectStopped(playing);
  expect(synth['master']!.gain.value).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  synth.enabled = true;
  frame();
  const unmuted = sources();
  synth.setVolumes(0.7, 0);
  frame();
  expectStopped(unmuted);
  synth.setVolumes(0.7, 0.9);
  frame();
  const active = sources();
  synth.silenceBattle();
  synth.silenceBattle();
  expectStopped(active);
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
