import { expect, it } from "vitest";
import { createSeededRng } from "../../../src/multiplayer/determinism";
import { fives, type Tile, type Totals } from "../../../src/classic";
import { commandOf, outcome, phaseOf, started, taken } from "./fixtures";
import * as referee from "./referee.mjs";

/** Whole matches of random plays: the engine and the second scorer must agree on every play. */
const MATCHES = 2000;
const TARGETS = [50, 100, 150, 200, 250, 300];

const text = ({ side1, side2 }: Tile): string => `${side1}-${side2}`;

/** Adds what a step paid to a clock of the test's own, for the order of equal totals. */
function clocked(scoredAt: number[], events: readonly fives.FivesEvent[]): void {
  for (const event of events) {
    const paid = event.type === "PLAYED" ? { seat: event.seat, points: event.points } : event.type === "ROUND_ENDED" && "gain" in event.result ? { seat: event.result.winner, points: event.result.gain } : undefined;
    if (paid !== undefined && paid.points > 0) scoredAt[paid.seat] = Math.max(...scoredAt) + 1;
  }
}

/** One match, with a list of what each side says after every play. */
function playMatch(match: number, ends: Map<string, number>) {
  const seed = `parity-${match}`;
  const random = createSeededRng(seed);
  let { state } = started({ seed, target: TARGETS[match % TARGETS.length] });
  const firstLead = phaseOf(state).lead;
  const engine: unknown[] = [];
  const scorer: unknown[] = [];
  const scoredAt = [0, 0, 0, 0];
  let line: (readonly [string, string])[] = [];
  let lead = firstLead;
  while (state.phase.kind !== "matchOver") {
    if (state.phase.kind === "roundOver") {
      lead = state.phase.nextLead;
      line = [];
      state = taken(state, { type: "NEXT_ROUND" }).state;
      engine.push(phaseOf(state).turn);
      scorer.push(lead);
    }
    const { hands, turn, laid } = phaseOf(state);
    const table = new referee.Table();
    for (const [tile, arm] of line) table.lay(tile, arm);
    const legal = hands[turn].flatMap((tile) => table.fits(text(tile)).map((end: string) => ({ tile, end: end as fives.Arm })));
    engine.push(fives.legalPlays(hands[turn], laid));
    scorer.push(legal);

    const play = legal[Math.floor(random() * legal.length)];
    const step = taken(state, commandOf(state, play));
    const move = [text(play.tile), play.end] as const;
    engine.push(outcome(step));
    scorer.push(referee.move({ target: state.target, totals: state.totals, lead, turn, hands: hands.map((hand) => hand.map(text)), line, play: move }));
    clocked(scoredAt, step.events);
    line.push(move);
    state = step.state;
    if (state.phase.kind === "playing") {
      engine.push(state.phase.passesInRow);
      scorer.push(step.events.filter((event) => event.type === "PASSED").length);
    } else {
      const { kind } = state.phase.result;
      ends.set(kind, (ends.get(kind) ?? 0) + 1);
    }
  }
  engine.push(state.phase.standings, state.totals);
  scorer.push(referee.places({ totals: state.totals, scoredAt, lead }), sumOfRounds(state.gains));
  return { engine, scorer, firstLead };
}

function sumOfRounds(gains: readonly fives.FivesGain[]): Totals {
  const sum = [0, 0, 0, 0];
  for (const { points } of gains) points.forEach((got, seat) => (sum[seat]! += got));
  return sum as unknown as Totals;
}

it(`${MATCHES} random matches agree with the second scorer on every play`, { timeout: 120_000 }, () => {
  const ends = new Map<string, number>();
  const leads = [0, 0, 0, 0];
  for (let match = 0; match < MATCHES; match++) {
    const { engine, scorer, firstLead } = playMatch(match, ends);
    expect(engine, `match ${match}`).toEqual(scorer);
    leads[firstLead]! += 1;
  }
  // Every way a round can end came up, and the seed draws no seat much more often than another.
  expect([...ends.keys()].sort()).toEqual(["blocked", "blockedTie", "out", "target"]);
  for (const count of leads) expect(Math.abs(count - MATCHES / 4)).toBeLessThan(MATCHES / 20);
});
