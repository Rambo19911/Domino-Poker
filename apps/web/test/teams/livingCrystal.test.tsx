// @vitest-environment happy-dom
import { getFullSet, type DominoTile } from "@domino-poker/core";
import type { Tile } from "@domino-poker/core/classic";
import type { PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LaidTiles } from "../../components/classic/ClassicLine";
import { ClassicHand } from "../../components/classic/ClassicMySeat";
import { DominoTileView } from "../../components/DominoTileView";
import { VaultTile } from "../../components/shop/VaultTile";
import type { TileSpot } from "../../lib/classic/layoutLine";
import { DESKTOP } from "../../lib/classic/tableLayout";
import { CLOUD_SIDE, cloudWay } from "../../lib/crystal/livingCrystal";
import { NO_LIGHTNING } from "../../lib/slam/strike";
import { TileDown } from "../../lib/slam/useLanding";
import { LoadoutContext } from "../../lib/store/LoadoutContext";
import { wantMotion } from "../slam/table";
import { htmlOf } from "./drawn";
import { letMove, moveNothing, moving } from "./moving";

const LIVING: PublicLoadout = { material: "reward.mat.living-crystal" };
const GOLD: PublicLoadout = { material: "mat.gold" };
const ALL = getFullSet();
const CLOUDS = [0, 1, 2];

const all = (selector: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(selector)];
const only = (selector: string) => {
  const found = all(selector);
  expect(found, selector).toHaveLength(1);
  return found[0]!;
};
/** What moves of the things that `selector` finds. */
const motionsOf = (selector: string) => moving().filter(({ element }) => element.matches(selector));

beforeEach(() => {
  wantMotion(true);
  letMove();
});
afterEach(() => {
  cleanup();
  moveNothing();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the light in the tiles", () => {
  const ways = ALL.map((_, light) => CLOUDS.map((nth) => cloudWay(light, nth)));

  it("is other in each of the 28, and no two clouds are in step", () => {
    const flat = ways.flat();
    expect(flat).toHaveLength(84);
    expect(new Set(flat.map(({ frames }) => JSON.stringify(frames))).size).toBe(84);
    const paces = flat.map(({ ms }) => ms).sort((a, b) => a - b);
    expect(Math.min(...paces.slice(1).map((ms, nth) => ms - paces[nth]!))).toBeGreaterThan(0.1);
    expect(paces[0]).toBeGreaterThan(20_000);
    // The tiles of one hand begin all over their ways.
    for (const nth of CLOUDS) expect(new Set(ways.map((clouds) => Math.floor((clouds[nth]!.from / clouds[nth]!.ms) * 7))).size).toBe(7);
  });

  it("comes back to where it began, and is moved by the graphics card alone", () => {
    for (const { frames } of ways.flat()) {
      expect(frames.at(-1)).toEqual(frames[0]);
      expect(new Set(frames.flatMap((frame) => Object.keys(frame)))).toEqual(new Set(["transform"]));
    }
  });

  it.each([["Domino Poker", 76, 140], ["Classic Domino", 73.6, 153.6]])("is never cut off by the end of a cloud in a corner of a tile of %s", (_, width, height) => {
    for (const { frames } of ways.flat())
      for (const { transform } of frames) {
        const [x, y, turn, size] = transform.match(/-?[\d.]+/gu)!.map(Number) as [number, number, number, number];
        const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
        for (const [left, top] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const [dx, dy] = [(left * width) / 2 - (x / 100) * CLOUD_SIDE, (top * height) / 2 - (y / 100) * CLOUD_SIDE];
          expect(Math.max(Math.abs(dx * cos + dy * sin), Math.abs(dy * cos - dx * sin)) / size).toBeLessThan(CLOUD_SIDE / 2);
        }
      }
  });
});

