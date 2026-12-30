import { expect, type Page } from "@playwright/test";

import { keyOf } from "../../apps/web/test/publicKey";
import { answersOf, signIn } from "./entrance-tables";
import { readings } from "./readable";
import { openRoomTable, type RoomTable } from "./room-table";
import { test } from "./strong-computer";

// Living Frame round all four avatars of a table: it lights up in its player's turn, and its crystals, which reach further
// than any other frame, lie over no tile, take no press and leave the words on an avatar to be read in their brightest moment.

const LOOK = { frame: "reward.frame.living", title: "title.trump-hunter" };
const MOMENT = { done: 0, trick: [[6, 6], [6, 1], [6, 3]], first: 1, hand: [[6, 5], [4, 5], [4, 1], [2, 0], [3, 3], [6, 2], [0, 0]], turn: 0 } as const;
const TILES = ".humanTileButton, .mpmHandTile, .fixedStage .hiddenTile";

test.use({ locale: "en-GB", contextOptions: { reducedMotion: "no-preference" } });

async function open(page: Page, size: { readonly width: number; readonly height: number }): Promise<RoomTable> {
  await page.setViewportSize(size);
  await page.addInitScript(() => void ((window as { __atmosphere?: string }).__atmosphere = "on"));
  await signIn(page);
  const table = await openRoomTable(page, MOMENT, [], answersOf(LOOK), [0, 1, 2, 3].map((seat) => ({ loadout: LOOK, publicKey: keyOf(seat === 0 ? "e2e" : `u-${seat}`) })));
  await expect(page.locator(".livingFrame")).toHaveCount(4, { timeout: 30_000 });
  return table;
}

/** Of each frame: the light in its crystals, and how far they stretch. */
const crystals = (page: Page) =>
  page.locator(".livingFrame").evaluateAll((frames) =>
    frames.map((frame) => [...frame.querySelectorAll(".livingCrystal")].map((crystal) => [getComputedStyle(crystal.querySelector(".livingLight")!).opacity, getComputedStyle(crystal).scale].join(", ")))
  );

/** Every crystal as bright and as tall as it ever is, in a turn and in the wave for a trick. */
const brightest = (page: Page) =>
  page.addStyleTag({ content: ".livingFrame .livingCrystal { scale: 1.1 1.5 !important; transition: none !important } .livingFrame :is(.livingLight, .livingFlash) { opacity: 1 !important; transition: none !important }" });

for (const size of [{ width: 1366, height: 768 }, { width: 390, height: 844 }] as const)
  test(`at a table of ${size.width} x ${size.height} it lights up in its player's turn, and nothing is lost behind it`, async ({ page }) => {
    test.setTimeout(90_000);
    const table = await open(page, size);
    const [lit, calm] = [Array(14).fill("1, 1 1.17"), Array(14).fill("0, none")];
    const seen = async () => (await crystals(page)).map((frame) => (String(frame) === String(lit) ? "lit" : String(frame) === String(calm) ? "calm" : "between"));
    const sorted = async () => (await seen()).sort();
    await expect.poll(sorted).toEqual(["calm", "calm", "calm", "lit"]);
    const own = (await seen()).indexOf("lit");
    table.show({ ...MOMENT, trick: [], turn: 1 });
    await expect.poll(async () => (await seen())[own]).toBe("calm");
    await expect.poll(sorted).toEqual(["calm", "calm", "calm", "lit"]);

    await brightest(page);
    // Each button still opens its player, up to its edge.
    await expect(page.locator(".openPlayer")).toHaveCount(4);
    const presses = await page.locator(".openPlayer").evaluateAll((all) =>
      all.flatMap((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return [[0.5, 0.5], [0.5, 0.12], [0.12, 0.5], [0.88, 0.5]].map(([right, down]) => document.elementFromPoint(x + width * right!, y + height * down!) === button);
      })
    );
    expect(presses).toEqual(Array(16).fill(true));

    for (const { words, contrast } of await readings(page, page.locator(".nameLayer :is(.profileName, .profileTitle, .mpmProfileTitle)"))) expect.soft(contrast, words).toBeGreaterThanOrEqual(4.5);

    // What a press would meet along the edges of each tile, were both to take one: the tile lies over them.
    await page.addStyleTag({ content: `.livingPart, .livingPart *, ${TILES} { pointer-events: auto !important }` });
    const over = await page.locator(TILES).evaluateAll((tiles) =>
      tiles.map((tile) => {
        const { x, y, width, height } = tile.getBoundingClientRect();
        // Not at its corners: they are round.
        const along = Array.from({ length: 33 }, (_, nth) => (nth + 4) / 40);
        const edge = along.flatMap((part) => [[2, part * height], [width - 2, part * height], [part * width, 2], [part * width, height - 2]] as const);
        return edge.map(([right, down]) => document.elementFromPoint(x + right, y + down)).filter((met) => met?.closest(".livingPart") != null).length;
      })
    );
    expect(over).toEqual(over.map(() => 0));
    expect(over.length).toBeGreaterThanOrEqual(7);
  });
