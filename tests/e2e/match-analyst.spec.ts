import type { MatchReview } from "@domino-poker/shared";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { exampleReview } from "../../apps/web/lib/review/exampleReview";
import { serverPort } from "./ports";
import { openRoomTable } from "./room-table";

// The review of a finished game, from each place it is opened from, in every state it can be in: the
// analysis itself is the real one, in the page's own worker, and the server is the test.
//
// ANALYST_SHOTS_DIR names a folder to also write pictures to, and ANALYST_LANGUAGES the languages of them.

const shots = process.env.ANALYST_SHOTS_DIR;
const LANGUAGES = process.env.ANALYST_LANGUAGES?.split(",") ?? ["en"];
const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 390, height: 844 },
  { width: 320, height: 568 },
  { width: 844, height: 390 }
] as const;
type Size = (typeof SIZES)[number];
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };
const LEVELS = ["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage", "bot.sage.match-analyst"];

test.use({ locale: "en-GB", contextOptions: { reducedMotion: "reduce" } });

const NAMES = ["Marta", "Long_Name_Of_20_Char", null, "Aleks77"] as const;
const named = (review: MatchReview, matchId: string): MatchReview => ({ ...review, matchId, names: [...NAMES] });
const example = exampleReview();
/** Nobody chose anything in it: the clock played it all. */
const nothing: MatchReview = { ...named(example, "nothing"), decisions: [] };
/** Kept before anybody wrote down how a round ended and who made the bid. */
const { playedRounds: _none, ...before } = example;
/** As long as a game can be, with the same seven rounds over and over. */
const again = <T extends { readonly round: number }>(rounds: readonly T[]): T[] => Array.from({ length: 50 }, (_all, nth) => rounds.filter((one) => one.round === (nth % 7) + 1).map((one) => ({ ...one, round: nth + 1 }))).flat();
const long: MatchReview = { ...named(example, "long"), rounds: 50, decisions: again(example.decisions), playedRounds: again(example.playedRounds!) };
const GAMES: Readonly<Record<string, MatchReview>> = { game: named(example, "game"), older: named(before, "older"), nothing, long };
const at = (day: number): number => new Date(2026, 11, day, 20, 5).getTime();

/** The profile's statistics of an account whose last games are `matchIds`. */
async function openRecent(page: Page, size: Size, matchIds: readonly string[], { owned = LEVELS, language = "en" }: { readonly owned?: readonly string[]; readonly language?: string } = {}): Promise<Locator> {
  await page.setViewportSize(size);
  await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "analyst-e2e-token"));
  const answers: Record<string, unknown> = {
    "/auth/me": { user: { id: "analyst-e2e", publicKey: "0123456789abcdef0123456789abcdef", username: "Marta", avatar: "avatar-02" }, stats: { wins: 17, losses: 24, gamesPlayed: 41 }, rankBadge: null, balance: 9_000_000, language },
    "/store/owned": { owned },
    "/store/loadout": { loadout: { material: "mat.jade" }, public: { material: "mat.jade" }, saved: true },
    "/stats": { bidAccuracy: { met: 12, exceeded: 4, missed: 6 }, spByDifficulty: { medium: { p1: 4, p2: 3, p3: 2, p4: 2 }, hard: { p1: 1, p2: 1, p3: 1, p4: 1 }, epic: { p1: 0, p2: 0, p3: 0, p4: 0 } }, mpPlacement: { p1: 9, p2: 8, p3: 12, p4: 12 } },
    "/review/recent": { games: matchIds.map((matchId, nth) => ({ matchId, finishedAt: at(20 - nth), rounds: GAMES[matchId]?.rounds ?? 7, placement: (nth % 4) + 1 })) },
    ...Object.fromEntries(Object.entries(GAMES).map(([matchId, review]) => [`/review/${matchId}`, review]))
  };
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const answer = answers[new URL(request.url()).pathname];
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answer ?? { error: "not_found" }) });
    }
  );
  await page.goto("/");
  const profile = page.locator(".authDialog");
  await expect(async () => {
    if (!(await profile.isVisible())) await page.locator(".lobbyProfile").click({ timeout: 1_000 });
    await expect(profile).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await profile.getByRole("tab").nth(2).click();
  const recent = profile.locator(".recentGames");
  await expect(recent.locator(".reviewButton").first()).toBeVisible();
  return recent;
}

const review = (page: Page): Locator => page.locator(".reviewDialog");
const rounds = (page: Page): Locator => review(page).locator(".reviewRounds li:visible");
const steps = (page: Page): Locator => review(page).getByRole("tab");
/** The analysis has looked at everything as closely as it does. */
const isOver = (page: Page): Promise<void> => expect(review(page).locator(".reviewWork")).toHaveCount(0, { timeout: 120_000 });
/** A mistake has a better choice beside it, and each its sign. */
const isTold = async (page: Page): Promise<void> => {
  await expect(review(page).locator(".reviewPanel .reviewSwap .reviewSign")).toHaveText([/[!✕]/u, "✓"]);
};

async function shoot(page: Page, name: string, { width }: Size): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.screenshot({ path: `${shots}/${name}-${width}.png` });
}

