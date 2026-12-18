import { describe, expect, it } from "vitest";

import { applyCommand, type MultiplayerGameState } from "../../src/multiplayer";

function created(seed: string, dealerIndex?: number): MultiplayerGameState {
  const result = applyCommand(undefined, {
    type: "CREATE_GAME",
    gameId: "g",
    requestId: "create",
    seed,
    ...(dealerIndex !== undefined ? { dealerIndex } : {})
  });
  expect(result.errors).toEqual([]);
  if (!result.nextState) {
    throw new Error("Expected the command to give a state.");
  }
  return result.nextState;
}

const hands = (state: MultiplayerGameState) => state.coreState.players.map((player) => player.hand);

describe("CREATE_GAME: who deals the first round", () => {
  it("without a dealer the seed chooses one, as it always did", () => {
    const dealers = ["a", "b", "c", "d", "e", "f", "g", "h"].map((seed) => created(seed).coreState.dealerIndex);

    expect(dealers).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"].map((seed) => created(seed).coreState.dealerIndex));
    expect(new Set(dealers).size).toBeGreaterThan(1);
  });

  it.each([0, 1, 2, 3])("seat %i deals when the command names it, and the next seat bids first", (dealerIndex) => {
    const { coreState } = created("match-seed", dealerIndex);

    expect(coreState.dealerIndex).toBe(dealerIndex);
    expect(coreState.currentPlayerIndex).toBe((dealerIndex + 1) % 4);
  });

  it("naming the dealer changes nobody's tiles", () => {
    const bySeed = created("match-seed");

    for (const dealerIndex of [0, 1, 2, 3]) {
      expect(hands(created("match-seed", dealerIndex))).toEqual(hands(bySeed));
    }
  });

  it.each([-1, 4, 1.5, Number.NaN])("a dealer that is no seat (%s) is refused and no game is made", (dealerIndex) => {
    const result = applyCommand(undefined, { type: "CREATE_GAME", gameId: "g", requestId: "create", seed: "s", dealerIndex });

    expect(result.nextState).toBeUndefined();
    expect(result.errors.map((error) => error.code)).toEqual(["create_game_failed"]);
    expect(result.errors[0]?.message).toContain("Dealer index must be an integer from 0 to 3");
  });
});
