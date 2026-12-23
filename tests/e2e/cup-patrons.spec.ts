import { expect, test, type Locator, type Page } from "@playwright/test";

import { patronsOf } from "../../apps/web/test/cup/views";
import { CUP_RUN, CUP_RUN_NOTE, mockCup, mockLive, STATES, type CupSetup, type CupWorld, type RecordedFrame } from "./cup-mocks";
import { coveredBy, GAMES, SIZES, type Size } from "./full-tables";

// The patrons of the Weekly Cup: who gave to its prizes, the window coins are given in, and the
// seal by their names. The cup's server is played by the test; that a lost network takes no coins
// twice on the real one is in cup-patrons-live.spec.ts.
//
// PATRON_SHOTS_DIR names a folder to also write pictures to.

const shots = process.env.PATRON_SHOTS_DIR;
const LANGUAGES = shots === undefined ? ["en"] : ["en", "lv"];

test.use({ timezoneId: "Europe/Riga", locale: "en-GB", contextOptions: { reducedMotion: "reduce" } });
test.skip(!CUP_RUN, CUP_RUN_NOTE);

const RICH = 1_400_000;
const giver = (count: number, gave?: number): CupSetup => ({ ...STATES.registered, view: { ...STATES.registered.view, balance: RICH, patrons: patronsOf(count), ...(gave === undefined ? {} : { gave }) } });

const section = (page: Page): Locator => page.locator(".cupPatrons");
const giving = (page: Page): Locator => page.locator(".cupDonate");
const give = (page: Page): Locator => giving(page).locator(".cupDonateGive");

async function openCup(page: Page, setup: CupSetup, size: Size, language = "en"): Promise<CupWorld> {
  await page.setViewportSize(size);
  await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
  const world = await mockCup(page, setup);
  await page.goto("/");
  await page.locator("[data-cup-branch]:visible").click();
  await expect(section(page)).toBeVisible();
  return world;
}

async function openGiving(page: Page): Promise<void> {
  await section(page).locator(".cupPatronsGive").click();
  await expect(giving(page)).toBeVisible();
}

