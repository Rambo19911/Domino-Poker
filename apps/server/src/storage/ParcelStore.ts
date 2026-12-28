import { createHash } from "node:crypto";

import { PARCEL_KINDS, parcelKind, parcelWhySchema, WALLET_LIMIT, type OpenedParcel, type Parcel, type ParcelRefusal, type ParcelWhy } from "@domino-poker/shared";
import { z } from "zod";

import { integer } from "../cup/cupRows.js";
import { PARCEL_REASONS, type ParcelReason } from "./CoinStore.js";
import { holdWallets, moveCoins, rowsOf, type Script, type ScriptRunner } from "./script.js";

interface NewParcel {
  readonly userId: string;
  /** What it is for: of two with the same one the second is never laid. For coins it is the `ref` of their row in the ledger too. */
  readonly ref: string;
  /** What its words say, with the names in it as they are now: they are whole when that account is gone. */
  readonly why: ParcelWhy;
}

/** Coins that are paid when their box is opened. */
export interface CoinParcel extends NewParcel {
  readonly coins: number;
  readonly reason: ParcelReason;
}

/** A thing the account owns already: its box only shows it. */
export interface OwnedThing {
  readonly item: string;
  readonly why: ParcelWhy;
}

/** What waits to be opened (migration 0041). The coins of a parcel are in no purse before that: this row is all that is known of them. */
export class ParcelStore {
  constructor(private readonly db: ScriptRunner) {}

  /**
   * What waits for the account, the first first. `owned`: the things it has now; those that nobody has laid ready yet are
   * laid here, each once in the life of the account. The first time, all that an account from before parcels has counts as
   * opened: nobody is given again what they have had for long.
   */
  waiting(userId: string, owned: readonly OwnedThing[], now: number): Promise<readonly Parcel[]> {
    return this.db.runScript(waiting(userId, owned, now), () => true);
  }

  /** Lays ready what of `owned` nobody has laid yet, as `waiting` does. True: something waits now that did not. */
  lay(userId: string, owned: readonly OwnedThing[], now: number): Promise<boolean> {
    return this.db.runScript(layNew(userId, owned, now), () => true);
  }

  /** Opens a parcel, by the name `waiting` gave it, and pays its coins. Opened again it pays nothing. */
  open(userId: string, name: string, now: number): Promise<OpenedParcel | ParcelRefusal> {
    return whoIsThere(this.db, () => open(userId, name, now));
  }
}

/** Lays coins ready, in the transaction of what they are for. False: they were before, opened by now or not. */
export function layCoins({ coins, reason, ...parcel }: CoinParcel, now: number): Script<boolean> {
  return lay({ ...parcel, coins, reason, item: null, openedAt: null }, now);
}

/** Runs what writes for an account. PostgreSQL refuses a row for one that was deleted since it was read; looked at once more, it is not there. */
export async function whoIsThere<T>(db: ScriptRunner, deed: () => Script<T>): Promise<T> {
  try {
    return await db.runScript(deed(), () => true);
  } catch (error) {
    if ((error as { readonly code?: unknown }).code !== FOREIGN_KEY_VIOLATION) throw error;
    return db.runScript(deed(), () => true);
  }
}

const FOREIGN_KEY_VIOLATION = "23503";

/** Written, as opened, when an account is looked at for the first time. */
const FIRST_LOOK = "first-look";
const refOf = ({ item }: OwnedThing): string => `thing:${item}`;

/** The name of a parcel outside the server: its `ref` can hold the id of another account. */
const nameOf = (userId: string, ref: string): string => createHash("sha256").update(`${userId}:${ref}`).digest("base64url").slice(0, 22);

interface Row extends NewParcel {
  readonly coins: number;
  readonly reason: ParcelReason | null;
  readonly item: string | null;
  readonly openedAt: number | null;
}

const refRow = z.object({ ref: z.string() });

function* lay({ userId, ref, coins, reason, item, why, openedAt }: Row, now: number): Script<boolean> {
  const laid = yield* rowsOf(refRow, {
    sql: `INSERT INTO parcels (user_id, ref, kind, coins, reason, item, params, created_at, opened_at)
          VALUES (@1, @2, @3, @4, @5, @6, @7, @8, @9) ON CONFLICT DO NOTHING RETURNING ref`,
    values: [userId, ref, parcelKind({ coins, item }), coins, reason, item, JSON.stringify(why), now, openedAt]
  });
  return laid.length > 0;
}

