import { expect, type Locator, type Page } from "@playwright/test";

import { PLACES, type Box, type PlaceName } from "../../apps/web/lib/decor/places";
import { bot, free, human, playingTable, roomFrame, stateFrame } from "../../apps/web/test/classic/rooms/frames";
import { CLASSIC_RUN, CLASSIC_RUN_NOTE } from "./classic-run";
import { at, expectInside, isOver, LAPTOP, openFrom, OWNERS, PHONE, seenIn, SMALL, type Size } from "./decor-parts";
import { GAMES } from "./full-tables";
import { readings } from "./readable";
import { test } from "./strong-computer";
import { mockUpdate, openAt, type UpdateWorld } from "./update-mocks";

// The decor of the tables: loose tiles at both outer sides, and light. At a table the game comes first, so
// they stand only in a window that is wider than the table, and step back while a match is on.

test.setTimeout(60_000);

const [DOMINO, CLASSIC, CUP] = GAMES;
const ONE_HOUR = 3_600_000;

/** Marta's room with one bot and two free seats. */
async function openWaitingRoom(page: Page, language = "en"): Promise<UpdateWorld> {
  await page.addInitScript((locale) => localStorage.setItem("domino-poker-locale", locale), language);
  const world = await mockUpdate(page, { place: "classic-room", signedIn: true, language });
  await openAt(page, "classic-room");
  await expect(page.locator(".classicFreeSeat")).toHaveCount(2);
  return world;
}

interface Table {
  readonly shell: string;
  readonly place: PlaceName;
  readonly open: (page: Page) => Promise<unknown>;
  /** Why this run does not have the table. */
  readonly missing?: string | false;
}

const TABLES: Readonly<Record<string, Table>> = {
  "a game against bots": {
    shell: ".spRoomBg",
    place: "table",
    open: async (page) => {
      await mockUpdate(page, { signedIn: true });
      await openFrom(page, ".playButton:not(.multiplayerButton)", ".spRoomBg");
    }
  },
  "a multiplayer room": { shell: ".mpRoomBg", place: "table", open: DOMINO.open },
  "a match of Classic Domino": { shell: ".classicScreen", place: "table", open: CLASSIC.open, missing: CLASSIC.skip && CLASSIC.note },
  "a room of Classic Domino that waits for players": { shell: ".classicScreen", place: "waitingRoom", open: openWaitingRoom, missing: !CLASSIC_RUN && CLASSIC_RUN_NOTE },
  "the Weekly Challenge": { shell: ".cupTableShell", place: "table", open: CUP.open, missing: CUP.skip && CUP.note }
};

/** How far a loose tile goes from its place while it floats. */
const FLOAT = 28;

/** All that stands on the table and round it: each part that holds no other, and the panels as a whole. */
const partsOf = (page: Page, shell: string): Promise<readonly (Box & { readonly name: string })[]> =>
  page.locator(`${shell} :is(.stageClip, .safeControls, .mpGameConnection) *`).evaluateAll((all) =>
    all
      .filter((part) => part.childElementCount === 0 || part.matches(".infoPanel, .classicPanel, .classicChatDock, .cupTableChatDock, button"))
      .filter((part) => part.closest(".decor") === null && part.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      .map((part) => ({ ...(part.getBoundingClientRect().toJSON() as Box), name: part.outerHTML.slice(0, 80) }))
  );

/** What the decor changes for the player: a button that stands elsewhere, or that a click no longer meets. Read in one go, for the game goes on meanwhile. */
const changedBy = (page: Page, place: PlaceName): Promise<string[]> =>
  page.locator(at(place)).evaluate((decor) => {
    const buttons = [...decor.parentElement!.querySelectorAll("button")].filter((button) => button.checkVisibility());
    const stand = (): string[] =>
      buttons.map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        const met = document.elementFromPoint(x + width / 2, y + height / 2);
        return `${button.className} at ${[x, y, width, height].join(" ")}, a click meets ${met?.className}`;
      });
    const now = stand();
    (decor as HTMLElement).style.display = "none";
    const before = stand();
    (decor as HTMLElement).style.display = "";
    return buttons.length === 0 ? ["no buttons"] : now.filter((line, nth) => line !== before[nth]);
  });

/** The narrowest window that has them, the owner's, and one much wider than a table. */
const WIDER_THAN_A_TABLE: readonly Size[] = [{ width: 1263, height: 601 }, { width: 1366, height: 650 }, OWNERS, { width: 2560, height: 1080 }];

