import { createHash, randomUUID } from "node:crypto";

import { expect, test, type Browser, type Page } from "@playwright/test";
import { Client } from "pg";

import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE } from "./cup-mocks";
import { serverOrigin } from "./ports";
import { takeTheCup } from "./the-cup";

// Coins given to the prizes of the real cup: paid once whatever is lost on the way, told the same
// everywhere, returned by a cup that is not played, and what a patron of a played one keeps.
// Run with CUP_E2E=1, CLASSIC_E2E=1 and E2E_DATABASE_URL (see playwright.config.ts).

test.skip(!CUP_RUN || !CLASSIC_RUN || process.env.E2E_DATABASE_URL === undefined, `${CUP_RUN_NOTE}; ${CLASSIC_RUN_NOTE}; and E2E_DATABASE_URL for the server's side`);
test.setTimeout(150_000);
test.use({ actionTimeout: 15_000 });

const shots = process.env.PATRON_SHOTS_DIR;
const suffix = `${Date.now()}`.slice(-6);
let database: Client;

test.beforeAll(async () => {
  database = new Client({ connectionString: process.env.E2E_DATABASE_URL! });
  await database.connect();
});
test.afterAll(() => database.end());

/** Written into the database, signed in: the server lets one address register five an hour. */
async function account(name: string, coins: number): Promise<{ readonly id: string; readonly name: string; readonly token: string }> {
  const [id, token, username, now] = [randomUUID(), randomUUID(), `${name}${suffix}`, Date.now()];
  await database.query("INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ($1, $2, $2, 'x', 'avatar-04', $3, $3)", [id, username, now]);
  await database.query("INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at) VALUES ($1, $2, $3, $3, $4)", [createHash("sha256").update(token).digest("hex"), id, now, now + 3_600_000]);
  await database.query("INSERT INTO coin_balances (user_id, balance, updated_at) VALUES ($1, $2, $3)", [id, coins, now]);
  return { id, name: username, token };
}

async function visit(browser: Browser, token: string | null, path: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: "reduce" });
  if (token !== null) await context.addInitScript((mine) => localStorage.setItem("domino-poker-auth-token", mine), token);
  const page = await context.newPage();
  await page.goto(path);
  return page;
}

const theCup = async (): Promise<{ readonly id: string; readonly prizePool: number; readonly donated?: number }> => ((await (await fetch(`${serverOrigin}/cup/current`)).json()) as { cup: { id: string; prizePool: number; donated?: number } }).cup;

