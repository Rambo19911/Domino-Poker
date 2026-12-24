import { expect } from "vitest";
import { fives, type Pip, type Tile } from "../../../src/classic";

/** "5-2" as a tile, the numbers in the order they are written. */
export function tile(text: string): Tile {
  const [side1, side2] = text.split("-").map(Number) as [Pip, Pip];
  return { side1, side2 };
}

/** One play of the golden file: the tile and its arm, `null` for the round's first tile. */
export type GoldenPlay = readonly (string | null)[];

export function playOf([text, arm]: GoldenPlay): fives.FivesPlay {
  return { tile: tile(text ?? ""), end: (arm ?? "left") as fives.Arm };
}

/** The table after these plays. Which seat played does not matter to the cases that use it. */
export function tableOf(plays: readonly GoldenPlay[]): readonly fives.LaidTile[] {
  return plays.reduce<readonly fives.LaidTile[]>((laid, one) => fives.lay(laid, playOf(one), 0), []);
}

export function started(setup: unknown): fives.FivesStep {
  const start = fives.startFivesMatch(setup);
  if (!start.ok) throw new Error(start.errors[0]?.message);
  return start;
}

/** The step of a command the engine must take. */
export function taken(state: fives.FivesState, command: unknown): fives.FivesStep {
  const { errors, ...step } = fives.applyFivesCommand(state, command);
  expect(errors).toEqual([]);
  return step;
}

export function phaseOf(state: fives.FivesState): fives.FivesPlayingPhase {
  if (state.phase.kind !== "playing") throw new Error(`the phase is ${state.phase.kind}`);
  return state.phase;
}

export const commandOf = (state: fives.FivesState, play: fives.FivesPlay) => ({ type: "PLAY", seat: phaseOf(state).turn, turnId: state.turnId, ...play });

/** What follows from one play, in the words of the golden file and of the second scorer. */
export function outcome({ state, events }: fives.FivesStep) {
  const played = events.find((event) => event.type === "PLAYED");
  const passed = events.filter((event) => event.type === "PASSED").map((event) => event.seat);
  const common = { sum: played?.sum, points: played?.points, passed, totals: [...state.totals], matchOver: state.phase.kind === "matchOver" };
  if (state.phase.kind === "playing") {
    return { ...common, end: null, turn: state.phase.turn };
  }
  const { result } = state.phase;
  const lead = state.phase.kind === "roundOver" ? { nextLead: state.phase.nextLead } : {};
  if (result.kind === "blockedTie") {
    return { ...common, ...lead, end: "tie", tie: fives.lowestHands(result.hands) };
  }
  return { ...common, ...lead, end: result.kind, winner: result.winner, ...(result.kind === "target" ? {} : { gain: result.gain }) };
}
