// @vitest-environment happy-dom
import type { GameState, Player } from "@domino-poker/core";
import { STORE_CATALOG, type PublicLoadout } from "@domino-poker/shared";
import { cleanup, render } from "@testing-library/react";
import type { ComponentProps, ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OtherSeat } from "../../components/classic/ClassicSeats";
import { MpPlayStage } from "../../components/mp/MpPlayStage";
import { PlayerAvatar } from "../../components/PlayerAvatar";
import { PlayerName } from "../../components/PlayerName";
import { PlayerSeat } from "../../components/PlayerSeat";
import { SpMobileTable } from "../../components/SpMobileTable";
import { DESKTOP, phonePlaces } from "../../lib/classic/tableLayout";
import { cupTableView } from "../../lib/cup/table/tableView";
import { getAppStrings } from "../../lib/i18n";
import { NO_LIGHTNING } from "../../lib/slam/strike";
import { TileDown } from "../../lib/slam/useLanding";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { seatFrame, seatsOf } from "../cup/table/messages";
import { wantMotion } from "../slam/table";
import { htmlOf } from "./drawn";
import { letMove, moveNothing, moving } from "./moving";

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../lib/mobileStage", async (original) => ({ ...(await original<object>()), useIsPhonePortrait: () => phone.portrait }));

const labels = getAppStrings("en");
const LOOK: PublicLoadout = { plate: "reward.plate.crystal" };
const SHEET = "/assets/shop/nameplate/crystal-nameplate.webp";
const NAMES = ["Al", "KaspersTheKing16"];

const all = (selector: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(selector)];
/** The parts of the stone drawn in `root`: its two ends and what is between them. */
const partsIn = (root: ParentNode) => all("i", root).filter(({ style }) => style.backgroundImage.includes(SHEET)).length;
const endless = () => moving().filter((one) => one.endless);
/** What is seen for a moment, and gone. */
const passing = () => moving().filter((one) => !one.endless);
const glowing = () => endless().filter(({ element }) => element.matches(".crystalPlateCore")).length;

type Seat = Partial<ComponentProps<typeof PlayerAvatar>>;
const AT_TABLES = ["table", "phoneTable", "classicPhone"] as const;
const seat = ({ name = "Al", ...more }: Seat = {}) => <PlayerAvatar place="table" src="/a.webp" title="King" loadout={LOOK} name={name} {...more} />;

beforeEach(() => {
  wantMotion(true);
  letMove();
});
afterEach(() => {
  cleanup();
  phone.portrait = false;
  moveNothing();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a name on Crystal Nameplate", () => {
  it.each(NAMES)("%s has the whole stone behind it, and stands there as it is written", (name) => {
    render(<PlayerName variant="full" loadout={LOOK} id="who">{name}</PlayerName>);
    const [plate] = all('[data-plate="crystal"]');
    expect([plate!.id, plate!.textContent]).toEqual(["who", name]);
    const [stone] = all('[aria-hidden="true"]', plate);
    expect([partsIn(stone!), stone!.textContent]).toEqual([3, ""]);
  });

  it.each(NAMES)("%s has it lie still everywhere but at a table", (name) => {
    render(<PlayerName variant="full" loadout={LOOK}>{name}</PlayerName>);
    render(<PlayerName variant="full" loadout={LOOK} className="cardName">{name}</PlayerName>);
    expect(all(".crystalPlate")).toHaveLength(2);
    expect(moving()).toEqual([]);
    for (const place of AT_TABLES) {
      const { unmount } = render(seat({ place, name }));
      expect(endless().length, place).toBeGreaterThan(0);
      unmount();
    }
  });

  it("is a stripe in a list, and asks there for no picture", () => {
    expect(htmlOf(<PlayerName variant="compact" loadout={LOOK}>Marta</PlayerName>)).toBe('<span class="plateStripe" data-plate="crystal">Marta</span>');
  });

  it("leaves the plates of the store as they were, at a table too", () => {
    for (const { id } of STORE_CATALOG.filter(({ kind }) => kind === "nameplate")) {
      const name = id.slice("plate.".length);
      expect(htmlOf(<PlayerName variant="full" loadout={{ plate: id }}>Marta</PlayerName>)).toBe(`<span class="plateBox plate" data-plate="${name}">Marta</span>`);
      expect(htmlOf(seat({ loadout: { plate: id }, title: null, isTurn: true, tricks: 1 }))).toContain(`<div class="profileBottom"><div class="plateBox plate" data-plate="${name}"><div class="profileName activeName">Al</div></div></div>`);
    }
    expect(moving()).toEqual([]);
  });
});

