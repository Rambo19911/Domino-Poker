import type { MultiplayerEvent, MultiplayerLegalMove } from "@domino-poker/core/multiplayer";

/** What a seat does in its turn. */
export type TableAction = { readonly type: "bid"; readonly bid: number } | ({ readonly type: "move" } & MultiplayerLegalMove);

/**
 * The words a run is kept in: `b3` is a bid of 3, `m65` the tile 6-5, `m50:5` the tile 5-0 led as a 5. They do not name
 * the seat: the rules know whose turn it is. Games of today lie in the database in them, so a word never changes its meaning.
 */
const WORD = /^(?:b(?<bid>[0-7])|m(?<side1>[0-6])(?<side2>[0-6])(?::(?<declared>[0-6]))?)$/u;

/** The word for what a seat has just done; `undefined` when the game went on by itself. */
export function wordOf(events: readonly MultiplayerEvent[]): string | undefined {
  for (const event of events) {
    if (event.type === "BID_ACCEPTED") return `b${event.bid}`;
    if (event.type === "MOVE_ACCEPTED") return `m${event.tile.side1}${event.tile.side2}${event.declaredNumber === undefined ? "" : `:${event.declaredNumber}`}`;
  }
  return undefined;
}

export function actionOf(word: string): TableAction {
  const { bid, side1, side2, declared } = WORD.exec(word)?.groups ?? {};
  if (bid !== undefined) return { type: "bid", bid: Number(bid) };
  if (side1 === undefined) throw new Error("A run of the league holds a word that is no action.");
  return {
    type: "move",
    tile: { side1: Number(side1), side2: Number(side2) },
    ...(declared === undefined ? {} : { declaredNumber: Number(declared) })
  };
}
