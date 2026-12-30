import { cup } from "@domino-poker/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { adminCupOverviewSchema, type AdminCupView } from "../../src/cup/cupAdminView.js";
import { donationRef } from "../../src/cup/cupLedger.js";
import { CupService } from "../../src/cup/CupService.js";
import { WAKE_INTERVAL_MS } from "../../src/cup/mountCup.js";
import { settleCup } from "../../src/cup/settleCup.js";
import { describeIfPostgres } from "./pgSchema.js";
import { Crash, CUP_ID, FEE, PlayWorld } from "./playWorld.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * The end of a cup that has donations, against real PostgreSQL and the real
 * wallet: the finalists get the guarantee, the fees and half of what was given,
 * to the coin; a cancelled cup gives every donation back whole; and every place
 * that shows the fund shows one number.
 */

const FEES = 11 * FEE;
const GIVEN = [50_000, 250_000, 1_000_000, 50_002, 2];
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

describeIfPostgres("Weekly Cup: the settlement of a cup with donations (real PostgreSQL)", () => {
  let world: PlayWorld;

  beforeEach(async () => {
    world = await PlayWorld.open();
  });

  afterEach(async () => {
    expect(world.wakeFailures).toEqual([]);
    await world.close();
  });

  const wake = (): Promise<void> => world.advanceTo(world.clock.now() + WAKE_INTERVAL_MS);

  /** One donation of each of the first `count` amounts, by accounts that have exactly that. */
  async function donate(count: number): Promise<string[]> {
    const givers: string[] = [];
    for (const [index, amount] of GIVEN.slice(0, count).entries()) {
      const [giver] = await world.addAccounts(1, `g${index}`, amount);
      expect(await world.service.donate({ userId: giver!, donationId: "gift", cupId: CUP_ID, amount: cup.donationAmount(amount) })).toEqual({ ok: true });
      givers.push(giver!);
    }
    return givers;
  }

  const ledgerSum = async (...reasons: string[]): Promise<number> =>
    Number((await world.rows<{ total: string }>(`SELECT COALESCE(SUM(delta), 0) AS total FROM coin_ledger WHERE reason = ANY($1)`, [reasons]))[0]!.total);
  const donationStates = async (): Promise<string[]> => (await world.rows<{ state: string }>(`SELECT DISTINCT state FROM cup_donations`)).map((row) => row.state);
  const adminCup = async (): Promise<AdminCupView> => adminCupOverviewSchema.parse(await world.admin.overview()).cups.find((row) => row.id === CUP_ID)!;

  /** The fund as the lobby and the admin page tell it. */
  async function expectShown(fund: number): Promise<void> {
    const { cup: lobby } = await world.service.current();
    const admin = await adminCup();
    expect([lobby.id, lobby.prizePool, sum(lobby.prizes), admin.prizePool, sum(admin.prizes)]).toEqual([CUP_ID, fund, fund, fund, fund]);
  }

  /** Everything that tells of the cup once it is paid: the wallets, the ledger, the lobby's last cup, the admin page and the list of champions. */
  async function expectPaid(finalists: readonly string[], givers: readonly string[], fund: number, given = givers.length): Promise<void> {
    expect(await world.cup()).toMatchObject({ state: "paid" });
    const balances = await world.balances(finalists);
    expect(sum(balances)).toBe(fund);
    expect(await ledgerSum("cup_prize")).toBe(fund);
    expect(await ledgerSum("cup_entry", "cup_refund")).toBe(-FEES);
    expect(sum(GIVEN.slice(0, given)) + (await ledgerSum("cup_donation", "cup_donation_refund"))).toBe(0);
    expect(await world.balances(givers)).toEqual(givers.map(() => 0));
    expect(await donationStates()).toEqual(given === 0 ? [] : ["confirmed"]);
    const { last } = await world.service.current();
    expect(last).toMatchObject({ id: CUP_ID, state: "paid", prizePool: fund, places: balances.map((prize, index) => ({ place: index + 1, prize })) });
    const admin = await adminCup();
    expect([admin.entries, admin.prizePool, ...admin.prizes]).toEqual([11, fund, ...balances]);
    expect((await world.store.live.champions(5)).map((champion) => champion.row.prize)).toEqual([balances[0]]);
  }

  it.each([0, 1, 5])("%i donations: one fund before the start, after the final, in the payout and in every list, to the coin", async (count) => {
    const fund = cup.CUP_CONFIG.guarantee + FEES + sum(GIVEN.slice(0, count)) / 2;
    const givers = await donate(count);
    await expectShown(fund - FEES);
    const finalists = await world.finishedCup(9, 2);
    await expectShown(fund);

    await wake();

    await expectPaid(finalists, givers, fund);
    expect(world.lines).toEqual([expect.stringContaining(`paid, a pool of ${fund} to its four finalists`)]);

    // Accounts that are deleted later take nothing out of what is told of the cup.
    for (const gone of [finalists[1]!, "r001", ...givers.slice(0, 1)]) expect(await world.storage.hardDeleteUser(gone)).toBe("deleted");
    const { last } = await world.service.current();
    expect(last).toMatchObject({ prizePool: fund });
    expect(last?.state === "paid" && sum(last.places.map((place) => place.prize))).toBe(fund);
  });

  it("a server that stops after any write of the payout: the next one ends in the same rows", async () => {
    const givers = await donate(5);
    const fund = cup.CUP_CONFIG.guarantee + FEES + sum(GIVEN) / 2;
    const finalists = await world.finishedCup(9, 2);
    for (let writes = 0; writes <= 5; writes += 1) {
      await world.rows(`DELETE FROM coin_ledger WHERE reason = 'cup_prize'`);
      await world.rows(`UPDATE cup_entries SET prize = NULL WHERE cup_id = $1`, [CUP_ID]);
      await world.rows(`UPDATE cups SET state = 'finished', rev = 4 WHERE id = $1`, [CUP_ID]);
      await world.rows(`UPDATE coin_balances SET balance = 0`);

      world.dieAfter(writes);
      await wake();
      expect(world.settlementWrites).toHaveLength(writes);
      expect(world.wakeFailures.splice(0).every((error) => error instanceof Crash)).toBe(true);
      await world.restart();

      await expectPaid(finalists, givers, fund);
    }
  });

  it("a cancelled cup returns every donation whole, also the half that would have burned; a server that stops after any write of it changes nothing", async () => {
    const givers = await donate(5);
    const { present, absent } = await world.cancelledCup(8, 2);
    const players = [...present, ...absent];
    const seen: string[] = [];
    // Five donations, ten fees and the cup's last step.
    for (let writes = 0; writes <= 16; writes += 1) {
      await world.rows(`DELETE FROM coin_ledger WHERE reason IN ('cup_refund', 'cup_donation_refund')`);
      await world.rows(`UPDATE cup_donations SET state = 'confirmed'`);
      await world.rows(`UPDATE cups SET state = 'cancelled', rev = 2 WHERE id = $1`, [CUP_ID]);
      await world.rows(`UPDATE coin_balances SET balance = 0`);

      world.dieAfter(writes);
      await wake();
      expect(world.settlementWrites).toHaveLength(writes);
      expect(world.wakeFailures.splice(0).every((error) => error instanceof Crash)).toBe(true);
      seen.push(`${(await world.cup()).state} ${-(await ledgerSum("cup_donation", "cup_donation_refund")) > 0}`);
      await world.restart();
      await wake();

      expect(await world.cup()).toMatchObject({ state: "refunded" });
      expect(await world.balances(givers)).toEqual(GIVEN);
      expect(await world.balances(players)).toEqual(players.map(() => FEE));
      expect(await donationStates()).toEqual(["refunded"]);
      expect(await ledgerSum("cup_entry", "cup_refund", "cup_donation", "cup_donation_refund", "cup_prize")).toBe(0);
    }
    expect(seen).toEqual([...Array.from({ length: 5 }, () => "cancelled true"), ...Array.from({ length: 11 }, () => "cancelled false"), "refunded false"]);
  }, 60_000);

  it("a cancelled cup tells everybody who gets a fee or a donation back what they have now", async () => {
    const givers = await donate(2);
    const { present, absent } = await world.cancelledCup(8, 2);
    expect(world.told).toEqual([]);

    await wake();

    expect(world.told).toEqual([...givers.map((giver, index) => [giver, GIVEN[index]]), ...[...present, ...absent].map((player) => [player, FEE])]);
  });

  it("two servers that cancel and settle one cup at the same time: every fee and donation goes back once", async () => {
    const givers = await donate(5);
    await world.cancelledCup(8, 2);
    const pass = async (): Promise<void> => {
      const store = world.anotherStore();
      await new CupService({ store, money: world.wallet, clock: world.clock.now }).wake();
      await settleCup({ store: store.play, money: world.wallet, log: () => undefined }, { cupId: CUP_ID, rev: 2 });
    };

    await Promise.all([pass(), pass(), pass()]);
    await wake();

    expect(await world.cup()).toMatchObject({ state: "refunded", rev: 3 });
    expect(await world.balances(givers)).toEqual(GIVEN);
    expect(await world.rows(`SELECT 1 FROM coin_ledger WHERE reason = 'cup_donation_refund'`)).toHaveLength(5);
  });

  it("a cancelled cup is not closed while a donation cannot be returned: the page and the log say so, and an admin's retry finishes it", async () => {
    const givers = await donate(2);
    await world.cancelledCup(8, 2);
    let down = true;
    world.moneyFault = (method, userId) => method === "refundCupDonation" && userId === givers[1] && down;

    await wake();

    expect(await world.cup()).toMatchObject({ state: "cancelled", rev: 2 });
    expect(await world.balances(givers)).toEqual([GIVEN[0], 0]);
    expect(world.lines).toEqual([`[cup] ${CUP_ID}: not refunded yet, donations still to go back: 1 (pass 1)`]);
    expect(await adminCup()).toMatchObject({
      settlement: { kind: "wait_donations", donations: [{ userId: givers[1], donationId: "gift", amount: GIVEN[1] }] },
      actions: { retrySettlement: { allowed: true } }
    });
    expect(world.wakeFailures.splice(0)).toHaveLength(1);

    down = false;
    expect(await world.admin.retrySettlement(CUP_ID)).toEqual({ ok: true, waited: [], repairFailures: [], settlement: "refunded" });
    await wake();
    expect(await world.balances(givers)).toEqual(GIVEN.slice(0, 2));
  });

  it("an admin cancels a cup that is open: its donations go back with its fees", async () => {
    const givers = await donate(2);
    const [player] = await world.addAccounts(1);
    await world.service.register(player!, CUP_ID);

    expect(await world.admin.cancel(CUP_ID)).toEqual({ ok: true, from: "registration", fees: 1, amount: FEE });
    await wake();

    expect(await world.cup()).toMatchObject({ state: "refunded" });
    expect(await world.balances([...givers, player!])).toEqual([...GIVEN.slice(0, 2), FEE]);
    expect(world.lines[0]).toBe(`[cup] ${CUP_ID}: cancelled by the admin, 1 fees of ${FEE} and 2 donations of 300000 go back`);
  });

  it("a donation that did not get into the fund before the start goes back before the payout, and is in no prize", async () => {
    const givers = await donate(1);
    const fund = cup.CUP_CONFIG.guarantee + FEES + GIVEN[0]! / 2;
    const finalists = await world.finishedCup(9, 2);
    // Its coins were taken as the cup began, and the server stopped there.
    const [late] = await world.addAccounts(1, "late", 50_000);
    await world.rows(`INSERT INTO cup_donations VALUES ($1, 'gift', $2, 'x', 50000, 'pending', 1)`, [late, CUP_ID]);
    await world.wallet.debitCupDonation(late!, donationRef(CUP_ID, "gift"), 50_000);
    await expectShown(fund);
    let down = true;
    world.fault = (method) => method === "unsettledDonations" && down;

    await wake();

    expect(await world.cup()).toMatchObject({ state: "finished" });
    expect(await world.balances([late!, ...finalists])).toEqual([0, 0, 0, 0, 0]);
    expect(world.lines).toEqual([`[cup] ${CUP_ID}: not paid yet, donations still to go back: 1 (pass 1)`]);
    expect(world.wakeFailures.splice(0)).toHaveLength(1);

    down = false;
    await wake();

    expect(await world.balances([late!, ...givers])).toEqual([50_000, 0]);
    expect(sum(await world.balances(finalists))).toBe(fund);
  });

  it("a donation in the fund that the ledger does not hold stops the cup before any prize is paid", async () => {
    await donate(1);
    await world.finishedCup(9, 2);
    await world.rows(`DELETE FROM coin_ledger WHERE reason = 'cup_donation'`);

    await wake();

    expect(await world.cup()).toMatchObject({ state: "finished" });
    expect(await ledgerSum("cup_prize")).toBe(0);
    expect(world.lines).toEqual([expect.stringContaining("STOPPED, its money is not settled: the cup holds 0 in donations, and the 1 in its fund are 50000")]);
  });

  it("a whole cup of nine, from the registrations and five donations to the prizes, with a server that is killed on the way", async () => {
    const givers = await donate(4);
    const players = await world.addAccounts(11, "p", FEE);
    // One of the players gives too.
    await world.wallet.adminAdjust(players[0]!, "for-a-gift", GIVEN[4]!);
    expect(await world.service.donate({ userId: players[0]!, donationId: "gift", cupId: CUP_ID, amount: cup.donationAmount(GIVEN[4]!) })).toEqual({ ok: true });
    const fund = cup.CUP_CONFIG.guarantee + FEES + sum(GIVEN) / 2;

    await world.toTheStart(players.slice(0, 9), players.slice(9));
    await expectShown(fund);
    let crashed = false;
    let state = "";
    const look = async (): Promise<void> => {
      state = (await world.cup()).state;
    };
    await world.run(
      () => state === "paid",
      async () => {
        await look();
        if (!crashed && state === "running" && (await world.tables()).some((table) => table.round_no > 0)) {
          crashed = true;
          await world.crash();
          await world.startAgain();
          await expectShown(fund);
        }
      }
    );

    expect(crashed).toBe(true);
    const finalists = (await world.entries()).filter((row) => row.state === "finalist").sort((a, b) => a.final_place! - b.final_place!);
    expect(finalists).toHaveLength(4);
    await expectPaid(
      finalists.map((row) => row.user_id),
      givers,
      fund,
      5
    );
  }, 180_000);
});
