import { expect, type Page } from "@playwright/test";
import { pressUntil } from "./press-until";
import { test } from "./strong-computer";
import { stopClock } from "./stop-clock";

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
/** Two strong shakes come no closer together: the second would be a light one (`lib/slam/ceilings.ts`). */
const STRONG_SHAKE_EVERY_MS = 6000;

async function open(page: Page, size: (typeof SIZES)[number], game: "poker" | "classic" = "poker"): Promise<void> {
  await page.setViewportSize(size);
  await page.clock.install({ time: 0 });
  await page.goto(game === "classic" ? "/dev/slams?game=classic" : "/dev/slams");
  if (game === "classic") await expect(page.locator(".classicLineTile")).toHaveCount(8);
  else await expect(page.locator(size.width < 768 ? ".mpmHandTile" : ".humanTileButton")).toHaveCount(7);
  await stopClock(page);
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
    const stage = document.querySelector(".fixedStage, .mpmStage, .classicPhone")!;
    const places = (elements: Iterable<Element>) => [...elements].map((element) => element.getBoundingClientRect()).map(({ x, y, width, height }) => [x, y, width, height]);
    return {
      styles: [stage, ...stage.querySelectorAll("*")].map((element) => element.getAttribute("style")),
      pressable: places(stage.querySelectorAll("button")),
      drawn: places(stage.querySelectorAll(".table, .mpmTable, .humanTileButton .dominoTile, .mpmHandTile .dominoTile, .classicLineTile, .classicEmblem"))
    };
  });

/** The farthest any side of a box is from where it was. */
const farthest = (before: readonly number[][], now: readonly number[][]): number => Math.max(...now.flatMap((box, at) => box.map((side, nth) => Math.abs(side - before[at]![nth]!))));

for (const size of SIZES) {
  test(`a slam on ${size.name} moves what is drawn, never what can be pressed, and leaves nothing behind`, async ({ page }) => {
    await open(page, size);
    await slam(page, "Golden Sparks", "Decides a bid");
    await pass(page, STRONG_SHAKE_EVERY_MS);
    const before = await table(page);
    await slam(page, "Golden Sparks", "Decides a bid");
    await pass(page, STRIKE_AT - 100);
    const moved = { pressable: 0, table: 0 };
    for (let step = 0; step < 20; step++) {
      await pass(page, 48);
      const now = await table(page);
      moved.pressable = Math.max(moved.pressable, farthest(before.pressable, now.pressable));
      // The table itself: it only shakes, and always in the same way. How far each tile is thrown is chance.
      moved.table = Math.max(moved.table, farthest(before.drawn.slice(0, 1), now.drawn.slice(0, 1)));
    }
    expect(moved.pressable).toBeLessThan(0.1);
    expect(moved.table).toBeGreaterThan(2);
    await pass(page, 3000);
    expect(await table(page)).toEqual(before);
    await expect(page.locator(".slamCanvas")).toBeHidden();
  });
}

for (const address of ["/dev/slams", "/dev/slams?game=classic", "/dev/victories?plate=plate.gold"])
  test(`the builders' page ${address} comes to life without an error in the console`, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (message) => void (message.type() === "error" && errors.push(message.text())));
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(address);
    // It answers a press: React has looked through what the server sent.
    if (address.includes("victories")) await pressUntil(page.getByRole("button", { name: "End the match" }), page.getByRole("button", { name: "Before the last tile" }));
    else await expect(async () => {
      await page.getByLabel("Effect").selectOption("Phoenix Flame");
      await expect(page.getByLabel("Effect")).toHaveValue("Phoenix Flame", { timeout: 500 });
    }).toPass();
    expect(errors).toEqual([]);
  });

/** How much is drawn over the face of the `nth` tile of the trick, and right beside it. */
const lights = (page: Page, nth: number) =>
  page.evaluate((nth) => {
    const canvas = document.querySelector<HTMLCanvasElement>(".slamCanvas")!;
    const tile = document.querySelectorAll(".playedTileWithLabel .dominoTile")[nth]!.getBoundingClientRect();
    const { left, top, width } = canvas.getBoundingClientRect();
    const density = canvas.width / width;
    const seen = (x: number, y: number, wide: number, high: number) => {
      const { data } = canvas.getContext("2d")!.getImageData((x - left) * density, (y - top) * density, wide * density, high * density);
      return data.filter((_, at) => at % 4 === 3).reduce((sum, alpha) => sum + alpha, 0);
    };
    return { face: seen(tile.x + 4, tile.y + 4, tile.width - 8, tile.height - 8), beside: seen(tile.right + 4, tile.y, tile.width, tile.height) };
  }, nth);

test("the lights come out from under the slammed tile: its face is as it lies there without them", async ({ page }) => {
  await open(page, SIZES[0]);
  await slam(page, "Golden Sparks", "Decides a bid");
  await pass(page, STRIKE_AT + 170);
  const over = await lights(page, 3);
  expect(over.face).toBe(0);
  expect(over.beside).toBeGreaterThan(0);
});

