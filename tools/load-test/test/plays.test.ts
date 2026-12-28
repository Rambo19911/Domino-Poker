import type { StateSnapshotEvent } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { playsOf } from "../src/plays.js";

const tile = (side1: number, side2: number) => ({ side1, side2 });
const ME = "p-me";
/** The player's own turn to lead with two tiles in hand. */
const view = (more: object = {}): StateSnapshotEvent["snapshot"] =>
  ({
    phase: "playing",
    turnId: "t-1",
    viewerPlayerId: ME,
    currentPlayerIndex: 1,
    players: [{ playerId: "p-other" }, { playerId: ME }],
    currentTrick: [],
    hand: [tile(6, 4), tile(3, 3)],
    ...more
  }) as unknown as StateSnapshotEvent["snapshot"];

describe("playsOf: what a player tries, one after another", () => {
  it.each([
    ["it is another one's turn", { currentPlayerIndex: 0 }],
    ["the trick lies open and no turn has begun", { turnId: undefined }],
    ["the game is over", { phase: "finished" }]
  ])("nothing while %s", (_, more) => {
    expect(playsOf(view(more))).toEqual([]);
  });

  it("a bid", () => {
    expect(playsOf(view({ phase: "bidding" }))).toEqual([{ bid: 2 }]);
  });

  it("leading, each tile with a number and without one: only the server knows which of them needs it", () => {
    expect(playsOf(view())).toEqual([
      { move: { tile: tile(6, 4), declaredNumber: 6 } },
      { move: { tile: tile(6, 4) } },
      { move: { tile: tile(3, 3), declaredNumber: 3 } },
      { move: { tile: tile(3, 3) } }
    ]);
  });

  it("following, the tiles with the number that is asked for come first", () => {
    expect(playsOf(view({ currentTrick: [{}], requiredNumber: 3 }))).toEqual([{ move: { tile: tile(3, 3) } }, { move: { tile: tile(6, 4) } }]);
  });
});
