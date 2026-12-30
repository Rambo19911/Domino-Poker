// @vitest-environment happy-dom
import { getWearable, type PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ItemPreview } from "../../components/shop/ItemPreview";
import type { HologramPictures } from "../../lib/crystal/hologramPictures";
import { tellOpening } from "../../lib/slam/dealt";
import { TileDown } from "../../lib/slam/useLanding";
import { EmblemPicture } from "../../lib/store/EmblemPicture";
import { LoadoutContext } from "../../lib/store/LoadoutContext";
import { tableEmblem, type RoundSeen } from "../../lib/store/tableEmblem";
import { ALL_ON, type Switches } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import { wantMotion } from "../slam/table";
import { letMove, moveNothing, moving } from "./moving";

/** Crest Hologram in the middle of a table: what stands there, when it builds itself, flares and turns. */

const HOLOGRAM = "reward.emblem.crest-hologram";
const SHEET = "/assets/shop/emblem/crest-hologram.webp";
const [OWLS, WOLVES] = ["3-7-12-4-11-2-v1", "2-4-7-7-10-2-v1"];
const lookOf = (code?: string): PublicLoadout => ({ medallion: HOLOGRAM, ...(code === undefined ? {} : { crest: { code, setting: 20 } }) });
const layersOf = (code: string) => ({ laurel: null, field: `blob:${code}/field`, frame: `blob:${code}/frame`, figure: `blob:${code}/figure` });

