import type { TimedNote } from "./noteQueue";

// What the page and the audio worklet say to each other.
export const LOADER_PROCESSOR = "mlightnote-soundfont-loader";
export const PART_PROCESSOR = "mlightnote-soundfont-part";

export type LoaderReply = { ok: true } | { ok: false; message: string };
export type PartMessage = { type: "note"; note: TimedNote } | { type: "silence" };
export interface PartOptions {
  percussion: boolean;
}
