import { FRIENDS_CONFIG, type PublicKey } from "@domino-poker/shared";
import { z } from "zod";

import { avatarOf, personColumns } from "../cup/cupRows.js";
import { holdWallets, rowsOf, type Script, type ScriptRunner } from "./script.js";

/** What the other one hears of a deed. "gone": a friendship or an ask is not there any more. */
export type FriendNews = "asked" | "accepted" | "gone";

/** What became of a deed between two accounts. */
export interface FriendDeed<Answer extends string> {
  /** For the one who did it. It never tells that the other one has blocked them: then it is what they would have got anyway. */
  readonly answer: Answer;
  /** Null when nothing changed for the other one, or when they are not to know. */
  readonly news: FriendNews | null;
}

type Full = "own_full" | "their_full";
export type AskAnswer = "asked" | "friends" | "already_friends" | "you_blocked" | Full;
export type ReplyAnswer = "friends" | "declined" | "gone" | Full;
/** What every deed can be answered with. "gone": the other account, or what the deed was about, is not there (any more). */
type Always = "yourself" | "gone";

/** An account as another one's list shows it; the id is for the server alone. */
export interface FriendPerson {
  readonly userId: string;
  readonly publicKey: PublicKey;
  readonly name: string;
  readonly avatar: string;
}

export interface FriendList {
  readonly friends: readonly FriendPerson[];
  /** Whom the account has asked and who has not answered. */
  readonly asked: readonly FriendPerson[];
  /** Who has asked the account and waits. */
  readonly asking: readonly FriendPerson[];
  readonly blocked: readonly FriendPerson[];
}

/**
 * Friends and blocks (migration 0040). An ask of somebody who is blocked is kept like any other, so that they
 * find it on their own list, but the one who blocked them is neither told of it nor shown it.
 */
export class FriendStore {
  constructor(private readonly db: ScriptRunner) {}

  /** Two who ask each other are friends. Only friends count for the limit, on both sides; an ask takes no place. */
  ask(me: string, other: string, now: number): Promise<FriendDeed<AskAnswer | Always>> {
    return this.between(me, other, askToBeFriends(me, other, now));
  }

  /** The answer to the other one's ask. One that can not be accepted now, for a list is full, goes on waiting. */
  answer(me: string, other: string, accept: boolean, now: number): Promise<FriendDeed<ReplyAnswer | Always>> {
    return this.between(me, other, answer(me, other, accept, now));
  }

  /** Ends the friendship, or takes back the own ask. */
  remove(me: string, other: string, now: number): Promise<FriendDeed<"removed" | Always>> {
    return this.between(me, other, remove(me, other, now));
  }

  /** To the other one it looks as if they had been removed or declined. */
  block(me: string, other: string, now: number): Promise<FriendDeed<"blocked" | Always>> {
    return this.between(me, other, block(me, other, now));
  }

  /** What the other one asked meanwhile is on the list from now on. */
  unblock(me: string, other: string, now: number): Promise<FriendDeed<"unblocked" | Always>> {
    return this.between(me, other, unblock(me, other, now));
  }

  /** Everybody the account has to do with, on each list the first first. */
  async list(userId: string): Promise<FriendList> {
    const people = await this.db.runScript(rowsOf(listedPerson, { sql: LIST_SQL, values: [userId] }), () => true);
    const on = (list: keyof FriendList): readonly FriendPerson[] => people.filter((one) => one.list === list).map(({ person }) => person);
    return { friends: on("friends"), asked: on("asked"), asking: on("asking"), blocked: on("blocked") };
  }

  /** The ids of the account's friends. */
  friendsOf(userId: string): Promise<readonly string[]> {
    return this.db.runScript(friendsOf(userId), () => true);
  }

  private async between<Answer extends string>(me: string, other: string, deed: Script<FriendDeed<Answer>>): Promise<FriendDeed<Answer | Always>> {
    if (me === other) return said("yourself");
    try {
      return await this.db.runScript(deed, () => true);
    } catch (error) {
      // For an account deleted meanwhile no wallet can be held and no row written: the database refuses both.
      if (await this.db.runScript(bothThere(me, other), () => true)) throw error;
      return said("gone");
    }
  }
}

const said = <Answer extends string>(answer: Answer, news: FriendNews | null = null): FriendDeed<Answer> => ({ answer, news });

/** The one order in which two accounts share a row, of a friendship or of a talk, whoever of them began it. */
export const pairOf = (one: string, other: string): readonly [string, string] => (one < other ? [one, other] : [other, one]);

const pairRow = z.object({ state: z.enum(["asked", "friends"]), asked_by: z.string() });

interface Between {
  readonly row: z.infer<typeof pairRow> | undefined;
  /** Which of the two has blocked the other. */
  readonly blockers: readonly string[];
}

/** What is between two accounts. Both are held: nobody else changes it, or the number of friends of either, before the transaction ends. */
function* hold(me: string, other: string, now: number): Script<Between> {
  yield* holdWallets([me, other], now);
  const [row] = yield* rowsOf(pairRow, { sql: `SELECT state, asked_by FROM friendships WHERE user_a = @1 AND user_b = @2`, values: pairOf(me, other) });
  const blocks = yield* rowsOf(z.object({ user_id: z.string() }), {
    sql: `SELECT user_id FROM user_blocks WHERE (user_id = @1 AND blocked_id = @2) OR (user_id = @2 AND blocked_id = @1)`,
    values: [me, other]
  });
  return { row, blockers: blocks.map((block) => block.user_id) };
}

