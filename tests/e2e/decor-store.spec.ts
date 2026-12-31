import { ownedWithRewards, seasonAt, type StoreItemKind } from "@domino-poker/shared";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { PLACES, type Box, type PlaceName } from "../../apps/web/lib/decor/places";
import { at, expectBehind, expectInside, isOver, LAPTOP, linesIn, objectOf, openFrom, OWNERS, PHONE, playServer, readBadly, seenIn, SMALL, type Visitor } from "./decor-parts";

// The shelves of the Store: what is sold keeps its size and its place, and in what it leaves empty stands one
// object, whole, or none. Behind the thing picked is light, and a line between its words and its button.

const STORE = ".storeDialog";
/** What is there for the decor alone. */
const HELPERS = [".shopPanelRest"];
/** So low that the words of the panel come near its button, whatever is picked. */
const LOW = { width: 1366, height: 650 };

/** Each section in its tab. The advisor's is the only one of its tab, and has no name there. */
const SHELVES = [
  ["tiles", "tile_material"], ["tiles", "tile_back"],
  ["identity", "avatar_frame"], ["identity", "title"], ["identity", "nameplate"], ["identity", "banner"],
  ["table", "theme"], ["table", "medallion"], ["table", "slam_fx"], ["table", "victory_fx"], ["table", "sound_pack"], ["table", "sticker_pack"],
  ["advisor", "bot_assistant"]
] as const satisfies readonly (readonly [string, StoreItemKind])[];
type Kind = (typeof SHELVES)[number][1];

/** A winter's day: the seasons' goods stand among the others. */
const NOW = Date.UTC(2026, 11, 25, 15);
const { id: season, endsAt: seasonEndsAt } = seasonAt(NOW);
const WORN = { frame: "frame.domino-sovereign" };
const ANSWERS = {
  "/store/owned": { owned: ownedWithRewards(["frame.domino-sovereign", "slam.lightning"]), season, seasonEndsAt, serverNow: NOW },
  "/store/loadout": { loadout: WORN, public: WORN, saved: true }
};

async function openStore(page: Page, visitor: Visitor): Promise<Locator> {
  await playServer(page, visitor, () => [], ANSWERS);
  await openFrom(page, ".lobbyStoreButton", STORE);
  return page.locator(STORE);
}

async function goTo(store: Locator, kind: Kind): Promise<void> {
  const [tab] = SHELVES.find(([, each]) => each === kind)!;
  await store.locator(`#shop-tab-${tab}`).click();
  if (kind !== "bot_assistant") await store.locator(`#shop-section-tab-${kind}`).click();
  await expect(store.locator(`.shopGrid[data-kind="${kind}"] .shopCard[aria-pressed]`).first()).toBeVisible();
}

const boxesOf = (page: Page, parts: string): Promise<readonly Box[]> => page.locator(parts).evaluateAll((all) => all.map((element) => element.getBoundingClientRect().toJSON() as Box));

/** This shelf ends so near to where its object begins that the font decides: there is room in Roboto (phones, GitHub), and none in Segoe UI. */
const BY_FONT: Kind = "theme";

/** The shelves with an object under their goods: all but the full ones, and those of so low a window. */
const WITH_OBJECT = [
  [OWNERS, ["tile_material", "title", "nameplate", "banner", "slam_fx", "victory_fx", "sound_pack", "sticker_pack", "bot_assistant"]],
  [LAPTOP, ["title", "nameplate", "victory_fx", "sound_pack", "sticker_pack", "bot_assistant"]],
  [SMALL, ["title", "nameplate", "victory_fx", "sound_pack", "sticker_pack", "bot_assistant"]]
] as const satisfies readonly (readonly [Visitor["size"], readonly Kind[]])[];

for (const [size, withObject] of WITH_OBJECT)
  for (const [language, guest] of [["fr", false], ["uk", true]] as const)
    test(`an object stands under the goods where it has room at ${size.width}x${size.height}, for ${guest ? "a guest" : "a player"}`, async ({ page }) => {
      test.slow();
      const store = await openStore(page, { size, language, guest });
      const found: Kind[] = [];
      for (const [, kind] of SHELVES) {
        await goTo(store, kind);
        const place = `store.${kind}` as PlaceName;
        await expect(page.locator(`${at(place)} > .decorPiece`)).toHaveCount(PLACES[place].pieces.length);
        // Each lies in its own column, and nothing of the shelf under the panel.
        for (const [decor, column] of [[place, ".shopScroll"], ["storePicked", ".shopPanel"]] as const) expect(await boxesOf(page, at(decor)), kind).toEqual(await boxesOf(page, column));
        if (await objectOf(page, place).isVisible()) {
          found.push(kind);
          const shelf = await seenIn(page, place);
          expectInside(shelf);
          const goods = await boxesOf(page, ".shopGrid > li");
          expect(goods.length).toBeGreaterThan(1);
          for (const { y } of shelf.seen) expect(y, kind).toBeGreaterThanOrEqual(Math.max(...goods.map((good) => good.y + good.height)) + 15);
        }
        await expectBehind(page, STORE, ...HELPERS);
      }
      expect(found.filter((kind) => kind !== BY_FONT)).toEqual(withObject);
    });

