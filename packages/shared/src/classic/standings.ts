/**
 * Classic Domino's leaderboard and a person's Classic statistics over HTTP
 * (design 02, `classicRoutes.ts`; J21), kept apart from MP's `user_stats` and
 * its leaderboard. The server builds these bodies and the client parses them
 * with the same schemas; a field a schema does not name is dropped, so an
 * account id can never reach a client through them.
 *
 * The leaderboard counts rated games only: a match of four distinct registered
 * accounts (decision 6, J21), won by the one in 1st place who did not leave. A
 * person is on it after `CLASSIC_LEADERBOARD_MIN_GAMES` such games.
 *
 * The statistics count every Classic game the account sat down to, rated or
 * not; `rated` says how many of them were rated, so the client can say how far
 * the person is from the leaderboard.
 */
import { z } from "zod";

import { publicKeySchema } from "../avatarCatalog.js";
import { listLookSchema } from "../loadout.js";

/** J21: rated games before a person is on the leaderboard (as MP's `LEADERBOARD_MIN_GAMES`). */
export const CLASSIC_LEADERBOARD_MIN_GAMES = 10;
/** The most rows one leaderboard request returns, and how many it returns without `limit` (as MP's `LEADERBOARD_SIZE`). */
export const CLASSIC_LEADERBOARD_MAX = 100;

const count = z.number().int().min(0);
/** Wins over games, 0..1; 0 when there are no games. */
const winRate = z.number().min(0).max(1);

export const classicLeaderboardEntrySchema = z
  .object({
    /** 1-based place; two people never share one. */
    rank: z.number().int().min(1),
    /** `null` only from a server from before keys were told. */
    publicKey: publicKeySchema.nullable().catch(null),
    displayName: z.string().min(1),
    /** As `publicAvatarKey` makes it, as a Classic seat shows it. */
    avatar: z.string().min(1),
    /** What the person wears; missing when it could not be read. */
    loadout: listLookSchema.optional().catch(undefined),
    /** Rated games. */
    games: count.min(CLASSIC_LEADERBOARD_MIN_GAMES),
    /** Rated wins. */
    wins: count,
    winRate
  })
  .refine((entry) => entry.wins <= entry.games, { message: "more wins than games" });

export const classicLeaderboardSchema = z.array(classicLeaderboardEntrySchema).max(CLASSIC_LEADERBOARD_MAX);

export type ClassicLeaderboardEntry = z.infer<typeof classicLeaderboardEntrySchema>;

export const classicStatsSchema = z
  .object({
    /** Every game sat down to, a game left too. */
    games: count,
    /** Games finished in 1st place (`places[0]`). */
    wins: count,
    winRate,
    /** Points scored in the games finished; a game left adds none. */
    points: count,
    roundsWon: count,
    /** Games finished 1st, 2nd, 3rd, 4th. A game left has no place, so these add up to `games` less the games left. */
    places: z.tuple([count, count, count, count]),
    /** The games that count for the leaderboard, and the wins among them. */
    rated: z.object({ games: count, wins: count })
  })
  .refine((stats) => stats.wins <= stats.games, { message: "more wins than games" })
  .refine((stats) => stats.places.reduce((sum, games) => sum + games, 0) <= stats.games, { message: "more places than games" })
  .refine((stats) => stats.rated.games <= stats.games && stats.rated.wins <= stats.rated.games, { message: "more rated than played" });

export type ClassicStats = z.infer<typeof classicStatsSchema>;
