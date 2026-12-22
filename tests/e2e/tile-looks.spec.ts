import { getFullSet } from "@domino-poker/core";
import { expect, test, type Page } from "@playwright/test";

import { tileLook } from "../../apps/web/lib/tileLook";

// What a tile is made of never hides what the game says of it. Measured in the picture the
// browser draws, on the page that shows every material in every state
// (apps/web/app/dev/tile-looks): the pips are read against the face right around them, and a
// tile that may not be played is told from one that may, in every theme.
//
// TILE_SHOTS_DIR names a folder to also write the page's pictures to.

const shots = process.env.TILE_SHOTS_DIR;

const MATERIALS = ["Walnut", "Obsidian", "Jade", "Marble", "Crystal", "Forged Gold"] as const;
const THEMES = ["default", "twilight", "rain", "pop-out", "confetti", "bubbles", "luminous"] as const;
const ROOMS = ["sp", "mp"] as const;

/** Text a player reads; a hand that waits is a little quieter; a tile that may not be played is only counted, like a drawing. */
const leastContrast = (name: string): number => (name.endsWith("off") ? 3 : name.endsWith("wait") ? 4 : 4.5);

// As sharp as a phone's screen: a pip there is 4 px wide, and its edge would be all that is measured.
// The page comes whole from the server; without its scripts nothing is drawn over it and nothing puts back what a test changes.
test.use({ deviceScaleFactor: 3, javaScriptEnabled: false });