/** What was asked for, and what brings it. */
const wanted = vi.hoisted(() => new Map<string | null, { take: (pictures: unknown) => void; refuse: () => void }>());
const here = vi.hoisted(() => new Set<string | null>());
vi.mock("../../lib/crystal/hologramPictures", () => ({
  hologramHere: (code: string | null) => (here.has(code) ? { crest: code === null ? null : layersOf(code) } : undefined),
  askForHologram: (code: string | null) => new Promise((take, refuse) => void wanted.set(code, { take, refuse: () => refuse(new Error("gone")) }))
}));
const comes = (code: string | null, pictures: HologramPictures = { crest: code === null ? null : layersOf(code) }) => act(async () => wanted.get(code)!.take(pictures));

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const hologram = () => document.querySelector<HTMLElement>(".crestHologram");
const layers = () => all(".holoLayer").map(({ style }) => /blob:[^)"']+/u.exec(style.backgroundImage)?.[0].split("/").at(-1));
const endless = () => moving().filter((one) => one.endless);
/** What is seen once, by the parts it moves. */
const passing = () => moving().filter((one) => !one.endless).map(({ element }) => element.className);
/** Its window rises over the crest. */
const builds = () => passing().includes("holoWindow");

const QUIET: RoundSeen = { tricks: 0, isOver: false };
const table = (look: PublicLoadout, { round = QUIET, down = true, opens = false }: { readonly round?: RoundSeen; readonly down?: boolean; readonly opens?: boolean } = {}) => (
  <TileDown value={down}>
    <EmblemPicture className="tableLogo" emblem={tableEmblem("/mark.webp", look)} round={round} opens={opens} />
  </TileDown>
);

beforeEach(() => {
  wantMotion(true);
  letMove();
  wanted.clear();
  here.clear();
  here.add(OWLS).add(null);
});
afterEach(() => {
  cleanup();
  moveNothing();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the hologram in the middle of a table", () => {
  it("is the crest of its wearer, from its field to its figure, over a foot and in a ring of stones", () => {
    render(table(lookOf(OWLS)));
    expect(layers()).toEqual(["field", "frame", "frame", "frame", "figure", "figure", "figure"]);
    for (const part of [".holoFoot", ".holoSetting", ".holoRays"]) expect(all(`${part} i`)[0]!.style.backgroundImage, part).toContain(SHEET);
    expect([hologram()!.getAttribute("aria-hidden"), all("img")]).toEqual(["true", []]);
  });

  it("has a laurel behind all of it where the crest has one", async () => {
    render(table(lookOf(WOLVES)));
    await comes(WOLVES, { crest: { ...layersOf(WOLVES), laurel: "blob:laurel" } });
    expect(layers().slice(0, 3)).toEqual(["blob:laurel", "blob:laurel", "field"]);
  });

  it("stands whole without a crest for who is in no team, or where Teams is switched off, and asks for none", () => {
    render(table(lookOf()));
    const without: Switches = { ...ALL_ON, isOn: (name) => name !== "teams" };
    render(<SwitchesContext.Provider value={{ get: () => without, subscribe: () => () => undefined }}>{table(lookOf(OWLS))}</SwitchesContext.Provider>);
    expect([all(".crestHologram").length, all(".holoFoot").length, all(".holoCrest").length]).toEqual([2, 2, 0]);
    expect([...wanted.keys()]).toEqual([null]);
  });

  it("is seen once its pictures are here, and not where they do not come", async () => {
    render(table(lookOf(WOLVES)));
    expect(hologram()).toBeNull();
    await comes(WOLVES);
    expect(layers()).toContain("figure");
    cleanup();
    render(table(lookOf(WOLVES)));
    await act(async () => wanted.get(WOLVES)!.refuse());
    expect(hologram()).toBeNull();
  });

  it("gives way to another crest once that is here, and is never two at full light", async () => {
    vi.useFakeTimers();
    const { rerender } = render(table(lookOf(OWLS)));
    rerender(table(lookOf(WOLVES)));
    expect(all(".crestHologram").map(({ style }) => style.opacity)).toEqual([""]);
    await comes(WOLVES);
    expect(all(".crestHologram").map(({ style }) => style.opacity)).toEqual(["0", ""]);
    act(() => void vi.advanceTimersByTime(2_000));
    expect([all(".crestHologram").length, builds()]).toEqual([1, false]);
    vi.useRealTimers();
  });

  it("stands still for who wants less motion, and nothing at the table moves it", () => {
    wantMotion(false);
    const { rerender } = render(table(lookOf(OWLS), { opens: true }));
    act(tellOpening);
    rerender(table(lookOf(OWLS), { round: { tricks: 3, isOver: true } }));
    expect([moving(), all(".holoLines, .holoRun").length, layers().length]).toEqual([[], 0, 7]);
  });

  it("leaves nothing moving after it", () => {
    const { unmount, rerender } = render(<StrictMode>{table(lookOf(OWLS), { opens: true })}</StrictMode>);
    rerender(<StrictMode>{table(lookOf(OWLS), { opens: true, round: { tricks: 1, isOver: true } })}</StrictMode>);
    expect(moving().length).toBeGreaterThan(0);
    unmount();
    expect(moving()).toEqual([]);
  });
});

describe("what moves of it without end", () => {
  it("is the crest, which sways and hovers, its lines, the light, the dust and the light round the ring", () => {
    render(table(lookOf(OWLS)));
    const moved = new Set(endless().map(({ element }) => element.className));
    expect([...moved]).toEqual(["holoSpin", "holoBuilt", "holoFine", "holoBand", "holoRays", "holoSpecks", "holoRun", ""]);
  });

  it("never moves one property of one thing by two motions, which the graphics card would take neither of", () => {
    const { rerender } = render(table(lookOf(OWLS), { opens: true }));
    rerender(table(lookOf(OWLS), { opens: true, round: { tricks: 1, isOver: true } }));
    const moves = moving().flatMap(({ element, frames }) => [...new Set(frames.flatMap((frame) => Object.keys(frame).filter((name) => name !== "offset")))].map((name) => [element, name] as const));
    const twice = moves.filter(([element, name], nth) => moves.findIndex(([other, same]) => other === element && same === name) !== nth);
    // The crest builds itself by `transform` while it hovers by `translate`.
    expect(twice.map(([element, name]) => [element.className, name])).toEqual([]);
    expect(moves.filter(([, name]) => !["transform", "opacity", "translate"].includes(name))).toEqual([]);
  });

  it("keeps the lit stones where they are as their light goes round: one turns as far as the other turns back", () => {
    render(table(lookOf(OWLS)));
    const [run, stones] = [".holoRun", ".holoRun > div"].map((selector) => endless().find(({ element }) => element.matches(selector))!);
    expect([run!.frames[1]!.transform, stones!.frames[1]!.transform, run!.lasts]).toEqual(["rotate(360deg)", "rotate(-360deg)", stones!.lasts]);
  });
});

describe("as the table opens", () => {
  it("it builds itself from below in 900 ms, line by line, once", () => {
    render(table(lookOf(OWLS)));
    expect(builds()).toBe(false);
    act(tellOpening);
    const [frame, crest] = ["holoWindow", "holoBuilt"].map((name) => moving().find(({ element, endless }) => !endless && element.className === name)!);
    // In the window that rises the crest goes as far the other way, and so stands still.
    expect([frame!.frames[0]!.transform, crest!.frames[0]!.transform]).toEqual(["translateY(330px)", "translateY(-330px)"]);
    expect([frame!.lasts - frame!.delay, crest!.lasts - crest!.delay, frame!.delay]).toEqual([900, 900, 260]);
    const count = passing().length;
    act(tellOpening);
    expect(passing()).toHaveLength(count);
  });

  it("its foot lights up first, and is not lit after it", async () => {
    render(table(lookOf(OWLS), { opens: true }));
    expect(all(".holoLit")).toHaveLength(2);
    const lit = moving().find(({ element, endless }) => !endless && element.matches(".holoLit"))!;
    expect([lit.delay, lit.lasts, lit.frames.at(-1)!.opacity]).toEqual([0, 1700, 0]);
    await act(async () => lit.end());
    expect(all(".holoLit")).toHaveLength(1);
  });

  it("it builds itself as soon as its pictures come, where the table opened without them", async () => {
    render(table(lookOf(WOLVES)));
    act(tellOpening);
    await comes(WOLVES);
    expect(builds()).toBe(true);
  });

  it("it is switched off while the start is still counted, and stands there as it opens", () => {
    const { rerender } = render(table(lookOf(OWLS), { round: { ...QUIET, isToOpen: true } }));
    expect(hologram()!.hasAttribute("data-off")).toBe(true);
    rerender(table(lookOf(OWLS)));
    act(tellOpening);
    expect([hologram()!.hasAttribute("data-off"), builds()]).toEqual([false, true]);
  });

  it("the store shows it the same way, with the crest of who looks", () => {
    render(
      <LoadoutContext.Provider value={{ crest: { code: OWLS, setting: 5 } }}>
        <ItemPreview kind="medallion" item={getWearable(HOLOGRAM)!} player={{ name: "Marta", avatarSrc: "/me.svg" }} again={0} locale="en" />
      </LoadoutContext.Provider>
    );
    expect([layers().length, builds()]).toEqual([7, true]);
  });
});

describe("what it answers at a table", () => {
  const flares = () => passing().filter((name) => name === "holoFlash").length;
  const turns = () => passing().filter((name) => name === "holoTurn").length;

  it("a trick won flares up once, after the tile that took it has hit the table", () => {
    const { rerender } = render(table(lookOf(OWLS), { round: { tricks: 2, isOver: false } }));
    expect(passing()).toEqual([]);
    rerender(table(lookOf(OWLS), { round: { tricks: 3, isOver: false }, down: false }));
    expect(flares()).toBe(0);
    rerender(table(lookOf(OWLS), { round: { tricks: 3, isOver: false } }));
    expect([flares(), turns()]).toEqual([1, 0]);
    rerender(table(lookOf(OWLS), { round: { tricks: 0, isOver: false } }));
    expect(flares()).toBe(1);
  });

  it("the end of a round turns the crest once about itself, and brings it back at once", () => {
    const { rerender } = render(table(lookOf(OWLS), { round: { tricks: 7, isOver: false } }));
    rerender(table(lookOf(OWLS), { round: { tricks: 7, isOver: true } }));
    expect([flares(), turns(), hologram()!.hasAttribute("data-over")]).toEqual([0, 1, true]);
    expect(moving().find(({ element }) => element.className === "holoTurn")!.frames).toEqual([{ transform: "rotateY(0deg)" }, { transform: "rotateY(360deg)" }]);
    rerender(table(lookOf(OWLS), { round: { tricks: 0, isOver: false } }));
    expect(turns()).toBe(1);
  });

  it("has no trick and no turn for a table that is seen when they are over", () => {
    render(table(lookOf(OWLS), { round: { tricks: 5, isOver: true } }));
    expect(passing()).toEqual([]);
  });

  it("without a crest it flares all the same, and has nothing to turn", () => {
    const { rerender } = render(table(lookOf()));
    rerender(table(lookOf(), { round: { tricks: 1, isOver: true } }));
    expect([flares(), turns()]).toEqual([1, 0]);
  });
});
