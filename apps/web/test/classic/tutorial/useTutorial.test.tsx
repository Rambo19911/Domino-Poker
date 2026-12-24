// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TableScene } from "../../../lib/classic/scene";
import { spStep } from "../../../lib/classic/spMatch";
import { spScene } from "../../../lib/classic/spView";
import { ASK_MS, type TutorialPlayer } from "../../../lib/classic/tutorial/experience";
import { FIVES_TUTORIAL_USED_KEY, TUTORIAL_USED_KEY } from "../../../lib/classic/tutorial/firstMatch";
import { useTutorial } from "../../../lib/classic/tutorial/useTutorial";
import { humanToPlay, tile } from "../fixtures";
import { fivesTurn } from "./fivesTable";

/**
 * The first game's tutorial at a table: who gets it, and that the browser
 * remembers. A table is the hook mounted; a second match is a second mount.
 */

const ME = { name: "You", avatarUrl: null, title: null };
const GUEST: TutorialPlayer = { kind: "guest" };
const ANNA: TutorialPlayer = { kind: "account", id: "u-anna", token: "token-anna" };
const myTurn = spScene(humanToPlay(), ME);
/** The player has played, in the match's first round (the fixture's match is in its third). */
const afterMyTile: TableScene = { ...spScene(spStep(humanToPlay(), { type: "tap", tile: tile(5, 6) }), ME), round: 1 };

const stats = (games: number) => ({ games, wins: 0, winRate: 0, points: 0, roundsWon: 0, places: [0, 0, 0, 0], rated: { games: 0, wins: 0 } });
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

/** The server's answers to the statistics' read; each is given when the test lets it go. */
function statsServer() {
  const waiting: ((response: Response) => void)[] = [];
  const fetched = vi.fn((_url: string, _init?: RequestInit) => new Promise<Response>((resolve) => waiting.push(resolve)));
  vi.stubGlobal("fetch", fetched);
  return {
    fetched,
    answer: async (games: number) => {
      await act(async () => waiting.shift()!(json(stats(games))));
    },
    fail: async () => {
      await act(async () => waiting.shift()!(new Response("{}", { status: 500 })));
    }
  };
}

const table = (scene: TableScene | null, player: TutorialPlayer = GUEST) => renderHook(({ shown, who }) => useTutorial(shown, who), { initialProps: { shown: scene, who: player } });
const used = () => window.localStorage.getItem(TUTORIAL_USED_KEY) !== null;

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a browser's first Classic match", () => {
  it("gets the hint of the moment, and the browser notes that the first match has begun", () => {
    const first = table(myTurn);
    expect(first.result.current?.hint).toBe("play");
    expect(used()).toBe(true);
  });

  it("runs with no hint on the table between the moments", () => {
    const first = table(afterMyTile);
    expect(first.result.current).toMatchObject({ hint: null });
  });

  it("closes a hint whose time is up, once the table has drawn it", () => {
    const first = table(myTurn);
    act(() => first.result.current!.onShown("play"));
    act(() => first.result.current!.onExpire("play"));
    expect(first.result.current).toMatchObject({ hint: null });
  });

  it("offers a hint again at its next moment when the table had not drawn it before the first one passed", () => {
    const first = table(myTurn);
    first.rerender({ shown: afterMyTile, who: GUEST });
    first.rerender({ shown: myTurn, who: GUEST });
    expect(first.result.current).toMatchObject({ hint: "play" });
    act(() => first.result.current!.onShown("play"));
    first.rerender({ shown: afterMyTile, who: GUEST });
    first.rerender({ shown: myTurn, who: GUEST });
    expect(first.result.current).toMatchObject({ hint: null });
  });

  it("is not there in the second match, played out or left", () => {
    table(myTurn).unmount();
    expect(table(myTurn).result.current).toBeNull();
  });

  it("is over for good once the match's result is shown, in the next match at the same table too", () => {
    const first = table(myTurn);
    first.rerender({ shown: null, who: GUEST });
    expect(first.result.current).toBeNull();
    first.rerender({ shown: myTurn, who: GUEST });
    expect(first.result.current).toBeNull();
  });

  it("ends for good when the player skips it", () => {
    const first = table(myTurn);
    act(() => first.result.current!.onSkip());
    expect(first.result.current).toBeNull();
    first.unmount();
    expect(table(myTurn).result.current).toBeNull();
  });

  it("waits at a table with no match yet, and is not used up by it", () => {
    const waiting = table(null);
    expect(waiting.result.current).toBeNull();
    expect(used()).toBe(false);
    waiting.rerender({ shown: myTurn, who: GUEST });
    expect(waiting.result.current?.hint).toBe("play");
  });

  it("is not for one who watches a room's table, and watching does not use it up", () => {
    const watching = table({ ...myTurn, self: false });
    expect(watching.result.current).toBeNull();
    watching.unmount();
    expect(used()).toBe(false);
    expect(table(myTurn).result.current?.hint).toBe("play");
  });
});

