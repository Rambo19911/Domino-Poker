import { test, type Page } from "@playwright/test";

import { CLASSIC_RUN } from "./classic-run";
import { CUP_RUN, mockCup, STATES } from "./cup-mocks";

// The raw pictures the site's public images are made from (`scripts/public-images.mjs`
// turns them into the files under `apps/web/public/images`): the game as it looks today,
// in the default theme and in English. Asserts nothing.
//
// Runs only when PUBLIC_SHOTS_DIR names the folder to write to, in a run with both the
// Weekly Cup and Classic Domino on (CUP_E2E=1 CLASSIC_E2E=1): the production site has
// both, and its lobby is the one the pictures show. Take them from a production build
// (`next build` + `next start` on the run's ports, which Playwright then reuses): a
// development server draws its own badge into the page.
//
// The server is played by `cup-mocks`, as in the cup's own specs: a Wednesday with
// registration open. The lobby and the tables are a signed-in player's (the mocks'
// "Marta"), as the first pictures were: the lobby then has its profile, and a table the
// player's face. The cup's own lobby is a guest's, who is whom the public page speaks to.
// Each picture is taken at the viewport its file has had since the first one, so a new
// picture has the old one's shape.

const dir = process.env.PUBLIC_SHOTS_DIR;

test.use({ timezoneId: "Europe/Riga", locale: "en-GB", contextOptions: { reducedMotion: "reduce" } });
test.skip(!CUP_RUN || !CLASSIC_RUN, "the public pictures show a lobby with the cup and Classic Domino: run with CUP_E2E=1 CLASSIC_E2E=1");
test.skip(dir === undefined, "set PUBLIC_SHOTS_DIR to take the pictures");

const LOBBY = { width: 1440, height: 971 } as const;
const BIDDING = { width: 1440, height: 791 } as const;
const TRICK = { width: 1440, height: 757 } as const;
/** The sharing images are cut from a table at their own shape, 1200×630. */
const SHARE = { width: 1200, height: 630 } as const;

/** Lets the page's entrance animations and lazy pictures finish before the shot. */
async function settle(page: Page): Promise<void> {
  await page.clock.runFor(2_000);
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))));
  await page.waitForTimeout(600);
}

async function lobby(page: Page, size: { readonly width: number; readonly height: number }, who: "guest" | "player" = "player"): Promise<void> {
  await page.setViewportSize(size);
  await mockCup(page, who === "guest" ? { view: { guest: true } } : STATES.notRegistered);
  await page.goto("/");
  await page.locator("[data-cup-branch]:visible").waitFor();
}

test("the lobby", async ({ page }) => {
  await lobby(page, LOBBY);
  await settle(page);
  await page.screenshot({ path: `${dir}/lobby.png` });
});

test("Domino Poker: bidding, then a trick under way", async ({ page }) => {
  await lobby(page, BIDDING);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const bid = page.getByRole("dialog", { name: /How many tricks/iu });
  await bid.waitFor();
  await settle(page);
  await page.screenshot({ path: `${dir}/bidding.png` });

  await page.setViewportSize(TRICK);
  await bid.getByRole("button", { name: "2", exact: true }).click();
  // Played on until it is the player's turn in a trick the three others have already played
  // to (the pictures' descriptions say "three played tiles"): the turn is the player's when
  // a tile of the hand can be played.
  const played = page.locator(".table .playedTileWithLabel");
  const number = page.getByRole("dialog", { name: /Select number/iu });
  const mine = page.locator('button[aria-label^="Play "]:not([disabled])').first();
  for (let step = 0; ; step += 1) {
    if (step > 2_000) throw new Error("no trick with three tiles down came to the player's turn");
    await page.clock.runFor(500);
    if (await number.isVisible()) await number.getByRole("button").first().click();
    else if (await mine.isVisible()) {
      if ((await played.count()) === 3) break;
      await mine.click();
    }
  }
  await settle(page);
  await page.screenshot({ path: `${dir}/trick.png` });

  await page.setViewportSize(SHARE);
  await settle(page);
  await page.screenshot({ path: `${dir}/trick-share.png` });
});

test("Classic Domino: a table against bots, some tiles down", async ({ page }) => {
  await lobby(page, TRICK);
  await page.goto("/#classic=public-pictures");
  const setup = page.getByRole("dialog", { name: "Classic Domino" });
  await setup.getByRole("button", { name: "Play", exact: true }).click();
  const table = page.locator("main.classicScreen:not([data-phone])");
  await table.waitFor();
  // A few turns, so the line on the table shows what the game is.
  for (let turn = 0; turn < 3; turn += 1) {
    await page.clock.runFor(20_000);
    const tile = table.locator(".classicHandTile:not([disabled])").first();
    if (await tile.isVisible()) await tile.click();
  }
  await page.clock.runFor(20_000);
  await settle(page);
  await page.screenshot({ path: `${dir}/classic-table.png` });

  await page.setViewportSize(SHARE);
  await settle(page);
  await page.screenshot({ path: `${dir}/classic-table-share.png` });
});

test("the Weekly Cup: its lobby as a guest finds it", async ({ page }) => {
  // Two columns wide: the sharing image has the cup's emblem beside them (`CUP_ARENA` in the script).
  await lobby(page, { width: 860, height: SHARE.height }, "guest");
  await page.locator("[data-cup-branch]:visible").click();
  await page.locator(".cupYou").waitFor();
  await settle(page);
  await page.screenshot({ path: `${dir}/cup-arena-share.png` });
});
