import type { Seat } from "@domino-poker/core/classic";

import type { LineBox } from "./layoutLine";

/**
 * Where everything sits at the Classic table (prototype `classic-table.html`).
 *
 * On a computer it is the Domino Poker table: the same 1920×1080 stage, scaled to
 * fit the window, with the same seats, profiles and tile stacks
 * (`components/PlayerSeat.tsx`); only the centre changes, where the line snakes,
 * and the info panel's place holds the score. On a phone held upright the
 * prototype's phone table: the panel on top, the three bots in a row under it,
 * the line across the whole width, the hand and the player at the bottom. It is
 * drawn at the prototype's 390×844 and scaled by one factor `k` for other phones,
 * so nothing moves relative to anything else.
 */

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A row or column of up to seven tiles: where the first one is and how far apart they are. */
export interface Stack {
  readonly first: Rect;
  readonly dx: number;
  readonly dy: number;
  /** Where a shorter hand sits among the seven places. */
  readonly align: "start" | "end" | "centre";
  /** Open tiles lie (two tiles wide, one high) or stand. */
  readonly lying: boolean;
}

/** A bot's seat: its profile circle, its tiles face down, and the same tiles opened at the round's end. */
export interface BotSeatPlace {
  readonly profile: Rect;
  readonly backs: Stack;
  readonly open: Stack;
}

export interface TablePlaces {
  /** The size of the whole table; on a computer the stage, scaled as one. */
  readonly width: number;
  readonly height: number;
  readonly seats: { readonly [S in 1 | 2 | 3]: BotSeatPlace };
  readonly me: Rect;
  /** The hand's tiles: a row centred on `cx`, its top at `y`, tiles `tile` wide (and twice as high). */
  readonly hand: { readonly cx: number; readonly y: number; readonly tile: number; readonly gap: number };
  /** The player's tiles opened at the round's end, beside the player's seat (the result takes the hand's place). */
  readonly myOpen: Stack;
  /** "Your turn" / "Choose an end": its left edge at `x`, or its right edge when `fromRight`. */
  readonly pill: { readonly x: number; readonly y: number; readonly h: number; readonly fromRight: boolean };
  /** The round's result, in the hand's place. */
  readonly verdict: Rect;
  /** The side panel: its top-left and width. Its height follows its rows down to `bottom`, the lowest its edge may reach: there its list of rounds scrolls. */
  readonly panel: { readonly x: number; readonly y: number; readonly w: number; readonly bottom: number };
  readonly line: LineBox;
  /** The emblem behind the line. */
  readonly emblem: Rect;
  /**
   * Where a first-game hint stands, covering nothing: its top-left corner, its width, and the most it may be
   * high. `play`: while a round is played; `result`: while its result is shown, in the hand's place.
   */
  readonly hint: { readonly play: Rect; readonly result: Rect };
  /** The phone's big round number, left of the panel; none on a computer (the panel's header says it). */
  readonly roundNo: Rect | null;
  /** The phone's leave button; on a computer it is with the other controls in the corner. */
  readonly leave: Rect | null;
  /** Scale of the phone's sizes (1 at 390×844); 1 on the stage. */
  readonly k: number;
}

const STAGE_W = 1920;
const STAGE_H = 1080;
/** The prototype's computer view is the Domino Poker stage at 3/4: its sizes times this. */
const P = 4 / 3;

/** The hand's centre on the stage: the prototype's, between the player's profile and the right seat. */
const HAND_CX = ((60 + 310 + (1440 - 492 - 114)) * P) / 2;

/** The smallest tile of the line, in px, on the smallest phone (320×568): a full line of 28 tiles fits at it. */
export const PHONE_MIN_TILE = 12;

function rect(x: number, y: number, w: number, h: number): Rect {
  return { x, y, w, h };
}

function stack(first: Rect, dx: number, dy: number, align: Stack["align"], lying: boolean): Stack {
  return { first, dx, dy, align, lying };
}

/** A row of seven tiles `w` wide, `gap` apart, centred on `cx`: its first tile's left edge. */
function rowStart(cx: number, w: number, gap: number): number {
  return cx - (7 * w + 6 * gap) / 2;
}

