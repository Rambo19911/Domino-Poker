import { completeTrick, getWinner, makeBid, playTile, startNextRound } from "../gameState";
import { tileEquals } from "../dominoTile";
import type { LightningSetup, LightningState, RevealedTile, TileRevealed } from "../reveal";
import type { GameState } from "../types";
import { shuffleMultiplayerDominoSet } from "./determinism";
import type { MultiplayerEvent } from "./events";
import { createMultiplayerGameSetup } from "./gameSetup";
import { chargeRound, startLightning, strikeByMove } from "./lightning";

/** The game right after an event, or, on the first step, as it was dealt. */
export interface ReplayStep {
  /** Missing on the first step. */
  readonly event?: MultiplayerEvent;
  readonly state: GameState;
  /** The tiles Lightning has turned up that are still held. The move that turns one up counts it already. */
  readonly revealed: readonly RevealedTile[];
}

/** The game the events end in. */
export function replayEvents(
  events: readonly MultiplayerEvent[],
  seed: string,
  numberOfRounds?: number,
  lightningSetup?: LightningSetup,
  dealers?: readonly number[]
): GameState {
  return replaySteps(events, seed, numberOfRounds, lightningSetup, dealers).at(-1)!.state;
}

/**
 * Every step of the game, the deal first: step n is the game right after event n.
 *
 * `lightningSetup`: the owners the game was created with. Without them, or with
 * others, a recorded `TILE_REVEALED` does not fit and the replay stops there.
 *
 * `dealers`: the dealers the game was created with, if they were named. Without
 * them, or with others, the first bid of a round does not fit.
 */
export function replaySteps(
  events: readonly MultiplayerEvent[],
  seed: string,
  numberOfRounds?: number,
  lightningSetup?: LightningSetup,
  dealers?: readonly number[]
): readonly [ReplayStep, ...ReplayStep[]] {
  // `numberOfRounds` jānodod, ja oriģinālā spēle nelietoja noklusējuma kārtu skaitu
  // (citādi `totalRounds` diverģē un `ROUND_RESULT`/`GAME_OVER` pārejas nesakrīt).
  const setup = createMultiplayerGameSetup({
    gameId: events[0]?.gameId ?? "replay",
    seed,
    ...(numberOfRounds !== undefined ? { numberOfRounds } : {}),
    dealers
  });
  let state = setup.state;
  let lightning = startLightning(lightningSetup, state);
  /** The strike of the move just replayed: the next event has to tell it. */
  let owed: TileRevealed | undefined;
  const steps: [ReplayStep, ...ReplayStep[]] = [{ state, revealed: [] }];

  events.forEach((event, index) => {
    const expectedEventSeq = index + 1;
    if (event.eventSeq !== expectedEventSeq) {
      throw new Error(
        `Replay expected eventSeq ${expectedEventSeq}, received ${event.eventSeq}.`
      );
    }

    if (!isSameReveal(owed, event.type === "TILE_REVEALED" ? event : undefined)) {
      throw new Error(`Replay reveal mismatch at eventSeq ${event.eventSeq}.`);
    }

    const before = state;
    state = applyReplayEvent(before, event, seed, dealers);
    if (lightning !== undefined) {
      ({ lightning, hit: owed } = replayLightning(lightning, event, before, state));
    }
    steps.push({ event, state, revealed: lightning?.revealed ?? [] });
  });

  return steps;
}

/** What the event does to Lightning, and the strike it owes, if any. */
function replayLightning(
  lightning: LightningState,
  event: MultiplayerEvent,
  before: GameState,
  after: GameState
): ReturnType<typeof strikeByMove> {
  switch (event.type) {
    case "MOVE_ACCEPTED":
      return strikeByMove(lightning, before, after, event.tile);
    case "ROUND_RESULT":
      return { lightning: chargeRound(lightning, after) };
    default:
      return { lightning };
  }
}

function isSameReveal(owed: TileRevealed | undefined, told: TileRevealed | undefined): boolean {
  if (owed === undefined || told === undefined) return owed === told;
  return owed.seat === told.seat && owed.targetSeat === told.targetSeat && tileEquals(owed.tile, told.tile);
}

function applyReplayEvent(
  state: GameState,
  event: MultiplayerEvent,
  seed: string,
  dealers: readonly number[] | undefined
): GameState {
  switch (event.type) {
    case "TURN_STARTED":
    case "TILE_REVEALED":
    case "TURN_TIMEOUT":
    case "AUTO_PLAY_ENABLED":
    case "AUTO_PLAY_DISABLED":
    case "AUTO_MOVE_FALLBACK":
    case "PLAYER_JOINED":
    case "PLAYER_LEFT":
    case "PLAYER_DISCONNECTED":
    case "PLAYER_RESUMED":
      return state;

    case "BID_ACCEPTED":
      assertCurrentPlayer(state, event.playerId, event.type);
      return makeBid(state, event.bid);

    case "MOVE_ACCEPTED": {
      assertCurrentPlayer(state, event.playerId, event.type);
      const result = playTile(state, event.tile, event.declaredNumber);
      if (result.state === state) {
        throw new Error("Replay MOVE_ACCEPTED was rejected by core rules.");
      }
      return result.state;
    }

    case "TRICK_COMPLETED": {
      const completedState = completeTrick(state);
      if (completedState === state) {
        throw new Error("Replay TRICK_COMPLETED was rejected by core rules.");
      }

      const winnerIndex =
        completedState.trickWinners[completedState.trickWinners.length - 1];
      const winner = winnerIndex === undefined
        ? undefined
        : completedState.players[winnerIndex];
      if (winner?.id !== event.winnerPlayerId) {
        throw new Error(
          `Replay trick winner mismatch: expected ${event.winnerPlayerId}, received ${winner?.id ?? "none"}.`
        );
      }

      return completedState;
    }

    case "ROUND_RESULT":
      if (state.phase !== "roundEnd") {
        throw new Error("Replay ROUND_RESULT requires a finished round.");
      }
      if (state.currentRound !== event.round) {
        throw new Error(
          `Replay round mismatch: expected ${event.round}, received ${state.currentRound}.`
        );
      }
      return startNextRound(
        state,
        state.currentRound >= state.totalRounds
          ? []
          : shuffleMultiplayerDominoSet(`${seed}:round:${state.currentRound + 1}`),
        dealers
      );

    case "GAME_OVER": {
      if (state.phase !== "gameEnd") {
        throw new Error("Replay GAME_OVER requires gameEnd state.");
      }

      const winner = getWinner(state);
      if (winner?.id !== event.winnerPlayerId) {
        throw new Error(
          `Replay game winner mismatch: expected ${event.winnerPlayerId ?? "none"}, received ${winner?.id ?? "none"}.`
        );
      }
      return state;
    }
  }
}

function assertCurrentPlayer(
  state: GameState,
  playerId: string,
  eventType: MultiplayerEvent["type"]
): void {
  const currentPlayer = state.players[state.currentPlayerIndex];
  if (currentPlayer?.id !== playerId) {
    throw new Error(
      `Replay ${eventType} expected current player ${playerId}, received ${currentPlayer?.id ?? "none"}.`
    );
  }
}
