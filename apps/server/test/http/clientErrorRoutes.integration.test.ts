import type { AddressInfo } from "node:net";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  createClientErrorHandler,
  type ClientErrorReport
} from "../../src/http/clientErrorRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";

const ORIGIN = "http://localhost:3000";

describe("client error report route (integration)", () => {
  let reports: ClientErrorReport[];
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;
  let nowMs: number;

  beforeEach(async () => {
    nowMs = 100_000;
    reports = [];
    server = createHealthHttpServer({
      apiHandlers: [
        createClientErrorHandler({
          report: (entry) => reports.push(entry),
          webOrigins: [ORIGIN],
          clock: () => nowMs,
          dev: true,
          trustProxy: false
        })
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });

  function send(body: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return fetch(`${base}/stats/client-error`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body)
    });
  }

  const valid = {
    kind: "error",
    message: "Cannot read properties of undefined (reading 'tiles')",
    stack: "TypeError: Cannot read...\n    at Table (chunk-abc.js:1:2)",
    path: "/",
    version: "7.6"
  };

  it("records a report with the browser's user agent and answers 204", async () => {
    const res = await send(valid, { "user-agent": "TestBrowser/1.0" });

    expect(res.status).toBe(204);
    expect(reports).toEqual([{ ...valid, userAgent: "TestBrowser/1.0", at: 100_000 }]);
  });

  it("accepts a report without the optional fields", async () => {
    const res = await send({ kind: "unhandledrejection", message: "boom" });

    expect(res.status).toBe(204);
    expect(reports[0]).toMatchObject({ kind: "unhandledrejection", message: "boom" });
  });

  it("rejects malformed and oversized reports without recording them", async () => {
    expect((await send({ kind: "error" })).status).toBe(400);
    expect((await send({ kind: "nonsense", message: "x" })).status).toBe(400);
    expect((await send({ kind: "error", message: "x".repeat(600) })).status).toBe(400);
    expect((await send("not json")).status).toBe(400);
    // Pārāk liels ķermenis: serveris atbild 413 un aizver savienojumu, tāpēc klients redz
    // vai nu 413, vai pārtrauktu savienojumu — abos gadījumos nekas netiek ierakstīts.
    const oversized = await send({ kind: "error", message: "x", stack: "s".repeat(20_000) }).then(
      (res) => res.status,
      () => "closed"
    );
    expect([413, "closed"]).toContain(oversized);
    expect(reports).toEqual([]);
  });

  it("limits how many reports one address can send per hour", async () => {
    for (let i = 0; i < 20; i += 1) {
      expect((await send(valid)).status).toBe(204);
    }
    expect((await send(valid)).status).toBe(429);
    expect(reports).toHaveLength(20);

    nowMs += 60 * 60 * 1000 + 1;
    expect((await send(valid)).status).toBe(204);
  });

  it("leaves other /stats paths to the stats handler", async () => {
    const res = await fetch(`${base}/stats/leaderboard`);
    expect(res.status).toBe(404);
    expect(reports).toEqual([]);
  });
});
