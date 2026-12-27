import { describe, expect, it } from "vitest";

import { after, dueAt, isInAir, isMoving, rested, seenAgain, SETTLED_MS, type Course } from "../../lib/parcels/course";
import { WRAPPINGS } from "../../lib/parcels/wrappings";

const SEEN = { calm: false, resting: false, awaited: false };
const CALM = { ...SEEN, calm: true };
const AWAITED = { ...SEEN, awaited: true };
const waiting: Course = { is: "waiting" };
const called = (answer: { readonly comes: boolean; readonly at: number } | null): Course => ({ is: "called", since: 1_000, answer });
const asking: Course = { is: "opening", since: 1_000, answer: null };
/** The answer came this much after the press. */
const answered = (ms: number, comes = true): Course => ({ is: "opening", since: 1_000, answer: { comes, at: 1_000 + ms } });
const opening = answered(0);
const settling: Course = { is: "settling", since: 1_000 };
const open: Course = { is: "open", since: 1_000, seen: 1_000 };
const leaving: Course = { is: "leaving", since: 5_000, opened: 1_000 };

describe("when a parcel goes on by itself", () => {
  it("does not stir by itself: that is for its row to say", () => {
    for (const how of [SEEN, CALM, AWAITED]) expect(dueAt(waiting, "club", how)).toBeNull();
    expect([0, 1, 2].map((nth) => dueAt({ is: "stirring", since: 1_000, nth }, "club", SEEN)! - 1_000)).toEqual([1_350, 1_150, 1_500]);
  });

  it("pressed while another one is open it knocks in its place until it is its turn, or until it is known that nothing comes", () => {
    for (const how of [SEEN, CALM]) {
      expect(dueAt(called(null), "club", how)).toBeNull();
      expect(dueAt(called({ comes: true, at: 1_300 }), "club", how)).toBeNull();
    }
    expect([dueAt(called({ comes: false, at: 1_003 }), "club", SEEN), dueAt(called({ comes: false, at: 6_000 }), "club", SEEN)]).toEqual([1_910, 6_000]);
    expect(dueAt(called({ comes: false, at: 1_003 }), "club", CALM)).toBe(1_003);
  });

  it("goes after a glance when another one waits for it, and is never sent away before that", () => {
    for (const kind of ["small", "club", "casket", "egg"] as const) for (const how of [AWAITED, { ...AWAITED, calm: true }]) expect(dueAt(open, kind, how)).toBe(1_500);
    // Nothing else goes faster for it: the coins are to be seen.
    for (const course of [opening, settling, leaving]) expect(dueAt(course, "club", AWAITED)).toBe(dueAt(course, "club", SEEN));
  });

  it("an answer that came before its turn costs no time", () => {
    expect(dueAt({ is: "opening", since: 9_000, answer: { comes: true, at: 1_300 } }, "club", SEEN)).toBe(9_000 + 1_040);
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
    for (const course of [waiting, called({ comes: false, at: 0 }), asking, opening, settling, open, leaving]) expect(dueAt(course, "club", { ...SEEN, resting: true })).toBeNull();
    expect([dueAt({ is: "coming" }, "club", SEEN), dueAt({ is: "gone" }, "club", SEEN)]).toEqual([null, null]);
  });
});

describe("the way of a parcel", () => {
  it("comes, waits, stirs and waits again, opens, goes and is gone", () => {
    for (const course of [{ is: "arriving", since: 0 }, { is: "stirring", since: 7, nth: 2 }, called({ comes: false, at: 1_000 })] as const) expect(after(course, 640, false)).toEqual(waiting);
    expect(after(opening, 2_040, false)).toEqual({ is: "open", since: 2_040, seen: 2_040 });
    expect(after(open, 3_700, false)).toEqual({ is: "leaving", since: 3_700, opened: 1_000 });
    expect(after(leaving, 9_000, false)).toEqual({ is: "gone" });
    for (const course of [waiting, { is: "gone" }, { is: "coming" }] as const) expect(after(course, 9_000, false)).toBe(course);
  });

  it("goes back to its place when nothing came, and waits there", () => {
    expect(after(answered(5_000, false), 6_000, false)).toEqual({ is: "settling", since: 6_000 });
    expect(after(settling, 1_460, false)).toEqual(waiting);
  });

  it("with less motion it opens as it then stays", () => {
    expect(after(opening, 20_000, true)).toEqual({ is: "open", since: 20_000 - SETTLED_MS, seen: 20_000 });
  });

  it("where nobody sees it, what moves has ended", () => {
    const now = 20_000;
    for (const course of [{ is: "arriving", since: 19_900 }, { is: "stirring", since: 19_900, nth: 1 }, called({ comes: false, at: 0 })] as const) expect(rested(course, now)).toEqual(waiting);
    for (const course of [opening, open]) expect(rested(course, now)).toEqual({ is: "open", since: now - SETTLED_MS, seen: now });
    expect(rested(leaving, now)).toEqual({ is: "gone" });
    for (const course of [answered(0, false), settling]) expect(rested(course, now)).toEqual(waiting);
    // What is in it nobody knows yet, or its turn has not come.
    for (const course of [asking, called(null), called({ comes: true, at: 0 })]) expect(rested(course, now)).toBe(course);
    for (const course of [waiting, { is: "coming" }, { is: "gone" }] as const) expect(rested(course, now)).toBe(course);
  });

  it("seen again, it is read from then on", () => {
    expect(seenAgain(open, 9_000)).toEqual({ is: "open", since: 1_000, seen: 9_000 });
    expect(seenAgain(leaving, 9_000)).toBe(leaving);
  });

  it("moves in all but three of its states", () => {
    const moving = ([{ is: "coming" }, { is: "arriving", since: 0 }, waiting, { is: "stirring", since: 0, nth: 0 }, called(null), asking, settling, open, leaving, { is: "gone" }] as const).filter(isMoving);
    expect(moving.map(({ is }) => is)).toEqual(["arriving", "stirring", "called", "opening", "settling", "open", "leaving"]);
  });

  it("is over the window from the press until it is gone or back, and only then", () => {
    const places = ["coming", "arriving", "waiting", "stirring", "called", "opening", "settling", "open", "leaving", "gone"] as const;
    expect(places.filter((is) => isInAir({ is }))).toEqual(["opening", "settling", "open", "leaving"]);
  });
});
