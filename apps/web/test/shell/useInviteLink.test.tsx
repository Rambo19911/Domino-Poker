// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CupData } from "../../lib/cup/useCup";
import { useInviteLink, wayToTable } from "../../lib/shell/useInviteLink";

const CODE = "ABCD2345";

/** The page is loaded at this address; what the tab kept before stays. */
const load = (address: string) => {
  window.history.replaceState({ of: "the page" }, "", address);
  return renderHook(useInviteLink, { wrapper: StrictMode }).result;
};
const address = () => window.location.pathname + window.location.search + window.location.hash;

beforeEach(() => window.sessionStorage.clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

describe("a link to a table", () => {
  it("is read once, and leaves the address", () => {
    expect(load(`/?lang=lv#join=${CODE}`).current.room).toBe(CODE);
    expect(address()).toBe("/?lang=lv");
    expect(window.history.state).toEqual({ of: "the page" });
  });

  it("leaves the inviter's own code where it is, on either side of it", () => {
    expect(load(`/#join=${CODE}&friend=K7Q2M9`).current.room).toBe(CODE);
    expect(address()).toBe("/#friend=K7Q2M9");
    expect(load(`/#friend=K7Q2M9&join=${CODE}`).current.room).toBe(CODE);
    expect(address()).toBe("/#friend=K7Q2M9");
  });

  it("may be written in small letters, as somebody types it", () => {
    expect(load(`/#join=${CODE.toLowerCase()}`).current.room).toBe(CODE);
  });

  it("brings nobody anywhere with a code no table can have", () => {
    for (const wrong of ["", "ABCD234", "ABCD23456", "ABCD234O", "%E0%A4%A", "<script>", `${CODE}.`]) {
      expect(load(`/#join=${wrong}`).current.room, wrong).toBeNull();
      expect(address(), wrong).toBe("/");
    }
  });

  it("touches no other address", () => {
    for (const other of ["/", "/#cup", "/#reset=a%2Bb", "/#friend=K7Q2M9", "/#classic=join"]) {
      expect(load(other).current.room).toBeNull();
      expect(address()).toBe(other);
    }
  });
});

describe("the table a player is on the way to", () => {
  it("is still known after the page was loaded again, until they are there", () => {
    load(`/#join=${CODE}`);
    cleanup();
    const again = load("/");
    expect(again.current.room).toBe(CODE);
    act(() => again.current.end());
    expect(again.current.room).toBeNull();
    cleanup();
    expect(load("/").current.room).toBeNull();
  });

  it("is the one of the latest link", () => {
    load(`/#join=${CODE}`);
    cleanup();
    expect(load("/#join=WXYZ2345").current.room).toBe("WXYZ2345");
  });

  it("is forgotten after an hour, when its code is surely dead", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    load(`/#join=${CODE}`);
    cleanup();
    vi.setSystemTime(Date.now() + 59 * 60_000);
    expect(load("/").current.room).toBe(CODE);
    cleanup();
    vi.setSystemTime(Date.now() + 2 * 60_000);
    expect(load("/").current.room).toBeNull();
  });

  it("is not read out of anything else the tab may have kept", () => {
    for (const kept of ["", " ", "{}", `nothing ${Date.now()}`, CODE, `${CODE} soon`, `${CODE} ${Date.now() + 60_000}`]) {
      window.sessionStorage.setItem("domino-poker-invite", kept);
      expect(load("/").current.room, kept).toBeNull();
      cleanup();
    }
  });

  it("can be named by a code the player types", () => {
    const link = load("/");
    act(() => link.current.ask(CODE));
    expect(link.current.room).toBe(CODE);
  });
});

describe("the way from the lobby to the table", () => {
  const cupOf = (code: string, phase = "running") => ({ status: "ready", stale: null, cup: { player: { code }, phase } }) as unknown as CupData;
  const NO_CUP: CupData = { status: "absent" };
  const way = (more: Partial<Parameters<typeof wayToTable>[0]>) => wayToTable({ screen: "lobby", isSeatedInRooms: false, account: "authenticated", cup: NO_CUP, ...more });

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
    for (const code of ["playing", "awaiting_table", "finalist"]) expect(way({ cup: cupOf(code) }), code).toBe("other");
    expect(way({ screen: "cup-table", cup: { status: "loading" } })).toBe("other");
    for (const code of ["checked_in", "registered", "eliminated"]) expect(way({ cup: cupOf(code) }), code).toBe("go");
    expect(way({ cup: cupOf("finalist", "finished") })).toBe("go");
  });

  it("waits for what the rooms of Classic Domino say of a seat the device remembers", () => {
    expect(way({ screen: "classic-rooms" })).toBe("wait");
    expect(way({ screen: "classic-rooms", isSeatedInRooms: true })).toBe("other");
  });

  it("is left to the screen where the player is", () => {
    for (const screen of ["mp-lobby", "game", "pyramid", "classic", "reset"] as const) expect(way({ screen }), screen).toBe("wait");
  });
});
