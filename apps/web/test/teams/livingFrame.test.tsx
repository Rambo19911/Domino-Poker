// @vitest-environment happy-dom
import type { PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayerAvatar } from "../../components/PlayerAvatar";
import { CRYSTALS } from "../../lib/crystal/livingFrame";
import { TileDown } from "../../lib/slam/useLanding";
import { wantMotion } from "../slam/table";
import { letMove, moveNothing, moving, type Moved } from "./moving";

/** Living Frame round an avatar: where its crystals stand and live, where only a still picture or a ring of it is, and what they answer at a table. */

const LOOK: PublicLoadout = { frame: "reward.frame.living" };
const [PIECES, PICTURE, SMALL] = ["-pieces", "", "-192"].map((part) => `/assets/shop/frame/living${part}.webp`) as [string, string, string];

/** What was asked for, and what brings it. */
const pictures = vi.hoisted(() => ({ asked: [] as string[], answer: (_came: boolean): void => undefined }));
vi.mock("../../lib/slam/picture", () => ({
  loadPicture: (src: string) => new Promise((take, refuse) => {
    pictures.asked.push(src);
    pictures.answer = (came) => (came ? take(new Image()) : refuse(new Error("gone")));
  })
}));
const come = (came = true) => act(async () => pictures.answer(came));

type Seat = Partial<ComponentProps<typeof PlayerAvatar>>;
const seat = (more: Seat = {}) => <PlayerAvatar place="table" src="/a.webp" loadout={LOOK} name="Al" {...more} />;
/** With its pieces here: the first who wears it waits for them, all others have them at once. */
async function drawn(more: Seat = {}) {
  const page = render(seat(more));
  await come();
  return page;
}

