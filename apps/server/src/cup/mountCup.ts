import type { AuthService } from "../auth/AuthService.js";
import type { CupMode } from "../config.js";
import { isPostgresDatabaseUrl } from "../storage/index.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { WalletService } from "../wallet/WalletService.js";
import { createCupHandler, type CupHandler } from "./cupRoutes.js";
import { CupService } from "./CupService.js";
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
  /** Stops the wake loop and closes the cup's database connections. */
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
  return {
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
      await store.close();
    }
  };
}
