// @vitest-environment happy-dom
import { getStandings, type GameState } from "@domino-poker/core";
import type { MatchReview } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GameEndDialog } from "../../components/GameDialogs";
import { MpGameTable } from "../../components/mp/MpGameTable";
import { getAppStrings } from "../../lib/i18n";
import { initialClientView } from "../../lib/mp/clientView";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import type { MpHint } from "../../lib/mp/useMpHint";
import { listSpReviews } from "../../lib/review/spReviews";
import { useSpReview } from "../../lib/review/useSpReview";
import type { SpTable } from "../../lib/sp/spTable";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { cupTableView } from "../../lib/cup/table/tableView";
import { seatFrame } from "../cup/table/messages";
import { keyOf } from "../publicKey";
import { playBoth } from "./randomGames";

const t = getAppStrings("en");
const noop = (): void => undefined;
const audio = { play: noop } as unknown as AudioSettings;
const getToken = () => "token-1";
const { single, rounds } = playBoth(0);
const review: MatchReview = { matchId: "m1", rounds, seat: 0, names: ["Marta", null, null, null], decisions: [...single.decisions], playedRounds: [...single.playedRounds] };
const OWNER = ["bot.sage.match-analyst"];

let asked: string[];
let me: Response | null;
beforeEach(() => {
  localStorage.clear();
  asked = [];
  me = Response.json({ user: { publicKey: keyOf("marta") } });
  vi.stubGlobal("Worker", class { postMessage = noop; terminate = noop; });
  vi.stubGlobal("fetch", async (url: string) => {
    const { pathname } = new URL(url);
    asked.push(pathname);
    if (pathname === "/auth/me") return me?.clone() ?? Response.json({ error: "down" }, { status: 503 });
    return pathname === "/review/r1" ? Response.json(review) : Response.json({ error: "not_found" }, { status: 404 });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 5))));
const press = async (name: string): Promise<void> => {
  act(() => void fireEvent.click(screen.getByRole("button", { name })));
  await settle();
};
const buttons = () => [...document.querySelectorAll(".summaryDialog button")].map(({ textContent }) => textContent);

describe("the result of a game against the computer", () => {
  const game = { phase: "gameEnd", players: ["You", "Bot A", "Bot B", "Bot C"].map((name, at) => ({ id: String(at), name, isAI: at > 0, totalScore: 30 - at })) } as unknown as GameState;
  const show = (owned: readonly string[] | null) =>
    render(<GameEndDialog gameState={game} looks={[undefined, undefined, undefined, undefined]} audio={audio} labels={t} onClose={noop} review={{ source: { from: "table", review }, owned, getToken }} />);

  it("leads to the review of the game, for its owner, and stays under it", async () => {
    show(OWNER);
    expect(buttons()).toEqual(["OK", "Review"]);
    await press("Review");
    expect(document.querySelector(".reviewDialog")?.textContent).toContain("Looking at your game");
    await press("Close");
    expect(document.querySelector(".reviewDialog")).toBeNull();
    expect(buttons()).toEqual(["OK", "Review"]);
  });

  it("offers a review to look at to who has not bought it", async () => {
    show([]);
    expect(buttons()).toEqual(["OK", "See a review"]);
    await press("See a review");
    expect(document.querySelector(".reviewDialog")?.textContent).toContain("This is an example game, not yours.");
  });
});

describe("the result of a multiplayer game", () => {
  const table: MpGameTableView = { ...cupTableView(seatFrame({ game: { phase: "gameEnd" } }), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" }), winnerSeatIndex: 0, standingsSeatOrder: [1, 0, 2, 3] };
  const hint = { recommendedTileKey: null, recommendedDeclaredNumber: undefined, useHint: noop, hintsRemaining: 0, hintEnabled: false, hintComputing: false } as unknown as MpHint;
  const show = (more: object) =>
    render(<MpGameTable audio={audio} labels={t} table={table} view={{ ...initialClientView, connection: "connected" }} hint={hint} ownsBot={false} onSubmitBid={noop} onSubmitMove={noop} onExitToLobby={noop} onLeaveFinishedGame={noop} {...more} />);

  it("leads to the review the server keeps of that room's game", async () => {
    show({ review: { source: { from: "server", matchId: "r1" }, owned: OWNER, getToken } });
    await settle();
    // The winner comes first.
    if (screen.queryByRole("button", { name: "Skip" })) await press("Skip");
    expect(buttons()).toEqual(["OK", "Review"]);
    await press("Review");
    expect(asked).toContain("/review/r1");
    // The viewer's own place, whoever has won.
    expect(document.querySelector(".reviewGame")?.textContent).toMatch(/^Domino Poker · Multiplayer · Last game · Today, \d\d:\d\d · Rounds: \d+ · Place: 2 of 4$/u);
    expect(document.querySelector(".reviewDialog")?.textContent).toContain("Looking at your game");
  });
});

describe("a game against the computer, as it ends", () => {
  const players = ["Marta", "AI 1", "AI 2", "AI 3"].map((name, at) => ({ id: String(at), name, totalScore: 40 - at, bid: 1, tricksWon: 1 }));
  const over = { game: { phase: "gameEnd", totalRounds: rounds, dealerIndex: 0, players } as unknown as GameState, decisions: single.decisions, playedRounds: single.playedRounds } as unknown as SpTable;
  const end = async (isAuthed: boolean) => {
    const { result } = renderHook(() => useSpReview(over, isAuthed, getToken));
    await settle();
    await settle();
    return result.current;
  };

  it("is kept for the account that played it, and for nobody else on this computer", async () => {
    expect(getStandings(over.game)[0]).toBe("0");
    expect(await end(true)).toMatchObject({ placement: 1, review: { rounds } });
    expect(listSpReviews(keyOf("marta"))).toHaveLength(1);
    expect(listSpReviews(null)).toEqual([]);
    expect(listSpReviews(keyOf("janis"))).toEqual([]);
  });

  it("is kept as nobody's when nobody is signed in", async () => {
    await end(false);
    expect(asked).toEqual([]);
    expect(listSpReviews(null)).toHaveLength(1);
  });

  it("can be reviewed, but is not kept, while nobody says whose it is", async () => {
    me = null;
    expect(await end(true)).not.toBeNull();
    expect(listSpReviews(null)).toEqual([]);
    expect(listSpReviews(keyOf("marta"))).toEqual([]);
  });
});
