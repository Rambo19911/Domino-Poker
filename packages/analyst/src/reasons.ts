import type { Outlook } from "@domino-poker/ai";
import type { DominoTile } from "@domino-poker/core";
import { ACE_MASK, ALL_TILES_MASK, getTile, maskToTiles, PIP_RANK, popcount, SUIT_MASK, tileBit, TRUMP_MASK, TRUMP_RANK, TRUMP_STRONGER_THAN, type Move, type PlayerView } from "@domino-poker/engine";

import { aimOf, type Aim } from "./aim.ts";
import type { BidReason, MoveReason } from "./gameAnalysis.ts";

/** Why a choice was worse than the best one, as far as the search's numbers bear it out. */

/** A tile that takes the trick at hand this much more often than another does another thing with it. */
const OTHER_TRICK = 0.25;
/** As near as this, two tiles do the same with it. */
const SAME_TRICK = 0.12;
/** A bid made this much more or less often is worth a word. */
const BID_MOVED = 0.1;
/** What is said to hold does so at least this often; what is said to be in vain, at most. */
const HOLDS = 0.6;
const IN_VAIN = 0.5;
const MOST_REASONS = 2;

/** What there is to know of two tiles, the one played and the best one. */
interface Compared {
  readonly view: PlayerView;
  readonly aim: Aim;
  readonly played: Move;
  readonly best: Move;
  /** How often the one played takes this trick, and how much more often the best one does. */
  readonly takes: number;
  readonly more: number;
}

/** `taker`: who really took this trick; `null`: that was not written down. */
export function moveReasons(view: PlayerView, taker: number | null, [played, best]: readonly [Move, Move], [bad, good]: readonly [Outlook, Outlook]): MoveReason[] {
  const takes = bad.winner[view.seat];
  const compared: Compared = { view, aim: aimOf({ bid: view.bids[view.seat], taken: view.taken[view.seat] }, 7 - Math.floor(view.history.length / 4)), played, best, takes, more: good.winner[view.seat] - takes };
  const tile = ofTheTile(compared);
  // That a double was not led says already which trick was missed.
  const trick = tile?.kind === "aceNotLed" ? null : ofTheTrick(compared);
  return [tile, trick, opponentHelped(view, taker, [bad, good])].flatMap((reason) => reason ?? []).slice(0, MOST_REASONS);
}

/** What was wrong with the tile itself. Where no trick is worth anything to the player, no tile is better at taking one. */
function ofTheTile({ view, aim, played, best, takes, more }: Compared): MoveReason | null {
  if (played.tile === best.tile) return { kind: "otherNumber", number: played.calledPip, better: best.calledPip };
  if (aim === "worthless") return null;
  const isLead = view.trick.isEmpty;
  const isWasted = isTrump(played) && strength(best) < strength(played) && Math.abs(more) < SAME_TRICK;
  if (isWasted && (aim === "needs" || !isLead)) return { kind: "trumpWasted", trump: tileOf(played), lower: tileOf(best), took: takes > 0.5 };
  return isLead && aim !== "made" ? ofTheLead(view, played, best, takes, more) : null;
}

function ofTheLead(view: PlayerView, played: Move, best: Move, takes: number, more: number): MoveReason | null {
  if (isAceLead(best) && !isAceLead(played) && takes + more >= HOLDS) return { kind: "aceNotLed", ace: tileOf(best), holds: takes + more };
  if (isAceLead(played) && takes <= IN_VAIN) return { kind: "aceLedInVain", ace: tileOf(played), holds: takes };
  const [beat, beatBest] = [beaters(view, played), beaters(view, best)];
  return more >= SAME_TRICK && beat > beatBest ? { kind: "easyToBeat", beaters: beat, better: beatBest } : null;
}

/** What was wrong with taking this trick, or with leaving it. */
function ofTheTrick({ view, aim, played, best, takes, more }: Compared): MoveReason | null {
  if (aim === "worthless") return null;
  if (aim === "made") {
    if (-more >= OTHER_TRICK) return { kind: "extraTrickTaken", holds: takes };
    const isGoneFree = Math.abs(more) < SAME_TRICK && takes < 0.5 && danger(best) > danger(played);
    return isGoneFree ? { kind: "dangerousTileKept", tile: tileOf(best) } : null;
  }
  if (more >= OTHER_TRICK) {
    const holds = takes + more;
    return aim === "needs" ? { kind: "neededTrickMissed", needed: view.bids[view.seat] - view.taken[view.seat], holds } : { kind: "freeTrickMissed", because: aim, holds };
  }
  return -more >= OTHER_TRICK && played.tile !== best.tile ? { kind: "spentTooEarly", tile: tileOf(played) } : null;
}

