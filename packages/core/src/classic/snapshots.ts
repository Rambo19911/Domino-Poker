import type {
  ClassicState,
  Hand,
  Line,
  MatchOverPhase,
  PassedOn,
  PassesInRow,
  RoundGain,
  RoundOverPhase,
  Seat,
  Totals
} from "./types";

/**
 * Raunda vidus viena spēlētāja acīm: sava roka, pārējiem tikai kauliņu skaits, un kurš uz
 * kuriem skaitļiem izlaida (to redzēja visi). No šī paša skata strādā bots (`bot/`).
 */
export interface ClassicPlayingView {
  readonly kind: "playing";
  readonly hand: Hand;
  readonly handCounts: readonly [number, number, number, number];
  readonly line: Line;
  readonly turn: Seat;
  readonly passesInRow: PassesInRow;
  readonly lead: Seat;
  readonly passedOn: PassedOn;
}

/**
 * Tas, ko viens spēlētājs saņem (`CLASSIC_STATE`). Sēklas nav: no tās var izrēķināt visas
 * izdales. Raunda un spēles beigās rokas ir publiskas (01. daļa), tāpēc fāze ir visa.
 */
export interface ClassicPlayerSnapshot {
  readonly seat: Seat;
  readonly target: number;
  readonly round: number;
  readonly turnId: number;
  readonly totals: Totals;
  readonly gains: readonly RoundGain[];
  readonly phase: ClassicPlayingView | RoundOverPhase | MatchOverPhase;
}

export function classicPlayerSnapshot(state: ClassicState, seat: Seat): ClassicPlayerSnapshot {
  const { target, round, turnId, totals, gains, phase } = state;
  if (phase.kind !== "playing") {
    return { seat, target, round, turnId, totals, gains, phase };
  }
  const { hands, line, turn, passesInRow, lead, passedOn } = phase;
  return {
    seat,
    target,
    round,
    turnId,
    totals,
    gains,
    phase: {
      kind: "playing",
      hand: hands[seat],
      handCounts: [hands[0].length, hands[1].length, hands[2].length, hands[3].length],
      line,
      turn,
      passesInRow,
      lead,
      passedOn
    }
  };
}
