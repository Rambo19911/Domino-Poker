import { devices, expect, test, type APIRequestContext, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";

import { newcomer } from "./newcomer";
import { serverOrigin, serverPort } from "./ports";
import { pressUntil } from "./press-until";

// A friend gets a link to a table in a message and presses it: what that one press comes to,
// with the host in a browser of their own on the real server.

test.setTimeout(150_000);

const AUTH_TOKEN_STORAGE_KEY = "domino-poker-auth-token";
const COMPUTER: BrowserContextOptions = { viewport: { width: 1366, height: 768 } };
const PHONE: BrowserContextOptions = devices["Pixel 7"];
const PASSWORD = "Room-link-e2e-1";
const FEE = 200;

interface Account {
  readonly username: string;
  readonly token: string;
}

let made = 0;
async function account(request: APIRequestContext): Promise<Account> {
  const username = `Link${`${Date.now()}`.slice(-7)}${(made += 1)}`;
  const answer = await request.post(`${serverOrigin}/auth/register`, { headers: newcomer(), data: { username, password: PASSWORD, email: `${username}@example.test` } });
  expect(answer.ok(), `register failed: ${answer.status()} ${await answer.text()}`).toBe(true);
  return { username, token: ((await answer.json()) as { token: string }).token };
}
const coins = async (request: APIRequestContext, { token }: Account): Promise<number> => {
  const answer = await request.get(`${serverOrigin}/auth/me`, { headers: { authorization: `Bearer ${token}` } });
  return ((await answer.json()) as { balance: number }).balance;
};

/** A browser of its own; an error on its page fails the test. */
async function person(browser: Browser, look: BrowserContextOptions, who?: Account): Promise<Page> {
  const context = await browser.newContext({ ...look, reducedMotion: "reduce" });
  if (who !== undefined) await context.addInitScript(([key, value]) => window.localStorage.setItem(key!, value!), [AUTH_TOKEN_STORAGE_KEY, who.token]);
  const page = await context.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  return page;
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, ...(typeof name === "string" ? { exact: true } : {}) }).filter({ visible: true }).first();
const seats = (page: Page) => page.locator(".mpSeatGrid");
const rules = (page: Page) => page.getByRole("dialog", { name: "Game rules" });
const table = (page: Page) => page.getByLabel("Domino Poker game table");

/** The host makes a private table, and has its code. */
async function hostTable(browser: Browser, { host, fee }: { host?: Account; fee?: number } = {}): Promise<{ page: Page; code: string }> {
  const page = await person(browser, COMPUTER, host);
  await page.goto("/");
  await pressUntil(button(page, "Multiplayer"), button(page, /Create room/), 60_000);
  await button(page, /Create room/).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /Private/ }).check();
  if (fee !== undefined) await dialog.getByLabel(/Entry fee/).fill(String(fee));
  await dialog.getByRole("button", { name: "Create room", exact: true }).click();
  const code = await page.locator(".mpRoomCodePanel strong").innerText();
  return { page, code };
}

/** The friend's one press: on the link, in a message. */
async function pressLink(page: Page, code: string): Promise<void> {
  await page.goto("/robots.txt");
  await page.setContent(`<a href="/j/${code}">Come and play</a>`);
  await page.getByRole("link").click();
}

for (const [size, look] of [["computer", COMPUTER], ["phone", PHONE]] as const)
  test(`who has never played sits down by one press on the link, and the rules give way to the match, on a ${size}`, async ({ browser }) => {
    const host = await hostTable(browser);
    const friend = await person(browser, look);
    await pressLink(friend, host.code);

    await expect(rules(friend)).toBeVisible({ timeout: 60_000 });
    await expect(friend.getByText(host.code)).toBeVisible();
    await expect(seats(host.page).getByText("Open seat", { exact: true }).first()).toBeVisible();
    await expect(host.page.getByText("Seats: 2/4")).toBeVisible();

    await button(host.page, "Fill bots").click();
    await button(host.page, "Start").click();
    await expect(rules(friend)).toBeHidden();
    await expect(table(friend)).toBeVisible({ timeout: 30_000 });
    await expect(table(host.page)).toBeVisible();
    await expect(rules(friend)).toBeHidden();
  });

