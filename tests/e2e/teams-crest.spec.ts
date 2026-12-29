import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { CREST_PARTS, parseCrest, TEAM_PRICE, type CrestDesign } from "@domino-poker/shared";
import { expect, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";

import { getAppStrings, type Locale } from "../../apps/web/lib/i18n";
import { PART_WORDS, PARTS } from "../../apps/web/lib/teams/crestWords";
import { teamTexts } from "../../apps/web/lib/teams/texts";
import { asLeader, outside } from "../../apps/web/test/teams/answers";
import { LAPTOP, PHONE, playServer } from "./decor-parts";
import { overlapsOf } from "./lobby-parts";
import { pressUntil } from "./press-until";
import { test } from "./strong-computer";

// A team is put together: what its crest is chosen from, that the crest on the page is the one the server draws, and how it
// comes together once the team is founded. The server is played by the test; with the real one, teams.spec.ts founds a team.

const FULL_HD = { width: 1920, height: 1080 };
const SMALL_PHONE = { width: 360, height: 640 };
/** A name and a tag as wide as they may be. */
const WIDEST = { name: "WWWWWWWWW WWWWWWWWWW", tag: "WWWW" };
const t = teamTexts("en");
const labels = getAppStrings("en");

const newTeam = (page: Page): Locator => page.locator(".tmNew");
const preview = (page: Page): Locator => page.locator(".tmStage .tmCrestArt > canvas[data-state=comes]");
const create = (page: Page): Locator => newTeam(page).locator("footer .tmMain");
/** The choices of a part, on a phone once its tab is open. */
const choicesOf = (page: Page, part: keyof CrestDesign): Locator => page.locator(`.tmChoices[data-part="${part}"] label`);

interface Opened {
  readonly language?: Locale;
  readonly coins?: number;
  /** What was chosen before, by the crest's code. */
  readonly crest?: string;
  readonly name?: string;
  readonly tag?: string;
}

/** The page on which a team is put together. The server finds every name free and founds whatever it is sent. */
async function openNew(page: Page, size: { readonly width: number; readonly height: number }, { language = "en", coins = 12_500_000, crest = "1-11-1-1-12-1-v1", name = "", tag = "" }: Opened = {}): Promise<void> {
  const told: Record<string, object> = { "/teams/mine": outside(), "/teams/list": { teams: [], isAnyTeam: false, joinAnotherFrom: null }, "/teams/free": { name: "free", tag: "free" } };
  await playServer(page, { size, language }, () => [], told);
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type" };
  const user = { id: "u-marta", publicKey: "0123456789abcdef0123456789abcdef", username: "Marta", avatar: "avatar-02" };
  await page.route("**/auth/me", (route) => route.fulfill({ headers, json: { user, stats: { wins: 1, losses: 1, gamesPlayed: 2 }, rankBadge: null, balance: coins, language } }));
  await page.route("**/teams/create", (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ headers });
    const { name: called, tag: short, crest: code } = route.request().postDataJSON() as { name: string; tag: string; crest: string };
    told["/teams/mine"] = asLeader({ name: called, tag: short, crest: code });
    return route.fulfill({ headers, json: { teamId: "team-new", balance: coins - TEAM_PRICE, isNew: true } });
  });
  await page.addInitScript((kept) => sessionStorage.setItem("domino-poker-draft:new-team", kept), JSON.stringify({ text: JSON.stringify({ name, tag, crest }), sent: null }));
  await page.goto("/#teams");
  await pressUntil(page.locator(".tmFounding > .uiButton"), newTeam(page));
  await expect(preview(page)).toHaveCount(1);
  await expectDrawn(page);
}

/** Everything one can choose has its picture. */
const expectDrawn = (page: Page): Promise<void> =>
  expect
    .poll(() => page.locator(".tmChoices :is(canvas, img)").evaluateAll((all) => all.length > 0 && all.every((one) => (one instanceof HTMLImageElement ? one.complete && one.naturalWidth > 0 : (one as HTMLElement).dataset.ready === ""))))
    .toBe(true);

/** The parts of the page, none over another. */
const NEW_PARTS = {
  "the title": ".tmHead h2",
  "the way out": ".tmCorner",
  "the crest": ".tmStage .tmCrestArt",
  "its name": ".tmNewName",
  "the name of a field": ".tmNames .uiFieldLabel",
  "a field": ".tmNames .uiFieldBox",
  "what is said of it": ".tmNames .uiField small",
  "the tabs": ".tmPartTabs",
  "the name of a row": ".tmPart > h4",
  "something to choose": ".tmChoices > label",
  "what is left to say": ".tmMaking footer > p",
  "a button": ".tmMaking footer .uiButton"
};

