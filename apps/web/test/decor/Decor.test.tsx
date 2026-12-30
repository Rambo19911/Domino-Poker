// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Decor } from "../../components/decor/Decor";
import { CORNERS, PLACES, type PlaceName, type Size } from "../../lib/decor/places";
import { still } from "../../lib/still";
import { applyTheme, THEME_IDS } from "../../lib/theme";

/** The window: which media queries it answers, and who listens. */
const page = { hasRoom: true, listeners: new Set<() => void>() };
/** The region the decor lies in; happy-dom lays nothing out. */
let resize: (width: number, height: number) => void = () => undefined;
let watched = 0;

beforeEach(() => {
  page.hasRoom = true;
  page.listeners.clear();
  watched = 0;
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return page.hasRoom;
    },
    addEventListener: (_: string, listener: () => void) => page.listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => page.listeners.delete(listener)
  }));
  vi.stubGlobal("ResizeObserver", class {
    constructor(told: (entries: readonly unknown[]) => void) {
      resize = (width, height) => act(() => told([{ contentRect: { width, height } }]));
    }
    observe() {
      watched += 1;
    }
    disconnect() {
      watched -= 1;
    }
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete window.__atmosphere;
  applyTheme("default");
});

/** The decor of a place in the region it was drawn for. */
function decor(place: PlaceName, full = false) {
  const view = render(<Decor place={place} full={full} />);
  const [width, height]: Size = PLACES[place].region;
  resize(width, height);
  return view;
}
const root = () => document.querySelector<HTMLElement>(".decor");
const pieces = (kind: string) => [...document.querySelectorAll<HTMLElement>(`.decorPiece[data-kind="${kind}"]`)];
const box = ({ style }: HTMLElement) => [style.left, style.top, style.width, style.height].map(parseFloat).map(Math.round);
/** What an element of a drawing says of itself. */
const said = (element: Element, ...names: readonly string[]) => names.map((name) => element.getAttribute(name)).join(" ");
const paths = (kind: string) => [...pieces(kind)[0]!.querySelectorAll("path")].map((path) => path.getAttribute("d")!);

describe("how strong it is", () => {
  it("is strong behind an empty list and steps back behind a full one", () => {
    const { rerender } = decor("classicList");
    expect(pieces("object")[0]!.style.opacity).toBe("1");
    expect(pieces("tiles").map(({ style }) => style.opacity)).toEqual(["0.8", "0.8"]);
    rerender(<Decor place="classicList" full />);
    expect(pieces("object")[0]!.style.opacity).toBe("0.17");
    expect(pieces("tiles").map(({ style }) => style.opacity)).toEqual(["0.18", "0.18"]);
  });
});

describe("when it is there", () => {
  it("is not there in a window without the room, and comes when the window gets it", () => {
    page.hasRoom = false;
    render(<Decor place="classicList" full={false} />);
    expect(root()).toBeNull();
    act(() => {
      page.hasRoom = true;
      page.listeners.forEach((listener) => listener());
    });
    expect(root()).not.toBeNull();
  });

  it("is not in the page that the server sends, which knows no window", () => {
    expect(renderToString(<Decor place="classicList" full={false} />)).toBe("");
  });

  it("asks for no picture before it knows the size of its region", () => {
    render(<Decor place="classicList" full={false} />);
    expect(document.querySelectorAll("img")).toHaveLength(0);
    resize(1505, 699);
    expect(document.querySelector('img[src="/assets/decor/base/table.avif"]')).not.toBeNull();
  });

  it("leaves nothing behind", () => {
    const { unmount } = decor("classicList");
    expect([watched, page.listeners.size]).toEqual([1, 1]);
    unmount();
    expect([watched, page.listeners.size]).toEqual([0, 0]);
  });

  it("is nothing to a screen reader", () => {
    decor("bossArena");
    expect(root()!.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryAllByRole("img")).toEqual([]);
  });
});

