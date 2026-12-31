import type { AddressInfo } from "node:net";

import { cup } from "@domino-poker/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AdminAnalyticsService } from "../../src/admin/AdminAnalyticsService.js";
import { AdminAuditService } from "../../src/admin/AdminAuditService.js";
import { AdminAuthService } from "../../src/admin/AdminAuthService.js";
import { AdminPlayerGovernanceService } from "../../src/admin/AdminPlayerGovernanceService.js";
import { AdminPlayerService } from "../../src/admin/AdminPlayerService.js";
import { AdminPlayerWriteService } from "../../src/admin/AdminPlayerWriteService.js";
import { createAdminHandler } from "../../src/admin/adminRoutes.js";
import { BanService } from "../../src/admin/BanService.js";
import { ChatModerationService } from "../../src/admin/ChatModerationService.js";
import { AuthService } from "../../src/auth/AuthService.js";
import type { EmailLocale, EmailSender } from "../../src/auth/EmailSender.js";
import { hashPassword } from "../../src/auth/passwords.js";
import { CupAdmin, type CupAdminStore } from "../../src/cup/CupAdmin.js";
import type { AdminCupOverview, AdminCupView } from "../../src/cup/cupAdminView.js";
import { CupJournal } from "../../src/cup/cupJournal.js";
import { WAKE_INTERVAL_MS } from "../../src/cup/mountCup.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { sleepingUpdates } from "../update/sleepingUpdates.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, FEE, PlayWorld, START } from "./playWorld.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * The Weekly Cup on the admin page: `GET /admin/cup` and the three actions,
 * over HTTP against the real admin routes, the real admin sign-in, the real
 * audit log and a real cup on PostgreSQL. What an action does to the money is
 * read back from the ledger.
 */

const PASSWORD = "correct-horse-battery";

class CapturingEmailSender implements EmailSender {
  lastCode: string | undefined;
  async sendPasswordReset(): Promise<void> {}
  async sendContactMessage(_t: string, _r: string, _m: string, _l: EmailLocale): Promise<void> {}
  async sendAdminLoginCode(_to: string, code: string): Promise<void> {
    this.lastCode = code;
  }
  async sendBanNotice(_to: string, _r: string, _d: string, _l: EmailLocale): Promise<void> {}
}

interface Auth {
  readonly cookie: string;
  readonly csrf: string;
}

interface AuditRow {
  readonly action: string;
  readonly target_type: string | null;
  readonly target_id: string | null;
  readonly diff: unknown;
}

