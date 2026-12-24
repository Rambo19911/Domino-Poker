// @vitest-environment happy-dom
import type { fives, Pip, Tile } from "@domino-poker/core/classic";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TableContent } from "../../components/classic/ClassicTable";
import { spSeats } from "../../lib/classic/spView";
import { FIVES_DESKTOP, phonePlaces } from "../../lib/classic/tableLayout";
import { classicTexts } from "../../lib/classic/texts";
import type { FivesScene } from "../../lib/fives/scene";
import type { Locale } from "../../lib/i18n";
import { classicPhoneButton } from "../../lib/reactions/buttonPlaces";
import { PLAIN_BOTS } from "../../lib/seatLooks";
import { tableEmblem } from "../../lib/store/tableEmblem";
import { tile } from "../classic/fixtures";

/** What All Fives tells its player: the sum, the points of the hand, and what a tile would make at each end. */

afterEach(cleanup);

const laid = (arm: fives.Arm | null, near: number, far: number): fives.LaidTile => ({ arm, near: near as Pip, far: far as Pip, seat: 1 });

/** Ends 1, 4 and 0, and an arm below with no tile. */
const CROSS = [laid(null, 5, 5), laid("left", 5, 1), laid("right", 5, 4), laid("up", 5, 0)];
/** 1-3 makes 3 + 4 + 0 = 7; 0-1 makes 0 + 4 + 0 = 4 on the left and 1 + 4 + 1 = 6 above; 0-5 makes 10 above and 5 below; 6-6 fits nowhere. */
const HAND = [tile(1, 3), tile(0, 1), tile(0, 5), tile(6, 6)];

interface Shown {
  readonly table?: readonly fives.LaidTile[];
  readonly playable?: readonly Tile[];
  readonly picked?: Tile | null;
  readonly charged?: Tile;
  readonly open?: boolean;
  readonly phone?: boolean;
  readonly locale?: Locale;
  readonly onEnd?: (arm: fives.Arm) => void;
}

function show({ table = CROSS, playable = HAND.slice(0, 3), picked = null, charged, open = false, phone = false, locale = "en", onEnd = () => undefined }: Shown = {}) {
  const scene: FivesScene = {
    view: { laid: table, hands: [HAND, 5, 6, 4], open, turn: 0, passing: null },
    seats: spSeats({ name: "Marta", avatarUrl: null, title: null }, PLAIN_BOTS),
    self: true,
    round: 2,
    target: 150,
    totals: [25, 0, 10, 0],
    verdict: open ? { kind: "out", winner: 1, gain: 20, pips: [21, 0, 0, 0], addends: [21, 0, 0] } : null,
    history: [],
    hand: { playable, myTurn: playable.length > 0, picked },
    lastRound: false,
    onward: { kind: "button" },
    clock: null,
    lightning: { revealed: [], charged }
  };
  const at = phone ? phonePlaces(390, 844) : FIVES_DESKTOP;
  return render(
    <TableContent scene={scene} at={at} t={classicTexts(locale)} locale={locale} phone={phone} emblem={tableEmblem("/mark.webp")} onTap={() => undefined} onEnd={onEnd} onNext={() => undefined} />
  ).container;
}

const all = (table: HTMLElement, selector: string) => [...table.querySelectorAll<HTMLElement>(selector)];
const written = (table: HTMLElement, selector: string) => all(table, selector).map((one) => one.textContent);
const handTile = (table: HTMLElement, name: string) => table.querySelector<HTMLElement>(`.classicHandTile [data-tile="${name}"]`)!;
/** Each arm that shows a place for the tile looked at, and what is written there. */
const places = (table: HTMLElement) => Object.fromEntries(all(table, ".fivesSlot").map((one) => [one.dataset.arm, one.textContent]));

describe("the sum of the open ends", () => {
  it("is an addition of the numbers at the ends", () => {
    expect(written(show(), ".fivesSum")).toEqual(["1 + 4 + 0= 5"]);
    expect(written(show({ table: [laid(null, 5, 5)] }), ".fivesSum")).toEqual(["5 + 5= 10"]);
  });

  it("stays while a bot plays, and goes when the round is over", () => {
    expect(all(show({ playable: [] }), ".fivesSum")).toHaveLength(1);
    cleanup();
    expect(all(show({ open: true }), ".fivesSum")).toEqual([]);
  });

  it("says before the first tile that any may start", () => {
    expect(written(show({ table: [] }), ".fivesSum")).toEqual(["Any tile starts"]);
    cleanup();
    expect(written(show({ table: [], locale: "lv" }), ".fivesSum")).not.toEqual(["Any tile starts"]);
  });

  it("stands on a phone under the pill, with no sign before the total", () => {
    const table = show({ phone: true });
    expect(written(table, ".fivesSum")).toEqual(["1 + 4 + 05"]);
    const [pill, sum] = [".classicPill", ".fivesSum"].map((one) => table.querySelector<HTMLElement>(one)!.style);
    expect(parseFloat(sum!.top)).toBeGreaterThan(parseFloat(pill!.top) + parseFloat(pill!.height));
  });

  it("ends on a phone before the place where a room has the reactions' button", () => {
    // `left` is the sum's right edge.
    const end = parseFloat(show({ phone: true }).querySelector<HTMLElement>(".fivesSum")!.style.left);
    expect(end).toBeLessThan(classicPhoneButton(phonePlaces(390, 844)).x);
  });

  it("is told to a screen reader in words", () => {
    expect(written(show(), "p.srOnly")).toEqual(["The open ends make 5: 1 + 4 + 0"]);
  });
});