/** The one the move helps the most to make their bid, among those who still can use it. That it gave them the trick is said only where they took it. */
function opponentHelped({ seat, bids, taken }: PlayerView, taker: number | null, [bad, good]: readonly [Outlook, Outlook]): MoveReason | null {
  const helped = ([0, 1, 2, 3] as const)
    .filter((one) => one !== seat)
    .map((one) => ({ seat: one, needed: bids[one] - taken[one], makes: bad.makes[one], bestMakes: good.makes[one], by: bad.makes[one] - good.makes[one], byTrick: bad.winner[one] - good.winner[one] >= OTHER_TRICK }))
    .filter(({ needed, by, byTrick }) => by >= BID_MOVED && needed >= 0 && (needed > 0 || !byTrick))
    .sort((one, other) => other.by - one.by)[0];
  if (helped === undefined) return null;
  const { needed, makes, bestMakes, byTrick } = helped;
  return { kind: "opponentHelped", seat: helped.seat, needed, withTrick: byTrick && helped.seat === taker, makes, bestMakes };
}

/** A tile the player counts on, and does it more often than the numbers do. */
const SELDOM = 0.45;
const NEARLY_ALWAYS = 0.8;

/** `view`: as the player was to bid. `bad` and `good`: what the bid made and the best one come to. */
export function bidReasons({ seat, hand }: PlayerView, [bid, best]: readonly [number, number], [bad, good]: readonly [Outlook, Outlook]): BidReason[] {
  const reasons: BidReason[] = [];
  const tiles = maskToTiles(hand).map((tile, nth) => ({ tile, holds: bad.holds[nth]! }));
  const mean = (of: typeof tiles): number => of.reduce((sum, { holds }) => sum + holds, 0) / of.length;
  if (bid > best) {
    const weak = tiles.filter(({ tile, holds }) => (tileBit(tile) & (ACE_MASK | TRUMP_MASK)) !== 0 && holds < SELDOM);
    if (weak.length > 0) reasons.push({ kind: "seldomHold", tiles: weak.map(({ tile }) => dominoOf(tile)), holds: mean(weak) });
  } else {
    const sure = tiles.filter(({ holds }) => holds >= NEARLY_ALWAYS);
    if (sure.length > bid) reasons.push({ kind: "sureTiles", tiles: sure.map(({ tile }) => dominoOf(tile)), holds: mean(sure) });
  }
  if (best === 0) reasons.push({ kind: "zeroPays", tricks: good.holds.reduce((sum, holds) => sum + holds, 0) });
  else if (good.makes[seat] - bad.makes[seat] >= BID_MOVED) reasons.push({ kind: "seldomMade", makes: bad.makes[seat], bestMakes: good.makes[seat] });
  return reasons.slice(0, MOST_REASONS);
}

const dominoOf = (tile: number): DominoTile => {
  const { a, b } = getTile(tile);
  return { side1: a, side2: b };
};
const tileOf = ({ tile }: Move): DominoTile => dominoOf(tile);
const isTrump = ({ tile }: Move): boolean => TRUMP_RANK[tile] !== -1;
/** A double, or 0-6 called by its 0: nothing but a trump takes the trick from it. */
const isAceLead = ({ tile, calledPip }: Move): boolean => (ACE_MASK & tileBit(tile)) !== 0 && calledPip !== -1 && beatingPips(tile, calledPip) === 0;
/** Trumps above all, by their rank. */
const strength = ({ tile }: Move): number => (isTrump({ tile, calledPip: -1 }) ? 100 + TRUMP_RANK[tile]! : 0);
/** How likely a tile takes a trick it is not wanted to. */
function danger(move: Move): number {
  const { a, b } = getTile(move.tile);
  return strength(move) + Math.max(PIP_RANK[a]![move.tile]!, PIP_RANK[b]![move.tile]!);
}

/** The tiles of the number `pip` that are higher than `tile`. */
function beatingPips(tile: number, pip: number): number {
  const ranks = PIP_RANK[pip]!;
  return SUIT_MASK[pip]! & ranks.reduce((tiles, rank, other) => (rank > ranks[tile]! ? tiles | tileBit(other) : tiles), 0);
}

/** How many of the tiles the player has not seen take the trick from one that is led. */
function beaters({ hand, history }: PlayerView, { tile, calledPip }: Move): number {
  const unseen = history.reduce((tiles, { move }) => tiles & ~tileBit(move.tile), ALL_TILES_MASK & ~hand);
  const rank = TRUMP_RANK[tile]!;
  return popcount(unseen & (rank !== -1 ? TRUMP_STRONGER_THAN[rank]! : TRUMP_MASK | beatingPips(tile, calledPip)));
}
