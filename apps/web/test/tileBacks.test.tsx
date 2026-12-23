// @vitest-environment happy-dom
import type { DominoTile, GameState, Player } from "@domino-poker/core";
import type { PublicLoadout } from "@domino-poker/shared";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HandBacks } from "../components/classic/ClassicMySeat";
import { OtherSeat } from "../components/classic/ClassicSeats";
import { MpPlayStage } from "../components/mp/MpPlayStage";
import { PlayerSeat } from "../components/PlayerSeat";
import { DESKTOP, phonePlaces } from "../lib/classic/tableLayout";
import { cupTableView } from "../lib/cup/table/tableView";
import { getAppStrings } from "../lib/i18n";
import { NO_LIGHTNING } from "../lib/slam/strike";
import type { AudioSettings } from "../lib/useAudioSettings";
import { seatFrame, seatsOf } from "./cup/table/messages";

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));

const labels = getAppStrings("en");
const audio = { play: vi.fn() } as unknown as AudioSettings;
const HEX: PublicLoadout = { back: "back.obsidian-hex" };
const HEX_FILE = "/assets/shop/back/obsidian-hex.svg";
const STANDARD = "standard";

const all = (container: HTMLElement, selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
/** The back of each tile that lies face down: its picture's file, or the standard one. */
const backs = (container: HTMLElement) =>
  all(container, ".hiddenTile").map((tile) => {
    const picture = tile.querySelector("img")?.getAttribute("src");
    const drawn = tile.querySelectorAll(".hiddenTileSide, .hiddenDivider").length;
    return picture == null ? (drawn === 3 ? STANDARD : "nothing") : drawn === 0 ? picture : "both";
  });
const times = (count: number, back: string): string[] => Array.from({ length: count }, () => back);

afterEach(() => {
  cleanup();
  phone.portrait = false;
});

describe("at a table of the Weekly Cup, which is the table of Domino Poker's rooms", () => {
  /** Seat 0 is the viewer, seat 1 a bot; seats 2 and 3 are people, with four tiles and two. */
  function table(looks: { readonly 0?: PublicLoadout; readonly 2?: PublicLoadout; readonly 3?: PublicLoadout }): HTMLElement {
    const worn = (look: PublicLoadout | undefined) => (look === undefined ? {} : { loadout: look });
    const seats = seatsOf({ 0: worn(looks[0]), 2: { handCount: 4, ...worn(looks[2]) }, 3: { handCount: 2, ...worn(looks[3]) } });
    const view = cupTableView(seatFrame({ seats, game: { phase: "playing", dealerIndex: 0, currentPlayerIndex: 2 } }), {
      words: { bot: "Bot", autopilot: "Autopilot" },
      moving: null,
      offset: 0,
      here: "live"
    });
    return render(
      <MpPlayStage audio={audio} labels={labels} table={view} errorToast={null} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onShowRules={vi.fn()} onShowExit={vi.fn()} />
    ).container;
  }

  it("every tile of a player has the one back that player chose, and nobody else's has it", () => {
    expect(backs(table({ 2: HEX }))).toEqual([...times(7, STANDARD), ...times(4, HEX_FILE), ...times(2, STANDARD)]);
    cleanup();
    expect(backs(table({ 2: HEX, 3: { back: "back.royal-velvet" } }))).toEqual([
      ...times(7, STANDARD),
      ...times(4, HEX_FILE),
      ...times(2, "/assets/shop/back/royal-velvet.svg")
    ]);
  });

  it("the viewer's own open tiles say nothing of the viewer's back", () => {
    const container = table({ 0: HEX });
    expect(backs(container)).toEqual(times(13, STANDARD));
    expect(all(container, ".humanTileButton img")).toEqual([]);
  });

  it.each([
    ["no back", { frame: "frame.gold-casino" }],
    ["a back this version does not know", { back: "back.of-tomorrow" }],
    ["an item that is no back", { back: "frame.gold-casino" }]
  ])("%s: the tiles are drawn as they always were", (_, look) => {
    expect(backs(table({ 2: look }))).toEqual(times(13, STANDARD));
  });

  it("a phone shows how many tiles there are, not their backs", () => {
    phone.portrait = true;
    const container = table({ 2: HEX });
    expect(all(container, ".hiddenTile")).toEqual([]);
    expect(all(container, "img").filter((img) => img.getAttribute("src") === HEX_FILE)).toEqual([]);
  });
});

describe("against bots", () => {
  const HAND: readonly DominoTile[] = [{ side1: 0, side2: 0 }, { side1: 1, side2: 1 }, { side1: 6, side2: 6 }, { side1: 2, side2: 5 }];
  const seat = (hand: readonly DominoTile[], loadout: PublicLoadout | undefined, seatIndex: 1 | 2 | 3) => (
    <PlayerSeat
      gameState={{ currentPlayerIndex: 0, dealerIndex: 0 } as GameState}
      isWinnerGlow={false}
      labels={labels}
      loadout={loadout}
      lightning={NO_LIGHTNING}
      player={{ name: "AI 1", hand, bid: 2, tricksWon: 0 } as unknown as Player}
      seatIndex={seatIndex}
    />
  );

  it.each([1, 2, 3] as const)("seat %i: a double, an ace, a trump and a plain tile lie under the same back", (seatIndex) => {
    expect(backs(render(seat(HAND, HEX, seatIndex)).container)).toEqual(times(4, HEX_FILE));
    cleanup();
    expect(backs(render(seat(HAND, undefined, seatIndex)).container)).toEqual(times(4, STANDARD));
  });

  it("the tiles left stay on the page as they are when one is played", () => {
    const { container, rerender } = render(seat(HAND, HEX, 2));
    const before = all(container, ".hiddenTile img");
    rerender(seat(HAND.slice(1), HEX, 2));
    const after = all(container, ".hiddenTile img");
    expect(after).toHaveLength(3);
    expect(after.every((picture, at) => picture === before[at])).toBe(true);
  });
});

describe("at a table of Classic Domino", () => {
  const PHONE = phonePlaces(390, 844);
  const other = (loadout: PublicLoadout | undefined, small: boolean, seat: 1 | 2 | 3 = 2) =>
    render(
      <OtherSeat
        seat={seat}
        look={{ person: { name: "Aleks77", avatarUrl: null, title: null, loadout }, auto: false, isBot: false, botMark: false }}
        places={small ? PHONE : DESKTOP}
        hand={5}
        opened={[]}
        open={false}
        active={false}
        phone={small}
        chip={null}
        locale="en"
      />
    ).container;
  const colors = (container: HTMLElement) => all(container, ".classicBack").map((back) => back.style.backgroundColor);

  it.each([1, 2, 3] as const)("seat %i on a computer: the back its player chose, on every tile", (seat) => {
    expect(backs(other(HEX, false, seat))).toEqual(times(5, HEX_FILE));
    cleanup();
    expect(backs(other(undefined, false, seat))).toEqual(times(5, STANDARD));
  });

  it("on a phone the back's colour alone; without a back the colour of the page", () => {
    const container = other(HEX, true);
    expect(colors(container)).toEqual(times(5, "#3a3f4a"));
    expect(all(container, "img")).toEqual([]);
    cleanup();
    expect(colors(other(undefined, true))).toEqual(times(5, ""));
    cleanup();
    expect(colors(other({ back: "back.of-tomorrow" }, true))).toEqual(times(5, ""));
  });

  it("the hand a watcher sees at the bottom, on a computer and on a phone", () => {
    expect(backs(render(<HandBacks count={3} opened={[]} person={{ name: "Aleks77", avatarUrl: null, title: null, loadout: HEX }} places={DESKTOP} phone={false} locale="en" />).container)).toEqual(times(3, HEX_FILE));
    cleanup();
    expect(colors(render(<HandBacks count={3} opened={[]} person={{ name: "Aleks77", avatarUrl: null, title: null, loadout: HEX }} places={PHONE} phone locale="en" />).container)).toEqual(times(3, "#3a3f4a"));
  });
});
