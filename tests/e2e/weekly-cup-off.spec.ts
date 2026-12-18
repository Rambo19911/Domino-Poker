import { expect, test } from "@playwright/test";

import { CUP_RUN } from "./cup-mocks";

// A client that was not told the Weekly Cup is on: every deployment until the
// cup is switched on. It shows nothing of the cup and asks no server about it.
// A server without the cup answers 404, which a browser writes to its console
// as an error, so "asks nothing" is what keeps the console clean.

test.skip(CUP_RUN, "this run's client is built with the cup on");

test("the lobby has nothing of the cup, asks for none, and the cup's address opens nothing", async ({ page }) => {
  const errors: string[] = [];
  const asked: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/cup")) asked.push(request.url());
  });

  await page.goto("/");
  await expect(page.locator(".modeWheel")).toBeVisible();
  await expect(page.locator("[data-cup-branch], .cupBranchArt, .cupCompactHub, .cupArena")).toHaveCount(0);
  // The compact panel is as it always was: the logo is its own child, not wrapped.
  await expect(page.locator(".compactLobbyPanel > img.compactLobbyLogo")).toHaveCount(1);

  await page.goto("/#cup");
  await page.reload();
  await expect(page.locator(".modeWheel")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.location.hash)).toBe("");
  await expect(page.locator(".cupArena")).toHaveCount(0);
  await expect(page.locator(".lobbyShell")).not.toHaveAttribute("data-cup-open", /.*/u);
  await expect(page.locator(".lobbyContent")).not.toHaveAttribute("inert", /.*/u);

  expect(asked).toEqual([]);
  expect(errors).toEqual([]);
});
