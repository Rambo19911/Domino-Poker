import type { league } from "@domino-poker/shared";

import { defaultLocale, isLocale, type AppStrings } from "../../lib/i18n";
import { signed } from "../../lib/league/ownWeek";
import { leagueWords } from "../../lib/profile/leagueApi";
import { formatNumber } from "../../lib/text/format";

/** One line under the result of an online game: the player's rating, and what the game has done to it. Nothing where it has done nothing. */
export function RatingMoved({ labels, move }: { readonly labels: AppStrings; readonly move: league.RatingMove | null }) {
  const locale = isLocale(labels.localeCode) ? labels.localeCode : defaultLocale;
  const words = leagueWords(locale);
  if (move === null || words === null) return null;
  return <p className="ratingMoved">{words("ratingMoved", { rating: formatNumber(locale, move.now), change: signed(locale, move.change) })}</p>;
}
