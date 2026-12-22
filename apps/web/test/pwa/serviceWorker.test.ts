import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const ORIGIN = "https://game.example";

/** The worker in a page's place: its fetch handler, the network it sees, and the cache it fills. */
function worker(network: () => Promise<Response>) {
  const handlers = new Map<string, (event: unknown) => void>();
  const stored: string[] = [];
  const caches = {
    open: async () => ({ put: async (request: Request) => void stored.push(new URL(request.url).pathname), addAll: async () => undefined }),
    match: async () => new Response("cached"),
    keys: async () => []
  };
  const self = { location: new URL(ORIGIN), addEventListener: (type: string, run: (event: unknown) => void) => handlers.set(type, run) };
  const fetch = vi.fn(network);
  runInNewContext(source, { self, caches, fetch, URL, Promise, console });
  const get = async (path: string): Promise<string | null> => {
    let answer: Promise<Response> | null = null;
    handlers.get("fetch")!({
      request: new Request(`${ORIGIN}${path}`),
      respondWith: (response: Promise<Response>) => {
        answer = response;
      }
    });
    if (answer === null) return null;
    const text = await (await (answer as Promise<Response>)).text();
    await new Promise((resolve) => setTimeout(resolve, 0));
    return text;
  };
  return { get, stored };
}

describe("the service worker", () => {
  it("leaves the update service's addresses to the network", async () => {
    const { get, stored } = worker(async () => new Response("live"));
    expect(await get("/update/status")).toBeNull();
    expect(await get("/update/notes?lang=lv")).toBeNull();
    expect(stored).toEqual([]);
  });

  it("never answers for itself: a page asks for it to learn whether the web server is back", async () => {
    const { get, stored } = worker(async () => Promise.reject(new Error("down")));
    expect(await get("/sw.js")).toBeNull();
    expect(stored).toEqual([]);
  });

  it("keeps a good answer for when the network is gone", async () => {
    const { get, stored } = worker(async () => new Response("live"));
    expect(await get("/icons/icon-192.png")).toBe("live");
    expect(stored).toEqual(["/icons/icon-192.png"]);
    expect(await worker(async () => Promise.reject(new Error("offline"))).get("/icons/icon-192.png")).toBe("cached");
  });

  it("hands on a failed answer and does not keep it", async () => {
    const { get, stored } = worker(async () => new Response("bad gateway", { status: 502 }));
    expect(await get("/_next/static/a.js")).toBe("bad gateway");
    expect(stored).toEqual([]);
  });
});
