import { applyCommand } from "./applyCommand";
import { autoBid } from "./autoBid";
import { autoMove } from "./autoMove";
import type { CreateGameCommand, MultiplayerCommand } from "./commands";
import type { MultiplayerLegalMove } from "./legalMoves";
import type { MultiplayerGameState } from "./types";

/** What `CREATE_GAME` takes. The seed has to be named: without it nobody could play the same game again. */
export interface GameToPlay extends Omit<CreateGameCommand, "type" | "requestId"> {
  readonly seed: string;
}

/**
 * Plays one seat. It is asked in its own running turn and may answer later. It is handed the whole table, as `autoBid`
 * and `autoMove` are: `createPlayerSnapshot(state, playerId)` is what a player in that seat may know of it.
 */
export interface Chooser {
  bid(state: MultiplayerGameState, playerId: string): number | Promise<number>;
  move(state: MultiplayerGameState, playerId: string): MultiplayerLegalMove | Promise<MultiplayerLegalMove>;
}

/** By seat. */
export type Choosers = readonly [Chooser, Chooser, Chooser, Chooser];

/** The bot of the rooms. In its own running turn it always finds a bid and a move. */
export const autoChooser: Chooser = {
  bid: (state, playerId) => autoBid(state, playerId)!.bid,
  move: (state, playerId) => autoMove(state, playerId)!
};

/** No time goes by in such a game: every command is of the same moment, and no turn runs out. */
const NOW = 0;

/**
 * Plays a game from the deal to its end, by the rules of the rooms but without a clock, and gives the state it ends in.
 * An answer the rules refuse, or a chooser that fails, ends it with an error.
 *
 * `signal` breaks the game off: the promise rejects at once with the signal's reason, and nobody is asked any more.
 * An answer being worked out is not stopped by it. A chooser that computes for seconds without a pause has to look at
 * the signal itself, and to let events in, or the signal cannot even be given before the answer is there.
 */
export function playToEnd(game: GameToPlay, choosers: Choosers, signal?: AbortSignal): Promise<MultiplayerGameState> {
  const end = play(game, choosers, signal);
  if (signal === undefined) return end;

  return new Promise((resolve, reject) => {
    const breakOff = (): void => reject(signal.reason);
    signal.addEventListener("abort", breakOff);
    void end.finally(() => signal.removeEventListener("abort", breakOff)).then(resolve, reject);
  });
}

async function play(game: GameToPlay, choosers: Choosers, signal: AbortSignal | undefined): Promise<MultiplayerGameState> {
  let state = apply(undefined, { ...game, type: "CREATE_GAME", requestId: "create" });
  let turns = 0;
  while (state.coreState.phase !== "gameEnd") {
    if (signal !== undefined) await letEventsIn(signal);
    state =
      state.coreState.phase === "roundEnd"
        ? apply(state, { type: "START_NEXT_ROUND", gameId: state.gameId, requestId: "next-round" })
        : await playTurn(state, `turn-${(turns += 1)}`, choosers);
  }
  return state;
}

async function playTurn(state: MultiplayerGameState, turnId: string, choosers: Choosers): Promise<MultiplayerGameState> {
  const base = { gameId: state.gameId, requestId: turnId, turnId, now: NOW };
  const started = apply(state, { ...base, type: "START_TURN" });
  const { playerId } = started.currentTurn!;
  const chooser = choosers[started.coreState.currentPlayerIndex]!;

  if (started.coreState.phase === "bidding") {
    const bid = await chooser.bid(started, playerId);
    return apply(started, { ...base, type: "SUBMIT_BID", playerId, bid });
  }
  const { tile, declaredNumber } = await chooser.move(started, playerId);
  return apply(started, { ...base, type: "SUBMIT_MOVE", playerId, tile, declaredNumber });
}

/**
 * Bots that never wait would keep the thread to the last tile, and whoever breaks the game off would not be heard. A
 * browser has only `setTimeout` for it; in Node that would add seconds to a game of two milliseconds.
 */
async function letEventsIn(signal: AbortSignal): Promise<void> {
  const { setImmediate = setTimeout } = globalThis as { readonly setImmediate?: (then: () => void) => unknown };
  await new Promise<void>((resolve) => setImmediate(resolve));
  signal.throwIfAborted();
}

/** A refused command gives back the state it was given. */
function apply(state: MultiplayerGameState | undefined, command: MultiplayerCommand): MultiplayerGameState {
  const { nextState, errors } = applyCommand(state, command);
  if (nextState === undefined || nextState === state) {
    throw new Error(`${command.type} was refused: ${errors.map(({ message }) => message).join(" ")}`);
  }
  return nextState;
}
