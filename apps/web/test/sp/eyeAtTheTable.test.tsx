// @vitest-environment happy-dom
import type { GameState, RevealedTile } from "@domino-poker/core";
import { mulberry32 } from "@domino-poker/engine";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DominoPokerGame } from "../../components/DominoPokerGame";
import { safetyMove } from "../../lib/bot/liveness";
import type { BossMatch } from "../../lib/boss/bosses";
import { getAppStrings } from "../../lib/i18n";
import type { SpGameResult } from "../../lib/sp/spReward";
import type { SpTableInPlay } from "../../lib/sp/useSpTable";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { readSpReviews } from "../review/keptReviews";

/**
 * Crystal Eye in the page of a game against the computer, plain and at the Boss Arena, from the first bid to the result.
 * Nothing on the page draws it yet: the test takes from the table what such a button will.
 */

const atTable = vi.hoisted(() => ({ now: undefined as SpTableInPlay | undefined }));
vi.mock("../../lib/sp/useSpTable", async (original) => {
  const real = await original<typeof import("../../lib/sp/useSpTable")>();
  return { ...real, useSpTable: (first: Parameters<typeof real.useSpTable>[0]) => (atTable.now = real.useSpTable(first)) };
});
// The effects draw from the same chance as the deal, now more and now less: each round is dealt by its number here.
vi.mock("@domino-poker/core", async (original) => {
  const real = await original<typeof import("@domino-poker/core")>();
  return { ...real, startNextRound: (state: GameState) => real.startNextRound(state, real.shuffleSet(mulberry32(state.currentRound))) };
});
/** Everything the bots were asked with, and what the Sage was told of the others' tiles. */
const told = vi.hoisted(() => ({ bots: [] as string[], sage: [] as (readonly RevealedTile[])[] }));
vi.mock("../../lib/bot/botBridge", () => ({
  decideBid: async (...asked: readonly unknown[]) => (told.bots.push(JSON.stringify(asked)), 1),
  decideMove: async (state: GameState, seat: number, ...more: readonly unknown[]) => {
    told.bots.push(JSON.stringify([state, seat, ...more]));
    return safetyMove(state.players[seat]!, state);
  },
  decideHint: async (state: GameState, seat: number, revealed: readonly RevealedTile[]) => {
    told.sage.push(revealed);
    return safetyMove(state.players[seat]!, state);
  }
}));

const labels = getAppStrings("en");
const audio = { play: vi.fn() } as unknown as AudioSettings;
const GAMES: readonly (readonly [string, BossMatch | undefined])[] = [["against bots", undefined], ["at the Boss Arena", { kind: "obsidian" }]];

interface Asked {
  readonly hasEye?: boolean;
  readonly bossMatch?: BossMatch | undefined;
  readonly isAuthed?: boolean;
  readonly onGameEnd?: (result: SpGameResult) => void;
}
const game = ({ bossMatch, ...more }: Asked) => (
  <DominoPokerGame audio={audio} difficulty="epic" humanProfile={{ avatarUrl: null, displayName: "Marta", title: null }} labels={labels} numberOfRounds={2} getToken={() => "token-1"} {...(bossMatch && { bossMatch })} {...more} onExitToLobby={vi.fn()} />
);

const all = (selector: string) => [...document.querySelectorAll<HTMLButtonElement>(selector)].filter((one) => one.closest("[inert]") === null);
const eye = () => atTable.now!.eye;
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const press = (seat: 1 | 2 | 3, back: number) => act(() => atTable.now!.openEye({ seat, back }));
const isOver = () => document.querySelector(".finalScores") !== null;
const ownTile = () => all(".humanTileButton.valid")[0];

