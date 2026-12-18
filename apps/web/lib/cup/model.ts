import { cup } from "@domino-poker/shared";

/**
 * The one place that reads a `CupView`.
 *
 * Everything the cup's screens draw comes from the `CupModel` built here, so a
 * field the server adds or renames is met in this file and nowhere else. What
 * happens to the one who looks is not decided here: `cup.cupStatus` in the
 * shared package decides it, for the server and every client alike.
 *
 * A model does not hold the instant it was asked for: two views of the same
 * cup in the same phase give equal models.
 */

/** One stage on the path to the final. */
export interface CupStageRow {
  readonly stage: cup.Stage;
  /** An estimate of the stage's length in minutes. No stage has a time limit. */
  readonly minutes: number;
}

export interface CupPrize {
  readonly place: number;
  /** Percent of the pool. */
  readonly weight: number;
  readonly amount: number;
}

/**
 * The outcome of the last settled cup, shown all week beside the next cup's
 * registration: its champion, and the viewer's own place and prize.
 */
export interface LastCupOutcome {
  readonly week: number | null;
  readonly champion: string;
  /** Null for a viewer who did not reach the final table. */
  readonly myPlace: number | null;
  readonly myPrize: number | null;
}

export interface CupModel {
  /** Names the cup in every command. */
  readonly id: string;
  /** ISO week of the cup, from its id. */
  readonly week: number | null;
  readonly phase: cup.CupPhase;
  readonly player: cup.CupPlayerStatus;
  readonly startsAt: number;
  readonly checkInOpensAt: number;
  readonly entryFee: number;
  readonly guarantee: number;
  /** As the server reports it: never computed here. */
  readonly prizePool: number;
  readonly prizes: readonly CupPrize[];
  /** Accounts that hold a place. */
  readonly entries: number;
  /** Null until check-in opens; from the start on, the field that was drawn. */
  readonly checkedIn: number | null;
  /** Players the path is drawn for: those registered before the start, the drawn field after it. */
  readonly field: number;
  /** How many players the cup still needs to be played at all. */
  readonly missingPlayers: number;
  readonly stages: readonly CupStageRow[];
  /** An estimate of the whole cup for one who plays every stage: the stages and the waits before them, in minutes. */
  readonly finalistMinutes: number;
  /** Null for a guest. */
  readonly balance: number | null;
  readonly balanceAfterFee: number | null;
  /**
   * NEXT SLICE: the server's view has no field for the last cup's outcome yet.
   * When it has, map it here; the Overview already draws what this holds.
   */
  readonly lastCup: LastCupOutcome | null;
}

/** The server's clock at the instant it answered. */
export function serverInstant(view: cup.CupView): number {
  return view.now;
}

const WEEK_IN_ID = /-W(\d{1,2})$/u;

export function cupModel(view: cup.CupView): CupModel {
  const summary = view.cup;
  const { phase, player } = cup.cupStatus(view);
  const drawn = phase === "starting" || phase === "running" || phase === "finished";
  const field = drawn ? summary.checkedIn : summary.entries;
  const { minField, prizeWeights, estimatedRoundMinutes, gapMs } = cup.CUP_CONFIG;
  const stages = cup
    .plan(Math.max(field, minField))
    .map((stage) => ({ stage, minutes: stage.rounds * estimatedRoundMinutes }));
  const week = WEEK_IN_ID.exec(summary.id)?.[1];
  const amounts = cup.splitPool(summary.prizePool, prizeWeights);
  return {
    id: summary.id,
    week: week === undefined ? null : Number(week),
    phase,
    player,
    startsAt: summary.startsAt,
    checkInOpensAt: summary.checkInOpensAt,
    entryFee: summary.entryFee,
    guarantee: summary.guarantee,
    prizePool: summary.prizePool,
    prizes: prizeWeights.map((weight, index) => ({ place: index + 1, weight, amount: amounts[index] ?? 0 })),
    entries: summary.entries,
    checkedIn: phase === "registration" ? null : summary.checkedIn,
    field,
    missingPlayers: Math.max(0, minField - field),
    stages,
    finalistMinutes: stages.reduce((sum, row) => sum + row.minutes + gapMs / 60_000, 0),
    balance: view.me?.balance ?? null,
    balanceAfterFee: view.me === undefined ? null : view.me.balance - summary.entryFee,
    lastCup: null
  };
}
