import type { MatchReview } from "@domino-poker/shared";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { exampleReview } from "../../apps/web/lib/review/exampleReview";
import { skipReason, type MistakeKind } from "../../apps/web/lib/review/reviewedMove";
import { OBVIOUS_MISTAKES, reviewOf } from "../../apps/web/test/review/obviousMistakes";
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
const LEVELS = ["bot.sage.1", "bot.sage.2", "bot.sage.3", "bot.sage.4"];

test.use({ locale: "en-GB", contextOptions: { reducedMotion: "reduce" } });

const NAMES = ["Marta", "Long_Name_Of_20_Char", null, "Aleks77"] as const;
const named = (review: MatchReview, matchId: string): MatchReview => ({ ...review, matchId, names: [...NAMES] });
const only = (kind: MistakeKind, why: string): MatchReview => named(reviewOf(OBVIOUS_MISTAKES.find((one) => one.kind === kind && one.why.startsWith(why))!), kind);
const example = exampleReview();
/** Nothing in it is worth a look: every tile was the only one, or the bid was made or lost before it. */
const clean: MatchReview = { ...named(example, "clean"), decisions: example.decisions.filter((decision) => skipReason(decision, 0) !== null) };
/** As long as a game can be, with the same seven rounds over and over. */
const long: MatchReview = { ...named(example, "long"), rounds: 50, decisions: Array.from({ length: 50 }, (_none, round) => example.decisions.filter((one) => one.round === (round % 7) + 1).map((one) => ({ ...one, round: round + 1 }))).flat() };
const GAMES: Readonly<Record<string, MatchReview>> = {
  three: named(example, "three"),
  plain: only("plain", "needs one trick, last to play"),
  trump: only("trump", "needs two tricks"),
  /** Lightning had turned up a tile of the player's left neighbour. */
  lead: named(reviewOf({ ...OBVIOUS_MISTAKES.find(({ why }) => why.startsWith("needs one trick and does not lead"))!, revealed: "8:166" }), "lead"),
  clean,
  long
};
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
/** When in the game the mistake was that is shown now: it is there once one is found. */
const moment = (page: Page): Locator => review(page).locator(".reviewMoment");
const steps = (page: Page): Locator => review(page).locator(".reviewSteps button");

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
    const lost = element.scrollWidth > element.clientWidth ? ["the window scrolls sideways"] : [];
    if (edge.top < 0 || edge.left < 0 || edge.right > innerWidth || edge.bottom > innerHeight) lost.push("the window");
    for (const part of element.querySelectorAll<HTMLElement>("h2, h3, h4, p, b, strong, figcaption, button, .dominoTile, .reviewWho, .reviewSign")) {
      if (part.closest(".srOnly") !== null) continue;
      const box = part.getBoundingClientRect();
      const board = part.closest(".reviewBoard, figure")?.getBoundingClientRect() ?? edge;
      if (box.left < board.left - 1 || box.right > board.right + 1) lost.push(`${part.className}: ${part.textContent}`);
      if (part.matches("button, p, b, strong") && part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== "inline") lost.push(`cut: ${part.textContent}`);
    }
    return lost;
  });

