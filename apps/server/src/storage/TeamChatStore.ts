import { FIRST_BONUS_LEVEL, social, TEAM_CONFIG } from "@domino-poker/shared";
import { z } from "zod";

import { integer } from "../cup/cupRows.js";
import { DAY_MS } from "../time/utcDay.js";
import type { FriendPerson } from "./FriendStore.js";
import { person, PERSON_COLUMNS } from "./ReferralStore.js";
import { holdAccounts, rowsOf, type Script, type ScriptRunner } from "./script.js";

/** An account and the team whose chat it wants to read. */
export interface Reader {
  readonly userId: string;
  readonly teamId: string;
}

/** What a member says to their team. */
export interface Message extends Reader {
  /** Made by the page for one press of the button, and sent again with it: one press is one line. */
  readonly sentId: string;
  /** As the others will read it. */
  readonly text: string;
}
export interface Said {
  readonly line: social.TeamLine;
  /** False: this press had said it before, and `line` is the one from then. */
  readonly isNew: boolean;
}

/** What has become of a request for coins. */
export interface RequestOutcome {
  readonly requestId: string;
  readonly state: "open" | "approved" | "declined" | "cancelled" | "expired";
  /** Coins, if it is approved: maybe fewer than were asked for. */
  readonly granted: number | null;
  /** Why it was declined, if the leader wrote that. Only for the one who had asked. */
  readonly answer: string | null;
}

/** The chat of a team as one of its members reads it. */
export interface OwnChat {
  readonly teamId: string;
  /** All that is kept, in the order of their numbers. */
  readonly lines: readonly social.TeamLine[];
  /** Of the requests these lines tell of. That of an account that is gone is not among them. */
  readonly requests: readonly RequestOutcome[];
  /** Up to which line the member has read; 0: nothing yet. */
  readonly readSeq: number;
}

/** A line, and whose accounts are in it: for the server alone, to know who is told and how. */
export interface ToldLine {
  readonly line: social.TeamLine;
  /** Who said it, or of whom it tells. */
  readonly authorId: string | null;
  /** Who did that to them. */
  readonly byId: string | null;
}
/** What is new in a chat. */
export interface ChatNews {
  readonly lines: readonly ToldLine[];
  /** Requests that wait no more, by whom they were. Their `answer` is for that account alone. */
  readonly ended: readonly (RequestOutcome & { readonly askerId: string })[];
}

export interface ReadUpTo {
  readonly readSeq: number;
  /** False: the member had read so far before. */
  readonly isNew: boolean;
}

/**
 * The chat of each team (`team_messages`, migration 0042): what its members say, and what happens in it. The line of a
 * deed is written in the deed's own transaction (`writeLine`), so the chat and the books of the bank never differ.
 *
 * Only members read, and each question asks that itself: whoever is out of the team by then gets nothing. The last
 * `chatKept` lines are there, and none that is older than `chatDays`, but for those with `keep`, which stay for good. A new
 * line pushes the oldest one out; `forgetOldLines` is for the teams in which nobody writes any more.
 *
 * Whoever writes or takes away lines holds the team's row, in the order of locks of `TeamStore`. So the lines have the order
 * in which they were written, whichever server wrote them: once a line can be read, none comes before it any more.
 *
 * What a member has said is in no error of this class, but it may be in one of the database: only its kind goes into a log.
 */
export class TeamChatStore {
  private readonly db: { runScript<T>(script: Script<T>): Promise<T> };

  constructor(db: ScriptRunner) {
    this.db = { runScript: (script) => db.runScript(script, () => true) };
  }

  say(message: Message, now: number): Promise<Said | "not_member"> {
    return this.db.runScript(say(message, now));
  }

  /** The chat of the team the account is in, if it is in one. */
  read(userId: string, now: number): Promise<OwnChat | undefined> {
    return this.db.runScript(read(userId, now));
  }

  /** The member has read up to this line. It never goes back, and a number that no line has yet changes nothing. */
  readUpTo(reader: Reader, seq: number): Promise<ReadUpTo | "not_member"> {
    return this.db.runScript(readUpTo(reader, seq));
  }

  /**
   * The lines from after one number up to another, and what became of these requests; with them come those that ended because
   * the lines tell that somebody is out of the team. Nobody is asked for here: who may be told is the caller's to know.
   */
  news(teamId: string, { after, upTo }: { readonly after: number; readonly upTo: number }, requestIds: readonly string[]): Promise<ChatNews> {
    return this.db.runScript(news(teamId, after, upTo, requestIds));
  }

  /** The words somebody chose in a line: what they said, or what they asked for coins for. Nothing if it has none, or is not for this account to read. */
  wordsOf(reader: Reader, seq: number, now: number): Promise<string | undefined> {
    return this.db.runScript(wordsOf(reader, seq, now));
  }

