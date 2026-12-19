import { test, type Page } from "@playwright/test";

import { CUP_RUN, CUP_RUN_NOTE, mockCup, STATES, type StateName } from "./cup-mocks";

// Pictures of the Weekly Cup for a person to look at: every state of the layer on
// a desktop and on a phone, and the lobby with the cup's branch in every theme.
// Runs only in the cup's own run (CUP_E2E=1) and when CUP_SHOTS_DIR names the
// folder to write to; asserts nothing.

const dir = process.env.CUP_SHOTS_DIR;
const only = process.env.CUP_SHOTS_ONLY;
const SIZES = [
  { name: "desktop", width: 1280, height: 720 },
  { name: "phone", width: 390, height: 844 }
] as const;
const THEMES = ["default", "bubbles", "twilight", "rain", "pop-out", "confetti", "luminous"] as const;

test.use({ timezoneId: "Europe/Riga", locale: "en-GB", contextOptions: { reducedMotion: "reduce" } });
test.skip(!CUP_RUN, CUP_RUN_NOTE);
test.skip(dir === undefined, "set CUP_SHOTS_DIR to take the pictures");

// The layer is opened the way a player opens it: by the branch on the wheel.
async function open(page: Page, state: StateName, size: (typeof SIZES)[number], where: "arena" | "lobby" = "arena"): Promise<void> {
  await page.setViewportSize({ width: size.width, height: size.height });
  await mockCup(page, STATES[state]);
  await page.goto("/");
  await page.locator("[data-cup-branch]:visible").waitFor();
  if (where === "arena") {
    await page.locator("[data-cup-branch]:visible").click();
    await page.locator(".cupYou").waitFor();
  }
  await page.waitForTimeout(500);
}

for (const size of SIZES) {
  for (const state of Object.keys(STATES) as StateName[]) {
    test(`${size.name} ${state}`, async ({ page }) => {
      test.skip(only !== undefined && !`${size.name} ${state}`.includes(only));
      await open(page, state, size);
      if (state === "afterFinal" || state === "afterCancelled") {
        // On a phone the last cup is further down the page: bring it into the picture.
        await page.locator(".cupLast").scrollIntoViewIfNeeded();
        await page.waitForTimeout(200);
      }
      await page.screenshot({ path: `${dir}/${size.name}-${state}.png` });
    });
  }

  test(`${size.name} rules`, async ({ page }) => {
    test.skip(only !== undefined && !`${size.name} rules`.includes(only));
    await open(page, "registered", size);
    await page.getByRole("tab", { name: "Rules" }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/${size.name}-rules.png` });
  });

  test(`${size.name} extra states`, async ({ page }) => {
    test.skip(only !== undefined && !`${size.name} extra`.includes(only));
    await page.setViewportSize({ width: size.width, height: size.height });

    // Waiting for the cup, then a server that does not answer at all.
    const world = await mockCup(page, STATES.registered);
    world.viewDelayMs = 2_500;
    await page.goto("/#cup");
    await page.locator(".cupSkeleton").waitFor();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/${size.name}-loading.png` });
    await page.locator(".cupYouWords b").waitFor();

    // The cup is shown, and then the connection goes.
    world.viewDelayMs = 0;
    world.down = "offline";
    await page.clock.runFor(31_000);
    await page.locator(".cupStale").waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/${size.name}-stale.png` });

    world.down = null;
    await page.locator(".cupStale").getByRole("button").click();
    await page.locator(".cupStale").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Withdraw" }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/${size.name}-confirm-withdraw.png` });
  });

  test(`${size.name} register question and failure`, async ({ page }) => {
    test.skip(only !== undefined && !`${size.name} extra`.includes(only));
    await open(page, "notRegistered", size);
    await page.getByRole("button", { name: "Register for 20,000" }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/${size.name}-confirm-register.png` });
  });

  test(`${size.name} cup that cannot be loaded`, async ({ page }) => {
    test.skip(only !== undefined && !`${size.name} extra`.includes(only));
    await page.setViewportSize({ width: size.width, height: size.height });
    const world = await mockCup(page, STATES.registered);
    world.down = "offline";
    await page.goto("/#cup");
    await page.locator(".cupLoadFailed").waitFor();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/${size.name}-load-failed.png` });
  });

  test(`${size.name} lobby`, async ({ page }) => {
    test.skip(only !== undefined && !`${size.name} lobby`.includes(only));
    await open(page, "registered", size, "lobby");
    await page.screenshot({ path: `${dir}/${size.name}-lobby.png` });
  });
}

// The lobby and the layer at the widths where the branch and the layer change shape.
for (const [width, height] of [[1920, 1080], [1000, 756], [850, 700], [820, 1180], [1280, 560], [320, 568]] as const) {
  const size = { name: `${width}x${height}`, width, height } as const;
  test(`size ${size.name}`, async ({ page }) => {
    test.skip(only !== undefined && !`size ${size.name}`.includes(only));
    await page.setViewportSize(size);
    await mockCup(page, STATES.checkInOpen);
    await page.goto("/");
    await page.locator("[data-cup-branch]:visible").waitFor();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${dir}/size-${size.name}-lobby.png` });
    await page.locator("[data-cup-branch]:visible").click();
    await page.locator(".cupYou").waitFor();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${dir}/size-${size.name}-arena.png` });
    if (width <= 1100) {
      // Here the third column is under the other two: the picture of the layer's foot.
      await page.locator(".cupKnow").scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${dir}/size-${size.name}-arena-foot.png` });
    }
  });
}

// Long words: the branch and the layer's header and bar in languages that need more room.
for (const language of ["lv", "de", "fi", "hu", "it", "pl", "fr", "uk", "lt"] as const) {
  for (const size of SIZES) {
    test(`language ${language} ${size.name}`, async ({ page }) => {
      test.skip(only !== undefined && !`language ${language} ${size.name}`.includes(only));
      await page.addInitScript((code) => window.localStorage.setItem("domino-poker-locale", code), language);
      await open(page, "checkInOpen", size, "lobby");
      await page.screenshot({ path: `${dir}/language-${language}-${size.name}-lobby.png` });
      await page.locator("[data-cup-branch]:visible").click();
      await page.locator(".cupYou").waitFor();
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${dir}/language-${language}-${size.name}-arena.png` });
    });
  }
}

for (const theme of THEMES) {
  for (const size of SIZES) {
    test(`theme ${theme} ${size.name}`, async ({ page }) => {
      test.skip(only !== undefined && !`theme ${theme} ${size.name}`.includes(only));
      await page.addInitScript((name) => window.localStorage.setItem("domino-poker-theme", name), theme);
      await open(page, "checkInOpen", size, "lobby");
      await page.screenshot({ path: `${dir}/theme-${theme}-${size.name}-lobby.png` });
      await page.locator("[data-cup-branch]:visible").click();
      await page.locator(".cupYou").waitFor();
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${dir}/theme-${theme}-${size.name}-arena.png` });
    });
  }
}
