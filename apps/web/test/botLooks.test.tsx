// @vitest-environment happy-dom
// What the bots of a game against them wear: dearer things the stronger they are, one look for
// the whole of a game, everywhere their name or their tiles are.
import type { GameState } from "@domino-poker/core";
import { STORE_CATALOG, type StoreItemKind } from "@domino-poker/shared";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DominoPokerGame } from "../components/DominoPokerGame";
import type { BotDifficulty } from "../lib/bot/difficulty";
import { safetyMove } from "../lib/bot/liveness";
import { getAppStrings } from "../lib/i18n";
import { setUniformTiles } from "../lib/uniformTiles";
import type { AudioSettings } from "../lib/useAudioSettings";

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));
vi.mock("../lib/bot/botBridge", () => ({
  decideBid: async () => 1,
  decideMove: async (state: GameState, seat: number) => safetyMove(state.players[seat]!, state)
}));

const labels = getAppStrings("en");
const audio = { play: vi.fn() } as unknown as AudioSettings;
const DEVICES = [["a computer", false], ["a phone", true]] as const;
const AVATARS = ".playerProfileWrap, .mpmProfileWrap";
const POINTS = ".scorePlayerName, .mpmSummaryName";
const BOTS = ["AI 1", "AI 2", "AI 3"];

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const game = (difficulty: BotDifficulty, displayName = "Tester") => (
  <DominoPokerGame audio={audio} difficulty={difficulty} humanProfile={{ avatarUrl: null, displayName, title: null }} labels={labels} numberOfRounds={2} onGameEnd={vi.fn()} onExitToLobby={vi.fn()} />
);
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** What a seat's avatar shows. */
interface Worn {
  readonly frame: string | undefined;
  readonly title: string | undefined;
}
const frameOf = (avatar: HTMLElement) => /frame\/([a-z-]+?)(?:-192)?\.webp/u.exec(avatar.querySelector(".frameImg")?.getAttribute("src") ?? "")?.[1];
const wornBy = (name: string): Worn => {
  const avatar = all(AVATARS).find((one) => one.textContent!.includes(name) || one.querySelector(`[aria-label="${name}"]`) !== null)!;
  return { frame: frameOf(avatar), title: avatar.querySelector(".profileTitle, .mpmProfileTitle")?.textContent ?? undefined };
};
const platesIn = (selector: string) => new Map(all(selector).map((name) => [name.textContent, name.dataset.plate]));

const priceOf = (kind: StoreItemKind, is: (item: { id: string; name: string }) => boolean) => STORE_CATALOG.find((item) => item.kind === kind && is(item))!.price;

/** Answers whatever the game asks of the player, as a player would who takes the first thing offered. */
async function playUntil(done: () => boolean): Promise<void> {
  for (let step = 0; step < 1_600 && !done(); step += 1) {
    // A dialog lies over the hand: it is answered first.
    const offered = [...all(".bidDialog .bidButton, .numberDialog .numberChoices button, .primaryButton"), ...all(".humanTileButton.valid, .mpmHandTile.valid")] as HTMLButtonElement[];
    const button = offered.find((one) => !one.disabled && one.closest("[inert]") === null && one.textContent !== labels.ok);
    if (button) act(() => button.click());
    await wait(250);
  }
  expect(done(), "the game came so far").toBe(true);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  phone.portrait = false;
  setUniformTiles(false);
  vi.useRealTimers();
});

