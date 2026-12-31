import { describe, expect, it } from "vitest";

import { LeagueKeeper, type LeagueKeeperDeps } from "../../src/league/LeagueKeeper.js";
import type { BotDay, DayBots, FinishedRun } from "../../src/league/LeagueStore.js";
import type { LeagueStanding } from "../../src/league/LeagueTables.js";
import { DAY } from "./tableWorld.js";

const TODAY = "20270112";
const YESTERDAY = "20270111";
/** The four seats of the day end with 145, 90, 15 and 75 when the server plays them all. */
const FIRST_SEAT_BY_SERVER = 145;
interface Person {
  readonly level: number;
  /** The points of the finished games, by day. */
  readonly points: Readonly<Record<string, number>>;
}

/** One group with two days that nobody's bots have played, by the rules of the real store. */
class Days {
  readonly bots = new Map<string, DayBots>([[TODAY, {}], [YESTERDAY, {}]]);
  readonly told: { readonly userId: string; readonly standing: LeagueStanding }[] = [];
  /** So often it can not be read who has finished. */
  away = 0;
  /** What whoever asks who has finished waits for. */
  held: Promise<void> | undefined;
  readonly keeper: LeagueKeeper;

  constructor(readonly people: Readonly<Record<string, Person>>) {
    const store: LeagueKeeperDeps["store"] = {
      openDay: async (groupId, day) => ({ ...DAY, groupId, day }),
      saveBots: async (_groupId, day, results) => {
        const there = this.bots.get(day)!;
        if (there.server === undefined) this.bots.set(day, { ...results, ...there });
      },
      daysWithoutBots: async () =>
        [...this.bots]
          .filter(([, bots]) => bots.server === undefined && Object.keys(bots).length < 3)
          .map(([day, bots]): BotDay => ({ ...DAY, day, bots, levels: Object.values(people).map(({ level }) => level), finishedLevels: this.finished(day).map(({ level }) => level) })),
      finishedOn: async (_groupId, day) => {
        await this.held;
        if (this.away > 0) throw new Error(`the database is away, ${(this.away -= 1)} more`);
        return this.finished(day);
      }
    };
    this.keeper = new LeagueKeeper({ store, tell: (userId, standing) => this.told.push({ userId, standing }) });
  }

  /** Every game in the order in which it is asked for; each bot has 10 points. */
  async playAll(): Promise<readonly string[]> {
    const order: string[] = [];
    for (let job = await this.keeper.next(new Set()); job !== undefined; job = await this.keeper.next(new Set())) {
      order.push(`${job.given.game.gameId.slice(-2)} ${job.given.level}`);
      await this.keeper.save(job.id, 10);
    }
    return order;
  }

  private finished(day: string): readonly FinishedRun[] {
    return Object.entries(this.people).flatMap(([userId, { level, points }]) => (points[day] === undefined ? [] : [{ userId, level, points: points[day], bots: this.bots.get(day)! }]));
  }
}

const over = (userId: string, day: string, points: number): unknown => ({ userId, standing: { status: "over", day, points } });

describe("the bots of a group's days", () => {
  it("play first where somebody waits, then those people are measured by, then the others, and of each the latest day", async () => {
    const days = new Days({ ann: { level: 1, points: {} }, cid: { level: 6, points: { [YESTERDAY]: 30 } } });
    expect(await days.playAll()).toEqual(["11 epic", "12 medium", "12 epic", "11 medium", "12 hard", "11 hard"]);
  });

  it("what is set aside is not asked for, and the next is", async () => {
    const { keeper } = new Days({ ann: { level: 1, points: {} } });
    const first = await keeper.next(new Set());
    const second = await keeper.next(new Set([first!.id]));
    expect([first, second].map((job) => [job!.given.level, job!.given.game.gameId.slice(-2)])).toEqual([["medium", "12"], ["medium", "11"]]);
  });

  it("tell each person once, when that by which the own level is measured is there", async () => {
    const days = new Days({ ann: { level: 5, points: { [TODAY]: 20 } }, bob: { level: 1, points: {} }, cid: { level: 6, points: { [TODAY]: -30 } } });
    await days.playAll();
    expect(days.told).toEqual([over("ann", TODAY, 20), over("cid", TODAY, -30)]);
  });

  it("the server's own bot stands in for whoever has no club bot yet, and is told to nobody else", async () => {
    const days = new Days({ ann: { level: 5, points: { [TODAY]: 20 } }, cid: { level: 6, points: { [TODAY]: 40 } } });
    const medium = await days.keeper.next(new Set());
    await days.keeper.save(medium!.id, 60);
    const epic = await days.keeper.next(new Set());
    expect(epic!.given.level).toBe("epic");
    await days.keeper.giveUp(epic!.id);
    expect(days.told).toEqual([over("ann", TODAY, 20), over("cid", TODAY, 40)]);
    expect(days.bots.get(TODAY)).toEqual({ medium: 60, server: FIRST_SEAT_BY_SERVER });
    // The day is complete.
    expect((await days.keeper.next(new Set()))!.given.game.gameId).toContain(YESTERDAY);
  });

  it("of two that are played side by side each is told, and told once", async () => {
    const days = new Days({ ann: { level: 1, points: { [YESTERDAY]: 30, [TODAY]: 20 } } });
    const job = await days.keeper.next(new Set());
    await Promise.all([days.keeper.save(job!.id, 60), days.keeper.standIn({ groupId: DAY.groupId, day: YESTERDAY }), days.keeper.next(new Set())]);
    expect(days.told).toHaveLength(2);
    expect(days.told).toEqual(expect.arrayContaining([over("ann", TODAY, 20), over("ann", YESTERDAY, 30)]));
    expect(days.bots.get(YESTERDAY)).toEqual({ server: FIRST_SEAT_BY_SERVER });
  });

  it("who is being told as the next game is asked for is not told twice", async () => {
    const days = new Days({ ann: { level: 1, points: { [TODAY]: 20 } } });
    const job = await days.keeper.next(new Set());
    let go = (): void => undefined;
    days.held = new Promise((resolve) => (go = resolve));
    const both = [days.keeper.save(job!.id, 60)];
    await new Promise((resolve) => setImmediate(resolve));
    both.push(days.keeper.next(new Set()).then(() => undefined));
    await new Promise((resolve) => setImmediate(resolve));
    go();
    await Promise.all(both);
    expect(days.told).toEqual([over("ann", TODAY, 20)]);
  });

  it("who could not be told when the result was saved is told before the next game is given", async () => {
    const days = new Days({ ann: { level: 1, points: { [TODAY]: 20 } } });
    const job = await days.keeper.next(new Set());
    days.away = 2;
    await expect(days.keeper.save(job!.id, 60)).rejects.toThrow();
    await expect(days.keeper.next(new Set())).rejects.toThrow();
    expect(days.told).toEqual([]);
    await days.keeper.next(new Set());
    await days.keeper.next(new Set());
    expect(days.told).toEqual([over("ann", TODAY, 20)]);
  });
});
