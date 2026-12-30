import type { GatewayExtension } from "../net/GatewayExtension.js";
import type { Pace } from "../rooms/pacing.js";
import { isPostgresDatabaseUrl } from "../storage/index.js";
import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import { LeagueGateway } from "./leagueGateway.js";
import { LeagueService } from "./LeagueService.js";
import { PostgresLeagueStore } from "./PostgresLeagueStore.js";

export interface LeagueModule {
  /** What the gateway attaches: the tables of the league behind the capability `league1`. */
  readonly extension: GatewayExtension;
  /** Ends when nothing is read or written any more. The games wait as they are saved. */
  stop(): Promise<void>;
}

export interface MountLeagueOptions {
  readonly databaseUrl: string;
  readonly clock: Clock;
  /** One timer each: the server's own kind, as the rooms have. */
  readonly createScheduler: () => TurnTimerScheduler;
  /** The tempo of the bots: the rooms' own. */
  readonly pace: Pace;
}

/** The weekly league of this process. It has no SQLite store: without PostgreSQL there is none, and nothing is built. */
export function mountLeague({ databaseUrl, clock, createScheduler, pace }: MountLeagueOptions): LeagueModule | undefined {
  if (!isPostgresDatabaseUrl(databaseUrl)) return undefined;
  const store = PostgresLeagueStore.open(databaseUrl);
  const service = new LeagueService({ store, clock, createScheduler, pace, tell: (userId, standing) => extension.tell(userId, standing) });
  const extension: LeagueGateway = new LeagueGateway({ service, clock });
  return {
    extension,
    stop: async () => {
      await service.stop();
      await store.close();
    }
  };
}

/**
 * The clock of the whole server. `TEST_CLOCK_OFFSET_MS` moves it, for looking at whole weeks of the league without
 * waiting for them. A production server ignores that, whatever its environment says.
 */
export function serverClock(nodeEnv: string, offsetMs: string | undefined): Clock {
  if (nodeEnv === "production") return () => Date.now();
  const offset = Number(offsetMs ?? 0);
  if (!Number.isSafeInteger(offset)) throw new Error("TEST_CLOCK_OFFSET_MS has to be a whole number of milliseconds.");
  return () => Date.now() + offset;
}
