import { cup } from "@domino-poker/shared";

import type { CupAdmin } from "../../src/cup/CupAdmin.js";
import { CupConductor, LEASE_TTL_MS, type CupConductorDeps } from "../../src/cup/CupConductor.js";
import { entryRef } from "../../src/cup/cupLedger.js";
import type { CupPlayStore } from "../../src/cup/CupPlayStore.js";
import type { CupMoney, CupService } from "../../src/cup/CupService.js";
import type { CupStore } from "../../src/cup/CupStore.js";
import type { CupTableOpening } from "../../src/cup/CupTables.js";
import type { CupTableInput } from "../../src/cup/CupTableHost.js";
import { assembleCup, WAKE_INTERVAL_MS, type CupParts } from "../../src/cup/mountCup.js";
import { PostgresCupStore } from "../../src/cup/PostgresCupStore.js";
import { startWakeLoop, type WakeLoop } from "../../src/cup/wakeLoop.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import type { LightningOwners } from "../../src/store/lightning.js";
import type { EyeOwners } from "../../src/teams/eyeTeams.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { publicKeyOf } from "./keys.js";
import { NetWorld } from "./netWorld.js";
import { createTestSchema, type TestSchema } from "./pgSchema.js";
import { CUP_ID, FEE, OPENS, START, WEDNESDAY } from "./world.js";

/**
 * A whole cup as the server runs it, on a clock a test moves: the real service,
 * conductor and wake loop (`assembleCup`, as `mountCup` assembles them), the real
 * store on PostgreSQL, the real wallet, and the real tables behind the real
 * gateway. A test is the clock, the accounts and their connections, and it
 * reads what those would see: rows, frames, views.
 */

export { CUP_ID, FEE, OPENS, START };
export const GAP = cup.CUP_CONFIG.gapMs;

type Tables = CupParts["tables"];
type StoreMethod = keyof CupPlayStore | keyof CupStore;
type Money = CupMoney & CupConductorDeps["money"];
type MoneyMethod = keyof Money;

/** The process died: nothing after this point runs. */
export class Crash extends Error {}

export interface LedgerDbRow {
  readonly user_id: string;
  readonly reason: string;
  readonly ref: string;
  readonly delta: number;
}

export interface PlayWorldOptions {
  /** How often the wake loop ticks on the world's clock. Default: as in the server. */
  readonly wakeEveryMs?: number;
  /** The seed the cup is given when its check-in opens. */
  readonly seed?: Uint8Array;
  /** Who owns Lightning; without it nobody is asked about. */
  readonly lightningOwners?: LightningOwners;
  /** The same for Crystal Eye. */
  readonly eyeOwners?: EyeOwners;
}

export interface CupRow {
  readonly state: string;
  readonly rev: number;
  readonly stage_idx: number | null;
  readonly field_size: number | null;
  readonly cancel_reason: string | null;
  readonly seed: string | null;
}

export interface StageDbRow {
  readonly idx: number;
  readonly rule: string;
  readonly players: number;
  readonly tables: number;
  readonly lucky: number;
  readonly rounds: number;
  readonly state: string;
  readonly started_at: number | null;
  readonly completed_at: number | null;
}

export interface TableDbRow {
  readonly stage_idx: number;
  readonly table_no: number;
  readonly state: string;
  readonly round_no: number;
  readonly deal_attempt: number;
  readonly completed_at: number | null;
}

export interface SeatDbRow {
  readonly stage_idx: number;
  readonly table_no: number;
  readonly seat: number;
  readonly user_id: string | null;
  readonly points: number;
  readonly exact_bids: number;
  readonly last_round_points: number;
  readonly place: number | null;
  readonly advanced: number | null;
  readonly away: number | null;
}

export interface EntryDbRow {
  readonly user_id: string;
  readonly state: string;
  readonly display_name: string | null;
  readonly out_stage: number | null;
  readonly final_place: number | null;
}

/** What PostgreSQL attaches to a failed write: a message and a detail that quote the row. */
export const databaseFault = (): Error =>
  Object.assign(new Error("SECRET-IN-MESSAGE"), { code: "57P01", detail: "Failing row contains (SECRET-IN-DETAIL)." });

