import fluidSynthUrl from "js-synthesizer/externals/libfluidsynth-2.4.6.js?url";
import type { TimedNote } from "./noteQueue";
import { fetchSoundFont, type SoundFontAsset } from "./soundFontAsset";
import { LOADER_PROCESSOR, PART_PROCESSOR, type LoaderReply, type PartMessage, type PartOptions } from "./soundFontProtocol";
import workletUrl from "./soundFont.worklet.ts?worker&url";

/** Plays notes with a SoundFont; one audio node per part, for the mixer. */
export interface SampledSynth {
  /** Schedules a note of a part, whose sound goes into `out`. */
  note(partId: string, percussion: boolean, out: AudioNode, note: TimedNote): void;
  /** Stops everything sounding or scheduled. */
  silence(): void;
}

export type LoadSampledSynth = (ctx: AudioContext, asset: SoundFontAsset, signal: AbortSignal, onProgress: (ratio: number) => void) => Promise<SampledSynth>;

function sendToWorklet(ctx: AudioContext, data: ArrayBuffer): Promise<void> {
  return new Promise((resolve, reject) => {
    const loader = new AudioWorkletNode(ctx, LOADER_PROCESSOR, { numberOfInputs: 0 });
    loader.onprocessorerror = () => reject(new Error("the audio worklet failed"));
    loader.port.onmessage = (event: MessageEvent<LoaderReply>) => {
      if (event.data.ok) resolve();
      else reject(new Error(event.data.message));
    };
    loader.port.postMessage(data, [data]);
  });
}

/** Downloads the SoundFont and the synthesizer, and starts them in the audio worklet. */
export const loadSoundFontSynth: LoadSampledSynth = async (ctx, asset, signal, onProgress) => {
  const data = await fetchSoundFont(asset, signal, onProgress);
  await ctx.audioWorklet.addModule(fluidSynthUrl);
  await ctx.audioWorklet.addModule(workletUrl);
  signal.throwIfAborted();
  await sendToWorklet(ctx, data);

  const nodes = new Map<string, AudioWorkletNode>();
  const nodeFor = (partId: string, percussion: boolean, out: AudioNode): AudioWorkletNode => {
    const existing = nodes.get(partId);
    if (existing) return existing;
    const processorOptions: PartOptions = { percussion };
    const node = new AudioWorkletNode(ctx, PART_PROCESSOR, { numberOfInputs: 0, outputChannelCount: [2], processorOptions });
    node.connect(out);
    nodes.set(partId, node);
    return node;
  };
  const send = (node: AudioWorkletNode, message: PartMessage) => node.port.postMessage(message);
  return {
    note: (partId, percussion, out, note) => send(nodeFor(partId, percussion, out), { type: "note", note }),
    silence: () => nodes.forEach((node) => send(node, { type: "silence" })),
  };
};
