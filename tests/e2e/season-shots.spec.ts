import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

import { PLACES } from "../../apps/web/lib/decor/places";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, STATES } from "./cup-mocks";
import { openFrom, playServer } from "./decor-parts";
import { FIVES_RUN, FIVES_RUN_NOTE } from "./fives-run";

// The two pictures a season's look is shown by in the Store (`themeArt` in lib/store/shopArt.ts): close views of the
// real game while it is worn, the podium in the cup's window and the near corner of an All Fives table. Asserts only
// that nobody's name, face or coins are in them.
//
// They are written to the season's own folder. Take them again when its decor, its dominoes or its scenes have changed:
//
//   CUP_E2E=1 SEASON_SHOTS=winter npx playwright test season-shots
//   CLASSIC_E2E=1 FIVES_E2E=1 SEASON_SHOTS=winter npx playwright test season-shots

const season = process.env.SEASON_SHOTS;
/** How many pieces the decor of each place has. */
const PIECES = Object.fromEntries(Object.entries(PLACES).map(([place, { pieces }]) => [place, pieces.length]));

const SCREEN = { width: 1920, height: 910 } as const;
/** Twice as sharp as the panel shows it. */
const SIZE = { width: 960, height: 468 } as const;
/** Whose it is: who sits at the table or looks at the cup, and what they have. */
const PERSONAL = ".cupYou, .cupSeat, .userAvatar, .playerProfileWrap, .lobbyProfile, .coinBalance";

// Taken at twice the size and made smaller: what is drawn is then as sharp as what is written.
test.use({ locale: "en-GB", viewport: SCREEN, deviceScaleFactor: 2, contextOptions: { reducedMotion: "reduce" }, serviceWorkers: "block" });
test.skip(season === undefined, "takes pictures: SEASON_SHOTS names the season");

/** Takes a part of the screen, as high as it is said and in the pictures' shape, in the season's look. */
async function take(page: Page, name: string, { x, y, height }: { readonly x: number; readonly y: number; readonly height: number }): Promise<void> {
  const clip = { x, y, height, width: (height * SIZE.width) / SIZE.height };
  // Drawn, not put on: a guest does not keep a look that is not theirs.
  await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), season!);
  // Its pieces come a moment after their place, and each of them is seen once its picture is there.
  await expect.poll(() => page.locator(".decor").evaluateAll((all, count) => all.length > 0 && all.every((place) => place.querySelectorAll(":scope > .decorPiece").length === count[place.getAttribute("data-place")!]), PIECES)).toBe(true);
  await expect(page.locator(`.decor:not([data-look="${season}"]), .decorPicture:not([data-ready]), .decorCorner:not([style*="opacity: 1"])`)).toHaveCount(0);
  await page.locator(".decor img").evaluateAll((all) => Promise.all((all as HTMLImageElement[]).map((picture) => picture.decode())));
  const persons = await page.locator(PERSONAL).evaluateAll(
    (all, part) => all.filter(({ textContent }) => textContent !== "You").map((one) => one.getBoundingClientRect()).filter((box) => box.width > 0 && box.right > part.x && box.left < part.x + part.width && box.bottom > part.y && box.top < part.y + part.height).length,
    clip
  );
  expect(persons, "of a person, in the picture").toBe(0);
  const shot = await page.screenshot({ clip, animations: "disabled", style: "nextjs-portal { display: none }" });
  await sharp(shot).resize(SIZE).avif({ quality: 48, effort: 9 }).toFile(join(import.meta.dirname, `../../apps/web/public/assets/seasons/${season}/${name}.avif`));
}

test("the podium in the cup's window", async ({ page }) => {
  test.skip(!CUP_RUN, CUP_RUN_NOTE);
  // So few that the way to the final has two stages: only then is the podium seen whole.
  await mockCup(page, { ...STATES.notRegistered, view: { ...STATES.notRegistered.view, entries: 9 } });
  await openFrom(page, "[data-cup-branch]:visible", ".cupYou");
  await expect(page.locator(".cupHead")).toHaveCSS("opacity", "1");
  const { x, width } = (await page.locator('.decor[data-place="cupPodium"]').boundingBox())!;
  // Without the words over it: they are of one language only, and the panel's low frame takes a tenth away at the top and at the bottom.
  await page.locator(".cupOverview h3, .cupOverview p, .cupOverview li, .cupOverview ol").evaluateAll((all) => all.forEach((words) => ((words as HTMLElement).style.visibility = "hidden")));
  // And without what hangs in the window's corner, which comes with the look: only its tip would be in the picture.
  await page.addStyleTag({ content: ".decorCorner { visibility: hidden }" });
  const height = 500;
  await take(page, "look-cup", { x: x + (width - (height * SIZE.width) / SIZE.height) / 2, y: 395, height });
});

test("the near corner of an All Fives table", async ({ page }) => {
  test.skip(!FIVES_RUN, FIVES_RUN_NOTE);
  test.setTimeout(60_000);
  await page.clock.install();
  await page.addInitScript(() => localStorage.setItem("domino-poker-fives-tutorial", "used"));
  await playServer(page, { size: SCREEN, guest: true }, () => []);
  // Its name decides the deal: always the same one.
  await page.goto("/#fives=season-pictures");
  await page.getByRole("dialog", { name: "All Fives" }).getByRole("button", { name: "Play", exact: true }).click();
  const tile = page.locator("main.classicScreen .classicHandTile:not([disabled])").first();
  const place = page.locator("main.classicScreen button.fivesSlot").first();
  // Until the line of tiles is long enough to be seen in the corner, and it is the player's turn.
  await expect(async () => {
    await page.clock.runFor(500);
    if (await place.isVisible()) await place.click({ timeout: 500 });
    const isTurn = await tile.isVisible();
    if (isTurn && (await page.locator("main.classicScreen .classicLine .classicTile").count()) >= 9) return;
    if (isTurn) await tile.click({ timeout: 500 });
    expect(false).toBe(true);
  }).toPass({ timeout: 50_000, intervals: [10] });
  await take(page, "look-table", { x: 0, y: SCREEN.height - SIZE.height, height: SIZE.height });
});
