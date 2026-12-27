import type { Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

import { WebSocket } from "ws";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway } from "../../src/net/WebSocketGateway.js";
import { buildOriginAllowList } from "../../src/net/wsOrigin.js";
import { attachWebSocketGateway, type AttachOptions } from "../../src/net/wsTransport.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((fn) => fn()));
});

async function startServer(attachOptions: AttachOptions = {}): Promise<number> {
  const displayIds = new DisplayIdRegistry();
  const rooms = new RoomManager({ clock: () => Date.now(), displayIds });
  const chat = new LobbyChat({ clock: () => Date.now() });
  const gateway = new WebSocketGateway({
    clock: () => Date.now(),
    displayIds,
    router: new CoreMessageRouter({ rooms, chat })
  });
  const server = createHealthHttpServer();
  attachWebSocketGateway(server, gateway, attachOptions);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  cleanups.push(
    () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      )
  );
  return (server.address() as AddressInfo).port;
}

async function openClient(port: number): Promise<WebSocket> {
  const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  cleanups.push(async () => client.close());
  await new Promise<void>((resolve, reject) => {
    client.once("open", resolve);
    client.once("error", reject);
  });
  return client;
}

function nextMessage(socket: WebSocket): Promise<unknown> {
  return new Promise((resolve, reject) => {
    socket.once("message", (data) => resolve(JSON.parse(data.toString())));
    socket.once("error", reject);
  });
}

describe("attachWebSocketGateway (decision B — WS on the HTTP port)", () => {
  it("completes a HELLO → WELCOME roundtrip over a real socket on /ws", async () => {
    const port = await startServer();
    const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    cleanups.push(async () => client.close());

    await new Promise<void>((resolve, reject) => {
      client.once("open", resolve);
      client.once("error", reject);
    });

    client.send(
      JSON.stringify({
        type: "HELLO",
        protocolVersion: "1",
        clientBuild: "itest",
        clientId: "client-itest"
      })
    );

    const welcome = (await nextMessage(client)) as { type: string; playerId: string };
    expect(welcome.type).toBe("WELCOME");
    expect(welcome.playerId).toBe("client-itest");
  });

  it("answers a whitespace-only clientId with INVALID_MESSAGE and keeps serving", async () => {
    const port = await startServer();
    const attacker = await openClient(port);

    attacker.send(
      JSON.stringify({ type: "HELLO", protocolVersion: "1", clientBuild: "x", clientId: " " })
    );
    const rejection = (await nextMessage(attacker)) as { type: string; code: string };
    expect(rejection).toMatchObject({ type: "ERROR", code: "INVALID_MESSAGE" });

    // Serveris joprojām apkalpo citus spēlētājus.
    const honest = await openClient(port);
    honest.send(
      JSON.stringify({ type: "HELLO", protocolVersion: "1", clientBuild: "x", clientId: "honest" })
    );
    expect(await nextMessage(honest)).toMatchObject({ type: "WELCOME", playerId: "honest" });
  });

  it("contains a throwing message handler: INTERNAL_ERROR reply, connection stays usable", async () => {
    let calls = 0;
    const replies: string[] = [];
    const throwingGateway = {
      open: () => {},
      close: () => {},
      message: (conn: { send(event: unknown): void }, raw: string) => {
        calls += 1;
        if (calls === 1) {
          throw new Error("boom");
        }
        replies.push(raw);
        conn.send({ type: "PONG" });
      },
      sweepHeartbeats: () => {},
      getPingIntervalMs: () => 60_000,
      sweepExpiredRooms: () => {},
      getRoomSweepIntervalMs: () => 60_000
    } as unknown as WebSocketGateway;
    const server = createHealthHttpServer();
    attachWebSocketGateway(server, throwingGateway);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    cleanups.push(
      () =>
        new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve()))
        )
    );
    const client = await openClient((server.address() as AddressInfo).port);

    client.send("first");
    expect(await nextMessage(client)).toMatchObject({ type: "ERROR", code: "INTERNAL_ERROR" });

    client.send("second");
    expect(await nextMessage(client)).toEqual({ type: "PONG" });
    expect(replies).toEqual(["second"]);
  });

  it("closes a connection that sends an oversized frame (F4 maxPayload)", async () => {
    const port = await startServer();
    const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    cleanups.push(async () => client.close());

    await new Promise<void>((resolve, reject) => {
      client.once("open", resolve);
      client.once("error", reject);
    });

    // 32 KiB > 16 KiB maxPayload → serveris aizver ar 1009 ("message too big").
    client.on("error", () => {}); // abruptu aizvēršanos `ws` var raidīt arī kā error
    const closeCode = await new Promise<number>((resolve) => {
      client.once("close", (code) => resolve(code));
      client.send("x".repeat(32 * 1024));
    });

    expect(closeCode).toBe(1009);
  });

  it("closes a connection that asks for answers and never reads them, instead of keeping them all", async () => {
    const port = await startServer();
    const socket = connect(port, "127.0.0.1");
    cleanups.push(async () => void socket.destroy());
    const closed = new Promise<"closed">((resolve) => socket.once("close", () => resolve("closed")));
    socket.on("error", () => undefined);
    socket.write(
      "GET /ws HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n"
    );
    await new Promise((resolve) => socket.once("data", resolve));
    socket.pause();

    // The largest ping there is, masked with zeros; the server owes an answer of the same size to each.
    const ping = Buffer.concat([Buffer.from("89fd00000000", "hex"), Buffer.alloc(125)]);
    const pings = Buffer.concat(Array.from({ length: 500 }, () => ping));
    const sent = (async (): Promise<"all sent"> => {
      for (let megabytes = 0; megabytes < 48; megabytes += pings.length / 1_000_000) {
        if (!socket.write(pings)) await new Promise((resolve) => socket.once("drain", resolve));
      }
      return "all sent";
    })();

    expect(await Promise.race([closed, sent])).toBe("closed");
  }, 20_000);
});

