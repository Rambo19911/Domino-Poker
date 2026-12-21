import { legalPlays } from "../rules";
import type { ClassicPlayerSnapshot } from "../snapshots";
import type { Hand, Line, PassedOn, Play, Seat } from "../types";

/**
 * Viss, ko bots zina (03. daļa): tikai tas, ko redz šī vieta. Pretinieku rokām šeit lauka nav,
 * tāpēc bots krāpties nevar konstrukcijas dēļ. `plays` nekad nav tukšs: botu sauc tikai tad,
 * kad ir atļauts gājiens (citādi kodols izlaiž pats, R7).
 */
export interface ClassicBotView {
  readonly seat: Seat;
  readonly hand: Hand;
  readonly line: Line;
  readonly handCounts: readonly [number, number, number, number];
  readonly passedOn: PassedOn;
  readonly plays: readonly [Play, ...Play[]];
}

/**
 * Bota skats no spēlētāja skata. Serveris to iegūst no stāvokļa (`classicPlayerSnapshot`),
 * pārlūks no saņemtā `CLASSIC_STATE`, tāpēc abiem tas ir viens. `undefined`, ja šai vietai
 * tagad nav jāliek.
 */
export function classicBotView(snapshot: ClassicPlayerSnapshot): ClassicBotView | undefined {
  const { seat, phase } = snapshot;
  if (phase.kind !== "playing" || phase.turn !== seat) {
    return undefined;
  }
  const [first, ...rest] = legalPlays(phase.hand, phase.line);
  if (first === undefined) {
    return undefined;
  }
  const { hand, line, handCounts, passedOn } = phase;
  return { seat, hand, line, handCounts, passedOn, plays: [first, ...rest] };
}
