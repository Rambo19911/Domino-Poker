import { cup, publicAvatarKey, type PublicKey } from "@domino-poker/shared";
import { z } from "zod";

import { storedPublicKey } from "../storage/publicKey.js";

/** How the rows of a cup come back from PostgreSQL, for the stores that read them. */

/** The columns a `Cup` is built from. The `seed` column is not among them, on purpose. */
export const CUP_COLUMNS = "id, game, local_start, tz, starts_at, state, rev, entry_fee, guarantee, seed_commit, cancel_reason";

/** `BIGINT` comes back from `pg` as text. */
export const integer = z.union([z.number(), z.string()]).transform(Number).pipe(z.number().int());

/** `users.public_key` of an account that has one: read with `readKeyedRows`, or after the keys were given. */
export const publicKeyColumn = z.string().transform(storedPublicKey);

/** An account with the columns of `users` that others are told it by; `avatar_version` is `updated_at`. */
export const personColumns = { user_id: z.string(), public_key: publicKeyColumn, avatar: z.string(), avatar_version: integer };
export const avatarOf = (row: { readonly public_key: PublicKey; readonly avatar: string; readonly avatar_version: number }): string => publicAvatarKey(row.public_key, row.avatar, row.avatar_version);

/** `cup_donations.amount`, or what several come to. */
export const donationAmountColumn = integer.transform(cup.donationAmount);

const settlementDonationRow = z
  .object({ user_id: z.string(), id: z.string(), amount: donationAmountColumn, state: z.enum(cup.DONATION_STATES) })
  .transform((row): cup.SettlementDonation => ({ userId: row.user_id, donationId: row.id, amount: row.amount, state: row.state }));
/** A row of `cup_donations`, as a settlement reads it. */
export const settlementDonation = (raw: unknown): cup.SettlementDonation => settlementDonationRow.parse(raw);

export const cupRow = z
  .object({
    id: z.string(),
    game: z.literal("poker"),
    local_start: z.string(),
    tz: z.string(),
    starts_at: integer,
    state: z.enum(cup.CUP_STATES),
    rev: integer,
    entry_fee: integer,
    guarantee: integer,
    seed_commit: z.string().nullable(),
    cancel_reason: z.enum(cup.CUP_CANCEL_REASONS).nullable()
  })
  .transform(
    (row): cup.Cup => ({
      id: row.id,
      game: row.game,
      localStart: row.local_start,
      timeZone: row.tz,
      startsAt: row.starts_at,
      state: row.state,
      rev: row.rev,
      entryFee: row.entry_fee,
      guarantee: row.guarantee,
      seedCommitment: row.seed_commit,
      cancelReason: row.cancel_reason
    })
  );