  /** The teams, closed ones too, with a line that is too old by `now`. */
  async withOldLines(now: number): Promise<readonly string[]> {
    const rows = await this.db.runScript(rowsOf(z.object({ team_id: z.string() }), { sql: `SELECT DISTINCT team_id FROM team_messages WHERE keep = 0 AND created_at <= @1`, values: [keptSince(now)] }));
    return rows.map(({ team_id }) => team_id);
  }

  async forgetOldLines(teamId: string, now: number): Promise<void> {
    await this.db.runScript(forgetOldLines(teamId, now));
  }
}

/** A line that is not younger is too old. */
export const keptSince = (now: number): number => now - TEAM_CONFIG.chatDays * DAY_MS;
/** True of a line `l` that can still be read. `since`: a parameter, `keptSince`. */
const isKept = (since: string): string => `(l.keep = 1 OR l.created_at > ${since})`;
/** How many lines are new to a member `m`. What is about themself is not, and neither is what they did to another. Parameter: `keptSince`. */
export const unreadBy = (since: string): string => `
  (SELECT COUNT(*) FROM team_messages l WHERE l.team_id = m.team_id AND l.seq > m.read_seq AND ${isKept(since)}
      AND COALESCE(l.author_id, '') <> m.user_id AND COALESCE(l.data -> 'by' ->> 'id', '') <> m.user_id)`;

/** Nobody else writes into this chat before the end of the transaction, or changes who is in the team. */
function* holdChat(teamId: string): Script<void> {
  yield { sql: `SELECT id FROM teams WHERE id = @1`, values: [teamId], lock: "FOR UPDATE" };
}

function* say({ userId, teamId, sentId, text }: Message, now: number): Script<Said | "not_member"> {
  yield* holdChat(teamId);
  yield* holdAccounts([userId]);
  // Nobody is a member of a closed team, and neither is an account that is gone.
  if ((yield* readSeqOf({ userId, teamId })) === undefined) return "not_member";
  const find = (): Script<readonly LineRow[]> =>
    rowsOf(lineRow, { sql: `SELECT ${LINE_COLUMNS} FROM team_messages l WHERE l.team_id = @1 AND l.author_id = @2 AND l.sent_id = @3`, values: [teamId, userId, sentId] });
  let rows = yield* find();
  const isNew = rows.length === 0;
  if (isNew) {
    yield* addLine(teamId, { kind: "text", authorId: userId, text, sentId }, now);
    rows = yield* find();
  }
  const [line] = yield* toLines(rows, []);
  return { line: line!, isNew };
}

function* readSeqOf({ userId, teamId }: Reader): Script<number | undefined> {
  const [row] = yield* rowsOf(z.object({ read_seq: integer }), { sql: `SELECT read_seq FROM team_members WHERE user_id = @1 AND team_id = @2`, values: [userId, teamId] });
  return row?.read_seq;
}

/** One question tells who reads and what: nothing that is said after they have left can be in it. */
function* read(userId: string, now: number): Script<OwnChat | undefined> {
  const rows = yield* rowsOf(z.union([lineRow.extend(seat), z.object({ ...seat, seq: z.null() })]), {
    sql: `SELECT m.team_id, m.read_seq, ${LINE_COLUMNS} FROM team_members m LEFT JOIN team_messages l ON l.team_id = m.team_id AND ${isKept("@2")}
           WHERE m.user_id = @1 ORDER BY l.seq`,
    values: [userId, keptSince(now)]
  });
  const [first] = rows;
  if (first === undefined) return undefined;
  const lines = rows.filter((row) => row.seq !== null);
  const requests = yield* requestsOf(lines.map((row) => row.request_id));
  return {
    teamId: first.team_id,
    lines: yield* toLines(lines, requests),
    requests: requests.map((row) => ({ ...outcomeOf(row), answer: row.user_id === userId ? row.answer : null })),
    readSeq: first.read_seq
  };
}

/** One row and no other lock: whoever holds it waits for nothing, so nobody can wait for this in a circle. */
function* readUpTo(reader: Reader, seq: number): Script<ReadUpTo | "not_member"> {
  const moved = yield* rowsOf(z.object({ read_seq: integer }), {
    sql: `UPDATE team_members SET read_seq = @3
           WHERE user_id = @1 AND team_id = @2 AND read_seq < @3 AND (SELECT last_seq FROM teams WHERE id = @2) >= @3 RETURNING read_seq`,
    values: [reader.userId, reader.teamId, seq]
  });
  if (moved.length > 0) return { readSeq: seq, isNew: true };
  const readSeq = yield* readSeqOf(reader);
  return readSeq === undefined ? "not_member" : { readSeq, isNew: false };
}

