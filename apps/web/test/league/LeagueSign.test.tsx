// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { league } from "@domino-poker/shared";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { LeagueSign, useLeagueSign } from "../../components/league/LeagueSign";
import type { Locale } from "../../lib/i18n";
import { medalOf } from "../../lib/league/leaguePictures";
import { SwitchBoard } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import { daysOf, groupOf, myLeague, todayCounted } from "./answers";
import { HALF_A_DAY, SERVER_NOON, TODAY } from "./leagueServer";

/** The league's sign in the lobby, with a server behind it that the test plays. The week ends in three and a half days. */

const HOUR = 3_600_000;
const onOpen = vi.fn();
/** What the server says; null: it does not answer. */
let me: league.MyLeague | null;
let asked: string[];
let visits = 0;

interface Visit {
  readonly status?: "authenticated" | "anonymous" | "loading";
  readonly place?: "bar" | "purse";
  readonly locale?: Locale;
  readonly isWindowOpen?: boolean;
}

function Lobby({ token, status = "authenticated", place = "bar", locale = "en", isWindowOpen = false }: Visit & { readonly token: string }) {
  const sign = useLeagueSign({ status, getToken: () => (status === "anonymous" ? undefined : token) }, isWindowOpen, locale);
  return <LeagueSign place={place} sign={sign} locale={locale} onOpen={onOpen} />;
}

const settle = (ms = 0): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** `off`: what is switched off; null: the server has not said yet. */
async function visit({ off = [], ...more }: Visit & { readonly off?: readonly string[] | null } = {}) {
  const board = new SwitchBoard(async () => off ?? []);
  if (off !== null) await board.ask();
  const token = `token ${(visits += 1)}`;
  const page = (now: Visit) => (
    <SwitchesContext.Provider value={board}>
      <Lobby token={token} {...now} />
    </SwitchesContext.Provider>
  );
  const { rerender } = render(page(more));
  await settle(50);
  return { board, become: (now: Visit) => act(async () => rerender(page({ ...more, ...now }))) };
}

const sign = (): HTMLButtonElement | null => document.querySelector("button");
/** The words on the sign, line by line. */
const words = (): (string | null)[] => [...sign()!.querySelectorAll("b, small")].map((line) => line.textContent);
const medal = (): string | null | undefined => sign()!.querySelector("img")?.getAttribute("src");
const said = (): string | null => sign()!.getAttribute("aria-label");
const hasDot = (): boolean => sign()!.hasAttribute("data-dot");