/** What of these is not whole within `around`, or has words that are not. */
const cutOff = (page: Page, parts: string, around: string): Promise<string[]> =>
  page.evaluate(
    ([parts, around]) => {
      const edge = document.querySelector(around!)!.getBoundingClientRect();
      return [...document.querySelectorAll<HTMLElement>(parts!)]
        .filter((part) => part.getClientRects().length > 0)
        .filter((part) => {
          const { left, top, right, bottom } = part.getBoundingClientRect();
          return left < edge.left - 0.5 || right > edge.right + 0.5 || top < edge.top - 0.5 || bottom > edge.bottom + 0.5 || (part.innerText !== "" && part.scrollWidth > part.clientWidth + 1);
        })
        .map((part) => `${part.className || part.tagName}: ${part.textContent}`);
    },
    [parts, around]
  );

test.describe("the page of a new team", () => {
  for (const size of [LAPTOP, FULL_HD, { width: 1600, height: 700 }, { width: 1280, height: 640 }, { width: 1100, height: 768 }, { width: 900, height: 650 }])
    test(`has all six parts of a crest side by side with it at ${size.width}x${size.height}`, async ({ page }) => {
      // Of the languages with long words the one with the longest rows' names.
      await openNew(page, size, { ...WIDEST, language: "uk" });
      expect(await overlapsOf(page, NEW_PARTS)).toEqual([]);
      expect(await cutOff(page, ".tmChoices > label, .tmPart > h4, .tmNames small, .tmMaking footer > *", ".tmMaking")).toEqual([]);
      expect(await cutOff(page, ".tmCrestArt, .tmNewName", ".tmStage")).toEqual([]);
      for (const part of PARTS) await expect(choicesOf(page, part)).toHaveCount(CREST_PARTS[part].length);
    });

  for (const size of [PHONE, SMALL_PHONE])
    test(`has the crest in sight and one part below it on a phone of ${size.width}x${size.height}`, async ({ page }) => {
      await openNew(page, size, { ...WIDEST, language: "uk" });
      const stood = await page.locator(".tmStage .tmCrestArt").boundingBox();
      for (const part of PARTS) {
        await page.getByRole("tab", { name: teamTexts("uk")(PART_WORDS[part]), exact: true }).click();
        await expect(choicesOf(page, part)).toHaveCount(CREST_PARTS[part].length);
        await expectDrawn(page);
        expect(await overlapsOf(page, NEW_PARTS), part).toEqual([]);
        expect(await cutOff(page, ".tmChoices > label, .tmNames small, .tmMaking footer > *", ".tmMaking"), part).toEqual([]);
        // As large as a finger, or nearly: between two of them nothing is left out.
        const { width, height } = (await choicesOf(page, part).first().boundingBox())!;
        expect(Math.min(width, height), part).toBeGreaterThanOrEqual(36);
        expect(await page.locator(".tmStage .tmCrestArt").boundingBox(), "the crest does not move").toEqual(stood);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
    });

  test("lives with every press: each choice is seen in the crest", async ({ page }) => {
    await openNew(page, LAPTOP);
    const picture = (): Promise<string> => preview(page).evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL());
    let last = await picture();
    for (const part of PARTS) {
      // The fourth of each is no part of the crest one begins with.
      await choicesOf(page, part).nth(3).click();
      await expect.poll(picture, part).not.toBe(last);
      await expect(page.locator(".tmStage .tmCrestArt > canvas"), "the one before is gone").toHaveCount(1);
      last = await picture();
    }
  });

  test("is gone through with the keyboard alone: one stop for each row, and its arrows choose", async ({ page }) => {
    await openNew(page, LAPTOP);
    await expect(page.getByRole("textbox", { name: t("name") })).toBeFocused();
    await page.keyboard.type("Night Owls");
    await page.keyboard.press("Tab");
    await page.keyboard.type("owl");
    const focused = (): Promise<string | null> => page.evaluate(() => document.activeElement!.getAttribute("aria-label") ?? document.activeElement!.textContent);
    const chosen: (string | null)[] = [];
    // Where the arrow leads: to the next one in the row, in the figures also to the row below.
    for (const keys of [["ArrowRight"], ["ArrowLeft"], ["ArrowDown", "ArrowRight"], ["ArrowRight"], ["ArrowLeft"], ["ArrowLeft"]]) {
      await page.keyboard.press("Tab");
      for (const key of keys) await page.keyboard.press(key);
      chosen.push(await focused());
    }
    // From the first frame the arrow to the left goes round to the last one.
    expect(chosen).toEqual([t("shieldRound"), t("patternChecks"), t("figurePhoenix"), t("colourTurquoise"), t("colourSilver"), t("frameLaurel")]);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Tab");
    expect(await focused()).toBe(t("back"));
    await page.keyboard.press("Tab");
    await expect(create(page)).toBeFocused();
    await expect(create(page)).toHaveAttribute("aria-disabled", "false");
    await page.keyboard.press("Enter");
    const window = page.getByRole("dialog");
    await expect(window).toContainText("Night Owls");
    await expect(window.getByRole("button", { name: labels.close })).toBeFocused();
  });
});

