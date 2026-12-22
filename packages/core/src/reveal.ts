import { SEATS } from "./classic/seats";
import type { Seat } from "./classic/types";
import { tileEquals, tileKey } from "./dominoTile";
import { createDealRng } from "./multiplayer/determinism";
import type { DominoTile } from "./types";

/**
 * Lightning, the same in every game. A seat that owns it has one charged tile
 * per game; playing that tile turns one hidden tile of another seat face up for
 * the whole table, until it is played or the round ends.
 *
 * Pure: the state and the hands in, the next state out. Everything random comes
 * from the seed, so the same game always charges and reveals the same tiles.
 */

/**
 * Who owns Lightning in a game. The seed is a secret like the deal's: whoever
 * has it knows every tile Lightning will pick. Only people may own it; the
 * caller sees to that where the game does not know who is a bot.
 */
export interface LightningSetup {
  readonly seed: string;
  readonly seats: readonly Seat[];
}

/** A tile everyone sees although it is still in the hand of `seat`. */
export interface RevealedTile<TTile extends DominoTile = DominoTile> {
  readonly seat: Seat;
  readonly tile: TTile;
}

/** What a strike did: `seat` played its charged tile, and `tile` of `targetSeat` was turned up. */
export interface TileRevealed<TTile extends DominoTile = DominoTile> {
  readonly type: "TILE_REVEALED";
  readonly seat: Seat;
  readonly targetSeat: Seat;
  readonly tile: TTile;
}

/** A charge that has not been spent. A spent one is gone from the list. */
export interface LightningCharge<TTile extends DominoTile = DominoTile> {
  readonly seat: Seat;
  /** The first round that charges a tile. Left unplayed, the charge moves on to the next round. */
  readonly fromRound: number;
  /** The charged tile, in the owner's hand. Missing before `fromRound` and between rounds. */
  readonly tile?: TTile | undefined;
}

export interface LightningState<TTile extends DominoTile = DominoTile> {
  readonly seed: string;
  readonly charges: readonly LightningCharge<TTile>[];
  readonly revealed: readonly RevealedTile<TTile>[];
}

/** Every seat's hand, seat 0 first. */
type HandsBySeat<TTile> = readonly (readonly TTile[])[];

/** Owners from outside, seats in order; `undefined` if the seed is empty or a seat is unknown or named twice. */
export function parseLightningSetup(input: unknown): LightningSetup | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const { seed, seats }: { readonly seed?: unknown; readonly seats?: unknown } = input;
  if (typeof seed !== "string" || seed.trim() === "" || !Array.isArray(seats)) return undefined;
  const known = SEATS.filter((seat) => seats.includes(seat));
  return known.length === seats.length ? { seed, seats: known } : undefined;
}

/**
 * The start of a game: every owner's charge comes in a random round from 1 to
 * `rounds`. Without owners there is no Lightning in the game at all.
 */
export function createLightning(setup: LightningSetup | undefined, rounds: number): LightningState<never> | undefined {
  if (setup === undefined || setup.seats.length === 0) return undefined;
  const { seed, seats } = setup;
  const charges = seats.map((seat) => ({ seat, fromRound: 1 + draw(seed, 0, `seat${seat}`, rounds) }));
  return { seed, charges, revealed: [] };
}

/** A round has been dealt: each charge that is due takes a random tile of its owner's hand. */
export function chargeHands<TTile extends DominoTile>(
  lightning: LightningState<TTile>,
  round: number,
  hands: HandsBySeat<TTile>
): LightningState<TTile> {
  const charges = clearLightning(lightning).charges.map((charge) => {
    const hand = hands[charge.seat] ?? [];
    const tile = hand[draw(lightning.seed, round, `seat${charge.seat}`, hand.length)];
    return charge.fromRound > round || tile === undefined ? charge : { ...charge, tile };
  });
  return { ...lightning, charges, revealed: [] };
}

/** The round is over: nothing is face up any more, and an unspent charge waits for the next hand. */
export function clearLightning<TTile extends DominoTile>(lightning: LightningState<TTile>): LightningState<TTile> {
  const charges = lightning.charges.map(({ seat, fromRound }) => ({ seat, fromRound }));
  return { ...lightning, charges, revealed: [] };
}

/**
 * `play.seat` has played `play.tile`, and `hands` are the hands after it. The
 * tile is no longer listed as revealed; if it was the charged one, the charge is
 * spent and a tile the others still hide is turned up, each equally likely.
 * `hit` is missing when nothing struck, or nothing was left to turn up.
 */
export function strike<TTile extends DominoTile>(
  lightning: LightningState<TTile>,
  play: { readonly round: number; readonly seat: number; readonly tile: DominoTile },
  hands: HandsBySeat<TTile>
): { readonly lightning: LightningState<TTile>; readonly hit?: TileRevealed<TTile> | undefined } {
  const revealed = lightning.revealed.filter(({ tile }) => !tileEquals(tile, play.tile));
  const spent = lightning.charges.find(
    ({ seat, tile }) => seat === play.seat && tile !== undefined && tileEquals(tile, play.tile)
  );
  if (spent === undefined) {
    return { lightning: { ...lightning, revealed } };
  }

  const charges = lightning.charges.filter((charge) => charge !== spent);
  const hidden = SEATS.filter((seat) => seat !== spent.seat).flatMap((seat) =>
    (hands[seat] ?? [])
      .filter((held) => !revealed.some(({ tile }) => tileEquals(tile, held)))
      .map((tile): RevealedTile<TTile> => ({ seat, tile }))
  );
  // The number of tiles still held is different after every play of a round.
  const left = hands.reduce((sum, hand) => sum + hand.length, 0);
  const target = hidden[draw(lightning.seed, play.round, `left${left}`, hidden.length)];
  if (target === undefined) {
    return { lightning: { ...lightning, charges, revealed } };
  }
  return {
    lightning: { ...lightning, charges, revealed: [...revealed, target] },
    hit: { type: "TILE_REVEALED", seat: spent.seat, targetSeat: target.seat, tile: target.tile }
  };
}

/** The seat's charged tile, for its owner's eyes only. */
export function chargedTile<TTile extends DominoTile>(
  lightning: LightningState<TTile>,
  seat: number
): TTile | undefined {
  return lightning.charges.find((charge) => charge.seat === seat)?.tile;
}

/** What is wrong with the state, given the hands it speaks of. It names no tile: the text may be logged. */
export function lightningViolations(lightning: LightningState, hands: HandsBySeat<DominoTile>): readonly string[] {
  const { charges, revealed } = lightning;
  const holds = (seat: Seat, tile: DominoTile): boolean =>
    (hands[seat] ?? []).some((held) => tileEquals(held, tile));
  return [
    ...revealed
      .filter(({ seat, tile }) => !holds(seat, tile))
      .map(({ seat }) => `a revealed tile of seat ${seat} is not in its hand.`),
    ...charges
      .filter(({ seat, tile }) => tile !== undefined && !holds(seat, tile))
      .map(({ seat }) => `the charged tile of seat ${seat} is not in its hand.`),
    ...(hasRepeats(revealed.map(({ tile }) => tileKey(tile))) ? ["a tile is revealed twice."] : []),
    ...(hasRepeats(charges.map(({ seat }) => seat)) ? ["a seat has more than one charge."] : [])
  ];
}

function hasRepeats(values: readonly unknown[]): boolean {
  return new Set(values).size !== values.length;
}

/** A whole number from 0 up to, not including, `count`; its own stream for every round and step. */
function draw(seed: string, round: number, step: string, count: number): number {
  return Math.floor(createDealRng(`${seed}:${round}:${step}`)() * count);
}