describe("where its pieces are", () => {
  it("lie in the region as drawn, and closer together in a smaller one", () => {
    decor("classicList");
    expect(box(pieces("object")[0]!)).toEqual([276, 4, 953, 536]);
    resize(951, 557);
    expect(box(pieces("object")[0]!)).toEqual([174, 60, 602, 339]);
  });

  it("may stand a little under the region where the screen leaves room for it", () => {
    decor("treeScene");
    expect([root()!.style.bottom, root()!.style.paddingBottom]).toEqual(["-14px", "14px"]);
    cleanup();
    decor("classicList");
    expect([root()!.style.bottom, root()!.style.paddingBottom].map(parseFloat)).toEqual([0, 0]);
  });

  it.each((Object.keys(PLACES) as PlaceName[]).filter((place) => PLACES[place].pieces.length > 0))("%s draws all of its pieces", (place) => {
    decor(place);
    const drawn = [...document.querySelectorAll<HTMLElement>(".decorPiece")];
    expect(drawn.map(({ dataset }) => dataset.kind)).toEqual(PLACES[place].pieces.map(({ kind }) => kind));
    expect(drawn.filter((piece) => piece.childElementCount === 0)).toEqual([]);
  });

  it("can not be asked for in a place that there is not", () => {
    // @ts-expect-error the slots have no decor
    const wrong = () => <Decor place="slots" full={false} />;
    // @ts-expect-error whether the list has something in it must be said
    const silent = () => <Decor place="classicList" />;
    expect([wrong, silent]).toHaveLength(2);
  });
});

describe("its pictures", () => {
  const picture = (name: string) => document.querySelector(`img[src="/assets/decor/base/${name}.avif"]`)!;
  const isSeen = (name: string) => picture(name).closest(".decorPicture")!.hasAttribute("data-ready");

  it("come in when they are there, never first without their lacquer", () => {
    decor("classicList");
    expect(isSeen("table")).toBe(false);
    fireEvent.load(picture("table"));
    expect(isSeen("table")).toBe(false);
    fireEvent.load(picture("table-lacquer"));
    expect(isSeen("table")).toBe(true);
    expect(isSeen("drift-0")).toBe(false);
  });

  it("stay away when one of them does not come", () => {
    decor("classicList");
    fireEvent.load(picture("table"));
    fireEvent.error(picture("table-lacquer"));
    expect(isSeen("table")).toBe(false);
  });

  it("of another place come in anew", () => {
    const { rerender } = decor("store.title");
    for (const name of ["fan", "fan-lacquer"]) fireEvent.load(picture(name));
    expect(isSeen("fan")).toBe(true);
    rerender(<Decor place="store.nameplate" full={false} />);
    resize(918, 645);
    expect(isSeen("fan")).toBe(false);
  });

  it("take the danger's colour only where the place says so", () => {
    decor("bossArena");
    expect(pieces("object").map((piece) => piece.querySelector<HTMLElement>(".decorLacquer")!.dataset.tint)).toEqual([undefined, "danger"]);
  });

  it("are mirrored on the right side", () => {
    decor("mpShell");
    expect(pieces("tiles").map(({ dataset }) => dataset.flip)).toEqual([undefined, "true"]);
  });

  it("the loose tiles lie in their row, and none of them floats in step with another", () => {
    decor("mpShell");
    const tiles = [...pieces("tiles")[0]!.querySelectorAll<HTMLElement>(".decorTile")];
    expect([tiles[0]!, tiles[4]!].map(box)).toEqual([[14, 87, 195, 195], [90, 518, 154, 154]]);
    const floats = tiles.map(({ style }) => ["--decor-turn", "--decor-takes", "--decor-wait"].map((name) => parseFloat(style.getPropertyValue(name))));
    expect(floats.map(([turn]) => turn)).toEqual([4, -5, 6, -7, 8]);
    expect(floats.map(([, takes]) => takes)).toEqual([9, 10.7, 12.4, 14.1, 15.8]);
    // Begun some time ago, each at another moment.
    expect(floats.map(([, , wait]) => Math.round(wait! * 10) / 10 + 0)).toEqual([0, -2.9, -5.8, -8.7, -11.6]);
    expect(pieces("glow").map(({ style }) => parseFloat(style.getPropertyValue("--decor-wait")).toFixed(1))).toEqual(["-4.6", "-6.9"]);
  });
});

