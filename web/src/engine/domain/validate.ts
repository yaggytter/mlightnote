import type { EditOverlay, PartOverride } from "./overlay";
import type {
  Barline,
  CanonicalScore,
  ClefSpec,
  Direction,
  Ending,
  Harmony,
  HarmonyDegree,
  ImportReport,
  ImportWarning,
  InstrumentDefinition,
  Lyric,
  Measure,
  MeasureAttributes,
  Navigation,
  Notations,
  Part,
  PartGroup,
  Pitch,
  ScoreEvent,
  ScoreMetadata,
  SpanMark,
  Transpose,
  Voice,
} from "./types";
import type { Rational } from "./rational";

// Checks a score, its edits and its report field by field, whatever file
// they came from (APP_DESIGN.md §16.7). A .mlight holds the model as JSON,
// so nothing about its types can be assumed; and a small MusicXML or MIDI
// file can hold numbers that make later steps loop, or allocate, without
// end. The ranges are far wider than real music needs (REQ-008).

export class InvalidDataError extends Error {}

type Check = (v: unknown, at: string) => void;
/** One check per field, so a field added to the model must be added here. */
type Fields<T> = { [K in keyof Required<T>]: Check };

const fail = (at: string, what: string): never => {
  throw new InvalidDataError(`${at}: ${what}`);
};

const str: Check = (v, at) => void (typeof v === "string" || fail(at, "not text"));
const bool: Check = (v, at) => void (typeof v === "boolean" || fail(at, "not a boolean"));

const num =
  (min: number, max: number): Check =>
  (v, at) =>
    void ((typeof v === "number" && v >= min && v <= max) || fail(at, `not a number from ${min} to ${max}`));

const int =
  (min: number, max: number): Check =>
  (v, at) => {
    num(min, max)(v, at);
    if (!Number.isInteger(v)) fail(at, "not a whole number");
  };

/** A field Go omits when empty. */
const optional =
  (check: Check): Check =>
  (v, at) =>
    v === undefined ? undefined : check(v, at);

/** A Go pointer or slice: null when nil. */
const nullable =
  (check: Check): Check =>
  (v, at) =>
    v === null ? undefined : check(v, at);

const list =
  (check: Check): Check =>
  (v, at) => {
    if (!Array.isArray(v)) return fail(at, "not a list");
    for (let i = 0; i < v.length; i++) check(v[i], at);
  };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Fields it doesn't know are left alone, so newer files can still open. */
function object<T>(name: string, fields: Fields<T>): Check {
  const checks = Object.entries(fields) as [string, Check][];
  return (v, at) => {
    if (!isRecord(v)) return fail(`${at}.${name}`, "not an object");
    for (const [key, check] of checks) check(Object.hasOwn(v, key) ? v[key] : undefined, `${name}.${key}`);
  };
}

const MAX_BEATS = 256;
const MAX_FIFTHS = 14;
const MAX_STAVES = 32;
const MAX_DOTS = 8;
/** In quarter notes. */
const MAX_TIME = 10_000;
const MAX_COUNT = 1_000_000_000;

const count = int(0, MAX_COUNT);
const anyInt = int(-MAX_COUNT, MAX_COUNT);
const staff = int(0, MAX_STAVES);
const alter = int(-12, 12);
const octave = int(-6, 16);
const midi7bit = int(0, 127);

const time: Check = (v, at) => {
  if (!isRecord(v)) return fail(at, "not a fraction");
  const { numerator, denominator } = v as Partial<Rational>;
  int(-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)(numerator, at);
  int(1, Number.MAX_SAFE_INTEGER)(denominator, at);
  num(-MAX_TIME, MAX_TIME)(numerator! / denominator!, at);
};

const transpose = object<Transpose>("Transpose", { diatonic: int(-100, 100), chromatic: int(-127, 127), octaveChange: int(-10, 10) });
const pitch = object<Pitch>("Pitch", { Step: str, Alter: alter, Octave: octave, CentsOffset: num(-MAX_COUNT, MAX_COUNT) });
const span = object<SpanMark>("SpanMark", { Type: str, Number: optional(anyInt), Placement: optional(str), Bracket: optional(str) });

const event = object<ScoreEvent>("Event", {
  ID: str,
  Kind: int(0, 1),
  Start: time,
  Duration: time,
  NoteType: str,
  Dots: int(0, MAX_DOTS),
  Chord: bool,
  Pitch: nullable(pitch),
  ConcertPitch: nullable(pitch),
  Stem: str,
  Beams: nullable(list(str)),
  TieStart: bool,
  TieStop: bool,
  Accidental: str,
  Voice: anyInt,
  Staff: staff,
  Percussion: bool,
  Grace: optional(bool),
  GraceSlash: optional(bool),
  TimeModification: optional(object("TimeModification", { Actual: int(0, 10_000), Normal: int(0, 10_000) })),
  Notations: optional(
    object<Notations>("Notations", {
      Slurs: optional(list(span)),
      Tuplets: optional(list(span)),
      Articulations: optional(list(str)),
      Ornaments: optional(list(str)),
      Fermata: optional(str),
      Arpeggiate: optional(bool),
    }),
  ),
  Lyrics: optional(list(object<Lyric>("Lyric", { Number: optional(str), Syllabic: optional(str), Text: str, Extend: optional(bool) }))),
  Unpitched: optional(object("Unpitched", { Step: str, Octave: octave })),
  Notehead: optional(str),
});

