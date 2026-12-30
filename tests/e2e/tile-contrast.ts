import type { Locator, Page } from "@playwright/test";

// How well the pips of a tile are read, and how it is told from others: measured in the picture the browser draws.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

/** Text a player reads; a hand that waits is a little quieter; a tile that may not be played is only counted, like a drawing. */
export const leastContrast = (name: string): number => (name.endsWith("off") ? 3 : name.endsWith("wait") ? 4 : 4.5);

/** The tiles' pictures are there and drawn. A part that was put aside asks for its own again when it is shown. */
export async function painted(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const layers = [...document.querySelectorAll("[data-mat], [data-vault], .livingInside i")].flatMap((tile) => [getComputedStyle(tile), getComputedStyle(tile, "::before")]);
    const pictures = layers.flatMap(({ backgroundImage }) => [...backgroundImage.matchAll(/url\("([^"]+)"\)/g)].map(([, src]) => src!));
    await Promise.all([...new Set(pictures)].map((src) => Object.assign(new Image(), { src }).decode()));
  });
}

export interface Measured {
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
  /** The colour where that line is, on a tile that has none too. */
  readonly mark: Lab;
}
export type Lab = readonly [number, number, number];

export const difference = (a: Lab, b: Lab): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Measures the tiles of the looks chosen, Domino Poker's or Classic's, in one screenshot of the page. */
export async function measure(page: Page, looks: string, kind: ".dominoTile" | ".classicTile" = ".dominoTile"): Promise<Measured[]> {
  const tiles = page.locator(`${looks} [data-state] ${kind}`);
  // A picture of the whole page takes a computer without a graphics card many seconds: what is not measured is put aside.
  await tiles.evaluateAll((all) => {
    for (const part of document.querySelectorAll<HTMLElement>("[data-look], [data-size], [data-state]")) part.hidden = !all.some((tile) => part.contains(tile));
    document.head.insertAdjacentHTML("beforeend", "<style>[hidden] { display: none !important }</style>");
  });
  await painted(page);
  return measureTiles(tiles, await page.screenshot({ animations: "disabled", fullPage: true }));
}

/** The same of any tiles, as they are in a picture of the whole page. */
export function measureTiles(tiles: Locator, picture: Buffer): Promise<Measured[]> {
  return tiles.evaluateAll(async (tiles, data) => {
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
      // Not those of the light that lies over them for a moment.
      const all = [...tile.querySelectorAll(".pip, .classicHalf i.on")].filter((pip) => pip.closest(".livingFlare") === null);
      const pips = all.map((pip) => {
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
        line: line[Math.floor(line.length / 2)]!,
        mark: lab(Array.from({ length: middle }, (_, at) => pixel(across(4), middle + at)))
      };
    });
  }, picture.toString("base64"));
}
