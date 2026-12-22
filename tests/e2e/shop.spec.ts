import { expect, test, type Locator, type Page } from "@playwright/test";
import { serverPort } from "./ports";

// The store's window: a shop window on a computer, the whole screen on a phone. Its
// sizes, that nothing in it is cut off, and that the keyboard reaches and leaves it.
// The server is played by the test: it answers `/auth/me` and `/store/owned`.

const SIZES = [
  { width: 1920, height: 1080, window: { width: 1280, height: 900 } },
  { width: 1366, height: 768, window: { width: 1280, height: 691 } },
  { width: 390, height: 844, window: { width: 390, height: 844 } }
] as const;
const BALANCE = 12_345_678;
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
};

async function openStore(page: Page, size: (typeof SIZES)[number], language = "en"): Promise<Locator> {
  await page.setViewportSize({ width: size.width, height: size.height });
  await page.addInitScript(() => window.localStorage.setItem("domino-poker-auth-token", "shop-e2e-token"));
  await page.route(
    (url) => Number(url.port) === serverPort,
    (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const answer = ANSWERS[new URL(request.url()).pathname]?.(language);
      return route.fulfill({
        status: answer === undefined ? 404 : 200,
        headers: { ...CORS, "content-type": "application/json" },
        body: JSON.stringify(answer ?? { error: "not_found" })
      });
    }
  );
  await page.goto("/");
  await storeButton(page).click();
  const dialog = page.locator(".storeDialog");
  await expect(dialog).toBeVisible();
  // It grows a little as it comes in.
  await dialog.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  return dialog;
}

const ANSWERS: Record<string, ((language: string) => unknown) | undefined> = {
  "/auth/me": (language) => ({
    user: { id: "shop-e2e", username: "shopper", avatar: "avatar-01" },
    stats: { wins: 3, losses: 1, gamesPlayed: 4 },
    rankBadge: null,
    balance: BALANCE,
    language
  }),
  "/store/owned": () => ({ owned: [] })
};

const storeButton = (page: Page): Locator => page.locator(".lobbyStoreButton");

/** What reaches past the window's edge or is wider than the box it is written in. */
function cutOff(dialog: Locator): Promise<string[]> {
  return dialog.evaluate((element) => {
    const edge = element.getBoundingClientRect();
    return [...element.querySelectorAll<HTMLElement>("h2, button, img, span, p")].flatMap((part) => {
      // The card's other side is turned away, and what is for a screen reader alone is not drawn.
      if (part.closest('[aria-hidden="true"]') !== null && part.tagName !== "IMG") return [];
      const box = part.getBoundingClientRect();
      const outside = box.left < edge.left - 1 || box.right > edge.right + 1 || box.top < edge.top - 1 || box.bottom > edge.bottom + 1;
      const clipped = part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).overflowX !== "visible";
      return outside || clipped ? [`${part.tagName}.${part.className}`] : [];
    });
  });
}

for (const size of SIZES) {
  test.describe(`the store at ${size.width}x${size.height}`, () => {
    for (const language of ["en", "lv"]) {
      test(`has its size, its balance and nothing cut off (${language})`, async ({ page }) => {
        const dialog = await openStore(page, size, language);
        const box = await dialog.evaluate((element) => {
          const { left, top, width, height } = element.getBoundingClientRect();
          return { left, top, width, height };
        });
        expect(box.width).toBeCloseTo(size.window.width, 0);
        expect(Math.abs(box.height - size.window.height)).toBeLessThanOrEqual(1);
        expect(box.left).toBeCloseTo((size.width - box.width) / 2, 0);
        expect(box.top).toBeCloseTo((size.height - box.height) / 2, 0);

        await expect(dialog.locator(".coinBalance")).toBeInViewport({ ratio: 1 });
        await expect(dialog.locator(".coinBalance")).toHaveAttribute("aria-label", new RegExp(`${BALANCE}$`, "u"));
        await expect(dialog.getByRole("tab")).toHaveText([language === "lv" ? "Padomnieks" : "Advisor"]);
        await expect(dialog.locator(".storePriceButton")).toBeInViewport({ ratio: 1 });
        const card = await dialog.locator(".storeCard").evaluate((element) => element.getBoundingClientRect().width);
        expect(card).toBeGreaterThanOrEqual(159);
        expect(card).toBeLessThanOrEqual(221);
        expect(await cutOff(dialog)).toEqual([]);
        expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      });
    }

    test("takes the focus, keeps it, and gives it back on Escape", async ({ page }) => {
      const dialog = await openStore(page, size);
      const close = dialog.getByRole("button", { name: "Close" });
      await expect(close).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(dialog.getByRole("tab", { name: "Advisor" })).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Shift+Tab");
      await expect(dialog.locator(".storeCard :focus")).toHaveCount(1);
      await page.keyboard.press("Tab");
      await expect(close).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(storeButton(page)).toBeFocused();
    });
  });
}
