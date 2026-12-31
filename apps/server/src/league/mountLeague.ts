import type { PublicKey } from "@domino-poker/shared";

import type { JobQueue } from "../compute/jobs.js";
import type { GatewayExtension } from "../net/GatewayExtension.js";
import type { Pace } from "../rooms/pacing.js";
import { isPostgresDatabaseUrl } from "../storage/index.js";
import type { RatedGame } from "../storage/OutcomeRecorder.js";
import { NO_OWNERS } from "../store/lightning.js";
import type { ListLooks } from "../store/LoadoutService.js";
import { NO_TEAMS } from "../teams/eyeTeams.js";
import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import { LeagueGateway } from "./leagueGateway.js";
import { LeagueKeeper } from "./LeagueKeeper.js";
import type { LeagueStore } from "./LeagueStore.js";
import { LeaguePages } from "./LeaguePages.js";
import { LeagueReviews } from "./LeagueReviews.js";
import { LeagueService, type LeagueHelp } from "./LeagueService.js";
import { PostgresLeagueStore } from "./PostgresLeagueStore.js";
import { RatingRecorder } from "./RatingRecorder.js";
import { WeekCloser } from "./WeekCloser.js";

export interface LeagueModule extends Pick<LeagueStore, "bestLevelOf"> {
  /** What the gateway attaches: the tables of the league behind the capability `league1`. */
  readonly extension: GatewayExtension;
  /** What `/league` answers. */
  readonly pages: LeaguePages;
  /** The finished games, to look back at. */
  readonly reviews: LeagueReviews;
  /** Who has their game of the day open and not over: for the places of friends. Nobody while the league is switched off. */
  readonly playing: () => readonly PublicKey[];
  /** The games of the strong bots that wait for the process that computes. */
  readonly bots: JobQueue<"strongBot">;
  /** A game in a room of Domino Poker that counts has ended: it moves the ratings, also while the league is switched off. */
  rated(game: RatedGame): void;
  /** The switch of the league was turned: nobody falls for a week in which it was off, however short. */
  switched(): void;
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
  /** Called when `bots` may have something new. */
  readonly botsWait: () => void;
  /** Who plays with Lightning; without it nobody does. */
  readonly lightningOwners?: LeagueHelp["lightningOwners"] | undefined;
  /** The same for Crystal Eye. */
  readonly eyeOwners?: LeagueHelp["eyeOwners"] | undefined;
  /** What an account has bought; without it nobody has a hint of the Sage. */
  readonly listOwnedItems?: LeagueHelp["listOwnedItems"] | undefined;
  /** What the people of a group wear; without it no row says. */
  readonly listLooks?: ListLooks | undefined;
  /** Whether the league is switched on now; without it, it always is. While it is off no game begins. Weeks are closed and prizes laid ready all the same. */
  readonly isOn?: (() => boolean) | undefined;
  /** The account has finished a game of the league just now. It may be told of one game more than once. */
  readonly gameEnded?: ((userId: string) => void) | undefined;
  /** The prize of a week waits for the account as a parcel; without it, its pages find that when they next ask. */
  readonly prizeCame?: ((userId: string) => void) | undefined;
}

/** The weekly league of this process. It has no SQLite store: without PostgreSQL there is none, and nothing is built. */
export function mountLeague({
  databaseUrl,
  clock,
  createScheduler,
  pace,
  botsWait,
  lightningOwners = async () => NO_OWNERS,
  eyeOwners = async () => NO_TEAMS,
  listOwnedItems = async () => [],
  listLooks = async () => new Map(),
  isOn = () => true,
  gameEnded = () => undefined,
  prizeCame = () => undefined
}: MountLeagueOptions): LeagueModule | undefined {
  if (!isPostgresDatabaseUrl(databaseUrl)) return undefined;
  const store = PostgresLeagueStore.open(databaseUrl);
  const tell: LeagueGateway["tell"] = (userId, standing) => {
    extension.tell(userId, standing);
    // Without points the day was over first.
    if (standing.status === "over" && standing.points !== undefined) gameEnded(userId);
  };
  const service = new LeagueService({
    store,
    clock,
    createScheduler,
    pace,
    lightningOwners,
    eyeOwners,
    listOwnedItems,
    isOn,
    dayOpened: botsWait,
    dayBegan: () => closer.dayBegan(),
    tell
  });
  const keeper = new LeagueKeeper({ store, tell });
  const closer = new WeekCloser({ store, standIn: (day) => keeper.standIn(day), isOn, prizeCame, clock });
  const ratings = new RatingRecorder({ store, clock });
  const extension: LeagueGateway = new LeagueGateway({ service, clock });
  service.start();
  closer.start();
  ratings.start();
  return {
    extension,
    pages: new LeaguePages({ store, ratings, listLooks, isOn, clock }),
    reviews: new LeagueReviews({ store, clock }),
    playing: () => (isOn() ? extension.playing() : []),
    bots: keeper,
    bestLevelOf: (userId) => store.bestLevelOf(userId),
    rated: (game) => ratings.record(game),
    switched: () => closer.switched(),
    stop: async () => {
      await Promise.all([service.stop(), closer.stop(), ratings.stop()]);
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
