// @vitest-environment happy-dom
import { dayDeal, moveText, solve } from "@domino-poker/core/pyramid";
import { pyramidDealText, type PublicKey } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PyramidLayer } from "../../components/pyramid/PyramidLayer";
import { PyramidScreen } from "../../components/pyramid/PyramidScreen";
import type { UseAuthUser } from "../../lib/auth/useAuthUser";
import { getAppStrings } from "../../lib/i18n";
import { apiOpenPyramid, apiPyramidDay, type OpenedPyramid } from "../../lib/pyramid/api";
import { saveGame, savedGames, type SavedGame } from "../../lib/pyramid/saved";
import { dayGame, type PyramidGame } from "../../lib/pyramid/useDayGame";
import { usePyramidDay } from "../../lib/pyramid/usePyramidDay";
import { keyOf } from "../publicKey";

vi.mock("../../lib/pyramid/api", () => ({ apiPyramidDay: vi.fn(), apiOpenPyramid: vi.fn() }));

/*
 * The bottom row of this day, from the left (positions 21 to 27): 0-0, 4-4, 2-5, 1-3, 0-2, 1-5, 0-5.
 * 4-4 goes with 1-3 and 2-5 with 0-5; 0-2 and 1-5 have no partner yet.
 */
const { deal, par } = dayDeal("day-a");
const LINE = solve(deal, 2)!.line.map(moveText);

const TODAY = "20261224";
/** This device's clock is five minutes behind the server's. */
const DEVICE_NOW = Date.parse("2026-12-24T12:00:00Z");
const BEHIND = 300_000;
const serverNow = () => Date.now() + BEHIND;
const MARTA = keyOf("marta");
const GUEST = null;

/** The server's answer to an account that opened the pyramid now, or `ms` before. */
const opened = (ms = 0): OpenedPyramid => ({ day: TODAY, par, pockets: 2, serverNow: serverNow(), endsAt: Date.parse("2026-12-25T00:00:00Z"), deal: pyramidDealText(deal), run: { status: "open", startedAt: serverNow() - ms }, top: [], me: null });
const openedByGuest = (): OpenedPyramid => ({ ...opened(), run: null });
const openedAfterResult = (): OpenedPyramid => ({ ...opened(), run: { status: "cleared", parks: 5, undos: 0, timeMs: 131_000, place: 1 } });

const onLeave = vi.fn();
function show(game: PyramidGame, locale: "en" | "lv" | "be" = "en") {
  return render(<PyramidScreen game={game} serverNow={serverNow} me={null} labels={getAppStrings(locale)} locale={locale} onLeave={onLeave} />);
}
const play = (day: OpenedPyramid, account: PublicKey | null = MARTA) => show(dayGame(day, account));

const press = (...names: readonly string[]) => names.forEach((name) => fireEvent.click(screen.getByRole("button", { name })));
const lying = () => [...document.querySelectorAll(".classicTile")].map((tile) => tile.getAttribute("data-tile"));
const figure = (word: string) => screen.getByText(word, { selector: ".pyrFigures span" }).querySelector("b")!.textContent;
const heading = () => document.querySelector(".classicPanel header")!.textContent;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** All but the last move, as it was saved. */
const almostCleared = (more: Partial<SavedGame> = {}): SavedGame => ({ day: TODAY, moves: LINE.slice(0, -1), undos: 2, ...more });
/** The last move, of one tile or two. */
const clear = () => document.querySelectorAll("button.pyrTile").forEach((tile) => fireEvent.click(tile));
const isCleared = () => document.querySelector(".pyrEmblem")!.hasAttribute("data-shown");

