import { CRYSTAL_BONUSES, type Parcel, type PublicKey, type social } from "@domino-poker/shared";
import { expect, type Locator, type Page } from "@playwright/test";

import type { Locale } from "../../apps/web/lib/i18n";
import { shopTexts } from "../../apps/web/lib/store/texts";
import { bonusAt } from "../../apps/web/lib/teams/bonuses";
import { crystalPictures, LAMP_LIGHT, LAMPS } from "../../apps/web/lib/teams/crystalPictures";
import { levelWords } from "../../apps/web/lib/teams/newLevel";
import { teamTexts } from "../../apps/web/lib/teams/texts";
import { person, wants } from "../../apps/web/test/teams/answers";
import { grown, matesOf } from "../../apps/web/test/teams/crystals";
import { LAPTOP, PHONE, playServer, wear, type Size } from "./decor-parts";
import { overlapsOf } from "./lobby-parts";
import { pressUntil } from "./press-until";
import { readings } from "./readable";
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
/** Those of who has put how much into it: under the crystal on a phone, else in the list of the members. */
const GIVERS_PARTS = {
  "what stands over them": ".tmFoot > .tmPlayed, .tmRequests",
  "their title": ".tmMembers h3",
  "a face": ".tmMembers .cupAvatar",
  "a name": ".tmMate > span",
  "how long away": ".tmSeen",
  "how much": ".tmSum",
  "the dots": ".tmMembers .moreMenu"
};
/** Those round what the crystal has paid for yesterday. */
const PAID_PARTS = {
  "the bank": ".tmBank h3",
  "its sum": ".tmBankSum",
  "its buttons": ".tmPair > button",
  "what the crystal has paid, and what the own game has added": ".tmPaid > span",
  "what comes under the bank": ".tmBank ~ section h3"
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

const DAY_MS = 86_400_000;
/** A team of ten with the longest words the crystal has, Marta in it, and three who ask for coins. Eight have played today. Their names are as long as one may be; each was here a day longer ago and has put less into the crystal, the last two nothing. */
const theirs = () => {
  const [leader, me, ...others] = matesOf(10, 8);
  const members = [{ ...leader!, invested: 888_800_000 }, { ...me!, player: { ...person("Marta"), u: MARTA }, invested: 88_800_000 }, ...others.map((mate, nth) => ({ ...mate, player: { ...mate.player, name: `Der_Dominokoenig_Nr_${nth}` }, invested: nth > 5 ? 0 : 8_800_000 - nth * 1_700_000, presence: { online: false as const, seenAt: Date.now() - (nth + 1) * DAY_MS } }))];
  return grown(19, 36_900_000, { members, requests: members.slice(2, 5).map(({ player }) => ({ ...wants("Cid", 1_000_000), requestId: `request-${player.name}`, player })) });
};

/** Teams, opened by its address. `told`: what the server says; it may be changed later. */
async function openCrystal(page: Page, size: Size, mine: ReturnType<typeof grown>, language: Locale = "en", more: Readonly<Record<string, object>> = {}): Promise<Record<string, object>> {
  const told: Record<string, object> = { "/teams/mine": mine, "/teams/chat": { teamId: mine.teamId, lines: [], requests: [], readSeq: 0 }, ...more };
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
  // What the crystal has opened swells for as long as one looks.
  await layer(page).evaluate((whole) => Promise.all(whole.getAnimations({ subtree: true }).filter(({ timeline, effect }) => timeline === document.timeline && effect!.getComputedTiming().iterations !== Infinity).map(({ finished }) => finished)));
  return told;
}

/** What reaches out of `whole`, or is wider than its own place. */
const outOf = (page: Page, whole: string): Promise<readonly string[]> =>
  page.locator(whole).evaluate((all) => {
    const { left, right } = all.getBoundingClientRect();
    return [...all.querySelectorAll<HTMLElement>("h2, h3, strong, p:not(.srOnly), button:not(.tmRing button), dd, dt")]
      .filter((one) => ((box) => box.left < left - 0.5 || box.right > right + 0.5)(one.getBoundingClientRect()) || one.scrollWidth > one.clientWidth + 1)
      .map(({ textContent }) => textContent!);
  });

/** What of a list reaches out of the column it stands in. */
const outOfColumn = (list: Locator): Promise<readonly string[]> =>
  list.evaluate((whole) => {
    const { left, right } = whole.closest(".tmLists, .tmPage")!.getBoundingClientRect();
    return [...whole.querySelectorAll("*")].map((one) => [`${one.tagName} ${one.className}`, one.getBoundingClientRect()] as const).filter(([, box]) => box.width > 0 && (box.left < left || box.right > right)).map(([what]) => what);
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

      expect(await overlapsOf(page, GIVERS_PARTS)).toEqual([]);
      expect(await outOfColumn(page.locator(".tmMembers"))).toEqual([]);
      const last = page.locator(".tmMembers li").last();
      await last.scrollIntoViewIfNeeded();
      await expect(last, "the column scrolls to its end").toBeInViewport({ ratio: 1 });
      await expect(last.locator(".tmSum")).toHaveText("0");
      await page.locator(".tmFoot").scrollIntoViewIfNeeded();

      const window = page.getByRole("dialog", { name: t("investTitle") });
      await pressUntil(page.getByRole("button", { name: t("invest"), exact: true }), window);
      await window.getByRole("button", { name: t("all"), exact: true }).click();
      expect(await overlapsOf(page, WINDOW_PARTS)).toEqual([]);
      expect(await outOf(page, ".tmAmount .dialogScroll")).toEqual([]);
      await expect(window).toBeInViewport({ ratio: 1 });
    });

for (const [size, languages] of [[LAPTOP, ["hu", "it", "lt", "nl"]], [FULL_HD, ["hu"]], [{ width: 900, height: 650 }, ["it"]], [PHONE, ["hu"]], [{ width: 360, height: 640 }, ["it"]]] as const)
  for (const language of languages)
    test(`tells under the bank what the crystal has paid at ${size.width}x${size.height} (${language})`, async ({ page }) => {
      const mine = theirs();
      const t = teamTexts(language);
      await openCrystal(page, size, { ...mine, bank: 888_888_888, crystal: { ...mine.crystal!, paid: { day: "20261228", income: 888_000, own: 58_200, isSeen: false } } }, language);
      const isPhone = size.width <= 820;
      if (isPhone) await page.getByRole("tab", { name: t("bank") }).click();
      const words = page.locator(".tmPaid[data-told] > span");
      await expect(words).toHaveText([t("crystalPaid", { coins: 888_000 }), t("yourGameAdded", { coins: 58_200 })]);
      for (const line of await words.all()) await expect(line).toBeInViewport({ ratio: 1 });
      expect(await overlapsOf(page, PAID_PARTS)).toEqual([]);
      expect(await outOfColumn(page.locator(".tmBank"))).toEqual([]);
    });

test("a lamp lights when a member comes from a table where they have finished a game", async ({ page }) => {
  const line = await mockSocial(page);
  const team = (played: number) => grown(7, 6_200_000, { members: matesOf(10, played) });
  const told = await openCrystal(page, LAPTOP, team(7));
  const lit = page.locator(".tmLamps i[data-lit]");
  await expect(lit).toHaveCount(7);
  told["/teams/mine"] = team(8);
  await expect(async () => {
    line.tell({ type: "SOCIAL_PRESENCE", changes: [{ u: matesOf(10, 7)[8]!.player.u, friend: false, online: true, place: null }] });
    await expect(lit).toHaveCount(8, { timeout: 1_500 });
  }).toPass();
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

test.describe("a new level", () => {
  /** What stands and is said while the last words of it are read. */
  const GROWN_PARTS = {
    "the head": ".tmHead h2",
    "the team": ".tmLists",
    "the chat": ".tmChat",
    "a line of it": ".tmGrown > p",
    "the button": ".tmFoot > .uiButton",
    "who has played": ".tmFoot > .tmPlayed",
    "what comes under the hall": ".tmGiven h3"
  };
  /** Marta's team as it has reached a level that gives her a box of coins and a trophy. */
  const reached = (level: keyof typeof KEEPERS) => grown(level, 888_000, { knownLevel: level - 1, playedDays: 400, members: theirs().members, name: "Owls" });
  const KEEPERS = { 10: "trophy.emerald-keeper", 20: "trophy.sapphire-keeper" } as const;
  const given = (level: keyof typeof KEEPERS) => {
    const parcels: readonly Parcel[] = [
      { ref: "one", kind: "casket", coins: 88_800_000, item: null, why: { of: "crystalBack", team: "Owls", level } },
      { ref: "two", kind: "egg", coins: 0, item: KEEPERS[level], why: { of: "newThing" } }
    ];
    return { "/parcels": { parcels }, "/teams/seen": { read: true } };
  };
  /** How high over the first line of words the lowest of the gifts ends. */
  const overWords = (page: Page): Promise<number> =>
    page.locator(".tmGifts").evaluate((gifts) => {
      const ends = [...gifts.querySelectorAll("canvas")].map((canvas) => {
        const { width, height } = canvas;
        const points = width === 0 ? [] : canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
        let last = -1;
        for (let at = 3; at < points.length; at += 4) if (points[at]! > 200) last = at;
        const { top, height: seen } = canvas.getBoundingClientRect();
        return last < 0 ? Infinity : top + (Math.floor(last / 4 / width) / height) * seen;
      });
      return document.querySelector(".tmGrown > p")!.getBoundingClientRect().top - Math.max(...ends);
    });

  for (const [level, size, languages] of [[10, LAPTOP, ["de", "fi", "hu", "lv"]], [10, PHONE, ["de", "fi", "hu", "lv"]], [10, FULL_HD, ["de"]], [10, { width: 1280, height: 640 }, ["fi"]], [10, { width: 900, height: 650 }, ["de"]], [10, { width: 360, height: 640 }, ["hu"]], [20, LAPTOP, ["hu"]], [20, PHONE, ["hu"]], [20, FULL_HD, ["hu"]], [20, { width: 900, height: 650 }, ["de"]]] as const)
    for (const language of languages)
      test(`has a place for its words and its gifts at ${size.width}x${size.height} (${level}, ${language})`, async ({ page }) => {
        // Then the end of it is there at once.
        await page.emulateMedia({ reducedMotion: "reduce" });
        const t = teamTexts(language);
        await openCrystal(page, size, reached(level), language, given(level));
        await expect(page.locator(".tmGrown > p")).toHaveCount(3);
        await expect(page.locator(".tmGrown > p").first()).toHaveText(levelWords(t, level));
        await expect.poll(() => overWords(page)).toBeGreaterThan(-1);
        expect(await overWords(page), "they stand on the marble").toBeLessThan(40);
        expect(await overlapsOf(page, GROWN_PARTS)).toEqual([]);
        expect(await outOf(page, ".tmStage")).toEqual([]);
      });

  test.describe("with motion", () => {
    test.use({ contextOptions: { reducedMotion: "no-preference" } });
    for (const size of [LAPTOP, PHONE])
      test(`is shown once, with the light over the hall, and leaves nothing behind at ${size.width}x${size.height}`, async ({ page }) => {
        const seen: unknown[] = [];
        page.on("request", (request) => {
          if (request.method() === "POST" && new URL(request.url()).pathname === "/teams/seen") seen.push(request.postDataJSON());
        });
        /** How far the page and its parts could be scrolled. */
        const reach = () => page.evaluate(() => [...document.querySelectorAll("html, .teamsLayer, .cupPanel, .tmPage")].map(({ scrollWidth, scrollHeight }) => [scrollWidth, scrollHeight]));
        await openCrystal(page, size, reached(10), "en", given(10));
        await expect(page.locator(".tmFoot > h3")).toHaveText("Level 9");
        await expect(page.locator(".tmCrystal > img.liveFilm")).toBeVisible();
        const [light, around] = [(await page.locator(".tmLight[data-over]").boundingBox())!, (await page.locator(size.width > 820 ? ".cupPanel" : ".tmStage").boundingBox())!];
        for (const side of ["x", "y", "width", "height"] as const) expect(light[side]).toBeCloseTo(around[side], 0);
        const during = await reach();
        await expect(page.locator(".tmGrown > p")).toHaveCount(3, { timeout: 10_000 });
        await expect(page.locator(".tmGrown")).toBeEmpty({ timeout: 10_000 });
        await expect(page.locator(".tmFoot > h3")).toHaveText("Level 10");
        await expect(page.locator(".tmLight, .tmGifts, .liveFilm")).toHaveCount(0);
        expect(during, "nothing can be scrolled further for the light").toEqual(await reach());
        expect(seen).toEqual([{ teamId: reached(10).teamId, level: 10 }]);

        // The server has not heard of it, and the page is loaded anew.
        await page.reload();
        if (size.width <= 820) await page.getByRole("tab", { name: "Crystal" }).click();
        await expect(page.locator(".tmFoot > h3")).toHaveText("Level 10");
        await expect.poll(() => seen.length).toBe(2);
        await page.waitForTimeout(1_500);
        await expect(page.locator(".tmLight, .tmGifts, .liveFilm, .tmGrown > p")).toHaveCount(0);
      });
  });
});

test.describe("the ring round it", () => {
  const icon = (page: Page, level: number): Locator => page.locator(`.tmRing li:nth-child(${level - 20}) button`);
  /** Marta's team at this level: what it has opened is hers, as the store says it. */
  const openRing = async (page: Page, size: Size, level: number, language: Locale = "en", knownLevel = level, lines: readonly social.TeamLine[] = []): Promise<void> => {
    const owned = CRYSTAL_BONUSES.filter((bonus) => bonus.level <= level).map(({ id }) => id);
    const mine = grown(level, 0, { members: theirs().members, knownLevel, playedDays: 400 });
    const chat = { teamId: mine.teamId, lines, requests: [], readSeq: lines.length };
    const more = { "/teams/chat": chat, "/teams/seen": { read: true }, "/parcels": { parcels: [] }, "/store/owned": { owned }, "/store/loadout": { loadout: {}, public: {}, saved: true } };
    await openCrystal(page, size, mine, language, more);
    await expect(page.locator(".tmRing li")).toHaveCount(10);
  };
  /** Each of the ten, and what stands round them. */
  const ICONS = Object.fromEntries(CRYSTAL_BONUSES.map(({ level }) => [`number ${level}`, `.tmRing li:nth-child(${level - 20}) button`]));
  const ROUND = { ...ICONS, "the head": ".tmHead h2", "the way out": ".tmCorner", "the team": ".tmLists", "the chat": ".tmChat", "its level": ".tmFoot > h3", "the button": ".tmFoot > .uiButton" };
  const SHOWN = { ...ROUND, "its name": ".tmBonus h3", "its line": ".tmBonus p", "to try it": ".tmBonusDeeds > button:first-child", "to put it on": ".tmBonusDeeds > button:last-child" };

  for (const [size, language] of [[LAPTOP, "de"], [PHONE, "fi"], [FULL_HD, "en"], [{ width: 1280, height: 720 }, "hu"], [{ width: 1100, height: 650 }, "de"], [{ width: 900, height: 900 }, "fi"], [{ width: 360, height: 640 }, "hu"]] as const)
    test(`has ten places at ${size.width}x${size.height}, and steps aside for a film (${language})`, async ({ page }) => {
      await openRing(page, size, 30, language);
      expect(await overlapsOf(page, ROUND)).toEqual([]);
      const { stage, crystal, places } = await page.locator(".tmStage").evaluate((whole) => ({
        stage: whole.getBoundingClientRect().toJSON() as DOMRect,
        crystal: whole.querySelector(".tmCrystal")!.getBoundingClientRect().toJSON() as DOMRect,
        places: [...whole.querySelectorAll(".tmRing button")].map((button) => button.getBoundingClientRect().toJSON() as DOMRect)
      }));
      for (const place of places) {
        expect(Math.min(place.width, place.height), "a finger finds it").toBeGreaterThanOrEqual(44);
        expect(Math.min(place.left - stage.left, stage.right - place.right, place.top - stage.top), "it is in the hall").toBeGreaterThanOrEqual(0);
        expect(place.right <= crystal.left + crystal.width * 0.43 || place.left >= crystal.right - crystal.width * 0.43, "the crystal's middle is free").toBe(true);
      }

      for (const level of [26, 29]) {
        await pressUntil(icon(page, level), page.locator(".tmBonus h3", { hasText: bonusAt(level)!.bonus.name }));
        await page.waitForTimeout(400);
        expect(await overlapsOf(page, SHOWN), `${level}`).toEqual([]);
        expect(await outOf(page, ".tmStage")).toEqual([]);
        await expect(page.locator(".tmCrystal")).toBeHidden();
        // Its picture has an empty rim at both sides.
        const film = (await page.locator(".tmBonusFilm").boundingBox())!;
        for (const place of await page.locator(".tmRing button").evaluateAll((all) => all.map((button) => button.getBoundingClientRect().toJSON() as DOMRect)))
          expect(place.right <= film.x + film.width * 0.13 || place.left >= film.x + film.width * 0.87, "none stands before the film").toBe(true);
      }
      const window = page.getByRole("dialog", { name: bonusAt(29)!.bonus.name });
      await page.getByRole("button", { name: teamTexts(language)("tryBonus"), exact: true }).click();
      await expect(window).toBeInViewport({ ratio: 0.99 });
      expect(await overlapsOf(page, { "the way out": ".tmTry > .uiIconButton", "the picture": ".tmTry .shopPreview img", "its name": ".tmTry h3", "a line": ".tmTry p:not(.srOnly)", "the button": ".tmTry .shopItemButtons button" })).toEqual([]);
      expect(await outOf(page, ".tmTry .dialogScroll")).toEqual([]);
    });

  for (const width of [360, 390])
    test(`has no hole in the window of what can be played again, and that button in its middle (${width} px)`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.addInitScript(() => Object.assign(window, { __atmosphere: "on" }));
      await openRing(page, { width, height: 780 }, 30);
      for (const level of [25, 30]) {
        const { name } = bonusAt(level)!.bonus;
        await pressUntil(icon(page, level), page.locator(".tmBonus h3", { hasText: name }));
        await page.getByRole("button", { name: "Try", exact: true }).click();
        await expect(page.getByRole("dialog", { name })).toBeInViewport({ ratio: 0.99 });
        const [window, picture, title, again] = await Promise.all([".dialogScroll", ".shopPreview", "h3", ".shopSample button"].map(async (part) => (await page.locator(`.tmTry ${part}`).boundingBox())!));
        expect(title!.y - picture!.y - picture!.height, `from the picture of ${name} to its name`).toBeLessThanOrEqual(12);
        expect(Math.abs(again!.x + again!.width / 2 - window!.x - window!.width / 2), `${name}: the button beside the middle`).toBeLessThanOrEqual(1);
        await page.keyboard.press("Escape");
        await expect(page.locator(".tmTry")).toHaveCount(0);
      }
    });

  test("leaves the crystal alone where there is no room for it", async ({ page }) => {
    await openRing(page, { width: 900, height: 650 }, 30);
    await expect(page.locator(".tmRing")).toBeHidden();
    await expect(page.locator(".tmCrystal")).toBeVisible();
  });

  for (const level of [24, 30])
    test(`has numbers that are read on the gold and on the stone in every look (level ${level})`, async ({ page }) => {
      await openRing(page, LAPTOP, level);
      for (const look of ["", "twilight", "rain", "pop-out", "confetti", "bubbles", "luminous", "winter", "spring", "summer", "autumn", "crystal-cave"]) {
        await wear(page, look);
        // The hall of a look is painted a moment after it was put on: between the two pictures that are compared all would change.
        await expect.poll(async () => (await readings(page, page.locator(".tmRing small"))).filter(({ contrast }) => contrast >= 4.5).length, look).toBe(10);
      }
    });

  test("is gone through by the keyboard, and Escape goes back one step at a time", async ({ page }) => {
    await openRing(page, LAPTOP, 24);
    const name = page.locator(".tmBonus h3");
    await icon(page, 21).focus();
    await page.keyboard.press("Tab");
    await expect(icon(page, 22)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(name).toHaveText("Crystal Nameplate");
    const deeds = page.locator(".tmBonusDeeds > button");
    await expect(deeds).toHaveCount(2);
    await icon(page, 30).focus();
    await page.keyboard.press("Tab");
    await expect(deeds.first()).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(deeds.first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(name).toHaveCount(0);
    await expect(icon(page, 22)).toBeFocused();
    await expect(page.locator(".tmCrystal")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(layer(page)).toHaveCount(0);
  });

  test.describe("with motion", () => {
    test.use({ contextOptions: { reducedMotion: "no-preference" }, serviceWorkers: "block" });
    test.beforeEach(({ page }) => page.addInitScript(() => Object.assign(window, { __atmosphere: "on" })));

    /** The moving pictures that are seen now in the hall, or in another part of the screen. */
    const movingIn = (page: Page, part = ".tmStage") => (): Promise<number> =>
      page.locator(`${part} img`).evaluateAll((all) => all.filter((one) => /^blob:|crystal\/K1/u.test(one.getAttribute("src")!) && one.checkVisibility({ visibilityProperty: true, opacityProperty: true })).length);

    test("shows the film of the one that is pressed, and one thing moves at a time", async ({ page }) => {
      const asked: string[] = [];
      page.on("request", (request) => void asked.push(new URL(request.url()).pathname));
      const moving = movingIn(page);
      await openRing(page, LAPTOP, 24);
      await expect.poll(moving, "the crystal").toBe(1);
      await icon(page, 23).hover();
      await expect(icon(page, 23).locator("img")).toHaveAttribute("src", /^blob:/u);
      await expect.poll(moving, "the icon, and the crystal rests").toBe(1);
      await expect(page.locator(".tmAtRest")).toBeVisible();

      await icon(page, 28).click();
      const film = page.locator(".tmBonusFilm > img");
      await expect(film).toHaveCount(2);
      await expect(film.first(), "its poster has gone").toHaveCSS("opacity", "0");
      await expect.poll(moving, "the film").toBe(1);
      expect(asked).toContain(bonusAt(28)!.film.film);
      await page.locator(".tmBesideBonus").click({ position: { x: 90, y: 10 } });
      await expect(film).toHaveCount(0);
      await page.mouse.move(5, 5);
      await expect.poll(moving, "the crystal again").toBe(1);
    });

    test("plays it in the chat too, and puts it on from there: nothing in the hall moves meanwhile, and no line of the chat ever", async ({ page }) => {
      const says = (seq: number): social.TeamLine => ({ seq, at: Date.now() - (61 - seq) * 60_000, kind: "text", author: person("Cid"), text: `Line ${seq}` });
      const lines = Array.from({ length: 60 }, (_, nth): social.TeamLine => (nth === 55 ? { seq: 56, at: Date.now() - 300_000, kind: "level", level: 24 } : says(nth + 1)));
      await openRing(page, LAPTOP, 24, "de", 24, lines);
      const [hall, chat] = [movingIn(page), movingIn(page, ".tmChat")];
      const line = page.locator('.tmChat [data-seq="56"]');
      await expect(line).toBeInViewport({ ratio: 1 });
      await expect.poll(hall, "the crystal").toBe(1);
      /** Where the lines stand, looked at in every frame. */
      const places = await page.evaluateHandle(() => {
        const seen = new Set<string>();
        const look = (): void => {
          seen.add([...document.querySelectorAll(".tmChat .talkLines > li")].map((one) => ((box) => `${box.top} ${box.height}`)(one.getBoundingClientRect())).join());
          requestAnimationFrame(look);
        };
        look();
        return seen;
      });

      const film = line.getByRole("button", { name: "Crest Hologram" });
      await film.click();
      await expect.poll(chat, "the film").toBe(1);
      await expect.poll(hall, "the crystal rests").toBe(0);
      await expect(film).toHaveAttribute("aria-pressed", "true");
      const boxes = await film.evaluate((button) => [button, ...button.querySelectorAll("img")].map((one) => ((box) => [box.x, box.y, box.width, box.height].map(Math.round).join())(one.getBoundingClientRect())));
      expect(new Set(boxes), "the film lies on its picture, and both in their place").toEqual(new Set([boxes[0]]));
      expect(boxes).toHaveLength(3);
      await expect(film, "it goes round once").toHaveAttribute("aria-pressed", "false", { timeout: 15_000 });
      await expect.poll(chat).toBe(0);
      await expect.poll(hall, "the crystal again").toBe(1);

      const shop = shopTexts("de");
      let isBroken = true;
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "*" };
      await page.route("**/store/loadout", (route) => (isBroken && route.request().method() !== "OPTIONS" ? route.fulfill({ status: 500, headers, json: {} }) : route.fulfill({ headers, json: { loadout: { medallion: bonusAt(24)!.bonus.id }, public: {}, saved: true } })));
      const equip = line.getByRole("button", { name: shop("equip"), exact: true });
      await equip.click();
      await expect(line.getByRole("alert")).toHaveText(shop("saveFailed"));
      expect(await overlapsOf(page, { "why not": '.tmChat [role="alert"]', "the button": ".talkOpenedDeed > button", "its words": ".talkOpened > p" })).toEqual([]);
      isBroken = false;
      await equip.click();
      await expect(line.getByRole("button", { name: shop("equipped") })).toBeDisabled();
      expect(await places.evaluate((seen) => seen.size)).toBe(1);
      const withoutIt = await line.evaluate((row) => {
        const whole = row.getBoundingClientRect().height;
        row.querySelector(".talkOpenedDeed > button")!.remove();
        return row.getBoundingClientRect().height - whole;
      });
      expect(withoutIt, "its place is there before the button").toBe(0);
    });

    test("shows what a new level has opened, once", async ({ page }) => {
      const name = page.locator(".tmBonus h3");
      await openRing(page, LAPTOP, 24, "en", 23);
      await expect(name).toHaveText("Crest Hologram", { timeout: 20_000 });
      await expect(page.locator(".tmBonusFilm > img")).toHaveCount(2);
      await expect(page.getByRole("button", { name: "Equip", exact: true })).toBeVisible();
      await page.reload();
      await expect(page.locator(".tmRing [data-open]")).toHaveCount(4);
      await page.waitForTimeout(2_000);
      await expect(name).toHaveCount(0);
    });
  });
});

for (const [who, from, to] of [["Cid", 2, 0], ["Eve", 0, 1]] as const)
  test(`keeps the keyboard on the row it was on when others invest and the rows change places (${from + 1} to ${to + 1})`, async ({ page }) => {
    const line = await mockSocial(page);
    const team = (sums: Readonly<Record<string, number>>) =>
      grown(7, 6_200_000, { members: Object.entries(sums).map(([name, invested], nth) => ({ player: name === "Marta" ? { ...person(name), u: MARTA } : person(name), isLeader: nth === 0, invested, presence: { online: true } })) });
    const told = await openCrystal(page, LAPTOP, team({ Marta: 5_000, Cid: 300, Eve: 9_000 }));
    const names = page.locator(".tmMembers .tmMate");
    await expect(names).toHaveText(["Eve", "Marta", "Cid"]);
    const button = page.locator(".tmMembers li", { hasText: who }).locator(".openPlayer");
    await button.focus();
    told["/teams/mine"] = team({ Marta: 5_000, Cid: 40_000, Eve: 9_000 });
    await expect(async () => {
      line.tell({ type: "SOCIAL_TEAM_LINE", notice: false, line: { seq: 1, at: Date.now(), kind: "invested", player: person("Cid"), amount: 39_700 } } as social.ServerMessage);
      await expect(names).toHaveText(["Cid", "Eve", "Marta"], { timeout: 1_500 });
    }).toPass();
    await expect(names.nth(to)).toHaveText(who);
    await expect(button).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toContainText(who);
  });
