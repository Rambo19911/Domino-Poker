import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";

import { createHealthHttpServer } from "../../src/httpServer.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import { buildOriginAllowList } from "../../src/net/wsOrigin.js";
import {
  attachSockets,
  attachWebSocketGateway,
  gameSockets,
  MAX_CONNECTIONS_PER_IP,
  type AttachOptions,
  type SocketEndpoint,
  type SocketOptions,
  type SocketPath
} from "../../src/net/wsTransport.js";
import { MpWorld } from "../update/mpWorld.js";

const HOME = "203.0.113.5";
const ELSEWHERE = "203.0.113.6";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(cleanups.splice(0).map((fn) => fn()));
});

/** Stands behind a path and writes down what it is told. */
class Listener implements SocketEndpoint {
  readonly heard: string[] = [];

  open(): void {
    this.heard.push("open");
  }

  message(_conn: GatewayConnection, raw: string): void {
    this.heard.push(raw);
  }

  close(): void {
    this.heard.push("close");
  }
}

async function listen(attach: (server: ReturnType<typeof createHealthHttpServer>) => unknown): Promise<number> {
  const server = createHealthHttpServer();
  attach(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => new Promise((resolve) => server.close(() => resolve())));
  return (server.address() as AddressInfo).port;
}

/** The games on `/ws` and the social line on `/ws/social`, each with a listener in the place of its gateway. */
async function serveBoth(options: SocketOptions = {}) {
  const games = new Listener();
  const social = new Listener();
  const port = await listen((server) =>
    attachSockets(
      server,
      new Map<string, SocketPath>([
        ["/ws", { endpoint: games, maxConnectionsPerIp: MAX_CONNECTIONS_PER_IP.games }],
        ["/ws/social", { endpoint: social, maxConnectionsPerIp: MAX_CONNECTIONS_PER_IP.social }]
      ]),
      { trustProxy: true, ...options }
    )
  );
  return { port, games, social };
}

/** Rejects with what the refused client is told: "socket hang up" is a connection cut without an answer. */
function open(port: number, path: string, from: { readonly ip?: string; readonly origin?: string } = {}): Promise<WebSocket> {
  const client = new WebSocket(`ws://127.0.0.1:${port}${path}`, {
    headers: { "x-forwarded-for": from.ip ?? HOME },
    ...(from.origin === undefined ? {} : { origin: from.origin })
  });
  cleanups.push(async () => client.close());
  return new Promise((resolve, reject) => {
    client.once("open", () => resolve(client));
    client.on("error", reject);
  });
}

const openMany = (count: number, port: number, path: string): Promise<WebSocket[]> =>
  Promise.all(Array.from({ length: count }, () => open(port, path)));

const CUT = "socket hang up";

describe("which gateway a socket meets", () => {
  it("the one of its path hears all of it, the other nothing", async () => {
    const { port, games, social } = await serveBoth();

    const line = await open(port, "/ws/social?from=lobby");
    line.send("hello");
    line.close();
    await vi.waitFor(() => expect(social.heard).toEqual(["open", "hello", "close"]));
    expect(games.heard).toEqual([]);

    (await open(port, "/ws")).send("deal");
    await vi.waitFor(() => expect(games.heard).toEqual(["open", "deal"]));
    expect(social.heard).toHaveLength(3);
  });

  it.each(["/ws/other", "/ws/social/", "/ws/", "/social", "/", "//"])("%s is cut without an answer", async (path) => {
    const { port, games, social } = await serveBoth();
    await expect(open(port, path)).rejects.toThrow(CUT);
    expect([...games.heard, ...social.heard]).toEqual([]);
  });

  it("a server with the games alone cuts /ws/social like any other path", async () => {
    const world = new MpWorld();
    const opened = vi.spyOn(world.gateway, "open");
    const port = await listen((server) => attachWebSocketGateway(server, world.gateway));
    await expect(open(port, "/ws/social")).rejects.toThrow(CUT);
    expect(opened).not.toHaveBeenCalled();
  });
});

