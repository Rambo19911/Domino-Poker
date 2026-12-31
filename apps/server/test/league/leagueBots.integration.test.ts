import { autoChooser, playToEnd } from "@domino-poker/core/multiplayer";
import { league } from "@domino-poker/shared";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { startComputeProcess, type ComputeProcess } from "../../src/compute/computeProcess.js";
import { ComputeRunner } from "../../src/compute/ComputeRunner.js";
import type { Job } from "../../src/compute/jobs.js";
import { LeagueKeeper } from "../../src/league/LeagueKeeper.js";
import { dayScore, type DayBots } from "../../src/league/LeagueStore.js";
import type { LeagueStanding } from "../../src/league/LeagueTables.js";
import { mountLeague } from "../../src/league/mountLeague.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { FakeClock } from "../cup/fakeClock.js";
import { dayName, LeagueWorld, on } from "./leagueWorld.js";
import { ServiceWorld } from "./serviceWorld.js";
import { PACE } from "./tableWorld.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/** As in the tests of the process itself: `npm run build:server` first. */
const BUILT = new URL("../../dist/compute/child.js", import.meta.url);
const TODAY = dayName(0);
const { base, serverBotBase } = league.LEAGUE_CONFIG;
/** What the bots of the process below come to. */
const POINTS = { medium: 60, hard: -20, epic: 90 };

let world: LeagueWorld;
const servers: LeagueServer[] = [];

/** A server with its tables, the queue of its bots and the process that plays them. */
class LeagueServer {
  readonly jobs: Job[] = [];
  readonly log: string[] = [];
  readonly tables: ServiceWorld;
  private readonly keeper: LeagueKeeper;
  private readonly compute: ComputeRunner;

  /** `work`: what the process does with a job; it dies of an error. */
  constructor(nr: 0 | 1, work: (job: Job) => Promise<number>, start = (): ComputeProcess => this.processOf(work)) {
    const store = world.stores[nr];
    this.tables = new ServiceWorld(store, new FakeClock(on(0)), undefined, () => this.compute.nudge());
    this.keeper = new LeagueKeeper({ store, tell: (userId, standing) => this.tables.told.push({ userId, standing }) });
    this.compute = new ComputeRunner({ queues: [this.keeper], start, log: (line) => this.log.push(line) });
    this.compute.start();
    servers.push(this);
  }

  /** The bots that were asked for, in their order. */
  get bots(): readonly string[] {
    return this.jobs.map(({ given }) => given.level);
  }

  overs(userId: string): readonly LeagueStanding[] {
    return this.tables.toldTo(userId).filter(({ status }) => status === "over");
  }

  async stop(): Promise<void> {
    await this.compute.stop();
    await this.tables.service.stop();
  }

  private processOf(work: (job: Job) => Promise<number>): ComputeProcess {
    let kill = (): void => undefined;
    const gone = new Promise<never>((_, reject) => (kill = () => reject(new Error("ended with SIGKILL"))));
    gone.catch(() => undefined);
    const compute = (job: Job): Promise<number> => {
      this.jobs.push(job);
      return Promise.race([gone, work(job)]);
    };
    return { ready: Promise.resolve(), compute, kill: () => kill() };
  }
}

const plays = async ({ given }: Job): Promise<number> => POINTS[given.level];
const never = (): Promise<never> => new Promise(() => undefined);
const dies = async (): Promise<never> => {
  throw new Error("ended with 1");
};
const bots = async (): Promise<DayBots | undefined> => {
  const [day] = await world.rows("SELECT bots::json AS bots FROM league_days");
  return (day?.bots as DayBots | null | undefined) ?? undefined;
};
/** What the page of the account can read of its day: the own points, and what they bring; nothing while the points are counted. */
const seenBy = async (userId: string): Promise<{ readonly own?: number | undefined; readonly score?: number | undefined }> => {
  const group = await world.stores[0].groupOf(userId, on(0));
  const me = group!.members.find((member) => member.userId === userId)!;
  const own = me.days.get(TODAY);
  return { own, score: own === undefined ? undefined : dayScore(own, group!.bots.get(TODAY), me.level) };
};

