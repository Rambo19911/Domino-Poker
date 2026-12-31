/**
 * The social line, `/ws/social`: news for everybody who is signed in, on every page of the game. HELLO, WELCOME,
 * PING and PONG are those of the games' line. After them only the server speaks; what a player does goes over HTTP.
 *
 * Pages and servers of different releases meet here, in both directions, and nobody is told to reload. So a page
 * reads what it knows and leaves out the rest: a message of a type it does not know, a field, a person, a place, a
 * kind of line. What an older server does not send yet reads as nothing: no number, no notice. For whoever adds to
 * it: a field without which a message is not read has to be sent for ever, and a new one needs a value for a server
 * that does not send it.
 *
 * People are named by their public key, never by the account's id. The words of the team's chat and of letters are
 * for their readers alone: a message goes to nobody else and into no log.
 */
import { z } from "zod";

import { letterSchema, threadRowSchema } from "./letters.js";
import { personSchema, personStateSchema } from "./people.js";
import { coins, moment, readable, readUpTo } from "./reading.js";
import { teamLineSchema } from "./teamLine.js";

/** Every message of the line but the handshake's starts with this; no message of the games does. */
export const SOCIAL_MESSAGE_PREFIX = "SOCIAL_";

/** After these the page does not try again by itself, until it is loaded anew or somebody signs in. */
export const FINAL_CLOSE_CODES = {
  /** No account, or one that is banned. */
  refused: 4004,
  /** The line is switched off in the admin panel. The page asks `GET /switches` now and then, and comes again once it is on. */
  switchedOff: 4008
} as const;

const waiting = z.number().int().nonnegative().catch(0);
/** The server decides who is shown a notice, and the page never guesses. */
const notice = z.boolean().catch(false);

const unreadSchema = z.object({
  /** Letters, and first letters of strangers that wait for a yes. */
  letters: waiting,
  requests: waiting,
  /** Lines of the team's chat, and what waits for the leader; 0 for a member. */
  team: waiting,
  teamRequests: waiting,
  /** Who asks to be friends. */
  friends: waiting
});

/**
 * What waits for the reader in their team from now on: lines of its chat they have not read, and who waits for the leader's
 * answer. Every message that may change one of the two says both. Left out: an older server does not count, and what the
 * page knows stays.
 */
const teamUnread = z.object({ team: waiting, teamRequests: waiting }).optional().catch(undefined);
export type TeamUnread = NonNullable<z.infer<typeof teamUnread>>;

/** The same of their letters: those not read yet, and strangers' first letters that wait for a yes. */
const lettersUnread = z.object({ letters: waiting, requests: waiting }).optional().catch(undefined);
export type LettersUnread = NonNullable<z.infer<typeof lettersUnread>>;

const aboutRequest = { type: z.literal("SOCIAL_TEAM_REQUEST"), requestId: z.string(), notice, unread: teamUnread };

