import type { ClassicRuleSection } from "../classic/rulesDoc";
import type { Locale } from "../i18n";
import type { PageContent } from "../publicDocuments";
import { SCREENSHOT_FILES, type PublicImage } from "../publicScreenshots";
import { GAME_PATH, SHARING_IMAGES, SITE_NAME } from "../site";

import { PYRAMID_HASH } from "./brand";
import { pyramidPageTexts } from "./pageTexts";
import { PYRAMID_NUMBERS, pyramidRules } from "./rulesDoc";
import { pyramidTexts } from "./texts";

/**
 * The game's name, the same in every language. Written here once more because the table's
 * (`PyramidPanel`) comes with code for the browser, which a page made on the server can
 * not load; a test holds the two equal.
 */
const NAME = "Daily Pyramid";

/** The Daily Pyramid as its public page says it: a lead, a picture of the table, and the sections of the game's own rules window. */
export interface PyramidRulesPage {
  readonly lead: string;
  readonly table: PublicImage;
  readonly sections: readonly ClassicRuleSection[];
}

export function pyramidRulesPage(locale: Locale): PyramidRulesPage {
  const page = pyramidPageTexts(locale);
  const { tiles, rows, pockets } = PYRAMID_NUMBERS;
  return {
    lead: page("lead", { tiles, rows, pockets }),
    table: { ...SCREENSHOT_FILES.pyramidTable, alt: page("tableImageAlt"), caption: page("tableImageCaption") },
    sections: pyramidRules(pyramidTexts(locale))
  };
}

/**
 * What the registry of public documents holds of the page in a language. It names no
 * entity it is about (`subject`): the site describes Domino Poker as an entity, not the
 * Daily Pyramid.
 */
export function pyramidRulesContent(locale: Locale): PageContent {
  const page = pyramidPageTexts(locale);
  return {
    title: page("title"),
    description: page("description"),
    // The name the navigation leads here by.
    heading: NAME,
    image: { ...SHARING_IMAGES.pyramid, alt: page("shareImageAlt") },
    // Straight to the day's pyramid: a guest plays it without an account.
    play: { label: page("play", { game: NAME }), href: `${GAME_PATH}${PYRAMID_HASH}` },
    footerNote: page("footer", { game: NAME, site: SITE_NAME })
  };
}
