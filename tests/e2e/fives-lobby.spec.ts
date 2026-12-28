import { expect, test, type Page } from "@playwright/test";

import { CUP_RUN, mockCup, STATES } from "./cup-mocks";
import { FIVES_RUN, FIVES_RUN_NOTE } from "./fives-run";
import { overlapsOf } from "./lobby-parts";
import { newcomer } from "./newcomer";
import { serverOrigin } from "./ports";

// All Fives as the third game of the lobby's coin: three presses go round the games, a
// wide window has a plate for each of the two games the coin does not show, a narrower one
// and a phone have one; the game keeps points of its own, and a match of it is set up and
// played from the wheel and from its address.

test.skip(!FIVES_RUN, FIVES_RUN_NOTE);

const SIZES = [
  { width: 1920, height: 1080, plates: 2 },
  { width: 1366, height: 768, plates: 2 },
  { width: 1340, height: 700, plates: 2 },
  { width: 1280, height: 720, plates: 1 },
  { width: 390, height: 844, plates: 1 },
  { width: 360, height: 640, plates: 1 }
] as const;
type Size = Pick<(typeof SIZES)[number], "width" | "height">;

const GAMES = [
  { id: "classic", name: "Classic Domino" },
  { id: "fives", name: "All Fives" },
  { id: "poker", name: "Domino Poker" }
] as const;

/** The part of the lobby drawn at this size: the wheel of a computer, or a phone's panel. */
const hubOf = (page: Page, { width }: Size) => page.locator(width <= 820 ? ".compactLobbyPanel" : ".modeWheel");

/** The fullest lobby: the cup's plate, where the run has the cup, and a signed-in player's profile. */
async function openLobby(page: Page, { width, height }: Size, address = "/"): Promise<void> {
  await page.setViewportSize({ width, height });
  await mockCup(page, STATES.registered);
  await page.goto(address);
  await expect(page.locator(".lobbyProfileAuthed")).toHaveCount(1);
  if (CUP_RUN) await expect(page.locator("[data-cup-branch]:visible")).toHaveCount(1);
}

