import type { Seat } from "@domino-poker/core/classic";

import { isYou, verdictWords, type SeatNames, type VerdictWords } from "../classic/tableWords";
import { joinNames, type ClassicTexts } from "../classic/texts";
import type { Locale } from "../i18n";
import type { FivesVerdict } from "./scene";
import { fivesTexts } from "./texts";

/** The words of a round's end at an All Fives table: Classic's, but for the rounding, the shared lowest hand and the target. */
export function fivesVerdictWords(verdict: FivesVerdict, target: number, t: ClassicTexts, locale: Locale, who: SeatNames): VerdictWords {
  const own = fivesTexts(locale);
  if (verdict.kind === "blockedTie") {
    const names = joinNames(locale, verdict.tied.map((seat) => who.names[seat]));
    return { title: t("blocked"), reason: own("blockedShared", { names, pips: verdict.lowest }), sum: null };
  }
  const { addends, gain, winner } = verdict;
  const made = addends.reduce((sum, one) => sum + one, 0);
  const addition = t("addition", { sum: addends.join(" + "), gain: made });
  if (verdict.kind === "target") return { title: reachedWords(winner, target, locale, who), reason: own("reachedWhy"), sum: addition };
  return { ...verdictWords(verdict, t, locale, who), sum: made === gain ? addition : own("rounded", { sum: addition, points: gain }) };
}

/** "You reached 150" */
export function reachedWords(winner: Seat, target: number, locale: Locale, who: SeatNames): string {
  const t = fivesTexts(locale);
  return isYou(who, winner) ? t("reachedYou", { target }) : t("reachedOther", { name: who.names[winner], target });
}
