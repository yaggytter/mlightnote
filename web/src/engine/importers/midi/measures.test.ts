import { describe, expect, test } from "vitest";
import { midiNote } from "../../domain/pitch";
import { EVENT_NOTE } from "../../domain/types";
import { buildMeasures, EventBudget } from "./measures";
import type { RawNote } from "./notes";

const DIVISION = 480;
const raw = (pitch: number, startTick: number, endTick: number) => ({ pitch, startTick, endTick }) as RawNote;

function noteTypes(notes: RawNote[]): [number, string, boolean][] {
  const [measure] = buildMeasures(new Map([[1, notes]]), null, null, [{ startTick: 0, endTick: 4 * DIVISION, num: 4, den: 4 }] as never, DIVISION / 4, DIVISION, null, new EventBudget());
  return measure.Voices!.flatMap((v) => v.Events!)
    .filter((e) => e.Kind === EVENT_NOTE)
    .map((e) => [midiNote(e.Pitch!), e.NoteType, e.TieStart || e.TieStop]);
}

// Ontology: actionTypes.importScore (REQ-007)
describe("buildMeasures", () => {
  test("REQ-007 importScore: releases one triplet eighth apart make one chord in a triplet beat", () => {
    // 220 and 260 fall on different triplet steps (160 and 320) though 40 ticks apart.
    const notes = noteTypes([raw(60, 0, 220), raw(64, 0, 260), raw(67, 320, 470)]);

    expect(notes).toEqual([[60, "quarter", false], [64, "quarter", false], [67, "eighth", false]]);
  });
});
