import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const ORIGIN = "https://game.example";

/** The worker in a page's place: its fetch handler, the network it sees, and the cache it fills. */
function worker(network: () => Promise<Response>, kept?: string) {
  const handlers = new Map<string, (event: unknown) => void>();
  const stored: string[] = [];
  const caches = {
    open: async () => ({ put: async (request: Request) => void stored.push(new URL(request.url).pathname), addAll: async () => undefined }),
    match: async () => (kept === undefined ? undefined : new Response(kept)),
    keys: async () => []
  };
  const self = { location: new URL(ORIGIN), addEventListener: (type: string, run: (event: unknown) => void) => handlers.set(type, run) };
  const fetch = vi.fn(network);
  runInNewContext(source, { self, caches, fetch, URL, Promise, console });
  const get = async (path: string, init?: RequestInit): Promise<string | null> => {
    let answer: Promise<Response> | null = null;
    handlers.get("fetch")!({
      request: new Request(`${ORIGIN}${path}`, init),
      waitUntil: () => undefined,
      respondWith: (response: Promise<Response>) => {
        answer = response;
      }
    });
    if (answer === null) return null;
    const text = await (await (answer as Promise<Response>)).text();
    await new Promise((resolve) => setTimeout(resolve, 0));
    return text;
  };
  return { get, stored, fetch };
}

describe("the service worker", () => {
  it("leaves the update service's addresses to the network", async () => {
    const { get, stored } = worker(async () => new Response("live"));
    expect(await get("/update/status")).toBeNull();
    expect(await get("/update/notes?lang=lv")).toBeNull();
    expect(stored).toEqual([]);
  });

  it("never answers what is switched off from what it kept: without a server every part is on", async () => {
    const { get, stored } = worker(async () => new Response("live"), "kept");
    expect(await get("/switches")).toBeNull();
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
    expect(await worker(async () => Promise.reject(new Error("offline")), "cached").get("/icons/icon-192.png")).toBe("cached");
  });

  it("hands on a failed answer and does not keep it", async () => {
    const { get, stored } = worker(async () => new Response("bad gateway", { status: 502 }));
    expect(await get("/_next/static/a.js")).toBe("bad gateway");
    expect(stored).toEqual([]);
  });

  it("leaves what is one account's own to the network: offline, the next account must not be shown it", async () => {
    const { get, stored } = worker(async () => new Response("live"), "cached");
    expect(await get("/profile/me", { headers: { authorization: "Bearer a" } })).toBeNull();
    expect(stored).toEqual([]);
  });

  const PICTURE = "/assets/shop/tab/tiles.webp";

  it("gives a picture it has at once, and then asks for a newer one", async () => {
    const { get, stored } = worker(async () => new Response("newer"), "kept");
    expect(await get(PICTURE)).toBe("kept");
    expect(stored).toEqual([PICTURE]);
    expect(await worker(async () => Promise.reject(new Error("offline")), "kept").get(PICTURE)).toBe("kept");
  });

  it("gets a picture it does not have, and keeps it", async () => {
    const { get, stored } = worker(async () => new Response("live"));
    expect(await get(PICTURE)).toBe("live");
    expect(stored).toEqual([PICTURE]);
  });

  it("does not ask again for a picture that is only loaded ahead", async () => {
    const { get, fetch } = worker(async () => new Response("newer"), "kept");
    expect(await get(PICTURE, { cache: "force-cache" })).toBe("kept");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("leaves the parts of a sound that is played while it loads to the network", async () => {
    const { get } = worker(async () => new Response("part", { status: 206 }), "whole");
    expect(await get("/assets/sounds/background_music.mp3", { headers: { range: "bytes=0-" } })).toBe("part");
  });
});
