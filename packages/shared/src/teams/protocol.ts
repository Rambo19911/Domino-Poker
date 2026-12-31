import { z } from "zod";

import { publicKeySchema } from "../avatarCatalog.js";
import { CRYSTAL_LEVELS, WALLET_LIMIT } from "../economy.js";
import { listLookSchema } from "../loadout.js";
import { personSchema } from "../social/people.js";
import { moment, readable, readUpTo } from "../social/reading.js";
import { teamLineSchema } from "../social/teamLine.js";
import { TEAM_CONFIG } from "./config.js";
import { parseCrest } from "./crest.js";

/**
 * `/teams`: what an account does in its team, and to be in one, and what it reads of teams. All with a bearer token, which
 * alone says who asks; only a leader's link, the table and the picture of a crest are open to a guest too. `teamId` is the
 * team the page showed when the button was pressed: a press that comes late does nothing to another one. Other people are
 * named by their public key.
 *
 *   GET  /teams/mine                                           `myTeamSchema`; all the page of Teams opens with
 *   GET  /teams/history?before=<at>                            `teamHistorySchema`; without `before` the newest rows
 *   GET  /teams/list                                           `teamListSchema`; the teams one can join
 *   GET  /teams/by-invite/<code>                               `teamBehindLinkSchema`; whose link this is
 *   GET  /teams/chat                                           `teamChatSchema`; all of it that is kept
 *   GET  /teams/table                                          `teamTableSchema`
 *   GET  /teams/free?name=&tag=                                `freeNameSchema`; one of them, or both
 *   GET  /teams/crest/<code>?s=<width>                         the picture, WebP; `CREST_SIZES`. 404: no team has had it
 *
 *   POST /teams/create                `foundTeamSchema`          `foundedTeamSchema`
 *   POST /teams/apply                 `teamCommandSchema`        `teamDeedSchema`
 *   POST /teams/apply/cancel          `teamCommandSchema`        `teamDeedSchema`
 *   POST /teams/apply/read            `teamCommandSchema`        `readSchema`; the player knows now that this team refused them
 *   POST /teams/seen                  `sawSchema`                `readSchema`; the player knows now how it ended with their last team, what the crystal paid, or how far it has grown
 *   POST /teams/applications/answer   `answerApplicationSchema`  `teamDeedSchema`
 *   POST /teams/leave                 `teamCommandSchema`        `leftTeamSchema`
 *   POST /teams/keep                  `teamCommandSchema`        `teamDeedSchema`; saves a team that is disbanded
 *   POST /teams/disband               `disbandTeamSchema`        `teamDeedSchema`
 *   POST /teams/leader                `teamMemberSchema`         `teamDeedSchema`; the member leads from now on
 *   POST /teams/remove                `removeMemberSchema`       `removedMemberSchema`
 *   POST /teams/deposit               `depositCoinsSchema`       `depositedCoinsSchema`
 *   POST /teams/invest                `depositCoinsSchema`       `investedCoinsSchema`; into the crystal, for good
 *   POST /teams/request               `requestCoinsSchema`       `requestedCoinsSchema`
 *   POST /teams/request/cancel        `coinRequestSchema`        `teamDeedSchema`
 *   POST /teams/decline               `declineRequestSchema`     `teamDeedSchema`
 *   POST /teams/grant                 `grantRequestsSchema`      `teamDeedSchema`
 *   POST /teams/give                  `giveCoinsSchema`          `teamDeedSchema`
 *   POST /teams/chat                  `sayInTeamSchema`          `saidInTeamSchema`
 *   POST /teams/chat/read             `readTeamChatSchema`       `teamChatReadSchema`
 *   POST /teams/chat/translate        `translateTeamLineSchema`  `translatedTeamLineSchema`; refused with words of its own
 *
 * What is refused comes as `teamRefusedSchema`, with 409; `switched_off` with 503. Besides `{ error }` can be 429
 * `rate_limited`, 401 `unauthorized`, 400 `invalid_input`.
 */

