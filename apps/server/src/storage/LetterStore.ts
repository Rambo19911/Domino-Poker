import { randomUUID } from "node:crypto";

import { LETTERS_CONFIG, type social } from "@domino-poker/shared";
import { z } from "zod";

import { avatarOf, integer, personColumns } from "../cup/cupRows.js";
import { DAY_MS } from "../time/utcDay.js";
import { PERSON_COLUMNS } from "./ReferralStore.js";
import { holdAccounts, rowsOf, type Script, type ScriptRunner } from "./script.js";

/** What one account writes to another. */
export interface NewLetter {
  readonly from: string;
  readonly to: string;
  /** `request`: a stranger's letter. The first one waits for an answer, and until then there is no second. */
  readonly as: "open" | "request";
  /** Made by the page for one press of the button, and sent again with it: one press is one letter. */
  readonly sentId: string;
  /** As the other one will read it. */
  readonly text: string;
}

/** The other one of the two, and the talk as they see it: for the server alone, to know who is told and what. */
export interface OtherSide {
  readonly userId: string;
  readonly thread: social.ThreadRow;
}

export interface Written {
  /** False: this press had written it before, and `letter` is the one from then. */
  readonly isNew: boolean;
  /** As its author sees it. */
  readonly letter: social.Letter;
  readonly thread: social.ThreadRow;
  readonly other: OtherSide;
}

/** An account and the talk it wants to read. */
export interface TalkReader {
  readonly userId: string;
  readonly threadId: string;
}

export interface Page {
  /** Only letters before this number; null: from the newest one. */
  readonly before: number | null;
  readonly limit: number;
}

export interface ReadLetters {
  /** False: they had read so far before, or there is no such letter yet. */
  readonly isNew: boolean;
  readonly thread: social.ThreadRow;
}

export interface Answered {
  /** False: there was nothing to answer (any more), and `thread` is as it was. */
  readonly isNew: boolean;
  readonly thread: social.ThreadRow;
  /** After a no it is what they had before: they are not to know. */
  readonly other: OtherSide;
}

/**
 * Letters between two accounts (migration 0053). Two have one talk, whoever wrote first, and each has a row of it of their own:
 * whoever was declined or blocked goes on reading `waits`, or finds the talk as it was.
 *
 * Whether somebody may write to somebody is not asked here, only what the talk itself says. Only its two people read it: to
 * everybody else, and once its last letter is too old, it is not there (`undefined`).
 *
 * Whoever writes holds the talk's row, so its letters have the order in which they were written, whichever server wrote them.
 *
 * What somebody has written is in no error of this class, but it may be in one of the database: only its kind goes into a log.
 */
export class LetterStore {
  private readonly db: { runScript<T>(script: Script<T>): Promise<T> };

  constructor(db: ScriptRunner) {
    this.db = { runScript: (script) => db.runScript(script, () => true) };
  }

  /** `waits`: the author's first letter has no yes. An answer to a stranger is a yes. */
  async write(letter: NewLetter, now: number): Promise<Written | "yourself" | "gone" | "waits"> {
    return letter.from === letter.to ? "yourself" : this.db.runScript(write(letter, now));
  }

  /** The account's talks and what others ask it, the one with the latest letter first. */
  async list(userId: string, now: number): Promise<readonly social.ThreadRow[]> {
    const sides = await this.db.runScript(sidesOf(userId, now));
    return sides.map(({ thread }) => thread).filter(({ state }) => state !== "gone");
  }

  /** In the order of their numbers. */
  read(reader: TalkReader, page: Page, now: number): Promise<readonly social.Letter[] | undefined> {
    return this.db.runScript(read(reader, page, now));
  }

  /** The reader has read up to this letter. It never goes back, and a number that no letter has yet changes nothing. */
  readUpTo(reader: TalkReader, seq: number, now: number): Promise<ReadLetters | undefined> {
    return this.db.runScript(readUpTo(reader, seq, now));
  }

  /** The reader's yes or no to a stranger's first letter. Only the first answer counts. */
  answer(reader: TalkReader, accept: boolean, now: number): Promise<Answered | undefined> {
    return this.db.runScript(answer(reader, accept, now));
  }
}

