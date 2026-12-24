import { describe, expect, it } from "vitest";
import { dealHands } from "../../../src/classic/deal";
import { fives, handPips, type Hands, type Seat, type Totals } from "../../../src/classic";
import { commandOf, outcome, phaseOf, playOf, started, tableOf, taken, tile } from "./fixtures";
import golden from "./golden.json";

const { applyFivesCommand, fivesStandings, handPoints, lowestHands, startFivesMatch } = fives;

const SEATS: readonly Seat[] = [0, 1, 2, 3];
const handsOf = (hands: readonly (readonly string[])[]): Hands => hands.map((hand) => hand.map(tile)) as unknown as Hands;

interface Position {
  readonly hands: readonly (readonly string[])[];
  readonly line: readonly (readonly (string | null)[])[];
  readonly turn: number;
  readonly lead: number;
  readonly totals: readonly number[];
  readonly target: number;
}

/** A round in its middle. All the points so far come from round 1. */
function position({ hands, line, turn, lead, totals, target }: Position): fives.FivesState {
  const { state } = started({ seed: "golden", target });
  const points = totals as unknown as Totals;
  return {
    ...state,
    round: 2,
    turnId: 10,
    totals: points,
    gains: [{ round: 1, kind: "blockedTie", seat: null, gain: 0, points }],
    phase: { ...phaseOf(state), hands: handsOf(hands), laid: tableOf(line), turn: turn as Seat, lead: lead as Seat }
  };
}

describe("the golden round ends", () => {
  it.each(golden.rounds)("$id", ({ how, hands: texts, winner, pips, gain, tie }) => {
    const hands = handsOf(texts);
    const winners = how === "blocked" ? lowestHands(hands) : SEATS.filter((seat) => hands[seat].length === 0);

    expect(winners).toEqual(tie ?? [winner]);
    if (winner !== undefined) {
      expect(hands.reduce((sum, hand, seat) => sum + (seat === winner ? 0 : handPips(hand)), 0)).toBe(pips);
      expect(handPoints(hands, winner as Seat)).toBe(gain);
    }
  });
});

describe("the golden moves", () => {
  it.each(golden.moves)("$id", ({ play, expect: wanted, ...start }) => {
    const state = position(start);
    expect(outcome(taken(state, commandOf(state, playOf(play))))).toEqual(wanted);
  });
});

it.each(golden.standings)("the golden order $id", ({ totals, scoredAt, lead, places }) => {
  expect(fivesStandings(totals as unknown as Totals, scoredAt as unknown as Totals, lead as Seat)).toEqual(places);
});

describe("the start", () => {
  it("deals the hands of the seed, and the leader it draws may lead any tile", () => {
    const { state, events } = started({ seed: "start", target: 150 });
    const { hands, turn, lead, passesInRow } = phaseOf(state);
    expect(state).toMatchObject({ rules: "fives", target: 150, totals: [0, 0, 0, 0], scoredAt: [0, 0, 0, 0], round: 1, turnId: 1, gains: [] });
    expect(hands).toEqual(dealHands("start", 1));
    expect(events).toEqual([{ type: "ROUND_STARTED", round: 1, lead }]);
    expect(turn).toBe(lead);
    expect(passesInRow).toBe(0);
    for (const played of hands[lead]) {
      const { state: after, events: told } = taken(state, commandOf(state, { tile: played, end: "down" }));
      expect(told[0]).toMatchObject({ type: "PLAYED", seat: lead, tile: played, end: "left", source: "player" });
      expect(phaseOf(after).laid).toEqual([{ arm: null, near: played.side1, far: played.side2, seat: lead }]);
    }
  });

  it("refuses a setup Classic refuses", () => {
    for (const setup of [null, { seed: "", target: 150 }, { seed: "a", target: 151 }, { seed: "a", target: 150, lightning: { seed: "b", seats: [4] } }]) {
      expect(startFivesMatch(setup)).toMatchObject({ ok: false, errors: [{ code: "invalid_setup" }] });
    }
  });
});

