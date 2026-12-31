// @vitest-environment happy-dom
import type { TreeView, WheelView } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "../../components/AppShell";
import { usePuzzlesTab } from "../../components/puzzles/usePuzzlesTab";
import { soundEffects } from "../../lib/audio/soundEffects";
import type { AuthStatus } from "../../lib/auth/useAuthUser";
import { getAppStrings } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { PUBLIC_KEY } from "../publicKey";
import { stubPen } from "../slam/table";
import { outside } from "../teams/answers";
import { PUZZLES } from "./puzzles";
import { PuzzleServer } from "./puzzleServer";

/** The puzzles of the day in the window of daily rewards, in the whole game: from the server's answer to the coins in the lobby. */

const NOON = Date.parse("2026-12-31T12:00:00Z");
const HALF_A_DAY = 43_200_000;

const BEFORE = "You have already answered this puzzle.";

let server: PuzzleServer;
let off: readonly string[];
let isLess: boolean;
/** What waits on the wheel; `null`: the server says nothing of the wheel and the tree. */
let spin: string | null | undefined;
/** The server gets the question, and its answer is lost on the way. */
let isCut: boolean;
/** Until this is over the server does not answer what was chosen. */
let holds: Promise<void>;

const wheel = (): WheelView => ({ day: "20261231", earned: 1, used: spin == null ? 1 : 0, next: spin ?? null, goldenDays: 1, goldenReady: 0 });
const tree: TreeView = { step: 0, playedDays: 0, waiting: [], playedToday: false };