describe("Origin check at upgrade (cross-site WebSocket hijacking)", () => {
  const GAME = "https://play.example";

  interface Guarded {
    readonly port: number;
    readonly server: Server;
    readonly refused: string[];
    readonly opened: () => number;
    readonly banChecks: () => number;
  }

  async function startGuarded(): Promise<Guarded> {
    const refused: string[] = [];
    let opened = 0;
    let banChecks = 0;
    const displayIds = new DisplayIdRegistry();
    const rooms = new RoomManager({ clock: () => Date.now(), displayIds });
    const gateway = new WebSocketGateway({
      clock: () => Date.now(),
      displayIds,
      router: new CoreMessageRouter({ rooms, chat: new LobbyChat({ clock: () => Date.now() }) })
    });
    const open = gateway.open.bind(gateway);
    gateway.open = (conn) => {
      opened += 1;
      open(conn);
    };
    const server = createHealthHttpServer();
    attachWebSocketGateway(server, gateway, {
      allowedOrigins: buildOriginAllowList([GAME], false),
      logRefusedOrigin: (origin) => refused.push(origin),
      isIpBanned: async () => {
        banChecks += 1;
        return false;
      }
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    cleanups.push(
      () =>
        new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve()))
        )
    );
    return {
      port: (server.address() as AddressInfo).port,
      server,
      refused,
      opened: () => opened,
      banChecks: () => banChecks
    };
  }

  async function helloFrom(port: number, origin?: string): Promise<unknown> {
    const client = new WebSocket(`ws://127.0.0.1:${port}/ws`, origin === undefined ? {} : { origin });
    cleanups.push(async () => client.close());
    await new Promise<void>((resolve, reject) => {
      client.once("open", resolve);
      client.once("error", reject);
    });
    client.send(
      JSON.stringify({ type: "HELLO", protocolVersion: "1", clientBuild: "x", clientId: "origin-itest" })
    );
    return nextMessage(client);
  }

  function upgradeStatus(port: number, origin: string): Promise<number> {
    const client = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin });
    // Dropping the refused handshake makes `ws` report "closed before established".
    client.on("error", () => {});
    return new Promise<number>((resolve, reject) => {
      client.once("unexpected-response", (request, response) => {
        resolve(response.statusCode ?? 0);
        request.destroy();
      });
      client.once("open", () => {
        client.close();
        reject(new Error("upgrade was accepted"));
      });
    });
  }

  it("serves a socket from an allowed origin", async () => {
    const { port, refused } = await startGuarded();
    expect(await helloFrom(port, GAME)).toMatchObject({ type: "WELCOME" });
    expect(refused).toEqual([]);
  });

  it("serves a socket without an Origin header (tools, bots)", async () => {
    const { port } = await startGuarded();
    expect(await helloFrom(port)).toMatchObject({ type: "WELCOME" });
  });

  it("answers a foreign origin with 403 before the ban lookup or the gateway, and logs the origin", async () => {
    const { port, refused, opened, banChecks } = await startGuarded();

    expect(await upgradeStatus(port, "https://evil.example")).toBe(403);
    expect(banChecks()).toBe(0);
    expect(opened()).toBe(0);
    expect(refused).toEqual(["https://evil.example"]);

    // The server keeps serving honest players.
    expect(await helloFrom(port, GAME)).toMatchObject({ type: "WELCOME" });
    expect(banChecks()).toBe(1);
  });

  it("destroys a refused socket even when the client keeps its own side open", async () => {
    const { port, server } = await startGuarded();
    const serverSockets: Duplex[] = [];
    server.prependListener("upgrade", (_request, socket) => serverSockets.push(socket));

    const raw = connect({ port, host: "127.0.0.1", allowHalfOpen: true });
    cleanups.push(async () => {
      raw.destroy();
    });
    let reply = "";
    raw.on("data", (chunk: Buffer) => {
      reply += chunk.toString("latin1");
    });
    const ended = new Promise<void>((resolve) => raw.once("end", resolve));
    raw.write(
      "GET /ws HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n" +
        "Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n" +
        "Origin: https://evil.example\r\n\r\n"
    );
    await ended;

    expect(reply.startsWith("HTTP/1.1 403 Forbidden\r\n")).toBe(true);
    await vi.waitFor(() => expect(serverSockets[0]?.destroyed).toBe(true), { timeout: 1000 });
  });
});

