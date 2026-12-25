import { expect, type Page } from "@playwright/test";

import { OWNERS, openFrom, playServer } from "./decor-parts";
import { test } from "./strong-computer";

// The icons of the lobby's top bar. A picture that moves inside its own file (an SVG with
// `@keyframes` or `<animate>`) has the page work in every frame, and the page then works out the
// styles of all that moves on it again: with leaves falling, half of all it does. It is so with
// `opacity: 0` too, not with `visibility: hidden`. So an icon moves by CSS, or only under the pointer.

test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: "no-preference" }));

/** The lobby of an account, once all the buttons of its bar are there: the later ones move the others along. */
async function visit(page: Page): Promise<void> {
  await playServer(page, { size: OWNERS }, () => []);
  await page.goto("/");
  await expect(page.locator(".lobbySlotsButton")).toBeVisible();
}

/** The addresses of all the SVG files that are drawn on the screen now, seen or not. */
const drawnFiles = (page: Page): Promise<readonly string[]> =>
  page.evaluate(() => {
    const files = [...document.querySelectorAll("body *")].flatMap((element) => {
      if (element.getClientRects().length === 0) return [];
      const styles = [undefined, "::before", "::after"].map((part) => getComputedStyle(element, part)).filter(({ visibility, content }) => visibility === "visible" && content !== "none");
      const inStyles = styles.flatMap(({ backgroundImage, maskImage, borderImageSource, content }) => [...[backgroundImage, maskImage, borderImageSource, content].join(" ").matchAll(/url\("([^"]+)"\)/gu)].map(([, url]) => url!));
      return element instanceof HTMLImageElement && getComputedStyle(element).visibility === "visible" ? [...inStyles, element.currentSrc] : inStyles;
    });
    return [...new Set(files)].filter((url) => /\.svg(\?|#|$)|^data:image\/svg/u.test(url));
  });

/** Of these, the ones that move by themselves. */
const movingOf = (page: Page, files: readonly string[]): Promise<readonly string[]> =>
  page.evaluate(async (urls) => {
    const moving = await Promise.all(urls.map(async (url) => /@keyframes|<animate|<set[\s>]/u.test(await (await fetch(url)).text())));
    return urls.filter((_, nth) => moving[nth]).map((url) => new URL(url).pathname);
  }, files);

test("no picture in the lobby but the background moves inside its own file", async ({ page }) => {
  await visit(page);
  const files = await drawnFiles(page);
  expect(files.join(" ")).toContain("lucky777.svg");
  expect(await movingOf(page, files.filter((url) => !url.includes("/assets/backgrounds/")))).toEqual([]);
});

for (const [button, name] of [[".lobbyHelpButton", "helpAssetIcon"], [".lobbyNewsButton", "whatsNewIcon"]] as const) {
  test(`${name}: its moving twin is there under the pointer and for the keyboard, and fades both ways`, async ({ page }) => {
    await visit(page);
    const still = page.locator(`${button} .${name}Frame.static`);
    const twin = page.locator(`${button} .${name}Frame.animated`);
    await expect(twin).toBeHidden();
    await expect(still).toHaveCSS("opacity", "1");

    await page.locator(button).hover();
    await expect(twin).toBeVisible();
    await expect(twin).toHaveCSS("opacity", "1");
    await expect(still).toHaveCSS("opacity", "0");

    // Held in the middle of its way out it is still seen.
    await twin.evaluate((element) => element.addEventListener("transitionrun", () => element.getAnimations().forEach((animation) => { animation.pause(); animation.currentTime = 80; })));
    await page.mouse.move(5, 500);
    await expect.poll(() => twin.evaluate((element) => Number(getComputedStyle(element).opacity))).toBeLessThan(1);
    expect(await twin.evaluate((element) => [Number(getComputedStyle(element).opacity) > 0, getComputedStyle(element).visibility])).toEqual([true, "visible"]);
    await twin.evaluate((element) => element.getAnimations().forEach((animation) => animation.finish()));
    await expect(twin).toBeHidden();

    await page.keyboard.press("Tab");
    await page.locator(button).focus();
    await expect(twin).toBeVisible();
  });
}

test("the moving twin is there in the title of the rules", async ({ page }) => {
  await playServer(page, { size: OWNERS }, () => []);
  await openFrom(page, ".lobbyHelpButton", ".rulesDialog");
  await page.mouse.move(5, 500);
  await expect(page.locator(".rulesDialog h2 .helpAssetIconFrame.animated")).toBeVisible();
});

test("an icon goes at once with the bar it is in", async ({ page }) => {
  await visit(page);
  const seen = await page.locator(".lobbyTopBar").evaluate((bar) => {
    (bar as HTMLElement).style.visibility = "hidden";
    return [...bar.querySelectorAll(".helpAssetIconFrame, .whatsNewIconFrame, .slotsAssetIcon")].filter((frame) => getComputedStyle(frame).visibility === "visible").length;
  });
  expect(seen).toBe(0);
});

test.describe("the slots icon", () => {
  const PIECES = ".lobbySlotsButton .slotsAssetPiece";
  /** The names of all that changes on the pieces. */
  const motions = (page: Page): Promise<readonly string[]> =>
    page.locator(PIECES).evaluateAll((pieces) =>
      pieces.map((piece) => piece.getAnimations().map((animation) => (animation.effect as KeyframeEffect).getKeyframes().flatMap((frame) => Object.keys(frame).filter((key) => !["offset", "computedOffset", "easing", "composite"].includes(key))))).flat(2)
    );
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => void Object.assign(window, { __atmosphere: "on" }));
    await visit(page);
    await expect(page.locator(PIECES)).toHaveCount(6);
  });

  test("each piece hops in a time of its own, and nothing but its place changes", async ({ page }) => {
    expect(new Set(await motions(page))).toEqual(new Set(["transform"]));
    // All held at one moment: each is somewhere else, none lower than where it rests and none out of the button.
    const heights = await page.locator(PIECES).evaluateAll((pieces) => {
      for (const animation of pieces.flatMap((piece) => piece.getAnimations())) { animation.pause(); animation.currentTime = 0; }
      return pieces.map((piece) => new DOMMatrix(getComputedStyle(piece).transform).f);
    });
    expect(new Set(heights.map((height) => height.toFixed(2))).size).toBe(6);
    expect(Math.max(...heights)).toBeLessThanOrEqual(0);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(-3.6);
  });

  test("it stands still with less motion, and on a spared computer", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => motions(page)).toEqual([]);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect.poll(() => motions(page)).not.toEqual([]);
    await page.evaluate(() => { document.documentElement.dataset.themeMotion = "static"; });
    expect(await motions(page)).toEqual([]);
  });
});
