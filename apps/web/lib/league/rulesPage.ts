import { league } from "@domino-poker/shared";

import type { ClassicRuleSection } from "../classic/rulesDoc";
import type { Locale } from "../i18n";
import type { PageContent } from "../publicDocuments";
import { SCREENSHOT_FILES, type PublicImage } from "../publicScreenshots";
import { GAME_PATH, SHARING_IMAGES, SITE_NAME } from "../site";

import { LEAGUE_HASH } from "./brand";
import { leaguePageTexts } from "./pageTexts";
import { leagueRules } from "./rulesDoc";
import { leagueTexts } from "./texts";

/** The weekly league as its public page says it: a lead, a picture of its window, and the rules behind the question mark there. */
export interface LeaguePage {
  readonly lead: string;
  /** What a reader needs to play in it: the page is read by many who have never opened the game. */
  readonly account: string;
  readonly coins: string;
  readonly window: PublicImage;
  readonly sections: readonly ClassicRuleSection[];
}

/** The league's and the site's names, for the blanks of the page's own texts. */
const namesIn = (locale: Locale): { readonly league: string; readonly site: string } => ({ league: leagueTexts(locale)("title"), site: SITE_NAME });

export function leaguePage(locale: Locale): LeaguePage {
  const page = leaguePageTexts(locale);
  return {
    lead: page("lead", { site: SITE_NAME, rounds: league.LEAGUE_CONFIG.rounds }),
    account: page("account"),
    coins: page("coins"),
    window: { ...SCREENSHOT_FILES.league, alt: page("tableImageAlt"), caption: page("tableImageCaption") },
    sections: leagueRules(leagueTexts(locale), locale)
  };
}

/**
 * What the registry of public documents holds of the page in a language. It names no entity it is about (`subject`): the
 * site describes Domino Poker as an entity, not its league.
 */
export function leaguePageContent(locale: Locale): PageContent {
  const page = leaguePageTexts(locale);
  const names = namesIn(locale);
  return {
    title: page("title", names),
    description: page("description", names),
    // The title of the league's window, by which the navigation leads here.
    heading: names.league,
    image: { ...SHARING_IMAGES.league, alt: page("shareImageAlt") },
    // Straight to the league: who has no account is asked to register there.
    play: { label: page("play"), href: `${GAME_PATH}${LEAGUE_HASH}` },
    footerNote: page("footer", names)
  };
}
