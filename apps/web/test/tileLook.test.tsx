// @vitest-environment happy-dom
import { getFullSet, type DominoTile } from "@domino-poker/core";
import { REWARDS, STORE_CATALOG } from "@domino-poker/shared";
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import TileLooksPage from "../app/dev/tile-looks/page";
import { ClassicTile } from "../components/classic/ClassicTile";
import { DominoTileView } from "../components/DominoTileView";
import { artPath } from "../lib/store/shopArt";
import { tileLook } from "../lib/tileLook";

const MATERIALS = [...STORE_CATALOG, ...REWARDS].filter(({ kind }) => kind === "tile_material").map(({ id }) => id);
const nameOf = (id: string): string => id.replace(/^(?:reward\.)?mat\./u, "");
const JADE = { material: "mat.jade" };
const PLAIN: DominoTile = { side1: 2, side2: 5 };
const TRUMP: DominoTile = { side1: 1, side2: 6 };
const ACE: DominoTile = { side1: 6, side2: 6 };

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("the look of a tile", () => {
  it.each([
    ["a plain tile", PLAIN, "open", []],
    ["a trump", TRUMP, "open", ["trump"]],
    ["the double one, a trump and no ace", { side1: 1, side2: 1 }, "open", ["trump"]],
    ["an ace", ACE, "open", ["ace"]],
    ["a tile that may not be played says only that", TRUMP, "off", ["off"]],
    ["nor does a tile in a hand that waits for its turn", TRUMP, "wait", ["wait"]],
    ["a picked tile", PLAIN, "pick", ["pick"]],
    ["a picked trump is still seen to be a trump", TRUMP, "pick", ["trump", "pick"]]
  ] as const)("%s", (_, tile, state, marks) => {
    expect(tileLook(tile, state, JADE).marks).toEqual(marks);
    // The state of the game does not depend on what the tile is made of.
    expect(tileLook(tile, state, undefined).marks).toEqual(marks);
  });

  it("is of the material its player chose", () => {
    expect(MATERIALS).toHaveLength(7);
    for (const id of MATERIALS) expect(tileLook(PLAIN, "open", { material: id }).material?.name).toBe(nameOf(id));
  });

  it.each([undefined, {}, { material: undefined }, { material: "mat.of-tomorrow" }, { material: "back.obsidian-hex" }, { material: "jade" }])(
    "is the standard one with %o",
    (look) => {
      expect(tileLook(PLAIN, "open", look).material).toBeUndefined();
    }
  );

  it("shows another part of the picture on each of the 28 tiles, never past its edge", () => {
    const shifts = getFullSet().map((tile) => tileLook(tile, "open", JADE).material!.shift);
    for (const { x, y } of shifts) {
      // The picture is 190 px wide and high, the tile inside its edge 76 × 140.
      expect(x).toBeLessThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(0);
      expect(x).toBeGreaterThanOrEqual(76 - 190);
      expect(y).toBeGreaterThanOrEqual(140 - 190);
    }
    const apart = shifts.flatMap((a, at) => shifts.slice(at + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y)));
    expect(Math.min(...apart)).toBeGreaterThan(8);
  });

  it("is the same whichever way round the tile is held, and in every state", () => {
    const { shift } = tileLook({ side1: 2, side2: 5 }, "open", JADE).material!;
    expect(tileLook({ side1: 5, side2: 2 }, "off", JADE).material!.shift).toEqual(shift);
  });
});

describe("a Classic tile", () => {
  const drawn = (view: React.ReactElement) => render(view).container.innerHTML;
  const only = (view: React.ReactElement) => render(view).container.querySelector<HTMLElement>(".classicTile")!;

  it.each([TRUMP, ACE, { side1: 1, side2: 1 }])("is never said to be a trump or an ace, which Classic does not have: %o", ({ side1, side2 }) => {
    expect(only(<ClassicTile first={side1} second={side2} look={JADE} />).dataset).toMatchObject({ mat: "jade", st: "open" });
    expect(only(<ClassicTile first={side1} second={side2} look={JADE} state="off" />).dataset.st).toBe("off");
  });

  it("without a material is what it always was, in every state", () => {
    const before = drawn(<ClassicTile first={1} second={6} />);
    expect(before).toMatch(/^<span class="classicTile" data-tile="1-6"><span class="classicHalf"/);
    for (const state of ["open", "off", "wait", "pick"] as const) expect(drawn(<ClassicTile first={1} second={6} state={state} look={{ material: "mat.of-tomorrow" }} />)).toBe(before);
  });

  it("shows the same part of the picture whichever way round it lies, and keeps its place and size", () => {
    const part = (tile: HTMLElement) => ["--m-x", "--m-y"].map((name) => tile.style.getPropertyValue(name));
    const standing = only(<ClassicTile first={2} second={5} look={JADE} size={40} style={{ left: 7 }} />);
    const lying = only(<ClassicTile first={5} second={2} lying look={JADE} />);
    expect(part(lying)).toEqual(part(standing));
    for (const place of part(standing)) expect(place).toMatch(/^\d+(\.\d+)?%$/);
    expect([standing.style.fontSize, standing.style.left]).toEqual(["40px", "7px"]);
  });
});

