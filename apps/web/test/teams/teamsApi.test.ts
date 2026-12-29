// @vitest-environment happy-dom
import {
  answerApplicationSchema,
  coinRequestSchema,
  declineRequestSchema,
  depositCoinsSchema,
  disbandTeamSchema,
  foundTeamSchema,
  giveCoinsSchema,
  grantRequestsSchema,
  removeMemberSchema,
  requestCoinsSchema,
  sawEndingSchema,
  sawIncomeSchema,
  teamCommandSchema,
  teamMemberSchema
} from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";

import type { Viewer } from "../../lib/friends/viewer";
import { doTeamDeed, fetchFreeName, fetchTeamHistory, type Body, type Deed, type Outcome } from "../../lib/teams/teamsApi";
import { keyOf } from "../publicKey";
import { NOW, person } from "./answers";
import { server, startServer, type Fate } from "./server";

const ANN: Viewer = { token: "token of Ann", key: keyOf("Ann") };
const BEN: Viewer = { token: "token of Ben", key: keyOf("Ben") };
const teamId = "team-Owls";
const HUNDRED = { teamId, amount: 100 };

/** The answer to a deed, once every wait on the way is over. */
async function done<D extends Deed>(outcome: Promise<Outcome<D>>): Promise<Outcome<D>> {
  await vi.runAllTimersAsync();
  return outcome;
}
const deposit = (body: Body<"deposit"> = HUNDRED, who = ANN) => done(doTeamDeed(who, "deposit", body));
const ids = (): unknown[] => server.came.map(({ body }) => body.pressId);

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  startServer();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a press whose answer is lost", () => {
  it("is sent again by itself under the same id, and pays once", async () => {
    server.fates = ["lost"];
    expect(await deposit()).toEqual({ ok: true, said: { isNew: false, balance: 900 } });
    expect(server.came).toHaveLength(2);
    expect(new Set(ids()).size).toBe(1);
    expect([server.purse, server.bank]).toEqual([900, 100]);
  });

  it("is still the same press when the player presses again; once it is answered, the next one is another", async () => {
    server.fates = ["lost", "away"];
    expect(await deposit()).toEqual({ ok: false, refused: { error: "noConnection" } });
    expect(await deposit()).toEqual({ ok: true, said: { isNew: false, balance: 900 } });
    expect(new Set(ids()).size).toBe(1);
    expect(await deposit()).toEqual({ ok: true, said: { isNew: true, balance: 800 } });
    expect(new Set(ids()).size).toBe(2);
  });

  it("is the same press also on a page that was loaded again", async () => {
    server.fates = ["lost", "away"];
    await deposit();
    vi.resetModules();
    const { doTeamDeed: doItThere } = await import("../../lib/teams/teamsApi");
    expect(await done(doItThere(ANN, "deposit", HUNDRED))).toMatchObject({ ok: true, said: { isNew: false } });
    expect(server.bank).toBe(100);
  });

  it("once answered is not the same press as the next one, on a page that was loaded again either", async () => {
    await deposit();
    vi.resetModules();
    const { doTeamDeed: doItThere } = await import("../../lib/teams/teamsApi");
    expect(await done(doItThere(ANN, "deposit", HUNDRED))).toMatchObject({ ok: true, said: { isNew: true } });
    expect(server.bank).toBe(200);
  });

  it.each(["{", "null", '[["a press","no id"]]'])("goes out also where something else stands in its place: %s", async (kept) => {
    sessionStorage.setItem("domino-poker-team-presses", kept);
    vi.resetModules();
    const { doTeamDeed: doItThere } = await import("../../lib/teams/teamsApi");
    expect(await done(doItThere(ANN, "deposit", HUNDRED))).toMatchObject({ ok: true, said: { isNew: true } });
  });

  it("is the same press also in a browser that keeps nothing", async () => {
    vi.stubGlobal("sessionStorage", undefined);
    server.fates = ["lost", "away"];
    await deposit();
    await deposit();
    expect(server.bank).toBe(100);
  });

  it.each<Fate>([401, 429, 400, 500, "switched_off", { says: "?" }])("stays open after an answer that does not say what became of it: %j", async (fate) => {
    server.fates = ["lost", fate];
    expect((await deposit()).ok).toBe(false);
    await deposit();
    expect(new Set(ids()).size).toBe(1);
    expect(server.bank).toBe(100);
  });

  it("is over with a plain no: the next press is another one", async () => {
    server.fates = ["insufficient_coins"];
    await deposit();
    await deposit();
    expect(new Set(ids()).size).toBe(2);
  });
});

