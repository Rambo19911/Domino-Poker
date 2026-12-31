// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CupData } from "../../lib/cup/useCup";
import { keptLink } from "../../lib/friends/inviter";
import { useInviteLink, wayToTable } from "../../lib/shell/useInviteLink";

const CODE = "ABCD2345";
/** The table a link names. */
const TABLE = { game: "poker", code: CODE } as const;

/** The page is loaded at this address; what the tab kept before stays. */
const load = (address: string) => {
  window.history.replaceState({ of: "the page" }, "", address);
  return renderHook(useInviteLink, { wrapper: StrictMode }).result;
};
const address = () => window.location.pathname + window.location.search + window.location.hash;

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

describe("a link to a table", () => {
  it("is read once, and leaves the address", () => {
    expect(load(`/?lang=lv#join=${CODE}`).current.table).toEqual(TABLE);
    expect(address()).toBe("/?lang=lv");
    expect(window.history.state).toEqual({ of: "the page" });
  });

  it("brings the inviter's own code too, on either side of it", () => {
    for (const both of [`/?lang=lv#join=${CODE}&friend=K7Q2M9`, `/?lang=lv#friend=k7q2m9&join=${CODE}`]) {
      window.localStorage.clear();
      const link = load(both).current;
      expect(link.table).toEqual(TABLE);
      expect(link.isPersonal).toBe(false);
      expect(address()).toBe("/?lang=lv");
      expect(keptLink()?.code).toBe("K7Q2M9");
    }
  });

  it("may be written in small letters, as somebody types it", () => {
    expect(load(`/#join=${CODE.toLowerCase()}`).current.table).toEqual(TABLE);
  });

  it("brings nobody anywhere with a code no table can have", () => {
    for (const wrong of ["", "ABCD234", "ABCD23456", "ABCD234O", "%E0%A4%A", "<script>", `${CODE}.`]) {
      expect(load(`/#join=${wrong}`).current.table, wrong).toBeNull();
      expect(address(), wrong).toBe("/");
    }
  });

  it("touches no other address", () => {
    for (const other of ["/", "/#cup", "/#reset=a%2Bb", "/#classic=join"]) {
      expect(load(other).current.table).toBeNull();
      expect(address()).toBe(other);
      expect(keptLink()).toBeNull();
    }
  });
});

describe("a friend's own link", () => {
  it("is read once and kept, and brings to no table", () => {
    const link = load("/?lang=lv#friend=K7Q2M9");
    expect(link.current).toMatchObject({ table: null, isPersonal: true });
    expect(address()).toBe("/?lang=lv");
    expect(keptLink()?.code).toBe("K7Q2M9");
    cleanup();
    expect(load("/").current.isPersonal).toBe(false);
    expect(keptLink()?.code).toBe("K7Q2M9");
  });

  it("with a code nobody can have changes nothing of what was kept", () => {
    load("/#friend=K7Q2M9");
    for (const wrong of ["", "K7Q2M", "K7Q2M99", "K7Q2MO", "%E0%A4%A", "<script>"]) {
      cleanup();
      expect(load(`/#friend=${wrong}`).current.isPersonal, wrong).toBe(false);
      expect(address(), wrong).toBe("/");
      expect(keptLink()?.code, wrong).toBe("K7Q2M9");
    }
  });
});