function* news(teamId: string, after: number, upTo: number, requestIds: readonly string[]): Script<ChatNews> {
  const rows = yield* rowsOf(lineRow, { sql: `SELECT ${LINE_COLUMNS} FROM team_messages l WHERE l.team_id = @1 AND l.seq > @2 AND l.seq <= @3 ORDER BY l.seq`, values: [teamId, after, upTo] });
  const ended = new Set(requestIds);
  for (const { kind, author_id } of rows) if (author_id !== null && (kind === "left" || kind === "removed")) (yield* lastCancelled(teamId, author_id)).forEach(({ id }) => ended.add(id));
  const requests = yield* requestsOf([...ended, ...rows.map((row) => row.request_id)]);
  const lines = yield* toLines(rows, requests);
  return {
    lines: lines.map((line, n) => ({ line, authorId: rows[n]!.author_id, byId: rows[n]!.data.by?.id ?? null })),
    ended: requests.filter(({ id }) => ended.has(id)).map((row) => ({ ...outcomeOf(row), askerId: row.user_id }))
  };
}

/** The request that waited when somebody left; if none did, an older one that they took back. */
const lastCancelled = (teamId: string, userId: string): Script<readonly { readonly id: string }[]> =>
  rowsOf(z.object({ id: z.string() }), {
    sql: `SELECT id FROM team_requests WHERE team_id = @1 AND user_id = @2 AND state = 'cancelled' ORDER BY decided_at DESC, id LIMIT 1`,
    values: [teamId, userId]
  });

function* wordsOf({ userId, teamId }: Reader, seq: number, now: number): Script<string | undefined> {
  const [row] = yield* rowsOf(z.object({ words: z.string().nullable() }), {
    sql: `SELECT CASE WHEN l.kind = 'request' THEN r.reason ELSE l.text END AS words
            FROM team_members m JOIN team_messages l ON l.team_id = m.team_id LEFT JOIN team_requests r ON r.id = l.request_id
           WHERE m.user_id = @1 AND m.team_id = @2 AND l.seq = @3 AND ${isKept("@4")}`,
    values: [userId, teamId, seq, keptSince(now)]
  });
  return row?.words ?? undefined;
}

function* forgetOldLines(teamId: string, now: number): Script<void> {
  yield* holdChat(teamId);
  yield* forget(`team_id = @1 AND keep = 0 AND created_at <= @2`, [teamId, keptSince(now)]);
}

/**
 * Takes lines out of a chat that is held. Whose they are is held first: the deletion of an account takes its name off all of
 * its lines in an order of its own, and each of the two could have a line the other waits for.
 */
function* forget(which: string, values: readonly (string | number)[]): Script<void> {
  yield { sql: `SELECT id FROM users WHERE id IN (SELECT author_id FROM team_messages WHERE ${which})`, values, lock: "FOR KEY SHARE" };
  yield { sql: `DELETE FROM team_messages WHERE ${which}`, values };
}

/** A member as a line names them. */
interface Named {
  readonly userId: string;
  readonly name: string;
}

interface LineDetails {
  readonly by?: Named | undefined;
  /** Coins. */
  readonly amount?: number;
  /** The request it is about: what it was for, and what became of it, is read there. */
  readonly requestId?: string | undefined;
  /** When a disbanded team closes. */
  readonly closesAt?: number;
  /** Whether a member has saved the team; else its leader called it off. */
  readonly saved?: boolean;
}

/** What happens to a member, or what they do. */
type EventKind = Exclude<social.TeamLineKind, "text" | "level" | "renamed" | "unknown">;

/**
 * Says in the chat of a team that is held what has happened to a member or what they did, and `by` whom: to them the line is
 * no news. Not every kind of line tells that (`teamLineSchema`). The line keeps the names when the accounts are gone.
 */
export function writeLine(teamId: string, kind: EventKind, { userId, name }: Named, now: number, { by, requestId, ...numbers }: LineDetails = {}): Script<void> {
  const data = JSON.stringify({ name, by: by && { id: by.userId, name: by.name }, ...numbers });
  return addLine(teamId, { kind, authorId: userId, data, requestId }, now);
}

/** Says in the chat of a team that is held that the house changed its name, tag or crest. It is news to every member. */
export const writeRenamed = (teamId: string, now: number): Script<void> => addLine(teamId, { kind: "renamed", authorId: null }, now);

/** Says in the chat of a team that is held that its crystal has grown from one level to another: a line for each, those that opened a bonus for good. */
export function* writeLevels(teamId: string, from: number, to: number, now: number): Script<void> {
  for (let level = from + 1; level <= to; level += 1) {
    yield* addLine(teamId, { kind: "level", authorId: null, data: JSON.stringify({ level }), isForGood: level >= FIRST_BONUS_LEVEL }, now);
  }
}

