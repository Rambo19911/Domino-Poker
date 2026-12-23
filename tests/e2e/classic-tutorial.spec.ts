import { expect, test, type Page } from "@playwright/test";

import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { serverPort } from "./ports";

// The first game's hints in a real browser, at the table against the computer
// (the same hints, from the same code, stand on a room's table). A browser's
// first Classic match shows them; its second shows none; "Skip tutorial" ends
// them for good; and an account that has Classic games never sees one, on a
// browser new to it either. A hint covers nothing of the table and takes no
// click: only "Skip tutorial" does.
//
// The match is dealt from a seed in the address, and the page's clock is the
// test's, so the bots' pauses pass at once. Where an account is signed in the
// server is played by the test: `/auth/me` and the account's Classic statistics.

test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);
// Rounds are played whole here, beside the other Classic specs' open pages: like theirs, the time allowed is for a busy computer.
test.setTimeout(120_000);

const SIZES = [
  { name: "computer", width: 1280, height: 720 },
  { name: "phone", width: 390, height: 844 },
  { name: "small phone", width: 320, height: 568 }
] as const;
const USED_KEY = "domino-poker-classic-tutorial";
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
};
/** Everything a hint must keep clear of. */
const TABLE = [".classicProfile", ".classicHandTile", ".classicPanel", ".classicPill", ".classicVerdict", ".classicNext", ".classicLeave", ".classicRoundNo", ".classicLineTile", ".classicSlot", ".classicOpen"];

const hint = (page: Page) => page.locator(".classicHint");

/**
 * Whether the hints' own code is on the page: their styles come with it (and with nothing else), so a
 * rule of theirs in the page's style sheets tells. It is loaded for a first match only.
 */
async function hintsLoaded(page: Page): Promise<boolean> {
  return page.evaluate(() =>
    [...document.styleSheets].some((sheet) => {
      try {
        return [...sheet.cssRules].some((rule) => rule.cssText.includes(".classicHintSkip"));
      } catch {
        return false;
      }
    })
  );
}

/** The match of a seed on the table: its setup confirmed with Easy bots and 50 points. */
async function startMatch(page: Page, seed: string): Promise<void> {
  await page.goto(`/#classic=${seed}`);
  const setup = page.getByRole("dialog", { name: "Classic Domino" });
  await setup.getByRole("button", { name: "Easy" }).click();
  await setup.getByRole("button", { name: "50", exact: true }).click();
  await setup.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator("main.classicScreen")).toBeVisible();
}

/** The bots play until the table asks something of the player: a tile, an end, or the next round. */
async function untilAsked(page: Page): Promise<void> {
  const asked = page.locator(".classicHandTile.can, .classicSlot, .classicNext");
  for (let step = 0; step < 400 && (await asked.count()) === 0; step++) await page.clock.runFor(400);
  await expect(asked.first()).toBeVisible();
}

/** Plays on, by the first tile that fits and the first end offered, until the round's result is on the table. */
async function untilRoundOver(page: Page): Promise<void> {
  const next = page.locator(".classicNext");
  for (let step = 0; step < 400 && (await next.count()) === 0; step++) {
    const slot = page.locator(".classicSlot");
    const mine = page.locator(".classicHandTile.can");
    if ((await slot.count()) > 0) await slot.first().click();
    else if ((await mine.count()) > 0) await mine.first().click();
    else await page.clock.runFor(400);
  }
  await expect(next).toBeVisible();
}

/** What of the table the hint's bubble or its button lies over or takes a tap from, and what takes a click in the bubble's middle. */
async function inTheWay(page: Page): Promise<{ covered: string[]; tapsTaken: string[]; offScreen: boolean; clickTaker: boolean; focusTaken: boolean }> {
  return page.evaluate((table) => {
    const box = (element: Element) => element.getBoundingClientRect();
    const hint = document.querySelector(".classicHint")!;
    const phone = document.querySelector(".classicPhone") !== null;
    // On a phone the hint's own box is the bubble; on a computer the bubble is the text's, with the button beside it.
    const parts = [phone ? hint : hint.querySelector(".classicHintText")!, hint.querySelector(".classicHintSkip")!].map(box);
    const covered = table.filter((selector) =>
      [...document.querySelectorAll(selector)].map(box).some((other) =>
        parts.some((part) => Math.min(part.right, other.right) - Math.max(part.left, other.left) > 0.5 && Math.min(part.bottom, other.bottom) - Math.max(part.top, other.top) > 0.5)
      )
    );
    // The button answers a finger beyond what is drawn of it: not where something of the table would.
    const skip = hint.querySelector(".classicHintSkip");
    const tapsTaken = table.filter((selector) =>
      [...document.querySelectorAll(selector)].map(box).some((other) =>
        [other.left + 1, (other.left + other.right) / 2, other.right - 1].some((x) =>
          [other.top + 1, (other.top + other.bottom) / 2, other.bottom - 1].some((y) => document.elementFromPoint(x, y) === skip)
        )
      )
    );
    const offScreen = parts.some((part) => part.left < 0 || part.top < 0 || part.right > window.innerWidth + 0.5 || part.bottom > window.innerHeight + 0.5);
    const words = box(hint.querySelector(".classicHintText")!);
    const under = document.elementFromPoint(words.left + words.width / 2, words.top + Math.min(words.height / 2, 6));
    return { covered, tapsTaken, offScreen, clickTaker: under !== null && hint.contains(under), focusTaken: hint.contains(document.activeElement) };
  }, TABLE);
}