/** Answers whatever the game asks of the player, after `look` has had its turn. */
async function playUntil(done: () => boolean, look: () => void = () => undefined): Promise<void> {
  for (let step = 0; step < 1_600 && !done(); step += 1) {
    look();
    const button = all(".bidDialog .bidButton, .numberDialog .numberChoices button, .primaryButton").find((one) => !one.disabled) ?? ownTile();
    if (button) act(() => button.click());
    await wait(250);
  }
  expect(done(), "the game came so far").toBe(true);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", async () => Response.json({ owned: ["bot.supportHuman"] }));
  vi.spyOn(Math, "random").mockImplementation(mulberry32(20261230));
  localStorage.clear();
  told.bots.length = 0;
  told.sage.length = 0;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(GAMES)("a game %s", (_, bossMatch) => {
  /** A whole game, with one press in each round or none, and all that came of it. */
  async function whole(presses: boolean) {
    vi.spyOn(Math, "random").mockImplementation(mulberry32(20261230));
    localStorage.clear();
    told.bots.length = 0;
    const onGameEnd = vi.fn<(result: SpGameResult) => void>();
    render(game({ hasEye: true, bossMatch, onGameEnd }));
    /** What each press opened. The player presses as soon as they may, which is before they bid. */
    const opened: object[] = [];
    await playUntil(isOver, () => {
      if (!presses || eye().ownEye !== "ready") return;
      expect(atTable.now!.table.game.phase).toBe("bidding");
      press(2, 1);
      expect(eye()).toMatchObject({ ownEye: "spent", eyed: [0, 0, 1, 0], eyeTiles: [{ seat: 2 }] });
      opened.push({ ...eye().eyeTiles![0]!, after: null });
    });
    cleanup();
    return { opened, asked: [...told.bots], results: onGameEnd.mock.calls, review: readSpReviews()[0]!.review };
  }

  it("asks the bots the very same with a press in every round and without, ends in the same, and tells the server the same", async () => {
    const [plain, pressed] = [await whole(false), await whole(true)];
    expect([plain.opened.length, pressed.opened.length]).toEqual([0, 2]);
    expect(plain.asked.length).toBeGreaterThan(40);
    expect(pressed.asked).toEqual(plain.asked);
    expect(pressed.results).toHaveLength(1);
    expect(pressed.results).toEqual(plain.results);
    // The game that the browser keeps for the Match Analyst tells of the tile and of when it was opened, and differs in nothing else.
    const seen = (one: typeof plain) => one.review.decisions.flatMap(({ revealed }) => revealed);
    const eyed = (one: typeof plain) => one.review.playedRounds!.map(({ eyeTiles }) => eyeTiles);
    const without = ({ review: { decisions, playedRounds, seat, names, rounds } }: typeof plain) => ({ decisions: decisions.map((each) => ({ ...each, revealed: [] })), playedRounds: playedRounds!.map(({ eyeTiles: _eyeTiles, ...round }) => round), seat, names, rounds });
    expect([seen(plain).length, seen(pressed).length > 0]).toEqual([0, true]);
    expect([eyed(plain), eyed(pressed)]).toEqual([[undefined, undefined], pressed.opened.map((one) => [one])]);
    expect(without(pressed)).toEqual(without(plain));
  }, 30_000);

  it("tells the Sage of the opened tile from the press on, and of no other", async () => {
    render(game({ hasEye: true, bossMatch, isAuthed: true }));
    await playUntil(() => ownTile() !== undefined);
    const askSage = async () => {
      act(() => all(".hintButton")[0]!.click());
      await wait(0);
    };
    await askSage();
    press(3, 0);
    await askSage();
    expect(told.sage).toEqual([[], eye().eyeTiles]);
    expect(told.sage[1]).toHaveLength(1);
    expect(atTable.now!.table.game.players[3]!.hand).toContainEqual(told.sage[1]![0]!.tile);
  });

  it("has no Eye for who has none as it begins, also when it is only known in the middle", async () => {
    const view = render(game({ bossMatch }));
    const nothing = () => {
      expect(eye()).toEqual({});
      press(1, 0);
      expect(eye()).toEqual({});
    };
    nothing();
    view.rerender(game({ hasEye: true, bossMatch }));
    await playUntil(isOver, nothing);
  }, 30_000);

  it("keeps the Eye to its end for who leaves the team or loses the connection in the middle", async () => {
    const view = render(game({ hasEye: true, bossMatch }));
    view.rerender(game({ hasEye: false, bossMatch }));
    const used = new Set<number>();
    await playUntil(isOver, () => {
      if (eye().ownEye !== "ready") return;
      press(1, 0);
      expect(eye().eyeTiles).toHaveLength(1);
      used.add(atTable.now!.table.game.currentRound);
    });
    expect([...used]).toEqual([1, 2]);
  }, 30_000);
});

it("two presses at once are one use, and a press that is refused leaves the table as it is", async () => {
  render(game({ hasEye: true }));
  await playUntil(() => eye().ownEye === "ready");
  act(() => {
    atTable.now!.openEye({ seat: 1, back: 0 });
    atTable.now!.openEye({ seat: 2, back: 0 });
  });
  expect(eye()).toMatchObject({ ownEye: "spent", eyeTiles: [{ seat: 1 }] });
  const { table, eye: shown } = atTable.now!;
  press(3, 0);
  expect(atTable.now!.table).toBe(table);
  expect(atTable.now!.eye).toBe(shown);
});
