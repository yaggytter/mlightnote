import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchSoundFont, SoundFontDownloadError } from "./soundFontAsset";

const signal = new AbortController().signal;
const serve = (files: Record<string, Uint8Array<ArrayBuffer> | null>) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (files[url] ? new Response(files[url]) : new Response("", { status: 404 }))));

describe("fetchSoundFont", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("joins the parts in order and reports progress up to 1", async () => {
    serve({ a: new Uint8Array([1, 2, 3]), b: new Uint8Array([4]) });
    const onProgress = vi.fn();
    const data = await fetchSoundFont({ bytes: 4, urls: ["a", "b"] }, signal, onProgress);
    expect([...new Uint8Array(data)]).toEqual([1, 2, 3, 4]);
    expect(onProgress).toHaveBeenLastCalledWith(1);
  });

  it("marks every failure as a download failure, so that the app can say so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await expect(fetchSoundFont({ bytes: 4, urls: ["a"] }, signal, () => {})).rejects.toBeInstanceOf(SoundFontDownloadError);
  });

  it("rejects a missing part and a download of the wrong size", async () => {
    serve({ a: new Uint8Array([1, 2, 3]) });
    await expect(fetchSoundFont({ bytes: 4, urls: ["a", "b"] }, signal, () => {})).rejects.toThrow("404");
    await expect(fetchSoundFont({ bytes: 4, urls: ["a"] }, signal, () => {})).rejects.toThrow("incomplete");
    await expect(fetchSoundFont({ bytes: 2, urls: ["a"] }, signal, () => {})).rejects.toThrow("larger");
  });
});
