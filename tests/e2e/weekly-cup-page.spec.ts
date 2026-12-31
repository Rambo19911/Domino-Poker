import { expect, test } from "@playwright/test";

import { PUBLIC_DOCUMENTS } from "../../apps/web/lib/publicDocuments";
import { PUBLIC_PAGES } from "../../apps/web/lib/publicPages";
import { CUP_CONFIG } from "../../packages/shared/src/cup/config";
import { CLASSIC_RUN } from "./classic-run";
import { CUP_RUN } from "./cup-mocks";
import { FIVES_RUN } from "./fives-run";
import { getLocal } from "./local-http";

// The public page about the Weekly Cup, as a browser without JavaScript and a crawler get
// it from the running site. A client built with the cup has it in every language of the
// game; a client built without it has no trace of it.
//
// The page's head, structured data and place in the sitemap are held by the specs of
// every public page (`metadata`, `structured-data`, `crawler-files`, `discoverability`),
// which read the same registry and so cover this page in a `CUP_E2E=1` run. Here is only
// what is this page's own.

const OWN = PUBLIC_DOCUMENTS.filter((doc) => doc.page === "weeklyCup");
const PATHS = ["en", "lv", "de", "uk", "be"].map((locale) => `/${locale}/weekly-cup`);

test.describe("with the Weekly Cup on", () => {
  test.skip(!CUP_RUN, "this run's client is built without the Weekly Cup");
  test.use({ javaScriptEnabled: false });

  test("the registry the specs read has the page in the game's 21 languages", () => {
    expect(OWN).toHaveLength(21);
    for (const path of PATHS) expect(OWN.map((doc) => doc.path)).toContain(path);
  });

  test("the English page says when the cup starts and its rules with the cup's numbers, and leads into the game at the cup", async ({ page }) => {
    const response = await page.goto("/en/weekly-cup");
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveText(["Weekly Challenge"]);
    await expect(page.locator("main h2")).toHaveCount(13);

    const main = page.locator("main.publicMain");
    const facts = main.locator("dl.publicFacts").first();
    await expect(facts.locator("dt")).toHaveText(["Starts every week", "Prize pool", "Join this week's challenge", "Patrons"]);
    await expect(facts.locator("dd").first()).toHaveText("Saturday 10:00 (Eastern European Time)");
    const number = (value: number): string => value.toLocaleString("en-GB");
    await expect(facts.locator("dd").nth(1)).toHaveText(`${number(CUP_CONFIG.guarantee)} guaranteed, plus every entry fee of ${number(CUP_CONFIG.entryFee)} and half of what patrons give.`);
    await expect(main).toContainText(`Minimum number of players: ${CUP_CONFIG.minField}.`);
    await expect(main).toContainText(`The entry fee of ${number(CUP_CONFIG.entryFee)} is taken when you register.`);
    await expect(main).not.toContainText("on the Overview");
    await expect(main).not.toContainText("this page");

    const play = main.locator(".publicPlayCta a");
    await expect(play).toBeVisible();
    await expect(play).toHaveText("Open the tournament in the game");
    expect(await play.getAttribute("href")).toBe("/#cup");
  });

  test("the contents lead to each section, and the language menu to the same page in another language", async ({ page }) => {
    await page.goto("/lv/weekly-cup");
    await page.locator('.publicToc a[href="#prizes"]').click();
    await expect(page).toHaveURL(/\/lv\/weekly-cup#prizes$/u);
    await expect(page.locator("#prizes h2")).toBeInViewport();

    const menu = page.locator(".publicLangMenu");
    await expect(menu.locator("a")).toHaveCount(20);
    await expect(menu.locator('a[hreflang="uk"]')).toBeHidden();
    await menu.locator("summary").click();
    await menu.locator('a[hreflang="uk"]').click();
    await expect(page).toHaveURL(/\/uk\/weekly-cup$/u);
    expect(await page.locator("html").getAttribute("lang")).toBe("uk");
    // Ukrainian has no page of the site's section: those about Teams, the league and the Daily Pyramid are beside this
    // one, and the rules of Classic Domino and of All Fives in a build that has them.
    await expect(page.locator(".publicNav a")).toHaveText(["Teams", "Тижнева ліга", "Daily Pyramid", ...(CLASSIC_RUN ? [/Classic Domino/u] : []), ...(FIVES_RUN ? [/All Fives/u] : []), "Виклик тижня"]);
  });

  test("the site's navigation names every page of this build, the tournament's last, and marks the page one is on", async ({ page }) => {
    await page.goto("/en/weekly-cup");
    const links = page.locator(".publicNav a");
    await expect(links).toHaveCount(PUBLIC_PAGES.length);
    expect(PUBLIC_PAGES).toHaveLength(9 + Number(CLASSIC_RUN) + Number(FIVES_RUN));
    await expect(links.last()).toHaveText("Weekly Challenge");
    await expect(page.locator('.publicNav a[aria-current="page"]')).toHaveText(["Weekly Challenge"]);
    await page.goto("/lv");
    await expect(page.locator('.publicNav a[href="/lv/weekly-cup"]')).toHaveText("Nedēļas izaicinājums");
  });

  for (const viewport of [
    { width: 320, height: 640 },
    { width: 375, height: 812 },
    { width: 1366, height: 768 },
    { width: 1920, height: 1080 }
  ]) {
    test(`no page is wider than a ${viewport.width}px screen, with the language menu closed or open, and its navigation stays inside it`, async ({ page }) => {
      await page.setViewportSize(viewport);
      // The site's own pages carry the same navigation: with every game it has ten links.
      for (const path of [...PATHS, "/en", "/lv/about"]) {
        await page.goto(path);
        const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(await overflow(), `${path} closed`).toBe(0);
        const outside = () =>
          page.evaluate(() =>
            [...document.querySelectorAll(".publicHeader a:not(.publicLangMenu:not([open]) a), .publicHeader summary")]
              .filter((element) => {
                const box = element.getBoundingClientRect();
                return box.left < -0.5 || box.right > document.documentElement.clientWidth + 0.5;
              })
              .map((element) => element.textContent)
          );
        expect(await outside(), `${path} closed`).toEqual([]);
        const menu = page.locator(".publicLangMenu summary");
        if ((await menu.count()) === 0) continue;
        await menu.click();
        await expect(page.locator('.publicLangMenu a[hreflang="hu"]')).toBeVisible();
        expect(await overflow(), `${path} open`).toBe(0);
        expect(await outside(), `${path} open`).toEqual([]);
      }
    });
  }
});

test.describe("without the Weekly Cup", () => {
  test.skip(CUP_RUN, "this run's client is built with the Weekly Cup on");

  test("the registry the specs read has no such page", () => {
    expect(OWN).toEqual([]);
    expect(PUBLIC_PAGES).not.toContain("weeklyCup");
  });

  test("the page's addresses are not found", async ({ request }) => {
    const baseURL = test.info().project.use.baseURL!;
    for (const path of PATHS) {
      const response = await request.get(new URL(path, baseURL).href, { maxRedirects: 0 });
      expect(response.status(), path).toBe(404);
    }
  });

  test("neither the sitemap nor a public page nor the lobby links to it", async ({ request }) => {
    for (const path of ["/sitemap.xml", "/en", "/lv/rules", "/"]) {
      const body = await (await getLocal(request, path)).text();
      expect(body, path).not.toContain("weekly-cup\"");
      expect(body, path).not.toContain("/weekly-cup<");
    }
  });
});
