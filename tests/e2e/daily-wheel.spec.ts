import { spinCoins, WHEEL_FIELDS, type WheelStop } from "@domino-poker/shared";
import { expect, type Browser, type Page } from "@playwright/test";
import { test } from "./strong-computer";

import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { startRelease, type ReleaseServer } from "./release-server";
import { PAGE_VERSION } from "./update-mocks";

// The Daily Wheel from the lobby, against a real game server with SQLite of its own: a game
// finished gives a spin, and the spin gives coins, once. Only where the wheel stands is the
// test's, so that the arrows and the ring come for sure. One player's day: each test goes on
// where the one before it ended.

test.describe.configure({ mode: "serial" });
// The games are played at their own pace: the server counts none that was over too soon.
test.setTimeout(300_000);

const sector = (id: (typeof WHEEL_FIELDS)[number]["id"]): WheelStop => ({ sector: WHEEL_FIELDS.findIndex((field) => field.id === id) });
const ARROWS_THEN_TILE = [sector("respin"), sector("15")];
const TOP_OF_RING = [sector("00"), { ring: 0 }];

const COMPUTER = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };

let server: ReleaseServer;
let token: string;

test.beforeAll(async () => {
  server = await startRelease();
  const before = process.env.NODE_OPTIONS;
  process.env.NODE_OPTIONS = `${before ?? ""} --import ${drawing([...ARROWS_THEN_TILE, ...TOP_OF_RING])}`;
  try {
    await server.become(PAGE_VERSION, {});
  } finally {
    if (before === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = before;
  }
  token = await server.register("nora");
});
test.afterAll(() => server.stop());

/** A module for the server to load first: `randomInt(fields)`, which only the wheel asks with one number, gives these stops in turn. */
function drawing(stops: readonly WheelStop[]): string {
  const numbers = stops.map((stop) => ("ring" in stop ? stop.ring : stop.sector));
  const code = `
    import crypto from "node:crypto";
    import { syncBuiltinESMExports } from "node:module";
    const { randomInt } = crypto;
    const numbers = ${JSON.stringify(numbers)};
    crypto.randomInt = (...asked) => (asked.length === 1 && numbers.length > 0 ? numbers.shift() : randomInt(...asked));
    syncBuiltinESMExports();`;
  return `data:text/javascript,${encodeURIComponent(code)}`;
}

/** The player's own browser on one of their devices, at the lobby. */
async function visit(browser: Browser, viewport: typeof COMPUTER, hash = ""): Promise<Page> {
  const context = await browser.newContext({ viewport, reducedMotion: "reduce", locale: "en-GB" });
  await server.serve(context);
  await context.addInitScript((mine) => localStorage.setItem("domino-poker-auth-token", mine), token);
  await context.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: "nextjs-portal { display: none }" }))));
  const page = await context.newPage();
  await page.goto(`/${hash}`);
  return page;
}

const calendar = (page: Page) => page.locator(".lobbyDailyButton");
const rewards = (page: Page) => page.getByRole("dialog", { name: "Daily Rewards" });
const tab = (page: Page, name: string) => rewards(page).getByRole("tab", { name });
const told = (page: Page) => rewards(page).getByRole("status");
const button = (page: Page, name: string) => rewards(page).getByRole("button", { name, exact: true });
const marks = (page: Page, ready: number, used: number) => rewards(page).getByRole("img", { name: `Spins today: ${ready} ready, ${used} used, 3 at most` });
const coins = (amount: number): string => amount.toLocaleString("en-GB");

/** Opens the window once the server has said what waits: from then on it has its tabs. */
async function openRewards(page: Page): Promise<void> {
  await expect(async () => {
    if (!(await rewards(page).isVisible())) await calendar(page).click({ timeout: 1_000 });
    await expect(tab(page, "Wheel")).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 40_000 });
}

async function balance(): Promise<number> {
  const response = await fetch(`${server.origin}/auth/me`, { headers: { authorization: `Bearer ${token}` } });
  return ((await response.json()) as { balance: number }).balance;
}

/** Presses the first of these that can be pressed, again and again, until the game's end is on the screen. */
async function playUntil(page: Page, end: string, choices: readonly string[]): Promise<void> {
  await expect(async () => {
    for (const choice of choices) {
      const first = page.locator(choice).first();
      if (!(await first.isVisible())) continue;
      await first.click({ timeout: 250 }).catch(() => undefined);
      break;
    }
    expect(await page.locator(end).count()).toBeGreaterThan(0);
  }).toPass({ timeout: 240_000, intervals: [100] });
}