describe("which presses are one", () => {
  it("two at once are sent once, and both hear what came of it", async () => {
    const [first, second] = [doTeamDeed(ANN, "deposit", HUNDRED), doTeamDeed(ANN, "deposit", HUNDRED)];
    expect(await done(Promise.all([first, second]) as never)).toEqual(Array(2).fill({ ok: true, said: { isNew: true, balance: 900 } }));
    expect(server.came).toHaveLength(1);
  });

  it("another account, team, amount or deed is another press, and the order of the fields is none", async () => {
    server.fates = Array(12).fill("away");
    await deposit();
    await deposit({ amount: 100, teamId });
    expect(new Set(ids()).size).toBe(1);
    await deposit(HUNDRED, BEN);
    await deposit({ ...HUNDRED, teamId: "team-Foxes" });
    await deposit({ ...HUNDRED, amount: 101 });
    await done(doTeamDeed(ANN, "give", { ...HUNDRED, player: null }));
    expect(new Set(ids()).size).toBe(5);
    expect(server.came.slice(4, 6).map(({ token }) => token)).toEqual([BEN.token, BEN.token]);
  });

  it("two deeds about the same team are two, also when one is pressed before the other is answered", async () => {
    await done(Promise.all([doTeamDeed(ANN, "apply", { teamId }), doTeamDeed(ANN, "apply/cancel", { teamId })]) as never);
    expect(server.came.map(({ path }) => path)).toEqual(["apply", "apply/cancel"]);
  });
});

describe("why nothing was done", () => {
  it.each<readonly [Fate, object]>([
    ["not_leader", { error: "not_leader" }],
    ["switched_off", { error: "switched_off" }],
    [{ refused: { error: "not_ready", notReady: { days: { done: 3, needed: 5 }, games: { done: 14, needed: 20 } } } }, { error: "not_ready", notReady: { days: { done: 3, needed: 5 }, games: { done: 14, needed: 20 } } }],
    [{ refused: { error: "wallet_full", walletFull: { name: "Luna", room: 5 }, ofLater: 1 } }, { error: "wallet_full", walletFull: { name: "Luna", room: 5 } }],
    [{ refused: { error: "a_word_of_later" } }, { error: "failed" }],
    [{ says: { isNew: "?" } }, { error: "failed" }],
    [401, { error: "signedOut" }],
    [429, { error: "tooFast" }],
    [500, { error: "failed" }]
  ])("%j", async (fate, refused) => {
    server.fates = [fate];
    expect(await deposit()).toEqual({ ok: false, refused });
    expect(server.came).toHaveLength(1);
  });

  it.each<Fate>(["away", 502, 503, 504])("no connection, after one more try: %j", async (fate) => {
    server.fates = [fate, fate];
    expect(await deposit()).toEqual({ ok: false, refused: { error: "noConnection" } });
    expect(server.came).toHaveLength(2);
  });

  it("a server that does not answer at all is given up", async () => {
    vi.useRealTimers();
    const signals: (AbortSignal | null | undefined)[] = [];
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort());
    vi.stubGlobal("fetch", (_address: string, { signal }: RequestInit) => {
      signals.push(signal);
      return signal?.aborted ? Promise.reject(signal.reason) : new Promise(() => undefined);
    });
    expect(await doTeamDeed(ANN, "leave", { teamId })).toEqual({ ok: false, refused: { error: "noConnection" } });
    // Each try has its own time.
    expect(new Set(signals).size).toBe(2);
  });
});

