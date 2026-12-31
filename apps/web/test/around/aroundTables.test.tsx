// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import type { league } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AroundCup, type AroundCupProps } from "../../components/around/AroundCup";
import { AroundLeague } from "../../components/around/AroundLeague";
import { EMPTY_LIVE, type LiveState } from "../../lib/cup/live/liveState";
import { cupTexts } from "../../lib/cup/texts";
import { leagueTexts } from "../../lib/league/texts";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { playedCup } from "../cup/played";
import { groupOf, myLeague } from "../league/answers";
import { fakeConnection } from "../live/fakeServer";

/** The panel under the table of points, at both tables, as a player reads it. */

const panel = (): HTMLElement => screen.getByRole("complementary");
const counts = (): (string | null)[] => within(panel()).queryAllByRole("listitem").filter((item) => item.closest("ul") !== null).map((item) => item.textContent);
const names = (): (string | null)[] => within(panel()).queryAllByRole("listitem").filter((item) => item.closest("ol") !== null).map((item) => item.querySelector(".aroundName")!.textContent);
const marks = (): (string | undefined)[] => [...panel().querySelectorAll<HTMLElement>(".aroundRounds i")].map((mark) => mark.dataset.shade);

afterEach(cleanup);

describe("around a table of the cup", () => {
  const liveOf = (done: number): LiveState => ({ ...EMPTY_LIVE, stages: { 0: { v: 1, data: playedCup({ field: 160, drawn: 1, done }).topics[0]! } } });
  const drawn = (more: Partial<AroundCupProps>) => <AroundCup live={liveOf(9)} at={{ cupId: "cup-2026-W53", stage: 0 }} round={4} rounds={7} isTurn={false} locale="en" t={cupTexts("en")} {...more} />;

  it("has the round, a mark for each round, and the tables", () => {
    render(drawn({}));
    expect(within(panel()).getByText("Round 4 of 7")).toBeTruthy();
    expect(marks()).toEqual(["half", "half", "half", "full", "empty", "empty", "empty"]);
    expect(counts()).toEqual(["31 Playing", "9 Finished", "0 Waiting"]);
    expect(panel().querySelectorAll(".aroundBar i"), "nothing waits, so nothing is drawn of it").toHaveLength(2);
  });

  it("leaves no hole where nobody is told who plays best, nor before anything is told", () => {
    const { rerender } = render(drawn({}));
    expect(within(panel()).queryByText("Best play")).toBeNull();
    rerender(drawn({ live: null }));
    expect(within(panel()).queryAllByRole("heading")).toEqual([]);
    expect(within(panel()).getByText("Round 4 of 7")).toBeTruthy();
  });

  it("does not move while the player has to find a tile", () => {
    const { rerender } = render(drawn({ live: null, isTurn: true }));
    rerender(drawn({ isTurn: true }));
    expect(counts()[1], "what comes first is shown").toBe("9 Finished");
    rerender(drawn({ live: liveOf(10), isTurn: true }));
    expect(counts()[1]).toBe("9 Finished");
    rerender(drawn({ live: liveOf(11), isTurn: false }));
    expect(counts()[1]).toBe("11 Finished");
  });
});

describe("around the league's table", () => {
  let group: league.LeagueGroupTable;
  let asked: number;
  let visits = 0;
  beforeEach(() => {
    [group, asked] = [groupOf(23), 0];
    vi.stubGlobal("fetch", async (address: string) => {
      const isGroup = new URL(address).pathname === "/league/group";
      if (isGroup) asked += 1;
      return Response.json(isGroup ? group : myLeague());
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  async function open() {
    const { connection } = fakeConnection();
    const token = `around ${(visits += 1)}`;
    const drawn = (round: number, isViewerTurn: boolean) => (
      <LiveConnectionProvider connection={connection} token="t">
        <AroundLeague token={token} table={{ currentRound: round, totalRounds: 7, viewerSeat: { totalScore: -25 } as never, isViewerTurn }} locale="en" t={leagueTexts("en")} />
      </LiveConnectionProvider>
    );
    const { rerender } = render(drawn(4, false));
    await act(async () => undefined);
    return async (round: number, isViewerTurn: boolean) => act(async () => rerender(drawn(round, isViewerTurn)));
  }

  it("has the round, the points of the day, the group and the first three of the week", async () => {
    await open();
    expect(within(panel()).getByText("Round 4 of 7")).toBeTruthy();
    expect(within(panel()).getByText("Points today").textContent).toMatch(/^Points today [-−]25$/u);
    expect(counts()).toEqual(["19 Played", "3 Not played"]);
    expect(names()).toEqual(["NoraBlanc", "Long_Name_Of_20_Char", "TileWhisperer"]);
  });

  it("before the own game is over has no name and no points of anybody's day", async () => {
    // Even if a server told them too early, the panel would have nothing of today but how many.
    group = { ...group, rows: group.rows.map((row) => (row.kind === "person" && !row.isMe ? { ...row, today: { state: "counted", points: 77 }, points: row.points + 77 } : row)) };
    await open();
    expect(names()).toEqual(["NoraBlanc", "Long_Name_Of_20_Char", "TileWhisperer"]);
    expect([...panel().querySelectorAll(".aroundPoints")].map((points) => points.textContent)).toEqual(["521", "505", "489"]);
    expect(panel().textContent).not.toContain("77");
  });

  it("asks anew with each round, and shows it once the player's turn is over", async () => {
    const go = await open();
    expect(asked).toBe(1);
    group = { ...group, rows: group.rows.map((row) => (row.kind === "person" && !row.isMe ? { ...row, today: { state: "hidden" } } : row)) };
    await go(4, true);
    expect(asked).toBe(1);
    await go(5, true);
    expect(asked).toBe(2);
    expect(counts()).toEqual(["19 Played", "3 Not played"]);
    await go(5, false);
    expect(counts()).toEqual(["22 Played", "0 Not played"]);
  });
});
