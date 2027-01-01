import { randomUUID } from "node:crypto";
import { setImmediate as nextTurn } from "node:timers/promises";

import { LETTERS_CONFIG, LETTERS_FROM, type LettersFrom, type Reported, type social } from "@domino-poker/shared";
import { z } from "zod";

import { avatarOf, integer, personColumns } from "../cup/cupRows.js";
import { DAY_MS } from "../time/utcDay.js";
import { pairOf, type FriendPerson } from "./FriendStore.js";
import { person, PERSON_COLUMNS } from "./ReferralStore.js";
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

export type { LettersFrom };

/** All that decides whether an account may write to another. For the server alone: it tells of blocks and refusals. */
export interface Between {
  /** Either has blocked the other. */
  readonly blocked: boolean;
  /** The choice of the one who is written to. */
  readonly lettersFrom: LettersFrom;
  readonly friends: boolean;
  readonly sameTeam: boolean;
  /** At one table, within `meetingHours`. */
  readonly metToday: boolean;
  /** Also one that is off the list of either. */
  readonly talk: { readonly id: string; readonly state: TalkState; readonly startedByMe: boolean } | null;
}

export interface NewReport {
  /** In the reporter's own words. */
  readonly reason: string;
}

/** `letter_reports.copy`: what the house reads of a talk, in the order it was written. */
export interface ReportCopy {
  readonly names: { readonly reporter: string; readonly reported: string };
  readonly letters: readonly { readonly by: "reporter" | "reported"; readonly at: number; readonly text: string }[];
}

/** One of the two of a report. `id`: null once the account is gone; then the name is the one it had when the report was made. */
interface ReportPerson {
  readonly id: string | null;
  readonly name: string;
}

export interface ReportRow {
  readonly id: string;
  readonly reporter: ReportPerson;
  readonly reported: ReportPerson;
  readonly reason: string;
  readonly at: number;
  /** Null: it is open. */
  readonly closedAt: number | null;
}

/** A report with the letters that were copied for it. */
export type Report = ReportRow & Pick<ReportCopy, "letters">;

/** What the administrator does with a report, and what they say to it: for the audit log. */
export interface ClosingReport {
  readonly reportId: string;
  readonly reason: string;
  readonly ip?: string | undefined;
}

/** What there is of an account's letters, in numbers alone. */
export interface LetterSums {
  readonly talks: number;
  readonly written: number;
  readonly reportsMade: number;
  readonly reportsOfIt: number;
}

