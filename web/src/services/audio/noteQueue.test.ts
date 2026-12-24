import { describe, expect, it } from "vitest";
import { NoteQueue, type TimedNote } from "./noteQueue";

const note = (startAt: number, endAt: number, key = 60): TimedNote => ({ startAt, endAt, key, velocity: 80, program: 0 });

describe("NoteQueue", () => {
  it("starts each note at its time and releases it at its end", () => {
    const queue = new NoteQueue();
    queue.add(note(2, 3, 62));
    queue.add(note(1, 2, 60));

    expect(queue.takeUntil(1)).toEqual({ off: [], on: [] });
    expect(queue.takeUntil(1.1).on.map((n) => n.key)).toEqual([60]);
    expect(queue.takeUntil(2.1)).toMatchObject({ off: [60], on: [{ key: 62 }] });
    expect(queue.takeUntil(3.1)).toEqual({ off: [62], on: [] });
    expect(queue.active).toBe(false);
  });

  it("does not let an older note cut off a newer one on the same key", () => {
    const queue = new NoteQueue();
    queue.add(note(0, 2));
    queue.add(note(1, 4));
    queue.takeUntil(0.5);
    queue.takeUntil(1.5);

    expect(queue.takeUntil(2.5).off).toEqual([]);
    expect(queue.takeUntil(4.5).off).toEqual([60]);
  });

  it("holds a unison that starts together until its longer note ends, in either order", () => {
    for (const ends of [[2, 1], [1, 2]]) {
      const queue = new NoteQueue();
      for (const endAt of ends) queue.add(note(0, endAt));
      queue.takeUntil(0.5);
      expect(queue.takeUntil(1.5).off).toEqual([]);
      expect(queue.takeUntil(2.5).off).toEqual([60]);
    }
  });

  it("forgets everything when cleared", () => {
    const queue = new NoteQueue();
    queue.add(note(0, 2));
    queue.add(note(1, 4, 62));
    queue.takeUntil(0.5);
    queue.clear();
    expect(queue.active).toBe(false);
    expect(queue.takeUntil(9)).toEqual({ off: [], on: [] });
  });
});
