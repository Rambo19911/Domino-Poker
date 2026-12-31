// @vitest-environment happy-dom
import type { league } from "@domino-poker/shared";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DayResult } from "../../components/league/DayResult";
import { getAppStrings } from "../../lib/i18n";
import { leagueTexts } from "../../lib/league/texts";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { fakeConnection } from "../live/fakeServer";
import { daysOf, groupOf, myLeague, todayCounted } from "./answers";
import { SERVER_NOON, TODAY } from "./leagueServer";

/** What the day has brought, as the player sees it come at the end of their game. */

const COUNTING = myLeague({ days: daysOf([118, 131, 96], { day: TODAY, state: "counting", mine: 41 }) });
const COUNTED = myLeague({ points: 464, days: daysOf([118, 131, 96], todayCounted(119)) });
const GROUP = groupOf(23, { isOver: true });
let me: league.MyLeague | null;
let group: league.LeagueGroupTable;
let asked: number;
let isStill: boolean;
let visits = 0;
let world: ReturnType<typeof fakeConnection>;

const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function open(): Promise<void> {
  render(
    <LiveConnectionProvider connection={world.connection} token="t">
      <DayResult day={TODAY} token={`day ${(visits += 1)}`} labels={getAppStrings("en")} locale="en" t={leagueTexts("en")} />
    </LiveConnectionProvider>
  );
  await pass(0);
}
const points = (): number => Number(document.querySelector(".lgResult b")!.textContent);
const ownRow = (): HTMLElement => document.querySelector<HTMLElement>("[aria-current]")!;
const moving = (): number => document.querySelectorAll("[data-moves]").length;

beforeEach(() => {
  vi.useFakeTimers({ now: SERVER_NOON });
  [me, group, asked, isStill] = [COUNTED, GROUP, 0, false];
  world = fakeConnection();
  world.connection.hold("league");
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: isStill && query.includes("reduced-motion"), addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal("fetch", async (address: string) => {
    const answer = new URL(address).pathname === "/league/me" ? me : group;
    asked += 1;
    return answer === null ? Response.json({}, { status: 503 }) : Response.json(answer);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the day's result", () => {
  it("counts up to the points of the day, with how they came and the bot's name, and the points of the week grow with them", async () => {
    await open();
    expect(points()).toBeLessThan(40);
    expect(document.querySelector(".lgSum")!.textContent).toBe("Start 135, you +41, bot (Epic) −57");
    await pass(300);
    expect(points()).toBeGreaterThan(40);
    expect(points()).toBeLessThan(119);
    expect(within(ownRow()).getAllByRole("cell").at(-1)!.textContent).toBe(String(345 - 119 + points()));
    await pass(500);
    expect(points()).toBe(119);
    expect(within(ownRow()).getAllByRole("cell").at(-1)!.textContent).toBe("345");
    expect(screen.getByRole("region", { name: "119 today" })).toBeTruthy();
    expect(moving()).toBe(3);
    // Nobody's window opens out of it.
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("is all there at once where nothing may move", async () => {
    isStill = true;
    await open();
    expect(points()).toBe(119);
    expect(ownRow().textContent).toContain("Marta");
    expect(moving()).toBe(0);
  });

  it("of a day that was counted with the server's own bot is the points alone", async () => {
    me = myLeague({ days: daysOf([], { day: TODAY, state: "counted", points: 90, sum: null }) });
    await open();
    await pass(800);
    expect(points()).toBe(90);
    expect(document.querySelector(".lgSum")).toBeNull();
  });

  it("does not wait for the group, and takes none of another day", async () => {
    group = { ...GROUP, today: "20270101" };
    await open();
    await pass(800);
    expect(points()).toBe(119);
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("while the points are not known", () => {
  it("they are said to be counted, and are asked for again when the line is back: the word that they are there may be lost with it", async () => {
    me = COUNTING;
    await open();
    expect(asked).toBe(2);
    const socket = world.last().up();
    await pass(0);
    expect(asked, "the line opens for the first time: nothing was missed").toBe(2);
    expect(screen.getByRole("status").textContent).toBe("Counting the points");
    act(() => socket.handlers.onClose(1006));
    const before = asked;
    me = COUNTED;
    act(() => {
      world.runTimers();
      world.last().up();
    });
    await pass(0);
    expect(asked).toBe(before + 2);
    await pass(800);
    expect(points()).toBe(119);
  });

  it("a server that does not answer is asked again, with nothing to press", async () => {
    me = null;
    await open();
    expect(screen.getByRole("status").textContent).toBe("The league could not be loaded.");
    me = COUNTED;
    await pass(12_000);
    await pass(800);
    expect(points()).toBe(119);
  });

  it("a group that does not come is asked for again beside a result that is there", async () => {
    const [there, answer] = [GROUP, globalThis.fetch];
    let isDeaf = true;
    vi.stubGlobal("fetch", async (address: string) => (isDeaf && new URL(address).pathname === "/league/group" ? Response.json({}, { status: 503 }) : answer(address)));
    group = there;
    await open();
    await pass(800);
    expect(points()).toBe(119);
    expect(screen.queryByRole("table")).toBeNull();
    isDeaf = false;
    await pass(12_000);
    expect(ownRow().textContent).toContain("Marta");
  });

  it("a day of the week that has just ended is with that week", async () => {
    me = { status: "counting" };
    await open();
    expect(screen.getByRole("status").textContent).toBe("Last week is being counted.");
    me = myLeague({ week: "20270104", days: myLeague().days.map((day, nth) => ({ day: `2027010${nth + 4}`.slice(-8), state: "ahead" as const })) });
    await pass(12_000);
    expect(document.querySelector(".lgDay")).toBeNull();
  });
});
