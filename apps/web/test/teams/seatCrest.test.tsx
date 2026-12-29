// @vitest-environment happy-dom
import type { CrestSetting, PublicLoadout } from "@domino-poker/shared";
import { existsSync } from "node:fs";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayerAvatar, type PlayerAvatarProps } from "../../components/PlayerAvatar";
import { TileDown } from "../../lib/slam/useLanding";
import { ALL_ON, type Switches } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import { AROUND_CREST, settingAddress } from "../../lib/teams/crestUrl";

/** The pictures on their way: `come` lets those asked for so far arrive, or not. */
const asked = vi.hoisted(() => [] as { readonly src: string; readonly come: (isHere: boolean) => void }[]);
vi.mock("../../lib/slam/picture", async (original) => ({
  ...(await original<object>()),
  loadPicture: (src: string) => new Promise((resolve, reject) => asked.push({ src, come: (isHere) => (isHere ? resolve(new Image()) : reject(new Error("gone"))) }))
}));
/** The browser has nothing to do. */
const idle = vi.hoisted(() => ({ runs: new Set<() => void>() }));
vi.mock("../../lib/idle", () => ({
  whenIdle: (run: () => void) => {
    idle.runs.add(run);
    return () => idle.runs.delete(run);
  }
}));

const OWLS = "3-7-12-4-11-2-v1";
/** In a laurel, which leaves too little of the crest where there is little room: a gold frame takes its place there. */
const LARKS = "1-2-3-4-5-6-v1";
const SMALL_LARKS = "1-2-3-4-5-1-v1";
const rest = (): Promise<void> => act(async () => {
  const runs = [...idle.runs];
  idle.runs.clear();
  runs.forEach((run) => run());
});
const come = (isHere = true): Promise<void> => act(async () => asked.splice(0).forEach((each) => each.come(isHere)));
const names = (): readonly string[] => asked.map(({ src }) => src.replace(/^https?:\/\/[^/]+/u, ""));

const wearing = (code: string | null, setting: CrestSetting = 0): PublicLoadout => (code === null ? {} : { crest: { code, setting } });
interface Shown {
  readonly look?: PublicLoadout | undefined;
  readonly place?: PlayerAvatarProps["place"];
  readonly isDown?: boolean;
  readonly isOn?: boolean;
}
const seat = ({ look = wearing(OWLS), place = "table", isDown = true, isOn = true }: Shown = {}) => (
  <SwitchesContext.Provider value={{ get: () => (isOn ? ALL_ON : TEAMS_OFF), subscribe: () => () => undefined }}>
    <TileDown value={isDown}>
      <PlayerAvatar place={place} src="/assets/avatars/avatar-01.webp" loadout={look} name="Marta" />
    </TileDown>
  </SwitchesContext.Provider>
);
const TEAMS_OFF: Switches = { isSettled: true, isOn: (key) => key !== "teams" };

/** What is drawn on the avatar's rim, the lowest first. */
const drawn = (): readonly string[] => [...document.querySelectorAll<HTMLImageElement>(".seatCrest img")].map((img) => img.getAttribute("src")!.replace(/^https?:\/\/[^/]+/u, ""));
const crestOf = (code: string): string => `/teams/crest/${code}?s=96`;

beforeEach(() => {
  asked.length = 0;
  idle.runs.clear();
});
afterEach(cleanup);

