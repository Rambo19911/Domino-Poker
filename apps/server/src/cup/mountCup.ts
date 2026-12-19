import type { AuthService } from "../auth/AuthService.js";
import type { CupMode } from "../config.js";
import type { GatewayExtension } from "../net/GatewayExtension.js";
import { isPostgresDatabaseUrl } from "../storage/index.js";
import type { Pace } from "../rooms/pacing.js";
import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import type { WalletService } from "../wallet/WalletService.js";
import { CupConductor, type CupConductorDeps } from "./CupConductor.js";
import { cupGateway } from "./cupGateway.js";
import { CupLive, TICK_MS } from "./CupLive.js";
import type { CupPlayStore } from "./CupPlayStore.js";
import type { CupStore } from "./CupStore.js";
import { createCupHandler, type CupHandler } from "./cupRoutes.js";
import { CupService, type CupMoney } from "./CupService.js";
import { CupTables } from "./CupTables.js";
import { PostgresCupStore } from "./PostgresCupStore.js";
import { startWakeLoop, type WakeLoop } from "./wakeLoop.js";

/**
 * The one place that decides whether the Weekly Cup exists in this process.
 * `CUP_MODE=off` (the default): nothing is built, no connection is opened, no
 * timer runs, no row is written, and the server is what it was before the cup.
 */

/**
 * How often the wake loop asks what is due. It is the safety net: the start
 * instant and the end of a table's match ask for a wake of their own, so this
 * only bounds how late a transition can be when such a hint is lost.
 */
export const WAKE_INTERVAL_MS = 2_000;

export interface CupModule {
  readonly handler: CupHandler;
  /**
   * The cup's live tables. The gateway attaches them to reach their players;
   * the cup's conductor opens and disposes of tables in them.
   */
  readonly tables: CupTables;
  /** What the gateway attaches: the tables and the cup's live topics behind the capability `cup1`. */
  readonly extension: GatewayExtension;
  /** Stops the wake loop, the live topics and the tables, and closes the cup's database connections. */
  stop(): Promise<void>;
}

export interface MountCupOptions {
  readonly mode: CupMode;
  readonly databaseUrl: string;
  readonly auth: AuthService | undefined;
  readonly wallet: WalletService | undefined;
  readonly clock: Clock;
  readonly webOrigins: readonly string[];
  readonly dev: boolean;
  readonly trustProxy: boolean;
  /** One timer each, for the tables: the server's own kind, as the rooms have. */
  readonly createScheduler: () => TurnTimerScheduler;
  /** The tempo of the moves the server makes at a table: the rooms' own two numbers. */
  readonly pace: Pace;
  /**
   * Masks blocked words in the chat of every table: the very function the
   * lobby's chat is given, so one list of words serves both. Left out where
   * the lobby has none.
   */
  readonly chatFilter?: (text: string) => string;
  /** The loop that calls `wake`; a test gives its own to call it by hand. */
  readonly startLoop?: typeof startWakeLoop;
  /** What calls the live topics' `tick` every `TICK_MS`, and how it stops; a test gives its own to tick them by hand. */
  readonly startLive?: (tick: () => Promise<void>) => () => void;
}

function startLiveTicks(tick: () => Promise<void>): () => void {
  const timer = setInterval(() => void tick(), TICK_MS);
  timer.unref();
  return () => clearInterval(timer);
}

export function mountCup(options: MountCupOptions): CupModule | undefined {
  if (options.mode === "off") {
    return undefined;
  }
  const { auth, wallet } = options;
  if (!isPostgresDatabaseUrl(options.databaseUrl) || auth === undefined || wallet === undefined) {
    throw new Error("CUP_MODE=on needs a PostgreSQL DATABASE_URL: the Weekly Cup has no SQLite store.");
  }
  const store = PostgresCupStore.open(options.databaseUrl);
  const tables = new CupTables({
    clock: options.clock,
    createScheduler: options.createScheduler,
    pace: options.pace,
    ...(options.chatFilter !== undefined ? { chatFilter: options.chatFilter } : {})
  });
  const cup = assembleCup({
    store,
    money: wallet,
    tables,
    clock: options.clock,
    createScheduler: options.createScheduler,
    startLoop: options.startLoop ?? startWakeLoop
  });
  const live = new CupLive({ store, rows: store.live, balance: (userId) => wallet.getBalance(userId), tables, clock: options.clock });
  const stopLive = (options.startLive ?? startLiveTicks)(() => live.tick());
  return {
    tables,
    extension: cupGateway(tables, live),
    handler: createCupHandler({
      auth,
      service: cup.service,
      webOrigins: options.webOrigins,
      clock: options.clock,
      dev: options.dev,
      trustProxy: options.trustProxy
    }),
    stop: async () => {
      stopLive();
      await cup.stop();
      tables.stop();
      await store.close();
    }
  };
}

export interface CupParts {
  /** The cup's rows: the entries, and under `play` the rows of a cup that is played. */
  readonly store: CupStore & { readonly play: CupPlayStore };
  /** The wallet, as registration and the settlement use it. */
  readonly money: CupMoney & CupConductorDeps["money"];
  readonly tables: CupConductorDeps["tables"];
  readonly clock: Clock;
  readonly createScheduler: () => TurnTimerScheduler;
  readonly startLoop: typeof startWakeLoop;
  /** Where the conductor's lines go; the console unless a test keeps them. */
  readonly log?: (line: string) => void;
}

/**
 * The cup's moving parts on one store and one registry of tables, as they run
 * in the server: registration, the conductor, and the one loop that wakes both.
 * One wake is one pass of each, registration first: an entry that was paid for
 * in the last instant before the start is settled before the field is fixed.
 */
export function assembleCup(parts: CupParts): {
  readonly service: CupService;
  readonly conductor: CupConductor;
  readonly loop: WakeLoop;
  /**
   * Ends the loop and the conductor's timers, waits until nothing of theirs is
   * under way, and gives the conductor's lease up so that another process
   * conducts at once: the store can be closed after it.
   */
  stop(): Promise<void>;
} {
  const service = new CupService({ store: parts.store, money: parts.money, clock: parts.clock });
  const held: { loop?: WakeLoop } = {};
  const conductor = new CupConductor({
    store: parts.store.play,
    money: parts.money,
    tables: parts.tables,
    clock: parts.clock,
    createScheduler: parts.createScheduler,
    wakeNow: () => held.loop?.kick(),
    ...(parts.log !== undefined ? { log: parts.log } : {})
  });
  const wake = async (): Promise<void> => {
    try {
      await service.wake();
    } finally {
      await conductor.conduct();
    }
  };
  const loop = parts.startLoop(wake, WAKE_INTERVAL_MS);
  held.loop = loop;
  return {
    service,
    conductor,
    loop,
    stop: async () => {
      await loop.stop();
      conductor.stop();
      await conductor.settled();
      await conductor.release();
    }
  };
}
