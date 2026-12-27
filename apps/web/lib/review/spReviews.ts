import { matchReviewSchema, RECENT_REVIEWS, reviewSummarySchema, type MatchReview, type ReviewSummary } from "@domino-poker/shared";
import { z } from "zod";

import { readLocalStorage, writeLocalStorage } from "../safeStorage";
import { packedReviewSchema, packReview, unpackReview } from "./packedReview";

/** The last finished games against the computer: they never reach the server, so the browser keeps them. */
export const SP_REVIEWS_KEY = "domino-poker-sp-reviews";

/** Goes up when what is written means something else: what another version wrote is not read. */
const VERSION = 1;

const resultSchema = reviewSummarySchema.pick({ finishedAt: true, placement: true });
const storedSchema = z.strictObject({ version: z.literal(VERSION), games: z.array(z.unknown()) });
const storedGameSchema = z.strictObject({
  ...resultSchema.shape,
  /** Public key of the account that played it. `null` or missing: somebody without one. */
  account: z.string().nullable().optional(),
  packed: packedReviewSchema
});
type StoredGame = z.infer<typeof storedGameSchema>;

export interface SpReview extends z.infer<typeof resultSchema> {
  readonly review: MatchReview;
}

/** The games of `account`, or with `null` of whoever plays here without one, the latest first. None of them is opened. */
export function listSpReviews(account: string | null): readonly ReviewSummary[] {
  return gamesOf(account).map(({ finishedAt, placement, packed }) => ({ matchId: packed.matchId, finishedAt, placement, rounds: packed.rounds.length }));
}

/** One game of `account`, whole; `null` when it is not there or cannot be read. */
export function readSpReview(matchId: string, account: string | null): MatchReview | null {
  const game = gamesOf(account).find(({ packed }) => packed.matchId === matchId);
  return game === undefined ? null : reviewOf(game.packed);
}

/** Keeps the game before the earlier ones. A full storage keeps fewer of them, and none if there is no room for even this one. */
export function keepSpReview({ review, ...result }: SpReview, account: string | null = null): void {
  // The earlier ones stay packed: a game has just ended, and there is no time to play them all again.
  const games = [{ ...result, account, packed: packReview(review) }, ...storedGames()].slice(0, RECENT_REVIEWS);
  while (games.length > 0 && !writeLocalStorage(SP_REVIEWS_KEY, JSON.stringify({ version: VERSION, games }))) games.pop();
}

const gamesOf = (account: string | null): readonly StoredGame[] => storedGames().filter((game) => (game.account ?? null) === account);

function storedGames(): readonly StoredGame[] {
  const stored = storedSchema.safeParse(parseJson(readLocalStorage(SP_REVIEWS_KEY)));
  if (!stored.success) return [];
  return stored.data.games.flatMap((one) => {
    const game = storedGameSchema.safeParse(one);
    return game.success ? [game.data] : [];
  });
}

function reviewOf(packed: StoredGame["packed"]): MatchReview | null {
  try {
    return matchReviewSchema.parse(unpackReview(packed));
  } catch {
    return null;
  }
}

function parseJson(text: string | null): unknown {
  try {
    return JSON.parse(text ?? "null");
  } catch {
    return null;
  }
}
