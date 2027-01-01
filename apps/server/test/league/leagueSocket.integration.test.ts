import type { AddressInfo } from "node:net";

import { league } from "@domino-poker/shared";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { WebSocket } from "ws";

import { createHealthHttpServer } from "../../src/httpServer.js";
import { mountLeague, type LeagueModule } from "../../src/league/mountLeague.js";
import { attachWebSocketGateway, drainWebSockets } from "../../src/net/wsTransport.js";
import type { TurnTimerScheduler } from "../../src/timers/TurnTimerScheduler.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { namesIn } from "../cup/secrecy.js";
import { dayName, LeagueWorld, on } from "./leagueWorld.js";
import { gatewayWith, LeaguePage } from "./netWorld.js";
import { actionsIn, helpIn, isPersonsTurn, movesOf } from "./tableWorld.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

/** The league's time runs so much faster than ours: a game takes seconds, not minutes. */
const FASTER = 100;
const FROM = performance.now();
const clock = (): number => on(0) + Math.floor((performance.now() - FROM) * FASTER);
/** What waits for its time: all of it is the league's. */
const waiting = new Set<TurnTimerScheduler>();
const createScheduler = (): TurnTimerScheduler => {
  let timer: NodeJS.Timeout | undefined;
  const scheduler: TurnTimerScheduler = {
    cancel: () => {
      clearTimeout(timer);
      waiting.delete(scheduler);
    },
    schedule: (fireAt, run) => {
      scheduler.cancel();
      waiting.add(scheduler);
      timer = setTimeout(() => {
        waiting.delete(scheduler);
        run();
      }, Math.max(0, fireAt - clock()) / FASTER);
    }
  };
  return scheduler;
};
/** The page that plays: what it knew last is told when something does not come. */
let playing: LeaguePage | undefined;
const until = (done: () => boolean): Promise<void> =>
  vi.waitFor(() => expect(done(), `after ${playing?.frames().length ?? 0} frames, the last ones: ${JSON.stringify(playing?.frames().slice(-3))}`).toBe(true), { timeout: 20_000, interval: 1 });

/** By this the database knows the connections of the league under test. */
const OWN_NAME = `league-${process.pid}`;
const connections = async (): Promise<number> => (await world.rows("SELECT 1 FROM pg_stat_activity WHERE application_name = $1", [OWN_NAME])).length;

let world: LeagueWorld;
/** A server as `index.ts` puts it together, with what is needed for the league. */
let mounted: LeagueModule;
let url: string;
let stop: () => Promise<void>;
const botsWait = vi.fn();
const gameEnded = vi.fn();

async function connect(account: string, client: string, capabilities?: readonly string[]): Promise<LeaguePage> {
  const socket = new WebSocket(url);
  const page = new LeaguePage((text) => socket.send(text));
  socket.on("message", (data) => page.hear(String(data)));
  await new Promise((resolve, reject) => socket.once("open", resolve).once("error", reject));
  page.hello(account, client, capabilities);
  await until(() => page.heard.join().includes("WELCOME"));
  return page;
}

