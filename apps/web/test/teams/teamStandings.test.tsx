// @vitest-environment happy-dom
import { TEAM_CONFIG, type TeamTable } from "@domino-poker/shared";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LeaderboardDialog } from "../../components/LeaderboardDialog";
import { analystTexts } from "../../lib/analyst/texts";
import { getAppStrings } from "../../lib/i18n";
import { LAUREL } from "../../lib/league/leaguePictures";
import { TEAMS_NAME } from "../../lib/teams/brand";
import { teamTexts } from "../../lib/teams/texts";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { thisWeek } from "../analyst/week";
import { tableOf, teamsOf, type TableRow } from "./table";

/** The tab Teams of the leaderboard, as a player sees it. */

const t = teamTexts("en");
const labels = getAppStrings("en");
const play = vi.fn();
type Answer = TeamTable | { readonly status: number; readonly error?: string } | object;
/** What the server says of the teams, and who has asked it. */
const server = { teams: tableOf([]) as Answer, analyst: thisWeek() as Answer, tokens: [] as (string | null)[] };

const said = (answer: Answer): Response => ("status" in answer ? Response.json({ error: "error" in answer ? answer.error : "whatever" }, { status: answer.status }) : Response.json(answer));

beforeEach(() => {
  Object.assign(server, { teams: tableOf([]), analyst: thisWeek(), tokens: [] });
  play.mockReset();
  localStorage.clear();
  vi.stubGlobal("fetch", async (address: string, init: RequestInit = {}) => {
    const { pathname } = new URL(address);
    if (pathname === "/teams/table") {
      server.tokens.push(new Headers(init.headers).get("authorization"));
      return said(server.teams);
    }
    if (pathname === "/review/week") return said(server.analyst);
    return Response.json({ entries: [], me: { status: "anonymous" }, minGames: 10 });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** `token`: `null` is a guest. */
const openLeaderboard = (token: string | null = "own-token") => render(<LeaderboardDialog audio={{ play } as unknown as AudioSettings} labels={labels} getToken={() => token ?? undefined} onClose={vi.fn()} />);

async function openTeams(teams: Answer, token?: string | null): Promise<HTMLElement> {
  server.teams = teams;
  openLeaderboard(token);
  fireEvent.click(await screen.findByRole("tab", { name: TEAMS_NAME }));
  return screen.getByRole("tabpanel", { name: TEAMS_NAME });
}
const tableIn = (panel: HTMLElement) => within(panel).findByRole("table", { name: TEAMS_NAME });
/** The rows under the head. */
const rowsIn = (table: HTMLElement) => within(table).getAllByRole("row").slice(1);
const rowsWithoutHead = (table: HTMLElement) => within(table).getAllByRole("row");
const cellsOf = (row: HTMLElement) => within(row).getAllByRole("cell").map((cell) => cell.textContent).filter((text) => text !== "");
const wearsLaurel = (row: HTMLElement): boolean => row.querySelector(`img[src="${LAUREL}"]`) !== null;
const crestIn = (row: HTMLElement) => [...row.querySelectorAll("img")].map((picture) => picture.getAttribute("src")!).find((src) => src.includes("/teams/crest/"))!;

describe("the tab Teams", () => {
  it("shows place, crest, name, tag, level, members and rating, and says what the rating is", async () => {
    const panel = await openTeams(tableOf(teamsOf(2)));
    const table = await tableIn(panel);
    expect(within(table).getAllByRole("columnheader").map((head) => head.textContent)).toEqual(["#", "", t("team"), t("members"), t("rating")]);
    expect(rowsIn(table).map(cellsOf)).toEqual([["1", "Night Owls [TA]Level 24", "10", "1,240"], ["2", "Foxes [TB]Level 23", "9", "1,233"]]);
    expect(rowsIn(table).map(crestIn)).toEqual([expect.stringContaining("/teams/crest/3-7-12-4-11-2-v1?"), expect.stringContaining("/teams/crest/1-2-11-7-9-1-v1?")]);
    expect(within(panel).getByText(t("tableAbout"))).toBeTruthy();
    expect(play).toHaveBeenCalledWith("uiClick");
  });

  it("puts a laurel on the crests of the first three of Monday, wherever they stand now, and on no other", async () => {
    const ranks = [4, 2, null, 1, 3];
    const table = await tableIn(await openTeams(tableOf(teamsOf(5).map((team, nth) => ({ ...team, rank: ranks[nth]! })))));
    expect(rowsIn(table).map(wearsLaurel)).toEqual([false, true, false, true, true]);
  });

  it("leaves no second laurel on a crest that has one of its own", async () => {
    const own = "1-1-1-1-2-6-v1";
    const [first, , , fourth] = teamsOf(4);
    const table = await tableIn(await openTeams(tableOf([{ ...first!, crest: own }, { ...fourth!, crest: own }])));
    expect(rowsIn(table).map((row) => [wearsLaurel(row), new URL(crestIn(row), "http://x").pathname])).toEqual([[true, "/teams/crest/1-1-1-1-2-1-v1"], [false, `/teams/crest/${own}`]]);
  });

  it("marks the own team in the list, and shows it under the list when it is further down", async () => {
    const teams = teamsOf(3);
    const panel = await openTeams(tableOf(teams, { ...teams[1]!, place: 2 }));
    await tableIn(panel);
    expect([...panel.querySelectorAll("[aria-current]")].map((row) => row.textContent)).toEqual([expect.stringContaining("Foxes")]);
    expect(within(panel).queryByRole("table", { name: labels.leaderboardYourPosition })).toBeNull();
    expect(server.tokens).toEqual(["Bearer own-token"]);
    cleanup();

    const below = await openTeams(tableOf(teams, { ...teamsOf(5)[4]!, place: 1_140 }));
    const [row] = rowsWithoutHead(await within(below).findByRole("table", { name: labels.leaderboardYourPosition }));
    expect(cellsOf(row!)).toEqual(["1,140", "Ravens [TE]Level 20", "6", "1,212"]);
    expect(below.querySelectorAll("[aria-current]")).toHaveLength(1);
  });

  it("shows a team that is not in the table without a place and a rating", async () => {
    const panel = await openTeams(tableOf(teamsOf(3), { ...teamsOf(5)[4]!, members: 2, place: null, rating: null, rank: null }));
    const [row] = rowsWithoutHead(await within(panel).findByRole("table", { name: labels.leaderboardYourPosition }));
    expect(cellsOf(row!)).toEqual(["–", "Ravens [TE]Level 20", "2", "–"]);
  });

  it("asks a guest to log in, and says nothing under the list to who has no team", async () => {
    const panel = await openTeams(tableOf(teamsOf(3)), null);
    expect(await within(panel).findByText(labels.leaderboardAnonymous)).toBeTruthy();
    expect(server.tokens).toEqual([null]);
    cleanup();

    const without = await openTeams(tableOf(teamsOf(3)));
    await tableIn(without);
    expect(without.querySelector(".leaderboardSelf")).toBeNull();
  });

  it("says that no team had members enough on Monday: teams are counted as they were then, and one may have more today", async () => {
    const panel = await openTeams(tableOf([]));
    expect(await within(panel).findByText(`No team had ${TEAM_CONFIG.rankedMembers} members on Monday`)).toBeTruthy();
    expect(within(panel).queryByRole("table")).toBeNull();
  });

  it.each([{ status: 500 }, { status: 429 }, { status: 503, error: "whatever" }])("says that the table did not come, and asks again (%o)", async (answer) => {
    const panel = await openTeams(answer);
    expect(await within(panel).findByText(labels.leaderboardError)).toBeTruthy();
    server.teams = tableOf(teamsOf(1));
    fireEvent.click(within(panel).getByRole("button", { name: labels.leaderboardRetry }));
    expect(rowsIn(await tableIn(panel))).toHaveLength(1);
  });

  const { rating: _rating, rank: _rank, ...older } = teamsOf(1)[0]!;
  it.each([
    ["one that lets no guest see it", { status: 401 }],
    ["one that has none", { status: 404 }],
    ["one on which Teams is switched off", { status: 503, error: "switched_off" }],
    ["one of the release before", { teams: [older] }],
    ["one of the release before, without teams", { teams: [] }]
  ])("is not there with a server that has no such table: %s", async (_which, answer) => {
    server.teams = answer;
    openLeaderboard();
    await screen.findByRole("tab", { name: analystTexts("en")("tabAnalyst") });
    await waitFor(() => expect(screen.queryByRole("tab", { name: TEAMS_NAME })).toBeNull());
    expect(screen.getAllByRole("tab")).toHaveLength(2);
  });

  it("is there without the Analyst's table too, and the arrow keys go round all tabs", async () => {
    await openTeams(tableOf(teamsOf(1)));
    const names = () => screen.getAllByRole("tab").map((tab) => tab.textContent);
    expect(names()).toEqual(["Players", "Analyst", "Teams"]);
    const [players, analyst, teams] = screen.getAllByRole("tab");
    fireEvent.keyDown(teams!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(players);
    fireEvent.keyDown(players!, { key: "End" });
    expect(document.activeElement).toBe(teams);
    fireEvent.keyDown(teams!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(analyst);
    cleanup();

    server.analyst = { status: 404 };
    await tableIn(await openTeams(tableOf(teamsOf(1))));
    expect(names()).toEqual(["Players", "Teams"]);
  });

  it("has the rules of the rating behind the question mark", async () => {
    await tableIn(await openTeams(tableOf(teamsOf(1))));
    expect(screen.queryByRole("dialog", { name: t("rating") })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("rating") }));
    const rules = await screen.findByRole("dialog", { name: t("rating") });
    expect(rules.textContent).toContain("on Monday at 00:00 UTC");
    expect(rules.textContent).toContain("at least 3 members");
    expect(screen.queryByText(/keeps the ranking fair/i)).toBeNull();
  });
});


describe("the leaderboard on a bad line", () => {
  const lost = (): never => {
    throw new Error("offline");
  };
  /** Opens the window as a page does that has loaded none of its parts yet. */
  async function openAnew(): Promise<void> {
    const { LeaderboardDialog: Anew } = await import("../../components/LeaderboardDialog");
    render(<Anew audio={{ play } as unknown as AudioSettings} labels={labels} getToken={() => "own-token"} onClose={vi.fn()} />);
  }
  beforeEach(() => vi.resetModules());
  afterEach(() => {
    vi.doUnmock("../../components/teams/TeamStandings");
    vi.doUnmock("../../lib/analyst/texts");
  });

  it("says so when the code of the table did not come, and asks for it again", async () => {
    server.teams = tableOf(teamsOf(2));
    vi.doMock("../../components/teams/TeamStandings", lost);
    await openAnew();
    fireEvent.click(await screen.findByRole("tab", { name: TEAMS_NAME }));
    expect(await screen.findByText(labels.leaderboardError)).toBeTruthy();
    vi.doUnmock("../../components/teams/TeamStandings");
    fireEvent.click(screen.getByRole("button", { name: labels.leaderboardRetry }));
    expect(rowsIn(await screen.findByRole("table", { name: TEAMS_NAME }))).toHaveLength(2);
    // The table itself had come.
    expect(server.tokens).toHaveLength(1);
  });

  it("keeps no empty place for the tabs when their words did not come", async () => {
    vi.doMock("../../lib/analyst/texts", lost);
    await openAnew();
    expect(document.querySelector(".uiTabs")).not.toBeNull();
    await waitFor(() => expect(document.querySelector(".uiTabs")).toBeNull());
  });
});

describe("a team that has moved since the player last looked", () => {
  interface Move {
    readonly team: string;
    readonly from: unknown;
    readonly lasts: unknown;
  }
  let moves: Move[];
  const ROW = 50;

  beforeEach(() => {
    moves = [];
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(ROW);
    Element.prototype.animate = function (this: HTMLElement, frames: Keyframe[], { duration }: KeyframeAnimationOptions) {
      moves.push({ team: this.dataset.team!, from: frames[0]!.transform, lasts: duration });
      return { cancel: () => undefined } as Animation;
    } as typeof Element.prototype.animate;
  });

  const look = async (teams: readonly TableRow[]) => {
    cleanup();
    moves = [];
    await tableIn(await openTeams(tableOf(teams)));
    return moves;
  };
  const [one, two, three, four] = teamsOf(4) as [TableRow, TableRow, TableRow, TableRow];

  it("goes in 320 ms from where it stood to where it stands; the others and new ones are simply there", async () => {
    expect(await look([one, two, three])).toEqual([]);
    expect(await look([three, two, one, four])).toEqual([
      { team: three.teamId, from: `translateY(${2 * ROW}px)`, lasts: 320 },
      { team: one.teamId, from: `translateY(${-2 * ROW}px)`, lasts: 320 }
    ]);
    expect(await look([three, two, one, four])).toEqual([]);
  });

  it("is simply there for who wants less motion", async () => {
    await look([one, two]);
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
    expect(await look([two, one])).toEqual([]);
  });
});
