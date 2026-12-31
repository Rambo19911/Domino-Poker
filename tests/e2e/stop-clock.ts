import type { Page } from "@playwright/test";

/**
 * Stops the page's clock, which the test has set to 0 before the page came. It can only be stopped at a moment that is
 * still to come, and on GitHub a page has taken more than a minute: so it is one that no test lives to see.
 */
export const stopClock = (page: Page): Promise<void> => page.clock.pauseAt(600_000);
