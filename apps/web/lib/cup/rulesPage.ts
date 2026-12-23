import { cup } from "@domino-poker/shared";

import type { Locale } from "../i18n";
import type { PageContent } from "../publicDocuments";
import { GAME_PATH, SHARING_IMAGES, SITE_NAME } from "../site";
import { formatTimeZoneName } from "../text/format";

import { ARENA_HASH } from "./arenaHistory";
import { cupFormat } from "./format";
import { cupPageTexts } from "./pageTexts";
import { cupRules, cupRulesOutsideArena, type CupRuleSection, type CupTerms } from "./rulesDoc";
import { cupTexts } from "./texts";

/**
 * The Weekly Cup as its public page says it: a lead, a few facts and the
 * arena's own rules (`cupRules`) without the sentences that point at the
 * arena's screens. No rule is said here a second time: every rule and every
 * fact's words are the cup's own texts, but for what a patron is, and every number
 * the configuration's.
 */
export interface CupRulesPage {
  /** What the tournament is, in a sentence or two: the page's own (`cupPage` texts). */
  readonly lead: string;
  /** When it starts, what is played for, how one joins, what a patron is: a label and what it says. */
  readonly facts: readonly (readonly [label: string, value: string])[];
  readonly sections: readonly CupRuleSection[];
}

/** What the page says of a cup beyond the configuration's rules: its fee, its guarantee and when it starts. */
export interface CupPageTerms extends CupTerms {
  readonly schedule: cup.CupConfig["schedule"];
}

/** The tournament's and the site's names, for the blanks of the page's own texts. */
const namesIn = (locale: Locale): { readonly cup: string; readonly site: string } => ({ cup: cupTexts(locale)("title"), site: SITE_NAME });

/**
 * `now` is when the page is written. The page names no date, only the day and
 * the hour of the start that comes next and the name its zone has then.
 */
export function cupRulesPage(locale: Locale, now: number, terms: CupPageTerms = cup.CUP_CONFIG): CupRulesPage {
  const t = cupTexts(locale);
  const page = cupPageTexts(locale);
  const { timeZone } = terms.schedule;
  // The page is read by anyone anywhere, so it says the start on the cup's own clock and names the zone.
  const f = cupFormat(locale, timeZone);
  // A start is the same wall-clock time every week: the next one says the day and the hour.
  const start = cup.nextStart(terms.schedule, timeZone, now);
  return {
    lead: page("lead", namesIn(locale)),
    facts: [
      [page("starts"), `${f.instant(start, "day")} (${formatTimeZoneName(locale, timeZone, start)})`],
      [t("ovPrizePool"), t("ovPoolFormula", { guarantee: terms.guarantee, fee: terms.entryFee })],
      [t("youGuestTitle"), t("youGuestLine", { fee: terms.entryFee })],
      [t("patTitle"), page("patrons")]
    ],
    sections: cupRulesOutsideArena(cupRules(t, f, terms))
  };
}

/**
 * What the registry of public documents holds of the page in a language: the words of
 * its `<head>` and of the shell around it. The page is written in every language of
 * the game, so every language has them.
 *
 * It names no entity it is about (`subject`): the site describes Domino Poker as an
 * entity, not the tournament.
 */
export function cupRulesContent(locale: Locale): PageContent {
  const page = cupPageTexts(locale);
  const names = namesIn(locale);
  return {
    title: page("title", names),
    description: page("description", names),
    // The arena's own title: the name people read the tournament by.
    heading: names.cup,
    image: { ...SHARING_IMAGES.cup, alt: page("shareImageAlt", names) },
    // Straight to the tournament's own screen: a guest sees it and is asked to log in only to register.
    play: { label: page("play"), href: `${GAME_PATH}${ARENA_HASH}` },
    footerNote: page("footer", names)
  };
}
