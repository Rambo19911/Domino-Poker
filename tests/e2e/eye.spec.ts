import { expect, type Page } from "@playwright/test";

import { beforeBidOf, dealt, MATE, OPENER, opens, OWNER, played, playsAny, STRANGER, threeOpen, untilTurnOf } from "../../apps/web/test/eye/games";
import { CUP_RUN, CUP_RUN_NOTE } from "./cup-mocks";
import { backs, jewel, openBots, openCup, openRoom, playsUntil, pressBack, startBots, takeUp, type Looks } from "./eye-tables";
import { pressUntil } from "./press-until";
import { test } from "./strong-computer";

// A tile is opened with Crystal Eye, as a browser draws it: that the button, the backs and the tile have a place on every
// screen and can be pressed there, by the keyboard too, and that the light comes and goes. Who sees what of it, and what a
// press may do, is held by apps/web/test/eye. The Weekly Cup's part runs with CUP_E2E=1.

const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 390, height: 844 }
] as const;
/** Their team has the Eye: what it is drawn with is at hand on every page of the table. */
const LOOKS: Looks = { [OPENER]: { crest: { code: "3-7-12-4-11-2-v1", setting: 20 } }, [OWNER]: { back: "back.crimson-deco" } };
const TABLES = [
  { where: "in a room", open: openRoom, isRun: true },
  { where: "in the cup", open: openCup, isRun: CUP_RUN }
] as const;

test.use({ locale: "en-GB", contextOptions: { reducedMotion: "no-preference" }, serviceWorkers: "block" });

/** Every pair of opened tile and something else of the table that lie over each other, and each that is not wholly on the screen. */
const lieBadly = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((one) => one.checkVisibility());
    const tiles = all(".eyedTile:not(.eyedOwn)");
    const others = all(".hiddenTile, .revealedTile, .humanTileButton, .mpmHandTile, .playerProfileWrap, .mpmProfileWrap, .mpmBadge, .statsLine, .mpmSummary, .infoPanel, .bidDialog").filter((one) => one.closest(".eyedTile") === null || tiles.includes(one));
    const name = (one: HTMLElement) => one.dataset.eyed ?? one.className;
    return tiles.flatMap((tile) => {
      const at = tile.getBoundingClientRect();
      const isOff = at.left < 0 || at.top < 0 || at.right > innerWidth || at.bottom > innerHeight;
      const over = others.filter((other) => {
        const its = other.getBoundingClientRect();
        return other !== tile && Math.min(at.right, its.right) - Math.max(at.left, its.left) > 1 && Math.min(at.bottom, its.bottom) - Math.max(at.top, its.top) > 1;
      });
      return [...(isOff ? [`${name(tile)} is not on the screen`] : []), ...over.map((other) => `${name(tile)} lies over ${name(other)}`)];
    });
  });

/** The button of the Sage, which nobody has at the cup. */
const sage = (page: Page) => page.locator(".hintButton, .mpmHintButton");

/** What the button of the Eye lies over, as far as something of it is drawn there. */
const underJewel = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const at = document.querySelector(".eyeBase > *")!.getBoundingClientRect();
    const others = [...document.querySelectorAll<HTMLElement>(".statsLine, .seatSigns > *, .humanTileButton, .mpmHandTile, .playerProfileWrap, .mpmProfileWrap, .mpmBadge, .infoPanel, .mpmSummary, button:not(.eyeButton, .eyeTouch, .openPlayer)")];
    const isOff = at.left < 0 || at.right > innerWidth || at.bottom > innerHeight;
    const over = others.filter((one) => {
      const its = one.getBoundingClientRect();
      return one.checkVisibility() && Math.min(at.right, its.right) - Math.max(at.left, its.left) > 0.5 && Math.min(at.bottom, its.bottom) - Math.max(at.top, its.top) > 0.5;
    });
    return [...(isOff ? ["it is not on the screen"] : []), ...over.map(({ className }) => className)];
  });

const moves = (page: Page) => page.addInitScript(() => void ((window as { __atmosphere?: string }).__atmosphere = "on"));

const start = untilTurnOf(OPENER, dealt());
/** Their own bid is asked for: the best time to look. */
const bidding = beforeBidOf(OPENER);
/** They are the dealer as well, and the clock of their turn runs: all that can stand beside their avatar does. */
const dealing = untilTurnOf(OPENER, dealt({ dealer: OPENER }));

