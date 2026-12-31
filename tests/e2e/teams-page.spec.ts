import { expect, test } from "@playwright/test";

import { PUBLIC_DOCUMENTS } from "../../apps/web/lib/publicDocuments";
import { TEAM_NUMBERS } from "../../apps/web/lib/teams/rulesDoc";
import { layoutOf, PAGE_SIZES, seePictures } from "./public-page";

// The public page about Teams, as a browser without JavaScript and a crawler get it from the running site. It is in every
// build and in every language of the game.
//
// The page's head, structured data and place in the sitemap are held by the specs of every public page (`metadata`,
// `structured-data`, `crawler-files`, `discoverability`), which read the same registry. Here is only what is this page's own.

const pathOf = (locale: string): string => `/${locale}/teams`;

test.describe("the public page about Teams", () => {
  test.use({ javaScriptEnabled: false });

  test("says in English what a team is and its rules with the game's numbers, and leads into the game at Teams", async ({ page }) => {
    const response = await page.goto(pathOf("en"));
    expect(response?.status()).toBe(200);
    expect(PUBLIC_DOCUMENTS.filter((doc) => doc.page === "teams")).toHaveLength(21);
    await expect(page.locator("h1")).toHaveText(["Teams"]);
    const main = page.locator("main.publicMain");
    await expect(main).toContainText(`up to ${TEAM_NUMBERS.maxMembers} players can form a team`);
    await expect(main).toContainText(`Creating one costs ${TEAM_NUMBERS.price.toLocaleString("en-GB")}`);
    const levels = main.getByRole("table", { name: "What each level costs and pays" });
    await expect(levels.getByRole("columnheader")).toHaveText(["Level", "Costs", "Days with a game", "Pays a day, at most"]);
    await expect(levels.getByRole("rowheader")).toHaveCount(TEAM_NUMBERS.crystal.levels.length);
    await expect(levels.getByRole("row").nth(1).locator("th, td")).toHaveText(["1", "1,000,000", "0", "10,000"]);
    await expect(main.locator(".publicScene h2")).toHaveText(["Ten players, one crest", "One bank for all", "A crystal that pays every day", "Bonuses nobody can buy", "Above all teams"]);
    await expect(main.locator(".publicPlayCta a")).toHaveText("Open Teams");
    await expect(main.locator(".publicPlayCta a")).toHaveAttribute("href", "/#teams");
    await seePictures(page, 6);
  });

  test("its contents lead to each section, and its language menu to the same page in another language", async ({ page }) => {
    await page.goto(pathOf("lv"));
    const last = page.locator(".publicToc a").last();
    const id = await last.getAttribute("href");
    await last.click();
    await expect(page).toHaveURL(new RegExp(`/lv/teams${id}$`, "u"));
    await expect(page.locator(`${id} h2`)).toBeInViewport();

    const menu = page.locator(".publicLangMenu");
    await expect(menu.locator("a")).toHaveCount(20);
    await menu.locator("summary").click();
    await menu.locator('a[hreflang="uk"]').click();
    await expect(page).toHaveURL(/\/uk\/teams$/u);
    await expect(page.locator('.publicNav a[aria-current="page"]')).toHaveText(["Teams"]);
  });

  for (const viewport of PAGE_SIZES) {
    test(`at ${viewport.width}x${viewport.height} it is no wider than the screen, and its words and pictures lie clear of each other`, async ({ page }) => {
      await page.setViewportSize(viewport);
      for (const { path } of PUBLIC_DOCUMENTS.filter((doc) => doc.page === "teams")) {
        await page.goto(path);
        const seen = await layoutOf(page);
        expect(seen, path).toEqual({ many: expect.any(Number), wider: 0, outside: [], over: [] });
        expect(seen.many, path).toBeGreaterThan(30);
        const [picture, words] = await Promise.all([page.locator(".publicScene img").first().boundingBox(), page.locator(".publicScene h2").first().boundingBox()]);
        // On a phone the picture stands over its words, on a wider screen beside them.
        if (viewport.width <= 640) expect(words!.y, path).toBeGreaterThanOrEqual(picture!.y + picture!.height);
        else expect(words!.x + words!.width, path).toBeLessThanOrEqual(picture!.x);
      }
      await seePictures(page, 6);
    });
  }
});

test("a guest who opens Teams from its page sees in the game what a team is", async ({ page }) => {
  await page.goto(pathOf("en"));
  await page.locator(".publicPlayCta a").click();
  await expect(page).toHaveURL(/\/#teams$/u);
  await expect(page.locator(".teamsLayer")).toBeVisible();
});