export class PlayWorld {
  /** The conductor's log lines, in order. */
  readonly lines: string[] = [];
  /** Who was told what they have now, in order. */
  readonly told: (readonly [userId: string, balance: number])[] = [];
  /** How often the process that computes was told that a round is over and written down. */
  roundsKept = 0;
  /** What every table was opened with and how, in order; `from`: the checkpoint a table was rebuilt from. */
  readonly opened: { readonly input: CupTableInput; readonly opening: CupTableOpening | undefined; readonly at: number; readonly from?: unknown }[] = [];
  /** The tables that were closed, in order. */
  readonly closed: cup.TableKey[] = [];
  /** What the two transitions wrote, in order: a transition that found its work done is not here. */
  readonly decisions: (cup.StartDecision | cup.StageEndDecision)[] = [];
  /** What a wake threw. */
  readonly wakeFailures: unknown[] = [];
  /** Set by a test: asked before every call the cup makes of its two stores, and the call fails when it says so. */
  fault: (method: StoreMethod, key?: cup.TableKey) => boolean = () => false;
  /** How many calls of the stores were made to fail. */
  faults = 0;
  /** Set by a test: what happens elsewhere right before a call of the play store, as when another process is faster. */
  before: (method: keyof CupPlayStore) => Promise<void> = () => Promise.resolve();
  /** Set by a test: asked before every call the cup makes of the wallet for `userId`, and the call fails when it says so. */
  moneyFault: (method: MoneyMethod, userId: string) => boolean = () => false;
  /** The writes of a settlement that reached the database, in order: each prize, each returned fee, and the cup's last step. */
  readonly settlementWrites: string[] = [];
  /** Set by `dieAfter`: after this many settlement writes the process is dead. */
  private fuse: number | undefined;
  private dead = false;
  /** Set by a test: whether the registry of tables fails when it is told a checkpoint is saved. */
  tablesFault: (key: cup.TableKey) => boolean = () => false;
  service!: CupService;
  conductor!: CupConductor;
  /** The admin's view and actions of the process now. */
  admin!: CupAdmin;
  /** Ends the cup's loop and timers, as the server does when it stops. */
  stopCup: () => Promise<void> = () => Promise.resolve();
  private loop!: WakeLoop;
  /** The wake loop's tick on the world's clock: asks for a wake, and for the next tick. */
  private tick: () => void = () => undefined;
  private ticker: ReturnType<NetWorld["clock"]["createScheduler"]> = { schedule: () => undefined, cancel: () => undefined };
  private readonly wakes = new Set<Promise<void>>();
  private readonly extraStores: PostgresCupStore[] = [];
  private readonly others: CupConductor[] = [];

  private constructor(
    readonly schema: TestSchema,
    readonly storage: PostgresStorage,
    readonly wallet: WalletService,
    readonly store: PostgresCupStore,
    readonly net: NetWorld,
    private readonly options: PlayWorldOptions
  ) {}

  get clock(): NetWorld["clock"] {
    return this.net.clock;
  }

  /** The world on Wednesday: the cup of Saturday exists and is open for registration. */
  static async open(options: PlayWorldOptions = {}): Promise<PlayWorld> {
    const schema = await createTestSchema("cup_play");
    const storage = await PostgresStorage.open(schema.url);
    const net = new NetWorld({ startAt: WEDNESDAY, listOwned: (userId) => wallet.listOwnedItems(userId), purse: { spend: (userId, spend) => wallet.spend(userId, spend) } });
    const wallet: WalletService = new WalletService({ coins: storage, clock: net.clock.now });
    const world = new PlayWorld(schema, storage, wallet, PostgresCupStore.open(schema.url), net, options);
    world.assemble();
    await world.settle();
    return world;
  }

  /**
   * The process dies right after `writes` more settlement writes have reached
   * the database: whoever made the last of them never hears that it was made,
   * every call of the stores and the wallet after it fails, and nothing more
   * is logged. With 0 it is dead already. `restart` brings a new process.
   */
  dieAfter(writes: number): void {
    this.settlementWrites.length = 0;
    this.fuse = writes;
    this.dead = writes === 0;
  }

  /** Whether the process is dead by `dieAfter`. */
  get isDead(): boolean {
    return this.dead;
  }

