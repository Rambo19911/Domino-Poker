import { expect, test, type Page } from "@playwright/test";

import { THEME_SLUGS } from "../../packages/shared/src/store-catalog";
import { openRoomTable, type RoomMoment } from "./room-table";

// The winner of a match, shown over a real table before the result, on the page that ends a match at a
// click (apps/web/app/dev/victories): who it is can be read at every size, the way out of it is always
// in sight, and the result comes behind it with nothing left over it. The page's clock is the test's.

const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 844, height: 390 },
  { width: 390, height: 844 },
  { width: 320, height: 568 }
] as const;
type Size = (typeof SIZES)[number];
/** The longest name there may be, of the widest letter. */
const LONG_NAME = "W".repeat(20);
/** From the last tile until the winner is shown. */
const LAST_TILE_MS = 1050;

async function pass(page: Page, ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 25) await page.clock.runFor(Math.min(25, left));
}

/** The winner is on the screen, and what comes in by CSS has come. */
async function win(page: Page, size: Size, look: string): Promise<void> {
  await page.setViewportSize(size);
  await page.clock.install({ time: 0 });
  await page.goto(`/dev/victories?${look}`);
  await expect(page.locator(".humanTileButton, .mpmHandTile").first()).toBeVisible();
  await page.clock.pauseAt(60_000);
  await page.getByRole("button", { name: "End the match" }).click();
  await expect(page.locator(".victory")).toHaveCount(0);
  await pass(page, LAST_TILE_MS + 50);
  await expect(page.locator(".victory")).toBeVisible();
  await page.evaluate(() => document.getAnimations().forEach((each) => each.effect?.getComputedTiming().endTime !== Infinity && each.finish()));
}

const boxOf = (page: Page, part: string) => page.locator(part).evaluate((element) => element.getBoundingClientRect().toJSON() as DOMRect);
const isIn = ({ left, right, top, bottom }: DOMRect, { width, height }: Size): boolean => left >= 0 && right <= width && top >= 0 && bottom <= height;

test.describe("with motion", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  for (const size of SIZES) {
    test(`shows who won, and the way out of it, whole (${size.width}x${size.height})`, async ({ page }) => {
      await win(page, size, `effect=victory.coin-rain&plate=plate.gold&frame=frame.clockwork&lang=uk&name=${LONG_NAME}`);
      const [avatar, title, name, skip] = await Promise.all([".victoryAvatar .playerProfile", ".victoryTitle", ".victoryName", ".victorySkip"].map((part) => boxOf(page, part)));
      expect([avatar!, title!, name!, skip!].map((box) => isIn(box, size))).toEqual([true, true, true, true]);
      expect([title!.top >= avatar!.bottom, name!.top >= title!.bottom, skip!.top >= name!.bottom || skip!.left >= name!.right]).toEqual([true, true, true]);
      expect(skip!.height).toBeGreaterThanOrEqual(44);
      // The name is read to its last letter.
      expect(await page.locator(".victoryName").evaluate((element) => element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1)).toBe(true);

      await page.getByRole("button", { name: "Пропустити" }).click();
      const result = page.locator(".summaryDialog");
      await expect(result).toBeVisible();
      await pass(page, 400);
      await expect(page.locator(".victory")).toHaveCount(0);
      expect(await result.evaluate((element) => element.contains(document.activeElement))).toBe(true);
      // Neither does the long name push the result out of the screen, nor its points out of the result.
      const wide = await result.evaluate((dialog) =>
        [dialog, ...dialog.querySelectorAll<HTMLElement>(".winnerBanner, dl > div, dt, dd, button")].flatMap((part) => {
          const { left, right } = part.getBoundingClientRect();
          return left < 0 || right > window.innerWidth || part.scrollWidth > part.clientWidth + 1 ? [`${part.tagName}.${part.className}`] : [];
        })
      );
      expect(wide).toEqual([]);
    });
  }

  for (const [effect, ms] of [["", 1500], ["victory.coin-rain", 2800], ["victory.fireworks", 2800]] as const) {
    test(`goes on by itself: ${effect || "the plain one"}`, async ({ page }) => {
      await win(page, SIZES[1], `effect=${effect}`);
      await pass(page, ms - 300);
      await expect(page.locator(".victory")).toBeVisible();
      await expect(page.locator(".summaryDialog")).toHaveCount(0);
      await pass(page, 300);
      await expect(page.locator(".summaryDialog")).toBeVisible();
    });
  }
});

