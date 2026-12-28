import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import type { PublicKey, social } from "@domino-poker/shared";
import { Client } from "pg";

import { keyOf } from "../../apps/web/test/publicKey";
import { FIVES_SERVER, FIVES_SERVER_NOTE, serveFrom, startServer, type Running } from "./fives-run";
import { friendsOf } from "./lobby-parts";
import { newcomer } from "./newcomer";
import { serverPort } from "./ports";
import { pressUntil } from "./press-until";
import { THIS_RELEASE } from "./release-before";
import { mockSocial } from "./social-mocks";

// Two people with accounts who are friends, each in a browser of their own on the real server: one waits at a table,
// the other opens Friends, sees where they are and is at that table with one press, or reads why not.

test.setTimeout(150_000);

test.afterEach(({ browser }) => Promise.all(browser.contexts().map((context) => context.close())));

const COMPUTER = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
const FEE = 200;

interface Account {
  readonly name: string;
  readonly token: string;
  readonly key: PublicKey;
}

async function asked<Answer>(token: string | null, path: string, body?: object, port = serverPort): Promise<Answer> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(token === null ? newcomer() : { authorization: `Bearer ${token}` }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  expect(response.ok, `${path}: ${response.status}`).toBe(true);
  return (await response.json()) as Answer;
}

async function account(name: string, port = serverPort): Promise<Account> {
  const username = `${name}${randomBytes(3).toString("hex")}`;
  const { token } = await asked<{ token: string }>(null, "/auth/register", { username, password: "Friends-e2e-1234", email: `${username}@example.test` }, port);
  const { user } = await asked<{ user: { publicKey: PublicKey } }>(token, "/auth/me", undefined, port);
  return { name: username, token, key: user.publicKey };
}

/** Anna, who waits somewhere, and Ben, who is her friend. */
async function twoFriends(port = serverPort): Promise<readonly [Account, Account]> {
  const [anna, ben] = await Promise.all([account("anna", port), account("ben", port)]);
  await asked(anna.token, "/friends/ask", { player: ben.key }, port);
  await asked(ben.token, "/friends/answer", { player: anna.key, accept: true }, port);
  return [anna, ben];
}

const coinsOf = async ({ token }: Account): Promise<number> => (await asked<{ balance: number }>(token, "/auth/me")).balance;

interface Visit {
  readonly size?: { readonly width: number; readonly height: number };
  readonly address?: string;
  /** The game server's port, where it is not the run's own. */
  readonly server?: number;
}

/** A browser of their own, a guest's if nobody is named; an error on its page fails the test. */
async function visit(browser: Browser, who: Account | null, { size = COMPUTER, address = "/", server }: Visit = {}): Promise<Page> {
  const context = await browser.newContext({ viewport: size, reducedMotion: "reduce" });
  if (server !== undefined) await serveFrom(context, server);
  if (who !== null) await context.addInitScript((token) => window.localStorage.setItem("domino-poker-auth-token", token), who.token);
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto(address);
  return page;
}

const button = (within: Page | Locator, name: string | RegExp) => within.getByRole("button", { name, ...(typeof name === "string" ? { exact: true } : {}) }).filter({ visible: true }).first();
const friendsWindow = (page: Page) => page.locator(".friendsDialog");
const row = (page: Page, { name }: Pick<Account, "name">) => friendsWindow(page).getByRole("listitem").filter({ hasText: name });
const joinOf = (page: Page, who: Pick<Account, "name">) => row(page, who).getByRole("button", { name: `Join ${who.name}`, exact: true });
/** What the player reads where there is no seat for them. */
const told = (page: Page) => page.locator(".mpInviteDialog").getByRole("alert");

async function openFriends(page: Page): Promise<void> {
  await pressUntil(friendsOf(page), friendsWindow(page), 60_000);
}

/** From here on the page hears nothing new of its friends: it still offers a table that is no more what it was. */
async function deafTo(page: Page): Promise<() => void> {
  let isDeaf = false;
  await page.routeWebSocket(/\/ws\/social$/u, (line) => {
    const server = line.connectToServer();
    server.onMessage((message) => (isDeaf ? undefined : line.send(message)));
  });
  await page.reload();
  return () => (isDeaf = true);
}