describe("a tile of Living Crystal", () => {
  const TILE: DominoTile = { side1: 2, side2: 5 };

  it("has its light under the pips, and it drifts without an end", () => {
    render(<DominoTileView tile={TILE} look={LIVING} />);
    const tile = only(".dominoTile");
    expect(tile.dataset.mat).toBe("living-crystal");
    expect([...tile.children].map(({ className }) => className)).toEqual(["livingInside", "tileHalf", "tileDivider", "tileHalf"]);
    expect(motionsOf(".livingCloud").map(({ endless }) => endless)).toEqual([true, true, true]);
    expect(moving()).toHaveLength(3);
  });

  it("goes on where it was as the tile goes from the hand to the table, whichever way round it lies there", () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(5_000);
    render(<DominoTileView tile={TILE} look={LIVING} />);
    clock.mockReturnValue(1_005_000);
    render(<DominoTileView tile={{ side1: 5, side2: 2 }} look={LIVING} />);
    const [hand, table] = all(".dominoTile").map((tile) => moving().filter(({ element }) => tile.contains(element)));
    expect(table!.map(({ frames }) => frames)).toEqual(hand!.map(({ frames }) => frames));
    for (const [nth, { delay, lasts }] of hand!.entries()) {
      const round = lasts - delay;
      expect(((delay - table![nth]!.delay - 1_000_000) % round) + 0).toBeCloseTo(0, 3);
      expect(-table![nth]!.delay).toBeLessThan(round);
    }
  });

  it("stands still for who wants less motion, each with a light of its own, and does not answer a pointer", () => {
    wantMotion(false);
    render(<><DominoTileView tile={TILE} look={LIVING} /><DominoTileView tile={{ side1: 0, side2: 0 }} look={LIVING} /></>);
    fireEvent.pointerMove(all(".dominoTile")[0]!, { clientX: 5, clientY: 5 });
    expect([moving(), all("[data-near]")]).toEqual([[], []]);
    const poses = all(".livingCloud").map(({ style }) => style.transform);
    expect(new Set(poses).size).toBe(6);
    for (const pose of poses) expect(pose).toMatch(/^translate\(/u);
  });

  it("leaves nothing that moves behind it", () => {
    const { unmount } = render(<DominoTileView tile={TILE} look={LIVING} />);
    fireEvent.pointerMove(only(".dominoTile"), { clientX: 5, clientY: 5 });
    unmount();
    expect(moving()).toEqual([]);
  });

  it("is a picture, as of every material, where many lie or one is among words", () => {
    render(<LoadoutContext.Provider value={LIVING}><VaultTile tile={TILE} vault={undefined} /></LoadoutContext.Provider>);
    expect(only(".dominoTile").dataset.mat).toBe("living-crystal");
    expect([all(".livingInside"), moving()]).toEqual([[], []]);
  });

  it("no other tile has anything of it", () => {
    for (const look of [undefined, {}, GOLD, { material: "mat.crystal" }]) expect(htmlOf(<DominoTileView tile={TILE} look={look} />)).not.toContain("living");
    expect(moving()).toEqual([]);
  });
});

describe("under a pointer or a finger", () => {
  const held = () => {
    render(<DominoTileView tile={{ side1: 1, side2: 4 }} look={LIVING} />);
    const inside = only(".livingInside");
    // As a phone draws it: larger than it is.
    vi.spyOn(inside, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 200, 152, 280));
    vi.spyOn(inside, "offsetWidth", "get").mockReturnValue(76);
    vi.spyOn(inside, "offsetHeight", "get").mockReturnValue(140);
    return { tile: only(".dominoTile"), inside, pull: only(".livingPull") };
  };

  it("the light gathers there, goes with it, and lets go", () => {
    const { tile, inside, pull } = held();
    expect(inside.dataset.near).toBeUndefined();
    fireEvent.pointerMove(tile, { clientX: 176, clientY: 340 });
    expect([inside.dataset.near, pull.style.transform]).toEqual(["", "translate(0px, 0px)"]);
    fireEvent.pointerMove(tile, { clientX: 100, clientY: 480 });
    expect(pull.style.transform).toBe("translate(-38px, 70px)");
    expect(motionsOf(".livingGather").map(({ endless }) => endless)).toEqual([true]);
    fireEvent.pointerLeave(tile);
    expect(inside.dataset.near).toBeUndefined();
  });

  it.each(["pointerLeave", "pointerCancel"] as const)("a finger is a pointer: %s", (ends) => {
    const { tile, inside } = held();
    fireEvent.pointerDown(tile, { clientX: 110, clientY: 210 });
    expect(inside.dataset.near).toBe("");
    fireEvent[ends](tile);
    expect(inside.dataset.near).toBeUndefined();
  });
});

