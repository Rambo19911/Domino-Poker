import { cup } from "@domino-poker/shared";
import { afterEach, expect, it, vi } from "vitest";

import { LEASE_TTL_MS } from "../../src/cup/CupConductor.js";
import { WAKE_INTERVAL_MS } from "../../src/cup/mountCup.js";
import type { Client } from "./netWorld.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, PlayWorld, START } from "./playWorld.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * Whose seat the autopilot played when a table's match ended: the row of the seat says it, and the count of the games
 * the server judged leaves that game out. The other counts of finished games have it like any other.
 */
describeIfPostgres("Weekly Cup: a seat left to the autopilot (real PostgreSQL, real tables, fake clock)", () => {
  let world: PlayWorld;

  afterEach(async () => {
    expect(world.wakeFailures).toEqual([]);
    await world.close();
  });

  const TABLE: cup.TableKey = { cupId: CUP_ID, stage: 0, tableNo: 1 };
  const LAST_ROUND = 7;
  const heatsOver = (): boolean => world.decisions.some((decision) => decision.kind === "advance");
  const inLastRound = (client: Client): boolean => client.table()?.view.game.currentRound === LAST_ROUND;

  /** A cup of 9 as its heats begin, and who sits at the first two of its three tables: three people and a bot at each. */
  async function heats(): Promise<{ first: string[]; second: string[] }> {
    world = await PlayWorld.open();
    await world.toTheStart(await world.addAccounts(9));
    await world.advanceTo(START);
    const [first, second] = (await world.drawn(0)).map((table) => table.seats.flatMap((seat) => (seat.kind === "user" ? [seat.userId] : [])));
    return { first: first!, second: second! };
  }

  /** What the seats of the heats say, by account. */
  const awayInHeats = async (): Promise<Map<string | null, number | null>> => new Map((await world.seats(0)).map((seat) => [seat.user_id, seat.away]));
  const serverGames = (userIds: readonly string[]): Promise<number[]> => Promise.all(userIds.map((userId) => world.storage.countServerGames(userId)));
  const finishedGames = (userIds: readonly string[]): Promise<number[]> =>
    Promise.all(userIds.map((userId) => world.storage.countFinishedGames(userId, 0, Number.MAX_SAFE_INTEGER)));

  it("what counts is who played the seat at the end: one who came back in time was there, one who went before it was not, and nor was one who never came", async () => {
    const { first, second } = await heats();
    const [stays, cameBack, neverCame] = first as [string, string, string];
    const [left] = second as [string];
    const [staying, late, leaving] = await world.net.connectAll([stays, cameBack, left]) as [Client, Client, Client];
    let back = false;

    await world.run(heatsOver, () => {
      staying.act();
      back ||= inLastRound(late) && late.resume(TABLE).ok;
      if (back) late.act();
      if (!inLastRound(leaving)) leaving.act();
    });

    expect(back).toBe(true);
    // Nobody else came at all. A bot's seat is nobody's to be away from.
    for (const { user_id: userId, away } of await world.seats(0)) {
      expect(away, `${userId}`).toBe(userId === null || userId === stays || userId === cameBack ? null : 1);
    }
    expect(await serverGames([stays, cameBack, neverCame, left])).toEqual([1, 1, 0, 0]);
    expect(await finishedGames([stays, cameBack, neverCame, left])).toEqual([1, 1, 1, 1]);
  });

  it("a seat taken back after the match, while its result still waits to be written, was the autopilot's at the end", async () => {
    const { first } = await heats();
    const late = await world.net.connect(first[0]!);
    world.fault = (method, table) => method === "saveResult" && table?.tableNo === TABLE.tableNo && world.faults < 2;

    await world.run(() => world.faults === 1);
    expect(late.resume(TABLE).ok).toBe(true);
    await world.run(heatsOver);

    expect(world.faults).toBe(2);
    expect((await awayInHeats()).get(first[0]!)).toBe(1);
  });

  it("a crash before the result was written: the last round is played again, and the end of that one counts", async () => {
    const { first } = await heats();
    const [stayed, wasAway, neverCame] = first as [string, string, string];
    const staying = await world.net.connect(stayed);
    world.fault = (method) => method === "saveResult";
    await world.run(() => world.faults > 0 && staying.table()?.view.moment.kind === "over", () => void staying.act());
    expect((await awayInHeats()).get(wasAway)).toBeNull();

    await world.crash();
    world.fault = () => false;
    await world.startAgain();
    await world.advanceTo(world.clock.now() + LEASE_TTL_MS + WAKE_INTERVAL_MS);
    // This time the one who was there does not come, and the one who was away does.
    const late = await world.net.connect(wasAway);
    expect(late.table()?.view.recovered).toEqual({ round: LAST_ROUND });
    expect(late.table()?.view.seats.map((seat) => (seat.kind === "user" ? seat.control : "bot")).sort()).toEqual(["autopilot", "autopilot", "bot", "player"]);
    expect(late.resume(TABLE).ok).toBe(true);
    await world.run(heatsOver, () => void late.act());

    const away = await awayInHeats();
    expect([stayed, wasAway, neverCame].map((userId) => away.get(userId))).toEqual([1, null, 1]);
    expect(await serverGames([stayed, wasAway, neverCame])).toEqual([0, 1, 0]);
    expect(await finishedGames([stayed, wasAway, neverCame])).toEqual([1, 1, 1]);
  });
});