describe("the stylesheet of a Classic tile", () => {
  const read = (name: string) => readFileSync(join(import.meta.dirname, `../styles/${name}.css`), "utf8");
  /** The layers of a value: its commas outside brackets. */
  const layers = (value: string) => value.replace(/\([^()]*(\([^()]*\)[^()]*)*\)/g, "").split(",").length;

  it.each(MATERIALS)("gives the picture, the face's last layer, the size of the tile: %s", (id) => {
    const name = nameOf(id);
    const face = read("tokens").match(new RegExp(`\\[data-mat="${name}"\\] \\{[^}]*--m-face:([^;]*);`))![1]!;
    const sizes = [...read("classic-table").matchAll(/^\.classicTile:where\(([^)]*)\) \{\s*background-size: ([^;]*);/gm)];
    const size = (sizes.find(([, which]) => which!.includes(`"${name}"`)) ?? sizes.find(([, which]) => which === "[data-mat]"))![2]!;
    if (artPath(id) === undefined) expect(size).toBe("auto");
    else expect(size).toBe([...Array.from({ length: layers(face) - 1 }, () => "auto"), "2.375em"].join(", "));
  });
});

describe("a tile on the page", () => {
  const drawn = (view: React.ReactElement) => render(view).container.innerHTML;

  it.each([
    [PLAIN, true, "dominoTile "],
    [TRUMP, true, "dominoTile trumpTile"],
    [ACE, true, "dominoTile aceTile"],
    [ACE, false, "dominoTile disabledTile"]
  ] as const)("without a material is what it always was: %o, playable %s", (tile, isPlayable, className) => {
    const before = drawn(<DominoTileView tile={tile} isPlayable={isPlayable} />);
    expect(before).toMatch(new RegExp(`^<span class="${className}"><span class="tileHalf">`));
    expect(drawn(<DominoTileView tile={tile} isPlayable={isPlayable} look={{ material: "mat.of-tomorrow" }} />)).toBe(before);
  });

  it("with a material says which, its state, and which part of the picture it shows", () => {
    const { container } = render(<DominoTileView tile={TRUMP} isPicked look={JADE} />);
    const tile = container.querySelector<HTMLElement>(".dominoTile")!;
    const { x, y } = tileLook(TRUMP, "pick", JADE).material!.shift;
    expect(tile.dataset).toMatchObject({ mat: "jade", st: "trump pick" });
    expect(tile.style.getPropertyValue("--m-x")).toBe(`${x}px`);
    expect(tile.style.getPropertyValue("--m-y")).toBe(`${y}px`);
    expect(tile.querySelectorAll(".pip")).toHaveLength(7);
  });

  it("the stylesheet has every material there is, with its picture", () => {
    const css = readFileSync(join(import.meta.dirname, "../styles/tokens.css"), "utf8");
    for (const id of MATERIALS) {
      const rule = css.match(new RegExp(`\\[data-mat="${nameOf(id)}"\\] \\{([^}]*--m-face[^}]*)\\}`))?.[1];
      expect(rule, id).toBeDefined();
      const picture = artPath(id);
      if (picture === undefined) expect(rule, id).not.toContain("url(");
      else expect(rule).toContain(`url("${picture}")`);
    }
  });
});

describe("the page that shows every look", () => {
  const page = () => TileLooksPage({ searchParams: Promise.resolve({ theme: "rain", room: "mp" }) });

  it("has the standard tile and each material in six states and a hand, on the computer and on the phone", async () => {
    const { container } = render(await page());
    expect(container.querySelectorAll(".dominoTile")).toHaveLength((1 + MATERIALS.length) * 2 * (6 + 7));
    expect(container.querySelector("[data-theme=rain] > .gameShell.mpRoomBg")).not.toBeNull();
  });

  it("is not on the site", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(page()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });
});
