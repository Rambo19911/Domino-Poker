import { randomBytes, randomUUID } from "node:crypto";

import { CLASSIC_CONFIG } from "@domino-poker/core/classic";

import type { AuthService } from "../auth/AuthService.js";
import type { SaidTexts } from "../chat/SaidTexts.js";
import type { ClassicMode } from "../config.js";
import { failureKind } from "../cup/failureKind.js";
import { startWakeLoop } from "../cup/wakeLoop.js";
import type { SatTogether } from "../letters/meetings.js";
import type { ExtensionLink, GatewayExtension } from "../net/GatewayExtension.js";
import type { GiftTill } from "../reactions/GiftTill.js";
import { isPostgresDatabaseUrl } from "../storage/index.js";
import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import type { LightningOwners } from "../store/lightning.js";
import type { ListLooks } from "../store/LoadoutService.js";
import type { WalletService } from "../wallet/WalletService.js";
import type { Person, ShownOf } from "./classicAudience.js";
import { classicGateway } from "./classicGateway.js";
import { LedgerMoney } from "./classicMoney.js";
import { reconcileClassic } from "./classicReconcile.js";
import { createClassicHandler, type ClassicHandler } from "./classicRoutes.js";
import { ClassicRooms } from "./ClassicRooms.js";
import { ClassicTables } from "./ClassicTables.js";
import { PostgresClassicStore } from "./PostgresClassicStore.js";

/**
 * The one place that decides whether Classic Domino exists in this process.
 * `CLASSIC_MODE=off` (the default): nothing is built, no connection is opened,
 * no loop runs, no row is written, no client is sent a `CLASSIC_` frame, and
 * no `/classic/` route exists.
 *
 * One process runs Classic: the reconcile loop returns the fees of every room
 * this process does not hold, so a second process with Classic on would
 * refund the first one's open rooms.
 */

/** How often fees left behind by a crash or a failed write are looked for (and once at the start). */
export const RECONCILE_INTERVAL_MS = 60_000;

export interface ClassicModule {
  readonly extension: GatewayExtension;
  readonly rooms: ClassicRooms;
  /** `GET /classic/leaderboard` and `GET /classic/stats/me`. */
  readonly handler: ClassicHandler;
  /** Closes every room for maintenance with a full refund, stops the loop and closes the database connections. */
  stop(): Promise<void>;
}

export interface MountClassicOptions {
  readonly mode: ClassicMode;
  /** Whether rooms for All Fives may be opened (`CLASSIC_FIVES`). */
  readonly fives: ClassicMode;
  readonly databaseUrl: string;
  /** Whose statistics are asked for: `GET /classic/stats/me`. */
  readonly auth: AuthService | undefined;
  readonly wallet: WalletService | undefined;
  readonly clock: Clock;
  readonly createScheduler: () => TurnTimerScheduler;
  /** The pause before a move the server makes for a seat: the server's bot tempo (`BOT_PACE_MS`). */
  readonly botPaceMs: number;
  /** Masks blocked words in the rooms' chat lines: the lobby's filter, or none. */
  readonly chatFilter?: ((text: string) => string) | undefined;
  /** Where every line of the rooms' chats is remembered as said: the lobby's own, for the translation. */
  readonly said?: SaidTexts | undefined;
  /** J19: the person plays in an MP room or a cup match now. */
  readonly busyElsewhere: (person: Person) => boolean;
  /** Whether a new match may be made ready now; not while an update comes. */
  readonly mayStartGame: () => boolean;
  /** A match started or is over. */
  readonly matchChanged: () => void;
  /** What others are shown for the connection's person besides the name and the key; a guest has no avatar and wears nothing. */
  readonly profileOf: (link: ExtensionLink) => ShownOf;
  /** What the people on the leaderboard wear; without it no row says. */
  readonly listLooks?: ListLooks | undefined;
  /** Who plays with Lightning; without it nobody does. */
  readonly lightningOwners?: LightningOwners | undefined;
  /** Told who plays a match, as it starts and at its end; without it nobody is. */
  readonly satTogether?: SatTogether | undefined;
  /** Where gifts are paid for, one for every game of the server; without it nobody has coins for one. */
  readonly gifts?: GiftTill | undefined;
  /** The routes' CORS origins, as the other routes'. */
  readonly webOrigins: readonly string[];
  readonly dev: boolean;
  /** Whether the routes' rate limit may key by `X-Forwarded-For`. */
  readonly trustProxy: boolean;
  /** The loop that runs the reconcile pass; a test gives its own to run it by hand. */
  readonly startLoop?: typeof startWakeLoop;
  readonly log?: (line: string) => void;
}

export function mountClassic(options: MountClassicOptions): ClassicModule | undefined {
  if (options.mode === "off") {
    return undefined;
  }
  const { auth, wallet } = options;
  if (!isPostgresDatabaseUrl(options.databaseUrl) || auth === undefined || wallet === undefined) {
    throw new Error("CLASSIC_MODE=on needs a PostgreSQL DATABASE_URL: Classic Domino has no SQLite store.");
  }
  const log = options.log ?? ((line: string) => console.error(line));
  const { clock } = options;
  const store = PostgresClassicStore.open(options.databaseUrl, options.listLooks);
  const rooms = new ClassicRooms({
    clock,
    createScheduler: options.createScheduler,
    money: new LedgerMoney({ store, wallet, clock, log }),
    matches: (host) =>
      new ClassicTables({
        host,
        clock,
        createScheduler: options.createScheduler,
        times: { turnMs: CLASSIC_CONFIG.turnMs, passPauseMs: CLASSIC_CONFIG.passPauseMs, roundPauseMs: CLASSIC_CONFIG.roundPauseMs, botMs: options.botPaceMs }
      }),
    chatFilter: options.chatFilter,
    said: options.said,
    lightningOwners: options.lightningOwners,
    satTogether: options.satTogether,
    listOwned: (userId) => wallet.listOwnedItems(userId),
    gifts: options.gifts,
    busyElsewhere: options.busyElsewhere,
    mayStartGame: options.mayStartGame,
    fives: options.fives === "on",
    matchChanged: options.matchChanged,
    newRoomId: randomUUID,
    newSeed: () => randomBytes(16).toString("hex"),
    log
  });
  const reconcile = async (): Promise<void> => {
    try {
      const report = await reconcileClassic({ store, wallet, clock, isLive: (roomId) => rooms.isLive(roomId), log });
      if (Object.values(report).some((count) => count > 0)) {
        log(`[classic] reconcile: refunded ${report.refunded}, dropped ${report.dropped}, abandoned ${report.abandoned}, paid ${report.paid}`);
      }
    } catch (error) {
      log(`[classic] reconcile failed (${failureKind(error)})`);
    }
  };
  const loop = (options.startLoop ?? startWakeLoop)(reconcile, RECONCILE_INTERVAL_MS, "classic");
  return {
    rooms,
    extension: classicGateway(rooms, { clock, profileOf: options.profileOf }),
    handler: createClassicHandler({ auth, standings: store, webOrigins: options.webOrigins, clock, dev: options.dev, trustProxy: options.trustProxy }),
    stop: async () => {
      await rooms.stop();
      await loop.stop();
      await store.close();
    }
  };
}
