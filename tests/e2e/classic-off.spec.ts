import { expect, test } from "@playwright/test";

import { CLASSIC_RUN } from "./classic-run";

// A client that was not told Classic Domino is on: every deployment until it is
// switched on. Its address opens nothing, and nothing of it is loaded.

test.skip(CLASSIC_RUN, "this run's client is built with Classic Domino on");

test("Classic Domino's address shows the lobby and loads nothing of it", async ({ page }) => {
  const errors: string[] = [];
  const loaded: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (/classic/iu.test(request.url())) loaded.push(request.url());
  });

  await page.goto("/#classic=e2e");
  await expect(page.locator(".modeWheel")).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator(".classicScreen")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Classic Domino" })).toHaveCount(0);

  expect(loaded).toEqual([]);
  expect(errors).toEqual([]);
});
