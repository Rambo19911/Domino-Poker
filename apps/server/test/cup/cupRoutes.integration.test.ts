import type { AddressInfo } from "node:net";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { createCupHandler } from "../../src/cup/cupRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, FEE, OPENS, START, World } from "./world.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const ORIGIN = "http://localhost:3000";
const RICH = 3 * FEE;

interface Body {
  readonly error?: string;
  readonly now?: number;
  readonly cup?: Record<string, unknown>;
  readonly last?: Record<string, unknown>;
  readonly me?: { readonly entry: unknown; readonly balance: number; readonly actions: Record<string, unknown>; readonly last?: unknown };
}

describeIfPostgres("Weekly Cup HTTP routes (real PostgreSQL)", () => {
  let world: World;
  let auth: AuthService;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;

  beforeEach(async () => {
    world = await World.open();
    const clock = (): number => world.clock.now;
    auth = new AuthService({ store: world.storage, clock });
    const service = await world.instance();
    await service.wake();
    server = createHealthHttpServer({
      apiHandlers: [
        createCupHandler({
          auth,
          service,
          webOrigins: [ORIGIN],
          clock,
          dev: false,
          trustProxy: false,
          limits: { views: 50, commands: 12 }
        })
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await world.expectBooksBalanced();
    await world.close();
  });

  /** An account with `coins`, signed in. */
  async function signedIn(name: string, coins: number): Promise<{ id: string; token: string }> {
    const result = await auth.register({ username: name, password: "not-a-real-password", email: `${name}@test.invalid` });
    if (!result.ok) throw new Error(`could not create ${name}`);
    const bonus = await world.wallet.grantSignupBonus(result.user.id);
    await world.wallet.adminAdjust(result.user.id, `test-top-up-${name}`, coins - bonus);
    return { id: result.user.id, token: result.token };
  }

  async function call(
    method: string,
    path: string,
    options: { token?: string; body?: unknown; raw?: string } = {}
  ): Promise<{ status: number; body: Body; text: string; headers: Headers }> {
    const hasBody = options.body !== undefined || options.raw !== undefined;
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(hasBody ? { "content-type": "application/json" } : {}),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {})
      },
      ...(hasBody ? { body: options.raw ?? JSON.stringify(options.body) } : {})
    });
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : {}) as Body, text, headers: response.headers };
  }

  const command = (name: string, token: string | undefined, body: unknown = { cupId: CUP_ID }) =>
    call("POST", `/cup/${name}`, { ...(token ? { token } : {}), body });

  it("GET /cup/current shows the cup to anyone, and nothing about an account", async () => {
    const response = await call("GET", "/cup/current");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.body).toEqual({
      now: world.clock.now,
      cup: {
        id: CUP_ID,
        game: "poker",
        localStart: "2026-12-19T10:00",
        timeZone: "Europe/Riga",
        startsAt: START,
        checkInOpensAt: OPENS,
        state: "registration",
        entryFee: FEE,
        guarantee: 200_000,
        entries: 0,
        checkedIn: 0,
        prizePool: 200_000,
        prizes: [100_000, 50_000, 30_000, 20_000],
        seedCommitment: null,
        cancelReason: null
      }
    });
  });

  it("GET /cup/current adds the signed-in account's entry, balance and actions", async () => {
    const alice = await signedIn("alice", RICH);

    const response = await call("GET", "/cup/current", { token: alice.token });

    expect(response.status).toBe(200);
    expect(response.body.me).toEqual({
      entry: null,
      balance: RICH,
      actions: {
        register: { allowed: true },
        withdraw: { allowed: false, reason: "CUP_NOT_REGISTERED" },
        checkIn: { allowed: false, reason: "CUP_NOT_REGISTERED" },
        donate: { allowed: true }
      }
    });
  });

  it("a token that is not valid is refused, not quietly treated as nobody", async () => {
    expect(await call("GET", "/cup/current", { token: "not-a-token" })).toMatchObject({
      status: 401,
      body: { error: "unauthorized" }
    });
  });

  it("register, withdraw and check-in need a signed-in account", async () => {
    for (const name of ["register", "withdraw", "check-in"]) {
      expect(await command(name, undefined), name).toMatchObject({ status: 401, body: { error: "unauthorized" } });
      expect(await command(name, "not-a-token"), name).toMatchObject({ status: 401, body: { error: "unauthorized" } });
    }
    expect(await world.entries()).toEqual([]);
  });

  it("POST /cup/register takes the fee once, however often it is sent", async () => {
    const alice = await signedIn("alice", RICH);

    const first = await command("register", alice.token);
    const second = await command("register", alice.token);

    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      cup: { id: CUP_ID, entries: 1, prizePool: 220_000 },
      me: { entry: { state: "registered", attempt: 1 }, balance: RICH - FEE }
    });
    expect(second.status).toBe(200);
    expect(second.body.me).toEqual(first.body.me);
    expect(await world.balance(alice.id)).toBe(RICH - FEE);
    expect(await world.cupLedger(alice.id)).toHaveLength(1);
  });

  it("POST /cup/register with too few coins answers 402 with the cup's code and takes nothing", async () => {
    const poor = await signedIn("poor", FEE - 1);

    const response = await command("register", poor.token);

    expect(response).toMatchObject({ status: 402, body: { error: "CUP_INSUFFICIENT_COINS" } });
    expect(response.body).toEqual({ error: "CUP_INSUFFICIENT_COINS" });
    expect(await world.balance(poor.id)).toBe(FEE - 1);
    expect(await world.entries()).toEqual([]);
  });

  it("POST /cup/withdraw returns the fee; registering again is a second attempt", async () => {
    const alice = await signedIn("alice", RICH);
    await command("register", alice.token);

    const withdrawn = await command("withdraw", alice.token);
    const again = await command("register", alice.token);

    expect(withdrawn).toMatchObject({
      status: 200,
      body: { cup: { entries: 0 }, me: { entry: { state: "withdrawn", attempt: 1 }, balance: RICH } }
    });
    expect(again).toMatchObject({
      status: 200,
      body: { me: { entry: { state: "registered", attempt: 2 }, balance: RICH - FEE } }
    });
    expect(await world.balance(alice.id)).toBe(RICH - FEE);
  });

  it("a refusal is 409 with a code from the cup's catalogue, never a sentence", async () => {
    const alice = await signedIn("alice", RICH);

    expect(await command("withdraw", alice.token)).toEqual(
      expect.objectContaining({ status: 409, body: { error: "CUP_NOT_REGISTERED" } })
    );
    expect(await command("register", alice.token, { cupId: "cup-2026-W50" })).toEqual(
      expect.objectContaining({ status: 409, body: { error: "CUP_NOT_CURRENT" } })
    );
    await command("register", alice.token);
    expect(await command("check-in", alice.token)).toEqual(
      expect.objectContaining({ status: 409, body: { error: "CUP_CHECK_IN_NOT_OPEN" } })
    );
    world.clock.now = OPENS;
    expect(await command("withdraw", alice.token)).toEqual(
      expect.objectContaining({ status: 409, body: { error: "CUP_WITHDRAW_CLOSED" } })
    );
    world.clock.now = START;
    expect(await command("check-in", alice.token)).toEqual(
      expect.objectContaining({ status: 409, body: { error: "CUP_CHECK_IN_CLOSED" } })
    );
    expect(await world.balance(alice.id)).toBe(RICH - FEE);
  });

  it("POST /cup/check-in confirms the place inside the window, and no answer carries the seed", async () => {
    const alice = await signedIn("alice", RICH);
    await command("register", alice.token);
    world.clock.now = OPENS;

    const response = await command("check-in", alice.token);
    const publicView = await call("GET", "/cup/current");

    expect(response).toMatchObject({
      status: 200,
      body: { cup: { state: "check_in", entries: 1, checkedIn: 1 }, me: { entry: { state: "checked_in" } } }
    });
    const [row] = await world.cups();
    expect(row?.seed).toMatch(/^[0-9a-f]{64}$/u);
    expect(publicView.body.cup?.seedCommitment).toBe(row?.seed_commit);
    expect(response.text + publicView.text).not.toContain(row?.seed);
    expect(response.text + publicView.text).not.toMatch(/"seed"/u);
  });

  it("GET /cup/current tells the cup that is over beside the next one: its seed only now, and to the account that its fee came back", async () => {
    const alice = await signedIn("alice", RICH);
    await command("register", alice.token);
    world.clock.now = OPENS;
    await command("check-in", alice.token);
    const [row] = await world.cups();
    // The slices that start and settle a cup: it is cancelled, the fee goes back, and the cup is refunded.
    await world.schema.sql.query(`UPDATE cups SET state = 'cancelled', cancel_reason = 'below_min_field', rev = rev + 1 WHERE id = $1`, [CUP_ID]);
    const cancelled = [await call("GET", "/cup/current"), await call("GET", "/cup/current", { token: alice.token })];
    await world.wallet.refundCupEntry(alice.id, `${CUP_ID}:1`, FEE);
    await world.schema.sql.query(`UPDATE cups SET state = 'refunded', rev = rev + 1 WHERE id = $1`, [CUP_ID]);

    const anyone = await call("GET", "/cup/current");
    const mine = await call("GET", "/cup/current", { token: alice.token });

    for (const answer of cancelled) {
      expect(answer.body.cup).toMatchObject({ id: CUP_ID, state: "cancelled", cancelReason: "below_min_field", seedCommitment: row?.seed_commit });
      expect(answer.text).not.toContain(row?.seed);
      expect(answer.text).not.toMatch(/"seed"|"last"/u);
    }
    expect(anyone.status).toBe(200);
    expect(anyone.body.cup).toMatchObject({ id: "cup-2026-W52", state: "registration", entries: 0, seedCommitment: null, cancelReason: null });
    expect(anyone.body.last).toEqual({
      id: CUP_ID,
      localStart: "2026-12-19T10:00",
      timeZone: "Europe/Riga",
      startsAt: START,
      fieldSize: 1,
      state: "refunded",
      cancelReason: "below_min_field",
      seedCommitment: row?.seed_commit,
      seed: row?.seed
    });
    expect(anyone.body.me).toBeUndefined();
    expect(mine.body.last).toEqual(anyone.body.last);
    expect(mine.body.me).toMatchObject({ entry: null, balance: RICH, last: { kind: "refunded", amount: FEE }, actions: { register: { allowed: true } } });
    // The cup that is over takes no command; the next one does.
    expect(await command("register", alice.token)).toMatchObject({ status: 409, body: { error: "CUP_NOT_CURRENT" } });
    expect(await command("register", alice.token, { cupId: "cup-2026-W52" })).toMatchObject({ status: 200, body: { me: { entry: { state: "registered" }, balance: RICH - FEE } } });
  });

  // ---- a donation ----

  const GIFT = "0b2f6f0e-6f0a-4c39-9d5e-0d8a6a0f1c11";
  const gift = (rest: Record<string, unknown> = {}): unknown => ({ cupId: CUP_ID, amount: 50_000, donationId: GIFT, ...rest });

  it("POST /cup/donate takes the coins once for one id, and answers with the cup as it is now: what was donated, by all and by me, and the bigger fund", async () => {
    const alice = await signedIn("alice", 60_000);
    const bob = await signedIn("bob", 1_000_000);
    expect(await command("donate", bob.token, gift({ amount: 1_000_000 }))).toMatchObject({ status: 200, body: { me: { balance: 0 } } });

    const first = await command("donate", alice.token, gift());
    const again = await command("donate", alice.token, gift({ donationId: GIFT.toUpperCase() }));

    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ cup: { id: CUP_ID, entries: 0, donated: 1_050_000, prizePool: 725_000 }, me: { entry: null, donated: 50_000, balance: 10_000 } });
    expect([again.status, again.body]).toEqual([200, first.body]);
    expect(await world.balance(alice.id)).toBe(10_000);
    expect(await world.storage.listLedgerRefs(alice.id, "cup_donation")).toEqual([`${CUP_ID}:${GIFT}`]);
    // The same view as everyone reads: the sum for all, the account's own for nobody else.
    const seen = await call("GET", "/cup/current");
    expect(seen.body).toEqual({ now: first.body.now, cup: first.body.cup });
    expect((await call("GET", "/cup/current", { token: alice.token })).body).toEqual(first.body);
    expect(first.text + seen.text).not.toContain(bob.id);
  });

  it("GET /cup/patrons tells anyone who gave to the current cup, in a list of its own; a token that is not valid is refused", async () => {
    expect((await call("GET", "/cup/patrons")).body).toEqual({ cupId: CUP_ID, patrons: [] });
    const alice = await signedIn("alice", 60_000);
    expect((await command("donate", alice.token, gift())).status).toBe(200);

    const list = await call("GET", "/cup/patrons");

    expect([list.status, list.headers.get("cache-control")]).toEqual([200, "no-store"]);
    expect(list.body).toEqual({ cupId: CUP_ID, patrons: [{ publicKey: expect.stringMatching(/^[0-9a-f]{32}$/u), name: "alice", avatar: expect.any(String), amount: 50_000 }] });
    expect(list.text).not.toContain(alice.id);
    expect((await call("GET", "/cup/patrons", { token: alice.token })).text).toBe(list.text);
    expect(await call("GET", "/cup/patrons", { token: "not-a-token" })).toMatchObject({ status: 401, body: { error: "unauthorized" } });
    expect((await call("POST", "/cup/patrons", { token: alice.token })).status).toBe(404);
  });

  it("GET /cup/patrons counts with the other views of the caller", async () => {
    for (let seen = 0; seen < 50; seen += 1) await call("GET", seen % 2 === 0 ? "/cup/patrons" : "/cup/current");
    expect(await call("GET", "/cup/patrons")).toMatchObject({ status: 429, body: { error: "rate_limited" } });
    expect(await call("GET", "/cup/current")).toMatchObject({ status: 429, body: { error: "rate_limited" } });
  });

  it("POST /cup/donate is refused with a code, and takes nothing: too few coins, another cup, an id used before, a cup that has started", async () => {
    const alice = await signedIn("alice", 60_000);
    const refused = async (body: unknown): Promise<unknown> => {
      const { status, body: answer } = await command("donate", alice.token, body);
      return [status, answer];
    };

    expect(await refused(gift({ amount: 250_000 }))).toEqual([402, { error: "CUP_INSUFFICIENT_COINS" }]);
    expect(await refused(gift({ cupId: "cup-2026-W50" }))).toEqual([409, { error: "CUP_NOT_CURRENT" }]);
    expect(await world.balance(alice.id)).toBe(60_000);
    expect((await command("donate", alice.token, gift())).status).toBe(200);
    expect(await refused(gift({ amount: 250_000 }))).toEqual([409, { error: "CUP_DONATION_MISMATCH" }]);
    world.clock.now = START;
    await world.wallet.adminAdjust(alice.id, "more", 50_000);
    expect(await refused(gift({ donationId: "3f1b7c52-1f0e-4f59-8f6c-7f2f3c1f9a22" }))).toEqual([409, { error: "CUP_DONATIONS_CLOSED" }]);
    expect(await world.balance(alice.id)).toBe(60_000);
    // Asked again after the start, the donation that was made is still a donation that was made.
    expect((await command("donate", alice.token, gift())).status).toBe(200);
  });

  it("POST /cup/donate is taken while check-in is open", async () => {
    const alice = await signedIn("alice", 60_000);
    world.clock.now = OPENS;
    expect(await command("donate", alice.token, gift())).toMatchObject({ status: 200, body: { cup: { state: "check_in", donated: 50_000, prizePool: 225_000 } } });
  });

  it("POST /cup/donate needs a signed-in account, and a body of a cup, one of the three amounts and a uuid", async () => {
    const alice = await signedIn("alice", 60_000);
    for (const token of [undefined, "not-a-token"]) {
      expect(await command("donate", token, gift())).toMatchObject({ status: 401, body: { error: "unauthorized" } });
    }
    const { cupId, amount, donationId } = gift() as Record<string, unknown>;
    const bad = [{ cupId, amount }, { cupId, donationId }, { amount, donationId }, gift({ amount: 50_002 }), gift({ amount: "50000" }), gift({ amount: -50_000 }), gift({ donationId: "gift" }), gift({ note: "x" })];
    for (const body of bad) {
      expect(await command("donate", alice.token, body), JSON.stringify(body)).toMatchObject({ status: 400, body: { error: "invalid_input" } });
    }
    expect((await call("GET", "/cup/donate", { token: alice.token })).status).toBe(404);
    expect((await world.schema.sql.query(`SELECT 1 FROM cup_donations`)).rows).toEqual([]);
    expect(await world.balance(alice.id)).toBe(60_000);
  });

  it("POST /cup/donate counts with the other commands of the account", async () => {
    const alice = await signedIn("alice", RICH);
    for (let sent = 0; sent < 12; sent += 1) await command(sent % 2 === 0 ? "donate" : "withdraw", alice.token, sent % 2 === 0 ? gift() : undefined);
    expect(await command("donate", alice.token, gift())).toMatchObject({ status: 429, body: { error: "rate_limited" } });
    expect(await command("register", alice.token)).toMatchObject({ status: 429, body: { error: "rate_limited" } });
  });

  it("a body that is not exactly { cupId } is refused before anything is read or written", async () => {
    const alice = await signedIn("alice", RICH);
    const bad: unknown[] = [
      {},
      { cupId: "" },
      { cupId: 7 },
      { cupId: "x".repeat(65) },
      { cupId: CUP_ID, extra: true },
      [CUP_ID],
      "cup"
    ];
    for (const body of bad) {
      expect(await command("register", alice.token, body), JSON.stringify(body)).toMatchObject({
        status: 400,
        body: { error: "invalid_input" }
      });
    }
    expect(await call("POST", "/cup/register", { token: alice.token, raw: "{not json" })).toMatchObject({
      status: 400,
      body: { error: "invalid_input" }
    });
    expect(await call("POST", "/cup/register", { token: alice.token })).toMatchObject({
      status: 400,
      body: { error: "invalid_input" }
    });
    // Too large: the server answers 413 and drops the connection, so a client sees one or the other.
    const oversized = await call("POST", "/cup/register", {
      token: alice.token,
      body: { cupId: CUP_ID, pad: "x".repeat(5_000) }
    }).then(
      (response) => `${response.status} ${response.body.error}`,
      () => "closed"
    );
    expect(["413 too_large", "closed"]).toContain(oversized);
    expect(await world.entries()).toEqual([]);
    expect(await world.balance(alice.id)).toBe(RICH);
  });

  it("anything else under /cup/ is 404", async () => {
    const alice = await signedIn("alice", RICH);
    for (const [method, path] of [
      ["GET", "/cup/nope"],
      ["GET", "/cup/register"],
      ["POST", "/cup/current"],
      ["DELETE", "/cup/register"],
      ["GET", "/cup/"]
    ] as const) {
      expect(await call(method, path, { token: alice.token }), `${method} ${path}`).toMatchObject({
        status: 404,
        body: { error: "not_found" }
      });
    }
  });

  it("a path that only begins like the cup's is not the cup's: the server answers as for any unknown path", async () => {
    for (const path of ["/cup", "/cupboard", "/cups/current"]) {
      expect(await call("GET", path), path).toMatchObject({ status: 404, body: { error: "Not found" } });
    }
  });

  it("limits how often one account may send commands, across all three", async () => {
    const alice = await signedIn("alice", RICH);
    const bob = await signedIn("bob", RICH);
    for (let sent = 0; sent < 12; sent += 1) {
      const name = ["register", "withdraw", "check-in"][sent % 3] ?? "register";
      expect((await command(name, alice.token)).status, `command ${sent}`).not.toBe(429);
    }
    const balance = await world.balance(alice.id);

    expect(await command("register", alice.token)).toMatchObject({ status: 429, body: { error: "rate_limited" } });
    expect(await command("withdraw", alice.token)).toMatchObject({ status: 429, body: { error: "rate_limited" } });
    expect(await world.balance(alice.id)).toBe(balance);
    // Another account is not held back by it, and the window ends.
    expect((await command("register", bob.token)).status).toBe(200);
    world.clock.now += 60 * 60 * 1000;
    expect((await command("register", alice.token)).status).not.toBe(429);
  });

  it("limits how often the cup may be asked for, per account and per address", async () => {
    const alice = await signedIn("alice", RICH);
    for (let sent = 0; sent < 50; sent += 1) {
      expect((await call("GET", "/cup/current")).status).toBe(200);
    }
    expect(await call("GET", "/cup/current")).toMatchObject({ status: 429, body: { error: "rate_limited" } });
    // A signed-in account is counted on its own, not with everyone behind the same address.
    expect((await call("GET", "/cup/current", { token: alice.token })).status).toBe(200);
  });

  it("answers a browser's preflight for an allowed origin only", async () => {
    const allowed = await fetch(`${base}/cup/register`, { method: "OPTIONS", headers: { origin: ORIGIN } });
    const other = await fetch(`${base}/cup/register`, { method: "OPTIONS", headers: { origin: "http://evil.test" } });

    expect(allowed.status).toBe(204);
    expect(allowed.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
  });
});