for (const [name, { shell, place, open, missing }] of Object.entries(TABLES)) {
  test(`loose tiles lie beside ${name} and touch nothing of it`, async ({ page }) => {
    test.skip(Boolean(missing), missing || undefined);
    await page.setViewportSize(OWNERS);
    await open(page);
    for (const size of WIDER_THAN_A_TABLE) {
      await page.setViewportSize(size);
      await expect(page.locator(`${shell} > ${at(place)} > [data-kind="tiles"]`)).toHaveCount(2);
      await expect(async () => {
        const rows = await seenIn(page, place);
        expect(rows.region).toEqual({ x: 0, y: 0, ...size });
        expectInside(rows);
        const [left, right] = rows.seen.map(({ x, y, width, height }) => ({ x: x - FLOAT, y: y - FLOAT, width: width + 2 * FLOAT, height: height + 2 * FLOAT }));
        const parts = await partsOf(page, shell);
        expect(parts.length).toBeGreaterThan(20);
        expect(parts.filter((part) => isOver(part, left!) || isOver(part, right!))).toEqual([]);
      }).toPass({ timeout: 10_000 });
      expect(await changedBy(page, place)).toEqual([]);
    }
  });

  test(`${name} has nothing beside it where the table is as wide as the window`, async ({ page }) => {
    test.skip(Boolean(missing), missing || undefined);
    await page.setViewportSize(LAPTOP);
    await open(page);
    for (const size of [LAPTOP, { width: 1920, height: 1080 }, { width: 844, height: 390 }, PHONE]) {
      await page.setViewportSize(size);
      await expect(page.locator(`${shell} button`).filter({ visible: true }).first()).toBeVisible();
      await expect(page.locator(`${shell} > .decor`)).toHaveCount(0);
    }
  });
}

test("the Daily Pyramid has no decor at its table", async ({ page }) => {
  await page.setViewportSize(OWNERS);
  await openFrom(page, "[data-pyramid-branch]:visible", ".pyramidLayer");
  await page.locator(".pyrPlay").click();
  await expect(page.locator(".pyrTile")).toHaveCount(28);
  await expect(page.locator(".classicScreen .decor")).toHaveCount(0);
});

test("what falls in a season falls in front of the loose tiles", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize(OWNERS);
  await page.addInitScript(() => {
    Object.assign(window, { __atmosphere: "on", __seasons: ["winter"] });
    localStorage.setItem("domino-poker-theme", "winter");
  });
  await TABLES["a game against bots"]!.open(page);
  await expect(page.locator(".spRoomBg > .atmosphere")).toHaveCount(1);
  await expect(page.locator(at("table"))).toHaveCount(1);
  const layers = await page.locator(".spRoomBg").evaluate((shell) => {
    // When everything takes clicks, the browser tells what lies over what.
    const all = document.createElement("style");
    all.textContent = "* { pointer-events: auto !important }";
    document.head.append(all);
    const stack = document.elementsFromPoint(4, innerHeight / 2).filter((element) => element.parentElement === shell);
    all.remove();
    return stack.map((element) => element.className).filter((layer) => ["atmosphere", "decor"].includes(layer));
  });
  expect(layers).toEqual(["atmosphere", "decor"]);
});

/** The words that are read worse with the decor than without it, of those that have little to spare: 4.5 is the least there should be. */
async function worseWithDecor(page: Page, words: Locator): Promise<readonly string[]> {
  await expect(page.locator(".decorPicture:not([data-ready])")).toHaveCount(0);
  // A paid look has a background that moves: between the two pictures a bubble could come under a word.
  await page.evaluate(() => document.documentElement.setAttribute("data-theme-motion", "static"));
  // Another look has another background, and it takes a while to come.
  await page.locator(".gameShell").evaluate(async (shell) => {
    const background = new Image();
    background.src = /url\("(.+?)"\)/.exec(getComputedStyle(shell).backgroundImage)![1]!;
    await background.decode();
    await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
  });
  const withLight = await readings(page, words);
  await page.addStyleTag({ content: ".decor { display: none }" });
  const without = await readings(page, words);
  await expect(page.locator("html")).toHaveAttribute("data-theme-motion", "static");
  expect(withLight.length).toBeGreaterThan(8);
  return withLight.flatMap(({ words: line, contrast }, nth) => (contrast < Math.min(6, without[nth]!.contrast - 0.1) ? [`${line}: ${contrast}, without it ${without[nth]!.contrast}`] : []));
}

for (const theme of ["bubbles", "twilight"])
  test(`the light behind a multiplayer table does not reach the words round it (${theme})`, async ({ page }) => {
    await page.setViewportSize(OWNERS);
    await page.addInitScript(() => localStorage.setItem("domino-poker-locale", "be"));
    // The account wears the standard look: once that is known, the test takes another.
    const worn = page.waitForResponse((response) => response.url().endsWith("/store/loadout"));
    await DOMINO.open(page);
    await worn;
    await expect(async () => {
      await page.evaluate((look) => document.documentElement.setAttribute("data-theme", look), theme);
      await page.waitForTimeout(300);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme, { timeout: 100 });
    }).toPass();
    await expect(page.locator(at("table"))).toBeVisible();
    expect(await worseWithDecor(page, page.locator(".playerStats, .playerStats *"))).toEqual([]);
  });

