// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Dialog } from "../../components/Dialog";
import { PuzzleStage } from "../../components/puzzles/PuzzleStage";
import { en } from "../../lib/locales/en";
import { columnsOf, STAGES } from "../../lib/puzzles/layout";
import type { DayPuzzle } from "../../lib/puzzles/puzzleView";
import { holdClock } from "../slam/table";
import { answered, PUZZLES, type Known } from "./puzzles";

let screenIs: { less: boolean; phone: boolean };
beforeEach(() => {
  screenIs = { less: true, phone: false };
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") ? screenIs.less : screenIs.phone, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const onEscape = vi.fn();
/** The page as the tab will hold it: it asks `server`, and has the puzzles one after the other. */
function Page({ all, server, at }: { readonly all: readonly Known[]; readonly server: (choice: number) => Promise<boolean>; readonly at: DayPuzzle }) {
  const [nth, setNth] = useState(0);
  const [shown, setShown] = useState(at);
  return (
    <Dialog ariaLabelledBy="none" className="dailyWindow" onEscape={onEscape}>
      <PuzzleStage
        puzzle={shown}
        labels={en}
        locale="en"
        onChoose={async (choice) => {
          if (await server(choice)) setShown(answered(all[nth]!, choice));
        }}
        onNext={() => {
          setNth(nth + 1);
          setShown(all[nth + 1]!.question);
        }}
      />
    </Dialog>
  );
}
function open(all: readonly Known[], { at = all[0]!.question, server = vi.fn(async () => true) }: { readonly at?: DayPuzzle; readonly server?: (choice: number) => Promise<boolean> } = {}) {
  onEscape.mockClear();
  return { server, ...render(<Page all={all} server={server} at={at} />) };
}

const tiles = () => within(screen.getByRole("group", { name: "What to play?" }));
const press = async (name: string): Promise<void> => {
  const button = tiles().getByRole("button", { name });
  button.focus();
  await act(async () => fireEvent.click(button));
};
const title = () => screen.getByRole("status").textContent;
const reason = (container: HTMLElement) => container.querySelector(".pzReason")?.textContent?.trim();
const canBePressed = () => tiles().getAllByRole("button").filter((button) => button.getAttribute("aria-disabled") === "false").map((button) => button.getAttribute("aria-label"));
const lifts = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>(".pzColumn")].map(({ style }) => -Number(/translateY\((-?[\d.]+)px\)/u.exec(style.transform)![1]));

describe("the answer", () => {
  it("gives the reason of the wrong tile that was chosen", async () => {
    const { container, server } = open([PUZZLES.follow]);
    await press("0-0");
    expect(server).toHaveBeenCalledExactlyOnceWith(1);
    expect(title()).toBe("There was a better one");
    expect(reason(container)).toBe("0-1 would have done the same here, and 0-0 is a trump worth keeping for a later trick.");
  });

  it("is another one for another wrong tile", async () => {
    const { container } = open([PUZZLES.follow]);
    await press("1-1");
    expect(reason(container)).toBe("After 1-1 Right makes the bid about 60% of the time, after 0-1 about 35%.");
  });

  it("says of the best one what it is better at than the strongest other", async () => {
    const { container } = open([PUZZLES.follow]);
    await press("0-1");
    expect(title()).toBe("The best choice");
    expect(reason(container)).toBe("With 0-1 you make your bid about 50% of the time, with 1-1 about 20%.");
  });

  it("tells the points of each tile, the player's and the best", async () => {
    open([PUZZLES.follow]);
    await press("0-0");
    expect(tiles().getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["1-1: 7", "0-0: 7, Yours", "0-1: 34, The best choice"]);
    expect(canBePressed()).toEqual([]);
    expect(tiles().getAllByRole("button").map((button) => button.tabIndex)).toEqual([-1, -1, -1]);
  });

  it("leaves only what it speaks of: the trick small, and none of the tiles that could not be played", async () => {
    const { container } = open([PUZZLES.follow]);
    const trick = () => container.querySelector<HTMLElement>(".pzSeat .pzBody")!.style.transform;
    expect(trick()).toContain("scale(0.925)");
    await press("0-0");
    expect(trick()).toContain("scale(0.4)");
    expect([...container.querySelectorAll<HTMLElement>("[data-state=off]")].map((tile) => [tile.style.opacity, tile.getAttribute("aria-hidden")])).toEqual(Array(4).fill(["0", "true"]));
  });

  it("names the player's column only where the word has room", () => {
    const mark = (known: Known, choice: number) => open([known], { at: answered(known, choice) }).container.querySelector(".pzMark")!;
    expect(mark(PUZZLES.follow, 0).textContent).toBe("Yours");
    const narrow = mark(PUZZLES.seven, 5);
    expect([narrow.textContent, narrow.querySelector(".pzSign") !== null]).toEqual(["", true]);
  });

  it("shows points below zero as they are, and the least of them lowest", async () => {
    const { container } = open([PUZZLES.below], { at: answered(PUZZLES.below, 2) });
    expect([...container.querySelectorAll(".pzTold b")].map((one) => one.textContent)).toEqual(["0", "6", "\u22124", "\u22123", "\u22121"]);
    const high = lifts(container);
    expect(Math.min(...high)).toBe(high[2]);
    expect(Math.max(...high)).toBe(high[1]);
  });

  it("stands the same tile twice when it was called by the wrong one of its numbers", async () => {
    const { container } = open([PUZZLES.twice]);
    const chosen = tiles().getByRole("button", { name: "2-4" });
    await press("2-4");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "2" })));
    // It is the one that was pressed: the other comes beside it.
    expect(chosen.getAttribute("aria-label")).toBe("2-4 (2): 12, Yours");
    expect(reason(container)).toBe("2-4 was the right tile, but called by 4, not by 2.");
    expect(container.querySelectorAll(".pzColumn")).toHaveLength(4);
    expect(tiles().getByRole("button", { name: "2-4 (2): 12, Yours" })).toBeTruthy();
    expect(tiles().getByRole("button", { name: "2-4 (4): 29, The best choice" })).toBeTruthy();
  });

  it("is told at once when it was given before the window was opened", () => {
    screenIs.less = false;
    open([PUZZLES.follow], { at: answered(PUZZLES.follow, 2) });
    expect(title()).toBe("The best choice");
  });
});

