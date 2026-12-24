import type { Rules } from "@domino-poker/core/classic";
import { classic, type PublicKey, type PublicLoadout } from "@domino-poker/shared";

import { fivesMessagesOf } from "../fives/texts";
import type { AppStrings, Locale } from "../i18n";

import { CLASSIC_NAME, FIVES_NAME } from "./brand";
import { classicMessagesOf, type ClassicTexts } from "./texts";

/**
 * Classic Domino's leaderboard and a person's statistics as the screen says
 * them. The leaderboard's rating is the share of rated games won; a rated game
 * is one whose four players were all registered people (J21). All Fives' numbers
 * are kept apart from Classic's but counted and said the same way.
 */

/** The games with standings of their own. Neither name is translated. */
const NAMES: Readonly<Record<Rules, string>> = { classic: CLASSIC_NAME, fives: FIVES_NAME };

/** The same games as the switch between them shows them. */
export const STANDINGS_GAMES = (["classic", "fives"] as const).map((id) => ({ id, label: NAMES[id] }));

export interface StandingsWords {
  /** The game's name, over a person's statistics. */
  readonly name: string;
  /** The leaderboard's title. */
  readonly title: string;
  /** Which games a person's statistics count. */
  readonly lead: string;
}

/** What tells the one game's standings from the other's in words. */
export function standingsWords(rules: Rules, locale: Locale): StandingsWords {
  const { lbTitle, statsLead } = rules === "fives" ? fivesMessagesOf(locale) : classicMessagesOf(locale);
  return { name: NAMES[rules], title: lbTitle, lead: statsLead };
}

const MIN_GAMES = classic.CLASSIC_LEADERBOARD_MIN_GAMES;

/** A share as a whole percent; nothing of nothing is 0%. */
const percent = (part: number, whole: number): string => `${whole === 0 ? 0 : Math.round((part / whole) * 100)}%`;

export interface LeaderboardRowView {
  readonly rank: number;
  readonly name: string;
  readonly avatar: string;
  /** What the account is known by; null from a server that does not tell it. */
  readonly publicKey: PublicKey | null;
  /** What the player wears. */
  readonly loadout: PublicLoadout | undefined;
  readonly wins: number;
  readonly games: number;
  readonly rating: string;
  /** The signed-in player's own row. */
  readonly own: boolean;
}

export interface LeaderboardView {
  /** How the rating is counted and what it takes to be on the table: said whether the table has rows or not. */
  readonly rule: string;
  readonly rows: readonly LeaderboardRowView[];
  /** Why the table has no rows; `null` when it has. */
  readonly empty: string | null;
  /** The signed-in player's rated games against the games needed, while they are short of them. */
  readonly yours: string | null;
}

/** The one who looks, when signed in: their name on the table and their own numbers, if those came. */
export interface LeaderboardViewer {
  readonly name: string;
  readonly stats: classic.ClassicStats | null;
}

export function leaderboardView(entries: readonly classic.ClassicLeaderboardEntry[], viewer: LeaderboardViewer | null, t: ClassicTexts): LeaderboardView {
  const rated = viewer?.stats?.rated.games;
  return {
    rule: t("lbRule", { min: MIN_GAMES }),
    rows: entries.map((entry) => ({
      rank: entry.rank,
      name: entry.displayName,
      avatar: entry.avatar,
      publicKey: entry.publicKey,
      loadout: entry.loadout,
      wins: entry.wins,
      games: entry.games,
      rating: percent(entry.wins, entry.games),
      own: entry.displayName === viewer?.name
    })),
    empty: entries.length === 0 ? t("lbEmpty") : null,
    yours: rated !== undefined && rated < MIN_GAMES ? t("lbYours", { count: rated, min: MIN_GAMES }) : null
  };
}

/** A number under its name. */
export type Figure = readonly [label: string, value: string];

export interface StatsView {
  /** Every game sat down to. */
  readonly totals: readonly Figure[];
  /** The games finished in each place, and the games left early, which have none. */
  readonly places: readonly Figure[];
  /** The games that count for the leaderboard. */
  readonly rated: readonly Figure[];
  /** How far the leaderboard is. */
  readonly ratedNote: string;
}

export function statsView(stats: classic.ClassicStats, labels: AppStrings, t: ClassicTexts): StatsView {
  const [first, second, third, fourth] = stats.places;
  const finished = first + second + third + fourth;
  const { rated } = stats;
  return {
    totals: [
      [labels.statsGames, String(stats.games)],
      [labels.statsWins, String(stats.wins)],
      [labels.statsWinRate, percent(stats.wins, stats.games)],
      [t("statPoints"), String(stats.points)],
      [t("statRounds"), String(stats.roundsWon)]
    ],
    places: [
      [labels.statsPlace1, String(first)],
      [labels.statsPlace2, String(second)],
      [labels.statsPlace3, String(third)],
      [labels.statsPlace4, String(fourth)],
      [t("statLeft"), String(stats.games - finished)]
    ],
    rated: [
      [labels.statsGames, String(rated.games)],
      [labels.statsWins, String(rated.wins)],
      [labels.statsWinRate, percent(rated.wins, rated.games)]
    ],
    ratedNote: rated.games < MIN_GAMES ? t("statRatedNeed", { count: MIN_GAMES - rated.games }) : t("statRatedOn")
  };
}
