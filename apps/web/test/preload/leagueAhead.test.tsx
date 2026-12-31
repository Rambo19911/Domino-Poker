// @vitest-environment happy-dom
import { existsSync } from "node:fs";
import { join } from "node:path";
import { league } from "@domino-poker/shared";
import { cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthStatus } from "../../lib/auth/useAuthUser";
import { climbTo, COLUMN, LEAGUE_EMBLEM, medalOf, PEDESTAL, TOP_FILM, TOP_PIECES, TOP_STAND, TOP_TROPHY } from "../../lib/league/leaguePictures";
import { myLeague as myOwn } from "../../lib/league/useLeague";
import { useLeagueAhead } from "../../lib/league/useLeagueAhead";
import { assetsAhead, filmsAhead, type Viewer } from "../../lib/preload/assetsAhead";
import { useAssetsAhead } from "../../lib/preload/useAssetsAhead";
import { SwitchBoard } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import { myLeague } from "../league/answers";

/** What the league's window needs is there before it is opened. */

const LEVELS = league.LEAGUE_LEVELS.map((_, nth) => nth + 1);
const PLAYER: Viewer = { hasAccount: true, hasTeams: false, team: undefined, hasLeague: true, leagueLevel: undefined, hall: [], moves: true, films: true, isPhone: false, worn: {}, sound: undefined, season: undefined, drawn: [] };
const at = (leagueLevel: number, more: Partial<Viewer> = {}): Viewer => ({ ...PLAYER, leagueLevel, ...more });
const ofLeague = (paths: readonly string[]): readonly string[] => paths.filter((path) => path.startsWith("/assets/league/"));

it("every level has its two medals, and all but the first the climb to it", () => {
  const files = [...LEVELS.flatMap((level) => [medalOf(level), medalOf(level, "small")]), ...LEVELS.slice(1).map(climbTo), COLUMN, PEDESTAL, LEAGUE_EMBLEM];
  expect(new Set(files).size).toBe(32);
  for (const file of files) expect(existsSync(join(import.meta.dirname, "../../public", file)), file).toBe(true);
});

describe("what is loaded ahead for the league", () => {
  it("is what its window shows, and the small medal of every level", () => {
    expect(ofLeague(assetsAhead(PLAYER))).toEqual([COLUMN, PEDESTAL, LEAGUE_EMBLEM, ...LEVELS.map((level) => medalOf(level, "small"))]);
    expect(ofLeague(filmsAhead(PLAYER)), "while nobody knows the level").toEqual([]);
  });

  it("is, once the level is known, its large medal, and how it turns into the next one", () => {
    expect(ofLeague(filmsAhead(at(6)))).toEqual([medalOf(6), medalOf(7), climbTo(7)]);
    expect(ofLeague(filmsAhead(at(10)))).toEqual([medalOf(10)]);
    expect(ofLeague(filmsAhead(at(6, { moves: false }))), "where nothing moves it is simply there").toEqual([medalOf(6), medalOf(7)]);
  });

  it("is nothing for who has no league", () => {
    const nobody = at(6, { hasLeague: false });
    expect(ofLeague([...assetsAhead(nobody), ...filmsAhead(nobody)])).toEqual([]);
  });
});

describe("in the lobby", () => {
  const code = { game: vi.fn(async () => undefined), teams: vi.fn(async () => undefined), league: vi.fn(async () => undefined) };
  const asked = (): readonly string[] => ofLeague(vi.mocked(fetch).mock.calls.map(([path]) => String(path)));
  const rest = () => vi.advanceTimersByTimeAsync(10_000);
  const store = { status: "ready", worn: null, season: undefined } as const;
  beforeEach(() => {
    vi.useFakeTimers();
    code.league.mockClear();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, blob: async () => ({ size: 1 }) })));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("comes with the window's code, and the level's own when it is known; nothing without a league", async () => {
    const page = renderHook((ahead: { league: number | null | undefined }) => useAssetsAhead(store, { team: undefined, ...ahead }, true, code), { initialProps: { league: undefined as number | null | undefined } });
    await rest();
    expect([asked(), code.league.mock.calls.length]).toEqual([[], 0]);
    page.rerender({ league: null });
    await rest();
    expect(asked()).toHaveLength(13);
    expect(code.league).toHaveBeenCalledOnce();
    page.rerender({ league: 2 });
    await rest();
    expect(asked().slice(13)).toEqual([medalOf(2), medalOf(3), climbTo(3)]);
  });
});

describe("whose league comes ahead", () => {
  let loaded: string[];
  const levelOf = async ({ status = "authenticated", off = [] as readonly string[], isAsked = true, me = myLeague() as league.MyLeague } = {}) => {
    const token = `token ${(visits += 1)}`;
    loaded = [];
    vi.stubGlobal("fetch", async (path: string) => {
      loaded.push(path);
      return Response.json(me);
    });
    if (isAsked) await myOwn.ask(token);
    const board = new SwitchBoard(async () => off);
    await board.ask();
    const wrapper = ({ children }: { readonly children: ReactNode }) => <SwitchesContext.Provider value={board}>{children}</SwitchesContext.Provider>;
    return renderHook(() => useLeagueAhead({ status: status as AuthStatus, token }), { wrapper }).result.current;
  };
  let visits = 0;
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("is an account's, with its level once that is known, and nobody's while the league is switched off", async () => {
    expect(await levelOf()).toBe(7);
    expect(await levelOf({ isAsked: false })).toBeNull();
    expect(await levelOf({ me: { status: "counting" } })).toBeNull();
    expect(await levelOf({ status: "anonymous" })).toBeUndefined();
    expect(await levelOf({ off: ["league"] })).toBeUndefined();
  });

  it("brings the scene of the first time on the highest level as soon as it is known that it will be shown, and at no other time", async () => {
    const result = { week: "20261221", level: 9, newLevel: 10, outcome: "up", place: 1, people: 9, hasWon: true, points: 1_088, isBest: true, prize: { done: 5, days: 5, earned: 45_000, whole: 45_000 }, rating: null } as const;
    const endedOnTop = (topWeeks: number) => myLeague({ level: 10, closed: { week: result.week, result: { ...result, topWeeks }, away: null } });
    await levelOf({ me: endedOnTop(1) });
    expect(ofLeague(loaded)).toEqual([TOP_STAND, TOP_TROPHY, TOP_PIECES, TOP_FILM]);
    await levelOf({ me: endedOnTop(2) });
    expect(ofLeague(loaded)).toEqual([]);
  });
});
