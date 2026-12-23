import { cup } from "@domino-poker/shared";
import { z } from "zod";

import { storedPublicKey } from "../storage/publicKey.js";

/** How the rows of a cup come back from PostgreSQL, for the two stores that read them. */

/** The columns a `Cup` is built from. The `seed` column is not among them, on purpose. */
export const CUP_COLUMNS = "id, game, local_start, tz, starts_at, state, rev, entry_fee, guarantee, seed_commit, cancel_reason";

/** `BIGINT` comes back from `pg` as text. */
export const integer = z.union([z.number(), z.string()]).transform(Number).pipe(z.number().int());

/** `users.public_key` of an account that has one: read with `readKeyedRows`, or after the keys were given. */
export const publicKeyColumn = z.string().transform(storedPublicKey);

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