/** A computer's hint: under the hand (and the result that takes its place), in the middle of it, down to the stage's edge. */
const DESKTOP_HINT = rect(HAND_CX - 380, 1000, 760, 72);

/**
 * The computer table on the Domino Poker stage: the seats of `PlayerSeat` (profiles
 * 144, stacks of 144×80 tiles 88–90 apart), the hand where the player's tiles are, the
 * side panel where the info panel is. The line's box and sizes are the prototype's
 * (`frame()`: the box between the stacks, tiles 40 down to 16 at its 3/4 scale).
 */
export const DESKTOP: TablePlaces = {
  width: STAGE_W,
  height: STAGE_H,
  seats: {
    1: {
      profile: rect(80, 112, 144, 144),
      backs: stack(rect(80, 359, 144, 80), 0, 88, "start", true),
      open: stack(rect(80, 363, 144, 72), 0, 88, "start", true)
    },
    2: {
      profile: rect(965, 119, 144, 144),
      backs: stack(rect(244, 119, 80, 144), 89, 0, "end", false),
      open: stack(rect(248, 119, 72, 144), 89, 0, "end", false)
    },
    3: {
      profile: rect(1121, 824, 144, 144),
      backs: stack(rect(1120, 120, 144, 80), 0, 88, "end", true),
      open: stack(rect(1120, 124, 144, 72), 0, 88, "end", true)
    }
  },
  me: rect(240, 825, 144, 144),
  hand: { cx: HAND_CX, y: 824, tile: 80, gap: 10 },
  myOpen: stack(rect(rowStart(HAND_CX, 72, 8), 776, 72, 36), 80, 0, "centre", true),
  pill: { x: 493, y: 773, h: 43, fromRight: false },
  verdict: rect(493, 824, 619, 144),
  panel: { x: 1360, y: 128, w: 500, bottom: STAGE_H - 40 },
  line: { x0: 194 * P, y0: 220 * P, x1: 814 * P, y1: 572 * P, maxTile: 40 * P, minTile: 16 * P },
  emblem: rect(504 * P - 165 * P, 396 * P - 165 * P, 330 * P, 330 * P),
  hint: { play: DESKTOP_HINT, result: DESKTOP_HINT },
  roundNo: null,
  leave: null,
  k: 1
};

/**
 * All Fives on a computer: Classic's places but two. The pill stands higher, so that a picked
 * first tile of seven does not rise into it; a hint stands lower, under the points below the hand.
 */
export const FIVES_DESKTOP: TablePlaces = {
  ...DESKTOP,
  pill: { ...DESKTOP.pill, y: 763 },
  hint: { ...DESKTOP.hint, play: { ...DESKTOP_HINT, y: 1014, h: 64 } }
};

/**
 * Phones: the prototype's phone table at 390×844 times `k`. As `k` is never more than
 * width / 390, the hand (7 × 46 + 6 × 6 = 358) and the emblem (250, under the line's
 * 348 rows) fit as they do on the prototype's phone.
 */
