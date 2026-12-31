import { dealsLikeTheBids, inferConstraints, sampleDeal } from "@domino-poker/ai";
import {
  ALL_TILES_MASK,
  appendTrickMove,
  applyBid,
  applyMove,
  createEmptyTrick,
  createGameState,
  createPlayerView,
  currentTrickSeat,
  legalMoves,
  maskToTiles,
  mulberry32,
  sameMove,
  tileBit,
  tileLabel,
  tileMask,
  TRUMP_RANK,
  type PlayerView,
  type PlayEvent,
  type Rng,
  type Seat,
  type SeatTuple,
  type TrickState
} from "@domino-poker/engine";
import { describe, expect, it } from "vitest";

import { viewOf } from "../src/reviewEngine.ts";
import { reviewOf } from "./obviousMistakes.ts";

const SEATS: readonly Seat[] = [0, 1, 2, 3];
const labels = (mask: number): string[] => maskToTiles(mask).map(tileLabel);

/** The table as it was before the tile played at `at`. */
function tableBefore(history: readonly PlayEvent[], at: number): TrickState {
  const first = at - (at % 4);
  return history.slice(first, at).reduce((trick, { seat, move }) => appendTrickMove(trick, seat, move), createEmptyTrick(history[first]!.seat));
}

/** The rules themselves decide: with `hand` now, was every tile this seat has played so far one it was allowed to play? */
function mayHold(history: readonly PlayEvent[], seat: Seat, hand: number): boolean {
  let held = hand;
  for (let at = history.length - 1; at >= 0; at -= 1) {
    const { seat: player, move } = history[at]!;
    if (player !== seat) continue;
    held |= tileBit(move.tile);
    if (!legalMoves(held, tableBefore(history, at)).some((legal) => sameMove(legal, move))) return false;
  }
  return true;
}

/** A trump under another's, in a trick that was led by a number. */
function wentUnder({ history }: PlayerView): boolean {
  if (history.length === 0) return false;
  const { leadIsTrump, maxTrumpRank } = tableBefore(history, history.length - 1);
  const rank = TRUMP_RANK[history.at(-1)!.move.tile]!;
  return !leadIsTrump && rank !== -1 && rank < maxTrumpRank;
}

/** What each of the four knows before every tile of a round: any deal, any bids, any tile the rules allow, by any number it can be led by. */
function* randomRound(rng: Rng): Generator<PlayerView> {
  const pick = <T>(from: readonly T[]): T => from[Math.floor(rng() * from.length)]!;
  const tiles = maskToTiles(ALL_TILES_MASK);
  const hand = (): number => tileMask(Array.from({ length: 7 }, () => tiles.splice(Math.floor(rng() * tiles.length), 1)[0]!));
  const first = pick(SEATS);
  let state = createGameState([hand(), hand(), hand(), hand()], first);
  for (const turn of SEATS) state = applyBid(state, ((first + turn) & 3) as Seat, Math.floor(rng() * 8));
  while (state.phase === "PLAYING") {
    for (const seat of SEATS) yield createPlayerView(state, seat);
    state = applyMove(state, pick(legalMoves(state.hands[currentTrickSeat(state.trick)], state.trick)));
  }
}

describe("the hands nobody has seen are dealt as the play so far allows", () => {
  it("who trumps a number under another's trump is dealt no higher one, and still a lower one", () => {
    // 3-5 is led by 5, 1-4 trumps it, and 1-2 goes under: with a trump above 1-4 that was against the rules.
    const position = { why: "", lead: 1, bids: "1111", hand: "25 01 23 24 34 02 03", plays: "355 14 12 25" };
    const view = viewOf(reviewOf(position).decisions.at(-1)!, 0);
    const rng = mulberry32(1);
    const deal = dealsLikeTheBids(view, rng);
    const dealt: SeatTuple<number> = [0, 0, 0, 0];
    for (let nth = 0; nth < 2000; nth += 1) deal(rng).forEach((hand, seat) => (dealt[seat as Seat] |= hand));
    const trumps = ["0-0", "1-1", "1-3", "1-5", "1-6"];
    const [, leader, trumper, under] = dealt.map((hand) => labels(hand).filter((tile) => trumps.includes(tile)));
    expect({ leader, trumper, under }).toEqual({ leader: trumps, trumper: trumps, under: ["1-3"] });
  });

  it("a tile is held possible in a hand exactly when the rules do not speak against it, at every moment of any round", { timeout: 120_000 }, () => {
    const rng = mulberry32(102);
    let under = 0;
    for (let round = 0; round < 400; round += 1) {
      for (const view of randomRound(rng)) {
        if (wentUnder(view)) under += 1;
        const { history } = view;
        const constraints = inferConstraints(view);
        const unseen = history.reduce((left, { move }) => left & ~tileBit(move.tile), ALL_TILES_MASK & ~view.hand);
        for (const seat of SEATS) {
          if (seat === view.seat) continue;
          const allowed = tileMask(maskToTiles(unseen).filter((tile) => mayHold(history, seat, tileBit(tile))));
          if (constraints.possible[seat] !== allowed) expect({ round, seat, after: history.length, possible: labels(constraints.possible[seat]) }).toEqual({ round, seat, after: history.length, possible: labels(allowed) });
        }
        // And whole hands, not only one tile at a time.
        const { hands } = sampleDeal(constraints, rng);
        if (!SEATS.every((seat) => mayHold(history, seat, hands[seat]))) expect.fail(`round ${round}, after ${history.length} tiles: ${hands.map((hand) => labels(hand).join(" ")).join(" | ")}`);
      }
    }
    expect(under).toBeGreaterThan(100);
  });
});
