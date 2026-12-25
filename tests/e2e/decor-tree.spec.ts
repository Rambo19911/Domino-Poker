import { TREE_STEPS, type DailyRewards, type TreeView } from "@domino-poker/shared";
import { expect, type Page } from "@playwright/test";

import { PEDESTAL, type Box } from "../../apps/web/lib/decor/places";
import { at, expectBehind, expectInside, isOver, LAPTOP, linesIn, objectOf, openFrom, OWNERS, PHONE, playServer, readBadly, seenIn, SMALL, takeAway, type Visitor } from "./decor-parts";
import { test } from "./strong-computer";

// The Domino Tree in the window of daily rewards: an arch and the tree that will grow behind it, and a pedestal under the
// acorn, the seedling and the sapling. They stand higher by it; nothing else of the window moves.

const WINDOW = ".dailyWindow";
const TAB = "#daily-tab-tree";
const TREE = ".treeBox > img";
/** The scene is drawn so wide, and made to fit. */
const SCENE = 540;
/** The ground the tree stands on is so far over the scene's lower edge. */
const GROUND = 16;
const LIFTED = GROUND + PEDESTAL.lift;
const COMPUTERS = [OWNERS, LAPTOP, SMALL];
const LARGE = [3, 4, 5] as const;

type Step = TreeView["step"];

const treeOf = (step: Step, fruit: number): TreeView => ({
  step,
  playedDays: 90,
  waiting: step === 0 ? [] : Array.from({ length: fruit }, (_, nth) => ({ day: `2026122${nth + 1}`, coins: TREE_STEPS[step - 1]!.fruit })),
  playedToday: true
});

/** The window at the tree, once its pictures are there. The server's answers are ready: the fruit is collected, and the tree grows by a step. */
async function open(page: Page, visitor: Visitor, step: Step, fruit = 0): Promise<void> {
  const day = { serverDay: "20261225", secondsUntilReset: 30_000 };
  const tree = treeOf(step, fruit);
  const rewards: DailyRewards = { ...day, wheel: { day: day.serverDay, earned: 0, used: 0, next: null, goldenDays: 2, goldenReady: 0 }, tree };
  const paid = { paid: tree.waiting, balance: 9_000_000, tree: { ...tree, waiting: [] } };
  const grown = { balance: 9_000_000, tree: treeOf(Math.min(5, step + 1) as Step, 0) };
  await playServer(page, visitor, () => [], {
    "/daily/rewards": rewards,
    "/daily/tasks": { ...day, tasks: [], anyClaimable: false },
    "/daily/tree/collect": paid,
    "/daily/tree/grow": grown
  });
  await openFrom(page, ".lobbyDailyButton", TAB);
  await page.locator(TAB).click();
  await settled(page);
}

/** The window has come in, and each of its pictures is there. */
async function settled(page: Page): Promise<void> {
  await expect(page.locator(".decorPicture:not([data-ready])")).toHaveCount(0);
  await expect.poll(() => page.locator(WINDOW).evaluate((all) => all.getAnimations().length === 0 && [...all.querySelectorAll("img")].every(({ complete }) => complete))).toBe(true);
}

const boxOf = async (page: Page, part: string): Promise<Box> => (await page.locator(part).boundingBox())!;
const middleOf = ({ x, width }: Box): number => x + width / 2;
const endOf = ({ y, height }: Box): number => y + height;

/** Nothing but the tree itself moves for the decor. Its last line tells the time: that stands still meanwhile. */
async function expectAllInPlace(page: Page): Promise<void> {
  await page.clock.setFixedTime(Date.now());
  // The line has said the time that stands still.
  await page.waitForTimeout(1_100);
  await expectBehind(page, WINDOW);
}

/** How high the tree stands over the lower edge of its scene, in pixels of the scene. */
async function heightOf(page: Page): Promise<number> {
  const [scene, tree] = [await boxOf(page, ".sceneStage"), await boxOf(page, TREE)];
  return ((endOf(scene) - endOf(tree)) * SCENE) / scene.width;
}

