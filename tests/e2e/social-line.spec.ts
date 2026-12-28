import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page, type WebSocket } from "@playwright/test";

import { keyOf } from "../../apps/web/test/publicKey";
import { friendsOf } from "./lobby-parts";
import { newcomer } from "./newcomer";
import { serverOrigin } from "./ports";
import { pressUntil } from "./press-until";
import { mockSocial } from "./social-mocks";

// The second socket of a page whose player is signed in, for news of friends and teams. It must never touch the
// one a table is played on: that is asked of the real server, with two tabs of one browser.

const TOKEN_KEY = "domino-poker-auth-token";
const TEN_MINUTES = 10 * 60_000;
/** The longest a page waits before it asks whether a part is on again. */
const FIVE_MINUTES = 5 * 60_000;

/** A new account's token. */
async function register(request: APIRequestContext): Promise<string> {
  const username = `line${`${Date.now()}`.slice(-8)}`;
  const answer = await request.post(`${serverOrigin}/auth/register`, { headers: newcomer(), data: { username, password: "social-line-e2e-1", email: `${username}@example.test` } });
  expect(answer.ok(), await answer.text()).toBe(true);
  return ((await answer.json()) as { token: string }).token;
}

/** A browser somebody is signed in to. All its tabs share the account and what the browser keeps. */
async function browserOf(browser: Browser, token: string): Promise<BrowserContext> {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  await context.addInitScript(([key, value]) => window.localStorage.setItem(key!, value!), [TOKEN_KEY, token]);
  return context;
}

interface Sockets {
  /** Of the games, and of the social line: every one the page has opened, in order. */
  readonly games: WebSocket[];
  readonly social: WebSocket[];
  /** Frames the page got on either. */
  readonly heard: { games: number; social: number };
}

/** Asked before the page is opened. */
function socketsOf(page: Page): Sockets {
  const sockets: Sockets = { games: [], social: [], heard: { games: 0, social: 0 } };
  page.on("websocket", (socket) => {
    const { pathname } = new URL(socket.url());
    const kind = pathname === "/ws" ? "games" : pathname === "/ws/social" ? "social" : null;
    if (kind === null) return;
    sockets[kind].push(socket);
    socket.on("framereceived", () => (sockets.heard[kind] += 1));
  });
  return sockets;
}

/**
 * The socket the games are on now; asked later whether it is still that one, and open. A development build mounts
 * a screen twice as it opens, so the page may have had one before it.
 */
function gamesLine(sockets: Sockets): () => boolean {
  const [now, count] = [sockets.games.at(-1), sockets.games.length];
  return () => now !== undefined && !now.isClosed() && sockets.games.length === count;
}

/** The page's tab goes behind another one, or comes back to the front. */
async function look(page: Page, state: "hidden" | "visible"): Promise<void> {
  await page.evaluate((now) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => now });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}

const multiplayer = (page: Page) => page.getByRole("button", { name: "Multiplayer", exact: true }).first();
const signedIn = (page: Page) => page.locator(".lobbyProfileAuthed");

test("a second tab in the lobby leaves the online table of the first alone", async ({ browser, request }) => {
  test.setTimeout(150_000);
  const context = await browserOf(browser, await register(request));
  const table = await context.newPage();
  const atTable = socketsOf(table);
  await table.goto("/");
  await expect(signedIn(table)).toBeVisible();
  const create = table.getByRole("button", { name: /Create room/ }).first();
  await pressUntil(multiplayer(table), create);
  await create.click();
  await table.getByRole("dialog").getByRole("button", { name: "Create room", exact: true }).click();
  await table.getByRole("button", { name: "Fill bots", exact: true }).click();
  await table.getByRole("button", { name: "Start", exact: true }).click();
  await expect(table.getByLabel("Domino Poker game table")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => atTable.heard.social, "the line of the table's page is open").toBeGreaterThan(0);
  const isUntouched = gamesLine(atTable);
  expect(isUntouched()).toBe(true);

  const lobby = await context.newPage();
  const inLobby = socketsOf(lobby);
  for (const visit of [1, 2]) {
    await lobby.goto("/");
    await expect(signedIn(lobby)).toBeVisible();
    await expect.poll(() => inLobby.social.length, "a line of its own at each visit").toBe(visit);
    await expect.poll(() => inLobby.heard.social).toBeGreaterThanOrEqual(visit);
  }

  // The first tab plays on, on the socket it had.
  const bid = table.getByRole("dialog", { name: /How many tricks/iu });
  await expect(bid).toBeVisible({ timeout: 45_000 });
  await bid.getByRole("button", { name: "1", exact: true }).click();
  await expect(bid).toBeHidden();
  await lobby.close();
  const heard = atTable.heard.games;
  await expect.poll(() => atTable.heard.games, "the table goes on").toBeGreaterThan(heard);
  await expect(table.getByLabel("Domino Poker game table")).toBeVisible();
  expect(isUntouched(), "the socket of the table").toBe(true);
  expect(atTable.social).toHaveLength(1);
  expect(inLobby.games, "the lobby needs no socket of the games").toHaveLength(0);
  await context.close();
});

