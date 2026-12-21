import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { classic } from "@domino-poker/shared";

import type { Locale } from "../i18n";

import { classicRules, type ClassicRuleNumbers, type ClassicRuleSection } from "./rulesDoc";
import { classicTexts } from "./texts";

/**
 * Classic Domino's rules as the public page says them (J24): the rules dialog's
 * own sections (`classicRules`), a lead before them and the leaderboard's rule
 * after them. Nothing is said here a second time: every sentence is one of the
 * game's own texts, and every number the configuration's.
 */
export interface ClassicRulesPage {
  /** What the game is, in a sentence: the one the lobby says of it. */
  readonly lead: string;
  readonly sections: readonly ClassicRuleSection[];
}

/** The numbers the page speaks of: the rules', the target a game has unless another is chosen, and the leaderboard's. */
export interface ClassicPageNumbers extends ClassicRuleNumbers {
  readonly target: ClassicRuleNumbers["target"] & { readonly default: number };
  readonly leaderboardMinGames: number;
}

const PAGE_NUMBERS: ClassicPageNumbers = { ...CLASSIC_CONFIG, leaderboardMinGames: classic.CLASSIC_LEADERBOARD_MIN_GAMES };

export function classicRulesPage(locale: Locale, numbers: ClassicPageNumbers = PAGE_NUMBERS): ClassicRulesPage {
  const t = classicTexts(locale);
  return {
    lead: t("aboutClassic", { target: numbers.target.default }),
    sections: [
      ...classicRules(t, locale, numbers),
      {
        id: "leaderboard",
        title: t("lbTitle"),
        blocks: [{ kind: "text", text: t("lbRule", { min: numbers.leaderboardMinGames }) }]
      }
    ]
  };
}
