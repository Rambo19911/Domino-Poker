import { cup as sharedCup, type PublicLoadout } from "@domino-poker/shared";

import type { AuthService } from "../auth/AuthService.js";
import type { SaidTexts } from "../chat/SaidTexts.js";
import type { CupMode } from "../config.js";
import type { SatTogether } from "../letters/meetings.js";
import type { ExtensionLink, GatewayExtension } from "../net/GatewayExtension.js";
import { isPostgresDatabaseUrl } from "../storage/index.js";
import type { GiftTill } from "../reactions/GiftTill.js";
import type { Pace } from "../rooms/pacing.js";
import type { LightningOwners } from "../store/lightning.js";
import type { ListLooks } from "../store/LoadoutService.js";
import type { EyeOwners } from "../teams/eyeTeams.js";
import type { AnyJobQueue } from "../compute/jobs.js";
import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import type { WalletService } from "../wallet/WalletService.js";
import { BestPlay } from "./BestPlay.js";
import { CupAdmin, type CupAdminStore } from "./CupAdmin.js";
import { CupConductor, type CupConductorDeps } from "./CupConductor.js";
import { cupGateway } from "./cupGateway.js";
import { CupLive, TICK_MS } from "./CupLive.js";
import type { CupPlayStore } from "./CupPlayStore.js";
import type { CupStore } from "./CupStore.js";
import { CupJournal } from "./cupJournal.js";
import { createCupHandler, type CupHandler } from "./cupRoutes.js";
import { CupService, type CupMoney } from "./CupService.js";
import { CupTables } from "./CupTables.js";
import { failureKind } from "./failureKind.js";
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
  /** The cup as the admin page shows it, and the admin's actions on it. */
  readonly admin: CupAdmin;
  /** The rounds that wait for the process that computes. */
  readonly bestPlay: AnyJobQueue;
  /** Whether the account's name may not change now: it is still in a cup that runs (decision 29). */
  nameFrozen(userId: string): Promise<boolean>;
  /** Whether a cup is in check-in or running now. */
  inPlay(): Promise<boolean>;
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
  /** Where every line of the tables' chats is remembered as said: the lobby's own, for the translation. */
  readonly said?: SaidTexts | undefined;
  /** What the connection's account wears, once it is known; without it no seat says. */
  readonly loadoutOf?: (link: ExtensionLink) => PublicLoadout | undefined;
  /** What the champions wear; without it no row says. */
  readonly listLooks?: ListLooks | undefined;
  /** Who plays with Lightning; without it nobody does. */
  readonly lightningOwners?: LightningOwners | undefined;
  /** The same for Crystal Eye. */
  readonly eyeOwners: EyeOwners | undefined;
  /** Told who has a seat at a table, as it is opened and at the end of its match; without it nobody is. */
  readonly satTogether?: SatTogether | undefined;
  /** Where gifts are paid for, one for every game of the server; without it nobody has coins for one. */
  readonly gifts?: GiftTill | undefined;
  readonly onBalance: CupParts["onBalance"];
  /** A round may wait in `bestPlay` now. */
  readonly roundKept?: CupParts["roundKept"];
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
  // The tables' lines go to the log as before, and the last of them to the admin page, beside the conductor's.
  const journal = new CupJournal(options.clock);
  const tables = new CupTables({
    clock: options.clock,
    createScheduler: options.createScheduler,
    pace: options.pace,
    listOwned: (userId) => wallet.listOwnedItems(userId),
    gifts: options.gifts,
    log: (line) => {
      journal.add(line);
      console.error(line);
    },
    ...(options.chatFilter !== undefined ? { chatFilter: options.chatFilter } : {}),
    said: options.said,
    satTogether: options.satTogether,
    ...(options.loadoutOf !== undefined ? { loadoutOf: options.loadoutOf } : {})
  });
  const cup = assembleCup({
    store,
    money: wallet,
    tables,
    clock: options.clock,
    createScheduler: options.createScheduler,
    startLoop: options.startLoop ?? startWakeLoop,
    lightningOwners: options.lightningOwners,
    eyeOwners: options.eyeOwners,
    onBalance: options.onBalance,
    roundKept: options.roundKept,
    journal
  });
  const bestPlay = new BestPlay({ store: store.play, clock: options.clock });
  const live = new CupLive({ store, rows: store.live, balance: (userId) => wallet.getBalance(userId), tables, listLooks: options.listLooks, best: (played) => bestPlay.list(played), clock: options.clock });
  const stopLive = (options.startLive ?? startLiveTicks)(() => live.tick());
  return {
    tables,
    extension: cupGateway(tables, live),
    admin: cup.admin,
    bestPlay,
    handler: createCupHandler({
      auth,
      service: cup.service,
      webOrigins: options.webOrigins,
      clock: options.clock,
      dev: options.dev,
      trustProxy: options.trustProxy
    }),
    nameFrozen: async (userId) => (await store.entriesNotOver(userId)).some((entry) => sharedCup.nameFrozen(entry.cupState, entry.entryState)),
    inPlay: async () => (await store.play.cupsInPlay()).some(({ cup: { state } }) => state === "check_in" || state === "running"),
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
  readonly store: CupStore & { readonly play: CupPlayStore; readonly admin: CupAdminStore };
  /** The wallet, as registration and the settlement use it. */
  readonly money: CupMoney & CupConductorDeps["money"];
  readonly tables: CupConductorDeps["tables"] & Pick<CupTables, "publicViews">;
  readonly clock: Clock;
  readonly createScheduler: () => TurnTimerScheduler;
  readonly startLoop: typeof startWakeLoop;
  /** Who plays with Lightning; without it nobody does. */
  readonly lightningOwners?: LightningOwners | undefined;
  /** The same for Crystal Eye. */
  readonly eyeOwners: EyeOwners | undefined;
  /** The cup has given an account coins, a prize or its own back, and they are written: what it has now. Nobody waits for it, and it may not throw. */
  readonly onBalance: (userId: string, balance: number) => void;
  /** A round in which people chose something is over and written down. */
  readonly roundKept?: (() => void) | undefined;
  /** Where the conductor's lines go; the console unless a test keeps them. */
  readonly log?: (line: string) => void;
  /** Keeps the last lines for the admin page: the conductor's, and whatever else the caller adds. A new one if left out. */
  readonly journal?: CupJournal;
}