/** Puts a theme on while the page is open, as the Store does when a look is tried on. */
const putOn = (theme: (typeof THEME_IDS)[number]) => act(async () => applyTheme(theme));
const sources = () => [...document.querySelectorAll<HTMLImageElement>(".decor img")].map((picture) => picture.getAttribute("src")!);
const corners = () => [...document.querySelectorAll<HTMLElement>(".decorCorner")];
const pictureIn = (corner: HTMLElement) => corner.querySelector("img")!;

describe("in the look of a season", () => {
  it("draws the season's own pictures as they are, without a lacquer over them", async () => {
    applyTheme("winter");
    decor("classicList");
    expect(sources()).toContain("/assets/decor/winter/table.avif");
    expect(sources().filter((src) => !src.startsWith("/assets/decor/winter/"))).toEqual([]);
    expect(document.querySelector(".decorLacquer")).toBeNull();
    expect(document.querySelector<HTMLElement>(".decorWave")!.style.maskImage).toContain("/assets/decor/winter/table.avif");
    const table = document.querySelector('img[src="/assets/decor/winter/table.avif"]')!;
    expect(table.closest("[data-ready]")).toBeNull();
    fireEvent.load(table);
    expect(table.closest("[data-ready]")).not.toBeNull();
  });

  it("changes with the look while the page is open, and asks for a season's pictures no sooner", async () => {
    decor("classicList");
    expect(sources().filter((src) => !src.startsWith("/assets/decor/base/"))).toEqual([]);
    const allCome = () => {
      document.querySelectorAll(".decorPicture img").forEach((picture) => fireEvent.load(picture));
      return document.querySelector("[data-ready]") !== null;
    };
    expect(allCome()).toBe(true);
    await putOn("winter");
    resize(1505, 699);
    // Its pictures come in as the first ones did: not before they are there, and then they do.
    expect(document.querySelector("[data-ready]")).toBeNull();
    expect(allCome()).toBe(true);
    expect(sources().filter((src) => !src.startsWith("/assets/decor/winter/"))).toEqual([]);
    await putOn("twilight");
    resize(1505, 699);
    expect(sources().filter((src) => !src.startsWith("/assets/decor/base/"))).toEqual([]);
    expect(corners()).toEqual([]);
  });

  it("puts a drift into the lower corner and a branch into the upper one, and both go when the list fills", () => {
    applyTheme("winter");
    const { rerender } = decor("classicList");
    expect(corners().map((corner) => [pictureIn(corner).getAttribute("src"), corner.style.width, corner.style.bottom, corner.style.left, corner.style.top, corner.style.right].join(" "))).toEqual([
      "/assets/decor/winter/bottom.avif 470px 0px 0px  ",
      "/assets/decor/winter/top.avif 430px   0px 0px"
    ]);
    // Its own outline, for the season's light on it: asked for in the same way, so the file comes once for both.
    for (const corner of corners()) {
      expect(corner.style.getPropertyValue("--picture")).toBe(`url("${pictureIn(corner).getAttribute("src")}")`);
      expect(pictureIn(corner).crossOrigin).toBe("anonymous");
    }
    // Each comes in once it is there.
    expect(corners().map(({ style }) => style.opacity)).toEqual(["0", "0"]);
    corners().forEach((corner) => fireEvent.load(pictureIn(corner)));
    expect(corners().map(({ style }) => style.opacity)).toEqual(["1", "1"]);
    rerender(<Decor place="classicList" full />);
    expect(corners().map(({ style }) => style.opacity)).toEqual(["0", "0"]);
  });

  it("the picture is mirrored in the corner it is not drawn for, hangs under a screen's head, and is smaller in a smaller region", () => {
    applyTheme("winter");
    decor("mpShell");
    expect(corners().map(({ dataset, style }) => [dataset.flip, style.width, style.top])).toEqual([[undefined, "470px", ""], ["true", "470px", ""], [undefined, "296px", "84px"]]);
    resize(1919, 453.5);
    expect(corners().map(({ style }) => [style.width, style.top])).toEqual([["235px", ""], ["235px", ""], ["148px", "42px"]]);
  });

  it("a branch that the words in front leave free only in a wide region is not there in a narrower one", () => {
    applyTheme("winter");
    decor("cupPath");
    expect(corners()).toHaveLength(1);
    resize(650, 575);
    expect(corners()).toEqual([]);
  });

  it("the main lobby has the season in its corners and nothing else, and without a season nothing at all", async () => {
    for (const theme of THEME_IDS) {
      applyTheme(theme);
      render(<Decor place="lobby" full={false} />);
      const isSeason = ["winter", "spring", "summer", "autumn"].includes(theme);
      expect(root() !== null, theme).toBe(isSeason);
      if (isSeason) {
        resize(1920, 910);
        expect(sources(), theme).toEqual([`/assets/decor/${theme}/bottom.avif`, `/assets/decor/${theme}/bottom.avif`]);
        expect(root()!.childElementCount).toBe(2);
      }
      cleanup();
    }
  });

  it("Crystal Cave has crystals of its own near the eye on its four screens: no picture is asked for the corners there, and everywhere else it has all that a season has", () => {
    applyTheme("crystal-cave");
    const isOwn = (place: PlaceName): boolean => {
      render(<Decor place={place} full={false} />);
      const [width, height] = PLACES[place].region;
      if (root() !== null) resize(width, height);
      const found = corners().map((corner) => pictureIn(corner).getAttribute("src")!);
      expect(sources().filter((src) => !src.startsWith("/assets/decor/crystal-cave/")), place).toEqual([]);
      cleanup();
      expect([0, CORNERS[place]!.length], place).toContain(found.length);
      return found.length === 0;
    };
    expect((Object.keys(CORNERS) as PlaceName[]).filter(isOwn).sort()).toEqual(["lobby", "mpShell", "table", "waitingRoom"]);
  });

  it.each(Object.keys(CORNERS) as PlaceName[])("%s has as many corners as it was given", (place) => {
    applyTheme("winter");
    decor(place);
    expect(corners()).toHaveLength(CORNERS[place]!.length);
    expect(document.querySelectorAll(".decorPiece")).toHaveLength(PLACES[place].pieces.length);
  });
});

