import { describe, expect, it } from "vitest";

import { arenaIsOpen, enterArena, leaveArena } from "../../lib/cup/arenaHistory";

/** A browser's history, as far as the arena uses it. */
function browser(start = "/") {
  const entries: { url: string; state: unknown }[] = [{ url: start, state: null }];
  let at = 0;
  const location = {
    get hash() {
      const url = entries[at]!.url;
      return url.includes("#") ? url.slice(url.indexOf("#")) : "";
    },
    get pathname() {
      return entries[at]!.url.split(/[?#]/u)[0]!;
    },
    get search() {
      const query = entries[at]!.url.split("#")[0]!.split("?")[1];
      return query === undefined ? "" : `?${query}`;
    }
  };
  const history = {
    get state() {
      return entries[at]!.state;
    },
    pushState(state: unknown, _unused: string, url: string) {
      entries.splice(at + 1);
      entries.push({ url: url.startsWith("#") ? location.pathname + location.search + url : url, state });
      at += 1;
    },
    replaceState(state: unknown, _unused: string, url: string) {
      entries[at] = { url, state };
    },
    back() {
      at = Math.max(0, at - 1);
    }
  };
  return { history, location, entries, url: () => entries[at]!.url, depth: () => at };
}

describe("the arena and the browser's Back", () => {
  it("is closed on a plain address and open on the cup's", () => {
    expect(arenaIsOpen(browser("/").location)).toBe(false);
    expect(arenaIsOpen(browser("/#cup").location)).toBe(true);
    expect(arenaIsOpen(browser("/#reset=abc").location)).toBe(false);
  });

  it("opening adds one entry, so Back has something to take away", () => {
    const b = browser("/?lang=lv");
    enterArena(b.history, b.location);
    expect(b.url()).toBe("/?lang=lv#cup");
    expect(b.depth()).toBe(1);
    expect(arenaIsOpen(b.location)).toBe(true);
  });

  it("opening twice adds one entry, not two", () => {
    const b = browser();
    enterArena(b.history, b.location);
    enterArena(b.history, b.location);
    expect(b.depth()).toBe(1);
  });

  it("the browser's Back closes it", () => {
    const b = browser();
    enterArena(b.history, b.location);
    b.history.back();
    expect(arenaIsOpen(b.location)).toBe(false);
  });

  it("closing by the control takes the entry away, like Back does", () => {
    const b = browser("/?lang=lv");
    enterArena(b.history, b.location);
    leaveArena(b.history, b.location);
    expect(b.depth()).toBe(0);
    expect(b.url()).toBe("/?lang=lv");
  });

  it("closing an arena that was opened by its address leaves the page and only clears the address", () => {
    const b = browser("/?lang=lv#cup");
    leaveArena(b.history, b.location);
    expect(b.depth()).toBe(0);
    expect(b.url()).toBe("/?lang=lv");
    expect(arenaIsOpen(b.location)).toBe(false);
  });

  it("is closed on an address that only begins like the cup's", () => {
    expect(arenaIsOpen({ hash: "#cupboard" })).toBe(false);
    expect(arenaIsOpen({ hash: "#cup/rules" })).toBe(false);
  });

  it("closing a closed arena touches no entry, even one this module once marked", () => {
    const page = browser("/?theme=rain");
    enterArena(page.history, page.location);
    // The address lost its #cup by another hand, and the entry kept its mark.
    page.history.replaceState(page.history.state, "", "/?theme=rain");
    const calls: string[] = [];
    const watched = {
      get state() {
        return page.history.state;
      },
      pushState: () => calls.push("push"),
      replaceState: () => calls.push("replace"),
      back: () => calls.push("back")
    };
    leaveArena(watched, page.location);
    expect(calls).toEqual([]);
  });

  it("goes back only over an entry that carries this module's own mark", () => {
    const page = browser("/play");
    page.history.pushState({ cupArena: "someone else's" }, "", "#cup");
    leaveArena(page.history, page.location);
    // Not Back: that would leave for /play's predecessor. Only the address is cleared.
    expect(page.depth()).toBe(1);
    expect(page.url()).toBe("/play");
  });

  it("closing a closed arena does nothing", () => {
    const b = browser("/");
    leaveArena(b.history, b.location);
    expect(b.entries).toEqual([{ url: "/", state: null }]);
  });

  it("keeps what another part of the app stored in the entry", () => {
    const b = browser("/#cup");
    b.history.replaceState({ other: 1 }, "", "/#cup");
    leaveArena(b.history, b.location);
    expect(b.history.state).toEqual({ other: 1 });
  });
});