  /**
   * A new process on the same database: the old one's loop and timers end, and
   * what it kept in memory is gone. It wakes at once, as a server does when it
   * starts. With `dieAfter` it dies in its turn, after that many settlement writes.
   */
  async restart(dieAfter?: number): Promise<void> {
    await this.settle();
    if (this.dead) {
      // A dead process gives nothing up: its lease runs out before the next one conducts.
      this.ticker.cancel();
      this.conductor.stop();
      await this.loop.stop();
      await this.settle();
      this.clock.advance(LEASE_TTL_MS);
    } else {
      await this.stopCup();
    }
    this.ticker.cancel();
    this.settlementWrites.length = 0;
    this.fuse = dieAfter;
    this.dead = dieAfter === 0;
    this.assemble();
    await this.settle();
  }

  /**
   * The process dies now, in the middle of whatever it does: every call it
   * makes of the database from here fails, it says nothing more and releases
   * nothing, and its tables are gone with it (their players are told the table
   * closed, as a socket that drops). `startAgain` brings the next process.
   */
  async crash(): Promise<void> {
    this.dead = true;
    this.ticker.cancel();
    this.conductor.stop();
    await this.loop.stop();
    await this.settle();
    this.net.tables.stop();
  }

  /** A new process on the same database after `crash`: it knows only what the database holds, and wakes at once. */
  async startAgain(): Promise<void> {
    this.dead = false;
    this.fuse = undefined;
    this.settlementWrites.length = 0;
    this.assemble();
    await this.settle();
  }

  private alive(): void {
    if (this.dead) {
      throw new Crash("the process is dead");
    }
  }

  private wrote(write: string): void {
    this.settlementWrites.push(write);
    if (this.fuse !== undefined && this.settlementWrites.length >= this.fuse) {
      this.dead = true;
      throw new Crash(`died right after ${write}`);
    }
  }

