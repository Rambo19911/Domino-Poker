import type { AddressInfo } from "node:net";

import { parseServerEvent, update } from "@domino-poker/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";

import { startComputeProcess, type ComputeProcess } from "../../src/compute/computeProcess.js";
import { ComputeRunner } from "../../src/compute/ComputeRunner.js";
import type { JobQueue } from "../../src/compute/jobs.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { attachWebSocketGateway, drainWebSockets } from "../../src/net/wsTransport.js";
import { LastSeen } from "../../src/social/LastSeen.js";
import { SocialGateway } from "../../src/social/SocialGateway.js";
import { SocialHub } from "../../src/social/SocialHub.js";
import type { MatchStartedRecord } from "../../src/storage/StoragePort.js";
import { SHUTDOWN_LIMITS_MS, stopServer, type ServerParts } from "../../src/update/shutdown.js";
import { FakeClock } from "../cup/fakeClock.js";
import { publicKeyOf } from "../cup/keys.js";
import { MpWorld } from "./mpWorld.js";

const RESTART = update.SERVICE_RESTART_CLOSE_CODE;

afterEach(() => vi.useRealTimers());

/** The parts of a server with nothing in them but `more`; `did` is what was done, in order. */
function partsOf(more: Partial<ServerParts>): { readonly parts: ServerParts; readonly did: string[] } {
  const did: string[] = [];
  const doing = (what: string) => async (): Promise<void> => void did.push(what);
  return {
    did,
    parts: {
      stopTaking: () => void did.push("stop taking"),
      compute: { stop: doing("compute") },
      updates: { stop: doing("updates") },
      rooms: { cancelAllRooms: () => (did.push("rooms"), []) },
      settled: doing("settled"),
      wallet: undefined,
      releaseLease: undefined,
      tell: (clientId, event) => void did.push(`tell ${clientId} ${event.type}`),
      classic: { stop: doing("classic") },
      cup: { stop: doing("cup") },
      social: { stop: doing("social") },
      teams: { stop: doing("teams") },
      league: { stop: doing("league") },
      closeSockets: doing("sockets"),
      closeHttp: doing("http"),
      closeStores: doing("stores"),
      log: (line) => void did.push(line),
      ...more
    }
  };
}

describe("the order the server stops in", () => {
  it("the process that computes, the games, the players told, then sockets, HTTP and the database", async () => {
    const { parts, did } = partsOf({ rooms: { cancelAllRooms: () => [{ roomId: "r", clientIds: ["ann"], refunds: [] }] } });
    await stopServer(parts);
    const steps = did.filter((step) => !step.startsWith("[shutdown]"));
    expect(steps.slice(0, 2)).toEqual(["stop taking", "compute"]);
    expect(steps.slice(2, 9).sort()).toEqual(["classic", "cup", "league", "settled", "social", "teams", "updates"]);
    expect(steps.slice(9)).toEqual(["tell ann ROOM_LEFT", "sockets", "http", "stores"]);
  });

  it("what fails does not keep the rest from being done", async () => {
    const fail = async (): Promise<never> => Promise.reject(new Error("no database"));
    const { parts, did } = partsOf({ settled: fail, compute: { stop: fail }, updates: { stop: fail }, classic: { stop: fail }, cup: { stop: fail }, social: { stop: fail }, teams: { stop: fail }, league: { stop: fail }, closeSockets: fail, closeHttp: fail });
    await stopServer(parts);
    expect(did.at(-1)).toBe("stores");
    expect(did.filter((line) => line.endsWith("failed: no database"))).toHaveLength(10);
  });

  it("a server without a process that computes, Classic, a cup, a social line, teams, a league, coins or leases stops without a complaint", async () => {
    const { parts, did } = partsOf({ compute: undefined, classic: undefined, cup: undefined, social: undefined, teams: undefined, league: undefined, rooms: { cancelAllRooms: () => [{ roomId: "r", clientIds: [], refunds: [] }] } });
    await stopServer(parts);
    expect(did.filter((line) => line.startsWith("[shutdown]"))).toEqual(["[shutdown] 1 rooms cancelled, 0 fees returned"]);
  });

  it("what is being worked out is saved, or left, before the database closes", async () => {
    const { parts, did } = partsOf({ compute: { stop: () => new Promise((resolve) => setTimeout(() => resolve(void did.push("saved")), 20)) } });
    await stopServer(parts);
    expect(did.filter((step) => step === "saved" || step === "stores")).toEqual(["saved", "stores"]);
  });

  it("the cup and the league close their database only when nothing is worked out for them any more, and nobody else waits for that", async () => {
    const { parts, did } = partsOf({ compute: { stop: () => new Promise((resolve) => setTimeout(() => resolve(void did.push("saved")), 20)) } });
    await stopServer(parts);
    const at = (step: string): number => did.indexOf(step);
    for (const step of ["cup", "league"]) expect(at(step), step).toBeGreaterThan(at("saved"));
    for (const step of ["settled", "classic", "teams", "social"]) expect(at(step), step).toBeLessThan(at("saved"));
  });

  it("a process that computes and does not end keeps the cup and the league waiting for two seconds, and no longer", async () => {
    vi.useFakeTimers();
    const { parts, did } = partsOf({ compute: { stop: () => new Promise(() => undefined) } });
    const stopped = stopServer(parts);
    await vi.advanceTimersByTimeAsync(2_000);
    await stopped;
    expect(did).toEqual(expect.arrayContaining(["cup", "league"]));
    expect(did.filter((line) => line.includes("not done in"))).toEqual(["[shutdown] compute: not done in 2000 ms, going on"]);
  });

  it("sockets cut off at their limit are not reported as left behind", async () => {
    vi.useFakeTimers();
    const { parts, did } = partsOf({ closeSockets: (limitMs) => new Promise((resolve) => setTimeout(resolve, limitMs + 50)) });
    const stopped = stopServer(parts);
    await vi.advanceTimersByTimeAsync(SHUTDOWN_LIMITS_MS.sockets + 50);
    await stopped;
    expect(did.filter((line) => line.includes("not done in"))).toEqual([]);
  });

  it("is over well before systemd would kill the process, though nothing ever finishes", async () => {
    vi.useFakeTimers();
    const hang = (): Promise<void> => new Promise(() => undefined);
    const { parts, did } = partsOf({ settled: hang, compute: { stop: hang }, updates: { stop: hang }, classic: { stop: hang }, cup: { stop: hang }, social: { stop: hang }, teams: { stop: hang }, league: { stop: hang }, closeSockets: hang, closeHttp: hang, closeStores: hang });
    let over = false;
    void stopServer(parts).then(() => (over = true));

    await vi.advanceTimersByTimeAsync(SHUTDOWN_LIMITS_MS.games);
    expect(did.filter((line) => line.includes("not done in"))).toHaveLength(8);
    await vi.advanceTimersByTimeAsync(20_000 - SHUTDOWN_LIMITS_MS.games);

    expect(over).toBe(true);
  });
});

