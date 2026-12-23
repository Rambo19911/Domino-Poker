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
  /** How far the stage has come, once the cup is drawn; null while the path is the plan's. */
  readonly progress: StageProgress | null;
}

export interface StageProgress {
  readonly state: cup.SummaryStage["state"];
  readonly tablesDone: number;
  /** When play starts at its tables; null until it is drawn. */
  readonly startsAt: number | null;
}

export interface CupPrize {
  readonly place: number;
  /** Percent of the pool. */
  readonly weight: number;
  readonly amount: number;
}

/** What a paid cup meant to the one who looks, if they held a place in it. */
export type LastCupMine =
  | { readonly kind: "finalist"; readonly place: number; readonly prize: number }
  /** Out in this stage of that cup's own plan. */
  | { readonly kind: "eliminated"; readonly stage: cup.Stage }
  /** Did not check in: the fee stayed in the pool. */
  | { readonly kind: "no_show" };

/**
 * The cup that was settled last, shown all week beside the next cup's
 * registration: a paid cup with the four places of its final, or a cancelled
 * one with its reason. Every amount is the server's.
 */
export type LastCup = {
  /** ISO week of that cup, from its id. */
  readonly week: number | null;
  readonly startsAt: number;
  /** Who checked in: the field that was drawn, or the one too small to be. */
  readonly fieldSize: number;
} & (
  | {
      readonly outcome: "paid";
      readonly prizePool: number;
      /** The final, champion first. */
      readonly places: readonly (cup.CupPlace | cup.GonePlace)[];
      readonly mine: LastCupMine | null;
    }
  | {
      readonly outcome: "cancelled";
      /** Null for a reason this client has no words for. */
      readonly reason: cup.CupCancelReason | null;
      /** The fee that came back to the one who looks; null if they held no place. */
      readonly refund: number | null;
    }
);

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
  /** As the server reports them: the pool and the prizes are never computed here. */
  readonly prizePool: number;
  readonly prizes: readonly CupPrize[];
  /** What the pool is made of beside the guarantee; `patrons` null when nothing was given. Together they are the pool. */
  readonly paidIn: { readonly fees: number; readonly patrons: number | null };
  /** Who gave to the prizes; null while nobody did. */
  readonly patrons: cup.TopPatrons | null;
  /** The cup still takes coins for its prizes. */
  readonly takesDonations: boolean;
  /** What the one who looks gave to it; null when nothing. */
  readonly donated: number | null;
  /** Why the cup was cancelled; null if it was not, or for a reason this client has no words for. */
  readonly cancelReason: cup.CupCancelReason | null;
  /** Accounts that hold a place. */
  readonly entries: number;
  /** Null until check-in opens; from the start on, the field that was drawn. */
  readonly checkedIn: number | null;
  /** Players the path is drawn for: those registered before the start, the drawn field after it. */
  readonly field: number;
  /** How many players the cup still needs to be played at all. */
  readonly missingPlayers: number;
  readonly stages: readonly CupStageRow[];
  /** The stage being played, once the cup is drawn; null before the first and after the last. */
  readonly current: number | null;
  /** People still in the cup; null until it is drawn. */
  readonly stillIn: number | null;
  /** An estimate of the whole cup for one who plays every stage: the stages and the waits before them, in minutes. */
  readonly finalistMinutes: number;
  /** Null for a guest. */
  readonly balance: number | null;
  readonly balanceAfterFee: number | null;
  /** Null until a cup has been settled. */
  readonly lastCup: LastCup | null;
  /** The account's name may not change now: the shared rule the server holds too (decision 29). */
  readonly nameFrozen: boolean;
}

/** The server's clock at the instant it answered. */
export function serverInstant(view: cup.CupView): number {
  return view.now;
}

const WEEK_IN_ID = /-W(\d{1,2})$/u;

/**
 * `played`: the cup whose stages are played, from the live summary. When it is
 * this cup, the path is the one it plays: each stage's own rounds and tables
 * (a stage may be shortened) and how far it has come. Else the plan's.
 */