/** A letter that is not younger is too old. */
const keptSince = (now: number): number => now - LETTERS_CONFIG.keptDays * DAY_MS;

/** The one order the two accounts of a talk are written in, whoever of them writes. */
const pairOf = (one: string, other: string): readonly [string, string] => (one < other ? [one, other] : [other, one]);

function* write({ from, to, as, sentId, text }: NewLetter, now: number): Script<Written | "gone" | "waits"> {
  if ((yield* holdAccounts([from, to])).size < 2) return "gone";
  const talk = yield* holdTalk(from, to, now);
  const reader = { userId: from, threadId: talk.id };
  let letter = yield* sentBefore(reader, sentId);
  const isNew = letter === undefined;
  if (letter === undefined) {
    const isOpen = as === "open" || talk.state === "open" || talk.started_by !== from;
    if (!isOpen && talk.last_seq > 0) return "waits";
    letter = { seq: talk.last_seq + 1, at: now, mine: true, text };
    yield { sql: `UPDATE letter_threads SET state = @2, last_seq = @3, last_at = @4 WHERE id = @1`, values: [talk.id, isOpen ? "open" : "request", letter.seq, now] };
    yield { sql: `INSERT INTO letters (thread_id, seq, author_id, text, sent_id, created_at) VALUES (@1, @2, @3, @4, @5, @6)`, values: [talk.id, letter.seq, from, text, sentId, now] };
  }
  return { isNew, letter, ...(yield* bothSides(reader, now))! };
}

const talkRow = z.object({ id: z.string(), state: z.enum(["request", "open", "declined"]), started_by: z.string(), last_seq: integer });

/**
 * The talk of the two, begun if there is none: nobody else writes into it or answers it before the end of the transaction.
 * One whose letters are all too old is over, and what was answered in it too.
 */
function* holdTalk(from: string, to: string, now: number): Script<z.infer<typeof talkRow>> {
  const pair = pairOf(from, to);
  yield { sql: `DELETE FROM letter_threads WHERE low_id = @1 AND high_id = @2 AND last_at <= @3`, values: [...pair, keptSince(now)] };
  // The update changes nothing: it holds the row that is there and gives it back, also one that somebody else is just making.
  const [talk] = yield* rowsOf(talkRow, {
    sql: `INSERT INTO letter_threads (id, low_id, high_id, started_by, state, last_at, created_at) VALUES (@1, @2, @3, @4, 'request', @5, @5)
          ON CONFLICT (low_id, high_id) DO UPDATE SET last_seq = letter_threads.last_seq
          RETURNING id, state, started_by, last_seq`,
    values: [randomUUID(), ...pair, from, now]
  });
  return talk!;
}

function* sentBefore({ userId, threadId }: TalkReader, sentId: string): Script<social.Letter | undefined> {
  const [letter] = yield* rowsOf(letterRow, {
    sql: `SELECT seq, created_at, author_id = @2 AS mine, text FROM letters WHERE thread_id = @1 AND author_id = @2 AND sent_id = @3`,
    values: [threadId, userId, sentId]
  });
  return letter;
}

function* read(reader: TalkReader, { before, limit }: Page, now: number): Script<readonly social.Letter[] | undefined> {
  if ((yield* sideOf(reader, now)) === undefined) return undefined;
  const newestFirst = yield* rowsOf(letterRow, {
    sql: `SELECT seq, created_at, author_id = @2 AS mine, text FROM letters
           WHERE thread_id = @1 AND created_at > @3 AND seq < COALESCE(@4, 2147483647) ORDER BY seq DESC LIMIT @5`,
    values: [reader.threadId, reader.userId, keptSince(now), before, limit]
  });
  return [...newestFirst].reverse();
}

function* readUpTo(reader: TalkReader, seq: number, now: number): Script<ReadLetters | undefined> {
  const moved = yield* rowsOf(z.object({ id: z.string() }), {
    sql: `UPDATE letter_threads
             SET low_read = CASE WHEN low_id = @2 THEN @3 ELSE low_read END, high_read = CASE WHEN high_id = @2 THEN @3 ELSE high_read END
           WHERE id = @1 AND last_seq >= @3 AND ((low_id = @2 AND low_read < @3) OR (high_id = @2 AND high_read < @3)) RETURNING id`,
    values: [reader.threadId, reader.userId, seq]
  });
  const side = yield* sideOf(reader, now);
  return side && { isNew: moved.length > 0, thread: side.thread };
}

