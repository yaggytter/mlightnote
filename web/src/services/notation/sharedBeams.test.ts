import { describe, expect, test, vi } from "vitest";
import { commonLine } from "./sharedBeams";
import { pinStemDirection } from "./stemDirection";

vi.mock("opensheetmusicdisplay", () => ({ StemDirectionType: {} }));

const UP = 1;
const DOWN = -1;

// Ontology: objectTypes.NotationView (REQ-014)
describe("commonLine", () => {
  test("REQ-014 takes the outermost voice's line", () => {
    const upper = { x: 0, y: 10, slope: 0.1 };
    const lower = { x: 0, y: 40, slope: 0 };
    expect(commonLine([lower, upper], 0, 100, UP)).toEqual(upper);
    expect(commonLine([lower, upper], 0, 100, DOWN)).toEqual(lower);
  });

  test("REQ-014 moves out where another voice's line would reach further", () => {
    const flat = { x: 0, y: 10, slope: 0 };
    const steep = { x: 0, y: 30, slope: -0.25 }; // 5 at x = 100, above the flat one
    expect(commonLine([flat, steep], 0, 100, UP)).toEqual({ x: 0, y: 5, slope: 0 });
  });
});

test("REQ-014 a pinned stem ignores being turned over", () => {
  let direction = UP;
  const note = { getStemDirection: () => direction, setStemDirection: (d = UP) => (direction = d) };
  pinStemDirection(note);
  note.setStemDirection(DOWN);
  expect(direction).toBe(UP);
});
