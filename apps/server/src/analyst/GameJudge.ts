import { REVIEW_ENGINE_VERSION, type Findings } from "@domino-poker/analyst/gameAnalysis";
import { lostIn } from "@domino-poker/analyst/lostIn";
import { roundsOf } from "@domino-poker/analyst/rounds";
import type { MatchReview } from "@domino-poker/shared";

import type { JobQueue, Jobs } from "../compute/jobs.js";
import { failureKind } from "../cup/failureKind.js";
import type { LeagueReviews } from "../league/LeagueReviews.js";
import type { ReviewService } from "../review/ReviewService.js";
import type { UnjudgedGame, VerdictStore } from "../storage/VerdictStore.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

export const ENGINE = REVIEW_ENGINE_VERSION;

/** So long after a failure no game is begun: the store gives the same one again, and what was in its way may be gone by then. */
export const REST_MS = 60_000;

export interface GameJudgeDeps {
  readonly store: Pick<VerdictStore, "nextUnjudged" | "countUnjudged" | "saveVerdict">;
  readonly reviews: Pick<ReviewService, "review">;
  /** Missing where there is no league. */
  readonly league?: Pick<LeagueReviews, "review"> | undefined;
  /** Whether the switch of the Analyst is on now. */
  readonly isOn: () => boolean;
  readonly clock: Clock;
  readonly log: (line: string) => void;
}

/** A game of which some rounds are looked over, and the others wait. */
interface GameUnderWay {
  readonly game: UnjudgedGame;
  readonly review: MatchReview;
  readonly rounds: readonly number[];
  readonly found: Findings[];
}

/**
 * The Match Analyst's verdict on every finished game of the rooms and of the league, for each of its players. The games that
 * wait stand in the database, as those without a verdict (`VerdictStore`).
 *
 * A long game takes minutes, and others wait for the process that computes: so a job is one round. What was found is kept here
 * until the game is whole; a server that stops loses that, and the next one begins the game again.
 */
export class GameJudge implements JobQueue<"review"> {
  readonly kind = "review";
  /** The store counts the failures of a game, and gives it again until there were too many. */
  readonly tries = 1;
  /** A round takes some ten seconds. One that hangs may not hold up who waits for a bot of the league. */
  readonly limitMs = 2 * 60_000;
  private current: GameUnderWay | undefined;
  private restsUntil = -Infinity;
  private counted = 0;

  constructor(private readonly deps: GameJudgeDeps) {}

  /** Switched off, it begins no round; a game under way goes on when it is on again. */
  async next(): Promise<{ readonly id: string; readonly given: Jobs["review"]["given"] } | undefined> {
    const { isOn, clock } = this.deps;
    if (this.current === undefined) await this.count();
    if (!isOn() || clock() < this.restsUntil) return undefined;
    // Its last round was looked over, but the database did not take the verdict.
    if (this.current !== undefined && roundOf(this.current) === undefined) await this.finish(this.current);
    this.current ??= await this.begin();
    if (this.current === undefined) return undefined;
    const { game, review } = this.current;
    const round = roundOf(this.current)!;
    // It stands in the server's log: the seat, for an account does not belong there.
    return { id: `${game.matchId}/${review.seat}/${round}`, given: { review, round } };
  }

  async save(_id: string, found: Findings): Promise<void> {
    const current = this.current!;
    current.found.push(found);
    if (roundOf(current) === undefined) await this.finish(current);
  }

  async giveUp(): Promise<void> {
    await this.fail(this.current!.game);
  }

  /** How many games wait, as it was counted last; for whoever asks next it is counted anew. */
  waiting(): number {
    this.count().catch((error: unknown) => this.deps.log(`[analyst] the games that wait could not be counted (${failureKind(error)})`));
    return this.counted;
  }

  private async count(): Promise<void> {
    this.counted = await this.deps.store.countUnjudged(this.deps.clock(), ENGINE);
  }

  private async begin(): Promise<GameUnderWay | undefined> {
    const { store, clock } = this.deps;
    const game = await store.nextUnjudged(clock(), ENGINE);
    if (game === undefined) return undefined;
    const review = await this.reviewOf(game);
    if (review === undefined) {
      await this.fail(game);
      return undefined;
    }
    const rounds = roundsOf(review).map(({ round }) => round);
    // Who chose nothing at all has a verdict too: there is nothing to find in the first round.
    return { game, review, rounds: rounds.length === 0 ? [1] : rounds, found: [] };
  }

  /** With what the clock chose for the player. In the league it chooses nothing: a turn there never runs out. */
  private async reviewOf({ matchId, userId, leagueDay }: UnjudgedGame): Promise<MatchReview | undefined> {
    const { reviews, league } = this.deps;
    // Nobody reads the name.
    return leagueDay === null ? reviews.review(matchId, userId, { clockToo: true }) : league?.review(leagueDay, userId, "");
  }

  private async finish({ game, review, found }: GameUnderWay): Promise<void> {
    const findings: Findings = { bids: found.flatMap(({ bids }) => bids), moves: found.flatMap(({ moves }) => moves) };
    await this.deps.store.saveVerdict(game, ENGINE, { ...lostIn(review, findings), findings }, this.deps.clock());
    this.current = undefined;
  }

  private async fail(game: UnjudgedGame): Promise<void> {
    const { store, clock } = this.deps;
    await store.saveVerdict(game, ENGINE, null, clock());
    this.current = undefined;
    this.restsUntil = clock() + REST_MS;
  }
}

/** The round to look over now; `undefined`: all of them are. */
const roundOf = ({ rounds, found }: GameUnderWay): number | undefined => rounds[found.length];