it("when each account was last here is written before its line is cut and before the database closes", async () => {
  const timer = new FakeClock(1_000);
  const { parts, did } = partsOf({});
  // The database takes its time over each account.
  const seen = async (userId: string, at: number): Promise<void> => {
    await new Promise((resolve) => setImmediate(resolve));
    did.push(`${userId} seen at ${at}`);
  };
  const hub = new SocialHub({
    circleOf: async () => new Map(),
    lastSeen: new LastSeen({ store: { seen }, clock: timer.now, log: parts.log }),
    clock: timer.now,
    createScheduler: timer.createScheduler,
    log: parts.log
  });
  const social = new SocialGateway({
    clock: timer.now,
    hub,
    resolveAuth: async (token) => ({ userId: token, publicKey: publicKeyOf(token), username: token, avatar: "avatar-01", title: "student" })
  });
  for (const name of ["ann", "ben"]) {
    const conn = { id: name, send: () => undefined, close: (code?: number) => void did.push(`${name} closed with ${code}`) };
    social.open(conn);
    social.message(conn, JSON.stringify({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: name, authToken: name }));
  }
  await vi.waitFor(() => expect(social.connections()).toBe(2));
  timer.advance(60_000);

  await stopServer({ ...parts, social: hub, closeSockets: async () => social.closeAll() });

  const last = ["ann seen at 61000", "ben seen at 61000", `ann closed with ${RESTART}`, `ben closed with ${RESTART}`, "http", "stores"];
  expect(did.filter((step) => last.includes(step))).toEqual(last);
});

it("a job of half a minute under way ends with its process, which counts as nobody's fault, and the server stops at once", async () => {
  const { parts, did } = partsOf({});
  const queue: JobQueue<"strongBot"> = {
    kind: "strongBot",
    next: async () => ({ id: "day", given: { level: "epic", game: { gameId: "day", seed: "bots-9", numberOfRounds: 7 } } }),
    save: async () => void did.push("saved"),
    giveUp: async () => void did.push("given up")
  };
  let result: Promise<unknown> | undefined;
  // The built process (`npm run build:server`), as in `computeProcess.test.ts`.
  const start = (): ComputeProcess => {
    const made = startComputeProcess(new URL("../../dist/compute/child.js", import.meta.url));
    return { ...made, compute: (job) => (result = made.compute(job)) };
  };
  const compute = new ComputeRunner({ queues: [queue], start, log: parts.log });
  compute.start();
  await vi.waitFor(() => expect(result).toBeDefined(), 20_000);
  await new Promise((resolve) => setTimeout(resolve, 300));

  const from = performance.now();
  await stopServer({ ...parts, compute });

  expect(performance.now() - from).toBeLessThan(5_000);
  await expect(result).rejects.toThrow("ended with SIGKILL");
  expect(did.filter((step) => /compute|saved|given up/.test(step))).toEqual([]);
}, 60_000);

