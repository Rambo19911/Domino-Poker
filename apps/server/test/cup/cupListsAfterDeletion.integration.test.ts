import { cup } from "@domino-poker/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { AdminAuditService } from "../../src/admin/AdminAuditService.js";
import { AdminPlayerGovernanceService } from "../../src/admin/AdminPlayerGovernanceService.js";
import { CupLive } from "../../src/cup/CupLive.js";
import type { ExtensionLink } from "../../src/net/GatewayExtension.js";
import { publicKeyOf } from "./keys.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, FEE, nameOf, PlayWorld } from "./playWorld.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const SEED = Uint8Array.from({ length: 32 }, (_, i) => (i * 13 + 5) & 0xff);
/** Ten played and two did not come: three tables of heats, one runner-up through, and the pool of twelve fees. */
const PLAYED = 10;
const ABSENT = 2;
const PRIZES = cup.prizes(PLAYED + ABSENT);
const GONE_ROW = { gone: true, u: "", n: "—", a: "" };

/** What a guest who opens the cup is sent: every topic, and both lists. */
interface Lists {
  readonly summary: cup.SummaryTopic;
  readonly stages: readonly cup.StageTopic[];
  readonly race: cup.RaceTopic;
  readonly players: readonly cup.PlayerRow[];
  readonly champions: cup.LiveChampionsList["rows"];
}

