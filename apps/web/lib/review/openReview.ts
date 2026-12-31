import { hasMatchReview, matchReviewSchema, RECENT_REVIEWS, recentReviewsWithLeagueSchema, type LeagueReviewSummary, type MatchReview, type ReviewSummary } from "@domino-poker/shared";

import { jsonInit, requestJson } from "../auth/authApi";
import { inTime } from "../daily/inTime";
import { apiFetchOwned } from "../store/storeApi";
import { keepServersAnalysis } from "./keptAnalyses";
import { listSpReviews, readSpReview } from "./spReviews";

/** Where a finished game to look at is. `example`: no game of the player's, only the one that shows what a review is. */
export type ReviewSource =
  | { readonly from: "example" }
  | { readonly from: "table"; readonly review: MatchReview }
  | PlacedSource
  | LeagueSource;

/** `browser`: a game against the computer, of `account` or of somebody without one. `server`: a multiplayer game. */
type PlacedSource =
  | { readonly from: "browser"; readonly matchId: string; readonly account: string | null }
  | { readonly from: "server"; readonly matchId: string };

/** The account's game of the weekly league on a day. `matchId` is its name in this browser alone, where another account may have a game of the same day. */
interface LeagueSource {
  readonly from: "league";
  readonly matchId: string;
  readonly day: string;
}

/** Who looks at it. */
export interface ReviewViewer {
  /** What they bought in the store; `null`: not known yet. */
  readonly owned: readonly string[] | null;
  readonly getToken: () => string | undefined;
}

export type OpenedReview =
  | { readonly kind: "game"; readonly review: MatchReview }
  /** The viewer has not bought the review of their own games. */
  | { readonly kind: "example" }
  /** The game is no longer kept. */
  | { readonly kind: "gone" }
  /** Nobody answered: worth another try. */
  | { readonly kind: "failed" };

/** The one way to a finished game: nobody gets one without having bought its review. */
export async function openReview(source: ReviewSource, { owned, getToken }: ReviewViewer): Promise<OpenedReview> {
  if (source.from === "example") return { kind: "example" };
  const token = getToken();
  const known = owned ?? (await ownedNow(token));
  if (known === null) return { kind: "failed" };
  if (!hasMatchReview(known)) return { kind: "example" };
  if (source.from === "table") return { kind: "game", review: source.review };
  if (source.from === "server") return fetchReview(encodeURIComponent(source.matchId), source, token);
  if (source.from === "league") return fetchReview(`league/${source.day}`, source, token);
  const review = readSpReview(source.matchId, source.account);
  return review === null ? { kind: "gone" } : { kind: "game", review };
}

async function ownedNow(token: string | undefined): Promise<readonly string[] | null> {
  if (token === undefined) return [];
  const answer = await apiFetchOwned(token);
  return answer.ok ? answer.data.owned : null;
}

async function fetchReview(address: string, { matchId }: Pick<LeagueSource, "matchId">, token: string | undefined): Promise<OpenedReview> {
  const ask = jsonInit("GET", undefined, token);
  // The game waits for what the server found in it, for otherwise the page would begin to look for itself.
  const [answer, found] = await Promise.all([requestJson<unknown>(`/review/${address}`, ask), requestJson<unknown>(`/review/${address}/findings`, inTime(ask))]);
  if (found.ok) keepServersAnalysis(matchId, found.data);
  if (!answer.ok) return { kind: answer.status === 404 ? "gone" : "failed" };
  const review = matchReviewSchema.safeParse(answer.data);
  return review.success ? { kind: "game", review: { ...review.data, matchId } } : { kind: "failed" };
}

interface PlacedGame extends Omit<ReviewSummary, "matchId"> {
  readonly source: PlacedSource;
}
/** One of the weekly league: it has points and no place, and is looked at once its day is over. */
export interface LeagueGame extends Omit<LeagueReviewSummary, "day"> {
  readonly source: LeagueSource;
}
export type RecentGame = PlacedGame | LeagueGame;

export const isOfLeague = (game: RecentGame): game is LeagueGame => game.source.from === "league";

/** The latest games of an account, those against the computer, those with others and those of the league. `complete`: false when the server's did not come. */
export async function recentGames(account: string, getToken: () => string | undefined): Promise<{ readonly games: readonly RecentGame[]; readonly complete: boolean }> {
  const answer = await requestJson<unknown>("/review/recent?league=1", jsonInit("GET", undefined, getToken()));
  const ofServer = answer.ok ? recentReviewsWithLeagueSchema.safeParse(answer.data) : undefined;
  const games: RecentGame[] = [
    ...listSpReviews(account).map(({ matchId, ...game }) => ({ ...game, source: { from: "browser", matchId, account } as const })),
    ...(ofServer?.data?.games ?? []).map(({ matchId, ...game }) => ({ ...game, source: { from: "server", matchId } as const })),
    ...(ofServer?.data?.league ?? []).map(({ day, ...game }) => ({ ...game, source: { from: "league", matchId: `league:${day}:${account}`, day } as const }))
  ];
  return {
    games: games.sort((one, other) => other.finishedAt - one.finishedAt).slice(0, RECENT_REVIEWS),
    complete: ofServer?.success === true
  };
}
