import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { choicesOf, type Findings } from "@domino-poker/analyst/gameAnalysis";
import { lostIn } from "@domino-poker/analyst/lostIn";
import { EFFORT, judgeBid, judgeMove } from "@domino-poker/analyst/reviewEngine";
import type { MatchReview } from "@domino-poker/shared";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ENGINE, GameJudge, type GameJudgeDeps, REST_MS } from "../../src/analyst/GameJudge.js";
import type { ComputeProcess } from "../../src/compute/computeProcess.js";
import { ComputeRunner } from "../../src/compute/ComputeRunner.js";
import type { AnyJobQueue, Job } from "../../src/compute/jobs.js";
import { ReviewService } from "../../src/review/ReviewService.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { VerdictStore } from "../../src/storage/VerdictStore.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { FOUR } from "../cup/tableWorld.js";
import { persist, playGame, type PlayedGame } from "../review/reviewGame.js";

type Storage = SqliteStorage | PostgresStorage;
type Who = (typeof FOUR)[number];
/** One database, and the storage of each server that is started on it. */
type Open = () => Promise<{ readonly connect: () => Promise<Storage>; readonly drop: () => Promise<void> }>;

const openSqlite: Open = async () => {
  const dir = mkdtempSync(join(tmpdir(), "judge-"));
  return { connect: async () => new SqliteStorage({ filename: join(dir, "game.sqlite") }), drop: async () => rmSync(dir, { recursive: true, force: true }) };
};
const openPostgres: Open = async () => {
  const schema = await createTestSchema("judge");
  return { connect: () => PostgresStorage.open(schema.url), drop: () => schema.drop() };
};

/** The real engine, that hardly thinks: what it finds is of the right shape, and another thing for each choice. */
const HASTY = { ...EFFORT, quick: 20, looks: 2, tile: 20, bid: 20 } as unknown as typeof EFFORT;
/** `round`: only that one; the whole game in one go where none is given. */
function lookOver(review: MatchReview, round?: number): Findings {
  const isAsked = (one: number): boolean => round === undefined || one === round;
  const choices = choicesOf(review);
  const found = {
    bids: choices.flatMap((one) => (one.kind === "bid" && isAsked(one.round) ? [judgeBid(review, one.round, "deep", HASTY)] : [])),
    moves: choices.flatMap((one) => (one.kind === "move" && isAsked(review.decisions[one.index]!.round) ? [judgeMove(review, one.index, "deep", HASTY)] : []))
  };
  // As it comes from the process.
  return JSON.parse(JSON.stringify(found)) as Findings;
}

/** One round, thought of once for all the tests of a game. */
const thought = new Map<string, Findings>();
function lookOverRound(review: MatchReview, round: number): Findings {
  const id = `${review.matchId}/${review.seat}/${round}/${review.decisions.length}`;
  const found = thought.get(id) ?? lookOver(review, round);
  thought.set(id, found);
  return found;
}

/** A Wednesday. */
const NOW = Date.UTC(2027, 0, 20, 12);

const until = async (isSo: () => boolean | Promise<boolean>): Promise<void> => {
  for (let look = 0; !(await isSo()); look += 1) {
    if (look > 300) throw new Error("it never came to that");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};
/** So long that whatever a server does by itself is done. */
const aWhile = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 150));

describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("the judge of finished games, on $name", ({ open, available }) => {
  describe.runIf(available)("of a server", () => {
    let game: PlayedGame;
    let database: Awaited<ReturnType<Open>>;
    let storage: Storage;
    let verdicts: VerdictStore;
    let running: { stop(): Promise<void> }[];
    let logged: string[];
    let now: number;
    let isOn: boolean;
    /** The jobs that were given, and what becomes of the next ones. */
    let given: string[];
    let fate: (seat: number, round: number) => "answers" | "dies" | "thinks";

    beforeAll(async () => {
      game = await playGame(2);
    }, 30_000);

    beforeEach(async () => {
      [running, logged, given, now, isOn, fate] = [[], [], [], NOW, true, () => "answers"];
      database = await open();
      storage = await database.connect();
      verdicts = new VerdictStore(storage);
      for (const id of FOUR) await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "h", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      persist(storage, game);
      await until(async () => (await storage.getReviewMatch(game.match.matchId))?.isOver === true && (await storage.getReviewEvents(game.match.matchId)).length === game.events.length);
    });
    afterEach(async () => {
      for (const { stop } of running.splice(0)) await stop();
      await storage.close();
      await database.drop();
    });

    const matchId = (): string => game.match.matchId;
    /** They finished the game: the results are what waits. */
    const finished = async (who: Who, at = NOW): Promise<void> => {
      await storage.recordGameResult({ id: `mp:${matchId()}:${who}`, userId: who, mode: "mp", placement: 1, roundCount: 2, bidMet: 2, bidExceeded: 0, bidMissed: 0, completedAt: at });
    };
    const verdictOf = (who: Who) => verdicts.findVerdict(matchId(), who);
    const reviewOf = async (who: Who, clockToo = true): Promise<MatchReview> => (await new ReviewService({ store: storage }).review(matchId(), who, { clockToo }))!;

    const start = (): ComputeProcess => {
      let end: (error: Error) => void = () => undefined;
      const gone = new Promise<never>((_, reject) => (end = reject));
      gone.catch(() => undefined);
      const die = (): void => end(new Error("ended with SIGKILL"));
      return {
        ready: Promise.resolve(),
        compute: async (job) => {
          if (job.kind !== "review") return given.push(job.kind);
          const { review, round } = (job as Job<"review">).given;
          given.push(`${FOUR[review.seat]} ${round}`);
          const does = fate(review.seat, round);
          if (does === "dies") die();
          return does === "answers" ? lookOverRound(review, round) : gone;
        },
        kill: die
      };
    };
    /** A server starts, with a connection of its own. `before`: the queue whose jobs go first. */
    const serve = async ({ before = [], ...deps }: Partial<GameJudgeDeps> & { readonly before?: readonly AnyJobQueue[] } = {}) => {
      const own = await database.connect();
      const log = (line: string): void => void logged.push(line);
      const judge = new GameJudge({ store: new VerdictStore(own), reviews: new ReviewService({ store: own, waitMs: 0, log }), isOn: () => isOn, clock: () => now, log, ...deps });
      const runner = new ComputeRunner({ queues: [...before, judge], start, log });
      const server = {
        judge,
        nudge: () => runner.nudge(),
        stop: async () => {
          await runner.stop();
          await own.close();
        }
      };
      running.push(server);
      runner.start();
      return { ...server, stop: () => (running.splice(running.indexOf(server), 1), server.stop()) };
    };

    it("a server that stops in the middle of a game judges it after the next start, once", async () => {
      await finished("ann");
      fate = (_seat, round) => (round === 2 ? "thinks" : "answers");
      const first = await serve();
      await until(() => given.length === 2);
      await first.stop();
      expect(await verdictOf("ann")).toBeUndefined();

      fate = () => "answers";
      const second = await serve();
      await until(async () => (await verdictOf("ann")) !== undefined);
      second.nudge();
      await aWhile();
      expect(given).toEqual(["ann 1", "ann 2", "ann 1", "ann 2"]);
      expect(await verdictOf("ann")).toMatchObject({ engine: ENGINE, state: "done", attempts: 1 });
      expect(logged).toEqual([]);
    });

    it("finds round by round what one look over the whole game finds, with what the clock chose, and adds it up as the ranking does", async () => {
      for (const who of FOUR) await finished(who);
      await serve();
      await until(async () => (await verdicts.countUnjudged(now, ENGINE)) === 0);
      for (const who of FOUR) {
        const review = await reviewOf(who);
        const findings = lookOver(review);
        expect(await verdictOf(who), who).toEqual({ engine: ENGINE, state: "done", attempts: 1, ...lostIn(review, findings), findings });
      }
      // `cid` left as the second round began. `dan` never moved: all that is judged of theirs the clock chose.
      expect([...given].sort()).toEqual(["ann 1", "ann 2", "ben 1", "ben 2", "cid 1", "dan 1"]);
      expect((await reviewOf("dan", false)).decisions).toEqual([]);
    });

    it("lets who waits for a game of the league go first between two rounds", async () => {
      await finished("ann");
      let isWaiting = false;
      fate = (_seat, round) => ((isWaiting = round === 1), "answers");
      const bots: AnyJobQueue = {
        kind: "strongBot",
        next: async () => (isWaiting ? { id: "bot", given: { level: "epic", game: { gameId: "g", seed: "s" } } } : undefined),
        save: async () => void (isWaiting = false),
        giveUp: async () => undefined
      };
      await serve({ before: [bots] });
      await until(async () => (await verdictOf("ann")) !== undefined);
      expect(given).toEqual(["ann 1", "strongBot", "ann 2"]);
    });

    it("tries a game that ends the process three times in all, never within a minute, and the one that was not tried yet comes before it", async () => {
      await finished("ann");
      await finished("ben", NOW + 1);
      fate = (seat, round) => (seat === 0 && round === 2 ? "dies" : "answers");
      const { nudge } = await serve();
      const [anns, bens] = [["ann 1", "ann 2"], ["ben 1", "ben 2"]];
      const expected = [anns, [...anns, ...bens, ...anns], [...anns, ...bens, ...anns, ...anns]];
      for (const [n, soFar] of expected.entries()) {
        await until(async () => (await verdictOf("ann"))?.attempts === n + 1);
        now += REST_MS - 1;
        nudge();
        await aWhile();
        expect(given).toEqual(soFar);
        now += 1;
        nudge();
      }
      await aWhile();
      expect(given).toEqual(expected.at(-1));
      expect(await verdictOf("ben")).toMatchObject({ state: "done", attempts: 1 });
      expect(await verdictOf("ann")).toMatchObject({ state: "failed", attempts: 3, rounds: 0, lost: 0, findings: null });
      expect(logged).toEqual(Array(3).fill(`[compute] review ${matchId()}/0/2: no result, 1 of 1 (ended with SIGKILL)`));
    });

    it("does the same with a game that can not be read, and needs no process for it", async () => {
      await finished("ann");
      const unreadable = { review: async () => undefined };
      const { nudge } = await serve({ reviews: unreadable });
      for (const attempts of [1, 2, 3]) {
        await until(async () => (await verdictOf("ann"))?.attempts === attempts);
        nudge();
        await aWhile();
        expect(await verdictOf("ann")).toMatchObject({ state: "failed", attempts });
        now += REST_MS;
        nudge();
      }
      await aWhile();
      expect([given, (await verdictOf("ann"))!.attempts]).toEqual([[], 3]);
    });

    it("begins no round while it is switched off, and goes on where it was", async () => {
      await finished("ann");
      fate = () => ((isOn = false), "answers");
      const { nudge } = await serve();
      await until(() => given.length === 1);
      nudge();
      await aWhile();
      expect([given, await verdictOf("ann")]).toEqual([["ann 1"], undefined]);
      isOn = true;
      nudge();
      await until(async () => (await verdictOf("ann")) !== undefined);
      expect(given).toEqual(["ann 1", "ann 2"]);
    });

    it("does not look over a game again whose verdict could not be saved", async () => {
      await finished("ann");
      let failures = 2;
      const failing: GameJudgeDeps["store"] = {
        nextUnjudged: (...asked) => verdicts.nextUnjudged(...asked),
        countUnjudged: (...asked) => verdicts.countUnjudged(...asked),
        saveVerdict: async (...saved) => {
          if ((failures -= 1) >= 0) throw new Error("no database");
          await verdicts.saveVerdict(...saved);
        }
      };
      const { nudge } = await serve({ store: failing });
      for (const left of [1, 0]) {
        await until(() => failures === left);
        await aWhile();
        nudge();
      }
      await until(async () => (await verdictOf("ann")) !== undefined);
      expect(await verdictOf("ann")).toMatchObject({ state: "done", attempts: 1 });
      expect(given).toEqual(["ann 1", "ann 2"]);
    });

    it("has a verdict without rounds for who chose nothing at all", async () => {
      await finished("ann");
      const review = { ...(await reviewOf("ann")), decisions: [], playedRounds: [] };
      await serve({ reviews: { review: async () => review } });
      await until(async () => (await verdictOf("ann")) !== undefined);
      expect(await verdictOf("ann")).toMatchObject({ state: "done", rounds: 0, lost: 0, findings: { bids: [], moves: [] } });
    });

    it("tells how many games wait, those too that come while it is switched off", async () => {
      isOn = false;
      await finished("ann");
      const { judge } = await serve();
      // Counted by itself as it looked for a game: the first who asks is told already.
      await aWhile();
      expect(judge.waiting()).toBe(1);
      await finished("ben");
      judge.waiting();
      await until(() => judge.waiting() === 2);
      expect(given).toEqual([]);
    });

    it("does not end the server when it can not count", async () => {
      const { judge } = await serve({ store: { nextUnjudged: async () => undefined, saveVerdict: async () => undefined, countUnjudged: async () => Promise.reject(new Error("a secret")) } });
      expect(judge.waiting()).toBe(0);
      await until(() => logged.length > 1);
      expect(logged.join("\n")).not.toContain("a secret");
    });
  });
});

