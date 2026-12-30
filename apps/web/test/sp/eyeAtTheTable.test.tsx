// @vitest-environment happy-dom
import { tileEquals, tileKey, tileLabel, type DominoTile, type GameState, type RevealedTile } from "@domino-poker/core";
import { mulberry32 } from "@domino-poker/engine";
import { crestSetting, crystalBonus, type PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DominoPokerGame } from "../../components/DominoPokerGame";
import { soundEffects } from "../../lib/audio/soundEffects";
import { safetyMove } from "../../lib/bot/liveness";
import { BOSS_LOOKS, BOSS_SLAMS_FROM, type BossMatch } from "../../lib/boss/bosses";
import { getAppStrings } from "../../lib/i18n";
import { HAND_ROWS, placeInRow } from "../../lib/mp/handRow";
import { centerPoint, MP_MOBILE_POS, REVEALED_POS } from "../../lib/mp/mobileLayout";
import { COMET_MS } from "../../lib/eye/comet";
import { spPlay } from "../../lib/slam/tablePlay";
import type { SpGameResult } from "../../lib/sp/spReward";
import { openEye } from "../../lib/sp/spTable";
import type { SpTableInPlay } from "../../lib/sp/useSpTable";
import { LoadoutContext } from "../../lib/store/LoadoutContext";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { readSpReviews } from "../review/keptReviews";
import { stubPen, wantMotion } from "../slam/table";
import { letMove, moveNothing } from "../teams/moving";

/**
 * Crystal Eye in the page of a game against the computer, plain and at the Boss Arena, from the first bid to the result.
 */

const atTable = vi.hoisted(() => ({ now: undefined as SpTableInPlay | undefined }));
vi.mock("../../lib/sp/useSpTable", async (original) => {
  const real = await original<typeof import("../../lib/sp/useSpTable")>();
  return { ...real, useSpTable: (...asked: Parameters<typeof real.useSpTable>) => (atTable.now = real.useSpTable(...asked)) };
});
// The effects draw from the same chance as the deal, now more and now less: each round is dealt by its number here.
vi.mock("@domino-poker/core", async (original) => {
  const real = await original<typeof import("@domino-poker/core")>();
  return { ...real, startNextRound: (state: GameState) => real.startNextRound(state, real.shuffleSet(mulberry32(state.currentRound))) };
});
/** Everything the bots were asked with, and what the Sage was told of the others' tiles. */
const told = vi.hoisted(() => ({ bots: [] as string[], sage: [] as (readonly RevealedTile[])[], waits: undefined as Promise<void> | undefined }));
vi.mock("../../lib/bot/botBridge", () => ({
  decideBid: async (...asked: readonly unknown[]) => (told.bots.push(JSON.stringify(asked)), 1),
  decideMove: async (state: GameState, seat: number, ...more: readonly unknown[]) => {
    told.bots.push(JSON.stringify([state, seat, ...more]));
    return safetyMove(state.players[seat]!, state);
  },
  decideHint: async (state: GameState, seat: number, revealed: readonly RevealedTile[]) => {
    told.sage.push(revealed);
    await told.waits;
    return safetyMove(state.players[seat]!, state);
  }
}));

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../lib/mobileStage", async (original) => ({ ...(await original<object>()), useIsPhonePortrait: () => phone.portrait }));
vi.mock("../../lib/slam/picture", () => ({ loadPicture: async () => new Image() }));

const labels = getAppStrings("en");
const audio = { play: vi.fn() } as unknown as AudioSettings;
const GAMES: readonly (readonly [string, BossMatch | undefined])[] = [["against bots", undefined], ["at the Boss Arena", { kind: "obsidian" }]];

interface Asked {
  readonly hasEye?: boolean;
  readonly bossMatch?: BossMatch | undefined;
  readonly isAuthed?: boolean;
  readonly ownsLightning?: boolean;
  readonly onGameEnd?: (result: SpGameResult) => void;
}
const game = ({ bossMatch, ...more }: Asked) => (
  <DominoPokerGame audio={audio} difficulty="epic" humanProfile={{ avatarUrl: null, displayName: "Marta", title: null }} labels={labels} numberOfRounds={2} getToken={() => "token-1"} {...(bossMatch && { bossMatch })} {...more} onExitToLobby={vi.fn()} />
);

