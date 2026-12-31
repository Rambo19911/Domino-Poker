// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { league } from "@domino-poker/shared";

import { LeagueLayer } from "../../components/league/LeagueLayer";
import { getAppStrings } from "../../lib/i18n";
import { leagueRules } from "../../lib/league/rulesDoc";
import { leagueTexts } from "../../lib/league/texts";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { SwitchBoard } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { fakeConnection } from "../live/fakeServer";
import { daysOf, groupOf, myLeague, newcomer, NOT_DRAWN, personRow, todayCounted } from "./answers";
import { SERVER_NOON, TODAY, TOMORROW } from "./leagueServer";

/** The league's window as a player meets it, with a server behind it that the test plays. */

const labels = getAppStrings("en");
const [play, onPlay, onClose] = [vi.fn(), vi.fn(), vi.fn()];
/** What the server says; null: it does not answer. */
let me: league.MyLeague | null;
let group: league.LeagueGroupTable | null;
let asked: string[];
let visits = 0;
let world: ReturnType<typeof fakeConnection>;

const settle = (ms = 0): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

async function open({ canPlay = true, off = [] as readonly string[] } = {}): Promise<HTMLElement> {
  const board = new SwitchBoard(async () => off);
  await board.ask();
  render(
    <LiveConnectionProvider connection={world.connection} token="t">
      <SwitchesContext.Provider value={board}>
        <LeagueLayer token={`token ${(visits += 1)}`} audio={{ play } as unknown as AudioSettings} labels={labels} locale="en" onPlay={canPlay ? onPlay : undefined} onClose={onClose} />
      </SwitchesContext.Provider>
    </LiveConnectionProvider>
  );
  await settle();
  return screen.getByRole("dialog", { name: "Weekly League" });
}

const rowOf = (name: string): HTMLElement => screen.getByText(name).closest<HTMLElement>("[role=row]")!;
const cellsOf = (row: HTMLElement): (string | null)[] => within(row).getAllByRole("cell").map((cell) => cell.textContent);

