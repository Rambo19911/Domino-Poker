import { STORE_CATALOG } from "@domino-poker/shared";
import { expect, type Page } from "@playwright/test";
import { serverPort } from "./ports";
import { test } from "./strong-computer";

// The nameplates themselves: a name can be read on each of them whatever the theme, and
// the one that moves stands still for who asked for less motion. Where they stand at the
// tables and in the lists is in avatar-frames.spec.ts, and how they are sold in shop.spec.ts.

const PLATES = STORE_CATALOG.filter(({ kind }) => kind === "nameplate").map(({ id }) => id);
const THEMES = ["", ...STORE_CATALOG.filter(({ kind }) => kind === "theme").map(({ id }) => id.replace("theme.", ""))];
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
};

/** The lobby of an account whose name stands on `plate`. */
async function openLobby(page: Page, plate: string): Promise<void> {
  const look = { plate };
  const answers: Readonly<Record<string, unknown>> = {
    "/auth/me": { user: { id: "plates-e2e", publicKey: "x", username: "Long_Name_Of_20_Char", avatar: "avatar-01" }, stats: { wins: 3, losses: 1, gamesPlayed: 4 }, rankBadge: null, balance: 500, language: "en" },
    "/store/owned": { owned: [plate] },
    "/store/loadout": { loadout: look, public: look, saved: true }
  };
  await page.addInitScript(() => localStorage.setItem("domino-poker-auth-token", "plates-e2e-token"));
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const answer = answers[new URL(route.request().url()).pathname];
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      return route.fulfill({ status: answer === undefined ? 404 : 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answer ?? { error: "not_found" }) });
    }
  );
  await page.goto("/");
  const name = page.locator(".lobbyProfileName.plate");
  await expect(name).toBeVisible();
  // The name may be there a moment before the styles that give it its plate.
  await expect(name).not.toHaveCSS("background-image", "none");
}

/** The contrast of the name with the plate's nearest colour, in each theme. */
function contrasts(page: Page, themes: readonly string[]): Promise<number[]> {
  return page.locator(".lobbyProfileName.plate").evaluate((name, all) => {
    const light = (color: string): number => {
      const [r, g, b] = color.match(/[\d.]+/gu)!.slice(0, 3).map((part) => {
        const share = Number(part) / 255;
        return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return all.map((theme) => {
      document.documentElement.dataset.theme = theme;
      const { color, backgroundImage } = getComputedStyle(name);
      const words = light(color);
      return Math.min(...backgroundImage.match(/rgba?\([^)]+\)/gu)!.map(light).map((ground) => (Math.max(words, ground) + 0.05) / (Math.min(words, ground) + 0.05)));
    });
  }, themes);
}

for (const plate of PLATES) {
  test(`a name can be read on ${plate} in every theme`, async ({ page }) => {
    await openLobby(page, plate);
    for (const contrast of await contrasts(page, THEMES)) expect(contrast).toBeGreaterThanOrEqual(4.5);
  });
}

/** How much of the two lights that come over the plate's own is seen, now and a while later. */
async function lights(page: Page): Promise<[string[], string[]]> {
  const at = () => page.locator(".lobbyProfileName.plate").evaluate((name) => ["::before", "::after"].map((light) => getComputedStyle(name, light).opacity));
  const now = await at();
  await page.waitForTimeout(700);
  return [now, await at()];
}

test.describe("Aurora", () => {
  test("stands still for who asked for less motion", async ({ page }) => {
    await openLobby(page, "plate.aurora");
    const [now, later] = await lights(page);
    expect(later).toEqual(now);
  });

  test.describe("for everyone else", () => {
    test.use({ contextOptions: { reducedMotion: "no-preference" } });

    test("moves", async ({ page }) => {
      await openLobby(page, "plate.aurora");
      const [now, later] = await lights(page);
      expect(later).not.toEqual(now);
    });
  });
});
