import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { importFile, trackExternalRequests } from "./helpers";

const SCORE = path.resolve(__dirname, "..", "testdata", "trio.musicxml");
const hasSoundFont = fs.existsSync(path.resolve(__dirname, "..", "soundfont", "GeneralUser-GS.sf2"));

const toggle = (page: Page) => page.getByRole("button", { name: "高音質シンセ" });

/** The loudest peak at the audio output during `ms`, read from an analyser added to every context. */
async function outputPeak(page: Page, ms: number): Promise<number> {
  return page.evaluate(async (duration) => {
    const taps = (window as unknown as { taps: AnalyserNode[] }).taps;
    const samples = new Float32Array(2048);
    let peak = 0;
    for (const end = performance.now() + duration; performance.now() < end; ) {
      for (const tap of taps) {
        tap.getFloatTimeDomainData(samples);
        for (const v of samples) peak = Math.max(peak, Math.abs(v));
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    return peak;
  }, ms);
}

// Ontology: actionTypes.setHighQualitySynth
test.describe("high-quality synth", () => {
  test("REQ-022 cannot be chosen when the site has no SoundFont", async ({ page }) => {
    test.skip(hasSoundFont, "soundfont/GeneralUser-GS.sf2 is present");
    await importFile(page, SCORE);
    await expect(toggle(page)).toBeDisabled();
  });

  test("REQ-023 downloads only after consent, then plays with it", async ({ page }) => {
    test.skip(!hasSoundFont, "soundfont/GeneralUser-GS.sf2 not present");
    await page.addInitScript(() => {
      const taps: AnalyserNode[] = [];
      const oscillators = { count: 0 };
      Object.assign(window, { taps, oscillators });
      const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => AudioNode;
      AudioNode.prototype.connect = function patched(this: AudioNode, ...args: unknown[]) {
        if (args[0] instanceof AudioDestinationNode) {
          const tap = this.context.createAnalyser();
          connect.call(this, tap);
          taps.push(tap);
        }
        return connect.apply(this, args);
      } as typeof AudioNode.prototype.connect;
      const create = AudioContext.prototype.createOscillator;
      AudioContext.prototype.createOscillator = function patched(this: AudioContext) {
        oscillators.count++;
        return create.call(this);
      };
    });
    const external = trackExternalRequests(page);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const synthRequests: string[] = [];
    page.on("request", (r) => {
      // The dev server also answers "?url" with a one-line module: not the synth itself.
      if (/soundfont-.*\.bin|libfluidsynth.*\.js$/.test(r.url())) synthRequests.push(r.url());
    });
    await importFile(page, SCORE);

    await toggle(page).click();
    await expect(page.getByRole("dialog")).toContainText("通信が発生します");
    await page.getByRole("button", { name: "キャンセル" }).click();
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "false");
    expect(synthRequests).toEqual([]);

    await toggle(page).click();
    await page.getByRole("button", { name: "読み込んで使う" }).click();
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(/読み込み中|準備中/)).toHaveCount(0, { timeout: 30_000 });
    expect(synthRequests.length).toBeGreaterThan(1);

    await page.getByRole("button", { name: "再生", exact: true }).click();
    const playing = await outputPeak(page, 1500);
    expect(playing).toBeGreaterThan(0.01);
    expect(playing).toBeLessThan(1); // no clipping
    expect(await page.evaluate(() => (window as unknown as { oscillators: { count: number } }).oscillators.count)).toBe(0);

    await page.getByRole("button", { name: "停止", exact: true }).click();
    await page.waitForTimeout(300); // audio already handed to the output
    expect(await outputPeak(page, 200)).toBeLessThan(0.002);
    expect(external).toEqual([]);
    expect(errors).toEqual([]);
  });
});
