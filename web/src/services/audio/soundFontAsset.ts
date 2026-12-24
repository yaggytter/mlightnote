import asset from "virtual:soundfont";

export interface SoundFontAsset {
  bytes: number;
  /** The file in order, split to fit static hosts' size limits. */
  urls: string[];
}

/** The SoundFont this site ships, or null when it was built without one. */
export const soundFontAsset: SoundFontAsset | null = asset;

/** The SoundFont did not arrive, or not whole. */
export class SoundFontDownloadError extends Error {}

/** Downloads the parts and joins them. onProgress gets 0–1. Fails with SoundFontDownloadError. */
export async function fetchSoundFont(source: SoundFontAsset, signal: AbortSignal, onProgress: (ratio: number) => void): Promise<ArrayBuffer> {
  try {
    return await download(source, signal, onProgress);
  } catch (e) {
    throw new SoundFontDownloadError(e instanceof Error ? e.message : String(e), { cause: e });
  }
}

async function download(source: SoundFontAsset, signal: AbortSignal, onProgress: (ratio: number) => void): Promise<ArrayBuffer> {
  const data = new Uint8Array(source.bytes);
  let offset = 0;
  for (const url of source.urls) {
    const response = await fetch(url, { signal });
    if (!response.ok || !response.body) throw new Error(`SoundFont request failed: ${response.status}`);
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > data.length) throw new Error("SoundFont is larger than expected");
      data.set(value, offset);
      offset += value.length;
      onProgress(offset / data.length);
    }
  }
  if (offset !== data.length) throw new Error("SoundFont is incomplete");
  return data.buffer;
}
