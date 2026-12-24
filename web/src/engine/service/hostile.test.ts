import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, test } from "vitest";
import { autoAbbreviation } from "../domain/abbreviation";
import { transposeFifths } from "../domain/pitch";
import { withReadableClefs } from "../exporters/displayxml/clefs";
import { esc } from "../exporters/displayxml/generator";
import { readMlight, writeMlight, type MlightPackage } from "../mlight/archive";
import { generatePlan, MAX_CLICKS } from "../playback/plan";
import { IndexedDBStore, openDatabase } from "../storage/db";
import { fixtures, goldenRaw } from "../testing/golden";
import { parseXML } from "../xml/tree";
import { parseScore, MEDIA_MIDI, MEDIA_MUSICXML } from "./importing";
import { EngineService } from "./service";

// Small files that used to hang the browser, exhaust its memory, or leave
// the app blank (APP_DESIGN.md §16).

const bytes = (s: string) => new TextEncoder().encode(s);
const expectCode = (p: Promise<unknown>, code: string) => expect(p).rejects.toMatchObject({ code });

const musicXML = (attributes: string, note = "") => `<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list>
  <part id="P1"><measure number="1"><attributes><divisions>1</divisions>${attributes}</attributes>
  <note>${note || "<pitch><step>C</step><octave>4</octave></pitch>"}<duration>4</duration><type>whole</type></note></measure></part>
</score-partwise>`;

let service: EngineService;
let store: IndexedDBStore;
beforeEach(async () => {
  store = new IndexedDBStore(await openDatabase(new IDBFactory()));
  service = new EngineService(store);
});

// Ontology: actionTypes.importScore
describe("hostile MusicXML and MIDI", () => {
  test.each([
    ["beats", musicXML("<time><beats>1000000</beats><beat-type>4</beat-type></time>")],
    ["beat-type", musicXML("<time><beats>4</beats><beat-type>1000000</beat-type></time>")],
    ["fifths", musicXML("<key><fifths>99999999999999999999</fifths></key>")],
    ["staves", musicXML("<staves>100000000</staves>")],
    ["octave", musicXML("", "<pitch><step>C</step><octave>100000000</octave></pitch>")],
    ["dots", musicXML("", `<pitch><step>C</step><octave>4</octave></pitch>${"<dot/>".repeat(50)}`)],
  ])("REQ-008 importScore: rejects absurd %s, and stores nothing", async (_name, xml) => {
    await expectCode(service.importFile("x.musicxml", bytes(xml)), "IMPORT_PARSE_FAILED");
    expect(await service.listProjects()).toEqual([]);
  });

  test("REQ-008 importScore: accepts unusual but real values", async () => {
    const xml = musicXML("<key><fifths>-7</fifths></key><time><beats>21</beats><beat-type>16</beat-type></time><staves>4</staves>", "<pitch><step>C</step><octave>9</octave></pitch>");
    await expect(service.importFile("x.musicxml", bytes(xml))).resolves.toBeTruthy();
  });

  test("REQ-008 importScore: rejects XML with too many elements and attributes", () => {
    expect(() => parseXML(`<a>${"<b/>".repeat(60)}</a>`, 50)).toThrow(/too many/);
    expect(() => parseXML(`<a ${Array.from({ length: 60 }, (_, i) => `x${i}=""`).join(" ")}/>`, 50)).toThrow(/too many/);
    expect(() => parseXML(`<a>${"<b/>".repeat(40)}</a>`, 50)).not.toThrow();
  });

  test("REQ-008 importScore: rejects a tiny MIDI that would fill millions of measures' worth of rests", () => {
    // 255/1 time, one note 8,000 measures later.
    const file = smf(24, [
      [0x00, 0xff, 0x58, 0x04, 255, 0, 24, 8],
      [...vlq(8_000 * 255 * 4 * 24), 0x90, 60, 64],
      [0x10, 0x80, 60, 0],
      [0x00, 0xff, 0x2f, 0x00],
    ]);
    expect(() => parseScore(MEDIA_MIDI, file)).toThrow(/採譜できませんでした/); // read, but too long to transcribe
  });

  test("REQ-008 importScore: rejects a tiny MIDI whose held chord would fill hundreds of thousands of tied notes", () => {
    const pitches = Array.from({ length: 32 }, (_, i) => 40 + i);
    const file = smf(24, [
      [0x00, 0xff, 0x58, 0x04, 255, 0, 24, 8],
      ...pitches.map((p) => [0x00, 0x90, p, 64]),
      ...pitches.map((p, i) => [...(i === 0 ? vlq(400 * 255 * 96) : [0]), 0x80, p, 0]),
      [0x00, 0xff, 0x2f, 0x00],
    ]);
    expect(() => parseScore(MEDIA_MIDI, file)).toThrow(/曲が長すぎる/);
  });

  test("REQ-008 importScore: rejects an absurd time signature later in a MIDI file", () => {
    const events = (exponent: number) => [[0x00, 0x90, 60, 64], [0x83, 0x60, 0x80, 60, 0], [0x00, 0xff, 0x58, 0x04, 4, exponent, 24, 8], [0x00, 0xff, 0x2f, 0x00]];
    expect(() => parseScore(MEDIA_MIDI, smf(480, events(9)))).toThrow(/採譜できませんでした/);
    expect(() => parseScore(MEDIA_MIDI, smf(480, events(8)))).not.toThrow();
  });

  test("a MIDI key signature out of range is ignored, not a reason to reject", () => {
    const file = smf(480, [[0x00, 0xff, 0x59, 0x02, 60, 0], [0x00, 0x90, 60, 64], [0x83, 0x60, 0x80, 60, 0], [0x00, 0xff, 0x2f, 0x00]]);
    const { score, report } = parseScore(MEDIA_MIDI, file);
    expect(Math.abs(score.Parts![0].Measures![0].AttributeChanges![0].Key!.Fifths)).toBeLessThanOrEqual(7);
    expect(report.Warnings!.some((w) => w.Element === "key")).toBe(true);
  });

  test("tens of thousands of tempo changes import in reasonable time", () => {
    const events = [[0x00, 0x90, 60, 64], [0x10, 0x80, 60, 0]];
    for (let i = 0; i < 40_000; i++) events.push([0x01, 0xff, 0x51, 0x03, 7, 0xa1, 0x20]);
    const started = performance.now();
    parseScore(MEDIA_MIDI, smf(480, [...events, [0x00, 0xff, 0x2f, 0x00]]));
    expect(performance.now() - started).toBeLessThan(3000); // 14 s before
  });
});

