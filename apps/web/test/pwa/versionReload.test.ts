import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ReloadGate } from "../../lib/pwa/reloadGate";
import { VersionReload, webServes } from "../../lib/pwa/versionReload";

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
};

function page(own = "8.4", stored: readonly string[] = [], keeps = true) {
  const gate = new ReloadGate();
  gate.setPlace("free");
  const reload = vi.fn();
  const served = vi.fn(async () => true);
  const store = { value: stored };
  const version = new VersionReload({
    gate,
    own,
    read: () => store.value,
    write: (next) => {
      if (keeps) store.value = next;
    },
    served,
    reload
  });
  return { gate, reload, served, store, version };
}

describe("reloading for another version", () => {
  it("does nothing for its own version", async () => {
    const { version, reload } = page();
    version.serverIs("8.4");
    await settle();
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads once for a new one, however often it is told", async () => {
    const { version, reload, store } = page();
    version.serverIs("8.5");
    version.serverIs("8.5");
    await settle();
    version.serverIs("8.5");
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(store.value).toEqual(["8.5"]);
  });

  it("does not loop when the web server still gives the old build, and reloads for the version after it", async () => {
    const { version, reload } = page("8.4", ["8.5"]);
    version.serverIs("8.5");
    await settle();
    expect(reload).not.toHaveBeenCalled();
    version.serverIs("8.6");
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not let two reasons take turns", async () => {
    const { version, reload } = page("8.4", ["protocol-1", "8.5"]);
    version.want("protocol-1");
    version.serverIs("8.5");
    await settle();
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads for an older version too: an update can be taken back", async () => {
    const { version, reload } = page("8.5");
    version.serverIs("8.4");
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("waits for the player to be back in the lobby", async () => {
    const { version, gate, reload } = page();
    gate.setPlace("busy");
    version.serverIs("8.5");
    await settle();
    expect(reload).not.toHaveBeenCalled();
    gate.setPlace("free");
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("no longer reloads once the server is back at this page's version", async () => {
    const { version, gate, reload } = page();
    gate.setPlace("busy");
    version.serverIs("8.5");
    version.serverIs("8.4");
    gate.setPlace("free");
    await settle();
    expect(reload).not.toHaveBeenCalled();
  });

  it("waits again when the player left the lobby while the web server was asked", async () => {
    const { version, gate, reload, served } = page();
    served.mockImplementationOnce(async () => {
      gate.setPlace("busy");
      return true;
    });
    version.serverIs("8.5");
    await settle();
    expect(reload).not.toHaveBeenCalled();
    gate.setPlace("free");
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload onto a web server that is down, and tries at the next word of the version", async () => {
    const { version, reload, served, store } = page();
    served.mockResolvedValueOnce(false);
    version.serverIs("8.5");
    await settle();
    expect(reload).not.toHaveBeenCalled();
    expect(store.value).toEqual([]);
    version.serverIs("8.5");
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload where nothing can be remembered", async () => {
    const { version, reload } = page("8.4", [], false);
    version.serverIs("8.5");
    await settle();
    expect(reload).not.toHaveBeenCalled();
  });

  it("knows the page came for its version", () => {
    expect(page("8.5", ["8.3", "8.5"]).version.cameFor()).toBe("8.5");
    expect(page("8.4", ["8.5"]).version.cameFor()).toBeNull();
    expect(page("8.4").version.cameFor()).toBeNull();
  });
});

describe("the version a page was reloaded for", () => {
  it("is its own when that was the latest reason, however many came before", () => {
    expect(page("8.5", ["8.5"]).version.cameFor()).toBe("8.5");
    expect(page("8.7", ["8.5", "8.6", "8.7"]).version.cameFor()).toBe("8.7");
    expect(page("8.6", ["8.5", "8.6", "8.7"]).version.cameFor()).toBeNull();
  });
});

describe("webServes", () => {
  const worker = (version: string) => new Response(`const CACHE = "domino-poker-v${version}";`);
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const ask = async (version: string): Promise<{ served: boolean; asked: number }> => {
    const answer = webServes(version);
    await vi.runAllTimersAsync();
    return { served: await answer, asked: vi.mocked(fetch).mock.calls.length };
  };

  it("waits until the web server is up and gives the version", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => worker("8.5")).mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(new Response("", { status: 502 })).mockResolvedValueOnce(worker("8.4"))
    );
    expect(await ask("8.5")).toEqual({ served: true, asked: 4 });
    expect(fetch).toHaveBeenCalledWith("/sw.js", { cache: "no-store" });
  });

  it("believes a server that is there but never names the version, and not one that stays down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => worker("8.4")));
    expect(await ask("8.5")).toEqual({ served: true, asked: 15 });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 502 })));
    expect((await ask("8.5")).served).toBe(false);
  });

  it("asks at once, then every second", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => worker("8.4")));
    const answer = webServes("8.5");
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.runAllTimersAsync();
    await answer;
  });

  it("asks once when the reason is no version", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => worker("8.4")));
    expect(await ask("protocol-1")).toEqual({ served: true, asked: 1 });
  });
});
