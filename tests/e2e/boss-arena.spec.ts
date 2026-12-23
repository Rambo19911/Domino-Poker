import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";

import { weeklyTasks, type TaskChanges } from "../../apps/web/test/boss/weeklyTasks";
import { CLASSIC_RUN } from "./classic-run";
import { CUP_RUN, mockCup, STATES } from "./cup-mocks";
import { overlapsOf } from "./lobby-parts";
import { serverOrigin, serverPort } from "./ports";

// The Boss Arena as a player finds it: a plate of its own on the lobby's wheel, a button
// under Multiplayer on a phone. It opens a layer over the lobby with the three bosses and the
// two challenges; a game started there comes back there; its reward is paid once, whatever
// tab asks for it. Runs in every run: with the cup or Classic Domino on, the arena stands
// beside their branches, and without them on its own.

const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 1024, height: 768 },
  { width: 844, height: 390 },
  { width: 390, height: 844 },
  { width: 320, height: 640 }
] as const;
type Size = (typeof SIZES)[number];

const COMPUTER = SIZES[1];
const PHONE = SIZES[4];
/** The site's two languages, and the one with the longest words. */
const LANGUAGES = ["en", "lv", "be"] as const;

const branch = (page: Page): Locator => page.locator("[data-boss-branch]:visible");
const arena = (page: Page): Locator => page.getByRole("region", { name: "Boss Arena" });
const challenge = (page: Page, rounds: number): Locator => arena(page).getByRole("listitem").filter({ hasText: `in ${rounds} rounds` });

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, OPTIONS" };

/** The lobby of an account with these weekly tasks, or of a guest (null), its server played by the test. */
async function openLobby(page: Page, size: Size, tasks: TaskChanges | null, language = "en"): Promise<void> {
  await page.setViewportSize(size);
  await mockCup(page, tasks === null ? STATES.guest : STATES.registered);
  await page.route(
    (url) => Number(url.port) === serverPort && url.pathname === "/weekly/tasks",
    (route) => {
      const asked = route.request().method() !== "OPTIONS";
      return route.fulfill({ status: asked ? 200 : 204, headers: { ...CORS, "content-type": "application/json" }, body: asked ? JSON.stringify(weeklyTasks(tasks ?? {})) : "" });
    }
  );
  await page.addInitScript((code) => window.localStorage.setItem("domino-poker-locale", code), language);
  await page.goto("/");
  await expect(branch(page)).toHaveCount(1);
  await expect(page.locator(".lobbyProfileAuthed")).toHaveCount(tasks === null ? 0 : 1);
  if (CUP_RUN) await expect(page.locator("[data-cup-branch]:visible")).toHaveCount(1);
  if (CLASSIC_RUN) await expect(page.locator("[data-game-branch]:visible")).toHaveCount(1);
}

const WON: TaskChanges = { boss30: { progress: 1, claimable: true } };

