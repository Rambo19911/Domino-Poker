import { type EyeState, type LightningSetup } from "../../src";
import {
  applyCommand,
  type MultiplayerApplyResult,
  type MultiplayerCommand,
  type MultiplayerEvent,
  type MultiplayerGameState
} from "../../src/multiplayer";
import { playDominoPoker } from "../lightning/games";

/** Whole games with Crystal Eye: recorded games played once more, with something done between their commands. */

/** Seats 0 and 1 are of one team, seat 2 of another, seat 3 plays without the Eye. */
export const TEAMS: EyeState["teams"] = [0, 0, 1, null];
export const EYE = { seed: "eye-secret", teams: TEAMS };
const HUMANS = [0, 1, 2, 3];
const BASE = { gameId: "game-1", requestId: "request" };

type CreateCommand = Extract<MultiplayerCommand, { readonly type: "CREATE_GAME" }>;

export interface GameOptions extends Pick<CreateCommand, "eye" | "dealers"> {
  readonly seed: string;
  readonly numberOfRounds?: number;
  readonly lightning?: LightningSetup;
}

export function create(options: Partial<CreateCommand>): MultiplayerApplyResult {
  return applyCommand(undefined, { ...BASE, type: "CREATE_GAME", seed: "eye-game", humanSeatIndices: HUMANS, ...options });
}

export function step(state: MultiplayerGameState | undefined, command: MultiplayerCommand): MultiplayerApplyResult & { readonly nextState: MultiplayerGameState } {
  const result = applyCommand(state, command);
  if (result.nextState === undefined || result.errors.length > 0) {
    throw new Error(`${command.type} was refused: ${JSON.stringify(result.errors)}`);
  }
  return { ...result, nextState: result.nextState };
}

/** The command that told this event first. */
function commandOf(event: MultiplayerEvent): MultiplayerCommand {
  switch (event.type) {
    case "TURN_STARTED":
      return { ...BASE, type: "START_TURN", turnId: event.turn.turnId, now: event.turn.startedAt };
    case "TURN_TIMEOUT":
      return { ...BASE, type: "TURN_TIMEOUT", turnId: event.turnId, now: 10_001 };
    case "BID_ACCEPTED":
      return { ...BASE, type: "SUBMIT_BID", playerId: event.playerId, turnId: event.turnId, now: 0, bid: event.bid };
    case "MOVE_ACCEPTED": {
      const { playerId, turnId, tile, declaredNumber } = event;
      return { ...BASE, type: "SUBMIT_MOVE", playerId, turnId, now: 0, tile, ...(declaredNumber === undefined ? {} : { declaredNumber }) };
    }
    case "ROUND_RESULT":
      return { ...BASE, type: "START_NEXT_ROUND" };
    default:
      throw new Error(`No command begins with ${event.type}.`);
  }
}

/**
 * The game `options` gives without the Eye, command by command, with the Eye.
 * `between` is given every state and may go on from another one.
 */
export function playAgain(
  options: GameOptions,
  between: (state: MultiplayerGameState) => MultiplayerGameState
): { readonly events: readonly MultiplayerEvent[]; readonly end: MultiplayerGameState } {
  const { eye, ...plain } = { humanSeatIndices: HUMANS, ...options };
  const recorded = playDominoPoker(plain).steps.slice(1);
  let state = between(step(undefined, { ...BASE, type: "CREATE_GAME", numberOfRounds: 2, ...plain, eye }).nextState);
  const events: MultiplayerEvent[] = [];
  for (const { events: told } of recorded) {
    const result = step(state, commandOf(told[0]!));
    events.push(...result.events);
    state = between(result.nextState);
  }
  return { events, end: state };
}
