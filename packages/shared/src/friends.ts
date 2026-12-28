import { z } from "zod";

import { publicKeySchema } from "./avatarCatalog.js";
import { codeSchema } from "./clientMessages.js";
import { personSchema } from "./social/people.js";

/** The numbers of friends and invitations that are not coins; those are `INVITE_COINS`. */
export const FRIENDS_CONFIG = {
  maxFriends: 100,
  /** The browser remembers for so long whose link somebody came by. */
  inviteDays: 30,
  /** An account can name who invited it only while it is younger than this. */
  claimHours: 24,
  /** An invited friend has played enough after so many finished games on so many UTC days. */
  inviteGames: 5,
  inviteDaysPlayed: 3,
  /** The inviter is paid for so many friends in so many days; the next one waits for a free place. */
  paidFriends: 10,
  paidDays: 30,
  /** With so many invited friends who have played enough the inviter gets a title, a frame and a trophy. */
  hostSteps: { title: 3, frame: 10, trophy: 25 },
  /** Somebody can call the same friend to a table once in this time, and the call stands on the friend's screen for no longer. */
  callSeconds: 30
} as const;

/**
 * `/friends`: what a player with an account asks and does about friends. All with a bearer token but for
 * `/friends/invite`, which a guest may ask too. People are named by their public key, in every direction.
 *
 *   GET  /friends                 `friendListsSchema`
 *   GET  /friends/invited         `invitedFriendsSchema`; costs the server more than the others
 *   GET  /friends/find?name=      `foundPlayerSchema`: the whole name, in whatever case it is written
 *   GET  /friends/invite/<code>   `foundPlayerSchema`: whose link this is
 *   POST /friends/ask, /remove, /block, /unblock   `friendCommandSchema`   `friendDeedSchema`
 *   POST /friends/answer                           `friendAnswerSchema`    `friendDeedSchema`
 *   POST /friends/claim                            `friendClaimSchema`     `claimedFriendSchema`
 *   POST /friends/call                             `friendCallSchema`      `calledFriendSchema`
 *
 * What is refused comes as `{ error }`: 409 with one of `FRIEND_REFUSALS`, `CLAIM_REFUSALS` or `CALL_REFUSALS`, 429
 * `rate_limited`, 401 `unauthorized`, 400 `invalid_input`. Every page of both accounts hears of a deed by `SOCIAL_FRIEND`,
 * and every page of who is called hears that by `SOCIAL_CALL`.
 */

export const INVITE_CODE_LENGTH = 6;
/** The code of a player's own link. */
export const inviteCodeSchema = codeSchema(INVITE_CODE_LENGTH);

const people = z.array(personSchema);

/** Everybody the player has to do with, each list in the order they came, and the code of the player's own link. */
export const friendListsSchema = z.object({
  friends: people,
  /** Whom the player has asked and who has not answered. */
  asked: people,
  /** Who has asked the player and waits. */
  asking: people,
  blocked: people,
  code: z.string()
});
export type FriendLists = z.infer<typeof friendListsSchema>;

/** How far somebody who came by a link is with what the bonus asks for. */
export const inviteMarksSchema = z.object({
  /** Finished games and the days with one, up to what is asked for: `inviteGames` and `inviteDaysPlayed`. */
  games: z.int().nonnegative(),
  days: z.int().nonnegative(),
  /** Whether one of the games was at an online table. */
  online: z.boolean()
});
export type InviteMarks = z.infer<typeof inviteMarksSchema>;

export const invitedFriendsSchema = z.object({
  /** Who came by the player's link, the first first. Whose account is gone is not among them. */
  invited: z.array(
    inviteMarksSchema.extend({
      player: personSchema,
      /** `plays`: not done yet. `waits`: done, and the player is paid when there is a free place. */
      state: z.enum(["plays", "waits", "paid"])
    })
  ),
  /** How many friends have played enough, whose account is gone too: `hostSteps` counts these. */
  played: z.int().nonnegative(),
  /** The player's own marks, if they came by a link themselves and have not played enough yet. */
  own: inviteMarksSchema.nullable()
});
export type InvitedFriends = z.infer<typeof invitedFriendsSchema>;
export type InvitedFriend = InvitedFriends["invited"][number];

/** `null`: nobody. A code that was never given out, one whose account is gone and one of a wrong form all get that. */
export const foundPlayerSchema = z.object({ player: personSchema.nullable() });
export type FoundPlayer = z.infer<typeof foundPlayerSchema>;

export const friendCommandSchema = z.strictObject({ player: publicKeySchema });
export const friendAnswerSchema = friendCommandSchema.extend({ accept: z.boolean() });
export const friendClaimSchema = z.strictObject({ code: inviteCodeSchema });
/** `room`: the id of the room of Domino Poker the caller sits in. */
export const friendCallSchema = friendCommandSchema.extend({ room: z.string().min(1).max(64) });

/** What a deed came to. `friends` is also the answer to an ask of somebody who had asked first. */
export const FRIEND_DEEDS = ["asked", "friends", "declined", "removed", "blocked", "unblocked"] as const;
export type FriendDeedDone = (typeof FRIEND_DEEDS)[number];
export const friendDeedSchema = z.object({ answer: z.enum(FRIEND_DEEDS) });

/**
 * Why nothing was done. Whoever is blocked is never told: they are answered as by somebody who does not answer.
 * `gone`: the account, or the ask, friendship or block this was about, is not there (any more).
 */
export const FRIEND_REFUSALS = ["already_friends", "you_blocked", "own_full", "their_full", "yourself", "gone"] as const;
export type FriendRefusal = (typeof FRIEND_REFUSALS)[number];

/** `friends`: whether the two are friends now. If not, a list is full or one has blocked the other; which, is not told. */
export const claimedFriendSchema = z.object({ player: personSchema, friends: z.boolean() });
export type ClaimedFriend = z.infer<typeof claimedFriendSchema>;

/** `already`: the account has said by whose link it came. `too_late`: it is no new account, or it is older than the link. */
export const CLAIM_REFUSALS = ["already", "too_late", "yourself", "gone"] as const;
export type ClaimRefusal = (typeof CLAIM_REFUSALS)[number];

/** Called again to the same table within `callSeconds`, a friend is not disturbed again, and the answer is the same. */
export const calledFriendSchema = z.object({ answer: z.literal("called") });

/**
 * `offline`: no page of theirs hears it. So is answered of who is no friend too, whatever the reason: a block is not told.
 * `table_gone`: the caller does not sit in that room, or it waits for nobody (any more). `later`: an update comes.
 */
export const CALL_REFUSALS = ["offline", "table_gone", "later"] as const;
export type CallRefusal = (typeof CALL_REFUSALS)[number];
