import { chargedTile } from "../../reveal";
import type { ClassicPlayingView } from "../snapshots";
import type { Seat } from "../types";
import type { FivesMatchOverPhase, FivesPlayingPhase, FivesRoundOverPhase, FivesState, LaidTile } from "./types";

/** The middle of a round as one seat sees it: its own hand, and of the others only how many tiles they hold. */
export interface FivesPlayingView extends Omit<ClassicPlayingView, "line"> {
  readonly laid: readonly LaidTile[];
}

/** What one player is sent. Never the seed: every deal can be worked out from it. */
export interface FivesPlayerSnapshot
  extends Pick<FivesState, "rules" | "target" | "round" | "turnId" | "totals" | "scoredAt" | "gains"> {
  readonly seat: Seat;
  /** Between rounds all hands are public, so the phase is whole. */
  readonly phase: FivesPlayingView | FivesRoundOverPhase | FivesMatchOverPhase;
}

export function fivesPlayerSnapshot(state: FivesState, seat: Seat): FivesPlayerSnapshot {
  const { rules, target, round, turnId, totals, scoredAt, gains, phase, lightning } = state;
  return {
    rules,
    seat,
    target,
    round,
    turnId,
    totals,
    scoredAt,
    gains,
    phase: phase.kind === "playing" ? playingView(phase, lightning, seat) : phase
  };
}

function playingView(phase: FivesPlayingPhase, lightning: FivesState["lightning"], seat: Seat): FivesPlayingView {
  const { kind, hands, laid, turn, passesInRow, lead, passedOn } = phase;
  const charged = lightning && chargedTile(lightning, seat);
  return {
    kind,
    hand: hands[seat],
    handCounts: [hands[0].length, hands[1].length, hands[2].length, hands[3].length],
    laid,
    turn,
    passesInRow,
    lead,
    passedOn,
    ...(lightning?.revealed.length ? { revealed: lightning.revealed } : {}),
    ...(charged ? { chargedTile: charged } : {})
  };
}
