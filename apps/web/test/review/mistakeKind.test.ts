import { createEmptyTrick, tileIndex, tileMask, type Move, type PlayerView } from "@domino-poker/engine";
import { describe, expect, it } from "vitest";

import { mistakeKind } from "../../lib/review/mistakeKind";

const tile = (a: number, b: number, calledPip = -1): Move => ({ tile: tileIndex(a, b), calledPip });

/** The player opens the first trick, needing `bid` of them. */
const leading = (bid: number): PlayerView => ({
  seat: 0,
  hand: tileMask([tileIndex(0, 0), tileIndex(1, 2), tileIndex(5, 5), tileIndex(0, 6), tileIndex(2, 3), tileIndex(2, 4), tileIndex(3, 4)]),
  bids: [bid, 2, 2, 2],
  taken: [0, 0, 0, 0],
  firstSeat: 0,
  trick: createEmptyTrick(0),
  history: []
});

/** The same to one who follows: the player to the right has led 3-5. */
function following(bid: number): PlayerView {
  const lead = tile(3, 5, 5);
  return {
    ...leading(bid),
    firstSeat: 3,
    trick: { ...createEmptyTrick(3), plays: [{ seat: 3, move: lead }], calledPip: 5, isEmpty: false },
    history: [{ seat: 3, move: lead, trickNo: 0, posInTrick: 0 }]
  };
}

describe("what there is to say of a mistake", () => {
  it("a trump was wasted by one who still needed tricks, but not where a stronger trump was better", () => {
    expect(mistakeKind(leading(2), tile(0, 0), tile(5, 5, 5))).toBe("trump");
    expect(mistakeKind(following(2), tile(0, 0), tile(1, 2))).toBe("trump");
    expect(mistakeKind(following(2), tile(1, 2), tile(0, 0))).toBe("plain");
  });

  it("the lead was given away by a tile that is easier to beat than the better one, and by no other", () => {
    expect(mistakeKind(leading(2), tile(2, 3, 2), tile(5, 5, 5))).toBe("lead");
    expect(mistakeKind(leading(2), tile(0, 6, 6), tile(0, 6, 0))).toBe("lead");
    expect(mistakeKind(leading(2), tile(5, 5, 5), tile(2, 3, 2))).toBe("plain");
    expect(mistakeKind(following(2), tile(2, 3), tile(5, 5))).toBe("plain");
  });

  it("neither, to one who needs no more tricks", () => {
    expect(mistakeKind(leading(0), tile(0, 0), tile(2, 3, 2))).toBe("plain");
    expect(mistakeKind(leading(0), tile(2, 3, 2), tile(5, 5, 5))).toBe("plain");
  });
});