describe("an account at a browser that has no note", () => {
  it("asks the account's Classic statistics once, and shows nothing while they are on their way", () => {
    const server = statsServer();
    const first = table(myTurn, ANNA);
    expect(first.result.current).toBeNull();
    expect(used()).toBe(false);
    expect(server.fetched).toHaveBeenCalledTimes(1);
    expect(new URL(String(server.fetched.mock.calls[0]![0])).pathname).toBe("/classic/stats/me");
    expect(server.fetched.mock.calls[0]![1]?.headers).toMatchObject({ authorization: "Bearer token-anna" });
  });

  it("shows the first hint as soon as the account turns out to have no Classic games", async () => {
    const server = statsServer();
    const first = table(myTurn, ANNA);
    await server.answer(0);
    expect(first.result.current?.hint).toBe("play");
  });

  it("never shows a hint to an account with Classic games, and notes it so the next table does not ask", async () => {
    const server = statsServer();
    const first = table(myTurn, ANNA);
    await server.answer(3);
    expect(first.result.current).toBeNull();
    expect(used()).toBe(true);
    first.unmount();
    expect(table(myTurn, ANNA).result.current).toBeNull();
    expect(server.fetched).toHaveBeenCalledTimes(1);
  });

  it("goes on by the browser's own note when the statistics do not come", async () => {
    const server = statsServer();
    const first = table(myTurn, ANNA);
    await server.fail();
    expect(first.result.current?.hint).toBe("play");
  });

  it("does not keep a beginner waiting for a slow answer, and takes the hints away if the late answer tells of games played", async () => {
    const server = statsServer();
    const first = table(myTurn, ANNA);
    act(() => void vi.advanceTimersByTime(ASK_MS - 1));
    expect(first.result.current).toBeNull();
    act(() => void vi.advanceTimersByTime(1));
    expect(first.result.current?.hint).toBe("play");
    await server.answer(8);
    expect(first.result.current).toBeNull();
  });

  it("holds the hints while the app is still signing the player in, then asks the account", async () => {
    const server = statsServer();
    const first = table(myTurn, { kind: "unknown" });
    expect(first.result.current).toBeNull();
    expect(server.fetched).not.toHaveBeenCalled();
    first.rerender({ shown: myTurn, who: ANNA });
    await server.answer(0);
    await waitFor(() => expect(first.result.current?.hint).toBe("play"));
  });

  it("takes an answer for the account it is of: one that comes after the account has changed tells nothing of the new one", async () => {
    const server = statsServer();
    const first = table(myTurn, ANNA);
    first.rerender({ shown: myTurn, who: { kind: "account", id: "u-ben", token: "token-ben" } });
    expect(server.fetched).toHaveBeenCalledTimes(2);
    // Anna's games, late: Ben is still being asked about, and is not taken for one who has played.
    await server.answer(5);
    expect(first.result.current).toBeNull();
    expect(used()).toBe(false);
    await server.answer(0);
    expect(first.result.current?.hint).toBe("play");
  });

  it("asks nothing of the server for a guest, or in a browser that has the note", () => {
    const server = statsServer();
    table(myTurn, GUEST).unmount();
    table(myTurn, ANNA);
    expect(server.fetched).not.toHaveBeenCalled();
  });
});

describe("a browser's first match of All Fives", () => {
  const fivesTable = (player: TutorialPlayer = GUEST) => renderHook(() => useTutorial(spScene(fivesTurn(), ME), player, "fives"));
  const fivesUsed = () => window.localStorage.getItem(FIVES_TUTORIAL_USED_KEY) !== null;

  it("gets its hints after a first match of Classic too, and leaves a note of its own", () => {
    window.localStorage.setItem(TUTORIAL_USED_KEY, "used");
    const first = fivesTable();
    expect(first.result.current?.hint).toBe("points");
    expect(fivesUsed()).toBe(true);
    first.unmount();
    expect(fivesTable().result.current).toBeNull();
  });

  it("leaves the first match of Classic its hints", () => {
    fivesTable().unmount();
    expect(used()).toBe(false);
    expect(table(myTurn).result.current?.hint).toBe("play");
  });

  it("asks nothing about the account, and does not wait to know who plays", () => {
    const server = statsServer();
    expect(fivesTable(ANNA).result.current?.hint).toBe("points");
    window.localStorage.clear();
    expect(fivesTable({ kind: "unknown" }).result.current?.hint).toBe("points");
    expect(server.fetched).not.toHaveBeenCalled();
  });
});