for (const size of COMPUTERS)
  for (const step of PEDESTAL.steps)
    test(`step ${step} stands on a pedestal, whole in the window, at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, { size, language: "be" }, step);
      const { seen, region } = await seenIn(page, "treeScene");
      expectInside({ seen, region });
      const pedestal = seen[0]!;
      const tree = await boxOf(page, TREE);
      // Its upper disc is the first third of what is seen of it.
      expect(endOf(tree)).toBeGreaterThan(pedestal.y);
      expect(endOf(tree)).toBeLessThan(pedestal.y + pedestal.height / 3);
      expect(Math.abs(middleOf(tree) - middleOf(pedestal))).toBeLessThan(1);
      expect(endOf(pedestal)).toBeLessThan(endOf(await boxOf(page, WINDOW)));
      expect((await linesIn(page, WINDOW)).filter((line) => isOver(line, pedestal))).toEqual([]);
      expect(await heightOf(page)).toBeCloseTo(LIFTED, 0);
      await expectAllInPlace(page);
      // Without the pedestal the tree stands where it did before there was one.
      expect(await heightOf(page)).toBeCloseTo(GROUND, 0);
    });

for (const size of COMPUTERS)
  for (const step of LARGE)
    test(`step ${step} has a base of its own and stands on the ground at ${size.width}x${size.height}`, async ({ page }) => {
      await open(page, { size }, step, 3);
      await expect(page.locator(at("treeScene"))).toHaveCount(0);
      await expect(page.locator(`${at("dailyTree")} > [data-kind="ghostTree"]`)).toHaveCSS("opacity", step === 5 ? "0" : "0.85");
      await expect(page.locator(`${at("dailyTree")} > [data-kind="sparks"]`)).toHaveCSS("opacity", step === 5 ? "0" : "1");
      const before = await boxOf(page, TREE);
      expect(await heightOf(page)).toBeCloseTo(GROUND, 0);
      await expectAllInPlace(page);
      expect(await boxOf(page, TREE)).toEqual(before);
    });

// The words are the longest in these: their column is higher than the scene in a low window, and then all of it scrolls.
for (const size of [...COMPUTERS, { width: 1101, height: 601 }])
  for (const language of ["fr", "uk", "be"])
    test(`the arch stands round the tree and beside the words at ${size.width}x${size.height} (${language})`, async ({ page }) => {
      await open(page, { size, language }, 2, 3);
      const arch = await boxOf(page, `${at("dailyTree")} > [data-kind="arch"]`);
      const tree = await boxOf(page, TREE);
      expect(Math.abs(middleOf(arch) - middleOf(tree))).toBeLessThan(1);
      expect(arch.y).toBeGreaterThan(endOf(await boxOf(page, `${WINDOW} [role="tablist"]`)));
      expect(endOf(arch)).toBeLessThan((await boxOf(page, ".dailyFoot")).y);
      expect((await linesIn(page, ".dailySide")).filter((line) => isOver(line, arch))).toEqual([]);
      // As large as the scene lets it be: the arch, the pedestal and the tree get smaller together.
      const scene = await boxOf(page, ".sceneStage");
      expect(arch.width / scene.width).toBeCloseTo(540 / 620, 2);
    });

test("in a season, whose window is lower, the pedestal is whole and under the tree", async ({ page }) => {
  for (const size of [LAPTOP, SMALL]) {
    await open(page, { size }, 2);
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "winter";
      document.documentElement.style.setProperty("--cap-top", "56px");
    });
    await expect.poll(async () => (await boxOf(page, WINDOW)).y).toBeGreaterThan(60);
    const pedestal = (await seenIn(page, "treeScene")).seen[0]!;
    expect(endOf(pedestal)).toBeLessThan((await boxOf(page, ".dailyFoot")).y);
    expect(await heightOf(page)).toBeCloseTo(LIFTED, 0);
    await page.goto("about:blank");
  }
});

test("the fruit hangs on the lifted tree as it did on the ground, and all of it is collected there", async ({ page }) => {
  const hangs = (): Promise<readonly number[]> =>
    page.locator(".treeBox").evaluate((box) => [...box.querySelectorAll(".treeFruit")].map((fruit) => Math.round(fruit.getBoundingClientRect().top - box.getBoundingClientRect().top)));
  await open(page, { size: OWNERS }, 2, 3);
  const onPedestal = await hangs();
  await page.locator(".treeFruit").first().click();
  await expect(page.locator(".treeFruit")).toHaveCount(0);
  expect(await heightOf(page)).toBeCloseTo(LIFTED, 0);
  await page.goto("about:blank");
  await open(page, { size: OWNERS }, 2, 3);
  await takeAway(page);
  expect(onPedestal).toHaveLength(3);
  expect(await hangs()).toEqual(onPedestal);
});

test("a sapling that grows leaves its pedestal and stands on the ground", async ({ page }) => {
  await open(page, { size: OWNERS }, 2, 3);
  await expect(objectOf(page, "treeScene")).toHaveCSS("opacity", "1");
  // The coins of the fruit pay for the step.
  await page.locator(".treeFruit").first().click();
  await page.locator(".treeWay .uiButton").click();
  // The question takes no answer in its first moment.
  await expect(async () => {
    await page.locator(".treeAsk .uiButton").last().click({ timeout: 1_000 });
    await expect(page.locator(TREE)).toHaveAttribute("src", /step-3/u, { timeout: 1_000 });
  }).toPass();
  await expect(objectOf(page, "treeScene")).toHaveCSS("opacity", "0");
  await expect.poll(() => heightOf(page)).toBeCloseTo(GROUND, 0);
});

// Bubbles has the least contrast of all looks.
for (const size of COMPUTERS)
  test(`words are read well over the light of the tree at ${size.width}x${size.height}`, async ({ page }) => {
    await open(page, { size, language: "uk" }, 1, 3);
    expect(await readBadly(page, `${WINDOW} :is(h2, p, b, small, .stepMark, .sideResult, .uiTab)`, 15)).toEqual([]);
  });

test("on a phone there is no decor, and the tree stands on the ground", async ({ page }) => {
  for (const step of PEDESTAL.steps) {
    await open(page, { size: PHONE }, step);
    await expect(page.locator(".decor")).toHaveCount(0);
    expect(await heightOf(page)).toBeCloseTo(GROUND, 0);
    await page.goto("about:blank");
  }
});

test("the sparks in the arch twinkle, and stand still where motion is spared", async ({ page }) => {
  const twinkling = (): Promise<number> => page.locator(".decorSpark").evaluateAll((all) => all.filter((spark) => spark.getAnimations().some(({ playState }) => playState === "running")).length);
  await open(page, { size: OWNERS }, 1);
  await expect(page.locator(".decorSpark")).toHaveCount(5);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(await twinkling(), "in a browser test").toBe(0);

  await page.goto("about:blank");
  await page.addInitScript(() => void Object.assign(window, { __atmosphere: "on" }));
  await open(page, { size: OWNERS }, 1);
  await expect.poll(twinkling).toBe(5);
  const say = (motion: string): Promise<void> => page.locator(at("dailyTree")).evaluate((decor, said) => decor.setAttribute("data-motion", said), motion);
  await say("paused");
  await expect.poll(twinkling, "on a hidden page").toBe(0);
  await say("on");
  await page.evaluate(() => document.documentElement.setAttribute("data-theme-motion", "static"));
  await expect.poll(twinkling, "on a spared computer").toBe(0);
  await page.evaluate(() => document.documentElement.removeAttribute("data-theme-motion"));
  await expect.poll(twinkling).toBe(5);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(twinkling, "with less motion").toBe(0);
});
