import { expect, type Page } from "@playwright/test";

import { locales, type Locale } from "../../apps/web/lib/i18n";
import { teamMessagesOf, teamTexts } from "../../apps/web/lib/teams/texts";
import { outside, toJoin } from "../../apps/web/test/teams/answers";
import { LAPTOP, PHONE, playServer, type Visitor } from "./decor-parts";
import { overlapsOf } from "./lobby-parts";
import { pressUntil } from "./press-until";
import { test } from "./strong-computer";

// The presentation for who is in no team: that its words and pictures stand beside one another in every language, that it
// goes round by itself, and what is there where films are not shown. In the browser tests it stands still until it is told to move.

const FULL_HD = { width: 1920, height: 1080 };
const SMALL_PHONE = { width: 360, height: 640 };
const t = teamTexts("en");
const CODES = locales.map(({ code }) => code as Locale);
const linesOf = (code: Locale): readonly string[] => (["showCrest", "showBank", "showCrystal", "showBonuses", "showRank"] as const).flatMap((key) => teamMessagesOf(code)[key].split("|"));
/** The three languages with the longest lines. */
const LONGEST = [...CODES].sort((a, b) => Math.max(...linesOf(b).map((line) => line.length)) - Math.max(...linesOf(a).map((line) => line.length))).slice(0, 3);

/** How each scene comes, by which it is told from the one before it. */
const WAYS = ["fall", "depth", "whip", "rise", "whip"] as const;

/** The films the page has asked for. */
async function open(page: Page, { moves = false, ...visitor }: Visitor & { readonly moves?: boolean }): Promise<{ readonly films: readonly string[] }> {
  const films: string[] = [];
  page.on("request", (request) => {
    if (/\/teams\/films?\/.*\.avif$/u.test(request.url())) films.push(request.url());
  });
  if (moves) await page.addInitScript(() => void ((window as Window & { __atmosphere?: "on" }).__atmosphere = "on"));
  await playServer(page, visitor, () => [], { "/teams/mine": outside(), "/teams/list": { teams: [toJoin("Foxes"), toJoin("Owls")], isAnyTeam: true, joinAnotherFrom: null } });
  await page.goto("/#teams");
  await expect(on(page)).toHaveCount(1);
  return { films };
}

const on = (page: Page) => page.locator('.tmScene[data-stage="on"]');
const barsOf = (page: Page) => page.locator(".tmShowBars > button");
const picture = (page: Page) => on(page).locator("img");

/** What of the words of the scene that is seen lies over the things of its picture, is wider than its place, or reaches out of the show. */
const badly = (page: Page) =>
  on(page).evaluate(async (scene) => {
    const image = scene.querySelector("img")!;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.naturalWidth, height: image.naturalHeight });
    const pen = canvas.getContext("2d", { willReadFrequently: true })!;
    pen.drawImage(image, 0, 0);
    const [at, room] = [image.getBoundingClientRect(), scene.getBoundingClientRect()];
    const scale = image.naturalWidth / at.width;
    const lies = (box: DOMRect): boolean => {
      const [x, y] = [(box.x - at.x) * scale, (box.y - at.y) * scale];
      const { data } = pen.getImageData(x, y, Math.max(1, box.width * scale), Math.max(1, box.height * scale));
      return data.some((value, nth) => nth % 4 === 3 && value > 60);
    };
    const found: string[] = [];
    const words = [...scene.querySelectorAll<HTMLElement>(".tmTally, .tmSceneLines i, .tmSceneMore")].filter((part) => part.getClientRects().length > 0);
    for (const part of words) {
      const range = document.createRange();
      range.selectNodeContents(part);
      for (const box of range.getClientRects()) {
        if (lies(box)) found.push(`${part.textContent} lies over the picture`);
        if (box.left < room.left - 0.5 || box.right > room.right + 0.5 || box.top < room.top - 0.5 || box.bottom > room.bottom + 0.5) found.push(`${part.textContent} reaches out of the show`);
      }
      if (part.scrollWidth > part.clientWidth + 1) found.push(`${part.textContent} is cut`);
    }
    return [...new Set(found)];
  });

const PARTS = {
  "the head": ".tmHead h2",
  "the title": ".tmPresents > h3",
  "the number": '[data-stage="on"] .tmTally',
  "the large words": '[data-stage="on"] .tmSceneLines',
  "what they mean": '[data-stage="on"] .tmSceneMore',
  "the bars": ".tmShowBars",
  "what one has": ".tmSaved",
  "Create": ".tmFounding > .uiButton",
  "the teams": ".tmTeams"
};

for (const [size, codes] of [[LAPTOP, CODES], [FULL_HD, LONGEST], [{ width: 3840, height: 2160 }, LONGEST], [{ width: 1280, height: 640 }, LONGEST], [{ width: 1100, height: 768 }, LONGEST], [{ width: 900, height: 650 }, CODES], [PHONE, CODES], [SMALL_PHONE, CODES]] as const)
  test(`no word lies over a picture or another word, and none is cut, at ${size.width}x${size.height} (${codes.length === CODES.length ? "every language" : codes.join(", ")})`, async ({ page }) => {
    test.setTimeout(150_000);
    for (const language of codes) {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await open(page, { size, language });
      for (const nth of WAYS.keys()) {
        await pressBar(page, nth);
        expect.soft(await badly(page), `${language}, scene ${nth}`).toEqual([]);
        expect.soft(await overlapsOf(page, PARTS), `${language}, scene ${nth}`).toEqual([]);
      }
      await page.goto("about:blank");
    }
  });

