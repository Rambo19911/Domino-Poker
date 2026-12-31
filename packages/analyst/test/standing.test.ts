import { bidPlayedWell, placeAfter, USUAL_ROUNDS, type ToldOfBid } from "@domino-poker/ai";
import { getStandings, type GameState } from "@domino-poker/core";
import { autoChooser, playToEnd } from "@domino-poker/core/multiplayer";
import { score, type SeatTuple } from "@domino-poker/engine";
import { describe, expect, it } from "vitest";

import { botChooser } from "../src/bots.ts";
import { standingBefore } from "../src/standing.ts";
import { playedInRoom } from "./roomGame.ts";

const SEATS = [0, 1, 2, 3] as const;
const bySeat = ({ players }: GameState, of: (player: GameState["players"][number]) => number): SeatTuple<number> => players.map(of) as SeatTuple<number>;

describe("how a game stands before a round", () => {
  /** The totals that the table itself had, by round. */
  const played = (isOut: (round: number) => boolean = () => false) => {
    const totals: number[][] = [];
    const review = playedInRoom(({ coreState }) => {
      totals[coreState.currentRound] ??= bySeat(coreState, ({ totalScore }) => totalScore);
      return isOut(coreState.currentRound) ? "nothing" : "plays";
    }, 5);
    return { totals, review };
  };

  it("is what the table had, and known of the last two rounds alone", () => {
    const { totals, review } = played();
    expect(new Set(totals[5]).size).toBeGreaterThan(1);
    expect([1, 2, 3, 4, 5].map((round) => standingBefore(review(), round))).toEqual([undefined, undefined, undefined, { totals: totals[4], roundsLeft: 1 }, { totals: totals[5], roundsLeft: 0 }]);
  });

  it("is not known where none of the tiles of a round before is the player's: its bids are not in the review", () => {
    // Three turns run out, then the autopilot has the seat until the third round.
    const { totals, review } = played((round) => round === 2);
    expect(standingBefore(review(), 5)).toBeUndefined();
    expect(standingBefore(review({ clockToo: true }), 5)).toEqual({ totals: totals[5], roundsLeft: 0 });
  });
});

describe("the place after a round", () => {
  it("is the one that the rules of the game give, with all that decides between two who are level", async () => {
    let level = 0;
    for (let nth = 0; nth < 300; nth += 1) {
      const { coreState } = await playToEnd({ gameId: "g", seed: `place-${nth}`, numberOfRounds: 2 }, [autoChooser, autoChooser, autoChooser, autoChooser]);
      const round = { bids: bySeat(coreState, ({ bid }) => bid), taken: bySeat(coreState, ({ tricksWon }) => tricksWon), firstSeat: coreState.dealerIndex as 0 | 1 | 2 | 3 };
      const ends = bySeat(coreState, ({ totalScore }) => totalScore);
      const totals = ends.map((end, seat) => end - score(round.bids[seat]!, round.taken[seat]!)) as SeatTuple<number>;
      const standings = getStandings(coreState);
      expect(SEATS.map((seat) => placeAfter(round, seat, { totals, roundsLeft: 0 }, nth))).toEqual(coreState.players.map(({ id }) => standings.indexOf(id) + 1));
      const alike = SEATS.map((seat) => [ends[seat], round.bids[seat], round.taken[seat]].join());
      if (new Set(alike).size < 4) level += 1;
    }
    // In some of them only who led the round decides.
    expect(level).toBeGreaterThan(5);
  });

  it("with a round to come is that of all the usual ones: nobody is ahead by their seat, and a lead lasts as far as it can", () => {
    const round = { bids: [1, 1, 1, 1] as SeatTuple<number>, taken: [1, 1, 1, 1] as SeatTuple<number>, firstSeat: 0 as const };
    const all = 4 * USUAL_ROUNDS.length;
    const meanPlaces = (totals: SeatTuple<number>): number[] => SEATS.map((seat) => Array.from({ length: all }, (_none, nth) => placeAfter(round, seat, { totals, roundsLeft: 1 }, nth)).reduce((sum, place) => sum + place, 0) / all);
    expect(meanPlaces([10, 10, 10, 10])).toEqual([2.5, 2.5, 2.5, 2.5]);
    const [first, second, third, last] = meanPlaces([30, 10, 0, -300]) as [number, number, number, number];
    expect(first).toBeGreaterThan(1);
    expect(first).toBeLessThan(second);
    expect(second).toBeLessThan(third);
    expect(third).toBeLessThan(3);
    expect(last).toBe(4);
  });

  it("goes by rounds that Medium bots really play", async () => {
    const medium = botChooser("medium");
    const { coreState } = await playToEnd({ gameId: "usual", seed: "usual:1", numberOfRounds: 1 }, [medium, medium, medium, medium]);
    expect(bySeat(coreState, ({ totalScore }) => totalScore)).toEqual(USUAL_ROUNDS[1]);
  });
});

it("the place of a bid is put right with how often it is really made: good players make it more often than the playouts do", () => {
  const told = (makes: number, place: number, placeWhenMade?: number): ToldOfBid => ({ points: 15, ahead: 9, makes: [makes, 0.5, 0.5, 0.5], winner: [0.25, 0.25, 0.25, 0.25], holds: [], place, ...(placeWhenMade === undefined ? {} : { placeWhenMade }) });
  // Second where it is made, the last where it is not.
  const { makes, place } = bidPlayedWell(told(0.5, 3, 2), 2, 0);
  expect(makes[0]).toBeGreaterThan(0.55);
  expect(place).toBeCloseTo(2 * makes[0] + 4 * (1 - makes[0]));
  // Always made, never made, and a bid of 1, that is given up for what is better.
  expect([bidPlayedWell(told(1, 2, 2), 2, 0), bidPlayedWell(told(0, 4), 2, 0), bidPlayedWell(told(0.5, 3, 2), 1, 0)].map((one) => one.place)).toEqual([2, 4, 3]);
});