describe("a tile that is played", () => {
  const trick = (tiles: readonly DominoTile[], isDown: boolean, look = LIVING) => (
    <div className="fixedStage">
      <TileDown value={isDown}>
        <span className="humanTileButton"><DominoTileView tile={{ side1: 3, side2: 3 }} look={look} /></span>
        {tiles.map((tile) => (
          <div className="playedTileWithLabel" key={`${tile.side1}-${tile.side2}`}>
            <DominoTileView tile={tile} look={look} />
          </div>
        ))}
      </TileDown>
    </div>
  );
  const [FIRST, SECOND] = [{ side1: 6, side2: 4 }, { side1: 1, side2: 1 }] as const;
  const pipsOf = (selector: string) => all(`${selector} .tileHalf`).map((half) => half.querySelectorAll(".pip").length);

  it("flares through its pips once as it comes down on the table, not before, and then nothing is left of that", async () => {
    const { rerender } = render(trick([FIRST], true));
    // It lay there as the table was drawn.
    expect(all(".livingFlare")).toEqual([]);
    rerender(trick([FIRST, SECOND], false));
    expect(all(".livingFlare")).toEqual([]);
    rerender(trick([FIRST, SECOND], true));
    expect(only(".livingFlare").closest(".playedTileWithLabel")).toBe(all(".playedTileWithLabel")[1]);
    expect(pipsOf(".livingFlare")).toEqual([1, 1]);
    expect(all(".livingBurst")).toHaveLength(1);
    const flares = moving().filter(({ endless }) => !endless);
    expect(flares).toHaveLength(2);
    for (const { frames } of flares) expect([frames[0]!.opacity, frames.at(-1)!.opacity]).toEqual([0, 0]);

    await act(async () => flares.forEach(({ end }) => end()));
    expect(all(".livingFlare, .livingBurst")).toEqual([]);
    rerender(trick([FIRST, SECOND, { side1: 0, side2: 2 }], false));
    rerender(trick([FIRST, SECOND, { side1: 0, side2: 2 }], true));
    expect(pipsOf(".livingFlare")).toEqual([0, 2]);
  });

  it("does not flare for who wants less motion, nor does a tile of another material", () => {
    wantMotion(false);
    const less = render(trick([FIRST], false));
    less.rerender(trick([FIRST], true));
    expect(all(".livingFlare")).toEqual([]);
    cleanup();
    wantMotion(true);
    const other = render(trick([FIRST], false, GOLD));
    other.rerender(trick([FIRST], true, GOLD));
    expect([all(".livingFlare"), moving()]).toEqual([[], []]);
  });

  it("a hand that is dealt while a tile is in the air does not flare", () => {
    const { rerender } = render(trick([], false));
    rerender(trick([], true));
    expect(all(".livingFlare")).toEqual([]);
  });
});

describe("in Classic Domino", () => {
  const spots: readonly TileSpot[] = [[6, 6], [6, 2], [2, 3]].map(([first, second], nth) => ({ cx: 100 * nth, cy: 50, lying: nth > 0, first: first!, second: second!, seat: 0 }) as TileSpot);
  const seats = [0, 1, 2, 3].map(() => ({ person: { loadout: LIVING } })) as unknown as Parameters<typeof LaidTiles>[0]["seats"];
  const line = (count: number, isDown = true) => (
    <div className="fixedStage">
      <TileDown value={isDown}>
        <LaidTiles layout={{ tile: 40, spots: spots.slice(0, count) }} seats={seats} last={count - 1}>{null}</LaidTiles>
      </TileDown>
    </div>
  );
  const alive = () => all(".classicTile:has(> .livingInside)").map((tile) => tile.dataset.tile);

  it("light lives in the newest tile of the line alone, which flares as it comes down; the others keep their picture", () => {
    vi.useFakeTimers();
    const { rerender } = render(line(2));
    expect(all('.classicTile[data-mat="living-crystal"]')).toHaveLength(2);
    expect([alive(), all(".livingFlare")]).toEqual([["6-2"], []]);
    rerender(line(3, false));
    rerender(line(3));
    expect(only(".livingFlare").parentElement!.dataset.tile).toBe("2-3");
    expect(all(".livingFlare .classicHalf").map((half) => half.querySelectorAll(".on").length)).toEqual([2, 3]);
    // The light of the one before goes out over its picture.
    expect(only(".livingInside[data-goes]").parentElement!.dataset.tile).toBe("6-2");
    act(() => void vi.advanceTimersByTime(1_000));
    expect(alive()).toEqual(["2-3"]);
    expect(motionsOf(".livingCloud")).toHaveLength(3);
  });

  it("it lives in the player's own hand", () => {
    const hand = ALL.slice(0, 7) as readonly Tile[];
    render(<ClassicHand hand={hand} places={DESKTOP} playable={hand.slice(0, 2)} myTurn picked={null} lightning={NO_LIGHTNING} look={LIVING} onTap={vi.fn()} t={((key: string) => key) as never} locale="en" />);
    expect(alive()).toHaveLength(7);
    expect(all(".classicTile").map((tile) => tile.dataset.st)).toEqual(expect.arrayContaining(["open", "off"]));
  });
});
