import { expect, type BrowserContext, type Page } from "@playwright/test";
import { test } from "./strong-computer";

import { type Notes, type ReleaseServer, startRelease } from "./release-server";
import { PAGE_VERSION } from "./update-mocks";

// "What's new" over the real game server, with release notes of the specs' own: the dot
// a reader gets with a new version, on every device of an account; the list, page by
// page; and the ways to it. An update is the server started again as another version.

const [major, minor] = PAGE_VERSION.split(".").map(Number) as [number, number];
/** The release after this page's, built but never run: it came with the one after it. */
const SKIPPED = `${major}.${minor + 1}`;
const UPDATED = `${major}.${minor + 2}`;
/** Enough history for a second page, all from before the service. */
const HISTORY: Record<string, Notes> = Object.fromEntries(Array.from({ length: 22 }, (_, index) => [`${major - 1}.${index + 1}`, { fixes: [`Old fix ${index + 1}.`] }]));

const DESKTOP = { width: 1280, height: 720 };
const PHONE = { width: 360, height: 800 };

let release: ReleaseServer;
test.beforeEach(async () => {
  release = await startRelease();
  await release.become(PAGE_VERSION, { ...HISTORY, [PAGE_VERSION]: {} });
});
test.afterEach(() => release.stop());

const update = () =>
  release.become(UPDATED, {
    [SKIPPED]: { fixes: ["The leaderboard no longer shows a player twice."] },
    [UPDATED]: { new: ["**Chat** at Weekly Cup tables: spectators can write too."], changes: ["A turn in Classic Domino is now 20 seconds."] }
  });

const button = (page: Page) => page.locator(".lobbyNewsButton");
const dot = (page: Page) => page.getByRole("button", { name: "What's new: you have not read the latest yet" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "What's new" });

/** Opens the lobby and waits until it knows whether there is news. */
async function lobby(page: Page): Promise<void> {
  const notes = page.waitForResponse(/\/update\/notes/u);
  await page.goto("/");
  await (await notes).finished();
  await page.waitForLoadState("networkidle");
}

async function device(context: BrowserContext, token?: string): Promise<Page> {
  await release.serve(context);
  // This page is already the newest the web server gives: it is not loaded again for the server's version.
  await context.addInitScript((version) => window.sessionStorage.setItem("domino-poker-reloaded-for", version), UPDATED);
  if (token !== undefined) await context.addInitScript((value) => window.localStorage.setItem("domino-poker-auth-token", value), token);
  return context.newPage();
}

