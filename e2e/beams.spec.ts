import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { importFile } from "./helpers";

const FIXTURE = path.resolve(__dirname, "..", "testdata", "beams.musicxml");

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