beforeAll(() => import("../../lib/league/texts"), 60_000);
beforeEach(() => {
  vi.useFakeTimers({ now: SERVER_NOON });
  [me, asked] = [myLeague(), []];
  vi.stubGlobal("fetch", async (address: string) => {
    const { pathname } = new URL(address);
    asked.push(pathname);
    const answer = pathname === "/league/me" ? me : pathname === "/league/group" ? groupOf(23) : null;
    return answer === null ? Response.json({ error: "not_found" }, { status: 404 }) : Response.json(answer);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  onOpen.mockReset();
});

describe("an account's sign", () => {
  it("has the medal of the level, the place in the group and the time that is left, and a dot while today is not played", async () => {
    await visit();
    expect([medal(), words(), hasDot()]).toEqual([medalOf(7, "small"), ["12th", "3d 12h"], true]);
    expect(said()).toBe("League: level 1-5, 12th in your group, 3d 12h left. League: not played today");
  });

  it("has the dot until the game that was begun is over, and none after it", async () => {
    me = myLeague({ days: daysOf([1, 2, 3], { day: TODAY, state: "playing", round: 3 }) });
    await visit();
    expect(hasDot()).toBe(true);
    for (const today of [todayCounted(137), { day: TODAY, state: "counting", mine: 41 }, { day: TODAY, state: "off" }] as const) {
      cleanup();
      me = myLeague({ days: daysOf([1, 2, 3], today) });
      await visit();
      expect([hasDot(), said()], today.state).toEqual([false, "League: level 1-5, 12th in your group, 3d 12h left"]);
    }
  });

  it("has no place before the week's first game", async () => {
    me = myLeague({ level: 1, standing: null, days: daysOf([]) });
    await visit();
    expect([medal(), words(), hasDot(), said()]).toEqual([medalOf(1, "small"), ["3d 12h"], true, "League: not played today"]);
    cleanup();
    me = myLeague({ level: 1, standing: null, days: daysOf([], { day: TODAY, state: "off" }) });
    await visit();
    expect([words(), hasDot(), said()], "a day nobody can play").toEqual([["3d 12h"], false, "League"]);
  });

  it.each([
    ["en", 3 * 24 * HOUR, "3d"],
    ["en", 26 * HOUR, "1d 2h"],
    ["en", 24 * HOUR - 1_000, "23h"],
    ["en", 1.5 * HOUR, "1h"],
    ["en", HOUR - 1_000, "59m"],
    ["de", 60 * HOUR, "2T 12h"],
    ["lv", 60 * HOUR, "2d 12h"],
    ["be", 60 * HOUR, /^2д 12г\S*$/u]
  ] as const)("in %s with %i ms left says %s", async (locale, left, text) => {
    me = myLeague({ weekEndsAt: SERVER_NOON + left });
    await visit({ locale });
    expect(words()[1]).toEqual(typeof text === "string" ? text : expect.stringMatching(text));
  });

  it("goes by the server's clock, and the time runs", async () => {
    vi.setSystemTime(SERVER_NOON - 5 * HOUR);
    await visit();
    expect(words()[1]).toBe("3d 12h");
    await settle(2 * HOUR);
    expect(words()[1]).toBe("3d 10h");
    expect(said()).toContain("3d 10h left");
  });

  it("has the league's mark alone while the level is not known, and is still the way in", async () => {
    for (const answer of [null, { status: "counting" }] as const) {
      me = answer;
      await visit();
      expect([medal(), words(), hasDot(), said(), sign()!.disabled], String(answer?.status)).toEqual(["/assets/league/L22-league.webp", [], false, "League", false]);
      cleanup();
    }
  });

  it("stays the same button while the window is open over it, also when the server has not answered", async () => {
    me = null;
    const { become } = await visit();
    const button = sign()!;
    await become({ isWindowOpen: true });
    expect([sign() === button, button.disabled]).toEqual([true, false]);
  });

  it("opens the league at a press", async () => {
    await visit();
    fireEvent.click(sign()!);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("leaves the questions to the window while that is open, keeps what it shows, and asks again after it", async () => {
    const { become } = await visit();
    expect(asked).toEqual(["/league/me", "/league/group"]);
    await become({ isWindowOpen: true });
    await settle(HALF_A_DAY + HOUR);
    expect([asked.length, words()[0]]).toEqual([2, "12th"]);
    me = myLeague({ standing: { place: 3, people: 23 }, days: daysOf([1, 2, 3], todayCounted(137)) });
    await become({ isWindowOpen: false });
    await settle();
    expect([asked.length, words()[0], hasDot()]).toEqual([4, "3rd", false]);
  });
});

describe("a guest's sign", () => {
  it("is the first medal with the league's name, and asks the server nothing", async () => {
    await visit({ status: "anonymous" });
    expect([medal(), words(), hasDot(), said(), asked]).toEqual([medalOf(1, "small"), ["League"], false, "League", []]);
    fireEvent.click(sign()!);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("is not on a phone, which has no coins to stand beside", async () => {
    await visit({ status: "anonymous", place: "purse" });
    expect(sign()).toBeNull();
  });
});

describe("before anything is known, and without the league", () => {
  it("is an empty place that cannot be pressed", async () => {
    for (const unknown of [{ status: "loading" }, { off: null }, { status: "anonymous", off: null }] as const) {
      await visit(unknown);
      expect([sign()!.disabled, medal(), words(), asked]).toEqual([true, undefined, [], []]);
      cleanup();
    }
  });

  it("is not there while the league is switched off, and nothing is asked", async () => {
    for (const place of ["bar", "purse"] as const)
      for (const status of ["authenticated", "anonymous"] as const) {
        await visit({ off: ["league"], place, status });
        await settle(HALF_A_DAY);
        expect([sign(), asked], `${status} ${place}`).toEqual([null, []]);
        cleanup();
      }
  });

  it("goes when the league is switched off, and comes back with it", async () => {
    const { board } = await visit();
    await act(async () => board.told(["league"]));
    expect(sign()).toBeNull();
    await act(async () => board.told([]));
    await settle(50);
    expect(words()[0]).toBe("12th");
  });
});
