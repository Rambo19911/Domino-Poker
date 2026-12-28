import { devices, expect, test, type APIRequestContext, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";

import { friendTexts } from "../../apps/web/lib/friends/texts";
import { coveredBy, NOTHING } from "./covered";
import { newcomer } from "./newcomer";
import { serverOrigin, serverPort } from "./ports";
import { pressUntil } from "./press-until";
import { holdBackNext } from "./slow-line";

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
  await expect(told).toContainText("This table costs 200 coins. Create an account or log in to play.", { timeout: 60_000 });
  // Nobody has had an account in this browser: the button and the window begin with one.
  await told.getByRole("button", { name: "Register" }).click();
  await friend.getByRole("tab", { name: "Log in" }).click();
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

test("Back from the game does not come to the page of the link again", async ({ browser }) => {
  for (const link of ["/j/ABCD2345", "/i/K7QM2X"]) {
    const page = await person(browser, COMPUTER);
    await page.goto("/robots.txt");
    await page.setContent(`<a href="${link}">Come and play</a>`);
    await page.getByRole("link").click();
    await expect(page.locator(".lobbyShell, .mpLobby").first(), link).toBeVisible({ timeout: 60_000 });
    // The game has taken the code out of the address.
    await expect(page, link).toHaveURL(/\/$/u, { timeout: 60_000 });
    await page.goBack();
    await expect(page, link).toHaveURL(/\/robots\.txt$/u);
    await page.context().close();
  }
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

test.describe("the way there", () => {
  const LINK = "/#join=ABCD2345";
  /** The line that says where the page is going. */
  const line = (page: Page) => page.locator(".onTheWay");
  const isGameLine = (url: URL) => Number(url.port) === serverPort && url.pathname === "/ws";

  for (const [size, look] of [["computer", COMPUTER], ["phone", PHONE]] as const)
    test(`on a slow line is told from the first picture until the table is there, on a ${size}`, async ({ browser }) => {
      const host = await hostTable(browser);
      const friend = await person(browser, { ...look, locale: "lv-LV" });
      const letGameIn = await holdBackNext(friend);
      let letServerIn = (): void => undefined;
      const isUp = new Promise<void>((resolve) => (letServerIn = resolve));
      await friend.routeWebSocket(isGameLine, async (socket) => {
        await isUp;
        socket.connectToServer();
      });
      await pressLink(friend, host.code);
      await expect(friend.locator(".lobbyShell")).toBeVisible();
      await expect(line(friend)).toBeVisible();
      await expect(line(friend)).toHaveText(friendTexts("en")("onTheWay"));

      letGameIn();
      await expect(friend.locator(".mpLobby")).toBeVisible({ timeout: 60_000 });
      await expect(line(friend)).toBeVisible();
      await expect(line(friend)).toHaveText(friendTexts("lv")("onTheWay"));

      letServerIn();
      await expect(friend.getByText(host.code)).toBeVisible({ timeout: 30_000 });
      await expect(line(friend)).toBeHidden();
      await expect(host.page.getByText("Seats: 2/4")).toBeVisible();
    });

  for (const [width, height] of [[1366, 768], [1920, 1080], [390, 844], [360, 640]] as const)
    test(`the line covers nothing that is pressed, and goes with the next press, at ${width}x${height}`, async ({ browser, request }) => {
      const page = await person(browser, { viewport: { width, height } }, await account(request));
      // The game does not know yet who plays, and waits in the lobby.
      await page.route((url) => Number(url.port) === serverPort && url.pathname === "/auth/me", () => undefined);
      await page.goto(LINK);
      await expect(page).toHaveURL(/\/$/u, { timeout: 60_000 });
      await expect(line(page)).toBeVisible();
      expect(await coveredBy(line(page)), "in the lobby").toEqual(NOTHING);
      await button(page, /rules/iu).click();
      await expect(rules(page)).toBeVisible();
      await rules(page).getByRole("button", { name: "Close" }).click();
      await expect(rules(page)).toHaveCount(0);
      await expect(line(page)).toBeHidden();

      const guest = await person(browser, { viewport: { width, height } });
      await guest.routeWebSocket(isGameLine, () => undefined);
      await guest.goto(LINK);
      await expect(guest.locator(".mpLobby")).toBeVisible({ timeout: 60_000 });
      await expect(line(guest)).toBeVisible();
      expect(await coveredBy(line(guest)), "in the rooms").toEqual(NOTHING);
      await button(guest, /Create room/).click();
      // The window hears the key from the moment it takes the focus.
      await expect(guest.getByRole("dialog").locator(":focus")).toHaveCount(1);
      await guest.keyboard.press("Escape");
      await expect(guest.getByRole("dialog")).toHaveCount(0);
      await expect(line(guest)).toBeHidden();
    });

  test("nothing is told of it without a link to a table, and nothing is left of it when the game's code does not come", async ({ browser }) => {
    const page = await person(browser, COMPUTER);
    for (const address of ["/", "/#friend=K7QM2X"]) {
      await page.goto("/robots.txt");
      await page.goto(address);
      await expect(page.locator(".lobbyShell")).toBeVisible();
      await expect(line(page), address).toBeHidden();
    }
    await page.goto("/robots.txt");
    let fail = (): void => undefined;
    const failed = new Promise<void>((resolve) => (fail = resolve));
    await page.route(/\/_next\/static\/.*\.js(?:\?|$)/u, async (route) => {
      await failed;
      await route.abort();
    });
    await page.goto(LINK, { waitUntil: "commit" });
    await expect(line(page)).toBeVisible();
    fail();
    await expect(line(page)).toBeHidden();
  });
});
