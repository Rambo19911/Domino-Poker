import { expect, test, type Page } from "@playwright/test";

// What a slammed tile does to a real table, on the page that has one to slam tiles on
// (apps/web/app/dev/slams): the table shakes, but nothing a finger or a mouse can press
// does; the slammed tile is always read; and once it is over the page is as it was.
// The page's clock stands still between the steps, so every picture is of a known moment.

test.use({ contextOptions: { reducedMotion: "no-preference" } });

const SIZES = [
  { name: "a computer", width: 1920, height: 1080 },
  { name: "a phone", width: 390, height: 844 }
] as const;
/** From the play to the strike. */
const STRIKE_AT = 495;

async function open(page: Page, size: (typeof SIZES)[number]): Promise<void> {
  await page.setViewportSize(size);
  await page.clock.install({ time: 0 });
  await page.goto("/dev/slams");
  await expect(page.locator(size.width < 768 ? ".mpmHandTile" : ".humanTileButton")).toHaveCount(7);
  await page.clock.pauseAt(60_000);
}

/** Lets time pass in small steps: between two of them the page draws what has changed. */
async function pass(page: Page, ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 25) await page.clock.runFor(Math.min(25, left));
}

async function slam(page: Page, effect: string, tile: string): Promise<void> {
  await page.getByLabel("Effect").selectOption(effect);
  await page.getByLabel("Tile").selectOption(tile);
  await page.getByRole("button", { name: "Slam", exact: true }).click();
  await pass(page, 100);
  // The hand is dealt anew, and what moves by CSS does not stand still with the clock.
  await page.evaluate(() => document.getAnimations().forEach((each) => each.effect?.getComputedTiming().endTime !== Infinity && each.finish()));
}

/** What the table's parts look like: every style written on them, and where they are. */
const table = (page: Page) =>
  page.evaluate(() => {
    const stage = document.querySelector(".fixedStage, .mpmStage")!;
    const places = (elements: Iterable<Element>) => [...elements].map((element) => element.getBoundingClientRect()).map(({ x, y, width, height }) => [x, y, width, height]);
    return {
      styles: [stage, ...stage.querySelectorAll("*")].map((element) => element.getAttribute("style")),
      pressable: places(stage.querySelectorAll("button")),
      drawn: places(stage.querySelectorAll(".table, .mpmTable, .humanTileButton .dominoTile, .mpmHandTile .dominoTile"))
    };
  });

/** The farthest any side of a box is from where it was. */
const farthest = (before: readonly number[][], now: readonly number[][]): number => Math.max(...now.flatMap((box, at) => box.map((side, nth) => Math.abs(side - before[at]![nth]!))));

for (const size of SIZES) {
  test(`a slam on ${size.name} moves what is drawn, never what can be pressed, and leaves nothing behind`, async ({ page }) => {
    await open(page, size);
    await slam(page, "Golden Sparks", "Decides a bid");
    await pass(page, 4000);
    const before = await table(page);
    await slam(page, "Golden Sparks", "Decides a bid");
    await pass(page, STRIKE_AT - 100);
    const moved = { pressable: 0, drawn: 0 };
    for (let step = 0; step < 20; step++) {
      await pass(page, 48);
      const now = await table(page);
      moved.pressable = Math.max(moved.pressable, farthest(before.pressable, now.pressable));
      moved.drawn = Math.max(moved.drawn, farthest(before.drawn, now.drawn));
    }
    expect(moved.pressable).toBeLessThan(0.1);
    expect(moved.drawn).toBeGreaterThan(4);
    await pass(page, 3000);
    expect(await table(page)).toEqual(before);
    await expect(page.locator(".slamCanvas")).toBeHidden();
  });
}

test("the lights come out from under the slammed tile: its face is as it lies there without them", async ({ page }) => {
  await open(page, SIZES[0]);
  await slam(page, "Golden Sparks", "Decides a bid");
  await pass(page, STRIKE_AT + 170);
  const over = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(".slamCanvas")!;
    const tile = [...document.querySelectorAll(".playedTileWithLabel .dominoTile")].at(-1)!.getBoundingClientRect();
    const { left, top, width } = canvas.getBoundingClientRect();
    const density = canvas.width / width;
    const seen = (x: number, y: number, wide: number, high: number) => {
      const { data } = canvas.getContext("2d")!.getImageData((x - left) * density, (y - top) * density, wide * density, high * density);
      return data.filter((_, at) => at % 4 === 3).reduce((sum, alpha) => sum + alpha, 0);
    };
    return { face: seen(tile.x + 4, tile.y + 4, tile.width - 8, tile.height - 8), beside: seen(tile.right + 4, tile.y, tile.width, tile.height) };
  });
  expect(over.face).toBe(0);
  expect(over.beside).toBeGreaterThan(0);
});

test("two tiles 50 ms apart strike once, and each is heard once", async ({ page }) => {
  await open(page, SIZES[0]);
  await page.getByRole("button", { name: "Two, 50 ms apart" }).click();
  await pass(page, 4000);
  await expect(page.getByRole("status")).toHaveText(/^landed \d+ ms, landed \d+ ms, trickEnd \d+ ms$/);
});

test("the round's points wait for the last tile to strike", async ({ page }) => {
  await open(page, SIZES[0]);
  await page.getByRole("button", { name: "Last of the round" }).click();
  await pass(page, 100 + STRIKE_AT - 50);
  await expect(page.getByRole("status")).toHaveText("");
  await pass(page, 100);
  await expect(page.getByRole("status")).toHaveText(/^landed (\d+) ms, trickEnd \1 ms, roundEnd \1 ms$/);
});

test.describe("for who wants less motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("a slam is a short light, and nothing moves", async ({ page }) => {
    await open(page, SIZES[0]);
    await slam(page, "Emerald Wave", "Decides a bid");
    await pass(page, 4000);
    const before = await table(page);
    await slam(page, "Emerald Wave", "Decides a bid");
    await pass(page, 50);
    const now = await table(page);
    expect(farthest(before.drawn, now.drawn)).toBe(0);
    expect(now.styles).not.toEqual(before.styles);
    await pass(page, 2000);
    expect(await table(page)).toEqual(before);
  });
});
