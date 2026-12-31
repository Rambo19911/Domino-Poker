import type { RevealedTile } from "@domino-poker/core";
import type { Seat } from "@domino-poker/core/classic";
import { tilesSeenBy, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import type { MatchReview } from "@domino-poker/shared";
import { z } from "zod";

import { BEFORE_BID, digits, packedRoundSchema, unpackReview } from "./packedReview.ts";

/**
 * A round between people that is over, small enough to be kept: every bid and tile, and for each person which of them they
 * chose themselves and which tiles of others they saw as they did. Light, so that whoever runs the table can write it down;
 * what the choices were worth is found elsewhere (`judgeRound`).
 */

/** The bid is 0, a tile the trick it was played to: 1 to 7. */
const choice = z.int().min(0).max(7);

const { lead, bids, plays, hand, revealed, eyeTiles } = packedRoundSchema.shape;
export const playedRoundSchema = z.strictObject({
  lead,
  bids,
  plays: plays.regex(/^(\S+ ){27}\S+$/u),
  /** Whoever chose nothing is not here: a bot, and a person whose seat the clock or the autopilot played. */
  people: z.array(z.strictObject({ seat: z.int().min(0).max(3), own: z.array(choice).min(1), hand, revealed, eyeTiles }))
});
export type PlayedRound = z.infer<typeof playedRoundSchema>;

/** What a person chose, and what they saw as they did. */
export interface OwnChoice {
  readonly seat: Seat;
  readonly choice: number;
  /** How many tiles had been played; `null`: the player had yet to bid. */
  readonly after: number | null;
  readonly revealed: readonly RevealedTile[];
  readonly eyed: readonly RevealedTile[];
}

type Table = Pick<MultiplayerGameState, "coreState" | "lightning" | "eye">;

/** The choice that the player at `seat` makes in `table`, as it is before that: it is their turn. */
export function ownChoice(table: Table, seat: Seat): OwnChoice {
  const { phase, completedTricks, currentTrick } = table.coreState;
  const bids = phase === "bidding";
  return {
    seat,
    choice: bids ? 0 : completedTricks.length + 1,
    after: bids ? null : 4 * completedTricks.length + currentTrick.length,
    revealed: table.lightning?.revealed ?? [],
    eyed: tilesSeenBy(table, seat)
  };
}

/** `coreState` as the round has ended. `undefined` where nobody chose anything themselves: nobody will ask about such a round. */
export function playedRound({ players, completedTricks }: MultiplayerGameState["coreState"], own: readonly OwnChoice[]): PlayedRound | undefined {
  if (own.length === 0) return undefined;
  const seats = [...new Set(own.map(({ seat }) => seat))];
  const all = completedTricks.flat();
  return {
    lead: all[0]!.playerIndex,
    bids: players.map(({ bid }) => bid).join(""),
    plays: all.map(({ tile, declaredNumber }) => `${digits(tile)}${declaredNumber ?? ""}`).join(" "),
    people: seats.map((seat) => {
      const mine = own.filter((one) => one.seat === seat);
      const hand = all.filter(({ playerIndex }) => playerIndex === seat).map(({ tile }) => digits(tile)).join("");
      return { seat, own: mine.map(({ choice: which }) => which), hand, ...firstSeen(mine) };
    })
  };
}

/** Each tile once, with the choice at which the player first had it before them. One their team had opened stays the Eye's, also when Lightning turns it up later. */
function firstSeen(own: readonly OwnChoice[]): Pick<PlayedRound["people"][number], "revealed" | "eyeTiles"> {
  const eyeTiles = new Map<string, string>();
  const revealed = new Map<string, string>();
  for (const { after, ...seen } of own) {
    const add = (to: Map<string, string>, tiles: readonly RevealedTile[]): void => {
      for (const { seat, tile } of tiles) {
        const what = `${seat}${digits(tile)}`;
        if (!eyeTiles.has(what) && !revealed.has(what)) to.set(what, `${after ?? BEFORE_BID}:${what}`);
      }
    };
    add(eyeTiles, seen.eyed);
    add(revealed, seen.revealed);
  }
  return { ...(revealed.size > 0 ? { revealed: [...revealed.values()].join(" ") } : {}), ...(eyeTiles.size > 0 ? { eyeTiles: [...eyeTiles.values()].join(" ") } : {}) };
}

/** The round as one of its people lived it, as a game of one round. `id`: the chance of whoever judges it comes from it. */
export function reviewOfPerson({ people, ...round }: PlayedRound, seat: number, id: string): MatchReview {
  const { own, seat: _seat, ...person } = people.find((one) => one.seat === seat)!;
  const review = unpackReview({ matchId: id, seat, names: [null, null, null, null], rounds: [{ ...round, ...person }] }) as MatchReview;
  return {
    ...review,
    decisions: review.decisions.filter(({ trick }) => own.includes(trick)),
    playedRounds: review.playedRounds!.map((one) => ({ ...one, ownBid: own.includes(0) }))
  };
}
