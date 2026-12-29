import type { ClassicRuleSection } from "../classic/rulesDoc";
import type { Locale } from "../i18n";
import type { PageContent } from "../publicDocuments";
import { SCREENSHOT_FILES, type PublicImage } from "../publicScreenshots";
import { GAME_PATH, SHARING_IMAGES, SITE_NAME } from "../site";

import { TEAMS_HASH, TEAMS_NAME } from "./brand";
import { teamsPageTexts, type TeamsPageTexts } from "./pageTexts";
import { TEAM_NUMBERS, teamRules } from "./rulesDoc";
import { teamTexts, type TeamTexts } from "./texts";

/** One of the advantages of a team as the page shows it: a still picture on clear ground, and the words the game says beside it. */
export interface PageScene {
  readonly picture: { readonly src: string; readonly width: number; readonly height: number; readonly alt: string };
  /** The large words: a white line, and a gold one under it. */
  readonly title: readonly [white: string, gold: string];
  readonly more: string;
}

/** Teams as its public page says it: a lead, the scenes of the game's own presentation, a picture of the screen, and the rules behind its question mark. */
export interface TeamsPage {
  readonly lead: string;
  readonly scenes: readonly PageScene[];
  readonly coins: string;
  readonly hall: PublicImage;
  readonly sections: readonly ClassicRuleSection[];
}

/** The last picture of a film, cut to what is in it (`scripts/public-images.mjs`). */
const picture = (name: string, alt: string): PageScene["picture"] => ({ src: `/assets/teams/page/${name}.webp`, width: 880, height: 600, alt });

/** What the presentation in the game tells (`SCENES` of `TeamShow`), in its order. That one comes with code for the browser; a test holds the two equal. */
function scenesOf(t: TeamTexts, page: TeamsPageTexts): readonly PageScene[] {
  const scene = (shown: PageScene["picture"], lines: string, more: string): PageScene => {
    const [white = "", gold = ""] = lines.split("|");
    return { picture: shown, title: [white, gold], more };
  };
  return [
    scene(picture("crest", page("crestImageAlt")), t("showCrest"), t("showCrestMore")),
    scene(picture("bank", page("bankImageAlt")), t("showBank"), t("showBankMore"))
  ];
}

export function teamsPage(locale: Locale): TeamsPage {
  const page = teamsPageTexts(locale);
  const t = teamTexts(locale);
  return {
    lead: page("leadFirst", { site: SITE_NAME, members: TEAM_NUMBERS.maxMembers }),
    scenes: scenesOf(t, page),
    coins: page("coins"),
    hall: { ...SCREENSHOT_FILES.teams, alt: page("tableImageAltFirst"), caption: page("tableImageCaptionFirst") },
    sections: teamRules(t)
  };
}

/**
 * What the registry of public documents holds of the page in a language. It names no entity it is about (`subject`): the
 * site describes Domino Poker as an entity, not its Teams.
 */
export function teamsPageContent(locale: Locale): PageContent {
  const page = teamsPageTexts(locale);
  return {
    title: page("titleFirst", { site: SITE_NAME }),
    description: page("descriptionFirst", { site: SITE_NAME }),
    // The name the navigation leads here by.
    heading: TEAMS_NAME,
    image: { ...SHARING_IMAGES.teams, alt: page("shareImageAltFirst") },
    // Straight to Teams: a guest sees what a team is and which ones there are.
    play: { label: page("play"), href: `${GAME_PATH}${TEAMS_HASH}` },
    footerNote: page("footer", { site: SITE_NAME })
  };
}
