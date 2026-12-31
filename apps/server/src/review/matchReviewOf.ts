import type { ReplayStep } from "@domino-poker/core/multiplayer";
import { matchReviewSchema, reviewDecisions, reviewRounds, type KeptEye, type MatchReview, type ReviewOptions } from "@domino-poker/shared";

/** A replayed game as one who sat at its table may look back at it. Only what the schema names comes out. */
export function matchReviewOf(
  steps: readonly ReplayStep[],
  { seatIndex, corePlayerId }: { readonly seatIndex: number; readonly corePlayerId: string },
  eye: KeptEye | undefined,
  about: { readonly matchId: string; readonly rounds: number; readonly names: readonly (string | null)[] },
  options?: ReviewOptions
): MatchReview {
  return matchReviewSchema.parse({ ...about, seat: seatIndex, decisions: reviewDecisions(steps, corePlayerId, eye, options), playedRounds: reviewRounds(steps, corePlayerId, eye, options) });
}
