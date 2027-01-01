import { z } from "zod";

import { publicKeySchema } from "./avatarCatalog.js";
import { letterSchema, threadRowSchema } from "./social/letters.js";
import { personSchema } from "./social/people.js";

/** The numbers of letters between players. */
export const LETTERS_CONFIG = {
  /** Characters of one letter. */
  letterLength: 500,
  keptDays: 90,
  /** Who sat at one table may write to each other for so long. */
  meetingHours: 24,
  /** First letters to strangers in a day (UTC). */
  strangersADay: 10,
  /** So many letters of a talk are read at a time. */
  pageLetters: 50,
  /** A report copies the last letters of the talk, and the copy is kept for so long after the report is closed. */
  reportedLetters: 20,
  /** Characters of what the player says about it. */
  reasonLength: 200,
  reportKeptDays: 90
} as const;

/**
 * `/letters`: what an account writes to another and reads of it. All with a bearer token, which alone says who asks. People
 * are named by their public key, a talk by its `id` (`threadRowSchema`), a letter by its number in it.
 *
 *   GET  /letters                               `lettersSchema`; all the page opens with
 *   GET  /letters/met                           `metTodaySchema`
 *   GET  /letters/with/<publicKey>?before=<seq> `talkSchema`; without `before` the newest letters
 *   POST /letters/send        `sendLetterSchema`       `sentLetterSchema`; the same press again: the letter from then
 *   POST /letters/read        `readLettersSchema`      `threadSchema`
 *   POST /letters/answer      `answerLetterSchema`     `threadSchema`; the yes or no to a stranger's first letter
 *   POST /letters/settings    `lettersFromSchema`      `lettersFromSchema`
 *   POST /letters/translate   `translateLetterSchema`  as `/teams/chat/translate`; refused with words of its own
 *   POST /letters/report      `reportLetterSchema`     `reportedSchema`; for the administrator, and the other one hears nothing
 *
 * What is refused comes as `{ error }`: 409 with one of `LETTER_REFUSALS`, 404 `not_found` for a player or a talk that is
 * not there for whoever asks, 503 `switched_off`, 429 `rate_limited`, 401 `unauthorized`, 400 `invalid_input`.
 * Every page of both hears of a letter by `SOCIAL_LETTER`; of all else by `SOCIAL_THREAD`, and only what is theirs to know.
 */

/**
 * Whether the player may write to another: `open`, or `request`, a stranger's first letter, which waits for a yes. Else why not.
 * `closed`: the other one takes no letters from them; whether that is a choice or a block is not told. `waits`: their first
 * letter has no yes, and a no is not told. `not_allowed`: neither a friend nor in the team, and not met at a table lately.
 */
export const MAY_WRITE = ["open", "request", "closed", "waits", "not_allowed"] as const;
export type MayWrite = (typeof MAY_WRITE)[number];

/** Why a letter was not sent. `enough_new`: `strangersADay` are written. `gone`: the account is not there (any more). */
export const LETTER_REFUSALS = ["closed", "waits", "not_allowed", "enough_new", "yourself", "gone"] as const;
export type LetterRefusal = (typeof LETTER_REFUSALS)[number];

/** Who may write to the player: everybody who is allowed to, their friends alone, or nobody. */
export const LETTERS_FROM = ["all", "friends", "none"] as const;
export type LettersFrom = (typeof LETTERS_FROM)[number];
export const lettersFromSchema = z.strictObject({ from: z.enum(LETTERS_FROM) });

/** The one with the latest letter first. `requests`: strangers' first letters that wait for the player's yes. */
export const lettersSchema = lettersFromSchema.extend({ threads: z.array(threadRowSchema), requests: z.array(threadRowSchema) });
export type Letters = z.infer<typeof lettersSchema>;

/** `thread`: `null` when there is none on the player's list. `letters`: in the order of their numbers. */
export const talkSchema = z.object({ thread: threadRowSchema.nullable(), letters: z.array(letterSchema), may: z.enum(MAY_WRITE) });
export type Talk = z.infer<typeof talkSchema>;

/** Whom the player has sat at a table with within `meetingHours`, the last one first: nobody they have blocked. */
export const metTodaySchema = z.object({ met: z.array(personSchema) });
export type MetToday = z.infer<typeof metTodaySchema>;

export const threadSchema = z.object({ thread: threadRowSchema });
export const sentLetterSchema = threadSchema.extend({ letter: letterSchema });

/** What a player has typed. Counted as a player counts characters; the sign "\0" can not be stored. */
const typed = (length: number) =>
  z
    .string()
    .trim()
    .refine((text) => text !== "" && [...text].length <= length && !text.includes("\0"));

export const sendLetterSchema = z.strictObject({
  to: publicKeySchema,
  /** Made by the page for one press of the button, and sent again with it when no answer came: one press is one letter. */
  pressId: z.uuid().toLowerCase(),
  text: typed(LETTERS_CONFIG.letterLength)
});

const inTalk = z.strictObject({ threadId: z.string().regex(/^[\w-]{1,64}$/u) });
/** The largest number a database keeps, less one: the letter after it is asked for too. */
export const letterNumberSchema = z.int().min(1).max(2_147_483_646);
/** `seq`: the number of the last letter the player has seen. */
export const readLettersSchema = inTalk.extend({ seq: letterNumberSchema });
export const answerLetterSchema = inTalk.extend({ accept: z.boolean() });
/** A letter by its number, never by its words. `targetLanguage`: that of the page. */
export const translateLetterSchema = readLettersSchema.extend({ targetLanguage: z.string() });
/** `reason`: what happened, in the player's own words. No filter masks them, and the administrator alone reads them. */
export const reportLetterSchema = inTalk.extend({ reason: typed(LETTERS_CONFIG.reasonLength) });
/** `already`: the player's report of the same person is still open. */
export const reportedSchema = z.object({ answer: z.enum(["reported", "already"]) });
export type Reported = z.infer<typeof reportedSchema>;