describe("multiplayer rooms as the server stops", () => {
  /** A world whose rooms record what they say of their matches. */
  function recorded(): { world: MpWorld; said: string[] } {
    const said: string[] = [];
    const world = new MpWorld({
      rooms: {
        botPaceMs: 800,
        onMatchStarted: (record: MatchStartedRecord) => void said.push(`started ${record.matchId}`),
        onMatchEvents: () => void said.push("events"),
        onMatchFinished: () => void said.push("finished"),
        onPlayerForfeited: () => void said.push("forfeited"),
        onRoomAbandoned: () => void said.push("abandoned"),
        onRoomCancelled: (roomId) => void said.push(`cancelled ${roomId}`)
      }
    });
    return { world, said };
  }

  it("end at once: no timer is left, nothing more is written, nobody loses, everybody may only leave", async () => {
    const { world, said } = recorded();
    const [ann, ben, cid] = [await world.connect("ann"), await world.connect("ben"), await world.connect("cid")];
    const waiting = await world.room([cid]);
    const playing = await world.match([ann, ben]);
    world.gateway.close(ben);
    said.length = 0;

    const cancelled = world.rooms.cancelAllRooms();

    expect(cancelled).toEqual([
      { roomId: waiting, clientIds: ["cid"], refunds: [] },
      { roomId: playing, clientIds: ["ann", "ben"], refunds: [] }
    ]);
    expect(world.timer.pendingTimers()).toBe(0);
    world.timer.advance(10 * 60_000);
    expect(said).toEqual([`cancelled ${waiting}`, `cancelled ${playing}`]);
    expect(world.rooms.cancelAllRooms()).toEqual([]);
    expect(world.rooms.playingHumans()).toBe(0);
    expect(await ann.ask({ type: "CREATE_ROOM" }, "ERROR")).toMatchObject({ code: "FORBIDDEN", message: "The server is restarting." });
    expect((await ann.ask({ type: "JOIN_ROOM", roomId: waiting, seatIndex: 1 }, "ERROR")).code).toBe("ROOM_NOT_FOUND");
  });

  it("tell their people why, in a way that clients of today read", async () => {
    const world = new MpWorld();
    const ann = await world.connect("ann");
    const roomId = await world.match([ann]);
    const { parts } = partsOf({ rooms: world.rooms, tell: (clientId, event) => world.gateway.sendToPlayer(clientId, event), closeSockets: async () => world.gateway.closeAll() });

    await stopServer(parts);

    const told = ann.last("ROOM_LEFT");
    expect(told).toEqual({ type: "ROOM_LEFT", roomId, reason: "update" });
    expect(parseServerEvent(told)).toEqual({ success: true, event: told });
    expect(ann.closedWith).toBe(RESTART);
  });
});

describe("the sockets as the server stops", () => {
  async function serve(world: MpWorld): Promise<{ readonly url: string; readonly stop: (limitMs: number) => Promise<void>; readonly closeHttp: () => Promise<void> }> {
    const server = createHealthHttpServer();
    const sockets = attachWebSocketGateway(server, world.gateway);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return {
      url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`,
      stop: (limitMs) => (world.gateway.closeAll(), drainWebSockets(sockets, limitMs)),
      closeHttp: () => new Promise((resolve) => server.close(() => resolve()))
    };
  }

  const opened = (url: string): Promise<WebSocket> =>
    new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.once("open", () => resolve(socket));
      socket.once("error", reject);
    });
  const closed = (socket: WebSocket): Promise<number> => new Promise((resolve) => socket.once("close", resolve));

  it("all close with 1012, one that never said HELLO and one that comes too late as well", async () => {
    const world = new MpWorld();
    const { url, stop, closeHttp } = await serve(world);
    const [silent, greeted] = [await opened(url), await opened(url)];
    greeted.send(JSON.stringify({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: "ann" }));
    await new Promise((resolve) => greeted.once("message", resolve));
    const codes = [closed(silent), closed(greeted)];

    world.gateway.closeAll();
    const late = await opened(url);
    codes.push(closed(late));
    await stop(2_000);

    expect(await Promise.all(codes)).toEqual([RESTART, RESTART, RESTART]);
    await closeHttp();
  });

  it("a client that does not answer the close is cut off in time", async () => {
    const world = new MpWorld();
    const { url, stop, closeHttp } = await serve(world);
    const asleep = await opened(url);
    asleep.pause();
    const before = Date.now();

    await stop(200);

    expect(Date.now() - before).toBeLessThan(1_500);
    asleep.terminate();
    await closeHttp();
  });
});