test("a gift whose answers are lost is paid for once; a cup that has started takes none, and one that is not played gives it back", async ({ browser }) => {
  const marta = await account("marta", 200_000);
  const paid = async (reason: string): Promise<number[]> => (await database.query("SELECT delta FROM coin_ledger WHERE user_id = $1 AND reason = $2", [marta.id, reason])).rows.map((row: { delta: number }) => Number(row.delta));
  /** With what the day gives an account that comes. */
  const coins = async (): Promise<number> => Number((await database.query("SELECT balance FROM coin_balances WHERE user_id = $1", [marta.id])).rows[0].balance);
  await takeTheCup(database);
  const before = await theCup();
  const page = await visit(browser, marta.token, "/#cup");
  const ids: string[] = [];
  let lost = 2;
  /** What a gift waits for on its way to the server. */
  let onItsWay = Promise.resolve();
  await page.route("**/cup/donate", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    ids.push((route.request().postDataJSON() as { donationId: string }).donationId);
    await onItsWay;
    // The server has it all, and the page hears nothing.
    const answer = await route.fetch();
    if (lost-- > 0) return route.abort("connectionreset");
    return route.fulfill({ response: answer });
  });
  const window = page.locator(".cupDonate");
  const give = window.locator(".cupDonateGive");
  await page.locator(".cupPatronsGive").click();
  const all = await coins();
  await expect(window.locator(".cupDonateBalance")).toHaveText(all.toLocaleString("en"));
  await give.click();
  await expect(window.getByRole("status")).toHaveText("We couldn't confirm your gift. Give again: you won't pay twice.");
  await expect(window.locator(".cupDonateBalance")).toHaveText((all - 50_000).toLocaleString("en"));
  expect(await paid("cup_donation")).toEqual([-50_000]);
  await give.click();
  await expect(window).toHaveCount(0);
  expect(ids).toHaveLength(3);
  expect(new Set(ids).size).toBe(1);
  expect(await paid("cup_donation")).toEqual([-50_000]);

  // The fund is one number: the server's, the overview's, a guest's.
  const after = await theCup();
  expect(after.prizePool).toBe(before.prizePool + 25_000);
  const guest = await visit(browser, null, "/#cup");
  for (const each of [page, guest]) {
    await expect(each.locator(".cupPool")).toContainText(after.prizePool.toLocaleString("en"));
    await expect(each.locator(".cupPay + .cupFine")).toHaveText(/patrons\s25,000$/u);
    await expect(each.locator(".cupPatrons li")).toContainText([marta.name]);
  }
  await expect(page.locator(".cupPatrons li")).toHaveAttribute("data-mine", "true");
  await guest.locator(".cupPatronsGive").click();
  await expect(guest.locator(".authDialog")).toBeVisible();
  await guest.context().close();

  // The next press is another gift. The cup starts while it is on its way.
  await page.locator(".cupPatronsGive").click();
  let arrives = (): void => undefined;
  onItsWay = new Promise((resolve) => (arrives = resolve));
  await give.click();
  await expect.poll(() => ids.length).toBe(4);
  await database.query("UPDATE cups SET starts_at = $2, rev = rev + 1 WHERE id = $1", [after.id, Date.now() - 1_000]);
  arrives();
  // Nobody registered: the server may have called it off already, and gone on to the next one.
  await expect(window.getByRole("status")).toHaveText(/This challenge has started\. Join the next one\.|cancelled|no longer the current one/u);
  expect(new Set(ids).size).toBe(2);
  expect(await paid("cup_donation")).toEqual([-50_000]);

  // Nobody has registered, so it is not played: all of it comes back.
  await expect.poll(() => paid("cup_donation_refund"), { timeout: 100_000 }).toEqual([50_000]);
  expect(await coins()).toBe(all);
  await page.context().close();
});

test("a patron of a played cup has the emblem to put on, sees it at the table, and has the trophy; a room has no seal", async ({ browser }) => {
  const zane = await account("zane", 0);
  await database.query("INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee, field_size, seed_commit, seed) VALUES ($1, 'poker', '2026-01-03T10:00', 'Europe/Riga', 1767427200000, 'paid', 20000, 200000, 12, 'c', 's')", [`cup-played-${suffix}`]);
  await database.query("INSERT INTO cup_donations (user_id, id, cup_id, display_name, amount, state, created_at) VALUES ($1, $2, $3, $4, 50000, 'confirmed', 1)", [zane.id, randomUUID(), `cup-played-${suffix}`, zane.name]);
  const page = await visit(browser, zane.token, "/");
  await page.getByRole("button", { name: "Store", exact: true }).filter({ visible: true }).first().click();
  const store = page.locator(".storeDialog");
  await store.getByRole("tab", { name: "Table", exact: true }).click();
  await store.getByRole("tab", { name: "Emblems", exact: true }).click();
  await store.locator(".shopCard", { hasText: "Club Patron" }).click();
  await store.getByRole("button", { name: "Equip", exact: true }).click();
  await expect(store.locator(".shopCard", { hasText: "Club Patron" })).toContainText("Equipped");
  if (shots !== undefined) await page.screenshot({ path: `${shots}/emblem-store.png` });
  await page.keyboard.press("Escape");

  const profile = (await (await fetch(`${serverOrigin}/profile/me`, { headers: { authorization: `Bearer ${zane.token}` } })).json()) as { earned: string[] };
  expect(profile.earned).toEqual(["trophy.club-patron"]);

  await page.goto("/");
  await page.getByRole("button", { name: "Multiplayer", exact: true }).filter({ visible: true }).first().click();
  await page.getByRole("button", { name: /Create room/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Create room", exact: true }).click();
  await page.getByRole("button", { name: "Fill bots", exact: true }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.locator('.tableLogo[src*="club-patron"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".patronBadge")).toHaveCount(0);
  if (shots !== undefined) await page.screenshot({ path: `${shots}/emblem-room.png` });
  await page.context().close();
});
