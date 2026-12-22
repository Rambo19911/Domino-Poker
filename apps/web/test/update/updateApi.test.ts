import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchUpdateStatus } from "../../lib/update/updateApi";

const answers = (response: () => Promise<Response>) => vi.stubGlobal("fetch", vi.fn(response));
const status = { version: "8.4", serverNow: 5, notice: { phase: "countdown", version: "8.5", deadline: 9 } };

describe("fetchUpdateStatus", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads the status, past every cache", async () => {
    answers(async () => Response.json(status));
    expect(await fetchUpdateStatus()).toEqual({ kind: "status", status });
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/update\/status$/u), { cache: "no-store" });
  });

  it("knows a server without the service by its 404 or an answer that makes no sense", async () => {
    for (const response of [new Response("{}", { status: 404 }), Response.json({ version: "latest" }), new Response("<html>")]) {
      answers(async () => response);
      expect(await fetchUpdateStatus()).toEqual({ kind: "absent" });
    }
  });

  it("knows a server that is down by the network or the proxy", async () => {
    answers(async () => Promise.reject(new TypeError("Failed to fetch")));
    expect(await fetchUpdateStatus()).toEqual({ kind: "silent" });
    for (const code of [500, 502, 503]) {
      answers(async () => new Response("", { status: code }));
      expect(await fetchUpdateStatus()).toEqual({ kind: "silent" });
    }
  });
});
