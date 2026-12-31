import { league, type PublicKey } from "@domino-poker/shared";
import type { z } from "zod";

import { jsonInit, requestJson } from "../auth/authApi";
import { inTime } from "../daily/inTime";
import type { Locale } from "../i18n";
import type { leagueTexts, LeagueTexts } from "../league/texts";

/**
 * What is said of the league outside its own window: on a player's card, and with the result of an online game. An answer
 * is given on together with its words, so that who has it can show it.
 */

/** Once they have come they are kept. All their languages are not in the page's first load. */
let known: typeof leagueTexts | null = null;

/** Null until an answer has come from here. */
export const leagueWords = (locale: Locale): LeagueTexts | null => known?.(locale) ?? null;

/** Somebody's standing and rating; undefined: it did not come. Without a token a guest asks, and is told what everybody is. */
export const fetchLeagueOf = (key: PublicKey, token: string | undefined): Promise<league.LeaguePlayerCard | undefined> => ask(`/league/player/${key}`, league.leaguePlayerSchema, token);

/** How an online game has moved the rating of the account; null: it has not, or that did not come. */
export async function fetchRatingMove(match: string, token: string): Promise<league.RatingMove | null> {
  const answer = await ask(`/league/rating?match=${encodeURIComponent(match)}`, league.gameRatingSchema, token);
  return answer?.rating ?? null;
}

async function ask<Said extends object>(path: string, schema: z.ZodType<Said>, token: string | undefined): Promise<Said | undefined> {
  const answer = await requestJson<unknown>(path, inTime(jsonInit("GET", undefined, token)));
  const said = answer.ok ? schema.safeParse(answer.data).data : undefined;
  if (said === undefined || Object.values(said).every((part) => part === null)) return said;
  try {
    known ??= (await import("../league/texts")).leagueTexts;
    return said;
  } catch {
    // Without a connection there are no words for it either.
    return undefined;
  }
}
