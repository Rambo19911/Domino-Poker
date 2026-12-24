import { tileKey, tileTotalValue } from "@domino-poker/core";
import type { Position } from "@domino-poker/core/pyramid";

import { view, type TableState, type TableView } from "./table";
import type { PyramidTexts } from "./texts";

/** What two tiles make together, for the words only: whether two go together is the core's to say. */
export const PAIR_SUM = 12;

/** Shown as `9 + 3 = 12`. */
export interface Sum {
  readonly first: number;
  readonly second: number;
  readonly make: number;
}

/** The sum's place on the table: a large line and small words under it. */
export type Hint =
  | { readonly kind: "idle"; readonly line: null; readonly words: string }
  /** A tile is picked, and `second` is what goes with it. `none`: no such tile can be taken now. */
  | { readonly kind: "lit" | "none"; readonly line: Sum; readonly words: string }
  | { readonly kind: "stuck"; readonly line: string; readonly words: string }
  | { readonly kind: "pair"; readonly line: Sum; readonly words: null }
  | { readonly kind: "alone"; readonly line: string; readonly words: null };

function pickedHint({ deal }: TableState, picked: Position, { partners, ready }: TableView, t: PyramidTexts): Hint {
  const first = tileTotalValue(deal[picked]!);
  const need = PAIR_SUM - first;
  const line: Sum = { first, second: need, make: PAIR_SUM };
  if (partners.length > 0) {
    return { kind: "lit", line, words: t("hintLit") };
  }
  return { kind: "none", line, words: t(ready === null ? "hintNone" : "hintPark", { need }) };
}

/** What stands in the sum's place; nothing once all is cleared. */
export function hintOf(state: TableState, t: PyramidTexts): Hint | null {
  const seen = view(state);
  if (seen.position.status === "cleared") {
    return null;
  }
  if (seen.position.status === "stuck") {
    return { kind: "stuck", line: t("stuck"), words: t("stuckAbout") };
  }
  return seen.picked === null
    ? { kind: "idle", line: null, words: t("hintIdle", { make: PAIR_SUM }) }
    : pickedHint(state, seen.picked, seen, t);
}

/** What stands there first, for a moment, when the last action took tiles away. */
export function madeHint({ deal, last }: TableState, t: PyramidTexts): Hint | null {
  switch (last?.kind) {
    case "pair":
      return { kind: "pair", line: { first: tileTotalValue(deal[last.at]!), second: tileTotalValue(deal[last.with]!), make: PAIR_SUM }, words: null };
    case "alone":
      return { kind: "alone", line: t("madeAlone", { tile: tileKey(deal[last.at]!) }), words: null };
    default:
      return null;
  }
}

/** How long a game took: `2:11`, and from one hour on `1:02:11`. */
export function clockText(ms: number): string {
  // The server's start can lie ahead of this device's clock.
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const two = (value: number): string => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`;
}
