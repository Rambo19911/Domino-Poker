import type { AuthService } from "../auth/AuthService.js";
import type { CupMode } from "../config.js";
import { isPostgresDatabaseUrl } from "../storage/index.js";
import type { Pace } from "../rooms/pacing.js";
import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import type { WalletService } from "../wallet/WalletService.js";
import { createCupHandler, type CupHandler } from "./cupRoutes.js";
import { CupService } from "./CupService.js";
import { CupTables } from "./CupTables.js";
import { PostgresCupStore } from "./PostgresCupStore.js";
import { startWakeLoop } from "./wakeLoop.js";

/**
 * The one place that decides whether the Weekly Cup exists in this process.
 * `CUP_MODE=off` (the default): nothing is built, no connection is opened, no
 * timer runs, no row is written, and the server is what it was before the cup.
 */

/** How often the wake loop asks what is due. Requests catch up on their own, so this only bounds the idle delay. */
export const WAKE_INTERVAL_MS = 10_000;

export interface CupModule {
  readonly handler: CupHandler;
  /**
   * The cup's live tables. The gateway attaches them to reach their players;
   * whoever runs the cup's stages opens and disposes of tables in them.
   */
  readonly tables: CupTables;
  /** Stops the wake loop and the tables, and closes the cup's database connections. */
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
  const service = new CupService({ store, money: wallet, clock: options.clock });
  const loop = (options.startLoop ?? startWakeLoop)(() => service.wake(), WAKE_INTERVAL_MS);
  const tables = new CupTables({
    clock: options.clock,
    createScheduler: options.createScheduler,
    pace: options.pace,
    ...(options.chatFilter !== undefined ? { chatFilter: options.chatFilter } : {})
  });
  return {
    tables,
    handler: createCupHandler({
      auth,
      service,
      webOrigins: options.webOrigins,
      clock: options.clock,
      dev: options.dev,
      trustProxy: options.trustProxy
    }),
    stop: async () => {
      await loop.stop();
      tables.stop();
      await store.close();
    }
  };
}
