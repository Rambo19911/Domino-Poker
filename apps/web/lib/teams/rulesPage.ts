import { FIRST_BONUS_LEVEL } from "@domino-poker/shared";

import type { ClassicRuleBlock, ClassicRuleSection } from "../classic/rulesDoc";
import type { Locale } from "../i18n";
import type { PageContent } from "../publicDocuments";
import { SCREENSHOT_FILES, type PublicImage } from "../publicScreenshots";
import { GAME_PATH, SHARING_IMAGES, SITE_NAME } from "../site";

import { TEAMS_HASH, TEAMS_NAME } from "./brand";
import { teamsPageTexts, type TeamsPageTexts } from "./pageTexts";
import { isBonusList, isLevelTable, TEAM_NUMBERS, teamRules, type LevelCells, type TeamRuleSection } from "./rulesDoc";
import { teamTexts, type TeamTexts } from "./texts";

/** One of the advantages of a team as the page shows it: a still picture on clear ground, and the words the game says beside it. */
export interface PageScene {
  readonly picture: { readonly src: string; readonly width: number; readonly height: number; readonly alt: string };
  /** The large words: a white line, and a gold one under it. */
  readonly title: readonly [white: string, gold: string];
  readonly more: string;
}

/** What a public page shows as a table: the first cell of a row is its head. */
interface PageTable {
  readonly kind: "table";
  readonly heads: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** What it shows as names, each with what is said of it. */
interface PageTerms {
  readonly kind: "terms";
  readonly terms: readonly (readonly [name: string, says: string])[];
}

/** A section of the rules on the page. */
type PageSection = Omit<ClassicRuleSection, "blocks"> & { readonly blocks: readonly (ClassicRuleBlock | PageTable | PageTerms)[] };

/** Teams as its public page says it: a lead, the scenes of the game's own presentation, a picture of the screen, and the rules behind its question mark. */
export interface TeamsPage {
  readonly lead: string;
  readonly scenes: readonly PageScene[];
  readonly coins: string;
  readonly hall: PublicImage;
  readonly sections: readonly PageSection[];
}

/** The last picture of a film, cut to what is in it (`scripts/public-images.mjs`). */
const picture = (name: string, alt: string): PageScene["picture"] => ({ src: `/assets/teams/page/${name}.webp`, width: 880, height: 600, alt });

/** The scenes of the presentation in the game (`SCENES` of `TeamShow`). That one comes with code for the browser; a test holds the two equal. */
function scenesOf(t: TeamTexts, page: TeamsPageTexts): readonly PageScene[] {
  const scene = (shown: PageScene["picture"], lines: string, more: string): PageScene => {
    const [white = "", gold = ""] = lines.split("|");
    return { picture: shown, title: [white, gold], more };
  };
  return [
    scene(picture("crest", page("crestImageAlt")), t("showCrest"), t("showCrestMore")),
    scene(picture("bank", page("bankImageAlt")), t("showBank"), t("showBankMore")),
    scene(picture("crystal", page("crystalImageAlt")), t("showCrystal"), t("showCrystalMore")),
    scene(picture("bonuses", page("bonusesImageAlt")), t("showBonuses"), t("showWornMore", { first: FIRST_BONUS_LEVEL })),
    scene(picture("rank", page("rankImageAlt")), t("showRank"), t("showBonusesMore"))
  ];
}

/** The rules as they are in the game. */
function sectionOf(section: TeamRuleSection): PageSection {
  const { id, title } = section;
  if (isLevelTable(section)) return { id, title, blocks: [{ kind: "table", heads: cellsOf(section.heads), rows: section.rows.map(cellsOf) }] };
  if (isBonusList(section)) return { id, title, blocks: [{ kind: "text", text: section.intro }, { kind: "terms", terms: section.bonuses.map((bonus) => [bonus.title, bonus.says]) }] };
  return section;
}

const cellsOf = ({ level, costs, days, pays }: LevelCells): readonly string[] => [level, costs, days, pays];

export function teamsPage(locale: Locale): TeamsPage {
  const page = teamsPageTexts(locale);
  const t = teamTexts(locale);
  return {
    lead: page("lead", { site: SITE_NAME, members: TEAM_NUMBERS.maxMembers }),
    scenes: scenesOf(t, page),
    coins: page("coins"),
    hall: { ...SCREENSHOT_FILES.teams, alt: page("tableImageAlt"), caption: page("tableImageCaption") },
    sections: teamRules(t, locale).map(sectionOf)
  };
}

/**
 * What the registry of public documents holds of the page in a language. It names no entity it is about (`subject`): the
 * site describes Domino Poker as an entity, not its Teams.
 */
export function teamsPageContent(locale: Locale): PageContent {
  const page = teamsPageTexts(locale);
  return {
    title: page("title", { site: SITE_NAME }),
    description: page("description", { site: SITE_NAME }),
    // The name the navigation leads here by.
    heading: TEAMS_NAME,
    image: { ...SHARING_IMAGES.teams, alt: page("shareImageAlt") },
    // Straight to Teams: a guest sees what a team is and which ones there are.
    play: { label: page("play"), href: `${GAME_PATH}${TEAMS_HASH}` },
    footerNote: page("footer", { site: SITE_NAME })
  };
}