async function serve(url: string, init: RequestInit = {}): Promise<Response> {
  const { pathname, search } = new URL(url);
  const { method = "GET", body } = init;
  if (method === "POST" && pathname.startsWith("/daily/puzzles")) await holds;
  const reply = server.reply(method, pathname + search, body == null ? undefined : JSON.parse(String(body)));
  if (reply !== null) {
    if (isCut) throw new TypeError("cut off");
    return Response.json(reply.body, { status: reply.status });
  }
  switch (pathname) {
    case "/auth/me":
      return Response.json({ user: { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-01" }, stats: null, balance: server.coins });
    case "/switches":
      return Response.json({ off });
    case "/teams/mine":
      return Response.json(outside());
    case "/daily/rewards":
      return spin === undefined ? new Promise(() => undefined) : Response.json({ serverDay: "20261231", secondsUntilReset: 43_200, wheel: wheel(), tree });
    default:
      return new Promise(() => undefined);
  }
}

const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const press = async (element: Element | null): Promise<void> => {
  fireEvent.click(element!);
  await pass(10);
};
const daily = () => within(screen.getByRole("dialog", { name: "Daily Rewards" }));
const tabs = (): (string | null)[] => daily().queryAllByRole("tab").map(({ textContent }) => textContent);
const tab = () => daily().getByRole("tab", { name: "Puzzles" });
const told = () => daily().getByRole("status").textContent;
const marks = () => daily().getByRole("img", { name: /answered/u }).getAttribute("aria-label");
const purse = (): number => Number(document.querySelector(".lobbyProfileBalance")!.getAttribute("aria-label")!.replace(/\D/gu, ""));
const calendar = () => document.querySelector(".lobbyDailyButton");
const next = () => daily().queryByRole("button", { name: "Next puzzle" });
/** Presses the tile with this name, and after it the number it is led by. */
const choose = async (tile: string, number?: string): Promise<void> => {
  await press(within(daily().getByRole("group", { name: "What to play?" })).getByRole("button", { name: tile }));
  if (number !== undefined) await press(daily().getByRole("button", { name: number }));
};

/** The next answer to `method` is made now, and comes when the returned function is called. */
const late = (method: string): (() => void) => {
  let comes = (): void => undefined;
  const until = new Promise<void>((resolve) => (comes = resolve));
  const real = vi.mocked(fetch).getMockImplementation()!;
  let isHeld = false;
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    const answer = await real(url, init);
    if (!isHeld && String(url).includes("/daily/puzzles") && (init?.method ?? "GET") === method) {
      isHeld = true;
      await until;
    }
    return answer;
  });
  return comes;
};

let visits = 0;
/** The lobby of an account, some seconds after it has come. */
async function visit(): Promise<void> {
  // What is known of one account stays on the page: each visit has one of its own.
  localStorage.setItem("domino-poker-auth-token", `puzzles-${(visits += 1)}`);
  render(<AppShell />);
  await pass(200);
  await vi.dynamicImportSettled();
  await pass(4_000);
  await vi.dynamicImportSettled();
  await pass(100);
}
async function open(): Promise<void> {
  await visit();
  await press(calendar());
  await vi.dynamicImportSettled();
  await pass(100);
}
async function openPuzzles(): Promise<void> {
  await open();
  await press(tab());
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date", "setTimeout", "clearTimeout", "performance", "requestAnimationFrame", "cancelAnimationFrame"] });
  server = new PuzzleServer();
  off = [];
  isLess = true;
  spin = null;
  isCut = false;
  holds = Promise.resolve();
  stubPen();
  stubSockets();
  localStorage.clear();
  localStorage.setItem("domino-poker-locale", "en");
  vi.spyOn(soundEffects, "play").mockImplementation(() => undefined);
  vi.spyOn(soundEffects, "loadPlace").mockImplementation(() => undefined);
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: isLess && media.includes("reduced-motion"), media, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal("fetch", vi.fn(serve));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the tab Puzzles", () => {
  it("is there, after the others, once the server has puzzles for today", async () => {
    await open();
    expect(tabs()).toEqual(["Tasks", "Wheel", "Tree", "Puzzles"]);
  });

  it("is not there with an empty stock, nor while the puzzles are switched off", async () => {
    server.stock = [];
    await open();
    expect(tabs()).toEqual(["Tasks", "Wheel", "Tree"]);
    cleanup();

    server.stock = [PUZZLES.follow];
    off = ["puzzles"];
    server.asked.length = 0;
    await open();
    expect([tabs(), server.asked]).toEqual([["Tasks", "Wheel", "Tree"], []]);
  });

  it("goes from the open window when the puzzles are switched off, and the window stays", async () => {
    await openPuzzles();
    act(() => void StubSocket.all.find(({ url }) => url.endsWith("/social"))!.up().emit({ type: "SOCIAL_SWITCHES", off: ["puzzles"] }));
    expect(tabs()).toEqual(["Tasks", "Wheel", "Tree"]);
  });

  it("goes also when only the server's refusal tells of the switch", async () => {
    await openPuzzles();
    server.isOn = false;
    await choose("0-1");
    await pass(100);
    expect(tabs()).toEqual(["Tasks", "Wheel", "Tree"]);
  });

  it("is what the window opens on when nothing else waits, and only then", async () => {
    await open();
    expect(tab().getAttribute("aria-selected")).toBe("true");
    cleanup();

    spin = "wheel:20261231:1";
    await open();
    expect(daily().getByRole("tab", { name: "Wheel" }).getAttribute("aria-selected")).toBe("true");
    expect(daily().getByRole("tablist").getAttribute("aria-label")).toBe("Parts of the window. Puzzles: something waits here");
  });
});