describe("how many sockets one address may have open", () => {
  it("60 on the social line, and with all of them open 20 at the tables", async () => {
    const { port } = await serveBoth();

    const lines = await openMany(60, port, "/ws/social");
    await expect(open(port, "/ws/social")).rejects.toThrow(CUT);
    await openMany(20, port, "/ws");
    await expect(open(port, "/ws")).rejects.toThrow(CUT);
    await open(port, "/ws/social", { ip: ELSEWHERE });

    // A place that gets free is one on its own path.
    lines[0]!.close();
    await vi.waitFor(() => open(port, "/ws/social"));
    await expect(open(port, "/ws/social")).rejects.toThrow(CUT);
    await expect(open(port, "/ws")).rejects.toThrow(CUT);
  });

  /** The games alone, as many tests put them up. */
  const serveGames = (options: AttachOptions): Promise<number> =>
    listen((server) => attachWebSocketGateway(server, new MpWorld().gateway, options));

  it("the games alone keep their 20", async () => {
    const port = await serveGames({ trustProxy: true });
    await openMany(20, port, "/ws");
    await expect(open(port, "/ws")).rejects.toThrow(CUT);
  });

  it("the one that is left still counts after another has closed", async () => {
    const port = await serveGames({ trustProxy: true, maxConnectionsPerIp: 2 });
    const [first] = await openMany(2, port, "/ws");
    first!.close();
    await vi.waitFor(() => open(port, "/ws"));
    await expect(open(port, "/ws")).rejects.toThrow(CUT);
  });

  it.each(["::1", "127.0.0.1", "::ffff:127.0.0.1"])("%s, this computer, may have any number", async (ip) => {
    const port = await serveGames({ trustProxy: true, maxConnectionsPerIp: 1 });
    await open(port, "/ws", { ip });
    await open(port, "/ws", { ip });
  });

  it("the address a client gives itself counts only behind a proxy", async () => {
    const port = await serveGames({ maxConnectionsPerIp: 1 });
    await openMany(2, port, "/ws");
  });
});

describe.each(["/ws", "/ws/social"])("who is kept out of %s", (path) => {
  it("a page of another site gets 403", async () => {
    const refused: string[] = [];
    const { port, games, social } = await serveBoth({
      allowedOrigins: buildOriginAllowList(["https://play.example"], false),
      logRefusedOrigin: (origin) => refused.push(origin)
    });
    await expect(open(port, path, { origin: "https://evil.example" })).rejects.toThrow("403");
    expect(refused).toEqual(["https://evil.example"]);
    expect([...games.heard, ...social.heard]).toEqual([]);
    await open(port, path, { origin: "https://play.example" });
  });

  it("a banned address is cut, and everybody is let in when the bans cannot be read", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { port, games, social } = await serveBoth({
      isIpBanned: async (ip) => {
        if (ip === ELSEWHERE) throw new Error("no database");
        return ip === HOME;
      }
    });
    await expect(open(port, path)).rejects.toThrow(CUT);
    expect([...games.heard, ...social.heard]).toEqual([]);
    await open(port, path, { ip: "203.0.113.7" });
    expect(logged).not.toHaveBeenCalled();
    await open(port, path, { ip: ELSEWHERE });
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });
});

describe("what is done again and again behind a path", () => {
  it("goes on until the sockets stop", async () => {
    vi.useFakeTimers();
    const swept = { often: 0, seldom: 0 };
    const sockets = attachSockets(
      createHealthHttpServer(),
      new Map<string, SocketPath>([
        ["/ws", { endpoint: new Listener(), maxConnectionsPerIp: 1, sweeps: [{ everyMs: 1_000, run: () => (swept.often += 1) }] }],
        ["/ws/social", { endpoint: new Listener(), maxConnectionsPerIp: 1, sweeps: [{ everyMs: 3_000, run: () => (swept.seldom += 1) }] }]
      ])
    );
    vi.advanceTimersByTime(6_000);
    expect(swept).toEqual({ often: 6, seldom: 2 });

    await new Promise<void>((resolve) => sockets.close(() => resolve()));
    vi.advanceTimersByTime(6_000);
    expect(swept).toEqual({ often: 6, seldom: 2 });
  });

  it("the games look for the silent at every ping and for rooms past their time every minute", () => {
    const { gateway } = new MpWorld();
    const [silent, rooms] = [vi.spyOn(gateway, "sweepHeartbeats"), vi.spyOn(gateway, "sweepExpiredRooms")];
    const { sweeps } = gameSockets(gateway);
    expect(sweeps?.map(({ everyMs }) => everyMs)).toEqual([15_000, 60_000]);
    sweeps?.[0]?.run();
    expect(silent).toHaveBeenCalledOnce();
    expect(rooms).not.toHaveBeenCalled();
    sweeps?.[1]?.run();
    expect(silent).toHaveBeenCalledOnce();
    expect(rooms).toHaveBeenCalledOnce();
  });
});
