import type { DailyRewards } from "@domino-poker/shared";
import { expect, type Page } from "@playwright/test";

import { analystTexts } from "../../apps/web/lib/analyst/texts";
import { dailyTexts } from "../../apps/web/lib/daily/texts";
import type { Locale } from "../../apps/web/lib/i18n";
import { keyOf } from "../../apps/web/test/publicKey";
import { PuzzleServer } from "../../apps/web/test/puzzles/puzzleServer";
import { serverPort } from "./ports";
import { pressUntil } from "./press-until";
import { test } from "./strong-computer";

// The three puzzles of a day in the window of daily rewards, as a player has them: from the lobby to the coins in the purse.
// The server's answers go through its own schemas (`PuzzleServer`); its store and its coins are tested on the server.

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, OPTIONS" };
const REWARDS: DailyRewards = {
  serverDay: "20261231",
  secondsUntilReset: 3_661,
  wheel: { day: "20261231", earned: 3, used: 3, next: null, goldenDays: 4, goldenReady: 0 },
  tree: { step: 2, playedDays: 23, waiting: [], playedToday: true }
};

test.setTimeout(120_000);

/** An account's page before the puzzles' server. */
async function visit(page: Page, server: PuzzleServer, account: { language: Locale } = { language: "en" }): Promise<void> {
  const answers = (): Readonly<Record<string, unknown>> => ({
    "/auth/me": { user: { id: "puzzles-e2e", publicKey: keyOf("Marta"), username: "Marta", avatar: "avatar-02" }, stats: null, rankBadge: null, balance: server.coins, language: account.language },
    "/daily/rewards": REWARDS
  });
  await page.route((url) => Number(url.port) === serverPort, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const { pathname: path, search } = new URL(request.url());
    const reply = server.reply(request.method(), path + search, request.postDataJSON());
    const body = reply === null ? answers()[path] : reply.body;
    return route.fulfill({ status: reply?.status ?? (body === undefined ? 404 : 200), headers: CORS, json: body ?? { error: "not_found" } });
  });
  await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "puzzles-e2e-token"));
  await page.goto("/");
}
const daily = (page: Page) => page.locator(".dailyWindow");
const told = (page: Page) => daily(page).getByRole("status");
const purse = (page: Page) => page.locator(".lobbyProfile");
/** The code of the stage comes a while after the lobby. */
async function open(page: Page): Promise<void> {
  await pressUntil(page.locator(".lobbyDailyButton"), daily(page));
  await daily(page).locator("#daily-tab-puzzles").click({ timeout: 40_000 });
  await expect(daily(page).locator(".pzStage")).toBeVisible();
}

for (const { what, viewport, hasTouch } of [
  { what: "on a computer", viewport: { width: 1366, height: 768 }, hasTouch: false },
  { what: "on a phone", viewport: { width: 390, height: 844 }, hasTouch: true }
]) {
  test.describe(what, () => {
    test.use({ viewport, hasTouch, contextOptions: { reducedMotion: "no-preference" } });

    test("a day: three are answered, 1,000 coins come once, and the finished day is there again after the page was loaded anew", async ({ page }) => {
      const server = new PuzzleServer();
      server.before = { answered: 177, right: 130, bestRun: 4 };
      server.others = { answered: 7, right: 4 };
      await visit(page, server);
      await open(page);
      const window = daily(page);
      const [counts, found] = [window.locator(".pzCounts"), window.getByText("found it")];
      const tile = (name: string) => window.getByRole("group", { name: "What to play?" }).getByRole("button", { name, exact: true });
      const next = window.getByRole("button", { name: "Next puzzle" });
      /** So long the stage is in its place: nothing around it moves when the answer comes. */
      const stage = async () => (await window.locator(".pzScene").boundingBox())!;

      const asked = await stage();
      await expect(counts).toHaveText("Right: 130 of 177Best run: 4 days with all three right");
      await tile("1-1").click();
      await expect(told(page)).toHaveText("There was a better one");
      expect(await stage()).toEqual(asked);
      // A phone needs the room for the answer.
      await expect(found).toBeVisible({ visible: !hasTouch });
      await expect(counts).toBeVisible({ visible: !hasTouch });
      await expect(found).toHaveText("50% found it");
      await next.click();
      await tile("4-5").click();
      await expect(told(page)).toHaveText("The best choice");
      await expect(purse(page)).toContainText("100,000");
      await next.click();
      await tile("2-4").click();
      await window.getByRole("button", { name: "4", exact: true }).click();
      await expect(window.getByText("You received 1,000 coins")).toBeVisible();
      await expect(purse(page)).toContainText("101,000");
      await window.getByRole("button", { name: "Continue" }).click();
      await expect(told(page)).toContainText("+1,000");
      await expect(window.getByRole("img", { name: "3 of 3 answered: Wrong, Right, Right" })).toBeVisible();
      await expect(counts).toHaveText("Right: 132 of 180Best run: 4 days with all three right");
      await expect(counts).toBeVisible();
      await expect(window.locator(".dailyFoot")).toContainText("New puzzles in");
      await expect(page.locator(".lobbyDailyButton"), "nothing waits any more").not.toHaveAttribute("data-claimable");

      await page.reload();
      await open(page);
      await expect(told(page)).toContainText("+1,000");
      await expect(purse(page)).toContainText("101,000");
      expect(server.coins).toBe(101_000);
    });
  });
}

