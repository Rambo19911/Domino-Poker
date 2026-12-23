import { cup, publicAvatarKey } from "@domino-poker/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { WAKE_INTERVAL_MS } from "../../src/cup/mountCup.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, nameOf, PlayWorld, START } from "./playWorld.js";
import { publicKeyOf } from "./keys.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const SEED = Uint8Array.from({ length: 32 }, (_, i) => (i * 13 + 5) & 0xff);
const SEED_HEX = Buffer.from(SEED).toString("hex");

/** No account is deleted in these cups: every seat has its row. */
const held = (seat: cup.SeatFact | cup.GoneSeat): cup.SeatFact => {
  if ("gone" in seat) throw new Error("a seat is gone");
  return seat;
};

describeIfPostgres("Weekly Cup: the rows the live topics are made of (real PostgreSQL)", () => {
  let world: PlayWorld;

  beforeEach(async () => {
    world = await PlayWorld.open({ seed: SEED });
  });

  afterEach(async () => {
    expect(world.wakeFailures).toEqual([]);
    await world.close();
  });

  const live = () => world.store.live;

  it("has no played cup before the first draw", async () => {
    expect(await live().played()).toBeUndefined();
  });

  it("reads the played cup: its stages as the rows have them, each table with its four seats, the field with frozen names and avatar keys, and no seed", async () => {
    const { present } = await world.seedEntries(10);
    await world.payFees(present);
    await world.store.play.start({ cupId: CUP_ID, rev: 1, decide: (facts) => cup.decideStart({ ...facts, now: START + 300 }) });
    // As `cup:short` does: the stages not drawn yet play one round.
    await world.rows(`UPDATE cup_stages SET rounds = 1 WHERE cup_id = $1 AND state = 'pending'`, [CUP_ID]);
    await world.rows(`UPDATE users SET avatar = 'custom', updated_at = 4242 WHERE id = $1`, [present[2]]);
    // The name an account has now is not the one it was drawn with.
    await world.rows(`UPDATE users SET username = 'Renamed' WHERE id = $1`, [present[0]]);

    const played = await live().played();

    expect(played?.cupId).toBe(CUP_ID);
    expect(played?.state).toBe("running");
    expect(played?.stages.map((stage) => [stage.index, stage.rule, stage.tables, stage.rounds, stage.state])).toEqual([
      [0, "heats", 3, cup.CUP_CONFIG.roundsByStage.heats, "running"],
      [1, "final", 1, 1, "pending"]
    ]);
    expect(played?.stages[0]?.startsAt).toBe(START + 300 + cup.CUP_CONFIG.gapMs);
    expect(played?.stages[1]?.startsAt).toBeNull();
    expect(played?.tables.map((table) => [table.stage, table.tableNo, table.state, table.round])).toEqual([
      [0, 1, "seated", 0],
      [0, 2, "seated", 0],
      [0, 3, "seated", 0]
    ]);
    const seated = played!.tables.flatMap((table) => table.seats.map((row) => row.userId)).filter((userId) => userId !== null);
    expect(seated.sort()).toEqual([...present].sort());
    for (const row of played!.tables.flatMap((table) => table.seats)) {
      expect(row.userId === null ? null : row.publicKey).toBe(row.userId === null ? null : publicKeyOf(row.userId));
    }
    expect(played!.tables.flatMap((table) => table.seats).filter((row) => row.userId === null)).toHaveLength(2);
    // Nobody has gone on or out yet: neither "yes" nor "no".
    expect(new Set(played!.tables.flatMap((table) => table.seats.map((row) => held(row).advanced)))).toEqual(new Set([null]));
    const players = new Map(played!.players.map((player) => [player.userId, player]));
    expect(players.get(present[0]!)).toEqual({ userId: present[0], name: nameOf(present[0]!), avatar: "avatar-01", state: "playing" });
    expect(players.get(present[2]!)?.avatar).toBe(publicAvatarKey(publicKeyOf(present[2]!), "custom", 4242));
    expect(JSON.stringify(played)).not.toContain(SEED_HEX);
  });

  it("refuses a table with a seat missing rather than show it", async () => {
    const { present } = await world.seedEntries(10);
    await world.payFees(present);
    await world.store.play.start({ cupId: CUP_ID, rev: 1, decide: (facts) => cup.decideStart({ ...facts, now: START + 300 }) });
    await world.rows(`DELETE FROM cup_seats WHERE cup_id = $1 AND user_id = $2`, [CUP_ID, present[0]]);
    await expect(live().played()).rejects.toThrow("A cup table has a seat missing.");
  });

  it("reads the accounts of a cup in one go, as one account is read", async () => {
    const { present, absent } = await world.seedEntries(10, 1);
    await world.payFees([...present, ...absent]);
    await world.store.play.start({ cupId: CUP_ID, rev: 1, decide: (facts) => cup.decideStart({ ...facts, now: START + 300 }) });
    const ids = [present[0]!, present[5]!, absent[0]!, "nobody"];

    const accounts = await world.store.accounts(CUP_ID, ids);

    for (const userId of ids) {
      expect(accounts.get(userId) ?? { entry: undefined, payment: undefined, standing: undefined, prize: undefined }).toEqual(await world.store.account({ cupId: CUP_ID, userId }));
    }
    expect(accounts.get(present[0]!)?.standing).toMatchObject({ kind: "playing", stage: 0 });
    expect(accounts.has("nobody")).toBe(false);
    expect(await live().balances([present[0]!, "nobody"])).toEqual(new Map([[present[0]!, 0]]));
  });

  it("pages the players by name, finds them by a part of it, and keeps the in apart from the out", async () => {
    await world.finishedCup(9, 0);
    const all = await world.entries();
    const page = (input: Parameters<ReturnType<typeof live>["players"]>[0]) => live().players(input);

    const keysInOrder = all.map((row) => row.user_id).sort().map(publicKeyOf);
    const first = await page({ q: "", filter: "all", cursor: undefined, limit: 4 });
    expect(first.rows.map((row) => row.u)).toEqual(keysInOrder.slice(0, 4));
    expect(first.rows[0]).toMatchObject({ n: nameOf(all.map((row) => row.user_id).sort()[0]!), a: "avatar-01" });
    const second = await page({ q: "", filter: "all", cursor: first.next ?? undefined, limit: 4 });
    const third = await page({ q: "", filter: "all", cursor: second.next ?? undefined, limit: 4 });
    expect([...first.rows, ...second.rows, ...third.rows].map((row) => row.u)).toEqual(keysInOrder);
    expect(third.next).toBeNull();

    const finalists = await page({ q: "", filter: "in", cursor: undefined, limit: 50 });
    expect(finalists.rows.map((row) => [row.state, row.place]).sort()).toEqual([
      ["finalist", 1],
      ["finalist", 2],
      ["finalist", 3],
      ["finalist", 4]
    ]);
    expect(finalists.rows.every((row) => row.stage === 1 && row.tableNo === 1)).toBe(true);
    const heats = (await live().played())!.tables.filter((table) => table.stage === 0).flatMap((table) => table.seats);
    expect(new Set(heats.filter((row) => row.userId !== null).map((row) => held(row).advanced))).toEqual(new Set([true, false]));
    const out = await page({ q: "", filter: "out", cursor: undefined, limit: 50 });
    expect(out.rows).toHaveLength(5);
    expect(out.rows.every((row) => row.state === "eliminated" && row.stage === 0 && row.place === null)).toBe(true);

    const found = await page({ q: "OF C00", filter: "all", cursor: undefined, limit: 50 });
    expect(found.rows.map((row) => row.u)).toEqual(["c001", "c002", "c003", "c004", "c005", "c006", "c007", "c008", "c009"].map(publicKeyOf));
    expect((await page({ q: "c007", filter: "all", cursor: undefined, limit: 50 })).rows.map((row) => row.u)).toEqual([publicKeyOf("c007")]);
    expect((await page({ q: "%", filter: "all", cursor: undefined, limit: 50 })).rows).toEqual([]);
  });

  it("gives a key to an account that has none, as one registered by the release before, and keeps it", async () => {
    const { present } = await world.seedEntries(10);
    await world.payFees(present);
    await world.store.play.start({ cupId: CUP_ID, rev: 1, decide: (facts) => cup.decideStart({ ...facts, now: START + 300 }) });
    await world.rows(`UPDATE users SET public_key = NULL WHERE id = $1`, [present[0]]);

    const keys = (await live().played())!.tables.flatMap((table) => table.seats.map((row) => (row.userId === present[0] ? row.publicKey : undefined)));
    const [stored] = await world.rows<{ public_key: string }>(`SELECT public_key FROM users WHERE id = $1`, [present[0]]);

    expect(stored!.public_key).toMatch(/^[0-9a-f]{32}$/u);
    expect(keys.filter((key) => key !== undefined)).toEqual([stored!.public_key]);
    expect((await live().players({ q: nameOf(present[0]!), filter: "all", cursor: undefined, limit: 50 })).rows.map((row) => row.u)).toEqual([stored!.public_key]);
  });

  it("lists the champion of every cup that was paid, the latest first", async () => {
    expect(await live().champions(10)).toEqual([]);
    const finalists = await world.finishedCup(9, 2);
    expect((await world.cup()).state).toBe("finished");
    expect(await live().champions(10)).toEqual([]);
    await world.advanceTo(world.clock.now() + WAKE_INTERVAL_MS);
    expect((await world.cup()).state).toBe("paid");
    const prize = (await world.prizes())[finalists[0]!];

    expect(await live().champions(10)).toEqual([
      {
        userId: finalists[0],
        row: { cupId: CUP_ID, localStart: "2026-12-19T10:00", timeZone: "Europe/Riga", fieldSize: 9, u: publicKeyOf(finalists[0]!), n: nameOf(finalists[0]!), a: "avatar-01", prize }
      }
    ]);
    expect(await live().champions(0)).toEqual([]);
    expect((await live().played())?.state).toBe("paid");

    // Next week's cup in its check-in, and an older cup that was paid: the one played is still this one.
    const copy = async (id: string, state: string, weeks: number): Promise<void> => {
      await world.rows(
        `INSERT INTO cups SELECT (jsonb_populate_record(c, jsonb_build_object('id', $2::text, 'state', $3::text, 'starts_at', c.starts_at + $4::bigint))).* FROM cups c WHERE c.id = $1`,
        [CUP_ID, id, state, weeks * 7 * 24 * 3_600_000]
      );
    };
    await copy("cup-next", "check_in", 1);
    await copy("cup-before", "paid", -1);
    expect((await live().played())?.cupId).toBe(CUP_ID);
  });
});
