import { expect, test, type Page } from "@playwright/test";

import { PUBLIC_DOCUMENTS } from "../../apps/web/lib/publicDocuments";
import { TEAM_NUMBERS } from "../../apps/web/lib/teams/rulesDoc";

// The public page about Teams, as a browser without JavaScript and a crawler get it from the running site. It is in every
// build and in every language of the game.
//
// The page's head, structured data and place in the sitemap are held by the specs of every public page (`metadata`,
// `structured-data`, `crawler-files`, `discoverability`), which read the same registry. Here is only what is this page's own.

const pathOf = (locale: string): string => `/${locale}/teams`;

/** Every picture of the page is there and drawn. The lower ones are asked for only when they come near. */
async function seePictures(page: Page): Promise<void> {
  const pictures = page.locator("main img");
  await expect(pictures).toHaveCount(5);
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect(picture).not.toHaveJSProperty("naturalWidth", 0);
  }
}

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
    await expect(main.locator(".publicScene h2")).toHaveText(["Ten players, one crest", "One bank for all", "A crystal that pays every day", "Bonuses nobody can buy"]);
    await expect(main.locator(".publicPlayCta a")).toHaveText("Open Teams");
    await expect(main.locator(".publicPlayCta a")).toHaveAttribute("href", "/#teams");
    await seePictures(page);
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

  for (const viewport of [
    { width: 360, height: 640 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1366, height: 768 },
    { width: 1920, height: 1080 }
  ]) {
    test(`at ${viewport.width}x${viewport.height} it is no wider than the screen, and its words and pictures lie clear of each other`, async ({ page }) => {
      await page.setViewportSize(viewport);
      for (const { path } of PUBLIC_DOCUMENTS.filter((doc) => doc.page === "teams")) {
        await page.goto(path);
        const seen = await page.evaluate(() => {
          const boxes = [...document.querySelectorAll("main :is(h1, h2, p, li, th, td, img, figcaption, dt, dd, .publicPlayCta)")]
            .filter((element) => element.closest("li, .publicPlayCta") === null || element.matches("li, .publicPlayCta"))
            .map((element) => ({ name: (element.textContent || element.getAttribute("src"))!, box: element.getBoundingClientRect(), wide: element.scrollWidth - element.clientWidth }));
          const apart = (a: DOMRect, b: DOMRect): boolean => a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
          const width = document.documentElement.clientWidth;
          return {
            many: boxes.length,
            wider: document.documentElement.scrollWidth - width,
            outside: boxes.filter(({ box, wide }) => box.left < 0 || box.right > width || wide > 1).map(({ name }) => name),
            over: boxes.flatMap((a, at) => boxes.slice(at + 1).filter((b) => !apart(a.box, b.box)).map((b) => `${a.name} / ${b.name}`))
          };
        });
        expect(seen, path).toEqual({ many: expect.any(Number), wider: 0, outside: [], over: [] });
        expect(seen.many, path).toBeGreaterThan(30);
        const [picture, words] = await Promise.all([page.locator(".publicScene img").first().boundingBox(), page.locator(".publicScene h2").first().boundingBox()]);
        // On a phone the picture stands over its words, on a wider screen beside them.
        if (viewport.width <= 640) expect(words!.y, path).toBeGreaterThanOrEqual(picture!.y + picture!.height);
        else expect(words!.x + words!.width, path).toBeLessThanOrEqual(picture!.x);
      }
      await seePictures(page);
    });
  }
});

test("a guest who opens Teams from its page sees in the game what a team is", async ({ page }) => {
  await page.goto(pathOf("en"));
  await page.locator(".publicPlayCta a").click();
  await expect(page).toHaveURL(/\/#teams$/u);
  await expect(page.locator(".teamsLayer")).toBeVisible();
});
