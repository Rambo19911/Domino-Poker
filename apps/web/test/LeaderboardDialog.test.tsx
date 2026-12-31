// @vitest-environment happy-dom
import type { AnalystWeek, LeaderboardResponse } from "@domino-poker/shared";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LeaderboardDialog } from "../components/LeaderboardDialog";
import { badgeAssetPath } from "../lib/leaderboard/badgeAsset";
import { analystTexts } from "../lib/analyst/texts";
import { apiLeaderboard, type AuthResult } from "../lib/auth/authApi";
import { de } from "../lib/locales/de";
import { en } from "../lib/locales/en";
import type { AudioSettings } from "../lib/useAudioSettings";
import { lastWeek, rowsOf, thisWeek } from "./analyst/week";
import { PUBLIC_KEY } from "./publicKey";

vi.mock("../lib/auth/authApi", async (importActual) => {
  const actual = await importActual<typeof import("../lib/auth/authApi")>();
  return { ...actual, apiLeaderboard: vi.fn() };
});

const audio = { play: vi.fn() } as unknown as AudioSettings;

function entry(rank: number, username: string, wins: number, losses: number) {
  const games = wins + losses;
  return {
    rank,
    publicKey: PUBLIC_KEY,
    username,
    avatar: "avatar-01",
    wins,
    losses,
    gamesPlayed: games,
    winRate: games > 0 ? wins / games : 0,
    language: "en" as const
  };
}

function resolve(data: LeaderboardResponse): void {
  vi.mocked(apiLeaderboard).mockResolvedValue({ ok: true, data } as AuthResult<LeaderboardResponse>);
}

function renderDialog() {
  return render(
    <LeaderboardDialog audio={audio} labels={en} getToken={() => undefined} onClose={vi.fn()} />
  );
}

