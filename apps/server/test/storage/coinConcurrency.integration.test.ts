import { SEASON_SETS, STORE_CATALOG } from "@domino-poker/shared";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UserRecord } from "../../src/auth/AuthStore.js";
import { finishBossTicket, startBossTicket } from "../../src/sp/bossTicket.js";
import { openPool } from "../../src/storage/pgPool.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { StoreService } from "../../src/store/StoreService.js";
import { MatchPayoutService } from "../../src/wallet/MatchPayoutService.js";
import { WalletService } from "../../src/wallet/WalletService.js";

/**
 * Produkcijas-līmeņa naudas korektuma pierādījums pret ĪSTU PostgreSQL: liels
 * paralēlu pieprasījumu skaits (concurrent race) GAN vienā instancē, GAN starp
 * VAIRĀKĀM servera instancēm (atsevišķi `pg` pool-i uz tās pašas DB/schēmas).
 *
 * Mērķis — apstiprināt, ka `CoinStore.applyLedger` `BEGIN`+`SELECT ... FOR UPDATE`
 * transakcija (sk. PostgresStorage) garantē:
 *   - **Bez overdraft**: vienlaicīgi atšķirīgu `entryId` debeti nekad nepadara
 *     bilanci negatīvu; veiksmīgo skaits = floor(balance/fee) neatkarīgi no sacīkstes.
 *   - **Idempotence zem konkurences**: vienlaicīgi TĀ PAŠA atslēgas (reason+ref)
 *     debeti/refundi/payout tiek piemēroti TIEŠI VIENU reizi (bez dubulta, bez
 *     unique-violation crash).
 *   - **Bez lost-update**: daudz atšķirīgu darbību → galīgā bilance ir precīza summa.
 *   - **Daudzinstanču drošība**: tās pašas garantijas, kad divas instances (divi
 *     pool-i) sacenšas par to pašu rindu — `FOR UPDATE` serializē starp instancēm.
 *
 * Palaiž tikai ar `TEST_POSTGRES_DATABASE_URL` (sk. `npm run test:postgres:docker`).
 */
const postgresUrl = process.env.TEST_POSTGRES_DATABASE_URL?.trim();
const describeIfPostgres = postgresUrl ? describe : describe.skip;

const NOW = 1_000_000;

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll("\"", "\"\"")}"`;
}

function withSearchPath(connectionString: string, schemaName: string): string {
  const url = new URL(connectionString);
  url.searchParams.set("options", `-c search_path=${schemaName}`);
  return url.toString();
}

function user(id: string): UserRecord {
  return {
    id,
    username: id,
    usernameNorm: id.toLowerCase(),
    passwordHash: "scrypt$fake",
    avatar: "avatar-01",
    createdAt: NOW,
    updatedAt: NOW
  };
}

