import type { Locator, Page } from "@playwright/test";

import { andPicturesCome } from "./pictures-come";

// How well words can be read where they stand: the contrast of each with what is really
// drawn behind it, taken from a picture of the page without them.
//
// Not a `*.spec.ts` file, so Playwright does not collect it as a test.

export interface Reading {
  readonly words: string;
  /** The contrast with what is right around the letters, a halo of theirs included, but for its worst 5 %. */
  readonly contrast: number;
  /** An icon, large letters (24 px, or 18.66 px in bold), or words of the second rank: they are read at less contrast. */
  readonly easy: boolean;
}

/** What of `parts` has words of its own on the screen now, or is an icon drawn in one colour, and how well each is read. A control that is disabled is not there to be read, but for one that is asked for by itself (`evenOff`). */
export async function readings(page: Page, parts: Locator, evenOff = false): Promise<Reading[]> {
  const lines = await parts.evaluateAll((all, evenOff) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = "var(--text-secondary)";
    const second = getComputedStyle(probe).color;
    probe.remove();
    return all.flatMap((part) => {
      const { color, fontSize, fontWeight, stroke, fill } = getComputedStyle(part);
      const icon = part.matches("svg") && [stroke, fill].includes(color);
      const own = [...part.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "");
      if ((own.length === 0 && !icon) || part.closest(evenOff ? ".srOnly" : ":disabled, [aria-disabled=true], .srOnly") !== null || !part.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return [];
      const range = document.createRange();
      if (icon) range.selectNode(part);
      else {
        range.setStartBefore(own[0]!);
        range.setEndAfter(own.at(-1)!);
      }
      const box = range.getBoundingClientRect();
      let [left, top, right, bottom, opacity] = [Math.max(0, box.left), Math.max(0, box.top), Math.min(innerWidth, box.right), Math.min(innerHeight, box.bottom), 1];
      for (let around: Element | null = part; around !== null; around = around.parentElement) {
        const style = getComputedStyle(around);
        opacity *= Number(style.opacity);
        if (style.overflow === "visible" || style.display === "inline" || style.display === "contents") continue;
        const edge = around.getBoundingClientRect();
        [left, top, right, bottom] = [Math.max(left, edge.left), Math.max(top, edge.top), Math.min(right, edge.right), Math.min(bottom, edge.bottom)];
      }
      if (right - left < 2 || bottom - top < 2) return [];
      part.setAttribute("data-words", "shown");
      return [{ words: icon ? `icon ${part.parentElement!.className || part.parentElement!.tagName}` : own.map((node) => node.textContent!.trim()).join(" ").slice(0, 60), easy: icon || color === second || parseFloat(fontSize) >= (Number(fontWeight) >= 700 ? 18.66 : 24), x: left, y: top, width: right - left, height: bottom - top, color, opacity }];
    });
  }, evenOff);
  // One style for all readings of a page: with each change of its styles it may ask for its pictures anew. It speaks only of the words that are marked, so
  // what the page is made of stays as it was. Their colour stays too, as a halo may be made of it.
  if ((await page.locator("style[data-hides-words]").count()) === 0) {
    await andPicturesCome(page, () =>
      page.evaluate(() => {
        const style = document.head.appendChild(document.createElement("style"));
        style.dataset.hidesWords = "";
        style.textContent = "[data-words=hidden] { -webkit-text-fill-color: transparent !important; transition: none !important } svg[data-words=hidden] { visibility: hidden !important }";
      })
    );
  }
  // `caret`: to hide it Playwright writes a style of its own into the page.
  const shoot = async (): Promise<string> => (await page.screenshot({ animations: "disabled", caret: "initial" })).toString("base64");
  const marked = page.locator("[data-words]");
  const shown = await shoot();
  await marked.evaluateAll((all) => all.forEach((part) => part.setAttribute("data-words", "hidden")));
  const bare = await shoot();
  await marked.evaluateAll((all) => all.forEach((part) => part.removeAttribute("data-words")));

  return page.evaluate(
    async ([all, ...pictures]) => {
      const [shown, bare] = await Promise.all(
        pictures.map(async (png) => {
          const image = new Image();
          image.src = `data:image/png;base64,${png}`;
          await image.decode();
          const pen = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d", { willReadFrequently: true })!;
          pen.drawImage(image, 0, 0);
          return pen;
        })
      ) as [CanvasRenderingContext2D, CanvasRenderingContext2D];
      const ink = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
      const light = (rgb: readonly number[]): number => {
        const [r, g, b] = rgb.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      return all.flatMap(({ words, easy, x, y, width, height, color, opacity }) => {
        ink.clearRect(0, 0, 1, 1);
        ink.fillStyle = color;
        ink.fillRect(0, 0, 1, 1);
        const [red, green, blue, alpha] = ink.getImageData(0, 0, 1, 1).data as unknown as [number, number, number, number];
        const share = (alpha / 255) * opacity;
        const [across, down] = [Math.ceil(width), Math.ceil(height)];
        const [seen, ground] = [shown, bare].map((pen) => pen.getImageData(x, y, across, down).data) as [Uint8ClampedArray, Uint8ClampedArray];
        const inked = Array.from({ length: across * down }, (_, nth) => [0, 1, 2].some((part) => Math.abs(seen[nth * 4 + part]! - ground[nth * 4 + part]!) > 12));
        const beside = (nth: number): boolean => [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => (nth % across) + dx >= 0 && (nth % across) + dx < across && inked[nth + dy * across + dx] === true));
        const found = inked.flatMap((is, nth) => {
          if (is || !beside(nth)) return [];
          const behind = [ground[nth * 4]!, ground[nth * 4 + 1]!, ground[nth * 4 + 2]!];
          const [own, other] = [light([red, green, blue].map((part, i) => part * share + behind[i]! * (1 - share))), light(behind)];
          return [(Math.max(own, other) + 0.05) / (Math.min(own, other) + 0.05)];
        }).sort((a, b) => a - b);
        return found.length === 0 ? [] : [{ words, easy, contrast: found[Math.floor(found.length * 0.05)]! }];
      });
    },
    [lines, shown, bare] as const
  );
}
