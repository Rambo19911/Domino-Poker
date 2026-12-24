import { chargedTile, type RevealedTile } from "../reveal";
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
  Tile,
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
  /** Tiles Lightning turned up that are still in a hand; everyone sees them. Missing when there are none. */
  readonly revealed?: readonly RevealedTile<Tile>[] | undefined;
  /** The seat's own charged tile (Lightning). As secret as `hand`: a spectator gets neither. */
  readonly chargedTile?: Tile | undefined;
}

/**
 * Tas, ko viens spēlētājs saņem (`CLASSIC_STATE`). Sēklas nav: no tās var izrēķināt visas
 * izdales. Raunda un spēles beigās rokas ir publiskas (01. daļa), tāpēc fāze ir visa.
 */
export interface ClassicPlayerSnapshot {
  readonly rules: "classic";
  readonly seat: Seat;
  readonly target: number;
  readonly round: number;
  readonly turnId: number;
  readonly totals: Totals;
  readonly gains: readonly RoundGain[];
  readonly phase: ClassicPlayingView | RoundOverPhase | MatchOverPhase;
}

export function classicPlayerSnapshot(state: ClassicState, seat: Seat): ClassicPlayerSnapshot {
  const { rules, target, round, turnId, totals, gains, phase, lightning } = state;
  if (phase.kind !== "playing") {
    return { rules, seat, target, round, turnId, totals, gains, phase };
  }
  const { hands, line, turn, passesInRow, lead, passedOn } = phase;
  const revealed = lightning?.revealed ?? [];
  const charged = lightning && chargedTile(lightning, seat);
  return {
    rules,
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
      passedOn,
      ...(revealed.length > 0 ? { revealed } : {}),
      ...(charged ? { chargedTile: charged } : {})
    }
  };
}