/**
 * Letters between two accounts (migration 0053). Two have one talk, whoever wrote first, and each has a row of it of their own:
 * whoever was declined or blocked goes on reading `waits`, or finds the talk as it was.
 *
 * Whether somebody may write to somebody is not decided here (`between` tells all it takes), only what the talk itself says.
 * Only its two people read it: to everybody else, and once its last letter is too old, it is not there (`undefined`).
 *
 * Whoever writes holds the talk's row, so its letters have the order in which they were written, whichever server wrote them.
 *
 * What is too old is cleared away in portions, each a transaction of its own, so that nobody's letter waits for the end of it.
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

  /** The talk of the two as the account sees it, also when it is off its list. */
  async talkOf(userId: string, other: string, now: number): Promise<social.ThreadRow | undefined> {
    const [side] = await this.db.runScript(rowsOf(sideRow, { sql: `${SIDES_SQL} AND t.other_id = @3`, values: [userId, keptSince(now), other] }));
    return side?.thread;
  }

  /** Everybody the account has a talk with, also one that is off its own list: the other one may still have it on theirs. */
  async talksOf(userId: string): Promise<readonly string[]> {
    const sql = `SELECT CASE WHEN low_id = @1 THEN high_id ELSE low_id END AS id FROM letter_threads WHERE low_id = @1 OR high_id = @1`;
    return (await this.db.runScript(rowsOf(idRow, { sql, values: [userId] }))).map(({ id }) => id);
  }

  /** In the order of their numbers. */
  read(reader: TalkReader, page: Page, now: number): Promise<readonly social.Letter[] | undefined> {
    return this.db.runScript(read(reader, page, now));
  }

  /** The reader has read up to this letter. It never goes back, and a number that no letter has yet changes nothing. */
  readUpTo(reader: TalkReader, seq: number, now: number): Promise<ReadLetters | undefined> {
    return this.db.runScript(readUpTo(reader, seq, now));
  }

  /** The reader's yes or no to a stranger's first letter. Only the first answer counts, and no yes to somebody the reader has blocked. */
  answer(reader: TalkReader, accept: boolean, now: number): Promise<Answered | undefined> {
    return this.db.runScript(answer(reader, accept, now));
  }

  /** `undefined`: one of the two accounts is not there. */
  async between(from: string, to: string, now: number): Promise<Between | undefined> {
    const [between] = await this.db.runScript(rowsOf(betweenRow, { sql: BETWEEN_SQL, values: [from, to, ...pairOf(from, to), metSince(now), keptSince(now)] }));
    return between;
  }

  /** The account's own choice; `undefined` when it is not there. */
  async lettersFrom(userId: string): Promise<LettersFrom | undefined> {
    const sql = `SELECT ${LETTERS_FROM_SQL} FROM users u LEFT JOIN user_profile p ON p.user_id = u.id WHERE u.id = @1`;
    const [choice] = await this.db.runScript(rowsOf(z.object(lettersFromColumn), { sql, values: [userId] }));
    return choice?.letters_from;
  }

  /** False: the account is not there. */
  setLettersFrom(userId: string, from: LettersFrom): Promise<boolean> {
    return this.db.runScript(setLettersFrom(userId, from));
  }

  /** The accounts sit at one table now. To be told again when they get up: the hours run from then. */
  async meet(userIds: readonly string[], now: number): Promise<void> {
    if (userIds.length > 1) await this.db.runScript(meet(userIds, now));
  }

  /** Whom the account sat with within `meetingHours`, the last one first, without those it has blocked. */
  metToday(userId: string, now: number): Promise<readonly FriendPerson[]> {
    return this.db.runScript(rowsOf(person, { sql: MET_SQL, values: [userId, metSince(now)] }));
  }

  /** Copies the talk's last letters for the house. `already`: the reporter's report of the other one is still open. */
  report(reporter: TalkReader, report: NewReport, now: number): Promise<Reported["answer"] | undefined> {
    return this.db.runScript(reportTalk(reporter, report, now));
  }

  /** For the house: the reports that are open, or those that are closed, the newest first. */
  async listReports({ isClosed, limit, offset }: { readonly isClosed: boolean; readonly limit: number; readonly offset: number }): Promise<readonly ReportRow[]> {
    const where = `r.closed_at IS ${isClosed ? "NOT " : ""}NULL ORDER BY r.created_at DESC, r.id LIMIT @1 OFFSET @2`;
    const reports = await this.db.runScript(rowsOf(reportRow, { sql: `${REPORTS_SQL} WHERE ${where}`, values: [limit, offset] }));
    return reports.map(({ letters: _letters, ...row }) => row);
  }

  /** How many are open. */
  async openReports(): Promise<number> {
    const [open] = await this.db.runScript(rowsOf(z.object({ open: integer }), { sql: `SELECT COUNT(*) AS open FROM letter_reports WHERE closed_at IS NULL`, values: [] }));
    return open!.open;
  }

  async findReport(id: string): Promise<Report | undefined> {
    return (await this.db.runScript(rowsOf(reportRow, { sql: `${REPORTS_SQL} WHERE r.id = @1`, values: [id] })))[0];
  }

  /** With its entry in the audit log. `isNew` false: it was closed before. `undefined`: there is no such report. */
  closeReport(closing: ClosingReport, now: number): Promise<{ readonly isNew: boolean } | undefined> {
    return this.db.runScript(closeReport(closing, now));
  }

  /** The letters that nobody can read any more, and the talks that have no other. */
  clearLetters(now: number): Promise<void> {
    return this.inPortions(() => clearLetters(keptSince(now)));
  }

  clearMeetings(now: number): Promise<void> {
    return this.inPortions(() => clearMeetings(metSince(now)));
  }

  /** Those that were closed long ago. An open one stays. */
  clearReports(now: number): Promise<void> {
    return this.inPortions(() => clearReports(now - LETTERS_CONFIG.reportKeptDays * DAY_MS));
  }

  private async inPortions(clear: () => Script<boolean>): Promise<void> {
    // SQLite does it all in this process: without the pause nothing else would be answered before the last portion.
    while (await this.db.runScript(clear())) await nextTurn();
  }
}

/** Rows that a clean-up takes at a time. */
const PORTION = 500;

/** A letter that is not younger is too old. */
const keptSince = (now: number): number => now - LETTERS_CONFIG.keptDays * DAY_MS;

/** A table that is not younger does not count any more. */
const metSince = (now: number): number => now - (LETTERS_CONFIG.meetingHours * DAY_MS) / 24;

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

