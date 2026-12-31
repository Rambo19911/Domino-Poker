import { autoChooser, playToEnd, type Chooser, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { botChooser } from "../src/bots.ts";
import { ownChoice, playedRound, reviewOfPerson, type OwnChoice } from "../src/playedRound.ts";
import { judgeRound } from "../src/roundVerdict.ts";
import { OBVIOUS_MISTAKES, reviewOf } from "./obviousMistakes.ts";

/** The judge thinks as long as Epic does, about half a second for a choice. */
const LONG = 240_000;

/** A round in which the first seat is played by `person`, as it is kept. */
async function roundPlayedBy(person: Chooser, seed: string): Promise<MatchReview> {
  const own: OwnChoice[] = [];
  const seen = <T>(state: MultiplayerGameState, choose: () => T): T => {
    own.push(ownChoice(state, 0));
    return choose();
  };
  const watched: Chooser = { bid: (state, id) => seen(state, () => person.bid(state, id)), move: (state, id) => seen(state, () => person.move(state, id)) };
  const { coreState } = await playToEnd({ gameId: "round", seed, numberOfRounds: 1 }, [watched, autoChooser, autoChooser, autoChooser]);
  return reviewOfPerson(playedRound(coreState, own)!, 0, seed);
}

/** Bids seven, and plays what the rooms' bot would. */
const REACHES_TOO_HIGH: Chooser = { ...autoChooser, bid: () => 7 };

/** How often it stopped between two choices, beside what it found. */
async function judged(review: MatchReview, how: { readonly most?: number; readonly from?: number } = {}) {
  let pauses = 0;
  const verdict = await judgeRound(review, 1, { ...how, pause: () => (pauses += 1) });
  return { ...verdict, pauses };
}

describe("a round, judged", () => {
  it("cost nothing where the person bid and played as the judge would", async () => {
    const review = await roundPlayedBy(botChooser("epic"), "as-the-judge");
    const { choices, lost, pauses } = await judged(review);
    expect(lost).toBe(0);
    expect(choices).toBeGreaterThan(3);
    expect(pauses).toBe(choices);
  }, LONG);

  it("is judged by Epic and nobody weaker: a bid of Epic's that Medium would call a mistake costs nothing", async () => {
    const epic = botChooser("epic");
    const review = await roundPlayedBy({ ...autoChooser, bid: epic.bid }, "judge-19");
    expect(await judged(review, { most: 1 })).toMatchObject({ choices: 1, lost: 0 });
  }, LONG);

  it("cost points where the bid was far too high, also when that is all that is looked at", async () => {
    const review = await roundPlayedBy(REACHES_TOO_HIGH, "too-high");
    const bid = await judged(review, { most: 1 });
    expect(bid.choices).toBe(1);
    expect(bid.lost).toBeGreaterThan(5);
    // To a tenth of a point, and no coarser.
    expect(bid.lost).toBe(Math.round(bid.lost * 10) / 10);
    expect(bid.lost).not.toBe(Math.round(bid.lost));
    // The same place gives the same again.
    expect(await judged(review, { most: 1 })).toEqual(bid);
    // The bid of the clock is not the person's.
    const byTheClock = { ...review, playedRounds: review.playedRounds!.map((one) => ({ ...one, ownBid: false })) };
    expect((await judged(byTheClock)).choices).toBe((await judged(review)).choices - 1);
  }, LONG);

  it("begins where it is told to and goes round: every choice is looked at once in as many looks", async () => {
    const review = await roundPlayedBy(REACHES_TOO_HIGH, "too-high");
    const all = await judged(review);
    const last = review.decisions.filter(({ legal }) => legal.length > 1).at(-1)!.trick;
    // From the last tile there was a choice at, the next is the bid.
    const [tile, both] = [await judged(review, { from: last, most: 1 }), await judged(review, { from: last, most: 2 })];
    expect(both.lost).toBeCloseTo(tile.lost + (await judged(review, { most: 1 })).lost, 1);
    expect((await judged(review, { from: 3 })).lost).toBeCloseTo(all.lost, 1);
  }, LONG);

  it.each(OBVIOUS_MISTAKES.filter(({ kind }) => ["neededTrickMissed", "aceNotLed", "trumpWasted"].includes(kind)))("cost points where a tile was plainly wrong: $why", async (position) => {
    const review = reviewOf(position);
    const last = review.decisions.length;
    expect((await judged(review, { from: last, most: 1 })).lost).toBeGreaterThan(1);
  }, LONG);

  it("has nothing to look at where the rules left no choice", async () => {
    const review = await roundPlayedBy(REACHES_TOO_HIGH, "too-high");
    const forced = { ...review, decisions: review.decisions.filter(({ legal }) => legal.length === 1), playedRounds: [{ ...review.playedRounds![0]!, ownBid: false }] };
    expect(await judged(forced)).toEqual({ choices: 0, lost: 0, pauses: 0 });
  }, LONG);
});
