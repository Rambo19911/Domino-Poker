import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchNews, fetchNote, fetchReleases, fetchSeen, sendSeen } from "../../lib/update/newsApi";

const answers = (response: () => Promise<Response>) => vi.stubGlobal("fetch", vi.fn(response));
const asked = () => {
  const [url, init] = vi.mocked(fetch).mock.calls[0]!;
  return { url: new URL(String(url)), init: init! };
};
const page = { lang: "lv", hasMore: true, notes: [{ version: "8.5", appliedAt: 1, appliedWith: null, sections: { new: ["Jauns."], fixes: [], changes: [] } }] };
const FAILURES = [
  async () => new Response("{}", { status: 404 }),
  async () => new Response("", { status: 503 }),
  async () => new Response("<html>"),
  async () => Response.json({ notes: "?" }),
  async () => Promise.reject(new TypeError("Failed to fetch"))
];

afterEach(() => vi.unstubAllGlobals());

describe("fetchNews", () => {
  it("asks for the newest in a language, past every cache", async () => {
    answers(async () => Response.json(page));
    expect(await fetchNews("lv")).toEqual(page);
    expect(asked().url.pathname).toBe("/update/notes");
    expect(Object.fromEntries(asked().url.searchParams)).toEqual({ lang: "lv" });
    expect(asked().init.cache).toBe("no-store");
  });

  it("has nothing to tell when there is no answer that makes sense", async () => {
    for (const failure of FAILURES) {
      answers(failure);
      expect(await fetchNews("en")).toBeNull();
    }
  });

  it("does not wait for ever", async () => {
    answers(async () => Response.json(page));
    await fetchNews("en");
    expect(asked().init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("fetchReleases", () => {
  const list = { hasMore: true, releases: [{ version: "8.5", appliedAt: 1, hourKnown: true }] };

  it("asks for the versions without their notes: the newest, or what is before one", async () => {
    answers(async () => Response.json(list));
    expect(await fetchReleases()).toEqual(list);
    expect([asked().url.pathname, asked().url.search]).toEqual(["/update/releases", ""]);
    answers(async () => Response.json(list));
    await fetchReleases("8.5");
    expect(Object.fromEntries(asked().url.searchParams)).toEqual({ before: "8.5" });
  });

  it("has nothing to tell when there is no answer that makes sense", async () => {
    for (const failure of FAILURES) {
      answers(failure);
      expect(await fetchReleases()).toBeNull();
    }
  });
});

describe("fetchNote", () => {
  it("asks for one version in a language, and says which language came", async () => {
    answers(async () => Response.json({ ...page, lang: "en" }));
    expect(await fetchNote("lv", "8.5")).toEqual({ ...page.notes[0], lang: "en" });
    expect(Object.fromEntries(asked().url.searchParams)).toEqual({ lang: "lv", version: "8.5" });
  });

  it("has nothing to tell when that version is not in the answer, or there is none", async () => {
    for (const failure of [async () => Response.json(page), ...FAILURES]) {
      answers(failure);
      expect(await fetchNote("en", "8.4")).toBeNull();
    }
  });
});

describe("the account's last seen version", () => {
  it("is read and kept with the account's token", async () => {
    answers(async () => Response.json({ version: "8.4" }));
    expect(await fetchSeen("token-1")).toEqual({ version: "8.4" });
    expect(asked().url.pathname).toBe("/update/seen");
    expect(new Headers(asked().init.headers).get("authorization")).toBe("Bearer token-1");

    answers(async () => Response.json({ version: "8.5" }));
    await sendSeen("token-1", "8.5");
    expect(asked().url.pathname).toBe("/update/seen");
    expect(asked().init.method).toBe("POST");
    expect(new Headers(asked().init.headers).get("authorization")).toBe("Bearer token-1");
    expect(asked().init.body).toBe('{"version":"8.5"}');
  });

  it("tells an account that has seen nothing from a server that did not say", async () => {
    answers(async () => Response.json({ version: null }));
    expect(await fetchSeen("t")).toEqual({ version: null });
    for (const failure of [...FAILURES, async () => new Response("{}", { status: 401 })]) {
      answers(failure);
      expect(await fetchSeen("t")).toBeNull();
    }
  });

  it("leaves no error behind when it cannot be kept", async () => {
    answers(async () => Promise.reject(new TypeError("Failed to fetch")));
    await expect(sendSeen("t", "8.5")).resolves.toBeUndefined();
  });
});