beforeEach(() => {
  vi.useFakeTimers({ now: DEVICE_NOW });
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("the day's pyramid at the table", () => {
  it.each([["an account", MARTA, opened], ["a guest", GUEST, openedByGuest]] as const)("goes on for %s where it was left, and its clock has gone on", async (_who, account, answer) => {
    const startedAt = serverNow();
    const answerNow = (): OpenedPyramid => ({ ...answer(), ...(account === GUEST ? {} : { run: { status: "open", startedAt } }) });
    const first = play(answerNow(), account);
    expect(figure("time")).toBe("0:00");
    press("4-4, 8 points", "1-3, 4 points", "0-0, 0 points", "1-5, 6 points");
    fireEvent.click(screen.getAllByRole("button", { name: "Empty pocket" })[0]!);
    const left = lying();
    expect([left.length, figure("parks")]).toEqual([25, "1"]);
    await pass(65_000);
    expect(figure("time")).toBe("1:05");
    first.unmount();

    await pass(60_000);
    play(answerNow(), account);
    expect(lying()).toEqual(left);
    expect(figure("parks")).toBe("1");
    expect(figure("time")).toBe("2:05");
    expect(screen.getByRole("button", { name: "1-5, 6 points, in a pocket" })).toBeTruthy();
  });

  it("is full again where it was started over, and says its undos to nobody but this browser", () => {
    const first = play(opened());
    press("4-4, 8 points", "1-3, 4 points", "Start over");
    first.unmount();
    play(opened());
    expect(lying()).toHaveLength(28);
    expect(savedGames(MARTA, TODAY).today).toEqual({ day: TODAY, moves: [], undos: 1 });
  });

  it("stops its clock as it is cleared, and stands so when it is come back to", async () => {
    saveGame(MARTA, almostCleared());
    const first = play(opened(60_000));
    expect(isCleared()).toBe(false);
    await pass(11_000);
    clear();
    expect(isCleared()).toBe(true);
    await pass(5_000);
    fireEvent.keyDown(document.body, { key: "u" });
    expect(figure("time")).toBe("1:11");
    first.unmount();
    play(opened(60_000));
    expect(isCleared()).toBe(true);
    const stands = figure("time");
    await pass(5_000);
    expect(figure("time")).toBe(stands);
    expect(savedGames(MARTA, TODAY).unsent).toEqual([almostCleared({ moves: LINE })]);
  });

  it("begins anew where the saved moves are not of this deal, and saves the new ones", () => {
    // As many tiles as a cleared pyramid has, but not in an order the rules allow.
    saveGame(MARTA, almostCleared({ moves: [...LINE].reverse() }));
    const first = play(opened());
    expect(lying()).toHaveLength(28);
    press("0-0, 0 points");
    first.unmount();
    play(opened());
    expect(lying()).toHaveLength(27);
  });

  it("does not lose the result to another tab, where the same day is still played", () => {
    const other = play(openedByGuest(), GUEST);
    const result = almostCleared({ moves: LINE, startedAt: 5, result: { parks: par, timeMs: 131_000 } });
    saveGame(GUEST, result);
    press("0-0, 0 points");
    other.unmount();
    expect(savedGames(GUEST, TODAY).today).toEqual(result);
  });

  it.each([["en", "24 December"], ["lv", "24. decembris"]] as const)("is named by its day in the player's language: %s", (locale, day) => {
    show(dayGame(opened(), MARTA), locale);
    expect(heading()).toBe(`Daily Pyramid${day}`);
  });

  it("has its month as a number where the browser does not know the language", () => {
    vi.spyOn(Intl.DateTimeFormat, "supportedLocalesOf").mockReturnValueOnce([]);
    show(dayGame(opened(), MARTA), "be");
    expect(heading()).toBe("Daily Pyramid24.12");
  });
});

describe("the day's pyramid after its result", () => {
  it("is played again by a guest who has cleared it: a full one, for oneself, and the result stays", async () => {
    saveGame(GUEST, almostCleared({ startedAt: Date.now() - 60_000 }));
    const first = play(openedByGuest(), GUEST);
    await pass(11_000);
    clear();
    const result = { ...almostCleared({ moves: LINE }), startedAt: DEVICE_NOW - 60_000, result: { parks: par, timeMs: 71_000 } };
    expect(savedGames(GUEST, TODAY).today).toEqual(result);
    first.unmount();

    play(openedByGuest(), GUEST);
    expect(heading()).toBe("Daily PyramidAgain, for yourself");
    expect(lying()).toHaveLength(28);
    expect(figure("time")).toBe("0:00");
    press("0-0, 0 points");
    expect(savedGames(GUEST, TODAY).today).toEqual(result);
  });

  it("is played again by an account the server has a result of, whatever this browser has", () => {
    saveGame(MARTA, almostCleared());
    play(openedAfterResult());
    expect(heading()).toBe("Daily PyramidAgain, for yourself");
    expect(lying()).toHaveLength(28);
    press("0-0, 0 points");
    expect(savedGames(MARTA, TODAY).today).toEqual(almostCleared());
  });

  it("is a guest's for an account whose login has run out", () => {
    play(openedByGuest(), MARTA);
    press("0-0, 0 points");
    expect(savedGames(MARTA, TODAY).today).toBeNull();
    expect(savedGames(GUEST, TODAY).today).toMatchObject({ moves: ["t21"] });
  });
});

describe("practice at the table", () => {
  const pockets = () => screen.getAllByRole("button", { name: "Empty pocket" }).length;

  it("deals one pyramid after another, of the level that is chosen, and keeps none", async () => {
    show({ kind: "practice", level: "easy" });
    expect([heading(), pockets(), lying().length]).toEqual(["PracticeEasy", 3, 28]);
    const first = lying();
    await pass(65_000);
    expect(figure("time")).toBe("1:05");

    press("New pyramid");
    expect(lying()).not.toEqual(first);
    expect([heading(), pockets(), figure("time")]).toEqual(["PracticeEasy", 3, "0:00"]);
    press("Hard");
    expect([heading(), pockets(), lying().length]).toEqual(["PracticeHard", 1, 28]);
    press("New pyramid");
    expect([heading(), pockets()]).toEqual(["PracticeHard", 1]);
    expect(localStorage).toHaveLength(0);
  });
});

describe("the ways out and the keys", () => {
  it("is left at once, by its button and by the browser's Back", () => {
    window.history.pushState({ pyramidGame: true }, "", "#daily-pyramid");
    play(opened());
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(onLeave).not.toHaveBeenCalled();
    window.history.replaceState({ pyramidLayer: true }, "", "#daily-pyramid");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(onLeave).toHaveBeenCalledTimes(1);
    press(getAppStrings("en").exit);
    expect(onLeave).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["\u0433", "KeyU", 28],
    ["u", "KeyF", 28],
    ["g", "KeyU", 27],
    ["\u0433", "KeyI", 27]
  ])("takes a move back with the letter U, or with its key where the letters are not Latin: %s on %s", (key, code, left) => {
    play(opened());
    press("0-0, 0 points");
    fireEvent.keyDown(document.body, { key, code });
    expect(lying()).toHaveLength(left);
  });
});

describe("opening the day's pyramid", () => {
  it("keeps Play pressed until the tiles have come", async () => {
    let settle: () => void = () => undefined;
    const onPlay = vi.fn(() => new Promise<void>((resolve) => (settle = resolve)));
    const day = { data: { status: "ready", day: { ...opened(), run: null }, guestGame: null }, serverNow, refresh: async () => undefined } as const;
    render(<PyramidLayer locale="en" viewer="account" own={MARTA} day={day} origin={{ branch: null, wheel: null }} onClose={() => undefined} onPlay={onPlay} />);
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Play" });
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onPlay).toHaveBeenCalledTimes(1);
    await act(async () => settle());
    expect(button.disabled).toBe(false);
  });

  const today = (status: "authenticated" | "anonymous") => {
    const auth = { status, user: { id: "marta" } as UseAuthUser["user"], getToken: () => "token-m" };
    return renderHook(() => usePyramidDay(auth, true, true)).result;
  };
  /** Play, with the table's code there and the player waiting. */
  const open = (hook: { readonly current: ReturnType<typeof usePyramidDay> }) => act(() => hook.current.open(async () => undefined, () => true));
  const answers = (day: OpenedPyramid) => {
    vi.mocked(apiPyramidDay).mockResolvedValue({ ok: true, data: { ...day, run: null } });
    vi.mocked(apiOpenPyramid).mockResolvedValue({ ok: true, data: day });
  };

  it("starts the account's clock, and the layer knows at once that it is in play", async () => {
    answers(opened());
    const hook = today("authenticated");
    await pass(0);
    const day = await open(hook);
    expect(vi.mocked(apiOpenPyramid).mock.calls).toEqual([["token-m"]]);
    expect(day?.deal).toBe(pyramidDealText(deal));
    expect(hook.current.data).toMatchObject({ status: "ready", day: { run: { status: "open" } } });
    expect(hook.current.serverNow()).toBe(DEVICE_NOW + BEHIND);
  });

  it("is a guest's where the page does not know whose token it has", async () => {
    answers(openedByGuest());
    const hook = today("anonymous");
    await open(hook);
    expect(vi.mocked(apiOpenPyramid).mock.calls).toEqual([[undefined]]);
  });

  it("gives no tiles without an answer, and the layer says so", async () => {
    answers(opened());
    vi.mocked(apiOpenPyramid).mockResolvedValue({ ok: false, status: 0, error: "network_error" });
    const hook = today("authenticated");
    await pass(0);
    expect(await open(hook)).toBeNull();
    expect(hook.current.data.status).toBe("failed");
  });

  it("shows what a guest did at the table before the server answers again, while the day lasts", async () => {
    answers(openedByGuest());
    const hook = today("anonymous");
    await open(hook);
    vi.mocked(apiPyramidDay).mockReturnValue(new Promise(() => undefined));
    const game = almostCleared({ startedAt: 5 });
    saveGame(GUEST, game);
    await act(async () => void hook.current.refresh());
    expect(hook.current.data).toMatchObject({ guestGame: game });

    // Nothing of a guest's is an account's.
    const account = today("authenticated");
    await open(account);
    await act(async () => void account.current.refresh());
    expect(account.current.data).toMatchObject({ status: "ready", guestGame: null });

    // Tomorrow's game of another tab is not touched for yesterday's sake.
    vi.setSystemTime(DEVICE_NOW + 86_400_000);
    saveGame(GUEST, { ...game, day: "20261225" });
    await act(async () => void hook.current.refresh());
    expect(savedGames(GUEST, "20261225").today).not.toBeNull();
  });
});
