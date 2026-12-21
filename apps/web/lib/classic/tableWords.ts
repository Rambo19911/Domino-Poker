import type { Locale } from "../i18n";
import type { RoundRecord } from "./spMatch";
import type { TableView, Verdict } from "./spView";
import { joinNames, type ClassicTexts } from "./texts";
import type { Seat } from "@domino-poker/core/classic";

/**
 * The words the table writes: the round's result, the open ends, the rounds so far.
 * The player is "you" (or their own name on a seat); a bot is "AI 1"–"AI 3".
 */

/** A seat's name: the player's own, or the bot's. */
export function seatName(seat: Seat, me: string): string {
  return seat === 0 ? me : `AI ${seat}`;
}

export interface VerdictWords {
  readonly title: string;
  /** Why a blocked round went the way it did; nothing when someone went out. */
  readonly reason: string | null;
  /** The gain as an addition, "12 + 9 + 13 = 34"; nothing when nobody won. */
  readonly sum: string | null;
}

export function verdictWords(verdict: Verdict, t: ClassicTexts, locale: Locale, me: string): VerdictWords {
  if (verdict.kind === "blockedTie") {
    const names = joinNames(locale, verdict.tied.map((seat) => seatName(seat, me)));
    return { title: t("blocked"), reason: t("tieReason", { names, pips: verdict.lowest }), sum: null };
  }
  const sum = t("addition", { sum: verdict.addends.map(String).join(" + "), gain: verdict.gain });
  const mine = verdict.winner === 0;
  if (verdict.kind === "out") {
    return { title: mine ? t("youWentOut") : t("wentOut", { name: seatName(verdict.winner, me) }), reason: null, sum };
  }
  const pips = verdict.pips[verdict.winner];
  const reason = mine ? t("blockedReasonYou", { pips }) : t("blockedReason", { name: seatName(verdict.winner, me), pips });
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

/** A finished round in the side panel's list. */
export function roundWords(record: RoundRecord, t: ClassicTexts, me: string): string {
  if (record.kind === "blockedTie") return t("noWinner");
  const mine = record.winner === 0;
  if (record.kind === "out") return mine ? t("youWentOut") : t("wentOut", { name: seatName(record.winner, me) });
  return mine ? t("youLowest") : t("lowest", { name: seatName(record.winner, me) });
}
