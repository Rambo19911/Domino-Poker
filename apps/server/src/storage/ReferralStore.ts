import { randomBytes } from "node:crypto";

import { FRIENDS_CONFIG, INVITE_COINS, WALLET_LIMIT } from "@domino-poker/shared";
import { z } from "zod";

import { avatarOf, integer, personColumns } from "../cup/cupRows.js";
import { DAY_MS } from "../time/utcDay.js";
import { askToBeFriends, type FriendPerson } from "./FriendStore.js";
import { holdWallets, moveCoins, rowsOf, type Script, type ScriptRunner } from "./script.js";

/** What became of a claim. Only the first of an account is ever "claimed"; after every other answer nothing has changed. */
export type Claim =
  /** `friends`: whether the two are friends now. If not, a list is full or one has blocked the other; which of it is not told. */
  | { readonly answer: "claimed"; readonly inviterId: string; readonly friends: boolean }
  /** "already": the account has an inviter. "too_late": it did not come by this link. "gone": the code is nobody's (any more). */
  | { readonly answer: "already" | "too_late" | "yourself" | "gone" };

/** Coins that were paid to an account just now. */
export interface InviteBonus {
  readonly userId: string;
  readonly coins: number;
}

/** An invitation as one of its two accounts sees it. */
export interface Referral {
  /** The other one: who invited the account, or whom it invited. Null once that account is deleted. */
  readonly person: FriendPerson | null;
  readonly createdAt: number;
  /** When the invited one had played enough. */
  readonly playedAt: number | null;
  /** When the inviter was paid for it. Null beside a `playedAt`: they wait for a free place. */
  readonly paidAt: number | null;
  /** What the account itself was paid for this invitation. */
  readonly coins: number;
}

/** An invitation whose friend has not played enough yet, as far as anybody has looked. */
export interface OpenInvitation {
  readonly invitedId: string;
  /** Not even the coins for coming by the link were paid: the bonus was switched off then. */
  readonly owesJoined: boolean;
}

export interface AccountReferrals {
  readonly inviter: Referral | null;
  /** The first first. */
  readonly invited: readonly Referral[];
}

/**
 * Who invited whom, and the coins for it (migration 0041). An account has one inviter, for good. The coins
 * are paid in the transaction that writes down what they are for, once for each account and invitation.
 */
export class ReferralStore {
  constructor(
    private readonly db: ScriptRunner,
    private readonly newCode: () => string = newInviteCode
  ) {}

  /** The code of the account's own link, made when it is first asked for. */
  codeOf(userId: string, now: number): Promise<string> {
    return this.db.runScript(codeOf(userId, this.newCode, now), () => true);
  }

  /** Whose link has this code. */
  async ownerOf(code: string): Promise<FriendPerson | undefined> {
    const [owner] = await this.db.runScript(rowsOf(person, { sql: OWNER_SQL, values: [code] }), () => true);
    return owner;
  }

  /** `me`, a new account, says by whose link it came: it is paid for that, and the two are friends at once. */
  claim(me: string, code: string, now: number): Promise<Claim> {
    return this.whoIsThere(() => claim(me, code, now));
  }

  /** Pays an invited account for coming by the link, if nobody has yet. */
  payJoined(invitedId: string, now: number): Promise<readonly InviteBonus[]> {
    return this.whoIsThere(() => payJoined(invitedId, now));
  }

  /**
   * The invited account has played enough: it is paid, and its inviter for those who waited longest. Said again it
   * pays nothing, and while the account is banned nothing either: the invitation stays open.
   */
  played(invitedId: string, now: number): Promise<readonly InviteBonus[]> {
    return this.whoIsThere(() => played(invitedId, now));
  }

  /** Pays an inviter for the friends who wait, the first first, as far as there are free places. */
  payInviter(inviterId: string, now: number): Promise<readonly InviteBonus[]> {
    return this.whoIsThere(() => payInviter(inviterId, now));
  }

  /** Those of the accounts that have an open invitation. Whether they may be paid is seen to by the payment. */
  openOf(userIds: readonly string[]): Promise<readonly OpenInvitation[]> {
    // An empty list is no list for PostgreSQL.
    if (userIds.length === 0) return Promise.resolve([]);
    const sql = openSql(userIds.map((_, n) => `@${n + 1}`));
    return this.db.runScript(rowsOf(openRow, { sql, values: userIds }), () => true);
  }