describeIfPostgres("Coin wallet concurrency (real PostgreSQL, multi-instance)", () => {
  let admin: Client;
  let schemaName: string;
  const instances: PostgresStorage[] = [];

  beforeEach(async () => {
    schemaName = `coin_conc_${process.pid}_${Date.now()}`;
    admin = new Client({ connectionString: postgresUrl });
    await admin.connect();
    await admin.query(`CREATE SCHEMA ${quoteIdentifier(schemaName)}`);
    await admin.query(`SET search_path TO ${quoteIdentifier(schemaName)}`);
  });

  afterEach(async () => {
    for (const storage of instances) {
      await storage.close();
    }
    instances.length = 0;
    await admin.query(`DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName)} CASCADE`);
    await admin.end();
  });

  /** Atver vēl vienu "instanci" (atsevišķs pool uz tās pašas schēmas). */
  async function openInstance(): Promise<PostgresStorage> {
    const storage = await PostgresStorage.open(withSearchPath(postgresUrl!, schemaName));
    instances.push(storage);
    return storage;
  }

  function walletFor(storage: PostgresStorage): WalletService {
    return new WalletService({ coins: storage, slots: storage, clock: () => NOW });
  }

  /** Reģistrē lietotāju un piešķir starta bonusu (5000) caur doto instanci. */
  async function seedUser(storage: PostgresStorage, id: string): Promise<void> {
    await storage.createUser(user(id));
    await walletFor(storage).grantSignupBonus(id); // → 5000
  }

  /** Skaita ledger rindas dotai (user, reason, ref) — dubulta-piemērošanas pārbaudei. */
  async function ledgerRowCount(userId: string, reason: string, ref: string): Promise<number> {
    const result = await admin.query<{ count: string }>(
      `SELECT count(*)::int AS count FROM coin_ledger WHERE user_id = $1 AND reason = $2 AND ref = $3`,
      [userId, reason, ref]
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  it("never overdrafts under many concurrent distinct-ref debits (single instance)", async () => {
    const storage = await openInstance();
    const wallet = walletFor(storage);
    await seedUser(storage, "u1"); // 5000

    // 12 vienlaicīgi debeti pa 1000 (kopā 12000 > 5000) ar ATŠĶIRĪGIem entryId.
    const results = await Promise.all(
      Array.from({ length: 12 }, (_unused, i) => wallet.debitEntryFee("u1", `e-${i}`, 1000, "room"))
    );
    const ok = results.filter((r) => r.ok).length;
    const insufficient = results.filter((r) => !r.ok).length;

    expect(ok).toBe(5); // tieši floor(5000/1000)
    expect(insufficient).toBe(7);
    expect(await storage.getBalance("u1")).toBe(0); // nekad negatīva
  });

  it("applies a same-entryId debit exactly once under concurrency (single instance)", async () => {
    const storage = await openInstance();
    const wallet = walletFor(storage);
    await seedUser(storage, "u1"); // 5000

    const results = await Promise.allSettled(
      Array.from({ length: 16 }, () => wallet.debitEntryFee("u1", "dup", 1000, "room"))
    );
    // Neviena unique-violation avārija — visi atrisinās (FOR UPDATE serializē).
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await storage.getBalance("u1")).toBe(4000); // debitēts tieši vienreiz
    expect(await ledgerRowCount("u1", "mp_entry", "dup")).toBe(1);
  });

  it("pays out a same-matchId pot exactly once under concurrency (single instance)", async () => {
    const storage = await openInstance();
    const wallet = walletFor(storage);
    await seedUser(storage, "u1"); // 5000

    const results = await Promise.allSettled(
      Array.from({ length: 16 }, () => wallet.payoutCoins("u1", "match-1", 700))
    );
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await storage.getBalance("u1")).toBe(5700); // kreditēts tieši vienreiz
    expect(await ledgerRowCount("u1", "mp_payout", "match-1")).toBe(1);
  });

  it("never overdrafts across TWO instances racing on the same row", async () => {
    const a = await openInstance();
    const b = await openInstance();
    await seedUser(a, "u1"); // 5000
    const walletA = walletFor(a);
    const walletB = walletFor(b);

    // 12 debeti pa 1000, atšķirīgi entryId, dalīti starp abām instancēm, visi vienlaikus.
    const calls = Array.from({ length: 12 }, (_unused, i) =>
      (i % 2 === 0 ? walletA : walletB).debitEntryFee("u1", `e-${i}`, 1000, "room")
    );
    const results = await Promise.all(calls);
    expect(results.filter((r) => r.ok).length).toBe(5);
    expect(await a.getBalance("u1")).toBe(0);
    expect(await b.getBalance("u1")).toBe(0); // abas instances redz to pašu autoritatīvo bilanci
  });

  it("applies a same-entryId debit once across TWO instances (idempotent)", async () => {
    const a = await openInstance();
    const b = await openInstance();
    await seedUser(a, "u1"); // 5000
    const walletA = walletFor(a);
    const walletB = walletFor(b);

    const calls = [
      ...Array.from({ length: 8 }, () => walletA.debitEntryFee("u1", "dup", 1000, "room")),
      ...Array.from({ length: 8 }, () => walletB.debitEntryFee("u1", "dup", 1000, "room"))
    ];
    const results = await Promise.allSettled(calls);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await a.getBalance("u1")).toBe(4000); // viens debets, ne divi
    expect(await ledgerRowCount("u1", "mp_entry", "dup")).toBe(1);
  });

  it("pays out a same-matchId pot once across TWO instances (the realistic dup GAME_OVER)", async () => {
    const a = await openInstance();
    const b = await openInstance();
    await seedUser(a, "u1"); // 5000
    const walletA = walletFor(a);
    const walletB = walletFor(b);

    const calls = [
      ...Array.from({ length: 8 }, () => walletA.payoutCoins("u1", "match-1", 700)),
      ...Array.from({ length: 8 }, () => walletB.payoutCoins("u1", "match-1", 700))
    ];
    const results = await Promise.allSettled(calls);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await a.getBalance("u1")).toBe(5700); // izmaksāts tieši vienreiz
    expect(await ledgerRowCount("u1", "mp_payout", "match-1")).toBe(1);
  });

  it("keeps every balance exact under volume (many users, concurrent distinct debits, two instances)", async () => {
    const a = await openInstance();
    const b = await openInstance();
    const userIds = Array.from({ length: 20 }, (_unused, i) => `u${i}`);
    for (const id of userIds) {
      await seedUser(a, id); // katrs 5000
    }
    const walletA = walletFor(a);
    const walletB = walletFor(b);

    // Katram lietotājam 5 vienlaicīgi atšķirīgi debeti pa 100 (dalīti starp instancēm).
    const calls = userIds.flatMap((id) =>
      Array.from({ length: 5 }, (_unused, k) =>
        (k % 2 === 0 ? walletA : walletB).debitEntryFee(id, `${id}-e${k}`, 100, "room")
      )
    );
    const results = await Promise.all(calls);
    expect(results.every((r) => r.ok)).toBe(true); // 5×100=500 < 5000, visi iztur

    // Katra lietotāja galīgā bilance ir precīza (bez lost-update) = 5000 − 500.
    for (const id of userIds) {
      expect(await a.getBalance(id)).toBe(4500);
    }
  });

  it("refunds a same-entryId once across TWO instances (idempotent refund)", async () => {
    const a = await openInstance();
    const b = await openInstance();
    await seedUser(a, "u1"); // 5000
    const walletA = walletFor(a);
    const walletB = walletFor(b);
    expect((await walletA.debitEntryFee("u1", "e1", 1000, "room")).ok).toBe(true); // 4000

    const calls = [
      ...Array.from({ length: 8 }, () => walletA.refundEntryFee("u1", "e1", 1000)),
      ...Array.from({ length: 8 }, () => walletB.refundEntryFee("u1", "e1", 1000))
    ];
    const results = await Promise.allSettled(calls);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await a.getBalance("u1")).toBe(5000); // refundēts tieši vienreiz
    expect(await ledgerRowCount("u1", "mp_refund", "e1")).toBe(1);
  });

  it("refunds a same-entryId exactly once under concurrency (idempotent refund)", async () => {
    const storage = await openInstance();
    const wallet = walletFor(storage);
    await seedUser(storage, "u1"); // 5000
    const debit = await wallet.debitEntryFee("u1", "e1", 1000, "room"); // 4000
    expect(debit.ok).toBe(true);

    const results = await Promise.allSettled(
      Array.from({ length: 12 }, () => wallet.refundEntryFee("u1", "e1", 1000))
    );
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await storage.getBalance("u1")).toBe(5000); // refundēts tieši vienreiz
    expect(await ledgerRowCount("u1", "mp_refund", "e1")).toBe(1);
  });

  describe("the pot of a match, as an account of it is deleted at that very moment", () => {
    const PEOPLE = ["u1", "u2", "u3"];
    /** Three have paid 1,000 each and end in the order of their names. */
    async function finishedMatch(storage: PostgresStorage): Promise<MatchPayoutService> {
      const wallet = new WalletService({ coins: storage, entryHolds: storage, clock: () => NOW });
      for (const id of PEOPLE) {
        await seedUser(storage, id);
        await wallet.debitEntryFee(id, `entry-${id}`, 1_000, "room");
      }
      const payouts = new MatchPayoutService({ wallet });
      payouts.matchStarted({
        matchId: "room",
        seed: "s",
        numberOfRounds: 1,
        startedAt: 1,
        pot: 3_000,
        players: PEOPLE.map((id, at) => ({ seatIndex: at, corePlayerId: id, kind: "human" as const, clientId: id, userId: id }))
      });
      return payouts;
    }
    const rowsLeft = async () => (await admin.query("SELECT user_id FROM mp_entry_holds")).rowCount;
    /** Does `deed` while the account of u1 is being deleted, as `hardDeleteUser` does it: the purse, and then the account with all its rows. */
    async function whileDeleted<T>(deed: () => Promise<T>): Promise<T> {
      await admin.query("BEGIN");
      await admin.query("SELECT 1 FROM coin_balances WHERE user_id = 'u1' FOR UPDATE");
      const done = deed();
      await vi.waitFor(async () => expect((await admin.query("SELECT 1 FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE NOT l.granted AND a.query LIKE '%coin_balances%'")).rowCount).toBeGreaterThan(0), 20_000);
      await admin.query("DELETE FROM users WHERE id = 'u1'");
      await admin.query("COMMIT");
      return done;
    }

    it("a deletion under way is waited for, and the pot is paid to the two who are left", async () => {
      const payouts = await finishedMatch(await openInstance());

      const paid = await whileDeleted(() => payouts.gameOver("room", PEOPLE));

      expect(paid.map(({ userId, amount }) => [userId, amount])).toEqual([["u2", 2_100], ["u3", 900]]);
      expect(await rowsLeft()).toBe(0);
    });

    it("a fee that is given back just then waits for the deletion too, and nothing fails", async () => {
      const failures = vi.spyOn(console, "error");
      const storage = await openInstance();
      await finishedMatch(storage);
      const wallet = new WalletService({ coins: storage, entryHolds: storage, clock: () => NOW });

      const refunded = await whileDeleted(() => wallet.refundOrphanedEntries(async () => false));

      expect(refunded.map(({ userId }) => userId).sort()).toEqual(["u2", "u3"]);
      expect(await rowsLeft()).toBe(0);
      expect(failures).not.toHaveBeenCalled();
      failures.mockRestore();
    });

    it("in Classic Domino too: who is still there, and a prize, wait for the deletion, and nobody is paid in its place", async () => {
      const wallet = walletFor(await openInstance());
      for (const id of PEOPLE) await seedUser(await openInstance(), id);

      const [there, gone, paid] = await whileDeleted(() =>
        Promise.all([wallet.stillThere(PEOPLE), wallet.payClassicPrize("u1", "room:m1:0", 2_100), wallet.payClassicPrize("u2", "room:m1:1", 900)])
      );

      expect([[...there], gone, paid]).toEqual([["u2", "u3"], undefined, 5_900]);
      expect((await admin.query("SELECT user_id FROM coin_ledger WHERE reason = 'classic_payout'")).rows).toEqual([{ user_id: "u2" }]);
    });

    it("a prize in Classic Domino asked for by two servers as its winner is deleted: at most once, and nothing fails", async () => {
      const [a, b] = [await openInstance(), await openInstance()];
      for (let round = 0; round < 10; round += 1) {
        await seedUser(a, "u1");
        const pay = (storage: PostgresStorage) => walletFor(storage).payClassicPrize("u1", "room:m1:0", 2_100);

        const [deleted, ...paid] = await Promise.all([b.hardDeleteUser("u1"), pay(a), pay(b), pay(a)]);

        expect(deleted).toBe("deleted");
        expect(paid.every((balance) => balance === undefined || balance === 7_100)).toBe(true);
        expect((await admin.query("SELECT 1 FROM users")).rowCount).toBe(0);
      }
    });

    it("whichever comes first, on two servers: the deletion succeeds and the whole pot is paid", async () => {
      const [a, b] = [await openInstance(), await openInstance()];
      for (let round = 0; round < 10; round += 1) {
        const payouts = await finishedMatch(a);

        const [deleted, paid] = await Promise.all([b.hardDeleteUser("u1"), payouts.gameOver("room", PEOPLE)]);

        expect(deleted).toBe("deleted");
        expect(paid.map(({ amount }) => amount)).toEqual([2_100, 900]);
        const left = { u2: await a.getBalance("u2"), u3: await a.getBalance("u3") };
        expect(left).toEqual(paid[0]!.userId === "u1" ? { u2: 4_900, u3: 4_000 } : { u2: 6_100, u3: 4_900 });
        expect(await rowsLeft()).toBe(0);
        await admin.query("DELETE FROM users");
      }
    });
  });

  const gift = (n: number, price = 1_000) => ({ uuid: `gift-${n}`, kind: "gift", item: "gift.rose", price, target: "room:2" }) as const;
  const statuses = (results: readonly { readonly status: string }[]): string[] => results.map(({ status }) => status).sort();

  it("a spend asked for many times at once, on two instances, is paid once and every other time already paid", async () => {
    const [a, b] = [await openInstance(), await openInstance()];
    await seedUser(a, "u1"); // 5000
    const [walletA, walletB] = [walletFor(a), walletFor(b)];

    const results = await Promise.all(Array.from({ length: 16 }, (_unused, i) => (i % 2 === 0 ? walletA : walletB).spend("u1", gift(1))));

    expect(statuses(results)).toEqual([...Array<string>(15).fill("already"), "paid"]);
    expect(await a.getBalance("u1")).toBe(4000);
    expect(await ledgerRowCount("u1", "store_spend", "gift:gift-1")).toBe(1);
  });

  it("two spends at once with coins for one: one is paid, the other takes nothing, on two instances", async () => {
    const [a, b] = [await openInstance(), await openInstance()];
    await seedUser(a, "u1"); // 5000

    const results = await Promise.all([walletFor(a).spend("u1", gift(1, 4_000)), walletFor(b).spend("u1", gift(2, 4_000))]);

    expect(statuses(results)).toEqual(["insufficient_coins", "paid"]);
    expect(await a.getBalance("u1")).toBe(1000);
    expect((await admin.query("SELECT uuid FROM store_spends")).rowCount).toBe(1);
  });

  it("one uuid for two different things at once: one is paid, the other a mismatch", async () => {
    const [a, b] = [await openInstance(), await openInstance()];
    await seedUser(a, "u1"); // 5000

    const results = await Promise.all([walletFor(a).spend("u1", gift(1)), walletFor(b).spend("u1", { ...gift(1), target: "room:3" })]);

    expect(statuses(results)).toEqual(["mismatch", "paid"]);
    expect(await a.getBalance("u1")).toBe(4000);
  });

  const tickets = async () => (await admin.query<{ id: string; status: string; starts: number }>("SELECT id, status, starts FROM boss_tickets ORDER BY id")).rows;
  /** An account with coins for four silver tickets. */
  async function seedRich(storage: PostgresStorage): Promise<void> {
    await seedUser(storage, "u1");
    await walletFor(storage).adminAdjust("u1", "more", 95_000);
  }

  it("boss tickets bought at once: one ticket, one debit, on two instances", async () => {
    const [a, b] = [await openInstance(), await openInstance()];
    await seedRich(a);

    const results = await Promise.all(Array.from({ length: 12 }, (_unused, n) => walletFor(n % 2 === 0 ? a : b).buyBossTicket("u1", { uuid: `t${n}`, tier: "silver" })));

    expect(statuses(results)).toEqual(["paid", ...Array<string>(11).fill("ticket_open")]);
    expect(await a.getBalance("u1")).toBe(75_000);
    expect(await tickets()).toHaveLength(1);
    expect((await admin.query("SELECT uuid FROM store_spends")).rowCount).toBe(1);
  });

  it("one boss ticket asked for many times at once is bought once", async () => {
    const [a, b] = [await openInstance(), await openInstance()];
    await seedRich(a);

    const results = await Promise.all(Array.from({ length: 12 }, (_unused, n) => walletFor(n % 2 === 0 ? a : b).buyBossTicket("u1", { uuid: "t", tier: "silver" })));

    expect(statuses(results)).toEqual([...Array<string>(11).fill("already"), "paid"]);
    expect(await a.getBalance("u1")).toBe(75_000);
  });

  it("starts at once count one by one: two games and never a third", async () => {
    const [a, b] = [await openInstance(), await openInstance()];
    await seedRich(a);
    await walletFor(a).buyBossTicket("u1", { uuid: "t", tier: "silver" });

    const answers = await Promise.all(Array.from({ length: 6 }, (_unused, n) => (n % 2 === 0 ? a : b).changeBossTicket("u1", "t", (ticket) => startBossTicket(ticket, NOW))));

    expect([...answers].sort()).toEqual(["started", "started", "used_up", "used_up", "used_up", "used_up"]);
    expect(await tickets()).toEqual([{ id: "t", status: "lost", starts: 2 }]);
  });

  it("a finish and the purchase that closes the same ticket at once: it is settled once, and the new one is open", async () => {
    const [a, b] = [await openInstance(), await openInstance()];
    await seedRich(a);
    await walletFor(a).buyBossTicket("u1", { uuid: "t0", tier: "silver" });
    for (let round = 0; round < 3; round += 1) {
      const id = `t${round}`;
      for (let game = 0; game < 2; game += 1) await a.changeBossTicket("u1", id, (ticket) => startBossTicket(ticket, 0));
      const finish = () => a.changeBossTicket("u1", id, (ticket) => finishBossTicket(ticket, 1, NOW * 10));
      const [first, bought] = await Promise.all([finish(), walletFor(b).buyBossTicket("u1", { uuid: `t${round + 1}`, tier: "silver" })]);
      expect([first, bought.status]).toEqual(["settled", "paid"]);
      const settled = await tickets();
      await finish();
      expect(await tickets()).toEqual(settled);
      expect(settled.filter(({ status }) => status === "open")).toEqual([{ id: `t${round + 1}`, status: "open", starts: 0 }]);
    }
    expect(await a.getBalance("u1")).toBe(0);
  });

  it("a ticket won while a purchase waits to close it stays won", async () => {
    const storage = await openInstance();
    await seedRich(storage);
    await walletFor(storage).buyBossTicket("u1", { uuid: "t0", tier: "silver" });
    for (let game = 0; game < 2; game += 1) await storage.changeBossTicket("u1", "t0", (ticket) => startBossTicket(ticket, 0));

    await admin.query("BEGIN");
    await admin.query("UPDATE boss_tickets SET status = 'won', settled_at = 5 WHERE id = 't0'");
    const bought = walletFor(storage).buyBossTicket("u1", { uuid: "t1", tier: "silver" });
    // Until the purchase has come to the row that is held here.
    await vi.waitFor(async () => expect((await admin.query("SELECT 1 FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE NOT l.granted AND a.query LIKE '%boss_tickets%'")).rowCount).toBeGreaterThan(0), 20_000);
    await admin.query("COMMIT");

    expect(await bought).toMatchObject({ status: "paid" });
    expect(await tickets()).toEqual([{ id: "t0", status: "won", starts: 2 }, { id: "t1", status: "open", starts: 0 }]);
  });

  it("a boss ticket and the deletion of its account at once end with neither the account nor a trace of it", async () => {
    const [a, b] = [await openInstance(), await openInstance()];
    for (let round = 0; round < 10; round += 1) {
      await seedRich(a);
      await walletFor(a).buyBossTicket("u1", { uuid: "t", tier: "silver" });
      const [deleted] = await Promise.allSettled([
        a.hardDeleteUser("u1"),
        b.changeBossTicket("u1", "t", (ticket) => startBossTicket(ticket, NOW)),
        b.changeBossTicket("u1", "t", (ticket) => startBossTicket(ticket, NOW)),
        walletFor(b).buyBossTicket("u1", { uuid: "t2", tier: "silver" })
      ]);
      expect(deleted).toEqual({ status: "fulfilled", value: "deleted" });
      expect((await admin.query("SELECT user_id FROM boss_tickets UNION ALL SELECT user_id FROM store_spends UNION ALL SELECT user_id FROM coin_ledger")).rowCount).toBe(0);
    }
  });

  it("a spend and the deletion of its account at once end with neither the account nor a trace of it", async () => {
    const [a, b] = [await openInstance(), await openInstance()];
    for (let round = 0; round < 10; round += 1) {
      await seedUser(a, "u1");
      const [deleted] = await Promise.allSettled([a.hardDeleteUser("u1"), ...[1, 2, 3].map((n) => walletFor(b).spend("u1", gift(n)))]);
      expect(deleted).toEqual({ status: "fulfilled", value: "deleted" });
      expect((await admin.query("SELECT user_id FROM store_spends UNION ALL SELECT user_id FROM coin_ledger")).rowCount).toBe(0);
    }
  });

  describe("the whole collection of a season", () => {
    const RICH = 2_000_000;
    const FULL: Readonly<Record<string, number>> = Object.fromEntries(STORE_CATALOG.filter(({ season }) => season === "winter").map(({ id, price }) => [id, price]));
    const [BACK, FRAME] = SEASON_SETS.winter as [string, string, string, string];

    async function openStores(balance = RICH): Promise<[StoreService, StoreService]> {
      const [a, b] = [await openInstance(), await openInstance()];
      await seedUser(a, "u1"); // 5000
      await walletFor(a).adminAdjust("u1", "topup", balance - 5_000);
      return [storeOf(a), storeOf(b)];
    }
    const storeOf = (storage: PostgresStorage) => new StoreService(walletFor(storage), { isSeasonOpen: () => true });
    const buyAll = (store: StoreService, price = 855_000) => store.purchaseSet("u1", "winter", price, NOW);
    const balanceOf = async () => (await admin.query<{ balance: number }>("SELECT balance FROM coin_balances")).rows[0]!.balance;
    const paid = async (): Promise<Record<string, number>> =>
      Object.fromEntries((await admin.query<{ ref: string; delta: number }>("SELECT ref, delta FROM coin_ledger WHERE reason = 'store_purchase'")).rows.map(({ ref, delta }) => [ref, -delta]));
    const sumOf = (prices: Readonly<Record<string, number>>) => Object.values(prices).reduce((sum, price) => sum + price, 0);

    it("asked for many times at once, on two instances, takes 855,000 once, and everyone hears that it is owned", async () => {
      // Just enough for one: who comes second must not hear that the coins are short.
      const stores = await openStores(855_000);
      const answers = await Promise.all(Array.from({ length: 12 }, (_unused, n) => buyAll(stores[n % 2]!)));

      expect(answers.every((answer) => answer.ok && answer.balance === 0)).toBe(true);
      expect(answers.filter((answer) => answer.ok && !answer.alreadyOwned)).toHaveLength(1);
      expect([await balanceOf(), sumOf(await paid()), Object.keys(await paid()).length]).toEqual([0, 855_000, 4]);
    });

    it("at once with one of its goods: whoever is first is paid as its button said, and the other takes nothing", async () => {
      const [a, b] = await openStores();
      for (let round = 0; round < 24; round += 1) {
        const id = SEASON_SETS.winter[round % 4]!;
        const [all, one] = await Promise.all(round % 8 < 4 ? [buyAll(a), b.purchase("u1", id, NOW)] : [b.purchase("u1", id, NOW), buyAll(a)].reverse());

        const now = await paid();
        expect(await balanceOf()).toBe(RICH - sumOf(now));
        if (all!.ok) {
          expect(one).toMatchObject({ ok: true, alreadyOwned: true });
          expect([sumOf(now), Object.keys(now).length]).toEqual([855_000, 4]);
        } else {
          expect(all).toEqual({ ok: false, reason: "changed" });
          expect(one).toMatchObject({ ok: true, alreadyOwned: false });
          expect(now).toEqual({ [id]: FULL[id] });
        }
        await admin.query("DELETE FROM coin_ledger WHERE reason = 'store_purchase'");
        await admin.query("UPDATE coin_balances SET balance = $1", [RICH]);
      }
    });

    it("waits for a good that is being bought, and then takes nothing", async () => {
      const [store] = await openStores();
      // Another server has taken the coins for the back and has not finished.
      await admin.query("BEGIN");
      await admin.query("UPDATE coin_balances SET balance = balance - 250000");
      await admin.query("INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) VALUES ('rival', 'u1', -250000, 'store_purchase', $1, 1)", [BACK]);
      const all = buyAll(store);
      await vi.waitFor(async () => expect((await admin.query("SELECT 1 FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE NOT l.granted AND a.query LIKE '%coin_balances%'")).rowCount).toBeGreaterThan(0), 20_000);
      await admin.query("COMMIT");

      expect(await all).toEqual({ ok: false, reason: "changed" });
      expect([await balanceOf(), await paid()]).toEqual([RICH - 250_000, { [BACK]: 250_000 }]);
    });

    it("the rest of it at once with one of the rest never takes a price twice", async () => {
      const [a, b] = await openStores();
      await a.purchase("u1", FRAME, NOW);
      const [rest, one] = await Promise.all([buyAll(a, 650_000), b.purchase("u1", BACK, NOW)]);
      expect(one).toMatchObject({ ok: true });
      expect(await paid()).toEqual(rest.ok ? FULL : { [FRAME]: 300_000, [BACK]: 250_000 });
      expect(await balanceOf()).toBe(RICH - sumOf(await paid()));
    });

    it("a connection that dies at the third good leaves none of them and every coin", async () => {
      await openStores();
      const pool = openPool({ connectionString: withSearchPath(postgresUrl!, schemaName) });
      // The server logs such an error and goes on (`uncaughtException` in index.ts); a test would end with it.
      pool.on("connect", (client) => client.on("error", () => undefined));
      const storage = await PostgresStorage.fromPool(pool);
      instances.push(storage);
      const store = storeOf(storage);
      await admin.query(`CREATE FUNCTION die() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_terminate_backend(pg_backend_pid()); RETURN NEW; END $$`);
      await admin.query(`CREATE TRIGGER die BEFORE INSERT ON coin_ledger FOR EACH ROW WHEN (NEW.ref = 'emblem.snowflake') EXECUTE FUNCTION die()`);
      await expect(buyAll(store)).rejects.toThrow();
      expect([await balanceOf(), await paid()]).toEqual([RICH, {}]);

      await admin.query("DROP TRIGGER die ON coin_ledger");
      expect(await buyAll(store)).toEqual({ ok: true, alreadyOwned: false, balance: RICH - 855_000 });
    });
  });

  /**
   * Domino Slots. Atšķirībā no visa pārējā šajā failā, grieziens ir DIVAS naudas
   * kustības vienā transakcijā (likme + izmaksa) plus audita rinda, tāpēc šeit tiek
   * pierādīts arī tas, ka konkurence nekad neatstāj paņemtu likmi bez izmaksas.
   */
  const spin = (
    wallet: WalletService,
    overrides: Partial<Parameters<WalletService["settleSlotSpin"]>[0]> = {}
  ) =>
    wallet.settleSlotSpin({
      userId: "u1",
      spinId: "spin-1",
      lineBet: 20,
      totalBet: 220,
      payout: 0,
      gridJson: '["WILD"]',
      winsJson: "[]",
      mathVersion: "domino-slots-math-v3",
      ...overrides
    });

  /** Skaita `slot_spins` rindas — dubulta-norēķina pārbaudei. */
  async function spinRowCount(userId: string, spinId: string): Promise<number> {
    const result = await admin.query<{ count: string }>(
      `SELECT count(*)::int AS count FROM slot_spins WHERE user_id = $1 AND spin_id = $2`,
      [userId, spinId]
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  it("never overdrafts under many concurrent distinct-spinId slot bets", async () => {
    const storage = await openInstance();
    const wallet = walletFor(storage);
    await seedUser(storage, "u1"); // 5000

    // 40 vienlaicīgi zaudējoši griezieni pa 220 (kopā 8800 > 5000).
    const results = await Promise.all(
      Array.from({ length: 40 }, (_unused, i) => spin(wallet, { spinId: `s-${i}` }))
    );
    const settled = results.filter((r) => r.ok).length;

    expect(settled).toBe(22); // tieši floor(5000/220)
    expect(await storage.getBalance("u1")).toBe(5000 - 22 * 220); // 160, nekad negatīva
  });

  it("settles the same spinId exactly once under concurrency (single instance)", async () => {
    const storage = await openInstance();
    const wallet = walletFor(storage);
    await seedUser(storage, "u1"); // 5000

    const results = await Promise.allSettled(
      Array.from({ length: 16 }, () => spin(wallet, { payout: 500 }))
    );
    // Neviena unique-violation avārija — FOR UPDATE serializē.
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await storage.getBalance("u1")).toBe(5000 - 220 + 500); // 5280
    expect(await spinRowCount("u1", "spin-1")).toBe(1);
    expect(await ledgerRowCount("u1", "slot_bet", "spin-1")).toBe(1);
    expect(await ledgerRowCount("u1", "slot_payout", "spin-1")).toBe(1);
  });

  it("settles the same spinId once across TWO instances (the realistic client retry)", async () => {
    const a = await openInstance();
    const b = await openInstance();
    await seedUser(a, "u1"); // 5000

    const results = await Promise.allSettled([
      ...Array.from({ length: 8 }, () => spin(walletFor(a), { payout: 500 })),
      ...Array.from({ length: 8 }, () => spin(walletFor(b), { payout: 500 }))
    ]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await a.getBalance("u1")).toBe(5280);
    expect(await spinRowCount("u1", "spin-1")).toBe(1);
    expect(await ledgerRowCount("u1", "slot_bet", "spin-1")).toBe(1);
    expect(await ledgerRowCount("u1", "slot_payout", "spin-1")).toBe(1);
  });

  it("never leaves a bet taken without its payout (atomicity across instances)", async () => {
    const a = await openInstance();
    const b = await openInstance();
    await seedUser(a, "u1"); // 5000

    // 30 atšķirīgi UZVAROŠI griezieni, sadalīti starp divām instancēm. Katrs, kas
    // norēķinājās, MUZ būt ierakstījis ABAS kustības — bilancei jāsakrīt precīzi.
    const results = await Promise.all(
      Array.from({ length: 30 }, (_unused, i) =>
        spin(walletFor(i % 2 === 0 ? a : b), { spinId: `w-${i}`, payout: 300 })
      )
    );
    const settled = results.filter((r) => r.ok).length;
    expect(settled).toBe(30); // 220 - 300 = neto +80 katrs, tāpēc nekad nepietrūkst
    expect(await a.getBalance("u1")).toBe(5000 + 30 * (300 - 220)); // 7400

    const bets = await admin.query<{ total: string }>(
      `SELECT COALESCE(SUM(delta), 0)::int AS total FROM coin_ledger
         WHERE user_id = 'u1' AND reason = 'slot_bet'`
    );
    const payouts = await admin.query<{ total: string }>(
      `SELECT COALESCE(SUM(delta), 0)::int AS total FROM coin_ledger
         WHERE user_id = 'u1' AND reason = 'slot_payout'`
    );
    expect(Number(bets.rows[0]?.total)).toBe(-30 * 220);
    expect(Number(payouts.rows[0]?.total)).toBe(30 * 300);
  });
});
