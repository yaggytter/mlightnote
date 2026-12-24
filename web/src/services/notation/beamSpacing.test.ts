import { describe, expect, test, vi } from "vitest";
import { stemExtra, type VexBeam } from "./beamSpacing";

vi.mock("opensheetmusicdisplay", () => ({ VexFlowMeasure: class {}, StemDirectionType: {} }));

const beam = (beamCounts: number[], width = 5, extension = 0): VexBeam =>
  ({
    notes: beamCounts.map((beam_count) => ({ getGlyph: () => ({ beam_count, stem_up_extension: extension, stem_down_extension: extension }) })),
    stem_direction: 1,
    render_options: { beam_width: width },
  }) as unknown as VexBeam;

// What is left of a 35px stem (plus extension) under the innermost beam.
const visibleStem = (count: number, extension: number) => 35 + extension + stemExtra(beam([count], 5, extension)) - 5 - (count - 1) * 9;

// Ontology: objectTypes.NotationView (REQ-013)
describe("stemExtra", () => {
  test("REQ-013 keeps two and a half staff spaces of stem inside 16th to 64th beams", () => {
    expect(visibleStem(2, 0)).toBeGreaterThanOrEqual(25);
    expect(visibleStem(3, 9)).toBeGreaterThanOrEqual(25);
    expect(visibleStem(4, 13)).toBeGreaterThanOrEqual(25);
  });

  test("REQ-013 fits the group's shortest value, and leaves eighths and grace notes alone", () => {
    expect(stemExtra(beam([1, 2, 2]))).toBe(stemExtra(beam([2])));
    expect(stemExtra(beam([1, 1]))).toBe(0);
    expect(stemExtra(beam([2, 2], 3))).toBe(0);
  });
});
