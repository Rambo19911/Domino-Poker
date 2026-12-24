import { describe, expect, it } from "vitest";
import { tileEquals } from "../../../src/dominoTile";
import { fives, type Seat, type Tile } from "../../../src/classic";
import { commandOf, phaseOf, started, taken } from "./fixtures";

const { fivesPlayerSnapshot, legalPlays } = fives;
const SEATS: readonly Seat[] = [0, 1, 2, 3];

/** Every play the first legal one, up to the step where `stop` says so. */
function playUntil(from: fives.FivesState, stop: (step: fives.FivesStep) => boolean): fives.FivesStep {
  let state = from;
  for (let steps = 0; steps < 1000; steps++) {
    if (state.phase.kind === "matchOver") throw new Error("the match is over");
    const [play] = state.phase.kind === "playing" ? legalPlays(state.phase.hands[state.phase.turn], state.phase.laid) : [];
    const step = taken(state, play === undefined ? { type: "NEXT_ROUND" } : commandOf(state, play));
    if (stop(step)) return step;
    state = step.state;
  }
  throw new Error("it never came to that");
}

/** Every tile written anywhere in a value. */
function tilesIn(value: unknown): readonly Tile[] {
  if (typeof value !== "object" || value === null) return [];
  return "side1" in value ? [value as Tile] : Object.values(value).flatMap(tilesIn);
}

const hasEvent = (type: fives.FivesEvent["type"]) => (step: fives.FivesStep) => step.events.some((event) => event.type === type);

describe("what one seat is sent", () => {
  it("in a round: its own hand, how many tiles the others hold, and all that is public", () => {
    const { state } = playUntil(started({ seed: "secret-seed", target: 150 }).state, hasEvent("PASSED"));
    const { hands, laid, turn, passesInRow, lead, passedOn } = phaseOf(state);
    for (const seat of SEATS) {
      const view = fivesPlayerSnapshot(state, seat);
      expect(view).toEqual({
        rules: "fives",
        seat,
        target: 150,
        round: state.round,
        turnId: state.turnId,
        totals: state.totals,
        scoredAt: state.scoredAt,
        gains: state.gains,
        phase: { kind: "playing", hand: hands[seat], handCounts: hands.map((hand) => hand.length), laid, turn, passesInRow, lead, passedOn }
      });
      expect(tilesIn(view)).toEqual(hands[seat]);
      expect(JSON.stringify(view)).not.toContain("secret-seed");
    }
  });

  it("between rounds and after the match: every hand, and still no seed", () => {
    const { state } = playUntil(started({ seed: "secret-seed", target: 50 }).state, hasEvent("ROUND_ENDED"));
    const last = playUntil(started({ seed: "secret-seed", target: 50 }).state, hasEvent("MATCH_ENDED")).state;
    for (const over of [state, last]) {
      const view = fivesPlayerSnapshot(over, 1);
      expect(view.phase).toEqual(over.phase);
      expect(JSON.stringify(view)).not.toContain("secret-seed");
    }
  });
});

describe("Lightning", () => {
  const setup = { seed: "storm", target: 300, lightning: { seed: "secret-bolt", seats: [1, 3] } };
  const start = started(setup).state;
  const chargeOf = (state: fives.FivesState, seat: Seat) => state.lightning?.charges.find((charge) => charge.seat === seat)?.tile;

  it("charges a tile in the hand of each owner in the first round, for the owner's eyes only", () => {
    for (const seat of SEATS) {
      const view = fivesPlayerSnapshot(start, seat).phase as fives.FivesPlayingView;
      const own = seat === 1 || seat === 3;
      expect("chargedTile" in view).toBe(own);
      expect(view.chargedTile).toEqual(chargeOf(start, seat));
      if (own) expect(view.hand).toContainEqual(view.chargedTile);
      expect(view).not.toHaveProperty("revealed");
      expect(JSON.stringify(view)).not.toContain("secret-bolt");
    }
    expect(started({ seed: "storm", target: 300 }).state).not.toHaveProperty("lightning");
  });

  it("turns up a tile of another hand right after the charged tile, for everyone, until the round ends", () => {
    const { state, events } = playUntil(start, hasEvent("TILE_REVEALED"));
    const [played, hit] = events;
    if (played?.type !== "PLAYED" || hit?.type !== "TILE_REVEALED") throw new Error("the strike does not follow the play");
    expect(played.tile).toEqual(chargeOf(start, played.seat));
    expect(hit.seat).toBe(played.seat);
    expect(hit.targetSeat).not.toBe(hit.seat);
    expect(phaseOf(state).hands[hit.targetSeat]).toContainEqual(hit.tile);
    for (const seat of SEATS) {
      expect(fivesPlayerSnapshot(state, seat).phase).toMatchObject({ revealed: [{ seat: hit.targetSeat, tile: hit.tile }] });
    }

    const over = playUntil(state, hasEvent("ROUND_ENDED")).state;
    expect(over.lightning?.revealed).toEqual([]);
    expect(over.lightning?.charges.every((charge) => charge.tile === undefined)).toBe(true);
  });

  it("carries a charge that was not played into the next round's hand", () => {
    // Everybody keeps the charged tile as long as another one can be played.
    let state = start;
    while (state.phase.kind === "playing") {
      const { hands, turn, laid } = state.phase;
      const plays = legalPlays(hands[turn], laid);
      const charged = chargeOf(state, turn);
      const play = plays.find(({ tile }) => charged === undefined || !tileEquals(tile, charged)) ?? plays[0]!;
      state = taken(state, commandOf(state, play)).state;
    }
    const waiting = state.lightning?.charges.map((charge) => charge.seat) ?? [];
    expect(waiting).not.toEqual([]);
    const next = taken(state, { type: "NEXT_ROUND" }).state;
    for (const seat of waiting) {
      expect(phaseOf(next).hands[seat]).toContainEqual(chargeOf(next, seat));
    }
  });
});
