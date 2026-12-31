import { expect, type Page } from "@playwright/test";

// What the pages about Teams and about the weekly league are both held to, in a browser.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

export const PAGE_SIZES = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 }
] as const;

/** Every picture of the page is there and drawn. The lower ones are asked for only when they come near. */
export async function seePictures(page: Page, count: number): Promise<void> {
  const pictures = page.locator("main img");
  await expect(pictures).toHaveCount(count);
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect(picture).not.toHaveJSProperty("naturalWidth", 0);
  }
}

/** How wide the page is, and which of its words and pictures stand outside of it or lie on each other. */
export const layoutOf = (page: Page): Promise<{ readonly many: number; readonly wider: number; readonly outside: readonly string[]; readonly over: readonly string[] }> =>
  page.evaluate(() => {
    const boxes = [...document.querySelectorAll("main :is(h1, h2, p, li, th, td, img, figcaption, dt, dd, .publicPlayCta)")]
      .filter((element) => element.closest("li, .publicPlayCta") === null || element.matches("li, .publicPlayCta"))
      .map((element) => ({ name: (element.textContent || element.getAttribute("src"))!, box: element.getBoundingClientRect(), wide: element.scrollWidth - element.clientWidth }));
    const apart = (a: DOMRect, b: DOMRect): boolean => a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
    const width = document.documentElement.clientWidth;
    return {
      many: boxes.length,
      wider: document.documentElement.scrollWidth - width,
      outside: boxes.filter(({ box, wide }) => box.left < 0 || box.right > width || wide > 1).map(({ name }) => name),
      over: boxes.flatMap((a, at) => boxes.slice(at + 1).filter((b) => !apart(a.box, b.box)).map((b) => `${a.name} / ${b.name}`))
    };
  });
