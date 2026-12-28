// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dueClaim, forgetClaim, forgetLink, giveLinkTo, hasFinishedAGame, keepLink, keptLink, noteAsked } from "../../lib/friends/inviter";
import { visits } from "../../lib/visits/countVisits";
import { useCountedGame } from "../../lib/visits/useCountedGame";
import { keyOf } from "../publicKey";

const [DAY, HOUR] = [86_400_000, 3_600_000];
const NOON = Date.parse("2026-12-28T12:00:00Z");
const [JOAO, MARIA] = ["K7QM2X", "ABCDEF"];
const [RITA, SOFIA] = [keyOf("Rita"), keyOf("Sofia")];
const after = (ms: number): void => void vi.setSystemTime(NOON + ms);

beforeEach(() => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  forgetLink();
  [RITA, SOFIA].forEach(forgetClaim);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the link a guest came by", () => {
  it("is kept for thirty days, and not a moment longer", () => {
    keepLink(JOAO);
    expect(keptLink()).toEqual({ code: JOAO, at: NOON, hasAsked: false });
    after(30 * DAY - 1);
    expect(keptLink()?.code).toBe(JOAO);
    after(30 * DAY);
    expect(keptLink()).toBeNull();
  });

  it("has its days anew when it is pressed again, and has asked all the same", () => {
    keepLink(JOAO);
    noteAsked();
    after(29 * DAY);
    keepLink(JOAO);
    after(58 * DAY);
    expect(keptLink()).toMatchObject({ code: JOAO, hasAsked: true });
  });

  it("is the latest one, which has asked nothing yet", () => {
    keepLink(JOAO);
    noteAsked();
    keepLink(MARIA);
    expect(keptLink()).toMatchObject({ code: MARIA, hasAsked: false });
  });

  it("is only ever a code a player can have, written in whatever case", () => {
    for (const wrong of ["", "K7QM2", "K7QM2XX", "K7QM2!", "<script>"]) expect(keepLink(wrong), wrong).toBe(false);
    expect(keptLink()).toBeNull();
    expect(keepLink(JOAO.toLowerCase())).toBe(true);
    expect(keptLink()?.code).toBe(JOAO);
  });

  it("is not read out of anything else that may stand there, nor when the clock went back", () => {
    keepLink(JOAO);
    const [key] = Object.keys(localStorage);
    for (const kept of ["", "null", "{}", JOAO, JSON.stringify({ code: "x", at: NOON, hasAsked: false }), JSON.stringify({ code: JOAO, hasAsked: false })]) {
      localStorage.setItem(key!, kept);
      expect(keptLink(), kept).toBeNull();
    }
    keepLink(JOAO);
    after(-DAY);
    expect(keptLink()).toBeNull();
  });
});

describe("the account that was made with it", () => {
  it("has a claim to make for a day, and leaves nothing for the next account", () => {
    keepLink(JOAO);
    giveLinkTo(RITA);
    expect(keptLink()).toBeNull();
    expect([dueClaim(RITA), dueClaim(SOFIA)]).toEqual([JOAO, null]);
    after(24 * HOUR - 1);
    expect(dueClaim(RITA)).toBe(JOAO);
    after(24 * HOUR);
    expect(dueClaim(RITA)).toBeNull();
  });

  it("claims once, and its answer may be late: the claim of the next account stays", () => {
    keepLink(JOAO);
    giveLinkTo(RITA);
    keepLink(MARIA);
    giveLinkTo(SOFIA);
    forgetClaim(RITA);
    expect(dueClaim(SOFIA)).toBe(MARIA);
    forgetClaim(SOFIA);
    expect(dueClaim(SOFIA)).toBeNull();
  });

  it("claims nothing without a link, or with one that was too old", () => {
    giveLinkTo(RITA);
    expect(dueClaim(RITA)).toBeNull();
    keepLink(JOAO);
    after(31 * DAY);
    giveLinkTo(RITA);
    expect(dueClaim(RITA)).toBeNull();
  });
});

describe("a browser that keeps nothing", () => {
  it("has the link for as long as the page is open, all the way to the claim", () => {
    const refuse = (): never => {
      throw new DOMException("denied", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    keepLink(JOAO);
    noteAsked();
    expect(keptLink()).toMatchObject({ code: JOAO, hasAsked: true });
    giveLinkTo(RITA);
    expect(keptLink()).toBeNull();
    expect(dueClaim(RITA)).toBe(JOAO);
    forgetClaim(RITA);
    expect(dueClaim(RITA)).toBeNull();
  });
});

describe("whether a game was played to its end", () => {
  it("is known from what every table tells the counter of visits", () => {
    vi.stubGlobal("fetch", () => Promise.resolve(Response.json({})));
    expect(hasFinishedAGame()).toBe(false);
    visits.arrive("game");
    const table = renderHook(({ isOver }) => useCountedGame("poker", "a game", isOver), { initialProps: { isOver: false } });
    expect(hasFinishedAGame()).toBe(false);
    act(() => table.rerender({ isOver: true }));
    expect(hasFinishedAGame()).toBe(true);
    cleanup();
  });
});