// Ontology: actionTypes.openPackage
describe("hostile .mlight content", () => {
  const golden = () => readMlight(goldenRaw(fixtures().find((f) => goldenRaw(f, "package.mlight"))!, "package.mlight")!);
  const repack = (change: (p: MlightPackage) => unknown) => {
    const pkg = structuredClone(golden());
    change(pkg);
    return writeMlight(pkg);
  };
  const firstPart = (p: MlightPackage) => p.score.Parts![0];

  test.each<[string, (p: MlightPackage) => unknown]>([
    ["an object as the title", (p) => Object.assign(p.overlay.metadata, { title: { a: 1 } })],
    ["a number as the source name", (p) => Object.assign(p.source, { filename: 123 })],
    ["an object as a warning message", (p) => (p.report = { Warnings: [{ Message: { a: 1 } }] } as never)],
    ["a volume of 1000", (p) => (p.overlay.parts = { [firstPart(p).ID]: { volume: 1000 } })],
    ["a transposition wider than the editor allows", (p) => (p.overlay.parts = { [firstPart(p).ID]: { transpose: { diatonic: 0, chromatic: 12, octaveChange: 0 } } })],
    ["a text pan", (p) => (p.overlay.parts = { [firstPart(p).ID]: { pan: "x" } } as never)],
    ["the same part twice in the order", (p) => (p.overlay.partOrder = [firstPart(p).ID, firstPart(p).ID])],
    ["markup in a numeric field", (p) => (firstPart(p).Measures![0].AttributeChanges = [{ Divisions: 1, Key: null, Time: { Beats: "<x/>", BeatType: 4 }, Clefs: null, StaffCount: 1, Transpose: null }] as never)],
    ["a missing instrument", (p) => delete (firstPart(p) as Partial<ReturnType<typeof firstPart>>).Instrument],
  ])("REQ-042 openPackage: rejects %s, and stores nothing", async (_name, change) => {
    await expectCode(service.importFile("x.mlight", repack(change)), "PACKAGE_CORRUPT");
    expect(await service.listProjects()).toEqual([]);
  });

  test.each<[string, object]>([
    ["a duration with a zero denominator", { Duration: { numerator: 1, denominator: 0 } }],
    ["a billion dots", { Dots: 1e9 }],
  ])("REQ-008 openPackage: rejects %s", async (_name, fields) => {
    const data = repack((p) => Object.assign(firstPart(p).Measures![0].Voices![0].Events![0], fields));
    await expectCode(service.importFile("x.mlight", data), "PACKAGE_CORRUPT");
  });

  test("REQ-042 openPackage: still opens an untouched package", async () => {
    await expect(service.importFile("x.mlight", repack(() => {}))).resolves.toBeTruthy();
  });
});

