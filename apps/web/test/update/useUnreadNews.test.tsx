// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NEWS_SEEN_KEY } from "../../lib/update/seenNews";
import { useUnreadNews, type Reader } from "../../lib/update/useUnreadNews";

/** The server: its notes, and what each account has seen, by token. */
const server = { newest: "8.5", hasNotes: true, seen: new Map<string, string | null>(), down: false, sent: [] as string[] };

const guest: Reader = { status: "anonymous", user: null, getToken: () => undefined };
const account = (id: string): Reader => ({ status: "authenticated", user: { id }, getToken: () => id });

async function answer(url: string, init: RequestInit = {}): Promise<Response> {
  if (server.down) throw new TypeError("Failed to fetch");
  if (url.includes("/update/notes")) {
    const sections = { new: ["x"], fixes: [], changes: [] };
    return Response.json({ lang: "en", hasMore: false, notes: server.hasNotes ? [{ version: server.newest, appliedAt: 1, appliedWith: null, sections }] : [] });
  }
  const token = new Headers(init.headers).get("authorization")!.replace("Bearer ", "");
  if (init.method === "POST") {
    const { version } = JSON.parse(String(init.body)) as { version: string };
    server.sent.push(`${token} ${version}`);
    server.seen.set(token, version);
  }
  return Response.json({ version: server.seen.get(token) ?? null });
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
async function lobby(reader: Reader) {
  const view = renderHook((props: Reader) => useUnreadNews(props), { initialProps: reader });
  await settle();
  return view;
}

beforeEach(() => {
  window.localStorage.clear();
  Object.assign(server, { newest: "8.5", hasNotes: true, seen: new Map(), down: false, sent: [] });
  vi.stubGlobal("fetch", vi.fn(answer));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a guest", () => {
  it("who has never been here is told of no history, and of the next version", async () => {
    expect((await lobby(guest)).result.current.unread).toBe(false);
    expect(window.localStorage.getItem(NEWS_SEEN_KEY)).toBe("8.5");
    server.newest = "8.6";
    expect((await lobby(guest)).result.current.unread).toBe(true);
    // Being told is not having read: the dot is there at the next visit too.
    expect((await lobby(guest)).result.current.unread).toBe(true);
  });

  it("sees the dot go as the list opens, and it stays away once the list was shown", async () => {
    window.localStorage.setItem(NEWS_SEEN_KEY, "8.4");
    const { result } = await lobby(guest);
    expect(result.current.unread).toBe(true);
    act(() => result.current.open());
    expect(result.current.unread).toBe(false);
    // The list did not come: nothing was read.
    expect(window.localStorage.getItem(NEWS_SEEN_KEY)).toBe("8.4");
    act(() => result.current.shown("8.5"));
    expect((await lobby(guest)).result.current.unread).toBe(false);
  });

  it("who opens the list before the server has answered gets no dot after it", async () => {
    window.localStorage.setItem(NEWS_SEEN_KEY, "8.4");
    const { result } = renderHook(() => useUnreadNews(guest));
    act(() => result.current.open());
    await settle();
    expect(result.current.unread).toBe(false);
  });

  it("whose browser keeps nothing gets no dot, and no error", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { result } = await lobby(guest);
    expect(result.current.unread).toBe(false);
    act(() => result.current.shown("8.5"));
  });

  it("with rubbish in the storage is a new one", async () => {
    window.localStorage.setItem(NEWS_SEEN_KEY, "latest");
    expect((await lobby(guest)).result.current.unread).toBe(false);
    expect(window.localStorage.getItem(NEWS_SEEN_KEY)).toBe("8.5");
  });

  it("is told nothing by a server that does not answer or has no notes, and nothing is kept", async () => {
    server.down = true;
    expect((await lobby(guest)).result.current.unread).toBe(false);
    server.down = false;
    server.hasNotes = false;
    expect((await lobby(guest)).result.current.unread).toBe(false);
    expect(window.localStorage.getItem(NEWS_SEEN_KEY)).toBeNull();
  });
});

describe("an account", () => {
  it("has its dot on every device until one of them shows the list", async () => {
    server.seen.set("marta", "8.4");
    const phone = await lobby(account("marta"));
    expect(phone.result.current.unread).toBe(true);
    act(() => phone.result.current.shown("8.5"));
    await settle();
    expect(server.sent).toEqual(["marta 8.5"]);
    window.localStorage.clear();
    expect((await lobby(account("marta"))).result.current.unread).toBe(false);
  });

  it("goes by what the account has seen, not by what this device has", async () => {
    window.localStorage.setItem(NEWS_SEEN_KEY, "8.5");
    server.seen.set("marta", "8.4");
    expect((await lobby(account("marta"))).result.current.unread).toBe(true);
  });

  it("made just now begins from what the guest on this device had seen", async () => {
    window.localStorage.setItem(NEWS_SEEN_KEY, "8.4");
    expect((await lobby(account("new"))).result.current.unread).toBe(true);
    expect(server.sent).toEqual(["new 8.4"]);
  });

  it("made just now on a new device is told of no history, and begins from the newest", async () => {
    expect((await lobby(account("new"))).result.current.unread).toBe(false);
    expect(server.sent).toEqual(["new 8.5"]);
  });

  it("is not looked for before the session is known", async () => {
    await lobby({ status: "loading", user: null, getToken: () => "marta" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not leave its dot to the guest after it", async () => {
    server.seen.set("marta", "8.4");
    const view = await lobby(account("marta"));
    expect(view.result.current.unread).toBe(true);
    window.localStorage.setItem(NEWS_SEEN_KEY, "8.5");
    view.rerender(guest);
    expect(view.result.current.unread).toBe(false);
    await settle();
    expect(view.result.current.unread).toBe(false);
  });

  it("is not given the dot of the reader before it, whose answer comes late", async () => {
    window.localStorage.setItem(NEWS_SEEN_KEY, "8.4");
    server.seen.set("marta", "8.5");
    const late: (() => void)[] = [];
    vi.mocked(fetch).mockImplementationOnce(async (url) => {
      await new Promise<void>((resolve) => late.push(resolve));
      return answer(String(url));
    });
    const view = renderHook((props: Reader) => useUnreadNews(props), { initialProps: guest });
    view.rerender(account("marta"));
    await settle();
    late.forEach((send) => send());
    await settle();
    expect(view.result.current.unread).toBe(false);
  });

  it("that comes after a guest who opened the list has its own dot", async () => {
    window.localStorage.setItem(NEWS_SEEN_KEY, "8.5");
    server.seen.set("marta", "8.4");
    const view = await lobby(guest);
    act(() => view.result.current.open());
    view.rerender(account("marta"));
    await settle();
    expect(view.result.current.unread).toBe(true);
  });
});

describe("what this device has seen", () => {
  it("is never lowered", async () => {
    window.localStorage.setItem(NEWS_SEEN_KEY, "8.10");
    const { result } = await lobby(guest);
    act(() => result.current.shown("8.9"));
    expect(window.localStorage.getItem(NEWS_SEEN_KEY)).toBe("8.10");
  });
});