describeIfPostgres("a group's day and its bots (real PostgreSQL)", () => {
  beforeAll(async () => {
    world = await LeagueWorld.open();
  });
  afterAll(() => world.close());
  beforeEach(async () => {
    await world.clear();
    await world.players({ ann: 1, bob: 5, cid: 6 });
  });
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.stop()));
  });

  it("two members who open at the same moment make one day, and its three bots play it, that of their level first", async () => {
    const server = new LeagueServer(0, plays);
    const openings = await Promise.all([server.tables.service.open("ann"), server.tables.service.open("bob")]);
    expect(openings.map(({ status }) => status)).toEqual(["playing", "playing"]);
    await vi.waitFor(async () => expect(await bots()).toEqual(POINTS));

    const days = await world.rows("SELECT seed, dealers FROM league_days");
    expect(days).toHaveLength(1);
    expect(server.bots).toEqual(["medium", "hard", "epic"]);
    const { seed, dealers } = days[0]!;
    for (const { given } of server.jobs) expect(given.game).toMatchObject({ seed, dealers: JSON.parse(String(dealers)), numberOfRounds: 7 });
    expect(server.overs("ann")).toEqual([]);
  });

  it("who is measured by Epic has it played before the bots nobody is measured by", async () => {
    const server = new LeagueServer(0, plays);
    await server.tables.open("cid");
    await vi.waitFor(async () => expect(await bots()).toEqual(POINTS));
    expect(server.bots).toEqual(["epic", "medium", "hard"]);
  });

  it("who finishes before the club bot is ready is told again once it is, and then finds the day's points", async () => {
    let ready = (): void => undefined;
    const waits = new Promise<void>((resolve) => (ready = resolve));
    const server = new LeagueServer(0, async (job) => {
      await waits;
      return plays(job);
    });
    await server.tables.open("bob");
    await server.tables.play("ann");
    const [over] = server.overs("ann");
    const { own, score } = await seenBy("ann");
    expect(over).toEqual({ status: "over", day: TODAY, points: own });
    expect(score).toBeUndefined();
    expect(server.overs("ann")).toHaveLength(1);

    ready();
    await vi.waitFor(async () => expect(await bots()).toEqual(POINTS));
    expect((await seenBy("ann")).score).toBe(league.dayPoints(own!, POINTS.medium, base));
    // Once, though two more bots came after it; and nobody whose own game goes on.
    expect(server.overs("ann")).toEqual([over, over]);
    expect(server.overs("bob")).toEqual([]);
  });

  it("after three failures the day counts with the server's own bot and its base, and who waited is told", async () => {
    let finished = (): void => undefined;
    const hasFinished = new Promise<void>((resolve) => (finished = resolve));
    const server = new LeagueServer(0, () => hasFinished.then(dies));
    await server.tables.play("ann");
    expect((await seenBy("ann")).score).toBeUndefined();
    finished();
    await vi.waitFor(() => expect(server.overs("ann")).toHaveLength(2));

    const { own, score } = await seenBy("ann");
    const { coreState } = await playToEnd(server.jobs[0]!.given.game, [autoChooser, autoChooser, autoChooser, autoChooser]);
    const { totalScore } = coreState.players[0]!;
    expect(await bots()).toEqual({ server: totalScore });
    expect(score).toBe(league.dayPoints(own!, totalScore, serverBotBase));
    expect(server.jobs).toHaveLength(3);
    // The log names the day, and nothing that tells its tiles or who plays it.
    const [day] = await world.rows("SELECT seed FROM league_days");
    expect(server.log).toHaveLength(3);
    for (const secret of [day!.seed, "ann"]) expect(server.log.join()).not.toContain(secret);
  });

  it("the server dies while its process is at work: the next start has the day's bots, by the built process", async () => {
    const first = new LeagueServer(0, never);
    await first.tables.play("ann");
    await vi.waitFor(() => expect(first.jobs).toHaveLength(1));
    await first.stop();
    expect(await bots()).toBeUndefined();

    const next = new LeagueServer(1, never, () => startComputeProcess(BUILT));
    await vi.waitFor(() => expect(next.overs("ann")).toHaveLength(1), { timeout: 50_000, interval: 50 });
    expect(await bots()).toEqual({ medium: expect.any(Number) });
    expect((await seenBy("ann")).score).toBeGreaterThanOrEqual(0);
  });

  it("a server that starts ends the games of the days before and has their bots played, though nobody opens the league", async () => {
    await world.start("ann", 0);
    const clock = new FakeClock(on(1));
    const mounted = mountLeague({ databaseUrl: world.url, clock: clock.now, createScheduler: clock.createScheduler, pace: PACE, botsWait: () => undefined })!;
    await vi.waitFor(async () => expect(await world.rows("SELECT state FROM league_runs")).toEqual([{ state: "expired" }]));
    expect(await mounted.bots.next(new Set())).toMatchObject({ given: { level: "medium", game: { numberOfRounds: 7 } } });
    await mounted.stop();
  });
});
