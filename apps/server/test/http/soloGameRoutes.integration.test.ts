import type { AddressInfo } from "node:net";

import { applyClassicCommand, applyCommand, legalPlays, playText, readRecord, startClassicMatch, startMatch } from "@domino-poker/core/classic";
import { soloGameFinishedSchema, soloGameStartedSchema } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { createClassicHandler } from "../../src/classic/classicRoutes.js";
import { createSoloGameHandler } from "../../src/http/soloGameRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { SoloGameService } from "../../src/solo/SoloGameService.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";

const START = Date.UTC(2026, 11, 24, 12);
const HOUR = 3_600_000;
const ORIGIN = "http://localhost:3000";
const SETUP = { rules: "classic", target: 50, level: "hard" };
const NO_GAME = "11111111-1111-4111-8111-111111111111";

interface Player {
  readonly id: string;
  readonly token: string;
}

/** A whole match with these deals, as the page would send it, and the place it ends in. */
function playMatch(seed: string, target: number): { readonly plays: string; readonly place: number } {
  const started = startClassicMatch({ seed, target });
  if (!started.ok) throw new Error("the match did not start");
  let { state } = started;
  let plays = "";
  while (state.phase.kind !== "matchOver") {
    if (state.phase.kind === "roundOver") {
      state = applyClassicCommand(state, { type: "NEXT_ROUND" }).state;
      continue;
    }
    const { hands, line, turn } = state.phase;
    const play = legalPlays(hands[turn], line)[0]!;
    plays += playText(play);
    state = applyClassicCommand(state, { type: "PLAY", seat: turn, turnId: state.turnId, ...play }).state;
  }
  return { plays, place: state.phase.standings.indexOf(0) + 1 };
}

/** The same of All Fives, every seat played as its bot plays when the time is up. */
function playFives(seed: string, target: number): string {
  const started = startMatch({ rules: "fives", seed, target });
  if (!started.ok) throw new Error("the match did not start");
  let { state } = started;
  let plays = "";
  while (state.phase.kind !== "matchOver") {
    const command = state.phase.kind === "playing" ? { type: "TIMEOUT", seat: state.phase.turn, turnId: state.turnId } : { type: "NEXT_ROUND" };
    const next = applyCommand(state, command);
    for (const event of next.events) if (event.type === "PLAYED") plays += playText(event);
    ({ state } = next);
  }
  return plays;
}

