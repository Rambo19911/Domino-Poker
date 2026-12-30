import { getFullSet } from "@domino-poker/core";
import { expect, type Page } from "@playwright/test";

import { cloudWay, CLOUDS } from "../../apps/web/lib/crystal/livingCrystal";
import { THEME_IDS } from "../../apps/web/lib/theme";
import { tileLook } from "../../apps/web/lib/tileLook";
import { answersOf, signIn } from "./entrance-tables";
import { openRoomTable, type RoomMoment, type RoomTable } from "./room-table";
import { test } from "./strong-computer";
import { difference, measure, type Measured, measureTiles, painted } from "./tile-contrast";

// Light drifts in a tile of Living Crystal, and what the tile says is read in every moment of it: on each of the 28, in
// every state, as the light runs through its pips, under a pointer, and in every look of the game.
//
// TILE_NUMBERS=1 also prints what was measured, LIVING_MOMENTS=60 looks at more moments.

const LIVING = "reward.mat.living-crystal";
const isTold = process.env.TILE_NUMBERS !== undefined;
const MOMENTS = Number(process.env.LIVING_MOMENTS ?? 4);
/** Also for a tile that waits or may not be played: the light is no excuse. */
const LEAST = 4.5;
/** A tile without a pip that was found has no worst one, and is not read. */
const isRead = (contrast: number, where: string): void => {
  expect.soft(contrast, where).toBeGreaterThanOrEqual(LEAST);
  expect.soft(contrast, where).toBeLessThan(22);
};
const TILES = getFullSet().map((tile) => tileLook(tile, "open", { material: LIVING }).material!);

test.use({ deviceScaleFactor: 3 });

test.describe("in the picture of a page without its scripts", () => {
  test.use({ javaScriptEnabled: false });

  for (const { game, tile, like, states } of [
    { game: "poker", tile: ".dominoTile", like: "plain", states: ["plain", "trump", "ace", "off", "wait", "pick", "under a pointer"] },
    { game: "classic", tile: ".classicTile", like: "open", states: ["open", "off", "wait", "pick", "under a pointer"] }
  ] as const)
    test(`the pips are read on each of the 28 tiles, wherever its light is (${game})`, async ({ page }) => {
      test.setTimeout(120_000 + MOMENTS * 30_000);
      await page.goto(`/dev/tile-looks?game=${game}`);
      await painted(page);
      await page.evaluate(
        ({ all, like, states }) => {
          const sheet = document.createElement("div");
          Object.assign(sheet.dataset, { look: "every light", size: "all" });
          // A chosen tile stands higher, and shines: not over another.
          sheet.style.cssText = "display: grid; grid-template-columns: repeat(14, 80px); gap: 48px 8px";
          for (const state of states)
            for (const { shift, part } of all) {
              const isNear = state === "under a pointer";
              const copy = document.querySelector(`[data-look="Living Crystal"] [data-state="${isNear ? like : state}"]`)!.cloneNode(true) as HTMLElement;
              copy.dataset.state = state;
              if (isNear) copy.querySelector<HTMLElement>(".livingInside")!.dataset.near = "";
              copy.querySelector("figcaption")?.remove();
              copy.style.margin = "0";
              const tile = copy.querySelector<HTMLElement>(".dominoTile, .classicTile")!;
              const [x, y] = tile.matches(".dominoTile") ? [`${shift.x}px`, `${shift.y}px`] : [`${part.x * 100}%`, `${part.y * 100}%`];
              tile.style.setProperty("--m-x", x);
              tile.style.setProperty("--m-y", y);
              sheet.append(copy);
            }
          document.querySelector("main")!.replaceChildren(sheet);
        },
        { all: TILES, like, states: [...states] }
      );
      const worst: Record<string, number> = {};
      for (let moment = 0; moment < MOMENTS; moment++) {
        // The clouds go round each in a time of its own: any place of one meets any of the others.
        const lights = TILES.map(({ light }, nth) => CLOUDS.map((_, cloud) => cloudWay(light!, cloud).frames[(moment * (7 + 2 * cloud) + nth * (1 + cloud)) % 24]!.transform));
        await page.locator(tile).evaluateAll(
          (all, { lights, moment }) =>
            (all as HTMLElement[]).forEach((one, at) => {
              one.querySelectorAll<HTMLElement>(".livingCloud").forEach((cloud, nth) => (cloud.style.transform = lights[at % 28]![nth]!));
              // The pointer is somewhere else on each, and all over them in a few moments.
              const [across, down] = [(at * 0.31 + moment * 0.7549) % 1, (at * 0.47 + moment * 0.5698) % 1];
              one.querySelector<HTMLElement>(".livingPull")!.style.transform = `translate(${(across - 0.5) * one.offsetWidth * 0.8}px, ${(down - 0.5) * one.offsetHeight * 0.8}px)`;
            }),
          { lights, moment }
        );
        const measured = await measure(page, '[data-look="every light"]', tile);
        expect(measured).toHaveLength(states.length * 28);
        for (const { name, contrast } of measured) worst[name] = Math.min(worst[name] ?? Infinity, contrast);
      }
      if (isTold) console.log(game, MOMENTS, "moments", JSON.stringify(worst));
      for (const [state, contrast] of Object.entries(worst)) isRead(contrast, state);
    });

  test("the pips are read, and a trump and an ace are seen to be such, in every look of the game", async ({ page }) => {
    test.setTimeout(360_000);
    for (const theme of THEME_IDS)
      for (const room of ["sp", "mp"]) {
        await page.goto(`/dev/tile-looks?theme=${theme}&room=${room}`);
        const measured = await measure(page, '[data-look="Living Crystal"] [data-size="computer"]');
        const [plain, trump, ace] = ["plain", "trump", "ace"].map((state) => measured.find(({ name }) => name.endsWith(`computer, ${state}`))!) as [Measured, Measured, Measured];
        // A trump's line is as its edge, which nothing in the stone is; an ace's has gaps.
        const [asEdge, isDashed, isAce] = [difference(trump.mark, trump.edge), difference(ace.mark, trump.mark), difference(ace.mark, plain.mark)];
        if (isTold) console.log(theme, room, "line", trump.line.toFixed(1), "marks", [asEdge, isDashed, isAce].map(Math.round).join(" "), "pips", Math.min(...measured.map(({ contrast }) => contrast)).toFixed(1));
        expect.soft(trump.line, `${theme}, ${room}`).toBeGreaterThanOrEqual(3);
        expect.soft(asEdge, `${theme}, ${room}: a trump's line`).toBeLessThan(8);
        expect.soft(isDashed, `${theme}, ${room}: an ace beside a trump`).toBeGreaterThan(8);
        expect.soft(isAce, `${theme}, ${room}: an ace beside a plain tile`).toBeGreaterThan(15);
        for (const { name, contrast } of measured) isRead(contrast, `${theme}, ${room}: ${name}`);
      }
  });
});

