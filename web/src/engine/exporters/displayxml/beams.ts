import { toFloat } from "../../domain/rational";
import { EVENT_NOTE, type Measure, type ScoreEvent, type Voice } from "../../domain/types";

// Ontology: objectTypes.NotationView (REQ-015)
// Some programs (music21 among them) break the second beam in the middle of
// every beat, so four 16ths read as two pairs. Where a quarter note is the
// beat, 16ths next to each other in one beat are shown joined. Display-only;
// the model keeps the source's beams.

const QUARTER = 4;
const SIXTEENTH_BEAMS = 2;
/** Tolerance for positions compared as floats, in quarter notes. */
const EPSILON = 1e-6;

const startOf = (e: ScoreEvent) => toFloat(e.Start);
const endOf = (e: ScoreEvent) => toFloat(e.Start) + toFloat(e.Duration);
const leadsOn = (beam: string) => beam === "begin" || beam === "continue";

const isSixteenth = (e: ScoreEvent) =>
  e.Kind === EVENT_NOTE && e.NoteType === "16th" && !e.TimeModification && e.Beams?.length === SIXTEENTH_BEAMS;

/** The part of a beat in x, without the rounding noise next to a whole beat. */
function beatFraction(x: number): number {
  const fraction = x - Math.floor(x + EPSILON);
  return fraction < EPSILON ? 0 : fraction;
}

const lengthOf = (m: Measure) =>
  (m.Voices ?? []).reduce((end, v) => (v.Events ?? []).reduce((max, e) => Math.max(max, endOf(e)), end), 0);

/**
 * Where each measure's first beat starts. A numbered measure starts on one;
 * a pickup's beats count back from its end; any other implicit measure (the
 * rest of a bar that a repeat divides) goes on from the measure before.
 */
function firstBeats(measures: Measure[]): number[] {
  let next = 0;
  return measures.map((m, i) => {
    const length = lengthOf(m);
    const phase = !m.Implicit ? 0 : i === 0 ? beatFraction(length) : next;
    next = beatFraction(phase - length);
    return phase;
  });
}

/** Whether b follows a without a gap, in the same beat and under the same first beam. */
function belongTogether(a: ScoreEvent, b: ScoreEvent, phase: number): boolean {
  if (!isSixteenth(a) || !isSixteenth(b)) return false;
  if (!leadsOn(a.Beams![0]) || b.Beams![0] === "begin") return false;
  if (Math.abs(endOf(a) - startOf(b)) > EPSILON) return false;
  const beat = (e: ScoreEvent) => Math.floor(startOf(e) - phase + EPSILON);
  return beat(a) === beat(b);
}

function joinVoice(voice: Voice, phase: number): Voice {
  const events = voice.Events ?? [];
  const notes = events.filter((e) => !e.Chord && !e.Grace);
  // The second beam of a note that is joined to a neighbour it was cut off from.
  const second = new Map<ScoreEvent, string>();
  const joined = notes.map((e, i) => i + 1 < notes.length && !leadsOn(e.Beams?.[1] ?? "") && belongTogether(e, notes[i + 1], phase));
  const linked = notes.map((e, i) => joined[i] || leadsOn(e.Beams?.[1] ?? ""));
  notes.forEach((e, i) => {
    if (joined[i]) second.set(e, linked[i - 1] ? "continue" : "begin");
    else if (joined[i - 1]) second.set(e, linked[i] ? "continue" : "end");
  });
  if (second.size === 0) return voice;
  return { ...voice, Events: events.map((e) => (second.has(e) ? { ...e, Beams: [e.Beams![0], second.get(e)!] } : e)) };
}

/** The measures of one part, with the 16ths of a beat under an unbroken second beam. */
export function withWholeBeats(measures: Measure[]): Measure[] {
  const phases = firstBeats(measures);
  let beatType = QUARTER;
  return measures.map((m, i) => {
    for (const a of m.AttributeChanges ?? []) if (a.Time) beatType = a.Time.BeatType;
    if (beatType !== QUARTER || !m.Voices) return m;
    return { ...m, Voices: m.Voices.map((v) => joinVoice(v, phases[i])) };
  });
}