  private assemble(): void {
    const { net, options } = this;
    /** Listed first, as `NetWorld.open` does: the frames sent while it opens are frames of a table that is open. */
    const listed = (input: CupTableInput, opening: CupTableOpening | undefined, from: unknown, open: () => void): void => {
      net.inputs.push(input);
      try {
        open();
      } catch (error) {
        net.inputs.pop();
        throw error;
      }
      this.opened.push({ input, opening, at: net.clock.now(), ...(from !== undefined ? { from } : {}) });
    };
    const tables: Tables = {
      open: (input, sink, opening) => listed(input, opening, undefined, () => net.tables.open(input, sink, opening)),
      restore: (input, checkpoint, sink, opening) => listed(input, opening, checkpoint, () => net.tables.restore(input, checkpoint, sink, opening)),
      checkpointSaved: (key, rounds) => {
        if (this.tablesFault(key)) {
          throw new TypeError("SECRET-IN-MESSAGE");
        }
        net.tables.checkpointSaved(key, rounds);
      },
      dispose: (key) => {
        this.closed.push(key);
        net.tables.dispose(key);
      },
      pause: (paused) => net.tables.pause(paused),
      waitingFor: (key) => net.tables.waitingFor(key),
      nudge: (key) => net.tables.nudge(key),
      publicViews: (cupId) => net.tables.publicViews(cupId)
    };
    const play = this.store.play;
    const faulty = new Proxy(play, {
      get: (target, name) => {
        const method = Reflect.get(target, name) as unknown;
        if (typeof method !== "function") {
          return method;
        }
        return async (...parts: unknown[]): Promise<unknown> => {
          const key = name === "saveCheckpoint" || name === "saveResult" ? (parts[0] as cup.TableKey) : undefined;
          this.alive();
          await this.before(name as keyof CupPlayStore);
          // The process may have died meanwhile.
          this.alive();
          if (this.fault(name as keyof CupPlayStore, key)) {
            this.faults += 1;
            throw databaseFault();
          }
          const result = (await Reflect.apply(method, target, parts)) as unknown;
          if ((name === "start" || name === "endStage") && result !== undefined) {
            this.decisions.push(result as cup.StartDecision | cup.StageEndDecision);
          }
          const closed = name === "settle" ? (result as cup.Settlement | undefined)?.kind : undefined;
          if (closed === "paid" || closed === "refunded") {
            this.wrote(closed);
          }
          return result;
        };
      }
    });
    const seed = options.seed;
    const store: CupParts["store"] = new Proxy(this.store, {
      get: (target, name) => {
        if (name === "play") {
          return faulty;
        }
        const value = Reflect.get(target, name) as unknown;
        if (name === "openCheckIn" && seed !== undefined) {
          // The service draws the seed itself; a test that names one gives it here, where the seed is stored.
          return (input: Parameters<CupStore["openCheckIn"]>[0]) =>
            target.openCheckIn({ ...input, seed: Buffer.from(seed).toString("hex"), seedCommitment: cup.seedCommitment(seed) });
        }
        if (typeof value !== "function") {
          return value;
        }
        return (...parts: unknown[]): unknown => {
          if (this.dead) {
            return Promise.reject(new Crash("the process is dead"));
          }
          if (this.fault(name as keyof CupStore)) {
            this.faults += 1;
            return Promise.reject(databaseFault());
          }
          return Reflect.apply(value, target, parts) as unknown;
        };
      }
    });
    const money: Money = new Proxy(this.wallet, {
      get: (target, name) => {
        const value = Reflect.get(target, name) as unknown;
        if (typeof value !== "function") {
          return value;
        }
        return async (...parts: unknown[]): Promise<unknown> => {
          this.alive();
          if (this.moneyFault(name as MoneyMethod, parts[0] as string)) {
            this.faults += 1;
            throw databaseFault();
          }
          const result = (await Reflect.apply(value, target, parts)) as unknown;
          if (name === "creditCupPrize" || name === "refundCupEntry" || name === "refundCupDonation") {
            this.wrote(`${String(name)} ${String(parts[0])}`);
          }
          return result;
        };
      }
    });
    const parts = assembleCup({
      store,
      money,
      tables,
      clock: net.clock.now,
      createScheduler: net.clock.createScheduler,
      lightningOwners: this.options.lightningOwners,
      eyeOwners: this.options.eyeOwners,
      onBalance: (userId, balance) => void this.told.push([userId, balance]),
      roundKept: () => void (this.roundsKept += 1),
      // A dead process says nothing.
      log: (line) => {
        if (!this.dead) this.lines.push(line);
      },
      // The real loop, whose own timer never comes in a test: the world's clock ticks it instead.
      startLoop: (wake) =>
        startWakeLoop(() => {
          const running: Promise<void> = wake()
            .catch((error: unknown) => {
              this.wakeFailures.push(error);
            })
            .finally(() => this.wakes.delete(running));
          this.wakes.add(running);
          return running;
        }, 24 * 60 * 60 * 1000, "cup")
    });
    this.service = parts.service;
    this.conductor = parts.conductor;
    this.admin = parts.admin;
    this.loop = parts.loop;
    this.stopCup = parts.stop;
    const every = options.wakeEveryMs ?? WAKE_INTERVAL_MS;
    this.ticker = net.clock.createScheduler();
    this.tick = (): void => {
      this.loop.kick();
      this.ticker.schedule(net.clock.now() + every, this.tick);
    };
    this.ticker.schedule(net.clock.now() + every, this.tick);
  }

  /**
   * Moves the clock to `instant` as a server that was idle till then: the wake
   * loop's ticks on the way are left out, and one wake comes at the end. Any
   * other timer on the way fires as it would.
   */
  async jumpTo(instant: number): Promise<void> {
    await this.settle();
    this.ticker.cancel();
    this.clock.advance(instant - this.clock.now());
    this.tick();
    await this.settle();
  }

  async close(): Promise<void> {
    for (const other of this.others) {
      other.stop();
      await other.settled();
    }
    await this.settle();
    if (this.dead) {
      // A dead process releases nothing; what is left of it in memory ends here.
      this.ticker.cancel();
      this.conductor.stop();
      await this.loop.stop();
    } else {
      await this.stopCup();
    }
    this.net.tables.stop();
    await Promise.all([this.store, ...this.extraStores].map((store) => store.close()));
    await this.storage.close();
    await this.schema.drop();
  }

  /** A second store on the same database, as a second process would have. */
  anotherStore(): PostgresCupStore {
    const store = PostgresCupStore.open(this.schema.url);
    this.extraStores.push(store);
    return store;
  }

