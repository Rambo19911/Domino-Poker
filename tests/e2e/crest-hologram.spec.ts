import type { PublicLoadout } from "@domino-poker/shared";
import { expect, type Locator, type Page } from "@playwright/test";

import { DEFAULT_THEME, THEME_IDS } from "../../apps/web/lib/theme";
import { keyOf } from "../../apps/web/test/publicKey";
import { answersOf, looksOf, openClassic, openRoom, signIn } from "./entrance-tables";
import { FIVES_RUN, FIVES_RUN_NOTE } from "./fives-run";
import { readings } from "./readable";
import { openRoomTable, type RoomMoment, type RoomTable, type Tile } from "./room-table";
import { test } from "./strong-computer";

// Crest Hologram in the middle of the tables: it is switched on as the game begins and not under the window that counts to
// it, tiles that are seen through lie on it as on the plain table in every look, and all words over it are read.

const HOLOGRAM = "reward.emblem.crest-hologram";
const SHEET = "/assets/shop/emblem/crest-hologram.webp";
/** A folder to also write pictures of the tables to. */
const shots = process.env.HOLOGRAM_SHOTS_DIR;
const COMPUTER = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
const SIZES = Object.entries({ computer: COMPUTER, phone: PHONE });
/** The two trumps are seen through. */
const TRICK: readonly Tile[] = [[6, 5], [1, 1], [0, 0]];
const HAND: readonly Tile[] = [[5, 3], [4, 1], [2, 0], [3, 3]];

test.use({ locale: "en-GB", contextOptions: { reducedMotion: "no-preference" } });
test.beforeEach(({ page }) => page.addInitScript(() => void ((window as unknown as { __atmosphere: string }).__atmosphere = "on")));

const wearing = (more: PublicLoadout = {}): readonly PublicLoadout[] => looksOf([], true, { medallion: HOLOGRAM, ...more });
const hologram = (page: Page): Locator => page.locator(".crestHologram");

/** A room in the middle of a round. */
async function inRound(page: Page, moment: RoomMoment): Promise<RoomTable> {
  const looks = wearing();
  await signIn(page);
  const table = await openRoomTable(page, moment, [], answersOf(looks[0]), looks.map((loadout, seat) => ({ loadout, publicKey: keyOf(seat === 0 ? "e2e" : `u-${seat}`) })));
  await expect(hologram(page)).toBeVisible({ timeout: 20_000 });
  return table;
}

/** All that moves of it stands still, and it shines as strongly as it ever does: as a trick is won. */
async function atItsBrightest(page: Page): Promise<void> {
  // It would fade back in after each look at the plain table, and be measured while it is not there.
  await page.addStyleTag({ content: ".crestHologram { transition: none !important }" });
  await hologram(page).evaluate((all) => {
    for (const motion of all.getAnimations({ subtree: true })) motion.pause();
    for (const [part, opacity] of [[".holoLit", "1"], [".holoFlash", "0.85"], [".holoRays", "1"]] as const) for (const one of all.querySelectorAll<HTMLElement>(part)) Object.assign(one.style, { opacity, animation: "none" });
    for (const motion of all.getAnimations({ subtree: true })) if (motion.effect instanceof KeyframeEffect && motion.effect.target?.matches(".holoRays, .holoLit, .holoFlash")) motion.cancel();
  });
}

const putOn = (page: Page, look: string): Promise<void> => page.evaluate((look) => void (look === null ? delete document.documentElement.dataset.theme : (document.documentElement.dataset.theme = look)), look === DEFAULT_THEME ? null : look);

/**
 * What is asked of the page as it is, and as it is on the plain table. Not without the hologram and not by `visibility`: the page
 * would have other layers then, and the edges of a tile are smoothed a hair differently.
 */
async function andPlain<Answer>(page: Page, ask: () => Promise<Answer>): Promise<readonly [shown: Answer, plain: Answer]> {
  const shown = await ask();
  const hidden = await page.addStyleTag({ content: ".crestHologram.crestHologram.crestHologram { opacity: 0 }" });
  const plain = await ask();
  await hidden.evaluate((style) => (style as HTMLElement).remove());
  return [shown, plain];
}

async function shoot(page: Page, name: string): Promise<void> {
  if (shots !== undefined) await page.screenshot({ path: `${shots}/${name}.png` });
}

/** By how much of 255 a point of what lies there differs at the most from what it is on the plain table. */
async function stain(page: Page, thing: Locator): Promise<number> {
  const box = (await thing.boundingBox())!;
  const clip = { x: box.x + 2, y: box.y + 2, width: box.width - 4, height: box.height - 4 };
  const pictures = await andPlain(page, async () => (await page.screenshot({ clip })).toString("base64"));
  return page.evaluate(async (pictures) => {
    const [one, other] = await Promise.all(
      pictures.map(async (png) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const pen = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
        pen.drawImage(bitmap, 0, 0);
        return pen.getImageData(0, 0, bitmap.width, bitmap.height).data;
      })
    );
    return one!.reduce((most, point, at) => Math.max(most, Math.abs(point - other![at]!)), 0);
  }, pictures);
}

