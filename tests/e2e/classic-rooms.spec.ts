import { expect, test, type Browser, type Page } from "@playwright/test";

import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { serverOrigin } from "./ports";

// Classic Domino's open rooms with real browsers on the real server (its Classic on,
// on PostgreSQL): an owner on a computer creates a room; a player on a phone and a
// guest find it in their lists and sit; a watcher on a phone sees the table without
// any hand; a bot fills the last seat; the room counts down and the match is played
// to its end by clicking; the owner plays again; the guest leaves during the
// rematch's countdown; the owner closes the room, and the others are told why. No
// page is reloaded. Run with CLASSIC_E2E=1 and E2E_DATABASE_URL (see playwright.config.ts).

test.skip(!CLASSIC_RUN || process.env.E2E_DATABASE_URL === undefined, `${CLASSIC_RUN_NOTE}, and E2E_DATABASE_URL for the server's rooms`);
test.setTimeout(12 * 60_000);

const AUTH_TOKEN_STORAGE_KEY = "domino-poker-auth-token";
const COMPUTER = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };
const suffix = `${Date.now()}`.slice(-6);

async function account(request: import("@playwright/test").APIRequestContext, name: string): Promise<{ name: string; token: string }> {
  const username = `${name}${suffix}`;
  const response = await request.post(`${serverOrigin}/auth/register`, {
    data: { username, password: "Classic-e2e-1234", email: `${username}@example.com` }
  });
  expect(response.ok(), `register failed: ${response.status()} ${await response.text()}`).toBe(true);
  return { name: username, token: ((await response.json()) as { token: string }).token };
}

/** A browser of its own at a size, signed in or a guest, on the rooms' lobby; page errors fail the test. */
async function player(browser: Browser, size: { width: number; height: number }, token: string | null): Promise<Page> {
  const context = await browser.newContext({ viewport: size, reducedMotion: "reduce" });
  if (token !== null) await context.addInitScript(([key, value]) => window.localStorage.setItem(key!, value!), [AUTH_TOKEN_STORAGE_KEY, token]);
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto("/#classic-rooms");
  await expect(page.getByRole("heading", { name: "Classic Domino" })).toBeVisible();
  return page;
}

/** Plays the first tile that fits, at the first end offered, when it is this page's turn. */
async function playIfMyTurn(page: Page): Promise<void> {
  if ((await page.getByText("Your turn").count()) === 0) return;
  const tile = page.locator(".classicHand button:not([disabled])").first();
  if ((await tile.count()) === 0) return;
  await tile.click({ timeout: 2_000 }).catch(() => undefined);
  const end = page.getByRole("button", { name: /Place at the (left|right) end/ }).first();
  if ((await end.count()) > 0) await end.click({ timeout: 2_000 }).catch(() => undefined);
}

test("four browsers fill a room, play it to the end, play again, leave and close it", async ({ browser, request }) => {
  const anna = await account(request, "anna");
  const ben = await account(request, "ben");

  const owner = await player(browser, COMPUTER, anna.token);
  const phone = await player(browser, PHONE, ben.token);
  const guest = await player(browser, COMPUTER, null);
  const watcher = await player(browser, PHONE, null);

  // The owner creates a free room to 50.
  await owner.getByRole("button", { name: "Create room" }).first().click();
  await owner.getByRole("button", { name: "50", exact: true }).click();
  await owner.getByRole("button", { name: "Create", exact: true }).click();
  await expect(owner.getByText("Waiting for 3 more players")).toBeVisible();

  // It appears in the others' lists, live.
  const roomName = `${anna.name}'s room`;
  for (const page of [phone, guest, watcher]) await expect(page.getByRole("listitem", { name: roomName })).toBeVisible();

  // A player and a guest sit; the watcher watches.
  await phone.getByRole("listitem", { name: roomName }).getByRole("button", { name: "Sit at seat 2" }).click();
  await expect(phone.getByRole("button", { name: "Leave room" })).toBeVisible();
  await expect(guest.getByRole("listitem", { name: roomName }).getByText(ben.name)).toBeVisible();
  await guest.getByRole("listitem", { name: roomName }).getByRole("button", { name: "Sit at seat 3" }).click();
  await expect(guest.getByRole("button", { name: "Leave room" })).toBeVisible();
  await watcher.getByRole("listitem", { name: roomName }).getByRole("button", { name: "Watch" }).click();
  await expect(watcher.getByText("You are watching")).toBeVisible();
  await expect(owner.getByText("Waiting for 1 more player")).toBeVisible();

  // The owner gives the last seat to a bot: the room counts down for everyone.
  await owner.getByRole("button", { name: "Add a bot at seat 4" }).click();
  for (const page of [owner, phone, guest, watcher]) await expect(page.getByText(/Starts in \d+/)).toBeVisible();

  // The match, played by clicking, to its result.
  const deadline = Date.now() + 8 * 60_000;
  let watcherChecked = false;
  while ((await owner.locator(".classicResult").count()) === 0) {
    expect(Date.now(), "the match ended in time").toBeLessThan(deadline);
    for (const page of [owner, phone, guest]) await playIfMyTurn(page);
    if (!watcherChecked && (await watcher.locator(".classicLine .classicTile").count()) > 0) {
      await expect(watcher.locator(".classicHand button")).toHaveCount(0);
      // The phone's chat is a sheet: opened, it lets a guest read only.
      await watcher.getByRole("button", { name: "Open the table chat" }).click();
      await expect(watcher.getByText("Guests can read the chat. Sign in to write.")).toBeVisible();
      await watcher.getByRole("button", { name: "Open the table chat" }).click();
      watcherChecked = true;
    }
    await owner.waitForTimeout(300);
  }
  expect(watcherChecked, "the watcher saw the table").toBe(true);
  await expect(owner.getByRole("heading", { name: "Match over" })).toBeVisible();
  for (const page of [phone, guest]) await expect(page.getByText(/Waiting for the owner: \d+ s/)).toBeVisible({ timeout: 20_000 });

  // The owner plays again; the guest leaves during the rematch's countdown and the room waits again.
  await owner.getByRole("button", { name: "Play again" }).click();
  await expect(owner.getByText(/Next match in \d+/)).toBeVisible();
  await guest.getByRole("button", { name: "Leave room" }).click();
  await guest.getByRole("dialog").getByRole("button", { name: "Leave" }).click();
  await expect(guest.getByRole("listitem", { name: roomName })).toBeVisible();
  await expect(owner.getByText("Waiting for 1 more player")).toBeVisible();

  // The owner closes the room: the others are told why and are back in the lobby; the room is gone.
  await owner.getByRole("button", { name: "Close room" }).click();
  await owner.getByRole("dialog").getByRole("button", { name: "Close room" }).click();
  for (const page of [phone, watcher]) {
    await expect(page.getByText("The room was closed by its owner.")).toBeVisible();
    await page.getByRole("button", { name: "OK" }).click();
    await expect(page.getByRole("button", { name: "Create room" }).first()).toBeVisible();
  }
  for (const page of [owner, phone, guest, watcher]) await expect(page.getByRole("listitem", { name: roomName })).toHaveCount(0);
});
