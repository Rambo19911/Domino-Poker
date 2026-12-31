import { botChooser } from "@domino-poker/analyst/bots";
import { ownChoice, playedRound, type OwnChoice } from "@domino-poker/analyst/playedRound";
import { autoChooser, playToEnd, type Chooser } from "@domino-poker/core/multiplayer";
import { cup } from "@domino-poker/shared";
import { afterEach, describe, expect, it } from "vitest";

import { startComputeProcess, type ComputeProcess } from "../../src/compute/computeProcess.js";
import type { Job } from "../../src/compute/jobs.js";
import { workOut } from "../../src/compute/work.js";
import { publicKeyOf } from "../cup/keys.js";

/** The built one, as in `computeProcess.test.ts`. */
const BUILT = new URL("../../dist/compute/child.js", import.meta.url);
/** The judge thinks up to a second for each choice, and so does the first seat. */
const LONG = 240_000;

let child: ComputeProcess | undefined;
afterEach(() => child?.kill());

/** Seat 0 plays as the judge would. Seat 1 bids seven, whatever it holds. Seat 2 leaves everything to the clock, and seat 3 is a bot. */
async function playedBy(seed: string): Promise<{ readonly job: Job<"playedRound">; readonly points: readonly number[] }> {
  const own: OwnChoice[] = [];
  const person = (seat: 0 | 1, chooser: Chooser): Chooser => ({
    bid: (state, id) => (own.push(ownChoice(state, seat)), chooser.bid(state, id)),
    move: (state, id) => (own.push(ownChoice(state, seat)), chooser.move(state, id))
  });
  const reaches: Chooser = { ...autoChooser, bid: () => 7 };
  const { coreState } = await playToEnd({ gameId: "round", seed, numberOfRounds: 1 }, [person(0, botChooser("epic")), person(1, reaches), autoChooser, autoChooser]);
  const round = playedRound(coreState, own)!;
  return { job: { kind: "playedRound", given: { id: seed, round, seats: [0, 1, 2, 3], most: 2, from: 0 } }, points: coreState.players.map(({ totalScore }) => totalScore) };
}

describe("a round of the cup, worked out", () => {
  it("who plays as the judge stands before who gives points away, with fewer points as well; the process comes to the same as we do", async () => {
    const played = [await playedBy("round-1"), await playedBy("round-2")];
    child = startComputeProcess(BUILT);
    await child.ready;
    const found: cup.JudgedSeat[][] = [];
    for (const { job, points } of played) {
      const seats = await workOut(job, async () => undefined);
      expect(seats).toMatchObject([
        { seat: 0, choices: 2, lost: 0, points: points[0] },
        { seat: 1, choices: 2, points: points[1] }
      ]);
      expect(seats[1]!.lost).toBeGreaterThan(5);
      expect(await child.compute(job)).toEqual(seats);
      found.push([...seats]);
    }
    const seat = (userId: string): cup.SeatFact => ({ userId, publicKey: publicKeyOf(userId), points: 0, exactBids: 0, lastRoundPoints: 0, place: null, advanced: null });
    const table = { stage: 0, tableNo: 1, state: "running", round: 2, seats: [seat("judge"), seat("reaches"), seat("clock"), seat("late")] } as const;
    const facts: cup.PlayedFacts = { cupId: "cup", state: "running", stages: [], tables: [table], players: table.seats.map(({ userId }) => ({ userId: userId!, name: userId!, avatar: "", state: "playing" })) };
    // The other one has many more points here.
    const rounds = found.map((seats) => ({ stage: 0, tableNo: 1, seats: seats.map((one) => (one.seat === 1 ? { ...one, points: 200 } : one)) }));
    expect(cup.bestPlay(facts, rounds).map(({ n }) => n)).toEqual(["judge", "reaches"]);
  }, LONG);

  it("looks at nobody who has left the cup", async () => {
    const { job } = await playedBy("round-1");
    expect(await workOut({ ...job, given: { ...job.given, seats: [1, 2], most: 1 } }, async () => undefined)).toMatchObject([{ seat: 1, choices: 1 }]);
    expect(await workOut({ ...job, given: { ...job.given, seats: [3] } }, async () => undefined)).toEqual([]);
  }, LONG);
});
