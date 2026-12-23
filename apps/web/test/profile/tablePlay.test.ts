import { describe, expect, it } from "vitest";

import { NOTHING_PLAYED, stillOpen, type TablePlay } from "../../lib/profile/tablePlay";

const theirs: TablePlay = { ownTurn: null, round: 2, over: false };
const mine: TablePlay = { ownTurn: 7, round: 2, over: false };

/** Whether a window opened at the first moment is still there after each of the next. */
function openAfter(from: TablePlay, ...moments: readonly TablePlay[]): readonly boolean[] {
  let held: TablePlay | null = from;
  return moments.map((moment) => {
    held = held === null ? null : stillOpen(held, moment);
    return held !== null;
  });
}

describe("a player's window over a game", () => {
  it("stays while others play, and closes when the turn comes to the viewer", () => {
    expect(openAfter(theirs, theirs, mine, theirs)).toEqual([true, false, false]);
  });

  it("stays through the turn it was opened in, and after it, until the next one", () => {
    expect(openAfter(mine, mine, theirs, { ...mine, ownTurn: 11 })).toEqual([true, true, false]);
  });

  it("closes when its round ends, and when the match does", () => {
    expect(openAfter(theirs, { ...theirs, round: null })).toEqual([false]);
    expect(openAfter(theirs, { ...theirs, round: 3 })).toEqual([false]);
    expect(openAfter(theirs, { ...theirs, over: true })).toEqual([false]);
  });

  it("opened before a round, stays when the round begins, and closes when that one ends", () => {
    expect(openAfter(NOTHING_PLAYED, theirs, theirs, { ...theirs, round: null })).toEqual([true, true, false]);
  });
});