interface NewLine {
  readonly kind: string;
  /** Null: it tells of nobody. */
  readonly authorId: string | null;
  readonly text?: string;
  readonly data?: string;
  readonly requestId?: string | undefined;
  readonly sentId?: string;
  /** It stays when old lines go. */
  readonly isForGood?: boolean;
}

/** The one way a line comes into a chat. The team is held, and so is the account, if there is one. */
function* addLine(teamId: string, { kind, authorId, text, data, requestId, sentId, isForGood = false }: NewLine, now: number): Script<void> {
  const [team] = yield* rowsOf(z.object({ last_seq: integer }), { sql: `UPDATE teams SET last_seq = last_seq + 1 WHERE id = @1 RETURNING last_seq`, values: [teamId] });
  const seq = team!.last_seq;
  if (seq > TEAM_CONFIG.chatKept) yield* forget(`team_id = @1 AND keep = 0 AND seq <= @2`, [teamId, seq - TEAM_CONFIG.chatKept]);
  yield {
    sql: `INSERT INTO team_messages (team_id, seq, kind, author_id, text, data, request_id, sent_id, keep, created_at) VALUES (@1, @2, @3, @4, @5, @6, @7, @8, @9, @10)`,
    values: [teamId, seq, kind, authorId, text ?? null, data ?? null, requestId ?? null, sentId ?? null, isForGood ? 1 : 0, now]
  };
}

const LINE_COLUMNS = "l.seq, l.kind, l.author_id, l.text, l.data, l.request_id, l.created_at";
/** What `writeLine` has put into `data`. JSON comes back from PostgreSQL read already, and from SQLite as its text. */
const details = z
  .unknown()
  .transform((value): unknown => (typeof value === "string" ? JSON.parse(value) : value))
  .pipe(z.looseObject({ name: z.string(), by: z.object({ id: z.string(), name: z.string() }).optional() }).partial());
const lineRow = z.object({
  seq: integer,
  kind: z.string(),
  author_id: z.string().nullable(),
  text: z.string().nullable(),
  // A later release may write something else there: then the line says nothing here, and hides no other.
  data: details.catch({}),
  request_id: z.string().nullable(),
  created_at: integer
});
type LineRow = z.output<typeof lineRow>;
const seat = { team_id: z.string(), read_seq: integer };

const requestRow = z.object({
  id: z.string(),
  user_id: z.string(),
  reason: z.string(),
  state: z.enum(["open", "approved", "declined", "cancelled", "expired"]),
  granted: integer.nullable(),
  answer: z.string().nullable()
});
type RequestRow = z.output<typeof requestRow>;
const outcomeOf = ({ id, state, granted, answer }: RequestRow): RequestOutcome => ({ requestId: id, state, granted, answer });

/** The first first. */
function* requestsOf(requestIds: readonly (string | null)[]): Script<readonly RequestRow[]> {
  const ids = requestIds.filter((id) => id !== null);
  if (ids.length === 0) return [];
  return yield* rowsOf(requestRow, {
    sql: `SELECT id, user_id, reason, state, granted, answer FROM team_requests WHERE id IN (${placesFor(ids)}) ORDER BY created_at, id`,
    values: ids
  });
}

/** Lines as they go out: people by their public key, and nothing in them that `teamLineSchema` does not name. */
function* toLines(rows: readonly LineRow[], requests: readonly RequestRow[]): Script<readonly social.TeamLine[]> {
  const people = yield* peopleOf(rows.flatMap(({ author_id, data }) => [author_id, data.by?.id ?? null]));
  const find = (id: string | null | undefined): FriendPerson | undefined => people.find((one) => one.userId === id);
  return rows.map(({ seq, kind, created_at, author_id, text, data, request_id }) => {
    const author = find(author_id);
    return social.teamLineSchema.parse({
      ...data,
      seq,
      at: created_at,
      kind,
      text,
      author: author === undefined ? null : { u: author.publicKey, name: author.name, avatar: author.avatar },
      player: { u: author?.publicKey ?? null, name: data.name },
      by: data.by === undefined ? null : { u: find(data.by.id)?.publicKey ?? null, name: data.by.name },
      requestId: request_id,
      // It went with the account that had asked.
      reason: requests.find(({ id }) => id === request_id)?.reason ?? ""
    });
  });
}

/** Those of the accounts that are there. */
export function* peopleOf(userIds: readonly (string | null)[]): Script<readonly FriendPerson[]> {
  const ids = [...new Set(userIds.filter((id) => id !== null))];
  if (ids.length === 0) return [];
  return yield* rowsOf(person, { sql: `SELECT ${PERSON_COLUMNS} FROM users u WHERE u.id IN (${placesFor(ids)})`, values: ids });
}

const placesFor = (values: readonly unknown[]): string => values.map((_, n) => `@${n + 1}`).join(", ");