async function open(page: Page, theme: string = "default", room: string = "sp", game: string = "poker"): Promise<void> {
  await page.goto(`/dev/tile-looks?theme=${theme}&room=${room}&game=${game}`);
  await page.evaluate(async () => {
    const pictures = [...document.querySelectorAll("[data-mat]")].flatMap((tile) => [...getComputedStyle(tile).backgroundImage.matchAll(/url\("([^"]+)"\)/g)].map(([, src]) => src!));
    await Promise.all([...new Set(pictures)].map((src) => Object.assign(new Image(), { src }).decode()));
  });
}

interface Measured {
  /** Where the tile is on the page: its material, size and state. */
  readonly name: string;
  /** The pip that is the hardest to see, against the place beside it that is the most like it. */
  readonly contrast: number;
  /** The middle colours of the pips, the edge and the face, in CIE Lab. */
  readonly pip: Lab;
  readonly edge: Lab;
  readonly face: Lab;
  /** A trump's or an ace's line inside the edge, against the face beside it: half of the line is better seen than this. */
  readonly line: number;
}
type Lab = readonly [number, number, number];

const difference = (a: Lab, b: Lab): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Measures the tiles of the looks chosen, Domino Poker's or Classic's, in one screenshot of the page. */
async function measure(page: Page, looks: string, kind: ".dominoTile" | ".classicTile" = ".dominoTile"): Promise<Measured[]> {
  const picture = (await page.screenshot({ animations: "disabled", fullPage: true })).toString("base64");
  return page.locator(`${looks} [data-state] ${kind}`).evaluateAll(async (tiles, data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    type Pixel = readonly [number, number, number];
    const light = ([r, g, b]: Pixel) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const lab = (found: readonly Pixel[]): [number, number, number] => {
      const [r, g, b] = [0, 1, 2].map((channel) => mean(found.map((pixel) => pixel[channel]!))) as [number, number, number];
      const root = (value: number) => (value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116);
      const [x, y, z] = [(0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505, light([r, g, b]), (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089].map(root) as [number, number, number];
      return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
    };
    return tiles.map((tile) => {
      const box = tile.getBoundingClientRect();
      const [left, top] = [Math.floor((box.left + scrollX) * devicePixelRatio), Math.floor((box.top + scrollY) * devicePixelRatio)];
      const [width, height] = [Math.ceil(box.width * devicePixelRatio), Math.ceil(box.height * devicePixelRatio)];
      const { data: bytes } = context.getImageData(left, top, width, height);
      const pixel = (x: number, y: number) => [0, 1, 2].map((channel) => linear(bytes[(y * width + x) * 4 + channel]! / 255)) as unknown as Pixel;
      const pips = [...tile.querySelectorAll(".pip, .classicHalf i.on")].map((pip) => {
        const at = pip.getBoundingClientRect();
        const r = (at.width / 2) * devicePixelRatio;
        return { x: (at.left + scrollX) * devicePixelRatio - left + r, y: (at.top + scrollY) * devicePixelRatio - top + r, r };
      });
      type Pip = (typeof pips)[number];
      const away = (pip: Pip, x: number, y: number) => Math.hypot(x + 0.5 - pip.x, y + 0.5 - pip.y) / pip.r;
      /** Every pixel from `from` to `to` radii away from the pip's middle, but not of another pip. */
      const around = (pip: Pip, from: number, to: number): Pixel[] => {
        const found: Pixel[] = [];
        for (let y = Math.floor(pip.y - to * pip.r); y <= pip.y + to * pip.r; y++)
          for (let x = Math.floor(pip.x - to * pip.r); x <= pip.x + to * pip.r; x++)
            if (away(pip, x, y) >= from && away(pip, x, y) <= to && !pips.some((other) => other !== pip && away(other, x, y) < 1.6)) found.push(pixel(x, y));
        return found;
      };
      const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const contrasts = pips.map((pip) => {
        const own = mean(around(pip, 0, 0.5).map(light));
        return Math.min(...around(pip, 1.6, 2.4).map((face) => contrast(own, light(face))));
      });
      const middle = Math.round(height / 4);
      const across = (from: number) => Math.floor((from * box.width * devicePixelRatio) / 80);
      const line = Array.from({ length: middle }, (_, at) => contrast(light(pixel(across(4), middle + at)), light(pixel(across(6.5), middle + at)))).sort((a, b) => a - b);
      const place = (name: string) => tile.closest<HTMLElement>(`[data-${name}]`)?.dataset[name] ?? "";
      return {
        name: `${place("look")}, ${place("size")}, ${place("state")}`,
        contrast: Math.min(...contrasts),
        pip: lab(pips.flatMap((pip) => around(pip, 0, 0.5))),
        edge: lab(Array.from({ length: middle }, (_, at) => pixel(across(1), middle + at))),
        face: lab(pips.flatMap((pip) => around(pip, 1.6, 2.4))),
        line: line[Math.floor(line.length / 2)]!
      };
    });
  }, picture);
}

for (const look of MATERIALS) {
  test(`${look}: the pips are read in every state and size`, async ({ page }) => {
    await open(page);
    const measured = await measure(page, `[data-look="${look}"]`);
    expect(measured).toHaveLength(12);
    if (shots !== undefined) for (const { name, contrast, pip, edge, face } of measured) console.log(name, contrast.toFixed(2), ...[pip, edge, face].map((lab) => lab.map(Math.round).join("/")));
    for (const { name, contrast } of measured) expect.soft(contrast, name).toBeGreaterThanOrEqual(leastContrast(name));
    // The same tile open and off, both without the theme's accent.
    for (const size of ["computer", "phone"]) {
      const [open, off] = ["plain", "off"].map((state) => measured.find(({ name }) => name === `${look}, ${size}, ${state}`)!) as [Measured, Measured];
      expect.soft(Math.max(difference(open.pip, off.pip), difference(open.face, off.face)), `${look}, ${size}: off beside open`).toBeGreaterThan(25);
    }
  });

  // On a phone a full line is of tiles 12 px wide: their pips are 2 px.
  test(`${look}: the pips are read on Classic's tiles, in the hand and at every size of the line`, async ({ page }) => {
    await open(page, "default", "sp", "classic");
    const measured = await measure(page, `[data-look="${look}"]`, ".classicTile");
    expect(measured).toHaveLength(2 * 4 + 4 * 3);
    if (shots !== undefined) for (const { name, contrast } of measured) console.log(name, contrast.toFixed(2));
    for (const { name, contrast } of measured) expect.soft(contrast, name).toBeGreaterThanOrEqual(leastContrast(name));
  });

  // Each tile shows another part of the picture, with other veins and lights in it.
  test(`${look}: the pips are read on each of the 28 tiles`, async ({ page }) => {
    await open(page);
    await page.locator(`[data-look="${look}"] [data-size="computer"] .dominoTile`).first().evaluate((_, { shifts, look: name }) => {
      const states = ["plain", "ace", "off", "wait"].map((state) => document.querySelector(`[data-look="${name}"] [data-size="computer"] [data-state="${state}"]`)!);
      const sheet = document.createElement("div");
      sheet.dataset.look = `every ${name}`;
      sheet.dataset.size = "computer";
      sheet.style.cssText = "display: grid; grid-template-columns: repeat(14, 80px); gap: 8px";
      for (const state of states)
        for (const { x, y } of shifts) {
          const copy = state.cloneNode(true) as HTMLElement;
          copy.querySelector("figcaption")!.remove();
          copy.style.margin = "0";
          copy.querySelector<HTMLElement>(".dominoTile")!.style.cssText = `--m-x: ${x}px; --m-y: ${y}px`;
          sheet.append(copy);
        }
      document.querySelector("main")!.replaceChildren(sheet);
    }, { look, shifts: getFullSet().map((tile) => tileLook(tile, "open", { material: `mat.${look === "Forged Gold" ? "gold" : look.toLowerCase()}` }).material!.shift) });
    const measured = await measure(page, `[data-look="every ${look}"]`);
    expect(measured).toHaveLength(4 * 28);
    for (const state of ["plain", "ace", "off", "wait"]) {
      const worst = Math.min(...measured.filter(({ name }) => name.endsWith(state)).map(({ contrast }) => contrast));
      if (shots !== undefined) console.log("every", look, state, worst.toFixed(2));
      expect.soft(worst, state).toBeGreaterThanOrEqual(leastContrast(state));
    }
  });
}

test("a trump is seen to be one on every material, in every theme's room", async ({ page }) => {
  test.setTimeout(180_000);
  for (const theme of THEMES)
    for (const room of ROOMS) {
      await open(page, theme, room);
      const trumps = (await measure(page, "[data-look]")).filter(({ name }) => name.endsWith("computer, trump") && !name.startsWith("Standard"));
      expect(trumps).toHaveLength(MATERIALS.length);
      if (shots !== undefined) console.log("line", theme, room, trumps.map(({ line }) => line.toFixed(1)).join(" "));
      for (const { name, line } of trumps) expect.soft(line, `${theme} ${room}: ${name}`).toBeGreaterThanOrEqual(3);
    }
});

test("pictures of the page", async ({ browser }) => {
  test.skip(shots === undefined, "TILE_SHOTS_DIR names no folder");
  test.setTimeout(240_000);
  for (const [width, height] of [[1920, 1080], [1366, 768], [390, 844]] as const) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: width === 390 ? 3 : 1, reducedMotion: "reduce", javaScriptEnabled: false });
    for (const theme of width === 1366 ? ["default"] : THEMES)
      for (const room of ROOMS)
        for (const game of ["poker", "classic"]) {
          await open(page, theme, room, game);
          await page.screenshot({ path: `${shots}/${width}-${theme}-${room}-${game}.png`, fullPage: true });
        }
    await page.close();
  }
});
