import { createHash, randomBytes, randomUUID } from "node:crypto";

import { CODE_ALPHABET, INVITE_CODE_LENGTH, TEAM_PRICE } from "@domino-poker/shared";
import { z } from "zod";

import { integer } from "../cup/cupRows.js";
import type { CheckedName } from "../teams/teamName.js";
import { DAY_MS, utcDayKey } from "../time/utcDay.js";
import { whoIsThere } from "./ParcelStore.js";
import { holdWallets, moveCoins, rowsOf, type Script, type ScriptRunner } from "./script.js";

/** A name or a tag as `teamName` and `teamTag` let it pass. It is not looked at again here. */
type Usable = Extract<CheckedName, { readonly ok: true }>;

export interface NewTeam {
  readonly founderId: string;
  /** Made by the page for one press of the button, and sent again with it: one press founds one team. */
  readonly pressId: string;
  readonly name: Usable;
  readonly tag: Usable;
  /** The code of its design. */
  readonly crest: string;
}

export interface Founded {
  readonly teamId: string;
  /** What the founder has now. */
  readonly balance: number;
  /** False: this press had founded the team before, and nothing was taken now. */
  readonly isNew: boolean;
}
/** "gone": the account is not there (any more). */
export type FoundRefusal = "gone" | "in_team" | "name_taken" | "tag_taken" | "insufficient_coins";

export interface Left {
  /** Nobody is in the team any more: it is closed, and what was in its bank is burned. */
  readonly closed: boolean;
}
export type LeaveRefusal = "not_member";

/**
 * Teams, who is in them, and their bank (migration 0042).
 *
 * Every transaction that changes a team takes its locks in this order:
 *
 *   cups -> the team's row -> wallets -> accounts -> every other row
 *
 * - The team's row (`holdTeam`): whatever is read of a team after it stays true to the end. Founding has none to hold yet
 *   and writes its own there; so it waits for whoever founds a team of the same name, while it holds nothing they need.
 * - Wallets, all of them at once (`holdWallets`), if coins of an account move.
 * - Accounts (`holdAccount`, `holdMembers`), before a row of theirs is changed and before one is written that names them.
 *
 * The deletion of an account takes its cups, its wallet and the account, and then every row that names it. Who holds such a
 * row already and asks for the wallet or the account only now waits for the deletion, which waits for them. What is read
 * before the locks may be old: it is read again, or the write itself decides.
 */
export class TeamStore {
  private readonly db: ScriptRunner;

  constructor(
    db: ScriptRunner,
    private readonly newCode: () => string = newInviteCode
  ) {
    this.db = { runScript: (script) => db.runScript(script, isDone) };
  }

  /** Founds a team with its founder as the only member. `TEAM_PRICE` is taken and gone. */
  found(team: NewTeam, now: number): Promise<Founded | FoundRefusal> {
    return whoIsThere(this.db, () => found(team, this.newCode, now));
  }

  /** `teamId`: the team the player saw. A press that comes late does not put them out of the one they are in by then. */
  leave(userId: string, teamId: string, now: number): Promise<Left | LeaveRefusal> {
    return whoIsThere(this.db, () => leave(userId, teamId, now));
  }
}

/** A deed is answered with what was done, or with one word that says why it was not: then nothing of it stays. */
const isDone = (answer: unknown): boolean => typeof answer !== "string";

