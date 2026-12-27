import { describe, expect, it } from "vitest";

import { after, dueAt, isMoving, rested, seenAgain, SETTLED_MS, type Course } from "../../lib/parcels/course";
import { WRAPPINGS } from "../../lib/parcels/wrappings";

const SEEN = { calm: false, resting: false, near: false };
const CALM = { ...SEEN, calm: true };
const waiting = (stirs: number): Course => ({ is: "waiting", since: 1_000, stirs });
const asking: Course = { is: "opening", since: 1_000, answer: null };
/** The answer came this much after the press. */
const answered = (ms: number, comes = true): Course => ({ is: "opening", since: 1_000, answer: { comes, at: 1_000 + ms } });
const opening = answered(0);
const settling: Course = { is: "settling", since: 1_000 };
const open: Course = { is: "open", since: 1_000, seen: 1_000 };
const leaving: Course = { is: "leaving", since: 5_000, opened: 1_000 };

describe("when a parcel goes on by itself", () => {
  it("stirs less and less often, and never with less motion or while the pointer is on it", () => {
    expect([0, 1, 2, 3, 4, 5, 50].map((stirs) => dueAt(waiting(stirs), "club", SEEN)! - 1_000)).toEqual([2_200, 3_400, 5_000, 8_000, 14_000, 14_000, 14_000]);
    expect([dueAt(waiting(0), "club", CALM), dueAt(waiting(0), "club", { ...SEEN, near: true })]).toEqual([null, null]);
  });

  it("knocks longer the dearer it is, and with less motion not at all", () => {
    expect((["small", "club", "casket", "egg"] as const).map((kind) => dueAt(opening, kind, SEEN)! - 1_000)).toEqual([330, 1_040, 1_200, 1_330]);
    expect(dueAt(opening, "egg", CALM)).toBe(1_000);
  });

  it("knocks until the answer is there: no less than ever, and a moment more when that is late", () => {
    for (const kind of ["small", "club", "casket", "egg"] as const) {
      expect(dueAt(asking, kind, SEEN)).toBeNull();
      expect(dueAt(asking, kind, CALM)).toBeNull();
      // As long as it has not begun to draw itself together, the answer costs no time.
      const { burst, draws } = WRAPPINGS[kind];
      expect(dueAt(answered(burst - draws), kind, SEEN)).toBe(1_000 + burst);
      expect(dueAt(answered(5_000), kind, SEEN)).toBe(6_000 + draws);
    }
    expect(dueAt(answered(700), "club", CALM)).toBe(1_700);
  });

  it("knocks as long when nothing comes, and then goes back the way it came", () => {
    expect(dueAt(answered(3, false), "club", SEEN)).toBe(1_000 + 910);
    expect(dueAt(answered(3, false), "small", SEEN)).toBe(1_000 + 190);
    expect(dueAt(answered(5_000, false), "club", SEEN)).toBe(6_000);
    expect((["small", "club", "casket", "egg"] as const).map((kind) => dueAt(settling, kind, SEEN)! - 1_000)).toEqual([190, 460, 460, 460]);
    expect(dueAt(settling, "club", CALM)).toBe(1_000);
  });

  it("stays open longer the more there is to see, and a thing until a button is pressed", () => {
    expect((["small", "club", "casket"] as const).map((kind) => dueAt(open, kind, SEEN)! - 1_000)).toEqual([1_500, 2_700, 3_600]);
    // To read it takes as long without motion.
    expect(dueAt(open, "club", CALM)).toBe(3_700);
    expect(dueAt(open, "egg", SEEN)).toBeNull();
  });

  it("is gone once its last coin is in the purse", () => {
    expect((["small", "club", "casket", "egg"] as const).map((kind) => dueAt(leaving, kind, SEEN)! - 5_000)).toEqual([980, 1_204, 1_596, 840]);
    expect(dueAt(leaving, "casket", CALM)).toBe(5_000);
  });

  it("nothing is due where nobody sees it, before its pictures are there, and once it is gone", () => {
    for (const course of [waiting(0), asking, opening, settling, open, leaving]) expect(dueAt(course, "club", { ...SEEN, resting: true })).toBeNull();
    expect([dueAt({ is: "coming" }, "club", SEEN), dueAt({ is: "gone" }, "club", SEEN)]).toEqual([null, null]);
  });
});

describe("the way of a parcel", () => {
  it("comes, waits, stirs and waits again, opens, goes and is gone", () => {
    expect(after({ is: "arriving", since: 0 }, 640, false)).toEqual({ is: "waiting", since: 640, stirs: 0 });
    expect(after(waiting(2), 7, false)).toEqual({ is: "stirring", since: 7, stirs: 2 });
    expect(after({ is: "stirring", since: 7, stirs: 2 }, 9, false)).toEqual({ is: "waiting", since: 9, stirs: 3 });
    expect(after(opening, 2_040, false)).toEqual({ is: "open", since: 2_040, seen: 2_040 });
    expect(after(open, 3_700, false)).toEqual({ is: "leaving", since: 3_700, opened: 1_000 });
    expect(after(leaving, 9_000, false)).toEqual({ is: "gone" });
    for (const course of [{ is: "gone" }, { is: "coming" }] as const) expect(after(course, 9_000, false)).toBe(course);
  });

  it("goes back to its place when nothing came, and waits there from the beginning", () => {
    expect(after(answered(5_000, false), 6_000, false)).toEqual({ is: "settling", since: 6_000 });
    expect(after(settling, 1_460, false)).toEqual({ is: "waiting", since: 1_460, stirs: 0 });
  });

  it("with less motion it opens as it then stays", () => {
    expect(after(opening, 20_000, true)).toEqual({ is: "open", since: 20_000 - SETTLED_MS, seen: 20_000 });
  });

  it("where nobody sees it, what moves has ended", () => {
    const now = 20_000;
    expect(rested({ is: "arriving", since: 19_900 }, now)).toEqual({ is: "waiting", since: now, stirs: 0 });
    expect(rested({ is: "stirring", since: 19_900, stirs: 1 }, now)).toEqual({ is: "waiting", since: now, stirs: 2 });
    for (const course of [opening, open]) expect(rested(course, now)).toEqual({ is: "open", since: now - SETTLED_MS, seen: now });
    expect(rested(leaving, now)).toEqual({ is: "gone" });
    for (const course of [answered(0, false), settling]) expect(rested(course, now)).toEqual({ is: "waiting", since: now, stirs: 0 });
    // What is in it nobody knows yet.
    expect(rested(asking, now)).toBe(asking);
    for (const course of [waiting(3), { is: "coming" }, { is: "gone" }] as const) expect(rested(course, now)).toBe(course);
  });

  it("seen again, it waits or is read from then on", () => {
    expect(seenAgain(waiting(3), 9_000)).toEqual({ is: "waiting", since: 9_000, stirs: 3 });
    expect(seenAgain(open, 9_000)).toEqual({ is: "open", since: 1_000, seen: 9_000 });
    expect(seenAgain(leaving, 9_000)).toBe(leaving);
  });

  it("moves in all but three of its states", () => {
    const moving = ([{ is: "coming" }, { is: "arriving", since: 0 }, waiting(0), { is: "stirring", since: 0, stirs: 0 }, asking, settling, open, leaving, { is: "gone" }] as const).filter(isMoving);
    expect(moving.map(({ is }) => is)).toEqual(["arriving", "stirring", "opening", "settling", "open", "leaving"]);
  });
});