test.describe("at a table", () => {
  test.use({ locale: "en-GB", contextOptions: { reducedMotion: "no-preference" } });

  const HAND = { done: 0, hand: [[1, 1], [6, 6], [2, 5], [3, 3], [1, 5], [2, 4], [0, 6]], first: 1 } as const satisfies Partial<RoomMoment>;

  async function open(page: Page, moment: RoomMoment): Promise<RoomTable> {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.addInitScript(() => void ((window as { __atmosphere?: string }).__atmosphere = "on"));
    await signIn(page);
    const table = await openRoomTable(page, moment, [], answersOf({ material: LIVING }), [0, 1, 2, 3].map(() => ({ loadout: { material: LIVING } })));
    await painted(page);
    return table;
  }

  /** A flare is over in little more than a second, which a busy computer needs for one picture: it waits for its moments from its start. */
  const holdFlares = (page: Page): Promise<unknown> =>
    page.addInitScript(() => {
      const { animate } = Element.prototype;
      Element.prototype.animate = function (...how) {
        const motion = animate.apply(this, how);
        if (this.matches(".livingFlare, .livingBurst")) motion.pause();
        return motion;
      };
    });

  /** The light stands: that of a flare at `part` of its way, and each cloud `clock` ms further. How many of a flare were found. */
  const hold = (page: Page, part: number, clock: number): Promise<number> =>
    page.evaluate(
      ([part, clock]) => {
        const of = (light: string) => document.getAnimations().filter(({ effect }) => (effect as KeyframeEffect).target?.matches(light));
        const flares = of(".livingFlare, .livingBurst");
        for (const motion of [...flares, ...of(".livingCloud")]) motion.pause();
        for (const motion of flares) motion.currentTime = part! * Number(motion.effect!.getTiming().duration);
        for (const motion of of(".livingCloud")) motion.currentTime = Number(motion.currentTime) + clock!;
        return flares.length;
      },
      [part, clock]
    );

  test("the pips of a tile that comes down are read while the light runs through them", async ({ page }) => {
    test.setTimeout(120_000);
    await holdFlares(page);
    const table = await open(page, { ...HAND, trick: [], turn: 1 });
    // A plain tile, an ace and a trump come down together.
    table.show({ ...HAND, trick: [[5, 4], [5, 5], [1, 4]], turn: 0 });
    await expect(page.locator(".livingFlare")).toHaveCount(3);
    // They come out of nothing: a picture taken before they have come shows none of their pips.
    await page.locator(".playedTileWithLabel").evaluateAll((tiles) => Promise.all(tiles.flatMap((tile) => tile.getAnimations()).map((motion) => motion.finished)));
    const worst: Record<string, number> = {};
    for (const [nth, part] of [0.08, 0.15, 0.22, 0.3, 0.38, 0.5, 0.7].entries()) {
      expect(await hold(page, part, nth * 5_300)).toBe(6);
      const measured = await measureTiles(page.locator(".playedTileWithLabel .dominoTile"), await page.screenshot());
      expect(measured).toHaveLength(3);
      worst[part] = Math.min(...measured.map(({ contrast }) => contrast));
    }
    if (isTold) console.log("flare", JSON.stringify(worst));
    for (const [part, contrast] of Object.entries(worst)) isRead(contrast, `at ${part}`);
  });

  test("the light comes to a pointer, the pips over it are read, and it goes again", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, { ...HAND, trick: [], turn: 0 });
    const tile = page.locator(".humanTileButton .dominoTile").nth(1);
    const { x, y, width, height } = (await tile.boundingBox())!;
    const pull = tile.locator(".livingPull");
    const worst: number[] = [];
    for (const [across, down] of [[0.3, 0.2], [0.5, 0.5], [0.7, 0.72]] as const) {
      await page.mouse.move(x + across * width, y + down * height);
      await expect(pull).toHaveCSS("opacity", "0.94");
      await page.waitForTimeout(250);
      const at = await pull.evaluate((light) => light.getBoundingClientRect().toJSON() as DOMRect);
      expect(Math.hypot(at.x - x - across * width, at.y - y - down * height)).toBeLessThan(1);
      worst.push(...(await measureTiles(tile, await page.screenshot())).map(({ contrast }) => contrast));
    }
    if (isTold) console.log("pointer", JSON.stringify(worst));
    for (const contrast of worst) isRead(contrast, "under a pointer");
    await page.mouse.move(5, 5);
    await expect(pull).toHaveCSS("opacity", "0");
  });
});