export function cupModel(view: cup.CupView, played: cup.PlayedCup | null = null): CupModel {
  const summary = view.cup;
  const { phase, player } = cup.cupStatus(view);
  const drawn = phase === "starting" || phase === "running" || phase === "finished";
  const field = drawn ? summary.checkedIn : summary.entries;
  const { minField, prizeWeights, estimatedRoundMinutes, gapMs } = cup.CUP_CONFIG;
  const ours = played !== null && played.cupId === summary.id ? played : null;
  const stages: CupStageRow[] =
    ours === null
      ? cup.plan(Math.max(field, minField)).map((stage) => ({ stage, minutes: stage.rounds * estimatedRoundMinutes, progress: null }))
      : ours.stages.map(({ state, tablesDone, startsAt, ...stage }) => ({
          stage,
          minutes: stage.rounds * estimatedRoundMinutes,
          progress: { state, tablesDone, startsAt }
        }));
  return {
    id: summary.id,
    week: weekOf(summary.id),
    phase,
    player,
    startsAt: summary.startsAt,
    checkInOpensAt: summary.checkInOpensAt,
    entryFee: summary.entryFee,
    guarantee: summary.guarantee,
    prizePool: summary.prizePool,
    prizes: summary.prizes.map((amount, index) => ({ place: index + 1, weight: prizeWeights[index] ?? 0, amount })),
    paidIn: paidIn(summary),
    patrons: summary.patrons ?? null,
    takesDonations: takesDonations(phase, view.me),
    donated: view.me?.donated ?? null,
    cancelReason: knownReason(summary.cancelReason),
    entries: summary.entries,
    checkedIn: phase === "registration" ? null : summary.checkedIn,
    field,
    missingPlayers: Math.max(0, minField - field),
    stages,
    current: ours?.current ?? null,
    stillIn: ours?.stillIn ?? null,
    finalistMinutes: stages.reduce((sum, row) => sum + row.minutes + gapMs / 60_000, 0),
    balance: view.me?.balance ?? null,
    balanceAfterFee: view.me === undefined ? null : view.me.balance - summary.entryFee,
    lastCup: view.last === undefined ? null : lastCup(view.last, view.me?.last),
    nameFrozen: view.me?.entry != null && cup.nameFrozen(summary.state, view.me.entry.state)
  };
}

/** The fees are what is left of the pool, so that the parts always come to the number over them. */
function paidIn({ prizePool, guarantee, donated }: cup.CupSummary): CupModel["paidIn"] {
  const patrons = donated === undefined ? null : cup.intoFund(cup.donationAmount(donated));
  return { fees: prizePool - guarantee - (patrons ?? 0), patrons };
}

/** Too few coins is no reason to hide it: how many are missing is told where the amounts are. An older server knows no donations. */
function takesDonations(phase: cup.CupPhase, me: cup.CupAccountView | undefined): boolean {
  if (phase !== "registration" && phase !== "check_in") return false;
  const donate = me?.actions.donate;
  return me === undefined || (donate !== undefined && (donate.allowed || donate.reason === "CUP_INSUFFICIENT_COINS"));
}

/** ISO week of a cup, from its id. */
export function weekOf(id: string): number | null {
  const week = WEEK_IN_ID.exec(id)?.[1];
  return week === undefined ? null : Number(week);
}

/** A reason a later server may add is not one this client can put into words. */
function knownReason(reason: string | null): cup.CupCancelReason | null {
  return cup.CUP_CANCEL_REASONS.find((known) => known === reason) ?? null;
}

function lastCup(last: cup.SettledCup, mine: cup.SettledEntry | undefined): LastCup {
  const common = { week: weekOf(last.id), startsAt: last.startsAt, fieldSize: last.fieldSize };
  if (last.state === "paid") {
    return { ...common, outcome: "paid", prizePool: last.prizePool, places: last.places, mine: lastMine(last.fieldSize, mine) };
  }
  return {
    ...common,
    outcome: "cancelled",
    reason: knownReason(last.cancelReason),
    refund: mine?.kind === "refunded" ? mine.amount : null
  };
}

/** A word that does not fit a paid cup, or that a later server added, is left out. */
function lastMine(fieldSize: number, mine: cup.SettledEntry | undefined): LastCupMine | null {
  switch (mine?.kind) {
    case "finalist":
      return { kind: "finalist", place: mine.place, prize: mine.prize };
    case "eliminated":
      return { kind: "eliminated", stage: cup.stageAt(fieldSize, mine.stage) };
    case "no_show":
      return { kind: "no_show" };
    default:
      return null;
  }
}
