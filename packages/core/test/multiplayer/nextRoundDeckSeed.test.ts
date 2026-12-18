import { describe, expect, it } from "vitest";

import {
  applyCommand,
  autoBid,
  autoMove,
  shuffleMultiplayerDominoSet,
  type MultiplayerGameState
} from "../../src/multiplayer";
import type { DominoTile } from "../../src/types";

function must(state: MultiplayerGameState | undefined): MultiplayerGameState {
  if (!state) {
    throw new Error("Expected the command to give a state.");
  }
  return state;
}

/** A two-round game played by the bots to the end of round 1. */
function atEndOfRoundOne(seed: string): MultiplayerGameState {
  let state = must(
    applyCommand(undefined, { type: "CREATE_GAME", gameId: "g", requestId: "create", seed, numberOfRounds: 2 }).nextState
  );
  for (let turn = 1; state.coreState.phase !== "roundEnd"; turn += 1) {
    const turnId = `t${turn}`;
    state = must(applyCommand(state, { type: "START_TURN", gameId: "g", requestId: `s${turn}`, turnId, now: 0 }).nextState);
    const playerId = state.currentTurn!.playerId;
    const base = { gameId: "g", requestId: `a${turn}`, playerId, turnId, now: 0 };
    const acted =
      state.coreState.phase === "bidding"
        ? applyCommand(state, { type: "SUBMIT_BID", ...base, bid: autoBid(state, playerId)!.bid })
        : applyCommand(state, { type: "SUBMIT_MOVE", ...base, ...autoMove(state, playerId)! });
    expect(acted.errors).toEqual([]);
    state = must(acted.nextState);
  }
  return state;
}

/** The seven tiles each seat holds, seat 0 first: the deck in dealing order. */
function dealt(state: MultiplayerGameState): DominoTile[] {
  return state.coreState.players.flatMap((player) => [...player.hand]);
}

describe("START_NEXT_ROUND: where the next deal comes from", () => {
  it("without a deck seed the round is dealt from the match seed, as it always was", () => {
    const state = atEndOfRoundOne("match-seed");

    const next = must(applyCommand(state, { type: "START_NEXT_ROUND", gameId: "g", requestId: "next" }).nextState);

    expect(next.coreState.currentRound).toBe(2);
    expect(dealt(next)).toEqual(shuffleMultiplayerDominoSet("match-seed:round:2"));
  });

  it("with a deck seed the round is dealt from that seed, through the same shuffle", () => {
    const state = atEndOfRoundOne("match-seed");

    const next = must(
      applyCommand(state, { type: "START_NEXT_ROUND", gameId: "g", requestId: "next", deckSeed: "its-own-seed" })
        .nextState
    );

    expect(next.coreState.currentRound).toBe(2);
    expect(dealt(next)).toEqual(shuffleMultiplayerDominoSet("its-own-seed"));
    expect(dealt(next)).not.toEqual(shuffleMultiplayerDominoSet("match-seed:round:2"));
  });

  it("a deck seed changes nothing but the deal: same events, same scores, same dealer", () => {
    const state = atEndOfRoundOne("match-seed");

    const plain = applyCommand(state, { type: "START_NEXT_ROUND", gameId: "g", requestId: "next" });
    const seeded = applyCommand(state, { type: "START_NEXT_ROUND", gameId: "g", requestId: "next", deckSeed: "x" });

    expect(seeded.events).toEqual(plain.events);
    const withoutHands = (result: typeof plain) => ({
      ...must(result.nextState),
      coreState: {
        ...must(result.nextState).coreState,
        players: must(result.nextState).coreState.players.map((player) => ({ ...player, hand: [] }))
      }
    });
    expect(withoutHands(seeded)).toEqual(withoutHands(plain));
  });

  it("the deck seed is not kept: the match seed stays what it was", () => {
    const state = atEndOfRoundOne("match-seed");

    const next = must(
      applyCommand(state, { type: "START_NEXT_ROUND", gameId: "g", requestId: "next", deckSeed: "its-own-seed" })
        .nextState
    );

    expect(next.seed).toBe("match-seed");
  });

  it("an empty deck seed is refused and the round is not dealt", () => {
    const state = atEndOfRoundOne("match-seed");

    const result = applyCommand(state, { type: "START_NEXT_ROUND", gameId: "g", requestId: "next", deckSeed: "" });

    expect(result.errors.map((error) => error.code)).toEqual(["next_round_rejected"]);
    expect(result.nextState).toBe(state);
  });
});