  /**
   * A second server on the same database and clock, as `owner` to the lease:
   * its own store and conductor, whose passes the test makes (`conduct`), and
   * a registry of tables that records what it is asked to open and closes them
   * at once as finished. It is stopped as a server stops, with the world.
   */
  anotherProcess(owner: string): { readonly conductor: CupConductor; readonly opened: CupTableInput[]; readonly closed: cup.TableKey[]; readonly lines: string[] } {
    const opened: CupTableInput[] = [];
    const closed: cup.TableKey[] = [];
    const lines: string[] = [];
    const conductor = new CupConductor({
      store: this.anotherStore().play,
      money: this.wallet,
      tables: {
        open: (input) => void opened.push(input),
        restore: (input) => void opened.push(input),
        checkpointSaved: () => undefined,
        dispose: (key) => void closed.push(key),
        pause: () => undefined,
        waitingFor: () => undefined,
        nudge: () => undefined,
        publicViews: () => []
      },
      clock: this.clock.now,
      createScheduler: this.clock.createScheduler,
      wakeNow: () => undefined,
      log: (line) => void lines.push(line),
      owner
    });
    this.others.push(conductor);
    return { conductor, opened, closed, lines };
  }

  /** Resolves when nothing the cup started is under way: no wake and no write of a table. */
  async settle(): Promise<void> {
    for (;;) {
      await this.conductor.settled();
      if (this.wakes.size === 0) {
        return;
      }
      await Promise.all(this.wakes);
    }
  }

  /** Moves the clock to `instant`, firing every timer on the way and letting each finish what it started. */
  async advanceTo(instant: number): Promise<void> {
    await this.settle();
    for (let next = this.clock.nextFireAt(); next !== undefined && next <= instant; next = this.clock.nextFireAt()) {
      this.clock.advance(next - this.clock.now());
      await this.settle();
    }
    this.clock.advance(instant - this.clock.now());
    await this.settle();
  }

  /**
   * Runs the clock, one instant with a timer at a time, until `done()` holds.
   * Before each step `act` may make the moves of clients whose turn it is.
   */
  async run(done: () => boolean, act: () => void | Promise<void> = () => undefined, limit = 3_000_000): Promise<void> {
    await this.settle();
    for (let steps = 0; !done(); steps += 1) {
      await act();
      await this.settle();
      if (done()) {
        return;
      }
      const next = this.clock.nextFireAt();
      if (next === undefined || steps >= limit) {
        throw new Error(next === undefined ? "PlayWorld.run: no timer is pending and the condition does not hold." : `PlayWorld.run: not done after ${limit} steps.`);
      }
      this.clock.advance(next - this.clock.now());
      await this.settle();
    }
  }

  // ---- accounts ----

