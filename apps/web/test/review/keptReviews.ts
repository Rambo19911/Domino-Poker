import { listSpReviews, readSpReview, type SpReview } from "../../lib/review/spReviews";

/** Every game the browser keeps that opens, whole. */
export function readSpReviews(account: string | null = null): SpReview[] {
  return listSpReviews(account).flatMap(({ matchId, finishedAt, placement }) => {
    const review = readSpReview(matchId, account);
    return review === null ? [] : [{ finishedAt, placement, review }];
  });
}