async function shoot(page: Page, name: string, { width }: Size): Promise<void> {
  if (shots === undefined) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${shots}/${name}-${width}.png` });
}

/** All of it is in the browser's window, and nothing of it is cut off or has to be scrolled to. */
async function expectWhole(dialog: Locator, size: Size): Promise<void> {
  await dialog.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  const at = (await dialog.boundingBox())!;
  expect(at.x).toBeGreaterThanOrEqual(0);
  expect(at.y).toBeGreaterThanOrEqual(0);
  expect(at.x + at.width).toBeLessThanOrEqual(size.width);
  expect(at.y + at.height).toBeLessThanOrEqual(size.height);
  expect(await dialog.evaluate((element) => [element.scrollHeight - element.clientHeight, element.scrollWidth - element.clientWidth].filter((over) => over > 1))).toEqual([]);
}

/** The digits of a text, whatever stands between them in the page's language. */
const numbersIn = (text: string): number[] => (text.match(/\d+(?:[\s\u00a0\u202f.,]\d{3})*/gu) ?? []).map((number) => Number(number.replace(/\D/gu, "")));

for (const size of SIZES) {
  for (const language of LANGUAGES) {
    test(`the overview and its windows at ${size.width}x${size.height}, ${language}`, async ({ page }) => {
      const world = await openCup(page, giver(0), size, language);
      const pool = page.locator(".cupPool");
      const sum = page.locator(".cupPay + .cupFine");
      for (const [name, setup] of [["none", giver(0)], ["one", giver(1)], ["twelve", giver(12, 50_000)]] as const) {
        world.view = setup.view;
        await page.reload();
        await expect(section(page)).toBeVisible();
        // The parts under the number come to the number.
        const parts = numbersIn(await sum.innerText());
        expect(parts).toHaveLength(name === "none" ? 2 : 3);
        expect(parts.reduce((all, part) => all + part, 0)).toBe(numbersIn(await pool.innerText())[0]);
        expect(await page.locator(".cupPane").evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
        await shoot(page, `overview-${name}-top-${language}`, size);
        await section(page).evaluate((element) => element.scrollIntoView({ block: "center" }));
        await shoot(page, `overview-${name}-${language}`, size);
      }

      await section(page).locator(".cupPatronsAll").click();
      const list = page.locator(".cupPatronsDialog");
      await expect(list.locator("li")).toHaveCount(12);
      expect(await list.locator(".cupPatronsScroll").evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      await shoot(page, `list-${language}`, size);
      await page.keyboard.press("Escape");
      await expect(list).toHaveCount(0);

      await openGiving(page);
      await expectWhole(giving(page), size);
      await shoot(page, `give-${language}`, size);
      await giving(page).locator(".cupDonateAmounts button").nth(1).click();
      await give(page).click();
      await expectWhole(giving(page), size);
      await shoot(page, `ask-${language}`, size);
      expect(world.donations).toEqual([]);
      world.onDonation = () => ({ refuse: "CUP_DONATIONS_CLOSED" });
      await give(page).click();
      await expect(giving(page).getByRole("status")).not.toBeEmpty();
      await expectWhole(giving(page), size);
      await shoot(page, `refused-${language}`, size);
    });
  }
}

test("what is read before giving is what is asked for, and the overview has it afterwards", async ({ page }) => {
  const world = await openCup(page, giver(1), SIZES[1]!);
  await openGiving(page);
  await expect(giving(page).locator(".cupDonateBalance")).toHaveText("1,400,000");
  await expect(give(page)).toHaveText("Give 50,000");
  await expect(giving(page).locator("dd")).toHaveText(["+25,000", "25,000"]);
  await expect(giving(page)).toContainText("If the challenge is cancelled, you get all of it back.");
  world.onDonation = () => ({ view: { ...giver(2, 50_000).view!, balance: RICH - 50_000 } });
  // Whoever presses twice pays once.
  world.commandDelayMs = 300;
  await give(page).dblclick();
  await expect(giving(page)).toHaveCount(0);
  expect(world.donations).toEqual([{ cupId: "cup-2026-W51", amount: 50_000, donationId: expect.stringMatching(/^[0-9a-f-]{36}$/u) }]);
  await expect(section(page).locator("li")).toHaveCount(2);
  await expect(section(page).locator(".cupPatronsGive")).toBeFocused();
});

test("a dear gift is asked about once more, and one there are no coins for cannot be given", async ({ page }) => {
  const world = await openCup(page, { ...STATES.registered, view: { ...STATES.registered.view, balance: 260_000 } }, SIZES[1]!);
  await openGiving(page);
  const amounts = giving(page).locator(".cupDonateAmounts button");
  await amounts.nth(2).click();
  await expect(giving(page).getByRole("status")).toHaveText("You need 740,000 more");
  await expect(give(page)).toHaveAttribute("aria-disabled", "true");
  await give(page).click({ force: true });
  await amounts.nth(1).click();
  await expect(giving(page).locator("dd")).toHaveText(["+125,000", "125,000"]);
  await give(page).click();
  await expect(giving(page).getByRole("status")).toHaveText("Give 250,000? You only get it back if the challenge is cancelled.");
  await giving(page).getByRole("button", { name: "Cancel" }).click();
  await expect(give(page)).toHaveText("Give 250,000");
  expect(world.donations).toEqual([]);
});

test("a gift nobody answered for is asked for again as the same one, also on a page loaded again; a refused one is over", async ({ page }) => {
  const world = await openCup(page, giver(1), SIZES[3]!);
  await openGiving(page);
  world.onDonation = () => ({ fail: "offline" });
  await give(page).click();
  await expect(giving(page).getByRole("status")).toHaveText("We couldn't confirm your gift. Give again: you won't pay twice.");
  // Too many requests say nothing of the gift before them.
  world.onDonation = () => ({ fail: "rate_limited" });
  await give(page).click();
  await expect(giving(page).getByRole("status")).toHaveText("Too many attempts. Try again in a few minutes.");
  await page.reload();
  await openGiving(page);
  world.onDonation = () => ({ refuse: "CUP_INSUFFICIENT_COINS" });
  await give(page).click();
  await expect(giving(page).getByRole("status")).toHaveText("You don't have enough coins for this gift.");
  expect(new Set(world.donations.map(({ donationId }) => donationId)).size).toBe(1);
  expect(world.donations).toHaveLength(4);
  await give(page).click();
  await expect.poll(() => world.donations.length).toBe(5);
  expect(world.donations[4]!.donationId).not.toBe(world.donations[0]!.donationId);
});

test("a guest is led to the login; a cup that has started takes nothing and still says who gave", async ({ page }) => {
  await openCup(page, { view: { guest: true, patrons: patronsOf(6) } }, SIZES[1]!);
  await section(page).locator(".cupPatronsGive").click();
  await expect(page.locator(".authDialog")).toBeVisible();
  await page.context().clearCookies();

  const other = await page.context().newPage();
  await openCup(other, { ...STATES.watching, view: { ...STATES.watching.view, patrons: patronsOf(6) } }, SIZES[1]!);
  await expect(section(other).locator("li")).toHaveCount(5);
  await expect(section(other).locator(".cupPatronsGive")).toHaveCount(0);
});

test("the list of everyone says when it did not load, and opens a patron's card in its place", async ({ page }) => {
  const world = await openCup(page, giver(12), SIZES[1]!);
  world.down = "server";
  await section(page).locator(".cupPatronsAll").click();
  const list = page.locator(".cupPatronsDialog");
  await expect(list.getByRole("alert")).toContainText("The list could not be loaded.");
  await expect(list.locator("li")).toHaveCount(5);
  world.down = null;
  await list.getByRole("button", { name: "Retry" }).click();
  await expect(list.locator("li")).toHaveCount(12);
  await list.locator(".openPlayer").first().click();
  await expect(page.locator(".playerCardDialog")).toBeVisible();
  await expect(list).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(list).toBeVisible();
});

/** The recorded cup with the seal on every third of its people. */
function withPatrons(frame: RecordedFrame): RecordedFrame {
  const mark = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(mark);
    if (typeof value !== "object" || value === null) return value;
    const marked = Object.fromEntries(Object.entries(value).map(([key, each]) => [key, mark(each)]));
    return "u" in marked && "a" in marked && !("cupId" in marked) && parseInt(String(marked.u).slice(0, 2), 16) % 3 === 0 ? { ...marked, patron: true } : marked;
  };
  return mark(frame) as RecordedFrame;
}

for (const size of SIZES) {
  test(`the seal stands at the end of a name in the cup's lists, ${size.width}x${size.height}`, async ({ page }) => {
    const { readFileSync } = await import("node:fs");
    const frames = JSON.parse(readFileSync(new URL("../../apps/web/test/cup/live/frames-heats.json", import.meta.url), "utf8")) as RecordedFrame[];
    await mockLive(page, [frames.map(withPatrons)]);
    await page.setViewportSize(size);
    await mockCup(page, { ...STATES.playing, at: 1_797_653_902_431 });
    await page.goto("/");
    await page.locator("[data-cup-branch]:visible").click();
    for (const [tab, row, name] of [["Players", ".cupPerson", ".cupPersonName"], ["Tables", ".cupSeat", ".cupSeatName"], ["Tables", ".cupRaceRow", ".cupRaceName"]] as const) {
      await page.getByRole("tab", { name: tab, exact: true }).click();
      if (row === ".cupSeat") await page.getByRole("button", { name: /^Heats/u }).click();
      const first = page.locator(row).filter({ has: page.locator(".patronBadge") }).first();
      await first.scrollIntoViewIfNeeded();
      await expect(first.getByRole("img", { name: "Patron" })).toBeVisible();
      const [seal, words] = await Promise.all([first.locator(".patronBadge").boundingBox(), first.locator(name).boundingBox()]);
      expect(seal).toMatchObject({ width: 16, height: 16 });
      expect(seal!.x - (words!.x + words!.width)).toBeGreaterThanOrEqual(0);
      expect(seal!.x - (words!.x + words!.width)).toBeLessThan(12);
      await shoot(page, `seal${row}`, size);
    }
  });

  test(`the seal at the table covers nothing of the game, ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await GAMES.find(({ game }) => game === "cup")!.open(page, { 0: { giftId: "gift.crown", count: 2 }, 2: { giftId: "gift.rose", count: 1 }, 3: { giftId: "gift.watch", count: 1 } });
    const seals = page.locator(".patronBadge");
    await expect(seals).toHaveCount(3);
    for (const seal of await seals.all()) {
      await expect(seal).toHaveAccessibleName("Patron");
      const inside = await seal.evaluate((element) => element.closest(".infoPanel, .mpmSummary")!.className);
      // It stands beside the name in the score, and is over nothing else.
      expect((await coveredBy(seal)).filter((what) => !what.startsWith(inside))).toEqual([]);
    }
    await shoot(page, "table", size);
  });
}
