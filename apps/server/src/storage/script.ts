import { randomUUID } from "node:crypto";

import { z } from "zod";

import type { ApplyLedgerResult, LedgerRow } from "./CoinStore.js";

/**
 * A transaction that is written once for both databases: a generator that yields what is to be done and
 * is given the answers. It can wait for nothing else: SQLite has one connection for everybody, and an
 * `await` in a transaction there would let another request's statements into it.
 */
export type Script<T> = Generator<Step, T, unknown>;

export type Step = Statement | { readonly wallet: string; readonly now: number } | { readonly ledger: LedgerRow };

/** Yielded as it is when nobody reads its rows, else through `rowsOf`. */
export interface Statement {
  /** One statement, the same for both databases, with its parameters as `@1`, `@2`. */
  readonly sql: string;
  /** Only what both databases take: SQLite refuses `true` and `undefined`, so a flag is 1 or 0. */
  readonly values: readonly (string | number | null)[];
  /** Added on PostgreSQL. SQLite has one writer: there is nobody to hold a row against. */
  readonly lock?: "FOR UPDATE" | "FOR KEY SHARE";
}

/** What both storages do with a script. */
export interface ScriptRunner {
  /** Runs `script` in one transaction. An answer `keep` says no to is given all the same, but nothing the script did stays. */
  runScript<T>(script: Script<T>, keep: (answer: T) => boolean): Promise<T>;
}

/**
 * The rows of a statement, each read by `row`. BIGINT comes back from PostgreSQL as text and from SQLite
 * as a number, so its columns are `integer` (`cup/cupRows.ts`). A write that says whether it wrote:
 * `INSERT ... ON CONFLICT DO NOTHING RETURNING ...` has no row when it did not.
 */
export function* rowsOf<Row>(row: z.ZodType<Row>, statement: Statement): Script<readonly Row[]> {
  return ((yield statement) as readonly unknown[]).map((raw) => row.parse(raw));
}

/**
 * Holds the wallets to the end of the transaction, in the one order everybody takes them in, and gives
 * their balances. Before the first coin moves, if more than one account is paid, and before any other
 * row of these accounts is changed: their deletion takes the wallet first. What was read before it is
 * read again: an account deleted meanwhile has a balance of 0 here, and its rows are gone.
 */
export function* holdWallets(userIds: readonly string[], now: number): Script<ReadonlyMap<string, number>> {
  const balances = new Map<string, number>();
  for (const wallet of [...userIds].sort()) balances.set(wallet, (yield { wallet, now }) as number);
  return balances;
}

/**
 * Those who still have an account, of people who have all paid for something: whoever paid has a purse, and it goes with the
 * account. The purses are held to the end of the transaction, in the one order everybody takes them in and as the deletion of
 * an account takes them: one under way is waited for, and none begins before the end.
 */
export function* holdPursesThere(userIds: readonly string[]): Script<ReadonlySet<string>> {
  const there = new Set<string>();
  for (const userId of [...userIds].sort()) {
    const purse = yield { sql: `SELECT user_id FROM coin_balances WHERE user_id = @1`, values: [userId], lock: "FOR UPDATE" };
    if ((purse as readonly unknown[]).length > 0) there.add(userId);
  }
  return there;
}

/**
 * Those of the accounts that are there, with their names. None of them is deleted before the end of the transaction.
 * Before any other row of theirs is changed: their deletion takes the account first.
 */
export function* holdAccounts(userIds: readonly string[]): Script<ReadonlyMap<string, string>> {
  const rows = yield* rowsOf(z.object({ id: z.string(), username: z.string() }), {
    sql: `SELECT id, username FROM users WHERE id IN (${userIds.map((_, n) => `@${n + 1}`).join(", ")}) ORDER BY id`,
    values: userIds,
    lock: "FOR KEY SHARE"
  });
  return new Map(rows.map(({ id, username }) => [id, username]));
}

/** One movement of coins, once for its account, reason and ref: `applied` is false for a repeat. A debit without cover is not `ok`. */
export function* moveCoins(entry: Omit<LedgerRow, "id">): Script<ApplyLedgerResult> {
  return (yield { ledger: { ...entry, id: randomUUID() } }) as ApplyLedgerResult;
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

/**
 * `script` as the storages run it. Two mistakes that only one of the databases would show are errors on
 * both: wallets taken out of order can lock each other on PostgreSQL only, and a debit without cover
 * leaves its row of the ledger on SQLite only. Kept, such a debit would also pay for something with nothing.
 */
export function* checked<T>(script: Script<T>, keep: (answer: T) => boolean): Script<T> {
  const held: string[] = [];
  let uncovered = false;
  let step = script.next();
  while (!step.done) {
    assertInOrder(held, step.value);
    const answer = yield step.value;
    uncovered ||= "ledger" in step.value && !(answer as ApplyLedgerResult).ok;
    step = script.next(answer);
  }
  if (uncovered && keep(step.value)) throw new Error("A script with a debit without cover can not be kept.");
  return step.value;
}

function assertInOrder(held: string[], step: Step): void {
  const wallet = "wallet" in step ? step.wallet : "ledger" in step ? step.ledger.userId : undefined;
  if (wallet === undefined || held.includes(wallet)) return;
  if (held.some((other) => wallet < other)) throw new Error("A wallet is held out of order: name all of them to holdWallets first.");
  held.push(wallet);
}

/** A statement as one of the databases takes it. */
export function statementSql({ sql, lock }: Statement, parameter: "$" | "?"): string {
  const text = sql.replace(/@(\d+)/gu, (_, n: string) => `${parameter}${n}`);
  return lock !== undefined && parameter === "$" ? `${text} ${lock}` : text;
}
