import { expect, test, type Page } from "@playwright/test";

import { CLASSIC_RUN } from "./classic-run";
import { mockUpdate, NEXT_VERSION, openAt, ROOM, type UpdateWorld } from "./update-mocks";

// The server restarts for an update under an open page: the socket closes with 1012,
// the page says so and comes back spread over ten seconds, a player whose room is gone
// lands in the lobby, and the page is loaded again for the new version once, only
// where nothing of the player's is lost. The server is played by the test, and the web
// server's build stays the old one: exactly the case that must not reload for ever.

const bar = (page: Page) => page.locator(".updateBar");
const FORBIDDEN = { type: "ERROR", code: "FORBIDDEN", message: "Player is not a member of room." };

/** The web server gives the new worker, so the page need not wait for it. */
async function newWorker(page: Page): Promise<void> {
  await page.route("**/sw.js", (route) => route.fulfill({ contentType: "text/javascript", body: `const CACHE = "domino-poker-v${NEXT_VERSION}";` }));
}

/** Counts how often the page is loaded from now on. */
function loads(page: Page): { count: number } {
  const seen = { count: 0 };
  page.on("domcontentloaded", () => (seen.count += 1));
  return seen;
}

/** The server goes down for the update, and is back as the new version without any room. */
async function restart(page: Page, world: UpdateWorld): Promise<void> {
  world.status = "down";
  await world.close(1012);
  await expect(bar(page)).toHaveText("Updating…");
  world.place = "lobby";
  world.answers.set("REQUEST_SNAPSHOT", [FORBIDDEN]);
  world.status = { version: NEXT_VERSION, notice: null };
}

test("a multiplayer player whose game the update ended is told so in the lobby", async ({ page }) => {
  await newWorker(page);
  const world = await mockUpdate(page, { place: "mp-table", signedIn: true });
  await openAt(page, "mp-table");
  await expect(page.locator(".gameShell")).toBeVisible();
  const seen = loads(page);
  const from = Date.now();
  await restart(page, world);
  const dialog = page.getByRole("dialog", { name: "Multiplayer" });
  await expect(dialog).toContainText("The game was cancelled for an update.", { timeout: 15_000 });
  expect(Date.now() - from).toBeGreaterThan(900);
  await expect(page.locator(".gameShell")).toHaveCount(0);
  await expect(bar(page)).toHaveText(`Updated to ${NEXT_VERSION}`);
  await dialog.getByRole("button", { name: "OK" }).click();
  await expect(page.getByRole("button", { name: /Create room/ }).first()).toBeEnabled();
  // Nothing is reloaded under the multiplayer lobby; back in the main one it is, once.
  expect(seen.count).toBe(0);
  await page.locator(".mpLobbyHeaderActions button").last().click();
  await expect.poll(() => seen.count).toBe(1);
});

test("the lobby is loaded again for the new version once, though the web server still gives the old build", async ({ page }) => {
  await newWorker(page);
  const world = await mockUpdate(page);
  await openAt(page, "lobby");
  await expect.poll(() => world.asked).toBeGreaterThan(0);
  const seen = loads(page);
  world.status = { version: NEXT_VERSION, notice: null };
  // The page asks as it comes, and then loads itself again: this reload must not wait for its end.
  await page.reload({ waitUntil: "commit" });
  await expect.poll(() => seen.count).toBe(2);
  const asked = world.asked;
  await page.reload({ waitUntil: "commit" });
  await expect.poll(() => world.asked).toBeGreaterThan(asked);
  await page.waitForTimeout(1_500);
  expect(seen.count).toBe(3);
});

test("a dialog open over the lobby holds the reload until it is closed", async ({ page }) => {
  await newWorker(page);
  const world = await mockUpdate(page);
  await openAt(page, "lobby");
  await expect.poll(() => world.asked).toBeGreaterThan(0);
  await page.clock.install();
  await page.locator(".lobbyLoginButton").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const seen = loads(page);
  const asked = world.asked;
  world.status = { version: NEXT_VERSION, notice: null };
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => world.asked).toBeGreaterThan(asked);
  await expect(bar(page)).toHaveText(`Updated to ${NEXT_VERSION}`);
  expect(seen.count).toBe(0);
  await page.keyboard.press("Escape");
  await page.clock.runFor(2_000);
  await expect.poll(() => seen.count).toBe(1);
});

test("a Classic seat whose room a crash took lands in the rooms' lobby", async ({ page }) => {
  test.skip(!CLASSIC_RUN, "needs a client built with Classic Domino on: CLASSIC_E2E=1");
  const world = await mockUpdate(page, { place: "classic-table", signedIn: true });
  await openAt(page, "classic-table");
  await expect(page.locator(".classicHandTile").first()).toBeVisible();
  world.place = "lobby";
  world.answers.set("CLASSIC_VIEW", [{ type: "CLASSIC_ERROR", code: "room_not_found", roomId: ROOM }]);
  await world.close(1006);
  await expect(page.getByRole("dialog")).toContainText("That room is gone.", { timeout: 15_000 });
  await page.getByRole("dialog").getByRole("button", { name: "OK" }).click();
  await expect(page.getByRole("button", { name: "Create room" })).toBeVisible();
});
