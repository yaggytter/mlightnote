import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { importFile } from "./helpers";

const FIXTURE = path.resolve(__dirname, "..", "testdata", "beams.musicxml");
const SPLIT_FIXTURE = path.resolve(__dirname, "..", "testdata", "split-beams.musicxml");

interface Beam {
  group: string;
  top: number;
  bottom: number;
}

/** Each drawn beam's top and bottom at its left edge, in SVG units. */
async function beams(page: Page): Promise<Beam[]> {
  return page.locator(".score-viewer__canvas svg .vf-beam").evaluateAll((groups) =>
    groups.map((g) => {
      const n = (g.querySelector("path")?.getAttribute("d") ?? "").match(/-?[\d.]+/g)!.map(Number);
      return { group: g.id.replace(/-beam\d+$/, ""), top: Math.min(n[1], n[3]), bottom: Math.max(n[1], n[3]) };
    }),
  );
}

// Ontology: objectTypes.NotationView (REQ-013)
test("REQ-013 stacked beams leave a visible gap between them", async ({ page }) => {
  await importFile(page, FIXTURE);
  const byGroup = Map.groupBy(await beams(page), (b) => b.group);
  const stacks = [...byGroup.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => a.top - b.top));
  expect(stacks.length).toBeGreaterThanOrEqual(6);
  for (const stack of stacks) {
    const thickness = stack[0].bottom - stack[0].top;
    for (let i = 1; i < stack.length; i++) {
      // VexFlow's own gap is 0.5 of a beam, which one staff line fills.
      expect((stack[i].top - stack[i - 1].bottom) / thickness).toBeCloseTo(0.8, 1);
    }
  }
});

// The fixture's notes in drawing order: 16 sixteenths, 11 in mixed groups,
// one plain quarter, 8 thirty-seconds, 4 eighths, 2 grace notes.
test("REQ-013 stems grow with the number of beams, and eighths keep theirs", async ({ page }) => {
  await importFile(page, FIXTURE);
  const stems = await page.locator(".score-viewer__canvas svg path.vf-stem").evaluateAll((paths) =>
    paths.map((p) => {
      const n = (p.getAttribute("d") ?? "").match(/-?[\d.]+/g)!.map(Number);
      return Math.abs(n[1] - n[3]);
    }),
  );
  expect(stems).toHaveLength(42);
  const shortest = (from: number, count: number) => Math.min(...stems.slice(from, from + count));

  // VexFlow draws about 34 for every beamed value.
  expect(shortest(0, 16)).toBeGreaterThan(38);
  expect(shortest(28, 8)).toBeGreaterThan(46);
  expect(shortest(36, 4)).toBeLessThan(35);
});

// Six beats of four 16ths, each written with its second beam cut in two.
// Ontology: objectTypes.NotationView (REQ-015)
test("REQ-015 four 16ths in a beat share two unbroken beams", async ({ page }) => {
  await importFile(page, SPLIT_FIXTURE);
  expect(await beams(page)).toHaveLength(6 * 2); // 6 * 3 as the file has them
});
