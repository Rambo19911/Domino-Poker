import { replaySteps, type MultiplayerEvent } from "@domino-poker/core/multiplayer";
import { league, type KeptOpening, type LeagueReviewSummary, type MatchReview } from "@domino-poker/shared";

import { failureKind } from "../cup/failureKind.js";
import { matchReviewOf } from "../review/matchReviewOf.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import { gameOf, type LeagueStore, type PastGame } from "./LeagueStore.js";
import { helpOf, PERSON, playSaved } from "./savedGame.js";

export interface LeagueReviewsDeps {
  readonly store: Pick<LeagueStore, "finishedRuns" | "pastGame">;
  readonly clock: Clock;
  readonly log?: (line: string) => void;
}

/**
 * An account's own finished games of the league. Everybody in a group plays the same tiles, so nothing of a game but its
 * points is told before its day is over by the server's clock: not even to who has played it, who may have a second account.
 */
export class LeagueReviews {
  private readonly log: (line: string) => void;

  constructor(private readonly deps: LeagueReviewsDeps) {
    this.log = deps.log ?? ((line) => console.error(line));
  }

  /** The latest first. */
  async recent(userId: string, limit: number): Promise<readonly LeagueReviewSummary[]> {
    const { store, clock } = this.deps;
    const today = league.dayOf(clock());
    const runs = await store.finishedRuns(userId, limit);
    return runs.map(({ day, points, finishedAt }) => ({ day, finishedAt, rounds: league.LEAGUE_CONFIG.rounds, points, isDayOver: day < today }));
  }

  /** `undefined`: the day is not over, the account has no finished game of it, or it cannot be read. `name`: what the account is called. */
  async review(day: string, userId: string, name: string): Promise<MatchReview | undefined> {
    const past = await this.deps.store.pastGame(userId, day, this.deps.clock());
    if (past === undefined) return undefined;
    try {
      return reviewOfRun(past, name);
    } catch (error) {
      // The failure itself may quote the run.
      this.log(`[review] a league game of ${day} cannot be read (${failureKind(error)})`);
      return undefined;
    }
  }
}

/** The game of a run, played again from what was saved and read as a game of the rooms is. Throws when it does not end as the run did. */
export function reviewOfRun({ run, game }: PastGame, name: string): MatchReview {
  const events: MultiplayerEvent[] = [];
  const opened: KeptOpening[] = [];
  const { director } = playSaved(run, game, {
    clock: () => 0,
    onEventsAppended: (more) => void events.push(...more.map(({ event }) => event)),
    onEyeOpened: (opening) => void opened.push(opening)
  });
  // The last action is the last tile: the table itself counts the round and ends the game.
  director.advance();
  const { gameId: matchId, seed } = gameOf(game);
  const { dealers } = game;
  const rounds = dealers.length;
  const { lightning, eye } = helpOf(run, game);
  const steps = replaySteps(events, seed, rounds, lightning, dealers);
  const { phase, players } = steps.at(-1)!.state;
  const person = players[PERSON]!;
  if (phase !== "gameEnd" || person.totalScore !== run.points) throw new Error("A run of the league does not end as it did.");
  return matchReviewOf(steps, { seatIndex: PERSON, corePlayerId: person.id }, eye && { teams: eye.teams, opened }, { matchId, rounds, names: [name, null, null, null] });
}
