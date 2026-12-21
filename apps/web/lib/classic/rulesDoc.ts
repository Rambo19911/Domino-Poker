import { CLASSIC_CONFIG } from "@domino-poker/core/classic";

import type { Locale } from "../i18n";
import { intlLocale } from "../text/translate";

import type { ClassicTexts } from "./texts";

/**
 * Classic Domino's rules as a document: sections of paragraphs and lists.
 * Every number in it comes from the game's configuration, never from the
 * text, so the words can not say one thing while the game does another.
 */
export type ClassicRuleBlock = { readonly kind: "text"; readonly text: string } | { readonly kind: "list"; readonly items: readonly string[] };

export interface ClassicRuleSection {
  readonly id: string;
  readonly title: string;
  readonly blocks: readonly ClassicRuleBlock[];
}

/** The numbers of the configuration the rules speak of. */
export interface ClassicRuleNumbers {
  readonly handSize: number;
  readonly openingTile: { readonly side1: number; readonly side2: number };
  readonly target: { readonly min: number; readonly max: number; readonly step: number };
  readonly turnMs: number;
  readonly countdownMs: number;
  readonly idleMarkAfterTimeouts: number;
  readonly potSharePercent: { readonly first: number; readonly second: number };
}

/** Four players at a table: with the hand's size, that is the whole set. */
const SEATS = 4;

const text = (value: string): ClassicRuleBlock => ({ kind: "text", text: value });
const list = (...items: string[]): ClassicRuleBlock => ({ kind: "list", items });

export function classicRules(t: ClassicTexts, locale: Locale, numbers: ClassicRuleNumbers = CLASSIC_CONFIG): ClassicRuleSection[] {
  const percent = new Intl.NumberFormat(intlLocale(locale), { style: "percent" });
  const share = (part: number): string => percent.format(part / 100);
  // Written out ("20 seconds"): an abbreviation's own full stop would meet the sentence's.
  const time = new Intl.NumberFormat(intlLocale(locale), { style: "unit", unit: "second", unitDisplay: "long" });
  const seconds = (ms: number): string => time.format(ms / 1000);
  const { first, second } = numbers.potSharePercent;
  return [
    { id: "game", title: t("guideGameTitle"), blocks: [text(t("guideGame"))] },
    {
      id: "deal",
      title: t("guideDealTitle"),
      blocks: [text(t("guideDeal", { tiles: numbers.handSize * SEATS, hand: numbers.handSize }))]
    },
    {
      id: "start",
      title: t("guideStartTitle"),
      blocks: [
        text(t("guideStartFirst", { tile: `${numbers.openingTile.side1}-${numbers.openingTile.side2}` })),
        text(t("guideStartNext"))
      ]
    },
    { id: "turn", title: t("guideTurnTitle"), blocks: [text(t("guideTurnPlay")), text(t("guideTurnPass"))] },
    { id: "end", title: t("guideEndTitle"), blocks: [list(t("guideEndOut"), t("guideEndBlocked"))] },
    {
      id: "score",
      title: t("guideScoreTitle"),
      blocks: [text(t("guideScoreRound")), text(t("guideScoreTarget", numbers.target)), text(t("guideScorePlaces"))]
    },
    {
      id: "rooms",
      title: t("guideRoomsTitle"),
      blocks: [
        text(t("ruleSeats")),
        text(t("guideRoomsStart", { countdown: seconds(numbers.countdownMs) })),
        text(t("guideRoomsClock", { clock: seconds(numbers.turnMs) })),
        text(t("guideRoomsIdle", { count: numbers.idleMarkAfterTimeouts }))
      ]
    },
    {
      id: "coins",
      title: t("guideCoinsTitle"),
      blocks: [
        text(t("guideCoinsFee")),
        text(t("guideCoinsPot", { first: share(first), second: share(second) })),
        text(t("guideCoinsAlone", { second: share(second) })),
        text(t("ruleLeave")),
        text(t("guideCoinsAway"))
      ]
    }
  ];
}