describe("the table a player is on the way to", () => {
  it("is still known after the page was loaded again, until they are there", () => {
    load(`/#join=${CODE}`);
    cleanup();
    const again = load("/");
    expect(again.current.table).toEqual(TABLE);
    act(() => again.current.end());
    expect(again.current.table).toBeNull();
    cleanup();
    expect(load("/").current.table).toBeNull();
  });

  it("is the one of the latest link", () => {
    load(`/#join=${CODE}`);
    cleanup();
    expect(load("/#join=WXYZ2345").current.table).toEqual({ game: "poker", code: "WXYZ2345" });
  });

  it("is forgotten after an hour, when its code is surely dead", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    load(`/#join=${CODE}`);
    cleanup();
    vi.setSystemTime(Date.now() + 59 * 60_000);
    expect(load("/").current.table).toEqual(TABLE);
    cleanup();
    vi.setSystemTime(Date.now() + 2 * 60_000);
    expect(load("/").current.table).toBeNull();
  });

  it("is not read out of anything else the tab may have kept", () => {
    for (const kept of ["", " ", "{}", `chess:room-1 ${Date.now()}`, `classic: ${Date.now()}`, "fives:room-1", `nothing ${Date.now()}`, CODE, `${CODE} soon`, `${CODE} ${Date.now() + 60_000}`]) {
      window.sessionStorage.setItem("domino-poker-invite", kept);
      expect(load("/").current.table, kept).toBeNull();
      cleanup();
    }
  });

  it("can be named by a code the player types", () => {
    const link = load("/");
    act(() => link.current.ask(TABLE));
    expect(link.current.table).toEqual(TABLE);
  });

  it("can be a friend's, of any game, and is still known after the page was loaded again", () => {
    for (const game of ["poker", "classic", "fives"] as const) {
      const table = { game, roomId: "3f1c0b52-77aa-4c1e-9d0f-1b2c3d4e5f60" };
      const link = load("/");
      act(() => link.current.ask(table));
      expect(link.current.table).toEqual(table);
      cleanup();
      expect(load("/").current.table).toEqual(table);
      cleanup();
    }
  });
});

describe("the way from the lobby to the table", () => {
  const cupOf = (code: string, phase = "running") => ({ status: "ready", stale: null, cup: { player: { code }, phase } }) as unknown as CupData;
  const NO_CUP: CupData = { status: "absent" };
  const way = (more: Partial<Parameters<typeof wayToTable>[0]>) => wayToTable({ game: "poker", screen: "lobby", isSeatedInRooms: false, account: "authenticated", cup: NO_CUP, ownMatch: "none", ...more });

  it("is open for a guest at once: a guest has no seat in the cup", () => {
    expect(way({ account: "anonymous", cup: { status: "loading" } })).toBe("go");
  });

  it("waits until it is known who the player is, and whether the cup has them at a table", () => {
    expect(way({ account: "loading" })).toBe("wait");
    expect(way({ cup: { status: "loading" } })).toBe("wait");
    expect(way({ cup: { status: "failed", failure: "server" } })).toBe("go");
    expect(way({})).toBe("go");
  });

  it("ends at the table the player plays at in the cup, and not at a check-in", () => {
    for (const code of ["playing", "awaiting_table"]) expect(way({ cup: cupOf(code), ownMatch: "playing" }), code).toBe("other");
    expect(way({ screen: "cup-table", cup: { status: "loading" } })).toBe("other");
    for (const code of ["checked_in", "registered", "eliminated"]) expect(way({ cup: cupOf(code) }), code).toBe("go");
    expect(way({ cup: cupOf("finalist", "finished") })).toBe("go");
  });

  it("is open to who has played their match of the cup, though its stage goes on, in every game", () => {
    for (const game of ["poker", "classic", "fives"] as const)
      for (const code of ["playing", "awaiting_table", "finalist"]) expect(way({ game, cup: cupOf(code), ownMatch: "none" }), `${game} ${code}`).toBe("go");
  });

  it("waits until the server has told whether the match of who is in the cup is still played", () => {
    expect(way({ cup: cupOf("playing"), ownMatch: "unknown" })).toBe("wait");
    for (const code of ["checked_in", "eliminated"]) expect(way({ cup: cupOf(code), ownMatch: "unknown" }), code).toBe("go");
  });

  it("waits for what the rooms of Classic Domino say of a seat the device remembers", () => {
    expect(way({ screen: "classic-rooms" })).toBe("wait");
    expect(way({ screen: "classic-rooms", isSeatedInRooms: true })).toBe("other");
  });

  it("is the same to a table of Classic Domino or All Fives, whose rooms know a seat there from another one", () => {
    for (const game of ["classic", "fives"] as const) {
      expect(way({ game }), game).toBe("go");
      expect(way({ game, cup: cupOf("playing"), ownMatch: "playing" }), game).toBe("other");
      expect(way({ game, screen: "classic-rooms", isSeatedInRooms: true }), game).toBe("wait");
    }
  });

  it("is left to the screen where the player is", () => {
    for (const screen of ["mp-lobby", "game", "pyramid", "classic", "reset"] as const) expect(way({ screen }), screen).toBe("wait");
  });
});
