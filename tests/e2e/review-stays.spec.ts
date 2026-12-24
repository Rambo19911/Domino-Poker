import { expect, test } from "@playwright/test";

import { playBoth } from "../../apps/web/test/review/randomGames";
import { PLAYER } from "./cup-mocks";
import { openRoomTable } from "./room-table";

// The window with a finished multiplayer game's result, and the review opened from it, belong to the player:
// the room is gone on the server, and nothing that is told or happens after that closes them.

test.use({ locale: "en-GB", contextOptions: { reducedMotion: "reduce" } });

const LAST = { done: 6, trick: [[6, 6], [6, 2], [6, 3]], first: 1, hand: [[6, 5]], turn: 0 } as const;
const OVER = { done: 7, trick: [], hand: [], ended: true } as const;
const { single, rounds } = playBoth(0);
const ANSWERS = {
  "/auth/me": { user: { id: "u-marta", publicKey: PLAYER.publicKey, username: "Marta", avatar: "avatar-01" }, stats: { wins: 1, losses: 1, gamesPlayed: 2 }, rankBadge: null, balance: 500, language: "en" },
  "/store/owned": { owned: ["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage", "bot.sage.match-analyst"], season: null, seasonEndsAt: null, serverNow: Date.now() },
  "/review/r1": { matchId: "r1", rounds, seat: 0, names: ["Marta", "Janis", "Aleks77", "Cids"], decisions: single.decisions, playedRounds: single.playedRounds }
};

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "e2e-token")));

test("a review stays open whatever becomes of its room, until its player closes it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const table = await openRoomTable(page, LAST, [], ANSWERS);
  table.show(OVER);
  const result = page.locator(".summaryDialog");
  await expect(result).toBeVisible({ timeout: 20_000 });
  await result.locator(".reviewButton").click();
  const review = page.locator(".reviewDialog");
  await expect(review.locator(".reviewBar, .reviewFoot").first()).toBeVisible({ timeout: 20_000 });

  // The host is gone, the room is gone, others play on, and the phone is turned.
  table.tell({ type: "LOBBY_STATE", onlineCount: 1, rooms: [] });
  table.tell({ type: "ERROR", code: "ROOM_NOT_FOUND", message: "gone" });
  table.tell({ type: "ERROR", code: "FORBIDDEN", message: "gone" });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(3_000);
  await expect(review).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(review).toBeHidden();
  await expect(result).toBeVisible();
  await result.locator(".primaryButton").click();
  await expect(page.locator(".mpRoomBg")).toBeHidden();
});

test("a game that ends while its player is asked whether to leave asks no more", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const table = await openRoomTable(page, LAST, [], ANSWERS);
  await page.locator(".exitButton").click();
  await expect(page.locator(".exitDialog")).toBeVisible();
  table.show(OVER);
  await expect(page.locator(".summaryDialog")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".exitDialog")).toBeHidden();
});
