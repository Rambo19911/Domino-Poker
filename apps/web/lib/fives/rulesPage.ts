import { classic } from "@domino-poker/shared";

import { FIVES_NAME } from "../classic/brand";
import { FIVES_HASH } from "../classic/classicAddress";
import type { ClassicRulesPage } from "../classic/rulesPage";
import { classicTexts } from "../classic/texts";
import type { Locale } from "../i18n";
import type { PageContent } from "../publicDocuments";
import { SCREENSHOT_FILES } from "../publicScreenshots";
import { GAME_PATH, SHARING_IMAGES, SITE_NAME } from "../site";
import { lightningTexts } from "../store/texts";

import { fivesPageTexts } from "./pageTexts";
import { FIVES_NUMBERS, fivesRules } from "./rulesDoc";
import { fivesTexts } from "./texts";

/**
 * All Fives' rules as the public page says them: a lead, a picture of the table, the
 * sections of the game's own rules window with its word on Lightning, and the
 * leaderboard's rule, which is Classic Domino's.
 */
export function fivesRulesPage(locale: Locale): ClassicRulesPage {
  const page = fivesPageTexts(locale);
  const { min, max } = FIVES_NUMBERS.target;
  const { lightning, rule } = lightningTexts(locale);
  const leaderboard = classicTexts(locale)("lbRule", { min: classic.CLASSIC_LEADERBOARD_MIN_GAMES });
  return {
    lead: page("lead", { min, max }),
    table: { ...SCREENSHOT_FILES.fivesTable, alt: page("tableImageAlt"), caption: page("tableImageCaption") },
    sections: [
      ...fivesRules(locale),
      { id: "lightning", title: lightning, blocks: [{ kind: "text", text: rule }] },
      { id: "leaderboard", title: fivesTexts(locale)("lbTitle"), blocks: [{ kind: "text", text: leaderboard }] }
    ]
  };
}

/**
 * What the registry of public documents holds of the page in a language. It names no
 * entity it is about (`subject`): the site describes Domino Poker as an entity, not All Fives.
 */
export function fivesRulesContent(locale: Locale): PageContent {
  const page = fivesPageTexts(locale);
  return {
    title: page("title"),
    description: page("description"),
    // The rules window's own title: the page and the window are the same rules.
    heading: fivesTexts(locale)("guideTitle"),
    image: { ...SHARING_IMAGES.fives, alt: page("shareImageAlt") },
    // Straight to a match against bots: a first game needs no account and no room.
    play: { label: page("play", { game: FIVES_NAME }), href: `${GAME_PATH}${FIVES_HASH}` },
    footerNote: page("footer", { game: FIVES_NAME, site: SITE_NAME })
  };
}