function* answer(reader: TalkReader, accept: boolean, now: number): Script<Answered | undefined> {
  const answered = yield* rowsOf(z.object({ id: z.string() }), {
    sql: `UPDATE letter_threads SET state = @3
           WHERE id = @1 AND state = 'request' AND started_by <> @2 AND (low_id = @2 OR high_id = @2) RETURNING id`,
    values: [reader.threadId, reader.userId, accept ? "open" : "declined"]
  });
  const sides = yield* bothSides(reader, now);
  return sides && { isNew: answered.length > 0, ...sides };
}

/** The talk as the reader sees it, and as the other one does. */
function* bothSides(reader: TalkReader, now: number): Script<{ readonly thread: social.ThreadRow; readonly other: OtherSide } | undefined> {
  const mine = yield* sideOf(reader, now);
  const theirs = mine && (yield* sideOf({ userId: mine.otherId, threadId: reader.threadId }, now));
  // Without an account that is held the other one may be deleted between the two questions.
  return theirs && { thread: mine.thread, other: { userId: mine.otherId, thread: theirs.thread } };
}

function* sideOf({ userId, threadId }: TalkReader, now: number): Script<Side | undefined> {
  const [side] = yield* rowsOf(sideRow, { sql: `${SIDES_SQL} AND t.id = @3`, values: [userId, keptSince(now), threadId] });
  return side;
}

const sidesOf = (userId: string, now: number): Script<readonly Side[]> => rowsOf(sideRow, { sql: `${SIDES_SQL} ORDER BY t.last_at DESC, t.id`, values: [userId, keptSince(now)] });

/** Talks as the account @1 sees them, with their last letter. @2: `keptSince`. */
const SIDES_SQL = `
  SELECT t.id, t.read_seq, l.created_at, l.author_id = @1 AS mine, l.text, ${PERSON_COLUMNS},
         CASE WHEN EXISTS (SELECT 1 FROM user_blocks b WHERE b.user_id = @1 AND b.blocked_id = t.other_id) THEN 'gone'
              WHEN t.state = 'open' THEN 'open'
              WHEN t.started_by = @1 THEN 'waits'
              WHEN t.state = 'request' THEN 'asks'
              ELSE 'gone' END AS state,
         (SELECT COUNT(*) FROM letters n WHERE n.thread_id = t.id AND n.seq > t.read_seq AND n.author_id <> @1 AND n.created_at > @2) AS unread
    FROM (SELECT id, state, started_by, last_seq, last_at,
                 CASE WHEN low_id = @1 THEN high_id ELSE low_id END AS other_id,
                 CASE WHEN low_id = @1 THEN low_read ELSE high_read END AS read_seq
            FROM letter_threads WHERE low_id = @1 OR high_id = @1) t
    JOIN users u ON u.id = t.other_id
    JOIN letters l ON l.thread_id = t.id AND l.seq = t.last_seq
   WHERE t.last_at > @2`;

/** SQLite has no truth values: there it is 0 or 1. */
const flag = z.union([z.boolean(), z.number()]).transform(Boolean);
const letterColumns = { created_at: integer, mine: flag, text: z.string() };
const letterRow = z.object({ seq: integer, ...letterColumns }).transform(({ created_at, ...letter }): social.Letter => ({ ...letter, at: created_at }));

/** A talk as one of its two people sees it. */
interface Side {
  readonly otherId: string;
  readonly thread: social.ThreadRow;
}

const sideRow = z
  .object({ id: z.string(), state: z.enum(["open", "asks", "waits", "gone"]), read_seq: integer, unread: integer, username: z.string(), ...letterColumns, ...personColumns })
  .transform(
    (row): Side => ({
      otherId: row.user_id,
      thread: {
        id: row.id,
        with: { u: row.public_key, name: row.username, avatar: avatarOf(row) },
        state: row.state,
        last: { at: row.created_at, mine: row.mine, text: row.text },
        // What is off the list waits for nobody.
        unread: row.state === "gone" ? 0 : row.unread,
        readSeq: row.read_seq
      }
    })
  );
