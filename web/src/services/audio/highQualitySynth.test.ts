import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioEngine } from "./AudioEngine";
import type { LoadSampledSynth, SampledSynth } from "./SoundFontSynth";

const ASSET = { bytes: 10, urls: ["a"] };

/** Web Audio with nodes that accept anything; oscillators mark the built-in synth. */
function fakeContext() {
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = () => {
    const self = { gain: param(), pan: param(), frequency: param(), detune: param(), connect: (to: unknown) => to, start() {}, stop() {}, setPeriodicWave() {} };
    return self;
  };
  return {
    currentTime: 0,
    state: "running",
    destination: node(),
    createGain: node,
    createStereoPanner: node,
    createAnalyser: node,
    createBiquadFilter: node,
    createPeriodicWave: () => ({}),
    createOscillator: vi.fn(node),
    close: vi.fn(async () => {}),
  };
}

// Ontology: actionTypes.setHighQualitySynth
describe("high-quality synth", () => {
  let ctx: ReturnType<typeof fakeContext>;
  let sampled: { note: ReturnType<typeof vi.fn<SampledSynth["note"]>>; silence: ReturnType<typeof vi.fn<SampledSynth["silence"]>> };
  let load: ReturnType<typeof vi.fn<LoadSampledSynth>>;

  const note = (startSeconds: number, partId = "p1") => ({ partId, staff: 1, startSeconds, durationSeconds: 1, midiNote: 60, velocity: 80, measureIndex: 0 });
  const mix = (partId: string, program: number, percussion = false) => ({ partId, program, volume: 0.8, pan: 0, muted: false, solo: false, percussion });
  const plan = { events: [note(0), note(0, "dr"), note(2)], totalSeconds: 10, parts: [mix("p1", 40), mix("dr", 0, true)] };

  beforeEach(() => {
    vi.useFakeTimers();
    ctx = fakeContext();
    vi.stubGlobal("AudioContext", vi.fn(function AudioContextStub() { return ctx; }));
    sampled = { note: vi.fn<SampledSynth["note"]>(), silence: vi.fn<SampledSynth["silence"]>() };
    load = vi.fn<LoadSampledSynth>(async () => sampled);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("starts with the built-in synth and loads nothing", async () => {
    const engine = new AudioEngine(ASSET, load);
    engine.loadPlan({ ...plan, events: [note(0)] });
    await engine.play();
    expect(engine.getSynth()).toBe("builtin");
    expect(ctx.createOscillator).toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });

  it("plays every part's notes, with its program or as drums, once switched on", async () => {
    const engine = new AudioEngine(ASSET, load);
    engine.loadPlan(plan);
    engine.setRate(0.5);
    expect(await engine.useHighQualitySynth(true)).toBe(true);
    await engine.play();

    expect(ctx.createOscillator).not.toHaveBeenCalled();
    const calls = sampled.note.mock.calls.map(([partId, percussion, , n]) => ({ partId, percussion, ...n }));
    expect(calls).toEqual([
      { partId: "p1", percussion: false, startAt: 0, endAt: 2, key: 60, velocity: 80, program: 40 },
      { partId: "dr", percussion: true, startAt: 0, endAt: 2, key: 60, velocity: 80, program: 0 },
    ]);
  });

  it("switches while playing without moving, from the next note on", async () => {
    const engine = new AudioEngine(ASSET, load);
    engine.loadPlan({ ...plan, events: [note(0), note(2)] });
    await engine.play();
    ctx.currentTime = 1;
    await engine.useHighQualitySynth(true);
    expect(engine.getStatus()).toBe("playing");
    expect(engine.getPositionSeconds()).toBe(1);
    expect(sampled.note).not.toHaveBeenCalled();

    ctx.currentTime = 1.9;
    await vi.advanceTimersByTimeAsync(40);
    expect(sampled.note).toHaveBeenCalledTimes(1);
  });

  it("silences the sampled notes on pause", async () => {
    const engine = new AudioEngine(ASSET, load);
    engine.loadPlan(plan);
    await engine.useHighQualitySynth(true);
    await engine.play();
    sampled.silence.mockClear();
    engine.pause();
    expect(sampled.silence).toHaveBeenCalled();
  });

  it("REQ-023 setHighQualitySynth: rejects loading without consent", async () => {
    const engine = new AudioEngine(ASSET, load);
    await expect(engine.useHighQualitySynth(false)).rejects.toThrow("not agreed");
    expect(load).not.toHaveBeenCalled();
    expect(engine.getSynth()).toBe("builtin");
  });

  it("needs neither consent nor loading the second time", async () => {
    const engine = new AudioEngine(ASSET, load);
    await engine.useHighQualitySynth(true);
    engine.useBuiltinSynth();
    expect(engine.getSynth()).toBe("builtin");
    expect(await engine.useHighQualitySynth(false)).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("REQ-022 setHighQualitySynth: rejects when the site ships no SoundFont", async () => {
    const engine = new AudioEngine(null, load);
    await expect(engine.useHighQualitySynth(true)).rejects.toThrow("no SoundFont");
    expect(engine.getSynth()).toBe("builtin");
  });

  it("REQ-022 setHighQualitySynth: keeps the built-in synth when loading fails, and can try again", async () => {
    load.mockRejectedValueOnce(new Error("offline"));
    const engine = new AudioEngine(ASSET, load);
    await expect(engine.useHighQualitySynth(true)).rejects.toThrow("offline");
    expect(engine.getSynth()).toBe("builtin");
    expect(await engine.useHighQualitySynth(true)).toBe(true);
  });

  it("gives up a load that is switched off before it ends", async () => {
    load.mockImplementationOnce((_ctx, _asset, signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))));
    const engine = new AudioEngine(ASSET, load);
    const enabling = engine.useHighQualitySynth(true);
    engine.useBuiltinSynth();
    expect(await enabling).toBe(false);
    expect(engine.getSynth()).toBe("builtin");
  });
});
