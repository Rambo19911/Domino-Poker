import type { Locator } from "@playwright/test";

/**
 * What a press would reach under a notice, were the notice not there; and whether all of it is on the screen.
 *
 * Not a `*.spec.ts` file, so Playwright does not collect it as a test.
 */
export const coveredBy = (notice: Locator): Promise<{ readonly under: readonly string[]; readonly isWhole: boolean }> =>
  notice.evaluate((bar) => {
    const { left, right, top, bottom } = bar.getBoundingClientRect();
    const under = new Set<string>();
    (bar as HTMLElement).style.visibility = "hidden";
    for (let x = left + 1; x < right; x += 6)
      for (let y = top + 1; y < bottom; y += 6) {
        const what = document.elementFromPoint(x, y)?.closest("button, a, input");
        if (what) under.add(what.getAttribute("aria-label") ?? what.textContent!);
      }
    (bar as HTMLElement).style.visibility = "";
    return { under: [...under], isWhole: left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight };
  });

export const NOTHING = { under: [], isWhole: true };
