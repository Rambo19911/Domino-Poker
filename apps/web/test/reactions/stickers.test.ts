import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { FREE_REACTIONS, STICKER_PACKS } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { stickerName } from "../../lib/reactions/stickers";
import { stickerPath } from "../../lib/store/shopArt";

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const css = readFileSync(file("../../styles/reactions.css"), "utf8");
const STICKERS = Object.values(STICKER_PACKS).flat();

describe("each of the sixteen stickers", () => {
  it.each(STICKERS)("%s has a picture, a name, and a motion of its own", (id) => {
    expect(existsSync(file(`../../public${stickerPath(id)}`))).toBe(true);
    expect(stickerName(id)).toMatch(/^[A-Z][a-z]+( [a-z]+)*$/u);
    const name = id.replace("sticker.", "");
    const motion = new RegExp(`\\[data-sticker="${name}"\\]\\s*\\{\\s*animation-name: (\\w+)`, "u").exec(css)?.[1];
    expect(motion, "no motion").toBeDefined();
    expect(css).toContain(`@keyframes ${motion}`);
  });

  it("moves as no other does", () => {
    const motions = [...css.matchAll(/\[data-sticker="[\w-]+"\]\s*\{\s*animation-name: (\w+)/gu)].map(([, motion]) => motion);
    expect(motions).toHaveLength(STICKERS.length);
    expect(new Set(motions).size).toBe(STICKERS.length);
  });

  it("moves without a filter, which every frame would pay for", () => {
    const frames = css.split("@keyframes").slice(1).map((each) => each.slice(0, each.indexOf("\n}")));
    expect(frames.length).toBeGreaterThan(STICKERS.length);
    for (const each of frames) expect([...each.matchAll(/^\s+([a-z-]+):/gmu)].map(([, property]) => property).filter((property) => property !== "transform" && property !== "opacity"), each).toEqual([]);
  });
});

it("an emoji is its own name", () => {
  for (const emoji of FREE_REACTIONS) expect(stickerName(emoji)).toBe(emoji);
});
