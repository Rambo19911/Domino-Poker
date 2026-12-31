import type { DominoTile } from "@domino-poker/core";
import type { MatchReview } from "@domino-poker/shared";

import type { Locale } from "../i18n";
import type { ShopMessages } from "../locales/shop/types";
import type { TeamNewsMessages } from "../locales/teamNews/types";
import { intlLocale } from "../text/translate";
import type { BidAnalysis, BidReason, MoveAnalysis, MoveReason, Prospect, ReviewMove } from "./gameAnalysis";
import { isFault } from "./gameView";

/** What is put into a sentence. A tile is given as a tile, for it is drawn. */
export type WordValues = Readonly<Record<string, string | number | ReviewMove | readonly DominoTile[]>>;

/** Why a choice was worse, as sentences. */
export interface Words {
  readonly key: keyof ShopMessages;
  readonly values: WordValues;
}

/** What Crystal Eye changed at a choice. Its words are among those of the team. */
export interface EyeWords {
  readonly key: keyof Pick<TeamNewsMessages, "eyeChangedBid" | "eyeChangedPlay">;
  readonly values: WordValues;
}

/** `null`: the best was the same without the tile just opened, or there was none. */
export function eyeWords({ decisions }: MatchReview, found: BidAnalysis | MoveAnalysis | null): EyeWords | null {
  if (found?.withoutEye === undefined) return null;
  const { best, withoutEye } = found;
  if ("bid" in found) return { key: "eyeChangedBid", values: { now: best, before: withoutEye } };
  const { legal } = decisions[found.index]!;
  return { key: "eyeChangedPlay", values: { now: legal[best]!, before: legal[withoutEye]! } };
}

const FREE = { bidZero: "reviewFreeZero", bidPassed: "reviewFreePassed", bidLost: "reviewFreeLost" } as const;

/** `names`: by seat. */
export function moveWords({ decisions }: MatchReview, found: MoveAnalysis, names: readonly string[], locale: Locale): Words[] {
  if (!isFault(found.grade)) return [];
  const { legal } = decisions[found.index]!;
  const [played, best] = [legal[found.played]!, legal[found.best]!];
  const told = found.reasons.map((reason) => ofMove(reason, { played, best }, names, (value) => share(value, locale)));
  if (told.length > 0) return told;
  const [chosen, better] = [found.options[found.played]!, found.options[found.best]!];
  const numbers = byNumbers(chosen, better, found.loss);
  if (numbers === "more") return [{ key: "reviewMoreOften", values: { best, makes: share(better.makesBid, locale), played, made: share(chosen.makesBid, locale) } }];
  return [numbers ?? { key: "reviewNoReason", values: { best } }];
}

function ofMove(reason: MoveReason, { played, best }: { readonly played: ReviewMove; readonly best: ReviewMove }, names: readonly string[], often: (value: number) => string): Words {
  switch (reason.kind) {
    case "otherNumber":
      return { key: "reviewOtherNumber", values: { best: { tile: best.tile }, better: reason.better, number: reason.number } };
    case "trumpWasted":
      return { key: reason.took ? "reviewTrumpSpent" : "reviewTrumpLost", values: { trump: { tile: reason.trump }, lower: { tile: reason.lower } } };
    case "aceNotLed":
      return { key: "reviewAceNotLed", values: { ace: { tile: reason.ace }, often: often(reason.holds) } };
    case "aceLedInVain":
      return { key: "reviewAceInVain", values: { ace: { tile: reason.ace }, often: often(reason.holds) } };
    case "freeTrickMissed":
      return { key: FREE[reason.because], values: { best, often: often(reason.holds) } };
    case "neededTrickMissed":
      return { key: "reviewNeededMissed", values: { needed: reason.needed, best, often: often(reason.holds) } };
    case "extraTrickTaken":
      return { key: "reviewExtraTrick", values: { played, often: often(reason.holds) } };
    case "dangerousTileKept":
      return { key: "reviewDangerKept", values: { tile: { tile: reason.tile } } };
    case "opponentHelped":
      return reason.withTrick
        ? { key: "reviewGaveTrick", values: { name: names[reason.seat]!, needed: reason.needed } }
        : { key: "reviewHelped", values: { name: names[reason.seat]!, played, made: often(reason.makes), best, makes: often(reason.bestMakes) } };
    case "easyToBeat":
      return { key: "reviewEasyToBeat", values: { played, beaters: reason.beaters, best, better: reason.better } };
    case "spentTooEarly":
      return { key: "reviewTooEarly", values: { tile: { tile: reason.tile } } };
  }
}

export function bidWords(found: BidAnalysis, locale: Locale): Words[] {
  if (!isFault(found.grade)) return [];
  const { bid, best, options, reasons, loss } = found;
  const [chosen, better] = [options[bid]!, options[best]!];
  if (reasons.length > 0) return reasons.map((reason) => ofBid(reason, found, locale));
  const numbers = byNumbers(chosen, better, loss);
  if (numbers === "more") return [ofBid({ kind: "seldomMade", makes: chosen.makesBid, bestMakes: better.makesBid }, found, locale)];
  if (Math.abs(better.makesBid - chosen.makesBid) < MOVED && best > bid) return [{ key: "reviewBidHigher", values: { best } }];
  return [numbers ?? { key: "reviewBidNoReason", values: { best } }];
}

function ofBid(reason: BidReason, { bid, best }: BidAnalysis, locale: Locale): Words {
  switch (reason.kind) {
    case "seldomHold":
      return { key: "reviewSeldomHold", values: { tiles: reason.tiles, often: share(reason.holds, locale) } };
    case "sureTiles":
      return { key: "reviewSureTiles", values: { tiles: reason.tiles } };
    case "seldomMade":
      return { key: "reviewSeldomMade", values: { bid, often: share(reason.makes, locale), best, bestOften: share(reason.bestMakes, locale) } };
    case "zeroPays":
      return { key: "reviewZeroPays", values: { tricks: Math.max(1, Math.round(reason.tricks)) } };
  }
}

/** A chance that moves by less is not worth a word. */
const MOVED = 0.1;

/** What the numbers alone tell of a better choice. `more`: the bid is made more often with it. */
function byNumbers(chosen: Prospect, best: Prospect, loss: number): "more" | Words | null {
  const moved = best.makesBid - chosen.makesBid;
  if (moved >= MOVED) return "more";
  if (best.points - chosen.points < loss / 2) return { key: "reviewOthersLess", values: {} };
  return moved <= -MOVED ? { key: "reviewLessOften", values: {} } : null;
}

const STEP = 0.05;

/** A chance in a sentence, after "about": in steps of five percent, and never certain, for nothing here is. */
export function share(value: number, locale: Locale): string {
  const stepped = Math.round(value / STEP) * STEP;
  return percent(Math.min(1 - STEP, Math.max(STEP, stepped)), locale);
}

/** The same in a table, where there is no "about": what is under or over the last step says so. */
export function chanceInTable(value: number, locale: Locale): string {
  if (value < STEP) return `<${percent(STEP, locale)}`;
  return value > 1 - STEP ? `>${percent(1 - STEP, locale)}` : share(value, locale);
}

const percent = (value: number, locale: Locale): string => new Intl.NumberFormat(intlLocale(locale), { style: "percent" }).format(value);