describe("the points in the hand", () => {
  it("stand at each tile that scores, in the tile's own place: the most it can give", () => {
    const table = show();
    const points = all(table, ".fivesHandPoints");
    expect(points.map((one) => one.textContent)).toEqual(["+10"]);
    expect(points[0]!.style.left).toBe(handTile(table, "0-5").closest<HTMLElement>(".classicHandTile")!.style.left);
  });

  it("are not there while it is not the player's turn", () => {
    expect(all(show({ playable: [] }), ".fivesHandPoints")).toEqual([]);
  });

  it("stand over the tiles on a phone, and rise with a picked one", () => {
    const top = (picked: Tile | null) => {
      const table = show({ phone: true, picked });
      const { y } = phonePlaces(390, 844).hand;
      const [points] = all(table, ".fivesHandPoints");
      const found = parseFloat(points!.style.top);
      cleanup();
      return found - y;
    };
    expect(top(null)).toBeLessThan(0);
    expect(top(tile(0, 5))).toBeLessThan(top(null));
  });

  it("leave the corner over a phone's tile to the mark of Lightning, where the tile has it", () => {
    const middle = (charged: Tile, phone: boolean) => {
      const table = show({ phone, charged });
      const { left, width } = all(table, ".fivesHandPoints")[0]!.style;
      const start = parseFloat(handTile(table, "0-5").closest<HTMLElement>(".classicHandTile")!.style.left);
      cleanup();
      return parseFloat(left) + parseFloat(width) / 2 - start;
    };
    // The mark begins 31 into a tile of 46, and "+15" is 22 wide.
    expect(middle(tile(0, 5), true) + 11).toBeLessThan(31);
    expect(middle(tile(1, 3), true)).toBeCloseTo(23);
    expect(middle(tile(0, 5), false)).toBeCloseTo(40);
  });
});

describe("a tile looked at", () => {
  it("shows at every end it fits what it would make, only while the mouse is on it", () => {
    const table = show();
    expect(places(table)).toEqual({});
    fireEvent.pointerOver(handTile(table, "0-5"), { pointerType: "mouse" });
    expect(places(table)).toEqual({ up: "+10", down: "+5" });
    expect(all(table, ".fivesEnd").map((one) => one.dataset.arm)).toEqual(["left", "right"]);
    fireEvent.pointerOver(handTile(table, "0-1"), { pointerType: "mouse" });
    expect(places(table)).toEqual({ left: "= 4", up: "= 6" });
    fireEvent.pointerLeave(table.querySelector(".classicHand")!.parentElement!);
    expect(places(table)).toEqual({});
    expect(all(table, ".fivesEnd")).toHaveLength(4);
  });

  it("only looks ahead: there is nothing to press at the line yet", () => {
    const table = show();
    fireEvent.pointerOver(handTile(table, "0-5"), { pointerType: "mouse" });
    expect(all(table, "button.fivesSlot")).toEqual([]);
  });

  it("shows nothing for a finger, for a tile that fits nowhere, or when it is not the player's turn", () => {
    const table = show();
    fireEvent.pointerOver(handTile(table, "0-5"), { pointerType: "touch" });
    expect(places(table)).toEqual({});
    fireEvent.pointerOver(handTile(table, "6-6"), { pointerType: "mouse" });
    expect(places(table)).toEqual({});
    cleanup();
    const waiting = show({ playable: [] });
    fireEvent.pointerOver(handTile(waiting, "0-5"), { pointerType: "mouse" });
    expect(places(waiting)).toEqual({});
  });
});

describe("a picked tile", () => {
  it("offers a place at each end it fits, named by what it makes there", () => {
    const chosen = vi.fn();
    const table = show({ picked: tile(0, 5), onEnd: chosen });
    const buttons = all(table, "button.classicSlot");
    expect(buttons.map((one) => one.getAttribute("aria-label"))).toEqual(["Place here for 10 points", "Place here for 5 points"]);
    fireEvent.click(buttons[1]!);
    expect(chosen.mock.calls).toEqual([["down"]]);
  });

  it("names the sum where it scores nothing, and marks only the ends that score", () => {
    const quiet = show({ picked: tile(0, 1) });
    expect(all(quiet, "button.fivesSlot").map((one) => [one.getAttribute("aria-label"), one.classList.contains("scores")])).toEqual([
      ["Place here: the ends make 4", false],
      ["Place here: the ends make 6", false]
    ]);
    cleanup();
    expect(all(show({ picked: tile(0, 5) }), ".fivesSlot.scores")).toHaveLength(2);
  });

  it("keeps its places while the mouse is on another tile", () => {
    const table = show({ picked: tile(0, 5) });
    fireEvent.pointerOver(handTile(table, "0-1"), { pointerType: "mouse" });
    expect(places(table)).toEqual({ up: "+10", down: "+5" });
  });
});
