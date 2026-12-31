import type { AddressInfo } from "node:net";

import { analystWeekSchema, matchReviewSchema, recentReviewsSchema } from "@domino-poker/shared";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AnalystWeekService } from "../../src/analyst/AnalystWeekService.js";
import { AuthService } from "../../src/auth/AuthService.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { createReviewHandler } from "../../src/review/reviewRoutes.js";
import { ReviewService } from "../../src/review/ReviewService.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { VerdictStore } from "../../src/storage/VerdictStore.js";
import { expectNoAccountIds } from "../noAccountIds.js";
import { persist, playGame, type PlayedGame } from "./reviewGame.js";

const START = 1_766_400_000_000;
const WINDOW_MS = 15 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

interface Player {
  readonly id: string;
  readonly token: string;
}

let played: PlayedGame;
beforeAll(async () => {
  played = await playGame(1);
}, 30_000);

describe("Review HTTP routes (integration)", () => {
  let now: number;
  let storage: SqliteStorage;
  let auth: AuthService;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;
  let reviews: ReviewService;
  let marta: Player;
  let stranger: Player;

  beforeEach(async () => {
    now = START;
    const clock = () => now;
    storage = new SqliteStorage({ filename: ":memory:" });
    auth = new AuthService({ store: storage, clock });
    reviews = new ReviewService({ store: storage, waitMs: 50, log: () => undefined });
    const ranking = new AnalystWeekService({ store: new VerdictStore(storage), db: storage, size: 100, isOn: () => true, clock });
    server = createHealthHttpServer({
      apiHandlers: [createReviewHandler({ auth, reviews, ranking, webOrigins: ["https://play.example"], clock, dev: false, trustProxy: true })]
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    marta = await register("Marta");
    stranger = await register("Peteris");
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await storage.close();
  });

  async function register(username: string): Promise<Player> {
    const made = await auth.register({ username, password: "secret123", email: `${username.toLowerCase()}@x.co` });
    if (!made.ok) throw new Error(made.error);
    return { id: made.user.id, token: made.token };
  }

  /** The game under another id, with Marta in the seat of `ann`; `events` fewer than all: it is still on. */
  function save(matchId: string, events = played.events): void {
    const players = played.match.players.map((seat) => (seat.userId === "ann" ? { ...seat, userId: marta.id } : seat));
    persist(storage, { match: { ...played.match, matchId, players }, events: events.map(({ seq, event }) => ({ seq, event: { ...event, gameId: matchId } })) });
  }

  async function ask(address: string, player?: Player, init: RequestInit & { readonly headers?: Record<string, string> } = {}) {
    const headers = { ...(player === undefined ? {} : { authorization: `Bearer ${player.token}` }), ...init.headers };
    const response = await fetch(`${base}/review/${address}`, { ...init, headers });
    const { date: _date, ...told } = Object.fromEntries(response.headers);
    return { status: response.status, headers: told, body: await response.text() };
  }

  it("gives a player their own finished game, and nothing on the way may keep it", async () => {
    save("game-a");
    const { status, headers, body } = await ask("game-a", marta);
    expect(status).toBe(200);
    expect(headers["cache-control"]).toBe("no-store");
    const review = matchReviewSchema.parse(JSON.parse(body));
    expect(review).toMatchObject({ matchId: "game-a", rounds: 1, seat: 0 });
    expect(review.decisions).toHaveLength(7);
    expect([marta.id, played.match.seed].filter((secret) => body.includes(secret))).toEqual([]);
  });

  it("answers one and the same for another's game, one that is on, one there never was and an address of nonsense", async () => {
    save("game-a");
    save("game-on", played.events.slice(0, 30));
    const answers = [
      await ask("no-such-game", marta),
      await ask("game-a", stranger),
      await ask("game-on", marta),
      await ask("game-on", stranger),
      await ask("game-a/", marta),
      await ask("%00", marta),
      await ask("%", marta),
      await ask("", marta)
    ];
    expect(answers[0]).toMatchObject({ status: 404, body: '{"error":"not_found"}' });
    expect(answers).toEqual(answers.map(() => answers[0]));
  });

  it("asks who it is first, whatever the address, and takes no other word for it", async () => {
    save("game-a");
    const refused = await ask("game-a");
    expect(refused).toMatchObject({ status: 401, body: '{"error":"unauthorized"}' });
    expect(await ask("no-such-game")).toEqual(refused);
    expect(await ask("recent")).toEqual(refused);
    expect(await ask("game-a", { id: marta.id, token: marta.id })).toEqual(refused);
    expect((await ask(`game-a?userId=${marta.id}`, stranger)).status).toBe(404);
  });

  it("lists the player's five latest finished games, and nobody else's", async () => {
    for (const [index, matchId] of ["a", "b", "c", "d", "e", "f"].entries()) {
      save(matchId);
      await storage.recordGameResult({ id: `mp:${matchId}:${marta.id}`, userId: marta.id, mode: "mp", placement: 3, roundCount: 1, bidMet: 1, bidExceeded: 0, bidMissed: 0, completedAt: START + index });
    }
    const { status, headers, body } = await ask("recent", marta);
    expect([status, headers["cache-control"]]).toEqual([200, "no-store"]);
    const { games } = recentReviewsSchema.parse(JSON.parse(body));
    expect(games.map(({ matchId }) => matchId)).toEqual(["f", "e", "d", "c", "b"]);
    expect(games[0]).toEqual({ matchId: "f", finishedAt: 5_000, rounds: 1, placement: 3 });
    expect(JSON.parse((await ask("recent", stranger)).body)).toEqual({ games: [] });
  });

  /** The Analyst has looked over a game of theirs that ended so many weeks ago. */
  const judged = (player: Player, rounds: number, weeksAgo = 0): Promise<void> => {
    const finishedAt = now - weeksAgo * WEEK_MS;
    return new VerdictStore(storage).saveVerdict({ matchId: `judged-${finishedAt}`, userId: player.id, finishedAt, leagueDay: null }, 1, { rounds, lost: rounds * 5, findings: {} }, finishedAt);
  };
  const week = async (address: string, player?: Player) => {
    const { status, headers, body } = await ask(address, player);
    expect([status, headers["cache-control"]]).toEqual([200, "no-store"]);
    return analystWeekSchema.parse(JSON.parse(body));
  };

  it("shows the week's ranking to everybody, a guest and one whose session is over too", async () => {
    await judged(marta, 35);
    await judged(stranger, 34);
    const top = [{ place: 1, username: "Marta", rounds: 35 }];
    expect(await week("week")).toMatchObject({ shown: "this", top, me: null });
    expect(await week("week", { id: marta.id, token: "gone" })).toMatchObject({ top, me: null });
    expect(await week("week", marta)).toMatchObject({ top, me: { status: "listed", row: { place: 1 } } });
    expect(await week("week", stranger)).toMatchObject({ top, me: { status: "short", rounds: 34 } });
    const sent = await Promise.all([undefined, marta, stranger].map(async (who) => ({ what: `the week to ${who?.id}`, text: (await ask("week", who)).body })));
    expectNoAccountIds(sent, [marta.id, stranger.id]);
  });

  it("shows this week and the last, as asked, and chooses itself when it is not", async () => {
    await judged(marta, 40, 1);
    await judged(stranger, 40);
    const shown = async (address: string) => {
      const { shown: which, top } = await week(address);
      return [which, ...top.map(({ username }) => username)];
    };
    expect(await shown("week?of=this")).toEqual(["this", "Peteris"]);
    expect(await shown("week?of=last")).toEqual(["last", "Marta"]);
    for (const address of ["week", "week?of=", "week?of=2020"]) expect(await shown(address), address).toEqual(["last", "Marta"]);
  });

  it("never takes the week for a game, whoever asks", async () => {
    save("week");
    const review = vi.spyOn(reviews, "review");
    for (const who of [undefined, marta, stranger]) for (const address of ["week", "week?of=last"]) expect((await ask(address, who)).body).not.toContain("decisions");
    expect(review).not.toHaveBeenCalled();
    expect(await ask("week", marta, { method: "POST" })).toMatchObject({ status: 404 });
  });

  it("only reads", async () => {
    save("game-a");
    for (const method of ["POST", "PUT", "DELETE"]) expect((await ask("game-a", marta, { method })).status).toBe(404);
    const preflight = await ask("game-a", undefined, { method: "OPTIONS", headers: { origin: "https://play.example" } });
    expect([preflight.status, preflight.headers["access-control-allow-origin"]]).toEqual([204, "https://play.example"]);
  });

  it("answers 120 requests in 15 minutes from one address, both kinds together", async () => {
    const from = (address: string) => ({ headers: { "x-forwarded-for": address } });
    for (let asked = 0; asked < 120; asked += 1) await ask(asked % 2 === 0 ? "recent" : "nothing", undefined, from("10.0.0.1"));
    expect((await ask("recent", marta, from("10.0.0.1"))).status).toBe(429);
    expect((await ask("recent", marta, from("10.0.0.2"))).status).toBe(200);
    now += WINDOW_MS;
    expect((await ask("recent", marta, from("10.0.0.1"))).status).toBe(200);
  });

  it("leaves every other address alone", async () => {
    expect((await fetch(`${base}/reviews`)).status).toBe(404);
    expect(await (await fetch(`${base}/reviews`)).json()).toEqual({ error: "Not found" });
  });
});
