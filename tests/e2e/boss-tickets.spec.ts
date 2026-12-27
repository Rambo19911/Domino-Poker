import { BOSS_TICKETS, type BossTicketsAnswer, type BossTicketTier } from "@domino-poker/shared";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";

import { weeklyTasks } from "../../apps/web/test/boss/weeklyTasks";
import { outOfPlace } from "./arena-parts";
import { newcomer } from "./newcomer";
import { serverOrigin, serverPort } from "./ports";

// Boss tickets as a player meets them: bought in the arena for coins once, played at the real
// table with the real bots, left and started anew once, and won for points. The server is
// played by the test, but for the last test. A ticket's game is made one round long in the
// page's own script, so that a whole one fits in a test.
//
// BOSS_SHOTS_DIR names a folder to also write pictures to, in every size, in English and Latvian.

const shots = process.env.BOSS_SHOTS_DIR;

const COMPUTER = { width: 1920, height: 1080 };
const PHONE = { width: 390, height: 844 };
const SIZES = [COMPUTER, { width: 1366, height: 768 }, { width: 844, height: 390 }, PHONE, { width: 320, height: 640 }] as const;
type Size = { readonly width: number; readonly height: number };
/** The site's two languages, and the one with the longest words. */
const LANGUAGES = shots === undefined ? (["en", "lv", "be"] as const) : (["en", "lv"] as const);

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };
const TICKET = "11111111-1111-4111-8111-111111111111";

/** The account as the test's server keeps it. */
interface Account {
  balance: number;
  open: BossTicketsAnswer["open"];
  points: number;
  /** The place the page reported, for each ticket. */
  finished: number[];
  bought: string[];
  starts: number;
  language: string;
  /** Nobody answers a finish: the network is lost. */
  offline: boolean;
}

const accountOf = (changes: Partial<Account> = {}): Account => ({ balance: 180_000, open: null, points: 4, finished: [], bought: [], starts: 0, language: "en", offline: false, ...changes });
const openTicket = (starts: number, tier: BossTicketTier = "silver") => ({ id: TICKET, tier, starts });

const arena = (page: Page): Locator => page.getByRole("region", { name: "Boss Arena" });
const ticket = (page: Page, tier: BossTicketTier): Locator => arena(page).locator(`[data-tier="${tier}"]`);
const button = (page: Page, tier: BossTicketTier): Locator => ticket(page, tier).getByRole("button");
const dialog = (page: Page): Locator => page.getByRole("dialog");

function answerOf(account: Account | null, method: string, path: string, body: { readonly tier: BossTicketTier; readonly uuid: string; readonly placement: number }): { readonly status: number; readonly json: unknown } {
  if (account === null) return path === "/sp/boss-ticket" ? { status: 401, json: { error: "unauthorized" } } : { status: 404, json: { error: "not_found" } };
  const plain: Readonly<Record<string, unknown>> = {
    "/auth/me": { user: { id: "tickets-e2e", publicKey: "x", username: "Marta", avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: account.balance, language: account.language },
    "/weekly/tasks": weeklyTasks({}),
    "/profile/me": { publicStats: true, showcase: null, earned: account.points > 0 ? ["trophy.boss-slayer"] : [] },
    "/sp/boss-ticket": { open: account.open, points: account.points }
  };
  if (method === "GET") return path in plain ? { status: 200, json: plain[path] } : { status: 404, json: { error: "not_found" } };
  switch (path) {
    case "/sp/boss-ticket/buy":
      if (!account.bought.includes(body.uuid)) {
        account.bought.push(body.uuid);
        account.balance -= BOSS_TICKETS[body.tier].price;
        account.open = { id: body.uuid, tier: body.tier, starts: 0 };
      }
      return { status: 200, json: { ticket: { ...account.open, status: "open" }, balance: account.balance } };
    case "/sp/boss-ticket/start":
      account.starts += 1;
      account.open = { ...account.open!, starts: account.open!.starts + 1 };
      return { status: 200, json: { ticket: { ...account.open, status: "open" } } };
    case "/sp/boss-ticket/finish": {
      const won = body.placement === 1;
      const pointsAwarded = won ? BOSS_TICKETS[account.open!.tier].points : 0;
      account.finished.push(body.placement);
      account.points += pointsAwarded;
      account.open = null;
      return { status: 200, json: { status: won ? "won" : "lost", pointsAwarded, points: account.points } };
    }
    default:
      return { status: 404, json: { error: "not_found" } };
  }
}

/** The arena of this account, or of a guest (null). `place`: a ticket's game is one round long, and this is how it ends for the player. */
async function openArena(page: Page, size: Size, account: Account | null, { language = "en", place }: { readonly language?: string; readonly place?: number } = {}): Promise<void> {
  await page.setViewportSize(size);
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      if (account?.offline === true && path === "/sp/boss-ticket/finish") return route.abort();
      const { status, json } = answerOf(account, request.method(), path, request.postDataJSON());
      return route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(json) });
    }
  );
  if (account !== null) account.language = language;
  if (place !== undefined) await page.route(/\/_next\/static\/.*\.js/u, async (route) => {
    const answer = await route.fetch();
    const script = (await answer.text())
      .replace(/BOSS_TICKET_ROUNDS = 20\b/gu, "BOSS_TICKET_ROUNDS = 1")
      .replace(/\.indexOf\(humanId\) \+ 1/gu, `.indexOf(humanId) * 0 + ${place}`);
    await route.fulfill({ response: answer, body: script });
  });
  await page.addInitScript(([code, token]) => {
    window.localStorage.setItem("domino-poker-locale", code!);
    if (token !== "") window.localStorage.setItem("domino-poker-auth-token", token!);
  }, [language, account === null ? "" : "token"]);
  // From another page: with only its end changed, an address does not load the page again.
  await page.goto("about:blank");
  await page.goto("/#boss-arena");
  await expect(arena(page).locator("[data-tier]")).toHaveCount(2);
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
}

