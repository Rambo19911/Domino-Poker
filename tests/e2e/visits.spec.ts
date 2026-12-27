import type { VisitReport } from "@domino-poker/shared";
import { expect, test, type Page } from "@playwright/test";

import { bestLine, dealOn, play } from "./pyramid-run";

// How far a visit comes, as the browser tells it (`POST /stats/visit`), against the real server.
// A steered browser is no visitor, so the specs beside this one are counted nowhere; here it
// says it is a person's.

/** What the page told, with the server's answer to each. */
function listen(page: Page): { readonly report: VisitReport; readonly status: number }[] {
  const told: { readonly report: VisitReport; readonly status: number }[] = [];
  page.on("response", (response) => {
    const request = response.request();
    if (request.method() === "POST" && request.url().endsWith("/stats/visit")) told.push({ report: request.postDataJSON() as VisitReport, status: response.status() });
  });
  return told;
}

test.setTimeout(90_000);

test("a visit from Google is told from its first page to the end of its game, and once", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }));
  const page = await context.newPage();
  const told = listen(page);
  const from = { source: "google", landing: "rules" } as const;

  await page.goto("/en/rules", { referer: "https://www.google.com/" });
  await expect.poll(() => told).toEqual([{ report: { step: "visit", ...from }, status: 204 }]);
  await page.locator(".publicPlayCta a").first().click();
  await expect.poll(() => told.slice(1)).toEqual([{ report: { step: "open", ...from }, status: 204 }]);

  const layer = page.locator(".pyramidLayer");
  await expect(async () => {
    if (!(await layer.isVisible())) await page.locator("[data-pyramid-branch]:visible").click();
    await expect(layer).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 40_000 });
  await layer.locator(".pyrToday").getByRole("button", { name: "Play", exact: true }).click();
  const deal = await dealOn(page);
  await expect.poll(() => told.slice(2)).toEqual([{ report: { step: "start", ...from, game: "pyramid", first: true }, status: 204 }]);
  await play(page, deal, bestLine(deal, 2));
  await expect(page.getByRole("dialog", { name: "Cleared!" })).toBeVisible();
  await expect.poll(() => told.slice(3)).toEqual([{ report: { step: "finish", ...from, game: "pyramid", first: true }, status: 204 }]);

  await page.reload();
  await expect(page.locator("[data-pyramid-branch]:visible")).toBeVisible();
  expect(told, "the same tab is the same visit").toHaveLength(4);
  await context.close();
});

test("a browser that a program steers tells nothing", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await page.goto("/");
  // The page has counted its visit: a person's browser would have told of it by now.
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("domino-poker-visit"))).toContain('"open"');
  // Asked is enough: the development server still has to build the answer, and that can outlast the test.
  await page.evaluate(() => void fetch("/robots.txt"));
  await expect.poll(() => asked).toContain("/robots.txt");
  expect(asked).not.toContain("/stats/visit");
});
