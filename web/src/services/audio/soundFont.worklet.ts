// Runs in the AudioWorklet: FluidSynth (js-synthesizer) voices for the
// high-quality synth. libfluidsynth is loaded into the same scope first, as
// its own unmodified file (LGPL; APP_DESIGN.md §16.6).
import { Synthesizer, waitForReady } from "js-synthesizer";
import { NoteQueue, type TimedNote } from "./noteQueue";
import { LOADER_PROCESSOR, PART_PROCESSOR, type LoaderReply, type PartMessage, type PartOptions } from "./soundFontProtocol";

declare const currentTime: number;
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new (options: { processorOptions: PartOptions }) => AudioWorkletProcessor): void;
/** The part of libfluidsynth's API that js-synthesizer does not wrap. */
declare const AudioWorkletGlobalScope: {
  wasmModule: {
    _fluid_synth_get_sfont(synth: number, index: number): number;
    _fluid_synth_add_sfont(synth: number, soundFont: number): number;
  };
};

const PITCHED_CHANNEL = 0;
const DRUM_CHANNEL = 9; // General MIDI channel 10
/** Measured to sound about as loud as the built-in synth. */
const GAIN = 1;
const POLYPHONY = 128;
/** Long enough for a crash cymbal and the reverb to die away. */
const TAIL_SECONDS = 10;

/**
 * The SoundFont takes tens of megabytes, so it is held once, by a synth that
 * is never rendered, and shared by every part's synth. No synth is ever
 * closed on its own (that would free the shared samples): all go away
 * together with the AudioContext.
 */
let sharedSoundFont: number | null = null;

async function loadSoundFont(data: ArrayBuffer): Promise<void> {
  await waitForReady();
  if (sharedSoundFont !== null) return;
  const owner = new Synthesizer();
  owner.init(sampleRate);
  await owner.loadSFont(data);
  sharedSoundFont = AudioWorkletGlobalScope.wasmModule._fluid_synth_get_sfont(owner.getRawSynthesizer(), 0);
}

class LoaderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      const reply = (message: LoaderReply) => this.port.postMessage(message);
      loadSoundFont(event.data).then(
        () => reply({ ok: true }),
        (e: unknown) => reply({ ok: false, message: String(e) }),
      );
    };
  }

  process(): boolean {
    return false;
  }
}

/** Plays one part, so that the mixer can treat each part's sound separately. */
class PartProcessor extends AudioWorkletProcessor {
  private readonly synth = new Synthesizer();
  private readonly queue = new NoteQueue();
  private readonly channel: number;
  private program = -1;
  private silencing = false;
  /** After silencing: the reverb still decays inside, but is not heard. */
  private muted = false;
  private soundsUntil = 0;

  constructor(options: { processorOptions: PartOptions }) {
    super();
    if (sharedSoundFont === null) throw new Error("the SoundFont is not loaded");
    this.channel = options.processorOptions.percussion ? DRUM_CHANNEL : PITCHED_CHANNEL;
    this.synth.init(sampleRate, { polyphony: POLYPHONY, initialGain: GAIN });
    AudioWorkletGlobalScope.wasmModule._fluid_synth_add_sfont(this.synth.getRawSynthesizer(), sharedSoundFont);
    this.port.onmessage = (event: MessageEvent<PartMessage>) => this.receive(event.data);
  }

  private receive(message: PartMessage): void {
    if (message.type === "note") {
      this.queue.add(message.note);
      return;
    }
    this.queue.clear();
    this.silencing = true;
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const output = outputs[0];
    if (this.silencing) {
      this.fadeOut(output);
      return true;
    }
    if (this.queue.active) this.soundsUntil = currentTime + TAIL_SECONDS;
    else if (currentTime > this.soundsUntil) return true; // silent: spend nothing on it

    const { off, on } = this.queue.takeUntil(currentTime + output[0].length / sampleRate);
    for (const key of off) this.synth.midiNoteOff(this.channel, key);
    for (const note of on) this.start(note);
    this.synth.render(output);
    if (on.length > 0) this.muted = false;
    if (this.muted) for (const samples of output) samples.fill(0);
    return true;
  }

  private start(note: TimedNote): void {
    if (this.channel === PITCHED_CHANNEL && note.program !== this.program) {
      this.synth.midiProgramChange(this.channel, note.program);
      this.program = note.program;
    }
    this.synth.midiNoteOn(this.channel, note.key, note.velocity);
  }

  /** One last block that ends at zero, so that stopping does not click. */
  private fadeOut(output: Float32Array[]): void {
    this.synth.render(output);
    for (const samples of output) {
      for (let i = 0; i < samples.length; i++) samples[i] *= 1 - (i + 1) / samples.length;
    }
    this.synth.midiAllSoundsOff(this.channel);
    this.silencing = false;
    this.muted = true;
  }
}

registerProcessor(LOADER_PROCESSOR, LoaderProcessor);
registerProcessor(PART_PROCESSOR, PartProcessor);
