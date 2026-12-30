// @vitest-environment happy-dom
import { tileKey } from "@domino-poker/core";
import { dayDeal, makeDeal, moveText, solve, type Deal, type Pockets } from "@domino-poker/core/pyramid";
import { pyramidDealText, type PublicKey, type PyramidDay, type PyramidFinished, type PyramidRow } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PyramidLayer } from "../../components/pyramid/PyramidLayer";
import { PyramidScreen } from "../../components/pyramid/PyramidScreen";
import type { AuthResult } from "../../lib/auth/authApi";
import type { UseAuthUser } from "../../lib/auth/useAuthUser";
import { getAppStrings } from "../../lib/i18n";
import { apiFinishPyramid, apiOpenPyramid, apiPyramidDay, type OpenedPyramid } from "../../lib/pyramid/api";
import { saveGame, savedGames, type SavedGame } from "../../lib/pyramid/saved";
import { dayGame, type PyramidGame } from "../../lib/pyramid/useDayGame";
import { deliveryKey, usePyramidDay, type PyramidResults } from "../../lib/pyramid/usePyramidDay";
import { keyOf } from "../publicKey";
import { purseOf } from "../purse";
import { quietAudio } from "./audio";

vi.mock("../../lib/pyramid/api", () => ({ apiPyramidDay: vi.fn(), apiOpenPyramid: vi.fn(), apiFinishPyramid: vi.fn() }));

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
/** Where nobody asks what the server says. */
const results = { deliveries: {}, send: vi.fn(async () => undefined) };
function show(game: PyramidGame, locale: "en" | "lv" | "be" = "en") {
  return render(<PyramidScreen game={game} serverNow={serverNow} results={results} onPractice={() => undefined} me={null} audio={quietAudio} labels={getAppStrings(locale)} locale={locale} onLeave={onLeave} />);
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
/** From the full pyramid to the last tile. */
function playLine(of: Deal, pockets: Pockets): void {
  const touch = (at: number) => fireEvent.click(document.querySelector(`button.pyrTile[aria-label^="${tileKey(of[at]!)},"]`)!);
  for (const move of solve(of, pockets)!.line) {
    touch(move.at);
    if (move.kind === "pair") touch(move.with);
    if (move.kind === "park") fireEvent.click(document.querySelector(".pyrPocket[data-ready]")!);
  }
}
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
    play(opened(90_000));
    expect(isCleared()).toBe(true);
    await pass(5_000);
    expect(figure("time")).toBe("1:11");
    expect(savedGames(MARTA, TODAY).unsent).toEqual([almostCleared({ moves: LINE, result: { parks: par, timeMs: 71_000 } })]);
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
    const auth = { status, user: { id: "marta" } as UseAuthUser["user"], getToken: () => "token-m", applyBalance: purseOf() };
    return renderHook(() => usePyramidDay(auth, true, true)).result;
  };
  const open = (hook: { readonly current: ReturnType<typeof usePyramidDay> }) => act(() => hook.current.open());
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

