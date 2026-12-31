import type { MultiplayerCommand } from "@domino-poker/core/multiplayer";

import { GameDirector } from "../rooms/GameDirector.js";
import { RoomEngine, type RoomEngineOptions } from "../rooms/RoomEngine.js";
import { lightningSeed } from "../store/lightning.js";
import { eyeSeed } from "../teams/eyeTeams.js";
import { noopTurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import { actionOf, type TableAction } from "./actions.js";
import { gameOf, type LeagueDay, type LeagueRun } from "./LeagueStore.js";

/** Longer than what is left of any day, and a game ends with its day: no turn runs out. */
const NO_CLOCK_MS = 86_400_000;
/** The seat of whose game it is. The others are the server's bots. */
export const PERSON = 0;

/** What a run drew from its day's seed: the same back tells everybody of the group the same tile. */
export const helpOf = ({ lightning, eye }: Pick<LeagueRun, "lightning" | "eye">, { seed }: LeagueDay) => ({
  ...(lightning ? { lightning: { seed: lightningSeed(seed), seats: [PERSON] } as const } : {}),
  ...(eye ? { eye: { seed: eyeSeed(seed), teams: [0, null, null, null] } as const } : {})
});

export interface SavedGame {
  readonly gameId: string;
  readonly engine: RoomEngine;
  readonly director: GameDirector;
}

/**
 * The game of a run right after what is saved of it. All four seats do again what they did, and the bots are not asked: a
 * release that changes the bots does not change a game that has begun. Throws when the run is not a game of this day.
 */
export function playSaved(run: Pick<LeagueRun, "day" | "actions" | "lightning" | "eye">, day: LeagueDay, listening: Pick<RoomEngineOptions, "clock" | "onEventsAppended" | "onEyeOpened">): SavedGame {
  const game = gameOf(day);
  const { gameId } = game;
  const engine = new RoomEngine({ ...listening, scheduler: noopTurnTimerScheduler });
  const director = new GameDirector({ engine, gameId });
  engine.dispatch({ type: "CREATE_GAME", ...game, requestId: "create", turnDurationMs: NO_CLOCK_MS, ...helpOf(run, day) });
  run.actions.forEach((word, index) => {
    if (!playAgain({ gameId, engine, director }, word, index)) throw new Error(`Action ${index + 1} of a run of ${run.day} does not fit its game.`);
  });
  return { gameId, engine, director };
}

/** A seat does what is saved of it. */
function playAgain({ gameId, engine, director }: SavedGame, word: string, index: number): boolean {
  while (engine.getGameState().currentTurn === undefined) {
    if (director.step().status === "game-over") return false;
  }
  const { playerId, turnId } = engine.getGameState().currentTurn!;
  // Not named after the turn: a press and the bid after it have the same.
  return engine.dispatch(commandFor(gameId, playerId, { requestId: `saved:${index}`, turnId }, actionOf(word))).accepted;
}

export function commandFor(gameId: string, playerId: string, turn: { readonly requestId: string; readonly turnId: string }, action: TableAction): MultiplayerCommand {
  const base = { ...turn, gameId, playerId, now: 0 };
  switch (action.type) {
    case "bid":
      return { ...base, type: "SUBMIT_BID", bid: action.bid };
    case "move":
      return { ...base, type: "SUBMIT_MOVE", tile: action.tile, declaredNumber: action.declaredNumber };
    case "eye":
      return { ...base, type: "OPEN_EYE", target: action.seat, back: action.back };
  }
}