for (const { where, open, isRun } of TABLES) {
  test.describe(where, () => {
    test.skip(!isRun, CUP_RUN_NOTE);

    for (const { width, height } of SIZES) {
      test(`three opened tiles at one seat have room, at whichever side of the table: ${width}x${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        for (const seat of [OPENER, MATE, STRANGER, OWNER] as const) {
          await open(page, threeOpen(), seat, LOOKS);
          await expect(page.locator(".eyedTile")).toHaveCount(3);
          expect([seat, await lieBadly(page)]).toEqual([seat, []]);
        }
      });
    }

    for (const { width, height } of SIZES) {
      test(`the button is over nothing, and a press on it and on a back opens that one, also while the bid is asked for: ${width}x${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        for (const [state, side, back] of [[bidding, 1, 6], [bidding, 3, 0], [dealing, 2, 3]] as const) {
          const tell = await open(page, state, OPENER, LOOKS);
          if (where === "in a room") await expect(sage(page)).toBeVisible();
          expect(await underJewel(page)).toEqual([]);
          await pressBack(page, { side, back });
          await expect.poll(() => tell.asked.map(({ seat, back: nth }) => [seat, nth])).toEqual([[side, back]]);
          await expect(backs(page)).toHaveCount(0);
          tell(opens(state, back, side));
          await expect(page.locator(".eyedTile:not([data-opens]) .eyedFace")).toHaveCount(1);
          expect(await lieBadly(page)).toEqual([]);
        }
      });
    }

    test("the keyboard alone opens a tile before the bid, and is back in the window after it", async ({ page }) => {
      const tell = await open(page, bidding, OPENER, LOOKS);
      const isAt = (what: string): Promise<boolean> => page.evaluate((selector) => document.activeElement?.matches(selector) ?? false, what);
      const goesTo = async (what: string): Promise<void> => {
        for (let step = 0; step < 40 && !(await isAt(what)); step += 1) await page.keyboard.press("Tab");
        expect(await isAt(what)).toBe(true);
      };
      await expect.poll(() => isAt(".bidDialog *")).toBe(true);
      await goesTo(".eyeButton");
      await page.keyboard.press("Enter");
      await expect.poll(() => isAt(".eyeTouch")).toBe(true);
      await page.keyboard.press("Escape");
      await expect(backs(page)).toHaveCount(0);
      expect([await isAt(".eyeButton"), await page.locator(".bidDialog").count()]).toEqual([true, 1]);

      await page.keyboard.press("Space");
      await expect.poll(() => isAt(".eyeTouch")).toBe(true);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await expect.poll(() => tell.asked.map(({ seat, back }) => [seat, back])).toEqual([[1, 2]]);
      tell(opens(bidding, 2, 1));
      await expect(page.locator(".eyedTile:not([data-opens]) .eyedFace")).toHaveCount(1);
      // It is used, and the window holds the keyboard as it does without it.
      for (let step = 0; step < 12; step += 1) {
        await page.keyboard.press("Tab");
        expect(await isAt(".bidDialog *")).toBe(true);
      }
    });

    test("a turn that ends in the middle puts it away; pressed twice it asks once; a refusal is told and the button is there again", async ({ page }) => {
      const tell = await open(page, start, OPENER, LOOKS);
      await takeUp(page, 2);
      await expect(backs(page).first()).toBeVisible();
      tell(playsAny(start));
      await expect(backs(page)).toHaveCount(0);
      await expect(jewel(page)).toHaveAttribute("aria-disabled", "true");
      tell(start);
      await expect(jewel(page)).toHaveAttribute("aria-disabled", "false");
      expect(tell.asked).toHaveLength(0);

      await takeUp(page, 2);
      await backs(page).nth(9).dblclick();
      await expect.poll(() => tell.asked.length).toBe(1);
      await page.waitForTimeout(500);
      expect([tell.asked.length, await jewel(page).getAttribute("aria-disabled")]).toEqual([1, "true"]);
      tell.refuse("eye_no_such_back");
      await expect(page.locator(".toast")).toHaveText("This tile can no longer be opened.");
      await expect(jewel(page)).toHaveAttribute("aria-disabled", "false");
      await expect(page.locator(".humanTileButton")).toHaveCount(7);
    });

    test("who has no Eye has no button", async ({ page }) => {
      await open(page, start, OWNER, LOOKS);
      await expect(jewel(page)).toHaveCount(0);
    });

    test("the eye of light opens over the tile and is gone, and closes over it as it is played", async ({ page }) => {
      await moves(page);
      const lights = page.locator(".eyeOfLight");
      const [before, after] = played(start);

      const tellStranger = await open(page, start, STRANGER, LOOKS);
      tellStranger(before);
      await expect(lights).toHaveCount(1);
      await expect(page.locator(".eyeOfLight, .eyePool, [data-opens]")).toHaveCount(0);
      await expect(page.locator(".eyedTile .eyeSign")).toBeVisible();
      await expect(page.locator(".eyedTile :is(.dominoTile, .pip)")).toHaveCount(0);

      // The mate of who opened it looks through the tile, and no back is left behind the glass.
      const tellMate = await open(page, start, MATE, LOOKS);
      tellMate(before);
      await expect(lights).toHaveCount(1);
      await expect(lights).toHaveCount(0);
      await expect(page.locator(".eyedFace .dominoTile")).toBeVisible();
      await expect(page.locator(".eyedBack .hiddenTile")).toBeHidden();

      tellMate(after);
      await expect(page.locator(".eyeScene")).not.toHaveCount(0);
      await expect(page.locator(".eyeScene, .eyedTile")).toHaveCount(0);
    });
  });
}

