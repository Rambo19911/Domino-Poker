// @vitest-environment happy-dom
import { parsePublicKey, type PyramidDay, type PyramidRow } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";

import { PyramidLayer } from "../../components/pyramid/PyramidLayer";
import type { PyramidData } from "../../lib/pyramid/usePyramidDay";
import { LoadoutContext } from "../../lib/store/LoadoutContext";

/** What the layer shows to an account, to a guest, and while the server says nothing. */
const NOW = Date.parse("2026-12-24T11:39:33Z");
const OWN = parsePublicKey("a".repeat(32))!;
const row = (place: number, over: Partial<PyramidRow> = {}): PyramidRow => ({ place, publicKey: parsePublicKey(String(place % 10).repeat(32))!, username: `Player ${place}`, avatar: "avatar-01", parks: 5, timeMs: 131_000, ...over });
const DAY: PyramidDay = { day: "20261224", par: 4, pockets: 2, serverNow: NOW, endsAt: NOW + 44_427_000, run: null, top: [row(1)], me: null };
const CLEARED = { status: "cleared", parks: 5, undos: 3, timeMs: 154_000, place: 12 } as const;
const ready = (over: Partial<PyramidDay> = {}): PyramidData => ({ status: "ready", day: { ...DAY, ...over }, guestGame: null });

const refresh = vi.fn(async () => undefined);
type Shown = Partial<ComponentProps<typeof PyramidLayer>>;
const show = (data: PyramidData, props: Shown = {}, back?: string) =>
  render(
    <LoadoutContext.Provider value={back === undefined ? {} : { back }}>
      <PyramidLayer locale="en" viewer="account" own={OWN} day={{ data, serverNow: () => NOW, refresh }} origin={{ branch: null, wheel: null }} onClose={() => undefined} {...props} />
    </LoadoutContext.Provider>
  );
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const words = () => document.querySelector(".pyramidLayer")!.textContent;
const figures = () => [...document.querySelectorAll(".pyrPar > span")].map((one) => one.textContent);
const levels = () => ["Easy", "Normal", "Hard"].map((level) => button(new RegExp(`^${level}`, "u")));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the day's pyramid", () => {
  it("is 28 tiles face down in the player's own back, with the par, the coins and the time to the next one", () => {
    show(ready(), {}, "back.obsidian-hex");
    expect(document.querySelectorAll(".pyrFaceDown .hiddenTile")).toHaveLength(28);
    expect(document.querySelectorAll(".pyrFaceDown .hiddenWithBack")).toHaveLength(28);
    expect(figures()).toEqual(["4minimum"]);
    expect(words()).toContain("The same 28 tiles for everyone.");
    expect(words()).toContain("The clock starts when you press Play and does not stop.");
    expect(words()).toContain("1,000 coins for clearing it.");
    expect(screen.getByRole("timer").textContent).toBe("Next one in 12:20:27");
  });

  it("is gone on with once it is opened, and the clock is told of no more", () => {
    const onPlay = vi.fn();
    show(ready({ run: { status: "open", startedAt: NOW - 1 } }), { onPlay });
    expect(words()).not.toContain("The clock starts");
    fireEvent.click(button("Continue"));
    expect(onPlay).toHaveBeenCalledTimes(1);
  });

  it("has the emblem in the tiles' place after the result, with the parks, the par, the time and the place", () => {
    show(ready({ run: CLEARED }));
    expect(document.querySelector(".pyrHero img")).not.toBeNull();
    expect(document.querySelector(".pyrFaceDown")).toBeNull();
    expect(screen.getByRole("heading", { name: "Cleared" })).toBeTruthy();
    expect(figures()).toEqual(["5your parks", "4minimum", "2:34time"]);
    expect(words()).toContain("1 over the minimum. You are number 12 today.");
    expect(words()).not.toContain("coins for clearing it");
    expect(button("Play it again")).toBeTruthy();
  });

  it("promises a guest no coins and no clock, and says what an account is for", () => {
    show(ready(), { viewer: "guest", own: null });
    expect(words()).not.toContain("1,000 coins");
    expect(words()).not.toContain("The clock starts");
    expect(words()).toContain("Log in to be on the list and to get the coins.");
  });
});

describe("the best of the day", () => {
  it("has the player's own row marked, in the tenth's place if they are further down", () => {
    show(ready({ run: CLEARED, top: Array.from({ length: 10 }, (_, nth) => row(nth + 1)), me: row(12, { publicKey: OWN, username: "Marta" }) }));
    const rows = screen.getAllByRole("listitem").filter((item) => item.closest(".pyrBest") !== null);
    expect(rows).toHaveLength(10);
    expect(rows[9]!.textContent).toBe("12Marta52:11");
    expect(rows.filter((item) => item.className === "me")).toEqual([rows[9]]);
    expect(words()).not.toContain("Log in");
  });

  it("says that nobody is on it only when the server has said so", () => {
    show(ready({ top: [] }));
    expect(words()).toContain("Nobody has cleared it yet.");
    cleanup();
    for (const status of ["loading", "failed"] as const) {
      show({ status });
      expect(words()).toContain("Best today");
      expect(words()).not.toContain("Nobody has cleared it yet.");
      cleanup();
    }
  });
});

describe("without the server", () => {
  it("shows the tiles and practice while it waits, and nothing to play the day with", () => {
    show({ status: "loading" }, { onPlay: vi.fn(), onPractice: vi.fn() });
    expect(document.querySelectorAll(".pyrFaceDown .hiddenTile")).toHaveLength(28);
    expect(button("Play").disabled).toBe(true);
    expect(levels().map((level) => level.disabled)).toEqual([false, false, false]);
  });

  it("says that the day did not load, asks again when told to, and lets the player practise", async () => {
    const onPractice = vi.fn();
    show({ status: "failed" }, { onPractice });
    expect(screen.getByRole("alert").textContent).toBe("Today's pyramid did not load.");
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    await act(async () => void fireEvent.click(button("Try again")));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(button("Try again").disabled).toBe(false);
    for (const level of levels()) fireEvent.click(level);
    expect(onPractice.mock.calls).toEqual([["easy"], ["normal"], ["hard"]]);
  });
});

describe("the layer", () => {
  it("draws the pockets of each level, and lets nothing be pressed that has no action", () => {
    show(ready());
    expect(levels().map((level) => level.querySelectorAll("i").length)).toEqual([3, 2, 1]);
    expect([button("Play"), ...levels()].map((one) => one.disabled)).toEqual([true, true, true, true]);
  });

  it("takes the focus to the way back, and closes by it and by Escape", () => {
    const onClose = vi.fn();
    show(ready(), { onClose });
    expect(document.activeElement).toBe(button("Back to the lobby"));
    fireEvent.click(button("Back to the lobby"));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
