import { chargeHands, createLightning, strike, type LightningSetup, type LightningState } from "../reveal";
import type { DominoTile, GameState } from "../types";

/** Lightning on the Domino Poker state: the live game and its replay both go through here. */

export function startLightning(setup: LightningSetup | undefined, state: GameState): LightningState | undefined {
  const lightning = createLightning(setup, state.totalRounds);
  return lightning && chargeRound(lightning, state);
}

/** `state` has just left a round behind. After the last one nothing is dealt, and nothing is charged. */
export function chargeRound(lightning: LightningState, state: GameState): LightningState {
  return state.phase === "bidding" ? chargeHands(lightning, state.currentRound, handsOf(state)) : lightning;
}

/** `tile` was played: `before` still has it in the hand of the player to move, `after` does not. */
export function strikeByMove(
  lightning: LightningState,
  before: GameState,
  after: GameState,
  tile: DominoTile
): ReturnType<typeof strike<DominoTile>> {
  return strike(lightning, { round: before.currentRound, seat: before.currentPlayerIndex, tile }, handsOf(after));
}

export function handsOf(state: GameState): readonly (readonly DominoTile[])[] {
  return state.players.map((player) => player.hand);
}
