import { expect, type Page } from "@playwright/test";
import { openRoomTable, type RoomMoment, type Tile } from "./room-table";
import { test } from "./strong-computer";

// How tiles come down on the real tables: one move has one effect, whatever the table is
// drawn again for; what can be pressed stays in its place and can be pressed meanwhile;
// a page loaded again starts quiet; and the player can turn the effects off. The engine
// itself is tested on its own page (slams.spec.ts), and the order of the sounds without a
// browser (apps/web/test/audio).

test.use({ contextOptions: { reducedMotion: "no-preference" } });

const SIZES = [
  { name: "a computer", width: 1366, height: 768 },
  { name: "a phone", width: 390, height: 844 }
] as const;
const TRICK = ".playedTileWithLabel, .mpmTrickTile";
const HAND_TILE = ".humanTileButton, .mpmHandTile";

declare global {
  interface Window {
    /** How many effects have begun on this page. */
    effects: number;
  }
}

/** Counts how many times the canvas of the effects is turned on. */
const count = (page: Page) =>
  page.addInitScript(() => {
    window.effects = 0;
    new MutationObserver((changes) => {
      window.effects += changes.filter(({ target, oldValue }) => target instanceof HTMLElement && target.matches(".slamCanvas") && oldValue === null && target.dataset.on !== undefined).length;
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-on"], attributeOldValue: true });
  });
const effects = (page: Page): Promise<number> => page.evaluate(() => window.effects);

const HAND: readonly Tile[] = [[1, 3], [6, 6], [4, 4], [2, 0], [6, 0], [3, 2], [5, 5]];
const TWO: RoomMoment = { done: 0, trick: [[5, 2], [5, 0]], hand: HAND, turn: 3 };
/** The player on the right slams a trump, and it is Marta's turn. */
const THREE: RoomMoment = { ...TWO, trick: [...TWO.trick, [1, 5]], turn: 0 };
const SLAMS = ["slam.gold-sparks", undefined, undefined, "slam.gold-sparks"];

for (const size of SIZES) {
  test(`one move in a room is one effect, and the next tile can be played under it, on ${size.name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await count(page);
    const table = await openRoomTable(page, TWO, SLAMS);
    await page.waitForTimeout(500);
    expect(await effects(page), "nothing for the tiles already there").toBe(0);
    const places = () => page.locator(HAND_TILE).evaluateAll((all) => all.map((each) => each.getBoundingClientRect()).map(({ x, y }) => [x, y]));
    const before = await places();

    table.show(THREE);
    await expect(page.locator(TRICK)).toHaveCount(3);
    // The same moment again, as after a word from the server that changes nothing.
    table.show(THREE);
    await expect(page.locator(".slamCanvas")).toBeVisible();
    // The strike: the table shakes and the tiles jump, the places to press do not.
    await expect.poll(() => page.locator(".fixedStage, .mpmStage").evaluate((stage) => stage.style.translate), { intervals: [20] }).not.toBe("");
    for (const [nth, [x, y]] of (await places()).entries()) {
      expect(Math.abs(x! - before[nth]![0]!)).toBeLessThan(0.2);
      expect(Math.abs(y! - before[nth]![1]!)).toBeLessThan(0.2);
    }
    await page.locator(".humanTileButton.valid, .mpmHandTile.valid").first().click();
    await expect.poll(() => table.moves.length).toBe(1);
    // The server says no: the tile is still in the hand, and nothing has struck for it.
    table.refuse();
    await expect(page.locator(".toast")).toBeVisible();
    await expect(page.locator(HAND_TILE)).toHaveCount(7);
    await expect(page.locator(".slamCanvas")).toBeHidden({ timeout: 6_000 });
    expect(await effects(page)).toBe(1);
  });

  test(`the player's own tile in a room strikes once, and a page loaded again does not repeat it, on ${size.name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await count(page);
    const table = await openRoomTable(page, THREE, SLAMS);
    table.show({ ...THREE, trick: [...THREE.trick, [1, 3]], hand: HAND.slice(1), turn: undefined, taker: 0 });
    await expect.poll(() => effects(page)).toBe(1);
    await page.reload();
    await expect(page.locator(HAND_TILE)).toHaveCount(6);
    await page.waitForTimeout(800);
    expect(await effects(page)).toBe(0);
  });

  test(`every tile against the computer comes down once, on ${size.name}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(size);
    await count(page);
    await page.goto("/");
    await page.locator(".playButton:visible, .compactPlayButton:visible").first().click();
    await expect(page.locator(HAND_TILE)).toHaveCount(7);
    expect(await effects(page)).toBe(0);
    const question = page.locator(".bidDialog .bidButton:enabled, .numberDialog .numberChoices button:enabled").first();
    const tile = page.locator(".humanTileButton.valid, .mpmHandTile.valid").first();
    await expect(async () => {
      await ((await question.count()) > 0 ? question : tile).click({ timeout: 300 }).catch(() => undefined);
      await expect(page.locator(HAND_TILE)).toHaveCount(6, { timeout: 200 });
    }).toPass({ timeout: 60_000 });
    await expect(page.locator(TRICK)).toHaveCount(4, { timeout: 20_000 });
    await expect.poll(() => effects(page)).toBe(4);
  });
}

test("the player turns the effects and the shake off in the settings, and the tables follow", async ({ page }) => {
  await page.setViewportSize(SIZES[0]);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).first().click();
  const [all, shake] = [page.getByRole("checkbox", { name: "Table effects" }), page.getByRole("checkbox", { name: "Screen shake" })];
  await expect(all).toBeChecked();
  await expect(shake).toBeChecked();
  await all.click();
  await expect(shake).toBeDisabled();

  await count(page);
  const table = await openRoomTable(page, TWO, SLAMS);
  table.show(THREE);
  await expect(page.locator(TRICK)).toHaveCount(3);
  await page.waitForTimeout(800);
  expect(await effects(page)).toBe(0);

  // Another tab turns them on again: this table, still open, has the next one.
  const other = await page.context().newPage();
  await other.goto("/robots.txt");
  await other.evaluate(() => localStorage.setItem("domino-poker-table-effects", "on"));
  await other.close();
  table.show({ ...THREE, trick: [...THREE.trick, [1, 3]], hand: HAND.slice(1), turn: undefined, taker: 0 });
  await expect.poll(() => effects(page)).toBe(1);
});