/** `FriendStore.ask` as a part of a longer transaction: once from each side it makes two accounts friends there. */
export function* askToBeFriends(me: string, other: string, now: number): Script<FriendDeed<AskAnswer>> {
  const { row, blockers } = yield* hold(me, other, now);
  if (blockers.includes(me)) return said("you_blocked");
  if (row?.state === "friends") return said("already_friends");
  if (row?.asked_by === me) return said("asked");
  if (row !== undefined) return yield* befriend(me, other, now);
  const full = yield* whoIsFull(me, other);
  if (full !== null) return said(full);
  yield {
    sql: `INSERT INTO friendships (user_a, user_b, asked_by, state, created_at) VALUES (@1, @2, @3, 'asked', @4)`,
    values: [...pairOf(me, other), me, now]
  };
  return said("asked", blockers.includes(other) ? null : "asked");
}

function* answer(me: string, other: string, accept: boolean, now: number): Script<FriendDeed<ReplyAnswer>> {
  const { row, blockers } = yield* hold(me, other, now);
  if (accept && row?.state === "friends") return said("friends");
  if (row?.state !== "asked" || row.asked_by !== other || blockers.includes(me)) return said("gone");
  if (accept) return yield* befriend(me, other, now);
  yield drop(me, other);
  return said("declined", "gone");
}

function* remove(me: string, other: string, now: number): Script<FriendDeed<"removed" | "gone">> {
  const { row, blockers } = yield* hold(me, other, now);
  if (row === undefined || (row.state === "asked" && row.asked_by === other)) return said("gone");
  yield drop(me, other);
  return said("removed", blockers.includes(other) ? null : "gone");
}

function* block(me: string, other: string, now: number): Script<FriendDeed<"blocked">> {
  const { row, blockers } = yield* hold(me, other, now);
  if (blockers.includes(me)) return said("blocked");
  yield { sql: `INSERT INTO user_blocks (user_id, blocked_id, created_at) VALUES (@1, @2, @3)`, values: [me, other, now] };
  yield drop(me, other);
  return said("blocked", row === undefined || blockers.includes(other) ? null : "gone");
}

function* unblock(me: string, other: string, now: number): Script<FriendDeed<"unblocked" | "gone">> {
  const { blockers } = yield* hold(me, other, now);
  if (!blockers.includes(me)) return said("gone");
  yield { sql: `DELETE FROM user_blocks WHERE user_id = @1 AND blocked_id = @2`, values: [me, other] };
  return said("unblocked");
}

/** Turns the other one's ask into a friendship, if both have a place left. */
function* befriend(me: string, other: string, now: number): Script<FriendDeed<"friends" | Full>> {
  const full = yield* whoIsFull(me, other);
  if (full !== null) return said(full);
  yield { sql: `UPDATE friendships SET state = 'friends', accepted_at = @3 WHERE user_a = @1 AND user_b = @2`, values: [...pairOf(me, other), now] };
  return said("friends", "accepted");
}

const drop = (me: string, other: string) => ({ sql: `DELETE FROM friendships WHERE user_a = @1 AND user_b = @2`, values: pairOf(me, other) });

function* whoIsFull(me: string, other: string): Script<Full | null> {
  if ((yield* friendsOf(me)).length >= FRIENDS_CONFIG.maxFriends) return "own_full";
  return (yield* friendsOf(other)).length >= FRIENDS_CONFIG.maxFriends ? "their_full" : null;
}

function* friendsOf(userId: string): Script<readonly string[]> {
  const rows = yield* rowsOf(z.object({ friend_id: z.string() }), {
    sql: `SELECT CASE WHEN user_a = @1 THEN user_b ELSE user_a END AS friend_id FROM friendships WHERE (user_a = @1 OR user_b = @1) AND state = 'friends'`,
    values: [userId]
  });
  return rows.map((row) => row.friend_id);
}

function* bothThere(me: string, other: string): Script<boolean> {
  return (yield* rowsOf(z.object({ id: z.string() }), { sql: `SELECT id FROM users WHERE id IN (@1, @2)`, values: [me, other] })).length === 2;
}

/** `list` says which of the account's lists a person stands on. An ask of somebody it has blocked stands on none. */
const LIST_SQL = `
  SELECT p.list, u.id AS user_id, u.public_key, u.username, u.avatar, u.updated_at AS avatar_version
    FROM (SELECT CASE WHEN state = 'friends' THEN 'friends' WHEN asked_by = @1 THEN 'asked' ELSE 'asking' END AS list,
                 CASE WHEN user_a = @1 THEN user_b ELSE user_a END AS other_id,
                 created_at AS since
            FROM friendships WHERE user_a = @1 OR user_b = @1
          UNION ALL
          SELECT 'blocked', blocked_id, created_at FROM user_blocks WHERE user_id = @1) p
    JOIN users u ON u.id = p.other_id
   WHERE p.list <> 'asking' OR NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.user_id = @1 AND b.blocked_id = p.other_id)
   ORDER BY p.since, u.id`;

const listedPerson = z
  .object({ list: z.enum(["friends", "asked", "asking", "blocked"]), ...personColumns, username: z.string() })
  .transform((row) => ({ list: row.list, person: { userId: row.user_id, publicKey: row.public_key, name: row.username, avatar: avatarOf(row) } }));