const newInviteCode = (): string => Array.from(randomBytes(INVITE_CODE_LENGTH), (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");

/** So a press sent again finds the team it has founded, and no other account's press can ever be taken for it. */
const teamIdOf = ({ founderId, pressId }: NewTeam): string => createHash("sha256").update(`${founderId}:${pressId}`).digest("base64url").slice(0, 22);

interface Member {
  readonly userId: string;
  readonly name: string;
}

function* found(team: NewTeam, newCode: () => string, now: number): Script<Founded | FoundRefusal> {
  const { founderId } = team;
  const teamId = teamIdOf(team);
  const standing = yield* standingOf(team, teamId);
  if (standing === "founded") return { teamId, balance: (yield* holdWallets([founderId], now)).get(founderId)!, isNew: false };
  if (standing !== "free") return standing;
  // Nothing was written: somebody was faster, which can be seen now, or only the invite code is another team's.
  if (!(yield* writeTeam(team, teamId, newCode(), now))) return yield* found(team, newCode, now);
  yield* holdWallets([founderId], now);
  const founder = yield* holdAccount(founderId);
  if (founder === undefined) return "gone";
  const paid = yield* moveCoins({ userId: founderId, delta: -TEAM_PRICE, reason: "team_create", ref: teamId, minBalance: 0, now });
  if (!paid.ok) return "insufficient_coins";
  if (!(yield* addMember(teamId, founderId, now))) return "in_team";
  yield* writeLine(teamId, "created", founder, now);
  return { teamId, balance: paid.balance, isNew: true };
}

/** What a wish to found a team meets, as far as it can be seen without a lock. "founded": by the same press. */
function* standingOf({ founderId, name, tag }: NewTeam, teamId: string): Script<"founded" | "free" | Exclude<FoundRefusal, "insufficient_coins">> {
  const [row] = yield* rowsOf(z.object({ standing: z.enum(["founded", "in_team", "name_taken", "tag_taken", "free"]) }), {
    sql: `SELECT CASE WHEN EXISTS (SELECT 1 FROM teams WHERE id = @2) THEN 'founded'
                      WHEN EXISTS (SELECT 1 FROM team_members m WHERE m.user_id = u.id) THEN 'in_team'
                      WHEN EXISTS (SELECT 1 FROM teams WHERE name_key = @3 AND closed_at IS NULL) THEN 'name_taken'
                      WHEN EXISTS (SELECT 1 FROM teams WHERE tag_key = @4 AND closed_at IS NULL) THEN 'tag_taken'
                      ELSE 'free' END AS standing
            FROM users u WHERE u.id = @1`,
    values: [founderId, teamId, name.key, tag.key]
  });
  return row?.standing ?? "gone";
}

/** The books of the day before are closed: the team was not there on it. */
function* writeTeam({ founderId, name, tag, crest }: NewTeam, teamId: string, inviteCode: string, now: number): Script<boolean> {
  const written = yield* rowsOf(z.object({ id: z.string() }), {
    sql: `INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, closed_through, created_at)
          VALUES (@1, @2, @3, @4, @5, @6, @7, @8, @9, @10) ON CONFLICT DO NOTHING RETURNING id`,
    values: [teamId, name.text, name.key, tag.text, tag.key, crest, founderId, inviteCode, utcDayKey(now - DAY_MS), now]
  });
  return written.length > 0;
}

/** Makes an account that is held a member. False: it is in a team by now. Whom else it has asked, and how its last team ended, is over. */
function* addMember(teamId: string, userId: string, now: number): Script<boolean> {
  const added = yield* rowsOf(z.object({ user_id: z.string() }), {
    sql: `INSERT INTO team_members (user_id, team_id, joined_at) VALUES (@1, @2, @3) ON CONFLICT DO NOTHING RETURNING user_id`,
    values: [userId, teamId, now]
  });
  if (added.length === 0) return false;
  yield { sql: `DELETE FROM team_applications WHERE user_id = @1`, values: [userId] };
  yield { sql: `DELETE FROM team_departures WHERE user_id = @1`, values: [userId] };
  return true;
}

function* leave(userId: string, teamId: string, now: number): Script<Left | LeaveRefusal> {
  const team = yield* holdTeam(teamId);
  if (team === undefined) return "not_member";
  const members = yield* holdMembers(teamId);
  const leaver = members.find((member) => member.userId === userId);
  if (leaver === undefined) return "not_member";
  yield { sql: `DELETE FROM team_members WHERE user_id = @1`, values: [userId] };
  yield { sql: `UPDATE team_requests SET state = 'cancelled', decided_at = @2 WHERE user_id = @1 AND state = 'open'`, values: [userId, now] };
  // Seen already: nobody has to be told of what they did themselves.
  yield { sql: `INSERT INTO team_departures (user_id, team_id, left_at, how, seen) VALUES (@1, @2, @3, 'left', 1)`, values: [userId, teamId, now] };
  yield* writeLine(teamId, "left", leaver, now);

  const others = members.filter((member) => member !== leaver);
  const leader = leaderAmong(others, team.leader_id);
  if (leader === undefined) {
    yield* close(teamId, team.bank, userId, now);
    return { closed: true };
  }
  if (leader.userId !== team.leader_id) {
    yield { sql: `UPDATE teams SET leader_id = @2 WHERE id = @1`, values: [teamId, leader.userId] };
    yield* writeLine(teamId, "leader", leader, now);
  }
  return { closed: false };
}

/** Who leads now: the leader there is, or who joined first. Nobody only if nobody is left. */
const leaderAmong = (members: readonly Member[], leaderId: string): Member | undefined => members.find(({ userId }) => userId === leaderId) ?? members[0];

/** Ends a team in which nobody is any more. Nobody gets what is in its bank. */
function* close(teamId: string, bank: number, byId: string, now: number): Script<void> {
  if (bank > 0) yield* moveBank({ teamId, delta: -bank, reason: "burned", ref: teamId, memberId: null, byId }, now);
  yield { sql: `UPDATE teams SET closed_at = @2 WHERE id = @1`, values: [teamId, now] };
}

/** An open team, held to the end of the transaction: until then nobody else changes it, its members or its bank. */
function* holdTeam(teamId: string): Script<{ readonly leader_id: string; readonly bank: number } | undefined> {
  const [team] = yield* rowsOf(z.object({ leader_id: z.string(), bank: integer }), {
    sql: `SELECT leader_id, bank FROM teams WHERE id = @1 AND closed_at IS NULL`,
    values: [teamId],
    lock: "FOR UPDATE"
  });
  return team;
}

const memberRow = z.object({ id: z.string(), username: z.string() }).transform(({ id, username }): Member => ({ userId: id, name: username }));

/**
 * The members of a team that is held, who joined first first. None of their accounts is deleted before the end of the
 * transaction, and none that is being deleted is among them. Only the accounts are locked, not their rows in
 * `team_members`: a deletion that has the account would wait for those.
 */
function holdMembers(teamId: string): Script<readonly Member[]> {
  return rowsOf(memberRow, {
    sql: `SELECT u.id, u.username FROM users u WHERE u.id IN (SELECT user_id FROM team_members WHERE team_id = @1)
           ORDER BY (SELECT joined_at FROM team_members m WHERE m.user_id = u.id), u.id`,
    values: [teamId],
    lock: "FOR KEY SHARE"
  });
}

/** An account that is not deleted before the end of the transaction; none if it is by now. */
function* holdAccount(userId: string): Script<Member | undefined> {
  const [account] = yield* rowsOf(memberRow, { sql: `SELECT id, username FROM users WHERE id = @1`, values: [userId], lock: "FOR KEY SHARE" });
  return account;
}

interface BankMovement {
  readonly teamId: string;
  readonly delta: number;
  readonly reason: "burned";
  readonly ref: string;
  /** Whose coins they were or are now; null: nobody's. */
  readonly memberId: string | null;
  /** Who did it. */
  readonly byId: string;
}

/** The one way coins come into the bank of a team that is held, or leave it: with their row in its books. */
function* moveBank({ teamId, delta, reason, ref, memberId, byId }: BankMovement, now: number): Script<void> {
  const [team] = yield* rowsOf(z.object({ bank: integer }), { sql: `UPDATE teams SET bank = bank + @2 WHERE id = @1 RETURNING bank`, values: [teamId, delta] });
  yield {
    sql: `INSERT INTO team_ledger (id, team_id, delta, balance, reason, ref, member_id, by_id, created_at) VALUES (@1, @2, @3, @4, @5, @6, @7, @8, @9)`,
    values: [randomUUID(), teamId, delta, team!.bank, reason, ref, memberId, byId, now]
  };
}

/** Says in the chat of a team that is held what has happened to a member. The line keeps the name when the account is gone. */
function* writeLine(teamId: string, kind: "created" | "left" | "leader", { userId, name }: Member, now: number): Script<void> {
  const [team] = yield* rowsOf(z.object({ last_seq: integer }), { sql: `UPDATE teams SET last_seq = last_seq + 1 WHERE id = @1 RETURNING last_seq`, values: [teamId] });
  yield {
    sql: `INSERT INTO team_messages (team_id, seq, kind, author_id, data, created_at) VALUES (@1, @2, @3, @4, @5, @6)`,
    values: [teamId, team!.last_seq, kind, userId, JSON.stringify({ name }), now]
  };
}
