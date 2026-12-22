import { expect, test, type Page } from "@playwright/test";

import { CLASSIC_RUN } from "./classic-run";
import { CUP_RUN, mockCup, STATES } from "./cup-mocks";
import { countdown, mockUpdate, openAt, PAGE_VERSION, type Place, type UpdateWorld } from "./update-mocks";

// The server's update told over every screen: the bar has the top of the window to
// itself, so nothing of a screen lies under it, at every size the game is played at;
// it counts by the server's clock; and a server that knows nothing of updates, or is
// not there, leaves no trace of it. The server is played by the test.

const SIZES = [
  { width: 320, height: 568 },
  { width: 360, height: 800 },
  { width: 768, height: 1024 },
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 }
] as const;
const MINUTE = 60_000;

const bar = (page: Page) => page.locator(".updateBar");

async function counting(page: Page, place: Place, locale = "en"): Promise<UpdateWorld> {
  const world = await mockUpdate(page, { place, signedIn: true, language: locale });
  world.status = countdown(world, Date.now(), 9 * MINUTE + 41_000);
  await openAt(page, place);
  await expect(bar(page)).toBeVisible();
  return world;
}

/** What a player reads or presses that is drawn even partly under the bar. */
function underTheBar(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const edge = document.querySelector(".updateBar")!.getBoundingClientRect().bottom;
    const parts = document.querySelectorAll<HTMLElement>(
      "button, a[href], input, select, h1, h2, [role=dialog], .mpmHandTile, .humanTileButton, .classicHandTile, .infoPanel, .mpmSummary, .mpConnBanner, .playerProfile"
    );
    return [...parts]
      .filter((part) => part.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && part.closest(".srOnly, nextjs-portal") === null)
      .map((part) => ({ part, box: part.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 1 && box.height > 1 && box.top < edge - 0.5 && box.bottom > 0)
      .map(({ part }) => `${part.tagName}.${part.className} "${part.textContent?.trim().slice(0, 20)}"`);
  });
}

/** Everything of a table still ends inside the window: the stage gave the bar its room by scaling. */
function outOfTheWindow(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".mpmHandTile, .humanTileButton, .classicHandTile, .modalBackdrop [role=dialog]")]
      .filter((part) => part.getBoundingClientRect().bottom > window.innerHeight + 0.5)
      .map((part) => part.className)
  );
}

async function expectClear(page: Page): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.evaluate(() => window.scrollTo(0, 0));
    const name = `${size.width}×${size.height}`;
    await expect.poll(() => underTheBar(page), { message: name }).toEqual([]);
    await expect.poll(() => outOfTheWindow(page), { message: name }).toEqual([]);
    // One line; two on the smallest phone. Asked again: the phone's styles come a moment after its size.
    await expect.poll(async () => (await bar(page).boundingBox())!.height, { message: name }).toBeLessThanOrEqual(size.width < 360 ? 54 : 38);
  }
}

test("covers nothing in the lobby and its dialogs", async ({ page }) => {
  await counting(page, "lobby");
  await expect(page.locator(".lobbyProfileStat").first()).toBeVisible();
  await expectClear(page);
  await page.locator(".lobbySettingsButton").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await expect.poll(() => page.getByRole("dialog").evaluate((dialog) => dialog.getBoundingClientRect().top)).toBeGreaterThanOrEqual((await bar(page).boundingBox())!.height);
  }
});

test("covers nothing at the single-player table", async ({ page }) => {
  await counting(page, "lobby");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("dialog", { name: /How many tricks/i })).toBeVisible();
  await expectClear(page);
});

for (const place of ["lobby", "mp-room", "mp-table"] as const) {
  test(`covers nothing in multiplayer: ${place}`, async ({ page }) => {
    const world = await mockUpdate(page, { place, signedIn: true });
    world.status = countdown(world, Date.now(), 9 * MINUTE);
    await openAt(page, place === "lobby" ? "mp-room" : place);
    await expect(page.locator(place === "mp-table" ? ".gameShell" : ".mpLobby")).toBeVisible();
    await expect(bar(page)).toBeVisible();
    await expectClear(page);
  });
}