const all = (selector: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(selector)];
const crystals = (root?: ParentNode) => all(".livingCrystal", root);
const stills = () => all("img").map((img) => img.getAttribute("src")).filter((src) => src!.includes("/frame/"));
/** What of the frame lies under the player's face, and what over it. */
const splinters = () => {
  const face = all(".framedCircle")[0]!;
  const after = (one: Element) => (face.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  const [over, under] = [true, false].map((isOver) => all(".livingSplinter").filter((one) => after(one) === isOver).length);
  return { over, under };
};
const of = (selector: string) => (one: Moved) => one.element.matches(selector);
const endless = () => moving().filter((one) => one.endless);
const passing = () => moving().filter((one) => !one.endless);

beforeEach(() => {
  pictures.asked = [];
  wantMotion(true);
  letMove();
});
afterEach(() => {
  cleanup();
  moveNothing();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Living Frame", () => {
  it("is a ring of its colour in a list and in a small circle, which asks for no picture", () => {
    for (const place of ["leaderboard", "cup", "results", "waitingRoom", "classicPhone", "classicRoomSeat"] as const) {
      const { container, unmount } = render(seat({ place }));
      expect(all("[style*='border-color']", container), place).toHaveLength(1);
      expect([crystals(), stills()], place).toEqual([[], []]);
      unmount();
    }
    expect(pictures.asked).toEqual([]);
  });

  // This and the next before all others: once the pieces have come, nobody asks for them again.
  it("is one still picture for who wants less motion, and asks for no pieces", () => {
    wantMotion(false);
    const { rerender } = render(seat({ tricks: 0 }));
    rerender(seat({ tricks: 1, isTurn: true }));
    expect([stills(), crystals(), moving(), pictures.asked]).toEqual([[SMALL], [], [], []]);
    expect(all(".frameImg.turn")).toHaveLength(1);
    cleanup();
    render(seat({ place: "lobby" }));
    expect(stills()).toEqual([PICTURE]);
  });

  it("is its still picture until its pieces have come, and stays that where they do not come", async () => {
    render(seat());
    expect([stills(), crystals(), pictures.asked]).toEqual([[SMALL], [], [PIECES]]);
    await come(false);
    expect([stills(), crystals()]).toEqual([[SMALL], []]);
    expect(moving()).toEqual([]);
  });

  it("has at a table its crystals, each a picture of its own, and splinters under the face and over it", async () => {
    await drawn();
    expect(crystals()).toHaveLength(14);
    for (const crystal of crystals()) expect(crystal.querySelector("i")!.style.backgroundImage).toContain(PIECES);
    // Each has the light of its own, too.
    expect(new Set(all(".livingCrystal i").map(({ style }) => style.backgroundPosition)).size).toBe(28);
    // The page of a test does not tell where they stand.
    expect(new Set(CRYSTALS.map(({ place }) => JSON.stringify(place))).size).toBe(14);
    expect(splinters()).toEqual({ over: 5, under: 5 });
    expect(stills()).toEqual([]);
  });

  it.each(["table", "phoneTable", "shop", "lobby", "victory"] as const)("lives wherever its picture is seen (%s)", async (place) => {
    await drawn({ place });
    expect([crystals().length, endless().filter(of(".livingBreath")).length]).toEqual([14, 14]);
  });

  it("breathes crystal after crystal, and no two frames at a table together", async () => {
    await drawn();
    render(seat());
    const breaths = endless().filter(of(".livingBreath"));
    expect(new Set(breaths.map(({ delay }) => delay.toFixed(1))).size).toBe(28);
    // It is under way as it is first seen.
    expect(Math.max(...breaths.map(({ delay }) => delay))).toBeLessThanOrEqual(0);
    const steps = breaths.slice(1, 14).map(({ delay }, nth) => breaths[nth]!.delay - delay);
    for (const step of steps) expect(step).toBeCloseTo(steps[0]!);
    // One round of the ring is one breath, there and back.
    expect(14 * steps[0]!).toBeCloseTo(2 * (breaths[0]!.lasts - breaths[0]!.delay));
  });

  it("has a light that goes round in its crystals, one after another, and splinters that circle both ways", async () => {
    await drawn();
    const light = endless().filter(({ element, frames }) => element.matches(".livingCrystal *") && frames.some(({ opacity }) => opacity === 1));
    expect(light).toHaveLength(14);
    const rounds = light.map(({ lasts, delay }) => lasts - delay);
    const steps = light.slice(1).map(({ delay }, nth) => delay - light[nth]!.delay);
    for (const step of steps) expect(14 * step).toBeCloseTo(rounds[0]!);
    expect(Math.max(...light.map(({ delay }) => delay))).toBeLessThanOrEqual(0);
    const turns = endless().filter(of(".livingOrbit *")).map(({ frames }) => String(frames.at(-1)!.transform));
    expect(turns.sort()).toEqual(["rotate(-360deg)", "rotate(360deg)"]);
  });

  it("lights up in its player's turn, and the light in its crystals pulses for as long as that lasts", async () => {
    const { rerender } = await drawn();
    const before = endless().length;
    rerender(seat({ isTurn: true }));
    const pulses = endless().slice(before);
    expect([pulses.length, new Set(pulses.map(({ delay }) => delay)).size]).toEqual([14, 14]);
    for (const { element, frames } of pulses) expect([element.closest(".livingCrystal .livingLight") === null, Object.keys(frames[0]!)]).toEqual([false, ["opacity"]]);
    rerender(seat());
    expect(endless()).toHaveLength(before);
  });

  it("tells whose turn it is, who deals, who took the trick and who is away, as every frame does", async () => {
    await drawn({ isTurn: true, isDealer: true, isWinner: true, isAway: true });
    for (const part of all(".frameImg")) expect([...part.classList]).toEqual(expect.arrayContaining(["turn", "dealer", "winner", "disconnected"]));
    expect(all(".frameImg").length).toBeGreaterThan(0);
    cleanup();
    render(seat());
    for (const part of all(".frameImg")) for (const sign of ["turn", "dealer", "winner", "disconnected"]) expect(part.classList.contains(sign), sign).toBe(false);
  });

  it("says that it is of crystal, alive and still alike: the ground of the words over it is darker", async () => {
    const parts = () => all(".frameImg").map((part) => part.matches(".ofCrystal"));
    await drawn();
    expect(parts()).toEqual([true, true]);
    cleanup();
    wantMotion(false);
    render(seat());
    expect(parts()).toEqual([true]);
    cleanup();
    render(seat({ loadout: { frame: "frame.domino-sovereign" } }));
    expect(parts()).toEqual([false]);
  });

  it("sends a wave once round its crystals for a trick won, each flashing as it rises, and then they rest again", async () => {
    const { rerender } = await drawn({ tricks: 1 });
    expect(passing()).toEqual([]);
    rerender(seat({ tricks: 2 }));
    const wave = passing();
    for (const moved of [".livingCrystal", ".livingFlash"].map((part) => wave.filter(of(part)))) {
      // At its height, among frames of rest.
      const heights = moved.map(({ frames }) => frames.filter((frame) => frame.opacity === 1 || String(frame.transform).includes("1.3")).map(({ offset }) => Number(offset)));
      expect(heights.map(({ length }) => length)).toEqual(Array(14).fill(1));
      for (const [nth, [height]] of heights.slice(1).entries()) expect(height).toBeGreaterThan(heights[nth]![0]!);
      // One end for all of them: at each end the page has work to do.
      expect(new Set(moved.map(({ lasts }) => lasts)).size).toBe(1);
    }
    // Nothing of it stays.
    for (const { frames } of wave) expect(frames.at(-1)).toMatchObject(frames.at(-1)!.opacity === undefined ? { transform: "scale(1)" } : { opacity: 0 });
  });

  it("begins the wave anew for the next trick, and not at another drawing, nor as a new round begins", async () => {
    const { rerender } = await drawn({ tricks: 3 });
    for (const now of [{ tricks: 3, isTurn: true }, { tricks: 0 }, { tricks: 0 }]) rerender(seat(now));
    expect(passing()).toEqual([]);
    rerender(seat({ tricks: 1 }));
    const [first] = passing();
    rerender(seat({ tricks: 2 }));
    expect(passing()).not.toContain(first);
    expect(passing().filter(of(".livingCrystal"))).toHaveLength(14);
    expect(passing().filter(of(".livingFlash"))).toHaveLength(14);
  });

  it("waits with the wave for the tile that took the trick to hit the table", async () => {
    const at = (tricks: number, isDown: boolean) => <TileDown value={isDown}>{seat({ tricks })}</TileDown>;
    const { rerender } = render(at(0, true));
    await come();
    rerender(at(1, false));
    expect(passing()).toEqual([]);
    rerender(at(1, true));
    expect(passing().length).toBeGreaterThan(0);
  });

  it("is moved by the graphics card alone, and no two motions are of one element", async () => {
    const { rerender } = await drawn({ tricks: 0 });
    rerender(seat({ tricks: 1, isTurn: true }));
    const moved = moving().flatMap(({ frames }) => frames.flatMap((frame) => Object.keys(frame)));
    expect([...new Set(moved)].sort()).toEqual(["easing", "offset", "opacity", "transform"]);
    expect(new Set(moving().map(({ element }) => element)).size).toBe(moving().length);
  });

  it("leaves nothing that goes on once it has left the page", async () => {
    const { rerender, unmount } = await drawn({ tricks: 0 });
    rerender(seat({ tricks: 1, isTurn: true }));
    expect(moving().length).toBeGreaterThan(30);
    unmount();
    expect(moving()).toEqual([]);
  });

  it("leaves the frames of the store as they were, at a table too", () => {
    render(seat({ loadout: { frame: "frame.domino-sovereign" }, tricks: 1 }));
    expect([stills(), crystals(), moving(), pictures.asked]).toEqual([["/assets/shop/frame/domino-sovereign-192.webp"], [], [], []]);
  });
});