/** Its scene is there afterwards, and no other. */
async function pressBar(page: Page, nth: number): Promise<void> {
  const way = WAYS[nth]!;
  await expect(async () => {
    await barsOf(page).nth(nth).click({ timeout: 1_000 });
    await expect(on(page)).toHaveAttribute("data-way", way, { timeout: 2_000 });
    await expect(page.locator(".tmScene")).toHaveCount(1, { timeout: 2_000 });
  }).toPass({ timeout: 25_000 });
}

test.describe("with less motion", () => {
  for (const size of [LAPTOP, PHONE])
    test(`the last pictures stand there with their words, one after another, and no film is asked for (${size.width}x${size.height})`, async ({ page }) => {
      const { films } = await open(page, { size, moves: true });
      for (const lines of [t("showCrest"), t("showBank"), t("showCrystal"), t("showBonuses"), t("showRank"), t("showCrest")]) {
        await expect(on(page).locator(".tmSceneLines")).toHaveText(lines.replace("|", " "), { timeout: 10_000 });
        await expect(picture(page)).toHaveAttribute("src", /-poster\.webp$/u);
      }
      expect(films).toEqual([]);
    });
});

test.describe("with motion", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("a phone asks for no film", async ({ page }) => {
    const { films } = await open(page, { size: PHONE, moves: true });
    await expect(on(page)).toHaveAttribute("data-way", "depth", { timeout: 10_000 });
    await expect(picture(page)).toHaveAttribute("src", /-poster\.webp$/u);
    expect(films).toEqual([]);
  });

  test("it goes round by itself, the numbers come to their end, and only what the graphics card moves is moved", async ({ page }) => {
    await open(page, { size: LAPTOP, moves: true });
    const moved = page.evaluate(async () => {
      const found = new Set<string>();
      const until = performance.now() + 21_000;
      while (performance.now() < until) {
        for (const animation of document.querySelector(".tmPresents")!.getAnimations({ subtree: true })) {
          const frames = (animation.effect as KeyframeEffect).getKeyframes();
          for (const frame of frames) for (const property of Object.keys(frame)) if (!["offset", "computedOffset", "easing", "composite"].includes(property)) found.add(property);
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return [...found].sort();
    });
    for (const [way, sum] of [["fall", "10 / 10"], ["depth", "25,000,000"], ["whip", "Level 30"], ["rise", "10"], ["whip", "# 1"], ["fall", "10 / 10"]] as const) {
      await expect(on(page)).toHaveAttribute("data-way", way, { timeout: 10_000 });
      await expect(picture(page)).toHaveAttribute("src", /^blob:/u);
      await expect(on(page).locator(".tmTally")).toHaveText(sum, { timeout: 3_800 });
    }
    expect(await moved).toEqual(["opacity", "transform"]);
  });

  test("it stands while a window lies over it, and goes on when that is closed", async ({ page }) => {
    await open(page, { size: LAPTOP, moves: true });
    const dialog = page.getByRole("dialog");
    await pressUntil(page.locator(".tmCorner button").first(), dialog);
    await expect(picture(page)).toHaveAttribute("src", /-poster\.webp$/u);
    const way = await on(page).getAttribute("data-way");
    await page.waitForTimeout(5_000);
    await expect(on(page)).toHaveAttribute("data-way", way!);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(picture(page)).toHaveAttribute("src", /^blob:/u);
    await expect(on(page)).toHaveAttribute("data-way", way!);
  });

  for (const [how, answer] of [
    ["do not come", { status: 404 }],
    ["are no films", { contentType: "image/avif", body: "no picture" }],
    ["are on a line that gives nothing", null]
  ] as const)
    test(`the last pictures and the words are there when the films ${how}`, async ({ page }) => {
      await page.route(/\/teams\/films?\/.*\.avif$/u, (route) => (answer === null ? undefined : route.fulfill(answer)));
      await open(page, { size: LAPTOP, moves: true });
      for (const [way, lines] of [["fall", t("showCrest")], ["depth", t("showBank")], ["whip", t("showCrystal")], ["rise", t("showBonuses")], ["whip", t("showRank")], ["fall", t("showCrest")]] as const) {
        await expect(on(page)).toHaveAttribute("data-way", way, { timeout: 10_000 });
        await expect(on(page).locator(".tmSceneLines")).toBeVisible();
        await expect(on(page).locator(".tmSceneLines")).toHaveText(lines.replace("|", " "));
        await expect(picture(page)).toHaveAttribute("src", /-poster\.webp$/u);
        await expect.poll(() => picture(page).evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(1280);
        await expect(on(page)).not.toHaveAttribute("data-moves");
      }
    });
});
