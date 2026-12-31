import type { BotDifficulty } from "@domino-poker/analyst/difficulty";
import type { Findings } from "@domino-poker/analyst/gameAnalysis";
import type { PlayedRound } from "@domino-poker/analyst/playedRound";
import type { GameToPlay } from "@domino-poker/core/multiplayer";
import type { cup, MatchReview } from "@domino-poker/shared";

/** What the child process can work out, by its name. What is given and what comes back are plain data: both are sent as JSON. */
export interface Jobs {
  /** The points that a strong bot in seat 0 has at the end of a game against three bots of the server. */
  readonly strongBot: { readonly given: { readonly level: BotDifficulty; readonly game: GameToPlay }; readonly result: number };
  /** What each of these people gave away in a round that is over: at most `most` of their choices are looked at, beginning with `from` (`judgeRound`). */
  readonly playedRound: {
    readonly given: { readonly id: string; readonly round: PlayedRound; readonly seats: readonly cup.SeatNo[]; readonly most: number; readonly from: number };
    readonly result: readonly cup.JudgedSeat[];
  };
  /** What the Match Analyst finds in one round of a finished game: in the player's bid, and in each tile they had a choice of. */
  readonly review: { readonly given: { readonly review: MatchReview; readonly round: number }; readonly result: Findings };
}
export type JobKind = keyof Jobs;

/** One of a kind; a game of a strong bot where none is named. */
export interface Job<Kind extends JobKind = "strongBot"> {
  readonly kind: Kind;
  readonly given: Jobs[Kind]["given"];
}
/** As it is sent to the child process. */
export type AnyJob = { readonly [Kind in JobKind]: Job<Kind> }[JobKind];

/**
 * The jobs of one kind that wait. They stand nowhere but in the database, as what has no result yet, and are looked for
 * there each time: so nothing is lost with a process, and what has been saved is not found again.
 */
export interface JobQueue<Kind extends JobKind> {
  readonly kind: Kind;
  /** So many times a job is given, one right after another, before it is given up. Three where nothing is said. */
  readonly tries?: number | undefined;
  /** A job that takes longer will not end by itself, and is ended. `JOB_LIMIT_MS` where nothing is said. */
  readonly limitMs?: number | undefined;
  /** The next one that has no result, but for those of `setAside`. The id stands in the server's log when the job fails. */
  next(setAside: ReadonlySet<string>): Promise<{ readonly id: string; readonly given: Jobs[Kind]["given"] } | undefined>;
  save(id: string, result: Jobs[Kind]["result"]): Promise<void>;
  /** The job has no result. Its id is among those of `setAside` until the next start of the server. */
  giveUp(id: string): Promise<void>;
}
export type AnyJobQueue = { readonly [Kind in JobKind]: JobQueue<Kind> }[JobKind];