/** One of each shield, and among them each pattern once, each frame and most of the figures and colours. */
const DESIGNS: readonly string[] = ["1-11-1-1-12-1-v1", "2-3-6-3-9-2-v1", "3-8-10-6-10-4-v1", "4-12-13-7-9-3-v1", "5-10-24-4-11-5-v1", "6-5-19-5-8-6-v1", "7-9-9-2-1-1-v1", "8-1-4-10-12-6-v1"];

/** The crest in 32 x 32 fields, on a grey ground, so that what is clear counts as well: a wrong part is seen in some of them, and the grain of a picture in none. */
async function fieldsOf(picture: Buffer): Promise<number[]> {
  // In two goes: in one, sharp would lay it on the ground last.
  const onGround = await sharp(picture).flatten({ background: "#808080" }).png().toBuffer();
  return [...(await sharp(onGround).resize(32, 32, { kernel: "cubic" }).raw().toBuffer())];
}

test.describe("the crest on the page", () => {
  for (const crest of DESIGNS)
    test(`is the one the server draws: ${crest}`, async ({ page }) => {
      await openNew(page, LAPTOP, { crest });
      const png = await preview(page).evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL("image/png"));
      // It gives out only those of teams: here it draws one without a team.
      const { drawCrest } = (await import(pathToFileURL(resolve("apps/server/dist/teams/crestImage.js")).href)) as { drawCrest: (design: CrestDesign) => Promise<Readonly<Record<string, Uint8Array>>> };
      const ofServer = (await drawCrest(parseCrest(crest)!))["1024"]!;
      const [drawn, served] = [await fieldsOf(Buffer.from(png.split(",")[1]!, "base64")), await fieldsOf(Buffer.from(ofServer))];
      const apart = Math.max(...drawn.map((value, at) => Math.abs(value - served[at]!)));
      test.info().annotations.push({ type: "apart", description: `${apart} of 255` });
      // The server has larger parts to draw from, and gives it out as WebP: that is 9 at the most. One part of another kind or colour is 41 at the least.
      expect(apart).toBeLessThan(15);
    });
});

