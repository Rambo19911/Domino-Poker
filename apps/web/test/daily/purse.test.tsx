// @vitest-environment happy-dom
import type { TreeView, WheelView } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "../../components/AppShell";
import { soundEffects } from "../../lib/audio/soundEffects";
import { outside } from "../teams/answers";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { PUBLIC_KEY } from "../publicKey";
import { stubPen } from "../slam/table";

/** The purse in the lobby while a prize is shown, in the whole game: what the server has is told by it, and coins of others come meanwhile. */

const DAY = "20261230";
const PRIZE = 6_000;
const FRUIT = [{ day: "20261227", coins: 1_000 }, { day: "20261228", coins: 1_000 }, { day: "20261229", coins: 1_000 }] as const;
const GIFT = 7_000;

/** The account, as the server keeps it. */
const account = { coins: 0, isSpun: false, isCollected: false };
/** The answer to the next spin does not arrive. */
let isLost = false;

const wheel = (): WheelView => ({ day: DAY, earned: 1, used: account.isSpun ? 1 : 0, next: account.isSpun ? null : `wheel:${DAY}:1`, goldenDays: 1, goldenReady: 0 });
const tree = (): TreeView => ({ step: 1, playedDays: 9, waiting: account.isCollected ? [] : FRUIT, playedToday: true });

/** Pays each once, and answers as often as it is asked. */
function spin(): object {
  if (!account.isSpun) account.coins += PRIZE;
  account.isSpun = true;
  return { spin: { ref: `wheel:${DAY}:1`, stops: [{ sector: 6 }], coins: PRIZE }, balance: account.coins, wheel: wheel() };
}
function collect(): object {
  const paid = tree().waiting;
  account.coins += paid.reduce((sum, { coins }) => sum + coins, 0);
  account.isCollected = true;
  return { paid, balance: account.coins, tree: tree() };
}

async function serve(url: string): Promise<Response> {
  const user = { id: "u1", publicKey: PUBLIC_KEY, username: "Marta", avatar: "avatar-01" };
  switch (new URL(url).pathname) {
    case "/auth/me":
      return Response.json({ user, stats: null, balance: account.coins });
    case "/switches":
      return Response.json({ off: [] });
    case "/teams/mine":
      return Response.json(outside());
    case "/daily/rewards":
      return Response.json({ serverDay: DAY, secondsUntilReset: 9_000, wheel: wheel(), tree: tree() });
    case "/daily/wheel/spin": {
      const answer = spin();
      if (isLost) throw new TypeError("cut off");
      return Response.json(answer);
    }
    case "/daily/tree/collect":
      return Response.json(collect());
    default:
      return new Promise(() => undefined);
  }
}

const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** What the purse in the lobby says; it counts up to it. */
const purse = (): number => Number(document.querySelector(".lobbyProfileBalance")!.getAttribute("aria-label")!.replace(/\D/gu, ""));
const press = async (element: Element | null): Promise<void> => {
  fireEvent.click(element!);
  await pass(10);
};
const line = (): StubSocket => StubSocket.all.find(({ url }) => url.endsWith("/social"))!;
const lineOpens = (): void => act(() => line().emit({ type: "SOCIAL_STATE", now: 1, online: [], unread: { letters: 0, requests: 0, friends: 0, team: 0, teamRequests: 0 } }));

/** The leader gives coins of the team. */
function gift(): void {
  account.coins += GIFT;
  act(() => line().emit({ type: "SOCIAL_COINS", balance: account.coins }));
}
const mainButton = (): Element | null => document.querySelector(".dailySide .dailyMainButton");
const isPaid = (): boolean => document.querySelector<HTMLElement>(".dailySide .sideResult")?.dataset.prize !== undefined;

/** The window of daily rewards, on the wheel or on the tree. */
async function open(tab: "Wheel" | "Tree"): Promise<void> {
  render(<AppShell />);
  await pass(200);
  act(() => void line().up());
  lineOpens();
  await pass(100);
  await press(document.querySelector(".lobbyDailyButton"));
  await press(screen.getByRole("tab", { name: new RegExp(tab, "u") }));
}

let visits = 0;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "requestAnimationFrame", "cancelAnimationFrame"] });
  Object.assign(account, { coins: 100_000, isSpun: false, isCollected: false });
  isLost = false;
  stubPen();
  stubSockets();
  localStorage.clear();
  // What is known of one account stays on the page: each test has one of its own.
  localStorage.setItem("domino-poker-auth-token", `purse-${(visits += 1)}`);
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
  { what: "the wheel turns", tab: "Wheel", prize: PRIZE, turn: 4_600 },
  { what: "the fruit falls", tab: "Tree", prize: 3_000, turn: 620 }
] as const)("while $what", ({ tab, prize, turn }) => {
  it("has the team's gift in the purse at once, the prize when it is over, and then both", async () => {
    await open(tab);
    await press(mainButton());
    expect([isPaid(), purse()]).toEqual([false, 100_000]);
    gift();
    expect([isPaid(), purse()]).toEqual([false, 100_000 + GIFT]);
    await pass(turn);
    expect([isPaid(), purse()]).toEqual([true, 100_000 + GIFT + prize]);
    expect(purse()).toBe(account.coins);
  });

  it("has all of the account's coins in the purse as soon as the window is closed", async () => {
    await open(tab);
    await press(mainButton());
    gift();
    await press(screen.getByRole("button", { name: "Close" }));
    await pass(1_000);
    expect([document.querySelector(".dailyWindow"), purse()]).toEqual([null, account.coins]);
  });
});

it("takes nothing off the purse while a prize is shown that is in it already", async () => {
  await open("Wheel");
  isLost = true;
  await press(mainButton());
  // The line comes back, and the page asks for the account.
  lineOpens();
  await pass(100);
  expect(purse()).toBe(100_000 + PRIZE);
  isLost = false;
  await press(mainButton());
  expect([isPaid(), purse()]).toEqual([false, 100_000 + PRIZE]);
  await pass(4_600);
  expect([isPaid(), purse()]).toEqual([true, 100_000 + PRIZE]);
});
