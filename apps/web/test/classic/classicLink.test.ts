import { describe, expect, it } from "vitest";

import { CLASSIC_HASH, CLASSIC_ROOMS_HASH, FIVES_ROOMS_HASH, enterClassic, leaveClassic, readClassicLink } from "../../lib/classic/classicLink";

describe("the address of Classic Domino", () => {
  it("opens a match against bots, with a seed when the address gives one", () => {
    expect(readClassicLink("#classic", true)).toEqual({ kind: "bots", rules: "classic", seed: null });
    expect(readClassicLink("#classic=abc%20d", true)).toEqual({ kind: "bots", rules: "classic", seed: "abc d" });
  });

  it("opens the open rooms' lobby", () => {
    expect(readClassicLink("#classic-rooms", true)).toEqual({ kind: "rooms", rules: "classic" });
  });

  it("means nothing without the switch, or for another address", () => {
    expect(readClassicLink("#classic-rooms", false)).toBeNull();
    expect(readClassicLink("#classic", false)).toBeNull();
    expect(readClassicLink("#classic=", true)).toBeNull();
    expect(readClassicLink("#classic=%E0%A4%A", true)).toBeNull();
    expect(readClassicLink("#classic-roomsx", true)).toBeNull();
    expect(readClassicLink("#cup", true)).toBeNull();
  });
});

describe("the address of All Fives", () => {
  it("opens the same screens as Classic Domino's, for its own game", () => {
    expect(readClassicLink("#fives", true, true)).toEqual({ kind: "bots", rules: "fives", seed: null });
    expect(readClassicLink("#fives=abc%20d", true, true)).toEqual({ kind: "bots", rules: "fives", seed: "abc d" });
    expect(readClassicLink(FIVES_ROOMS_HASH, true, true)).toEqual({ kind: "rooms", rules: "fives" });
    expect(readClassicLink("#classic", true, true)).toEqual({ kind: "bots", rules: "classic", seed: null });
  });

  it("means nothing in a build without All Fives or without Classic, or for another address", () => {
    for (const hash of ["#fives", "#fives=abc", "#fives-rooms"]) {
      expect(readClassicLink(hash, true, false)).toBeNull();
      expect(readClassicLink(hash, true)).toBeNull();
      expect(readClassicLink(hash, false, true)).toBeNull();
    }
    expect(readClassicLink("#fives=", true, true)).toBeNull();
    expect(readClassicLink("#fivesx", true, true)).toBeNull();
  });
});

/** A browser's history, as far as Classic's screens use it. */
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
  return { history, location, url: () => entries[at]!.url, depth: () => at, entries: () => entries.length };
}

describe("Classic's screens and the browser's Back", () => {
  it("opening from the lobby adds one entry with the screen's address, so Back returns to the lobby", () => {
    const b = browser("/?lang=lv");
    enterClassic(b.history, CLASSIC_ROOMS_HASH);
    expect(b.url()).toBe("/?lang=lv#classic-rooms");
    expect(b.depth()).toBe(1);
    b.history.back();
    expect(b.url()).toBe("/?lang=lv");
  });

  it("leaving a screen the lobby opened goes back over its entry and leaves none behind", () => {
    const b = browser("/?lang=lv");
    enterClassic(b.history, CLASSIC_HASH);
    leaveClassic(b.history, b.location);
    expect(b.url()).toBe("/?lang=lv");
    expect(b.depth()).toBe(0);
  });

  it("leaving a screen opened by its address only clears the address: there is no entry of ours to go back over", () => {
    const b = browser("/?from=x#classic=seed");
    leaveClassic(b.history, b.location);
    expect(b.url()).toBe("/?from=x");
    expect(b.depth()).toBe(0);
    expect(b.entries()).toBe(1);
  });
});
