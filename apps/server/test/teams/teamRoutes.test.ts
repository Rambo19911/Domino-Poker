import {
  CRYSTAL_PRICE,
  depositedCoinsSchema,
  foundedTeamSchema,
  investedCoinsSchema,
  leftTeamSchema,
  removedMemberSchema,
  requestedCoinsSchema,
  TEAM_CONFIG,
  TEAM_PRICE,
  teamDeedSchema,
  WALLET_LIMIT
} from "@domino-poker/shared";
import { describe, expect, it, vi } from "vitest";

import { CREST, DAY, describeTeamsOverHttp, idOf, newPress, NOBODY, NOWHERE, ORIGIN, type Name } from "./teamWorld.js";

/** What one can do in Teams, over HTTP. What a deed does, and what two at once do to each other, is proved in `storageContract.ts`. */

const HOUR = 3_600_000;
const { maxMembers, disbandDays, rejoinDays, awayDays, reasonLength, trustDays, trustGames } = TEAM_CONFIG;

describeTeamsOverHttp("what one can do in Teams", (world) => {
  const { turned, sql, join, keyOf, pay, purseOf, trust, send, press, wish, found, letIn, ask, annsTeam, now, pass } = world;
  const isNew = { isNew: true };
  /** Every route with a body that it takes, about a team, a player and a request. */
  const bodies = (teamId: string, player: string, requestId: string): Readonly<Record<string, object>> => ({
    create: wish("Foxes", "FOX"),
    apply: { teamId },
    "apply/cancel": { teamId },
    "apply/read": { teamId },
    seen: { ended: 1 },
    "applications/answer": { teamId, player, accept: true },
    leave: { teamId },
    keep: { teamId },
    disband: { teamId, on: true },
    leader: { teamId, player },
    remove: { teamId, player },
    deposit: { teamId, pressId: newPress(), amount: 1 },
    invest: { teamId, pressId: newPress(), amount: 1 },
    request: { teamId, pressId: newPress(), amount: 1, reason: "The cup" },
    "request/cancel": { teamId, requestId },
    decline: { teamId, requestId },
    grant: { teamId, items: [{ requestId, amount: 1 }] },
    give: { teamId, pressId: newPress(), player, amount: 1 }
  });
  /** Everything these deeds change. */
  const standing = async (): Promise<unknown> => {
    const tables = ["teams", "team_members", "team_departures", "team_applications", "team_requests", "team_ledger", "crystal_investments", "coin_balances"];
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
    // The id of a press counts for each deed by itself.
    const investment = { teamId, pressId: deposit.pressId, amount: 3 };
    expect(investedCoinsSchema.parse(await press("ann", "invest", investment))).toEqual({ amount: 3, balance: 7, isNew: true });
    expect(await press("ann", "invest", { ...investment, pressId: deposit.pressId.toUpperCase() })).toEqual({ amount: 3, balance: 7, isNew: false });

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
    expect([await purseOf("ann"), await purseOf("ben")]).toEqual([7 + 3, 7 + 2 + 3]);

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
      pass(rejoinDays * DAY);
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

    it("the crystal: the same of the account as for a deposit, then who is no member, a crystal that is whole, and coins that are missing", async () => {
      const teamId = await annsTeam();
      const invest = (who: Name, amount: number) => press(who, "invest", { teamId, pressId: newPress(), amount });
      await pay("ben", 10);
      const refusal = await invest("ben", 5);
      expect(refusal).toEqual(["409 not_ready", { notReady: { days: { done: 0, needed: trustDays }, games: { done: 0, needed: trustGames } } }]);
      expect(refusal).toEqual(await press("ben", "deposit", { teamId, pressId: newPress(), amount: 5 }));
      for (const name of ["ben", "cid"]) await trust(name);
      expect([await invest("ben", 11), await invest("cid", 5), await invest("ghost", 5)]).toEqual(["409 insufficient_coins", "409 not_member", "409 gone"]);
      await sql(`UPDATE teams SET invested = @1`, CRYSTAL_PRICE - 4);
      expect(await invest("ben", WALLET_LIMIT)).toEqual({ amount: 4, balance: 6, isNew: true });
      expect([await invest("ben", 1), await invest("ben", 7)]).toEqual(["409 finished", "409 finished"]);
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
      pass(awayDays * DAY);
      await sql(`UPDATE users SET last_seen_at = ${now()} WHERE id = @1`, idOf("ann"));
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
      pass(disbandDays * DAY);
      expect([await disband("ann", false), await keep("ben")]).toEqual(["409 too_late", "409 too_late"]);
      pass(-1);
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
      expect(real.filter(([, answer]) => typeof answer !== "string")).toEqual([["apply/read", { read: true }], ["seen", { read: true }]]);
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
        pass(HOUR);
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
        ...["create", "deposit", "invest", "request", "give"].flatMap((path) => ["", "press", "\0"].map((pressId) => [path, { pressId }] as const)),
        ...["deposit", "invest", "request", "give"].flatMap((path) => [0, -1, WALLET_LIMIT + 1, "5", null].map((amount) => [path, { amount }] as const)),
        ...[0, -1, 1.5, WALLET_LIMIT + 1].map((amount) => ["grant", { items: [{ requestId, amount }] }] as const),
        ["grant", { items: [] }],
        ["grant", { items: Array(maxMembers + 1).fill({ requestId, amount: 1 }) }],
        ["grant", { items: [{ requestId, amount: 1, userId: idOf("ben") }] }],
        ...["apply", "leave", "keep", "deposit", "invest"].flatMap((path) => ["", "\0", "x".repeat(65), "a b"].map((id) => [path, { teamId: id }] as const)),
        ...["request/cancel", "decline"].map((path) => [path, { requestId: "\0" }] as const),
        ...["remove", "decline", "request"].flatMap((path) => ["x".repeat(reasonLength + 1), "a\0b", null].map((reason) => [path, { reason }] as const)),
        ...["", "owl", "1-1-1-1-2", "1-1-1-1-2-1-v2", "1-1-1-1-2-1-v1 ", "<b>"].map((crest) => ["create", { crest }] as const)
      ];
      for (const [path, wrong] of wrongs) await refusedBody(path, { ...right[path], ...wrong });
      // What the crystal paid is seen by the same path, and never together with an ending.
      const saw = { teamId, day: "20270115" };
      for (const wrong of [{ day: undefined }, { teamId: undefined }, { day: 20_270_115 }, { day: "2027011" }, { day: "202701155" }, { day: "today" }, { ended: 1 }, { level: 5 }, { userId: idOf("ben") }]) await refusedBody("seen", { ...saw, ...wrong });
      for (const wrong of [{ level: 0 }, { level: 31 }, { level: "5" }, { teamId: undefined }, { ended: 1 }]) await refusedBody("seen", { teamId, level: 5, ...wrong });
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
      pass(HOUR - 1);
      expect(await apply("ben")).toBe("429 rate_limited");
      pass(1);
      expect(await apply("ben")).toEqual(isNew);
    });

    it("what the team reads in its chat and its books is counted together, 60 an hour; answering those who ask is not held up by it", async () => {
      const teamId = await annsTeam();
      const told = bodies(NOWHERE, NOBODY, NOWHERE);
      const { create, leave, keep, disband, leader, remove, deposit, invest, request, give } = told;
      // One was the founding of the team.
      expect(await times(50, () => press("ann", "leave", leave))).toEqual(["409 not_member"]);
      const deeds = { create, keep, disband, leader, remove, deposit, invest, request, give };
      for (const [path, body] of Object.entries(deeds)) expect([path, await press("ann", path, body)]).not.toEqual([path, "429 rate_limited"]);
      for (const [path, body] of Object.entries({ leave, ...deeds })) expect([path, await press("ann", path, body)]).toEqual([path, "429 rate_limited"]);

      const requestId = await ask("ben", teamId, 5);
      expect(await press("ann", "grant", { teamId, items: [{ requestId, amount: 5 }] })).toEqual(isNew);
      const others = ["apply/cancel", "apply/read", "seen", "applications/answer", "request/cancel", "decline", "grant"];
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
      turned.isOn = false;
      for (const [path, body] of Object.entries(bodies(teamId, await keyOf("ben"), requestId))) {
        expect([path, await press("ann", path, body), await press(null, path, body)]).toEqual([path, "503 switched_off", "503 switched_off"]);
      }
      expect(await standing()).toEqual(before);
      turned.isOn = true;
      expect(await press("ann", "grant", { teamId, items: [{ requestId, amount: 5 }] })).toEqual(isNew);
    });

    it("payouts: nothing leaves the bank and nobody is removed, and all else goes on", async () => {
      const teamId = await annsTeam();
      const requestId = await ask("ben", teamId, 5);
      turned.arePayoutsOn = false;
      const player = await keyOf("ben");
      const { grant, give, remove, decline } = bodies(teamId, player, requestId);
      expect([await press("ann", "grant", grant), await press("ann", "give", give), await press("ann", "remove", remove)]).toEqual(Array(3).fill("503 switched_off"));
      expect(await press("ann", "decline", decline)).toEqual(isNew);
      expect(await press("ben", "leave", { teamId })).toEqual({ closed: false });
    });

    it("the crystal: nobody puts coins into it, and all else goes on; on again it takes them", async () => {
      const teamId = await annsTeam();
      await trust("ben");
      await pay("ben", 10);
      const investment = { teamId, pressId: newPress(), amount: 4 };
      expect(await press("ben", "invest", investment)).toEqual({ amount: 4, balance: 6, isNew: true });
      const before = await standing();
      turned.isCrystalOn = false;
      // Also to who is not ready or no member, and to a press that was done before.
      for (const who of ["ann", "ben", "cid"]) expect(await press(who, "invest", investment)).toBe("503 switched_off");
      expect(await standing()).toEqual(before);
      expect(await press("ben", "deposit", { teamId, pressId: newPress(), amount: 1 })).toEqual({ balance: 5, isNew: true });
      turned.isCrystalOn = true;
      expect(await press("ben", "invest", { ...investment, pressId: newPress() })).toEqual({ amount: 4, balance: 1, isNew: true });
    });
  });
});