test.describe("the arena in the lobby", () => {
  for (const size of SIZES) {
    test(`lies over nothing and under nothing at ${size.width}x${size.height}`, async ({ page }) => {
      for (const [who, tasks] of [["guest", null], ["account", WON]] as const) {
        await openLobby(page, size, tasks);
        await expect(branch(page)).toBeVisible();
        const overlaps = async () => {
          const found = await overlapsOf(page);
          // On a computer's narrowest windows a signed-in profile covers the wheel's edge; that is older than the arena.
          return size.width === 1024 && who === "account" ? found.filter((pair) => pair.includes("Boss Arena")) : found;
        };
        await expect.poll(overlaps, { message: who }).toEqual([]);
        await branch(page).scrollIntoViewIfNeeded();
        const box = (await branch(page).boundingBox())!;
        expect(Math.min(box.width, box.height), "room for a finger").toBeGreaterThanOrEqual(44);
        expect(box.x >= 0 && box.x + box.width <= size.width && box.y >= 0 && box.y + box.height <= size.height, `${who}: on the screen`).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "scrolls sideways").toBe(0);
      }
    });
  }

  test("has a gold dot only while a boss's reward waits", async ({ page }) => {
    const dot = () => branch(page).evaluate((button) => getComputedStyle(button, "::after").content);
    for (const size of [COMPUTER, PHONE]) {
      await openLobby(page, size, {});
      await expect(branch(page)).toHaveAccessibleName("Boss Arena");
      expect(await dot()).toBe("none");
      await openLobby(page, size, WON);
      await expect(branch(page)).toHaveAccessibleName("Boss Arena: Claim");
      expect(await dot()).toBe('""');
    }
  });

  test("asks for no boss's picture until the arena is open", async ({ page }) => {
    const asked = new Set<string>();
    page.on("request", (request) => {
      const name = /\/shop\/boss\/([\w-]+)\.webp$/u.exec(new URL(request.url()).pathname)?.[1];
      if (name !== undefined) asked.add(name);
    });
    await openLobby(page, COMPUTER, WON);
    await page.waitForLoadState("networkidle");
    expect([...asked]).toEqual(["arena"]);
    await branch(page).click();
    await expect.poll(() => [...asked].sort()).toEqual(["architect", "arena", "raider", "warden"]);
  });

  for (const size of [COMPUTER, PHONE]) {
    test(`leaves with Domino Poker's side of the coin and comes back with it, moving nothing, at ${size.width}x${size.height}`, async ({ page }) => {
      test.skip(!CLASSIC_RUN, "the other side is Classic Domino's: a run with CLASSIC_E2E=1");
      await openLobby(page, size, WON);
      const drawn = () => page.evaluate(() => {
        const places = [...document.querySelectorAll(".modeWheel, .compactLobbyCoin, .compactMultiplayerButton, .lobbyAboutLinks")];
        return JSON.stringify([...places.filter((place) => place.getClientRects().length > 0).map((place) => Math.round(place.getBoundingClientRect().top)), document.documentElement.scrollHeight]);
      });
      const links = size === PHONE;
      const before = await drawn();
      await page.locator("[data-game-branch]:visible").click();
      await expect(page.locator("[data-boss-branch]")).toHaveCount(0);
      await expect(page.locator(".gameCoin").first()).toHaveAttribute("data-game", "classic");
      if (links) expect(await drawn()).toBe(before);
      await page.locator("[data-game-branch]:visible").click();
      await expect(branch(page)).toBeVisible();
      expect(await drawn()).toBe(before);
    });
  }
});