async function shoot(page: Page, name: string, size: Size, language = "en"): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  // The arena and its windows come in slowly.
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/${name}-${size.width}-${language}.png` });
}

const STATES: Readonly<Record<string, Account | null>> = {
  guest: null,
  none: accountOf(),
  bought: accountOf({ open: openTicket(0, "obsidian") }),
  left: accountOf({ open: openTicket(1) }),
  usedup: accountOf({ open: openTicket(2) }),
  poor: accountOf({ balance: 12_000, points: 60 })
};

for (const size of SIZES)
  test(`the tickets keep inside the arena in every state at ${size.width}x${size.height}`, async ({ page }) => {
    test.setTimeout(120_000);
    for (const [state, account] of Object.entries(STATES))
      for (const language of LANGUAGES) {
        await page.unrouteAll();
        await openArena(page, size, account === null ? null : { ...account }, { language });
        expect(await outOfPlace(page), `${state}, ${language}`).toEqual([]);
        await shoot(page, `arena-${state}-top`, size, language);
        await arena(page).locator(".bossBody").evaluate((body) => body.scrollTo(0, body.scrollHeight));
        await shoot(page, `arena-${state}`, size, language);
        if (state !== "none" && state !== "usedup") continue;
        await button(page, "obsidian").click();
        await expect(dialog(page)).toBeVisible();
        const cut = await dialog(page).evaluate((window) => [window, ...window.querySelectorAll("*")].filter((part) => part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== "inline").map((part) => part.textContent));
        expect(cut, `${state}, ${language}: the purchase`).toEqual([]);
        const box = (await dialog(page).boundingBox())!;
        expect(box.y >= 0 && box.y + box.height <= size.height, `${state}, ${language}: the purchase is on the screen`).toBe(true);
        await shoot(page, `buy-${state}`, size, language);
      }
  });

test("a ticket is paid for once, started when asked, left, and started once more: each step says what is left", async ({ page }) => {
  test.setTimeout(90_000);
  const account = accountOf();
  await openArena(page, COMPUTER, account);
  // A double click opens the question and answers nothing.
  await button(page, "silver").dblclick();
  await expect(dialog(page)).toContainText("155,000");
  expect(account.bought).toEqual([]);
  await dialog(page).getByRole("button", { name: "Confirm" }).dblclick();
  await expect(button(page, "silver")).toHaveText("Play");
  await expect(arena(page).locator(".bossBalance")).toContainText("155,000");
  expect([account.bought.length, account.balance, account.starts]).toEqual([1, 155_000, 0]);

  await button(page, "silver").dblclick();
  await expect(page.locator(".gameShell")).toBeVisible();
  expect(account.starts).toBe(1);
  await leave(page, "You can start again with the same ticket, once.");
  await expect(button(page, "silver")).toHaveText("Continue");
  await expect(ticket(page, "silver")).toContainText("You left this game.");

  // The page is closed in the middle of the game: the arena has the ticket as it was left.
  await button(page, "silver").click();
  await expect(page.locator(".gameShell")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".exitDialog")).toContainText("This is the ticket's last start. If you leave, the ticket is lost.");
  await page.reload();
  await expect(button(page, "silver")).toHaveText(/^Buy/u);
  await expect(page.locator(".gameShell")).toHaveCount(0);
  expect(account.starts).toBe(2);
  await button(page, "obsidian").click();
  await expect(dialog(page)).toContainText("If the game of your last ticket is still open in another window, it will no longer count.");
});

test("a page closed in the middle of the first game leaves a ticket to continue", async ({ page }) => {
  const account = accountOf({ open: openTicket(0) });
  await openArena(page, PHONE, account);
  await button(page, "silver").click();
  await expect(page.locator(".gameShell")).toBeVisible();
  await page.reload();
  await expect(button(page, "silver")).toHaveText("Continue");
  await button(page, "silver").click();
  await expect(page.locator(".gameShell")).toBeVisible();
  expect(account.starts).toBe(2);
});

test("a game won with the network lost keeps its result, and brings its points once the page is opened again", async ({ page }) => {
  test.setTimeout(260_000);
  const account = accountOf({ open: openTicket(2, "obsidian"), offline: true, points: 0 });
  account.open = openTicket(1, "obsidian");
  await openArena(page, COMPUTER, account, { place: 1 });
  await button(page, "obsidian").click();
  await playToEnd(page);
  const result = page.locator(".summaryDialog");
  await expect(result).toContainText("Your result is saved.");
  await shoot(page, "result-offline", COMPUTER);
  await result.getByRole("button", { name: "OK" }).click();
  // Neither a new purchase, which would write the won ticket off, nor anything else until the server has it.
  await expect(button(page, "silver")).toBeDisabled();
  await expect(button(page, "obsidian")).toBeDisabled();
  await shoot(page, "arena-offline", COMPUTER);
  account.offline = false;
  await page.reload();
  await expect(arena(page).getByText("+5 boss points")).toBeVisible();
  await expect(arena(page).getByText("New trophy on your player card")).toBeVisible();
  await expect(arena(page).getByText("Your boss points: 5")).toBeVisible();
  expect(account.finished).toEqual([1]);
  expect(account.balance).toBe(180_000);
});

for (const [place, language] of [[3, "en"], [1, "en"], ...(shots === undefined ? [] : ([[3, "lv"], [1, "lv"]] as const))] as const)
  test(`the result of a ticket's game in place ${place} shows points and no coins, at once (${language})`, async ({ page }) => {
    test.setTimeout(260_000);
    const account = accountOf({ open: openTicket(0), points: 0 });
    await openArena(page, place === 1 ? PHONE : COMPUTER, account, { language, place });
    await button(page, "silver").click();
    await playToEnd(page);
    const result = page.locator(".summaryDialog");
    if (language === "en") {
      for (const words of place === 1 ? ["+1 boss point", "New trophy on your player card", "New title: “Boss Challenger”"] : ["No boss points this time"]) await expect(result).toContainText(words);
    }
    for (const size of SIZES) {
      await page.setViewportSize(size);
      const box = (await result.boundingBox())!;
      expect(await result.evaluate((window) => window.scrollWidth - window.clientWidth), `${size.width}`).toBe(0);
      expect(box.y >= 0 && box.y + box.height <= size.height, `${size.width}: on the screen`).toBe(true);
      await shoot(page, `result-${place}`, size, language);
    }
    await result.locator(".primaryButton").click();
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await arena(page).locator(".bossBody").evaluate((body) => body.scrollTo(0, 0));
      // The decor learns of the new size a moment after the window has it, and later on a busy computer.
      await expect.poll(() => outOfPlace(page), `${size.width}`).toEqual([]);
      await arena(page).locator(".bossBody").evaluate((body) => body.scrollTo(0, body.scrollHeight));
      await shoot(page, `arena-after-${place}`, size, language);
    }
    await expect(button(page, "silver")).toBeEnabled();
    expect(account.finished).toEqual([place]);
    expect(account.balance).toBe(180_000);
  });