  /**
   * The accounts of the next open invitations after that of `invitedId`, in their order; "" is before the first.
   * Their coins are asked for with `openOf`: in one question PostgreSQL would read the whole ledger first.
   */
  async openAfter(invitedId: string, limit: number): Promise<readonly string[]> {
    const sql = `SELECT invited_id FROM referrals WHERE played_at IS NULL AND invited_id > @1 ORDER BY invited_id LIMIT @2`;
    const rows = await this.db.runScript(rowsOf(z.object({ invited_id: z.string() }), { sql, values: [invitedId, limit] }), () => true);
    return rows.map((row) => row.invited_id);
  }

  /** The inviters with a friend who waits and a free place, who has waited longest first. */
  async waitingInviters(now: number): Promise<readonly string[]> {
    const rows = await this.db.runScript(rowsOf(z.object({ inviter_id: z.string() }), { sql: WAITING_SQL, values: [now, now - PAID_MS, FRIENDS_CONFIG.paidFriends] }), () => true);
    return rows.map((row) => row.inviter_id);
  }

  ofAccount(userId: string): Promise<AccountReferrals> {
    return this.db.runScript(ofAccount(userId), () => true);
  }

  /** How many of those the account invited have played enough, paid for or not, also those whose account is deleted by now. */
  friendsPlayed(userId: string): Promise<number> {
    return this.db.runScript(count(`SELECT COUNT(*) AS found FROM referrals WHERE inviter_id = @1 AND played_at IS NOT NULL`, [userId]), () => true);
  }

  /** PostgreSQL refuses a wallet or a row for an account deleted since it was read. Looked at once more, it is not there. */
  private async whoIsThere<T>(deed: () => Script<T>): Promise<T> {
    try {
      return await this.db.runScript(deed(), () => true);
    } catch (error) {
      if ((error as { readonly code?: unknown }).code !== FOREIGN_KEY_VIOLATION) throw error;
      return this.db.runScript(deed(), () => true);
    }
  }
}

const FOREIGN_KEY_VIOLATION = "23503";
const CLAIM_MS = FRIENDS_CONFIG.claimHours * 3_600_000;
const PAID_MS = FRIENDS_CONFIG.paidDays * DAY_MS;

/** The signs of a room's code: 32, none of them easily taken for another. A byte gives each of them equally often. */
const SIGNS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newInviteCode = (): string => Array.from(randomBytes(6), (byte) => SIGNS[byte % SIGNS.length]).join("");

function* codeOf(userId: string, newCode: () => string, now: number): Script<string> {
  const codes = z.object({ code: z.string() });
  for (;;) {
    const [own] = yield* rowsOf(codes, { sql: `SELECT code FROM invite_codes WHERE user_id = @1`, values: [userId] });
    if (own !== undefined) return own.code;
    // Nothing is written when the code is another account's, or when this one was given its own at the same moment.
    const [made] = yield* rowsOf(codes, {
      sql: `INSERT INTO invite_codes (code, user_id, created_at) VALUES (@1, @2, @3) ON CONFLICT DO NOTHING RETURNING code`,
      values: [newCode(), userId, now]
    });
    if (made !== undefined) return made.code;
  }
}

/** Two bonuses of one account may never have the same `ref`: the ledger would take the second for a repeat of the first. */
const refOf = (invitedId: string, what: "joined" | "played"): string => `${invitedId}:${what}`;

/** The one place where a bonus is paid. Nothing is given back when it was paid before. */
function* pay(userId: string, ref: string, coins: number, now: number): Script<readonly InviteBonus[]> {
  const moved = yield* moveCoins({ userId, delta: coins, reason: "invite_bonus", ref, now });
  return moved.ok && moved.applied ? [{ userId, coins }] : [];
}

const payForComing = (invitedId: string, now: number): Script<readonly InviteBonus[]> => pay(invitedId, refOf(invitedId, "joined"), INVITE_COINS.joined, now);

/** True of an account that is not banned at `now`, a parameter. Nobody is paid for one that is; when the ban has ended it counts again. */
const notBanned = (account: string, now: string): string =>
  `NOT EXISTS (SELECT 1 FROM bans b WHERE b.user_id = ${account} AND b.revoked_at IS NULL AND (b.kind = 'permanent' OR b.expires_at > ${now}))`;

const linkRow = z.object({ owner_id: z.string(), made_at: integer, registered_at: integer });

