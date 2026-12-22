import { test, type Page } from "@playwright/test";

import { CLASSIC_RUN } from "./classic-run";
import { CUP_RUN, mockCup, STATES } from "./cup-mocks";
import { countdown, mockUpdate, MP_ROOM, openAt, type Place } from "./update-mocks";

// Pictures of the update's banner for a person to look at: every kind of screen at
// every size. Runs only when UPDATE_SHOTS_DIR names the folder to write to; asserts
// nothing. UPDATE_SHOTS_LEFT is the time left in milliseconds (`none`: no banner).

const dir = process.env.UPDATE_SHOTS_DIR;
const only = process.env.UPDATE_SHOTS_ONLY;
const locale = process.env.UPDATE_SHOTS_LOCALE ?? "en";
const left = process.env.UPDATE_SHOTS_LEFT ?? "581000";
export const SIZES = [
  { width: 320, height: 568 },
  { width: 360, height: 800 },
  { width: 768, height: 1024 },
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 }
] as const;

test.skip(dir === undefined, "set UPDATE_SHOTS_DIR to take the pictures");

async function shoot(page: Page, name: string): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${dir}/${name}-${size.width}.png` });
  }
}

async function start(page: Page, place: Place): Promise<void> {
  const world = await mockUpdate(page, { place, signedIn: true, language: locale });
  if (left !== "none") world.status = countdown(world, Date.now(), Number(left));
  await openAt(page, place);
}

const named = (name: string, run: (page: Page) => Promise<void>): void => {
  test(name, async ({ page }) => {
    test.skip(only !== undefined && !name.includes(only));
    test.setTimeout(120_000);
    await run(page);
    await shoot(page, name);
  });
};

named("lobby", async (page) => {
  await start(page, "lobby");
  await page.locator(".lobbyProfileStat").first().waitFor();
});
const startSinglePlayer = async (page: Page): Promise<void> => {
  await start(page, "lobby");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("dialog", { name: /How many tricks/i }).waitFor();
};
named("sp-bid", startSinglePlayer);
named("sp-table", async (page) => {
  await startSinglePlayer(page);
  await page.getByRole("dialog").getByRole("button", { name: "2", exact: true }).click();
  await page.waitForTimeout(4000);
});
named("mp-lobby", async (page) => {
  await start(page, "lobby");
  await page.getByRole("button", { name: "Multiplayer", exact: true }).first().click();
  await page.locator(".mpLobby").waitFor();
});
named("mp-room", async (page) => {
  await start(page, "mp-room");
  await page.locator(".mpLobby").waitFor();
});
named("mp-table", async (page) => {
  await start(page, "mp-table");
  await page.locator(".gameShell").waitFor();
});
named("mp-room-lost", async (page) => {
  const world = await mockUpdate(page, { place: "mp-table", signedIn: true, language: locale });
  await openAt(page, "mp-table");
  await page.locator(".gameShell").waitFor();
  world.place = "lobby";
  world.tell({ type: "ROOM_LEFT", roomId: MP_ROOM, reason: "update" });
  await page.locator("#mp-room-lost-title").waitFor();
});
if (CLASSIC_RUN) {
  for (const place of ["classic-rooms", "classic-room", "classic-table"] as const) {
    named(place, async (page) => {
      await start(page, place);
      await page.waitForTimeout(1500);
    });
  }
}
if (CUP_RUN) {
  named("cup-lobby", async (page) => {
    await mockCup(page, STATES.registered);
    const world = await mockUpdate(page, { signedIn: true, over: "cup" });
    await page.goto("/");
    await page.locator("[data-cup-branch]:visible").click();
    await page.locator(".cupYou").waitFor();
    if (left !== "none") world.status = countdown(world, await page.evaluate(() => Date.now()), Number(left));
    await page.clock.runFor(60_000);
  });
}
