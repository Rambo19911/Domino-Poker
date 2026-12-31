import { expect, test } from "@playwright/test";

import { CLASSIC_CONFIG } from "../../packages/core/src/classic/config";
import { PUBLIC_DOCUMENTS } from "../../apps/web/lib/publicDocuments";
import { CLASSIC_RUN } from "./classic-run";
import { CUP_RUN } from "./cup-mocks";
import { FIVES_RUN } from "./fives-run";
import { getLocal } from "./local-http";

// Classic Domino's public rules page (J24), as a browser without JavaScript and a crawler
// get it from the running site. A client built with Classic has it in every language of
// the game; a client built without it has no trace of it.
//
// The page's head, structured data and place in the sitemap are held by the specs of
// every public page (`metadata`, `structured-data`, `crawler-files`, `discoverability`),
// which read the same registry and so cover this page in a `CLASSIC_E2E=1` run. Here is
// only what is this page's own.

const RULES = PUBLIC_DOCUMENTS.filter((doc) => doc.page === "classicRules");
const PATHS = ["en", "lv", "de", "uk", "be"].map((locale) => `/${locale}/classic-domino-rules`);

test.describe("with Classic Domino on", () => {
  test.skip(!CLASSIC_RUN, "this run's client is built without Classic Domino");
  test.use({ javaScriptEnabled: false });

  test("the registry the specs read has the page in the game's 21 languages", () => {
    expect(RULES).toHaveLength(21);
    for (const path of PATHS) expect(RULES.map((doc) => doc.path)).toContain(path);
  });

  test("the English page says the rules with the game's numbers and leads into the game", async ({ page }) => {
    const response = await page.goto("/en/classic-domino-rules");
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveText(["Classic Domino rules"]);
    await expect(page.locator("main h2")).toHaveCount(11);

    const main = page.locator("main.publicMain");
    await expect(main).toContainText(`Each of the four players is dealt ${CLASSIC_CONFIG.handSize}.`);
    await expect(main).toContainText(`Time for a turn: ${CLASSIC_CONFIG.turnMs / 1000} seconds.`);
    await expect(main).toContainText(`${CLASSIC_CONFIG.potSharePercent.first}% and ${CLASSIC_CONFIG.potSharePercent.second}%`);

    const play = main.locator(".publicPlayCta a");
    await expect(play).toBeVisible();
    await expect(play).toHaveText("Play Classic Domino");
    expect(await play.getAttribute("href")).toBe("/#classic");
  });

  test("the contents lead to each section, and the language menu to the same page in another language", async ({ page }) => {
    await page.goto("/lv/classic-domino-rules");
    await page.locator('.publicToc a[href="#coins"]').click();
    await expect(page).toHaveURL(/\/lv\/classic-domino-rules#coins$/u);
    await expect(page.locator("#coins h2")).toBeInViewport();

    // Closed, the menu is one word; its links are in the document all the same.
    const menu = page.locator(".publicLangMenu");
    await expect(menu.locator("a")).toHaveCount(20);
    await expect(menu.locator('a[hreflang="uk"]')).toBeHidden();
    await menu.locator("summary").click();
    await menu.locator('a[hreflang="uk"]').click();
    await expect(page).toHaveURL(/\/uk\/classic-domino-rules$/u);
    expect(await page.locator("html").getAttribute("lang")).toBe("uk");
    // Ukrainian has no page of the site's section: those about Teams, the league and the Daily Pyramid are beside this
    // one, and All Fives' and the Weekly Cup's in a build that has them.
    await expect(page.locator(".publicNav a")).toHaveCount(4 + Number(FIVES_RUN) + Number(CUP_RUN));
  });

  for (const viewport of [
    { width: 320, height: 640 },
    { width: 375, height: 812 },
    { width: 1366, height: 768 },
    { width: 1920, height: 1080 }
  ]) {
    test(`no page is wider than a ${viewport.width}px screen, with the language menu closed or open`, async ({ page }) => {
      await page.setViewportSize(viewport);
      for (const path of PATHS) {
        await page.goto(path);
        const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(await overflow(), `${path} closed`).toBe(0);
        await page.locator(".publicLangMenu summary").click();
        await expect(page.locator('.publicLangMenu a[hreflang="hu"]')).toBeVisible();
        expect(await overflow(), `${path} open`).toBe(0);
      }
    });
  }
});

test.describe("without Classic Domino", () => {
  test.skip(CLASSIC_RUN, "this run's client is built with Classic Domino on");

  test("the registry the specs read has no such page", () => {
    expect(RULES).toEqual([]);
  });

  test("the page's addresses are not found", async ({ request }) => {
    const baseURL = test.info().project.use.baseURL!;
    for (const path of PATHS) {
      const response = await request.get(new URL(path, baseURL).href, { maxRedirects: 0 });
      expect(response.status(), path).toBe(404);
    }
  });

  test("neither the sitemap nor a public page nor the lobby names it", async ({ request }) => {
    for (const path of ["/sitemap.xml", "/en", "/lv/rules", "/"]) {
      const body = await (await getLocal(request, path)).text();
      expect(body, path).not.toContain("classic-domino-rules");
    }
  });
});
