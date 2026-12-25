import { test as base, type Browser } from "@playwright/test";

/**
 * The `test` of the specs that look at motion. The game leaves its effects out on a computer
 * of 4 cores or fewer (`getThemeBootstrapScript` in `apps/web/lib/theme.ts`), and GitHub's
 * has 4: here every page is told of 8, wherever the spec runs.
 *
 * Not a `*.spec.ts` file, so Playwright does not collect it as a test.
 */
export const test = base.extend<object, { browser: Browser }>({
  browser: [
    async ({ browser }, use) => {
      const open = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const context = await open(options);
        await context.addInitScript(() => Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 8 }));
        return context;
      };
      await use(browser);
      browser.newContext = open;
    },
    { scope: "worker" }
  ]
});