export function phonePlaces(width: number, height: number): TablePlaces {
  const k = Math.min(width / 390, height / 844, 1.25);
  const cx = width / 2;
  const spread = Math.min(190 * k, (width - 84 * k) / 2.5);
  const bot = (dx: number): BotSeatPlace => ({
    profile: rect(cx + dx - 36 * k, 136 * k, 72 * k, 72 * k),
    backs: stack(rect(rowStart(cx + dx, 9 * k, 2 * k), 215 * k, 9 * k, 17 * k), 11 * k, 0, "centre", false),
    open: stack(rect(rowStart(cx + dx, 15 * k, 2 * k), 215 * k, 15 * k, 30 * k), 17 * k, 0, "centre", false)
  });
  const tile = 46 * k;
  const lineTop = 256 * k;
  const lineBottom = height - 240 * k;
  const emblem = 250 * k;
  // A hint stands beside the player's seat, from under the hand to the screen's edge: right of the seat while
  // the round is played ("Your turn" is on its left), left of it beside the result (the opened tiles are on its right).
  const hintW = Math.min(cx - 54 * k, 200 * k);
  const hint = (x: number): Rect => rect(x, height - 130 * k, hintW, 126 * k);
  return {
    width,
    height,
    seats: { 1: bot(-spread), 2: bot(0), 3: bot(spread) },
    me: rect(cx - 42 * k, height - 126 * k, 84 * k, 84 * k),
    hand: { cx, y: height - 226 * k, tile, gap: 6 * k },
    myOpen: stack(rect(cx + 52 * k, height - 99 * k, 15 * k, 30 * k), 17 * k, 0, "start", false),
    pill: { x: cx - 54 * k, y: height - 98 * k, h: 28 * k, fromRight: true },
    verdict: rect(12 * k, height - 226 * k, width - 24 * k, 92 * k),
    panel: { x: 67 * k, y: 19 * k, w: width - 131 * k, bottom: 128 * k },
    line: { x0: 12 * k, y0: lineTop, x1: width - 12 * k, y1: lineBottom, maxTile: 32 * k, minTile: PHONE_MIN_TILE },
    emblem: rect(cx - emblem / 2, (lineTop + lineBottom - emblem) / 2, emblem, emblem),
    hint: { play: hint(cx + 48 * k), result: hint(cx - 48 * k - hintW) },
    roundNo: rect(12 * k, 34 * k, 50 * k, 50 * k),
    leave: rect(width - 58 * k, 14 * k, 44 * k, 44 * k),
    k
  };
}

/** Where each tile of a hand of `count` tiles goes in a stack. */
export function stackRects(place: Stack, count: number): readonly Rect[] {
  const skip = { start: 0, end: 7 - count, centre: (7 - count) / 2 }[place.align];
  const { first, dx, dy } = place;
  return Array.from({ length: count }, (_, i) => rect(first.x + (skip + i) * dx, first.y + (skip + i) * dy, first.w, first.h));
}

/** A tile open in a phone's row of small backs: large enough for its pips to be read. */
const OPEN_ON_PHONE = { w: 22, h: 40, gap: 2 };

/**
 * Where the tiles of a hand go that is not the viewer's, `open` of its `count` turned up by
 * Lightning: those come first from the avatar, so as not to tell where in the hand they were.
 * Seat 0 is a watcher's: its tiles lie where a player's own hand would.
 */
export function heldRects(places: TablePlaces, seat: Seat, count: number, open: number): { readonly open: readonly Rect[]; readonly backs: readonly Rect[] } {
  const { faceDown, faceUp } = heldRow(places, seat);
  const [backs, turned] = [stackRects(faceDown, count), stackRects(faceUp, count)];
  if (faceDown.align === "end") return { open: [...turned].reverse().slice(0, open), backs: backs.slice(0, count - open) };
  if (faceDown.align === "start") return { open: turned.slice(0, open), backs: backs.slice(open) };
  // A row about its middle: the open tiles are wider, and the row grows to both sides.
  const wider = faceUp.dx - faceDown.dx;
  const left = (backs[0]?.x ?? 0) - (open * wider) / 2;
  return {
    open: turned.slice(0, open).map((r, i) => ({ ...r, x: left + i * faceUp.dx })),
    backs: backs.slice(open).map((r) => ({ ...r, x: r.x + (open * wider) / 2 }))
  };
}

/** The same row for tiles face down and face up. */
function heldRow(places: TablePlaces, seat: Seat): { readonly faceDown: Stack; readonly faceUp: Stack } {
  if (seat === 0) {
    const { cx, y, tile, gap } = places.hand;
    const row = stack(rect(rowStart(cx, tile, gap), y, tile, 2 * tile), tile + gap, 0, "centre", false);
    return { faceDown: row, faceUp: row };
  }
  const { backs, open } = places.seats[seat];
  if (backs.align !== "centre") return { faceDown: backs, faceUp: open };
  const [w, h, dx] = [OPEN_ON_PHONE.w, OPEN_ON_PHONE.h, OPEN_ON_PHONE.w + OPEN_ON_PHONE.gap].map((size) => size * places.k) as [number, number, number];
  return { faceDown: backs, faceUp: stack(rect(backs.first.x, backs.first.y, w, h), dx, 0, "centre", false) };
}
