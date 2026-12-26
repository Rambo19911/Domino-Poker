import { expect, type Locator } from "@playwright/test";

/**
 * Presses a button until what it opens is there. A busy server shows the page a while before its buttons work, and a
 * click in that time is lost.
 *
 * Not a `*.spec.ts` file, so Playwright does not collect it as a test.
 */
export async function pressUntil(button: Locator, opened: Locator, timeout = 25_000): Promise<void> {
  await expect(async () => {
    if (!(await opened.isVisible())) await button.click({ timeout: 1_000 });
    await expect(opened).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout });
}
