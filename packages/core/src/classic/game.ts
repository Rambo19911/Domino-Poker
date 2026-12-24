import type { MultiplayerRng } from "../multiplayer/determinism";
import { applyClassicCommand, startClassicMatch } from "./applyClassicCommand";
import { chooseMove as chooseClassicMove, type BotLevel } from "./bot/chooseMove";
import type { ClassicBotView } from "./bot/view";
import { applyFivesCommand, startFivesMatch } from "./fives/applyFivesCommand";
import type { FivesBotView } from "./fives/bot";
import { chooseFivesMove } from "./fives/hardBot";
import { fivesPlayerSnapshot, type FivesPlayerSnapshot } from "./fives/snapshot";
import type { FivesEvent, FivesPlay, FivesState } from "./fives/types";
import { parseClassicSetup } from "./parse";
import { replay, type Applied, type Start } from "./replay";
import { classicPlayerSnapshot, type ClassicPlayerSnapshot } from "./snapshots";
import type { ClassicEvent, ClassicState, Play, Seat } from "./types";

/**
 * The one door to both games, for whoever has a match and not a game in mind. Each function looks
 * at the rules once and hands over to that game's engine.
 */

export type MatchState = ClassicState | FivesState;
export type MatchEvent = ClassicEvent | FivesEvent;
export type MatchResult = Applied<MatchState, MatchEvent>;
export type MatchStartResult = Start<MatchState, MatchEvent>;
/** What one player is sent. */
export type MatchPlayerSnapshot = ClassicPlayerSnapshot | FivesPlayerSnapshot;

/** A setup without rules is Classic's. */
export function startMatch(setup: unknown): MatchStartResult {
  return parseClassicSetup(setup)?.rules === "fives" ? startFivesMatch(setup) : startClassicMatch(setup);
}

export function applyCommand(state: MatchState, command: unknown): MatchResult {
  return state.rules === "fives" ? applyFivesCommand(state, command) : applyClassicCommand(state, command);
}

export function playerSnapshot(state: MatchState, seat: Seat): MatchPlayerSnapshot {
  return state.rules === "fives" ? fivesPlayerSnapshot(state, seat) : classicPlayerSnapshot(state, seat);
}

/** The move of a bot, which sees the table of one game: a line, or the tiles in the order they were laid. */
export function chooseMove(view: ClassicBotView, level: BotLevel, rng: MultiplayerRng): Play;
export function chooseMove(view: ClassicBotView | FivesBotView, level: BotLevel, rng: MultiplayerRng): FivesPlay;
export function chooseMove(view: ClassicBotView | FivesBotView, level: BotLevel, rng: MultiplayerRng): FivesPlay {
  return "laid" in view ? chooseFivesMove(view, level, rng) : chooseClassicMove(view, level, rng);
}

/** The match of this setup after these commands, or the first command that it refuses. */
export function replayMatch(setup: unknown, commands: readonly unknown[]): MatchStartResult {
  return replay(startMatch(setup), applyCommand, commands);
}