// A computer's row makes room for each new tile: the ones before it move.
for (const { effect, answered, strikes } of [
  { effect: "Nebula Portal", answered: "in the middle of its flight", strikes: 1135 },
  { effect: "Phoenix Flame", answered: "in the middle of its fire", strikes: 535 }
]) {
  test(`${effect} goes on, and with its tile, when a plain tile comes ${answered}`, async ({ page }) => {
    await open(page, SIZES[0]);
    await page.getByLabel("Effect").selectOption(effect);
    await page.getByLabel("Tile").selectOption("Top trump");
    await page.getByRole("button", { name: "Slam, and a bot answers" }).click();
    const tiles = page.locator(".playedTileWithLabel .dominoTile");
    await pass(page, 100 + 775);
    const leftOfThird = () => tiles.nth(2).evaluate((tile: HTMLElement) => tile.offsetLeft + (tile.offsetParent as HTMLElement).offsetLeft);
    const before = await leftOfThird();
    await expect(tiles).toHaveCount(3);
    await pass(page, 50);
    await expect(tiles).toHaveCount(4);
    expect(await leftOfThird()).toBe(before - 46);
    if (strikes > 825) {
      // Still high over the table: the tile that came beside it lies under it.
      const over = await page.evaluate(() => {
        const [slammed, next] = [...document.querySelectorAll(".playedTileWithLabel .dominoTile")].slice(2).map((tile) => tile.getBoundingClientRect());
        const seen = document.elementFromPoint((slammed!.right + next!.left) / 2, (Math.max(slammed!.top, next!.top) + Math.min(slammed!.bottom, next!.bottom)) / 2);
        return { overlap: slammed!.right - next!.left, nth: [...document.querySelectorAll(".playedTileWithLabel")].findIndex((tile) => tile.contains(seen)) };
      });
      expect(over.overlap).toBeGreaterThan(5);
      expect(over.nth).toBe(2);
    }
    // Soon after the strike, or soon after the slide if that came later.
    await pass(page, Math.max(0, strikes - 825) + 25);
    const over = await lights(page, 2);
    // The tile still jumps a little: its edge may be a hair beside where it lies.
    expect(over.face).toBeLessThan(over.beside / 100);
    await pass(page, 4000);
    // The plain tile is told of behind the slammed one, and each once.
    const [slammed, plain] = [...(await page.getByRole("status").innerText()).matchAll(/landed (\d+) ms/g)].map(([, at]) => Number(at));
    expect(Math.abs(slammed! - strikes)).toBeLessThan(30);
    expect(plain).toBeGreaterThanOrEqual(Math.max(slammed!, 800));
    await expect(page.locator(".slamCanvas")).toBeHidden();
    await expect(page.locator('.playedTileWithLabel [style*="translate"], .fixedStage[style*="translate"]')).toHaveCount(0);
  });
}

/** Of each tile on the table, and of what is round the third of the trick, how large a part is hidden: 0 to 1. */
const hidden = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(".slamCanvas")!;
    const { left, top, width } = canvas.getBoundingClientRect();
    const density = canvas.width / width;
    // The very edge of a tile is left out: the crown's light lies on it.
    const part = ({ x, y, width, height }: DOMRect, inside: number): number => {
      const { data } = canvas.getContext("2d")!.getImageData((x + inside - left) * density, (y + inside - top) * density, (width - 2 * inside) * density, (height - 2 * inside) * density);
      return data.filter((alpha, at) => at % 4 === 3 && alpha > 200).length / (data.length / 4);
    };
    const all = (tiles: string) => [...document.querySelectorAll(tiles)].map((tile) => tile.getBoundingClientRect()).map((tile) => part(tile, tile.width / 12));
    const slammed = document.querySelectorAll(":is(.playedTileWithLabel, .mpmTrickTile) .dominoTile")[2]!.getBoundingClientRect();
    return { trick: all(":is(.playedTileWithLabel, .mpmTrickTile) .dominoTile"), hand: all(":is(.humanTileButton, .mpmHandTile) .dominoTile"), others: all(".hiddenTile"), round: part(slammed, -slammed.width / 2) };
  });

for (const size of SIZES) {
  test(`the crown of Crystal Slam on ${size.name} hides no pip of its tile, of the player's hand, of an open tile and of one that comes while it stands, and leaves nothing behind`, async ({ page }) => {
    await open(page, size);
    // The first one gets its stones.
    const stones = page.waitForResponse(/crystal-stones/u);
    await slam(page, "Crystal Slam", "Top trump");
    await (await stones).finished();
    await pass(page, 7000);
    const before = await table(page);
    await slam(page, "Crystal Slam", "Top trump");
    await pass(page, 725 + 700);
    // Of the others' tiles, whose backs it may hide, one lies open from now on: that which it hides most. A phone shows none of them.
    const { others } = await hidden(page);
    const turned = others.indexOf(Math.max(...others));
    if (turned >= 0) {
      expect(others[turned]).toBeGreaterThan(0.1);
      await page.evaluate((nth) => document.querySelectorAll(".hiddenTile")[nth]!.classList.add("revealedTile"), turned);
    }
    await pass(page, 7000);
    await page.getByRole("button", { name: "Slam, and a bot answers" }).click();
    // 725 ms of its flight, and the crown is whole soon after.
    await pass(page, 100 + 725 + 700);
    const seen = await hidden(page);
    expect(seen.round).toBeGreaterThan(0.3);
    expect(seen.trick).toHaveLength(4);
    const read = [seen.trick[2], seen.trick[3], ...seen.hand, ...(turned >= 0 ? [seen.others[turned]] : [])];
    expect(read).toEqual(read.map(() => 0));
    await pass(page, 4000);
    await expect(page.locator(".slamCanvas")).toBeHidden();
    // The same table as before the answer.
    await slam(page, "Crystal Slam", "Top trump");
    await pass(page, 7000);
    expect(await table(page)).toEqual(before);
  });
}