describe("the crest on a player's picture", () => {
  it.each([
    [0, []],
    [5, ["/assets/teams/crest/T55-setting-5.avif"]],
    [10, ["/assets/teams/crest/T56-setting-10.avif"]],
    [15, ["/assets/teams/crest/T57-setting-15.avif"]],
    [20, ["/assets/teams/crest/T58-setting-20.avif"]]
  ] as const)("lies on the setting of level %i, and both are seen at once", async (setting, under) => {
    render(seat({ look: wearing(OWLS, setting) }));
    await rest();
    expect([drawn(), names()]).toEqual([[], [crestOf(OWLS), ...under]]);
    await come();
    expect(drawn()).toEqual([...under, crestOf(OWLS)]);
    expect(under.every((address) => existsSync(`public${address}`))).toBe(true);
  });

  it("is not there for who has no team, nor in a list, nor in the lobby, which has the player's own", async () => {
    const { rerender } = render(seat({ look: wearing(null) }));
    for (const place of ["cup", "leaderboard", "results", "classicRoomOwner", "lobby", "victory", "shop"] as const) rerender(seat({ place }));
    await rest();
    expect(asked).toEqual([]);
    for (const place of ["phoneTable", "classicPhone", "waitingRoom", "classicRoomSeat"] as const) {
      rerender(seat({ place }));
      await rest();
      await come();
      expect(drawn(), place).toEqual([crestOf(OWLS)]);
    }
  });

  it("is gone at once for who leaves the team, and nothing of it comes back", async () => {
    const { rerender } = render(seat());
    await rest();
    await come();
    rerender(seat({ look: wearing(null) }));
    expect(document.querySelector(".seatCrest")).toBeNull();
    rerender(seat({ look: wearing(LARKS) }));
    expect(drawn()).toEqual([]);
  });

  it("is not that of the team they were in while the next one is on its way", async () => {
    const { rerender } = render(seat());
    await rest();
    await come();
    rerender(seat({ look: wearing(LARKS) }));
    expect(drawn()).toEqual([]);
    await rest();
    await come();
    expect(drawn()).toEqual([crestOf(SMALL_LARKS)]);
  });

  it("keeps its setting until the next one is here", async () => {
    const { rerender } = render(seat({ look: wearing(OWLS, 5) }));
    await rest();
    await come();
    rerender(seat({ look: wearing(OWLS, 10) }));
    expect(drawn()).toEqual([settingAddress(5), crestOf(OWLS)]);
    await rest();
    await come();
    expect(drawn()).toEqual([settingAddress(10), crestOf(OWLS)]);
  });

  it("is asked for only once the browser is at rest, and never while a tile is on its way", async () => {
    const { rerender } = render(seat({ isDown: false }));
    await rest();
    expect([asked.length, idle.runs.size]).toEqual([0, 0]);
    rerender(seat());
    expect([asked.length, idle.runs.size]).toEqual([0, 1]);
    // A tile is thrown before the browser comes to it.
    rerender(seat({ isDown: false }));
    await rest();
    expect(asked).toEqual([]);
    // What is drawn already stays while tiles are thrown.
    rerender(seat());
    await rest();
    await come();
    rerender(seat({ isDown: false }));
    expect(drawn()).toEqual([crestOf(OWLS)]);
    // And nothing is asked for again.
    rerender(seat());
    await rest();
    expect(asked).toEqual([]);
  });

  it("does not come in the middle of a throw, though its pictures do: it is put on when the tile is down", async () => {
    const { rerender } = render(seat());
    await rest();
    rerender(seat({ isDown: false }));
    await come();
    expect(drawn()).toEqual([]);
    rerender(seat());
    await rest();
    await come();
    expect(drawn()).toEqual([crestOf(OWLS)]);
  });

  it("is left out when its picture does not come, and is not asked for with each tile again", async () => {
    const { rerender } = render(seat());
    await rest();
    await come(false);
    expect(document.querySelector(".seatCrest")).toBeNull();
    rerender(seat({ isDown: false }));
    rerender(seat());
    await rest();
    expect(asked).toEqual([]);
    // Another crest is another picture.
    rerender(seat({ look: wearing(LARKS) }));
    await rest();
    await come();
    expect(drawn()).toEqual([crestOf(SMALL_LARKS)]);
  });

  it("is on nobody, and asked for by nobody, while Teams is switched off", async () => {
    const { rerender } = render(seat({ isOn: false }));
    await rest();
    expect(asked).toEqual([]);
    rerender(seat());
    await rest();
    await come();
    expect(drawn()).toEqual([crestOf(OWLS)]);
    rerender(seat({ isOn: false }));
    expect(document.querySelector(".seatCrest")).toBeNull();
  });

  it("says nothing aloud and takes no press: the player's name is said, and their card tells the team", async () => {
    render(seat());
    await rest();
    await come();
    const crest = document.querySelector(".seatCrest")!;
    expect(crest.getAttribute("aria-hidden")).toBe("true");
    expect([...crest.querySelectorAll("img")].map((img) => img.alt)).toEqual([""]);
  });

  it("has its setting stand out round it, and lie with its middle where the crest's is", () => {
    // Of a setting that is one wide, the crest takes 0.72, with its middle at 0.5 and 0.565.
    const [left, top, width] = [AROUND_CREST.left, AROUND_CREST.top, AROUND_CREST.width].map((part) => Number.parseFloat(part) / 100) as [number, number, number];
    expect(width).toBeCloseTo(1 / 0.72, 3);
    expect(left + 0.5 * width).toBeCloseTo(0.5, 3);
    expect(top + 0.565 * width).toBeCloseTo(0.5, 3);
  });
});