  /** `count` accounts with `coins` each. The name others see is not the id, so a frozen name can be told from an id. */
  async addAccounts(count: number, prefix = "p", coins = FEE): Promise<string[]> {
    const ids = Array.from({ length: count }, (_unused, index) => `${prefix}${String(index + 1).padStart(3, "0")}`);
    for (let from = 0; from < ids.length; from += 8) {
      await Promise.all(
        ids.slice(from, from + 8).map(async (id) => {
          await this.storage.createUser({ id, username: nameOf(id), usernameNorm: id, passwordHash: "scrypt$fake", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
          const bonus = await this.wallet.grantSignupBonus(id);
          await this.wallet.adminAdjust(id, `test-top-up-${id}`, coins - bonus);
          this.net.usernames.set(id, nameOf(id));
        })
      );
    }
    await this.schema.sql.query(`UPDATE users SET public_key = u.key FROM UNNEST($1::text[], $2::text[]) AS u(id, key) WHERE users.id = u.id`, [ids, ids.map(publicKeyOf)]);
    return ids;
  }

  /**
   * Brings the cup to one millisecond before its start through the service, as
   * accounts would: `absent` register and never check in; `present` register
   * and check in. Returns when all of it is written.
   */
  async toTheStart(present: readonly string[], absent: readonly string[] = []): Promise<void> {
    for (const userId of [...present, ...absent]) {
      const registered = await this.service.register(userId, CUP_ID);
      if (!registered.ok) throw new Error(`${userId} could not register: ${registered.code}`);
    }
    await this.jumpTo(OPENS);
    for (const userId of present) {
      const checked = await this.service.checkIn(userId, CUP_ID);
      if (!checked.ok) throw new Error(`${userId} could not check in: ${checked.code}`);
    }
    await this.jumpTo(START - 1);
  }

  /**
   * The same state written straight into the tables, for tests of the store
   * that need many entries and no money: check-in is open, and the entries are
   * there. The clock stays where check-in opened, so the conductor leaves the cup alone.
   */
  async seedEntries(checkedIn: number, registered = 0): Promise<{ present: string[]; absent: string[] }> {
    await this.jumpTo(OPENS);
    const present = Array.from({ length: checkedIn }, (_unused, index) => `c${String(index + 1).padStart(3, "0")}`);
    const absent = Array.from({ length: registered }, (_unused, index) => `r${String(index + 1).padStart(3, "0")}`);
    const all = [...present, ...absent];
    await this.schema.sql.query(
      `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at, public_key)
       SELECT id, 'Name of ' || id, id, 'scrypt$fake', 'avatar-01', 1, 1, key FROM UNNEST($1::text[], $2::text[]) AS u(id, key)`,
      [all, all.map(publicKeyOf)]
    );
    await this.schema.sql.query(
      `INSERT INTO cup_entries (cup_id, user_id, attempt, state)
       SELECT $1, id, 1, CASE WHEN id = ANY($3) THEN 'checked_in' ELSE 'registered' END FROM UNNEST($2::text[]) AS id`,
      [CUP_ID, all, present]
    );
    return { present, absent };
  }

  /**
   * The fee each of these entries would have paid, taken through the wallet:
   * the account had exactly one fee, and has nothing now.
   */
  async payFees(userIds: readonly string[], attempt = 1): Promise<void> {
    for (const userId of userIds) {
      const bonus = await this.wallet.grantSignupBonus(userId);
      await this.wallet.adminAdjust(userId, `test-top-up-${userId}`, FEE - bonus);
      await this.wallet.debitCupEntry(userId, entryRef(CUP_ID, attempt), FEE);
    }
  }

  /**
   * A cup played to the end of its final by the store's own transitions, with
   * made-up results and every fee paid: `checkedIn` played, `registered` did
   * not check in. The cup is finished, and the clock still stands where
   * check-in opened. Returns the finalists, champion first.
   */
  async finishedCup(checkedIn = 9, registered = 2): Promise<string[]> {
    const { present, absent } = await this.seedEntries(checkedIn, registered);
    await this.payFees([...present, ...absent]);
    const play = this.store.play;
    const at = START + 300;
    await play.start({ cupId: CUP_ID, rev: 1, decide: (facts) => cup.decideStart({ ...facts, now: at }) });
    for (let row = await this.cup(); row.stage_idx !== null; row = await this.cup()) {
      await this.finishTables(row.stage_idx, at);
      await play.endStage({ cupId: CUP_ID, rev: row.rev, stage: row.stage_idx, at, decide: (facts) => cup.decideStageEnd({ ...facts, now: at }) });
    }
    const finalists = (await this.entries()).filter((row) => row.state === "finalist").sort((a, b) => a.final_place! - b.final_place!);
    return finalists.map((row) => row.user_id);
  }

  /** Every table of the stage gets a made-up result: seat 0 wins, each seat 10 points behind the one before, and the people of a table are placed in the order of their seats. */
  async finishTables(stage: number, at: number): Promise<void> {
    const seats = await this.seats(stage);
    for (const table of await this.tables(stage)) {
      const scores = [0, 1, 2, 3].map((seat) => ({ seat: seat as cup.SeatNo, points: 50 - 10 * seat, exactBids: 3 - seat, lastRoundPoints: 5, place: null as number | null }));
      seats
        .filter((seat) => seat.table_no === table.table_no && seat.user_id !== null)
        .forEach((seat, index) => {
          scores[seat.seat]!.place = index + 1;
        });
      await this.store.play.saveResult({ cupId: CUP_ID, stage, tableNo: table.table_no }, table.deal_attempt, { rounds: 7, seats: scores, at });
    }
  }

  /** A cup cancelled at its start by the store's own transition, with every fee paid: `checkedIn` (fewer than nine) were there, `registered` were not. */
  async cancelledCup(checkedIn = 8, registered = 2): Promise<{ present: string[]; absent: string[] }> {
    const seeded = await this.seedEntries(checkedIn, registered);
    await this.payFees([...seeded.present, ...seeded.absent]);
    await this.store.play.start({ cupId: CUP_ID, rev: 1, decide: (facts) => cup.decideStart({ ...facts, now: START + 300 }) });
    return seeded;
  }

  // ---- what the database holds ----

  async rows<T>(sql: string, values: readonly unknown[] = []): Promise<T[]> {
    const result = await this.schema.sql.query(sql, [...values]);
    return result.rows as T[];
  }

  async cup(): Promise<CupRow> {
    const [row] = await this.rows<CupRow>(`SELECT state, rev, stage_idx, field_size, cancel_reason, seed FROM cups WHERE id = $1`, [CUP_ID]);
    if (row === undefined) throw new Error("There is no cup.");
    return row;
  }

  /** The cup's seed, as bytes: tests only. */
  async seed(): Promise<cup.MasterSeed> {
    return Uint8Array.from(Buffer.from((await this.cup()).seed ?? "", "hex"));
  }

  stages(): Promise<StageDbRow[]> {
    return this.rows(
      `SELECT idx, rule, players, tables, lucky, rounds, state, started_at::float8 AS started_at, completed_at::float8 AS completed_at
         FROM cup_stages WHERE cup_id = $1 ORDER BY idx`,
      [CUP_ID]
    );
  }

  tables(stage?: number): Promise<TableDbRow[]> {
    return this.rows(
      `SELECT stage_idx, table_no, state, round_no, deal_attempt, completed_at::float8 AS completed_at FROM cup_tables
        WHERE cup_id = $1 AND ($2::int IS NULL OR stage_idx = $2) ORDER BY stage_idx, table_no`,
      [CUP_ID, stage ?? null]
    );
  }

  seats(stage?: number): Promise<SeatDbRow[]> {
    return this.rows(
      `SELECT stage_idx, table_no, seat, user_id, points, exact_bids, last_round_points, place, advanced, away FROM cup_seats
        WHERE cup_id = $1 AND ($2::int IS NULL OR stage_idx = $2) ORDER BY stage_idx, table_no, seat`,
      [CUP_ID, stage ?? null]
    );
  }

  /** What the ledger holds for the cup: the fees it took, less what it gave back. */
  async feesHeld(): Promise<number> {
    const [row] = await this.rows<{ held: string }>(
      `SELECT COALESCE(-SUM(delta), 0) AS held FROM coin_ledger WHERE reason IN ('cup_entry', 'cup_refund', 'cup_prize') AND ref LIKE $1`,
      [`${CUP_ID}:%`]
    );
    return Number(row?.held);
  }

  entries(): Promise<EntryDbRow[]> {
    return this.rows(`SELECT user_id, state, display_name, out_stage, final_place FROM cup_entries WHERE cup_id = $1 ORDER BY user_id`, [CUP_ID]);
  }

  /** Every row the ledger holds for the cup, by account: its fees, its refunds, its prizes. */
  ledger(): Promise<LedgerDbRow[]> {
    return this.rows(
      `SELECT user_id, reason, ref, delta FROM coin_ledger
        WHERE (reason IN ('cup_entry', 'cup_refund') AND ref LIKE $1 || ':%') OR (reason = 'cup_prize' AND ref = $1)
        ORDER BY user_id, ref, reason`,
      [CUP_ID]
    );
  }

  /** The prize written on each entry that has one, by account. */
  async prizes(): Promise<Record<string, number>> {
    const rows = await this.rows<{ user_id: string; prize: number }>(`SELECT user_id, prize FROM cup_entries WHERE cup_id = $1 AND prize IS NOT NULL`, [CUP_ID]);
    return Object.fromEntries(rows.map((row) => [row.user_id, row.prize]));
  }

  async balances(userIds: readonly string[]): Promise<number[]> {
    return Promise.all(userIds.map((userId) => this.storage.getBalance(userId)));
  }

  /** The tables of a stage as the draw made them, read back from the seats. */
  async drawn(stage: number): Promise<cup.Table[]> {
    const byTable = new Map<number, SeatDbRow[]>();
    for (const row of await this.seats(stage)) {
      byTable.set(row.table_no, [...(byTable.get(row.table_no) ?? []), row]);
    }
    return [...byTable].map(([tableNo, rows]) => ({
      stage,
      tableNo,
      seats: rows.map((row): cup.Seat => (row.user_id === null ? { kind: "filler", seat: row.seat as cup.SeatNo } : { kind: "user", seat: row.seat as cup.SeatNo, userId: row.user_id })) as unknown as cup.Table["seats"]
    }));
  }
}

/** The name an account of these worlds shows to others. */
export const nameOf = (userId: string): string => `Name of ${userId}`;
