import { expect, test, type Browser, type Page } from "@playwright/test";

// The language the game meets a new player in. The unit tests hold the order
// (`apps/web/test/shell/firstLocale.test.ts`); here it is a real browser's languages and a
// real way from a public page into the game.

async function newcomer(browser: Browser, locale: string): Promise<Page> {
  return (await browser.newContext({ locale, reducedMotion: "reduce" })).newPage();
}

const spoken = (page: Page) => expect(page.locator("html"));
const kept = (page: Page) => page.evaluate(() => localStorage.getItem("domino-poker-locale"));

test("a German browser is met in German, and nothing is kept as the player's choice", async ({ browser }) => {
  const page = await newcomer(browser, "de-DE");
  await page.goto("/");
  await spoken(page).toHaveAttribute("lang", "de");
  await expect(page.locator(".modeTile, [data-mode], button").filter({ hasText: "Einzelspieler" }).first()).toBeAttached();
  expect(await kept(page)).toBeNull();
  await page.context().close();
});

test("a browser in a language the game does not speak is met in English", async ({ browser }) => {
  const page = await newcomer(browser, "ja-JP");
  await page.goto("/");
  await expect(page.locator("[data-pyramid-branch]:visible").first()).toBeVisible();
  await spoken(page).toHaveAttribute("lang", "en");
  await page.context().close();
});

test("the reader of a Latvian page plays in Latvian, and a language picked before stays", async ({ browser }) => {
  const page = await newcomer(browser, "de-DE");
  await page.goto("/lv/rules");
  await page.locator('.publicPlayNow a[href="/"]').click();
  await expect(page).toHaveURL(/\/$/u);
  await spoken(page).toHaveAttribute("lang", "lv");

  await page.evaluate(() => localStorage.setItem("domino-poker-locale", "fi"));
  await page.goto("/lv/rules");
  await page.locator('.publicPlayNow a[href="/"]').click();
  await spoken(page).toHaveAttribute("lang", "fi");
  await page.context().close();
});
