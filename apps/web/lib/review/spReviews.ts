import { matchReviewSchema, RECENT_REVIEWS, reviewSummarySchema, type MatchReview } from "@domino-poker/shared";
import { z } from "zod";

import { readLocalStorage, writeLocalStorage } from "../safeStorage";
import { packedReviewSchema, packReview, unpackReview } from "./packedReview";

/** The last finished games against the computer: they never reach the server, so the browser keeps them. */
const STORAGE_KEY = "domino-poker-sp-reviews";

/** Goes up when what is written means something else: what another version wrote is not read. */
const VERSION = 1;

const resultSchema = reviewSummarySchema.pick({ finishedAt: true, placement: true });
const storedSchema = z.strictObject({ version: z.literal(VERSION), games: z.array(z.unknown()) });
const storedGameSchema = z.strictObject({ ...resultSchema.shape, packed: packedReviewSchema });
type StoredGame = z.infer<typeof storedGameSchema>;

export interface SpReview extends z.infer<typeof resultSchema> {
  readonly review: MatchReview;
}

/** The latest first. Whatever cannot be read is left out. */
export function readSpReviews(): readonly SpReview[] {
  return storedGames().flatMap(({ packed, ...result }) => {
    const review = reviewOf(packed);
    return review === null ? [] : [{ ...result, review }];
  });
}

/** Keeps the game before the earlier ones. A full storage keeps fewer of them, and none if there is no room for even this one. */
export function keepSpReview({ review, ...result }: SpReview): void {
  // The earlier ones stay packed: a game has just ended, and there is no time to play them all again.
  const games = [{ ...result, packed: packReview(review) }, ...storedGames()].slice(0, RECENT_REVIEWS);
  while (games.length > 0 && !writeLocalStorage(STORAGE_KEY, JSON.stringify({ version: VERSION, games }))) games.pop();
}

function storedGames(): readonly StoredGame[] {
  const stored = storedSchema.safeParse(parseJson(readLocalStorage(STORAGE_KEY)));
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