/** An id the server has given out: of a team, or of a request for coins. */
const givenId = z.string().regex(/^[\w-]{1,64}$/u);

/** Made by the page for one press of the button, and sent again with it when no answer came: one press does it once. */
const pressId = z.uuid().toLowerCase();

const amount = z.int().min(1).max(WALLET_LIMIT);

/** What a player writes for others to read. Counted as a player counts characters; the sign "\0" can not be stored. */
const words = (longest: number) =>
  z
    .string()
    .trim()
    .refine((text) => [...text].length <= longest && !text.includes("\0"));
/** Why. */
const reason = words(TEAM_CONFIG.reasonLength);

export const teamCommandSchema = z.strictObject({ teamId: givenId });
export const teamMemberSchema = teamCommandSchema.extend({ player: publicKeySchema });

export const foundTeamSchema = z.strictObject({
  pressId,
  /** Both as they were typed: why one can not be used is a refusal with a reason of its own. */
  name: z.string(),
  tag: z.string(),
  /** The code of a crest that can be put together (`crestCode`). */
  crest: z.string().refine((code) => parseCrest(code) !== undefined)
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

export const sayInTeamSchema = teamCommandSchema.extend({ pressId, text: words(TEAM_CONFIG.messageLength).refine((text) => text !== "") });
/** `seq`: the number of the last line the player has seen. No database keeps a larger one. */
export const readTeamChatSchema = teamCommandSchema.extend({ seq: z.int().min(1).max(2_147_483_647) });

/** A line by its number, never by its words. `targetLanguage`: that of the page. */
export const translateTeamLineSchema = readTeamChatSchema.extend({ targetLanguage: z.string() });

/** `ended`: the `at` of the ending the page showed. Another one that came since stays to be read. */
export const sawEndingSchema = z.strictObject({ ended: z.int() });
/** `day`: that of the income the page showed (`crystal.paid`). What was paid for a later one stays to be seen. */
export const sawIncomeSchema = teamCommandSchema.extend({ day: z.string().regex(/^\d{8}$/u) });
/** `level`: the one the page showed the crystal grow to. */
export const sawLevelSchema = teamCommandSchema.extend({ level: z.int().min(1).max(CRYSTAL_LEVELS.length) });
/** One of the three. */
export const sawSchema = z.union([sawEndingSchema, sawIncomeSchema, sawLevelSchema]);

/** False: it was so already, or this press had done it before. */
const isNew = z.boolean();
/** What the player has now. */
const balance = z.int();

export const teamDeedSchema = z.object({ isNew });
export const foundedTeamSchema = z.object({ teamId: z.string(), balance, isNew });
/** `closed`: nobody is in the team any more, and it is gone with what was in its bank. */
export const leftTeamSchema = z.object({ closed: z.boolean() });
/** Also where there was nothing to read. */
export const readSchema = z.object({ read: z.literal(true) });
/** `share`: what the member was paid from the bank. */
export const removedMemberSchema = z.object({ share: z.int().nonnegative() });
export const depositedCoinsSchema = z.object({ balance, isNew });
/** `amount`: what the crystal took. Less than was offered, if it lacked no more: the rest stayed with the player. */
export const investedCoinsSchema = z.object({ amount: z.int().positive(), balance, isNew });
export const requestedCoinsSchema = z.object({ requestId: z.string(), isNew });

/** The line as everybody reads it. It comes to the player's own pages too, like any other. */
export const saidInTeamSchema = z.object({ line: teamLineSchema, isNew });
/** Up to which line the player has read, on whatever device: it never goes back. */
export const teamChatReadSchema = z.object({ readSeq: readUpTo });
export const translatedTeamLineSchema = z.object({ translatedText: z.string().min(1) });

/** Why no team can be founded with a name or a tag: as it is, or because of another team. */
const NAME_REFUSALS = ["name_too_short", "name_too_long", "name_sign", "name_two_alphabets", "name_not_allowed", "name_taken"] as const;
const TAG_REFUSALS = ["tag_too_short", "tag_too_long", "tag_sign", "tag_two_alphabets", "tag_not_allowed", "tag_taken"] as const;

/** Why nothing was done, where the word says it all. */
export const TEAM_REFUSALS = [
  /** What this is about is not there (any more): the team, the application, the request or the account. */
  "gone",
  "not_member",
  "not_leader",
  ...NAME_REFUSALS,
  ...TAG_REFUSALS,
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
  /** The crystal has the coins for all its levels (`CRYSTAL_PRICE`): it takes no more. */
  "finished",
  /** A member has saved the team: its bank gives nothing out before the day on which it would have closed. */
  "payouts_wait",
  "more_than_asked",
  /** The member has a request that waits. */
  "one_request",
  /** There is none, where the leader has to know. */
  "invalid_reason",
  /** Teams, what this would pay out of a bank, or the crystal. Which of them, `/switches` tells. */
  "switched_off"
] as const;
export type TeamRefusal = (typeof TEAM_REFUSALS)[number];

/** `done` is never more than `needed`. */
const progress = z.object({ done: z.int().nonnegative(), needed: z.int().positive() });
/** How far the account is with what it needs before it can put coins into a bank or a crystal: days since it registered, and games. */
const trust = z.object({ days: progress, games: progress });

export const teamRefusedSchema = z.discriminatedUnion("error", [
  z.object({ error: z.literal("not_ready"), notReady: trust }),
  /** Nobody got anything: this member's purse has room for `room` coins at most. */
  z.object({ error: z.literal("wallet_full"), walletFull: z.object({ name: z.string(), room: z.int().nonnegative() }) }),
  z.object({ error: z.enum(TEAM_REFUSALS) })
]);
export type TeamRefused = z.infer<typeof teamRefusedSchema>;

/** What everybody may know of a team. `crest`: the code of its design. */
const teamFaceSchema = z.object({ teamId: z.string(), name: z.string(), tag: z.string(), crest: z.string(), level: z.int().nonnegative() });
/** So many are in it. */
const memberCount = z.int().positive();

/** A team as somebody sees it who is not in it. Nothing here tells of its bank or, but for its leader, of who is in it. */
export const teamToJoinSchema = teamFaceSchema.extend({
  members: memberCount,
  /** False: nobody in it has been here for `awayDays`. No such team is in the list. */
  isAwake: z.boolean(),
  /** Who answers those who ask to be let in, and when they were last here, if that is known. `null`: the account is gone. */
  leader: z.object({ name: z.string(), seenAt: moment.nullable() }).nullable(),
  /** The player left another team, and can ask this one only from then on. `null`: that is no hindrance; a guest is told so too. */
  applyFrom: moment.nullable()
});
export type TeamToJoin = z.infer<typeof teamToJoinSchema>;

export const teamListSchema = z.object({
  teams: z.array(teamToJoinSchema),
  /** Whether there is a team at all: if not, nobody has founded one yet; else all of an empty list are full or asleep. */
  isAnyTeam: z.boolean(),
  /** When the days are over that the player waits before another team; to the one they left they can go back before. `null`: they do not wait. */
  joinAnotherFrom: moment.nullable()
});
export type TeamList = z.infer<typeof teamListSchema>;

/** `null`: no team. A code that was never given out, that of a closed team and one of a wrong form all get that. */
export const teamBehindLinkSchema = z.object({ team: teamToJoinSchema.nullable() });
export type TeamBehindLink = z.infer<typeof teamBehindLinkSchema>;

/** The place a team had in the table on Monday, from 1: it lasts for the week. `null`: it was not in it. */
const mondaysRank = z.int().positive().nullable();

/** A row of the table. `members`: those of now. */
const ratedTeamSchema = teamFaceSchema.extend({ members: memberCount, rating: z.int(), rank: mondaysRank });

/**
 * The best teams, the first first: those that had `rankedMembers` at least on Monday 00:00 UTC, and in which somebody was here
 * lately. `rating`: the average of the personal ratings of who was in it then, as they are now.
 */
export const teamTableSchema = z.object({
  teams: z.array(ratedTeamSchema),
  /** The team of who reads, wherever it stands. `place`: its place now, from 1; that and `rating` are `null` for a team that is not in the table. */
  own: ratedTeamSchema.extend({ rating: z.int().nullable(), place: z.int().positive().nullable() }).nullable()
});
export type TeamTable = z.infer<typeof teamTableSchema>;

/** Whether a team could be founded with it now, or the word with which founding would refuse it. What was not asked is not answered. */
export const freeNameSchema = z.object({ name: z.enum(["free", ...NAME_REFUSALS]).optional(), tag: z.enum(["free", ...TAG_REFUSALS]).optional() });
export type FreeName = z.infer<typeof freeNameSchema>;

const share = z.int().nonnegative();
/** `team`: its name. */
const ending = { team: z.string(), at: moment };

/** How it ended with a team without the player doing it. */
const endingSchema = z.discriminatedUnion("how", [
  /** `share`: what they were paid from the bank. `reason`: what the leader wrote for them, if anything. */
  z.object({ ...ending, how: z.literal("removed"), share, reason: z.string().nullable() }),
  /** The team was disbanded, and its day came. */
  z.object({ ...ending, how: z.literal("closed"), share }),
  /** They had disbanded the team, and a member saved it: it goes on without them. */
  z.object({ ...ending, how: z.literal("saved") })
]);

const withoutTeamSchema = z.object({
  role: z.literal("none"),
  /** On every device, until one of them says that it was read (`/teams/seen`). */
  ended: endingSchema.nullable(),
  /** The teams the player has asked, whose answer they wait for. Some may be full or asleep by now. */
  applied: z.array(teamToJoinSchema),
  /** Those that did not let them in, until that was read (`/teams/apply/read`). */
  refusedBy: z.array(teamFaceSchema.pick({ teamId: true, name: true }))
});

const teamMateSchema = z.object({
  player: personSchema,
  /** What they wear. Missing: they have never chosen, or the server is older than this. */
  loadout: listLookSchema.optional().catch(undefined),
  isLeader: z.boolean(),
  /** Coins they have put into the crystal since they last joined. Missing: the server is older than this. */
  invested: z.int().nonnegative().optional(),
  /** They have finished a game today, by the server's day (UTC), whatever kind of game it was. Missing: the server is older than this. */
  playedToday: z.boolean().optional(),
  /** `seenAt`: when they were last here; `null`: that is not known. */
  presence: z.discriminatedUnion("online", [z.object({ online: z.literal(true) }), z.object({ online: z.literal(false), seenAt: moment.nullable() })])
});

/** What all of a team see of it. */
const ownTeamSchema = teamFaceSchema.extend({
  /** Missing: the server is older than this. */
  rank: mondaysRank.optional(),
  bank: z.int().nonnegative(),
  /** Missing: the server is older than this. */
  crystal: z
    .object({
      /** All coins it has ever taken, also from who is in the team no more: with `playedDays` they make its `level` (`crystalLevel`). */
      invested: z.int().nonnegative(),
      /** Days that are over on which anybody of the team finished a game, since it was founded. */
      playedDays: z.int().nonnegative(),
      /** It takes coins now: not while the crystal is switched off, nor once it has the coins for all its levels. What the player lacks for it is `depositNeeds`. */
      isOpen: z.boolean(),
      /** The last level the player has seen it grow to, on whatever device; who joins knows the one of then. Missing: the server is older than this. */
      knownLevel: z.int().nonnegative().optional(),
      /** What it has paid into the bank for yesterday, by the server's day (UTC). `null`: nothing, or not yet. Missing: the server is older than this. */
      paid: z
        .object({
          /** Which day that was, for `/teams/seen`. */
          day: z.string(),
          income: z.int().positive(),
          /** What of it the player's own game has added. 0: they finished none on that day, or were not in the team by its end. */
          own: z.int().nonnegative(),
          /** The player has seen it, on whatever device. */
          isSeen: z.boolean()
        })
        .nullable()
        .optional()
    })
    .optional(),
  /** Who asks for coins of the bank, the first first. The player's own is the one with their key: they can take it back. */
  requests: z.array(z.object({ requestId: z.string(), player: personSchema, amount: z.int().positive(), reason: z.string(), at: moment })),
  /** The team is disbanded: when it closes, and who leaves alone if a member saves it. `by` is `null` if that would be nobody. */
  closes: z.object({ at: moment, by: personSchema.nullable() }).nullable(),
  /** A member has saved the team, and until then its bank gives nothing out. */
  payoutsFrom: moment.nullable(),
  /** What the player still needs before they can put coins into the bank or the crystal. `null`: nothing. */
  depositNeeds: trust.nullable()
});

/** What the player may do in the team now that not everybody may do always. A press can still be refused: others press too. */
const mayAsMember = {
  /** Keep a team that is disbanded. */
  save: z.boolean()
};

export const myTeamSchema = z.discriminatedUnion("role", [
  withoutTeamSchema,
  ownTeamSchema.extend({
    role: z.literal("member"),
    /** In the order they joined, the player too. */
    members: z.array(teamMateSchema),
    /** `request`: ask for coins; they have no request that waits. */
    may: z.object({ ...mayAsMember, request: z.boolean() })
  }),
  ownTeamSchema.extend({
    role: z.literal("leader"),
    members: z.array(
      teamMateSchema.extend({
        /** They can be made the leader. Who is away can not, nor who leads already. */
        canLead: z.boolean(),
        /** `share`: what they would be paid from the bank, if their purse has room for it. `null`: they can not be removed. */
        removal: z.object({ share }).nullable()
      })
    ),
    /** Who asks to be let in, the first first. */
    applicants: z.array(personSchema),
    /** Of the link that leads to this team. */
    inviteCode: z.string(),
    /** Who leads the team if the player leaves it now. `null`: nobody is left, and it closes. */
    nextLeader: personSchema.nullable(),
    /** `pay`: give coins, asked for or not. `takeBack`: call the disbanding off. */
    may: z.object({ ...mayAsMember, pay: z.boolean(), disband: z.boolean(), takeBack: z.boolean() })
  })
]);
export type MyTeam = z.infer<typeof myTeamSchema>;

export const teamHistorySchema = z.object({
  /** The books of the bank, the newest row first. */
  rows: z.array(
    z.object({
      at: moment,
      /** Into the bank, or less than 0: out of it. */
      delta: z.int(),
      /** What was in the bank after it. */
      balance: z.int().nonnegative(),
      /** `deposit`, `grant`, `share`, `burned` or `income`; a later release may write others. */
      reason: z.string(),
      /** Whose coins they were or are now, and who moved them. `null`: nobody, or the account is gone. */
      member: personSchema.nullable(),
      by: personSchema.nullable()
    })
  ),
  /** For `before`, to read on. `null`: these were the oldest. */
  next: moment.nullable()
});
export type TeamHistory = z.infer<typeof teamHistorySchema>;

export const teamChatSchema = z.object({
  teamId: z.string(),
  /** In the order of their numbers, the oldest first. What comes later comes on the social line (`SOCIAL_TEAM_LINE`). */
  lines: readable(teamLineSchema),
  /** What has become of the requests these lines tell of. Whoever's account is gone asks for nothing any more, and theirs is not here. */
  requests: readable(
    z.object({
      requestId: z.string(),
      state: z.enum(["open", "approved", "declined", "cancelled", "expired"]),
      /** Coins, if it was approved: maybe fewer than were asked for. */
      granted: z.int().positive().nullable(),
      /** Why it was declined, if the leader wrote that. Only who had asked is told. */
      answer: z.string().nullable()
    })
  ),
  /** Up to which line the player has read; 0: nothing yet. */
  readSeq: readUpTo
});
export type KeptChat = z.infer<typeof teamChatSchema>;