test.describe("the arena's layer", () => {
  const STATES_SHOWN: Readonly<Record<string, TaskChanges | null>> = {
    guest: null,
    "nothing won": {},
    "one won, one paid": { boss30: { progress: 1, claimed: true }, boss50: { progress: 1, claimable: true } }
  };

  for (const size of SIZES) {
    test(`holds everything it shows at ${size.width}x${size.height}`, async ({ page }) => {
      test.setTimeout(60_000);
      for (const [state, tasks] of Object.entries(STATES_SHOWN)) {
        for (const language of LANGUAGES) {
          await openLobby(page, size, tasks, language);
          await branch(page).click();
          await expect(page.locator(".bossCard img").last()).toBeVisible();
          expect(await outOfPlace(page), `${state}, ${language}`).toEqual([]);
        }
      }
    });
  }

  test("is reached, played and left by the keyboard, and gives the focus back", async ({ page }) => {
    await openLobby(page, COMPUTER, {});
    await branch(page).focus();
    await page.keyboard.press("Enter");
    await expect(arena(page)).toBeVisible();
    await expect(page).toHaveURL(/#boss-arena$/u);
    const back = arena(page).getByRole("button", { name: "Back to the lobby" });
    await expect(back).toBeFocused();
    const play = (rounds: number) => challenge(page, rounds).getByRole("button", { name: "Play" });
    await page.keyboard.press("Tab");
    await expect(play(30)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(play(50)).toBeFocused();
    // The lobby behind the layer is out of reach.
    for (let presses = 0; presses < 12; presses += 1) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.closest(".lobbyContent, .lobbyAbout") === null)).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(arena(page)).toHaveCount(0);
    await expect(page).not.toHaveURL(/#/u);
    await expect(branch(page)).toBeFocused();
    // The system's Back closes it too, and a reload keeps it.
    await page.keyboard.press("Enter");
    await expect(arena(page)).toBeVisible();
    await page.reload();
    await expect(arena(page)).toBeVisible();
    await page.goBack();
    await expect(arena(page)).toHaveCount(0);
    await expect(branch(page)).toBeVisible();
  });

  test("is reached from the weekly tasks, where the bosses' own tasks were", async ({ page }) => {
    for (const size of [COMPUTER, PHONE]) {
      await openLobby(page, size, WON);
      await page.getByRole("button", { name: "Tasks", exact: true }).click();
      const tasks = page.getByRole("dialog", { name: /Tasks/u });
      await tasks.getByRole("button", { name: "Weekly", exact: true }).click();
      await expect(tasks.locator(".dailyCard")).toHaveCount(3);
      await expect(tasks.getByRole("button", { name: "Play" })).toHaveCount(0);
      await tasks.getByRole("button", { name: "Open" }).click();
      await expect(tasks).toHaveCount(0);
      await expect(challenge(page, 30).getByRole("button", { name: "Claim" })).toBeVisible();
      await expect(arena(page).getByRole("button", { name: "Back to the lobby" })).toBeFocused();
    }
  });

  test("lets a guest play, and leads to signing in over it", async ({ page }) => {
    await openLobby(page, PHONE, null);
    await branch(page).click();
    await expect(arena(page).getByRole("timer")).toHaveCount(0);
    await arena(page).getByRole("button", { name: "Sign in to earn these coins" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog").locator(":focus")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(arena(page)).toBeVisible();
    await challenge(page, 50).getByRole("button", { name: "Play" }).click();
    await expect(page.locator(".gameShell")).toBeVisible();
  });
});

/** What of the arena is cut off, scrolls sideways, or lies over something else of it. */
function outOfPlace(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const layer = document.querySelector(".bossArena")!;
    const found: string[] = [];
    const width = document.documentElement.clientWidth;
    const compact = window.innerWidth <= 820 || window.innerHeight <= 680;
    const parts = [...layer.querySelectorAll<HTMLElement>(".cupDock, .bossHead > *, .bossCard, .bossChallengesHead, .bossChallenge, .bossSignIn")];
    if (!compact) parts.push(...document.querySelectorAll<HTMLElement>(".lobbyTopBar > *"));
    // The head is one row: what does not fit in it wraps out of sight.
    const head = layer.querySelector(".bossHead")!.getBoundingClientRect();
    for (const part of layer.querySelectorAll(".bossHead > *")) {
      const box = part.getBoundingClientRect();
      if (box.top < head.bottom && box.bottom > head.bottom) found.push(`${part.className || part.tagName} is cut by the head's edge`);
    }
    for (const part of layer.querySelectorAll<HTMLElement>("*")) {
      const written = [...part.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "");
      const look = getComputedStyle(part);
      if (written && part.getClientRects().length > 0 && parseFloat(look.fontSize) < 14 && Number(look.fontWeight) > 400) found.push(`small and bold: ${part.textContent}`);
    }
    const shown = parts.filter((part) => part.parentElement?.className.includes("bossHead") !== true || part.getBoundingClientRect().top < head.bottom);
    const boxes = shown.map((part) => ({ name: part.className || part.tagName, box: part.getBoundingClientRect() }));
    for (const { name, box } of boxes) if (box.left < -0.5 || box.right > width + 0.5) found.push(`${name} is off the screen`);
    boxes.forEach((a, index) => {
      for (const b of boxes.slice(index + 1)) {
        const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (x > 0.5 && y > 0.5) found.push(`${a.name} over ${b.name}`);
      }
    });
    for (const part of layer.querySelectorAll<HTMLElement>(".bossCard *, .bossChallenge *, .bossBody, .bossPage")) {
      if (part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== "inline") found.push(`${part.className || part.tagName} is wider than its room: ${part.textContent?.slice(0, 40)}`);
    }
    // Two things side by side in a challenge: its words, its coins and its button.
    for (const row of layer.querySelectorAll(".bossChallenge")) {
      const inside = [...row.children].map((child) => child.getBoundingClientRect());
      inside.forEach((a, index) => {
        for (const b of inside.slice(index + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) found.push("a challenge's parts overlap");
      });
    }
    return found;
  });
}

// The real server, with an account of the test's own. A won game of 30 rounds is reported to it
// as the client reports one; it counts a game only after a second a round.
test("lobby, arena, game, reward: a game started in the arena comes back to it, and its reward is paid once in two tabs", async ({ browser, request }) => {
  test.setTimeout(90_000);
  const token = await register(request);
  const headers = { authorization: `Bearer ${token}` };
  const started = await request.post(`${serverOrigin}/sp/start`, { headers, data: { difficulty: "epic", rounds: 30, variant: "weekly_bosses" } });
  expect(started.ok(), await started.text()).toBe(true);
  const { gameToken } = (await started.json()) as { gameToken: string };
  const startedAt = Date.now();

  const page = await visit(browser, token);
  await branch(page).click();
  await expect(challenge(page, 30)).toContainText("150,000");
  await expect(challenge(page, 30)).toContainText("0/1");
  await challenge(page, 30).getByRole("button", { name: "Play" }).click();
  await expect(page.locator(".gameShell")).toBeVisible();
  await expect(page.locator(".gameShell")).toContainText("30");
  await leaveGame(page);
  await expect(arena(page)).toBeVisible();
  await expect(challenge(page, 30).getByRole("button", { name: "Play" })).toBeVisible();

  await expect.poll(() => Date.now() - startedAt, { timeout: 40_000, intervals: [1_000] }).toBeGreaterThan(31_000);
  const won = await request.post(`${serverOrigin}/sp/complete`, { headers, data: { gameToken, placement: 1, bidMet: 20, bidExceeded: 5, bidMissed: 5 } });
  expect(won.ok(), await won.text()).toBe(true);

  // Two tabs, both opened while the reward waited.
  await page.reload();
  const old = await visit(browser, token);
  await branch(old).click();
  const claim = (tab: Page) => challenge(tab, 30).getByRole("button", { name: "Claim" });
  await expect(claim(page)).toBeVisible();
  await expect(claim(old)).toBeVisible();
  const before = await balance(request, token);
  await claim(page).dblclick();
  await expect(challenge(page, 30)).toContainText("Claimed");
  expect(await balance(request, token)).toBe(before + 150_000);
  // The old tab still offers it: the press pays nothing more, and the tab then shows what is so.
  await claim(old).click();
  await expect(challenge(old, 30)).toContainText("Claimed");
  await expect(arena(old).getByRole("alert")).toHaveCount(0);
  expect(await balance(request, token)).toBe(before + 150_000);
  await expect(old.locator(".bossBalance")).toContainText((before + 150_000).toLocaleString("en-GB"));
  await old.keyboard.press("Escape");
  await expect(branch(old)).toHaveAccessibleName("Boss Arena");
  await page.context().close();
  await old.context().close();
});

async function register(request: APIRequestContext): Promise<string> {
  const username = `boss${`${Date.now()}`.slice(-8)}`;
  const answer = await request.post(`${serverOrigin}/auth/register`, { data: { username, password: "boss-arena-e2e-1", email: `${username}@example.test` } });
  expect(answer.ok(), await answer.text()).toBe(true);
  return ((await answer.json()) as { token: string }).token;
}

async function balance(request: APIRequestContext, token: string): Promise<number> {
  const answer = await request.get(`${serverOrigin}/auth/me`, { headers: { authorization: `Bearer ${token}` } });
  return ((await answer.json()) as { balance: number }).balance;
}

/** A tab of the account's own in the lobby. */
async function visit(browser: Browser, token: string): Promise<Page> {
  const context = await browser.newContext({ viewport: COMPUTER, reducedMotion: "reduce" });
  await context.addInitScript((value) => window.localStorage.setItem("domino-poker-auth-token", value), token);
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.locator(".lobbyProfileAuthed")).toBeVisible();
  return page;
}

async function leaveGame(page: Page): Promise<void> {
  const bid = page.getByRole("dialog", { name: /How many tricks/iu });
  await expect(bid).toBeVisible();
  await bid.getByRole("button", { name: "0", exact: true }).click();
  await page.locator(".exitButton").click();
  await page.getByRole("dialog", { name: /^Exit/iu }).getByRole("button", { name: /^Exit/iu }).click();
}
