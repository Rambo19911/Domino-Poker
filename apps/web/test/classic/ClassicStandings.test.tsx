// @vitest-environment happy-dom
import { classic } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClassicLeaderboardDialog, type BoardViewer } from "../../components/classic/ClassicLeaderboardDialog";
import { ClassicStatsSection } from "../../components/classic/ClassicStatsSection";
import { classicTexts } from "../../lib/classic/texts";
import { fivesTexts } from "../../lib/fives/texts";
import { getAppStrings } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { PUBLIC_KEY } from "../publicKey";

/**
 * Classic Domino's leaderboard and a person's Classic statistics, as a player
 * opens and reads them, and All Fives' beside them in a build that has it. The
 * server is played by the test over `fetch`.
 */

const build = vi.hoisted(() => ({ fives: false }));
vi.mock("../../lib/fives/fivesSwitch", () => ({
  get FIVES_ON() {
    return build.fives;
  }
}));

const t = getAppStrings("en");
const ct = classicTexts("en");
const ft = fivesTexts("en");
const MIN = classic.CLASSIC_LEADERBOARD_MIN_GAMES;
const audio = { play: vi.fn() } as unknown as AudioSettings;

const anna = { rank: 1, publicKey: null, displayName: "Anna", avatar: "avatar-03", games: 12, wins: 9, winRate: 0.75 };
const ben = { rank: 2, publicKey: PUBLIC_KEY, displayName: "Ben", avatar: `custom:${PUBLIC_KEY}:7`, games: 11, wins: 2, winRate: 2 / 11 };
const benStats = { games: 14, wins: 5, winRate: 5 / 14, points: 2310, roundsWon: 41, places: [5, 4, 2, 1], rated: { games: 6, wins: 3 } };

type Answer = { readonly status: number; readonly body: unknown };

/** A server that answers each path as told, at once or when the test lets it; a path it was not told is a 404. `asked`: each path, and the sign-in it was asked with. */
function server(routes: Record<string, Answer | Promise<Answer>>) {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const { pathname, search } = new URL(String(url));
      const path = `${pathname}${search}`;
      const token = new Headers(init?.headers).get("authorization");
      asked.push(token === null ? path : `${path} ${token}`);
      const answer = (await routes[path]) ?? { status: 404, body: { error: "not_found" } };
      return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } });
    })
  );
  return { asked, routes };
}

const getToken = () => "token-of-ben";
const BEN = { id: "u-ben", name: "Ben", getToken };
const ok = (body: unknown): Answer => ({ status: 200, body });
const FAILED: Answer = { status: 500, body: {} };

/** An answer that comes when the test says so. */
function later() {
  let send: (answer: Answer) => void = () => undefined;
  const answer = new Promise<Answer>((resolve) => {
    send = resolve;
  });
  return { answer, send };
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function openBoard(viewer: BoardViewer | null = null) {
  const onClose = vi.fn();
  render(<ClassicLeaderboardDialog audio={audio} labels={t} locale="en" viewer={viewer} onClose={onClose} />);
  await settle();
  return { onClose, dialog: screen.getByRole("dialog", { name: ct("lbTitle") }) };
}

async function turnTo(game: string): Promise<void> {
  fireEvent.click(screen.getByRole("tab", { name: game }));
  await settle();
}

const picked = (): string[] => screen.getAllByRole("tab").map((tab) => `${tab.textContent}: ${tab.getAttribute("aria-selected")}`);

const rows = (dialog: HTMLElement): string[][] =>
  within(dialog)
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent ?? ""));

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});

afterEach(() => {
  cleanup();
  build.fives = false;
  vi.unstubAllGlobals();
});