test("is a still picture for who asked for less motion, and goes on sooner", async ({ page }) => {
  await win(page, SIZES[3], "effect=victory.fireworks");
  const picture = () => page.locator(".victoryCanvas").evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL());
  const before = await picture();
  await pass(page, 500);
  expect(await picture()).toBe(before);
  await pass(page, 700);
  await expect(page.locator(".summaryDialog")).toBeVisible();
});

test("the points lost can be read on the results' ground in every theme", async ({ page }) => {
  await win(page, SIZES[1], "");
  await page.getByRole("button", { name: "Skip" }).click();
  const contrasts = await page.locator(".summaryDialog").evaluate((dialog, themes) => {
    // A row of a round's points, as `RoundSummaryDialog` writes it.
    dialog.insertAdjacentHTML("beforeend", '<table><tbody><tr><td class="negative">-5</td></tr></tbody></table>');
    const cell = dialog.querySelector(".negative")!;
    const light = (color: string): number => {
      const [r, g, b] = color.match(/[\d.]+/gu)!.slice(0, 3).map((part) => {
        const share = Number(part) / 255;
        return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return ["", ...themes].map((theme) => {
      document.documentElement.dataset.theme = theme;
      return (light(getComputedStyle(cell).color) + 0.05) / (light(getComputedStyle(cell.closest("table")!).backgroundColor) + 0.05);
    });
  }, THEME_SLUGS);
  for (const contrast of contrasts) expect(contrast).toBeGreaterThanOrEqual(4.5);
});

/** The contrast of each line of the results with all that is behind it, but for its darkest or lightest 5 %. */
async function readable(page: Page, lines: string): Promise<number[]> {
  const words = await page.locator(lines).evaluateAll((all) =>
    all.map((line) => {
      const range = document.createRange();
      range.selectNodeContents(line);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x, y, width, height, color: getComputedStyle(line).color };
    })
  );
  await page.addStyleTag({ content: `${lines} { color: transparent !important }` });
  const picture = (await page.screenshot()).toString("base64");
  return page.evaluate(
    async ([all, png]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
      const pen = canvas.getContext("2d")!;
      pen.drawImage(image, 0, 0);
      const light = (...rgb: number[]): number => {
        const [r, g, b] = rgb.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      return all.map(({ x, y, width, height, color }) => {
        const own = light(...color.match(/[\d.]+/gu)!.slice(0, 3).map(Number));
        const ground = pen.getImageData(x, y, width, height).data;
        const found = Array.from({ length: ground.length / 4 }, (_, nth) => light(ground[nth * 4]!, ground[nth * 4 + 1]!, ground[nth * 4 + 2]!)).map((other) => (Math.max(own, other) + 0.05) / (Math.min(own, other) + 0.05));
        return found.sort((a, b) => a - b)[Math.floor(found.length * 0.05)]!;
      });
    },
    [words, picture] as const
  );
}

for (const size of [SIZES[1], SIZES[3], SIZES[4]]) {
  for (const glass of ["on", "off"] as const) {
    test(`a room's result is read over the tiles of the table (${size.width}px, glass ${glass})`, async ({ page }) => {
      await page.setViewportSize(size);
      if (glass === "off") await page.addInitScript(() => localStorage.setItem("domino-poker-glass-v2", JSON.stringify({ enabled: false })));
      const last: RoomMoment = { done: 3, hand: [[6, 1], [3, 2], [5, 4], [0, 0]], trick: [[6, 5], [6, 4], [6, 3]] };
      const table = await openRoomTable(page, last);
      table.show({ ...last, trick: [[6, 5], [6, 4], [6, 3], [6, 2]], taker: 3 });
      table.show({ ...last, done: 7, trick: [], ended: true });
      await expect(page.locator(".finalScores")).toBeVisible({ timeout: 10_000 });
      await expect(page.locator(".victory")).toHaveCount(0);
      await page.waitForTimeout(500);
      expect(Math.min(...(await readable(page, ".summaryDialog :is(dt, dd)")))).toBeGreaterThanOrEqual(4.5);
    });
  }
}
