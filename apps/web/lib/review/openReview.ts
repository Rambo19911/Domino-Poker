import { hasMatchReview, matchReviewSchema, RECENT_REVIEWS, recentReviewsSchema, type MatchReview, type ReviewSummary } from "@domino-poker/shared";

import { jsonInit, requestJson } from "../auth/authApi";
import { apiFetchOwned } from "../store/storeApi";
import { listSpReviews, readSpReview } from "./spReviews";

/** Where a finished game to look at is. `example`: no game of the player's, only the one that shows what a review is. */
export type ReviewSource =
  | { readonly from: "example" }
  | { readonly from: "table"; readonly review: MatchReview }
  | KeptGame;

/** `browser`: a game against the computer, of `account` or of somebody without one. `server`: a multiplayer game. */
type KeptGame =
  | { readonly from: "browser"; readonly matchId: string; readonly account: string | null }
  | { readonly from: "server"; readonly matchId: string };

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
  if (source.from === "server") return fetchReview(source.matchId, token);
  const review = readSpReview(source.matchId, source.account);
  return review === null ? { kind: "gone" } : { kind: "game", review };
}

async function ownedNow(token: string | undefined): Promise<readonly string[] | null> {
  if (token === undefined) return [];
  const answer = await apiFetchOwned(token);
  return answer.ok ? answer.data.owned : null;
}

async function fetchReview(matchId: string, token: string | undefined): Promise<OpenedReview> {
  const answer = await requestJson<unknown>(`/review/${encodeURIComponent(matchId)}`, jsonInit("GET", undefined, token));
  if (!answer.ok) return { kind: answer.status === 404 ? "gone" : "failed" };
  const review = matchReviewSchema.safeParse(answer.data);
  return review.success ? { kind: "game", review: review.data } : { kind: "failed" };
}

export interface RecentGame extends Omit<ReviewSummary, "matchId"> {
  readonly source: KeptGame;
}

/** The latest games of an account, those against the computer and those with others. `complete`: false when the server's did not come. */
export async function recentGames(account: string, getToken: () => string | undefined): Promise<{ readonly games: readonly RecentGame[]; readonly complete: boolean }> {
  const answer = await requestJson<unknown>("/review/recent", jsonInit("GET", undefined, getToken()));
  const withOthers = answer.ok ? recentReviewsSchema.safeParse(answer.data) : undefined;
  const games: RecentGame[] = [
    ...listSpReviews(account).map(({ matchId, ...game }) => ({ ...game, source: { from: "browser", matchId, account } as const })),
    ...(withOthers?.data?.games ?? []).map(({ matchId, ...game }) => ({ ...game, source: { from: "server", matchId } as const }))
  ];
  return {
    games: games.sort((one, other) => other.finishedAt - one.finishedAt).slice(0, RECENT_REVIEWS),
    complete: withOthers?.success === true
  };
}