// Ontology: actionTypes.deleteProject
test("REQ-043 deleteProject: a project whose stored summary is damaged can be listed and deleted", async () => {
  const { id } = await service.importFile("x.musicxml", bytes(musicXML("")));
  const other = await service.importFile("y.musicxml", bytes(musicXML("")));
  await store.run("readwrite", async (tx) => {
    const meta = (await tx.getMeta(id))!;
    await tx.putMeta({ ...meta, title: { a: 1 }, sourceName: 123, createdAt: { a: 1 } } as never);
  });

  const listed = (await service.listProjects()).find((p) => p.id === id)!;
  expect(Number.isNaN(Date.parse(listed.createdAt))).toBe(false);
  expect([typeof listed.title, typeof listed.sourceName]).toEqual(["string", "string"]);
  await service.deleteProject(id);
  expect((await service.listProjects()).map((p) => p.id)).toEqual([other.id]);
});

describe("work that must stay bounded", () => {
  test("transposing a key signature of any size ends", () => {
    expect(transposeFifths(1e20, 2)).toBeLessThanOrEqual(1e20);
    expect(transposeFifths(5, 2)).toBe(7);
    expect(transposeFifths(7, 2)).toBe(-3);
    expect(transposeFifths(-20, 0)).toBe(4);
  });

  test("the metronome stops adding clicks at a limit", () => {
    const { score } = parseScore(MEDIA_MUSICXML, bytes(musicXML("<time><beats>4</beats><beat-type>4</beat-type></time>")));
    score.Parts![0].Measures![0].AttributeChanges![0].Time = { Beats: MAX_CLICKS * 2, BeatType: 4 };
    expect(generatePlan(score).clicks).toHaveLength(MAX_CLICKS);
  });

  test("crowded MusicXML stays fast to open", () => {
    const N = 20_000;
    const mark = "<direction><direction-type><dynamics><p/></dynamics></direction-type></direction>";
    const clef = (i: number) => `<attributes><clef><sign>${i % 2 ? "G" : "F"}</sign><line>${i % 2 ? 2 : 4}</line></clef></attributes>`;
    const note = "<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>";
    const body = Array.from({ length: N }, (_, i) => mark + clef(i) + note).join("");
    const xml = `<score-partwise><part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>16</divisions></attributes>${body}</measure></part></score-partwise>`;
    const { score } = parseScore(MEDIA_MUSICXML, bytes(xml));

    const started = performance.now();
    generatePlan(score);
    withReadableClefs(score.Parts![0]);
    expect(performance.now() - started).toBeLessThan(1500); // many seconds before
  });

  test("thousands of short parts beside a long one stay fast to open", () => {
    const measure = '<measure number="1" implicit="yes"/>';
    const xml = `<score-partwise><part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list><part id="P1">${measure.repeat(100_000)}</part>${`<part id="P1">${measure}</part>`.repeat(10_000)}</score-partwise>`;
    const { score } = parseScore(MEDIA_MUSICXML, bytes(xml));

    const started = performance.now();
    generatePlan(score);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  test("a long part name abbreviates quickly", () => {
    const started = performance.now();
    autoAbbreviation(`a${" ".repeat(20_000)}x`);
    autoAbbreviation("(".repeat(20_000));
    expect(performance.now() - started).toBeLessThan(100); // about 1 s before
  });

  test("text that XML forbids is dropped from the display score", () => {
    expect(esc("a\u0001b\ud800c\t<😀>")).toBe("abc\t&lt;😀&gt;");
  });
});

function vlq(n: number): number[] {
  const out = [n & 0x7f];
  for (n >>>= 7; n > 0; n >>>= 7) out.unshift((n & 0x7f) | 0x80);
  return out;
}

/** A Format 0 file with one track. */
function smf(division: number, events: number[][]): Uint8Array {
  const track = events.flat();
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  return new Uint8Array([...bytes("MThd"), 0, 0, 0, 6, 0, 0, 0, 1, division >> 8, division & 255, ...bytes("MTrk"), ...u32(track.length), ...track]);
}
