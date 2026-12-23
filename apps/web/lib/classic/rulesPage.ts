import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { classic } from "@domino-poker/shared";

import type { Locale } from "../i18n";
import type { PageContent } from "../publicDocuments";
import { SCREENSHOT_FILES, type PublicImage } from "../publicScreenshots";
import { GAME_PATH, SHARING_IMAGES, SITE_NAME } from "../site";
import { lightningTexts } from "../store/texts";

import { CLASSIC_NAME } from "./brand";
import { CLASSIC_HASH } from "./classicAddress";
import { classicPageTexts } from "./pageTexts";
import { classicRules, type ClassicRuleNumbers, type ClassicRuleSection } from "./rulesDoc";
import { classicTexts } from "./texts";

/**
 * Classic Domino's rules as the public page says them (J24): the rules dialog's
 * own sections (`classicRules`) and its word on Lightning, a lead before them and
 * the leaderboard's rule after them. No rule is said here a second time: every rule is one of the
 * game's own texts, and every number the configuration's.
 */
export interface ClassicRulesPage {
  /**
   * What the game is, in a sentence. The page's own (`classicPage` texts): the
   * lobby's sentence names the target a game has before another is chosen, which
   * is the lobby's setting and no rule. The page names the points one chooses from.
   */
  readonly lead: string;
  /** What a table of the game looks like: the page's one picture. */
  readonly table: PublicImage;
  readonly sections: readonly ClassicRuleSection[];
}

/** The numbers the page speaks of: the rules' and the leaderboard's. */
export interface ClassicPageNumbers extends ClassicRuleNumbers {
  readonly leaderboardMinGames: number;
}

const PAGE_NUMBERS: ClassicPageNumbers = { ...CLASSIC_CONFIG, leaderboardMinGames: classic.CLASSIC_LEADERBOARD_MIN_GAMES };

export function classicRulesPage(locale: Locale, numbers: ClassicPageNumbers = PAGE_NUMBERS): ClassicRulesPage {
  const t = classicTexts(locale);
  const page = classicPageTexts(locale);
  const { lightning, rule: lightningRule } = lightningTexts(locale);
  return {
    lead: page("lead", { min: numbers.target.min, max: numbers.target.max }),
    table: { ...SCREENSHOT_FILES.classicTable, alt: page("tableImageAlt"), caption: page("tableImageCaption") },
    sections: [
      ...classicRules(t, locale, numbers),
      { id: "lightning", title: lightning, blocks: [{ kind: "text", text: lightningRule }] },
      {
        id: "leaderboard",
        title: t("lbTitle"),
        blocks: [{ kind: "text", text: t("lbRule", { min: numbers.leaderboardMinGames }) }]
      }
    ]
  };
}

/**
 * What the registry of public documents holds of the page in a language: the words of
 * its `<head>` and of the shell around it. The page is written in every language of
 * the game, so every language has them.
 *
 * It names no entity it is about (`subject`): the site describes Domino Poker as an
 * entity, not Classic Domino.
 */
export function classicRulesContent(locale: Locale): PageContent {
  const page = classicPageTexts(locale);
  return {
    title: page("title"),
    description: page("description"),
    // The dialog's own title: the page and the dialog are the same rules.
    heading: classicTexts(locale)("guideTitle"),
    image: { ...SHARING_IMAGES.classic, alt: page("shareImageAlt") },
    // Straight to a match against bots: a first game needs no account and no room.
    play: { label: page("play", { game: CLASSIC_NAME }), href: `${GAME_PATH}${CLASSIC_HASH}` },
    footerNote: page("footer", { game: CLASSIC_NAME, site: SITE_NAME })
  };
}
