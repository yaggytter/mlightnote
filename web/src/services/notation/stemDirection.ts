import { StemDirectionType, type VexFlowMeasure } from "opensheetmusicdisplay";

// Ontology: objectTypes.NotationView (REQ-014)
// When two voices of a staff meet on the same note with their stems the
// same way, the bundled VexFlow turns one stem over while it lays the
// measure out. Inside a beam that leaves stems pointing away from it and
// slants the beam across the staff. Music that doubles a voice ("a 2") is
// written exactly so, and is meant to look like one line. So a stem whose
// direction the score gives keeps it.

interface VexNote {
  getStemDirection(): number;
  setStemDirection(direction?: number): unknown;
}

/** Ignores later attempts to turn a stem over. */
export function pinStemDirection(note: VexNote): void {
  const given = note.getStemDirection();
  const setStemDirection = note.setStemDirection.bind(note);
  note.setStemDirection = (direction) => (direction === given ? setStemDirection(direction) : note);
}

/** Pins every stem of a measure whose direction the score states. */
export function keepGivenStems(measure: VexFlowMeasure): void {
  for (const entry of measure.staffEntries) {
    for (const voice of entry.graphicalVoiceEntries) {
      const { StemDirectionXml: given } = voice.parentVoiceEntry;
      if (given !== StemDirectionType.Up && given !== StemDirectionType.Down) continue;
      const { vfStaveNote: note } = voice as unknown as { vfStaveNote?: VexNote };
      if (note) pinStemDirection(note);
    }
  }
}