/** The wallet, for all of the cup: whatever it gives an account, by whichever part, the account is told. */
function tellingMoney(money: CupParts["money"], onBalance: CupParts["onBalance"]): CupParts["money"] {
  const told = async (userId: string, given: Promise<number>): Promise<number> => {
    const balance = await given;
    onBalance(userId, balance);
    return balance;
  };
  return {
    getBalance: (userId) => money.getBalance(userId),
    debitCupEntry: (userId, ref, fee) => money.debitCupEntry(userId, ref, fee),
    debitCupDonation: (userId, ref, amount) => money.debitCupDonation(userId, ref, amount),
    refundCupEntry: (userId, ref, amount) => told(userId, money.refundCupEntry(userId, ref, amount)),
    refundCupDonation: (userId, ref, amount) => told(userId, money.refundCupDonation(userId, ref, amount)),
    creditCupPrize: (userId, ref, amount) => told(userId, money.creditCupPrize(userId, ref, amount))
  };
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
  readonly admin: CupAdmin;
  readonly loop: WakeLoop;
  /**
   * Ends the loop and the conductor's timers, waits until nothing of theirs is
   * under way, and gives the conductor's lease up so that another process
   * conducts at once: the store can be closed after it.
   */
  stop(): Promise<void>;
} {
  const money = tellingMoney(parts.money, parts.onBalance);
  const service = new CupService({ store: parts.store, money, clock: parts.clock });
  const held: { loop?: WakeLoop } = {};
  const journal = parts.journal ?? new CupJournal(parts.clock);
  const say = parts.log ?? ((line: string) => console.error(line));
  const log = (line: string): void => {
    journal.add(line);
    say(line);
  };
  const conductor = new CupConductor({
    store: parts.store.play,
    money,
    tables: parts.tables,
    clock: parts.clock,
    createScheduler: parts.createScheduler,
    wakeNow: () => held.loop?.kick(),
    lightningOwners: parts.lightningOwners,
    eyeOwners: parts.eyeOwners,
    roundKept: parts.roundKept,
    log
  });
  const wake = async (): Promise<void> => {
    try {
      try {
        await service.wake();
      } finally {
        await conductor.conduct();
      }
    } catch (error) {
      // The loop logs it; the admin page counts it.
      journal.add(`[cup] wake failed: ${failureKind(error)}`);
      throw error;
    }
  };
  const loop = parts.startLoop(wake, WAKE_INTERVAL_MS, "cup");
  held.loop = loop;
  const admin = new CupAdmin({
    store: parts.store,
    service,
    conductor,
    tables: parts.tables,
    journal,
    log,
    clock: parts.clock,
    wakeNow: () => loop.kick()
  });
  return {
    service,
    conductor,
    admin,
    loop,
    stop: async () => {
      await loop.stop();
      conductor.stop();
      await conductor.settled();
      await conductor.release();
    }
  };
}
