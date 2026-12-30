import { expect, type Page } from "@playwright/test";

import { pressUntil } from "./press-until";

/**
 * Begins the first game against the bosses in the open arena, as long as the test's server says it is. Until that has
 * answered, the arena shows the game's own list, whose rounds are 30, and a game keeps the rounds it began with.
 *
 * Not a `*.spec.ts` file, so Playwright does not collect it as a test.
 */
export async function startBossRound(page: Page): Promise<void> {
  const challenge = page.locator(".bossChallenge").first();
  await expect(challenge.getByRole("progressbar")).toBeVisible({ timeout: 25_000 });
  await pressUntil(challenge.getByRole("button"), page.locator(".gameShell"), 60_000);
}
