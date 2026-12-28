import type { AddressInfo } from "node:net";

import {
  depositedCoinsSchema,
  foundedTeamSchema,
  leftTeamSchema,
  removedMemberSchema,
  requestedCoinsSchema,
  TEAM_CONFIG,
  TEAM_PRICE,
  teamDeedSchema,
  teamRefusedSchema,
  WALLET_LIMIT
} from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createHealthHttpServer } from "../../src/httpServer.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { createTeamHandler } from "../../src/teams/teamRoutes.js";
import { TeamService } from "../../src/teams/TeamService.js";
import { FakeClock } from "../cup/fakeClock.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { expectNoAccountIds, type SentText } from "../noAccountIds.js";

/** Teams over HTTP. What a deed does, and what two at once do to each other, is proved in `storageContract.ts`. */

const ORIGIN = "http://localhost:3000";
const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const { maxMembers, disbandDays, rejoinDays, awayDays, reasonLength, trustDays, trustGames } = TEAM_CONFIG;
const CREST = "3-7-12-4-11-2-v1";
/** A team, a request and a player that never were. */
const NOWHERE = "nowhere_nowhere_nowher";
const NOBODY = "0123456789abcdef0123456789abcdef";

type Name = string;
const idOf = (name: Name): string => `account-${name}`;
let presses = 0;
/** What a page makes for each press. */
const newPress = (): string => `abcdef00-0000-4000-8000-${String((presses += 1)).padStart(12, "0")}`;

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, drop: async () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("team_routes");
  const storage = await PostgresStorage.open(schema.url);
  const drop = async () => {
    await storage.close();
    await schema.drop();
  };
  return { storage, drop };
};

/** SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("teams over HTTP on $name", ({ open, available }) => {
  describe.runIf(available)("with the accounts it keeps", () => {
    let storage: SqliteStorage | PostgresStorage;
    let drop: () => Promise<void>;
    let clock: FakeClock;
    let server: ReturnType<typeof createHealthHttpServer>;
    let isOn: boolean;
    let arePayoutsOn: boolean;
    /** Every answer of the test: none may name an account by its id. */
    let sent: SentText[];

    beforeEach(async () => {
      ({ storage, drop } = await open());
      clock = new FakeClock(NOW);
      [isOn, arePayoutsOn, sent] = [true, true, []];
      // Somebody was here just before the server started: whoever is away then is known two minutes later.
      await join("early");
      await sql(`UPDATE users SET last_seen_at = ${NOW - 1}`);
      const service = await TeamService.start({
        db: storage, accounts: storage, words: { list: () => ["bad"], filter: (text) => text.replaceAll("bad", "****") }, onBalance: () => undefined,
        onlineSince: () => undefined, arePayoutsOn: () => arePayoutsOn, clock: clock.now
      });
      const auth = {
        resolveToken: async (token: string) => {
          if (token === "broken") throw Object.assign(new Error(`no row for ${idOf("ann")}`), { code: "08006" });
          const user = await storage.getUserById(idOf(token));
          if (user !== undefined) return { id: user.id, publicKey: user.publicKey, username: user.username, avatar: user.avatar, avatarVersion: user.updatedAt };
          // Deleted a moment after the token was read.
          return token === "ghost" ? { id: idOf(token), publicKey: NOBODY as never, username: token, avatar: "avatar-01", avatarVersion: 1 } : undefined;
        }
      };
      server = createHealthHttpServer({ apiHandlers: [createTeamHandler({ auth, service, accounts: storage, isOn: () => isOn, webOrigins: [ORIGIN], clock: clock.now, dev: false })] });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      for (const name of ["ann", "ben", "cid"]) await join(name);
    });

    afterEach(async () => {
      await new Promise((resolve) => server.close(resolve));
      await drop();
      expectNoAccountIds(sent, ["account-"]);
    });

    const sql = (text: string, ...values: readonly (string | number)[]): Promise<unknown> =>
      storage.runScript(
        (function* () {
          return yield { sql: text, values };
        })(),
        () => true
      );
    const join = async (name: Name): Promise<void> => {
      const at = clock.now();
      await storage.createUser({ id: idOf(name), username: name, usernameNorm: name, passwordHash: "x", avatar: "avatar-01", createdAt: at, updatedAt: at });
    };
    const keyOf = async (name: Name): Promise<string> => (await storage.getUserById(idOf(name)))!.publicKey;
    const pay = (name: Name, coins: number) => storage.applyLedger({ id: newPress(), userId: idOf(name), delta: coins, reason: "admin_adjust", ref: newPress(), now: NOW });
    const purseOf = (name: Name): Promise<number> => storage.getBalance(idOf(name));
    /** The account has its days and its games from now on. */
    const trust = async (name: Name): Promise<void> => {
      await sql(`UPDATE users SET created_at = ${NOW - trustDays * DAY} WHERE id = @1`, idOf(name));
      for (let n = 0; n < trustGames; n += 1) {
        await storage.recordGameResult({ id: `${name} ${n}`, userId: idOf(name), mode: "mp", placement: 4, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt: NOW });
      }
    };

    /** `who`: `null` is a guest. */
    const send = async (who: Name | null, method: string, path: string, body?: unknown): Promise<Response> => {
      const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
        method,
        headers: { origin: ORIGIN, ...(who === null ? {} : { authorization: `Bearer ${who}` }) },
        ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) })
      });
      sent.push({ what: `${method} ${path} to ${who}`, text: await response.clone().text() });
      return response;
    };
    /** What a press comes to: the answer, or the status with the whole refusal. */
    const press = async (who: Name | null, path: string, body?: unknown): Promise<unknown> => {
      const response = await send(who, "POST", `/teams/${path}`, body);
      const answer: unknown = await response.json();
      if (response.status === 200) return answer;
      if (response.status === 409 || response.status === 503) expect(teamRefusedSchema.parse(answer)).toEqual(answer);
      const { error, ...more } = answer as { error: string };
      return Object.keys(more).length === 0 ? `${response.status} ${error}` : [`${response.status} ${error}`, more];
    };

    const wish = (name = "Night Owls", tag = "OWL") => ({ pressId: newPress(), name, tag, crest: CREST });
    const found = async (leader: Name, name?: string, tag?: string): Promise<string> => {
      await pay(leader, TEAM_PRICE);
      return foundedTeamSchema.parse(await press(leader, "create", wish(name, tag))).teamId;
    };
    const letIn = async (leader: Name, teamId: string, player: Name): Promise<void> => {
      expect(await press(player, "apply", { teamId })).toEqual({ isNew: true });
      expect(await press(leader, "applications/answer", { teamId, player: await keyOf(player), accept: true })).toEqual({ isNew: true });
    };
    const bank = (teamId: string, coins: number) => sql(`UPDATE teams SET bank = @1 WHERE id = @2`, coins, teamId);
    const ask = async (who: Name, teamId: string, amount: number): Promise<string> =>
      requestedCoinsSchema.parse(await press(who, "request", { teamId, pressId: newPress(), amount, reason: "The cup" })).requestId;

    /** Ann leads a team with 1,000 coins in its bank, and Ben is in it. */
    const annsTeam = async (): Promise<string> => {
      const teamId = await found("ann");
      await letIn("ann", teamId, "ben");
      await bank(teamId, 1_000);
      return teamId;
    };
    const isNew = { isNew: true };
    /** Every route with a body that it takes, about a team, a player and a request. */
    const bodies = (teamId: string, player: string, requestId: string): Readonly<Record<string, object>> => ({
      create: wish("Foxes", "FOX"),
      apply: { teamId },
      "apply/cancel": { teamId },
      "apply/read": { teamId },
      "applications/answer": { teamId, player, accept: true },
      leave: { teamId },
      keep: { teamId },
      disband: { teamId, on: true },
      leader: { teamId, player },
      remove: { teamId, player },
      deposit: { teamId, pressId: newPress(), amount: 1 },
      request: { teamId, pressId: newPress(), amount: 1, reason: "The cup" },
      "request/cancel": { teamId, requestId },
      decline: { teamId, requestId },
      grant: { teamId, items: [{ requestId, amount: 1 }] },
      give: { teamId, pressId: newPress(), player, amount: 1 }
    });
    /** Everything these deeds change. */
    const standing = async (): Promise<unknown> => {
      const tables = ["teams", "team_members", "team_departures", "team_applications", "team_requests", "team_ledger", "coin_balances"];
      return Promise.all(tables.map((table) => sql(`SELECT * FROM ${table} ORDER BY 1, 2`)));
    };

    it("a member who grants a request is refused: only the leader gives", async () => {
      const teamId = await annsTeam();
      const requestId = await ask("ben", teamId, 100);
      expect(await press("ben", "grant", { teamId, items: [{ requestId, amount: 100 }] })).toBe("409 not_leader");
      expect(await purseOf("ben")).toBe(0);
    });

    it("a team lives from its founding to its end by these routes, and every answer has its form", async () => {
      await pay("ann", TEAM_PRICE + 50);
      await trust("ann");
      const wishes = wish("  Night   Owls ", "owl");
      const { teamId, balance } = foundedTeamSchema.parse(await press("ann", "create", wishes));
      expect(balance).toBe(50);
      expect(await press("ann", "create", wishes)).toEqual({ teamId, balance, isNew: false });
      expect(await sql("SELECT name, tag, crest FROM teams")).toEqual([expect.objectContaining({ name: "Night Owls", tag: "OWL", crest: CREST })]);
      const [ben, cid] = [await keyOf("ben"), await keyOf("cid")];

      // Cid is refused, reads it, asks again and takes it back; Ben is let in.
      expect([await press("cid", "apply", { teamId }), await press("cid", "apply", { teamId })]).toEqual([isNew, { isNew: false }]);
      expect(await press("ann", "applications/answer", { teamId, player: cid, accept: false })).toEqual(isNew);
      expect(await sql("SELECT refused_at FROM team_applications")).toHaveLength(1);
      expect(await press("cid", "apply/read", { teamId })).toEqual({ read: true });
      expect(await sql("SELECT refused_at FROM team_applications")).toHaveLength(0);
      expect([await press("cid", "apply", { teamId }), await press("cid", "apply/cancel", { teamId })]).toEqual([isNew, isNew]);
      await letIn("ann", teamId, "ben");

      const deposit = { teamId, pressId: newPress(), amount: 40 };
      expect(depositedCoinsSchema.parse(await press("ann", "deposit", deposit))).toEqual({ balance: 10, isNew: true });
      // In whatever case the id is written, it is the same press.
      expect(await press("ann", "deposit", { ...deposit, pressId: deposit.pressId.toUpperCase() })).toEqual({ balance: 10, isNew: false });

      const request = { teamId, pressId: newPress(), amount: 9, reason: " For a bad cup " };
      const { requestId } = requestedCoinsSchema.parse(await press("ben", "request", request));
      expect(await press("ben", "request", request)).toEqual({ requestId, isNew: false });
      expect(await press("ben", "request/cancel", { teamId, requestId })).toEqual(isNew);
      const declined = await ask("ben", teamId, 9);
      expect(await press("ann", "decline", { teamId, requestId: declined, reason: "Not now" })).toEqual(isNew);
      const granted = await ask("ben", teamId, 9);
      const items = [{ requestId: granted, amount: 7 }];
      expect([await press("ann", "grant", { teamId, items }), await press("ann", "grant", { teamId, items })]).toEqual([isNew, { isNew: false }]);
      expect(await sql("SELECT reason, state, answer FROM team_requests ORDER BY state")).toEqual([
        expect.objectContaining({ reason: "The cup", state: "approved", answer: null }),
        expect.objectContaining({ reason: "For a **** cup", state: "cancelled", answer: null }),
        expect.objectContaining({ reason: "The cup", state: "declined", answer: "Not now" })
      ]);
      const gift = { teamId, pressId: newPress(), player: ben, amount: 2 };
      expect([await press("ann", "give", gift), await press("ann", "give", gift)]).toEqual([isNew, { isNew: false }]);
      expect(await press("ann", "give", { teamId, pressId: newPress(), player: null, amount: 3 })).toEqual(isNew);
      expect([await purseOf("ann"), await purseOf("ben")]).toEqual([10 + 3, 7 + 2 + 3]);

      await letIn("ann", teamId, "cid");
      expect(removedMemberSchema.parse(await press("ann", "remove", { teamId, player: cid, reason: "Too bad" }))).toEqual({ share: 0 });
      expect(await sql("SELECT reason FROM team_departures")).toEqual([expect.objectContaining({ reason: "Too ****" })]);
      expect(await press("ann", "leader", { teamId, player: ben })).toEqual(isNew);
      expect([await press("ben", "disband", { teamId, on: true }), await press("ben", "disband", { teamId, on: true })]).toEqual([isNew, { isNew: false }]);
      expect(await press("ben", "disband", { teamId, on: false })).toEqual(isNew);
      expect(await press("ben", "disband", { teamId, on: true })).toEqual(isNew);
      expect(teamDeedSchema.parse(await press("ann", "keep", { teamId }))).toEqual(isNew);
      // Ben, who disbanded it, is out with that.
      expect(await sql("SELECT user_id FROM team_members")).toEqual([expect.objectContaining({ user_id: idOf("ann") })]);
      expect(leftTeamSchema.parse(await press("ann", "leave", { teamId }))).toEqual({ closed: true });
    });

    describe("what is refused, and why", () => {
      it("founding: the name, the tag, a team one is in, and coins that are missing", async () => {
        const as = (change: object) => press("ben", "create", { ...wish("Foxes", "FOX"), ...change });
        await found("ann");
        expect(await as({})).toBe("409 insufficient_coins");
        await pay("ben", TEAM_PRICE);
        const [long, twoAlphabets] = ["x".repeat(TEAM_CONFIG.nameLength.max + 1), "Fox\u0436"];
        expect([await as({ name: " a " }), await as({ name: long }), await as({ name: "Fox\0es" }), await as({ name: twoAlphabets }), await as({ name: "Bad fox" }), await as({ name: "night-owls" })]).toEqual(
          ["too_short", "too_long", "sign", "two_alphabets", "not_allowed", "taken"].map((why) => `409 name_${why}`)
        );
        expect([await as({ tag: "" }), await as({ tag: "FOXES" }), await as({ tag: "F1" }), await as({ tag: twoAlphabets }), await as({ tag: "bad" }), await as({ tag: "owl" })]).toEqual(
          ["too_short", "too_long", "sign", "two_alphabets", "not_allowed", "taken"].map((why) => `409 tag_${why}`)
        );
        expect(await press("ann", "create", wish("Foxes", "FOX"))).toBe("409 in_team");
        expect(await press("ghost", "create", wish("Foxes", "FOX"))).toBe("409 gone");
        expect([await sql("SELECT id FROM teams"), await purseOf("ben")]).toEqual([[expect.anything()], TEAM_PRICE]);
      });

      it("coming in: a full team, a team one is in, the days one waits, and who has not asked", async () => {
        const owls = await found("ann");
        await letIn("ann", owls, "ben");
        await pay("cid", TEAM_PRICE);
        const foxes = foundedTeamSchema.parse(await press("cid", "create", wish("Foxes", "FOX"))).teamId;
        const answer = async (who: Name, teamId: string, player: string, accept: boolean) => press(who, "applications/answer", { teamId, player, accept });
        const [ben, cid] = [await keyOf("ben"), await keyOf("cid")];

        expect([await press("ben", "apply", { teamId: foxes }), await press("ben", "apply", { teamId: owls })]).toEqual(["409 in_team", "409 in_team"]);
        expect([await press("ben", "apply", { teamId: NOWHERE }), await press("ghost", "apply", { teamId: owls })]).toEqual(["409 gone", "409 gone"]);
        expect([await press("ben", "apply/cancel", { teamId: foxes }), await press("ben", "apply/read", { teamId: foxes })]).toEqual(["409 gone", { read: true }]);
        await join("dan");
        const dan = await keyOf("dan");
        await press("dan", "apply", { teamId: owls });
        for (const accept of [true, false]) {
          for (const who of ["ben", "cid", "dan"]) expect(await answer(who, owls, dan, accept)).toBe("409 not_leader");
          expect(await answer("ben", owls, NOBODY, accept)).toBe("409 not_leader");
          expect(await answer("ann", owls, NOBODY, accept)).toBe("409 gone");
          expect(await answer("cid", foxes, dan, accept)).toBe("409 gone");
        }
        expect(await answer("cid", foxes, ben, true)).toBe("409 in_team");
        expect(await answer("ann", owls, cid, false)).toBe("409 gone");

        // Who leaves by themselves waits before another team, and not before the old one.
        expect(await press("ben", "leave", { teamId: owls })).toEqual({ closed: false });
        expect(await press("ben", "apply", { teamId: foxes })).toBe("409 waits");
        expect(await press("ben", "apply", { teamId: owls })).toEqual(isNew);
        clock.advance(rejoinDays * DAY);
        expect(await press("ben", "apply", { teamId: foxes })).toEqual(isNew);
        await press("dan", "apply", { teamId: owls });

        for (let n = 1; n < maxMembers; n += 1) {
          await join(`m${n}`);
          await letIn("ann", owls, `m${n}`);
        }
        expect([await answer("ann", owls, dan, true), await press("dan", "apply", { teamId: owls })]).toEqual(["409 full", "409 full"]);
        expect(await sql("SELECT user_id FROM team_members")).toHaveLength(maxMembers + 1);
      });

      it("deposits: an account that is too new hears how far it is, and then who is no member and has no coins", async () => {
        const teamId = await annsTeam();
        const deposit = (who: Name, amount: number) => press(who, "deposit", { teamId, pressId: newPress(), amount });
        await pay("ben", 10);
        expect(await deposit("ben", 5)).toEqual(["409 not_ready", { notReady: { days: { done: 0, needed: trustDays }, games: { done: 0, needed: trustGames } } }]);
        for (const name of ["ben", "cid"]) await trust(name);
        expect([await deposit("ben", 11), await deposit("cid", 5), await deposit("ghost", 5)]).toEqual(["409 insufficient_coins", "409 not_member", "409 gone"]);
        expect(await deposit("ben", 10)).toEqual({ balance: 0, isNew: true });
      });

      it("requests: one at a time, with a reason, of a member; and only the one who asked takes it back", async () => {
        const teamId = await annsTeam();
        const request = (who: Name, reason: string) => press(who, "request", { teamId, pressId: newPress(), amount: 5, reason });
        expect([await request("ben", "  "), await request("cid", "The cup")]).toEqual(["409 invalid_reason", "409 not_member"]);
        const requestId = await ask("ben", teamId, 5);
        expect(await request("ben", "The cup")).toBe("409 one_request");
        const cancel = (who: Name) => press(who, "request/cancel", { teamId, requestId });
        expect([await cancel("ann"), await cancel("cid"), await cancel("ben"), await cancel("ben")]).toEqual(["409 gone", "409 gone", isNew, "409 gone"]);
        const decline = (who: Name) => press(who, "decline", { teamId, requestId });
        expect([await decline("ben"), await decline("ann")]).toEqual(["409 not_leader", "409 gone"]);
      });

      it("coins of the bank: only by the leader, as many as it has, no more than was asked, to who is there and has room", async () => {
        const teamId = await annsTeam();
        const ben = await keyOf("ben");
        const give = (who: Name, player: string | null, amount: number) => press(who, "give", { teamId, pressId: newPress(), player, amount });
        const requestId = await ask("ben", teamId, 1_001);
        const grant = (who: Name, amount: number, id = requestId) => press(who, "grant", { teamId, items: [{ requestId: id, amount }] });

        expect([await give("ben", ben, 1), await give("cid", null, 1), await grant("cid", 1)]).toEqual(Array(3).fill("409 not_leader"));
        expect([await give("ann", ben, 1_001), await give("ann", null, 501), await grant("ann", 1_001)]).toEqual(Array(3).fill("409 insufficient_bank"));
        expect([await grant("ann", 1_002), await grant("ann", 1, NOWHERE)]).toEqual(["409 more_than_asked", "409 gone"]);
        // Nobody has this key: that is not everybody.
        expect([await give("ann", NOBODY, 1), await give("ann", await keyOf("cid"), 1), await give("ben", NOBODY, 1)]).toEqual(["409 not_member", "409 not_member", "409 not_leader"]);

        await pay("ben", WALLET_LIMIT - 3);
        const full = ["409 wallet_full", { walletFull: { name: "ben", room: 3 } }];
        expect([await give("ann", ben, 4), await give("ann", null, 4), await grant("ann", 4)]).toEqual([full, full, full]);
        expect([await purseOf("ann"), await purseOf("ben")]).toEqual([0, WALLET_LIMIT - 3]);
        expect(await give("ann", ben, 3)).toEqual(isNew);
      });

      it("removing and leading: only by the leader, a member, not themself, and nobody who is away", async () => {
        const teamId = await annsTeam();
        const [ann, ben, cid] = [await keyOf("ann"), await keyOf("ben"), await keyOf("cid")];
        const about = (path: "remove" | "leader") => (who: Name, player: string) => press(who, path, { teamId, player });
        for (const deed of [about("remove"), about("leader")]) {
          expect([await deed("ben", ann), await deed("cid", ben), await deed("ben", NOBODY)]).toEqual(Array(3).fill("409 not_leader"));
          expect([await deed("ann", cid), await deed("ann", NOBODY)]).toEqual(["409 not_member", "409 not_member"]);
        }
        expect(await about("remove")("ann", ann)).toBe("409 yourself");
        clock.advance(awayDays * DAY);
        await sql(`UPDATE users SET last_seen_at = ${clock.now()} WHERE id = @1`, idOf("ann"));
        expect(await about("leader")("ann", ben)).toBe("409 away");
      });

      it("leaving, disbanding and saving: who may, and until when", async () => {
        const teamId = await annsTeam();
        const disband = (who: Name, on: boolean) => press(who, "disband", { teamId, on });
        const keep = (who: Name) => press(who, "keep", { teamId });
        expect([await press("cid", "leave", { teamId }), await keep("cid"), await keep("ben")]).toEqual(["409 not_member", "409 not_member", "409 not_disbanding"]);
        expect([await disband("ben", true), await disband("ben", false), await disband("cid", true)]).toEqual(Array(3).fill("409 not_leader"));

        expect(await disband("ann", true)).toEqual(isNew);
        expect(await keep("ann")).toBe("409 not_yours");
        clock.advance(disbandDays * DAY);
        expect([await disband("ann", false), await keep("ben")]).toEqual(["409 too_late", "409 too_late"]);
        clock.advance(-1);
        expect(await keep("ben")).toEqual(isNew);
        const requestId = await ask("ben", teamId, 1);
        expect(await press("ben", "grant", { teamId, items: [{ requestId, amount: 1 }] })).toBe("409 payouts_wait");
        expect(await press("ben", "give", { teamId, pressId: newPress(), player: null, amount: 1 })).toBe("409 payouts_wait");
      });

      it("a stranger is answered about a team, its members and its requests as about what never was", async () => {
        const teamId = await annsTeam();
        const requestId = await ask("ben", teamId, 5);
        await trust("cid");
        const before = await standing();
        const about = async (team: string, player: string, request: string) => {
          const { create: _, apply: __, ...others } = bodies(team, player, request);
          return Promise.all(Object.entries(others).map(async ([path, body]) => [path, await press("cid", path, body)]));
        };
        const real = await about(teamId, await keyOf("ben"), requestId);
        expect(real).toEqual(await about(NOWHERE, NOBODY, NOWHERE));
        expect(real.filter(([, answer]) => typeof answer !== "string")).toEqual([["apply/read", { read: true }]]);
        expect(await standing()).toEqual(before);
      });
    });

    describe("what comes in", () => {
      it("only an account is answered, by its token", async () => {
        for (const [path, body] of Object.entries(bodies(NOWHERE, NOBODY, NOWHERE))) {
          expect([path, await press(null, path, body), await press("nobody", path, body)]).toEqual([path, "401 unauthorized", "401 unauthorized"]);
        }
      });

      it("a body that is not exactly as it should be is refused, and one that names who acts too", async () => {
        const teamId = await annsTeam();
        const requestId = await ask("ben", teamId, 5);
        await trust("ann");
        await pay("ann", TEAM_PRICE);
        const right = bodies(teamId, await keyOf("ben"), requestId);
        const before = await standing();
        const refusedBody = async (path: string, body: unknown): Promise<void> => {
          // Such a body counts as a press.
          clock.advance(HOUR);
          expect(await press("ann", path, body), `${path} ${JSON.stringify(body)}`).toBe("400 invalid_input");
        };
        for (const [path, body] of Object.entries(right)) {
          for (const broken of [undefined, "{", "[]", "null", {}]) await refusedBody(path, broken);
          for (const who of ["userId", "leaderId", "founderId", "memberId", "me"]) await refusedBody(path, { ...body, [who]: idOf("ben") });
          for (const [field, value] of Object.entries(body)) {
            const { [field]: _, ...without } = body as Record<string, unknown>;
            await refusedBody(path, without);
            for (const wrong of [[], {}, 1.5, ...(typeof value === "boolean" ? ["true"] : [true])]) await refusedBody(path, { ...body, [field]: wrong });
          }
        }
        // An account's id is no key of a player, and a page's id of a press is a UUID.
        const wrongs: readonly (readonly [string, object])[] = [
          ...["applications/answer", "leader", "remove", "give"].map((path) => [path, { player: idOf("ben") }] as const),
          ...["applications/answer", "leader", "remove"].map((path) => [path, { player: null }] as const),
          ...["create", "deposit", "request", "give"].flatMap((path) => ["", "press", "\0"].map((pressId) => [path, { pressId }] as const)),
          ...["deposit", "request", "give"].flatMap((path) => [0, -1, WALLET_LIMIT + 1, "5", null].map((amount) => [path, { amount }] as const)),
          ...[0, -1, 1.5, WALLET_LIMIT + 1].map((amount) => ["grant", { items: [{ requestId, amount }] }] as const),
          ["grant", { items: [] }],
          ["grant", { items: Array(maxMembers + 1).fill({ requestId, amount: 1 }) }],
          ["grant", { items: [{ requestId, amount: 1, userId: idOf("ben") }] }],
          ...["apply", "leave", "keep", "deposit"].flatMap((path) => ["", "\0", "x".repeat(65), "a b"].map((id) => [path, { teamId: id }] as const)),
          ...["request/cancel", "decline"].map((path) => [path, { requestId: "\0" }] as const),
          ...["remove", "decline", "request"].flatMap((path) => ["x".repeat(reasonLength + 1), "a\0b", null].map((reason) => [path, { reason }] as const)),
          ...["", "owl", "1-1-1-1-2", "1-1-1-1-2-1-v2", "1-1-1-1-2-1-v1 ", "<b>"].map((crest) => ["create", { crest }] as const)
        ];
        for (const [path, wrong] of wrongs) await refusedBody(path, { ...right[path], ...wrong });
        // Too long to be read to its end: whoever sends it hears nothing.
        await expect(press("ann", "deposit", JSON.stringify({ ...right.deposit, more: "x".repeat(5_000) }))).rejects.toThrow("fetch failed");
        expect(await standing()).toEqual(before);

        // The longest reason there is, as a player counts it.
        const another = await ask("ben", teamId, 5);
        expect(await press("ann", "decline", { teamId, requestId: another, reason: ` ${"\u{1F3C6}".repeat(reasonLength)} ` })).toEqual(isNew);
      });

      it("another path, or another way to ask, is not there; a page of the game may ask, and a path beside it is not this one's", async () => {
        for (const [method, path] of [["GET", "/teams/create"], ["POST", "/teams/"], ["POST", "/teams/createx"], ["POST", "/teams/apply/"], ["DELETE", "/teams/leave"]] as const) {
          const response = await send("ann", method, path);
          expect([path, response.status, await response.json()]).toEqual([path, 404, { error: "not_found" }]);
        }
        for (const path of ["/teams", "/teamsters"]) expect(await (await send("ann", "POST", path)).json()).toEqual({ error: "Not found" });
        const asked = await send(null, "OPTIONS", "/teams/leave");
        expect([asked.status, asked.headers.get("access-control-allow-origin")]).toEqual([204, ORIGIN]);
        const answered = await send("ann", "POST", "/teams/leave", { teamId: NOWHERE });
        expect([answered.headers.get("access-control-allow-origin"), answered.headers.get("cache-control")]).toEqual([ORIGIN, "no-store"]);
      });

      it("when something fails neither the answer nor the log names anybody", async () => {
        const printed = vi.spyOn(console, "error").mockImplementation(() => undefined);
        expect(await press("broken", "leave", { teamId: NOWHERE })).toBe("500 internal_error");
        expect(printed.mock.calls).toEqual([["[teams] route failed: Error 08006"]]);
        printed.mockRestore();
      });
    });

    describe("too often", () => {
      const times = async (count: number, deed: () => Promise<unknown>): Promise<unknown[]> => {
        const answers = new Set<unknown>();
        for (let n = 0; n < count; n += 1) answers.add(await deed());
        return [...answers];
      };

      it("20 applications an hour, whatever became of them; taking them back and all else is not counted with them", async () => {
        const teamId = await found("ann");
        const apply = (who: Name) => press(who, "apply", { teamId });
        for (let n = 0; n < 10; n += 1) expect([await apply("ben"), await press("ben", "apply/cancel", { teamId })]).toEqual([isNew, isNew]);
        expect(await times(10, () => press("ben", "apply", { teamId: NOWHERE }))).toEqual(["409 gone"]);
        expect([await apply("ben"), await press("ben", "leave", { teamId }), await apply("cid")]).toEqual(["429 rate_limited", "409 not_member", isNew]);
        clock.advance(HOUR - 1);
        expect(await apply("ben")).toBe("429 rate_limited");
        clock.advance(1);
        expect(await apply("ben")).toEqual(isNew);
      });

      it("what the team reads in its chat and its books is counted together, 60 an hour; answering those who ask is not held up by it", async () => {
        const teamId = await annsTeam();
        const told = bodies(NOWHERE, NOBODY, NOWHERE);
        const { create, leave, keep, disband, leader, remove, deposit, request, give } = told;
        // One was the founding of the team.
        expect(await times(51, () => press("ann", "leave", leave))).toEqual(["409 not_member"]);
        const deeds = { create, keep, disband, leader, remove, deposit, request, give };
        for (const [path, body] of Object.entries(deeds)) expect([path, await press("ann", path, body)]).not.toEqual([path, "429 rate_limited"]);
        for (const [path, body] of Object.entries({ leave, ...deeds })) expect([path, await press("ann", path, body)]).toEqual([path, "429 rate_limited"]);

        const requestId = await ask("ben", teamId, 5);
        expect(await press("ann", "grant", { teamId, items: [{ requestId, amount: 5 }] })).toEqual(isNew);
        const others = ["apply/cancel", "apply/read", "applications/answer", "request/cancel", "decline", "grant"];
        // One was Ben's application, one the grant.
        expect(await times(1_200 - 2 - others.length, () => press("ann", "grant", {}))).toEqual(["400 invalid_input"]);
        for (const path of others) expect([path, await press("ann", path, told[path])]).not.toEqual([path, "429 rate_limited"]);
        for (const path of others) expect([path, await press("ann", path, told[path])]).toEqual([path, "429 rate_limited"]);
        expect(await press("ben", "grant", told.grant)).toBe("409 not_leader");
      });
    });

    describe("switched off", () => {
      it("Teams: every route says so, to a guest too, nothing is done, and nothing is lost", async () => {
        const teamId = await annsTeam();
        const requestId = await ask("ben", teamId, 5);
        const before = await standing();
        isOn = false;
        for (const [path, body] of Object.entries(bodies(teamId, await keyOf("ben"), requestId))) {
          expect([path, await press("ann", path, body), await press(null, path, body)]).toEqual([path, "503 switched_off", "503 switched_off"]);
        }
        expect(await standing()).toEqual(before);
        isOn = true;
        expect(await press("ann", "grant", { teamId, items: [{ requestId, amount: 5 }] })).toEqual(isNew);
      });

      it("payouts: nothing leaves the bank and nobody is removed, and all else goes on", async () => {
        const teamId = await annsTeam();
        const requestId = await ask("ben", teamId, 5);
        arePayoutsOn = false;
        const player = await keyOf("ben");
        const { grant, give, remove, decline } = bodies(teamId, player, requestId);
        expect([await press("ann", "grant", grant), await press("ann", "give", give), await press("ann", "remove", remove)]).toEqual(Array(3).fill("503 switched_off"));
        expect(await press("ann", "decline", decline)).toEqual(isNew);
        expect(await press("ben", "leave", { teamId })).toEqual({ closed: false });
      });
    });
  });
});
