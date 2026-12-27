import type { LoginAddress } from "@domino-poker/shared";
import { z } from "zod";

import { integer } from "../cup/cupRows.js";
import { notBanned, refOf } from "../storage/ReferralStore.js";
import { rowsOf, type Script } from "../storage/script.js";

/** Coins laid ready as gifts, and those of them whose gift is opened: only they are in a purse. */
export interface GivenCoins {
  readonly given: number;
  readonly opened: number;
}

export const NO_COINS: GivenCoins = { given: 0, opened: 0 };

/** An invitation from the side of one of its two accounts: the person is the other one. */
export interface InvitationRow {
  readonly invitedId: string;
  readonly invitedIsThere: boolean;
  /** An inviter's is not known any more when the account is deleted. */
  readonly personId: string | null;
  readonly name: string | null;
  readonly banned: boolean;
  readonly createdAt: number;
  readonly playedAt: number | null;
  readonly paidAt: number | null;
}

/** What the player got for invitations. */
interface PlayerCoins {
  readonly asInvited: GivenCoins;
  readonly asInviter: GivenCoins;
  readonly forFriend: (invitedId: string) => GivenCoins;
}

interface Invitations {
  readonly inviter: InvitationRow | null;
  /** Who came last first. */
  readonly friends: readonly InvitationRow[];
  /** Of the player, the inviter and the friends. */
  readonly logins: readonly LoginAddress[];
  readonly bonuses: PlayerCoins;
}

export function* invitationsOf(playerId: string, now: number): Script<Invitations> {
  const [inviter] = yield* rowsOf(invitationRow, { sql: sideSql("invited_id", "inviter_id"), values: [playerId, now] });
  const friends = yield* rowsOf(invitationRow, { sql: sideSql("inviter_id", "invited_id"), values: [playerId, now] });
  const logins = yield* rowsOf(loginRow, { sql: LOGINS_SQL, values: [playerId] });
  return { inviter: inviter ?? null, friends, logins, bonuses: yield* playerCoins(playerId) };
}

const COINS_COLUMNS = "coins AS given, CASE WHEN opened_at IS NULL THEN 0 ELSE coins END AS opened";
const coinColumns = { given: integer, opened: integer };

/** Reads the player's own parcels only; of those of a friend there are never more than one for each invitation. */
function* playerCoins(playerId: string): Script<PlayerCoins> {
  const rows = yield* rowsOf(z.object({ ref: z.string(), ...coinColumns }), {
    sql: `SELECT ref, ${COINS_COLUMNS} FROM parcels WHERE user_id = @1 AND reason = 'invite_bonus'`,
    values: [playerId]
  });
  const own = new Set(refsOf(playerId));
  return {
    asInvited: sumOf(rows.filter(({ ref }) => own.has(ref))),
    asInviter: sumOf(rows.filter(({ ref }) => !own.has(ref))),
    forFriend: (invitedId) => sumOf(rows.filter(({ ref }) => ref === refOf(invitedId, "played")))
  };
}

/** What each of the invited accounts got for coming and for playing; one that got nothing is not there. */
export function* coinsGiven(invitedIds: readonly string[]): Script<ReadonlyMap<string, GivenCoins>> {
  const refs = invitedIds.flatMap(refsOf);
  // An empty list is no list for PostgreSQL.
  if (refs.length === 0) return new Map();
  const rows = yield* rowsOf(z.object({ user_id: z.string(), ...coinColumns }), {
    sql: `SELECT user_id, ${COINS_COLUMNS} FROM parcels
           WHERE user_id IN (${places(invitedIds, 0)}) AND ref IN (${places(refs, invitedIds.length)}) AND reason = 'invite_bonus'`,
    values: [...invitedIds, ...refs]
  });
  return new Map(invitedIds.map((id) => [id, sumOf(rows.filter((row) => row.user_id === id))]));
}

/** The gifts an invited account gets for its own invitation. */
const refsOf = (invitedId: string): readonly string[] => [refOf(invitedId, "joined"), refOf(invitedId, "played")];

const sumOf = (rows: readonly GivenCoins[]): GivenCoins => rows.reduce((sum, { given, opened }) => ({ given: sum.given + given, opened: sum.opened + opened }), NO_COINS);

const places = (values: readonly unknown[], after: number): string => values.map((_, n) => `@${after + n + 1}`).join(", ");

type Side = "invited_id" | "inviter_id";

/** The invitations with the player at the side `mine`. Parameters: the player, now. */
const sideSql = (mine: Side, other: Side): string => `
  SELECT r.invited_id, r.${other} AS person_id, u.username AS name, r.created_at, r.played_at, r.paid_at,
         CASE WHEN ${notBanned("u.id", "@2")} THEN 0 ELSE 1 END AS is_banned
    FROM referrals r LEFT JOIN users u ON u.id = r.${other}
   WHERE r.${mine} = @1
   ORDER BY r.created_at DESC, r.invited_id`;

const invitationRow = z
  .object({
    invited_id: z.string(),
    person_id: z.string().nullable(),
    name: z.string().nullable(),
    created_at: integer,
    played_at: integer.nullable(),
    paid_at: integer.nullable(),
    is_banned: integer
  })
  .transform(
    (row): InvitationRow => ({
      invitedId: row.invited_id,
      // The player is there; a friend is while there is a name.
      invitedIsThere: row.person_id !== row.invited_id || row.name !== null,
      personId: row.person_id,
      name: row.name,
      banned: row.is_banned === 1,
      createdAt: row.created_at,
      playedAt: row.played_at,
      paidAt: row.paid_at
    })
  );

/** From the accounts to their logins, never the other way round: the table has every login there was. Parameter: the player. */
const LOGINS_SQL = `
  SELECT DISTINCT l.user_id, l.ip
    FROM (SELECT id FROM users WHERE id = @1
          UNION SELECT invited_id FROM referrals WHERE inviter_id = @1
          UNION SELECT inviter_id FROM referrals WHERE invited_id = @1) a
    JOIN login_attempts l ON l.user_id = a.id
   WHERE l.success = 1 AND l.ip IS NOT NULL`;
const loginRow = z.object({ user_id: z.string(), ip: z.string() }).transform((row): LoginAddress => ({ userId: row.user_id, ip: row.ip }));
