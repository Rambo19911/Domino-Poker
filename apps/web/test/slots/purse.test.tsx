// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "../../components/AppShell";
import type { GameAppOptions } from "../../components/slots/app/GameApp";
import { soundEffects } from "../../lib/audio/soundEffects";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { PUBLIC_KEY } from "../publicKey";
import { stubPen } from "../slam/table";
import { outside } from "../teams/answers";
import { REELS_MS, WIN_MS, withoutDrawing } from "./openGame";

/** The purse in the lobby and the balance in Domino Slots beside each other, in the whole game but for the drawing of the slots. */

let game: GameAppOptions;
/** The pictures of the slots come when this does. */
let pictures: Promise<void>;
vi.mock("../../components/slots/app/GameApp", () => ({
  GameApp: {
    start: async (options: GameAppOptions) => {
      game = options;
      await pictures;
      withoutDrawing(options.host, options.store, options.controller);
      options.controller.boot();
      return { destroy: () => undefined };
    }
  }
}));

const START = 100_000;
const BET = 220;
const GIFT = 7_000;

/** The account, as the server keeps it. */
const account = { coins: START, spins: new Map<string, number>() };
/** What the next spins win, one after another. */
let wins: number[] = [];
/** The answers to spins do not arrive. */
let isLost = false;
/** The answers to spins arrive when this does. */
let slowLine: Promise<void>;

/** Plays a spin once, and answers as often as it is asked: with the coins there are by then. */
function spin({ spinId, lineBet }: { readonly spinId: string; readonly lineBet: number }): object {
  if (!account.spins.has(spinId)) {
    account.spins.set(spinId, wins.shift() ?? 0);
    account.coins += account.spins.get(spinId)! - BET;
  }
  const payout = account.spins.get(spinId)!;
  return { applied: true, balance: account.coins, spin: { spinId, lineBet, totalBet: BET, payout, grid: [], lines: [], jackpotCount: 0, scatterWin: 0, mathVersion: "v3" } };
}

async function serve(url: string, init?: RequestInit): Promise<Response> {
  const user = { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-01" };
  switch (new URL(url).pathname) {
    case "/auth/me":
      return Response.json({ user, stats: null, balance: account.coins });
    case "/switches":
      return Response.json({ off: [] });
    case "/teams/mine":
      return Response.json(outside());
    case "/slots/spin": {
      const answer = spin(JSON.parse(String(init!.body)));
      await slowLine;
      if (isLost) throw new TypeError("cut off");
      return Response.json(answer);
    }
    default:
      return new Promise(() => undefined);
  }
}

const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** What the purse in the lobby says. */
const purse = (): number => Number(document.querySelector(".lobbyProfileBalance")!.getAttribute("aria-label")!.replace(/\D/gu, ""));
/** What the slots show themselves. */
const onScreen = (): number => Number(document.querySelector(".slotsDialog")!.textContent!.match(/Balance: ([\d,]+) coins/u)![1]!.replaceAll(",", ""));
const press = async (element: Element | null): Promise<void> => {
  fireEvent.click(element!);
  await pass(10);
};
const pressSpin = (): Promise<void> => press(document.querySelector('.slotsDialog button[aria-label="Spin"]'));
const close = async (): Promise<void> => {
  await press(screen.getByRole("button", { name: "Close" }));
  await pass(1_000);
  expect(document.querySelector(".slotsDialog")).toBeNull();
};
const line = (): StubSocket => StubSocket.all.find(({ url }) => url.endsWith("/social"))!;
const lineOpens = (): void => act(() => line().emit({ type: "SOCIAL_STATE", now: 1, online: [], unread: { letters: 0, requests: 0, friends: 0, team: 0, teamRequests: 0 } }));

/** The leader gives coins of the team. */
function gift(): void {
  account.coins += GIFT;
  act(() => line().emit({ type: "SOCIAL_COINS", balance: account.coins }));
}

const isReady = (): boolean => document.querySelector('.slotsDialog button[aria-label="Spin"]') !== null;

async function open(): Promise<void> {
  await openLobby();
  await openSlots();
}

async function openLobby(): Promise<void> {
  render(<AppShell />);
  await pass(200);
  act(() => void line().up());
  lineOpens();
  await pass(100);
}

async function openSlots(isThere = isReady): Promise<void> {
  await press(document.querySelector(".lobbySlotsButton"));
  // The game comes as a file of its own.
  await vi.waitFor(async () => {
    await pass(10);
    expect(isThere()).toBe(true);
  }, 20_000);
}

let visits = 0;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "requestAnimationFrame", "cancelAnimationFrame"] });
  Object.assign(account, { coins: START, spins: new Map() });
  wins = [];
  isLost = false;
  slowLine = Promise.resolve();
  pictures = Promise.resolve();
  stubPen();
  stubSockets();
  localStorage.clear();
  // What is known of one account stays on the page: each test has one of its own.
  localStorage.setItem("domino-poker-auth-token", `slots-${(visits += 1)}`);
  localStorage.setItem("domino-poker-locale", "en");
  vi.spyOn(soundEffects, "play").mockImplementation(() => undefined);
  vi.spyOn(soundEffects, "loadPlace").mockImplementation(() => undefined);
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal("fetch", vi.fn(serve));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each([
  { what: "wins", win: 660 },
  { what: "wins less than its bet", win: 110 },
  { what: "wins nothing", win: 0 }
])("a spin that $what", ({ win }) => {
  it("leaves a gift that comes while the reels turn in the purse, and tells its own end only when they stand", async () => {
    wins = [win];
    await open();
    await pressSpin();
    expect([purse(), onScreen()]).toEqual([START, START - BET]);
    gift();
    expect([purse(), onScreen()]).toEqual([START + GIFT, START + GIFT - BET]);
    await pass(REELS_MS);
    expect([purse(), onScreen()]).toEqual([account.coins, account.coins]);
    await pass(WIN_MS);
    expect([purse(), onScreen()]).toEqual([START + GIFT - BET + win, START + GIFT - BET + win]);
  });

  it("does not tell its end in the slots when a gift comes before its answer: that sum has the spin in it already", async () => {
    wins = [win];
    await open();
    let cutOff!: (why: Error) => void;
    slowLine = new Promise((_, reject) => (cutOff = reject));
    await pressSpin();
    gift();
    expect([game.store.getState().phase, onScreen()]).toEqual(["REQUESTING", START]);
    // The game asks a second time by itself.
    slowLine = Promise.resolve();
    cutOff(new TypeError("cut off"));
    await pass(10);
    expect([game.store.getState().phase, onScreen()]).toEqual(["SPINNING", START + GIFT - BET]);
    await pass(REELS_MS);
    expect(onScreen()).toBe(START + GIFT - BET + win);
  });

  it("is in the purse with the gift as soon as the slots are left", async () => {
    wins = [win];
    await open();
    await pressSpin();
    gift();
    await close();
    expect(purse()).toBe(START + GIFT - BET + win);
    await pass(REELS_MS + WIN_MS);
    expect(purse()).toBe(account.coins);
  });

  it("changes nothing in the purse when it is shown at last and the purse has it already: its first answer was lost", async () => {
    wins = [win];
    await open();
    isLost = true;
    await pressSpin();
    expect([purse(), onScreen()]).toEqual([START, START]);
    // The line comes back, and the page asks for the account.
    isLost = false;
    lineOpens();
    await pass(100);
    expect(purse()).toBe(account.coins);
    await pressSpin();
    expect([game.store.getState().phase, purse(), onScreen()]).toEqual(["SPINNING", account.coins, START - BET]);
    gift();
    expect([purse(), onScreen()]).toEqual([account.coins, START + GIFT - BET]);
    await pass(REELS_MS + WIN_MS);
    expect([account.spins.size, purse(), onScreen()]).toEqual([1, account.coins, START + GIFT - BET + win]);
  });
});