test("a page hidden for ten minutes lets its line go, and has one again when it is seen; the games' socket stays", async ({ browser, request }) => {
  test.setTimeout(90_000);
  const context = await browserOf(browser, await register(request));
  const page = await context.newPage();
  const sockets = socketsOf(page);
  await page.clock.install();
  await page.goto("/");
  await expect(signedIn(page)).toBeVisible();
  await pressUntil(multiplayer(page), page.getByRole("button", { name: /Create room/ }).first());
  await expect.poll(() => sockets.heard.social).toBeGreaterThan(0);
  await expect.poll(() => sockets.heard.games).toBeGreaterThan(0);
  const isUntouched = gamesLine(sockets);

  await look(page, "hidden");
  const heard = { ...sockets.heard };
  await page.clock.fastForward(TEN_MINUTES - 30_000);
  await expect.poll(() => sockets.heard.social, "it is asked whether it is there, and answers").toBeGreaterThan(heard.social);
  expect(sockets.social[0]!.isClosed()).toBe(false);
  await page.clock.fastForward(30_000);
  await expect.poll(() => sockets.social[0]!.isClosed()).toBe(true);

  await look(page, "visible");
  await expect.poll(() => sockets.social.length).toBe(2);
  await expect.poll(() => sockets.heard.games, "the games' socket answers as before").toBeGreaterThan(heard.games);
  expect(isUntouched(), "the socket of the games").toBe(true);
  await context.close();
});

test("a line the server switches off is not tried again, whatever the page does, until it is on: then it comes back by itself", async ({ browser, request }) => {
  test.setTimeout(90_000);
  const token = await register(request);
  const context = await browserOf(browser, token);
  const page = await context.newPage();
  const line = await mockSocial(page, { online: [{ u: keyOf("Anna"), friend: true, online: true, place: null }] });
  const isAnnaSeen = friendsOf(page).locator(".friendsOnline");
  let off: readonly string[] = [];
  await page.route(`${serverOrigin}/switches`, (route) => route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { off } }));
  await page.clock.install();
  await page.goto("/");
  await expect(signedIn(page)).toBeVisible();
  await expect.poll(() => line.sent.length).toBe(1);
  await expect(isAnnaSeen).toBeVisible();
  expect(line.sent[0]).toMatchObject({ type: "HELLO", authToken: token });
  expect(line.sent[0]!.reconnectToken).toBeUndefined();
  expect(line.sent[0]!.clientId).not.toBe(await page.evaluate(() => localStorage.getItem("domino-poker-client-id")));

  await line.close(4007);
  await expect(async () => {
    await page.clock.runFor(1_000);
    expect(line.sent.length, "come again").toBe(2);
  }).toPass();

  off = ["social"];
  line.tell({ type: "SOCIAL_SWITCHES", off: ["social"] });
  await line.close(4008);
  await expect(isAnnaSeen).toHaveCount(0);
  await page.clock.runFor(60_000);
  await look(page, "hidden");
  await page.clock.fastForward(TEN_MINUTES + 60_000);
  await look(page, "visible");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.clock.runFor(60_000);
  expect(line.sent).toHaveLength(2);

  off = [];
  await expect(async () => {
    await page.clock.fastForward(FIVE_MINUTES);
    expect(line.sent.length, "the page was not loaded again").toBe(3);
  }).toPass();
  await expect(isAnnaSeen).toBeVisible();
  await context.close();
});

test("an account the server does not know is refused once and without a word, and a guest asks for nothing", async ({ page }) => {
  const said: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") said.push(message.text());
  });
  page.on("pageerror", (error) => said.push(error.message));
  const sockets = socketsOf(page);
  await page.goto("/");
  await expect(multiplayer(page)).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(sockets.social, "a guest").toHaveLength(0);

  // As in the specs that play the account's server themselves.
  await page.route(`${serverOrigin}/auth/me`, (route) =>
    route.fulfill({
      status: 200,
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" },
      json: { user: { id: "social-e2e", publicKey: "x", username: "Marta", avatar: "avatar-01" }, stats: null, rankBadge: null, balance: 20_000, language: "en" }
    })
  );
  await page.addInitScript(([key]) => window.localStorage.setItem(key!, "made-up-token"), [TOKEN_KEY]);
  said.length = 0;
  await page.goto("/");
  await expect(signedIn(page)).toBeVisible();
  await expect.poll(() => sockets.social.length).toBe(1);
  await expect.poll(() => sockets.social[0]!.isClosed()).toBe(true);
  await page.waitForTimeout(3_000);
  expect(sockets.social).toHaveLength(1);
  expect(said.filter((text) => /socket|\[mp\]|social/iu.test(text))).toEqual([]);
});
