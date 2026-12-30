import { expect, type Page, test } from "@playwright/test";

import { holdBackNext } from "./slow-line";

// The kept look is there before the first picture. On a slow line the page is drawn long
// before Next's own files have come, so whatever waits for them comes too late: the player
// sees the standard look first and then a jump. Here those files are held back altogether.

const GAME = ["the game", "/"] as const;
const PUBLIC_PAGE = ["a public page", "/en/rules"] as const;
const NOT_FOUND = ["the 404 page", "/no-such-page"] as const;

/** The browser itself says this of every page that is not there. */
const SAID_OF_ANY_404 = "Failed to load resource: the server responded with a status of 404 (Not Found)";

for (const [name, path] of [GAME, PUBLIC_PAGE, NOT_FOUND]) {
  test(`${name} is first drawn in the kept theme and glass`, async ({ page }) => {
    await keepLook(page);
    await holdBackNext(page);

    await page.goto(path, { waitUntil: "commit" });
    await firstPicture(page);

    expect(await page.evaluate(() => ({ ...document.documentElement.dataset }))).toMatchObject({ theme: "twilight", glass: "on" });
  });
}

for (const [name, path] of [GAME, PUBLIC_PAGE, NOT_FOUND]) {
  test(`React takes over ${name}, changed before it came, without a complaint`, async ({ page }) => {
    const said = collectComplaints(page);
    await keepLook(page);
    const letNextComeIn = await holdBackNext(page);
    await page.goto(path, { waitUntil: "commit" });
    await firstPicture(page);

    letNextComeIn();
    await takenOver(page);

    expect(said).toEqual(path === NOT_FOUND[1] ? [SAID_OF_ANY_404] : []);
  });
}

test("the browser's offer to install the game is caught before Next has come", async ({ page }) => {
  await holdBackNext(page);
  await page.goto("/", { waitUntil: "commit" });
  await firstPicture(page);

  const caught = await page.evaluate(() => {
    const offer = new Event("beforeinstallprompt", { cancelable: true });
    window.dispatchEvent(offer);
    return offer.defaultPrevented;
  });
  expect(caught).toBe(true);
});

// Crystal Cave is its player's while they are in the team that has it: a guest is in none.
test("a guest whose browser still keeps Crystal Cave never sees it, and nothing of it is loaded", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => void (request.url().includes("crystal-cave") && asked.push(request.url())));
  await page.addInitScript(() => localStorage.setItem("domino-poker-theme", "crystal-cave"));
  const letNextComeIn = await holdBackNext(page);
  await page.goto("/", { waitUntil: "commit" });
  await firstPicture(page);
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  expect(await theme(), "in the first picture").toBeUndefined();

  letNextComeIn();
  await takenOver(page);
  await expect(page.locator('.lobbyShell > .backgroundMotion[data-look="default"]')).toBeAttached();
  await page.waitForLoadState("networkidle");
  expect([await theme(), asked]).toEqual([undefined, []]);
});

/** A browser that keeps Twilight and Glass from an earlier visit. */
async function keepLook(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem("domino-poker-theme", "twilight");
    localStorage.setItem("domino-poker-glass", "on");
  });
}

async function firstPicture(page: Page): Promise<void> {
  await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0);
}

/** React marks the elements it has taken over with a key of its own. */
async function takenOver(page: Page): Promise<void> {
  await page.waitForFunction(() => Object.keys(document.querySelector("main") ?? {}).some((key) => key.startsWith("__reactFiber$")));
}

function collectComplaints(page: Page): string[] {
  const said: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") said.push(message.text());
  });
  page.on("pageerror", (error) => said.push(error.message));
  return said;
}