const attributes = object<MeasureAttributes>("Attributes", {
  Divisions: count,
  Key: nullable(object("Key", { Fifths: int(-MAX_FIFTHS, MAX_FIFTHS) })),
  Time: nullable(object("Time", { Beats: int(0, MAX_BEATS), BeatType: int(0, MAX_BEATS) })),
  Clefs: nullable(list(object<ClefSpec>("Clef", { Staff: staff, Sign: str, Line: int(-20, 20) }))),
  StaffCount: staff,
  Transpose: nullable(transpose),
});

const harmony = object<Harmony>("Harmony", {
  ID: str,
  Start: time,
  RootStep: str,
  RootAlter: alter,
  Kind: str,
  KindText: str,
  BassStep: str,
  BassAlter: alter,
  Inversion: anyInt,
  Degrees: nullable(list(object<HarmonyDegree>("Degree", { Value: anyInt, Alter: alter, Type: str }))),
});

const direction = object<Direction>("Direction", {
  ID: str,
  Start: time,
  Staff: staff,
  Type: str,
  Text: str,
  Placement: str,
  BeatUnit: str,
  PerMinute: num(-MAX_COUNT, MAX_COUNT),
  Number: optional(anyInt),
  Size: optional(anyInt),
});

const barline = object<Barline>("Barline", {
  Location: str,
  Style: str,
  Repeat: str,
  Times: count,
  Ending: nullable(object<Ending>("Ending", { Numbers: str, Type: str, Text: str })),
});

const measure = object<Measure>("Measure", {
  ID: str,
  Index: count,
  Number: str,
  Implicit: bool,
  AttributeChanges: nullable(list(attributes)),
  Voices: nullable(list(object<Voice>("Voice", { ID: str, Staff: staff, Number: anyInt, Events: nullable(list(event)) }))),
  Harmonies: nullable(list(harmony)),
  Directions: nullable(list(direction)),
  Barlines: nullable(list(barline)),
  Navigation: object<Navigation>("Navigation", {
    Segno: optional(str),
    Coda: optional(str),
    DalSegno: optional(str),
    ToCoda: optional(str),
    DaCapo: optional(bool),
    Fine: optional(bool),
  }),
});

const instrument = object<InstrumentDefinition>("Instrument", {
  ID: str,
  Name: str,
  Transpose: transpose,
  MIDIChannel: int(0, 15),
  MIDIProgram: midi7bit,
  MIDIBankMSB: midi7bit,
  MIDIBankLSB: midi7bit,
  IsPercussion: bool,
});

const score = object<CanonicalScore>("Score", {
  Metadata: object<ScoreMetadata>("Metadata", {
    Title: str,
    Subtitle: str,
    Movement: str,
    Composer: str,
    Arranger: str,
    Lyricist: str,
    Copyright: str,
    Software: str,
    EncodingDate: str,
  }),
  PartGroups: nullable(list(object<PartGroup>("PartGroup", { ID: str, Name: str, Symbol: str, Barline: str, OrderedPartIDs: nullable(list(str)) }))),
  Parts: nullable(
    list(
      object<Part>("Part", { ID: str, SourceID: str, Name: str, Abbreviation: str, Order: count, Instrument: instrument, Measures: nullable(list(measure)) }),
    ),
  ),
});

/** The range the editor accepts (editing/commands.ts), narrower than a source file's. */
const editedTranspose = object<Transpose>("Transpose", { diatonic: int(-7, 7), chromatic: int(-11, 11), octaveChange: int(-2, 2) });

const partOverride = object<PartOverride>("PartOverride", {
  name: optional(str),
  abbreviation: optional(str),
  program: optional(midi7bit),
  volume: optional(num(0, 1)),
  pan: optional(num(-1, 1)),
  muted: optional(bool),
  solo: optional(bool),
  visible: optional(bool),
  printable: optional(bool),
  transpose: optional(editedTranspose),
});

const uniqueStrings: Check = (v, at) => {
  list(str)(v, at);
  if (new Set(v as string[]).size !== (v as string[]).length) fail(at, "repeats an entry");
};

const overlay = object<EditOverlay>("Overlay", {
  metadata: object("Metadata", {
    title: optional(str),
    subtitle: optional(str),
    movement: optional(str),
    composer: optional(str),
    arranger: optional(str),
    lyricist: optional(str),
    copyright: optional(str),
  }),
  parts: (v, at) => {
    if (!isRecord(v)) return fail(at, "not an object");
    for (const override of Object.values(v)) partOverride(override, at);
  },
  partOrder: optional(nullable(uniqueStrings)),
});

const report = object<ImportReport>("Report", {
  Warnings: nullable(
    list(object<ImportWarning>("Warning", { Severity: str, Code: str, Message: str, PartID: str, MeasureIndex: anyInt, Element: str })),
  ),
});

export const checkScore = (v: CanonicalScore): void => score(v, "score");
export const checkOverlay = (v: EditOverlay): void => overlay(v, "overlay");
export const checkReport = (v: ImportReport): void => report(v, "report");
export const checkText = (v: unknown, at: string): void => str(v, at);