test.describe("a room of Classic Domino", () => {
  test.skip(!CLASSIC_RUN, CLASSIC_RUN_NOTE);
  test.beforeEach(({ page }) => page.setViewportSize(OWNERS));

  /** How strong the two rows are. */
  const rows = (page: Page, place: PlaceName) => page.locator(`${at(place)} > [data-kind="tiles"]`).evaluateAll((all) => all.map((row) => Number(getComputedStyle(row).opacity)));

  test("the loose tiles step back once the match begins", async ({ page }) => {
    const world = await openWaitingRoom(page);
    await expect(page.locator(at("waitingRoom"))).toBeVisible();
    const before = await rows(page, "waitingRoom");
    expect(Math.min(...before)).toBeGreaterThan(0.7);
    const now = Date.now();
    world.tell(roomFrame({ state: "PLAYING", seats: [human("Marta"), bot, bot, bot] }, 0, now) as never);
    world.tell(stateFrame(playingTable({ turnClock: { opensAt: now, endsAt: now + ONE_HOUR } }), 0, now) as never);
    await expect(page.locator(at("table"))).toBeVisible();
    await expect(page.locator(at("waitingRoom"))).toHaveCount(0);
    expect(Math.max(...(await rows(page, "table")))).toBeLessThanOrEqual(0.4);
  });

  test("each seat that the player can fill is lit from behind", async ({ page }) => {
    const world = await openWaitingRoom(page);
    // It needs no room beside the table.
    for (const size of [...WIDER_THAN_A_TABLE, LAPTOP, SMALL, { width: 1920, height: 1080 }]) {
      await page.setViewportSize(size);
      await expect(page.locator(`.classicFreeSeat > ${at("freeSeat")} > .decorPiece`)).toHaveCount(2);
      const apart = await page.locator(".classicFreeSeat").evaluateAll((seats) =>
        seats.map((seat) => {
          const [one, light] = [seat, seat.querySelector(".decorPiece")!].map((element) => element.getBoundingClientRect());
          return { wider: light!.width / one!.width, off: Math.hypot(one!.x + one!.width / 2 - light!.x - light!.width / 2, one!.y + one!.height / 2 - light!.y - light!.height / 2) };
        })
      );
      for (const { wider, off } of apart) {
        expect(wider).toBeGreaterThan(1.5);
        expect(off).toBeLessThan(1);
      }
    }
    await page.setViewportSize(PHONE);
    await expect(page.locator(at("freeSeat"))).toHaveCount(0);
    await page.setViewportSize(OWNERS);
    await expect(page.locator(at("freeSeat"))).toHaveCount(2);
    // In somebody else's room a free seat waits for others.
    world.tell(roomFrame({ expiresAt: Date.now() + ONE_HOUR, seats: [human("Janis"), human("Marta"), free, free] }, 1, Date.now()) as never);
    await expect(page.locator(".classicFreeSeat:disabled")).toHaveCount(2);
    await expect(page.locator(at("freeSeat"))).toHaveCount(0);
  });

  for (const [theme, size] of [[null, OWNERS], ["bubbles", OWNERS], [null, LAPTOP], ["bubbles", LAPTOP]] as const)
    test(`the light takes nothing from the words of a room that waits (${theme ?? "the standard look"}, ${size.width}x${size.height})`, async ({ page }) => {
      await page.setViewportSize(size);
      await openWaitingRoom(page, "be");
      await expect(page.locator(at("freeSeat"))).toHaveCount(2);
      await page.evaluate((look) => look !== null && document.documentElement.setAttribute("data-theme", look), theme);
      expect(await worseWithDecor(page, page.locator(".classicScreen :is(h2, p, span, button, input)"))).toEqual([]);
    });
});

test("a multiplayer room that waits keeps the loose tiles of the lobby, and nothing else of its decor", async ({ page }) => {
  await page.setViewportSize(OWNERS);
  await mockUpdate(page, { place: "mp-room", signedIn: true });
  await openAt(page, "mp-room");
  const pieces = page.locator(`${at("mpShell")} > .decorPiece`);
  const seen = () => pieces.evaluateAll((all) => all.filter((piece) => piece.checkVisibility()).map((piece) => ({ kind: (piece as HTMLElement).dataset.kind, box: piece.getBoundingClientRect().toJSON() as Box })));
  await expect(page.locator(".mpWaitingRoom")).toBeVisible();
  await expect(pieces).toHaveCount(PLACES.mpShell.pieces.length);
  const inTheRoom = await seen();
  expect(inTheRoom.map(({ kind }) => kind)).toEqual(["tiles", "tiles"]);
  const content = await page.locator(".mpWaitingRoom, .mpLobbyHeader > *").evaluateAll((all) => all.map((part) => part.getBoundingClientRect().toJSON() as Box));
  expect(content.filter((part) => inTheRoom.some(({ box }) => isOver(part, box)))).toEqual([]);

  await page.locator(".mpWaitingActions button").nth(2).click();
  await expect(page.locator(".mpLobbyColumns")).toBeVisible();
  const inTheLobby = await seen();
  expect(inTheLobby.length).toBeGreaterThan(2);
  expect(inTheLobby.filter(({ kind }) => kind === "tiles")).toEqual(inTheRoom);
});
