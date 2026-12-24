import { shuffleMultiplayerDominoSet } from "../multiplayer/determinism";
import { CLASSIC_CONFIG } from "./config";
import { isTile } from "./parse";
import type { Hand, Hands, Seat } from "./types";

/** Jauna izdale no `seed:round` (R1, R2): katram 7 kauliņi pēc kārtas. */
export function dealHands(seed: string, round: number): Hands {
  const deck = shuffleMultiplayerDominoSet(`${seed}:${round}`).filter(isTile);
  const size = CLASSIC_CONFIG.handSize;
  const hand = (seat: Seat): Hand => deck.slice(seat * size, (seat + 1) * size);
  return [hand(0), hand(1), hand(2), hand(3)];
}