/** JSON comes back from PostgreSQL read already, and from SQLite as its text. */
const json = z.unknown().transform((value): unknown => (typeof value === "string" ? JSON.parse(value) : value));
const waitingRow = z.object({ ref: z.string(), kind: z.enum(PARCEL_KINDS), coins: integer, item: z.string().nullable(), params: json.pipe(parcelWhySchema) });

function* waiting(userId: string, owned: readonly OwnedThing[], now: number): Script<readonly Parcel[]> {
  yield* layNew(userId, owned, now);
  const rows = yield* rowsOf(z.unknown(), {
    sql: `SELECT ref, kind, coins, item, params FROM parcels WHERE user_id = @1 AND opened_at IS NULL ORDER BY created_at, ref`,
    values: [userId]
  });
  return rows.flatMap((raw) => {
    // A newer release may have laid one this one has no words for: it waits on for that release.
    const { success, data: row } = waitingRow.safeParse(raw);
    if (!success || !(row.item === null || owned.some(({ item }) => item === row.item))) return [];
    return [{ ref: nameOf(userId, row.ref), kind: row.kind, coins: row.coins, item: row.item, why: row.params }];
  });
}

/** Lays the things ready that are new, and says whether one waits now. Almost always there is none, and one question is all it costs. */
function* layNew(userId: string, owned: readonly OwnedThing[], now: number): Script<boolean> {
  const refs = [FIRST_LOOK, ...owned.map(refOf)];
  const there = yield* laidOf(userId, refs);
  if (there.size === refs.length) return false;
  // Held, so that the account is not deleted before the end.
  const [account] = yield* rowsOf(z.object({ from_before: integer }), {
    sql: `SELECT CASE WHEN u.created_at < (SELECT applied_at FROM schema_migrations WHERE id = '0041_invites') THEN 1 ELSE 0 END AS from_before FROM users u WHERE u.id = @1`,
    values: [userId],
    lock: "FOR KEY SHARE"
  });
  if (account === undefined) return false;
  const isFirst = !there.has(FIRST_LOOK);
  // Of two first looks at once the second waits here for the first, and then finds everything laid.
  if (isFirst) yield* lay({ userId, ref: FIRST_LOOK, coins: 0, reason: null, item: null, why: { of: "newThing" }, openedAt: now }, now);
  const openedAt = isFirst && account.from_before === 1 ? now : null;
  let waits = false;
  for (const thing of owned.filter((one) => !there.has(refOf(one)))) {
    const isLaid = yield* lay({ userId, ref: refOf(thing), coins: 0, reason: null, openedAt, ...thing }, now);
    waits ||= isLaid && openedAt === null;
  }
  return waits;
}

/** Those of `refs` that were laid for the account, opened or not. */
function* laidOf(userId: string, refs: readonly string[]): Script<ReadonlySet<string>> {
  const places = refs.map((_, n) => `@${n + 2}`).join(", ");
  const rows = yield* rowsOf(refRow, { sql: `SELECT ref FROM parcels WHERE user_id = @1 AND ref IN (${places})`, values: [userId, ...refs] });
  return new Set(rows.map(({ ref }) => ref));
}

const openingRow = z.object({ coins: integer, reason: z.enum(PARCEL_REASONS).nullable(), opened_at: integer.nullable() });

function* open(userId: string, name: string, now: number): Script<OpenedParcel | ParcelRefusal> {
  const all = yield* rowsOf(refRow, { sql: `SELECT ref FROM parcels WHERE user_id = @1`, values: [userId] });
  const ref = all.find((row) => nameOf(userId, row.ref) === name)?.ref;
  if (ref === undefined) return "gone";
  // The wallet first, as everywhere: of two openings at once the second reads what the first wrote.
  const balance = (yield* holdWallets([userId], now)).get(userId)!;
  const [parcel] = yield* rowsOf(openingRow, {
    sql: `SELECT coins, reason, opened_at FROM parcels WHERE user_id = @1 AND ref = @2`,
    values: [userId, ref],
    lock: "FOR UPDATE"
  });
  if (parcel === undefined) return "gone";
  if (parcel.opened_at !== null) return { awarded: 0, balance };
  if (balance + parcel.coins > WALLET_LIMIT) return "purse_full";
  yield { sql: `UPDATE parcels SET opened_at = @3 WHERE user_id = @1 AND ref = @2`, values: [userId, ref, now] };
  if (parcel.reason === null) return { awarded: 0, balance };
  const moved = yield* moveCoins({ userId, delta: parcel.coins, reason: parcel.reason, ref, now });
  return moved.ok && moved.applied ? { awarded: parcel.coins, balance: moved.balance } : { awarded: 0, balance };
}