describeIfPostgres("Weekly Cup: the admin's view and actions (real PostgreSQL, real HTTP)", () => {
  let world: PlayWorld;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;
  let email: CapturingEmailSender;
  let auth: Auth;

  async function serve(withCup: boolean): Promise<void> {
    const { storage, wallet } = world;
    const clock = world.clock.now;
    const signedInAt = clock();
    email = new CapturingEmailSender();
    const audit = new AdminAuditService(storage, clock);
    const authService = new AuthService({ store: storage, clock, emailSender: email, appBaseUrl: "https://example.com" });
    server = createHealthHttpServer({
      apiHandlers: [
        createAdminHandler({
          // The admin's session lives on its own clock: the cup's clock jumps days, and a session would lapse on the way.
          adminAuth: new AdminAuthService({ store: storage, passwordHash: await hashPassword(PASSWORD), email: "admin@example.com", emailSender: email, clock: () => signedInAt }),
          audit,
          players: new AdminPlayerService(storage, wallet),
          playerWrites: new AdminPlayerWriteService(storage, wallet, authService, audit, clock, () => undefined),
          bans: new BanService({ store: storage, audit, clock, emailSender: email, onUserBanned: () => undefined }),
          chatModeration: new ChatModerationService(storage, audit, clock),
          onAnnounce: () => true,
          analytics: new AdminAnalyticsService(storage, clock, { resolve: () => "LV" }),
          governance: new AdminPlayerGovernanceService(storage, wallet, audit, clock),
          leaderboardConfig: { minGames: 5, size: 10 },
          updates: sleepingUpdates,
          // Through the world: after a restart the admin is the new process's.
          ...(withCup
            ? {
                cup: {
                  overview: () => world.admin.overview(),
                  resume: (cupId: string) => world.admin.resume(cupId),
                  cancel: (cupId: string) => world.admin.cancel(cupId),
                  donationsGoingBack: (cupId: string, action: "cancel" | "retry-settlement") => world.admin.donationsGoingBack(cupId, action),
                  retrySettlement: (cupId: string) => world.admin.retrySettlement(cupId)
                }
              }
            : {}),
          webOrigins: ["http://localhost:3001"],
          clock,
          dev: true,
          trustProxy: true
        })
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    auth = await signIn();
  }

  async function signIn(): Promise<Auth> {
    const login = await fetch(`${base}/admin/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) });
    const challenge = cookieOf(login.headers.getSetCookie(), "admin_challenge");
    const verify = await fetch(`${base}/admin/verify`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `admin_challenge=${challenge}` },
      body: JSON.stringify({ code: email.lastCode })
    });
    expect(verify.status).toBe(200);
    const cookies = verify.headers.getSetCookie();
    const csrf = cookieOf(cookies, "admin_csrf")!;
    return { cookie: `admin_session=${cookieOf(cookies, "admin_session")}; admin_csrf=${csrf}`, csrf };
  }

  beforeEach(async () => {
    world = await PlayWorld.open();
    await serve(true);
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await world.close();
  });

  async function overview(): Promise<AdminCupOverview> {
    const response = await fetch(`${base}/admin/cup`, { headers: { cookie: auth.cookie } });
    expect(response.status).toBe(200);
    return (await response.json()) as AdminCupOverview;
  }

  async function thisCup(): Promise<AdminCupView> {
    const found = (await overview()).cups.find((row) => row.id === CUP_ID);
    if (found === undefined) throw new Error("The cup is not on the admin page.");
    return found;
  }

  async function act(action: "resume" | "cancel" | "retry-settlement", body: unknown = {}, cupId = CUP_ID): Promise<{ status: number; body: unknown }> {
    const response = await fetch(`${base}/admin/cup/${cupId}/${action}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: auth.cookie, "x-csrf-token": auth.csrf },
      body: JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  }

  const audits = (): Promise<AuditRow[]> =>
    world.rows<AuditRow>(`SELECT action, target_type, target_id, diff_json AS diff FROM admin_audit_log WHERE action LIKE 'cup.%' ORDER BY created_at, action`);

  const wake = (): Promise<void> => world.advanceTo(world.clock.now() + WAKE_INTERVAL_MS);

  /** A finished cup whose numbers do not fit: the conductor stops it, as `cupSettlement` shows. */
  async function haltedCup(): Promise<string[]> {
    const finalists = await world.finishedCup(9, 2);
    await world.rows(`UPDATE cup_entries SET final_place = 1 WHERE cup_id = $1 AND final_place = 2`, [CUP_ID]);
    await wake();
    return finalists;
  }

  // ---- the guard ----

  it("is behind the admin's sign-in, and an action also behind the CSRF check", async () => {
    expect((await fetch(`${base}/admin/cup`)).status).toBe(401);
    const noCsrf = await fetch(`${base}/admin/cup/${CUP_ID}/cancel`, { method: "POST", headers: { cookie: auth.cookie }, body: JSON.stringify({ note: "x" }) });
    expect(noCsrf.status).toBe(403);
    expect(await world.cup()).toMatchObject({ state: "registration" });
    expect(await audits()).toEqual([]);
  });

  it("says the cup is off while CUP_MODE is off, for the read and for every action", async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await serve(false);

    const read = await fetch(`${base}/admin/cup`, { headers: { cookie: auth.cookie } });
    expect([read.status, await read.json()]).toEqual([404, { error: "cup_off" }]);
    expect(await act("resume")).toEqual({ status: 404, body: { error: "cup_off" } });
  });

  it("answers an unknown cup with 404 for each action", async () => {
    for (const action of ["resume", "retry-settlement"] as const) {
      expect(await act(action, {}, "cup-1999-W01")).toEqual({ status: 404, body: { error: "cup_not_found" } });
    }
    expect(await act("cancel", { note: "test" }, "cup-1999-W01")).toEqual({ status: 404, body: { error: "cup_not_found" } });
    // A transaction that has read the cups holds them until it ends, and its connection is given to the next who writes.
    await expect.poll(() => world.rows("SELECT mode FROM pg_locks WHERE relation = 'cups'::regclass"), { message: "transactions left open" }).toEqual([]);
  });

  it("never sends a field its schema does not name: an answer with one more is refused whole", async () => {
    const real = await world.admin.overview();
    vi.spyOn(world.admin, "overview").mockResolvedValue({ ...real, cups: real.cups.map((row) => ({ ...row, email: "someone@example.com" })) });

    const response = await fetch(`${base}/admin/cup`, { headers: { cookie: auth.cookie } });

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("someone@example.com");
  });

  // ---- the read ----

  it("says when the conductor runs on another server", async () => {
    await world.rows(`UPDATE cup_conductor SET owner = 'another-server' WHERE id = 1`);

    expect((await overview()).conductor).toMatchObject({ owner: "another-server", here: false, outage: "none" });
  });

  it("shows a cup in registration: its field, pool and prizes, no seed yet, and only cancel allowed", async () => {
    const ids = await world.addAccounts(3);
    for (const id of ids) expect((await world.service.register(id, CUP_ID)).ok).toBe(true);

    const view = await overview();
    const row = view.cups[0]!;

    expect(view.now).toBe(world.clock.now());
    expect(view.conductor).toMatchObject({ here: true, outage: "none" });
    expect(view.conductor.aliveAt).toBe(world.clock.now());
    expect(row).toMatchObject({
      id: CUP_ID,
      state: "registration",
      entries: 3,
      checkedIn: 0,
      fieldSize: null,
      prizePool: cup.prizePool(3),
      prizes: cup.prizes(3),
      halted: null,
      cancelReason: null,
      seedCommitment: null,
      seed: null,
      money: { feesHeld: 3, held: 3 * FEE, refunded: 0, prizesPaid: 0 },
      stages: [],
      live: [],
      settlement: null,
      actions: {
        resume: { allowed: false, reason: "cup_not_halted" },
        retrySettlement: { allowed: false, reason: "cup_not_settling" },
        cancel: { allowed: true }
      }
    });
    expect(row.entryList.map((entry) => [entry.userId, entry.name, entry.state, entry.sharedIp])).toEqual(ids.map((id) => [id, `Name of ${id}`, "registered", null]));
  });

  it("flags the entries that logged in from one address, and only those, with whom they share it", async () => {
    const ids = await world.addAccounts(3);
    for (const id of ids) expect((await world.service.register(id, CUP_ID)).ok).toBe(true);
    const at = world.clock.now() - 60_000;
    for (const [userId, ip, success] of [
      [ids[0], "203.0.113.7", 1],
      [ids[1], "203.0.113.7", 1],
      [ids[2], "203.0.113.7", 0],
      [ids[2], "198.51.100.2", 1]
    ] as const) {
      await world.storage.appendLoginAttempt({ id: `${userId}-${ip}`, userId, usernameTried: userId ?? "", ip, source: "web", success: success === 1, createdAt: at });
    }

    const entries = (await thisCup()).entryList;

    expect(entries.map((entry) => entry.sharedIp)).toEqual([
      { ips: ["203.0.113.7"], with: [ids[1]], sameTable: [] },
      { ips: ["203.0.113.7"], with: [ids[0]], sameTable: [] },
      null
    ]);
  });

  it("shows a running cup: its stage with tables done, its live tables and their round, the seed's commitment and not the seed", async () => {
    const ids = await world.addAccounts(9);
    await world.toTheStart(ids);
    await world.advanceTo(START + 1);

    const row = await thisCup();

    expect(row).toMatchObject({ state: "running", fieldSize: 9, seed: null, halted: null });
    expect(row.seedCommitment).toMatch(/^[0-9a-f]{64}$/u);
    expect(row.stages.map((stage) => [stage.index, stage.state, stage.tables, stage.tablesDone])).toEqual(
      (await world.stages()).map((stage) => [stage.idx, stage.state, stage.tables, 0])
    );
    expect(row.live.map((table) => [table.stage, table.tableNo, table.moment, table.round, table.paused, table.stalled])).toEqual(
      (await world.tables(0)).map((table) => [0, table.table_no, "countdown", 0, false, null])
    );
    expect(row.actions.cancel).toEqual({ allowed: true });
  });

  it("shows the seed of a cup only once it is paid, with what the ledger holds of it", async () => {
    const finalists = await world.finishedCup(9, 2);
    const before = await thisCup();
    expect(before).toMatchObject({ state: "finished", seed: null, actions: { cancel: { allowed: false, reason: "cup_being_paid" } } });
    expect(before.settlement?.kind).toBe("pay");

    await wake();
    const after = await thisCup();

    expect(after).toMatchObject({ state: "paid", seed: (await world.cup()).seed, settlement: null });
    expect(after.money).toEqual({ feesHeld: 11, held: 11 * FEE, refunded: 0, prizesPaid: cup.prizePool(11) });
    expect(after.entryList.filter((entry) => entry.finalPlace !== null).map((entry) => entry.userId).sort()).toEqual([...finalists].sort());
    expect(after.actions).toEqual({
      resume: { allowed: false, reason: "cup_not_halted" },
      retrySettlement: { allowed: false, reason: "cup_not_settling" },
      cancel: { allowed: false, reason: "cup_paid" }
    });
  });

  it("counts the cup's log lines by kind and shows the last of them, the latest first", async () => {
    await haltedCup();

    const { journal } = await overview();

    expect(journal.counts).toMatchObject({ stop: 1 });
    expect(journal.recent[0]).toMatchObject({ kind: "stop", at: world.clock.now() });
    expect(journal.recent[0]!.line).toContain(`${CUP_ID}: STOPPED`);
  });

  // ---- resume ----

  it("resume lifts the stop while the conductor runs: the next pass pays the cup, the action is audited, and a second resume is refused", async () => {
    const finalists = await haltedCup();
    const halted = await thisCup();
    expect(halted.halted).toMatch(/./u);
    expect(halted.actions).toMatchObject({ resume: { allowed: true }, retrySettlement: { allowed: false, reason: "cup_halted" }, cancel: { allowed: true } });
    // Whoever looked has fixed the rows.
    await world.rows(`UPDATE cup_entries SET final_place = 2 WHERE cup_id = $1 AND user_id = $2`, [CUP_ID, finalists[1]]);

    const resumed = await act("resume");
    await world.settle();

    expect(resumed).toEqual({ status: 200, body: { ok: true, problem: halted.halted } });
    expect(await world.cup()).toMatchObject({ state: "paid" });
    expect(await audits()).toEqual([{ action: "cup.resume", target_type: "cup", target_id: CUP_ID, diff: { problem: halted.halted } }]);
    expect(world.lines).toContain(`[cup] ${CUP_ID}: the stop was lifted by the admin`);
    expect(await act("resume")).toEqual({ status: 409, body: { error: "cup_not_halted" } });
    expect(await audits()).toHaveLength(1);
  });

  it("resume is refused while no server conducts the cups, and the stop stays", async () => {
    await haltedCup();
    await world.stopCup();
    world.clock.advance(cup.CUP_CONFIG.pauseAfterMs);

    expect(await act("resume")).toEqual({ status: 409, body: { error: "conductor_down" } });
    expect((await thisCup()).halted).toMatch(/./u);
    expect(await audits()).toEqual([]);
  });

  // ---- cancel ----

  it("cancel needs a note for the audit log", async () => {
    expect(await act("cancel", {})).toEqual({ status: 400, body: { error: "invalid_input" } });
    expect(await act("cancel", { note: "   " })).toEqual({ status: 400, body: { error: "invalid_input" } });
    expect(await world.cup()).toMatchObject({ state: "registration" });
  });

  it("cancel of a running cup closes its tables and returns every fee through the settlement, once; a second cancel is refused", async () => {
    const ids = await world.addAccounts(9);
    const absent = await world.addAccounts(2, "a");
    await world.toTheStart(ids, absent);
    await world.advanceTo(START + 1);
    expect(await world.balances([...ids, ...absent])).toEqual(Array(11).fill(0));

    const cancelled = await act("cancel", { note: "the server lost a table" });
    await world.settle();

    expect(cancelled).toEqual({ status: 200, body: { ok: true, from: "running", fees: 11, amount: 11 * FEE } });
    expect(world.lines).toContain(`[cup] ${CUP_ID}: cancelled by the admin, 11 fees of ${11 * FEE} go back`);
    expect(await world.cup()).toMatchObject({ state: "refunded", cancel_reason: "admin", stage_idx: null });
    expect(await world.balances([...ids, ...absent])).toEqual(Array(11).fill(FEE));
    expect(await world.feesHeld()).toBe(0);
    expect(world.closed.length).toBe((await world.tables(0)).length);
    expect(await audits()).toEqual([
      { action: "cup.cancel", target_type: "cup", target_id: CUP_ID, diff: { from: "running", fees: 11, amount: 11 * FEE, note: "the server lost a table" } }
    ]);

    expect(await act("cancel", { note: "again" })).toEqual({ status: 409, body: { error: "cup_cancelled" } });
    await wake();
    expect(await world.balances([...ids, ...absent])).toEqual(Array(11).fill(FEE));
    expect(await audits()).toHaveLength(1);
    expect((await thisCup()).cancelReason).toBe("admin");
  });

  it("a cancel whose refund dies half way ends, after a restart, with every fee returned exactly once", async () => {
    const ids = await world.addAccounts(9);
    await world.toTheStart(ids);
    world.dieAfter(4);

    expect((await act("cancel", { note: "crash test" })).status).toBe(200);
    await world.settle();
    expect(world.isDead).toBe(true);
    await world.restart();

    expect(await world.cup()).toMatchObject({ state: "refunded", cancel_reason: "admin" });
    expect(await world.balances(ids)).toEqual(Array(9).fill(FEE));
    const refunds = (await world.ledger()).filter((row) => row.reason === "cup_refund");
    expect(refunds.map((row) => row.user_id).sort()).toEqual([...ids].sort());
  });

  it("cancel of a stopped finished cup returns the fees and pays no prize; a finished cup that is being paid is not cancelled", async () => {
    await world.finishedCup(9, 2);
    // No pass pays it meanwhile.
    await world.stopCup();
    expect(await act("cancel", { note: "x" })).toEqual({ status: 409, body: { error: "cup_being_paid" } });
    await world.rows(`UPDATE cups SET halted = 'set by the test' WHERE id = $1`, [CUP_ID]);

    expect((await act("cancel", { note: "the final was played wrong" })).status).toBe(200);
    await world.restart();

    expect(await world.cup()).toMatchObject({ state: "refunded", cancel_reason: "admin" });
    expect(await world.feesHeld()).toBe(0);
    expect((await world.ledger()).filter((row) => row.reason === "cup_prize")).toEqual([]);
  });

  it("cancel is refused for a stopped cup that already paid a prize: those coins are not taken back", async () => {
    const [first] = await haltedCup();
    await world.rows(`INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) VALUES ('prize-written', $1, 210000, 'cup_prize', $2, 1)`, [first, CUP_ID]);

    expect(await act("cancel", { note: "x" })).toEqual({ status: 409, body: { error: "prizes_in_ledger" } });
    expect(await world.cup()).toMatchObject({ state: "finished" });
    expect(await audits()).toEqual([]);
  });

  it("cancel is refused for a paid cup", async () => {
    await world.finishedCup(9, 2);
    await wake();
    expect(await act("cancel", { note: "x" })).toEqual({ status: 409, body: { error: "cup_paid" } });
  });

  // ---- donations ----

  const GIFT = cup.donationAmount(50_000);
  const BIG = cup.donationAmount(250_000);
  const give = (userId: string, amount = GIFT) => world.service.donate({ userId, donationId: "gift", cupId: CUP_ID, amount });

  it("shows who gave what and when, and where the coins are: in the pool, burned and returned", async () => {
    expect(await thisCup()).not.toHaveProperty("donations");
    const [ann, ben, cat, dan] = (await world.addAccounts(4, "g", BIG)) as [string, string, string, string];
    const at = world.clock.now();
    expect(await give(ann)).toEqual({ ok: true });
    world.clock.advance(1_000);
    expect(await give(ben, BIG)).toEqual({ ok: true });
    // Its server stopped with the coins taken; the other's before it took any, and so it is no donation.
    await world.rows(`INSERT INTO cup_donations VALUES ($1, 'gift', $3, 'Cat', 50000, 'pending', $4), ($2, 'gift', $3, 'Dan', 50000, 'pending', $4)`, [cat, dan, CUP_ID, at + 2_000]);
    await world.wallet.debitCupDonation(cat, `${CUP_ID}:gift`, GIFT);

    const row = await thisCup();

    expect(row.prizePool).toBe(200_000 + 150_000);
    expect(row.money).toEqual({ feesHeld: 0, held: 0, refunded: 0, prizesPaid: 0 });
    expect(row.donations).toEqual({
      given: 350_000,
      inPool: 150_000,
      burned: 150_000,
      returned: 0,
      list: [
        { userId: ann, donationId: "gift", name: `Name of ${ann}`, amount: GIFT, state: "confirmed", at },
        { userId: ben, donationId: "gift", name: `Name of ${ben}`, amount: BIG, state: "confirmed", at: at + 1_000 },
        { userId: cat, donationId: "gift", name: "Cat", amount: GIFT, state: "pending", at: at + 2_000 }
      ]
    });
  });

  it("a cancellation says and audits the donations that go back; once they are, the page counts them as returned, also of an account that is deleted since", async () => {
    const [ann, ben] = (await world.addAccounts(2, "g", BIG)) as [string, string];
    const [player] = await world.addAccounts(1);
    await world.service.register(player!, CUP_ID);
    await give(ann);
    await give(ben, BIG);

    const cancelled = await act("cancel", { note: "no server" });
    await world.settle();

    const donations = { count: 2, amount: 300_000 };
    expect(cancelled).toEqual({ status: 200, body: { ok: true, from: "registration", fees: 1, amount: FEE, donations } });
    expect(await audits()).toEqual([
      { action: "cup.cancel", target_type: "cup", target_id: CUP_ID, diff: { from: "registration", fees: 1, amount: FEE, donations, note: "no server" } }
    ]);
    expect((await world.rows<{ summary: string }>(`SELECT summary FROM admin_audit_log WHERE action = 'cup.cancel'`))[0]!.summary).toBe(
      `Cancelled the cup (it was registration); 1 fees of ${FEE} and 2 donations of 300000 go back`
    );
    expect(await world.balances([ann, ben])).toEqual([BIG, BIG]);

    expect(await world.storage.hardDeleteUser(ann)).toBe("deleted");
    const row = await thisCup();
    expect(row).toMatchObject({ state: "refunded", donations: { given: 300_000, inPool: 0, burned: 0, returned: 300_000 } });
    // There is no account to open any more.
    expect(row.donations!.list.map(({ userId, name, state }) => [userId, name, state])).toEqual([[null, "Former player", "refunded"], [ben, `Name of ${ben}`, "refunded"]]);
  });

  it("a retry of a settlement that waits for a donation audits how many it waited for", async () => {
    const [ann] = (await world.addAccounts(1, "g", GIFT)) as [string];
    await give(ann);
    await world.cancelledCup(8, 2);
    let down = true;
    world.moneyFault = (method) => method === "refundCupDonation" && down;
    await wake();
    expect((await thisCup()).settlement).toEqual({ kind: "wait_donations", donations: [{ userId: ann, donationId: "gift", amount: GIFT }] });

    down = false;
    expect(await act("retry-settlement")).toEqual({ status: 200, body: { ok: true, waited: [], repairFailures: [], settlement: "refunded" } });

    expect(await audits()).toEqual([
      { action: "cup.settlement.retry", target_type: "cup", target_id: CUP_ID, diff: { waited: 0, donations: { count: 1, amount: GIFT }, settlement: "refunded", repairFailures: [] } }
    ]);
  });

  // ---- the guarded writes ----

  it("the admin store writes only on the row as the decision saw it: the same stop, the same revision, a cup not settled", async () => {
    const admin = world.store.admin;
    await world.finishedCup(9, 2);
    await world.stopCup();
    await world.rows(`UPDATE cups SET halted = 'seen' WHERE id = $1`, [CUP_ID]);
    const { rev } = await world.cup();

    expect(await admin.resume(CUP_ID, "another stop")).toBe(false);
    expect(await admin.cancel(CUP_ID, { rev, halted: null })).toBe(false);
    expect(await admin.cancel(CUP_ID, { rev: rev - 1, halted: "seen" })).toBe(false);
    expect((await thisCup()).halted).toBe("seen");
    expect(await world.cup()).toMatchObject({ state: "finished", rev });

    expect(await admin.cancel(CUP_ID, { rev, halted: "seen" })).toBe(true);
    expect(await world.cup()).toMatchObject({ state: "cancelled", rev: rev + 1, cancel_reason: "admin", stage_idx: null });
    expect((await thisCup()).halted).toBeNull();
    expect(await admin.cancel(CUP_ID, { rev: rev + 1, halted: null })).toBe(false);
  });

  it("a paid cup is never cancelled by the store, whatever it is asked", async () => {
    await world.finishedCup(9, 2);
    await wake();
    const { rev } = await world.cup();

    expect(await world.store.admin.cancel(CUP_ID, { rev, halted: null })).toBe(false);
    expect(await world.cup()).toMatchObject({ state: "paid", rev });
  });

  it("a cancel that loses the race to the start decides again on the cup as it is now", async () => {
    const ids = await world.addAccounts(9);
    await world.toTheStart(ids);
    let raced = false;
    const store = world.store;
    const admin = new CupAdmin({
      store: {
        field: (cupId) => store.field(cupId),
        admin: {
          ...bound(store.admin),
          cancel: async (cupId, seen) => {
            if (!raced) {
              raced = true;
              // The conductor starts the cup between the admin's read and write.
              await world.advanceTo(START);
            }
            return store.admin.cancel(cupId, seen);
          }
        }
      },
      service: world.service,
      conductor: world.conductor,
      tables: { publicViews: () => [], waitingFor: () => undefined },
      journal: new CupJournal(world.clock.now),
      log: () => undefined,
      clock: world.clock.now,
      wakeNow: () => undefined
    });

    expect(await admin.cancel(CUP_ID)).toEqual({ ok: true, from: "running", fees: 9, amount: 9 * FEE });
    expect(raced).toBe(true);
    expect(await world.cup()).toMatchObject({ state: "cancelled", cancel_reason: "admin" });
  });

  it("the conductor's settlement turn for the admin does nothing on a stopped cup, even once its numbers fit again", async () => {
    const finalists = await haltedCup();
    // The numbers are put right, but nobody has lifted the stop.
    await world.rows(`UPDATE cup_entries SET final_place = 2 WHERE cup_id = $1 AND user_id = $2`, [CUP_ID, finalists[1]]);
    const before = await world.ledger();

    expect(await world.conductor.settleNow(CUP_ID)).toBeUndefined();
    expect(await world.ledger()).toEqual(before);
    expect(await world.cup()).toMatchObject({ state: "finished" });
  });

  // ---- retry a settlement that waits ----

  /** A finished cup that waits for a registration that stopped half way, while the wake never comes to repair it. */
  async function waitingCup(): Promise<string[]> {
    const finalists = await world.finishedCup(9, 2);
    await world.rows(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ('late', 'Name of late', 'late', 'scrypt$fake', 'avatar-01', 1, 1)`);
    await world.rows(`INSERT INTO cup_entries (cup_id, user_id, attempt, state) VALUES ($1, 'late', 1, 'pending')`, [CUP_ID]);
    await world.payFees(["late"]);
    // The service's transitions fail before its repair: the wait stays, pass after pass.
    world.fault = (method) => method === "cupsFrom";
    await wake();
    world.wakeFailures.length = 0;
    return finalists;
  }

  it("shows a settlement that waits and for whom, and retry repairs the registration and pays the cup in the same request", async () => {
    const finalists = await waitingCup();
    const waiting = await thisCup();
    expect(waiting.settlement).toEqual({ kind: "wait", fees: [{ userId: "late", attempt: 1, amount: FEE }] });
    expect(waiting.actions.retrySettlement).toEqual({ allowed: true });
    expect(await world.cup()).toMatchObject({ state: "finished" });

    const retried = await act("retry-settlement");

    expect(retried).toEqual({ status: 200, body: { ok: true, waited: [{ userId: "late", attempt: 1, amount: FEE }], repairFailures: [], settlement: "paid" } });
    expect(await world.cup()).toMatchObject({ state: "paid" });
    expect(world.lines).toContain(`[cup] ${CUP_ID}: the admin tried the settlement again: paid`);
    expect(await world.balances(["late", ...finalists])).toEqual([FEE, 210_000, 105_000, 63_000, 42_000]);
    expect(await audits()).toEqual([
      { action: "cup.settlement.retry", target_type: "cup", target_id: CUP_ID, diff: { waited: 1, settlement: "paid", repairFailures: [] } }
    ]);
    expect(await act("retry-settlement")).toEqual({ status: 409, body: { error: "cup_not_settling" } });
    world.fault = () => false;
  });

  it("retry repairs only this cup's registrations: one of another cup is left to the server's own pass", async () => {
    await waitingCup();
    await world.rows(
      `INSERT INTO cups SELECT (jsonb_populate_record(NULL::cups, to_jsonb(c) || jsonb_build_object('id', 'cup-2026-W40', 'starts_at', c.starts_at - 7 * 86400000, 'state', 'cancelled', 'cancel_reason', 'admin', 'stage_idx', NULL, 'halted', NULL))).* FROM cups c WHERE id = $1`,
      [CUP_ID]
    );
    await world.rows(`INSERT INTO cup_entries (cup_id, user_id, attempt, state) SELECT 'cup-2026-W40', user_id, 1, 'pending' FROM cup_entries WHERE cup_id = $1 AND user_id <> 'late' LIMIT 1`, [CUP_ID]);
    const [other] = await world.rows<{ user_id: string }>(`SELECT user_id FROM cup_entries WHERE cup_id = 'cup-2026-W40'`);
    await world.rows(`INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) VALUES ('other-fee', $1, -20000, 'cup_entry', 'cup-2026-W40:1', 1)`, [other!.user_id]);

    const retried = await act("retry-settlement");

    expect(retried).toMatchObject({ status: 200, body: { repairFailures: [], settlement: "paid" } });
    expect(await world.rows(`SELECT state FROM cup_entries WHERE cup_id = 'cup-2026-W40'`)).toEqual([{ state: "pending" }]);
    expect(await world.rows(`SELECT 1 FROM coin_ledger WHERE ref = 'cup-2026-W40:1' AND reason = 'cup_refund'`)).toEqual([]);
    world.fault = () => false;
  });

  it("a retry that dies half way ends, after a restart, with each fee and each prize written once", async () => {
    const finalists = await waitingCup();
    // The late fee is returned, the first prize is paid, and the process is dead: what the request answers is beside the point.
    world.dieAfter(2);

    await act("retry-settlement");
    expect(world.isDead).toBe(true);
    expect(world.settlementWrites).toHaveLength(2);
    world.fault = () => false;
    await world.restart();

    expect(await world.cup()).toMatchObject({ state: "paid" });
    expect(await world.balances(["late", ...finalists])).toEqual([FEE, 210_000, 105_000, 63_000, 42_000]);
    const ledger = await world.ledger();
    expect(ledger.filter((row) => row.reason === "cup_prize")).toHaveLength(4);
    expect(ledger.filter((row) => row.reason === "cup_refund")).toHaveLength(1);
  });

  it("retry is refused for a cup that has no settlement, one that does not wait, and one that is stopped", async () => {
    expect(await act("retry-settlement")).toEqual({ status: 409, body: { error: "cup_not_settling" } });
    await haltedCup();
    expect(await act("retry-settlement")).toEqual({ status: 409, body: { error: "cup_halted" } });
    await world.rows(`UPDATE cups SET halted = NULL WHERE id = $1`, [CUP_ID]);
    await world.stopCup();
    expect(await act("retry-settlement")).toEqual({ status: 409, body: { error: "settlement_not_waiting" } });
  });
});

/** The store's methods, bound, so a test can replace one of them. */
function bound(store: CupAdminStore): CupAdminStore {
  return {
    recentCups: (limit) => store.recentCups(limit),
    cupFacts: (cupId, window) => store.cupFacts(cupId, window),
    lease: () => store.lease(),
    resume: (cupId, halted) => store.resume(cupId, halted),
    cancel: (cupId, seen) => store.cancel(cupId, seen)
  };
}

function cookieOf(cookies: readonly string[], name: string): string | undefined {
  const found = cookies.find((cookie) => cookie.startsWith(`${name}=`));
  return found?.slice(name.length + 1).split(";")[0];
}