/** Answers what the game asks until its last window is there. */
async function playToEnd(page: Page): Promise<void> {
  const end = page.locator(".finalScores");
  // A window over the table is answered before a tile under it.
  const question = page.locator(".bidDialog .bidButton:enabled, .numberDialog .numberChoices button:enabled, .summaryDialog:has(table) .primaryButton").first();
  const tile = page.locator(".humanTileButton.valid, .mpmHandTile.valid").first();
  await expect(async () => {
    if ((await end.count()) === 0) await ((await question.count()) > 0 ? question : tile).click({ timeout: 250 }).catch(() => undefined);
    expect(await end.count()).toBeGreaterThan(0);
  }).toPass({ timeout: 200_000, intervals: [100] });
}

async function leave(page: Page, warning: string): Promise<void> {
  const bid = page.locator(".bidDialog .bidButton").first();
  await bid.click();
  await page.locator(".exitButton").click();
  const exit = page.locator(".exitDialog");
  await expect(exit).toContainText(warning);
  await shoot(page, "leave", COMPUTER);
  await exit.getByRole("button", { name: "Exit" }).click();
  await expect(arena(page)).toBeVisible();
}

// The real server, with an account of the test's own: it pays for the ticket with the reward of
// a challenge, which counts a game only after a second a round.
test("the real server takes the price once, counts each start, and has the page's ticket", async ({ page, request }) => {
  test.setTimeout(90_000);
  const token = await register(request);
  const headers = { authorization: `Bearer ${token}` };
  const { gameToken } = (await (await request.post(`${serverOrigin}/sp/start`, { headers, data: { difficulty: "epic", rounds: 30, variant: "weekly_bosses" } })).json()) as { gameToken: string };
  await page.waitForTimeout(31_000);
  await request.post(`${serverOrigin}/sp/complete`, { headers, data: { gameToken, placement: 1, bidMet: 20, bidExceeded: 5, bidMissed: 5 } });
  await request.post(`${serverOrigin}/weekly/tasks/claim`, { headers, data: { taskId: "boss30" } });
  const balance = async () => ((await (await request.get(`${serverOrigin}/auth/me`, { headers })).json()) as { balance: number }).balance;
  const before = await balance();
  expect(before).toBeGreaterThanOrEqual(150_000);
  const open = async () => ((await (await request.get(`${serverOrigin}/sp/boss-ticket`, { headers })).json()) as BossTicketsAnswer).open;

  await page.setViewportSize(COMPUTER);
  await page.addInitScript((value) => window.localStorage.setItem("domino-poker-auth-token", value), token);
  await page.goto("/#boss-arena");
  await button(page, "silver").click();
  await dialog(page).getByRole("button", { name: "Confirm" }).dblclick();
  await expect(button(page, "silver")).toHaveText("Play");
  expect(await balance()).toBe(before - 25_000);
  await button(page, "silver").click();
  await expect(page.locator(".gameShell")).toBeVisible();
  expect(await open()).toMatchObject({ tier: "silver", starts: 1 });
  await page.reload();
  await button(page, "silver").click();
  await expect(page.locator(".gameShell")).toBeVisible();
  await page.reload();
  await expect(button(page, "silver")).toHaveText(/^Buy/u);
  await button(page, "obsidian").click();
  await dialog(page).getByRole("button", { name: "Confirm" }).click();
  await expect(button(page, "obsidian")).toHaveText("Play");
  expect(await open()).toMatchObject({ tier: "obsidian", starts: 0 });
  expect(await balance()).toBe(before - 125_000);
});

async function register(request: APIRequestContext): Promise<string> {
  const username = `tick${`${Date.now()}`.slice(-8)}`;
  const answer = await request.post(`${serverOrigin}/auth/register`, { headers: newcomer(), data: { username, password: "boss-tickets-e2e-1", email: `${username}@example.test` } });
  expect(answer.ok(), await answer.text()).toBe(true);
  return ((await answer.json()) as { token: string }).token;
}
