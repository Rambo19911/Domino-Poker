import { expect, type Page } from "@playwright/test";

import { GRAND_SHEET, looksOf, openBots, openBotsInTurn, openClassic, openCup, openRoom, openSolo, PLAYERS } from "./entrance-tables";
import { test } from "./strong-computer";

// Grand Entrance as it is seen at a table: the gate through which its player comes, that nobody waits for it, and that
// nothing of it is left. Classic Domino's part runs with CLASSIC_E2E=1, the Weekly Cup's with CUP_E2E=1.

const [CLASSIC_RUN, CUP_RUN] = [process.env.CLASSIC_E2E === "1", process.env.CUP_E2E === "1"];
const COMPUTER = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
const OWN_TILES = ".humanTileButton, .mpmHandTile, .classicHand button";

test.use({ locale: "en-GB", viewport: COMPUTER, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" } });
test.beforeEach(({ page }) => page.addInitScript(() => void ((window as unknown as { __atmosphere: string }).__atmosphere = "on")));

const gates = (page: Page) => page.locator(".gate");
/** Of the four players at the table, how many cannot be seen. */
const unseen = (page: Page): Promise<number> => page.locator(PLAYERS).evaluateAll((all) => all.filter((player) => player.dataset.entrance !== undefined || getComputedStyle(player).opacity !== "1" || player.getAnimations().length > 0).length);

type Box = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
/** The stone of each gate that stands, its steps and its pillars, by the name on it. */
async function stones(page: Page): Promise<Readonly<Record<string, Box>>> {
  const all = await gates(page).evaluateAll((every) =>
    every.map((gate) => {
      const parts = [...gate.querySelectorAll(".gateGround i")].map((part) => part.getBoundingClientRect());
      const [left, right] = [Math.min(...parts.map((part) => part.left)), Math.max(...parts.map((part) => part.right))];
      return [gate.querySelector(".gateName")!.textContent!, { left, right, top: Math.min(...parts.map((part) => part.top)), bottom: Math.max(...parts.map((part) => part.bottom)) }] as const;
    })
  );
  return Object.fromEntries(all);
}
const boxes = (page: Page, selector: string): Promise<Box[]> => page.locator(selector).evaluateAll((all) => all.map((one) => (({ left, right, top, bottom }) => ({ left, right, top, bottom }))(one.getBoundingClientRect())));
const meet = (one: Box, other: Box): boolean => one.left < other.right && one.right > other.left && one.top < other.bottom && one.bottom > other.top;

/** What a press in the middle of each tile of the player meets: the tile, or what lies over it. */
const coveredTiles = (page: Page): Promise<string[]> =>
  page.locator(OWN_TILES).evaluateAll((tiles) =>
    tiles.flatMap((tile) => {
      const { x, y, width, height } = tile.getBoundingClientRect();
      const met = document.elementFromPoint(x + width / 2, y + height / 2);
      return met !== null && tile.contains(met) ? [] : [met?.className.toString() ?? "nothing"];
    })
  );

/** Nobody is missing, no gate is left, and nothing of one lies on the table or can be met by a press. */
async function isAsAlways(page: Page, timeout = 5_000): Promise<void> {
  await expect(gates(page)).toHaveCount(0, { timeout });
  await expect.poll(() => unseen(page)).toBe(0);
  expect(await page.locator(".gateDawn, [data-entrance]").count()).toBe(0);
}

test("in a room of two who wear it each comes through their own gate, one after the other, and the table is as always after them", async ({ page }) => {
  const { starts } = await openRoom(page, looksOf([0, 1]));
  /** Whose places the stone of a gate stands at, asked while it stands. */
  const standsAt = async (name: string): Promise<string[]> => {
    const gate = (await stones(page))[name];
    const places = page.locator(".fixedStage .playerProfileWrap");
    const met = gate === undefined ? [] : (await boxes(page, ".fixedStage .playerProfileWrap")).map((place) => meet(gate, place));
    return (await places.allInnerTexts()).filter((_, nth) => met[nth]).map((text) => (text.includes(name) ? name : text));
  };
  await expect.poll(() => standsAt("Janis"), { intervals: [100] }).toEqual(["Janis"]);
  await expect.poll(() => standsAt("Marta"), { intervals: [100] }).toEqual(["Marta"]);
  // The player's own stands beside their tiles, not on them.
  const own = (await stones(page)).Marta!;
  expect((await boxes(page, OWN_TILES)).filter((tile) => meet(own, tile))).toEqual([]);
  await isAsAlways(page, 8_000);
  starts();
  await expect(page.locator(".humanTileButton:enabled").first()).toBeVisible();
  expect(await coveredTiles(page)).toEqual([]);
});

test("whoever comes is before their gate, not behind it: also with a plate that lies under the tiles at their place", async ({ page }) => {
  await openRoom(page, looksOf([0, 1], true, { plate: "reward.plate.crystal" }));
  await expect(gates(page)).toHaveCount(1);
  const [gate, player] = await page.evaluate(() => [".gate", '[data-entrance="comes"]'].map((one) => Number(getComputedStyle(document.querySelector(one)!).zIndex)));
  expect(player).toBeGreaterThan(gate!);
});

test.describe("on a phone", () => {
  test.use({ viewport: PHONE });

  test("two stand at once, both whole on the screen, and a turn that begins takes them away from the tiles", async ({ page }) => {
    const { starts } = await openRoom(page, looksOf([0, 2]));
    // Both at one moment, before the first of them shuts: as small as a phone's players are.
    const isWhole = ({ left, right }: Box): boolean => left >= -1 && right <= PHONE.width + 1 && right - left > 150 && right - left < 260;
    await expect.poll(async () => Object.values(await stones(page)).map(isWhole), { intervals: [50] }).toEqual([true, true]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // What a press meets where they stand is never a part of them.
    expect((await coveredTiles(page)).filter((met) => met.includes("gate"))).toEqual([]);
    starts();
    await isAsAlways(page, 1_500);
    await expect.poll(() => coveredTiles(page)).toEqual([]);
  });

  test("against bots the gate has given way to the tiles when it is the player's turn to bid", async ({ page }) => {
    await openBots(page, looksOf([0]));
    await expect(gates(page)).toHaveCount(1);
    await expect(page.locator(".bidDialog")).toBeVisible({ timeout: 15_000 });
    await isAsAlways(page, 1_000);
  });
});

test("a bid that is pressed while the gate stands counts", async ({ page }) => {
  await openBotsInTurn(page, looksOf([0]));
  await expect(gates(page)).toHaveCount(1);
  await page.locator(".bidDialog .bidButton:enabled").nth(2).click();
  expect(await gates(page).count(), "the gate still stands").toBe(1);
  await expect(page.locator(".bidDialog")).toHaveCount(0);
  await expect(page.locator(PLAYERS).filter({ hasText: "Marta" })).toBeVisible();
  await isAsAlways(page);
});

test.describe("a gate that can not be", () => {
  test("holds nobody up: with a picture that never comes all are seen, and the game goes on", async ({ page }) => {
    let asked = 0;
    // Neither an answer nor a refusal.
    await page.route(`**${GRAND_SHEET}`, () => void (asked += 1));
    const { starts } = await openRoom(page, looksOf([0, 1, 2, 3]));
    await expect.poll(() => asked).toBe(1);
    // The last of them is due 4.85 s after the first is told of.
    await expect.poll(() => unseen(page), { timeout: 7_000 }).toBe(0);
    expect(await gates(page).count()).toBe(0);
    starts();
    await expect(page.locator(".humanTileButton:enabled").first()).toBeVisible();
    expect(await coveredTiles(page)).toEqual([]);
  });

  test("hides nobody who has less motion, and nothing is loaded for it", async ({ page }) => {
    const asked: string[] = [];
    page.on("request", (request) => void (request.url().includes("/entrance/") && asked.push(request.url())));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openRoom(page, looksOf([0, 1]));
    for (let nth = 0; nth < 6; nth++) {
      expect([await unseen(page), await gates(page).count()]).toEqual([0, 0]);
      await page.waitForTimeout(250);
    }
    expect(asked).toEqual([]);
  });

  test("is over when the page is hidden: who was still to come is there when the player looks again", async ({ page }) => {
    await openRoom(page, looksOf([0, 1, 2]));
    await expect(gates(page)).toHaveCount(1);
    expect(await unseen(page)).toBe(3);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await isAsAlways(page, 1_000);
    await page.waitForTimeout(2_000);
    await isAsAlways(page, 1);
  });
});

test.describe("Classic Domino", () => {
  test.skip(!CLASSIC_RUN, "needs a client built with Classic Domino on: CLASSIC_E2E=1");

  test("a connection that breaks and comes back leaves nobody missing, and no gate plays twice", async ({ page }) => {
    // The gates that have stood, by the names on them. On the development server React draws each of them twice, some ms apart.
    await page.addInitScript(() => {
      const born = new Map<Node, number>();
      const stood: string[] = [];
      Object.assign(window, { __stood: stood });
      const isGate = (node: Node): node is HTMLElement => node instanceof HTMLElement && node.classList.contains("gate");
      new MutationObserver((all) => {
        for (const { addedNodes, removedNodes } of all) {
          for (const gate of [...addedNodes].filter(isGate)) born.set(gate, performance.now());
          for (const gate of [...removedNodes].filter(isGate)) if (performance.now() - born.get(gate)! > 500) stood.push(gate.querySelector(".gateName")!.textContent!);
        }
      }).observe(document, { childList: true, subtree: true });
    });
    const { drops } = await openClassic("classic")(page, looksOf([0, 1]));
    await expect(gates(page)).toHaveCount(1);
    await drops();
    await expect(page.locator(PLAYERS)).toHaveCount(4);
    await expect.poll(() => unseen(page), { timeout: 9_000 }).toBe(0);
    await isAsAlways(page);
    expect(await page.evaluate(() => (window as unknown as { __stood: string[] }).__stood)).toEqual(["Janis", "Marta"]);
  });

  test("who comes in the middle of the countdown sees everybody, and no gate", async ({ page }) => {
    await openClassic("classic")(page, looksOf([0, 1, 2]), 6_000);
    for (let nth = 0; nth < 6; nth++) {
      expect([await unseen(page), await gates(page).count()]).toEqual([0, 0]);
      await page.waitForTimeout(250);
    }
  });

  test("a turn that begins ends the gates at once", async ({ page }) => {
    const { starts } = await openClassic("classic")(page, looksOf([0, 1, 2, 3]));
    await expect(gates(page)).toHaveCount(2);
    starts();
    await isAsAlways(page, 1_000);
    await expect.poll(() => coveredTiles(page)).toEqual([]);
  });

  test("against bots no press on the player's tiles meets the gate that stands beside them", async ({ page }) => {
    await openSolo("classic")(page, looksOf([0]));
    await expect(gates(page)).toHaveCount(1);
    expect((await coveredTiles(page)).filter((met) => met.includes("gate"))).toEqual([]);
    await isAsAlways(page);
  });
});

test.describe("the Weekly Cup", () => {
  test.skip(!CUP_RUN, "needs a client built with the cup on: CUP_E2E=1");

  test("opens its gates in the last ten seconds, and hides nobody who has been seen before that", async ({ page }) => {
    const { starts } = await openCup(page, looksOf([0, 1]));
    expect([await unseen(page), await gates(page).count()]).toEqual([0, 0]);
    await page.waitForTimeout(1_500);
    expect([await unseen(page), await gates(page).count()]).toEqual([0, 0]);
    await expect(gates(page).filter({ hasText: "Janis" })).toHaveCount(1, { timeout: 6_000 });
    await expect(gates(page).filter({ hasText: "Marta" })).toHaveCount(1);
    starts();
    await isAsAlways(page, 1_000);
  });
});