describeIfPostgres("the league over a real socket (real PostgreSQL)", () => {
  beforeAll(async () => {
    world = await LeagueWorld.open();
    await world.accounts(["ann", "bob"]);
    const databaseUrl = new URL(world.url);
    databaseUrl.searchParams.set("application_name", OWN_NAME);
    mounted = mountLeague({
      databaseUrl: String(databaseUrl),
      clock,
      createScheduler,
      pace: { botPaceMs: 800, trickPauseMs: 1_700 },
      botsWait,
      gameEnded,
      // Ann has all that helps in a game, and Bob nothing.
      lightningOwners: async () => new Set(["ann"]),
      eyeOwners: async () => new Map([["ann", "her team"]]),
      listOwnedItems: async (userId) => (userId === "ann" ? ["bot.sage.the-sage"] : [])
    })!;
    const gateway = gatewayWith(mounted.extension, () => Date.now(), { burst: 10_000, refillPerSecond: 10_000, closeAfterRejected: 100 });
    const server = createHealthHttpServer();
    const sockets = attachWebSocketGateway(server, gateway);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`;
    stop = async () => {
      gateway.closeAll();
      await drainWebSockets(sockets, 1_000);
      await new Promise((resolve) => server.close(resolve));
    };
  });
  afterAll(async () => {
    await stop();
    await world.close();
  });

  it("a whole game, the same on two devices; no frame holds another's tile, the seed or a bot's result", async () => {
    const page = await connect("ann", "computer");
    playing = page;
    const second = await connect("ann", "phone");
    const old = await connect("ann", "an old page", ["cup1"]);
    for (const device of [page, second, old]) device.open();
    await until(() => page.frames().length > 0 && second.frames().length > 0);
    expect(botsWait).toHaveBeenCalled();
    // The bots' results are there from the start, and are no number the game could show by itself.
    const bots = { medium: 70_001, hard: 70_002, epic: 70_003, server: 70_004 };
    await world.botsPlay(bots);

    while (page.last()!.type !== "LEAGUE_OVER") {
      const { length } = page.frames();
      expect(gameEnded).not.toHaveBeenCalled();
      const help = isPersonsTurn(page.view()) ? helpIn(page.view()) : undefined;
      const asked = help && page.act(help);
      if (help === undefined && isPersonsTurn(page.view())) await page.takeTurn(until);
      else await until(() => page.frames().length > length);
      // A help that is refused would be asked for without an end.
      expect(page.errors().filter(({ requestId }) => requestId === asked)).toEqual([]);
    }
    await until(() => second.last()?.type === "LEAGUE_OVER");
    expect(gameEnded.mock.calls).toEqual([["ann"]]);

    const [run] = await world.rows("SELECT state, points, actions, hints FROM league_runs");
    expect(run).toMatchObject({ state: "finished" });
    expect(page.last()).toEqual({ type: "LEAGUE_OVER", day: dayName(0), points: run!.points });
    expect(old.frames()).toEqual([]);
    // Whoever opened later has not heard the first news; from then on both were told the same.
    const [mine, theirs] = [page.news(), second.news()];
    const shared = Math.min(mine.length, theirs.length) - 1;
    expect(shared).toBeGreaterThan(7 * 32);
    expect(theirs.slice(-shared)).toEqual(mine.slice(-shared));

    const [group] = await world.rows("SELECT g.id, g.seed AS week_seed, d.seed, d.dealers, d.bots FROM league_groups g JOIN league_days d ON d.group_id = g.id");
    expect(JSON.parse(String(group!.bots))).toEqual(bots);
    const secrets = [group!.id, group!.week_seed, group!.seed, group!.dealers, "ann"].map(String);
    // As whole numbers: the clock in a frame may hold the same digits by chance.
    const results = new RegExp(`(?<!\\d)(?:${Object.values(bots).join("|")})(?!\\d)`, "u");
    expect(JSON.stringify({ bots })).toMatch(results);
    const words = JSON.parse(String(run!.actions)) as string[];
    const actions = movesOf(words);
    expect(actions).toHaveLength(7 * 32);
    // One press and three hints a round.
    expect(words).toHaveLength(7 * 33);
    expect(JSON.parse(String(run!.hints))).toHaveLength(7 * 3);
    let hiddenTiles = 0;
    let openTiles = 0;
    for (const device of [page, second]) {
      for (const text of device.heard.filter((frame) => frame.includes(league.LEAGUE_MESSAGE_PREFIX))) {
        for (const secret of secrets) expect(text).not.toContain(secret);
        expect(text).not.toMatch(results);
      }
      for (const { view } of device.tables()) {
        // What is still played in this round, and is neither in the own hand nor open, lies hidden in the hands of the others.
        const own = namesIn([view.hand, view.eyeTiles, view.revealed]);
        openTiles += namesIn(view.eyeTiles).length;
        const toCome = actions.slice(actionsIn(view), view.currentRound * 32).filter((word) => word.startsWith("m"));
        const hidden = toCome.map((word) => [word[1], word[2]].sort().join("-")).filter((name) => !own.includes(name));
        expect(namesIn(view).filter((name) => hidden.includes(name))).toEqual([]);
        hiddenTiles += hidden.length;
      }
    }
    expect(hiddenTiles).toBeGreaterThan(10_000);
    expect(openTiles).toBeGreaterThan(100);

    // Had the club bot not been ready, both would have been told once more as it was, and still no result of a bot.
    await world.rows("UPDATE league_days SET bots = NULL");
    const job = await mounted.bots.next(new Set());
    const heardBefore = [page, second].map((device) => device.frames().length);
    await mounted.bots.save(job!.id, bots.medium);
    await until(() => [page, second].every((device, n) => device.frames().length > heardBefore[n]!));
    for (const [n, device] of [page, second].entries()) expect(device.frames().slice(heardBefore[n])).toEqual([{ type: "LEAGUE_OVER", day: dayName(0), points: run!.points }]);
  });

  it("stopped in the middle of a game it writes nothing more and closes its connections, and the game waits", async () => {
    const page = await connect("bob", "computer of bob");
    page.open();
    await until(() => page.frames().length > 0 && isPersonsTurn(page.view()));
    const run = async (): Promise<unknown> => (await world.rows("SELECT state, rev, actions FROM league_runs WHERE user_id = 'bob'"))[0];
    await page.takeTurn(until);

    expect(await connections()).toBeGreaterThan(0);
    expect(waiting.size).toBeGreaterThan(0);
    await mounted.stop();
    const stopped = await run();
    const { length } = page.frames();
    page.open();
    await until(() => page.frames().length > length);
    expect(page.last()).toMatchObject({ type: "LEAGUE_ERROR", code: "unavailable" });
    expect(stopped).toMatchObject({ state: "playing" });
    expect(await run()).toEqual(stopped);
    expect(await connections()).toBe(0);
    expect(waiting.size).toBe(0);
  });
});