/** Each of the words with its contrast, where that is less than words need and less than on the plain table, by more than anybody sees. */
async function badlyRead(page: Page, words: Locator): Promise<readonly string[]> {
  const [shown, plain] = await andPlain(page, () => readings(page, words));
  expect(shown.length).toBeGreaterThan(0);
  return shown.flatMap(({ words, contrast }, nth) => (contrast >= Math.min(4.5, plain[nth]!.contrast * 0.95) ? [] : [`${words}: ${contrast.toFixed(2)}, plain ${plain[nth]!.contrast.toFixed(2)}`]));
}

for (const [name, size] of SIZES) {
  test(`tiles that are seen through lie on it as on the plain table, and all words over it are read, in every look (${name})`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize(size);
    await inRound(page, { done: 2, hand: HAND, first: 1, trick: TRICK, turn: 0, trumpLead: true });
    await page.waitForTimeout(1_500);
    await atItsBrightest(page);
    for (const look of THEME_IDS) {
      await putOn(page, look);
      await page.waitForTimeout(300);
      // It is there, and it is bright.
      expect.soft(await stain(page, page.locator(".holoFoot > i")), look).toBeGreaterThan(100);
      const stains: number[] = [];
      for (const tile of await page.locator(".trumpTile:not(button *)").all()) stains.push(await stain(page, tile));
      expect.soft([stains.length, Math.max(...stains) <= 2], `${look}: ${stains.join()}`).toEqual([2, true]);
      expect.soft(await badlyRead(page, page.locator(".playedWrap *, .trickInfo, .mpmTableTopLabel, .mpmDeclared")), look).toEqual([]);
      await shoot(page, `look-${name}-${look}`);
    }
  });
}

/** What the page has asked for of the hologram: its sheet, and the parts its crest is made of. */
function askedOf(page: Page): readonly string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname === SHEET || /\/teams\/crest\/.+\.webp$/u.test(pathname)) asked.push(pathname);
  });
  return asked;
}

const window = (page: Page): Promise<string> => page.locator(".holoWindow").evaluate((one) => getComputedStyle(one).transform);

test("in a room it is dark under the window that counts to the start, and builds itself once as that is gone", async ({ page }) => {
  await page.setViewportSize(COMPUTER);
  const asked = askedOf(page);
  const { starts } = await openRoom(page, wearing());
  await expect(page.locator(".holoFoot > i")).toBeVisible({ timeout: 20_000 });
  await expect(hologram(page)).toHaveAttribute("data-off");
  await expect(page.locator(".holoCrest")).toBeHidden();
  starts();
  await expect(page.locator(".holoCrest")).toBeVisible();
  await expect.poll(() => window(page)).not.toBe("none");
  await expect.poll(() => window(page)).toBe("none");
  // Of the four that wear it the host's crest alone was made, from five to seven parts.
  // Different addresses are counted: a page with `page.route` keeps nothing, and may ask for one picture twice.
  expect(asked).toContain(SHEET);
  expect(new Set(asked).size).toBeLessThanOrEqual(8);
});

test("a table where nobody wears it asks for nothing of it", async ({ page }) => {
  await page.setViewportSize(COMPUTER);
  const asked = askedOf(page);
  const { starts } = await openRoom(page, looksOf([], true, { medallion: "emblem.owl" }));
  starts();
  await expect(page.locator('.tableLogo[src$="/owl.webp"]')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1_000);
  expect([asked, await hologram(page).count()]).toEqual([[], 0]);
});

/** The numbers at its ends lie on the ring, the crest and the foot. */
const ON_ALL_ARMS = [
  { arm: null, near: 5, far: 5, seat: 3 },
  { arm: "left", near: 5, far: 1, seat: 1 },
  { arm: "right", near: 5, far: 4, seat: 2 },
  { arm: "up", near: 5, far: 2, seat: 1 },
  { arm: "down", near: 5, far: 3, seat: 2 },
  { arm: "left", near: 1, far: 6, seat: 3 },
  { arm: "right", near: 4, far: 6, seat: 1 }
] as const;

for (const [name, size] of SIZES) {
  test(`the numbers of All Fives are read over it in every look, and it lies low under the line (${name})`, async ({ page }) => {
    test.skip(!FIVES_RUN, FIVES_RUN_NOTE);
    test.setTimeout(150_000);
    await page.setViewportSize(size);
    const { starts } = await openClassic("fives", ON_ALL_ARMS)(page, wearing());
    starts();
    await expect(page.locator(".fivesEnd").first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(2_500);
    await atItsBrightest(page);
    expect(await page.locator(".holoCrest").evaluate((crest) => Number(getComputedStyle(crest).opacity))).toBeLessThan(0.5);
    for (const look of THEME_IDS) {
      await putOn(page, look);
      await page.waitForTimeout(300);
      await shoot(page, `fives-${name}-${look}`);
      expect.soft(await badlyRead(page, page.locator(".fivesEnd, .fivesScores *")), look).toEqual([]);
    }
    // The tile that fits two of the ends: what each would make is said in its place there.
    await page.locator(".classicHand button").last().click({ force: true });
    await expect(page.locator(".fivesSlot")).toHaveCount(2);
    for (const look of THEME_IDS) {
      await putOn(page, look);
      await page.waitForTimeout(300);
      expect.soft(await badlyRead(page, page.locator(".fivesSlot, .fivesSlot *, .fivesEnd")), `${look}, a tile picked`).toEqual([]);
      await shoot(page, `fivesslot-${name}-${look}`);
    }
  });
}
