import { z } from "zod";

import { publicKeySchema } from "../avatarCatalog.js";
import { WALLET_LIMIT } from "../economy.js";
import { TEAM_CONFIG } from "./config.js";

/**
 * `/teams`: what an account does in its team, and to be in one. All with a bearer token, which alone says who does it.
 * `teamId` is the team the page showed when the button was pressed: a press that comes late does nothing to another one.
 * Other people are named by their public key.
 *
 *   POST /teams/create                `foundTeamSchema`          `foundedTeamSchema`
 *   POST /teams/apply                 `teamCommandSchema`        `teamDeedSchema`
 *   POST /teams/apply/cancel          `teamCommandSchema`        `teamDeedSchema`
 *   POST /teams/apply/read            `teamCommandSchema`        `readRefusalSchema`; the player knows now that this team refused them
 *   POST /teams/applications/answer   `answerApplicationSchema`  `teamDeedSchema`
 *   POST /teams/leave                 `teamCommandSchema`        `leftTeamSchema`
 *   POST /teams/keep                  `teamCommandSchema`        `teamDeedSchema`; saves a team that is disbanded
 *   POST /teams/disband               `disbandTeamSchema`        `teamDeedSchema`
 *   POST /teams/leader                `teamMemberSchema`         `teamDeedSchema`; the member leads from now on
 *   POST /teams/remove                `removeMemberSchema`       `removedMemberSchema`
 *   POST /teams/deposit               `depositCoinsSchema`       `depositedCoinsSchema`
 *   POST /teams/request               `requestCoinsSchema`       `requestedCoinsSchema`
 *   POST /teams/request/cancel        `coinRequestSchema`        `teamDeedSchema`
 *   POST /teams/decline               `declineRequestSchema`     `teamDeedSchema`
 *   POST /teams/grant                 `grantRequestsSchema`      `teamDeedSchema`
 *   POST /teams/give                  `giveCoinsSchema`          `teamDeedSchema`
 *
 * What is refused comes as `teamRefusedSchema`, with 409; `switched_off` with 503. Besides `{ error }` can be 429
 * `rate_limited`, 401 `unauthorized`, 400 `invalid_input`.
 */

/** An id the server has given out: of a team, or of a request for coins. */
const givenId = z.string().regex(/^[\w-]{1,64}$/u);

/** Made by the page for one press of the button, and sent again with it when no answer came: one press does it once. */
const pressId = z.uuid().toLowerCase();

const amount = z.int().min(1).max(WALLET_LIMIT);

/** Why, for others to read. Counted as a player counts characters; the sign "\0" can not be stored. */
const reason = z
  .string()
  .trim()
  .refine((text) => [...text].length <= TEAM_CONFIG.reasonLength && !text.includes("\0"));

export const teamCommandSchema = z.strictObject({ teamId: givenId });
export const teamMemberSchema = teamCommandSchema.extend({ player: publicKeySchema });

export const foundTeamSchema = z.strictObject({
  pressId,
  /** Both as they were typed: why one can not be used is a refusal with a reason of its own. */
  name: z.string(),
  tag: z.string(),
  /** The form of its code alone: shield, pattern, figure, two colours and frame. */
  crest: z.string().regex(/^\d{1,2}(-\d{1,2}){5}-v1$/u)
});
export const answerApplicationSchema = teamMemberSchema.extend({ accept: z.boolean() });
export const removeMemberSchema = teamMemberSchema.extend({ reason: reason.optional() });
/** `on`: false takes it back. */
export const disbandTeamSchema = teamCommandSchema.extend({ on: z.boolean() });

export const depositCoinsSchema = teamCommandSchema.extend({ pressId, amount });
export const requestCoinsSchema = depositCoinsSchema.extend({ reason });
export const coinRequestSchema = teamCommandSchema.extend({ requestId: givenId });
export const declineRequestSchema = coinRequestSchema.extend({ reason: reason.optional() });
/** All of them or none. A member has no more than one request that waits. */
export const grantRequestsSchema = teamCommandSchema.extend({
  items: z.array(z.strictObject({ requestId: givenId, amount })).min(1).max(TEAM_CONFIG.maxMembers)
});
/** `player`: a member, the leader too; `null`: each of them gets `amount`. */
export const giveCoinsSchema = depositCoinsSchema.extend({ player: publicKeySchema.nullable() });

/** False: it was so already, or this press had done it before. */
const isNew = z.boolean();
/** What the player has now. */
const balance = z.int();

export const teamDeedSchema = z.object({ isNew });
export const foundedTeamSchema = z.object({ teamId: z.string(), balance, isNew });
/** `closed`: nobody is in the team any more, and it is gone with what was in its bank. */
export const leftTeamSchema = z.object({ closed: z.boolean() });
/** Also where there was nothing to read. */
export const readRefusalSchema = z.object({ read: z.literal(true) });
/** `share`: what the member was paid from the bank. */
export const removedMemberSchema = z.object({ share: z.int().nonnegative() });
export const depositedCoinsSchema = z.object({ balance, isNew });
export const requestedCoinsSchema = z.object({ requestId: z.string(), isNew });

/** Why nothing was done, where the word says it all. */
export const TEAM_REFUSALS = [
  /** What this is about is not there (any more): the team, the application, the request or the account. */
  "gone",
  "not_member",
  "not_leader",
  /** Founding: the name and the tag, as they are or because of another team. */
  "name_too_short",
  "name_too_long",
  "name_sign",
  "name_two_alphabets",
  "name_not_allowed",
  "name_taken",
  "tag_too_short",
  "tag_too_long",
  "tag_sign",
  "tag_two_alphabets",
  "tag_not_allowed",
  "tag_taken",
  /** In a team already. */
  "in_team",
  /** Left another team less than `rejoinDays` ago. */
  "waits",
  "full",
  /** The leader can not remove themself: they leave. */
  "yourself",
  /** Who is away can not lead while somebody else is here. */
  "away",
  /** The day on which the disbanded team closes has come. */
  "too_late",
  "not_disbanding",
  /** Who disbanded the team can not save it. */
  "not_yours",
  "insufficient_coins",
  "insufficient_bank",
  /** A member has saved the team: its bank gives nothing out before the day on which it would have closed. */
  "payouts_wait",
  "more_than_asked",
  /** The member has a request that waits. */
  "one_request",
  /** There is none, where the leader has to know. */
  "invalid_reason",
  /** Teams, or what this would pay out of a bank. Which of them, `/switches` tells. */
  "switched_off"
] as const;
export type TeamRefusal = (typeof TEAM_REFUSALS)[number];

/** `done` is never more than `needed`. */
const progress = z.object({ done: z.int().nonnegative(), needed: z.int().positive() });

export const teamRefusedSchema = z.discriminatedUnion("error", [
  /** How far the account is with what it needs before it can put coins into a bank: days since it registered, and games. */
  z.object({ error: z.literal("not_ready"), notReady: z.object({ days: progress, games: progress }) }),
  /** Nobody got anything: this member's purse has room for `room` coins at most. */
  z.object({ error: z.literal("wallet_full"), walletFull: z.object({ name: z.string(), room: z.int().nonnegative() }) }),
  z.object({ error: z.enum(TEAM_REFUSALS) })
]);
export type TeamRefused = z.infer<typeof teamRefusedSchema>;