describe("a cleared pyramid on its way to the server", () => {
  const applyBalance = vi.fn();
  const AWAY = { ok: false, status: 0, error: "network_error" } as const;
  const signedIn = { status: "authenticated", user: { id: "marta", publicKey: MARTA } as UseAuthUser["user"], getToken: () => "token-m", applyBalance } as const;
  const row = (place: number, key: string, parks: number, timeMs: number): PyramidRow => ({ place, publicKey: keyOf(key), username: key, avatar: "avatar-04", parks, timeMs });
  const RUN = { status: "cleared", parks: par, undos: 2, timeMs: 72_000, place: 2 } as const;
  const taken = (coins = 1000, run: PyramidDay["run"] = RUN): AuthResult<PyramidFinished> => ({
    ok: true,
    data: { day: { ...opened(), run, top: [row(1, "ozols", par, 60_000), row(2, "marta", par, 72_000)] }, coins, balance: 4_200 }
  });
  /** The table as the shell shows it: what is sent lives above it. */
  function Page({ day }: { readonly day: OpenedPyramid }) {
    const [game] = useState(() => dayGame(day, MARTA));
    const { results } = usePyramidDay(signedIn, false, false);
    return <PyramidScreen game={game} serverNow={serverNow} results={results} onPractice={() => undefined} me={null} audio={quietAudio} labels={getAppStrings("en")} locale="en" onLeave={onLeave} />;
  }
  const end = () => screen.queryByRole("dialog")?.textContent ?? null;
  const sent = () => vi.mocked(apiFinishPyramid).mock.calls;
  const playToTheEnd = async () => {
    saveGame(MARTA, almostCleared());
    const day = opened(60_000);
    const page = render(<Page day={day} />);
    await pass(11_000);
    clear();
    await pass(700);
    return page;
  };

  it("is not saved while the server is away, and has its place and coins once it is back, sent no more", async () => {
    vi.mocked(apiFinishPyramid).mockResolvedValue(AWAY);
    await playToTheEnd();
    expect(end()).toContain("Not saved yet.");
    expect(end()).toContain("Time 1:11");
    expect(end()).not.toContain("1,000");

    vi.mocked(apiFinishPyramid).mockResolvedValue(taken());
    await pass(10_000);
    expect(end()).not.toContain("Not saved yet.");
    expect(end()).toContain("number 2 today");
    expect(end()).toContain("+1,000");
    expect(applyBalance.mock.calls).toEqual([[4_200]]);
    expect(sent()).toHaveLength(2);
    await pass(600_000);
    expect(sent()).toHaveLength(2);
    expect(localStorage).toHaveLength(0);
  });

  it("is sent once with its day, its moves and its undos, and the list beside the window has the player's row and the server's time", async () => {
    vi.mocked(apiFinishPyramid).mockResolvedValue(taken());
    await playToTheEnd();
    expect(sent()).toEqual([["token-m", expect.objectContaining({ day: TODAY, moves: LINE, undos: 2 })]]);
    expect(document.querySelector(".pyrList .me")!.textContent).toBe(`2marta${par}1:12`);
    expect([figure("time"), end()!.includes("Time 1:12")]).toEqual(["1:12", true]);
  });

  it("lights the emblem first, and puts it out as the window opens", async () => {
    vi.mocked(apiFinishPyramid).mockReturnValue(new Promise(() => undefined));
    saveGame(MARTA, almostCleared());
    render(<Page day={opened()} />);
    clear();
    await pass(699);
    const emblem = document.querySelector(".pyrEmblem")!;
    expect([isCleared(), emblem.hasAttribute("data-under"), end()]).toEqual([true, false, null]);
    await pass(1);
    expect(emblem.hasAttribute("data-under")).toBe(true);
    // The answer is on its way: the window promises nothing.
    expect(end()).toContain("Cleared!");
    expect(end()).not.toMatch(/Not saved|1,000|today/u);
  });

  it("is tried again after 10, 20 and 40 seconds and then every two minutes, and at once by the button", async () => {
    vi.mocked(apiFinishPyramid).mockResolvedValue({ ok: false, status: 429, error: "rate_limited" });
    await playToTheEnd();
    const after = async (ms: number) => {
      await pass(ms - 1);
      const before = sent().length;
      await pass(1);
      return [before, sent().length];
    };
    await pass(9_299);
    expect(sent()).toHaveLength(1);
    await pass(1);
    expect(sent()).toHaveLength(2);
    expect(await after(20_000)).toEqual([2, 3]);
    expect(await after(40_000)).toEqual([3, 4]);
    expect(await after(120_000)).toEqual([4, 5]);
    expect(await after(120_000)).toEqual([5, 6]);
    await pass(60_000);
    press("Try again");
    await pass(0);
    expect(sent()).toHaveLength(7);
    expect(await after(120_000)).toEqual([7, 8]);
  });

  it("goes on being sent when the table is left, and is not sent by the next player's login", async () => {
    vi.mocked(apiFinishPyramid).mockResolvedValue(AWAY);
    saveGame(MARTA, almostCleared({ moves: LINE }));
    const at = (auth: Parameters<typeof usePyramidDay>[0]) => auth;
    const lobby = renderHook(({ auth }) => usePyramidDay(auth, false, false), { initialProps: { auth: at(signedIn) } });
    await pass(0);
    expect(sent()).toHaveLength(1);
    lobby.rerender({ auth: at({ ...signedIn, user: { id: "ozols", publicKey: keyOf("ozols") } as UseAuthUser["user"], getToken: () => "token-o" }) });
    await pass(600_000);
    expect(sent()).toHaveLength(1);
    expect(savedGames(MARTA, TODAY).unsent).toHaveLength(1);
  });

  it("shows the first result where another device was faster, and pays nothing", async () => {
    vi.mocked(apiFinishPyramid).mockResolvedValue(taken(0, { ...RUN, parks: par + 1, timeMs: 30_000 }));
    await playToTheEnd();
    expect(end()).toContain("You already have a result today.");
    expect(end()).toContain(`${par + 1}your parks`);
    expect(end()).toContain("1 over the minimum.");
    expect(end()).toContain("Time 0:30");
    expect(end()).not.toContain("+1,000");
    // What was played at this table took its own time.
    expect(figure("time")).toBe("1:11");
  });

  it("says that the day is over when the server says so, and keeps nothing", async () => {
    vi.mocked(apiFinishPyramid).mockResolvedValue({ ok: false, status: 409, error: "day_over" });
    await playToTheEnd();
    expect(end()).toContain("This pyramid's day is over, so this one was for yourself.");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(localStorage).toHaveLength(0);
    await pass(600_000);
    expect(sent()).toHaveLength(1);
  });

  it("opens the full pyramid when the server does not take the moves, as often as that happens, and its clock goes on", async () => {
    vi.mocked(apiFinishPyramid).mockResolvedValue({ ok: false, status: 409, error: "wrong_move" });
    await playToTheEnd();
    await pass(300);
    expect(lying()).toHaveLength(28);
    expect(end()).toBeNull();
    expect(figure("time")).toBe("1:12");
    expect(savedGames(MARTA, TODAY).today).toEqual({ day: TODAY, moves: [], undos: 0 });
    expect(sent()).toHaveLength(1);

    playLine(deal, 2);
    await pass(0);
    expect(sent()).toHaveLength(2);
    expect(lying()).toHaveLength(28);
  });

  it("waits for a login when the player's has run out, and is not sent in vain", async () => {
    vi.mocked(apiFinishPyramid).mockResolvedValue({ ok: false, status: 401, error: "unauthorized" });
    await playToTheEnd();
    expect(end()).toContain("Not saved yet.Log in to be on the list and to get the coins.");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await pass(600_000);
    expect(sent()).toHaveLength(1);
    expect(savedGames(MARTA, TODAY).unsent).toHaveLength(1);
  });

  it("waits for a login too when the page knows already that it has run out", async () => {
    function LoggedOut() {
      const [game] = useState(() => dayGame(opened(), MARTA));
      const { results: now } = usePyramidDay({ ...signedIn, status: "anonymous", user: null }, false, false);
      return <PyramidScreen game={game} serverNow={serverNow} results={now} onPractice={() => undefined} me={null} audio={quietAudio} labels={getAppStrings("en")} locale="en" onLeave={onLeave} />;
    }
    saveGame(MARTA, almostCleared());
    render(<LoggedOut />);
    clear();
    await pass(700);
    expect(end()).toContain("Not saved yet.Log in");
    expect(sent()).toHaveLength(0);
  });

  it("is sent from a browser that keeps nothing", async () => {
    vi.mocked(apiFinishPyramid).mockResolvedValueOnce(AWAY).mockResolvedValue(taken());
    saveGame(MARTA, almostCleared());
    render(<Page day={opened()} />);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    clear();
    localStorage.clear();
    await pass(10_000);
    vi.restoreAllMocks();
    expect(end()).toContain("+1,000");
  });
});

