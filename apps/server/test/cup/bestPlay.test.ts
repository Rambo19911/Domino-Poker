import type { PlayedRound } from "@domino-poker/analyst/playedRound";
import { cup } from "@domino-poker/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { BEST_PLAY_EVERY_MS, BestPlay, type KeptRound } from "../../src/cup/BestPlay.js";
import { publicKeyOf } from "./keys.js";

/** The queue of the rounds and the list made of them. The rounds that are kept are this test's; the process that computes is the test too. */

const CUP_ID = "cup-2026-W51";
const PEOPLE = ["ann", "ben", "cid", "dan"];
const NOBODY: ReadonlySet<string> = new Set();
const ROUND = { lead: 0, bids: "1111", plays: "", people: [] } satisfies PlayedRound;

const seatOf = (userId: string): cup.SeatFact => ({ userId, publicKey: publicKeyOf(userId), points: 0, exactBids: 0, lastRoundPoints: 0, place: null, advanced: null });
const PLAYED: cup.PlayedFacts = {
  cupId: CUP_ID,
  state: "running",
  stages: [],
  tables: [{ stage: 0, tableNo: 1, state: "running", round: 0, seats: [seatOf("ann"), seatOf("ben"), seatOf("cid"), seatOf("dan")] }],
  players: PEOPLE.map((userId) => ({ userId, name: userId, avatar: "avatar-01", state: "playing" }))
};

const kept = (round: number, rest: Partial<KeptRound> = {}): KeptRound => ({ cupId: CUP_ID, stage: 0, tableNo: 1, round, tables: 1, seats: [0, 1, 2, 3], ...rest });
/** ann gives away 1 a choice, ben 2, cid 3, dan 4. */
const FOUND: readonly cup.JudgedSeat[] = [0, 1, 2, 3].map((seat) => ({ seat: seat as cup.SeatNo, choices: 1, lost: seat + 1, points: 0 }));

describe("who plays best, on the server", () => {
  let now: number;
  let rounds: KeptRound[];
  let best: BestPlay;
  const start = (): BestPlay => new BestPlay({ store: { keptRounds: async () => rounds, playedRound: async () => ROUND }, clock: () => now });
  /** The next job is done. Its id; `undefined` when nothing waits. */
  const work = async (found = FOUND): Promise<string | undefined> => {
    const job = await best.next(NOBODY);
    if (job !== undefined) await best.save(job.id, found);
    return job?.id;
  };
  const names = (played = PLAYED): string[] | undefined => best.list(played)?.map(({ n }) => n);

  beforeEach(() => {
    now = 1_000_000;
    rounds = [];
    best = start();
  });

  it("judges each round once, the oldest first, and tells who gave away the least", async () => {
    rounds = [kept(1), kept(2)];
    expect([await work(), await work(), await work()]).toEqual([`${CUP_ID}/0/1/1`, `${CUP_ID}/0/1/2`, undefined]);
    expect(names()).toEqual(["ann", "ben", "cid"]);
  });

  it("after a start it tells nobody until it has judged what was there, and then the same three; rounds that ended meanwhile keep nobody waiting", async () => {
    rounds = [kept(1), kept(2)];
    await work();
    await work();
    const before = best.list(PLAYED);

    best = start();
    expect(best.list(PLAYED)).toBeUndefined();
    await work([]);
    rounds.push(kept(3));
    expect(best.list(PLAYED)).toBeUndefined();
    best = start();
    rounds = rounds.slice(0, 2);
    await work();
    rounds.push(kept(3));
    await work();
    expect(best.list(PLAYED)).toEqual(before);
  });

  it("a round that cannot be judged keeps nobody waiting either", async () => {
    rounds = [kept(1), kept(2), kept(3)];
    const bad = (await best.next(NOBODY))!.id;
    await best.giveUp(bad);
    expect((await best.next(new Set([bad])))!.id).toBe(`${CUP_ID}/0/1/2`);
    await best.save(`${CUP_ID}/0/1/2`, FOUND);
    await best.save(`${CUP_ID}/0/1/3`, FOUND);
    expect(await best.next(new Set([bad]))).toBeUndefined();
    expect(names()).toEqual(["ann", "ben", "cid"]);
  });

  it("tells a new list ten seconds after the last one, and not before", async () => {
    rounds = [kept(1), kept(2)];
    await work();
    await work();
    expect(names()).toEqual(["ann", "ben", "cid"]);
    rounds.push(kept(3));
    await work([{ seat: 3, choices: 100, lost: 0, points: 0 }]);
    now += BEST_PLAY_EVERY_MS - 1;
    expect(names()).toEqual(["ann", "ben", "cid"]);
    now += 1;
    expect(names()).toEqual(["dan", "ann", "ben"]);
  });

  it("looks at fewer choices the more tables the stage has, at least one, and goes on in the next round where it stopped", async () => {
    const asked = async (round: number, tables: number): Promise<unknown> => {
      rounds = [kept(round, { tables })];
      best = start();
      const { most, from } = (await best.next(NOBODY))!.given;
      return [most, from];
    };
    expect([await asked(1, 4), await asked(2, 4), await asked(1, 16), await asked(2, 16), await asked(5, 16)]).toEqual([[8, 0], [8, 0], [2, 0], [2, 2], [2, 0]]);
    expect([await asked(1, 40), await asked(2, 40), await asked(7, 40), await asked(3, 500)]).toEqual([[1, 0], [1, 1], [1, 6], [1, 2]]);
  });

  it("hands on the round, and only the seats whose people are still in the cup", async () => {
    rounds = [kept(1, { seats: [1, 3] })];
    expect((await best.next(NOBODY))!.given).toMatchObject({ round: ROUND, seats: [1, 3] });
  });

  it("another cup begins with nothing, and one that runs no more has no list", async () => {
    rounds = [kept(1), kept(2)];
    await work();
    await work();
    expect(names({ ...PLAYED, state: "finished" })).toBeUndefined();
    expect(names({ ...PLAYED, cupId: "cup-2026-W52" })).toBeUndefined();
    // Between two cups nothing waits, and what is known stays.
    rounds = [];
    await work();
    expect(names()).toEqual(["ann", "ben", "cid"]);
    rounds = [kept(1, { cupId: "cup-2026-W52" })];
    await work();
    expect(names()).toBeUndefined();
    expect(names({ ...PLAYED, cupId: "cup-2026-W52" })).toEqual([]);
  });
});