for (const size of SIZES) {
  test(`three presses go round the games at ${size.width}x${size.height}, and nothing lies over anything`, async ({ page }) => {
    await openLobby(page, size);
    const hub = hubOf(page, size);
    const coin = hub.locator(".gameCoin");
    const plates = hub.locator(".gameBranch:visible");
    await expect(coin).toHaveAttribute("data-game", "poker");
    for (const [press, { id, name }] of GAMES.entries()) {
      await plates.first().click();
      await expect(coin).toHaveAttribute("data-game", id);
      // The other two in the coin's order, the next one first; one plate has the next one alone.
      const others = [1, 2].map((step) => `Switch game to ${GAMES[(press + step) % GAMES.length]!.name}`);
      await expect(plates).toHaveCount(size.plates);
      for (const [index, other] of others.slice(0, size.plates).entries()) await expect(plates.nth(index)).toHaveAccessibleName(other);
      await expect.poll(() => overlapsOf(page), { message: name }).toEqual([]);
      for (const plate of await plates.all()) {
        const box = (await plate.boundingBox())!;
        expect(box.x >= 0 && box.x + box.width <= size.width && box.y >= 0, `${name}: the plates are on the screen`).toBe(true);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: scrolls sideways`).toBe(0);
    }
  });
}

/** Spanish has the widest words under the profile's numbers, and only these windows are narrow enough for them to reach the lower plate. */
for (const size of [SIZES[1], SIZES[2]]) {
  test(`the profile's numbers leave the lower plate its place in Spanish at ${size.width}x${size.height}`, async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem("domino-poker-locale", "es"));
    await openLobby(page, size);
    const hub = hubOf(page, size);
    await expect(page.locator(".lobbyProfileStats").first()).toContainText("Porcentaje de victorias");
    for (const { id, name } of GAMES) {
      await hub.locator(".gameBranch:visible").first().click();
      await expect(hub.locator(".gameCoin")).toHaveAttribute("data-game", id);
      await expect(hub.locator(".gameBranch:visible")).toHaveCount(size.plates);
      await expect.poll(() => overlapsOf(page), { message: name }).toEqual([]);
    }
  });
}

test("the lower plate leads straight to the game it shows, and only the plate pointed at lights up", async ({ page }) => {
  await openLobby(page, SIZES[1]);
  const hub = hubOf(page, SIZES[1]);
  const lower = hub.getByRole("button", { name: "Switch game to All Fives" });
  const fills = () => hub.locator(".gameBranchArt").evaluateAll((arts) => arts.map((art) => getComputedStyle(art.querySelector("[data-size=narrow] .gamePlate")!).fill));
  const [upperAtRest, lowerAtRest] = await fills();
  await lower.hover();
  await expect.poll(async () => (await fills())[1]).not.toBe(lowerAtRest);
  expect((await fills())[0]).toBe(upperAtRest);
  await lower.click();
  await expect(hub.locator(".gameCoin")).toHaveAttribute("data-game", "fives");
});

for (const size of [SIZES[1], SIZES[4]]) {
  test(`a match of All Fives is set up and dealt to its own points at ${size.width}x${size.height}`, async ({ page }) => {
    await openLobby(page, size);
    const hub = hubOf(page, size);
    const coin = hub.locator(".gameCoin");
    const points = hub.getByRole("slider", { name: "Points" });
    const pointsShown = hub.locator(".roundArcValue, .compactRoundHeader output");
    await hub.getByRole("button", { name: "Switch game to Classic Domino" }).click();
    await expect(points).toBeVisible();
    await expect(pointsShown).toHaveText("100");
    await hub.getByRole("button", { name: "Switch game to All Fives" }).click();
    await expect(pointsShown).toHaveText("150");
    await hub.getByRole("button", { name: "More points" }).click();
    await expect(pointsShown).toHaveText("200");

    await hub.locator(".singleModeControls .playButton, .compactPlayButton").click();
    await expect(page).toHaveURL(/#fives$/u);
    const setup = page.getByRole("dialog", { name: "All Fives" });
    await expect(setup.getByRole("button", { name: "200", exact: true })).toHaveAttribute("aria-pressed", "true");
    // Closing it leaves the coin where it was. It hears the key from the moment it takes the focus.
    await expect(setup.locator(":focus")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(setup).toHaveCount(0);
    await expect(page).not.toHaveURL(/#/u);
    await expect(coin).toHaveAttribute("data-game", "fives");
    await hub.locator(".singleModeControls .playButton, .compactPlayButton").click();
    await setup.getByRole("button", { name: "Play", exact: true }).click();
    const table = page.getByRole("main", { name: "All Fives table" });
    await expect(table.locator(".classicHandTile").nth(5)).toBeVisible();
    await expect(table.getByText("first to 200", { exact: true })).toHaveCount(1);
    await page.goBack();
    await expect(coin).toHaveAttribute("data-game", "fives");
    await expect(pointsShown).toHaveText("200");

    // Classic Domino's points are as they were.
    await hub.getByRole("button", { name: "Switch game to Domino Poker" }).first().click();
    await hub.getByRole("button", { name: "Switch game to Classic Domino" }).first().click();
    await expect(pointsShown).toHaveText("100");
  });
}

test("its address opens the setup over any game, and closing it leaves the coin on All Fives", async ({ page }) => {
  await openLobby(page, SIZES[1], "/#fives=e2e");
  const setup = page.getByRole("dialog", { name: "All Fives" });
  await expect(setup.getByRole("button", { name: "150", exact: true })).toHaveAttribute("aria-pressed", "true");
  await setup.getByRole("button", { name: "Cancel" }).click();
  await expect(setup).toHaveCount(0);
  await expect(page).not.toHaveURL(/#/u);
  await expect(page.locator(".modeWheel .gameCoin")).toHaveAttribute("data-game", "fives");
});

test("the server deals a signed-in player's match of All Fives", async ({ page, request }) => {
  test.skip(process.env.E2E_DATABASE_URL === undefined, "the server's Classic needs PostgreSQL: E2E_DATABASE_URL");
  const username = `fives${Date.now().toString(36)}`;
  const registered = await request.post(`${serverOrigin}/auth/register`, { headers: newcomer(), data: { email: `${username}@example.com`, username, password: "fives-e2e-pass-1" } });
  expect(registered.ok()).toBe(true);
  const { token } = (await registered.json()) as { token: string };
  await page.addInitScript((mine) => window.localStorage.setItem("domino-poker-auth-token", mine), token);
  await page.goto("/#fives");
  await expect(page.locator(".lobbyProfileAuthed")).toHaveCount(1);
  const dealt = page.waitForResponse("**/classic/solo/start");
  await page.getByRole("dialog", { name: "All Fives" }).getByRole("button", { name: "Play", exact: true }).click();
  const answer = await dealt;
  expect(answer.request().postDataJSON()).toEqual({ rules: "fives", target: 150, level: "normal" });
  expect(answer.status()).toBe(200);
  await expect(page.getByRole("main", { name: "All Fives table" })).toBeVisible();
});
