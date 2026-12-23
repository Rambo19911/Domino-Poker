import { createHash, randomUUID } from "node:crypto";

import { expect, test, type Browser, type Page } from "@playwright/test";
import { Client } from "pg";

import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { CUP_RUN, CUP_RUN_NOTE } from "./cup-mocks";
import { giveEachOther, lossyLine } from "./give-each-other";
import { reactToEachOther } from "./react-to-each-other";

// Two people in a room of the real server, of Domino Poker and of Classic: what one reacts with
// the other sees, until they mute them; and what one gives stands by the other, paid for once. At a cup's table: public-keys.spec.ts, which starts one.
// Run with CUP_E2E=1, CLASSIC_E2E=1 and E2E_DATABASE_URL (see playwright.config.ts).

test.skip(!CUP_RUN || !CLASSIC_RUN || process.env.E2E_DATABASE_URL === undefined, `${CUP_RUN_NOTE}; ${CLASSIC_RUN_NOTE}; and E2E_DATABASE_URL for the server's side`);
test.setTimeout(180_000);

const COMPUTER = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
const suffix = `${Date.now()}`.slice(-6);

interface Account {
  readonly id: string;
  readonly name: string;
  readonly token: string;
}
let database: Client;
let marta: Account;
let ben: Account;

/** Written into the database, signed in: the server lets one address register five an hour. */
async function account(name: string): Promise<Account> {
  const [id, token, username, now] = [randomUUID(), randomUUID(), `${name}${suffix}`, Date.now()];
  await database.query("INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ($1, $2, $2, 'x', 'avatar-04', $3, $3)", [id, username, now]);
  await database.query("INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at) VALUES ($1, $2, $3, $3, $4)", [createHash("sha256").update(token).digest("hex"), id, now, now + 3_600_000]);
  await database.query("INSERT INTO coin_balances (user_id, balance, updated_at) VALUES ($1, 20000, $2)", [id, now]);
  return { id, name: username, token };
}

/** Marta has one pack of stickers. */
test.beforeAll(async () => {
  database = new Client({ connectionString: process.env.E2E_DATABASE_URL! });
  await database.connect();
  marta = await account("marta");
  ben = await account("ben");
  await database.query("INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) VALUES ($1, $2, -1, 'store_purchase', 'stickers.moods', 1)", [randomUUID(), marta.id]);
});
test.afterAll(() => database.end());

async function visit(browser: Browser, one: Account, path: string, viewport: typeof COMPUTER): Promise<Page & { readonly line: Awaited<ReturnType<typeof lossyLine>> }> {
  const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
  await context.addInitScript((token) => localStorage.setItem("domino-poker-auth-token", token), one.token);
  const page = await context.newPage();
  const line = await lossyLine(page);
  await page.goto(path);
  return Object.assign(page, { line });
}

test("in a room of Domino Poker", async ({ browser }) => {
  const [hers, his] = [await visit(browser, marta, "/", COMPUTER), await visit(browser, ben, "/", COMPUTER)];
  for (const page of [hers, his]) await page.getByRole("button", { name: "Multiplayer", exact: true }).filter({ visible: true }).first().click();
  await hers.getByRole("button", { name: /Create room/ }).first().click();
  // By its three rounds the room is told from those that other specs have left.
  await hers.getByRole("dialog").getByRole("spinbutton").first().fill("3");
  await hers.getByRole("dialog").getByRole("button", { name: "Create room", exact: true }).click();
  await his.locator(".mpRoomRow", { has: his.locator(".mpRoomSeats", { hasText: /^\D+: 3$/u }) }).getByRole("button", { name: "Join", exact: true }).click();
  await his.getByRole("button", { name: "Choose seat" }).first().click();
  await expect(hers.locator(".mpSeatCard.isFilled")).toHaveCount(2);
  await hers.getByRole("button", { name: "Fill bots", exact: true }).click();
  await hers.getByRole("button", { name: "Start", exact: true }).click();
  for (const page of [hers, his]) await expect(page.getByLabel("Domino Poker game table")).toBeVisible({ timeout: 30_000 });
  await his.setViewportSize(PHONE);
  await giveEachOther(hers, his, { marta, ben, database, line: hers.line });
  await reactToEachOther(hers, his, marta.name, "sticker.sleepy");
  for (const page of [hers, his]) await page.context().close();
});

test("in a room of Classic Domino", async ({ browser }) => {
  const [hers, his] = [await visit(browser, marta, "/#classic-rooms", COMPUTER), await visit(browser, ben, "/#classic-rooms", PHONE)];
  await hers.getByRole("button", { name: "Create room" }).first().click();
  await hers.getByRole("button", { name: "Create", exact: true }).click();
  await his.locator(".classicRoomRow", { hasText: marta.name }).getByRole("button", { name: "Sit at seat 2" }).click();
  await hers.getByRole("button", { name: "Add a bot at seat 3" }).click();
  await hers.getByRole("button", { name: "Add a bot at seat 4" }).click();
  for (const page of [hers, his]) await expect(page.locator(".classicHandTile").first()).toBeVisible({ timeout: 30_000 });
  await giveEachOther(hers, his, { marta, ben, database, line: hers.line });
  await reactToEachOther(hers, his, marta.name, "sticker.sleepy");
  for (const page of [hers, his]) await page.context().close();
});