describe("every deed", () => {
  const player = person("Ben").u;
  const isNew = { isNew: true };
  const deed = <D extends Deed>(name: D, body: Body<D>, form: z.ZodType, says: object, hasId = false) => ({ name, path: name as string, body, form, says, hasId });

  it.each([
    deed("create", { name: "Owls", tag: "OWL", crest: "3-7-12-4-11-2-v1" }, foundTeamSchema, { teamId, balance: 1, isNew: true }, true),
    deed("apply", { teamId }, teamCommandSchema, isNew),
    deed("apply/cancel", { teamId }, teamCommandSchema, isNew),
    deed("apply/read", { teamId }, teamCommandSchema, { read: true }),
    deed("seen", { ended: NOW }, sawEndingSchema, { read: true }),
    { ...deed("seen/income", { teamId, day: "20261227" }, sawIncomeSchema, { read: true }), path: "seen" },
    deed("applications/answer", { teamId, player, accept: true }, answerApplicationSchema, isNew),
    deed("leave", { teamId }, teamCommandSchema, { closed: true }),
    deed("keep", { teamId }, teamCommandSchema, isNew),
    deed("disband", { teamId, on: true }, disbandTeamSchema, isNew),
    deed("leader", { teamId, player }, teamMemberSchema, isNew),
    deed("remove", { teamId, player, reason: "Away" }, removeMemberSchema, { share: 5 }),
    deed("deposit", { teamId, amount: 1 }, depositCoinsSchema, { balance: 1, isNew: true }, true),
    deed("request", { teamId, amount: 1, reason: "The cup" }, requestCoinsSchema, { requestId: "r", isNew: true }, true),
    deed("request/cancel", { teamId, requestId: "r" }, coinRequestSchema, isNew),
    deed("decline", { teamId, requestId: "r" }, declineRequestSchema, isNew),
    deed("grant", { teamId, items: [{ requestId: "r", amount: 1 }] }, grantRequestsSchema, isNew),
    deed("give", { teamId, player: null, amount: 1 }, giveCoinsSchema, isNew, true)
  ])("$name goes to its own route in the form the server takes, and its answer is read", async ({ name, path, body, form, says, hasId }) => {
    server.fates = [{ says: { ...says, ofLater: 1 } }];
    expect(await done(doTeamDeed(ANN, name, body as never))).toEqual({ ok: true, said: says });
    const [came] = server.came;
    expect(came).toMatchObject({ path, token: ANN.token, body });
    expect(form.safeParse(came!.body).success).toBe(true);
    expect("pressId" in came!.body).toBe(hasId);
  });
});

describe("what is only read", () => {
  it("a page of the books, and the one before it", async () => {
    const row = { at: NOW, delta: -5, balance: 95, reason: "grant", member: person("Ben"), by: null };
    server.others = { history: { rows: [row], next: 7 }, "history?before=7": { rows: [{ ...row, reason: "a_word_of_later" }], next: null } };
    expect(await fetchTeamHistory(ANN.token)).toEqual({ rows: [row], next: 7 });
    expect(await fetchTeamHistory(ANN.token, 7)).toEqual({ rows: [{ ...row, reason: "a_word_of_later" }], next: null });
    expect(await fetchTeamHistory(ANN.token, 8)).toBeNull();
  });

  it("whether a name and a tag are free, whatever signs are in them", async () => {
    server.others = { "free?name=A%26tag%3D+%C5%BD": { name: "name_sign" }, "free?tag=OWL": { tag: "free" }, "free?name=Owls&tag=OWL": { name: "free", tag: "tag_taken" } };
    expect(await fetchFreeName(ANN.token, { name: "A&tag= Ž" })).toEqual({ name: "name_sign" });
    expect(await fetchFreeName(ANN.token, { tag: "OWL" })).toEqual({ tag: "free" });
    expect(await fetchFreeName(ANN.token, { name: "Owls", tag: "OWL" })).toEqual({ name: "free", tag: "tag_taken" });
    server.others = { "free?name=Owls": { name: "a_word_of_later" } };
    expect(await fetchFreeName(ANN.token, { name: "Owls" })).toBeNull();
  });
});