describeIfPostgres("Weekly Cup: the lists of a paid cup once accounts that played in it are deleted (real PostgreSQL)", () => {
  let world: PlayWorld;
  let live: CupLive;
  let logged: string[];
  let finalists: string[];

  beforeEach(async () => {
    world = await PlayWorld.open({ seed: SEED });
    finalists = await world.finishedCup(PLAYED, ABSENT);
    logged = [];
    live = new CupLive({ store: world.store, rows: world.store.live, balance: async () => 0, tables: world.net.tables, clock: world.clock.now, log: (line) => logged.push(line), defer: (step) => step() });
  });

  afterEach(async () => {
    expect(logged).toEqual([]);
    await world.close();
  });

  const pay = async (): Promise<void> => {
    await world.restart();
    expect((await world.cup()).state).toBe("paid");
  };

  /** The admin's way to delete an account: there is no other. */
  const remove = async (...userIds: readonly string[]): Promise<void> => {
    const service = new AdminPlayerGovernanceService(world.storage, world.wallet, { record: async () => undefined } as unknown as AdminAuditService, world.clock.now);
    for (const userId of userIds) expect(await service.deletePlayer(userId, {})).toBe("deleted");
  };

  /** Opens the cup as a guest does, and reads what comes. */
  async function open(): Promise<Lists> {
    const got: cup.LiveServerMessage[] = [];
    const link = { userId: undefined, send: (frame: string) => void got.push(JSON.parse(frame) as cup.LiveServerMessage) } as unknown as ExtensionLink;
    live.connected(link);
    live.message(link, { type: "CUP_SUBSCRIBE", topics: ["summary", "race", "stage:0", "stage:1"] });
    await live.tick();
    live.message(link, { type: "CUP_PLAYERS", requestId: "p" });
    live.message(link, { type: "CUP_CHAMPIONS", requestId: "c" });
    await vi.waitFor(() => expect(got.filter((frame) => "requestId" in frame)).toHaveLength(2));
    live.disconnected(link);
    // A topic comes whole, as the last tick made it, and then what changed since.
    const topic = <T>(name: cup.LiveTopic): T =>
      got.reduce<unknown>((data, frame) => {
        if (frame.type === "CUP_SNAPSHOT" && frame.topic === name) return frame.data;
        return frame.type === "CUP_DELTA" && frame.topic === name ? cup.applyOps(data, frame.ops) : data;
      }, undefined) as T;
    const list = <T extends cup.LiveServerMessage["type"]>(type: T) => got.find((frame): frame is Extract<cup.LiveServerMessage, { type: T }> => frame.type === type);
    return {
      summary: topic("summary"),
      stages: [topic("stage:0"), topic("stage:1")],
      race: topic("race"),
      players: list("CUP_PLAYERS_PAGE")!.rows,
      champions: list("CUP_CHAMPIONS_LIST")!.rows
    };
  }

  const nothingOf = (told: unknown, ...userIds: readonly string[]): void => {
    for (const userId of userIds) {
      for (const word of [publicKeyOf(userId), nameOf(userId), `"${userId}"`]) expect(JSON.stringify(told)).not.toContain(word);
    }
  };

  it("the champion's place stays at the table, in the final and among the champions, with the prize and without a name", async () => {
    await pay();
    const before = await open();
    const champion = finalists[0]!;
    await remove(champion);

    const after = await open();

    nothingOf(after, champion);
    expect(after.summary.played).toEqual(before.summary.played);
    expect(after.players).toEqual(before.players.filter((row) => row.u !== publicKeyOf(champion)));
    expect(after.champions).toEqual([{ ...GONE_ROW, cupId: CUP_ID, localStart: "2026-12-19T10:00", timeZone: "Europe/Riga", fieldSize: PLAYED, prize: PRIZES[0] }]);
    expect(after.summary.last).toMatchObject({ fieldSize: PLAYED, prizePool: cup.prizePool(PLAYED + ABSENT) });
    const places = (lists: Lists) => (lists.summary.last as Extract<cup.SettledCup, { state: "paid" }>).places;
    expect(places(after)).toEqual([{ gone: true, place: 1, name: "—", prize: PRIZES[0] }, ...places(before).slice(1)]);

    // Every table is there; at each the champion sat at, the seat is one of nobody: not a bot's, and nobody else's changed.
    for (const [index, stage] of after.stages.entries()) {
      const names = (topic: cup.StageTopic) =>
        topic.tables.map((table) => table.s.map((seat) => (seat.p !== null ? { ...seat, p: topic.players[seat.p] } : seat)));
      const expected = names(before.stages[index]!).map((seats) =>
        seats.map((seat) => (seat.p !== null && seat.p?.u === publicKeyOf(champion) ? { p: null, pts: 0, gone: true, pl: seat.pl } : seat))
      );
      expect(names(stage)).toEqual(expected);
      expect(JSON.stringify(expected)).toContain("gone");
    }
  });

  it("a runner-up who went through stays over the cut of the race, one who went out stays under it", async () => {
    await pay();
    const before = await open();
    const accounts = (await world.entries()).map((row) => row.user_id);
    const [through, second, third] = before.race.rows;
    const idOf = (row: { readonly u: string } | undefined) => accounts.find((userId) => publicKeyOf(userId) === row?.u)!;
    const gone = { ...GONE_ROW, t: 0, pts: 0, live: false };
    expect(before.race).toMatchObject({ lucky: 1, final: true });

    await remove(idOf(second));
    expect((await open()).race).toEqual({ ...before.race, rows: [through, third, gone] });

    await remove(idOf(through));
    const after = await open();
    expect(after.race).toEqual({ ...before.race, rows: [gone, third, gone] });
    nothingOf(after, idOf(through), idOf(second));
  });

  it("the sizes and the money are those of the cup that was played, also when a no-show and three finalists are gone, for everyone and for the admin", async () => {
    await pay();
    const before = { view: await world.service.current(), admin: (await world.admin.overview()).cups.find((row) => row.id === CUP_ID)! };
    await remove("r001", finalists[0]!, finalists[1]!, finalists[2]!);

    const view = await world.service.current();
    expect(view.last).toEqual({
      ...before.view.last,
      places: [1, 2, 3].map((place) => ({ gone: true, place, name: "—", prize: PRIZES[place - 1] })).concat((before.view.last as unknown as { places: never[] }).places.slice(3))
    });
    const admin = (await world.admin.overview()).cups.find((row) => row.id === CUP_ID)!;
    const { entryList, money, ...rest } = admin;
    expect(rest).toEqual((({ entryList: _entries, money: _money, ...others }) => others)(before.admin));
    // The list and the ledger hold only who is left.
    expect(entryList).toHaveLength(PLAYED + ABSENT - 4);
    expect(money).toEqual({ feesHeld: 8, held: 8 * FEE, refunded: 0, prizesPaid: PRIZES[3] });
    nothingOf([view, admin], "r001", ...finalists.slice(0, 3));
  });

  it("shows the cup with every account of it deleted: its tables, its places, its champion's prize from who came", async () => {
    await pay();
    await remove(...(await world.entries()).map((row) => row.user_id));

    const after = await open();

    expect(after.players).toEqual([]);
    expect(after.stages.map((stage) => stage.tables.map((table) => table.s.map((seat) => ("gone" in seat ? seat.pl : "bot"))))).toEqual([
      [[1, 2, 3, 4], [1, 2, 3, "bot"], [1, 2, 3, "bot"]],
      [[1, 2, 3, 4]]
    ]);
    expect(after.race.rows).toHaveLength(3);
    // Nothing is left that says two more had paid.
    expect(after.champions).toMatchObject([{ gone: true, fieldSize: PLAYED, prize: cup.prizes(PLAYED)[0] }]);
  });

  it("does not end the list of players early when the last one of a page is deleted before the next page is asked for", async () => {
    await pay();
    const page = (cursor?: string) => world.store.live.players({ q: "", filter: "all", cursor, limit: 4 });
    const first = await page();
    await remove("c004");
    expect(first.next).toBe(publicKeyOf("c004"));
    await expect(page(first.next!)).rejects.toThrow("The person the page starts after is not in the cup.");
  });

  it("keeps the size of a cup that was cancelled while it was played", async () => {
    await world.rows(`UPDATE cups SET state = 'refunded', cancel_reason = 'admin' WHERE id = $1`, [CUP_ID]);
    await remove(finalists[0]!, "r001");
    expect((await world.service.current()).last).toMatchObject({ state: "refunded", fieldSize: PLAYED });
  });

  it("a seat missing from a cup that is not paid is still a fault", async () => {
    await world.stopCup();
    expect((await world.cup()).state).toBe("finished");
    await world.rows(`DELETE FROM cup_seats WHERE cup_id = $1 AND user_id = $2`, [CUP_ID, finalists[0]!]);
    await expect(world.store.live.played()).rejects.toThrow("A cup table has a seat missing.");
  });
});