// A test that is not about the Analyst has no server for it.
beforeEach(() => vi.stubGlobal("fetch", () => Promise.reject(new Error("no server"))));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("LeaderboardDialog", () => {
  it("renders ranked entries with nickname, win rate, language and a truncatable name title", async () => {
    resolve({
      entries: [entry(1, "Alice", 9, 1), entry(2, "BobWithAVeryLongNickname", 6, 4)],
      me: { status: "anonymous" },
      minGames: 10
    });
    renderDialog();

    expect(await screen.findByText("Alice")).toBeTruthy();
    // Win rate rendered as a percentage.
    expect(screen.getByText("90%")).toBeTruthy();
    // Long nickname keeps its full value in the DOM (CSS truncates) via title attribute.
    const longName = screen.getByText("BobWithAVeryLongNickname");
    expect(longName.getAttribute("title")).toBe("BobWithAVeryLongNickname");
  });

  it("rings a picture in the colour of the frame its player wears; a look it does not know is no look", async () => {
    const looks = [{ frame: "frame.gold-casino" }, { frame: "../../evil" }, "frame.gold-casino", undefined];
    const entries = looks.map((loadout, index) => ({ ...entry(index + 1, `P${index}`, 9, 1), loadout }));
    resolve({ entries, me: { status: "anonymous" }, minGames: 10 } as LeaderboardResponse);
    renderDialog();
    await screen.findByText("P0");
    expect([...document.querySelectorAll<HTMLElement>(".lbAvatarImg")].map((picture) => picture.style.borderColor)).toEqual(["#e5b949", "", "", ""]);
  });

  it("marks a name with the stripe of the nameplate its player wears, and shows no title", async () => {
    const looks = [{ plate: "plate.gold", title: "title.night-owl" }, { plate: "../../evil" }, undefined];
    const entries = looks.map((loadout, index) => ({ ...entry(index + 1, `P${index}`, 9, 1), loadout }));
    resolve({ entries, me: { status: "anonymous" }, minGames: 10 } as LeaderboardResponse);
    renderDialog();
    await screen.findByText("P0");
    const names = [...document.querySelectorAll<HTMLElement>(".lbName[title]")];
    expect(names.map((name) => [name.textContent, name.dataset.plate])).toEqual([["P0", "gold"], ["P1", undefined], ["P2", undefined]]);
  });

  it("shows the 'not ranked yet' panel with the threshold and the player's game count", async () => {
    resolve({
      entries: [entry(1, "Alice", 9, 1)],
      me: { status: "unranked", gamesPlayed: 4 },
      minGames: 10
    });
    renderDialog();

    await screen.findByText("Alice");
    expect(screen.getByText(en.leaderboardNotRanked)).toBeTruthy();
    // {min}/{games} interpolated from the response.
    expect(screen.getByText(/at least 10 games/i)).toBeTruthy();
    expect(screen.getByText(/you have 4/i)).toBeTruthy();
  });

  it("marks the viewer's row in the list, and shows it under the list when it is further down", async () => {
    const [alice, bob] = [entry(1, "Alice", 9, 1), entry(2, "Bob", 6, 4)];
    resolve({ entries: [alice, bob], me: { status: "ranked", entry: bob }, minGames: 10 });
    const { unmount } = renderDialog();
    expect((await screen.findByText("Bob")).closest(".self")).toBeTruthy();
    expect(screen.getByText("Alice").closest(".self")).toBeNull();
    expect(screen.queryByRole("table", { name: en.leaderboardYourPosition })).toBeNull();
    unmount();

    resolve({ entries: [alice, bob], me: { status: "ranked", entry: entry(140, "Marta", 5, 5) }, minGames: 10 });
    renderDialog();
    expect((await screen.findByRole("table", { name: en.leaderboardYourPosition })).textContent).toContain("140Marta");
  });

  it("still shows the self panel when the leaderboard is empty (unranked viewer)", async () => {
    resolve({ entries: [], me: { status: "unranked", gamesPlayed: 2 }, minGames: 10 });
    renderDialog();

    expect(await screen.findByText(en.leaderboardEmpty)).toBeTruthy();
    expect(screen.getByText(en.leaderboardNotRanked)).toBeTruthy();
    expect(screen.getByText(/you have 2/i)).toBeTruthy();
  });

  it("renders an error state with a retry control", async () => {
    vi.mocked(apiLeaderboard).mockResolvedValue({ ok: false, status: 500, error: "request_failed" });
    renderDialog();

    expect(await screen.findByText(en.leaderboardError)).toBeTruthy();
    expect(screen.getByRole("button", { name: en.leaderboardRetry })).toBeTruthy();
  });

  it("prompts an anonymous viewer to log in", async () => {
    resolve({ entries: [entry(1, "Alice", 9, 1)], me: { status: "anonymous" }, minGames: 10 });
    renderDialog();

    await screen.findByText("Alice");
    expect(screen.getByText(en.leaderboardAnonymous)).toBeTruthy();
  });

  it("toggles the min-games info note from the '?' control", async () => {
    resolve({ entries: [entry(1, "Alice", 9, 1)], me: { status: "anonymous" }, minGames: 10 });
    renderDialog();

    await screen.findByText("Alice");
    expect(screen.queryByText(/keeps the ranking fair/i)).toBeNull();
    screen.getByRole("button", { name: en.leaderboardInfoLabel }).click();
    await waitFor(() => expect(screen.getByText(/keeps the ranking fair/i)).toBeTruthy());
  });
});

