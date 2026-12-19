import { cup as cupRules } from "@domino-poker/shared";
import { expect } from "vitest";

import { CupService, type CupMoney } from "../../src/cup/CupService.js";
import type { CupStore } from "../../src/cup/CupStore.js";
import { PostgresCupStore } from "../../src/cup/PostgresCupStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { createTestSchema, type TestSchema } from "./pgSchema.js";

/** Saturday 2026-12-19 10:00 in Riga: the start of `cup-2026-W51`. */
export const START = Date.parse("2026-12-19T08:00:00Z");
export const OPENS = START - cupRules.CUP_CONFIG.checkInWindowMs;
export const WEDNESDAY = Date.parse("2026-12-16T12:00:00Z");
export const FEE = cupRules.CUP_CONFIG.entryFee;
export const CUP_ID = "cup-2026-W51";
export const SEED_A = Uint8Array.from({ length: 32 }, (_unused, index) => index + 1);
export const SEED_B = Uint8Array.from({ length: 32 }, (_unused, index) => 200 - index);
export const hexOf = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

export interface Clock {
  now: number;
}

/**
 * `target`, except that `hook` runs once, right before the first call of `method`:
 * the place to let something else happen between a decision and its write.
 */
export function beforeFirst<T extends object>(target: T, method: keyof T & string, hook: () => Promise<void>): T {
  let ran = false;
  return new Proxy(target, {
    get(inner, name) {
      const value = Reflect.get(inner, name) as unknown;
      if (name !== method || typeof value !== "function") {
        return typeof value === "function" ? (value.bind(inner) as unknown) : value;
      }
      return async (...parts: unknown[]) => {
        if (!ran) {
          ran = true;
          await hook();
        }
        return Reflect.apply(value, inner, parts) as unknown;
      };
    }
  });
}

export interface InstanceOptions {
  /** A clock of its own, for two servers that disagree about the time. */
  readonly clock?: Clock;
  /** The seed this server would give a cup; `"random"` leaves the service to make its own. */
  readonly seed?: Uint8Array | "random";
  /** Wrap the two ports, to make this instance die between two writes. */
  readonly wrap?: (ports: { store: CupStore; money: CupMoney }) => { store: CupStore; money: CupMoney };
}

export interface EntryRow {
  readonly user_id: string;
  readonly attempt: number;
  readonly state: string;
}

export interface LedgerRow {
  readonly user_id: string;
  readonly reason: string;
  readonly ref: string;
  readonly delta: number;
}

export interface CupDbRow {
  readonly id: string;
  readonly state: string;
  readonly rev: number;
  readonly seed: string | null;
  readonly seed_commit: string | null;
}

/**
 * One database with the real storage and wallet, a clock the test moves by
 * hand, and as many cup service instances as the test wants: each has its own
 * connection pool, like two server processes on one database.
 */
export class World {
  readonly clock: Clock = { now: WEDNESDAY };
  private readonly stores: PostgresCupStore[] = [];

  private constructor(
    readonly schema: TestSchema,
    readonly storage: PostgresStorage,
    readonly wallet: WalletService
  ) {}

  static async open(): Promise<World> {
    const schema = await createTestSchema("cup_world");
    const storage = await PostgresStorage.open(schema.url);
    const world: World = new World(
      schema,
      storage,
      new WalletService({ coins: storage, clock: () => world.clock.now })
    );
    return world;
  }

  async close(): Promise<void> {
    await Promise.all(this.stores.map((store) => store.close()));
    await this.storage.close();
    await this.schema.drop();
  }

  async instance(options: InstanceOptions = {}): Promise<CupService> {
    const store = PostgresCupStore.open(this.schema.url);
    this.stores.push(store);
    const clock = options.clock ?? this.clock;
    const ports = { store: store as CupStore, money: this.wallet as CupMoney };
    const seed = options.seed ?? SEED_A;
    return new CupService({
      ...(options.wrap ? options.wrap(ports) : ports),
      clock: () => clock.now,
      ...(seed === "random" ? {} : { randomSeed: () => seed })
    });
  }

