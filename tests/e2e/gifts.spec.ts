import { GIFT_PRICES, type GiftId } from "@domino-poker/shared";
import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./strong-computer";

import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { coveredBy, GAMES, openClassicAs, openDomino, SIZES, type Size } from "./full-tables";
import { openRoomTable } from "./room-table";

// Gifts at the tables of all three online games, whose server is the test: where they stand at each
// size, measured against all that a player must see; and that one is given with two presses and is
// asked for under one name until it is answered. On the real server they are in reactions-live.spec.ts.
//
// GIFT_SHOTS_DIR names a folder to also write pictures to.

const shots = process.env.GIFT_SHOTS_DIR;
const LANGUAGES = shots === undefined ? ["en"] : ["en", "lv"];
/** Each with another, and two of them with more than one. */
const GIVEN = { 0: { giftId: "gift.crown", count: 2 }, 1: { giftId: "gift.rose", count: 1 }, 2: { giftId: "gift.champagne", count: 12 }, 3: { giftId: "gift.watch", count: 1 } } as const;

const icons = (page: Page): Locator => page.locator(".giftIcon");
const giftWindow = (page: Page): Locator => page.locator(".giftDialog");
const speak = (page: Page, language: string) => page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);

async function shoot(page: Page, name: string, { width }: Size): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.locator(".giftDialog img, .giftIcon img").evaluateAll((images) => Promise.all(images.map((image) => (image as HTMLImageElement).decode().catch(() => undefined))));
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${shots}/${name}-${width}.png` });
}

/** The window of gifts for Cids; the names of the buttons are of the page's language. */
async function openGifts(page: Page): Promise<Locator> {
  await page.locator('.openPlayer[aria-label*="Cids"]').filter({ visible: true }).first().click();
  await page.locator(".giftOpen").click();
  await expect(giftWindow(page)).toBeVisible();
  return giftWindow(page);
}
const pick = (page: Page, gift: GiftId) => giftWindow(page).locator(`[data-gift="${gift}"]`).click();
const send = (page: Page) => giftWindow(page).locator(".giftSend");

/** All of it is in the window of the browser, and nothing in it must be scrolled to. */
async function expectWhole(window: Locator, size: Size): Promise<void> {
  const at = (await window.boundingBox())!;
  expect(at.x).toBeGreaterThanOrEqual(0);
  expect(at.y).toBeGreaterThanOrEqual(0);
  expect(at.x + at.width).toBeLessThanOrEqual(size.width);
  expect(at.y + at.height).toBeLessThanOrEqual(size.height);
  const hidden = await window.evaluate((element) => [element, ...element.querySelectorAll<HTMLElement>(".giftChoices")].map((each) => each.scrollHeight - each.clientHeight).filter((over) => over > 1));
  expect(hidden).toEqual([]);
}

for (const { game, open, skip, note } of GAMES) {
  test.describe(game, () => {
    test.skip(skip, note);
    for (const size of SIZES) {
      for (const language of LANGUAGES) {
        test(`gifts cover nothing of the game, and their window is whole: ${size.width} px, ${language}`, async ({ page }) => {
          await page.setViewportSize(size);
          await speak(page, language);
          await open(page, GIVEN);
          await expect(icons(page)).toHaveCount(4);
          await expect(icons(page).filter({ hasText: "×" })).toHaveCount(2);
          await shoot(page, `${game}-icons-${language}`, size);
          const covered: string[] = [];
          for (const part of await page.locator(".giftIcon, .giftIcon b").all()) covered.push(...(await coveredBy(part)).map((what) => `gift: ${what}`));
          expect(covered).toEqual([]);

          const window = await openGifts(page);
          await expect(window.locator("[data-gift]")).toHaveCount(16);
          await pick(page, "gift.truffles");
          await expectWhole(window, size);
          await shoot(page, `${game}-window-${language}`, size);
          // The account has 5,000.
          await pick(page, "gift.crown");
          await expect(send(page)).toHaveAttribute("aria-disabled", "true");
          await expectWhole(window, size);
          await shoot(page, `${game}-short-${language}`, size);
        });
      }
    }

    test("one is given with two presses, and stands by the player once it is paid", async ({ page }) => {
      await page.setViewportSize(SIZES[1]!);
      const table = await open(page);
      const window = await openGifts(page);
      await pick(page, "gift.rose");
      // Whoever presses twice pays once.
      await send(page).dblclick();
      await expect.poll(() => table.gifts.length).toBe(1);
      expect(table.gifts[0]).toMatchObject({ toSeat: 3, giftId: "gift.rose" });
      await expect(window).toContainText("Sending");
      table.takeGift();
      await expect(window).toHaveCount(0);
      await expect(page.locator('.giftIcon[data-at="3"]')).toBeVisible();
      table.give(1, 3, "gift.bell");
      await expect(page.locator('.giftIcon[data-at="3"]')).toHaveText("×2");
      expect(table.gifts).toHaveLength(1);
      expect(table.moves).toEqual([]);

      await openGifts(page);
      await pick(page, "gift.rose");
      await expect(send(page)).toHaveText(/^Wait \d s$/u);
    });

    test("one that nobody can say was paid is asked for again under the same name, and one that was refused is over", async ({ page }) => {
      const table = await open(page);
      const window = await openGifts(page);
      await pick(page, "gift.rose");
      await send(page).click();
      await expect.poll(() => table.gifts.length).toBe(1);
      table.refuseGift(game === "domino" ? "INTERNAL_ERROR" : "gift_rate_limited");
      await expect.poll(() => table.gifts.length, { timeout: 6_000 }).toBe(2);
      expect(table.gifts[1]!.uuid).toBe(table.gifts[0]!.uuid);
      table.refuseGift("insufficient_coins");
      await expect(window.getByRole("status")).toHaveText("You don't have enough coins for this gift.");
      await expect(page.locator(".toast, .classicNotice")).toHaveCount(0);
      await send(page).click();
      await expect.poll(() => table.gifts.length).toBe(3);
      expect(table.gifts[2]!.uuid).not.toBe(table.gifts[0]!.uuid);
    });
  });
}

test("beside a gift there is room for all the marks of the same player", async ({ page }) => {
  for (const [size, ranked, auto] of [SIZES[1]!, SIZES[3]!].flatMap((each) => [[each, true, false], [each, false, true], [each, true, true]] as const)) {
    await page.setViewportSize(size);
    await openRoomTable(page, { done: 0, trick: [[6, 4]], first: 1, hand: [[6, 5]], turn: 3, dealer: 3, auto: auto ? [0, 1, 2, 3] : [] }, [], {}, Object.values(GIVEN).map((gift) => ({ gift: { ...gift, count: 12 }, ...(ranked ? { rankBadge: "rank_1" } : {}), hintsUsed: 3 })));
    await expect(icons(page)).toHaveCount(4);
    await expect(page.locator(".avatarRankBadge").filter({ visible: true })).toHaveCount(ranked ? 4 : 0);
    await expect(page.locator(".autoPlayMark").filter({ visible: true })).toHaveCount(auto ? 4 : 0);
    await expect(page.locator(".sageMark").filter({ visible: true }), "the player's own hints are on their button").toHaveCount(3);
    await shoot(page, `marks-${ranked ? "rank" : ""}${auto ? "auto" : ""}`, size);
    for (const part of await page.locator(".giftIcon, .giftIcon b").all()) expect(await coveredBy(part), `${size.width}: ${await part.innerHTML()}`).toEqual([]);
  }
});

test("who watches a Classic table sees the gifts, and cannot give one", async ({ page }) => {
  test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);
  await openClassicAs(null)(page, GIVEN);
  await expect(icons(page)).toHaveCount(4);
  await page.locator('.openPlayer[aria-label*="Cids"]').filter({ visible: true }).first().click();
  await expect(page.locator(".playerActions")).toContainText("Mute");
  await expect(page.locator(".giftOpen")).toHaveCount(0);
});

test("a gift flies from who gave it; who asked for less motion only finds it there", async ({ browser }) => {
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    const context = await browser.newContext({ viewport: SIZES[1]!, reducedMotion });
    const page = await context.newPage();
    const table = await openDomino(page);
    const flew = page.waitForFunction(() => document.querySelector(".giftFlight") !== null, undefined, { timeout: 2_500 }).then(() => true, () => false);
    table.give(1, 3, "gift.rose");
    await expect(icons(page)).toHaveCount(1);
    expect(await flew).toBe(reducedMotion === "no-preference");
    await expect(page.locator(".giftFlight")).toHaveCount(0);
    await context.close();
  }
});

test("pictures of the question, of the players' windows, of all the gifts at a table, and of one on its way", async ({ browser }) => {
  test.skip(shots === undefined, "only for GIFT_SHOTS_DIR");
  test.setTimeout(120_000);
  const ids = Object.keys(GIFT_PRICES) as GiftId[];
  const inBrowser = async (size: Size, language: string, reducedMotion: "reduce" | "no-preference", take: (page: Page) => Promise<void>): Promise<void> => {
    const context = await browser.newContext({ viewport: size, reducedMotion });
    const page = await context.newPage();
    await speak(page, language);
    await take(page);
    await context.close();
  };
  for (const size of SIZES) {
    for (const language of ["en", "lv"]) {
      await inBrowser(size, language, "reduce", async (page) => {
        await openDomino(page);
        // Rich enough to be asked: the window reads the balance again as it opens.
        const me = { user: { id: "e2e", publicKey: "x", username: "Marta", avatar: "avatar-01" }, stats: null, rankBadge: null, balance: 174_978 };
        await page.route((url) => url.pathname === "/auth/me", (route) => route.fulfill({ headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, json: me }));
        await openGifts(page);
        await pick(page, "gift.champagne");
        await shoot(page, `picked-${language}`, size);
        await send(page).click();
        await shoot(page, `confirm-${language}`, size);
        await page.keyboard.press("Escape");
        await page.locator('.openPlayer[aria-label*="Cids"]').filter({ visible: true }).first().click();
        await shoot(page, `card-${language}`, size);
      });
      await inBrowser(size, language, "reduce", async (page) => {
        // To the left a bot, and a guest across the table.
        await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "e2e"));
        await openRoomTable(page, { done: 0, trick: [[6, 4]], first: 1, hand: [[6, 5]], turn: 2 }, [], {}, [{}, { isAI: true }, { avatar: undefined }, {}]);
        for (const [nth, name] of ["bot", "guest"].entries()) {
          await page.locator(".openPlayer").filter({ visible: true }).nth(nth).click();
          await shoot(page, `${name}-${language}`, size);
          await page.keyboard.press("Escape");
          await expect(page.getByRole("dialog")).toHaveCount(0);
        }
      });
    }
  }
  for (const size of [SIZES[0]!, SIZES[3]!]) {
    await inBrowser(size, "en", "reduce", async (page) => {
      for (let from = 0; from < 16; from += 4) {
        await openDomino(page, Object.fromEntries(ids.slice(from, from + 4).map((giftId, seat) => [seat, { giftId, count: 1 }])));
        await shoot(page, `sixteen-${from}`, size);
      }
    });
    await inBrowser(size, "en", "no-preference", async (page) => {
      const table = await openDomino(page);
      // The gift stays on its way for as long as it takes to look at it.
      await page.evaluate(() => {
        const plain = window.setTimeout.bind(window);
        window.setTimeout = ((run: () => void, ms?: number) => plain(run, ms === 1_000 ? 20_000 : ms)) as typeof window.setTimeout;
      });
      table.give(1, 3, "gift.champagne");
      await page.locator(".giftFlight").waitFor();
      for (const at of [80, 300, 450, 650, 820]) {
        await page.evaluate((time) => {
          for (const each of document.querySelector(".giftFlight")!.getAnimations({ subtree: true })) {
            each.pause();
            each.currentTime = time;
          }
        }, at);
        await page.screenshot({ path: `${shots}/flight-${at}-${size.width}.png` });
      }
    });
  }
});
