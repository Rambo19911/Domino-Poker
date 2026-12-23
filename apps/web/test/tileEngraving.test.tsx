// @vitest-environment happy-dom
import { getFullSet, isTrump, tileKey, type DominoTile, type GameState, type Player } from "@domino-poker/core";
import type { PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import TileLooksPage from "../app/dev/tile-looks/page";
import { HandBacks } from "../components/classic/ClassicMySeat";
import { OtherSeat } from "../components/classic/ClassicSeats";
import { ClassicTile } from "../components/classic/ClassicTile";
import { DominoTileView } from "../components/DominoTileView";
import { MpPlayStage } from "../components/mp/MpPlayStage";
import { PlayerSeat } from "../components/PlayerSeat";
import { DESKTOP, phonePlaces } from "../lib/classic/tableLayout";
import { cupTableView } from "../lib/cup/table/tableView";
import { getAppStrings } from "../lib/i18n";
import { tileLook } from "../lib/tileLook";
import { setUniformTiles } from "../lib/uniformTiles";
import { NO_LIGHTNING } from "../lib/slam/strike";
import type { AudioSettings } from "../lib/useAudioSettings";
import { seatFrame, seatsOf } from "./cup/table/messages";

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));

const labels = getAppStrings("en");
const audio = { play: vi.fn() } as unknown as AudioSettings;
const FULL = "3".repeat(28);
/** Only the double six is engraved, in relic. */
const SIX_SIX = getFullSet().map((tile) => (tileKey(tile) === "6-6" ? "3" : "0")).join("");
const PLAIN: DominoTile = { side1: 2, side2: 5 };
const TRUMP: DominoTile = { side1: 1, side2: 6 };
const ACE: DominoTile = { side1: 6, side2: 6 };

const drawn = (view: React.ReactElement) => render(view).container.innerHTML;
const tileOf = (view: React.ReactElement) => render(view).container.querySelector<HTMLElement>(".dominoTile, .classicTile")!;

afterEach(() => {
  cleanup();
  act(() => setUniformTiles(false));
  phone.portrait = false;
});

describe("what is engraved on a tile", () => {
  it("is the level its player has for that tile, whichever way round it is held", () => {
    for (const level of [1, 2, 3] as const) expect(tileLook(PLAIN, "open", { vault: String(level).repeat(28) }).vault).toBe(level);
    expect(tileLook(ACE, "open", { vault: SIX_SIX }).vault).toBe(3);
    expect(tileLook({ side1: 6, side2: 5 }, "open", { vault: SIX_SIX }).vault).toBe(0);
    const mixed = getFullSet().map((tile) => (tileKey(tile) === "2-5" ? "2" : "1")).join("");
    expect(tileLook({ side1: 5, side2: 2 }, "off", { vault: mixed }).vault).toBe(2);
  });

  it.each([undefined, {}, { vault: undefined }, { vault: "" }, { vault: "3" }, { vault: "4".repeat(28) }])("is nothing with %o", (look) => {
    expect(tileLook(ACE, "open", look).vault).toBe(0);
  });

  it("does not depend on what the tile is made of", () => {
    expect(tileLook(ACE, "open", { vault: FULL, material: "mat.jade" })).toEqual({ ...tileLook(ACE, "open", { material: "mat.jade" }), vault: 3 });
  });
});