describe("a day of three puzzles", () => {
  it("is answered one after the other, counts right and wrong, pays once, and shows the day", async () => {
    await openPuzzles();
    expect([told(), marks()]).toEqual(["What to play?", "0 of 3 answered"]);
    expect(daily().getByRole("img", { name: "1,000 coins for today's three" }).textContent).toBe("1,000");

    await choose("1-1");
    expect([told(), marks(), purse()]).toEqual(["There was a better one", "1 of 3 answered: Wrong", 100_000]);
    expect(daily().queryByText(BEFORE), "it was the first answer").toBeNull();
    expect(soundEffects.play).not.toHaveBeenCalledWith("coinClaim");
    await press(next());
    await choose("4-5");
    expect([told(), marks(), purse()]).toEqual(["The best choice", "2 of 3 answered: Wrong, Right", 100_000]);
    expect(calendar()!.hasAttribute("data-claimable"), "something still waits").toBe(true);
    await press(next());
    await choose("2-4", "4");
    expect([marks(), purse()]).toEqual(["3 of 3 answered: Wrong, Right, Right", 101_000]);
    expect(daily().queryByText("You received 1,000 coins")).not.toBeNull();
    expect(daily().queryByRole("img", { name: "1,000 coins for today's three" })).toBeNull();
    expect(soundEffects.play).toHaveBeenCalledWith("coinClaim");

    expect(next(), "there is no other").toBeNull();
    await press(daily().getByRole("button", { name: "Continue" }));
    expect([told(), marks()]).toEqual(["+1,000You received 1,000 coins", "3 of 3 answered: Wrong, Right, Right"]);
    expect(daily().queryByRole("button", { name: "Continue" })).toBeNull();
    // The best tile of each, whatever was chosen.
    expect(["0-1: Wrong", "4-5: Right", "2-4 (4): Right"].map((name) => daily().queryAllByRole("img", { name }).length)).toEqual([1, 1, 1]);
    expect(document.querySelector(".pzStage .pzCalled")!.textContent, "the number it is led by").toBe("4");
    expect(document.activeElement?.getAttribute("role"), "the keyboard keeps a place in the window").toBe("status");
    expect(calendar()!.hasAttribute("data-claimable")).toBe(false);
    expect(server.coins).toBe(101_000);
  });

  it("goes on where it was left, and a finished one stays as it is until midnight", async () => {
    server.choices.set(1, 2);
    await openPuzzles();
    expect([told(), marks()]).toEqual(["What to play?", "1 of 3 answered: Right"]);
    cleanup();
    server.choices.set(2, 0).set(3, 1);
    await openPuzzles();
    expect([told(), marks()]).toEqual(["+1,000You received 1,000 coins", "3 of 3 answered: Right, Right, Right"]);
    expect(soundEffects.play).not.toHaveBeenCalledWith("coinClaim");
  });

  it("tells when new ones come, and an open window has them by itself, also from a server that is late", async () => {
    server.choices.set(1, 2).set(2, 0).set(3, 1);
    await openPuzzles();
    expect(document.querySelector(".dailyFoot")!.textContent).toMatch(/^New puzzles in 1[12]:\d\d:\d\d$/u);
    isCut = true;
    server.asked.length = 0;
    await pass(HALF_A_DAY);
    for (const step of [31_000, 31_000]) await pass(step);
    expect(server.asked.length, "asked now and then, not all the time").toBe(3);
    expect(marks()).toMatch(/^3 of 3/u);
    server.turnTo([PUZZLES.two, PUZZLES.follow, PUZZLES.twice]);
    isCut = false;
    await pass(30_000);
    expect([told(), marks()]).toEqual(["What to play?", "0 of 3 answered"]);
  });

  it("has what was answered on another device meanwhile, once the window is opened, and goes on to what is left", async () => {
    await visit();
    server.choices.set(1, 2);
    await press(calendar());
    expect(marks()).toBe("1 of 3 answered: Right");
    expect([told(), daily().queryByRole("button", { name: "4-5" }) === null]).toEqual(["What to play?", false]);
    server.choices.clear();
    cleanup();

    await openPuzzles();
    server.choices.set(2, 0);
    await choose("0-1");
    await press(next());
    expect(daily().queryByRole("button", { name: "2-4" }), "the third").not.toBeNull();
    expect(marks()).toBe("2 of 3 answered: Right, Right");
  });

  it("explains itself in a window over this one", async () => {
    await openPuzzles();
    await press(daily().getByRole("button", { name: "Rules" }));
    const rules = screen.getByRole("dialog", { name: "Rules" });
    expect(rules.textContent).toContain("Every day at 00:00 UTC there are 3 new puzzles");
    expect(rules.textContent).toContain("After the last answer 1,000 coins are paid");
    expect(rules.textContent).toContain("100 right answers to daily puzzles earn the title The Solver. Practice does not count.");
    act(() => void fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    await pass(300);
    expect(screen.queryByRole("dialog", { name: "Rules" })).toBeNull();
    expect(told()).toBe("What to play?");
  });
});

describe("what counts", () => {
  const lines = () => [".pzFound", ".pzCounts"].map((name) => document.querySelector(`.pzSide ${name}`)?.textContent ?? null);

  it("has no empty line on the first day, and begins with the first answer", async () => {
    await openPuzzles();
    expect(lines()).toEqual([null, null]);
    await choose("1-1");
    // Nobody else has answered it yet: a share of one says nothing.
    expect(lines()).toEqual([null, "Right: 0 of 1"]);
    await press(next());
    expect(lines()).toEqual([null, "Right: 0 of 1"]);
  });

  it("is said under the day's marks, with the best run, and grows with each answer until the day is done", async () => {
    server.before = { answered: 177, right: 130, bestRun: 4 };
    server.others = { answered: 7, right: 4 };
    await openPuzzles();
    expect(lines()).toEqual([null, "Right: 130 of 177Best run: 4 days with all three right"]);
    await choose("0-1");
    expect(lines()).toEqual(["63% found it", "Right: 131 of 178Best run: 4 days with all three right"]);
    await press(next());
    expect(lines(), "of the next puzzle nothing is told before it is answered").toEqual([null, "Right: 131 of 178Best run: 4 days with all three right"]);
    await choose("2-4");
    expect(lines()[0]).toBe("50% found it");
    await press(next());
    await choose("2-4", "4");
    await press(daily().getByRole("button", { name: "Continue" }));
    expect(lines()).toEqual([null, "Right: 132 of 180Best run: 4 days with all three right"]);
  });

  it("has the first day with all three right as a run", async () => {
    server.choices.set(1, 2).set(2, 0).set(3, 1);
    await openPuzzles();
    expect(lines()).toEqual([null, "Right: 3 of 3Best run: 1 day with all three right"]);
  });
});

describe("practice", () => {
  const SEVEN = PUZZLES.seven.question.id;
  const BELOW = PUZZLES.below.question.id;
  const PLACE = "domino-poker-practised";
  const button = (name: string) => daily().queryByRole("button", { name });
  const begin = () => press(button("Practice"));
  const questions = () => server.asked.filter((asked) => asked.includes("/practice"));
  const isDone = () => told()?.startsWith("+1,000");

  beforeEach(() => void server.choices.set(1, 2).set(2, 0).set(3, 1));

  it("is offered on the finished day alone, and said to bring no coins", async () => {
    await openPuzzles();
    expect([button("Practice") !== null, daily().queryByText("No coins") !== null, questions()]).toEqual([true, true, []]);
    cleanup();
    server.choices.delete(3);
    await openPuzzles();
    expect(button("Practice")).toBeNull();
  });

  it("goes on without an end, without the day's marks, what counts and coins, and back to the finished day", async () => {
    await openPuzzles();
    await begin();
    expect([told(), daily().queryByRole("img", { name: /answered/u }), document.querySelector(".pzCounts"), daily().queryByText("No coins") !== null]).toEqual(["What to play?", null, null, true]);
    await choose("0-1");
    expect(told()).toBe("There was a better one");
    expect(document.querySelector(".pzReason")!.textContent).not.toBe("");
    await press(next());
    expect(told()).toBe("What to play?");
    await choose("4-4");
    expect(told()).toBe("The best choice");
    await press(next());
    expect(questions()).toEqual(["GET /daily/puzzles/practice", "POST /daily/puzzles/practice", `GET /daily/puzzles/practice?after=${SEVEN}`, "POST /daily/puzzles/practice", `GET /daily/puzzles/practice?after=${BELOW}`]);
    await press(button("Back"));
    expect([isDone(), marks(), document.querySelector(".pzCounts")!.textContent, purse()]).toEqual([true, "3 of 3 answered: Right, Right, Right", "Right: 3 of 3Best run: 1 day with all three right", 100_000]);
    expect(soundEffects.play).not.toHaveBeenCalledWith("coinClaim");
  });

  it("does not begin the next visit with the puzzle of the last one, unless it was left without an answer", async () => {
    await openPuzzles();
    await begin();
    await choose("0-1");
    cleanup();
    await openPuzzles();
    await begin();
    expect(questions().at(-1)).toBe(`GET /daily/puzzles/practice?after=${SEVEN}`);
    cleanup();
    await openPuzzles();
    await begin();
    expect(questions().at(-1)).toBe(`GET /daily/puzzles/practice?after=${SEVEN}`);
  });

  it("begins at the first one where the browser has kept something else", async () => {
    localStorage.setItem(PLACE, "seven");
    await openPuzzles();
    await begin();
    expect([told(), questions()]).toEqual(["What to play?", ["GET /daily/puzzles/practice"]]);
  });

  it("goes on also where the browser keeps nothing", async () => {
    await openPuzzles();
    await begin();
    await choose("0-1");
    localStorage.removeItem(PLACE);
    await press(next());
    expect(questions().at(-1)).toBe(`GET /daily/puzzles/practice?after=${SEVEN}`);
  });

  it("at midnight has the puzzle on the stage answered first, and then the new day is there", async () => {
    await openPuzzles();
    await begin();
    server.turnTo([PUZZLES.two, PUZZLES.follow, PUZZLES.twice]);
    // On another device it has been begun already.
    server.choices.set(1, 0);
    await pass(HALF_A_DAY + 100);
    expect([told(), button("2-2") !== null]).toEqual(["What to play?", true]);
    await choose("2-2");
    expect([told(), next()]).toEqual(["The best choice", null]);
    await press(button("Continue"));
    expect([told(), marks()]).toEqual(["What to play?", "1 of 3 answered: Right"]);
  });

  it("goes back to the day when its puzzle is not open any more", async () => {
    await openPuzzles();
    await begin();
    server.practice = [];
    server.turnTo([PUZZLES.seven, PUZZLES.follow, PUZZLES.twice]);
    await choose("2-2");
    await pass(100);
    expect([told(), marks(), daily().queryByRole("alert")]).toEqual(["What to play?", "0 of 3 answered", null]);
  });

  it("says when a puzzle or an answer did not come, and can be tried again", async () => {
    await openPuzzles();
    isCut = true;
    await begin();
    expect([isDone(), daily().getByRole("alert").textContent]).toEqual([true, "The puzzles could not be loaded."]);
    isCut = false;
    await begin();
    isCut = true;
    await choose("2-2");
    expect([told(), daily().getByRole("alert").textContent]).toEqual(["What to play?", "Your answer did not arrive. Try again."]);
    isCut = false;
    let answers = (): void => undefined;
    holds = new Promise((resolve) => (answers = resolve));
    await choose("2-2");
    expect(daily().queryByRole("alert"), "asked again").toBeNull();
    answers();
    await pass(10);
    expect([told(), daily().queryByRole("alert")]).toEqual(["The best choice", null]);
    isCut = true;
    await press(next());
    expect([told(), daily().getByRole("alert").textContent]).toEqual(["The best choice", "The puzzles could not be loaded."]);
    isCut = false;
    await press(next());
    expect([told(), daily().queryByRole("alert")]).toEqual(["What to play?", null]);
  });

  it("says it too when the server has none for practice", async () => {
    server.practice = [];
    await openPuzzles();
    await begin();
    expect([isDone(), daily().getByRole("alert").textContent]).toEqual([true, "The puzzles could not be loaded."]);
  });

  it("goes with the switch, also when only the server's refusal tells of it", async () => {
    await openPuzzles();
    await begin();
    server.isOn = false;
    await choose("2-2");
    await pass(100);
    expect(tabs()).toEqual(["Tasks", "Wheel", "Tree"]);
  });

  it("does not come back with an answer that was on its way when the player left", async () => {
    await openPuzzles();
    await begin();
    const comes = late("POST");
    await choose("2-2");
    await press(button("Back"));
    comes();
    await pass(100);
    expect(isDone()).toBe(true);
  });

  it("leads the keyboard to its first tile, and back to the finished day", async () => {
    await openPuzzles();
    button("Practice")!.focus();
    await begin();
    expect(document.activeElement!.getAttribute("aria-label")).toBe("0-1");
    button("Back")!.focus();
    await press(button("Back"));
    expect(document.activeElement!.getAttribute("role")).toBe("status");
  });
});

describe("while the answer rises", () => {
  beforeEach(() => {
    isLess = false;
    server.choices.set(1, 2).set(2, 0);
  });

  it("neither the mark nor the coins tell it first", async () => {
    await openPuzzles();
    await choose("2-4", "4");
    expect(server.coins).toBe(101_000);
    expect([marks(), purse()]).toEqual(["2 of 3 answered: Right, Right", 100_000]);
    // It makes room, it rises, and the purse counts up: each begins once the one before is drawn.
    for (const step of [500, 1_400, 1_000]) await pass(step);
    expect([marks(), purse()]).toEqual(["3 of 3 answered: Right, Right, Right", 101_000]);
  });

  it("nor do the numbers that count, nor how many found it", async () => {
    server.others = { answered: 3, right: 1 };
    const words = () => document.querySelector(".pzSide")!.textContent;
    await openPuzzles();
    await choose("2-4", "4");
    expect(words()).toContain("Right: 2 of 2");
    expect(words()).not.toMatch(/found it|Best run/u);
    for (const step of [500, 1_400]) await pass(step);
    expect(words()).toMatch(/50% found it.*Right: 3 of 3Best run: 1 day/u);
  });

  it("nor do the words of an answer that was given before", async () => {
    server.choices.clear();
    await openPuzzles();
    server.choices.set(1, 0);
    await choose("0-1");
    expect(daily().queryByText(BEFORE)).toBeNull();
    for (const step of [500, 1_400]) await pass(step);
    expect(daily().queryByText(BEFORE)).not.toBeNull();
  });

  it("nothing is heard of the coins in a page that is hidden", async () => {
    await openPuzzles();
    await choose("2-4", "4");
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    for (const step of [500, 1_400, 1_000]) await pass(step);
    expect(purse()).toBe(101_000);
    expect(soundEffects.play).not.toHaveBeenCalledWith("coinClaim");
  });

  it("the coins are in the purse at once when the window is closed", async () => {
    await openPuzzles();
    await choose("2-4", "4");
    await press(daily().getByRole("button", { name: "Close" }));
    await pass(1_000);
    expect([document.querySelector(".dailyWindow"), purse()]).toEqual([null, 101_000]);
  });

  it("and also when it was closed before the server had answered", async () => {
    let answers = (): void => undefined;
    holds = new Promise((resolve) => (answers = resolve));
    await openPuzzles();
    await choose("2-4", "4");
    await press(daily().getByRole("button", { name: "Close" }));
    await pass(1_000);
    answers();
    await pass(1_000);
    expect(purse()).toBe(101_000);
  });
});

describe("an answer that goes wrong", () => {
  it("is said to have not arrived, and the question can be answered again", async () => {
    await openPuzzles();
    vi.mocked(fetch).mockImplementationOnce(async () => Response.json({ error: "rate_limited" }, { status: 429 }));
    await choose("1-1");
    expect([told(), daily().getByRole("alert").textContent]).toEqual(["What to play?", "Your answer did not arrive. Try again."]);
    let answers = (): void => undefined;
    holds = new Promise((resolve) => (answers = resolve));
    await choose("0-1");
    expect(daily().queryByRole("alert"), "asked again").toBeNull();
    answers();
    await pass(10);
    expect([told(), daily().queryByRole("alert")]).toEqual(["The best choice", null]);
  });

  it("is told by itself when the server had it after all, with its coins", async () => {
    server.choices.set(1, 2).set(2, 0);
    await openPuzzles();
    vi.mocked(fetch).mockImplementationOnce(async (url, init) => {
      await serve(String(url), init);
      throw new TypeError("cut off");
    });
    await choose("2-4", "4");
    await pass(100);
    expect([marks(), daily().queryByRole("alert"), purse()]).toEqual(["3 of 3 answered: Right, Right, Right", null, 101_000]);
  });

  it("was given on another device before: the first one is shown, and said to be the first", async () => {
    await openPuzzles();
    server.choices.set(1, 0);
    await choose("0-1");
    expect([told(), marks()]).toEqual(["There was a better one", "1 of 3 answered: Wrong"]);
    expect(daily().queryByText(BEFORE)).not.toBeNull();
    await press(next());
    expect(daily().queryByText(BEFORE)).toBeNull();
  });

  it("comes after midnight: the new day's puzzles stand there", async () => {
    await openPuzzles();
    // The computer has slept over it: its timers are late.
    vi.setSystemTime(NOON + HALF_A_DAY + 1_000);
    server.turnTo([PUZZLES.two, PUZZLES.follow, PUZZLES.twice]);
    await choose("1-1");
    await pass(100);
    expect([told(), marks(), daily().queryByRole("alert")]).toEqual(["What to play?", "0 of 3 answered", null]);
    expect(server.choices.size).toBe(0);
  });
});

describe("answers that cross on their way", () => {
  it("leave a puzzle answered when the day as it was before comes last", async () => {
    await visit();
    const comes = late("GET");
    await press(calendar());
    await choose("0-1");
    comes();
    await pass(100);
    expect([told(), marks()]).toEqual(["The best choice", "1 of 3 answered: Right"]);
  });

  it("leave the new day where it is when an answer of the old one comes after it, and its coins come too", async () => {
    server.choices.set(1, 2).set(2, 0);
    vi.setSystemTime(NOON + HALF_A_DAY - 60_000);
    await openPuzzles();
    const comes = late("POST");
    await choose("2-4", "4");
    server.turnTo([PUZZLES.two, PUZZLES.follow, PUZZLES.twice]);
    await pass(120_000);
    comes();
    await pass(100);
    await pass(1_000);
    expect([told(), marks(), purse()]).toEqual(["What to play?", "0 of 3 answered", 101_000]);
  });
});

it("is there at once when the window is opened before the lobby is at rest", async () => {
  localStorage.setItem("domino-poker-auth-token", `puzzles-${(visits += 1)}`);
  render(<AppShell />);
  await pass(200);
  await press(calendar());
  await vi.dynamicImportSettled();
  await pass(10);
  expect(tabs()).toContain("Puzzles");
});

it("comes with the account, and goes with it", async () => {
  // As the shell's: the same function for a guest and for an account.
  const account = { getToken: () => "token", applyBalance: () => () => undefined, refresh: () => undefined };
  const own = { audio: { play: () => undefined } as unknown as AudioSettings, labels: getAppStrings("en"), locale: "en" } as const;
  const page = renderHook((status: AuthStatus) => usePuzzlesTab({ ...account, status }, own).tabs.map(({ id }) => id), { initialProps: "anonymous" });
  const settle = async () => {
    await pass(3_000);
    await vi.dynamicImportSettled();
    await pass(10);
  };
  await settle();
  expect([page.result.current, server.asked]).toEqual([[], []]);
  page.rerender("authenticated");
  await settle();
  await settle();
  expect(page.result.current).toEqual(["puzzles"]);
  page.rerender("anonymous");
  await settle();
  expect(page.result.current).toEqual([]);

  // They leave while their puzzles are on the way.
  const comes = late("GET");
  page.rerender("authenticated");
  await pass(10);
  page.rerender("anonymous");
  comes();
  await settle();
  expect(page.result.current).toEqual([]);
});
