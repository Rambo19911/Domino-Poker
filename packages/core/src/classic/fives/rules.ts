import { handPips, pipFlagsWhere, roundGain } from "../rules";
import { SEATS } from "../seats";
import type { Hand, Hands, PassedOn, Pip, Seat, Tile } from "../types";
import type { Arm, FivesPlay, LaidTile, OpenEnd, OpenEnds } from "./types";

export const ARMS: readonly Arm[] = ["left", "right", "up", "down"];

/**
 * The ends a tile can go to now. The spinner is the round's first double; its side arms open
 * once both its long sides have a tile, so once it is the last tile of neither main arm.
 */
export function openEnds(laid: readonly LaidTile[]): OpenEnds {
  const first = laid[0];
  if (first === undefined) {
    return {};
  }
  const left = lastOn(laid, "left") ?? first;
  const right = lastOn(laid, "right") ?? first;
  const main = { left: endOf(left, left === first ? first.near : left.far), right: endOf(right, right.far) };
  const spinner = laid.find(isDouble);
  if (spinner === undefined || spinner === left || spinner === right) {
    return main;
  }
  return { ...main, up: sideEnd(laid, "up", spinner), down: sideEnd(laid, "down", spinner) };
}

function lastOn(laid: readonly LaidTile[], arm: Arm): LaidTile | undefined {
  return laid.filter((one) => one.arm === arm).at(-1);
}

function isDouble(one: LaidTile): boolean {
  return one.near === one.far;
}

function endOf(one: LaidTile, pip: Pip): OpenEnd {
  return { pip, counts: isDouble(one) ? 2 * pip : pip };
}

function sideEnd(laid: readonly LaidTile[], arm: "up" | "down", spinner: LaidTile): OpenEnd {
  const last = lastOn(laid, arm);
  return last === undefined ? { pip: spinner.far, counts: 0 } : endOf(last, last.far);
}

/** Every tile with every end it can go to. */
export function legalPlays(hand: Hand, laid: readonly LaidTile[]): readonly FivesPlay[] {
  if (laid.length === 0) {
    return hand.map((tile) => ({ tile, end: "left" }));
  }
  const ends = openEnds(laid);
  return hand.flatMap((tile) => ARMS.filter((arm) => touches(tile, ends[arm])).map((end) => ({ tile, end })));
}

function touches(tile: Tile, end: OpenEnd | undefined): end is OpenEnd {
  return end !== undefined && (tile.side1 === end.pip || tile.side2 === end.pip);
}

/**
 * One play of each kind: plays of one tile that leave the same open ends are one choice. The ends
 * are those after the play: of two ways that look alike, one may open the side arms and the other not.
 */
export function choicesOf(plays: readonly FivesPlay[], laid: readonly LaidTile[]): readonly FivesPlay[] {
  const kinds = plays.map((play) => {
    const ends = Object.values(openEnds(lay(laid, play, 0))).map(({ pip, counts }) => `${pip}/${counts}`);
    return [play.tile.side1, play.tile.side2, ...ends.sort()].join();
  });
  return plays.filter((_, index) => kinds.indexOf(kinds[index] ?? "") === index);
}

/** The table after a legal play. The first tile lies as the hand holds it, `side1` to the left. */
export function lay(laid: readonly LaidTile[], play: FivesPlay, seat: Seat): readonly LaidTile[] {
  const { tile, end } = play;
  if (laid.length === 0) {
    return [{ arm: null, near: tile.side1, far: tile.side2, seat }];
  }
  const open = openEnds(laid)[end];
  if (!touches(tile, open)) {
    throw new RangeError(`${tile.side1}-${tile.side2} does not fit ${end}`);
  }
  const far = tile.side1 === open.pip ? tile.side2 : tile.side1;
  return [...laid, { arm: end, near: open.pip, far, seat }];
}

/** All open ends added up. A tile alone on the table counts its pips once, a double too. */
export function sumOf(laid: readonly LaidTile[]): number {
  const [first, second] = laid;
  if (first !== undefined && second === undefined) {
    return first.near + first.far;
  }
  return Object.values(openEnds(laid)).reduce((sum, end) => sum + end.counts, 0);
}

/** What a play earns that makes the open ends add up to `sum`: a multiple of five in full, else nothing. */
export function playPoints(sum: number): number {
  return sum % 5 === 0 ? sum : 0;
}

/** For the pips left in the hands: 1 and 2 over a five go down, 3 and 4 go up. */
export function roundTo5(pips: number): number {
  return Math.round(pips / 5) * 5;
}

/** What the winner of a round gets for the pips in the other three hands: rounded once, not hand by hand. */
export function handPoints(hands: Hands, winner: Seat): number {
  return roundTo5(roundGain(hands, winner));
}

/** Who holds the fewest pips. A blocked round is won only by a seat that is alone here. */
export function lowestHands(hands: Hands): readonly Seat[] {
  const least = Math.min(...hands.map(handPips));
  return SEATS.filter((seat) => handPips(hands[seat]) === least);
}

/** The seat passed, so it holds none of the numbers that are open now. */
export function rememberPass(passedOn: PassedOn, seat: Seat, laid: readonly LaidTile[]): PassedOn {
  const open = Object.values(openEnds(laid)).map((end) => end.pip);
  return withSeat(passedOn, seat, pipFlagsWhere((pip) => passedOn[seat][pip] || open.includes(pip)));
}

/** The same four, with a new value for one seat. */
export function withSeat<T>(four: readonly [T, T, T, T], seat: Seat, value: T): readonly [T, T, T, T] {
  const next: [T, T, T, T] = [...four];
  next[seat] = value;
  return next;
}
