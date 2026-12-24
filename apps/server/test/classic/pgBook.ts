import { LedgerMoney } from "../../src/classic/classicMoney.js";
import type { ClassicStore } from "../../src/classic/ClassicStore.js";
import { PostgresClassicStore } from "../../src/classic/PostgresClassicStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { createTestSchema, type TestSchema } from "../cup/pgSchema.js";

/**
 * Classic's money against a real PostgreSQL: the real ledger (`PostgresStorage`
 * through `WalletService`), the real Classic rows, and reads of both that say
 * what a person auditing the books would ask.
 */

export const START_COINS = 5000;

export interface Book {
  readonly schema: TestSchema;
  readonly storage: PostgresStorage;
  readonly wallet: WalletService;
  readonly store: PostgresClassicStore;
  readonly money: LedgerMoney;
  readonly logged: string[];
  now: number;
  close(): Promise<void>;
}

/** A schema with the accounts named, each holding `START_COINS`. */
export async function openBook(prefix: string, accounts: readonly string[], wrap: (store: ClassicStore) => ClassicStore = (store) => store): Promise<Book> {
  const schema = await createTestSchema(prefix);
  const storage = await PostgresStorage.open(schema.url);
  const book = { now: 1_000_000 } as { now: number };
  const clock = (): number => book.now;
  const wallet = new WalletService({ coins: storage, clock });
  for (const id of accounts) {
    await schema.sql.query(
      `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ($1, $1, $1, 'x', 'avatar-01', 1, 1)`,
      [id]
    );
    await wallet.grantSignupBonus(id);
  }
  const store = PostgresClassicStore.open(schema.url);
  const logged: string[] = [];
  const money = new LedgerMoney({ store: wrap(store), wallet, clock, log: (line) => logged.push(line) });
  return Object.assign(book, {
    schema,
    storage,
    wallet,
    store,
    money,
    logged,
    close: async () => {
      await store.close();
      await storage.close();
      await schema.drop();
    }
  });
}

/** What the ledger moved for a room: every Classic key of a room starts with its id. */
export async function ledgerOf(book: Book, roomId: string): Promise<{ entry: number; refund: number; payout: number }> {
  const result = await book.schema.sql.query<{ reason: string; total: string }>(
    `SELECT reason, SUM(delta)::text AS total FROM coin_ledger WHERE starts_with(ref, $1 || ':') GROUP BY reason`,
    [roomId]
  );
  const of = (reason: string): number => Math.abs(Number(result.rows.find((row) => row.reason === reason)?.total ?? 0));
  return { entry: of("classic_entry"), refund: of("classic_refund"), payout: of("classic_payout") };
}

export async function burnedOf(book: Book, roomId: string): Promise<number> {
  const result = await book.schema.sql.query<{ total: string }>(`SELECT COALESCE(SUM(burned), 0)::text AS total FROM classic_matches WHERE room_id = $1`, [roomId]);
  return Number(result.rows[0]!.total);
}

/** 07, "Izmaksa": for every room, the fees taken = the prizes paid + the coins burned + the fees returned. */
export async function balancedBooks(book: Book, roomId: string): Promise<{ readonly fees: number; readonly out: number }> {
  const ledger = await ledgerOf(book, roomId);
  return { fees: ledger.entry, out: ledger.payout + ledger.refund + (await burnedOf(book, roomId)) };
}

export async function holdStates(book: Book): Promise<Record<string, string>> {
  const result = await book.schema.sql.query<{ entry_id: string; state: string }>(`SELECT entry_id, state FROM classic_entry_holds ORDER BY entry_id`);
  return Object.fromEntries(result.rows.map((row) => [row.entry_id, row.state]));
}

export async function matchRow(book: Book, matchId: string): Promise<Record<string, unknown> | undefined> {
  const result = await book.schema.sql.query(`SELECT ended_normally, burned, paid_out, ended_at IS NOT NULL AS ended FROM classic_matches WHERE id = $1`, [matchId]);
  return result.rows[0] as Record<string, unknown> | undefined;
}

export const balanceOf = (book: Book, userId: string): Promise<number> => book.storage.getBalance(userId);

/** A match's rows in `classic_results`, in seat order, as a person reading them would. */
export async function resultsOf(book: Book, matchId: string): Promise<Record<string, unknown>[]> {
  const result = await book.schema.sql.query(
    `SELECT seat, player, user_id, place, points, rounds_won, outcome, payout FROM classic_results WHERE match_id = $1 ORDER BY seat`,
    [matchId]
  );
  return result.rows as Record<string, unknown>[];
}

/** An account's statistics in Classic, or in the other game's table, or `undefined` if it has none. */
export async function statsRow(book: Book, userId: string, table: "classic_user_stats" | "fives_user_stats" = "classic_user_stats"): Promise<Record<string, unknown> | undefined> {
  const result = await book.schema.sql.query(
    `SELECT games, place1, place2, place3, place4, left_games, points, rounds_won, rated_games, rated_wins, last_rated_win_at::int AS last_rated_win_at
       FROM ${table} WHERE user_id = $1`,
    [userId]
  );
  return result.rows[0] as Record<string, unknown> | undefined;
}

export async function movesOf(book: Book, matchId: string): Promise<unknown> {
  const result = await book.schema.sql.query<{ moves: unknown }>(`SELECT moves FROM classic_matches WHERE id = $1`, [matchId]);
  return result.rows[0]?.moves;
}
