import type { VexFlowMeasure } from "opensheetmusicdisplay";
import type { VexBeam } from "./beamSpacing";

// Ontology: objectTypes.NotationView (REQ-014)
// Voices of one staff that move in the same rhythm with their stems the
// same way read as chords, and chords have one beam. VexFlow slopes every
// voice's beam by itself, so the beams cross or smear into each other.
// Here such beams take one common line, and then coincide when drawn.

/** A line across the staff: its height at x, and its slope. */
interface BeamLine {
  x: number;
  y: number;
  slope: number;
}

const heightAt = (line: BeamLine, x: number): number => line.y + (x - line.x) * line.slope;

/** The line every voice can use: the outermost one, moved out until none of the stems gets shorter. */
export function commonLine(lines: BeamLine[], from: number, to: number, stemDirection: number): BeamLine {
  // Heights grow downwards, so "further out" is smaller for stems up.
  const out = (line: BeamLine, x: number) => -stemDirection * heightAt(line, x);
  const reach = (line: BeamLine) => out(line, from) + out(line, to);
  const outer = lines.reduce((best, line) => (reach(line) > reach(best) ? line : best));
  const missing = Math.max(...lines.flatMap((line) => [from, to].map((x) => out(line, x) - out(outer, x))));
  return { ...outer, y: outer.y - stemDirection * missing };
}

function ownLine(beam: VexBeam, calculateSlope: () => void, stave: unknown): BeamLine {
  // Voices are drawn one by one: a later voice's notes still have the heights
  // from before the staff was moved to its place on the page.
  for (const note of beam.notes) note.setStave(stave);
  // As Beam.postFormat does first: a stem starts from its note's own length.
  for (const note of beam.notes) note.stem?.setExtension(note.getStemExtension());
  calculateSlope();
  const [first] = beam.notes;
  return { x: first.getStemX(), y: first.getStemExtents().topY + beam.y_shift, slope: beam.slope };
}

/** Makes beams drawn over the same notes in time follow one line. */
export function shareLine(beams: VexBeam[]): void {
  const own = beams.map((beam) => beam.calculateSlope.bind(beam));
  let line: BeamLine | null = null;
  for (const beam of beams) {
    beam.calculateSlope = () => {
      if (!line) {
        const stems = beams.flatMap((b) => b.notes.map((note) => note.getStemX()));
        const lines = beams.map((b, i) => ownLine(b, own[i], beam.notes[0].getStave()));
        line = commonLine(lines, Math.min(...stems), Math.max(...stems), beam.stem_direction);
      }
      const [first] = beam.notes;
      beam.slope = line.slope;
      beam.y_shift = heightAt(line, first.getStemX()) - first.getStemExtents().topY;
    };
  }
}

/** Finds the beams of one staff's measure that belong together. */
export function shareBeams(measure: VexFlowMeasure, beams: VexBeam[]): void {
  if (beams.length < 2) return;
  const onsets = new Map<unknown, number>();
  for (const entry of measure.staffEntries) {
    for (const voice of entry.graphicalVoiceEntries) {
      onsets.set((voice as unknown as { vfStaveNote?: unknown }).vfStaveNote, entry.relInMeasureTimestamp.RealValue);
    }
  }
  const rhythm = (beam: VexBeam) =>
    [beam.stem_direction, beam.render_options.beam_width, ...beam.notes.map((n) => `${onsets.get(n)}/${n.getGlyph().beam_count}`)].join(" ");
  const groups = new Map<string, VexBeam[]>();
  for (const beam of beams) groups.set(rhythm(beam), [...(groups.get(rhythm(beam)) ?? []), beam]);
  for (const group of groups.values()) if (group.length > 1) shareLine(group);
}
