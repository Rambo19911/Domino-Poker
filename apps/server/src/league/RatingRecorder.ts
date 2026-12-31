import type { league } from "@domino-poker/shared";

import { failureKind } from "../cup/failureKind.js";
import { startWakeLoop, type WakeLoop } from "../cup/wakeLoop.js";
import type { RatedGame } from "../storage/OutcomeRecorder.js";
import { DAY_MS } from "../time/utcDay.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { LeagueStore } from "./LeagueStore.js";

export interface RatingRecorderDeps {
  readonly store: Pick<LeagueStore, "countGame" | "uncountedGames" | "ratingInGame">;
  readonly clock: Clock;
}

const ROUND_MS = 60_000;
/** The other recorders write the results of a game as it ends. After so long they are there, or will never be. */
const WRITTEN_AFTER_MS = 60_000;
/** Also after days with the server away, or with an older release in its place. */
const LOOKS_BACK_MS = 14 * DAY_MS;

/**
 * Moves the personal rating after each game in the rooms that counts.
 *
 * The game is counted as it ends, for its result screen asks at once. Nothing is remembered of one that could not be: because the
 * week before is not closed yet, the database was away, or the server stopped. Its results are in the database, and there the next
 * round finds it, at whatever server. The store counts each game once.
 */
export class RatingRecorder {
  private readonly counting = new Map<string, Promise<void>>();
  private isStopped = false;
  private loop: WakeLoop | undefined;

  constructor(private readonly deps: RatingRecorderDeps) {}

  start(): void {
    this.loop = startWakeLoop(() => this.round(), ROUND_MS, "rating");
  }

  /** Ends when nothing is read or written any more. */
  async stop(): Promise<void> {
    this.isStopped = true;
    await Promise.all([this.loop?.stop(), ...this.counting.values()]);
  }

  /** A game has just ended here. Nobody waits for it, and it never fails. */
  record(game: RatedGame): void {
    this.counting.set(
      game.matchId,
      this.count(game).finally(() => this.counting.delete(game.matchId))
    );
  }

  /** The own rating after the game; `undefined` when it has not moved this account's, for whatever reason. */
  async after(userId: string, matchId: string): Promise<league.RatingMove | undefined> {
    await this.counting.get(matchId);
    return this.deps.store.ratingInGame(userId, matchId);
  }

  /** Counts what was left. Rejects when the database is away. */
  async round(): Promise<void> {
    const { store, clock } = this.deps;
    const now = clock();
    for (const game of await store.uncountedGames(now - LOOKS_BACK_MS, now - WRITTEN_AFTER_MS)) {
      if (this.isStopped) return;
      await this.count(game);
    }
  }

  private async count(game: RatedGame): Promise<void> {
    try {
      await this.deps.store.countGame(game);
    } catch (error) {
      // Never the error itself: it quotes the row, and the row has the accounts' ids.
      console.error(`[rating] a game waits: ${failureKind(error)}`);
    }
  }
}
