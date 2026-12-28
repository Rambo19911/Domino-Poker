import type { Page } from "@playwright/test";

/**
 * A slow line: Next's scripts, and with them the game's own code, wait until the returned function is called; the page and
 * its style sheets come at once.
 *
 * Not a `*.spec.ts` file, so Playwright does not collect it as a test.
 */
export async function holdBackNext(page: Page): Promise<() => void> {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => (open = resolve));
  await page.route(/\/_next\/static\/.*\.js(?:\?|$)/u, async (route) => {
    await opened;
    await route.continue();
  });
  return open;
}
