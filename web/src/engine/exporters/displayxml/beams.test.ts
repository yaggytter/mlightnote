import { expect, test } from "vitest";
import { add, isZero, rat, type Rational } from "../../domain/rational";
import { EVENT_NOTE, type Measure, type ScoreEvent } from "../../domain/types";
import { withWholeBeats } from "./beams";

const SIXTEENTH = rat(1, 4);
const SPLIT = ["begin", "end", "begin", "end"];
const JOINED = ["begin", "continue", "continue", "end"];

/** A run under one primary beam; each entry is a note's second beam. */
function run(second: string[], from: Rational = rat(0), over: Partial<ScoreEvent> = {}): ScoreEvent[] {
  let start = from;
  return second.map((beam, i) => {
    const first = i === 0 ? "begin" : i === second.length - 1 ? "end" : "continue";
    const event = { Kind: EVENT_NOTE, Start: start, Duration: SIXTEENTH, NoteType: "16th", Dots: 0, Chord: false, Beams: [first, beam], ...over };
    start = add(start, event.Duration);
    return event as ScoreEvent;
  });
}

function measure(events: ScoreEvent[], time: [number, number] | null = [4, 4], implicit = false): Measure {
  const attributes = time ? [{ Time: { Beats: time[0], BeatType: time[1] } }] : null;
  return { Implicit: implicit, AttributeChanges: attributes, Voices: [{ Events: events }] } as unknown as Measure;
}

const eventsOf = (m: Measure) => m.Voices![0].Events!;
const secondBeams = (m: Measure) => eventsOf(m).map((e) => e.Beams?.[1]);
const shown = (...args: Parameters<typeof measure>) => secondBeams(withWholeBeats([measure(...args)])[0]);

// Ontology: objectTypes.NotationView (REQ-015)
test("REQ-015 joins four 16ths of a beat that the score splits in two", () => {
  const before = measure(run(SPLIT));
  const [after] = withWholeBeats([before]);
  expect(secondBeams(after)).toEqual(JOINED);
  expect(eventsOf(after).map((e) => e.Beams?.[0])).toEqual(JOINED);
  expect(secondBeams(before)).toEqual(SPLIT); // the project's own data stays
});

test("REQ-015 keeps a break between two beats", () => {
  expect(shown(run([...JOINED, ...JOINED]))).toEqual([...JOINED, ...JOINED]);
  expect(shown(run([...SPLIT, ...SPLIT]))).toEqual([...JOINED, ...JOINED]);
});

test("REQ-015 keeps separate primary beams apart", () => {
  const events = [...run(["begin", "end"]), ...run(["begin", "end"], rat(1, 2))];
  expect(shown(events)).toEqual(SPLIT);
});

test("REQ-015 joins a lone hook to the 16th beside it", () => {
  expect(shown(run(["begin", "end", "backward hook"]))).toEqual(["begin", "continue", "end"]);
});

test("REQ-015 leaves notes that a rest or an eighth separates", () => {
  const [a, b, c, d] = run(["begin", "end", "begin", "end"]);
  const later = [c, d].map((e) => ({ ...e, Start: add(e.Start, rat(1, 4)) }));
  expect(shown([a, b, ...later])).toEqual(SPLIT);
  const [e, f, g] = run(["forward hook", "", "backward hook"]);
  const eighth = { ...f, NoteType: "eighth", Duration: rat(1, 2), Beams: ["continue"] };
  expect(shown([e, eighth, { ...g, Start: rat(3, 4) }])).toEqual(["forward hook", undefined, "backward hook"]);
});

test("REQ-015 leaves compound time, tuplets, grace notes and shorter values as written", () => {
  expect(shown(run(SPLIT), [6, 8])).toEqual(SPLIT);
  expect(shown(run(SPLIT, rat(0), { TimeModification: { Actual: 3, Normal: 2 }, Duration: rat(1, 6) }))).toEqual(SPLIT);
  expect(shown(run(SPLIT, rat(0), { Grace: true, Duration: rat(0) }))).toEqual(SPLIT);
  const short = run(SPLIT, rat(0), { NoteType: "32nd", Duration: rat(1, 8) }).map((e) => ({ ...e, Beams: [...e.Beams!, "continue"] }));
  expect(shown(short)).toEqual(SPLIT);
});

test("REQ-015 follows the time signature from measure to measure", () => {
  const measures = [measure(run(SPLIT), [6, 8]), measure(run(SPLIT), null), measure(run(SPLIT), [3, 4]), measure(run(SPLIT), null)];
  expect(withWholeBeats(measures).map(secondBeams)).toEqual([SPLIT, SPLIT, JOINED, JOINED]);
});

test("REQ-015 counts a pickup's beats back from its end", () => {
  // Three 16ths, then a full beat: the beats meet after the third note.
  const beams = ["begin", "end", "backward hook", ...SPLIT];
  expect(shown(run(beams), [4, 4], true)).toEqual(["begin", "continue", "end", ...JOINED]);
});

test("REQ-015 counts a short later measure on from the one before", () => {
  const quarter = { Beams: null, NoteType: "quarter", Duration: rat(1) };
  const full = measure(run(["", "", "", ""], rat(0), quarter));
  const [half] = run([""], rat(1), { ...quarter, NoteType: "eighth", Duration: rat(1, 2) });
  // Ends in the middle of a beat, but starts on one.
  const cut = measure([...run(SPLIT), half], null, true);
  const [rest] = run([""], rat(0), { ...quarter, NoteType: "eighth", Duration: rat(1, 2) });
  // The other half of the bar: its first beat is already half over.
  const remainder = measure([rest, ...run(SPLIT, rat(1, 2))], null, true);
  const after = withWholeBeats([full, cut, remainder]).slice(1).map((m) => secondBeams(m).filter(Boolean));
  expect(after).toEqual([JOINED, JOINED]);
});

test("REQ-015 keeps a break on the beat in a short last measure", () => {
  const full = measure(run(["", "", "", ""], rat(0), { Beams: null, NoteType: "quarter", Duration: rat(1) }));
  const last = measure(run(SPLIT, rat(1, 2)), null, true);
  expect(secondBeams(withWholeBeats([full, last])[1])).toEqual(SPLIT);
});

test("REQ-015 looks past chord members and grace notes", () => {
  const [a, b, c, d] = run(SPLIT);
  const member = { ...b, Chord: true, Beams: null };
  const [grace] = run(["begin"], c.Start, { Grace: true, Duration: rat(0), Beams: null });
  expect(isZero(grace.Duration)).toBe(true);
  expect(shown([a, b, member, grace, c, d])).toEqual(["begin", "continue", undefined, undefined, "continue", "end"]);
});