const talkState = z.enum(["request", "open", "declined"]);
type TalkState = z.infer<typeof talkState>;
const talkRow = z.object({ id: z.string(), state: talkState, started_by: z.string(), last_seq: integer });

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
  const moved = yield* rowsOf(idRow, {
    sql: `UPDATE letter_threads
             SET low_read = CASE WHEN low_id = @2 THEN @3 ELSE low_read END, high_read = CASE WHEN high_id = @2 THEN @3 ELSE high_read END
           WHERE id = @1 AND last_seq >= @3 AND ((low_id = @2 AND low_read < @3) OR (high_id = @2 AND high_read < @3)) RETURNING id`,
    values: [reader.threadId, reader.userId, seq]
  });
  const side = yield* sideOf(reader, now);
  return side && { isNew: moved.length > 0, thread: side.thread };
}

function* answer(reader: TalkReader, accept: boolean, now: number): Script<Answered | undefined> {
  const answered = yield* rowsOf(idRow, {
    sql: `UPDATE letter_threads SET state = @3
           WHERE id = @1 AND state = 'request' AND started_by <> @2 AND (low_id = @2 OR high_id = @2)${accept ? ` AND ${NOT_BLOCKED_SQL}` : ""} RETURNING id`,
    values: [reader.threadId, reader.userId, accept ? "open" : "declined"]
  });
  const sides = yield* bothSides(reader, now);
  return sides && { isNew: answered.length > 0, ...sides };
}

/** Whoever has blocked the other one on another page a moment ago does not open the talk with a press on this one. */
const NOT_BLOCKED_SQL = `NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.user_id = @2 AND b.blocked_id = letter_threads.started_by)`;

function* setLettersFrom(userId: string, from: LettersFrom): Script<boolean> {
  if ((yield* holdAccounts([userId])).size === 0) return false;
  yield { sql: `INSERT INTO user_profile (user_id, letters_from) VALUES (@1, @2) ON CONFLICT (user_id) DO UPDATE SET letters_from = excluded.letters_from`, values: [userId, from] };
  return true;
}

/** Each with each other one, for both. The database puts them in its own order, in which the deletion of an account and a clean-up hold them too. */
function* meet(userIds: readonly string[], now: number): Script<void> {
  yield* holdAccounts(userIds);
  const these = numbered(userIds, 2);
  yield {
    sql: `INSERT INTO table_meetings (user_id, other_id, met_at)
          SELECT a.id, b.id, CAST(@1 AS BIGINT) FROM users a JOIN users b ON b.id <> a.id WHERE a.id IN (${these}) AND b.id IN (${these}) ORDER BY a.id, b.id
          ON CONFLICT (user_id, other_id) DO UPDATE SET met_at = excluded.met_at WHERE table_meetings.met_at < excluded.met_at`,
    values: [now, ...userIds]
  };
}

function* reportTalk(reporter: TalkReader, { reason }: NewReport, now: number): Script<Reported["answer"] | undefined> {
  const side = yield* sideOf(reporter, now);
  if (side === undefined) return undefined;
  const names = yield* holdAccounts([reporter.userId, side.otherId]);
  // Read only now: an account that was deleted before it could be held has taken the talk with it.
  const letters = yield* read(reporter, { before: null, limit: LETTERS_CONFIG.reportedLetters }, now);
  if (letters === undefined) return undefined;
  const copy: ReportCopy = {
    names: { reporter: names.get(reporter.userId)!, reported: names.get(side.otherId)! },
    letters: letters.map(({ mine, at, text }) => ({ by: mine ? "reporter" : "reported", at, text }))
  };
  const made = yield* rowsOf(idRow, {
    sql: `INSERT INTO letter_reports (id, reporter_id, reported_id, reason, copy, created_at) VALUES (@1, @2, @3, @4, @5, @6)
          ON CONFLICT (reporter_id, reported_id) WHERE closed_at IS NULL DO NOTHING RETURNING id`,
    values: [randomUUID(), reporter.userId, side.otherId, reason, JSON.stringify(copy), now]
  });
  return made.length > 0 ? "reported" : "already";
}