test.describe("Domino Poker", () => {
  const seats = (page: Page) => page.locator(".mpSeatGrid");

  async function openTable(browser: Browser, owner: Account, { fee, isPrivate = false }: { readonly fee?: number; readonly isPrivate?: boolean } = {}): Promise<Page> {
    const page = await visit(browser, owner);
    await pressUntil(button(page, "Multiplayer"), button(page, /Create room/), 60_000);
    await button(page, /Create room/).click();
    const dialog = page.getByRole("dialog");
    if (isPrivate) await dialog.getByRole("radio", { name: /Private/ }).check();
    if (fee !== undefined) await dialog.getByLabel(/Entry fee/).fill(String(fee));
    await dialog.getByRole("button", { name: "Create room", exact: true }).click();
    await expect(page.getByText("Seats: 1/4")).toBeVisible();
    return page;
  }

  for (const [where, size] of [["computer", COMPUTER], ["phone", PHONE]] as const)
    test(`one press leads to the friend's table, on a ${where}`, async ({ browser }) => {
      const [anna, ben] = await twoFriends();
      const page = await visit(browser, ben, { size });
      await openFriends(page);
      await expect(row(page, anna)).toContainText("Offline");
      const host = await openTable(browser, anna);
      await expect(row(page, anna)).toContainText("Domino Poker, 1 of 4");
      await joinOf(page, anna).click();
      await expect(seats(page).getByText(anna.name)).toBeVisible({ timeout: 30_000 });
      await expect(host.getByText("Seats: 2/4")).toBeVisible();
      await expect(seats(host).getByText(ben.name)).toBeVisible();
    });

  test("a friend in a private room is only said to be in one", async ({ browser }) => {
    const [anna, ben] = await twoFriends();
    const page = await visit(browser, ben);
    await openFriends(page);
    const host = await openTable(browser, anna, { isPrivate: true });
    await button(host, "Fill bots").click();
    await button(host, "Start").click();
    await expect(row(page, anna)).toContainText("In a private room", { timeout: 30_000 });
    await expect(joinOf(page, anna)).toHaveCount(0);
  });

  test("a table with an entry fee is shown, and paid by the press on a seat of it", async ({ browser }) => {
    const [anna, ben] = await twoFriends();
    const had = await coinsOf(ben);
    const host = await openTable(browser, anna, { fee: FEE });
    const page = await visit(browser, ben);
    await openFriends(page);
    await joinOf(page, anna).click();
    await expect(page.getByText(`Entry fee (gold): ${FEE}`)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(host.getByText("Seats: 1/4")).toBeVisible();
    expect(await coinsOf(ben)).toBe(had);
    await button(page, "Choose seat").click();
    await expect(host.getByText("Seats: 2/4")).toBeVisible();
    expect(await coinsOf(ben)).toBe(had - FEE);
  });

  test("who comes when the last seat is taken reads so, and may look for another table", async ({ browser }) => {
    const [anna, ben] = await twoFriends();
    const host = await openTable(browser, anna);
    await button(host, "Invite").click();
    const link = await host.getByRole("textbox", { name: "Link to this table" }).inputValue();
    const page = await visit(browser, ben);
    const hearNoMore = await deafTo(page);
    await openFriends(page);
    await expect(joinOf(page, anna)).toBeVisible();
    hearNoMore();
    for (const taken of [2, 3, 4]) {
      await visit(browser, null, { address: new URL(link).pathname });
      await expect(host.getByText(`Seats: ${taken}/4`)).toBeVisible({ timeout: 60_000 });
    }
    await joinOf(page, anna).click();
    await expect(told(page)).toHaveText("This table is full.", { timeout: 30_000 });
    await button(page, "Open rooms").click();
    await expect(button(page, /Create room/)).toBeVisible();
  });

  for (const fee of [0, FEE])
    test(`a table for ${fee} coins that is gone by the press leads on to a game with bots`, async ({ browser }) => {
      const [anna, ben] = await twoFriends();
      const host = await openTable(browser, anna, { fee });
      const page = await visit(browser, ben);
      const hearNoMore = await deafTo(page);
      await openFriends(page);
      await expect(joinOf(page, anna)).toBeVisible();
      hearNoMore();
      await button(host, "Delete room").click();
      await button(host.getByRole("dialog"), "Delete room").click();
      await expect(button(host, /Create room/)).toBeVisible();
      await joinOf(page, anna).click();
      await expect(told(page)).toHaveText("This table no longer exists.", { timeout: 30_000 });
      await button(page, "Play against bots").click();
      await expect(page.getByLabel("Domino Poker game table")).toBeVisible({ timeout: 30_000 });
    });
});

for (const [game, address] of [["Classic Domino", "/#classic-rooms"], ["All Fives", "/#fives-rooms"]] as const)
  test.describe(game, () => {
    test.skip(!FIVES_SERVER, FIVES_SERVER_NOTE);
    const leave = (page: Page) => page.getByRole("button", { name: "Leave room" });

    async function openRoom(browser: Browser, owner: Account, fee: number, server?: number): Promise<Page> {
      const page = await visit(browser, owner, { address, ...(server === undefined ? {} : { server }) });
      await pressUntil(button(page, "Create room"), page.getByLabel("Entry fee"), 60_000);
      await page.getByLabel("Entry fee").fill(String(fee));
      await button(page, "Create").click();
      await expect(page.getByText("Waiting for 3 more players")).toBeVisible();
      return page;
    }

    test("one press leads to a seat in the friend's room", async ({ browser }) => {
      const [anna, ben] = await twoFriends();
      const host = await openRoom(browser, anna, 0);
      const page = await visit(browser, ben);
      await openFriends(page);
      await expect(row(page, anna)).toContainText(`${game}, 1 of 4`);
      await joinOf(page, anna).click();
      await expect(leave(page)).toBeVisible({ timeout: 30_000 });
      await expect(host.getByText("Waiting for 2 more players")).toBeVisible();
    });

    test("a room with an entry fee is shown, and paid by the press on a seat of it", async ({ browser }) => {
      const [anna, ben] = await twoFriends();
      const had = await coinsOf(ben);
      const host = await openRoom(browser, anna, FEE);
      const page = await visit(browser, ben, { size: PHONE });
      await openFriends(page);
      await joinOf(page, anna).click();
      const seat = button(page, "Sit at seat 2");
      await expect(seat).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(host.getByText("Waiting for 3 more players")).toBeVisible();
      expect(await coinsOf(ben)).toBe(had);
      await seat.click();
      await expect(leave(page)).toBeVisible();
      await expect.poll(() => coinsOf(ben)).toBe(had - FEE);
    });

    test("who comes when somebody took a seat gets another, and reads it when none is left or the room is gone", async ({ browser }) => {
      const [anna, ben] = await twoFriends();
      const host = await openRoom(browser, anna, 0);
      const page = await visit(browser, ben);
      const hearNoMore = await deafTo(page);
      await openFriends(page);
      await expect(joinOf(page, anna)).toBeVisible();
      hearNoMore();
      for (const seat of [2, 3, 4]) await button(host, `Add a bot at seat ${seat}`).click();
      await joinOf(page, anna).click();
      await expect(told(page)).toHaveText(/This table is full\.|has already begun\./u, { timeout: 30_000 });
      await button(page, "Open rooms").click();
      await expect(button(page, "Create room")).toBeVisible();

      const [clara, dan] = await twoFriends();
      const second = await openRoom(browser, clara, 0);
      const late = await visit(browser, dan);
      const hearNothing = await deafTo(late);
      await openFriends(late);
      await expect(joinOf(late, clara)).toBeVisible();
      hearNothing();
      await button(second, "Close room").click();
      await second.getByRole("dialog").getByRole("button", { name: "Close room" }).click();
      await expect(button(second, "Create room")).toBeVisible();
      await joinOf(late, clara).click();
      await expect(told(late)).toHaveText("This table no longer exists.", { timeout: 30_000 });
    });

    test("while an update comes no table is offered, and who was faster than that reads when games start again", async ({ browser }) => {
      const files = mkdtempSync(join(tmpdir(), "domino-friends-update-"));
      // The server that is started takes this process's environment.
      process.env.UPDATE_DIR = files;
      let server: Running | undefined;
      try {
        server = await startServer(THIS_RELEASE, await newDatabase());
        delete process.env.UPDATE_DIR;
        const { port } = server;
        const [anna, ben] = await twoFriends(port);
        await openRoom(browser, anna, 0, port);
        const [quick, slow] = [await visit(browser, ben, { server: port }), await visit(browser, ben, { server: port })];
        const hearNoMore = await deafTo(quick);
        for (const page of [quick, slow]) {
          await openFriends(page);
          await expect(joinOf(page, anna)).toBeVisible();
        }
        hearNoMore();
        writeFileSync(join(files, "pending.json"), JSON.stringify({ id: "next", version: "99.0", emergency: true, builtAt: Date.now(), firstPendingAt: Date.now() }));
        await expect(row(slow, anna)).toContainText(`${game}, 1 of 4`);
        await expect(joinOf(slow, anna)).toHaveCount(0, { timeout: 20_000 });
        await joinOf(quick, anna).click();
        await expect(told(quick)).toHaveText("New games start after the update.", { timeout: 30_000 });
      } finally {
        delete process.env.UPDATE_DIR;
        await server?.kill();
        rmSync(files, { recursive: true, force: true });
      }
    });
  });

test.describe("a hundred friends", () => {
  const people = Array.from({ length: 100 }, (_, nth): social.Person => {
    const name = `Friend_${String(nth + 1).padStart(3, "0")}`;
    return { u: keyOf(name), name, avatar: `avatar-${String((nth % 24) + 1).padStart(2, "0")}` };
  });
  const [last, shown] = [people[99]!, people[50]!];
  const comes = ({ u }: social.Person): social.ServerMessage => ({ type: "SOCIAL_PRESENCE", changes: [{ u, friend: true, online: true, place: null }] });

  async function listOf(browser: Browser, size: { readonly width: number; readonly height: number }) {
    const page = await visit(browser, await account("ben"), { size });
    await page.route((url) => Number(url.port) === serverPort && url.pathname === "/friends", async (route) => {
      const answer = await route.fetch();
      await route.fulfill({ response: answer, json: { ...((await answer.json()) as object), friends: people } });
    });
    const line = await mockSocial(page);
    await page.reload();
    await openFriends(page);
    await expect(friendsWindow(page).getByRole("listitem")).toHaveCount(100);
    return { page, line };
  }

  for (const [where, size] of [["computer", COMPUTER], ["phone", PHONE]] as const)
    test(`the row under the hand stays there while friends come online, on a ${where}`, async ({ browser }) => {
      const { page, line } = await listOf(browser, size);
      await row(page, shown).scrollIntoViewIfNeeded();
      const at = (await row(page, shown).boundingBox())!;
      await page.mouse.move(at.x + 60, at.y + at.height / 2);
      await page.mouse.down();
      line.tell(comes(last));
      await expect(row(page, last)).toContainText("Online");
      await page.waitForTimeout(1_500);
      expect((await row(page, shown).boundingBox())!.y).toBe(at.y);
      await page.mouse.up();
      await expect(page.getByRole("dialog", { name: shown.name })).toBeVisible();
    });

  test("the keyboard stays on its friend, in sight, when the list has another order", async ({ browser }) => {
    const { page, line } = await listOf(browser, COMPUTER);
    const opener = row(page, shown).getByRole("button");
    await friendsWindow(page).getByRole("button", { name: "Close" }).focus();
    for (let nth = 0; nth < 60 && !(await opener.evaluate((one) => one === document.activeElement)); nth += 1) await page.keyboard.press("Tab");
    await expect(opener).toBeFocused();
    line.tell(comes(shown));
    await expect(friendsWindow(page).getByRole("listitem").first()).toContainText(shown.name);
    await expect(opener).toBeFocused();
    await expect(opener).toBeInViewport();
    line.tell({ type: "SOCIAL_PRESENCE", changes: [{ u: shown.u, friend: true, online: false, seenAt: null }] });
    await expect(friendsWindow(page).getByRole("listitem").nth(50)).toContainText(shown.name);
    await expect(opener).toBeFocused();
    await expect(opener).toBeInViewport();
  });
});

/** A new database beside the run's own, which the run's server is on. */
async function newDatabase(): Promise<string> {
  const address = new URL(process.env.E2E_DATABASE_URL!);
  const client = new Client({ connectionString: address.href });
  await client.connect();
  const name = `friends_${randomBytes(4).toString("hex")}`;
  await client.query(`CREATE DATABASE ${name}`);
  await client.end();
  address.pathname = `/${name}`;
  return address.href;
}