function* claim(me: string, code: string, now: number): Script<Claim> {
  const [link] = yield* rowsOf(linkRow, {
    sql: `SELECT c.user_id AS owner_id, c.created_at AS made_at, u.created_at AS registered_at FROM invite_codes c JOIN users u ON u.id = @2 WHERE c.code = @1`,
    values: [code, me]
  });
  if (link === undefined) return { answer: "gone" };
  if (link.owner_id === me) return { answer: "yourself" };
  if (!cameBy(link, now)) return { answer: "too_late" };
  yield* holdWallets([me, link.owner_id], now);
  const claimed = yield* rowsOf(z.object({ invited_id: z.string() }), {
    sql: `INSERT INTO referrals (invited_id, inviter_id, created_at) VALUES (@1, @2, @3) ON CONFLICT DO NOTHING RETURNING invited_id`,
    values: [me, link.owner_id, now]
  });
  if (claimed.length === 0) return { answer: "already" };
  yield* payForComing(me, now);
  return { answer: "claimed", inviterId: link.owner_id, friends: yield* makeFriends(me, link.owner_id, now) };
}

/** Whether the account can have come by the link: it is new, and the link was there first. So no two accounts can invite each other. */
function cameBy(link: z.infer<typeof linkRow>, now: number): boolean {
  return link.made_at <= link.registered_at && now - link.registered_at < CLAIM_MS;
}

/** Friends without an answer to wait for. Beside a block nobody is asked: an ask left on a list would tell of it. */
function* makeFriends(me: string, inviter: string, now: number): Script<boolean> {
  const blocks = yield* count(
    `SELECT COUNT(*) AS found FROM user_blocks WHERE (user_id = @1 AND blocked_id = @2) OR (user_id = @2 AND blocked_id = @1)`,
    [me, inviter]
  );
  if (blocks > 0) return false;
  yield* askToBeFriends(me, inviter, now);
  const { answer } = yield* askToBeFriends(inviter, me, now);
  return answer === "friends" || answer === "already_friends";
}

function* payJoined(invitedId: string, now: number): Script<readonly InviteBonus[]> {
  const invited = yield* rowsOf(z.object({ invited_id: z.string() }), {
    sql: `SELECT r.invited_id FROM referrals r JOIN users u ON u.id = r.invited_id WHERE r.invited_id = @1 AND ${notBanned("r.invited_id", "@2")}`,
    values: [invitedId, now]
  });
  return invited.length === 0 ? [] : yield* payForComing(invitedId, now);
}

function* played(invitedId: string, now: number): Script<readonly InviteBonus[]> {
  const inviterRow = z.object({ inviter_id: z.string().nullable() });
  const [open] = yield* rowsOf(inviterRow, {
    sql: `SELECT r.inviter_id FROM referrals r JOIN users u ON u.id = r.invited_id WHERE r.invited_id = @1 AND r.played_at IS NULL AND ${notBanned("r.invited_id", "@2")}`,
    values: [invitedId, now]
  });
  if (open === undefined) return [];
  yield* holdWallets(open.inviter_id === null ? [invitedId] : [invitedId, open.inviter_id], now);
  // Read again: of two at once the second finds it done, and an inviter deleted meanwhile is not named any more.
  const [done] = yield* rowsOf(inviterRow, {
    sql: `UPDATE referrals SET played_at = @2 WHERE invited_id = @1 AND played_at IS NULL RETURNING inviter_id`,
    values: [invitedId, now]
  });
  if (done === undefined) return [];
  // Nobody looks at the friend's part again, so all of it is paid here.
  const own = [...(yield* payForComing(invitedId, now)), ...(yield* pay(invitedId, refOf(invitedId, "played"), INVITE_COINS.played, now))];
  return done.inviter_id === null ? own : [...own, ...(yield* payInviter(done.inviter_id, now))];
}

function* payInviter(inviterId: string, now: number): Script<readonly InviteBonus[]> {
  if ((yield* waitingFriends(inviterId, 1, now)).length === 0) return [];
  // Held to the end: of two at once for the last free place the second counts the first.
  const purse = (yield* holdWallets([inviterId], now)).get(inviterId)!;
  const paid = yield* count(`SELECT COUNT(*) AS found FROM referrals WHERE inviter_id = @1 AND paid_at > @2`, [inviterId, now - PAID_MS]);
  const places = Math.min(FRIENDS_CONFIG.paidFriends - paid, Math.floor((WALLET_LIMIT - purse) / INVITE_COINS.inviter));
  const bonuses: InviteBonus[] = [];
  for (const friend of yield* waitingFriends(inviterId, Math.max(0, places), now)) {
    yield { sql: `UPDATE referrals SET paid_at = @2 WHERE invited_id = @1`, values: [friend, now] };
    bonuses.push(...(yield* pay(inviterId, refOf(friend, "played"), INVITE_COINS.inviter, now)));
  }
  return bonuses;
}

