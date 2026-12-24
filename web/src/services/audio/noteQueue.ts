/** One note on the audio clock (seconds), as sent to the audio worklet. */
export interface TimedNote {
  startAt: number;
  endAt: number;
  key: number;
  velocity: number;
  program: number;
}

export interface DueNotes {
  /** Keys to release, before the new notes start. */
  off: number[];
  on: TimedNote[];
}

/**
 * Turns timed notes into note-on/off for a synth that knows only "now".
 * A key that is struck again while held belongs to the newer note: the
 * older note's end must not cut it off. Notes that strike it together (a
 * unison of two voices) hold it until the longer one ends.
 */
export class NoteQueue {
  private pending: TimedNote[] = [];
  private held = new Map<number, TimedNote>();

  add(note: TimedNote): void {
    this.pending = [...this.pending, note].sort((a, b) => a.startAt - b.startAt);
  }

  clear(): void {
    this.pending = [];
    this.held.clear();
  }

  /** Whether anything is waiting or held down. */
  get active(): boolean {
    return this.pending.length > 0 || this.held.size > 0;
  }

  /** Takes everything that happens before `time`. */
  takeUntil(time: number): DueNotes {
    const off = [...this.held].filter(([, note]) => note.endAt < time).map(([key]) => key);
    for (const key of off) this.held.delete(key);
    const on = this.pending.filter((n) => n.startAt < time);
    if (on.length > 0) this.pending = this.pending.slice(on.length);
    for (const note of on) {
      const other = this.held.get(note.key);
      const isShorterUnison = other?.startAt === note.startAt && other.endAt > note.endAt;
      if (!isShorterUnison) this.held.set(note.key, note);
    }
    return { off, on };
  }
}
