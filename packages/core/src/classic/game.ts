import { applyClassicCommand, startClassicMatch } from "./applyClassicCommand";
import { applyFivesCommand, startFivesMatch } from "./fives/applyFivesCommand";
import { fivesPlayerSnapshot, type FivesPlayerSnapshot } from "./fives/snapshot";
import type { FivesEvent, FivesState } from "./fives/types";
import { parseClassicSetup } from "./parse";
import { replay, type Applied, type Start } from "./replay";
import { classicPlayerSnapshot, type ClassicPlayerSnapshot } from "./snapshots";
import type { ClassicEvent, ClassicState, Seat } from "./types";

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

/** The match of this setup after these commands, or the first command that it refuses. */
export function replayMatch(setup: unknown, commands: readonly unknown[]): MatchStartResult {
  return replay(startMatch(setup), applyCommand, commands);
}