/** At most `limit` friends who have played enough and for whom the inviter is not paid yet, the first first. */
function* waitingFriends(inviterId: string, limit: number, now: number): Script<readonly string[]> {
  const rows = yield* rowsOf(z.object({ invited_id: z.string() }), {
    sql: `SELECT invited_id FROM referrals WHERE inviter_id = @1 AND played_at IS NOT NULL AND paid_at IS NULL AND ${notBanned("invited_id", "@3")} ORDER BY played_at LIMIT @2`,
    values: [inviterId, limit, now]
  });
  return rows.map((row) => row.invited_id);
}

/** `accounts`: the parameters. */
const openSql = (accounts: readonly string[]): string => `
  SELECT r.invited_id,
         CASE WHEN EXISTS (SELECT 1 FROM coin_ledger l WHERE l.user_id = r.invited_id AND l.reason = 'invite_bonus' AND l.ref = r.invited_id || '${refOf("", "joined")}') THEN 0 ELSE 1 END AS owes_joined
    FROM referrals r
   WHERE r.invited_id IN (${accounts.join(", ")}) AND r.played_at IS NULL`;
const openRow = z
  .object({ invited_id: z.string(), owes_joined: integer })
  .transform((row): OpenInvitation => ({ invitedId: row.invited_id, owesJoined: row.owes_joined === 1 }));

/** Parameters: now, since when a place is taken, how many there are. */
const WAITING_SQL = `
  SELECT r.inviter_id FROM referrals r
   WHERE r.inviter_id IS NOT NULL AND r.played_at IS NOT NULL AND r.paid_at IS NULL AND ${notBanned("r.invited_id", "@1")}
     AND (SELECT COUNT(*) FROM referrals p WHERE p.inviter_id = r.inviter_id AND p.paid_at > @2) < @3
   GROUP BY r.inviter_id ORDER BY MIN(r.played_at)`;

/** `sql` gives one row with the number as `found`. */
function* count(sql: string, values: readonly (string | number)[]): Script<number> {
  const [row] = yield* rowsOf(z.object({ found: integer }), { sql, values });
  return row!.found;
}

const PERSON_COLUMNS = "u.id AS user_id, u.public_key, u.username, u.avatar, u.updated_at AS avatar_version";
const personRow = z.object({ ...personColumns, username: z.string() });
const toPerson = (row: z.infer<typeof personRow>): FriendPerson => ({ userId: row.user_id, publicKey: row.public_key, name: row.username, avatar: avatarOf(row) });
const person = personRow.transform(toPerson);

const OWNER_SQL = `SELECT ${PERSON_COLUMNS} FROM invite_codes c JOIN users u ON u.id = c.user_id WHERE c.code = @1`;

/** Both sides of an account: the row in which it was invited, and those in which it invited. The person is the other one. */
const REFERRALS_SQL = `
  SELECT r.invited_id, r.created_at, r.played_at, r.paid_at, ${PERSON_COLUMNS}
    FROM referrals r
    LEFT JOIN users u ON u.id = CASE WHEN r.invited_id = @1 THEN r.inviter_id ELSE r.invited_id END
   WHERE r.invited_id = @1 OR r.inviter_id = @1
   ORDER BY r.created_at, r.invited_id`;

const invitation = { invited_id: z.string(), created_at: integer, played_at: integer.nullable(), paid_at: integer.nullable() };
const referralRow = z.union([
  personRow.extend(invitation).transform((row) => ({ ...row, person: toPerson(row) })),
  z.object({ ...invitation, user_id: z.null() }).transform((row) => ({ ...row, person: null }))
]);

function* ofAccount(userId: string): Script<AccountReferrals> {
  const bonuses = yield* rowsOf(z.object({ ref: z.string(), delta: integer }), {
    sql: `SELECT ref, delta FROM coin_ledger WHERE user_id = @1 AND reason = 'invite_bonus'`,
    values: [userId]
  });
  const coins = new Map(bonuses.map(({ ref, delta }) => [ref, delta]));
  const paidFor = (invitedId: string): number => (coins.get(refOf(invitedId, "joined")) ?? 0) + (coins.get(refOf(invitedId, "played")) ?? 0);
  const rows = (yield* rowsOf(referralRow, { sql: REFERRALS_SQL, values: [userId] })).map((row) => ({
    own: row.invited_id === userId,
    referral: { person: row.person, createdAt: row.created_at, playedAt: row.played_at, paidAt: row.paid_at, coins: paidFor(row.invited_id) }
  }));
  return {
    inviter: rows.find(({ own }) => own)?.referral ?? null,
    invited: rows.filter(({ own }) => !own).map(({ referral }) => referral)
  };
}