describe("the end without a server", () => {
  const end = () => screen.getByRole("dialog").textContent;

  it("says nothing of a login to who plays it once more", async () => {
    saveGame(GUEST, almostCleared({ moves: LINE, startedAt: 5, result: { parks: par, timeMs: 9_000 } }));
    play(openedByGuest(), GUEST);
    playLine(deal, 2);
    await pass(700);
    expect(end()).toMatch(/Time 0:00PracticeDone$/u);
    expect(results.send).not.toHaveBeenCalled();
  });

  it("comes at once where less motion is wanted", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: query.includes("reduce"), addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList);
    saveGame(GUEST, almostCleared());
    play(openedByGuest(), GUEST);
    clear();
    await pass(0);
    expect(end()).toContain("Cleared!");
    vi.restoreAllMocks();
  });

  it("does not take a game away that is still played, when an earlier one of the day is refused", () => {
    const game = dayGame(opened(), MARTA);
    const table = (deliveries: PyramidResults["deliveries"]) => <PyramidScreen game={game} serverNow={serverNow} results={{ ...results, deliveries }} onPractice={() => undefined} me={null} audio={quietAudio} labels={getAppStrings("en")} locale="en" onLeave={onLeave} />;
    const { rerender } = render(table({}));
    press("0-0, 0 points");
    rerender(table({ [deliveryKey(MARTA, TODAY)]: { kind: "wrong" } }));
    expect(lying()).toHaveLength(27);
  });

  it("tells a guest what an account is for, with no place and no coins", async () => {
    saveGame(GUEST, almostCleared({ startedAt: Date.now() }));
    play(openedByGuest(), GUEST);
    clear();
    await pass(700);
    expect(end()).toBe(`Cleared!${par}your parks${par}minimumThe minimum: nobody can use fewer parks.Time 0:00 · 2 undosLog in to be on the list and to get the coins.PracticeDone`);
    press("Done");
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(results.send).not.toHaveBeenCalled();
  });

  it("offers a new pyramid of the same level in practice, and nothing of the day", async () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000001");
    show({ kind: "practice", level: "easy" });
    playLine(makeDeal(crypto.randomUUID(), 3).deal, 3);
    await pass(700);
    expect(end()).toMatch(/^Cleared!.*Time 0:00DoneNew pyramid$/u);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "New pyramid" }));
    await pass(700);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect([heading(), lying().length]).toEqual(["PracticeEasy", 28]);
    // The emblem is seen again before the next end.
    playLine(makeDeal(crypto.randomUUID(), 3).deal, 3);
    expect([isCleared(), screen.queryByRole("dialog")]).toEqual([true, null]);
    vi.restoreAllMocks();
  });
});
