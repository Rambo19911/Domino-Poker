import { applyCommand, chooseMove, fives, SEATS, startMatch, type BotLevel, type MatchState, type Seat } from "../../../src/classic";
import { createSeededRng } from "../../../src/multiplayer/determinism";

export function botViewOf(state: MatchState): fives.FivesBotView {
  if (state.rules !== "fives" || state.phase.kind !== "playing") throw new Error("no seat of All Fives is to move");
  const view = fives.fivesBotView(fives.fivesPlayerSnapshot(state, state.phase.turn));
  if (view === undefined) throw new Error("the seat to move has no view");
  return view;
}

/** A whole match of four bots through the door. Every play must be a legal one. Gives the places. */
export function botMatch(seed: string, levelOf: (seat: Seat) => BotLevel, choose: typeof fives.chooseFivesMove = chooseMove): readonly Seat[] {
  const start = startMatch({ rules: "fives", seed, target: 150 });
  if (!start.ok) throw new Error(start.errors[0]?.message);
  const rng = createSeededRng(`rng:${seed}`);
  let state = start.state;
  while (state.phase.kind !== "matchOver") {
    let command: unknown = { type: "NEXT_ROUND" };
    if (state.phase.kind === "playing") {
      const { turn: seat } = state.phase;
      command = { type: "PLAY", seat, turnId: state.turnId, ...choose(botViewOf(state), levelOf(seat), rng) };
    }
    const result = applyCommand(state, command);
    if (result.errors.length > 0) throw new Error(result.errors[0]?.message);
    state = result.state;
  }
  return state.phase.standings;
}

/** How many of so many matches one bot wins against three of another level. It sits in every seat equally often. */
export function winsOf(one: BotLevel, others: BotLevel, matches: number, choose?: typeof fives.chooseFivesMove): number {
  return Array.from({ length: matches }, (_, match) => {
    const own = SEATS[match % SEATS.length];
    return botMatch(`${one}:${others}:${match}`, (seat) => (seat === own ? one : others), choose)[0] === own;
  }).filter(Boolean).length;
}