it("an account of a round holds what every seat got in it, and the target ends the match at once", () => {
  const middle = position({ hands: [["5-2"], ["6-6"], ["3-2"], ["1-0"]], line: [["5-5", null], ["5-3", "left"]], turn: 0, lead: 2, totals: [100, 120, 60, 0], target: 150 });
  const out = taken(middle, commandOf(middle, playOf(["5-2", "right"])));
  expect(out.state.gains.at(-1)).toEqual({ round: 2, kind: "out", seat: 0, gain: 20, points: [25, 0, 0, 0] });
  expect(out.state.scoredAt).toEqual([10, 0, 0, 0]);
  expect(out.events.map(({ type }) => type)).toEqual(["PLAYED", "ROUND_ENDED"]);

  const near = { ...middle, target: 100 };
  const target = taken(near, commandOf(near, playOf(["5-2", "right"])));
  expect(target.state.gains.at(-1)).toEqual({ round: 2, kind: "target", seat: 0, gain: 0, points: [5, 0, 0, 0] });
  expect(target.events.map(({ type }) => type)).toEqual(["PLAYED", "ROUND_ENDED", "MATCH_ENDED"]);
  expect(target.events.at(-1)).toEqual({ type: "MATCH_ENDED", standings: [1, 0, 2, 3], totals: [105, 120, 60, 0] });
});

it("after a round nobody won the account names no winner, and the next round has a new deal", () => {
  const middle = position({ hands: [["4-1", "0-5"], ["3-3"], ["2-3"], ["5-2"]], line: [["6-4", null]], turn: 0, lead: 3, totals: [20, 0, 35, 0], target: 150 });
  const { state } = taken(middle, commandOf(middle, playOf(["4-1", "right"])));
  expect(state.gains.at(-1)).toEqual({ round: 2, kind: "blockedTie", seat: null, gain: 0, points: [0, 0, 0, 0] });
  const next = taken(state, { type: "NEXT_ROUND" });
  expect(next.events).toEqual([{ type: "ROUND_STARTED", round: 3, lead: 0 }]);
  expect(next.state).toMatchObject({ round: 3, turnId: 15, totals: [20, 0, 35, 0] });
  expect(phaseOf(next.state)).toMatchObject({ hands: dealHands("golden", 3), laid: [], turn: 0 });
});

it("a passed turn counts as a turn, and says which numbers the seat does not hold", () => {
  const middle = position({ hands: [["4-1", "0-0"], ["3-3", "2-5"], ["0-2"], ["1-5"]], line: [["6-4", null]], turn: 0, lead: 0, totals: [0, 0, 0, 0], target: 150 });
  const { state } = taken(middle, commandOf(middle, playOf(["4-1", "right"])));
  const { passedOn, passesInRow } = phaseOf(state);
  expect(passesInRow).toBe(2);
  expect(state.scoredAt).toEqual([0, 0, 0, 0]);
  expect(state.turnId).toBe(13);
  expect(passedOn.map((flags) => flags.flatMap((shut, pip) => (shut ? [pip] : [])))).toEqual([[], [1, 6], [1, 6], []]);
});

describe("refusals leave the match as it is", () => {
  const middle = position({ hands: [["5-2", "6-1"], ["6-6"], ["3-2"], ["1-0"]], line: [["5-5", null], ["5-3", "left"]], turn: 0, lead: 2, totals: [0, 0, 0, 0], target: 150 });
  const good = commandOf(middle, playOf(["5-2", "right"]));
  const over = taken({ ...middle, target: 50, totals: [45, 0, 0, 0] }, good).state;
  it.each([
    ["no command", middle, null, "invalid_command"],
    ["no object", middle, "PLAY", "invalid_command"],
    ["an unknown type", middle, { ...good, type: "PASS" }, "invalid_command"],
    ["an unknown end", middle, { ...good, end: "middle" }, "invalid_command"],
    ["another seat", middle, { ...good, seat: 1 }, "not_your_turn"],
    ["an old turn", middle, { ...good, turnId: 9 }, "stale_turn"],
    ["a tile of another hand", middle, { ...good, tile: tile("6-6") }, "tile_not_in_hand"],
    ["an arm that is not open", middle, { ...good, end: "up" }, "illegal_play"],
    ["a number that does not match", middle, { ...good, end: "left" }, "illegal_play"],
    ["the clock of another seat", middle, { type: "TIMEOUT", seat: 1, turnId: 10 }, "not_your_turn"],
    ["the clock of an old turn", middle, { type: "TIMEOUT", seat: 0, turnId: 9 }, "stale_turn"],
    ["the next round in the middle of one", middle, { type: "NEXT_ROUND" }, "wrong_phase"],
    ["a play after the end", over, good, "wrong_phase"],
    ["a round after the end", over, { type: "NEXT_ROUND" }, "wrong_phase"]
  ])("%s", (_, state, command, code) => {
    const result = applyFivesCommand(state, command);
    expect(result).toMatchObject({ events: [], errors: [{ code }] });
    expect(result.state).toBe(state);
  });
});
