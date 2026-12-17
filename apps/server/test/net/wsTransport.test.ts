import type { AddressInfo } from "node:net";

import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway } from "../../src/net/WebSocketGateway.js";
import { attachWebSocketGateway } from "../../src/net/wsTransport.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((fn) => fn()));
});

async function startServer(): Promise<number> {
  const displayIds = new DisplayIdRegistry();
  const rooms = new RoomManager({ clock: () => Date.now(), displayIds });
  const chat = new LobbyChat({ clock: () => Date.now() });
  const gateway = new WebSocketGateway({
    clock: () => Date.now(),
    displayIds,
    router: new CoreMessageRouter({ rooms, chat })
  });
  const server = createHealthHttpServer();
  attachWebSocketGateway(server, gateway);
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
});