describe("the question", () => {
  it("lets only the tiles be played that the rules allow", () => {
    open([PUZZLES.follow]);
    expect(canBePressed()).toEqual(["1-1", "0-0", "0-1"]);
    expect(["5-5", "5-6", "6-6", "0-2"].map((name) => tiles().getByRole("img", { name }).dataset.state)).toEqual(["off", "off", "off", "off"]);
    expect(document.querySelectorAll(".pzScene .disabledTile")).toHaveLength(4);
  });

  it("shows what is asked for, and the player's bid and tricks", () => {
    const { container } = open([PUZZLES.follow]);
    expect([...container.querySelectorAll(".pzFacts > div")].map((row) => row.textContent)).toEqual(["Required3", "Your bid5", "You have0"]);
  });

  it("asks for a trump by its name, and says who leads", () => {
    const { question, solution } = PUZZLES.follow;
    const led = (table: DayPuzzle["decision"]["table"]): Known => ({ question: { ...question, decision: { ...question.decision, table } }, solution });
    const asked = (known: Known): string => open([known]).container.querySelector(".pzFacts > div")!.textContent!;
    expect(asked(led([{ seat: 3, tile: { side1: 1, side2: 6 } }]))).toBe("RequiredTrump");
    expect(asked(led([]))).toBe("Requiredyou lead");
  });

  it("names the four in the order of play, those who are still to come with their bids too", () => {
    const { container } = open([PUZZLES.two]);
    expect([...container.querySelectorAll(".pzSeat")].map((seat) => seat.textContent!.replaceAll("\u00a0", " "))).toEqual(["Opposite bid 1, has 1", "Right bid 3, has 2", "", "Left bid 0, has 1"]);
    expect([...container.querySelectorAll(".pzSeat")].map((seat) => (seat.querySelector(".pzPlace") === null ? "tile" : seat.querySelector("[data-own]") === null ? "empty" : "own"))).toEqual(["tile", "tile", "own", "empty"]);
  });

  it("writes the bids on a phone as the tables there do, and says them in full to a screen reader", () => {
    screenIs.phone = true;
    const { container } = open([PUZZLES.two]);
    const [first] = container.querySelectorAll(".pzName");
    expect(first!.querySelector("[aria-hidden]")!.textContent).toBe("1/1");
    expect(first!.querySelector(".srOnly")!.textContent).toBe("bid 1, has 1");
  });

  it("comes back when the server did not answer", async () => {
    const { server } = open([PUZZLES.follow], { server: vi.fn(async () => false) });
    await press("1-1");
    expect(title()).toBe("What to play?");
    await press("0-1");
    expect(server).toHaveBeenLastCalledWith(2);
  });
});

