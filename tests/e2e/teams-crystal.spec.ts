import type { PublicKey, social } from "@domino-poker/shared";
import { expect, type Page } from "@playwright/test";

import type { Locale } from "../../apps/web/lib/i18n";
import { crystalPictures, LAMP_LIGHT, LAMPS } from "../../apps/web/lib/teams/crystalPictures";
import { teamTexts } from "../../apps/web/lib/teams/texts";
import { person } from "../../apps/web/test/teams/answers";
import { grown, matesOf } from "../../apps/web/test/teams/crystals";
import { LAPTOP, PHONE, playServer, type Size } from "./decor-parts";
import { overlapsOf } from "./lobby-parts";
import { pressUntil } from "./press-until";
import { mockSocial } from "./social-mocks";
import { test } from "./strong-computer";

// The crystal of a team in the browser: that it stands where the marble is with all that is said of it, that nothing is loaded
// which is not seen, and that it follows what others do. What is said when is in apps/web/test/teams/Crystal.test.tsx.

const FULL_HD = { width: 1920, height: 1080 };
const MARTA = "0123456789abcdef0123456789abcdef" as PublicKey;

/** The parts on the front of the marble, and what stands round them. */
const PARTS = {
  "the head": ".tmHead h2",
  "the way out": ".tmCorner",
  "the team": ".tmLists",
  "the chat": ".tmChat",
  "its level": ".tmFoot > h3",
  "the bar": ".tmFoot > .tmBar",
  "what the next level takes": ".tmFoot > .tmBar + p",
  "what else is to be known of it": ".tmFoot > .tmBar + p + p:not(.tmPlayed)",
  "the button": ".tmFoot > .uiButton",
  "who has played": ".tmFoot > .tmPlayed"
};
/** Those of the window to invest. */
const WINDOW_PARTS = {
  "the title": ".tmAmount h2",
  "the way out": ".tmAmount .uiIconButton",
  "its level": ".tmAmount strong",
  "the bar": ".tmAmount .tmToNext > .tmBar",
  "a line about it": ".tmAmount .tmToNext > p",
  "an amount": ".tmAmount .cupDonateAmounts button",
  "the field": ".tmAmount .uiFieldBox",
  "what one has, and keeps": ".tmSums > div",
  "that it stays": ".tmNote",
  "the button": ".tmGo > .uiButton"
};

const layer = (page: Page) => page.locator(".teamsLayer");

/** A team of ten with the longest words the crystal has, Marta in it. Eight of them have played today. */
const theirs = () => {
  const [leader, me, ...others] = matesOf(10, 8);
  return grown(19, 36_900_000, { members: [leader!, { ...me!, player: { ...person("Marta"), u: MARTA } }, ...others] });
};

/** Teams, opened by its address. `told`: what the server says; it may be changed later. */
async function openCrystal(page: Page, size: Size, mine: ReturnType<typeof grown>, language: Locale = "en"): Promise<Record<string, object>> {
  const told: Record<string, object> = { "/teams/mine": mine, "/teams/chat": { teamId: mine.teamId, lines: [], requests: [], readSeq: 0 } };
  await playServer(page, { size, language }, () => [], told);
  await page.route("**/auth/me", (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" },
      json: { user: { id: "u-marta", publicKey: MARTA, username: "Marta", avatar: "avatar-02" }, stats: { wins: 1, losses: 1, gamesPlayed: 2 }, rankBadge: null, balance: 888_888_888, language }
    })
  );
  await page.goto("/#teams");
  await expect(layer(page).locator("h2")).toHaveText(mine.name);
  if (size.width <= 820) await page.getByRole("tab", { name: teamTexts(language)("tabCrystal") }).click();
  await expect(page.locator(".tmCrystal > img")).toHaveJSProperty("complete", true);
  await layer(page).evaluate((whole) => Promise.all(whole.getAnimations({ subtree: true }).filter(({ timeline }) => timeline === document.timeline).map(({ finished }) => finished)));
  return told;
}

/** What reaches out of `whole`, or is wider than its own place. */
const outOf = (page: Page, whole: string): Promise<readonly string[]> =>
  page.locator(whole).evaluate((all) => {
    const { left, right } = all.getBoundingClientRect();
    return [...all.querySelectorAll<HTMLElement>("h2, h3, strong, p:not(.srOnly), button, dd, dt")]
      .filter((one) => ((box) => box.left < left - 0.5 || box.right > right + 0.5)(one.getBoundingClientRect()) || one.scrollWidth > one.clientWidth + 1)
      .map(({ textContent }) => textContent!);
  });

for (const [size, languages] of [[LAPTOP, ["de", "fi", "hu", "lv"]], [PHONE, ["de", "fi", "hu", "lv"]], [FULL_HD, ["de"]], [{ width: 1536, height: 864 }, ["hu"]], [{ width: 1280, height: 640 }, ["fi"]], [{ width: 900, height: 650 }, ["de"]], [{ width: 360, height: 640 }, ["hu"]]] as const)
  for (const language of languages)
    test(`has a place for every word at ${size.width}x${size.height} (${language})`, async ({ page }) => {
      const t = teamTexts(language);
      await openCrystal(page, size, theirs(), language);
      expect(await overlapsOf(page, PARTS)).toEqual([]);
      expect(await outOf(page, ".tmStage")).toEqual([]);
      if (size.width > 820) for (const part of [".tmFoot > h3", ".tmFoot > .uiButton", ".tmPlayed"]) await expect(page.locator(part)).toBeInViewport({ ratio: 1 });
      const [stage, foot] = [(await page.locator(".tmStage").boundingBox())!, (await page.locator(".tmFoot").boundingBox())!];
      expect(stage.y + stage.height - foot.y - foot.height, "nothing is cut off at its lower edge").toBeGreaterThan(3);

      const window = page.getByRole("dialog", { name: t("investTitle") });
      await pressUntil(page.getByRole("button", { name: t("invest"), exact: true }), window);
      await window.getByRole("button", { name: t("all"), exact: true }).click();
      expect(await overlapsOf(page, WINDOW_PARTS)).toEqual([]);
      expect(await outOf(page, ".tmAmount .dialogScroll")).toEqual([]);
      await expect(window).toBeInViewport({ ratio: 1 });
    });

