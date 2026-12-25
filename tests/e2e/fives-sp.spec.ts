import { randomBytes } from "node:crypto";

import { expect, test, type Browser, type Page } from "@playwright/test";

import { FIVES_SERVER, FIVES_SERVER_NOTE, playIfMyTurn } from "./fives-run";
import { newcomer } from "./newcomer";
import { serverOrigin } from "./ports";

// All Fives against bots as a signed-in player has it: the server deals the match, and one
// played to its end gives a spin of the Daily Wheel; one that was left gives none.

test.skip(!FIVES_SERVER, FIVES_SERVER_NOTE);
// Played at its own pace: the server counts no match that was over too soon.
test.setTimeout(6 * 60_000);

const SIZES = [
  { name: "computer", width: 1366, height: 768 },
  { name: "phone", width: 390, height: 844 }
] as const;

/** A new player's browser with a match of All Fives to 50 against Easy bots on the table. */
async function atTheTable(browser: Browser, { width, height }: (typeof SIZES)[number]): Promise<Page> {
  const username = `fives${randomBytes(3).toString("hex")}`;
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  const registered = await context.request.post(`${serverOrigin}/auth/register`, { headers: newcomer(), data: { username, password: "Fives-e2e-1234", email: `${username}@example.com` } });
  expect(registered.ok(), `register failed: ${registered.status()}`).toBe(true);
  const { token } = (await registered.json()) as { token: string };
  await context.addInitScript((mine) => window.localStorage.setItem("domino-poker-auth-token", mine), token);
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto("/#fives");
  const setup = page.getByRole("dialog", { name: "All Fives" });
  await setup.getByRole("button", { name: "Easy" }).click();
  await setup.getByRole("button", { name: "50", exact: true }).click();
  await setup.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("main", { name: "All Fives table" })).toBeVisible();
  return page;
}

const laid = (page: Page) => page.locator(".classicLine .classicTile").count();

/** What the wheel says of the day's spins, asked from the lobby. */
async function expectSpins(page: Page, words: string, ready: number): Promise<void> {
  const rewards = page.getByRole("dialog", { name: "Daily Rewards" });
  await page.locator(".lobbyDailyButton:visible").click();
  await rewards.getByRole("tab", { name: "Wheel" }).click();
  await expect(rewards.getByRole("status")).toHaveText(words);
  await expect(rewards.getByRole("img", { name: `Spins today: ${ready} ready, 0 used, 3 at most` })).toBeVisible();
}

for (const size of SIZES) {
  test(`a match played to its end gives a spin, on a ${size.name}`, async ({ browser }) => {
    const page = await atTheTable(browser, size);
    const result = page.getByRole("dialog").filter({ hasText: "Game over" });
    const finished = page.waitForResponse("**/classic/solo/finish", { timeout: 5 * 60_000 });
    await expect(async () => {
      await playIfMyTurn(page);
      for (const name of ["Next round", "See the result", "Skip"]) {
        const button = page.getByRole("button", { name, exact: true });
        if (await button.isVisible()) await button.click({ timeout: 1_000 }).catch(() => undefined);
      }
      expect(await result.count()).toBe(1);
    }).toPass({ timeout: 5 * 60_000, intervals: [200] });

    const points = (await result.locator(".finalScores dd").allTextContents()).map(Number);
    expect(points).toHaveLength(4);
    expect(points[0]).toBeGreaterThanOrEqual(50);
    expect((await finished).status()).toBe(200);
    await result.getByRole("button", { name: "Back to lobby" }).click();
    await expectSpins(page, "1 spin ready", 1);
  });
}

test("a match that was left gives no spin", async ({ browser }) => {
  const page = await atTheTable(browser, SIZES[0]);
  await expect(async () => {
    await playIfMyTurn(page);
    expect(await laid(page)).toBeGreaterThan(5);
  }).toPass({ timeout: 60_000, intervals: [200] });
  await page.getByRole("button", { name: "Exit" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Exit" }).click();
  await expect(page.locator(".lobbyContent")).toBeVisible();
  await expectSpins(page, "Play for a spin", 0);
});
