import { createHmac } from "node:crypto";

import { cup, parsePublicKey } from "@domino-poker/shared";
import { afterEach, expect, it, vi } from "vitest";

import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, PlayWorld, START, type SeatDbRow } from "./playWorld.js";

/**
 * A cup's order comes from its accounts' public keys as the database has them.
 * The recipe is done here with `node:crypto` from the seed and those keys, not
 * with the cup's own functions. And no account may hold the cup up: not one
 * without a key, and not one that is banned or asked to be deleted while it plays.
 */

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

describeIfPostgres("Weekly Cup: the order comes from the accounts' public keys (real PostgreSQL)", () => {
  let world: PlayWorld;

  afterEach(async () => {
    expect(world.wakeFailures).toEqual([]);
    expect(world.lines.filter((line) => line.includes("STOPPED") || line.includes("not opened"))).toEqual([]);
    await world.close();
  });

  /** Every account's key as the database has it now. */
  async function keysNow(): Promise<Map<string, string | null>> {
    const rows = await world.rows<{ id: string; public_key: string | null }>(`SELECT id, public_key FROM users`);
    return new Map(rows.map((row) => [row.id, row.public_key]));
  }

  /** The accounts are as the release before public keys makes them. */
  const forgetKeys = (but = ""): Promise<unknown[]> => world.rows(`UPDATE users SET public_key = NULL WHERE id <> $1`, [but]);

  async function lots(): Promise<(prefix: string, userId: string) => string> {
    const seed = await world.seed();
    const keys = await keysNow();
    return (prefix, userId) => createHmac("sha256", seed).update(`${prefix}|${keys.get(userId)}`).digest("hex");
  }

  /** The people of a stage, table by table and seat by seat, are everyone who entered it in the order of their keys. */
  async function expectDrawn(stage: number, entered: readonly string[]): Promise<void> {
    const lot = await lots();
    const seated = (await world.seats(stage)).flatMap((row) => (row.user_id === null ? [] : [row.user_id]));
    expect(seated).toEqual([...entered].sort((a, b) => (lot(`draw|${stage}`, a) < lot(`draw|${stage}`, b) ? -1 : 1)));
  }

  /** The people of one table, best first, by the rules and the public recipe. */
  function ranked(rows: readonly SeatDbRow[], lot: (prefix: string, userId: string) => string): SeatDbRow[] {
    const tie = (row: SeatDbRow): string => lot(`tie|${row.stage_idx}|${row.table_no}`, row.user_id!);
    return rows
      .filter((row) => row.user_id !== null)
      .sort((a, b) => b.points - a.points || b.exact_bids - a.exact_bids || b.last_round_points - a.last_round_points || (tie(a) < tie(b) ? -1 : 1));
  }

  it("accounts without a key get one before the draw, and a key that is there stays", async () => {
    world = await PlayWorld.open();
    const { present } = await world.seedEntries(9, 2);
    await forgetKeys(present[0]);
    const kept = (await keysNow()).get(present[0]!);

    const decision = await world.store.play.start({ cupId: CUP_ID, rev: 1, decide: (facts) => cup.decideStart({ ...facts, now: START }) });

    expect(decision?.kind).toBe("run");
    const keys = await keysNow();
    expect(keys.get(present[0]!)).toBe(kept);
    expect(present.map((userId) => parsePublicKey(keys.get(userId)))).not.toContain(null);
    expect(new Set(keys.values()).size).toBe(keys.size);
    await expectDrawn(0, present);
  });

  it("a cup already running on accounts without a key: its tables are opened, its stages end and its places are given, all by the keys they then have", async () => {
    world = await PlayWorld.open();
    const { play } = world.store;
    await world.seedEntries(9);
    await play.start({ cupId: CUP_ID, rev: 1, decide: (facts) => cup.decideStart({ ...facts, now: START }) });

    await forgetKeys();
    const opened = (await play.stageToOpen(CUP_ID))!.tables.flatMap((table) => Object.entries(table.publicKeys));
    expect(opened).toHaveLength(9);
    expect(new Map(opened)).toEqual(await keysNow());

    // Every table level on everything: only the keys are left to decide.
    const level = async (stage: number): Promise<void> => {
      await world.finishTables(stage, START + 1);
      await world.rows(`UPDATE cup_seats SET points = 40, exact_bids = 2, last_round_points = 5 WHERE stage_idx = $1`, [stage]);
      await forgetKeys();
    };
    const end = (rev: number, stage: number): Promise<cup.StageEndDecision | undefined> =>
      play.endStage({ cupId: CUP_ID, rev, stage, at: START + 2, decide: (facts) => cup.decideStageEnd({ ...facts, now: START + 2 }) });

    await level(0);
    const heats = await end(2, 0);
    if (heats?.kind !== "advance") throw new Error("not an advance");
    const seats = await world.seats(0);
    const lot = await lots();
    expect(heats.advancers.filter((standing) => standing.place === 1).map((standing) => standing.userId)).toEqual(
      [1, 2, 3].map((tableNo) => ranked(seats.filter((row) => row.table_no === tableNo), lot)[0]!.user_id)
    );
    await expectDrawn(1, heats.advancers.map((standing) => standing.userId));

    await level(1);
    const final = await end(3, 1);
    const byKey = ranked(await world.seats(1), await lots()).map((row, index) => ({ userId: row.user_id, place: index + 1 }));
    expect(final).toEqual({ kind: "finish", stage: 1, places: byKey });
  });

  it("a whole cup through a crash, with a player banned and a deletion refused on the way: it is played to its end and paid, and every draw and place can be redone from the public keys", async () => {
    world = await PlayWorld.open();
    const present = await world.addAccounts(9);
    await world.toTheStart(present);
    await forgetKeys();
    await world.advanceTo(START);
    const [banned, unwanted] = present as [string, string];
    await world.storage.createBan({ id: "ban-1", userId: banned, reason: "test", kind: "permanent", durationLabel: "forever", createdAt: START, createdBy: "admin" });
    expect(await world.storage.hardDeleteUser(unwanted)).toBe("in_cup");
    const keys = await keysNow();

    await world.run(() => world.lines.length > 0 && world.clock.now() > START + 5 * 60_000);
    await world.crash();
    await world.startAgain();
    await world.run(() => world.decisions.some((decision) => decision.kind === "finish"));
    await world.settle();

    expect(world.lines.some((line) => line.includes("from its last saved round"))).toBe(true);
    expect(await world.cup()).toMatchObject({ state: "paid", field_size: 9 });
    expect(await keysNow()).toEqual(keys);
    await expectDrawn(0, present);
    await expectDrawn(1, (await world.seats(0)).filter((row) => row.advanced === 1).map((row) => row.user_id!));
    const lot = await lots();
    for (const table of [...(await world.tables(0)), ...(await world.tables(1))]) {
      const people = ranked((await world.seats(table.stage_idx)).filter((row) => row.table_no === table.table_no), lot);
      expect(people.map((row) => row.place)).toEqual(people.map((_row, index) => index + 1));
    }
    const final = ranked(await world.seats(1), lot).map((row) => row.user_id);
    const entries = await world.entries();
    expect(final.map((userId) => entries.find((row) => row.user_id === userId)?.final_place)).toEqual([1, 2, 3, 4]);
    expect((await world.prizes())[final[0]!]).toBe(Math.max(...Object.values(await world.prizes())));
  });
});