  /** A store of its own, for tests of the store itself. */
  store(): PostgresCupStore {
    const store = PostgresCupStore.open(this.schema.url);
    this.stores.push(store);
    return store;
  }

  /** An account whose balance is exactly `coins`. */
  async addUser(id: string, coins: number): Promise<void> {
    await this.storage.createUser({
      id,
      username: id,
      usernameNorm: id,
      passwordHash: "scrypt$fake",
      avatar: "avatar-01",
      createdAt: 1,
      updatedAt: 1
    });
    const bonus = await this.wallet.grantSignupBonus(id);
    if (coins !== bonus) {
      await this.wallet.adminAdjust(id, `test-top-up-${id}`, coins - bonus);
    }
  }

  balance(userId: string): Promise<number> {
    return this.storage.getBalance(userId);
  }

  async entries(userId?: string): Promise<readonly EntryRow[]> {
    const result = await this.schema.sql.query<EntryRow>(
      `SELECT user_id, attempt, state FROM cup_entries
       WHERE ($1::text IS NULL OR user_id = $1) ORDER BY cup_id, user_id`,
      [userId ?? null]
    );
    return result.rows;
  }

  /** The cup's ledger rows of one account (or of everyone), oldest attempt first. */
  async cupLedger(userId?: string): Promise<readonly LedgerRow[]> {
    const result = await this.schema.sql.query<LedgerRow>(
      `SELECT user_id, reason, ref, delta FROM coin_ledger
       WHERE reason IN ('cup_entry', 'cup_refund', 'cup_prize') AND ($1::text IS NULL OR user_id = $1)
       ORDER BY user_id, ref, reason`,
      [userId ?? null]
    );
    return result.rows;
  }

  /** The cup rows as the database holds them, seed included: tests only. */
  async cups(): Promise<readonly CupDbRow[]> {
    const result = await this.schema.sql.query<CupDbRow>(
      `SELECT id, state, rev, seed, seed_commit FROM cups ORDER BY starts_at`
    );
    return result.rows;
  }

  /**
   * The books of every cup balance: what the ledger holds for the cup is the fee
   * times the accounts that hold a place, and nothing once the cup is refunded.
   * Nothing is repaired first.
   */
  async expectBooksBalanced(): Promise<void> {
    const result = await this.schema.sql.query<{ id: string; held: string; owed: string }>(
      `SELECT c.id,
              COALESCE((SELECT SUM(l.delta) FROM coin_ledger l
                         WHERE l.reason IN ('cup_entry', 'cup_refund') AND l.ref LIKE c.id || ':%'), 0) AS held,
              -c.entry_fee * (SELECT COUNT(*) FROM cup_entries e
                               WHERE e.cup_id = c.id AND c.state <> 'refunded' AND e.state = ANY($1)) AS owed
         FROM cups c`,
      [cupRules.FEE_HELD_STATES]
    );
    for (const row of result.rows) {
      expect(Number(row.held), `ledger of ${row.id}`).toBe(Number(row.owed));
    }
    const negative = await this.schema.sql.query(`SELECT user_id FROM coin_balances WHERE balance < 0`);
    expect(negative.rows).toEqual([]);
  }

  /**
   * One account is in a legal state: in the cup with exactly one fee held, or out
   * of it with nothing held.
   */
  async expectLegal(userId: string, coins: number): Promise<"in" | "out"> {
    const [entry] = await this.entries(userId);
    const balance = await this.balance(userId);
    const held = (await this.cupLedger(userId)).reduce((sum, row) => sum + row.delta, 0);
    const isIn = entry?.state === "registered" || entry?.state === "checked_in";
    expect(held, `fee held by the cup for ${userId} (${entry?.state ?? "no entry"})`).toBe(isIn ? -FEE : 0);
    expect(balance, `balance of ${userId}`).toBe(coins + held);
    return isIn ? "in" : "out";
  }
}
