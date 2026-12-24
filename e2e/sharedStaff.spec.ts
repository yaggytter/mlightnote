import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { importFile } from "./helpers";

const FIXTURE = path.resolve(__dirname, "..", "testdata", "shared-staff.musicxml");

/** The drawn paths' coordinates, rounded so that exact overlaps compare equal. */
async function coordinates(page: Page, selector: string): Promise<number[][]> {
  return page.locator(`.score-viewer__canvas svg ${selector}`).evaluateAll((paths) =>
    paths.map((p) => (p.getAttribute("d") ?? "").match(/-?[\d.]+/g)!.map((n) => Math.round(Number(n)))),
  );
}
const distinct = (shapes: number[][]) => new Set(shapes.map((s) => s.join(" "))).size;

// Drawing order is measure by measure. The voices' beams: 2 + 2 in measure 1
// (dotted figure), 2 + 2 in measure 2 (sixteenths), 2 + 2 in measure 4.
// Ontology: objectTypes.NotationView (REQ-014)
test("REQ-014 voices in the same rhythm share one set of beams", async ({ page }) => {
  await importFile(page, FIXTURE);
  const beams = await coordinates(page, ".vf-beam path");
  expect(beams).toHaveLength(12);
  expect(distinct(beams.slice(0, 4))).toBe(2); // in unison
  expect(distinct(beams.slice(4, 8))).toBe(2); // a sixth apart
  expect(distinct(beams.slice(8))).toBe(4); // different rhythms keep their own
});

test("REQ-014 stems keep the direction the score gives", async ({ page }) => {
  await importFile(page, FIXTURE);
  const stems = await coordinates(page, "path.vf-stem");
  const heights = stems.map(([, y0, , y1]) => y0 - y1);
  // Only the low voice's one dotted quarter points down.
  expect(heights.filter((h) => h < 0)).toHaveLength(1);
  // A stem turned over inside a beam used to run on across the staff.
  expect(Math.max(...heights.map(Math.abs))).toBeLessThan(75);
});