function* closeReport({ reportId, reason, ip }: ClosingReport, now: number): Script<{ readonly isNew: boolean } | undefined> {
  const closed = yield* rowsOf(idRow, { sql: `UPDATE letter_reports SET closed_at = @2 WHERE id = @1 AND closed_at IS NULL RETURNING id`, values: [reportId, now] });
  const [report] = yield* rowsOf(reportRow, { sql: `${REPORTS_SQL} WHERE r.id = @1`, values: [reportId] });
  if (report === undefined) return undefined;
  const isNew = closed.length > 0;
  if (isNew) {
    yield {
      sql: `INSERT INTO admin_audit_log (id, action, target_type, target_id, summary, diff_json, ip, created_at) VALUES (@1, 'letter_report.close', 'letter_report', @2, @3, @4, @5, @6)`,
      values: [randomUUID(), reportId, `Closed ${report.reporter.name}'s report of ${report.reported.name}: ${reason}`, JSON.stringify({ reason }), ip ?? null, now]
    };
  }
  return { isNew };
}

/** For the export of an account, which is kept for ever: nothing that anybody wrote. */
export async function letterSums(db: ScriptRunner, userId: string): Promise<LetterSums> {
  const [sums] = await db.runScript(rowsOf(sumsRow, { sql: SUMS_SQL, values: [userId] }), () => true);
  return sums!;
}

/*
 * One portion of a clean-up each; false: nothing was left. The rows are held first, in the order in which the deletion of an
 * account holds them: whoever deletes rows as they are found can hold one that the other waits for, and wait for one of theirs.
 */

/** Holds the talks and not the letters: whoever deletes a talk holds it before its letters. */
function* clearLetters(until: number): Script<boolean> {
  const letters = yield* rowsOf(z.object({ thread_id: z.string(), seq: integer }), {
    sql: `SELECT thread_id, seq FROM letters WHERE created_at <= @1 ORDER BY created_at LIMIT @2`,
    values: [until, PORTION]
  });
  if (letters.length === 0) return false;
  const talks = [...new Set(letters.map((letter) => letter.thread_id))];
  yield { sql: `SELECT id FROM letter_threads WHERE id IN (${numbered(talks, 1)}) ORDER BY id`, values: talks, lock: "FOR UPDATE" };
  yield {
    sql: `DELETE FROM letters WHERE (thread_id, seq) IN (VALUES ${letters.map((_, n) => `(@${2 * n + 1}, CAST(@${2 * n + 2} AS INTEGER))`).join(", ")})`,
    values: letters.flatMap((letter) => [letter.thread_id, letter.seq])
  };
  yield {
    sql: `DELETE FROM letter_threads WHERE id IN (${numbered(talks, 1)}) AND NOT EXISTS (SELECT 1 FROM letters l WHERE l.thread_id = letter_threads.id)`,
    values: talks
  };
  return true;
}

function* clearMeetings(until: number): Script<boolean> {
  const meetings = yield* rowsOf(z.object({ user_id: z.string(), other_id: z.string() }), {
    // The hour is asked twice: two of them may have sat down together again while this waited for their row.
    sql: `SELECT user_id, other_id FROM table_meetings
           WHERE met_at <= @1 AND (user_id, other_id) IN (SELECT user_id, other_id FROM table_meetings WHERE met_at <= @1 ORDER BY met_at LIMIT @2)
           ORDER BY user_id, other_id`,
    values: [until, PORTION],
    lock: "FOR UPDATE"
  });
  if (meetings.length === 0) return false;
  yield {
    sql: `DELETE FROM table_meetings WHERE (user_id, other_id) IN (VALUES ${meetings.map((_, n) => `(@${2 * n + 1}, @${2 * n + 2})`).join(", ")})`,
    values: meetings.flatMap((met) => [met.user_id, met.other_id])
  };
  return true;
}

function* clearReports(until: number): Script<boolean> {
  const reports = yield* rowsOf(idRow, { sql: `SELECT id FROM letter_reports WHERE closed_at <= @1 ORDER BY id LIMIT @2`, values: [until, PORTION], lock: "FOR UPDATE" });
  if (reports.length === 0) return false;
  yield { sql: `DELETE FROM letter_reports WHERE id IN (${numbered(reports, 1)})`, values: reports.map(({ id }) => id) };
  return true;
}

const idRow = z.object({ id: z.string() });

/** The parameters of a list, the first of them with the number `first`. */
const numbered = (list: readonly unknown[], first: number): string => list.map((_, n) => `@${first + n}`).join(", ");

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

/** `p`: the row of an account in `user_profile`. One that never chose anything there has none. */
const LETTERS_FROM_SQL = "COALESCE(p.letters_from, 'all') AS letters_from";
const lettersFromColumn = { letters_from: z.enum(LETTERS_FROM) };

