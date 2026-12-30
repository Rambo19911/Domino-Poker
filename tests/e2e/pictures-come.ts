import { expect, type Page, type Request } from "@playwright/test";

// Waits for the pictures of a stylesheet, which tell nobody that they have come. A page whose requests are watched
// (`page.route`) keeps none: with each change of its styles it asks for all of them anew, and until they are there again their
// places are empty: a window has no frame, and the light of a hall lies on nothing.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

interface Asked {
  ever: number;
  readonly now: Set<Request>;
}
const askedBy = new WeakMap<Page, Asked>();

function watched(page: Page): Asked {
  const known = askedBy.get(page);
  if (known !== undefined) return known;
  const asked: Asked = { ever: 0, now: new Set() };
  const comes = (request: Request): void => void asked.now.delete(request);
  page.on("request", (request) => {
    if (request.resourceType() !== "image") return;
    asked.ever += 1;
    asked.now.add(request);
  });
  page.on("requestfinished", comes).on("requestfailed", comes);
  askedBy.set(page, asked);
  return asked;
}

/** So long a page takes to ask after a change, and to draw what has come: a few frames. */
const FRAMES = 50;

/** Changes the page, and ends when the pictures it asks for because of that are drawn. */
export async function andPicturesCome<Changed>(page: Page, change: () => Promise<Changed>): Promise<Changed> {
  const asked = watched(page);
  const before = asked.ever;
  const changed = await change();
  await page.waitForTimeout(FRAMES);
  if (asked.ever > before) {
    await expect.poll(() => asked.now.size, { message: "the pictures of the page have come", intervals: [20] }).toBe(0);
    await page.waitForTimeout(FRAMES);
  }
  return changed;
}