/** The room a finger has for "Skip tutorial", in window pixels: how far up, down, left and right of its middle a tap still reaches it. */
async function fingerRoom(page: Page): Promise<{ width: number; height: number }> {
  return page.getByRole("button", { name: "Skip tutorial" }).evaluate((button) => {
    const box = button.getBoundingClientRect();
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    const reach = (dx: number, dy: number): number => {
      let step = 0;
      while (step < 200 && document.elementFromPoint(x + dx * (step + 1), y + dy * (step + 1)) === button) step += 1;
      return step;
    };
    return { width: reach(-1, 0) + reach(1, 0) + 1, height: reach(0, -1) + reach(0, 1) + 1 };
  });
}

for (const size of SIZES) {
  test(`a browser's first match shows the hint of the first turn on a ${size.name}, out of the table's way; its second match shows none`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.clock.install();
    await startMatch(page, "e2e-tutorial-1");

    // The first turn: the hint says how to play, politely, with the one way out of the tutorial.
    await untilAsked(page);
    await expect(page.getByText("Your turn")).toBeVisible();
    await expect(hint(page)).toHaveAttribute("data-hint", "play");
    await expect(hint(page)).toContainText("Tap a lit tile to play it: one of its numbers matches an end of the line.");
    await expect(page.locator("[aria-live='polite'] .classicHint")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Skip tutorial" })).toHaveCount(1);
    expect(await inTheWay(page)).toEqual({ covered: [], tapsTaken: [], offScreen: false, clickTaker: false, focusTaken: false });
    const room = await fingerRoom(page);
    expect(room.height, "a finger's height for the way out").toBeGreaterThanOrEqual(32);
    expect(room.width, "a finger's width for the way out").toBeGreaterThanOrEqual(44);
    expect(await page.evaluate((key) => window.localStorage.getItem(key), USED_KEY)).not.toBeNull();
    expect(await hintsLoaded(page)).toBe(true);

    // The player plays under it as ever, and it goes; the round's result has its own, clear of the result and its button.
    await untilRoundOver(page);
    await expect(hint(page)).toHaveAttribute("data-hint", /^(roundWon|blocked)$/u);
    expect(await inTheWay(page)).toEqual({ covered: [], tapsTaken: [], offScreen: false, clickTaker: false, focusTaken: false });
    await page.locator(".classicNext").click();
    await expect(page.locator(".classicHint[data-hint='roundWon'], .classicHint[data-hint='blocked']")).toHaveCount(0);

    // The match is left; the next one in this browser has nothing of the tutorial, at the first turn or at a round's end.
    await page.locator("main.classicScreen").getByRole("button", { name: "Exit" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Exit" }).click();
    await expect(page.locator(".lobbyContent")).toBeVisible();
    await startMatch(page, "e2e-tutorial-1");
    await untilAsked(page);
    await expect(page.getByText("Your turn")).toBeVisible();
    await page.clock.runFor(2_000);
    await expect(hint(page)).toHaveCount(0);
    await expect(page.locator(".classicTutorial")).toHaveCount(0);
    await untilRoundOver(page);
    await page.clock.runFor(2_000);
    await expect(hint(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("\"Skip tutorial\" ends the hints for good: none at the round's end, none after a reload", async ({ page }) => {
  await page.clock.install();
  await startMatch(page, "e2e-tutorial-2");
  await untilAsked(page);
  await expect(hint(page)).toBeVisible();

  // Reached by the keyboard as a button, and pressed.
  const skip = page.getByRole("button", { name: "Skip tutorial" });
  await skip.focus();
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(hint(page)).toHaveCount(0);
  await expect(page.locator(".classicTutorial")).toHaveCount(0);

  await untilRoundOver(page);
  await page.clock.runFor(2_000);
  await expect(hint(page)).toHaveCount(0);

  // A page loaded anew in this browser: the next match loads nothing of the hints.
  await page.reload();
  await startMatch(page, "e2e-tutorial-2");
  await untilAsked(page);
  await page.clock.runFor(2_000);
  await expect(hint(page)).toHaveCount(0);
  expect(await hintsLoaded(page)).toBe(false);
});

/** A signed-in account on a browser new to it; the server is the test's, and answers the account's Classic games when `answer` lets it. */
async function signIn(page: Page, games: number, answer: Promise<void> = Promise.resolve()): Promise<{ asked: () => number }> {
  let asked = 0;
  const json = { ...CORS, "content-type": "application/json" };
  await page.addInitScript(() => window.localStorage.setItem("domino-poker-auth-token", "tutorial-e2e-token"));
  await page.route(
    (url) => Number(url.port) === serverPort,
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      if (path === "/auth/me") {
        return route.fulfill({
          status: 200,
          headers: json,
          body: JSON.stringify({ user: { id: "tutorial-e2e", publicKey: "x", username: "Marta", avatar: "avatar-01" }, stats: { wins: 0, losses: 0, gamesPlayed: 0 }, rankBadge: null, balance: 1_000, language: "en" })
        });
      }
      if (path === "/classic/stats/me") {
        asked += 1;
        await answer;
        const wins = Math.min(games, 1);
        return route.fulfill({
          status: 200,
          headers: json,
          body: JSON.stringify({ games, wins, winRate: games === 0 ? 0 : wins / games, points: 60 * games, roundsWon: 2 * games, places: [wins, games - wins, 0, 0], rated: { games: 0, wins: 0 } })
        });
      }
      return route.fulfill({ status: 404, headers: json, body: '{"error":"not_found"}' });
    }
  );
  return { asked: () => asked };
}

test("an account that has Classic games sees no hint on a browser new to it, and is asked about once", async ({ page }) => {
  const server = await signIn(page, 4);
  await page.clock.install();
  await startMatch(page, "e2e-tutorial-1");
  await untilAsked(page);
  await expect(page.getByText("Your turn")).toBeVisible();
  await page.clock.runFor(3_000);
  await expect(hint(page)).toHaveCount(0);
  await expect(page.locator(".classicTutorial")).toHaveCount(0);
  expect(await hintsLoaded(page)).toBe(false);
  expect(server.asked()).toBeGreaterThan(0);
  // The browser remembers: the next match asks nothing.
  await expect.poll(() => page.evaluate((key) => window.localStorage.getItem(key), USED_KEY)).not.toBeNull();
  const before = server.asked();
  await page.locator("main.classicScreen").getByRole("button", { name: "Exit" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Exit" }).click();
  await startMatch(page, "e2e-tutorial-1");
  await untilAsked(page);
  await page.clock.runFor(3_000);
  await expect(hint(page)).toHaveCount(0);
  expect(server.asked()).toBe(before);
});

test("a new account sees the hints: its statistics have no Classic game", async ({ page }) => {
  await signIn(page, 0);
  await page.clock.install();
  await startMatch(page, "e2e-tutorial-1");
  await untilAsked(page);
  await expect(hint(page)).toHaveAttribute("data-hint", "play");
});

test("while the account's games are on their way no hint is shown; a slow answer of games played takes the hints away", async ({ page }) => {
  let release: () => void = () => undefined;
  const server = await signIn(page, 4, new Promise<void>((resolve) => (release = resolve)));
  await page.clock.install();
  await startMatch(page, "e2e-tutorial-1");
  await untilAsked(page);
  await expect(page.getByText("Your turn")).toBeVisible();
  await expect.poll(() => server.asked()).toBeGreaterThan(0);
  // Asked, and not answered: nothing of the tutorial is on the table, a hint or the place for one. The page
  // is given a moment of its own to draw what the clock's step set off.
  await page.clock.runFor(500);
  await page.waitForTimeout(300);
  await expect(page.locator(".classicTutorial")).toHaveCount(0);
  await expect(hint(page)).toHaveCount(0);
  // The answer is too slow: the hints go on by the browser alone.
  await page.clock.runFor(2_000);
  await expect(hint(page)).toHaveAttribute("data-hint", "play");
  // The late answer tells of games played: the hint is taken away.
  release();
  await expect(hint(page)).toHaveCount(0);
  await expect(page.locator(".classicTutorial")).toHaveCount(0);
});