describe("what is drawn by hand", () => {
  it("rays go from the sun's rim outwards, every other one shorter, with arcs round the sun", () => {
    decor("classicSide");
    // 19 rays from the left over the top to the right: 230 px long, the sun's rim at a fifth of it.
    const [wedges, long, short, arcs] = paths("rays");
    expect([wedges, long, short, arcs].map((path) => path!.split("M").length - 1)).toEqual([10, 10, 9, 3]);
    expect(long!.startsWith("M184 230L0 230M")).toBe(true);
    expect(long!.endsWith("M276 230L460 230")).toBe(true);
    expect(short!.startsWith("M184.7 222L66.9 201.2M")).toBe(true);
    expect(wedges!.startsWith("M184 230L0.2 238.8L0.2 221.2ZM")).toBe(true);
    expect(arcs!.startsWith("M179.4 230A50.6 50.6 0 0 1 280.6 230M173.7 230A56.4 56.4 0 0 1 286.4 230M")).toBe(true);
  });

  it("rays without arcs are only rays", () => {
    decor("dailyTree");
    expect(paths("rays")[3]).toBe("");
  });

  it("the line has its sign in the middle, whatever its length", () => {
    decor("storePanel");
    const [upper, lower] = paths("line");
    expect(upper).toBe("M0 12H116M184 12H300");
    expect(lower).toBe("M60 16H110M190 16H240");
    expect(said(pieces("line")[0]!.querySelector("rect")!, "x", "width")).toBe("124 52");
    // One pip on the left half of the tile, three on the right one.
    expect([...pieces("line")[0]!.querySelectorAll("circle")].map((pip) => said(pip, "cx", "cy"))).toEqual(["137 12", "158 9", "163 12", "168 15"]);
  });

  it("the arch stands on the foot of its piece, with a keystone on top", () => {
    decor("dailyTree");
    expect(paths("arch")[0]).toBe("M2 640V270A268 268 0 0 1 538 270V640");
    expect(paths("arch")[3]).toBe("M254 2L270 0L286 2L280 30H260Z");
  });

  it("each spark is round its own point, closer in a smaller region, and none twinkles in step with another", () => {
    decor("dailyTree");
    const [sky] = pieces("sparks");
    const sparks = () => [...sky!.querySelectorAll<SVGElement>("svg")].map((spark) => box(spark as unknown as HTMLElement));
    const inRegion = () => sparks().map(([x, y, width]) => [x! + box(sky!)[0]! + width! / 2, y! + box(sky!)[1]! + width! / 2, width]);
    expect(inRegion()).toEqual([[376, 284, 16], [656, 234, 20], [616, 410, 12], [426, 430, 12], [520, 170, 18]]);
    expect(new Set([...sky!.querySelectorAll<SVGElement>("svg")].map(({ style }) => style.getPropertyValue("--decor-wait")))).toHaveLength(5);
    resize(520, 352);
    expect(sparks()[1]).toEqual([139, 32, 10, 10]);
  });

  it("the tree that will grow is the one that was approved, each time", () => {
    decor("dailyTree");
    const [tree] = pieces("ghostTree");
    const branches = [...tree!.querySelectorAll("path")];
    // Three branches on the trunk, three on each of them, then two on each.
    expect(branches.map((path) => path.getAttribute("d")!.split("M").length - 1)).toEqual([1, 3, 9, 18, 36, 72]);
    expect(branches.every((path) => path.getAttribute("d")!.startsWith("M"))).toBe(true);
    expect(branches[0]!.getAttribute("d")).toMatch(/^M300 520Q[\d.]+ 456 300 392$/u);
    // Every branch is grown from the one before, so the last twig is in its place only if all of them are.
    expect(branches[5]!.getAttribute("d")!.endsWith("M509.5 336.1Q518.4 345.6 531.1 355.1")).toBe(true);
    expect(branches.map((path) => ["stroke-width", "stroke-opacity"].map((name) => Number(path.getAttribute(name)).toFixed(2)).join(" "))).toEqual(["3.05 0.40", "2.50 0.34", "1.95 0.29", "1.40 0.23", "0.85 0.17", "0.30 0.12"]);
    const stars = [...tree!.querySelectorAll("circle")].map((star) => said(star, "cx", "cy", "r", "fill", "fill-opacity"));
    expect(stars).toHaveLength(42);
    expect([stars[0], stars[1], stars[4], stars[5]]).toEqual(["118.8 334.2 2.6 var(--coin) 0.95", "53.8 367.1 1.3 var(--primary) 0.55", "79 251.1 1.3 var(--coin) 0.55", "107.7 232.8 2.6 var(--primary) 0.95"]);
    cleanup();
    decor("dailyTree");
    expect(paths("ghostTree")).toEqual(branches.map((path) => path.getAttribute("d")));
  });
});

