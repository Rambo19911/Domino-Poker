// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The games of the lobby's coin in their order, in a build with All Fives and in
 * one without: each press shows the next one, and the last leads back to the first.
 */

const KEPT = "domino-poker-game";

/** The module as a build with these switches has it: the switches are read once, when it loads. */
async function built(fives: boolean, classic = true) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_CLASSIC_MODE", classic ? "on" : undefined);
  vi.stubEnv("NEXT_PUBLIC_CLASSIC_FIVES", fives ? "on" : undefined);
  const games = await import("../../lib/classic/lobbyGame");
  const { GAME_BRANDS } = await import("../../lib/classic/brand");
  vi.unstubAllEnvs();
  return { ...games, GAME_BRANDS };
}

type Built = Awaited<ReturnType<typeof built>>;

/** The games the player meets, from the first visit on, by pressing this many times. */
function presses({ useLobbyGame, nextGame }: Built, times: number): string[] {
  const { result } = renderHook(() => useLobbyGame(true));
  const met: string[] = [result.current.game];
  for (let press = 0; press < times; press++) {
    act(() => result.current.choose(nextGame(result.current.game)));
    met.push(result.current.game);
  }
  return met;
}

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("the games of the lobby's coin", () => {
  it("go round in three presses with All Fives, each under its own name and emblem", async () => {
    const games = await built(true);
    expect(presses(games, 4)).toEqual(["poker", "classic", "fives", "poker", "classic"]);
    expect(games.LOBBY_GAMES.map((game) => games.GAME_BRANDS[game].name)).toEqual(["Domino Poker", "Classic Domino", "All Fives"]);
    expect(new Set(games.LOBBY_GAMES.map((game) => games.GAME_BRANDS[game].emblem)).size).toBe(3);
  });

  it.each([
    ["All Fives' switch off", false, true],
    ["Classic's switch off, whatever All Fives' says", true, false]
  ])("go round in two presses with %s", async (_, fives, classic) => {
    const games = await built(fives, classic);
    expect(games.LOBBY_GAMES).toEqual(["poker", "classic"]);
    expect(presses(games, 3)).toEqual(["poker", "classic", "poker", "classic"]);
  });
});

describe("the game kept on the device", () => {
  it("is All Fives again on the next visit", async () => {
    presses(await built(true), 2);
    expect(window.localStorage.getItem(KEPT)).toBe("fives");
    const { useLobbyGame } = await built(true);
    expect(renderHook(() => useLobbyGame(true)).result.current.game).toBe("fives");
  });

  it("is Domino Poker for who kept All Fives and gets a page without it; the next press leads on from there", async () => {
    window.localStorage.setItem(KEPT, "fives");
    const games = await built(false);
    expect(presses(games, 1)).toEqual(["poker", "classic"]);
    expect(window.localStorage.getItem(KEPT)).toBe("classic");
  });
});