it("tells of each of the auto spins when its own reels stand, with a gift in every one", async () => {
  wins = [660, 0, 110, 0, 220, 4_400, 0, 110, 0, 660];
  await open();
  await press(document.querySelector('.slotsDialog button[aria-label="Auto spin"]'));
  await press(document.querySelector('.slotsDialog button[aria-label="10 auto spins"]'));
  await pass(150);
  for (let nth = 1; nth <= 10; nth += 1) {
    expect([account.spins.size, game.store.getState().phase]).toEqual([nth, "SPINNING"]);
    const before = [purse(), onScreen()];
    gift();
    expect([purse(), onScreen()]).toEqual(before.map((coins) => coins + GIFT));
    await pass(REELS_MS);
    expect([purse(), onScreen()]).toEqual([account.coins, account.coins]);
    await pass(WIN_MS);
  }
  expect([account.spins.size, purse()]).toEqual([10, account.coins]);
});

it("shows a gift in the slots at once, also one that came while their pictures were loading", async () => {
  await openLobby();
  let come!: () => void;
  pictures = new Promise((resolve) => (come = resolve));
  const last = game;
  await openSlots(() => game !== last);
  gift();
  come();
  await pass(10);
  expect([isReady(), onScreen()]).toEqual([true, START + GIFT]);
  gift();
  expect([purse(), onScreen()]).toEqual([START + 2 * GIFT, START + 2 * GIFT]);
});

it.each([
  { what: "go on with the coins of a gift, though without them there were too few", isGiven: true, played: 10 },
  { what: "stop when there are too few coins for the next one", isGiven: false, played: 1 }
])("auto spins $what", async ({ isGiven, played }) => {
  account.coins = BET + 80;
  await open();
  await press(document.querySelector('.slotsDialog button[aria-label="Auto spin"]'));
  await press(document.querySelector('.slotsDialog button[aria-label="10 auto spins"]'));
  await pass(150);
  if (isGiven) gift();
  await pass(12 * (REELS_MS + WIN_MS + 50));
  const left = BET + 80 + (isGiven ? GIFT : 0) - played * BET;
  expect([account.spins.size, purse(), onScreen()]).toEqual([played, left, left]);
});