describe("whether it moves", () => {
  const motion = () => root()!.dataset.motion;
  const hide = (hidden: boolean) => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
  };

  it("waits while the page is hidden", () => {
    decor("mpShell");
    expect(motion()).toBe("on");
    hide(true);
    expect(motion()).toBe("paused");
    hide(false);
    expect(motion()).toBe("on");
  });

  it("does not move at all in the browser tests, but for one that asks to see it", () => {
    vi.stubEnv("NEXT_PUBLIC_STILL", "on");
    decor("mpShell");
    expect(motion()).toBe("off");
    hide(true);
    expect(motion()).toBe("off");
    hide(false);
    cleanup();
    window.__atmosphere = "on";
    decor("mpShell");
    expect(motion()).toBe("on");
  });

  it("a player's page never hears of the tests' word", () => {
    vi.stubEnv("NEXT_PUBLIC_STILL", "off");
    expect(still()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_STILL", "on");
    expect(still()).toBe(true);
    vi.stubGlobal("window", undefined);
    expect(still()).toBe(true);
  });

  it("changes nothing but transform and opacity", () => {
    const css = readFileSync(join(import.meta.dirname, "../../styles/decor.css"), "utf8");
    const frames = [...css.matchAll(/@keyframes \w+ \{(.*?)\n\}/gsu)].map(([, body]) => body!);
    expect(frames).toHaveLength(4);
    const changed = frames.flatMap((body) => [...body.matchAll(/([\w-]+):/gu)].map(([, property]) => property));
    expect(new Set(changed)).toEqual(new Set(["transform", "opacity"]));
  });
});