describe("the tab Analyst", () => {
  const t = analystTexts("en");
  type Answer = AnalystWeek | { readonly status: number };

  /** A server that says this of the week it chooses, or of the one it is asked for; each path that was asked is told. */
  function server(answers: { readonly own: Answer; readonly this?: Answer; readonly last?: Answer }) {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (address: string) => {
      const { pathname, search, searchParams } = new URL(address);
      if (pathname !== "/review/week") return new Response("{}", { status: 404 });
      asked.push(pathname + search);
      const answer = answers[(searchParams.get("of") as "this" | "last" | null) ?? "own"]!;
      return "status" in answer ? new Response("{}", { status: answer.status }) : Response.json(answer);
    });
    return { asked, answers: answers as { own: Answer; this?: Answer; last?: Answer } };
  }

  async function openAnalyst(labels: typeof en | typeof de = en) {
    resolve({ entries: [entry(1, "Alice", 9, 1)], me: { status: "anonymous" }, minGames: 10 });
    render(<LeaderboardDialog audio={audio} labels={labels} getToken={() => "token"} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("tab", { name: t("tabAnalyst") }));
    return screen.getByRole("tabpanel", { name: t("tabAnalyst") });
  }

  /** What stands in each row under the head. */
  const rows = (table: HTMLElement) => within(table).getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent).filter((text) => text !== ""));
  const medalsIn = (part: HTMLElement) => [...part.querySelectorAll("img")].map((picture) => picture.getAttribute("src")).filter((src) => src?.includes("Badges"));
  const METALS = (["rank_3", "rank_12", "rank_21"] as const).map(badgeAssetPath);

  it("shows place, player, points lost a round and rounds, and says what the number means and when the week ends", async () => {
    server({ own: thisWeek({ top: rowsOf(2) }) });
    const panel = await openAnalyst();
    const table = await within(panel).findByRole("table");
    expect(within(table).getAllByRole("columnheader").map((head) => head.textContent)).toEqual(["#", "", en.leaderboardColPlayer, t("lost"), t("rounds")]);
    expect(rows(table)).toEqual([["1", "Marta", "3.0", "140"], ["2", "Long_Name_Of_20_Char", "3.2", "139"]]);
    expect(panel.textContent).toContain("Points lost a round. The week ends in 4d 12:00:00.");
    expect(within(panel).queryByText(t("counting"))).toBeNull();
    // Nobody of last week is honoured yet.
    expect(within(panel).queryByRole("list")).toBeNull();
  });

  it("writes the number in the way of the language", async () => {
    server({ own: thisWeek({ top: rowsOf(1) }) });
    const panel = await openAnalyst(de);
    expect(rows(await within(panel).findByRole("table"))).toEqual([["1", "Marta", "3,0", "140"]]);
  });

  it("tells who has 12 rounds that it is 12 of 35", async () => {
    server({ own: thisWeek({ me: { status: "short", rounds: 12 } }) });
    expect(await within(await openAnalyst()).findByText("12 of 35 rounds")).toBeTruthy();
  });

  it("opens on last week when the server does, with its first three in gold, silver and bronze, and goes to this week and back", async () => {
    const { asked } = server({ own: lastWeek({ top: rowsOf(4) }), this: thisWeek({ top: [], winners: rowsOf(3) }), last: lastWeek({ top: rowsOf(4) }) });
    const panel = await openAnalyst();
    expect(await within(panel).findByText(t("aboutLast"))).toBeTruthy();
    expect(medalsIn(within(panel).getByRole("table"))).toEqual(METALS);
    expect(within(panel).queryByText(t("counting"))).toBeNull();
    expect(asked).toEqual(["/review/week"]);

    fireEvent.click(within(panel).getByRole("button", { name: t("thisWeek") }));
    expect(await within(panel).findByText(t("tableEmpty", { need: 35 }))).toBeTruthy();
    const winners = within(panel).getByRole("list", { name: t("lastWeek") });
    expect(within(winners).getAllByRole("listitem").map((one) => one.textContent)).toEqual(["Marta", "Long_Name_Of_20_Char", "Aleks77"]);
    expect(medalsIn(winners)).toEqual(METALS);

    fireEvent.click(within(panel).getByRole("button", { name: t("lastWeek") }));
    expect(await within(panel).findByText(t("aboutLast"))).toBeTruthy();
    expect(within(panel).queryByRole("list", { name: t("lastWeek") })).toBeNull();
    expect(asked).toEqual(["/review/week", "/review/week?of=this", "/review/week?of=last"]);
  });

  it("has no medals in the table of a week that goes on", async () => {
    server({ own: thisWeek({ winners: rowsOf(3) }) });
    expect(medalsIn(await within(await openAnalyst()).findByRole("table"))).toEqual([]);
  });

  it("gives nobody a medal while last week is being counted, and says so", async () => {
    server({ own: lastWeek({ isFinal: false, winners: [] }) });
    const panel = await openAnalyst();
    expect(await within(panel).findByText(t("counting"))).toBeTruthy();
    expect(medalsIn(panel)).toEqual([]);
  });

  it("says that the ranking is paused, in either week", async () => {
    server({ own: lastWeek({ isFinal: false, winners: [], isPaused: true }), this: thisWeek({ isPaused: true }) });
    const panel = await openAnalyst();
    expect(await within(panel).findByText(t("paused"))).toBeTruthy();
    expect(within(panel).queryByText(t("counting"))).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: t("thisWeek") }));
    await within(panel).findByRole("button", { name: t("lastWeek") });
    expect(within(panel).getByText(t("paused"))).toBeTruthy();
  });

  it("marks the own row in the list, and shows it under the list when it is not in it", async () => {
    const top = rowsOf(3);
    server({ own: thisWeek({ top, me: { status: "listed", row: top[1]! } }), last: lastWeek({ top, me: { status: "listed", row: { ...rowsOf(5)[4]!, place: 140 } } }) });
    const panel = await openAnalyst();
    await waitFor(() => expect(panel.querySelectorAll("[aria-current]")).toHaveLength(1));
    expect(panel.querySelector("[aria-current]")!.textContent).toContain("Long_Name_Of_20_Char");
    expect(within(panel).queryByRole("table", { name: en.leaderboardYourPosition })).toBeNull();

    fireEvent.click(within(panel).getByRole("button", { name: t("lastWeek") }));
    const under = await within(panel).findByRole("table", { name: en.leaderboardYourPosition });
    expect(under.textContent).toContain("140NoraBlanc3.7136");
    expect(panel.querySelectorAll("[aria-current]")).toHaveLength(1);
  });

  it("asks a guest to log in", async () => {
    server({ own: thisWeek() });
    expect(await within(await openAnalyst()).findByText(en.leaderboardAnonymous)).toBeTruthy();
  });

  it.each([{ status: 500 }, { status: 429 }, { shown: "this" } as unknown as AnalystWeek])("says that the table did not come, and asks again (%o)", async (answer) => {
    const { answers } = server({ own: answer });
    const panel = await openAnalyst();
    expect(await within(panel).findByText(en.leaderboardError)).toBeTruthy();
    answers.own = thisWeek();
    fireEvent.click(within(panel).getByRole("button", { name: en.leaderboardRetry }));
    expect(within(panel).getByText(en.leaderboardLoading)).toBeTruthy();
    expect(await within(panel).findByRole("table")).toBeTruthy();
    expect(within(panel).queryByText(en.leaderboardError)).toBeNull();
  });

  it("asks again for the week that did not come, and goes back to the players when the table is no more", async () => {
    const { asked, answers } = server({ own: thisWeek(), last: { status: 500 } });
    const panel = await openAnalyst();
    fireEvent.click(await within(panel).findByRole("button", { name: t("lastWeek") }));
    const retry = await within(panel).findByRole("button", { name: en.leaderboardRetry });
    answers.last = { status: 404 };
    fireEvent.click(retry);
    expect(await screen.findByText("Alice")).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(asked).toEqual(["/review/week", "/review/week?of=last", "/review/week?of=last"]);
  });

  it.each([401, 404])("is not there with a server that has no such table (%i)", async (status) => {
    server({ own: { status } });
    resolve({ entries: [entry(1, "Alice", 9, 1)], me: { status: "anonymous" }, minGames: 10 });
    renderDialog();
    expect(await screen.findByText("Alice")).toBeTruthy();
    await waitFor(() => expect(document.querySelector(".uiTabs")).toBeNull());
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("goes between the tabs with the arrow keys", async () => {
    server({ own: thisWeek() });
    await openAnalyst();
    const [players, analyst] = screen.getAllByRole("tab");
    fireEvent.keyDown(analyst!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(players);
    expect(within(screen.getByRole("tabpanel", { name: t("tabPlayers") })).getByText("Alice")).toBeTruthy();
    fireEvent.keyDown(players!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(analyst);
    expect(within(screen.getByRole("tabpanel", { name: t("tabAnalyst") })).getByText("Marta")).toBeTruthy();
  });

  it("has its own rules behind the question mark", async () => {
    server({ own: thisWeek() });
    await openAnalyst();
    fireEvent.click(screen.getByRole("button", { name: t("rules") }));
    const rules = await screen.findByRole("dialog", { name: t("rules") });
    for (const text of [t("rulesRanking"), t("rulesPlace", { need: 35 }), t("rulesWeek", { clock: "00:00" })]) expect(within(rules).getByText(text)).toBeTruthy();
    expect(screen.queryByText(/keeps the ranking fair/i)).toBeNull();
  });
});