const all = (selector: string) => [...document.querySelectorAll<HTMLButtonElement>(selector)].filter((one) => one.closest("[inert]") === null);
const eye = () => atTable.now!.eye;
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** What the game says to a press, whatever the page has for it. */
const force = (seat: 1 | 2 | 3, back: number) => act(() => atTable.now!.openEye({ seat, back }));
/** As a player does it: the button, on a phone the avatar, and the back. */
async function press(seat: 1 | 2 | 3, back: number): Promise<void> {
  await wordsCome();
  const { name } = atTable.now!.table.game.players[seat]!;
  const presses = (called: string) => act(() => all(`button[aria-label="${called}"]`)[0]!.click());
  presses("Open a tile");
  if (phone.portrait) presses(name);
  presses(`Open tile ${back + 1} of ${name}`);
  await wait(COMET_MS);
}
const isOver = () => document.querySelector(".finalScores") !== null;
const ownTile = () => all(".humanTileButton.valid, .mpmHandTile.valid")[0];

/** Answers whatever the game asks of the player, after `look` has had its turn. */
async function playUntil(done: () => boolean, look: () => void | Promise<void> = () => undefined): Promise<void> {
  for (let step = 0; step < 1_600 && !done(); step += 1) {
    await look();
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
  phone.portrait = false;
});
afterEach(() => {
  cleanup();
  moveNothing();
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
    await playUntil(isOver, async () => {
      if (!presses || eye().ownEye !== "ready") return;
      expect(atTable.now!.table.game.phase).toBe("bidding");
      await press(2, 1);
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
    await press(3, 0);
    await askSage();
    expect(told.sage).toEqual([[], eye().eyeTiles]);
    expect(told.sage[1]).toHaveLength(1);
    expect(atTable.now!.table.game.players[3]!.hand).toContainEqual(told.sage[1]![0]!.tile);
  });

  it("takes the shown advice away as a tile is opened, and asking again in that turn is free, once", async () => {
    render(game({ hasEye: true, bossMatch, isAuthed: true }));
    await playUntil(() => ownTile() !== undefined);
    const sage = () => all(".hintButton")[0]!;
    const isShown = () => parts(".humanTileButton.recommended").length > 0;
    const asks = async () => {
      act(() => sage().click());
      await wait(0);
    };
    const left = () => Number(sage().textContent);
    const all3 = left();
    await asks();
    expect([isShown(), left()]).toEqual([true, all3 - 1]);
    await press(3, 0);
    expect([isShown(), left(), sage().disabled]).toEqual([false, all3 - 1, false]);
    await asks();
    expect([isShown(), left()]).toEqual([true, all3 - 1]);
    await asks();
    expect([isShown(), left()]).toEqual([true, all3 - 2]);
  });

  it("the free one is there also when it was the last of the round, and is gone with the turn", async () => {
    render(game({ hasEye: true, bossMatch, isAuthed: true }));
    await playUntil(() => ownTile() !== undefined);
    const sage = () => all(".hintButton")[0]!;
    while (!sage().disabled) {
      act(() => sage().click());
      await wait(0);
    }
    expect(sage().textContent).toBe("0");
    await press(3, 0);
    expect(sage().disabled).toBe(false);
    const { currentTrick, completedTricks } = atTable.now!.table.game;
    await playUntil(() => atTable.now!.table.game.completedTricks.length > completedTricks.length && ownTile() !== undefined);
    expect([currentTrick.length < 4, sage().disabled]).toEqual([true, true]);
  });

  it("a tile opened while the Sage is thinking: what they thought of is not shown, and costs nothing", async () => {
    render(game({ hasEye: true, bossMatch, isAuthed: true }));
    await playUntil(() => ownTile() !== undefined);
    const sage = () => all(".hintButton")[0]!;
    const before = sage().textContent;
    let answers: () => void = () => undefined;
    told.waits = new Promise<void>((resolve) => void (answers = resolve));
    act(() => sage().click());
    await press(3, 0);
    answers();
    told.waits = undefined;
    await wait(0);
    expect([parts(".humanTileButton.recommended").length, sage().textContent, sage().disabled]).toEqual([0, before, false]);
  });

  it("has no Eye for who has none as it begins, also when it is only known in the middle", async () => {
    const view = render(game({ bossMatch }));
    const nothing = () => {
      expect([eye(), parts(".eyeButton")]).toEqual([{}, []]);
      force(1, 0);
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
    await playUntil(isOver, async () => {
      if (eye().ownEye !== "ready") return;
      await press(1, 0);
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
  force(3, 0);
  expect(atTable.now!.table).toBe(table);
  expect(atTable.now!.eye).toBe(shown);
});

const SCREENS = [["a computer", false], ["a phone", true]] as const;
const EVERYWHERE = GAMES.flatMap(([where, bossMatch]) => SCREENS.map(([screen, portrait]) => [where, screen, bossMatch, portrait] as const));
type BotSeat = 1 | 2 | 3;
const BOTS: readonly BotSeat[] = [1, 2, 3];

const parts = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const eyed = () => parts(".eyedTile");
const news = () => parts(".srOnly[aria-live='polite']").map(({ textContent }) => textContent).join("");
const botAt = (seat: BotSeat) => atTable.now!.table.game.players[seat]!;
const holds = (seat: BotSeat, one: DominoTile) => botAt(seat).hand.some((tile) => tileEquals(tile, one));
/** The words come a moment after the table. */
const wordsCome = () => act(async () => void (await vi.dynamicImportSettled()));
const mayPress = () => eye().ownEye === "ready";
/** The back under which that tile lies for who presses. */
const backOf = (seat: BotSeat, one: DominoTile) =>
  botAt(seat).hand.findIndex((_, back) => openEye(atTable.now!.table, { seat, back }).seenByEye.some(({ tile }) => tileEquals(tile, one)));

/** What lies on the place of each tile of a bot's hand, from its avatar on; on a phone only what lies open, and the number. */
function handAt(seat: BotSeat): readonly string[] {
  const sort = (tile: HTMLElement) => (tile.matches(".eyedTile") ? "eyed" : tile.matches(".revealedTile") ? "struck" : "back");
  const at = ({ left, top }: { readonly left?: unknown; readonly top?: unknown }) => {
    const px = (side: unknown) => (typeof side === "number" ? `${side}px` : String(side));
    return parts(".hiddenTile, .revealedTile").filter((tile) => tile.parentElement!.closest(".revealedTile") === null && tile.style.left === px(left) && tile.style.top === px(top));
  };
  const places = phone.portrait ? REVEALED_POS[seat].map(centerPoint) : Array.from({ length: 7 }, (_, nth) => placeInRow(HAND_ROWS[seat], nth));
  const lie = places.map((place) => at(place).map(sort).join(" and ")).filter(Boolean);
  return phone.portrait ? [...lie, parts(".mpmTileCount")[BOTS.indexOf(seat)]!.textContent!] : lie;
}
/** The same as it has to be: first what Lightning turned up, then what the Eye has open, then the backs. */
function handHeld(seat: BotSeat): readonly string[] {
  const of = (tiles: readonly RevealedTile[] = []) => tiles.filter((one) => one.seat === seat && holds(seat, one.tile));
  const [struck, seen] = [of(atTable.now!.table.lightning?.revealed), of(eye().eyeTiles)];
  const open = [...struck.map(() => "struck"), ...seen.map(() => "eyed")];
  const { length } = botAt(seat).hand;
  return phone.portrait ? [...open, String(length)] : [...open, ...Array.from({ length: length - open.length }, () => "back")];
}

describe.each(EVERYWHERE)("a tile opened %s, on %s,", (_where, _screen, bossMatch, portrait) => {
  beforeEach(() => {
    phone.portrait = portrait;
    // What the table shows is what the game holds: no strike is in the air.
    wantMotion(false);
  });

  it.each(BOTS)("lies face up beside the avatar of the bot at %s, and is one of those it still has", async (seat) => {
    render(game({ hasEye: true, bossMatch }));
    await playUntil(mayPress);
    expect([handAt(seat), eyed()]).toEqual([portrait ? ["7"] : Array.from({ length: 7 }, () => "back"), []]);
    await press(seat, 3);
    const [{ tile }] = eye().eyeTiles as readonly [RevealedTile];
    const said = `${botAt(seat).name} has ${tileLabel(tile)}`;
    expect(eyed().map((one) => [one.getAttribute("aria-label"), one.querySelectorAll(".pip").length])).toEqual([[said, tile.side1 + tile.side2]]);
    expect(handAt(seat)).toEqual(portrait ? ["eyed", "7"] : ["eyed", ...Array.from({ length: 6 }, () => "back")]);
    expect(news()).toBe(said);
  });

  it("stays there until the bot plays it, and in every round there is another", async () => {
    render(game({ hasEye: true, bossMatch, ownsLightning: true }));
    /** By rounds: how often the opened tile was seen in the hand, and how often its bot had played it. */
    const seen = { 1: [0, 0], 2: [0, 0] } as Record<number, [number, number]>;
    let tile: DominoTile | undefined;
    await playUntil(isOver, async () => {
      const { currentRound, phase } = atTable.now!.table.game;
      if (mayPress()) {
        expect(eyed()).toEqual([]);
        await press(2, currentRound);
        tile = eye().eyeTiles![0]!.tile;
      }
      for (const seat of BOTS) expect([seat, handAt(seat)]).toEqual([seat, handHeld(seat)]);
      if (tile !== undefined && phase === "playing") seen[currentRound]![holds(2, tile) ? 0 : 1] += 1;
    });
    expect(Object.values(seen).flat().every((times) => times > 0)).toBe(true);
  }, 30_000);
});

describe("the page of a game with the Eye", () => {
  const FROM_THE_EYE: PublicLoadout = { crest: { code: "3-7-12-4-11-2-v1", setting: crestSetting(crystalBonus("reward.eye.crystal")!.level) } };
  const worn = (page: ReturnType<typeof game>) => <LoadoutContext value={FROM_THE_EYE}>{page}</LoadoutContext>;
  beforeEach(() => void vi.spyOn(soundEffects, "loadSound").mockImplementation(() => undefined));

  it("asks for what the Eye is seen and heard with as it begins; without the Eye it asks for nothing and holds nothing of it, whatever the player's team has", async () => {
    /** The parts of the page as the game begins, beside its table. */
    const begins = (hasEye: boolean) => {
      vi.spyOn(Math, "random").mockImplementation(mulberry32(20261230));
      vi.mocked(soundEffects.loadSound).mockClear();
      render(worn(game({ hasEye })));
      return parts(".gameShell > *").length;
    };
    const withEye = begins(true);
    expect(soundEffects.loadSound).toHaveBeenCalledWith("crystalEye");
    cleanup();
    // One part reads out what is opened, and the other sets it in motion.
    expect(begins(false)).toBe(withEye - 2);
    await playUntil(() => atTable.now!.table.game.completedTricks.length === 2, () => expect(document.body.innerHTML).not.toMatch(/eye/iu));
    expect(soundEffects.loadSound).not.toHaveBeenCalledWith("crystalEye");
  });

  it.each(SCREENS)("asks for the bid over the middle of the table on %s, where no tile of a bot lies under the window; without the Eye it is asked where it was", async (_screen, portrait) => {
    phone.portrait = portrait;
    const placeOf = async (hasEye: boolean) => {
      render(game({ hasEye }));
      await playUntil(() => parts(".bidDialog").length > 0);
      const { left, top } = parts(".bidDialog")[0]!.parentElement!.style;
      const middle = (side: "left" | "top", part: number, whole: number) => {
        const { style } = parts(".fixedStage, .mpmStage")[0]!;
        return Number.parseFloat(style[side]) + part * whole * Number(/scale\(([\d.]+)\)/u.exec(style.transform)![1]);
      };
      const { table } = MP_MOBILE_POS;
      const due = portrait ? [middle("left", table.cx, 1080), middle("top", table.cy, 2340)] : [middle("left", 673, 1), middle("top", 545, 1)];
      cleanup();
      vi.spyOn(Math, "random").mockImplementation(mulberry32(20261230));
      return { at: [left, top].map((px) => (px === "" ? null : Math.round(Number.parseFloat(px)))), due: due.map(Math.round) };
    };
    const { at, due } = await placeOf(true);
    expect(at).toEqual(due);
    expect((await placeOf(false)).at).toEqual([null, null]);
  });

  it("shows the tile on the other table too as a phone is turned", async () => {
    const page = render(game({ hasEye: true }));
    await playUntil(mayPress);
    await press(1, 0);
    for (const portrait of [true, false]) {
      phone.portrait = portrait;
      page.rerender(game({ hasEye: true }));
      expect(handAt(1)[0]).toBe("eyed");
      expect(eyed()).toHaveLength(1);
    }
  });
});

describe("the moments of the Eye in a game against the computer", () => {
  const heard: string[] = [];
  beforeEach(() => {
    heard.length = 0;
    wantMotion(true);
    stubPen();
    letMove();
    vi.spyOn(soundEffects, "play").mockImplementation((name) => void heard.push(name));
  });
  const eyes = () => heard.filter((name) => name === "crystalEye").length;
  /** The eyes that open, those that close over a tile, and the tiles that fly to the trick. */
  const lights = () => [parts("[data-opens]").length, parts(".eyeScene .eyeSignFlash").length, parts(".eyeFlight").length];

  interface Played {
    readonly round: number;
    readonly seat: BotSeat;
    readonly tile: DominoTile;
    readonly isSlammed: boolean;
  }
  interface Known {
    readonly played: readonly Played[];
    /** By rounds: what Lightning turns up. */
    readonly struck: ReadonlyMap<number, RevealedTile>;
  }
  let gone: Known | undefined;
  /** Every tile the bosses play in a game with these tiles, which is the same each time: one game tells it for all the tests. */
  async function known(): Promise<Known> {
    if (gone !== undefined) return gone;
    wantMotion(false);
    render(game({ hasEye: true, ownsLightning: true, bossMatch: { kind: "obsidian" } }));
    const played = new Map<string, Played>();
    const struck = new Map<number, RevealedTile>();
    await playUntil(isOver, () => {
      const { game: now, lightning } = atTable.now!.table;
      const last = now.currentTrick.at(-1);
      const round = now.currentRound;
      if (last !== undefined && last.playerIndex !== 0) {
        const isSlammed = spPlay(now, [undefined, ...BOSS_LOOKS], BOSS_SLAMS_FROM)?.moment != null;
        played.set(`${round} ${tileKey(last.tile)}`, { round, seat: last.playerIndex as BotSeat, tile: last.tile, isSlammed });
      }
      for (const one of lightning?.revealed ?? []) struck.set(round, one);
    });
    cleanup();
    vi.spyOn(Math, "random").mockImplementation(mulberry32(20261230));
    wantMotion(true);
    return (gone = { played: [...played.values()], struck });
  }
  /** The game again, up to where the first tile of `round` may be opened, and that very one is. */
  async function opensIt(round: number, seat: BotSeat, tile: DominoTile, ownsLightning = false) {
    render(game({ hasEye: true, ownsLightning, bossMatch: { kind: "obsidian" } }));
    await playUntil(() => atTable.now!.table.game.currentRound === round && mayPress());
    heard.length = 0;
    await press(seat, backOf(seat, tile));
    expect(eye().eyeTiles).toEqual([{ seat, tile }]);
  }

  it("the eye of light comes over the tile, with one sound, and closes as the tile flies to the trick; one that is slammed is the slam's", async () => {
    const { played } = await known();
    for (const isSlammed of [false, true]) {
      const { round, seat, tile } = played.find((one) => one.isSlammed === isSlammed)!;
      await opensIt(round, seat, tile);
      expect([lights(), eyes()]).toEqual([[1, 0, 0], 1]);
      let last = lights();
      await playUntil(() => !holds(seat, tile), () => void (last = lights()));
      expect([isSlammed, last.slice(1), lights().slice(1), eyes()]).toEqual([isSlammed, [0, 0], [1, isSlammed ? 0 : 1], 1]);
      cleanup();
      vi.spyOn(Math, "random").mockImplementation(mulberry32(20261230));
    }
  }, 60_000);

  it.each(SCREENS)("on %s it lies behind the tile that Lightning has turned up beside the same avatar", async (_screen, portrait) => {
    const { played, struck } = await known();
    const [round, { seat, tile }] = [...struck][0]!;
    phone.portrait = portrait;
    wantMotion(false);
    // Of the others in that hand the one that is played last.
    const other = played.filter((one) => one.round === round && one.seat === seat && !tileEquals(one.tile, tile)).at(-1)!;
    await opensIt(round, seat as BotSeat, other.tile, true);
    await playUntil(() => atTable.now!.table.lightning!.revealed.length > 0);
    expect(handAt(seat as BotSeat).slice(0, 2)).toEqual(["struck", "eyed"]);
    expect(handAt(seat as BotSeat)).toEqual(handHeld(seat as BotSeat));
  }, 60_000);

  it("a tile that Lightning turns up is the Eye's until the strike has landed", async () => {
    const { struck } = await known();
    const [round, { seat, tile }] = [...struck][0]!;
    await opensIt(round, seat as BotSeat, tile, true);
    const isStruck = () => atTable.now!.table.lightning!.revealed.length > 0;
    await playUntil(isStruck);
    expect(eye().eyeTiles).toBeUndefined();
    expect(parts(".revealedTile").map(({ dataset }) => dataset.eyed)).toEqual([`${seat}:${tileKey(tile)}`]);
    await playUntil(() => eyed().length === 0);
    expect(parts(".revealedTile").map(({ dataset }) => dataset.revealed)).toEqual([tileKey(tile)]);
    expect(lights()[1]).toBe(1);
  }, 60_000);
});
