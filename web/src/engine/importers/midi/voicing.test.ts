import { describe, expect, test } from "vitest";
import { blockChords, type QNote } from "./voicing";

const GRID = 120; // a 16th at 480 ticks per quarter
const note = (pitch: number, start: number, end: number): QNote => ({ start, end, pitch, tieStart: false, tieStop: false });

// Ontology: actionTypes.importScore (REQ-005, REQ-007)
describe("blockChords", () => {
  test("REQ-007 importScore: releases one 16th apart make one chord of the longer length", () => {
    expect(blockChords([note(60, 0, 120), note(64, 0, 240)], GRID)).toEqual([note(60, 0, 240), note(64, 0, 240)]);
  });

  test("REQ-007 importScore: repeated eighth chords stay eighths", () => {
    const repeated = [0, 240, 480, 720].flatMap((t) => [note(60, t, t + 120), note(64, t, t + 240)]);
    expect(blockChords(repeated, GRID).map((n) => [n.start, n.end, n.tieStart || n.tieStop])).toEqual(
      [0, 0, 240, 240, 480, 480, 720, 720].map((t) => [t, t + 240, false]),
    );
  });

  test("REQ-007 importScore: releases further apart are still cut and tied", () => {
    expect(blockChords([note(60, 0, 240), note(64, 0, 480)], GRID)).toEqual([
      note(60, 0, 240),
      { ...note(64, 0, 240), tieStart: true },
      { ...note(64, 240, 480), tieStop: true },
    ]);
  });

  test("REQ-007 importScore: a staircase of releases does not chain into one length", () => {
    const ends = blockChords([note(60, 0, 120), note(64, 0, 240), note(67, 0, 360)], GRID)
      .filter((n) => !n.tieStart)
      .map((n) => [n.pitch, n.end]);
    expect(ends).toEqual([[60, 120], [64, 360], [67, 360]]);
  });

  test("REQ-005 importScore: a note stops at the next onset, even when lengthened", () => {
    expect(blockChords([note(60, 0, 120), note(64, 0, 480), note(65, 240, 480)], GRID)).toEqual([
      note(60, 0, 240),
      note(64, 0, 240),
      note(65, 240, 480),
    ]);
  });

  test("leaves its input untouched", () => {
    const input = [note(60, 0, 120), note(64, 0, 240)];
    blockChords(input, GRID);
    expect(input).toEqual([note(60, 0, 120), note(64, 0, 240)]);
  });
});
