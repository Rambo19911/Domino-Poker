import { z } from "zod";

import { publicKeySchema } from "./avatarCatalog.js";
import { listLookSchema } from "./loadout.js";
import { moment } from "./social/reading.js";

/** The numbers of the Analyst's weekly ranking. */
export const ANALYST_CONFIG = {
  /** Fewer judged rounds in a week have no place in the table. */
  leastRounds: 35,
  /** So many rounds as everybody plays them on average are added to one's own, so that a short lucky week does not win. */
  pullRounds: 20,
  /** From so many judged rounds of everybody on, a week has an average of its own. Before that it takes the one of the week before, if that had as many. */
  meanRounds: 200,
  /** The average while neither week had rounds enough: points lost a round. */
  firstMean: 8,
  /** Until so many people have a place this week, the table opens on last week. */
  openFrom: 3,
  /** So many of last week are honoured. */
  winners: 3
} as const;

const rowSchema = z.object({
  place: z.int().min(1),
  publicKey: publicKeySchema,
  username: z.string(),
  /** As `publicAvatarKey` makes it. */
  avatar: z.string(),
  /** What the player wears; missing when it could not be read. */
  loadout: listLookSchema.optional().catch(undefined),
  /** Judged rounds in the week. */
  rounds: z.int().min(1),
  /** Points lost a round, drawn towards everybody's average as `pullRounds` says. Fewer are better. Not rounded. */
  score: z.number().nonnegative()
});
export type AnalystWeekRow = z.infer<typeof rowSchema>;

/**
 * The answer to `GET /review/week`, for everybody, guests too. `?of=this` and `?of=last` ask for one of the two weeks that can
 * be read; without it the server chooses the one the table opens on. A server from before the ranking answers 401 or 404.
 *
 * The server sends its answer through this, so a field that is not named here never leaves it.
 */
export const analystWeekSchema = z.object({
  /** Which week this is. All below but `winners` is of it. */
  shown: z.enum(["this", "last"]),
  /** The day of its Monday, as `league.weekOf` names it. */
  week: z.string().regex(/^\d{8}$/u),
  /** The midnight at which it is over, UTC. */
  endsAt: moment,
  serverNow: moment,
  /** Nothing moves in it any more. Last week is so from Tuesday: on Monday its last games are still looked over. */
  isFinal: z.boolean(),
  /** The Analyst is switched off, so nothing new comes into a week that is not final. */
  isPaused: z.boolean(),
  /** As in `ANALYST_CONFIG`, of the server that answers. */
  leastRounds: z.int().min(1),
  top: z.array(rowSchema),
  /** The first three of last week, whichever week is shown. Empty until last week is final. */
  winners: z.array(rowSchema),
  /** The one who asks; `null` for a guest. `short`: too few rounds for a place, or none. */
  me: z.discriminatedUnion("status", [z.object({ status: z.literal("listed"), row: rowSchema }), z.object({ status: z.literal("short"), rounds: z.int().nonnegative() })]).nullable()
});
export type AnalystWeek = z.infer<typeof analystWeekSchema>;
export type AnalystWeekShown = AnalystWeek["shown"];
