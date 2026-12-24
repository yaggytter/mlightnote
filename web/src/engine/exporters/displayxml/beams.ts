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

/** Where the measure's first beat starts: a pickup's beats count back from its end. */
function firstBeat(m: Measure): number {
  if (!m.Implicit) return 0;
  const length = (m.Voices ?? []).flatMap((v) => v.Events ?? []).reduce((end, e) => Math.max(end, endOf(e)), 0);
  return length % 1;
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
  let beatType = QUARTER;
  return measures.map((m) => {
    for (const a of m.AttributeChanges ?? []) if (a.Time) beatType = a.Time.BeatType;
    if (beatType !== QUARTER || !m.Voices) return m;
    const phase = firstBeat(m);
    return { ...m, Voices: m.Voices.map((v) => joinVoice(v, phase)) };
  });
}