/** What reaches past the sides of the window, or cannot be brought to view in it, once it stands: as it comes in, it is moved down a little. */
const cutOff = (window: Locator): Promise<string[]> =>
  window.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
    const edge = element.getBoundingClientRect();
    const body = element.querySelector(".reviewBody") ?? element;
    const lost = [element, body].some((one) => one.scrollWidth > one.clientWidth) ? ["the window scrolls sideways"] : [];
    if (edge.top < 0 || edge.left < 0 || edge.right > innerWidth || edge.bottom > innerHeight) lost.push("the window");
    for (const part of element.querySelectorAll<HTMLElement>("h2, h3, h4, p, b, strong, figcaption, dt, dd, small, button, .dominoTile, .reviewSign")) {
      if (part.closest(".srOnly") !== null || part.getClientRects().length === 0) continue;
      const box = part.getBoundingClientRect();
      const board = part.closest(".reviewBoard")?.getBoundingClientRect() ?? edge;
      if (box.left < board.left - 1 || box.right > board.right + 1) lost.push(`${part.className}: ${part.textContent}`);
      if (part.matches("button, p, b, strong") && part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== "inline") lost.push(`cut: ${part.textContent}`);
    }
    return lost;
  });

for (const size of SIZES) {
  const isPhone = size.width <= 480 || size.height <= 480;
  for (const language of LANGUAGES) {
    test(`a game is told from the whole to one tile (${size.width}x${size.height}, ${language})`, async ({ page }) => {
      test.setTimeout(240_000);
      const recent = await openRecent(page, size, ["game", "older"], { language });
      await expect(recent.locator("li")).toHaveCount(2);
      await recent.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await shoot(page, `recent-${language}`, size);
      const button = (nth: number): Locator => recent.locator("li").nth(nth).locator(".reviewButton");
      const look = async (name: string): Promise<void> => {
        await shoot(page, `${name}-${language}`, size);
        expect(await cutOff(review(page)), name).toEqual([]);
      };

      await button(0).click();
      await expect(review(page).locator(".reviewVerdict")).toBeVisible({ timeout: 60_000 });
      await isOver(page);
      await look("game");
      await expect(rounds(page)).toHaveCount(7);
      // The tiles are of what the player has them made of.
      await expect(review(page).locator('.dominoTile:not([data-mat="jade"])')).toHaveCount(0);

      // The costliest moment leads to its own trick, with the tiles and what each would have brought.
      await review(page).locator(".reviewWorst button").click();
      await expect(steps(page)).toHaveCount(8);
      await isTold(page);
      await expect(review(page).locator(".reviewTrick > li")).toHaveCount(4);
      await look("trick");
      for (const nth of [0, 1, 2, 3, 4, 5, 6, 7]) {
        await steps(page).nth(nth).click();
        expect(await cutOff(review(page)), `step ${nth}`).toEqual([]);
      }
      await steps(page).first().click();
      await expect(review(page).locator(".reviewChart li")).toHaveCount(8);
      await look("bid");
      await review(page).locator(".reviewRoundHead > button").click();
      await expect(review(page).locator(".reviewWorst button")).toBeFocused();

      // A round that lost points in the bid opens at it, and the keyboard goes on from there.
      await rounds(page).nth(2).getByRole("button").click();
      await expect(steps(page).first()).toHaveAttribute("aria-selected", "true");
      await isTold(page);
      await steps(page).first().focus();
      await page.keyboard.press("ArrowRight");
      await expect(steps(page).nth(1)).toBeFocused();
      // In the last round a tile that gave up points for the place says so, and shows the one that brings more.
      await review(page).locator(".reviewRoundHead > button").click();
      await rounds(page).nth(6).getByRole("button").click();
      await steps(page).nth(5).click();
      await expect(review(page).locator('.reviewJudged .reviewSign[data-grade="best"]')).toHaveCount(1);
      await expect(review(page).locator(".reviewJudged p .reviewInline")).toHaveCount(1);
      await look("place");
      await page.keyboard.press("Escape");
      await expect(review(page)).toHaveCount(0);
      // The window it was opened from is there as it was, with the focus where it was.
      await expect(button(0)).toBeFocused();

      // Of an older game the tiles are judged and the bids are not.
      await button(1).click();
      await expect(review(page).locator(".reviewVerdict")).toBeVisible({ timeout: 60_000 });
      await isOver(page);
      await look("older");
      await expect(review(page).locator('.reviewParts [data-part="bids"]')).toHaveCount(0);
      await expect(review(page).locator('.reviewParts [data-part="tiles"]')).toHaveCount(1);
    });

    test(`a game of 50 rounds shows the costliest first while it is still looked at (${size.width}x${size.height}, ${language})`, async ({ page }) => {
      test.setTimeout(240_000);
      const recent = await openRecent(page, size, ["long"], { language });
      await recent.locator(".reviewButton").click();
      if (isPhone) {
        await expect(review(page)).toContainText("50");
        await shoot(page, `long-asked-${language}`, size);
        expect(await cutOff(review(page))).toEqual([]);
        expect(await review(page).evaluate((element) => [element.clientWidth, element.clientHeight])).toEqual([size.width, size.height]);
        await review(page).locator(".reviewMessage button").click();
      }
      await expect(review(page).locator(".reviewWork")).toBeVisible();
      await shoot(page, `looking-${language}`, size);
      expect(await cutOff(review(page))).toEqual([]);
      await expect(review(page).locator(".reviewVerdict")).toBeVisible({ timeout: 180_000 });
      await shoot(page, `long-${language}`, size);
      expect(await cutOff(review(page))).toEqual([]);
      await expect(rounds(page)).toHaveCount(size.width <= 480 ? 10 : 50);
      const lost = await rounds(page).locator(".reviewRowLost > b").allTextContents();
      expect(Number(lost[0])).toBeGreaterThanOrEqual(Number(lost[5]));
      await rounds(page).first().getByRole("button").click();
      await isTold(page);
    });

    test(`a game with nothing to look at, and one no longer kept (${size.width}x${size.height}, ${language})`, async ({ page }) => {
      const recent = await openRecent(page, size, ["nothing", "gone"], { language });
      for (const [nth, name] of [[0, "nothing"], [1, "gone"]] as const) {
        await recent.locator("li").nth(nth).locator(".reviewButton").click();
        await expect(review(page).locator(".reviewMessage p, .reviewMessage").last()).not.toHaveText("…");
        await shoot(page, `${name}-${language}`, size);
        expect(await cutOff(review(page))).toEqual([]);
        await page.keyboard.press("Escape");
      }
    });

    test(`who has not bought it sees the example at once and nothing is computed (${size.width}x${size.height}, ${language})`, async ({ page }) => {
      const workers: string[] = [];
      page.on("worker", (worker) => workers.push(worker.url()));
      const recent = await openRecent(page, size, ["game"], { owned: LEVELS.slice(0, 3), language });
      await expect(recent.locator("li")).toHaveCount(0);
      await recent.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await shoot(page, `offer-${language}`, size);
      await recent.locator(".reviewButton").click();
      await expect(review(page).locator(".reviewLost")).toContainText("77");
      await expect(rounds(page)).toHaveCount(7);
      await shoot(page, `example-${language}`, size);
      await expect.poll(() => cutOff(review(page))).toEqual([]);
      await page.waitForTimeout(500);
      expect(workers).toEqual([]);
      await page.keyboard.press("Escape");
      await recent.locator(".labOffer").click();
      const store = page.locator(".storeDialog");
      await expect(store.locator(".shopCard")).toHaveCount(5);
      await store.locator(".shopCard").nth(3).click();
      await expect(page.locator(".shopSample .reviewButton")).toBeVisible();
      await shoot(page, `advisor-${language}`, size);
    });

    test(`the result of a room keeps its button in its place, with the review beside it (${size.width}x${size.height}, ${language})`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.addInitScript((code) => {
        localStorage.setItem("domino-poker-auth-token", "analyst-e2e-token");
        localStorage.setItem("domino-poker-locale", code);
      }, language);
      const last = { done: 6, trick: [[6, 6], [6, 4], [6, 3], [6, 2]], hand: [], taker: 2 } as const;
      const table = await openRoomTable(page, last, [], { "/store/owned": { owned: LEVELS }, "/review/r1": GAMES.game! });
      table.show({ ...last, ended: true });
      const result = page.locator(".summaryDialog");
      await expect(result).toBeVisible({ timeout: 15_000 });
      const [ok, open] = await Promise.all([".primaryButton", ".reviewButton"].map((one) => result.locator(one).evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect)));
      const window = await result.evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect);
      expect(open!.right).toBeLessThan(ok!.left);
      expect(open!.left).toBeGreaterThan(window.left);
      expect(ok!.bottom).toBeLessThanOrEqual(size.height);
      await expect(result.locator(".primaryButton")).toBeFocused();
      await shoot(page, `result-${language}`, size);
      await result.locator(".reviewButton").click();
      await expect(review(page).locator(".reviewWorst")).toBeVisible({ timeout: 60_000 });
      await page.keyboard.press("Escape");
      await expect(review(page)).toHaveCount(0);
      await expect(result).toBeVisible();
    });
  }
}