test("a table the host has filled with bots has a place for the friend, whose link also outlives a reload before the server is there", async ({ browser }) => {
  const host = await hostTable(browser);
  await button(host.page, "Fill bots").click();
  const bots = seats(host.page).getByText("AI", { exact: true });
  await expect(bots).toHaveCount(3);

  const friend = await person(browser, COMPUTER);
  let isUp = false;
  await friend.routeWebSocket((url) => Number(url.port) === serverPort && url.pathname === "/ws", (socket) => (isUp ? void socket.connectToServer() : undefined));
  await pressLink(friend, host.code);
  await expect(friend.locator(".mpLobby")).toBeVisible({ timeout: 60_000 });
  expect(new URL(friend.url()).hash).toBe("");
  isUp = true;
  await friend.reload();
  await expect(rules(friend)).toBeVisible({ timeout: 60_000 });
  await expect(bots).toHaveCount(2);
  await expect(host.page.getByText("Seats: 4/4")).toBeVisible();
});

test("a table with an entry fee is paid by the press on a seat and by nothing before it, with a sign-in on the way", async ({ browser, request }) => {
  const [owner, guest] = [await account(request), await account(request)];
  const before = await coins(request, guest);
  const host = await hostTable(browser, { host: owner, fee: FEE });

  const friend = await person(browser, PHONE);
  await pressLink(friend, host.code);
  const told = friend.getByRole("dialog", { name: "Multiplayer" });
  await expect(told).toContainText("This table costs 200 coins. Log in to play.", { timeout: 60_000 });
  await told.getByRole("button", { name: "Log in" }).click();
  await friend.getByLabel("Username").fill(guest.username);
  await friend.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await friend.locator(".authSubmit").click();

  await expect(friend.getByText("Entry fee (gold): 200")).toBeVisible({ timeout: 30_000 });
  await expect(friend.getByRole("dialog")).toHaveCount(0);
  await expect(host.page.getByText("Seats: 1/4")).toBeVisible();
  expect(await coins(request, guest)).toBe(before);

  await button(friend, "Choose seat").click();
  await expect(host.page.getByText("Seats: 2/4")).toBeVisible();
  await expect(seats(host.page).getByText(guest.username)).toBeVisible();
  expect(await coins(request, guest)).toBe(before - FEE);
});

test("a table that has begun, or is gone, leads on to the open rooms or to a table with bots", async ({ browser }) => {
  const host = await hostTable(browser);
  await button(host.page, "Fill bots").click();
  await button(host.page, "Start").click();
  await expect(button(host.page, "Start")).toBeHidden({ timeout: 30_000 });

  const friend = await person(browser, COMPUTER);
  await pressLink(friend, host.code);
  const told = friend.getByRole("dialog", { name: "Multiplayer" });
  await expect(told).toContainText("The game at this table has already begun.", { timeout: 60_000 });
  await told.getByRole("button", { name: "Open rooms" }).click();
  await expect(told).toBeHidden();
  await expect(button(friend, /Create room/)).toBeVisible();

  await pressLink(friend, "ZZZZ2345");
  await expect(told).toContainText("This table no longer exists.", { timeout: 60_000 });
  await told.getByRole("button", { name: "Play against bots" }).click();
  await expect(table(friend)).toBeVisible({ timeout: 30_000 });
});

test("who already sits at a table stays there: at their own by its link, at another with a word about it", async ({ browser }) => {
  const [first, second] = [await hostTable(browser), await hostTable(browser)];
  await pressLink(first.page, first.code);
  await expect(first.page.getByText(first.code)).toBeVisible({ timeout: 60_000 });
  await expect(first.page.getByText("Seats: 1/4")).toBeVisible();
  await expect(first.page.getByRole("dialog", { name: "Multiplayer" })).toHaveCount(0);

  await pressLink(first.page, second.code);
  const told = first.page.getByRole("dialog", { name: "Multiplayer" });
  await expect(told).toContainText("You are already at another table.", { timeout: 60_000 });
  await told.getByRole("button", { name: "OK" }).click();
  await expect(told).toBeHidden();
  await expect(first.page.getByText(first.code)).toBeVisible();
  await expect(second.page.getByText("Seats: 1/4")).toBeVisible();
});