for (const size of SIZES) {
  for (const language of LANGUAGES) {
    test(`every state is seen whole (${size.width}x${size.height}, ${language})`, async ({ page }) => {
      test.setTimeout(150_000);
      const recent = await openRecent(page, size, ["long", "plain", "trump", "lead", "three"], { language });
      await expect(recent.locator("li")).toHaveCount(5);
      await recent.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await shoot(page, `recent-${language}`, size);
      const button = (nth: number): Locator => recent.locator("li").nth(nth).locator(".reviewButton");
      const close = async (): Promise<void> => {
        await page.keyboard.press("Escape");
        await expect(review(page)).toHaveCount(0);
      };

      await button(0).click();
      const isPhone = size.width <= 480 || size.height <= 480;
      if (isPhone) {
        await expect(review(page)).toContainText("50");
        await shoot(page, `long-${language}`, size);
        expect(await cutOff(review(page))).toEqual([]);
        expect(await review(page).evaluate((element) => [element.clientWidth, element.clientHeight])).toEqual([size.width, size.height]);
        await review(page).locator(".reviewMessage button").click();
      }
      await expect(review(page).locator(".reviewWork")).toBeVisible();
      await shoot(page, `computing-${language}`, size);
      expect(await cutOff(review(page))).toEqual([]);
      await expect(moment(page)).toBeVisible({ timeout: 60_000 });
      await shoot(page, `computing-found-${language}`, size);
      expect(await cutOff(review(page))).toEqual([]);
      await close();

      for (const [nth, name] of [[1, "plain"], [2, "trump"], [3, "lead"], [4, "three"]] as const) {
        await button(nth).click();
        await expect(moment(page)).toBeVisible({ timeout: 60_000 });
        await expect(review(page).locator(".reviewWork")).toHaveCount(0, { timeout: 60_000 });
        await expect(steps(page)).toHaveCount(name === "three" ? 2 : 0);
        await shoot(page, `${name}-${language}`, size);
        expect(await cutOff(review(page)), name).toEqual([]);
        await expect(review(page).locator('.reviewHand [data-played] .reviewSign[data-move="played"], .reviewHand [data-best] .reviewSign[data-move="best"]')).toHaveCount(2);
        await expect(review(page).locator(".reviewRevealed")).toHaveCount(name === "lead" ? 1 : 0);
        // The tiles are of what the player has them made of.
        await expect(review(page).locator('.dominoTile:not([data-mat="jade"])')).toHaveCount(0);
        if (name === "three") {
          // They follow one another as in the game, and it ends at the last.
          const [previous, next] = [steps(page).first(), steps(page).last()];
          while ((await previous.getAttribute("aria-disabled")) !== "true") await previous.click();
          for (const nth of ["second", "third"]) {
            const before = await moment(page).textContent();
            await next.click();
            await expect(moment(page)).not.toHaveText(before!);
            await shoot(page, `three-${nth}-${language}`, size);
            expect(await cutOff(review(page))).toEqual([]);
          }
          await expect(next).toHaveAttribute("aria-disabled", "true");
          await expect(next).toBeFocused();
        }
        await close();
      }
      // The window it was opened from is there as it was, with the focus where it was.
      await expect(button(4)).toBeFocused();
    });

    test(`a clean game, one no longer kept, and the example (${size.width}x${size.height}, ${language})`, async ({ page }) => {
      const recent = await openRecent(page, size, ["clean", "gone"], { language });
      for (const [nth, name] of [[0, "clean"], [1, "gone"]] as const) {
        await recent.locator("li").nth(nth).locator(".reviewButton").click();
        await expect(review(page).locator(".reviewMessage p, .reviewMessage").last()).not.toHaveText("…");
        await shoot(page, `${name}-${language}`, size);
        expect(await cutOff(review(page))).toEqual([]);
        await page.keyboard.press("Escape");
      }
    });

    test(`who has not bought it sees the example and nothing is computed (${size.width}x${size.height}, ${language})`, async ({ page }) => {
      const workers: string[] = [];
      page.on("worker", (worker) => workers.push(worker.url()));
      const recent = await openRecent(page, size, ["three"], { owned: LEVELS.slice(0, 3), language });
      await expect(recent.locator("li")).toHaveCount(0);
      await recent.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await shoot(page, `offer-${language}`, size);
      await recent.locator(".reviewButton").click();
      await expect(steps(page)).toHaveCount(2);
      await shoot(page, `example-${language}`, size);
      expect(await cutOff(review(page))).toEqual([]);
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
      const table = await openRoomTable(page, last, [], { "/store/owned": { owned: LEVELS }, "/review/r1": GAMES.plain! });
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
      await expect(moment(page)).toBeVisible({ timeout: 60_000 });
      await page.keyboard.press("Escape");
      await expect(review(page)).toHaveCount(0);
      await expect(result).toBeVisible();
    });
  }
}