describe.each(DEVICES)("on %s", (_, portrait) => {
  beforeEach(() => void (phone.portrait = portrait));

  // Three bots share out each kind of thing; there are fewer nameplates than bots at every price.
  it.each([
    ["medium", 1, { frame: [0, 75_000], title: [0, 75_000], plate: [0, 75_000] }],
    ["hard", 2, { frame: [100_000, 350_000], title: [100_000, 350_000], plate: [100_000, 350_000] }],
    ["epic", 2, { frame: [300_000, Infinity], title: [160_000, Infinity], plate: [300_000, Infinity] }]
  ] as const)("the bots of a %s game wear things of its prices, no two the same, and stay plain where there are too few; a player who wears nothing stays plain", (difficulty, plated, prices) => {
    render(game(difficulty));
    const plates = platesIn(POINTS);
    const looks = BOTS.map(wornBy);
    const platesWorn = BOTS.map((name) => plates.get(name)).filter((plate) => plate !== undefined);
    const paid = {
      frame: looks.map(({ frame }) => priceOf("avatar_frame", ({ id }) => id === `frame.${frame}`)),
      title: looks.map(({ title }) => priceOf("title", ({ name }) => name === title)),
      plate: platesWorn.map((plate) => priceOf("nameplate", ({ id }) => id === `plate.${plate}`))
    };
    for (const place of ["frame", "title", "plate"] as const) {
      for (const price of paid[place]) {
        expect(price, place).toBeGreaterThanOrEqual(prices[place][0]);
        expect(price, place).toBeLessThanOrEqual(prices[place][1]);
      }
    }
    expect(new Set(looks.map(({ frame }) => frame)).size).toBe(3);
    expect(new Set(looks.map(({ title }) => title)).size).toBe(3);
    expect(platesWorn).toHaveLength(plated);
    expect(new Set(platesWorn).size).toBe(plated);
    expect(wornBy("Tester")).toEqual({ frame: undefined, title: undefined });
    expect(plates.get("Tester")).toBeUndefined();
  });

  it("each has one look for the whole of a game, its rounds and its results too, and another in the next", async () => {
    const { unmount } = render(game("hard"));
    const looks = BOTS.map(wornBy);
    const plates = platesIn(POINTS);
    await playUntil(() => all(".finalScores").length > 0);
    expect(BOTS.map(wornBy)).toEqual(looks);
    expect(platesIn(POINTS)).toEqual(plates);
    expect(new Map([...platesIn(".finalScores dt")].sort())).toEqual(new Map([...plates].sort()));
    unmount();

    // One new game may by chance look the same; twenty do not.
    const others = Array.from({ length: 20 }, () => {
      const next = render(game("hard"));
      const seen = JSON.stringify(BOTS.map(wornBy));
      next.unmount();
      return seen;
    });
    expect(new Set([...others, JSON.stringify(looks)]).size).toBeGreaterThan(5);
  }, 30_000);

  it("a bot's tile in the trick is made of what the bot chose, and is a standard one for who sees all tiles the same", async () => {
    render(game("medium"));
    const trick = ".playedTileWithLabel .dominoTile, .mpmTrickTile .dominoTile";
    await playUntil(() => all(trick).length === 4);
    const materials = () => all(trick).map((tile) => tile.dataset.mat);
    // Walnut is the one material at a medium game's prices, so one bot has it and the rest are plain.
    expect(materials().filter((material) => material !== undefined)).toEqual(["walnut"]);
    act(() => setUniformTiles(true));
    expect(new Set(materials())).toEqual(new Set([undefined]));
  });
});

it("on a computer each bot's tiles lie under the one back it chose, and no two bots' under the same", () => {
  render(game("epic"));
  const backs = all(".hiddenTile img").map((image) => image.getAttribute("src"));
  expect(backs).toHaveLength(21);
  const byBot = [0, 7, 14].map((from) => new Set(backs.slice(from, from + 7)));
  expect(byBot.map((one) => one.size)).toEqual([1, 1, 1]);
  expect(new Set(byBot.flatMap((one) => [...one])).size).toBe(3);
});

it("a game dealt anew for a player whose name has just come has bots of its own", () => {
  const { rerender } = render(game("hard", ""));
  const seen = new Set([JSON.stringify(BOTS.map(wornBy))]);
  for (let at = 0; at < 20; at += 1) {
    rerender(game("hard", `Name ${at}`));
    seen.add(JSON.stringify(BOTS.map(wornBy)));
  }
  expect(seen.size).toBeGreaterThan(5);
});
