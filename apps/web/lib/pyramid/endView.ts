import { PYRAMID_CLEAR_COINS, type PyramidDay, type PyramidFinished } from "@domino-poker/shared";

import type { AuthResult } from "../auth/authApi";
import { DESKTOP, type Rect } from "../classic/tableLayout";
import { bestRows } from "./dayView";
import { clockText } from "./hint";
import type { SavedGame } from "./saved";
import type { PyramidTexts } from "./texts";

/** What has become of an account's cleared game on its way to the server. */
export type Delivery =
  /**
   * The server has not decided on it, and it is sent again; `loggedOut`: once the player has logged in.
   * `mayBeSaved`: a try got no answer, so the server may have taken it all the same.
   */
  | { readonly kind: "waiting"; readonly loggedOut: boolean; readonly mayBeSaved: boolean }
  /** The day with the result that counts. Not `isOwn`: another device was first. */
  | { readonly kind: "saved"; readonly day: PyramidDay; readonly isOwn: boolean }
  /** The day was over for too long. */
  | { readonly kind: "late" }
  /** These moves are of no use to the server. */
  | { readonly kind: "wrong" };

const REFUSED: Readonly<Record<string, Delivery>> = {
  day_over: { kind: "late" },
  wrong_move: { kind: "wrong" },
  not_cleared: { kind: "wrong" },
  not_opened: { kind: "wrong" },
  invalid_input: { kind: "wrong" }
};

/** `before`: what had become of it at the try before. */
export function deliveryOf(answer: AuthResult<PyramidFinished>, sent: SavedGame, before: Delivery | undefined): Delivery {
  const mayBeSaved = before?.kind === "waiting" && before.mayBeSaved;
  if (answer.ok) {
    const { day, coins } = answer.data;
    // The day is paid once. Nothing paid now, and it was either another device or a try whose answer was lost.
    return { kind: "saved", day, isOwn: coins > 0 || (mayBeSaved && isSame(sent, day.run)) };
  }
  const { status, error } = answer;
  return REFUSED[error] ?? { kind: "waiting", loggedOut: status === 401, mayBeSaved: mayBeSaved || status === 0 || status >= 500 };
}

function isSame({ undos, result }: SavedGame, run: PyramidDay["run"]): boolean {
  return run?.status === "cleared" && run.parks === result?.parks && run.undos === undos;
}

/** A cleared game as this browser has counted it. */
export interface Ended {
  readonly parks: number;
  readonly timeMs: number;
  readonly undos: number;
}

/** `oneself`: practice, and the day's pyramid once more. */
export type Player = "account" | "guest" | "oneself";

/** What the end's window says. */
export interface EndView extends Ended {
  readonly player: Player;
  /** Parks above the par. */
  readonly over: number;
  /** On the day's list. */
  readonly place: number | null;
  readonly coins: number | null;
  readonly notes: readonly ("notSaved" | "guestLine" | "dayOver" | "otherDevice")[];
  /** Sending it again may help. */
  readonly canRetry: boolean;
  /** The day's list with the player on it, once the server has answered. */
  readonly rows: ReturnType<typeof bestRows> | null;
}

const NOTHING_MORE = { place: null, coins: null, notes: [], canRetry: false, rows: null } as const;

export function endOf(player: Player, par: number, ended: Ended, delivery: Delivery | undefined): EndView {
  const own: EndView = { player, ...ended, over: ended.parks - par, ...NOTHING_MORE };
  if (player === "guest") return { ...own, notes: ["guestLine"] };
  switch (delivery?.kind) {
    case "saved":
      return savedEnd(own, par, delivery);
    case "late":
      return { ...own, notes: ["dayOver"] };
    case "waiting":
      return { ...own, notes: delivery.loggedOut ? ["notSaved", "guestLine"] : ["notSaved"], canRetry: !delivery.loggedOut };
    default:
      return own;
  }
}

/** The first result of the day counts, whichever device it came from, and the server's clock. */
function savedEnd(own: EndView, par: number, { day, isOwn }: Extract<Delivery, { kind: "saved" }>): EndView {
  const kept = day.run?.status === "cleared" ? day.run : own;
  const { parks, timeMs, undos, place } = kept;
  return {
    ...own,
    parks,
    timeMs,
    undos,
    place,
    over: parks - par,
    rows: bestRows(day),
    ...(isOwn ? { coins: PYRAMID_CLEAR_COINS } : { notes: ["otherDevice"] })
  };
}

/** The small line of the end: time, undos if there were any, and the place. */
export function endLine({ timeMs, undos, place }: EndView, t: PyramidTexts): string {
  return [t("endTime", { time: clockText(timeMs) }), ...(undos === 0 ? [] : [t("endUndos", { count: undos })]), ...(place === null ? [] : [t("endPlace", { place })])].join(" · ");
}

/** The window grows with the table, and is as readable as the table's own words. */
const SCALE = 1.4;
/** A window this low, a phone held sideways, has no room but the whole of it. */
const LOW = 480;

/** The window's place on a computer: where the emblem lit up. `undefined`: in the middle of the screen, at its own size. */
export function endPlace({ width, height, phone }: { readonly width: number; readonly height: number; readonly phone: boolean }, emblem: Rect) {
  if (phone || height <= LOW) return undefined;
  const k = Math.min(width / DESKTOP.width, height / DESKTOP.height);
  return {
    x: (width - DESKTOP.width * k) / 2 + (emblem.x + emblem.w / 2) * k,
    y: (height - DESKTOP.height * k) / 2 + (emblem.y + emblem.h / 2) * k,
    scale: k * SCALE
  };
}
