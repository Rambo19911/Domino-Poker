// @vitest-environment happy-dom
import type { MatchReview } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecentGames } from "../../components/review/RecentGames";
import { getAppStrings } from "../../lib/i18n";
// The list asks for it as it is shown. Here already, it does not depend on how busy the computer is.
import "../../lib/league/texts";
import { keepSpReview } from "../../lib/review/spReviews";
import { keyOf } from "../publicKey";
import { playBoth } from "./randomGames";

const { single, rounds } = playBoth(0);
const review: MatchReview = { matchId: "m1", rounds, seat: 0, names: ["Marta", null, null, null], decisions: [...single.decisions] };
const at = (day: number): number => new Date(2026, 11, day, 20, 5).getTime();
const played = (matchId: string, day: number, placement: number, count: number) => ({ matchId, finishedAt: at(day), rounds: count, placement });
const OWNER = ["bot.sage.match-analyst"];
const openAdvisor = vi.fn();

let recent: unknown;
let leagueReview: MatchReview | null;
/** Each address without its question, and the questions of the list. */
let asked: string[];
let questions: string[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: at(23) });
  localStorage.clear();
  openAdvisor.mockReset();
  [asked, questions, leagueReview] = [[], [], null];
  recent = { games: [played("m9", 20, 1, 7), played("m1", 10, 4, 50)] };
  vi.stubGlobal("Worker", class { postMessage = (): void => undefined; terminate = (): void => undefined; });
  vi.stubGlobal("fetch", async (url: string) => {
    const { pathname, search } = new URL(url);
    asked.push(pathname);
    if (search !== "") questions.push(search);
    const answers: Readonly<Record<string, unknown>> = { "/review/recent": recent, "/review/m1": review, "/review/league/20261222": leagueReview };
    const answer = answers[pathname] ?? null;
    return answer === null ? Response.json({ error: "no" }, { status: 500 }) : Response.json(answer);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 5))));
async function show(owned: readonly string[] | null): Promise<void> {
  render(<RecentGames labels={getAppStrings("en")} account={keyOf("marta")} owned={owned} getToken={() => "token-1"} onOpenAdvisor={openAdvisor} />);
  await settle();
}
const rows = () => screen.queryAllByRole("listitem").map((row) => row.textContent);