/** Where the words are longest, and where there is the least room for them. */
for (const { viewport, language } of [
  { viewport: { width: 1366, height: 768 }, language: "de" },
  { viewport: { width: 1920, height: 1080 }, language: "en" },
  { viewport: { width: 390, height: 844 }, language: "hu" },
  { viewport: { width: 360, height: 640 }, language: "lt" }
] as const) {
  test(`practice at ${viewport.width}x${viewport.height} in ${language}: from the finished day, one after the other, and back`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const server = new PuzzleServer();
    server.choices.set(1, 2).set(2, 0).set(3, 1);
    server.before = { answered: 177, right: 130, bestRun: 4 };
    await visit(page, server, { language });
    await open(page);
    const text = analystTexts(language);
    const window = daily(page);
    const button = (name: string) => window.getByRole("button", { name, exact: true });
    const stage = async () => (await window.locator(".pzScene").boundingBox())!;
    /** Nothing lies over anything else in the words, and nothing is cut off at the side. */
    const isInOrder = async (): Promise<void> => {
      const parts = await window.locator(".pzSide > *").evaluateAll((all) => all.map((part) => part.getBoundingClientRect()).filter(({ height }) => height > 0).map(({ top, bottom }) => ({ top, bottom })));
      for (const [n, { bottom }] of parts.slice(0, -1).entries()) expect(parts[n + 1]!.top, `part ${n + 2} of the words`).toBeGreaterThanOrEqual(bottom - 0.5);
      expect(await window.locator(".dialogScroll").evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
    };

    await expect(button(text("practice"))).toBeInViewport({ ratio: 1 });
    await isInOrder();
    await button(text("practice")).click();
    await expect(told(page)).toHaveText(text("question"));
    await expect(window.getByText(text("practiceNoCoins"))).toBeVisible();
    await expect(window.locator(".spinMarks, .pzCounts")).toHaveCount(0);
    await isInOrder();
    const asked = await stage();
    await window.locator(".pzBody[aria-label='2-2']").click();
    await expect(button(text("next"))).toBeInViewport({ ratio: 1 });
    expect(await stage()).toEqual(asked);
    await button(text("next")).click();
    await window.locator(".pzBody[aria-label='4-4']").click();
    await button(text("next")).click();
    await expect(told(page)).toHaveText(text("question"));
    await button(text("back")).click();
    await expect(told(page)).toContainText("+1");
    await expect(window.locator(".spinMarks")).toBeVisible();
    expect(server.coins).toBe(100_000);
  });
}

test("without puzzles in the stock the window is as it was", async ({ page }) => {
  const server = new PuzzleServer();
  server.stock = [];
  await visit(page, server);
  await pressUntil(page.locator(".lobbyDailyButton"), daily(page));
  await expect.poll(() => server.asked.length).toBeGreaterThan(1);
  await expect(daily(page).getByRole("tab")).toHaveText(["Tasks", "Wheel", "Tree"]);
});

test.describe("the row of the four tabs", () => {
  /** Those with the longest words for them. */
  const LONGEST: readonly Locale[] = ["lt", "et", "hu", "de", "uk"];
  for (const viewport of [{ width: 360, height: 640 }, { width: 390, height: 844 }, { width: 1366, height: 768 }]) {
    test(`is whole at ${viewport.width}x${viewport.height}, in every season and in the longest languages`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const account: { language: Locale } = { language: "en" };
      await visit(page, new PuzzleServer(), account);
      for (const language of LONGEST) {
        account.language = language;
        await page.reload();
        await open(page);
        const row = daily(page).locator(".dailyWindowTabs .uiTabs");
        await expect(row.getByRole("tab").last()).toHaveText(dailyTexts(language)("dailyTabPuzzles"));
        for (const look of ["", "winter", "spring", "summer", "autumn"]) {
          await page.evaluate((theme) => void (document.documentElement.dataset.theme = theme), look);
          expect(await row.evaluate((element) => element.scrollWidth - element.clientWidth), `${language}, ${look || "no season"}: so much is cut off`).toBeLessThanOrEqual(0);
        }
      }
    });
  }
});