describe("per-IP connection limit (D6)", () => {
  function openFrom(port: number, ip?: string): Promise<WebSocket> {
    const client = new WebSocket(
      `ws://127.0.0.1:${port}/ws`,
      ip === undefined ? {} : { headers: { "x-forwarded-for": ip } }
    );
    cleanups.push(async () => client.close());
    return new Promise<WebSocket>((resolve, reject) => {
      client.once("open", () => resolve(client));
      client.once("error", reject);
    });
  }
  const closed = (client: WebSocket): Promise<void> =>
    new Promise((resolve) => {
      client.once("close", () => resolve());
      client.close();
    });

  it("refuses connections beyond the limit from one address and frees the slot on close", async () => {
    const port = await startServer({ trustProxy: true, maxConnectionsPerIp: 2 });
    const first = await openFrom(port, "203.0.113.5");
    await openFrom(port, "203.0.113.5");

    await expect(openFrom(port, "203.0.113.5")).rejects.toBeDefined();
    // Cita adrese netiek skarta.
    await openFrom(port, "203.0.113.6");

    await closed(first);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await openFrom(port, "203.0.113.5");
  });

  it("does not limit loopback, where the real client address is unknown", async () => {
    const port = await startServer({ maxConnectionsPerIp: 1 });
    await openFrom(port);
    await openFrom(port);
    await openFrom(port);
  });
});
