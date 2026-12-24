import { fives, type Seat } from "@domino-poker/core/classic";

import { sumParts, type FivesView } from "../fives/scene";
import type { FivesTexts } from "../fives/texts";
import type { Locale } from "../i18n";
import type { Four, RoundRecord, TableView, Verdict } from "./scene";
import { joinNames, type ClassicTexts } from "./texts";

/**
 * The words the table writes: the round's result, the open ends, the rounds so far.
 * A seat is named as the table names it; seat 0 is "you" when it is the player's own.
 */

export interface SeatNames {
  readonly names: Four<string>;
  /** Seat 0 is the player's own. */
  readonly self: boolean;
}

export function isYou(who: SeatNames, seat: Seat): boolean {
  return who.self && seat === 0;
}

export interface VerdictWords {
  readonly title: string;
  /** Why a blocked round went the way it did; nothing when someone went out. */
  readonly reason: string | null;
  /** The gain as an addition, "12 + 9 + 13 = 34"; nothing when nobody won. */
  readonly sum: string | null;
}

export function verdictWords(verdict: Verdict, t: ClassicTexts, locale: Locale, who: SeatNames): VerdictWords {
  if (verdict.kind === "blockedTie") {
    const names = joinNames(locale, verdict.tied.map((seat) => who.names[seat]));
    return { title: t("blocked"), reason: t("tieReason", { names, pips: verdict.lowest }), sum: null };
  }
  const sum = t("addition", { sum: verdict.addends.map(String).join(" + "), gain: verdict.gain });
  const mine = isYou(who, verdict.winner);
  const name = who.names[verdict.winner];
  if (verdict.kind === "out") {
    return { title: mine ? t("youWentOut") : t("wentOut", { name }), reason: null, sum };
  }
  const pips = verdict.pips[verdict.winner];
  const reason = mine ? t("blockedReasonYou", { pips }) : t("blockedReason", { name, pips });
  return { title: t("blocked"), reason, sum };
}

/** "Play a 3 or a 5" while the round is played; nothing once it is over. */
export function endsWords(view: TableView, t: ClassicTexts): string | null {
  if (view.ends !== null) {
    const { left, right } = view.ends;
    return left === right ? t("bothEnds", { end: left }) : t("playEnds", { left, right });
  }
  return view.open ? null : t("anyTile");
}

/** "The open ends make 15: 1 + 4 + 10" while a round of All Fives is played; nothing once it is over. */
export function fivesEndsWords({ laid, open }: Pick<FivesView, "laid" | "open">, t: FivesTexts): string | null {
  if (open) return null;
  if (laid.length === 0) return t("anyTileStarts");
  return `${t("sumSpoken", { sum: fives.sumOf(laid) })}: ${sumParts(laid).join(" + ")}`;
}

/** A finished round in the side panel's list. */
export function roundWords(record: RoundRecord, t: ClassicTexts, who: SeatNames): string {
  if (record.kind === "blockedTie") return t("noWinner");
  const mine = isYou(who, record.winner);
  const name = who.names[record.winner];
  switch (record.kind) {
    case "out":
      return mine ? t("youWentOut") : t("wentOut", { name });
    case "blocked":
      return mine ? t("youLowest") : t("lowest", { name });
  }
}