describe("the last games in the profile", () => {
  it("are listed for the owner of the analysis, those with others and those against the computer together", async () => {
    keepSpReview({ finishedAt: at(15), placement: 2, review: { ...review, matchId: "s1" } }, keyOf("marta"));
    keepSpReview({ finishedAt: at(16), placement: 2, review: { ...review, matchId: "of-another" } }, keyOf("janis"));
    await show(OWNER);
    expect(screen.getByRole("heading").textContent).toBe("Domino Poker · Recent games");
    expect(rows()).toHaveLength(3);
    const [first, second, third] = rows();
    expect(first).toMatch(/1st.*Multiplayer.*20 Dec.*20:05.*Rounds: 7/u);
    expect(second).toMatch(/2nd.*Single Player.*15 Dec/u);
    expect(third).toMatch(/4th.*Multiplayer.*10 Dec.*Rounds: 50/u);
    // The list opens none of them.
    expect(asked).toEqual(["/review/recent"]);
  });

  it("open one at a time", async () => {
    await show(OWNER);
    act(() => void fireEvent.click(within(screen.getAllByRole("listitem")[1]!).getByRole("button")));
    await settle();
    expect(asked.slice(0, 2)).toEqual(["/review/recent", "/review/m1"]);
    expect(document.querySelectorAll(".reviewDialog")).toHaveLength(1);
    expect(document.querySelector(".reviewGame")?.textContent).toMatch(/^Domino Poker · Multiplayer · 10 Dec, 20:05 · Rounds: \d+ · Place: 4 of 4$/u);
  });

  const ofLeague = (day: number, points: number, isDayOver: boolean) => ({ day: `202612${day}`, finishedAt: at(day), rounds: 7, points, isDayOver });

  it("have those of the weekly league among them, with points and no place; that of today opens when its day is over, at the hour of whoever looks", async () => {
    // Where the league's day ends in the afternoon, and is the same day still.
    vi.stubEnv("TZ", "America/Los_Angeles");
    recent = { games: [played("m9", 20, 1, 7)], league: [ofLeague(23, 140, false), ofLeague(22, -1, true)] };
    await show(OWNER);
    expect(questions).toEqual(["?league=1"]);
    const [today, yesterday, room] = await screen.findAllByRole("listitem");
    expect(today!.textContent).toBe("Weekly LeagueToday, 20:05 · 140 pointsOpens at 16:00");
    expect(within(today!).queryByRole("button")).toBeNull();
    expect(yesterday!.textContent).toBe("Weekly LeagueYesterday, 20:05 · -1 pointReview");
    expect(room!.textContent).toMatch(/^1stMultiplayer/u);
  });

  it("leave out those of the league when its words do not come, with a way to ask again", async () => {
    recent = { games: [played("m9", 20, 1, 7)], league: [ofLeague(22, 77, true)] };
    vi.doMock("../../lib/league/texts", () => ({
      get leagueTexts(): never {
        throw new Error("no connection");
      }
    }));
    await show(OWNER);
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(rows()).toHaveLength(1);
    vi.doUnmock("../../lib/league/texts");
    act(() => void fireEvent.click(again));
    expect((await screen.findAllByRole("listitem")).map((row) => row.textContent)[0]).toContain("Weekly League");
  });

  it("open a game of the league under its own name", async () => {
    recent = { games: [], league: [ofLeague(22, 77, true)] };
    leagueReview = { ...review, matchId: "league:20261222" };
    await show(OWNER);
    const button = await screen.findByRole("button", { name: "Review" });
    act(() => void fireEvent.click(button));
    await settle();
    expect(asked).toContain("/review/league/20261222");
    expect(document.querySelector(".reviewGame")?.textContent).toMatch(/^Domino Poker · Weekly League · Last game · Yesterday, 20:05 · Rounds: \d+ · 77 points$/u);
  });

  it("are called the last game only where it is known that there is no later one", async () => {
    recent = { games: [played("m1", 23, 1, 7)] };
    keepSpReview({ finishedAt: at(15), placement: 2, review: { ...review, matchId: "s1" } }, keyOf("marta"));
    const headOf = async (nth: number) => {
      act(() => void fireEvent.click(within(screen.getAllByRole("listitem")[nth]!).getByRole("button")));
      await settle();
      return document.querySelector(".reviewGame")!.textContent;
    };
    await show(OWNER);
    expect(await headOf(0)).toContain("Last game · Today, 20:05");
    cleanup();
    await show(OWNER);
    expect(await headOf(1)).not.toContain("Last game");
    cleanup();
    recent = null;
    await show(OWNER);
    expect(await headOf(0)).not.toContain("Last game");
  });

  it("say so when there are none", async () => {
    recent = { games: [] };
    await show(OWNER);
    expect(screen.getByText("No games")).toBeTruthy();
  });

  it("are those of this browser when the server does not answer, with a way to ask again", async () => {
    keepSpReview({ finishedAt: at(15), placement: 2, review: { ...review, matchId: "s1" } }, keyOf("marta"));
    recent = null;
    await show(OWNER);
    expect(rows()).toHaveLength(1);
    recent = { games: [played("m9", 20, 1, 7)] };
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    await settle();
    expect(rows()).toHaveLength(2);
  });

  it("are one row for who has not bought the analysis: what it is, an example, and where it is sold", async () => {
    keepSpReview({ finishedAt: at(15), placement: 2, review: { ...review, matchId: "s1" } }, keyOf("marta"));
    await show(["bot.sage.the-sage"]);
    expect(rows()).toEqual([]);
    expect(asked).toEqual([]);
    expect(document.body.textContent).toContain("After each of your games: how many points you lost, and where. Every bid and every tile is judged, with the better choice and why.");
    act(() => void fireEvent.click(screen.getByRole("button", { name: "See a review" })));
    await settle();
    expect(document.querySelector(".reviewDialog")?.textContent).toContain("This is an example game, not yours. Buy Match Analyst");
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Close" })));
    act(() => void fireEvent.click(screen.getByRole("button", { name: /^Match Analyst/u })));
    expect(openAdvisor).toHaveBeenCalledTimes(1);
  });

  it("wait until it is known what the player owns", async () => {
    await show(null);
    expect(document.body.textContent).toBe("");
    expect(asked).toEqual([]);
  });
});