test("no spin before a game; a game against bots gives one, the arrows spin again, and it is paid once on two devices", async ({ browser }) => {
  const computer = await visit(browser, COMPUTER);
  await openRewards(computer);
  await expect(tab(computer, "Tasks")).toHaveAttribute("aria-selected", "true");
  await tab(computer, "Wheel").click();
  await expect(told(computer)).toHaveText("Play for a spin");
  await expect(marks(computer, 0, 0)).toBeVisible();
  await expect(calendar(computer)).not.toHaveAttribute("data-claimable");
  await button(computer, "Play a game").click();
  await expect(rewards(computer)).toHaveCount(0);

  const fewer = computer.getByRole("button", { name: "Decrease rounds" }).first();
  while (await fewer.isEnabled()) await fewer.click();
  await computer.getByRole("button", { name: "Play", exact: true }).first().click();
  await playUntil(computer, ".finalScores", [".bidDialog .bidButton:enabled", ".numberDialog .numberChoices button:enabled", ".summaryDialog:has(table) .primaryButton", ".humanTileButton.valid, .mpmHandTile.valid"]);
  await computer.locator(".summaryDialog .primaryButton").click();

  await expect(calendar(computer)).toHaveAttribute("data-claimable");
  await openRewards(computer);
  await expect(tab(computer, "Wheel")).toHaveAttribute("aria-selected", "true");
  await expect(tab(computer, "Wheel")).toBeFocused();
  await expect(told(computer)).toHaveText("1 spin ready");
  const phone = await visit(browser, PHONE);
  await openRewards(phone);
  await expect(told(phone)).toHaveText("1 spin ready");

  const before = await balance();
  const won = spinCoins(ARROWS_THEN_TILE);
  await expect(computer.locator(".lobbyProfile")).toContainText(coins(before));
  await computer.emulateMedia({ reducedMotion: "no-preference" });
  await button(computer, "Spin").click();
  await expect(button(computer, "Skip")).toBeVisible();
  await expect(told(computer)).toHaveText("+500 and a new spin", { timeout: 15_000 });
  expect(await balance(), "paid before the wheel stands").toBe(before + won);
  await expect(computer.locator(".lobbyProfile")).toContainText(coins(before));
  await expect(told(computer)).toHaveText(`+${coins(won)}`, { timeout: 15_000 });
  await expect(computer.locator(".lobbyProfile")).toContainText(coins(before + won));
  await expect(marks(computer, 0, 1)).toBeVisible();
  await expect(button(computer, "Play a game")).toBeVisible();

  // The phone does not know yet: it is shown the spin that was made, and nothing is paid again.
  await button(phone, "Spin").click();
  await expect(told(phone)).toHaveText(`+${coins(won)}`);
  await expect(marks(phone, 0, 1)).toBeVisible();
  expect(await balance()).toBe(before + won);
  await phone.reload();
  await expect(phone.locator(".lobbyProfile")).toContainText(coins(before + won));
  await openRewards(phone);
  await tab(phone, "Wheel").click();
  await expect(told(phone)).toHaveText("Play for a spin");
  await expect(marks(phone, 0, 1)).toBeVisible();
  for (const page of [computer, phone]) await page.context().close();
});

test("a match of Classic against bots gives the next spin, and 0-0 opens the ring", async ({ browser }) => {
  test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);
  const page = await visit(browser, COMPUTER, "#classic");
  const setup = page.getByRole("dialog", { name: "Classic Domino" });
  for (const choice of ["Easy", "50", "Play"]) await setup.getByRole("button", { name: choice, exact: true }).click();
  await expect(page.locator("main.classicScreen")).toBeVisible();
  await playUntil(page, ".finalScores", ['button:text-is("Skip")', 'button:text-is("Next round"), button:text-is("See the result")', '[aria-label="Place at the left end"]', ".classicHandTile.can"]);
  await page.getByRole("dialog").getByRole("button", { name: "Back to lobby" }).click();

  await expect(calendar(page)).toHaveAttribute("data-claimable");
  await openRewards(page);
  await expect(told(page)).toHaveText("1 spin ready");
  await expect(marks(page, 1, 1)).toBeVisible();
  const before = await balance();
  const won = spinCoins(TOP_OF_RING);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await button(page, "Spin").click();
  await expect(told(page)).toHaveText("The ring opens", { timeout: 15_000 });
  await button(page, "Skip").click();
  await expect(told(page)).toHaveText(`+${coins(won)}`);
  await expect(marks(page, 0, 2)).toBeVisible();
  await expect(page.locator(".lobbyProfile")).toContainText(coins(before + won));
  expect(await balance()).toBe(before + won);
  await page.context().close();
});