beforeEach(() => {
  vi.useFakeTimers({ now: SERVER_NOON });
  [me, group, asked] = [myLeague(), groupOf(23), []];
  world = fakeConnection();
  // Somebody holds the line of the games: the window itself only listens.
  world.connection.hold("league");
  vi.stubGlobal("fetch", async (address: string) => {
    const { pathname } = new URL(address);
    asked.push(pathname);
    const answer = pathname === "/league/me" ? me : pathname === "/league/group" ? group : null;
    return answer === null ? Response.json({ error: "not_found" }, { status: 404 }) : Response.json(answer);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const spy of [play, onPlay, onClose]) spy.mockReset();
});

describe("before the own game of the day", () => {
  it("the others' results of today are turned tiles: nothing of them is a number", async () => {
    await open();
    const others = screen.getAllByRole("row").slice(1).filter((row) => row !== rowOf("Marta"));
    expect(others).toHaveLength(25);
    const today = others.map((row) => within(row).getAllByRole("cell")[2]!);
    expect(today.map((cell) => cell.textContent).filter((said) => /\d/u.test(said ?? ""))).toEqual([]);
    expect(today.filter((cell) => within(cell).queryByRole("img", { name: "Played" }) !== null)).toHaveLength(22);
    expect(today.filter((cell) => within(cell).queryByRole("img", { name: "Not played" }) !== null)).toHaveLength(3);
    expect(within(rowOf("Marta")).getByRole("img", { name: "Not played" })).toBeTruthy();
  });

  it("the day's rounds can be begun, and there is a time to do it until", async () => {
    const window = await open();
    expect(window.querySelector(".lgToday")!.textContent).toContain("Ends in 12:00:00");
    fireEvent.click(screen.getByRole("button", { name: "Play today's 7 rounds" }));
    expect(onPlay).toHaveBeenCalledOnce();
    expect(play).toHaveBeenCalledWith("uiClick");
  });

  it("one that waits is gone on with, at its round", async () => {
    me = myLeague({ days: daysOf([118, 131, 96], { day: TODAY, state: "playing", round: 3 }) });
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Go on: round 3" }));
    expect(onPlay).toHaveBeenCalledOnce();
  });

  it("who sits at another table is told so in the place of the button", async () => {
    await open({ canPlay: false });
    expect(screen.queryByRole("button", { name: /Play/u })).toBeNull();
    expect(screen.getByText("You have an unfinished game at another table.")).toBeTruthy();
  });

  it("nothing is begun while the league is switched off, whether the page or the answer knows it first", async () => {
    await open({ off: ["league"] });
    expect(screen.queryByRole("button", { name: /Play/u })).toBeNull();
    expect(screen.getByText("No new league games for now.")).toBeTruthy();
    cleanup();
    me = myLeague({ days: daysOf([118, 131, 96], { day: TODAY, state: "off" }) });
    await open();
    expect(screen.getByText("No new league games for now.")).toBeTruthy();
    cleanup();
    // One that has begun can be finished all the same.
    me = myLeague({ days: daysOf([], { day: TODAY, state: "playing", round: 2 }) });
    await open({ off: ["league"] });
    expect(screen.getByRole("button", { name: "Go on: round 2" })).toBeTruthy();
  });
});

describe("the goal of the week", () => {
  const goal = (): string => document.querySelector(".lgGoal")!.textContent!;

  it("is first what is missing to go up", async () => {
    await open();
    expect(goal()).toBe("555 more to go up");
    expect(document.querySelector(".lgGauge")!.textContent).toMatch(/^345 points/u);
  });

  it("is from the second day of a newcomer, who has enough by then, that they have; and there is no week of theirs to beat yet", async () => {
    me = newcomer();
    await open();
    expect(goal()).toBe("Enough points to go up");
  });

  it("is with enough points the own best week", async () => {
    me = myLeague({ level: 2, points: 312, isLimited: false, bestWeek: 480 });
    await open();
    expect(goal()).toBe("Enough points to go upYour best week: 480");
  });

  it("says in a large group that enough points alone are not enough", async () => {
    me = myLeague({ points: 903, bestWeek: 1_012 });
    await open();
    expect(goal()).toBe("Enough points, but only the best 5 go upYour best week: 1,012");
  });

  it("is that it is the best one, once it is", async () => {
    me = myLeague({ points: 930, bestWeek: 812, isLimited: false });
    await open();
    expect(goal()).toBe("Enough points to go upYour best week so far");
    cleanup();
    me = myLeague({ points: 930, bestWeek: 930, isLimited: false });
    await open();
    expect(goal(), "as good as the best one is not better").toBe("Enough points to go upYour best week: 930");
  });

  it("is on the highest level to stay there, and then the best week", async () => {
    me = myLeague({ level: 10, points: 345 });
    await open();
    expect(goal()).toBe("505 more to stay");
    cleanup();
    me = myLeague({ level: 10, points: 870, bestWeek: 990 });
    await open();
    expect(goal()).toBe("Your best week: 990");
  });
});

it("the words under the mark to go up go with it, when there are more points than it asks for", async () => {
  const apart = (): number => {
    const [mark, words] = [".lgMark[data-up]", ".lgMarks [data-up]"].map((part) => document.querySelector<HTMLElement>(part)!);
    return 100 - parseFloat(words!.style.getPropertyValue("--after")) - parseFloat(mark!.style.left);
  };
  await open();
  const usual = apart();
  cleanup();
  me = newcomer({ points: 600 });
  await open();
  expect(parseFloat(document.querySelector<HTMLElement>(".lgMark[data-up]")!.style.left)).toBe(25);
  expect(apart()).toBeCloseTo(usual, 5);
});

describe("the stairs", () => {
  it("have the ten levels with their tiles, and the own one is lit", async () => {
    await open();
    const steps = within(screen.getByRole("list", { name: "Levels" })).getAllByRole("listitem");
    expect(steps.map((step) => step.getAttribute("aria-label"))).toEqual(["2-2", "6-6", "1-0", "1-2", "1-3", "1-4", "1-5", "1-6", "1-1", "0-0"].map((tile, nth) => `Level ${nth + 1}, tile ${tile}`));
    expect(steps.filter((step) => step.getAttribute("aria-current") === "true")).toEqual([steps[6]]);
    expect(steps.map((step) => step.dataset.is)).toEqual([...Array(6).fill("below"), "own", ...Array(3).fill("above")]);
    expect(steps.map((step) => step.querySelectorAll(".pip").length)).toEqual([4, 12, 1, 3, 4, 5, 6, 7, 2, 0]);
  });
});

describe("the group", () => {
  it("has the bots between the people without a place, and marks the own row", async () => {
    await open();
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(26);
    expect(rows.slice(0, 4).map((row) => cellsOf(row).slice(0, 2))).toEqual([["1", "NoraBlanc"], ["", "Epic bot"], ["2", "Long_Name_Of_20_Char"], ["", "Hard bot"]]);
    expect(rows.filter((row) => row.getAttribute("aria-current") === "true").map((row) => cellsOf(row)[1])).toEqual(["Marta"]);
    expect(document.querySelector(".lgStanding")!.textContent).toBe("Level 712th of 23");
  });

  it("has the line under the last who goes up, wherever that is: not always the fifth", async () => {
    const [a, b, c] = [personRow("Ann", 1, 900, { goesUp: true }), personRow("Ben", 2, 890, { level: 8 }), personRow("Cid", 3, 880, { goesUp: true })];
    group = { ...groupOf(5), rows: [a, b, c, personRow("Dan", 4, 100)] };
    await open();
    expect([...document.querySelectorAll("[data-cut]")].map((row) => row.textContent)).toEqual([expect.stringContaining("Cid")]);
    cleanup();
    group = { ...groupOf(5), rows: [personRow("Ann", 1, 90), personRow("Dan", 2, 80)] };
    await open();
    expect(document.querySelector("[data-cut]")).toBeNull();
  });

  it("tells who is alone in it so, and not that they are the first of one", async () => {
    me = newcomer({ standing: { place: 1, people: 1 } });
    group = groupOf(1);
    await open();
    expect(document.querySelector(".lgStanding")!.textContent).toBe("Level 1Nobody else in your group");
    expect(screen.getAllByRole("row")).toHaveLength(5);
  });

  it("is not drawn before the first game of the week: its place has no rows, and no place is told", async () => {
    me = myLeague({ standing: null, points: 0, days: daysOf([]) });
    group = NOT_DRAWN;
    await open();
    expect(screen.queryAllByRole("row")).toEqual([]);
    expect(document.querySelector(".lgStanding")!.textContent).toBe("Level 7");
    expect(document.querySelector(".lgNobody img")).not.toBeNull();
    expect(document.querySelector(".lgNobody")!.textContent).toContain("The group is drawn with the first game of the week.");
  });

  it("shows after the own game what everybody has had today, and how the own points came", async () => {
    me = myLeague({ points: 482, days: daysOf([118, 131, 96], todayCounted(137)) });
    group = groupOf(23, { isOver: true });
    await open();
    expect(screen.queryByRole("img", { name: "Played" })).toBeNull();
    expect(cellsOf(rowOf("NoraBlanc")).slice(2)).toEqual(["141", "521"]);
    const today = document.querySelector(".lgToday")!.textContent!;
    expect(today).toContain("137 today");
    expect(today).toContain("Start 135, you +41, bot (Epic) −39");
    expect(today).toContain("Next game in 12:00:00");
  });
});

describe("the days of the week", () => {
  const days = (): string[] => [...document.querySelectorAll(".lgDays li")].map((day) => day.textContent!);

  it("have their points, today is marked, and five of them bring the whole prize", async () => {
    me = myLeague({ days: daysOf([118, null, 96]) });
    await open();
    expect(days()).toEqual(["M118", "T–", "W96", "T·", "F·", "S·", "S·"]);
    expect([...document.querySelectorAll(".lgDays li")].map((day) => day.getAttribute("aria-label"))).toEqual(["Monday: 118 points", "Tuesday: not played", "Wednesday: 96 points", null, null, null, null]);
    expect(document.querySelector(".lgDays [aria-current]")!.textContent).toBe("T·");
    expect(document.querySelector(".lgPrize")!.textContent).toBe("35,0003 of 5 days");
  });

  it("before the first game of a newcomer are no fault of theirs", async () => {
    me = newcomer();
    await open();
    expect(days().slice(0, 4)).toEqual(["M·", "T·", "W163", "T·"]);
  });
});

describe("the two answers", () => {
  it("are asked for again when the server says that the day is over, and once more when the club bot has played", async () => {
    await open();
    expect(asked).toEqual(["/league/me", "/league/group"]);
    me = myLeague({ days: daysOf([118, 131, 96], { day: TODAY, state: "counting", mine: 41 }) });
    act(() => world.last().up().emit({ type: "LEAGUE_OVER", day: TODAY, points: 41 }));
    await settle();
    expect(asked).toHaveLength(4);
    expect(screen.getByText("Counting the points")).toBeTruthy();
    // Its word may be lost with the line, so the page asks by itself too.
    me = myLeague({ points: 482, days: daysOf([118, 131, 96], todayCounted(137)) });
    await settle(12_000);
    expect(document.querySelector(".lgToday")!.textContent).toContain("137 today");
    const before = asked.length;
    await settle(60_000);
    expect(asked).toHaveLength(before);
  });

  it("are asked for again when the player comes back to the page: the day may have been played on another device", async () => {
    await open();
    const look = async (state: DocumentVisibilityState): Promise<void> => {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
      act(() => void document.dispatchEvent(new Event("visibilitychange")));
      await settle();
    };
    me = myLeague({ points: 482, days: daysOf([118, 131, 96], todayCounted(137)) });
    asked = [];
    await look("hidden");
    expect(asked).toEqual([]);
    await look("visible");
    expect(asked).toEqual(["/league/me", "/league/group"]);
    expect(document.querySelector(".lgToday")!.textContent).toContain("137 today");
  });

  it("are asked for again while the week before is still counted", async () => {
    me = { status: "counting" };
    await open();
    expect(screen.getByText("Last week is being counted.")).toBeTruthy();
    me = myLeague();
    await settle(12_000);
    expect(screen.getByText("Level 7")).toBeTruthy();
  });

  it("are asked for again as the day ends, by the server's clock", async () => {
    vi.setSystemTime(SERVER_NOON - 5 * 60_000);
    const window = await open();
    expect(window.querySelector(".lgToday")!.textContent).toContain("Ends in 12:00:00");
    asked = [];
    await settle(12 * 3_600_000 - 1_000);
    expect(asked).toEqual([]);
    me = myLeague({ today: TOMORROW, serverNow: SERVER_NOON + 12 * 3_600_000, dayEndsAt: SERVER_NOON + 36 * 3_600_000 });
    await settle(13_000);
    expect(asked).toEqual(["/league/me", "/league/group"]);
  });

  it("that do not come are said so, and a press asks again", async () => {
    me = null;
    await open();
    expect(screen.getByRole("alert").textContent).toBe("The league could not be loaded.");
    me = myLeague();
    fireEvent.click(screen.getByRole("button", { name: labels.leaderboardRetry }));
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Level 7")).toBeTruthy();
  });
});

it("is left by its cross and by Escape", async () => {
  await open();
  fireEvent.click(screen.getByRole("button", { name: labels.close }));
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(2);
});

describe("the rules behind the question mark", () => {
  const rulesOf = (): HTMLElement | null => screen.queryByRole("dialog", { name: "How the league works" });

  it("are read whole, and closed alone by the cross and by Escape, each with a click", async () => {
    const window = await open();
    const way = within(window).getByRole("button", { name: "How the league works" });
    expect(way.nextElementSibling, "left of the cross").toBe(within(window).getByRole("button", { name: "Close" }));
    const closings = [
      (rules: HTMLElement) => fireEvent.click(within(rules).getByRole("button", { name: "Close" })),
      () => fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    ];
    for (const close of closings) {
      play.mockClear();
      fireEvent.click(way);
      const rules = rulesOf()!;
      const said = leagueRules(leagueTexts("en"), "en").flatMap(({ title, blocks }) => [title, ...blocks.flatMap((block) => (block.kind === "text" ? [block.text] : block.items))]);
      expect([...rules.querySelectorAll("h3, p, li")].map(({ textContent }) => textContent)).toEqual(said);
      close(rules);
      await settle(1_000);
      expect(rulesOf()).toBeNull();
      expect(play.mock.calls).toEqual([["uiClick"], ["uiClick"]]);
    }
    expect(onClose).not.toHaveBeenCalled();
  });

  it("are there also when the league itself could not be loaded", async () => {
    me = null;
    await open();
    fireEvent.click(screen.getByRole("button", { name: "How the league works" }));
    expect(rulesOf()).toBeTruthy();
  });
});
