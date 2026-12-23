import { ALL_TILES_MASK, PIP_RANK, popcount, SUIT_MASK, tileBit, TRUMP_MASK, TRUMP_RANK, TRUMP_STRONGER_THAN, type Move, type PlayerView } from "@domino-poker/engine";

import type { MistakeKind } from "./reviewedMove";

/** What there is to say of `played`, where `best` was better. Only from what the player knew. */
export function mistakeKind(view: PlayerView, played: Move, best: Move): MistakeKind {
  // To one who wants no more tricks, a trump gone or the others in control is no loss.
  if (view.bids[view.seat] <= view.taken[view.seat]) return "plain";
  const [rank, better] = [TRUMP_RANK[played.tile]!, TRUMP_RANK[best.tile]!];
  // Where a stronger trump was the better move, the one played was not worth keeping.
  if (rank !== -1 && better <= rank) return "trump";
  return view.trick.isEmpty && beaters(view, played) > beaters(view, best) ? "lead" : "plain";
}

/** How many of the tiles the player has not seen take the trick from one that is led. */
function beaters({ hand, history }: PlayerView, { tile, calledPip }: Move): number {
  const unseen = history.reduce((tiles, { move }) => tiles & ~tileBit(move.tile), ALL_TILES_MASK & ~hand);
  const rank = TRUMP_RANK[tile]!;
  if (rank !== -1) return popcount(unseen & TRUMP_STRONGER_THAN[rank]!);
  const ranks = PIP_RANK[calledPip]!;
  const higher = ranks.reduce((tiles, other, index) => (other > ranks[tile]! ? tiles | tileBit(index) : tiles), 0);
  return popcount(unseen & (TRUMP_MASK | (SUIT_MASK[calledPip]! & higher)));
}
