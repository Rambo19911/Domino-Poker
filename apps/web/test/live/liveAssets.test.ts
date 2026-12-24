import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SAGE_ITEM_IDS } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { ARENA_EMBLEM_LOOP, bossFaceClip, bossFigureClip } from "../../lib/boss/bossArt";
import { BOSS_MOODS } from "../../lib/boss/bossMoods";
import { BOSSES } from "../../lib/boss/bosses";
import { artPath, sageLoopPath } from "../../lib/store/shopArt";
import { SHOP_ITEMS } from "../../lib/store/shopTabs";

/** The moving pictures, by the addresses the screens ask for, with the most each may weigh in KB. */
const EXPECTED = new Map<string, number>([
  [ARENA_EMBLEM_LOOP, 350],
  ...BOSSES.flatMap(({ id }): [string, number][] => [
    ...(["idle", ...BOSS_MOODS] as const).map((mood): [string, number] => [bossFaceClip(id, mood), 160]),
    [bossFigureClip(id, "idle"), 160],
    [bossFigureClip(id, "taunt"), 200]
  ]),
  ...SAGE_ITEM_IDS.map((id): [string, number] => [sageLoopPath(id), 480])
]);

const PUBLIC_DIR = fileURLToPath(new URL("../../public", import.meta.url));
const bytesOf = (path: string): Buffer => readFileSync(`${PUBLIC_DIR}${path}`);

describe("the moving pictures", () => {
  it("are exactly those the game shows", () => {
    const onDisk = readdirSync(`${PUBLIC_DIR}/assets/live`, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => `${entry.parentPath}/${entry.name}`.replaceAll("\\", "/"))
      .map((path) => path.slice(path.indexOf("/assets/live/")));
    expect(onDisk.sort()).toEqual([...EXPECTED.keys()].sort());
  });

  it("are pictures that move, in AVIF", () => {
    // "avis" names a sequence; a still picture is "avif".
    expect([...EXPECTED.keys()].filter((path) => bytesOf(path).toString("latin1", 4, 12) !== "ftypavis")).toEqual([]);
  });

  it("are light enough to come before they are asked for: each alone, and all together", () => {
    const weights = [...EXPECTED].map(([path, maxKB]) => ({ path, maxKB, KB: Math.ceil(bytesOf(path).length / 1024) }));
    expect(weights.filter(({ KB, maxKB }) => KB > maxKB)).toEqual([]);
    expect(weights.reduce((sum, { KB }) => sum + KB, 0)).toBeLessThan(5 * 1024);
  });
});

it("The Sage's pictures, still and moving, are called as the store calls the levels", () => {
  for (const { id, name } of SHOP_ITEMS.filter((item) => item.kind === "bot_assistant")) {
    const file = name.toLowerCase().replaceAll(" ", "-");
    expect([artPath(id), sageLoopPath(id)]).toEqual([`/assets/shop/sage/${file}.webp`, `/assets/live/sage/${file}.avif`]);
  }
});