/** What @1 needs to write to @2. @3, @4: the two as `pairOf` puts them; @5: `metSince`; @6: `keptSince`. */
const BETWEEN_SQL = `
  SELECT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.user_id = @1 AND b.blocked_id = @2) OR (b.user_id = @2 AND b.blocked_id = @1)) AS blocked,
         ${LETTERS_FROM_SQL},
         EXISTS (SELECT 1 FROM friendships f WHERE f.user_a = @3 AND f.user_b = @4 AND f.state = 'friends') AS friends,
         EXISTS (SELECT 1 FROM team_members m JOIN team_members n ON n.team_id = m.team_id WHERE m.user_id = @1 AND n.user_id = @2) AS same_team,
         EXISTS (SELECT 1 FROM table_meetings m WHERE m.user_id = @1 AND m.other_id = @2 AND m.met_at > @5) AS met_today,
         t.id AS talk_id, t.state, t.started_by = @1 AS started_by_me
    FROM users me
    JOIN users u ON u.id = @2
    LEFT JOIN user_profile p ON p.user_id = u.id
    LEFT JOIN letter_threads t ON t.low_id = @3 AND t.high_id = @4 AND t.last_at > @6
   WHERE me.id = @1`;

const MET_SQL = `
  SELECT ${PERSON_COLUMNS} FROM table_meetings m JOIN users u ON u.id = m.other_id
   WHERE m.user_id = @1 AND m.met_at > @2 AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.user_id = @1 AND b.blocked_id = u.id)
   ORDER BY m.met_at DESC, u.id`;

/** SQLite has no truth values: there it is 0 or 1. */
const flag = z.union([z.boolean(), z.number()]).transform(Boolean);
const letterColumns = { created_at: integer, mine: flag, text: z.string() };
const letterRow = z.object({ seq: integer, ...letterColumns }).transform(({ created_at, ...letter }): social.Letter => ({ ...letter, at: created_at }));

const REPORTS_SQL = `
  SELECT r.id, r.reason, r.copy, r.created_at, r.closed_at, r.reporter_id, r.reported_id, a.username AS reporter, b.username AS reported
    FROM letter_reports r LEFT JOIN users a ON a.id = r.reporter_id LEFT JOIN users b ON b.id = r.reported_id`;

const copyOfTalk: z.ZodType<ReportCopy> = z.object({
  names: z.object({ reporter: z.string(), reported: z.string() }),
  letters: z.array(z.object({ by: z.enum(["reporter", "reported"]), at: z.number(), text: z.string() }))
});

const reportRow = z
  .object({
    id: z.string(),
    reason: z.string(),
    /** SQLite keeps it as a text. */
    copy: z.preprocess((copy): unknown => (typeof copy === "string" ? JSON.parse(copy) : copy), copyOfTalk),
    created_at: integer,
    closed_at: integer.nullable(),
    reporter_id: z.string().nullable(),
    reported_id: z.string().nullable(),
    reporter: z.string().nullable(),
    reported: z.string().nullable()
  })
  .transform(
    ({ copy: { names, letters }, ...row }): Report => ({
      id: row.id,
      reporter: { id: row.reporter_id, name: row.reporter ?? names.reporter },
      reported: { id: row.reported_id, name: row.reported ?? names.reported },
      reason: row.reason,
      at: row.created_at,
      closedAt: row.closed_at,
      letters
    })
  );

const SUMS_SQL = `
  SELECT (SELECT COUNT(*) FROM letter_threads WHERE low_id = @1 OR high_id = @1) AS talks,
         (SELECT COUNT(*) FROM letters l JOIN letter_threads t ON t.id = l.thread_id WHERE (t.low_id = @1 OR t.high_id = @1) AND l.author_id = @1) AS written,
         (SELECT COUNT(*) FROM letter_reports WHERE reporter_id = @1) AS made,
         (SELECT COUNT(*) FROM letter_reports WHERE reported_id = @1) AS of_it`;
const sumsRow = z
  .object({ talks: integer, written: integer, made: integer, of_it: integer })
  .transform(({ talks, written, made, of_it }): LetterSums => ({ talks, written, reportsMade: made, reportsOfIt: of_it }));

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

const betweenRow = z
  .object({ blocked: flag, ...lettersFromColumn, friends: flag, same_team: flag, met_today: flag, talk_id: z.string().nullable(), state: talkState.nullable(), started_by_me: flag.nullable() })
  .transform(
    ({ talk_id: id, state, started_by_me: startedByMe, ...row }): Between => ({
      blocked: row.blocked,
      lettersFrom: row.letters_from,
      friends: row.friends,
      sameTeam: row.same_team,
      metToday: row.met_today,
      talk: id === null || state === null || startedByMe === null ? null : { id, state, startedByMe }
    })
  );