for (const [name, viewport] of [["desktop", DESKTOP], ["phone", PHONE]] as const) {
  test(`a guest gets a dot with the next version, and it stays away once read (${name})`, async ({ context }) => {
    const page = await device(context);
    await page.setViewportSize(viewport);
    await lobby(page);
    await expect(button(page)).toBeVisible();
    await expect(dot(page)).toHaveCount(0);

    await update();
    await lobby(page);
    await expect(dot(page)).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);

    await button(page).focus();
    await page.keyboard.press("Enter");
    await expect(dialog(page)).toBeVisible();
    await expect(dot(page)).toHaveCount(0);
    await expect(dialog(page).getByRole("button", { name: "Close" })).toBeFocused();
    const versions = dialog(page).getByRole("article");
    await expect(versions.nth(0)).toContainText("Chat at Weekly Cup tables: spectators can write too.");
    await expect(versions.nth(0).locator("li strong")).toHaveText("Chat");
    await versions.nth(1).getByRole("button").click();
    await expect(versions.nth(1)).toContainText(`came with ${UPDATED}`);
    await expect(versions.nth(2)).not.toContainText("Small improvements and fixes");
    await versions.nth(2).getByRole("button").click();
    await expect(versions.nth(2)).toContainText("Small improvements and fixes");
    const box = (await dialog(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);

    // The keyboard goes round inside the dialog.
    for (let step = 0; step < 4; step += 1) {
      await page.keyboard.press("Tab");
      expect(await dialog(page).evaluate((element) => element.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(button(page)).toBeFocused();

    await lobby(page);
    await expect(button(page)).toBeVisible();
    await expect(dot(page)).toHaveCount(0);
  });
}

test("what an account reads on one device is read on the other", async ({ browser }) => {
  const token = await release.register("marta");
  const [phone, desktop] = await Promise.all([browser.newContext({ viewport: PHONE }), browser.newContext({ viewport: DESKTOP })]);
  const a = await device(phone, token);
  const b = await device(desktop, token);
  await lobby(a);
  await expect(a.locator(".lobbyProfileName")).toHaveText("marta");
  await expect(dot(a)).toHaveCount(0);

  await update();
  for (const page of [a, b]) {
    await lobby(page);
    await expect(dot(page)).toBeVisible();
  }
  const kept = a.waitForResponse((response) => response.url().endsWith("/update/seen") && response.request().method() === "POST");
  await dot(a).click();
  expect((await kept).status()).toBe(200);
  await expect(dot(b)).toBeVisible();
  await lobby(b);
  await expect(b.locator(".lobbyProfileName")).toHaveText("marta");
  await expect(dot(b)).toHaveCount(0);
  await Promise.all([phone.close(), desktop.close()]);
});

test("older versions come page by page, to the first, each closed until it is opened", async ({ context }) => {
  const page = await device(context);
  await lobby(page);
  await button(page).click();
  await expect(dialog(page).getByRole("article")).toHaveCount(20);
  await dialog(page).getByRole("button", { name: "Show older" }).click();
  await expect(dialog(page).getByRole("article")).toHaveCount(23);
  const first = dialog(page).getByRole("article").last();
  await expect(first).not.toContainText("Old fix 1.");
  await first.getByRole("button").click();
  await expect(first).toContainText("Old fix 1.");
  await expect(dialog(page).getByRole("button", { name: "Show older" })).toHaveCount(0);
});

test("without the server it says so, and shows the list once it is back", async ({ context }) => {
  const page = await device(context);
  await lobby(page);
  await page.route(/\/update\/releases/u, (route) => route.abort("connectionrefused"));
  await button(page).click();
  await expect(dialog(page)).toContainText("Could not load the list. Check your connection and try again.");
  await page.unroute(/\/update\/releases/u);
  await dialog(page).getByRole("button", { name: "Try again" }).click();
  await expect(dialog(page).getByRole("article").first()).toBeVisible();
});

test("the bar after an update leads to it in the lobby, and not over a game", async ({ context }) => {
  const page = await context.newPage();
  await release.serve(context);
  // As a page that was loaded again for the version it is.
  await page.addInitScript((version) => window.sessionStorage.setItem("domino-poker-reloaded-for", version), PAGE_VERSION);
  await lobby(page);
  const bar = page.locator(".updateBar");
  await expect(bar).toContainText(`Updated to ${PAGE_VERSION}`);
  await bar.getByRole("button", { name: "What's new" }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(bar.getByRole("button")).toHaveCount(0);

  await page.evaluate(() => window.sessionStorage.removeItem("domino-poker-update-told"));
  await page.reload();
  await expect(bar.getByRole("button", { name: "What's new" })).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("dialog", { name: /How many tricks/i })).toBeVisible();
  await expect(bar).toContainText(`Updated to ${PAGE_VERSION}`);
  await expect(bar.getByRole("button")).toHaveCount(0);
});

test("the version in Settings -> About opens it, and the settings leaving under it do not take the keyboard", async ({ context }) => {
  const page = await device(context);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await lobby(page);
  await page.locator(".lobbySettingsButton").click();
  await page.getByRole("button", { name: "About", exact: true }).click();
  await page.getByRole("button", { name: `${PAGE_VERSION} What's new` }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page)).toContainText(`Current version: ${PAGE_VERSION}`);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(dialog(page).getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(page)).toBeFocused();
});

/** What is wrong with the top bar's buttons; the window has just changed its size, so it is asked until nothing is. */
function wrongInTopBar(page: Page, count: number): Promise<string[]> {
  return page.locator(".lobbyTopBar button:visible").evaluateAll((buttons, expected) => {
    const boxes = buttons.map((one) => one.getBoundingClientRect());
    const rules: [string, boolean][] = [
      [`${boxes.length} buttons, not ${expected}`, boxes.length === expected],
      ["more than one row", new Set(boxes.map((box) => box.top)).size === 1],
      ["a button under 40 px", boxes.every((box) => box.width >= 40 && box.height >= 40)],
      ["out of the window", boxes.every((box) => box.left >= 0 && box.right <= window.innerWidth)],
      ["buttons over each other", boxes.every((box, index) => index === 0 || box.left > boxes[index - 1]!.right)]
    ];
    return rules.filter(([, holds]) => !holds).map(([rule]) => rule);
  }, count);
}

test("the top bar keeps one row of buttons a thumb can hit, at every size", async ({ browser }) => {
  const token = await release.register("marta");
  for (const account of [undefined, token]) {
    const context = await browser.newContext();
    const page = await device(context, account);
    await lobby(page);
    for (const width of [320, 360, 390, 768, 860, 1024, 1280, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      // A phone's row is full with six: Friends is a plate there, and there are no slots.
      const count = width < 860 ? 6 : account === undefined ? 7 : 8;
      await expect.poll(() => wrongInTopBar(page, count), { message: `${account === undefined ? "guest" : "account"} at ${width}` }).toEqual([]);
    }
    await context.close();
  }
});