for (const place of ["classic-rooms", "classic-room", "classic-table"] as const) {
  test(`covers nothing in Classic Domino: ${place}`, async ({ page }) => {
    test.skip(!CLASSIC_RUN, "needs a client built with Classic Domino on: CLASSIC_E2E=1");
    await counting(page, place);
    await expect(page.locator(place === "classic-rooms" ? ".classicRooms" : ".classicProfile, .classicMoment").first()).toBeVisible();
    await expectClear(page);
  });
}

test("covers nothing in the Weekly Challenge", async ({ page }) => {
  test.skip(!CUP_RUN, "needs a client built with the cup on: CUP_E2E=1");
  await mockCup(page, STATES.registered);
  const world = await mockUpdate(page, { signedIn: true, over: "cup" });
  await page.goto("/");
  await page.locator("[data-cup-branch]:visible").click();
  await expect(page.locator(".cupYou")).toBeVisible();
  world.status = countdown(world, await page.evaluate(() => Date.now()), 9 * MINUTE);
  await page.clock.runFor(MINUTE);
  await expect(bar(page)).toBeVisible();
  await expectClear(page);
});

test("the longest languages stay within two lines on the smallest phone", async ({ page }) => {
  await page.setViewportSize(SIZES[0]);
  for (const locale of ["fr", "sk", "es", "uk", "lv"]) {
    await counting(page, "lobby", locale);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    const box = (await bar(page).boundingBox())!;
    expect(box.height, locale).toBeLessThanOrEqual(54);
    expect(await bar(page).evaluate((element) => element.scrollWidth <= element.clientWidth), locale).toBe(true);
    await expect.poll(() => underTheBar(page), { message: locale }).toEqual([]);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

test("counts by the server's clock, from the deadline, and goes away when the update is called off", async ({ page }) => {
  await page.clock.install();
  const world = await mockUpdate(page);
  // This device's clock is three hours behind the server's.
  world.clockAheadMs = 3 * 60 * MINUTE;
  world.status = countdown(world, await page.evaluate(() => Date.now()), 9 * MINUTE + 41_000);
  await openAt(page, "lobby");
  await expect(bar(page)).toContainText(/Update in 9:(4[01]|3\d)\. New multiplayer games start after it\./u);
  await expect(page.getByRole("status").filter({ hasText: "Update in" })).toHaveText("Update in 10 minutes. New multiplayer games start after it.");
  await page.clock.runFor(5 * MINUTE);
  await expect(bar(page)).toContainText(/Update in 4:[0-4]\d/u);
  await expect(page.getByRole("status").filter({ hasText: "Update in" })).toHaveText("Update in 5 minutes. New multiplayer games start after it.");
  world.status = { version: PAGE_VERSION, notice: null };
  await page.clock.runFor(MINUTE);
  await expect(bar(page)).toHaveCount(0);
  expect(await page.locator("html").evaluate((html) => getComputedStyle(html).getPropertyValue("--app-top"))).toBe("0px");
});

test("a server from before the update service, or none at all, is not spoken of", async ({ page }) => {
  await page.clock.install();
  const thrown: string[] = [];
  page.on("pageerror", (error) => thrown.push(error.message));
  const world = await mockUpdate(page);
  for (const status of ["old", "down"] as const) {
    world.status = status;
    const asked = world.asked;
    await openAt(page, "lobby");
    await expect.poll(() => world.asked).toBeGreaterThan(asked);
    await page.clock.runFor(3 * MINUTE);
    await expect(bar(page)).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("Updating");
  }
  expect(thrown).toEqual([]);
});

test("a room's Start waits for the update and says so", async ({ page }) => {
  const world = await counting(page, "mp-room");
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeDisabled();
  await expect(page.locator("#mp-start-held")).toHaveText("New games start after the update.");
  expect(world.sent.some((frame) => frame.type === "START_GAME")).toBe(false);
});
