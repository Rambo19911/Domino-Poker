import { createHash } from "node:crypto";

import { cup } from "@domino-poker/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { entryRef, prizeRef } from "../../src/cup/cupLedger.js";
import { CupService } from "../../src/cup/CupService.js";
import type { CupStore } from "../../src/cup/CupStore.js";
import { WAKE_INTERVAL_MS } from "../../src/cup/mountCup.js";
import { settleCup } from "../../src/cup/settleCup.js";
import { publicKeyOf } from "./keys.js";
import { describeIfPostgres } from "./pgSchema.js";
import { Crash, CUP_ID, FEE, nameOf, PlayWorld, START, type LedgerDbRow } from "./playWorld.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * A cup's money, against real PostgreSQL and the real wallet: a finished cup
 * pays its four finalists and a cancelled cup returns every fee, once each,
 * whatever fails, dies or races on the way. The cups are brought to the end of
 * their final (or to their cancelling) by the store's own transitions; from
 * there on everything is done by the wake loop, as in the server.
 */

const SEED = Uint8Array.from({ length: 32 }, (_unused, index) => (index * 29 + 3) & 0xff);
const SEED_HEX = Buffer.from(SEED).toString("hex");
const COMMITMENT = createHash("sha256").update(SEED).digest("hex");
const NEXT_CUP = "cup-2026-W52";
/** Nine played and two did not check in: eleven fees, so the pool is the guarantee and eleven fees. */
const POOL = cup.CUP_CONFIG.guarantee + 11 * FEE;
const PRIZES = [210_000, 105_000, 63_000, 42_000];

const fee = (userId: string, attempt = 1): LedgerDbRow => ({ user_id: userId, reason: "cup_entry", ref: entryRef(CUP_ID, attempt), delta: -FEE });
const refund = (userId: string, attempt = 1): LedgerDbRow => ({ user_id: userId, reason: "cup_refund", ref: entryRef(CUP_ID, attempt), delta: FEE });
const prize = (userId: string, amount: number): LedgerDbRow => ({ user_id: userId, reason: "cup_prize", ref: prizeRef(CUP_ID), delta: amount });
const sorted = (rows: readonly LedgerDbRow[]): LedgerDbRow[] =>
  [...rows].sort((a, b) => `${a.user_id} ${a.ref} ${a.reason}`.localeCompare(`${b.user_id} ${b.ref} ${b.reason}`, "en"));
const sum = (rows: readonly LedgerDbRow[], ...reasons: string[]): number => rows.filter((row) => reasons.includes(row.reason)).reduce((total, row) => total + row.delta, 0);

