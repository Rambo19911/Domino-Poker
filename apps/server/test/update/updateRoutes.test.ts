import type { AddressInfo } from "node:net";

import { update } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { createHealthHttpServer } from "../../src/httpServer.js";
import { createUpdateStatusHandler } from "../../src/update/updateRoutes.js";

const ORIGIN = "http://localhost:3000";
const status: update.UpdateStatus = { version: "8.3", serverNow: 5, notice: { phase: "countdown", version: "8.4", deadline: 9 } };

/** The paths the handler left to the ones after it. */
const passedOn: (string | undefined)[] = [];

async function ask(requests: readonly { method?: string; path?: string; ip?: string }[]): Promise<Response[]> {
  const handler = createUpdateStatusHandler({ status: () => status, webOrigins: [ORIGIN], clock: () => 1_000, dev: false, trustProxy: true });
  const server = createHealthHttpServer({ apiHandlers: [handler, async (request) => (passedOn.push(request.url), false)] });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const answers: Response[] = [];
    for (const { method = "GET", path = "/update/status", ip = "10.0.0.1" } of requests) {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`;
      answers.push(await fetch(url, { method, headers: { origin: ORIGIN, "x-forwarded-for": ip } }));
    }
    return answers;
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("GET /update/status", () => {
  it("answers anybody with the status, for the web origin, never cached", async () => {
    const [answer] = await ask([{}]);
    expect(answer!.status).toBe(200);
    expect(await answer!.json()).toEqual(status);
    expect(answer!.headers.get("cache-control")).toBe("no-store");
    expect(answer!.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });

  it("leaves the other /update/ paths to others, and takes no other method", async () => {
    const answers = await ask([{ method: "OPTIONS" }, { method: "POST" }, { path: "/update/notes" }]);
    expect(answers.map((answer) => answer.status)).toEqual([204, 404, 404]);
    expect(passedOn).toEqual(["/update/notes"]);
  });

  it("lets a crowd behind one address poll, and stops a flood without stopping others", async () => {
    const crowd = await ask([...Array.from({ length: 601 }, () => ({})), { ip: "10.0.0.2" }]);
    const statuses = crowd.map((answer) => answer.status);
    expect(statuses.slice(0, 600).every((one) => one === 200)).toBe(true);
    expect(statuses.slice(600)).toEqual([429, 200]);
  });
});