describe("at a table", () => {
  it.each(AT_TABLES)("one light goes along the cut without end, and a spark is struck where it arrives (%s)", (place) => {
    render(seat({ place }));
    expect(endless().map(({ element, lasts }) => [element.className, lasts])).toEqual([["crystalPlateLight", 7000], ["crystalPlateLit", 7000], ["crystalPlateSpark", 7000]]);
    const [light, lit, spark] = endless().map(({ frames }) => frames);
    // What is lit goes the other way, and so stands still in the light.
    for (const nth of [0, 1]) expect(lit![nth]!.offset).toBe(light![nth]!.offset);
    // From before the one end to past the other, however long the name.
    expect([light![0]!.transform, light![1]!.transform]).toEqual([expect.stringMatching(/^translateX\(calc\(0cqw - /u), expect.stringMatching(/^translateX\(calc\(100cqw \+ /u)]);
    const struck = spark!.reduce((best, frame) => (Number(frame.opacity) > Number(best.opacity) ? frame : best));
    expect(struck.transform).toContain("100cqw");
    expect(Math.abs(Number(struck.offset) - Number(light![1]!.offset))).toBeLessThan(0.02);
  });

  it("the light goes from one player's plate to the next, not over all at once", () => {
    render(<>{[0, 1, 2, 3].map((nth) => <PlayerAvatar key={nth} place="table" src="/a.webp" name={`P${nth}`} loadout={LOOK} />)}</>);
    const begins = endless().filter(({ element }) => element.matches(".crystalPlateLight")).map(({ delay }) => delay);
    expect(new Set(begins).size).toBe(4);
    expect(Math.min(...begins)).toBe(0);
  });

  it("the stone lights up from within while its player has the turn", () => {
    const { rerender } = render(seat());
    expect(glowing()).toBe(0);
    rerender(seat({ isTurn: true }));
    expect(glowing()).toBe(1);
    const { lasts, frames: [dim, bright] } = endless().find(({ element }) => element.matches(".crystalPlateCore"))!;
    expect([lasts > 500, Number(bright!.opacity) > Number(dim!.opacity)]).toEqual([true, true]);
    rerender(seat());
    expect(glowing()).toBe(0);
  });

  it("a trick won sends one spark round the setting, which is gone after it", async () => {
    const { rerender } = render(seat({ tricks: 1 }));
    expect(passing()).toEqual([]);
    rerender(seat({ tricks: 2 }));
    const [flash, spark, ...more] = passing();
    expect([more, all(".crystalPlateSpark").length]).toEqual([[], 2]);
    // Over the upper edge, and back under the lower one.
    const heights = spark!.frames.map(({ transform }) => Math.sign(Number(/, calc\(0cqw ([+-] [\d.]+)/u.exec(String(transform))![1]!.replace(" ", ""))));
    expect(heights).toEqual([0, -1, -1, 0, 1, 1, 0]);
    await vi.waitFor(() => {
      flash!.end();
      spark!.end();
      expect([all(".crystalPlateSpark").length, all(".crystalPlateCore").length]).toEqual([1, 1]);
    });
  });

  it("a trick is news once: not to who comes later, not at another drawing, and not as a new round begins", () => {
    const { rerender } = render(seat({ tricks: 3 }));
    for (const now of [{ tricks: 3, isTurn: true }, { tricks: 0 }, { tricks: 0 }]) rerender(seat(now));
    expect(passing()).toEqual([]);
    rerender(seat({ tricks: 1 }));
    expect(passing()).toHaveLength(2);
  });

  it("the spark waits for the tile that took the trick to hit the table", () => {
    const at = (tricks: number, isDown: boolean) => <TileDown value={isDown}>{seat({ tricks })}</TileDown>;
    const { rerender } = render(at(0, true));
    rerender(at(1, false));
    expect(passing()).toEqual([]);
    rerender(at(1, true));
    expect(passing()).toHaveLength(2);
  });

  it.each(AT_TABLES)("nothing moves for who wants less motion: the stone is lit in the turn, and stands (%s)", (place) => {
    wantMotion(false);
    const { rerender } = render(seat({ place, tricks: 0 }));
    const lit = () => all(".crystalPlateCore").map(({ dataset }) => dataset.lit !== undefined);
    expect(lit()).toEqual([false]);
    rerender(seat({ place, tricks: 1, isTurn: true }));
    expect(lit()).toEqual([true]);
    expect([moving(), all(".crystalPlateLight, .crystalPlateSpark")]).toEqual([[], []]);
  });

  it("is moved by the graphics card alone, and no two motions are of one element", () => {
    const { rerender } = render(seat({ tricks: 0 }));
    rerender(seat({ tricks: 1, isTurn: true }));
    const moved = moving().flatMap(({ frames }) => frames.flatMap((frame) => Object.keys(frame)));
    expect([...new Set(moved)].sort()).toEqual(["offset", "opacity", "transform"]);
    expect(new Set(moving().map(({ element }) => element)).size).toBe(moving().length);
  });

  it("nothing of it goes on once it has left the page", () => {
    const { rerender, unmount } = render(seat({ tricks: 0 }));
    rerender(seat({ tricks: 1, isTurn: true }));
    expect(moving().length).toBeGreaterThan(5);
    unmount();
    expect(moving()).toEqual([]);
  });
});

describe("every table tells it of the turn and of the tricks", () => {
  /** How a table with this player's plate begins, and how it goes on: they have the turn, and one trick more. */
  const seen = (view: (turn: boolean, tricks: number) => ReactElement) => {
    const { rerender } = render(view(false, 0));
    const before = [glowing(), passing().length];
    rerender(view(true, 1));
    return [before, [glowing(), passing().length]];
  };
  const ANSWERED = [[0, 0], [1, 2]];

  it.each([0, 1, 2, 3] as const)("against the computer, seat %i", (at) => {
    const view = (turn: boolean, tricks: number) => (
      <PlayerSeat gameState={{ currentPlayerIndex: turn ? at : (at + 1) % 4, dealerIndex: 0, phase: "playing" } as GameState} isWinnerGlow={false} labels={labels} loadout={LOOK} lightning={NO_LIGHTNING} player={{ name: "Al", hand: [], bid: 2, tricksWon: tricks } as unknown as Player} seatIndex={at} />
    );
    expect(seen(view)).toEqual(ANSWERED);
  });

  it("against the computer, on a phone", () => {
    const view = (turn: boolean, tricks: number) => {
      const players = [0, 1, 2, 3].map((nth) => ({ name: `P${nth}`, isAI: nth > 0, hand: [], bid: 2, tricksWon: nth === 0 ? tricks : 0, totalScore: 0 }));
      const gameState = { currentPlayerIndex: turn ? 0 : 1, dealerIndex: 0, phase: "playing", players, currentTrick: [], completedTricks: [], trickWinners: [], currentRound: 1, totalRounds: 7 } as unknown as GameState;
      return (
        <SpMobileTable labels={labels} gameState={gameState} lightning={NO_LIGHTNING} faces={["/a.webp", null, null, null]} humanTitle="King" looks={[LOOK, undefined, undefined, undefined]} emblem={{ src: "/mark.webp", worn: false }} validTileKeys={new Set()} recommendedTileKey={null} recommendedDeclaredNumber={undefined} isViewerTurn={false} onTileClick={vi.fn()} onLeave={vi.fn()} onUseHint={undefined} hintsRemaining={0} hintEnabled={false} hintComputing={false} />
      );
    };
    expect(seen(view)).toEqual(ANSWERED);
  });

  it.each([["a computer", false], ["a phone", true]])("in a room and in the cup, on %s", (_, portrait) => {
    phone.portrait = portrait;
    const view = (turn: boolean, tricks: number) => {
      const seats = seatsOf({ 2: { loadout: { ...LOOK, title: "title.high-roller" }, bid: 2, tricksWon: tricks } });
      const table = cupTableView(seatFrame({ seats, game: { phase: "playing", dealerIndex: 0, currentPlayerIndex: turn ? 2 : 0 } }), { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" });
      return <MpPlayStage audio={{ play: vi.fn() } as unknown as AudioSettings} labels={labels} table={table} errorToast={null} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onShowRules={vi.fn()} onShowExit={vi.fn()} />;
    };
    expect(seen(view)).toEqual(ANSWERED);
  });

  it.each([["a computer", false], ["a phone", true]])("in Classic Domino and All Fives, which have no tricks, on %s", (_, small) => {
    const view = (turn: boolean) => (
      <OtherSeat seat={2} look={{ person: { name: "Al", avatarUrl: null, title: null, loadout: LOOK }, auto: false, isBot: false }} places={small ? phonePlaces(390, 844) : DESKTOP} hand={7} opened={[]} open={false} active={turn} phone={small} chip={null} locale="en" />
    );
    expect(seen(view)).toEqual([[0, 0], [1, 0]]);
  });
});