describe.each([
  ["Domino Poker", (tile: DominoTile, look?: PublicLoadout & { onShow?: boolean }) => <DominoTileView tile={tile} look={look} />],
  ["Classic Domino", (tile: DominoTile, look?: PublicLoadout & { onShow?: boolean }) => <ClassicTile first={tile.side1} second={tile.side2} look={look} />]
] as const)("a tile of %s", (_, view) => {
  it("says its level and its state, on the standard tile and on a material", () => {
    expect(tileOf(view(PLAIN, { vault: FULL })).dataset).toMatchObject({ vault: "3" });
    expect(tileOf(view(PLAIN, { vault: FULL })).dataset.mat).toBeUndefined();
    expect(tileOf(view(PLAIN, { vault: "1".repeat(28), material: "mat.marble" })).dataset).toMatchObject({ vault: "1", mat: "marble" });
  });

  it("without an engraving is what it always was", () => {
    const before = drawn(view(PLAIN));
    expect(before).not.toContain("data-vault");
    expect(before).not.toContain("data-st");
    for (const look of [{ vault: SIX_SIX }, { vault: "0".repeat(28) }]) expect(drawn(view(PLAIN, look))).toBe(before);
  });

  it("is the standard one for a reader who has all tiles the same, but not on show in the store", () => {
    const before = drawn(view(PLAIN));
    act(() => setUniformTiles(true));
    expect(drawn(view(PLAIN, { vault: FULL, material: "mat.jade" }))).toBe(before);
    expect(tileOf(view(PLAIN, { vault: FULL, onShow: true })).dataset.vault).toBe("3");
  });
});

describe("the sparkle of a trump", () => {
  const TRUMPS = getFullSet().filter(isTrump);
  const RELIC_TRUMPS = getFullSet().map((tile) => (isTrump(tile) ? "3" : "0")).join("");
  const sparks = (view: React.ReactElement): number => {
    const found = render(view).container.querySelectorAll(".trumpSpark").length;
    cleanup();
    return found;
  };

  it("is on every trump, and on nothing else, once all eight are relics", () => {
    for (const vault of [RELIC_TRUMPS, FULL]) {
      expect(getFullSet().filter((tile) => sparks(<DominoTileView tile={tile} look={{ vault }} />) === 1)).toEqual(TRUMPS);
    }
    for (const missing of TRUMPS) {
      const vault = getFullSet().map((tile) => (isTrump(tile) && tileKey(tile) !== tileKey(missing) ? "3" : "2")).join("");
      for (const tile of TRUMPS) expect(sparks(<DominoTileView tile={tile} look={{ vault }} />), tileKey(missing)).toBe(0);
    }
  });

  it("is on a trump in every state of the game and of any material, whichever way round it is held", () => {
    const look = { vault: RELIC_TRUMPS, material: "mat.marble" };
    expect(sparks(<DominoTileView tile={{ side1: 6, side2: 1 }} look={look} />)).toBe(1);
    expect(sparks(<DominoTileView tile={TRUMP} isPlayable={false} look={look} />)).toBe(1);
    expect(sparks(<DominoTileView tile={TRUMP} isPlayable={false} isWaiting look={look} />)).toBe(1);
  });

  it("is never in Classic Domino, which has no trumps, nor for a reader who has all tiles the same", () => {
    expect(sparks(<ClassicTile first={1} second={6} look={{ vault: FULL }} />)).toBe(0);
    act(() => setUniformTiles(true));
    expect(sparks(<DominoTileView tile={TRUMP} look={{ vault: FULL }} />)).toBe(0);
    expect(sparks(<DominoTileView tile={TRUMP} look={{ vault: FULL, onShow: true }} />)).toBe(1);
  });
});

it("a hand that waits is told from tiles that may not be played: the engraving goes grey only on these", () => {
  const states = (view: (state: "off" | "wait") => React.ReactElement) => (["off", "wait"] as const).map((state) => tileOf(view(state)).dataset.st);
  expect(states((state) => <DominoTileView tile={TRUMP} isPlayable={false} isWaiting={state === "wait"} look={{ vault: FULL }} />)).toEqual(["off", "wait"]);
  expect(states((state) => <ClassicTile first={1} second={6} state={state} look={{ vault: FULL }} />)).toEqual(["off", "wait"]);
});

