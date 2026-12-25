import { STICKER_PACKS, type ReactionId } from "@domino-poker/shared";
import { expect, type Page } from "@playwright/test";
import { test } from "./strong-computer";

import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { coveredBy, GAMES, openClassicAs, openDomino, SIZES, type Size } from "./full-tables";

// Reactions at the tables of all three online games, whose server is the test: where the bubbles,
// the button and the menu stand at each size, measured against all that a player must see; and
// that the game goes on under them. On the real server they are in reactions-live.spec.ts.
//
// REACTION_SHOTS_DIR names a folder to also write pictures to.

const shots = process.env.REACTION_SHOTS_DIR;
const LANGUAGES = shots === undefined ? ["en"] : ["en", "lv"];

async function shoot(page: Page, name: string, { width }: Size): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.locator("img[data-sticker]").evaluateAll((images) => Promise.all(images.map((image) => (image as HTMLImageElement).decode().catch(() => undefined))));
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${shots}/${name}-${width}.png` });
}

const bubbles = (page: Page) => page.locator(".reactionBubble .reactionBox");
const button = (page: Page) => page.locator(".reactionButton");
const menu = (page: Page) => page.locator(".reactionMenu");
/** The bubbles stay long enough to be measured and photographed. */
const holdBubbles = (page: Page) =>
  page.addInitScript(() => {
    const plain = window.setTimeout.bind(window);
    window.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => plain(run, ms === 2_500 ? 20_000 : ms, ...rest)) as typeof window.setTimeout;
  });

for (const { game, open, skip, note } of GAMES) {
  test.describe(game, () => {
    test.skip(skip, note);
    for (const size of SIZES) {
      for (const language of LANGUAGES) {
        test(`bubbles, button and menu cover nothing of the game: ${size.width} px, ${language}`, async ({ page }) => {
          await page.setViewportSize(size);
          await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
          await holdBubbles(page);
          const table = await open(page);
          // The menu first: with the player's own reaction the wait for the next one begins.
          await button(page).click();
          await expect(menu(page)).toBeVisible();
          // It slides into its place.
          await menu(page).evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
          await shoot(page, `${game}-menu-${language}`, size);
          const at = (await menu(page).boundingBox())!;
          expect(at.x).toBeGreaterThanOrEqual(0);
          expect(at.x + at.width).toBeLessThanOrEqual(size.width);
          expect(at.y + at.height).toBeLessThanOrEqual(size.height);
          // It opens over the player's seat: on a computer over a part of the table too, but never on the hand, the avatar's words or the turn.
          expect((await coveredBy(menu(page))).filter((what) => /humanTileButton|mpmHandTile|yourTurnIndicator|classicPill|reactionButton/u.test(what))).toEqual([]);
          const hand = (await page.locator(".classicHand").filter({ visible: true }).locator(".classicHandTile").first().boundingBox({ timeout: 1 }).catch(() => null)) ?? null;
          if (hand !== null) expect(at.y + at.height <= hand.y || at.y >= hand.y + hand.height || at.x >= hand.x + 7 * hand.width, "off the player's tiles").toBe(true);
          await menu(page).locator("[data-foreign]").first().click();
          await shoot(page, `${game}-price-${language}`, size);
          await page.keyboard.press("Escape");
          await expect(menu(page)).toHaveCount(0);

          for (const [seat, id] of ["sticker.bravo", "sticker.mind-blown", "😂", "sticker.cool-boss"].entries()) table.react(seat, id as ReactionId);
          await expect(bubbles(page)).toHaveCount(4);
          await shoot(page, `${game}-bubbles-${language}`, size);
          const covered: string[] = [];
          for (let nth = 0; nth < 4; nth += 1) {
            const one = bubbles(page).nth(nth);
            covered.push(...(await coveredBy(one)).map((what) => `bubble of ${nth}: ${what}`));
            const box = (await one.boundingBox())!;
            expect(box.x, "inside the window").toBeGreaterThanOrEqual(0);
            expect(box.y).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(size.width);
            expect(box.y + box.height).toBeLessThanOrEqual(size.height);
          }
          covered.push(...(await coveredBy(button(page))).map((what) => `button: ${what}`));
          expect(covered).toEqual([]);
        });
      }
    }

    for (const size of [SIZES[1]!, SIZES[3]!]) {
      test(`a reaction is sent once, and a tile is played with the menu open: ${size.width} px`, async ({ page }) => {
        await page.setViewportSize(size);
        const table = await open(page);
        await button(page).click();
        // Whoever presses twice does not play what is under the menu.
        await menu(page).getByRole("button", { name: "😎" }).dblclick();
        await expect.poll(() => table.reactions).toEqual(["😎"]);
        await expect(bubbles(page)).toHaveCount(1);
        await expect(button(page)).toHaveAttribute("data-waits", "true");
        await expect(menu(page)).toHaveCount(0);

        await button(page).click();
        await expect(menu(page)).toContainText(/Wait \d s/u);
        await menu(page).getByRole("button", { name: "😂" }).click({ force: true });
        expect(table.reactions).toEqual(["😎"]);
        expect(table.moves).toEqual([]);
        // The first press on the player's tile is for the tile, not only for the menu.
        await page.locator(".humanTileButton, .mpmHandTile, .classicHandTile.can").filter({ visible: true }).first().click();
        await expect.poll(() => table.moves.length).toBe(1);
        await expect(menu(page)).toHaveCount(0);
      });

      test(`who is muted is not seen, nor anybody once all are hidden: ${size.width} px`, async ({ page }) => {
        await page.setViewportSize(size);
        await holdBubbles(page);
        const table = await open(page);
        const cids = page.locator('.reactionBubble[data-at="3"]');
        table.react(3, "sticker.victory");
        await expect(cids).toHaveCount(1);
        await page.getByRole("button", { name: "Profile of Cids" }).filter({ visible: true }).first().click();
        const card = page.locator(".playerCardDialog");
        await shoot(page, `${game}-card-en`, size);
        await card.getByRole("button", { name: "Mute", exact: true }).click();
        await expect(card.getByRole("button", { name: "Unmute" })).toBeVisible();
        await shoot(page, `${game}-muted-en`, size);
        await page.keyboard.press("Escape");
        await expect(cids).toHaveCount(0);
        table.react(3, "😂");
        table.react(2, "😂");
        await expect(bubbles(page)).toHaveCount(1);
        await expect(cids).toHaveCount(0);

        await button(page).click();
        await menu(page).getByRole("checkbox", { name: "Hide all" }).setChecked(true);
        await expect(bubbles(page)).toHaveCount(0);
        await shoot(page, `${game}-hidden-en`, size);
        expect(table.reactions).toEqual([]);
      });
    }

    test("by the keyboard: open, choose, and the focus is back on the button", async ({ page }) => {
      await page.setViewportSize(SIZES[1]!);
      const table = await open(page);
      await button(page).focus();
      await page.keyboard.press("Enter");
      await expect(menu(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(menu(page)).toHaveCount(0);
      await expect(button(page)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(menu(page)).toBeFocused();
      for (let step = 0; step < 6 && !(await page.evaluate(() => document.activeElement?.getAttribute("data-reaction") === "🙂")); step += 1) await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await expect.poll(() => table.reactions).toEqual(["🙂"]);
      await expect(button(page)).toBeFocused();
    });
  });
}

test("who watches a Classic table sees the reactions, and has no button", async ({ page }) => {
  test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);
  const table = await openClassicAs(null)(page);
  table.react(0, "sticker.respect");
  await expect(bubbles(page)).toHaveCount(1);
  await expect(button(page)).toHaveCount(0);
});

test("against the computer there are no reactions", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".humanTileButton")).toHaveCount(7);
  await expect(button(page)).toHaveCount(0);
});

test("each sticker moves in its own way, stands still for who asked for less motion, and is gone in two and a half seconds", async ({ browser }) => {
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    const context = await browser.newContext({ viewport: SIZES[1]!, reducedMotion });
    const page = await context.newPage();
    const table = await openDomino(page);
    const motions = new Set<string>();
    for (const id of Object.values(STICKER_PACKS).flat()) {
      table.react(1, id);
      const sticker = page.locator(`.reactionBubble [data-sticker="${id.slice("sticker.".length)}"]`);
      await expect(sticker).toBeVisible();
      for (const motion of await sticker.evaluate((element) => element.getAnimations().filter(({ playState }) => playState === "running").map((each) => (each as CSSAnimation).animationName))) motions.add(motion);
    }
    expect([...motions]).toHaveLength(reducedMotion === "reduce" ? 0 : 16);
    await expect(bubbles(page)).toHaveCount(1);
    await expect(bubbles(page)).toHaveCount(0, { timeout: 3_200 });
    await context.close();
  }
});

test("pictures of all the stickers at a table", async ({ page }) => {
  test.skip(shots === undefined, "only for REACTION_SHOTS_DIR");
  test.setTimeout(60_000);
  for (const size of [SIZES[0]!, SIZES[3]!]) {
    await page.setViewportSize(size);
    if (size === SIZES[0]) await holdBubbles(page);
    const table = await openDomino(page);
    for (const [pack, stickers] of Object.entries(STICKER_PACKS)) {
      for (const [seat, id] of stickers.entries()) table.react(seat, id);
      await expect(bubbles(page)).toHaveCount(4);
      await shoot(page, `sixteen-${pack}`, size);
    }
  }
});