describe("solo game HTTP routes (integration)", () => {
  let now: number;
  let storage: SqliteStorage;
  let auth: AuthService;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;
  /** Another game server on the same accounts, with All Fives switched on. */
  let withFives: typeof server;
  let marta: Player;

  beforeEach(async () => {
    now = START;
    const clock = () => now;
    storage = new SqliteStorage({ filename: ":memory:" });
    auth = new AuthService({ store: storage, clock });
    const common = { auth, webOrigins: [ORIGIN], clock, dev: false };
    server = createHealthHttpServer({
      apiHandlers: [
        createSoloGameHandler({ ...common, games: new SoloGameService({ store: storage, clock }) }),
        createClassicHandler({ ...common, standings: { leaderboard: async () => [], stats: async () => undefined }, trustProxy: false })
      ]
    });
    withFives = createHealthHttpServer({ apiHandlers: [createSoloGameHandler({ ...common, games: new SoloGameService({ store: storage, clock }), fives: true })] });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    await new Promise<void>((resolve) => withFives.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    marta = await register("Marta");
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const one of [server, withFives]) await new Promise<void>((resolve, reject) => one.close((error) => (error ? reject(error) : resolve())));
    await storage.close();
  });

  async function register(username: string): Promise<Player> {
    const made = await auth.register({ username, password: "secret123", email: `${username.toLowerCase()}@x.co` });
    if (!made.ok) throw new Error(made.error);
    return { id: made.user.id, token: made.token };
  }

  async function post(path: string, body: string, token: string | undefined) {
    const headers = token === undefined ? {} : { authorization: `Bearer ${token}` };
    const response = await fetch(`${base}/classic/solo/${path}`, { method: "POST", headers, body });
    return { status: response.status, body: (await response.json()) as unknown };
  }
  const start = (setup: unknown = SETUP, player = marta) => post("start", JSON.stringify(setup), player.token);
  const finish = (id: string, plays: string, player = marta) => post("finish", JSON.stringify({ id, plays }), player.token);
  const finishedGames = () => storage.countFinishedGames(marta.id, START, START + 24 * HOUR);
  const refused = (status: number, error: string) => ({ status, body: { error } });

  /** A game started now, and its match played with the deals the server named. */
  async function started(player = marta) {
    const answer = await start(SETUP, player);
    expect(answer.status).toBe(200);
    const { id, seed } = soloGameStartedSchema.parse(answer.body);
    return { id, seed, ...playMatch(seed, SETUP.target) };
  }

  it("a match is started, played with the server's deals and finished, and counts once however often it is sent", async () => {
    const { id, plays, place } = await started();
    expect(await finishedGames()).toBe(0);
    now += HOUR;
    const first = await finish(id, plays);
    expect(first).toEqual({ status: 200, body: { place } });
    expect(soloGameFinishedSchema.parse(first.body)).toEqual({ place });
    expect(await finishedGames()).toBe(1);
    now += HOUR;
    expect(await finish(id, plays)).toEqual(first);
    expect(await finishedGames()).toBe(1);
  });

  it("one second after the start it is too soon, and later the same match is taken", async () => {
    const { id, plays, place } = await started();
    now += 1_000;
    expect(await finish(id, plays)).toEqual(refused(409, "too_soon"));
    expect(await finishedGames()).toBe(0);
    now += HOUR;
    expect(await finish(id, plays)).toEqual({ status: 200, body: { place } });
  });

  it("plays that are not this match to its end are refused and count for nothing", async () => {
    const { id, seed, plays } = await started();
    now += HOUR;
    for (const wrong of [plays.slice(0, -3), `${plays}00L`, playMatch(`not ${seed}`, 50).plays, "", "a match"]) {
      expect(await finish(id, wrong), wrong).toEqual(refused(409, "wrong_record"));
    }
    expect(await finishedGames()).toBe(0);
  });

  it("an All Fives match is taken with its switch on, refused with a move changed, and can not be started with it off", async () => {
    const setup = { ...SETUP, rules: "fives" };
    expect(await start(setup)).toEqual(refused(400, "invalid_input"));
    base = `http://127.0.0.1:${(withFives.address() as AddressInfo).port}`;
    const answer = await start(setup);
    expect(answer.status).toBe(200);
    const { id, seed } = soloGameStartedSchema.parse(answer.body);
    const plays = playFives(seed, SETUP.target);
    now += HOUR;
    const [first, second] = [plays.slice(0, 2), plays.slice(3, 5)];
    expect(await finish(id, plays.replace(first, second))).toEqual(refused(409, "wrong_record"));
    expect(await finishedGames()).toBe(0);
    const read = readRecord({ rules: "fives", seed, target: SETUP.target }, plays);
    expect(await finish(id, plays)).toEqual({ status: 200, body: { place: read.ok && read.place } });
    expect(await finishedGames()).toBe(1);
  });

  it("nobody finishes a game that is not their own", async () => {
    const { id, plays } = await started();
    now += HOUR;
    expect(await finish(id, plays, await register("Janis"))).toEqual(refused(404, "not_found"));
    expect(await finish(NO_GAME, plays)).toEqual(refused(404, "not_found"));
    expect(await finishedGames()).toBe(0);
  });

  it("every start has an id and deals of its own", async () => {
    const games = [await started(), await started()];
    expect(new Set(games.flatMap(({ id, seed }) => [id, seed])).size).toBe(4);
  });

  it("needs an account", async () => {
    for (const path of ["start", "finish"]) {
      expect(await post(path, "{}", undefined)).toEqual(refused(401, "unauthorized"));
      expect(await post(path, "{}", "no-such-token")).toEqual(refused(401, "unauthorized"));
    }
  });

  it("takes only what the setup window can choose, and plays no longer than a match", async () => {
    for (const target of [50, 100, 150, 200, 250, 300]) expect(await start({ ...SETUP, target })).toMatchObject({ status: 200 });
    for (const level of ["easy", "normal"]) expect(await start({ ...SETUP, level })).toMatchObject({ status: 200 });
    const invalid = refused(400, "invalid_input");
    for (const wrong of [{ target: 0 }, { target: 75 }, { target: 350 }, { target: "50" }, { level: "expert" }, { rules: "fives" }, { rules: undefined }]) {
      expect(await start({ ...SETUP, ...wrong }), JSON.stringify(wrong)).toEqual(invalid);
    }
    expect(await finish("one", "26L")).toEqual(invalid);
    expect(await finish(NO_GAME, "26L".repeat(1_001))).toEqual(invalid);
    expect(await finish(NO_GAME, "26L".repeat(1_000))).toEqual(refused(404, "not_found"));
    expect(await post("start", "not json", marta.token)).toEqual(invalid);
  });

  it("an account starts 20 games and finishes 30 an hour", async () => {
    for (let i = 0; i < 20; i += 1) expect(await start()).toMatchObject({ status: 200 });
    for (let i = 0; i < 30; i += 1) expect(await finish(NO_GAME, "26L")).toMatchObject({ status: 404 });
    expect(await start()).toEqual(refused(429, "rate_limited"));
    expect(await finish(NO_GAME, "26L")).toEqual(refused(429, "rate_limited"));
    expect(await start(SETUP, await register("Janis"))).toMatchObject({ status: 200 });
    now += HOUR;
    expect(await start()).toMatchObject({ status: 200 });
  });

  it("Classic keeps every other path of its own", async () => {
    expect(await (await fetch(`${base}/classic/leaderboard`)).json()).toEqual([]);
    expect((await fetch(`${base}/classic/solo/start`)).status).toBe(404);
    expect(await post("other", "{}", marta.token)).toEqual(refused(404, "not_found"));
  });

  it("the page of another origin may ask", async () => {
    const answer = await fetch(`${base}/classic/solo/start`, { method: "OPTIONS", headers: { origin: ORIGIN } });
    expect([answer.status, answer.headers.get("access-control-allow-origin")]).toEqual([204, ORIGIN]);
  });

  it("a failure of the database is a 500, and the log does not quote the deals", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(storage, "startSoloGame").mockRejectedValue(new Error("Failing row contains (the seed)"));
    expect(await start()).toEqual(refused(500, "internal_error"));
    expect(log.mock.calls).toEqual([["[solo] route failed: Error"]]);
  });
});