export const serverMessageSchema = z.discriminatedUnion("type", [
  /** The first message after WELCOME. `online`: those of the circle who are online now; whoever is not named is not. */
  z.object({
    type: z.literal("SOCIAL_STATE"),
    now: moment,
    online: readable(personStateSchema),
    unread: unreadSchema.catch({ letters: 0, requests: 0, team: 0, teamRequests: 0, friends: 0 })
  }),
  /** Who came, went, sat down or stood up; each as they are now, whole. */
  z.object({ type: z.literal("SOCIAL_PRESENCE"), changes: readable(personStateSchema) }),
  /**
   * What is between `player` and the reader now: `asked`, they ask to be friends; `waits`, the reader's own ask waits
   * for them; `accepted`, the two are friends; `gone`, nothing (any more). It goes to every page of both, that of the
   * one who did it too: their lists are old. `waiting`: how many ask the reader now.
   */
  z.object({ type: z.literal("SOCIAL_FRIEND"), kind: z.enum(["asked", "waits", "accepted", "gone"]), player: personSchema, waiting }),
  /**
   * A friend calls to the room they wait in. The code opens a private one too: this is the invitation. `over`: that call
   * leads nowhere any more, for the match has begun, the seats are taken, the friend has left, or the reader sits there.
   */
  z.object({ type: z.literal("SOCIAL_CALL"), player: personSchema, code: z.string().min(1), over: z.boolean().catch(false) }),
  /** A parcel waits; which, the page asks. */
  z.object({ type: z.literal("SOCIAL_PARCEL") }),
  /**
   * What the account has in its purse now, for somebody else has put coins there: a page at no table hears of them only here.
   * `by`: who has, if it is not the player's team.
   */
  z.object({ type: z.literal("SOCIAL_COINS"), balance: z.number().int().nonnegative(), by: z.enum(["cup", "unknown"]).optional().catch("unknown") }),

  /** What was said in the team or has happened in it, to all who are in it. Who was removed is told that as the last. */
  z.object({ type: z.literal("SOCIAL_TEAM_LINE"), line: teamLineSchema, notice, unread: teamUnread }),
  /** What became of a request for coins: its card changes on every page of the team. */
  z.discriminatedUnion("state", [
    /** `granted`: may be less than was asked for. */
    z.object({ ...aboutRequest, state: z.literal("approved"), granted: coins }),
    /** `answer`: the leader's reason, if one was given. Only who had asked is told it. */
    z.object({ ...aboutRequest, state: z.literal("declined"), answer: z.string().nullable().catch(null) }),
    z.object({ ...aboutRequest, state: z.literal("cancelled") }),
    z.object({ ...aboutRequest, state: z.literal("expired") })
  ]),
  /**
   * What the page shows of the team is old. `self`: the reader's own place in it, or what a team has said to them: let in,
   * refused, removed or made leader. `applications`: who asks to join; `applicant`: who has just asked. The leader alone is
   * told of those, and shown a notice of an applicant.
   */
  z.object({
    type: z.literal("SOCIAL_TEAM_CHANGED"),
    what: z.enum(["members", "bank", "crystal", "applications", "self", "unknown"]).catch("unknown"),
    applicant: personSchema.nullable().catch(null),
    unread: teamUnread
  }),
  /** The account has read so far, on this device or another. */
  z.object({ type: z.literal("SOCIAL_TEAM_READ"), seq: readUpTo, unread: teamUnread }),

  /** Both hear of a letter, the one who wrote it on every device. */
  z.object({ type: z.literal("SOCIAL_LETTER"), letter: letterSchema, thread: threadRowSchema, notice, unread: lettersUnread }),
  /** A talk was accepted, declined or read, or the reader has blocked the other one or has taken that back. */
  z.object({ type: z.literal("SOCIAL_THREAD"), thread: threadRowSchema, unread: lettersUnread }),

  /** Every part that is off now. */
  z.object({ type: z.literal("SOCIAL_SWITCHES"), off: readable(z.string()) })
]);

export type ServerMessage = z.infer<typeof serverMessageSchema>;
/** Everything that waits for an account, each kind by its number. */
export type Unread = z.infer<typeof unreadSchema>;

/** What waits for an account once it has been told `message`. The server and the page both count by this and by nothing else. */
export function unreadAfter(unread: Unread, message: ServerMessage): Unread {
  switch (message.type) {
    case "SOCIAL_STATE":
      return message.unread;
    case "SOCIAL_FRIEND":
      return { ...unread, friends: message.waiting };
    case "SOCIAL_TEAM_LINE":
    case "SOCIAL_TEAM_REQUEST":
    case "SOCIAL_TEAM_CHANGED":
    case "SOCIAL_TEAM_READ":
    case "SOCIAL_LETTER":
    case "SOCIAL_THREAD":
      return { ...unread, ...message.unread };
    default:
      return unread;
  }
}

/** A message of the line as this page understands it; `null`: nothing it could use, to be passed over without a word. */
export function readServerMessage(json: unknown): ServerMessage | null {
  const read = serverMessageSchema.safeParse(json);
  return read.success ? read.data : null;
}