test.describe("the crest of a team that was founded", () => {
  /** Founds it with a crest in a laurel, which has the most parts. */
  async function found(page: Page): Promise<void> {
    await openNew(page, LAPTOP, { name: "Night Owls", tag: "OWL", crest: "3-8-10-6-10-6-v1" });
    await create(page).click();
    const window = page.getByRole("dialog");
    await expect(window.locator("canvas")).toHaveCount(1);
    await window.getByRole("button", { name: t("createThis") }).click();
  }
  const pieces = (page: Page): Locator => page.locator(".tmCrestPieces");

  test("comes together in four steps, 80 ms apart and 900 ms in all, and then a light goes over it", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // The first moment of it is kept: by the time the test looks, it may be over.
    await page.addInitScript(() => {
      new MutationObserver(() => {
        const together = document.querySelector(".tmCrestPieces");
        const kept = window as unknown as { steps?: object[] };
        if (together === null || kept.steps !== undefined) return;
        kept.steps = together.getAnimations({ subtree: true }).map((motion) => {
          const { target } = motion.effect as KeyframeEffect;
          const { delay, endTime } = motion.effect!.getComputedTiming();
          const moved = new Set((motion.effect as KeyframeEffect).getKeyframes().flatMap((frame) => Object.keys(frame).filter((name) => !["offset", "computedOffset", "easing", "composite"].includes(name))));
          return { step: Number((target as HTMLElement).dataset.step ?? 0), from: delay, to: endTime, moved: [...moved].sort() };
        });
      }).observe(document, { childList: true, subtree: true });
    });
    await found(page);
    await expect(pieces(page)).toHaveCount(1);
    const steps = await page.evaluate(() => (window as unknown as { steps: { step: number; from: number; to: number; moved: string[] }[] }).steps);
    const begins = Math.min(...steps.map(({ from }) => from));
    const at = (nth: number) => [...new Set(steps.filter(({ step }) => step === nth).map(({ from }) => Math.round(from - begins)))];
    expect([1, 2, 3, 4].map(at)).toEqual([[0], [80], [160], [240]]);
    const parts = steps.filter(({ step }) => step > 0);
    expect(parts, "the field, its pattern, the frame and its laurel, and the figure").toHaveLength(5);
    expect(Math.round(Math.max(...parts.map(({ to }) => to)) - begins)).toBe(900);
    const light = steps.find(({ step }) => step === 0)!;
    expect(light.from - begins).toBeGreaterThanOrEqual(850);
    // Nothing is moved by anything a graphics card can not do alone.
    expect([...new Set(steps.flatMap(({ moved }) => moved))].sort()).toEqual(["opacity", "transform"]);

    // It is over by itself, and nothing goes on: the crest is one picture again, and then the team's page is there.
    await expect(page.getByRole("region", { name: t("bank") })).toBeVisible();
    await expect(page.locator(".teamsLayer h2")).toHaveText("Night Owls");
    await expect(page.locator(".tmCrestArt")).toHaveCount(0);
  });

  test("has all its pieces where they are in the whole crest, so that nothing jumps when it is put in their place", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // Stopped as soon as it begins.
    await page.addInitScript(() => {
      new MutationObserver(() => {
        const [together, stopped] = [document.querySelector(".tmCrestPieces"), window as unknown as { motions?: Animation[] }];
        if (together === null || stopped.motions !== undefined) return;
        stopped.motions = together.getAnimations({ subtree: true });
        stopped.motions.forEach((motion) => motion.pause());
      }).observe(document, { childList: true, subtree: true });
    });
    await found(page);
    await expect(pieces(page)).toHaveCount(1);
    await expect(page.getByRole("dialog"), "the window still fades over it").toHaveCount(0);
    // All four steps are done, and the light is still beside the crest.
    await page.evaluate(() => {
      const { motions } = window as unknown as { motions: Animation[] };
      const landed = Math.max(...motions.filter(({ effect }) => ((effect as KeyframeEffect).target as HTMLElement).dataset.step !== undefined).map(({ effect }) => Number(effect!.getComputedTiming().endTime)));
      motions.forEach((motion) => (motion.currentTime = landed));
    });
    const clip = (await page.locator(".tmStage .tmCrestArt").boundingBox())!;
    const inPieces = await fieldsOf(await page.screenshot({ clip }));
    await page.addStyleTag({ content: ".tmCrestPieces { visibility: hidden !important } .tmCrestPieces * { visibility: hidden !important } .tmCrestArt[data-coming] > canvas { visibility: visible !important }" });
    const whole = await fieldsOf(await page.screenshot({ clip }));
    const apart = Math.max(...whole.map((value, at) => Math.abs(value - inPieces[at]!)));
    test.info().annotations.push({ type: "apart", description: `${apart} of 255` });
    expect(apart).toBeLessThan(15);
    // And it was looked at: the crest is not the empty hall.
    await page.addStyleTag({ content: ".tmStage .tmCrestArt { display: none !important }" });
    const hall = await fieldsOf(await page.screenshot({ clip }));
    expect(Math.max(...whole.map((value, at) => Math.abs(value - hall[at]!)))).toBeGreaterThan(80);
  });

  test("is whole at once for who presses", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await found(page);
    await expect(pieces(page)).toHaveCount(1);
    await page.locator(".tmStage").click({ position: { x: 60, y: 300 } });
    await expect(page.getByRole("region", { name: t("bank") })).toBeVisible({ timeout: 1_000 });
    await expect(page.locator(".tmFree button").first()).toBeFocused();
  });

  test("is whole at once for who wants less motion", async ({ page: still }) => {
    await still.addInitScript(() => new MutationObserver(() => document.querySelector(".tmCrestPieces") && Object.assign(window, { hasMoved: true })).observe(document, { childList: true, subtree: true }));
    await found(still);
    await expect(newTeam(still).getByRole("status")).toHaveText("Night Owls [OWL]");
    await expect(preview(still)).toBeVisible();
    await expect(still.getByRole("region", { name: t("bank") })).toBeVisible();
    expect(await still.evaluate(() => "hasMoved" in window)).toBe(false);
  });
});