describe("Classic Domino's leaderboard", () => {
  it("rings a picture in the colour of the frame its player wears, and no other", async () => {
    server({ "/classic/leaderboard": ok([{ ...anna, loadout: { frame: "frame.gold-casino" } }, { ...ben, loadout: { frame: "frame.of-tomorrow" } }]) });
    const { dialog } = await openBoard();
    expect([...dialog.querySelectorAll<HTMLElement>(".lbAvatarImg")].map((picture) => picture.style.borderColor)).toEqual(["#e5b949", ""]);
  });

  it("marks a name with the stripe of the nameplate its player wears", async () => {
    server({ "/classic/leaderboard": ok([{ ...anna, loadout: { plate: "plate.emerald" } }, { ...ben, loadout: { plate: "plate.of-tomorrow" } }]) });
    const { dialog } = await openBoard();
    expect([...dialog.querySelectorAll<HTMLElement>(".lbName[title]")].map((name) => name.dataset.plate)).toEqual(["emerald", undefined]);
  });

  it("says why an empty table is empty, and how to get onto it", async () => {
    server({ "/classic/leaderboard": ok([]) });
    const { dialog } = await openBoard();
    expect(within(dialog).getByText(ct("lbRule", { min: MIN }))).toBeTruthy();
    expect(within(dialog).getByText(ct("lbEmpty"))).toBeTruthy();
    expect(within(dialog).queryByRole("table")).toBeNull();
  });

  it("lists the players best first: place, name, rated wins, rated games, rating", async () => {
    server({ "/classic/leaderboard": ok([anna, ben]) });
    const { dialog } = await openBoard();
    expect(within(dialog).getByText(ct("lbRule", { min: MIN }))).toBeTruthy();
    expect(rows(dialog)).toEqual([
      ["1", "", "Anna", "9", "12", "75%"],
      ["2", "", "Ben", "2", "11", "18%"]
    ]);
    expect(within(dialog).getAllByRole("columnheader").map((head) => head.getAttribute("aria-label") ?? head.textContent)).toEqual([
      "#",
      "",
      t.leaderboardColPlayer,
      t.leaderboardColWins,
      t.leaderboardColGames,
      t.leaderboardColWinRate
    ]);
    expect(within(dialog).queryByText(ct("lbEmpty"))).toBeNull();
  });

  it("shows each player's own picture: a preset's file, an uploaded one from the server", async () => {
    server({ "/classic/leaderboard": ok([anna, ben]) });
    const { dialog } = await openBoard();
    const pictures = [...dialog.querySelectorAll("img.lbAvatarImg")].map((img) => img.getAttribute("src") ?? "");
    expect(pictures[0]).toContain("avatar-03");
    expect(pictures[1]).toMatch(new RegExp(`/auth/avatar/${PUBLIC_KEY}\\?v=7&s=96$`, "u"));
  });

  it("marks the signed-in player's own row", async () => {
    const { asked } = server({ "/classic/leaderboard": ok([anna, ben]), "/classic/stats/me": ok({ ...benStats, rated: { games: 11, wins: 2 } }) });
    const { dialog } = await openBoard(BEN);
    expect(within(dialog).getAllByRole("row").map((row) => row.getAttribute("aria-current"))).toEqual([null, null, "true"]);
    expect(asked.sort()).toEqual(["/classic/leaderboard", "/classic/stats/me Bearer token-of-ben"]);
    expect(within(dialog).queryByRole("note")).toBeNull();
  });

  it("tells a signed-in player who is not on it how many rated games they have and need", async () => {
    server({ "/classic/leaderboard": ok([anna]), "/classic/stats/me": ok(benStats) });
    const { dialog } = await openBoard(BEN);
    expect(within(dialog).getByRole("note").textContent).toBe(ct("lbYours", { count: 6, min: MIN }));
  });

  it("asks nothing about a guest and still shows the table", async () => {
    const { asked } = server({ "/classic/leaderboard": ok([anna]) });
    const { dialog } = await openBoard(null);
    expect(asked).toEqual(["/classic/leaderboard"]);
    expect(rows(dialog)).toHaveLength(1);
    expect(within(dialog).queryByRole("note")).toBeNull();
  });

  it("shows the table even when the player's own numbers did not come", async () => {
    server({ "/classic/leaderboard": ok([anna]), "/classic/stats/me": { status: 500, body: {} } });
    const { dialog } = await openBoard(BEN);
    expect(rows(dialog)).toHaveLength(1);
    expect(within(dialog).queryByRole("note")).toBeNull();
  });

  it("says the table could not be loaded, and loads it on a second try", async () => {
    const world = server({ "/classic/leaderboard": { status: 500, body: {} } });
    const { dialog } = await openBoard();
    expect(within(dialog).getByText(t.leaderboardError)).toBeTruthy();
    expect(within(dialog).queryByText(ct("lbEmpty"))).toBeNull();
    world.routes["/classic/leaderboard"] = ok([anna]);
    act(() => {
      fireEvent.click(within(dialog).getByRole("button", { name: t.leaderboardRetry }));
    });
    await settle();
    expect(rows(dialog)).toHaveLength(1);
  });

  it("takes a malformed answer for no answer", async () => {
    server({ "/classic/leaderboard": ok([{ ...anna, wins: 99 }]) });
    const { dialog } = await openBoard();
    expect(within(dialog).getByText(t.leaderboardError)).toBeTruthy();
  });

  it("closes from its button and on Escape", async () => {
    server({ "/classic/leaderboard": ok([]) });
    const { dialog, onClose } = await openBoard();
    act(() => {
      fireEvent.click(within(dialog).getByRole("button", { name: t.close }));
    });
    act(() => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("the leaderboard with All Fives in the build", () => {
  const cleo = { ...anna, displayName: "Cleo", wins: 6 };
  const fivesStats = { ...benStats, rated: { games: 4, wins: 1 } };

  beforeEach(() => {
    build.fives = true;
  });

  it("opens on Classic Domino, and its switch asks for All Fives and shows that list under its own title", async () => {
    const { asked } = server({ "/classic/leaderboard": ok([anna, ben]), "/classic/leaderboard?rules=fives": ok([cleo]) });
    const { dialog } = await openBoard();
    expect(picked()).toEqual(["Classic Domino: true", "All Fives: false"]);
    await turnTo("All Fives");
    expect(asked).toEqual(["/classic/leaderboard", "/classic/leaderboard?rules=fives"]);
    expect(picked()).toEqual(["Classic Domino: false", "All Fives: true"]);
    expect(rows(dialog)).toEqual([["1", "", "Cleo", "6", "12", "50%"]]);
    expect(screen.getByRole("dialog", { name: ft("lbTitle") })).toBe(dialog);
    expect(within(dialog).getByRole("table", { name: ft("lbTitle") })).toBeTruthy();
    expect(within(dialog).getByText(ct("lbRule", { min: MIN }))).toBeTruthy();
    expect(within(dialog).getByRole("tabpanel", { name: "All Fives" })).toBeTruthy();
  });

  it("tells a signed-in player their rated games of the game that shows", async () => {
    const { asked } = server({
      "/classic/leaderboard": ok([]),
      "/classic/stats/me": ok(benStats),
      "/classic/leaderboard?rules=fives": ok([]),
      "/classic/stats/me?rules=fives": ok(fivesStats)
    });
    const { dialog } = await openBoard(BEN);
    expect(within(dialog).getByRole("note").textContent).toBe(ct("lbYours", { count: 6, min: MIN }));
    await turnTo("All Fives");
    expect(within(dialog).getByRole("note").textContent).toBe(ct("lbYours", { count: 4, min: MIN }));
    expect(asked.slice(2).sort()).toEqual(["/classic/leaderboard?rules=fives", "/classic/stats/me?rules=fives Bearer token-of-ben"]);
  });

  it("shows no numbers of the one game while the other's are on their way, and drops an answer that comes after the switch was turned back", async () => {
    const fives = later();
    server({ "/classic/leaderboard": ok([anna]), "/classic/leaderboard?rules=fives": fives.answer });
    const { dialog } = await openBoard();
    await turnTo("All Fives");
    expect(within(dialog).queryByRole("table")).toBeNull();
    expect(within(dialog).getByText(t.leaderboardLoading)).toBeTruthy();
    await turnTo("Classic Domino");
    fives.send(ok([cleo]));
    await settle();
    expect(rows(dialog).map((row) => row[2])).toEqual(["Anna"]);
    expect(screen.getByRole("dialog", { name: ct("lbTitle") })).toBe(dialog);
  });

  it("says that All Fives' list did not come, and asks for that one again", async () => {
    const world = server({ "/classic/leaderboard": ok([anna]), "/classic/leaderboard?rules=fives": FAILED });
    const { dialog } = await openBoard();
    await turnTo("All Fives");
    expect(within(dialog).getByText(t.leaderboardError)).toBeTruthy();
    expect(within(dialog).queryByRole("table")).toBeNull();
    world.routes["/classic/leaderboard?rules=fives"] = ok([cleo]);
    fireEvent.click(within(dialog).getByRole("button", { name: t.leaderboardRetry }));
    await settle();
    expect(rows(dialog).map((row) => row[2])).toEqual(["Cleo"]);
  });

  it("keeps the height it had while the other list is on its way and after a shorter one has come", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(480);
    const fives = later();
    server({ "/classic/leaderboard": ok([anna]), "/classic/leaderboard?rules=fives": fives.answer });
    const { dialog } = await openBoard();
    const height = () => within(dialog).getByRole("tabpanel").style.minHeight;
    expect(height()).toBe("");
    await turnTo("All Fives");
    expect(height()).toBe("480px");
    fives.send(ok([]));
    await settle();
    expect(within(dialog).getByText(ct("lbEmpty"))).toBeTruthy();
    expect(height()).toBe("480px");
  });

  it("opens on the game it is told", async () => {
    const { asked } = server({ "/classic/leaderboard?rules=fives": ok([cleo]) });
    render(<ClassicLeaderboardDialog audio={audio} labels={t} locale="en" viewer={null} opensOn="fives" onClose={vi.fn()} />);
    await settle();
    expect(asked).toEqual(["/classic/leaderboard?rules=fives"]);
    expect(rows(screen.getByRole("dialog", { name: ft("lbTitle") }))).toHaveLength(1);
  });
});

describe("a person's Classic Domino statistics", () => {
  const figures = (): string[][] =>
    [...document.querySelectorAll(".classicFigures")].map((list) => [...list.querySelectorAll("div")].map((figure) => `${figure.querySelector("dt")?.textContent}: ${figure.querySelector("dd")?.textContent}`));

  it("turn to All Fives' own in a build that has it: heading, sentence and numbers", async () => {
    build.fives = true;
    const { asked } = server({ "/classic/stats/me": ok(benStats), "/classic/stats/me?rules=fives": ok({ ...benStats, points: 480, roundsWon: 9 }) });
    render(<ClassicStatsSection getToken={getToken} labels={t} locale="en" />);
    await settle();
    expect(picked()).toEqual(["Classic Domino: true", "All Fives: false"]);
    expect(within(screen.getByRole("region", { name: "Classic Domino" })).getByText(ct("statsLead"))).toBeTruthy();
    await turnTo("All Fives");
    const section = screen.getByRole("region", { name: "All Fives" });
    expect(asked).toEqual(["/classic/stats/me Bearer token-of-ben", "/classic/stats/me?rules=fives Bearer token-of-ben"]);
    expect(within(section).getByText(ft("statsLead"))).toBeTruthy();
    expect(within(section).queryByText(ct("statsLead"))).toBeNull();
    expect(figures()[0]?.slice(3)).toEqual([`${ct("statPoints")}: 480`, `${ct("statRounds")}: 9`]);
  });

  it("take the one game's numbers away while the other's are on their way", async () => {
    build.fives = true;
    server({ "/classic/stats/me": ok(benStats), "/classic/stats/me?rules=fives": later().answer });
    render(<ClassicStatsSection getToken={getToken} labels={t} locale="en" />);
    await settle();
    expect(figures()).toHaveLength(3);
    await turnTo("All Fives");
    expect(figures()).toEqual([]);
  });

  it("show none of the other game's numbers while they wait, when they fail, or when an answer comes too late", async () => {
    build.fives = true;
    const fives = later();
    server({ "/classic/stats/me": ok(benStats), "/classic/stats/me?rules=fives": fives.answer });
    render(<ClassicStatsSection getToken={getToken} labels={t} locale="en" opensOn="fives" />);
    await settle();
    expect(figures()).toEqual([]);
    await turnTo("Classic Domino");
    fives.send(FAILED);
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(figures()[0]?.[3]).toBe(`${ct("statPoints")}: 2310`);
    await turnTo("All Fives");
    expect(screen.getByRole("alert").textContent).toBe(t.statsLoadError);
    expect(figures()).toEqual([]);
  });

  it("show the games, the places and the rated games, each under its name", async () => {
    const { asked } = server({ "/classic/stats/me": ok(benStats) });
    render(<ClassicStatsSection getToken={getToken} labels={t} locale="en" />);
    await settle();
    const section = screen.getByRole("region", { name: "Classic Domino" });
    expect(asked).toEqual(["/classic/stats/me Bearer token-of-ben"]);
    expect(within(section).getByText(ct("statsLead"))).toBeTruthy();
    expect(figures()).toEqual([
      [`${t.statsGames}: 14`, `${t.statsWins}: 5`, `${t.statsWinRate}: 36%`, `${ct("statPoints")}: 2310`, `${ct("statRounds")}: 41`],
      [`${t.statsPlace1}: 5`, `${t.statsPlace2}: 4`, `${t.statsPlace3}: 2`, `${t.statsPlace4}: 1`, `${ct("statLeft")}: 2`],
      [`${t.statsGames}: 6`, `${t.statsWins}: 3`, `${t.statsWinRate}: 50%`]
    ]);
    expect(within(section).getByRole("heading", { name: ct("statRatedTitle") })).toBeTruthy();
    expect(within(section).getByText(ct("statRatedLead"))).toBeTruthy();
    expect(within(section).getByText(ct("statRatedNeed", { count: MIN - 6 }))).toBeTruthy();
  });

  it("say so when the numbers could not be loaded, and show none", async () => {
    server({});
    render(<ClassicStatsSection getToken={getToken} labels={t} locale="en" />);
    await settle();
    expect(within(screen.getByRole("region", { name: "Classic Domino" })).getByRole("alert").textContent).toBe(t.statsLoadError);
    expect(figures()).toEqual([]);
  });
});

describe("without All Fives in the build", () => {
  it("neither window has a switch", async () => {
    server({ "/classic/leaderboard": ok([anna]), "/classic/stats/me": ok(benStats) });
    render(<ClassicStatsSection getToken={getToken} labels={t} locale="en" />);
    await openBoard();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("tabpanel")).toBeNull();
  });

  it.each([
    ["on", "on", true],
    ["on", undefined, false],
    ["on", "yes", false],
    ["off", "on", false],
    [undefined, "on", false]
  ])("the build has it only with Classic on too: Classic %s, All Fives %s", async (classicMode, fives, on) => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_CLASSIC_MODE", classicMode);
    vi.stubEnv("NEXT_PUBLIC_CLASSIC_FIVES", fives);
    const real = await vi.importActual<typeof import("../../lib/fives/fivesSwitch")>("../../lib/fives/fivesSwitch");
    vi.unstubAllEnvs();
    expect(real.FIVES_ON).toBe(on);
  });
});