describe("a game of the league", () => {
  it("is asked of the league by its day, and has no verdict where there is no league", async () => {
    const saved: unknown[] = [];
    const asked: unknown[] = [];
    const store: GameJudgeDeps["store"] = {
      nextUnjudged: async () => ({ matchId: "league:20270119", userId: "ann", finishedAt: NOW, leagueDay: "20270119" }),
      countUnjudged: async () => 1,
      saveVerdict: async (...verdict) => void saved.push(verdict)
    };
    const reviews = { review: async () => Promise.reject(new Error("asked of the rooms")) };
    const review: MatchReview = { matchId: "league:20270119", rounds: 7, seat: 0, names: ["", null, null, null], decisions: [], playedRounds: [] };
    const league = { review: async (...about: unknown[]) => (asked.push(about), review) };
    const common = { store, reviews, isOn: () => true, clock: () => NOW, log: () => undefined };
    expect(await new GameJudge({ ...common, league }).next()).toEqual({ id: "league:20270119/0/1", given: { review, round: 1 } });
    expect(asked).toEqual([["20270119", "ann", ""]]);
    expect(saved).toEqual([]);

    expect(await new GameJudge(common).next()).toBeUndefined();
    expect(saved).toEqual([[expect.objectContaining({ leagueDay: "20270119" }), ENGINE, null, NOW]]);
  });
});