describe("the stylesheet of the engravings", () => {
  const css = readFileSync(join(import.meta.dirname, "../styles/tiles.css"), "utf8");

  it.each(["silver", "gold", "relic"])("has the drawing of %s for a tile of each shape", (name) => {
    for (const shape of ["", "-classic", "-classic-lying"]) {
      const file = `/assets/shop/vault/${name}${shape}.svg`;
      expect(css).toContain(`url("${file}")`);
      expect(existsSync(join(import.meta.dirname, "../public", file)), file).toBe(true);
    }
  });
});

describe("a tile face down never tells what is engraved on it", () => {
  const HAND: readonly DominoTile[] = [ACE, TRUMP, PLAIN];
  const VAULT: PublicLoadout = { back: "back.obsidian-hex", vault: SIX_SIX };
  const BARE: PublicLoadout = { back: "back.obsidian-hex" };

  it.each([1, 2, 3] as const)("against bots, seat %i", (seatIndex) => {
    const seat = (loadout: PublicLoadout) =>
      drawn(
        <PlayerSeat
          gameState={{ currentPlayerIndex: 0, dealerIndex: 0 } as GameState}
          isWinnerGlow={false}
          labels={labels}
          loadout={loadout}
          lightning={NO_LIGHTNING}
          player={{ name: "AI 1", hand: HAND, bid: 2, tricksWon: 0 } as unknown as Player}
          seatIndex={seatIndex}
        />
      );
    const bare = seat(BARE);
    expect(bare).toContain("hiddenTile");
    expect(seat(VAULT)).toBe(bare);
  });

  it.each([["a computer", false], ["a phone", true]] as const)("at a table with others, on %s", (_, portrait) => {
    phone.portrait = portrait;
    const table = (loadout: PublicLoadout) => {
      const seats = seatsOf({ 0: {}, 2: { handCount: 4, loadout }, 3: { handCount: 2, loadout } });
      const view = cupTableView(seatFrame({ seats, game: { phase: "playing", dealerIndex: 0, currentPlayerIndex: 2 } }), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" });
      const html = drawn(<MpPlayStage audio={audio} labels={labels} table={view} errorToast={null} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onShowRules={vi.fn()} onShowExit={vi.fn()} />);
      cleanup();
      return html;
    };
    expect(table({ ...VAULT, vault: FULL })).toBe(table(BARE));
  });

  it.each([["a computer", false], ["a phone", true]] as const)("in Classic Domino, on %s", (_, small) => {
    const places = small ? phonePlaces(390, 844) : DESKTOP;
    const seat = (loadout: PublicLoadout) =>
      drawn(
        <OtherSeat seat={2} look={{ person: { name: "Aleks77", avatarUrl: null, title: null, loadout }, auto: false, isBot: false, botMark: false }} places={places} hand={5} opened={[]} open={false} active={false} phone={small} chip={null} locale="en" />
      );
    const bare = seat(BARE);
    expect(bare).toMatch(/hiddenTile|classicBack/);
    expect(seat({ ...VAULT, vault: FULL })).toBe(bare);
    expect(drawn(<HandBacks count={3} opened={[]} person={{ name: "Aleks77", avatarUrl: null, title: null, loadout: VAULT }} places={places} phone={small} locale="en" />)).not.toContain("vault");
  });
});

it("the page that shows every look shows the engravings beside a tile without one, on the standard tile and on each material", async () => {
  for (const [game, kind] of [["poker", ".dominoTile"], ["classic", ".classicTile"]] as const) {
    const { container } = render(await TileLooksPage({ searchParams: Promise.resolve({ show: "engravings", game }) }));
    const levels = (material: string) => new Set([...container.querySelectorAll<HTMLElement>(`${kind}${material}`)].map((tile) => tile.dataset.vault));
    for (const material of [":not([data-mat])", '[data-mat="walnut"]', '[data-mat="marble"]', '[data-mat="gold"]']) expect(levels(material), `${game} ${material}`).toEqual(new Set([undefined, "1", "2", "3"]));
    cleanup();
  }
});
