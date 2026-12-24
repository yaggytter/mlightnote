import { VexFlowMeasure } from "opensheetmusicdisplay";
import { shareBeams } from "./sharedBeams";
import { keepGivenStems } from "./stemDirection";

// Ontology: objectTypes.NotationView (REQ-013)
// Spacing of stacked beams (16ths and shorter). The bundled VexFlow fixes
// the gap between two beams at a quarter of a staff space, so at normal
// zoom one staff line fills it and the beams read as a single thick slab;
// it also keeps the stem as long as an eighth's, which squeezes the notes
// against the inner beam. Neither is an option, so the beams OSMD creates
// are adjusted here, before they are laid out. Lengths are in VexFlow
// pixels at zoom 1: 10 to a staff space.

const STAFF_SPACE = 10;
/** Distance between the same edge of two beams, in beam thicknesses. */
const BEAM_STEP = 1.8;
/** Least stem left visible between a notehead's centre and the inner beam. */
const INNER_STEM = 2.5 * STAFF_SPACE;
/** VexFlow's stem length before any extension for shorter values. */
const BASE_STEM = 3.5 * STAFF_SPACE;
const STEM_WIDTH = 1.5;
/** Beam levels, by the note value just above the one that gains a beam. */
const LEVELS = ["4", "8", "16", "32", "64"];
const STEM_UP = 1;

/** The parts of the bundled VexFlow's notes and beams used here; it has no typings. */
export interface VexBeamNote {
  stem?: { setExtension(length: number): void };
  getAttribute(name: string): string;
  getStemX(): number;
  getStave(): unknown;
  setStave(stave: unknown): void;
  getStemExtension(): number;
  getStemExtents(): { topY: number };
  getGlyph(): { beam_count: number; stem_up_extension?: number; stem_down_extension?: number };
}

export interface VexBeam {
  notes: VexBeamNote[];
  stem_direction: number;
  slope: number;
  y_shift: number;
  render_options: { beam_width: number; flat_beams?: boolean };
  context: {
    openGroup(cls: string, id: string): void;
    closeGroup(): void;
    beginPath(): void;
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    closePath(): void;
    fill(): void;
  };
  calculateSlope(): void;
  drawBeamLines(): void;
  getBeamYToDraw(): number;
  getBeamLines(duration: string): { start: number; end: number; start_note: { getAttribute(name: string): string } }[];
  getSlopeY(x: number, firstX: number, firstY: number, slope: number): number;
}

const FULL_BEAM_WIDTH = STAFF_SPACE / 2;

/** How much longer the stems must be for the inner beam to clear the notes. */
export function stemExtra(beam: VexBeam): number {
  const { beam_width: width } = beam.render_options;
  if (width < FULL_BEAM_WIDTH) return 0; // grace notes: small stems already suit small beams
  const extras = beam.notes.map((note) => {
    const glyph = note.getGlyph();
    if (glyph.beam_count < 2) return 0;
    const extension = (beam.stem_direction === STEM_UP ? glyph.stem_up_extension : glyph.stem_down_extension) ?? 0;
    return INNER_STEM + width + (glyph.beam_count - 1) * width * BEAM_STEP - (BASE_STEM + extension);
  });
  return Math.max(0, ...extras);
}

function drawBeamLines(beam: VexBeam): void {
  const { context } = beam;
  const firstX = beam.notes[0].getStemX();
  const thickness = beam.render_options.beam_width * beam.stem_direction;
  const drawn = new Map<string, number>(); // beams per start note: part of each group's id
  LEVELS.forEach((level, i) => {
    const y = beam.getBeamYToDraw() + i * thickness * BEAM_STEP;
    for (const { start, end, start_note } of beam.getBeamLines(level)) {
      const id = start_note.getAttribute("id");
      const n = drawn.get(id) ?? 0;
      drawn.set(id, n + 1);
      const y0 = beam.getSlopeY(start, firstX, y, beam.slope);
      const y1 = beam.getSlopeY(end, firstX, y, beam.slope);
      context.openGroup("beam", `${id}-beam${n}`);
      context.beginPath();
      context.moveTo(start, y0);
      context.lineTo(start, y0 + thickness);
      context.lineTo(end + STEM_WIDTH, y1 + thickness);
      context.lineTo(end + STEM_WIDTH, y1);
      context.closePath();
      context.fill();
      context.closeGroup();
    }
  });
}

/** Opens up one group's beams; a group of plain eighths stays as it was. */
export function spaceBeam(beam: VexBeam): void {
  if (!beam.notes.some((note) => note.getGlyph().beam_count >= 2)) return;
  const calculateSlope = beam.calculateSlope.bind(beam);
  beam.calculateSlope = () => {
    calculateSlope();
    beam.y_shift -= beam.stem_direction * stemExtra(beam);
  };
  beam.drawBeamLines = () => drawBeamLines(beam);
}

let installed = false;

/** Makes every OSMD measure draw its stems and beams as described here and in the imports. Safe to call again. */
export function installBeamSpacing(): void {
  if (installed) return;
  installed = true;
  const finalizeBeams = VexFlowMeasure.prototype.finalizeBeams;
  VexFlowMeasure.prototype.finalizeBeams = function (this: VexFlowMeasure) {
    finalizeBeams.call(this);
    keepGivenStems(this);
    const { vfbeams } = this as unknown as { vfbeams?: Record<string, VexBeam[]> };
    const beams = Object.values(vfbeams ?? {}).flat();
    beams.forEach(spaceBeam);
    shareBeams(this, beams);
  };
}
