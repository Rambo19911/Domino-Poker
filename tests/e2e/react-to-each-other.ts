import { expect, type Page } from "@playwright/test";

// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

const bubble = (page: Page, reaction: string) => page.locator(".reactionBubble").filter(reaction.startsWith("sticker.") ? { has: page.locator(`[data-sticker="${reaction.slice("sticker.".length)}"]`) } : { hasText: reaction });

async function react(page: Page, reaction: string): Promise<void> {
  const button = page.locator(".reactionButton");
  // The wait after the last one is over.
  await expect(button).not.toHaveAttribute("data-waits", "true", { timeout: 8_000 });
  await button.click();
  await page.locator(`.reactionMenu [data-reaction="${reaction}"]`).click();
}

/**
 * Two people at one table: what one reacts with the other sees at once, and not any more once
 * he has muted her, which nobody tells her. `sticker`: one of a pack she owns.
 */
export async function reactToEachOther(hers: Page, his: Page, herName: string, sticker?: string): Promise<void> {
  // His page is told of hers before the bubble of the first is gone.
  await Promise.all([expect(bubble(his, "😂")).toBeVisible({ timeout: 12_000 }), expect(bubble(hers, "😂")).toHaveAttribute("data-at", "0"), react(hers, "😂")]);
  await Promise.all([expect(bubble(hers, "🥳")).toBeVisible({ timeout: 12_000 }), react(his, "🥳")]);
  if (sticker !== undefined) await Promise.all([expect(bubble(his, sticker)).toBeVisible({ timeout: 12_000 }), react(hers, sticker)]);

  // His turn closes the card when it comes: then it is opened again.
  const card = his.locator(".playerCardDialog");
  await expect(async () => {
    if (!(await card.isVisible())) await his.getByRole("button", { name: `Profile of ${herName}` }).filter({ visible: true }).first().click({ timeout: 1_000 });
    await card.getByRole("button", { name: "Mute", exact: true }).click({ timeout: 2_000 });
  }).toPass({ timeout: 45_000 });
  await his.keyboard.press("Escape");
  const seen = his.waitForFunction(() => document.querySelector(`.reactionBubble:not([data-at="0"])`) !== null, undefined, { timeout: 9_000 }).then(() => true, () => false);
  await Promise.all([expect(bubble(hers, "😎")).toBeVisible({ timeout: 12_000 }), react(hers, "😎")]);
  await expect(bubble(hers, "😎")).toHaveCount(0, { timeout: 4_000 });
  expect(await Promise.race([seen, his.waitForTimeout(500).then(() => false)]), "a muted player's reaction was shown").toBe(false);
  await expect(hers.locator(".reactionNotice")).toHaveCount(0);
}
