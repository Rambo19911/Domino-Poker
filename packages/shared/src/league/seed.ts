/**
 * The tiles and the dealers of a group come from the group's own seed through HMAC-SHA256,
 * with these messages (a day is named as `dayOf` does):
 *
 *   day|<day>       the seed of the day's game
 *   dealer|<day>    who deals first
 *
 * Who has the group's seed knows all seven days, and who has a day's seed knows all its tiles:
 * neither ever goes into an answer or a log. One day's seed tells nothing of another day.
 */
import { hmacSha256 } from "../cup/seed.js";
import { LEAGUE_CONFIG } from "./config.js";

/** So many random bytes are the seed of a group. */
export const GROUP_SEED_BYTES = 32;

const SEATS = LEAGUE_CONFIG.bots + 1;

/** The seed of a group's game on a day, as 64 lowercase hex characters. */
export function daySeed(groupSeed: Uint8Array, day: string): string {
  return Array.from(mac(groupSeed, "day", day), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The seat that deals, for each round of the day: after the first it is always the next one, whoever wins. */
export function dayDealers(groupSeed: Uint8Array, day: string): readonly number[] {
  const first = mac(groupSeed, "dealer", day)[0]!;
  return Array.from({ length: LEAGUE_CONFIG.rounds }, (_, round) => (first + round) % SEATS);
}

function mac(groupSeed: Uint8Array, name: string, day: string): Uint8Array {
  // HMAC takes a key of any length: with an empty one everybody could work out the tiles.
  if (groupSeed.length !== GROUP_SEED_BYTES) throw new RangeError(`The seed of a group has ${GROUP_SEED_BYTES} bytes.`);
  return hmacSha256(groupSeed, new TextEncoder().encode(`${name}|${day}`));
}