describe("the keyboard alone", () => {
  it("asks for the number of a tile that has two, and Escape puts away only that", async () => {
    const { server } = open([PUZZLES.twice]);
    await press("2-4");
    const numbers = within(screen.getByRole("group", { name: "Choose which number to play with:" }));
    expect(numbers.getAllByRole("button").map((button) => button.textContent)).toEqual(["2", "4"]);
    expect(document.activeElement).toBe(numbers.getByRole("button", { name: "2" }));

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "2" })).toBeNull();
    expect(document.activeElement).toBe(tiles().getByRole("button", { name: "2-4" }));
    expect(onEscape).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(onEscape).toHaveBeenCalledOnce();
    expect(server).not.toHaveBeenCalled();
  });

  it.each([
    ["on the tile again", () => tiles().getByRole("button", { name: "2-4" })],
    ["beside it", () => document.querySelector(".pzGround")!]
  ])("puts the numbers away at a press %s", async (_where, place) => {
    const { server } = open([PUZZLES.twice]);
    await press("2-4");
    await act(async () => fireEvent.click(place()));
    expect(screen.queryByRole("button", { name: "2" })).toBeNull();
    expect(server).not.toHaveBeenCalled();
  });

  it("goes from the tile to the next puzzle, and there to its first tile", async () => {
    const { server } = open([PUZZLES.twice, PUZZLES.follow]);
    await press("2-4");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "4" })));
    expect(server).toHaveBeenCalledExactlyOnceWith(1);
    const next = screen.getByRole("button", { name: "Next puzzle" });
    expect(document.activeElement).toBe(next);
    expect(document.getElementById(next.getAttribute("aria-describedby")!)!.className).toBe("pzReason");
    await act(async () => fireEvent.click(next));
    expect(document.activeElement).toBe(tiles().getByRole("button", { name: "1-1" }));
  });

  it("is left where it is when it is somewhere else", async () => {
    const { container } = open([PUZZLES.follow]);
    container.querySelector<HTMLElement>(".dailyWindow")!.focus();
    await act(async () => fireEvent.click(tiles().getByRole("button", { name: "1-1" })));
    expect(document.activeElement).toBe(container.querySelector(".dailyWindow"));
  });
});

describe("the way to the answer", () => {
  const pass = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

  it("makes room, waits for the server, and tells nothing before the columns have risen", async () => {
    screenIs.less = false;
    holdClock();
    let answer = (_is: boolean): void => undefined;
    const { container } = open([PUZZLES.follow], { server: () => new Promise((come) => (answer = come)) });
    await press("0-0");
    await pass(5_000);
    expect(title()).toBe("What to play?");
    expect(canBePressed()).toEqual([]);
    expect(container.querySelector(".pzColumn")).toBeNull();
    expect(container.querySelector("[data-picked]")!.getAttribute("aria-label")).toBe("0-0");

    await act(async () => answer(true));
    expect(lifts(container)).toEqual([-0, -0, -0]);
    await pass(440);
    expect(Math.min(...lifts(container))).toBeGreaterThan(100);
    await pass(1_290);
    expect([title(), container.querySelector("[data-state=lit]"), container.querySelector(".pzMark")]).toEqual(["What to play?", null, null]);
    await pass(20);
    expect(title()).toBe("There was a better one");
    expect(container.querySelector("[data-state=lit]")!.getAttribute("aria-label")).toBe("0-1: 34, The best choice");
  });

  it("is as long at the next puzzle", async () => {
    screenIs.less = false;
    holdClock();
    const { container } = open([PUZZLES.follow, PUZZLES.two]);
    await press("0-0");
    await pass(440);
    await pass(1_300);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next puzzle" })));
    await press("4-5");
    expect(title()).toBe("What to play?");
    expect(lifts(container)).toEqual([-0, -0]);
  });

  it("lets a tile and its column go up as one, and the highest take the longest", async () => {
    screenIs.less = false;
    holdClock();
    const { container } = open([PUZZLES.follow]);
    await press("0-0");
    await pass(440);
    const times = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)].map(({ style }) => style.getPropertyValue("--rise"));
    expect(times(".pzBody[data-rises]")).toEqual(times(".pzColumn"));
    // The foot of a column is a tenth of its width under the platform, and the tile stands a little under its rim.
    const [first] = columnsOf(PUZZLES.follow.solution.options.map(({ points }) => points), STAGES.wide);
    expect(lifts(container)[0]).toBeCloseTo(first!.high + first!.w * 0.1);
    expect(times(".pzColumn").at(-1)).toBe("1300ms");
    expect(Number.parseFloat(times(".pzColumn")[0]!)).toBeLessThan(1000);
  });

  it("leaves no timer behind when the window is closed on the way", async () => {
    screenIs.less = false;
    holdClock();
    const { unmount } = open([PUZZLES.follow]);
    await press("0-0");
    await pass(600);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