test.describe("in Classic Domino", () => {
  const line = (page: Page) => page.locator(".classicLineTile").evaluateAll((tiles) => tiles.map((tile) => tile.getBoundingClientRect()).map(({ x, y, width, height }) => [x, y, width, height]));

  for (const size of SIZES) {
    test(`a slam on the whole line on ${size.name} moves it to its far end, never what can be pressed, and leaves nothing behind`, async ({ page }) => {
      await open(page, size, "classic");
      await page.getByLabel("Line").selectOption("Whole");
      await slam(page, "Emerald Wave", "Wins the round");
      await pass(page, 4000);
      const before = await table(page);
      const lay = await line(page);
      await slam(page, "Emerald Wave", "Wins the round");
      // The round's result, with its button, is there once the tile is down.
      await expect(page.locator(".classicVerdict")).toHaveCount(0);
      await pass(page, STRIKE_AT + 25);
      await expect(page.locator(".classicVerdict")).toHaveCount(1);
      const moved = { pressable: 0, near: 0, far: 0 };
      for (let step = 0; step < 24; step++) {
        await pass(page, 48);
        const now = await table(page);
        const lies = await line(page);
        moved.pressable = Math.max(moved.pressable, farthest(before.pressable, now.pressable));
        // Seen from the middle of the line: the whole table shakes, and that is the same for all of it.
        moved.near = Math.max(moved.near, farthest(lay.slice(-4, -1), lies.slice(-4, -1)));
        moved.far = Math.max(moved.far, farthest(lay.slice(0, 3), lies.slice(0, 3)));
      }
      expect(moved.pressable).toBeLessThan(0.1);
      expect(moved.near).toBeGreaterThan(3);
      expect(moved.far).toBeGreaterThan(1);
      await pass(page, 3000);
      expect(await table(page)).toEqual(before);
      await expect(page.locator(".slamCanvas")).toBeHidden();
    });
  }

  test("the tile strikes where it stays, though the line is still on its way to its new size", async ({ page }) => {
    await open(page, SIZES[1], "classic");
    await page.getByLabel("Line").selectOption("Half");
    await page.getByLabel("Effect").selectOption("Emerald Wave");
    await page.getByLabel("Tile").selectOption("Next must pass");
    await page.getByRole("button", { name: "Slam", exact: true }).click();
    // Nothing here ends the table's own movements.
    await pass(page, 100 + STRIKE_AT + 25);
    const struck = (await line(page)).at(-1)!;
    await page.waitForTimeout(700);
    await pass(page, 4000);
    const stays = (await line(page)).at(-1)!;
    // It may still be shaken: by much less than its own width.
    expect(farthest([stays], [struck])).toBeLessThan(stays[2]! / 4);
  });

  test("a slam goes on when a plain tile comes in the middle of it, and ends where that makes the line smaller", async ({ page }) => {
    await open(page, SIZES[0], "classic");
    await page.getByLabel("Effect").selectOption("Phoenix Flame");
    await page.getByLabel("Tile").selectOption("Double");
    const answer = page.getByRole("button", { name: "Slam, and a bot answers" });
    await answer.click();
    await pass(page, 100 + 850);
    await expect(page.locator(".classicLineTile")).toHaveCount(8);
    await expect(page.locator(".slamCanvas")).toBeVisible();
    await pass(page, 4000);

    // The same table again, whose tiles get a new size while the slam goes on.
    await answer.click();
    await pass(page, 100 + 700);
    await expect(page.locator(".slamCanvas")).toBeVisible();
    await page.evaluate(() => document.querySelectorAll<HTMLElement>(".classicLineTile").forEach((tile) => (tile.style.fontSize = "30px")));
    // Then the plain tile knocks, and its dust soon settles.
    await pass(page, 100 + 700);
    await expect(page.locator(".slamCanvas")).toBeHidden();
    expect(await page.locator(".classicStage [style*='translate']").count()).toBe(0);
  });

  test("a blocked table falls a little once the last pass is told, whatever its players wear", async ({ page }) => {
    await open(page, SIZES[0], "classic");
    await slam(page, "Plain knock", "Blocks the table");
    await pass(page, 2300);
    const before = await line(page);
    await pass(page, 200 + 170);
    const fallen = await line(page);
    for (const [at, [, y]] of fallen.entries()) expect(y! - before[at]![1]!).toBeGreaterThan(3);
    await pass(page, 2500);
    expect(await line(page)).toEqual(before);
  });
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