for (const size of [LAPTOP, PHONE])
  test(`stands on the middle of the marble, and its lamps are lit where the pedestal has them, at ${size.width}x${size.height}`, async ({ page }) => {
    await openCrystal(page, size, theirs());
    const [hall, crystal] = [(await page.locator(".tmHall").boundingBox())!, (await page.locator(".tmCrystal").boundingBox())!];
    expect(crystal.x + crystal.width / 2).toBeCloseTo(hall.x + hall.width / 2, 0);
    // As wide and high as its picture, or the lamps would be beside their places.
    expect(crystal.height / crystal.width).toBeCloseTo(1065 / 1008, 2);
    const lamps = await page.locator(".tmLamps > li").evaluateAll((all) =>
      all.map((lamp) => {
        const [{ x, y, width, height }, light] = [lamp.getBoundingClientRect(), getComputedStyle(lamp.querySelector("i")!)];
        return { x: x + width / 2, y: y + height / 2, isLit: light.opacity === "1" };
      })
    );
    expect(lamps.map(({ isLit }) => isLit)).toEqual(LAMPS.map((_, nth) => nth < 8));
    for (const [nth, { x, y }] of LAMPS.entries()) {
      expect(lamps[nth]!.x).toBeCloseTo(crystal.x + x * crystal.width, 0);
      expect(lamps[nth]!.y).toBeCloseTo(crystal.y + y * crystal.height, 0);
    }
  });

for (const [size, isThere] of [[{ width: 900, height: 650 }, true], [{ width: 844, height: 390 }, false]] as const)
  test(`leaves the bank and the members their place in a narrow window of ${size.width}x${size.height}`, async ({ page }) => {
    const mine = theirs();
    await playServer(page, { size, language: "de" }, () => [], { "/teams/mine": mine });
    await page.goto("/#teams");
    await expect(page.locator(".tmFoot > .uiButton")).toBeVisible({ visible: isThere });
    await expect(page.getByRole("button", { name: teamTexts("de")("deposit"), exact: true })).toBeInViewport({ ratio: 1 });
    const last = page.locator(".tmMembers li:has(.tmMate)").last();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 0.9 });
  });

test.describe("what is loaded of it", () => {
  test.use({ serviceWorkers: "block" });
  for (const [who, reducedMotion, moves] of [["who sees it move", "no-preference", true], ["who wants less motion", "reduce", false]] as const)
    test(`is its own level's, once it is looked at, for ${who}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      const files: string[] = [];
      page.on("request", (request) => {
        const { pathname, search } = new URL(request.url());
        if (/\/teams\/crystal\/|\/teams\/crest\//u.test(pathname)) files.push(`${pathname}${pathname.includes("/crystal/") ? "" : search}`);
      });
      const { still, loop } = crystalPictures(19);
      await openCrystal(page, PHONE, theirs());
      await expect(page.locator(".tmCrystal > img")).toHaveAttribute("src", moves ? loop : still);
      const crystal = files.filter((file) => file.includes("/crystal/"));
      expect([...new Set(crystal)].sort()).toEqual([still, ...(moves ? [loop] : []), LAMP_LIGHT].sort());
      expect(files.filter((file) => file.includes("s=1024")), "no large crest: the crystal stands in its place").toEqual([]);
      // Before its tab was opened there was no need for it.
      files.length = 0;
      await page.goto("about:blank");
      await page.goto("/#teams");
      await expect(page.getByRole("tab", { name: "Crystal" })).toBeVisible();
      await page.waitForTimeout(800);
      expect(files.filter((file) => file.includes("/crystal/"))).toEqual([]);
    });
});

test("follows what others do without being loaded again: more coins, and a new level with its picture", async ({ page }) => {
  const line = await mockSocial(page);
  const told = await openCrystal(page, LAPTOP, grown(7, 6_200_000));
  await page.evaluate(() => Object.assign(window, { isSamePage: true }));
  const foot = page.getByRole("region", { name: /^Level/u });
  const news = (more: object) => ({ type: "SOCIAL_TEAM_LINE", notice: false, line: { seq: 1, at: Date.now(), ...more } }) as social.ServerMessage;
  /** The page may not know its account yet when the news come. */
  const hears = (message: social.ServerMessage, words: string): Promise<void> =>
    expect(async () => {
      line.tell(message);
      await expect(foot).toContainText(words, { timeout: 1_500 });
    }).toPass();

  told["/teams/mine"] = grown(7, 9_100_000);
  await hears(news({ kind: "invested", player: person("Cid"), amount: 2_900_000 }), "9.1M of 15M to level 8");
  told["/teams/mine"] = grown(8, 0);
  await hears(news({ kind: "level", level: 8 }), "0 of 19M to level 9");
  await expect(page.locator('.tmCrystal > img[src*="level-8."]')).toBeVisible();
  expect(await page.evaluate(() => "isSamePage" in window)).toBe(true);
});
