// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MpGameTable } from "../../components/mp/MpGameTable";
import { cupTableView } from "../../lib/cup/table/tableView";
import { viewer } from "../../lib/friends/viewer";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { initialClientView } from "../../lib/mp/clientView";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import type { MpHint } from "../../lib/mp/useMpHint";
import { ALL_ON, type Switches } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { seatFrame } from "../cup/table/messages";
import { keyOf } from "../publicKey";

const LEAGUE_OFF: Switches = { isSettled: true, isOn: (key) => key !== "league" };
const ROOM = "0b9f3c1e-6f0a-4b7e-9a52-3a1f0c7d2e11";
const boardOf = (now: Switches) => ({ get: () => now, subscribe: () => () => undefined });
const [ON, OFF] = [boardOf(ALL_ON), boardOf(LEAGUE_OFF)];
const noop = (): void => undefined;
const hint = { recommendedTileKey: null, recommendedDeclaredNumber: undefined, useHint: noop, hintsRemaining: 0, hintEnabled: false, hintComputing: false } as unknown as MpHint;

/** What the server says of the game; undefined: it does not answer. */
let said: unknown;
let isLeagueOn: boolean;
let asked: { readonly path: string; readonly token: string | null }[];
beforeEach(() => {
  asked = [];
  isLeagueOn = true;
  said = { rating: { now: 1191, change: 7 } };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const { pathname, search } = new URL(url, "http://localhost");
    if (pathname !== "/league/rating") return Response.json({ error: "not_found" }, { status: 404 });
    asked.push({ path: `${pathname}${search}`, token: new Headers(init?.headers).get("authorization") });
    return said === undefined ? Response.json({ error: "down" }, { status: 503 }) : Response.json(said);
  });
  act(() => viewer.is({ token: "token-1", key: keyOf("Marta") }));
});
afterEach(() => {
  cleanup();
  act(() => viewer.is(null));
  vi.unstubAllGlobals();
});

const tableIn = (phase: "playing" | "gameEnd"): MpGameTableView => ({
  ...cupTableView(seatFrame({ game: { phase } }), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" }),
  ...(phase === "gameEnd" ? { winnerSeatIndex: 0, standingsSeatOrder: [0, 1, 2, 3] } : {})
});
const room = (phase: "playing" | "gameEnd", locale: Locale) => (
  <SwitchesContext value={isLeagueOn ? ON : OFF}>
    <MpGameTable audio={{ play: noop } as unknown as AudioSettings} labels={getAppStrings(locale)} table={tableIn(phase)} view={{ ...initialClientView, connection: "connected" }} hint={hint} ownsBot={false} room={ROOM} onSubmitBid={noop} onSubmitMove={noop} onExitToLobby={noop} onLeaveFinishedGame={noop} />
  </SwitchesContext>
);

/** The game is played to its end, and its result is on the screen. */
async function finish(locale: Locale = "en"): Promise<HTMLElement> {
  const view = render(room("playing", locale));
  expect(asked, "while it is played there is nothing to ask").toEqual([]);
  view.rerender(room("gameEnd", locale));
  const result = await vi.waitFor(() => {
    act(() => document.querySelector<HTMLButtonElement>(".victorySkip, .victoryOverlay button")?.click());
    const dialog = document.querySelector<HTMLElement>(".summaryDialog");
    expect(dialog).not.toBeNull();
    return dialog!;
  }, 4_000);
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
  // The game goes on telling of itself: that asks nothing anew.
  view.rerender(room("gameEnd", locale));
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
  return result;
}

describe("the result of an online game", () => {
  it("says in one line how it has moved the player's rating, asked for once", async () => {
    const result = await finish();
    expect(await screen.findByText("Rating 1,191 (+7)", {}, { timeout: 4_000 })).toBeTruthy();
    expect(result.querySelectorAll(".ratingMoved")).toHaveLength(1);
    expect(asked).toEqual([{ path: `/league/rating?match=${ROOM}`, token: "Bearer token-1" }]);
  });

  it("writes a loss with a minus, in the reader's language", async () => {
    said = { rating: { now: 988, change: -12 } };
    await finish("lv");
    expect(await screen.findByText("Reitings 988 (−12)", {}, { timeout: 4_000 })).toBeTruthy();
  });

  it.each([
    ["the game has not counted", { rating: null }],
    ["the server does not answer", undefined],
    ["the answer is not one", { rating: 5 }]
  ])("has no line when %s", async (_why, answer) => {
    said = answer;
    expect((await finish()).querySelector(".ratingMoved")).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it("asks nothing while the league is switched off", async () => {
    isLeagueOn = false;
    expect((await finish()).querySelector(".ratingMoved")).toBeNull();
    expect(asked).toEqual([]);
  });

  it("asks nothing for a guest", async () => {
    act(() => viewer.is(null));
    expect((await finish()).querySelector(".ratingMoved")).toBeNull();
    expect(asked).toEqual([]);
  });
});