describeIfPostgres("Weekly Cup: a cup's money is settled once (real PostgreSQL)", () => {
  let world: PlayWorld;

  beforeEach(async () => {
    expect(POOL).toBe(420_000);
    world = await PlayWorld.open({ seed: SEED });
  });

  afterEach(async () => {
    expect(world.wakeFailures).toEqual([]);
    await world.close();
  });

  /** One turn of the wake loop, and whatever it asked for after it. */
  const wake = (): Promise<void> => world.advanceTo(world.clock.now() + WAKE_INTERVAL_MS);
  const everyone = async (): Promise<string[]> => (await world.entries()).map((row) => row.user_id);

  /** What a paid cup of nine and two no-shows must hold, whatever happened on the way. */
  async function expectPaid(finalists: readonly string[]): Promise<void> {
    expect(await world.cup()).toMatchObject({ state: "paid", rev: 5, cancel_reason: null });
    const all = await everyone();
    const ledger = await world.ledger();
    expect(ledger).toEqual(sorted([...all.map((userId) => fee(userId)), ...finalists.map((userId, index) => prize(userId, PRIZES[index]!))]));
    // "Nauda": the prizes are the pool, and the fees are one for every entry the cup holds.
    expect(sum(ledger, "cup_prize")).toBe(POOL);
    expect(sum(ledger, "cup_entry", "cup_refund")).toBe(-FEE * 11);
    expect(await world.prizes()).toEqual(Object.fromEntries(finalists.map((userId, index) => [userId, PRIZES[index]])));
    expect(await world.balances(finalists)).toEqual(PRIZES);
    const others = all.filter((userId) => !finalists.includes(userId));
    expect(await world.balances(others)).toEqual(others.map(() => 0));
  }

  /** What a refunded cup must hold: every fee back, once. */
  async function expectRefunded(rev = 3): Promise<void> {
    expect(await world.cup()).toMatchObject({ state: "refunded", rev, cancel_reason: "below_min_field" });
    const all = await everyone();
    const ledger = await world.ledger();
    expect(ledger).toEqual(sorted(all.flatMap((userId) => [fee(userId), refund(userId)])));
    expect(sum(ledger, "cup_entry", "cup_refund")).toBe(0);
    expect(await world.balances(all)).toEqual(all.map(() => FEE));
    expect(await world.prizes()).toEqual({});
  }

  it("a finished cup is paid by the next turn of the loop: the pool of every fee the cup holds, no-shows' included, split among its four finalists", async () => {
    const finalists = await world.finishedCup(9, 2);
    expect(await world.cup()).toMatchObject({ state: "finished", rev: 4 });
    expect(await world.feesHeld()).toBe(11 * FEE);

    await wake();

    await expectPaid(finalists);
    expect(world.lines).toEqual([expect.stringMatching(/^\[cup\] cup-2026-W51: paid, a pool of 420000 to its four finalists \(\d+ ms\)$/u)]);
    expect(world.settlementWrites).toEqual([...finalists.map((userId) => `creditCupPrize ${userId}`), "paid"]);

    // Nothing more is due for a paid cup: the loop turns, and nothing is written or said.
    await world.advanceTo(world.clock.now() + 10 * WAKE_INTERVAL_MS);
    await expectPaid(finalists);
    expect(world.lines).toHaveLength(1);
    expect(world.settlementWrites).toHaveLength(5);
  });

  it("a cancelled cup is refunded by the next turn of the loop: every fee goes back, to who checked in and to who did not", async () => {
    const { present, absent } = await world.cancelledCup(8, 2);
    expect(await world.cup()).toMatchObject({ state: "cancelled", rev: 2 });
    expect(await world.balances([...present, ...absent])).toEqual(Array.from({ length: 10 }, () => 0));

    await wake();

    await expectRefunded();
    expect(world.lines).toEqual([expect.stringMatching(/^\[cup\] cup-2026-W51: refunded, every fee is returned \(\d+ ms\)$/u)]);
    expect(world.settlementWrites).toEqual([...[...present, ...absent].map((userId) => `refundCupEntry ${userId}`), "refunded"]);

    await world.advanceTo(world.clock.now() + 10 * WAKE_INTERVAL_MS);
    await expectRefunded();
    expect(world.lines).toHaveLength(1);
  });

  it("a cup cancelled after it began, as a later slice will cancel one, returns the fee of who plays, who is out and who withdrew late alike", async () => {
    const finalists = await world.finishedCup(9, 2);
    // What a cancel in the middle of a cup would leave: entries in every state a played cup has, and one attempt withdrawn and returned already.
    await world.rows(`UPDATE cup_entries SET state = 'playing', final_place = NULL WHERE cup_id = $1 AND user_id = $2`, [CUP_ID, finalists[0]]);
    await world.rows(`UPDATE cups SET state = 'cancelled', cancel_reason = 'below_min_field', rev = rev + 1 WHERE id = $1`, [CUP_ID]);
    await world.rows(`UPDATE cup_entries SET attempt = 2 WHERE cup_id = $1 AND user_id = 'c009'`, [CUP_ID]);
    await world.wallet.refundCupEntry("c009", entryRef(CUP_ID, 1), FEE);
    await world.wallet.debitCupEntry("c009", entryRef(CUP_ID, 2), FEE);
    expect(new Set((await world.entries()).map((row) => row.state))).toEqual(new Set(["playing", "finalist", "eliminated", "no_show"]));

    await wake();

    expect(await world.cup()).toMatchObject({ state: "refunded", rev: 6 });
    const all = await everyone();
    expect(await world.ledger()).toEqual(sorted([...all.flatMap((userId) => [fee(userId), refund(userId)]), fee("c009", 2), refund("c009", 2)]));
    expect(await world.balances(all)).toEqual(all.map(() => FEE));
    expect(world.lines).toEqual([expect.stringMatching(/refunded, every fee is returned/u)]);
  });

  it("a prize the ledger refuses is tried again by the next turn: the others are paid meanwhile, the cup waits, and the log names the cup and the kind of failure only", async () => {
    const finalists = await world.finishedCup(9, 2);
    let down = true;
    world.moneyFault = (method, userId) => method === "creditCupPrize" && userId === finalists[1] && down;

    await wake();
    await wake();

    expect(await world.cup()).toMatchObject({ state: "finished", rev: 4 });
    expect(await world.balances(finalists)).toEqual([PRIZES[0], 0, PRIZES[2], PRIZES[3]]);
    expect(await world.prizes()).toEqual({});
    expect(world.faults).toBe(2);
    expect(world.lines).toEqual([
      `[cup] ${CUP_ID}: 1 of 4 prizes not paid (Error 57P01); the next turn tries again`,
      `[cup] ${CUP_ID}: 1 of 1 prizes not paid (Error 57P01); the next turn tries again`
    ]);

    down = false;
    await wake();

    await expectPaid(finalists);
    expect(world.lines).toHaveLength(3);
    expect(world.lines[2]).toMatch(/paid, a pool of 420000/u);
    // No line says who, how much, or what the failure carried; and none holds the seed.
    const said = world.lines.join("\n");
    for (const secret of [...(await everyone()), "SECRET", SEED_HEX, String(PRIZES[1])]) {
      expect(said).not.toContain(secret);
    }
  });

  it("each finalist is told what they have now, as soon as their own prize is in the ledger, and nobody else is", async () => {
    const finalists = await world.finishedCup(9, 2);
    await world.wallet.adminAdjust(finalists[0]!, "earned-elsewhere", 700);
    let down = true;
    world.moneyFault = (method, userId) => method === "creditCupPrize" && userId === finalists[1] && down;

    await wake();

    const [first, second, third, fourth] = finalists.map((userId, index) => [userId, PRIZES[index]! + (index === 0 ? 700 : 0)]);
    expect(world.told).toEqual([first, third, fourth]);

    down = false;
    await wake();
    await wake();

    expect(world.told).toEqual([first, third, fourth, second]);
  });

  it("refunds the ledger refuses are tried again by the next turn, each failure kind said once, and nobody gets a fee back twice", async () => {
    const { present } = await world.cancelledCup(8, 2);
    let down = true;
    world.moneyFault = (method, userId) => method === "refundCupEntry" && (userId === present[0] || userId === present[5]) && down;

    await wake();

    expect(await world.cup()).toMatchObject({ state: "cancelled", rev: 2 });
    expect(await world.feesHeld()).toBe(2 * FEE);
    expect(world.lines).toEqual([`[cup] ${CUP_ID}: 2 of 10 fees not returned (Error 57P01); the next turn tries again`]);

    down = false;
    await wake();

    await expectRefunded();
    expect(world.lines[1]).toMatch(/refunded, every fee is returned/u);
    expect(world.lines.join("\n")).not.toContain(present[0]);
  });

  it("a turn whose writes did not all succeed hands back what it set out to pay, and the cup is not closed by it", async () => {
    const finalists = await world.finishedCup(9, 2);
    const money = {
      creditCupPrize: (userId: string, ref: string, amount: number): Promise<number> =>
        userId === finalists[3] ? Promise.reject(new Error("the ledger is away")) : world.wallet.creditCupPrize(userId, ref, amount),
      refundCupEntry: (userId: string, ref: string, amount: number): Promise<number> => world.wallet.refundCupEntry(userId, ref, amount)
    };

    const turn = await settleCup({ store: world.store.play, money, log: () => undefined }, { cupId: CUP_ID, rev: 4 });

    expect(turn).toEqual({ kind: "pay", prizes: finalists.map((userId, index) => ({ userId, place: index + 1, amount: PRIZES[index] })) });
    expect(await world.cup()).toMatchObject({ state: "finished", rev: 4 });
    expect((await world.ledger()).filter((row) => row.reason === "cup_prize").map((row) => row.user_id).sort()).toEqual(finalists.slice(0, 3).sort());
    await wake();
    await expectPaid(finalists);
  });

  it("the last step fails after every prize is paid: the cup stays finished, and the next turn finds the prizes there and closes it", async () => {
    const finalists = await world.finishedCup(9, 2);
    let calls = 0;
    // The first reading goes through; the second, which would close the cup, fails once.
    world.fault = (method) => method === "settle" && (calls += 1) === 2;

    await wake();

    expect(await world.cup()).toMatchObject({ state: "finished", rev: 4 });
    expect(await world.balances(finalists)).toEqual(PRIZES);
    expect(world.wakeFailures).toHaveLength(1);
    world.wakeFailures.length = 0;

    await wake();

    await expectPaid(finalists);
    expect(world.settlementWrites).toEqual([...finalists.map((userId) => `creditCupPrize ${userId}`), "paid"]);
  });

  it("a server that dies after any write of a payout: the one that starts after it ends in the same rows, and pays nobody twice", async () => {
    const finalists = await world.finishedCup(9, 2);
    const seen: string[] = [];

    for (let writes = 0; writes <= 5; writes += 1) {
      await world.rows(`DELETE FROM coin_ledger WHERE reason = 'cup_prize'`);
      await world.rows(`UPDATE cup_entries SET prize = NULL WHERE cup_id = $1`, [CUP_ID]);
      await world.rows(`UPDATE cups SET state = 'finished', rev = 4 WHERE id = $1`, [CUP_ID]);
      await world.rows(`UPDATE coin_balances SET balance = 0`);
      world.lines.length = 0;

      world.dieAfter(writes);
      await wake();
      await wake();

      expect(world.settlementWrites).toHaveLength(writes);
      expect(world.wakeFailures.length).toBeGreaterThan(0);
      expect(world.wakeFailures.every((error) => error instanceof Crash)).toBe(true);
      world.wakeFailures.length = 0;
      const dead = { state: (await world.cup()).state, prizes: sum(await world.ledger(), "cup_prize") };
      seen.push(`${writes} -> ${dead.state}, ${(await world.ledger()).filter((row) => row.reason === "cup_prize").length} prizes`);

      await world.restart();

      await expectPaid(finalists);
      // A second turn, and a second process beside it, find nothing more to do.
      await wake();
      const beside = world.anotherStore().play;
      expect(await settleCup({ store: beside, money: world.wallet, log: () => undefined }, { cupId: CUP_ID, rev: 4 })).toBeUndefined();
      expect(await settleCup({ store: beside, money: world.wallet, log: () => undefined }, { cupId: CUP_ID, rev: 5 })).toBeUndefined();
      await expectPaid(finalists);
    }

    expect(seen).toEqual(["0 -> finished, 0 prizes", "1 -> finished, 1 prizes", "2 -> finished, 2 prizes", "3 -> finished, 3 prizes", "4 -> finished, 4 prizes", "5 -> paid, 4 prizes"]);
  }, 60_000);

  it("a server that dies after any write of a refund: the one that starts after it ends in the same rows, and returns no fee twice", async () => {
    await world.cancelledCup(8, 2);
    const seen: string[] = [];

    for (let writes = 0; writes <= 11; writes += 1) {
      await world.rows(`DELETE FROM coin_ledger WHERE reason = 'cup_refund'`);
      await world.rows(`UPDATE cups SET state = 'cancelled', rev = 2 WHERE id = $1`, [CUP_ID]);
      await world.rows(`UPDATE coin_balances SET balance = 0`);

      world.dieAfter(writes);
      await wake();
      await wake();

      expect(world.settlementWrites).toHaveLength(writes);
      world.wakeFailures.length = 0;
      seen.push(`${(await world.cup()).state} ${(await world.feesHeld()) / FEE}`);

      await world.restart();

      await expectRefunded();
      await wake();
      await expectRefunded();
    }

    expect(seen).toEqual([...[10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map((held) => `cancelled ${held}`), "refunded 0"]);
  }, 60_000);

  it("two processes that pay the same cup at the same time: every prize is in the ledger once, and one of them closes the cup", async () => {
    const finalists = await world.finishedCup(9, 2);
    const lines: string[] = [];
    const process = (): Parameters<typeof settleCup>[0] => ({ store: world.anotherStore().play, money: world.wallet, log: (line) => lines.push(line) });

    const results = await Promise.all([settleCup(process(), { cupId: CUP_ID, rev: 4 }), settleCup(process(), { cupId: CUP_ID, rev: 4 }), settleCup(process(), { cupId: CUP_ID, rev: 4 })]);

    expect(results.filter((result) => result?.kind === "paid")).toHaveLength(1);
    expect(results.filter((result) => result !== undefined)).toHaveLength(1);
    expect(lines).toEqual([]);
    await expectPaid(finalists);
  });

  it("two processes that refund the same cup at the same time: every fee goes back once", async () => {
    await world.cancelledCup(8, 2);
    const process = (): Parameters<typeof settleCup>[0] => ({ store: world.anotherStore().play, money: world.wallet, log: () => undefined });

    const results = await Promise.all([settleCup(process(), { cupId: CUP_ID, rev: 2 }), settleCup(process(), { cupId: CUP_ID, rev: 2 })]);

    expect(results.filter((result) => result !== undefined)).toEqual([{ kind: "refunded" }]);
    await expectRefunded();
  });

  it("another process pays the cup while this one is about to: this one writes nothing more and says nothing", async () => {
    const finalists = await world.finishedCup(9, 2);
    let raced = false;
    world.before = async (method) => {
      if (method === "settle" && !raced) {
        raced = true;
        await settleCup({ store: world.anotherStore().play, money: world.wallet, log: () => undefined }, { cupId: CUP_ID, rev: 4 });
      }
    };

    await wake();

    expect(raced).toBe(true);
    await expectPaid(finalists);
    expect(world.lines).toEqual([]);
    expect(world.settlementWrites).toEqual([]);
  });

  it.each<[string, () => Promise<unknown>, string]>([
    [
      "a fee that is in the ledger for nobody's entry",
      async () => {
        await world.addAccounts(1, "x");
        await world.wallet.debitCupEntry("x001", entryRef(CUP_ID, 1), FEE);
      },
      "the cup holds 240000 in fees, and 11 entries at 20000 are 220000"
    ],
    ["a fee that is missing from the ledger", () => world.rows(`DELETE FROM coin_ledger WHERE user_id = 'r001' AND reason = 'cup_entry'`), "the cup holds 200000 in fees, and 11 entries at 20000 are 220000"],
    ["a prize in the ledger for someone who is not a finalist", () => world.wallet.creditCupPrize("r001", prizeRef(CUP_ID), 5), "the ledger holds prizes of 5 for the cup, in 1 row; the pool of 420000 is split 210000, 105000, 63000, 42000"],
    ["two finalists with the same place", () => world.rows(`UPDATE cup_entries SET final_place = 1 WHERE cup_id = $1 AND final_place = 2`, [CUP_ID]), "the finalists hold the places 1,1,3,4, not 1,2,3,4"]
  ])("%s stops the cup, loudly and once: it stays finished, no prize is paid, and the loop leaves it alone", async (_what, spoil, problem) => {
    await world.finishedCup(9, 2);
    await spoil();
    const before = { ledger: await world.ledger(), cup: await world.cup() };

    await world.advanceTo(world.clock.now() + 10 * WAKE_INTERVAL_MS);

    expect(world.lines).toEqual([`[cup] ${CUP_ID}: STOPPED, its money is not settled: ${problem}. The cup stays as it is until someone has looked.`]);
    expect({ ledger: await world.ledger(), cup: await world.cup() }).toEqual(before);
    expect(before.cup).toMatchObject({ state: "finished", rev: 4 });
    expect(await world.prizes()).toEqual({});
    expect(world.settlementWrites).toEqual([]);
  });

  it("a prize in the ledger of a cancelled cup stops it before any fee is returned", async () => {
    const { present } = await world.cancelledCup(8, 2);
    await world.wallet.creditCupPrize(present[0]!, prizeRef(CUP_ID), 7);

    await world.advanceTo(world.clock.now() + 5 * WAKE_INTERVAL_MS);

    expect(world.lines).toEqual([`[cup] ${CUP_ID}: STOPPED, its money is not settled: the ledger holds 1 prize of the cancelled cup. The cup stays as it is until someone has looked.`]);
    expect(await world.cup()).toMatchObject({ state: "cancelled", rev: 2 });
    expect(await world.feesHeld()).toBe(10 * FEE);
  });

  it("a stopped cup stays stopped after a restart, said once by the new server; once someone has looked and lifted the stop, it is paid", async () => {
    const finalists = await world.finishedCup(9, 2);
    await world.rows(`UPDATE cup_entries SET final_place = 1 WHERE cup_id = $1 AND final_place = 2`, [CUP_ID]);
    await wake();
    expect(world.lines).toHaveLength(1);

    await world.rows(`UPDATE cup_entries SET final_place = 2 WHERE cup_id = $1 AND user_id = $2`, [CUP_ID, finalists[1]]);
    await world.advanceTo(world.clock.now() + 5 * WAKE_INTERVAL_MS);
    expect(await world.cup()).toMatchObject({ state: "finished" });

    await world.restart();
    await world.advanceTo(world.clock.now() + 5 * WAKE_INTERVAL_MS);
    expect(await world.cup()).toMatchObject({ state: "finished" });
    expect(await world.balances(finalists)).toEqual([0, 0, 0, 0]);
    expect(world.lines.slice(1)).toEqual([`[cup] ${CUP_ID}: STOPPED earlier, its numbers did not match. Nothing is done with it until someone has looked.`]);

    // What an admin's resume will do (slice 6): the stop is lifted, and the next pass looks at the numbers again.
    await world.rows(`UPDATE cups SET halted = NULL WHERE id = $1`, [CUP_ID]);
    await world.restart();

    await expectPaid(finalists);
  });

  it("a stop lifted while the server runs is seen by its next pass: the numbers are looked at again, without a restart", async () => {
    const finalists = await world.finishedCup(9, 2);
    await world.rows(`UPDATE cup_entries SET final_place = 1 WHERE cup_id = $1 AND final_place = 2`, [CUP_ID]);
    await wake();
    await world.rows(`UPDATE cup_entries SET final_place = 2 WHERE cup_id = $1 AND user_id = $2`, [CUP_ID, finalists[1]]);
    await wake();
    expect(await world.cup()).toMatchObject({ state: "finished" });

    await world.rows(`UPDATE cups SET halted = NULL WHERE id = $1`, [CUP_ID]);
    await wake();

    await expectPaid(finalists);
  });

  it("a registration that stopped half way holds a fee in a finished cup: registration returns it in the same turn, and the cup is paid from the fees of who was in it", async () => {
    const finalists = await world.finishedCup(9, 2);
    // The account's fee was taken as the cup began, and its registration never finished.
    await world.rows(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ('late', 'Name of late', 'late', 'scrypt$fake', 'avatar-01', 1, 1)`);
    await world.rows(`INSERT INTO cup_entries (cup_id, user_id, attempt, state) VALUES ($1, 'late', 1, 'pending')`, [CUP_ID]);
    await world.payFees(["late"]);

    await wake();

    expect(await world.cup()).toMatchObject({ state: "paid", rev: 5 });
    expect((await world.entries()).find((row) => row.user_id === "late")?.state).toBe("withdrawn");
    expect(await world.balances(["late", ...finalists])).toEqual([FEE, ...PRIZES]);
    const ledger = await world.ledger();
    expect(sum(ledger, "cup_prize")).toBe(POOL);
    expect(sum(ledger, "cup_entry", "cup_refund")).toBe(-11 * FEE);
  });

  it("while registration cannot return such a fee the cup waits and says so, and no prize is paid from a pool that is not certain", async () => {
    const finalists = await world.finishedCup(9, 2);
    await world.rows(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ('late', 'Name of late', 'late', 'scrypt$fake', 'avatar-01', 1, 1)`);
    await world.rows(`INSERT INTO cup_entries (cup_id, user_id, attempt, state) VALUES ($1, 'late', 1, 'pending')`, [CUP_ID]);
    await world.payFees(["late"]);
    let down = true;
    world.fault = (method) => method === "unsettled" && down;

    await wake();

    expect(await world.cup()).toMatchObject({ state: "finished", rev: 4 });
    expect(await world.balances(finalists)).toEqual([0, 0, 0, 0]);
    expect(world.lines).toEqual([`[cup] ${CUP_ID}: not paid yet, fees held by registrations that stopped half way: 1 (pass 1)`]);
    expect(world.wakeFailures).toHaveLength(1);

    // It is said again at the 2nd, 4th, 8th... pass that finds it waiting: seen while it lasts, without a line every pass.
    for (let pass = 2; pass <= 5; pass += 1) await wake();
    expect(world.lines.map((line) => /\(pass (\d+)\)$/u.exec(line)?.[1])).toEqual(["1", "2", "4"]);
    world.wakeFailures.length = 0;

    down = false;
    await wake();

    expect(await world.cup()).toMatchObject({ state: "paid" });
    expect(await world.balances(["late", ...finalists])).toEqual([FEE, ...PRIZES]);
  });

  // ---- what everyone is told ----

  /** The current cup once this week's is over: next week's, open for registration, with nobody in it yet. */
  const nextCup = { id: NEXT_CUP, localStart: "2026-12-26T10:00", state: "registration", entries: 0, checkedIn: 0, prizePool: 200_000, prizes: [100_000, 50_000, 30_000, 20_000], seedCommitment: null, cancelReason: null };

  it("once a cup is paid, next week's cup is everyone's current cup and takes registrations, and the paid cup is told beside it: field, pool, the final's four places, and its seed", async () => {
    const finalists = await world.finishedCup(9, 2);
    const before = await world.service.current();
    expect(before.cup).toMatchObject({ id: CUP_ID, state: "finished", entries: 11, checkedIn: 9, prizePool: POOL, prizes: PRIZES });
    expect(before.last).toBeUndefined();

    await wake();

    // The turn that paid the cup asked for the one that created the next: it is there before anyone asks for it.
    const cups = (): Promise<unknown[]> => world.rows(`SELECT id, state FROM cups ORDER BY id`);
    expect(await cups()).toEqual([
      { id: CUP_ID, state: "paid" },
      { id: NEXT_CUP, state: "registration" }
    ]);
    const view = await world.service.current();
    expect(view.cup).toMatchObject(nextCup);
    expect(view.last).toEqual({
      id: CUP_ID,
      localStart: "2026-12-19T10:00",
      timeZone: "Europe/Riga",
      startsAt: START,
      fieldSize: 9,
      state: "paid",
      prizePool: POOL,
      places: finalists.map((userId, index) => ({ place: index + 1, publicKey: publicKeyOf(userId), name: nameOf(userId), prize: PRIZES[index] })),
      seedCommitment: COMMITMENT,
      seed: SEED_HEX
    });
    expect(view.me).toBeUndefined();
    // Anyone can check the commitment: it is SHA-256 of the seed's bytes.
    const told = view.last as cup.SettledCup;
    expect(createHash("sha256").update(Buffer.from(told.seed!, "hex")).digest("hex")).toBe(told.seedCommitment);
    expect(cup.seedCommitment(Uint8Array.from(Buffer.from(told.seed!, "hex")))).toBe(told.seedCommitment);

    // The next cup takes a registration; the one that is over takes nothing.
    const [newcomer] = await world.addAccounts(1, "n");
    expect(await world.service.register(newcomer!, CUP_ID)).toEqual({ ok: false, code: "CUP_NOT_CURRENT" });
    expect(await world.service.register(newcomer!, NEXT_CUP)).toMatchObject({
      ok: true,
      view: { cup: { id: NEXT_CUP, entries: 1, prizePool: 220_000, prizes: [110_000, 55_000, 33_000, 22_000] }, me: { entry: { state: "registered", attempt: 1 }, balance: 0 }, last: { id: CUP_ID, state: "paid" } }
    });
    expect(await cups()).toHaveLength(2);
  });

  it("what a paid cup meant to an account: a finalist's place and prize, the stage another went out in, that a third did not come; and nothing to who was not in it", async () => {
    const finalists = await world.finishedCup(9, 2);
    await wake();
    const out = (await world.entries()).find((row) => row.state === "eliminated")!;
    const [stranger] = await world.addAccounts(1, "n");

    const champion = await world.service.current(finalists[0]);
    expect(champion.me).toEqual({ entry: null, balance: PRIZES[0], actions: expect.any(Object), last: { kind: "finalist", place: 1, prize: PRIZES[0] } });
    expect(champion.me?.actions).toMatchObject({ register: { allowed: true } });
    expect((await world.service.current(finalists[3])).me?.last).toEqual({ kind: "finalist", place: 4, prize: PRIZES[3] });
    expect((await world.service.current(out.user_id)).me).toMatchObject({ entry: null, balance: 0, last: { kind: "eliminated", stage: 0 } });
    expect((await world.service.current("r001")).me).toMatchObject({ entry: null, balance: 0, last: { kind: "no_show" } });
    const outsider = await world.service.current(stranger);
    expect(outsider.me).toMatchObject({ entry: null, balance: FEE });
    expect(outsider.me).not.toHaveProperty("last");
    expect(outsider.me).not.toHaveProperty("standing");
    expect(outsider.last).toEqual(champion.last);
  });

  it("between the end of the final and the payout a finalist is told the place, the cup is told finished with the prizes of its pool, and nobody is told the seed", async () => {
    const finalists = await world.finishedCup(9, 2);
    world.moneyFault = (method) => method === "creditCupPrize";

    await wake();

    const view = await world.service.current(finalists[1]);
    expect(view.cup).toMatchObject({ id: CUP_ID, state: "finished", prizePool: POOL, prizes: PRIZES, seedCommitment: COMMITMENT });
    expect(view.me).toMatchObject({ entry: { state: "finalist" }, balance: 0, standing: { kind: "finalist", place: 2 } });
    expect(view.me).not.toHaveProperty("last");
    expect(view.last).toBeUndefined();
    expect(JSON.stringify([view, await world.service.current(), world.lines])).not.toContain(SEED_HEX);
  });

  it("an answer never tells one cup as the current cup and as the last one, wherever between the service's reads the cup is paid", async () => {
    // The cup is paid by another process right after the n-th read this answer makes, for every n there is.
    for (let after = 1; ; after += 1) {
      await world.finishedCup(9, 2);
      let reads = 0;
      const raced = new Proxy(world.store, {
        get: (target, name) => {
          const value = Reflect.get(target, name) as unknown;
          if (typeof value !== "function") {
            return value;
          }
          return async (...parts: unknown[]): Promise<unknown> => {
            const result = (await Reflect.apply(value, target, parts)) as unknown;
            reads += 1;
            if (reads === after) {
              await settleCup({ store: world.anotherStore().play, money: world.wallet, log: () => undefined }, { cupId: CUP_ID, rev: 4 });
            }
            return result;
          };
        }
      }) as CupStore;
      const service = new CupService({ store: raced, money: world.wallet, clock: world.clock.now });

      const view = await service.current();

      if (reads < after) {
        // The answer was made before the cup was paid: every place between its reads has been tried.
        expect(after).toBeGreaterThan(3);
        expect(view).toMatchObject({ cup: { id: CUP_ID, state: "finished" } });
        expect(view.last).toBeUndefined();
        break;
      }
      expect((await world.cup()).state).toBe("paid");
      // Either the answer is still of the cup before its payout, or of the next cup; the paid cup beside it or not yet.
      expect([view.cup.id, view.cup.state, view.last?.id]).toSatisfy(
        (told: unknown[]) => (told[0] === CUP_ID && told[1] === "finished" && told[2] === undefined) || (told[0] === NEXT_CUP && (told[2] === undefined || told[2] === CUP_ID))
      );
      await world.close();
      world = await PlayWorld.open({ seed: SEED });
    }
  }, 60_000);

  it("once a cancelled cup is refunded, next week's cup is current and takes registrations, and the refunded cup is told beside it with its reason and its seed; every account that held a place is told its fee came back", async () => {
    const { present, absent } = await world.cancelledCup(8, 2);
    const before = await world.service.current(present[0]);
    expect(before.cup).toMatchObject({ id: CUP_ID, state: "cancelled", cancelReason: "below_min_field", seedCommitment: COMMITMENT });
    expect(before.last).toBeUndefined();
    expect(before.me).not.toHaveProperty("last");
    expect(JSON.stringify(before)).not.toContain(SEED_HEX);

    await wake();

    const view = await world.service.current(present[0]);
    expect(view.cup).toMatchObject(nextCup);
    expect(view.last).toEqual({
      id: CUP_ID,
      localStart: "2026-12-19T10:00",
      timeZone: "Europe/Riga",
      startsAt: START,
      fieldSize: 8,
      state: "refunded",
      cancelReason: "below_min_field",
      seedCommitment: COMMITMENT,
      seed: SEED_HEX
    });
    expect(view.me).toEqual({ entry: null, balance: FEE, actions: expect.any(Object), last: { kind: "refunded", amount: FEE } });
    expect((await world.service.current(absent[1])).me?.last).toEqual({ kind: "refunded", amount: FEE });
    const [stranger] = await world.addAccounts(1, "n");
    expect((await world.service.current(stranger)).me).not.toHaveProperty("last");
    // With the fee that came back the account registers for the next cup.
    expect(await world.service.register(present[0]!, NEXT_CUP)).toMatchObject({ ok: true, view: { cup: { id: NEXT_CUP, entries: 1 }, me: { entry: { state: "registered" }, balance: 0, last: { kind: "refunded", amount: FEE } } } });
  });

  it("the cup after next becomes current in its turn: each cup that is over is told as the last one until the next is", async () => {
    await world.cancelledCup(8, 2);
    await wake();
    // Next week's cup, cancelled before its check-in ever opened, as a later slice may cancel one: it never had a seed.
    await world.rows(`UPDATE cups SET state = 'refunded', cancel_reason = 'below_min_field', rev = rev + 1 WHERE id = $1`, [NEXT_CUP]);

    await wake();

    const view = await world.service.current();
    expect(view.cup).toMatchObject({ id: "cup-2026-W53", state: "registration", localStart: "2027-01-02T10:00" });
    expect(view.last).toMatchObject({ id: NEXT_CUP, state: "refunded", fieldSize: 0, seed: null, seedCommitment: null });
  });

  it("the seed of a settled cup is the one its commitment was made of, and the settlement changed neither", async () => {
    await world.finishedCup(9, 2);
    await wake();

    const [row] = await world.rows<{ state: string; seed: string; seed_commit: string }>(`SELECT state, seed, seed_commit FROM cups WHERE id = $1`, [CUP_ID]);
    expect(row?.state).toBe("paid");
    expect(row?.seed).toBe(SEED_HEX);
    expect(row?.seed_commit).toBe(createHash("sha256").update(SEED).digest("hex"));
  });
});
