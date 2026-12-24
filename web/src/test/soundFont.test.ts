// @vitest-environment node
import { describe, expect, it } from "vitest";
import { assertSoundFont, PART_BYTES, splitSoundFont } from "../../soundFont.ts";

// The build plugin that ships the SoundFont (web/soundFont.ts).
describe("soundFont plugin", () => {
  it("splits the file into parts that fit static hosts and join back to the original", () => {
    const data = Buffer.from([1, 2, 3, 4, 5]);
    const parts = splitSoundFont(data, 2);
    expect(parts).toHaveLength(3);
    expect(Buffer.concat(parts.map((p) => p.data)).equals(data)).toBe(true);
    expect(PART_BYTES).toBeLessThan(25 * 1024 * 1024);
  });

  it("names the parts after the content, so a new file is never served from an old cache", () => {
    expect(splitSoundFont(Buffer.from("a"))[0].fileName).not.toBe(splitSoundFont(Buffer.from("b"))[0].fileName);
  });

  it("stops the build on a file that is not a SoundFont, such as a saved web page", () => {
    expect(() => assertSoundFont(Buffer.from("<!doctype html><title>404</title>"), "x.sf2")).toThrow("not a SoundFont");
    expect(() => assertSoundFont(Buffer.from("RIFF\0\0\0\0sfbkLIST"), "x.sf2")).not.toThrow();
  });
});