for (const size of [{ width: 1120, height: 700 }, { width: 1280, height: 607 }])
  test(`rays go with the object they stand behind at ${size.width}x${size.height}`, async ({ page }) => {
    const store = await openStore(page, { size, language: "lv" });
    const alone: Kind[] = [];
    for (const [, kind] of SHELVES) {
      await goTo(store, kind);
      const { pieces } = PLACES[`store.${kind}` as PlaceName];
      const place = page.locator(at(`store.${kind}` as PlaceName));
      await expect(place.locator("> .decorPiece")).toHaveCount(pieces.length);
      const [objects, rays] = await Promise.all(["object", "rays"].map((piece) => place.locator(`> [data-kind="${piece}"]`).filter({ visible: true }).count()));
      if (pieces.some((piece) => piece.kind === "object") && objects === 0 && rays! > 0) alone.push(kind);
    }
    expect(alone).toEqual([]);
  });

/** What stands over the empty place of the panel and what stands under it. */
const [WORDS, FOOT] = [".shopPanel > :is(.shopItemAbout, .shopSample)", ".shopPanel > :is(.shopItemLine, .shopItemButtons)"];

for (const size of [OWNERS, LAPTOP, SMALL, LOW])
  for (const language of ["lv", "fr", "be"])
    test(`a line stands in the middle between the words of the thing picked and its button at ${size.width}x${size.height}, or there is none (${language})`, async ({ page }) => {
      const store = await openStore(page, { size, language });
      let drawn = 0;
      for (const [, kind] of SHELVES) {
        await goTo(store, kind);
        const words = Math.max(...(await boxesOf(page, WORDS)).map(({ y, height }) => y + height));
        const foot = Math.min(...(await boxesOf(page, FOOT)).map(({ y }) => y));
        const line = page.locator(`${at("storePanel")} > .decorPiece`);
        if (foot - words < 60) await expect(line, kind).toBeHidden();
        else {
          await expect(line, kind).toBeVisible();
          const box = (await line.boundingBox())!;
          expect(Math.abs(box.y + box.height / 2 - (words + foot) / 2), kind).toBeLessThanOrEqual(1);
          expect((await linesIn(page, ".shopPanel")).filter((each) => isOver(each, box)), kind).toEqual([]);
          drawn += 1;
        }
      }
      expect(drawn > 0).toBe(size !== LOW);
    });

for (const size of [OWNERS, SMALL])
  test(`words are read well over the light of every shelf at ${size.width}x${size.height}`, async ({ page }) => {
    test.slow();
    const store = await openStore(page, { size, language: "uk" });
    for (const [, kind] of SHELVES) {
      await goTo(store, kind);
      await expect(page.locator(at(`store.${kind}` as PlaceName))).toBeVisible();
      expect.soft(await readBadly(page, `${STORE} :is(.shopCardName, .shopCardPrice, .shopCardYours, .shopItemName, .shopItemAbout, .shopItemLine, .shopItemUnder)`, 5), kind).toEqual([]);
    }
  });

test("the club and the vault have light behind the thing picked, the vault behind its tiles too, and the club nothing behind its goods", async ({ page }) => {
  const store = await openStore(page, { size: OWNERS });
  for (const [tab, goods, shelves] of [["tiles", ".vault", ["store.vault_tier"]], ["club", ".club", []]] as const) {
    await store.locator(`#shop-tab-${tab}`).click();
    await expect(store.locator(goods)).toBeVisible();
    await expect(page.locator(at("storePicked"))).toBeVisible();
    await expect(page.locator('.decor[data-place^="store."]')).toHaveCount(shelves.length);
    for (const shelf of shelves) await expect(page.locator(at(shelf))).toBeVisible();
    await expectBehind(page, STORE, ...HELPERS);
  }
});

test("a phone has no decor, with an item picked or without", async ({ page }) => {
  const store = await openStore(page, { size: PHONE });
  await goTo(store, "slam_fx");
  await expect(page.locator(".decor")).toHaveCount(0);
  await store.locator(".shopCard").last().click();
  await expect(store.locator(".shopPanel")).toBeVisible();
  await expect(page.locator(".decor")).toHaveCount(0);
});