for (const [where, at] of [["against bots", "plain"], ["at the Boss Arena", "arena"]] as const) {
  for (const { width, height } of SIZES) {
    test(`${where} an opened tile has room beside each of them, also while the bid is asked for: ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openBots(page, at);
      for (const seat of [1, 2, 3] as const) {
        // Loaded again, the page deals anew.
        if (seat > 1) await page.reload();
        await startBots(page, at);
        await expect(page.locator(".eyedTile")).toHaveCount(0);
        await expect(sage(page)).toBeVisible();
        expect(await underJewel(page)).toEqual([]);
        await pressBack(page, { side: seat, back: 2 });
        await expect(page.locator(".eyedTile:not([data-opens]) .eyedFace")).toHaveCount(1);
        expect([seat, await lieBadly(page)]).toEqual([seat, []]);
      }
    });
  }
}

for (const { width, height } of SIZES) {
  test(`in the Store it is tried on a table that is not real: ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await moves(page);
    await openBots(page, "plain");
    await pressUntil(page.locator(".lobbyStoreButton"), page.locator("#shop-tab-table"));
    await page.locator("#shop-tab-table").click();
    await page.locator("#shop-section-tab-eye").click();
    const isPhone = width < 500;
    if (isPhone) await page.locator('.shopCard[data-kind="eye"]').click();
    // The light round the backs at both sides needs room as well: the box cuts off what goes over its edge.
    const room = await page.locator(".eyeStage").evaluate((stage) => {
      const box = stage.closest(".shopPreview")!.getBoundingClientRect();
      const all = [...stage.querySelectorAll(".hiddenTile")].map((one) => one.getBoundingClientRect());
      return Math.min(...all.flatMap(({ left, right }) => [left - box.left, box.right - right])) / all[0]!.width;
    });
    expect(room, "a part of the width of a back").toBeGreaterThan(0.06);
    const opened = page.locator(".eyeStage .eyedTile .eyedFace");
    for (const again of [false, true]) {
      if (again) await page.locator(".shopSample button").click();
      await expect(opened).toHaveCount(0);
      // On a phone it is played by itself.
      if (!isPhone) {
        await expect(jewel(page)).toHaveAttribute("aria-disabled", "false");
        await jewel(page).click();
        await backs(page).nth(again ? 8 : 4).click();
      }
      await expect(opened).toHaveCount(1);
    }
  });
}

test("against bots the eye of light opens over the tile and is gone, and closes over it as the bot plays it", async ({ page }) => {
  test.setTimeout(150_000);
  await moves(page);
  await openBots(page, "plain");
  await startBots(page, "plain");
  const lights = page.locator(".eyeOfLight");
  const scene = page.locator(".eyeScene");
  await expect.poll(() => page.evaluate(() => performance.getEntriesByName(`${location.origin}/assets/teams/eye/eye.webp`).length)).toBeGreaterThan(0);
  await pressBack(page, { side: 1, back: 2 });
  await expect(lights).toHaveCount(1);
  await expect(lights).toHaveCount(0);
  await expect(page.locator(".eyedFace .dominoTile")).toBeVisible();
  await expect(page.locator(".eyedBack .hiddenTile")).toBeHidden();
  await playsUntil(page, async () => (await scene.count()) > 0);
  await expect(page.locator(".eyeScene, .eyedTile")).toHaveCount(0);
});
