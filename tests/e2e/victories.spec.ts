import { expect, type Page } from "@playwright/test";
import { test } from "./strong-computer";

import { THEME_SLUGS } from "../../packages/shared/src/store-catalog";
import { SHOWN_MS } from "../../apps/web/lib/victory/effects/victoryFx";
import { readings } from "./readable";
import { openRoomTable, type RoomMoment } from "./room-table";
import { stopClock } from "./stop-clock";

// The winner of a match, shown over a real table before the result, on the page that ends a match at a
// click (apps/web/app/dev/victories): who it is can be read at every size, a click anywhere is the way out of it,
// and the result comes behind it with nothing left over it. The page's clock is the test's.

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
  // A winner whose pictures have not come has the plain light.
  await page.waitForLoadState("networkidle");
  await stopClock(page);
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

  const LOOKS = [
    { effect: "victory.coin-rain", face: ".victoryAvatar .playerProfile" },
    { effect: "reward.victory.crystal", face: ".icyFace" }
  ];
  for (const [size, { effect, face }] of SIZES.flatMap((size) => LOOKS.map((look) => [size, look] as const))) {
    test(`shows who won whole, and is left by a click: ${effect} (${size.width}x${size.height})`, async ({ page }) => {
      await win(page, size, `effect=${effect}&plate=plate.gold&frame=frame.clockwork&lang=uk&name=${LONG_NAME}`);
      const [avatar, title, name] = await Promise.all([face, ".victoryTitle", ".victoryName"].map((part) => boxOf(page, part)));
      expect([avatar!, title!, name!].map((box) => isIn(box, size))).toEqual([true, true, true]);
      expect([title!.top >= avatar!.bottom, name!.top >= title!.bottom]).toEqual([true, true]);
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

  for (const { width, height } of [SIZES[1], SIZES[3]]) {
    test(`Crystal Victory freezes the table, shows the team's crest, and gives the table back at a press (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript(() => void ((window as unknown as { __atmosphere: string }).__atmosphere = "on"));
      await page.route("**/teams/crest/**", (route) => route.fulfill({ path: "apps/web/public/assets/shop/victory/crystal.webp", headers: { "access-control-allow-origin": "*" } }));
      await page.goto("/dev/victories?effect=reward.victory.crystal&crest=1-2-1-1-9-1-v1");
      await expect(page.locator(".humanTileButton, .mpmHandTile").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      const isTableDrawn = () => page.locator(".fixedStage, .mpmStage").evaluate((stage) => getComputedStyle(stage).contentVisibility !== "hidden");
      await page.getByRole("button", { name: "End the match" }).click();
      await expect(page.locator(".icyFront")).toBeVisible();
      expect(await isTableDrawn()).toBe(true);
      await expect.poll(isTableDrawn).toBe(false);
      await expect(page.locator(".icyCrest")).toBeVisible();
      await page.getByRole("button", { name: "Skip" }).click();
      await expect.poll(isTableDrawn).toBe(true);
      await expect(page.locator(".victory")).toHaveCount(0);
      await expect(page.locator(".summaryDialog")).toBeVisible();
    });
  }

  for (const effect of ["", "victory.coin-rain", "victory.fireworks", "reward.victory.crystal"]) {
    test(`goes on by itself: ${effect || "the plain one"}`, async ({ page }) => {
      await win(page, SIZES[1], `effect=${effect}`);
      await pass(page, SHOWN_MS - 300);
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

for (const size of [SIZES[1], SIZES[3], SIZES[4]]) {
  for (const glass of ["on", "off"] as const) {
    test(`a room's result is read over the tiles of the table (${size.width}px, glass ${glass})`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.addInitScript((enabled) => localStorage.setItem("domino-poker-glass-v2", JSON.stringify({ enabled })), glass === "on");
      const last: RoomMoment = { done: 3, hand: [[6, 1], [3, 2], [5, 4], [0, 0]], trick: [[6, 5], [6, 4], [6, 3]] };
      const table = await openRoomTable(page, last);
      table.show({ ...last, trick: [[6, 5], [6, 4], [6, 3], [6, 2]], taker: 3 });
      table.show({ ...last, done: 7, trick: [], ended: true });
      await expect(page.locator(".finalScores")).toBeVisible({ timeout: 10_000 });
      await expect(page.locator(".victory")).toHaveCount(0);
      await page.waitForTimeout(500);
      const lines = await readings(page, page.locator(".summaryDialog :is(dt, dd, dt *, dd *)"));
      expect(lines.length).toBeGreaterThanOrEqual(8);
      expect(Math.min(...lines.map(({ contrast }) => contrast))).toBeGreaterThanOrEqual(4.5);
    });
  }
}
