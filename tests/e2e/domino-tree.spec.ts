import { TREE_STEPS } from "@domino-poker/shared";
import { expect, type Browser, type Page } from "@playwright/test";
import { test } from "./strong-computer";

import { bestLine, click, dealOn, play, tap, type Press } from "./pyramid-run";
import { startRelease, type ReleaseServer } from "./release-server";
import { PAGE_VERSION } from "./update-mocks";

// The Domino Tree from the lobby, against a real game server with SQLite of its own: an acorn is
// planted for coins, a game finished gives a fruit, the fruit gives coins once, and somebody else
// sees the tree on the player's card. The game is the day's pyramid: it counts as any other, and
// its list leads to the players' cards.

const COMPUTER = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
const PRICE = TREE_STEPS[0]!.price;
const FRUIT = TREE_STEPS[0]!.fruit;
/** More than the first step costs. */
const COINS = 123_456;

test.setTimeout(120_000);

let server: ReleaseServer;
test.beforeAll(async () => {
  server = await startRelease();
  await server.become(PAGE_VERSION, {});
});
test.afterAll(() => server.stop());

/** Starts the server again, and before it opens its database every account in it has this many coins: nobody earns so many in a test. */
async function giveCoins(amount: number): Promise<void> {
  const code = `
    import { DatabaseSync } from "node:sqlite";
    const database = new DatabaseSync(process.env.DATABASE_URL);
    database.exec("UPDATE coin_balances SET balance = ${amount}");
    database.close();`;
  const before = process.env.NODE_OPTIONS;
  process.env.NODE_OPTIONS = `${before ?? ""} --import data:text/javascript,${encodeURIComponent(code)}`;
  try {
    await server.become(PAGE_VERSION, {});
  } finally {
    if (before === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = before;
  }
}

/** Somebody's own browser, at the lobby. */
async function visit(browser: Browser, viewport: typeof COMPUTER, token: string): Promise<Page> {
  const isPhone = viewport === PHONE;
  const context = await browser.newContext({ viewport, reducedMotion: "reduce", locale: "en-GB", hasTouch: isPhone, isMobile: isPhone });
  await server.serve(context);
  await context.addInitScript((mine) => localStorage.setItem("domino-poker-auth-token", mine), token);
  await context.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: "nextjs-portal { display: none }" }))));
  const page = await context.newPage();
  await page.goto("/");
  return page;
}

const calendar = (page: Page) => page.locator(".lobbyDailyButton");
const rewards = (page: Page) => page.getByRole("dialog", { name: "Daily Rewards" });
const tab = (page: Page, name: string) => rewards(page).getByRole("tab", { name });
const told = (page: Page) => rewards(page).getByRole("status");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const layer = (page: Page) => page.locator(".pyramidLayer");
const number = (amount: number): string => amount.toLocaleString("en-GB");
const coinsShown = (page: Page) => page.locator(".lobbyProfile");

/** Opens the window once the server has said what waits: from then on it has its tabs. */
async function openRewards(page: Page): Promise<void> {
  await expect(async () => {
    if (!(await rewards(page).isVisible())) await calendar(page).click({ timeout: 1_000 });
    await expect(tab(page, "Tree")).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 40_000 });
}

/** From the lobby to the day's pyramid and its list. */
async function openPyramid(page: Page, press: Press): Promise<void> {
  await expect(async () => {
    if (!(await layer(page).isVisible())) await press(page.locator("[data-pyramid-branch]:visible"));
    await expect(layer(page)).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 40_000 });
}

test("an acorn is planted, a game gives a fruit, it is collected once, and another player sees the tree on the card", async ({ browser }) => {
  const [noras, bens] = [await server.register("nora"), await server.register("ben")];
  await giveCoins(COINS);
  const balance = async (): Promise<number> => {
    const response = await fetch(`${server.origin}/auth/me`, { headers: { authorization: `Bearer ${noras}` } });
    return ((await response.json()) as { balance: number }).balance;
  };

  const nora = await visit(browser, COMPUTER, noras);
  await openRewards(nora);
  await tab(nora, "Tree").click();
  await expect(told(nora)).toHaveText("Plant your tree");
  await nora.emulateMedia({ reducedMotion: "no-preference" });
  await button(nora, `Plant it for ${number(PRICE)}`).click();
  // The question takes no answer in its first moment.
  await expect(async () => {
    if (await button(nora, "Grow").isVisible()) await button(nora, "Grow").click({ timeout: 1_000 });
    await expect(told(nora)).toHaveText("Seedling", { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await expect(rewards(nora)).toContainText("No fruit now. Finish a game today and one grows.");
  await expect(coinsShown(nora)).toContainText(number(COINS - PRICE));
  expect(await balance()).toBe(COINS - PRICE);
  await expect(calendar(nora)).not.toHaveAttribute("data-claimable");
  await rewards(nora).getByRole("button", { name: "Close" }).click();

  await nora.emulateMedia({ reducedMotion: "reduce" });
  await openPyramid(nora, click);
  await layer(nora).getByRole("button", { name: "Play", exact: true }).click();
  const deal = await dealOn(nora);
  await play(nora, deal, bestLine(deal, 2));
  await nora.getByRole("dialog", { name: "Cleared!" }).getByRole("button", { name: "Done" }).click();
  await button(nora, "Back to the lobby").click();

  await expect(calendar(nora)).toHaveAttribute("data-claimable");
  await openRewards(nora);
  // The game gave a spin too, and the wheel comes first.
  await expect(tab(nora, "Wheel")).toHaveAttribute("aria-selected", "true");
  await tab(nora, "Tree").click();
  const before = await balance();
  await expect(coinsShown(nora)).toContainText(number(before));
  await nora.emulateMedia({ reducedMotion: "no-preference" });
  await rewards(nora).getByText(`Collect ${number(FRUIT)}`, { exact: true }).click();
  await expect(told(nora)).toHaveText(`+${number(FRUIT)}`);
  await expect(coinsShown(nora)).toContainText(number(before + FRUIT));
  await expect(rewards(nora)).toContainText("Collected today. The next fruit grows on your next played day.");
  // The spin still waits, and with motion on the calendar pulses: it never stands still for a press.
  await nora.emulateMedia({ reducedMotion: "reduce" });
  await nora.reload();
  await openRewards(nora);
  await tab(nora, "Tree").click();
  await expect(rewards(nora)).toContainText("Collected today.");
  await expect(rewards(nora).locator(".treeFruit")).toHaveCount(0);
  expect(await balance(), "paid once").toBe(before + FRUIT);

  const ben = await visit(browser, PHONE, bens);
  await openPyramid(ben, tap);
  await layer(ben).getByRole("button", { name: "Profile of nora" }).tap();
  await expect(ben.locator(".playerCardDialog").getByRole("img", { name: "Domino Tree: Seedling" })).toBeVisible();
  for (const page of [nora, ben]) await page.context().close();
});
