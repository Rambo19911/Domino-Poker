import { reactionPack, type ReactionErrorCode, type ReactionId } from "@domino-poker/shared";

import { OnceEvery } from "./OnceEvery.js";

/**
 * Reactions at one table, the same for every game: who may send which, and how
 * often. It knows no message and no room. The game holds one for as long as a
 * table is played, tells everyone at it what was taken, and lets it go with the
 * table: nothing of it is stored.
 */

export const REACTION_INTERVAL_MS = 5_000;

/** Whoever sends something to a table, as the game knows them. */
export interface TableSender {
  /** Their account; `undefined` for a guest, who can own nothing and has no coins. Never sent to anyone. */
  readonly userId: string | undefined;
  /**
   * The seat they play in the game that is on; `undefined` for a watcher, for one who left
   * and when no game is on. It is asked again after a wait, so it must look, not remember.
   */
  readonly seatNow: () => number | undefined;
}

export type ReactionVerdict =
  | { readonly ok: true; readonly seat: number; readonly reactionId: ReactionId }
  /** `not_playing`: each game has its own words for that. */
  | { readonly ok: false; readonly error: ReactionErrorCode | "not_playing" };

const refused = (error: ReactionErrorCode | "not_playing"): ReactionVerdict => ({ ok: false, error });

export class TableReactions {
  /** By the account, whatever seat or connection it sends from; a guest's by the seat. */
  private readonly turns = new OnceEvery<string | number>(REACTION_INTERVAL_MS);
  /** What each account that sent a sticker was last seen to own. */
  private readonly owned = new Map<string, ReadonlySet<string>>();

  constructor(private readonly listOwned: (userId: string) => Promise<readonly string[]>) {}

  /**
   * Answers at once, so a reaction keeps its place among the moves, but for a sticker whose
   * pack the account is not yet known to own: then it reads what it owns, and a purchase made
   * during the game counts. Whatever is refused after the seat has taken its turn all the same,
   * so nobody can have the server read more often than they may react.
   * Rejects if what the account owns cannot be read.
   */
  send(sender: TableSender, reactionId: ReactionId, now: number): ReactionVerdict | Promise<ReactionVerdict> {
    const { userId } = sender;
    const seat = sender.seatNow();
    if (seat === undefined) return refused("not_playing");
    if (!this.turns.take(userId ?? seat, now)) return refused("reaction_rate_limited");
    const pack = reactionPack(reactionId);
    if (pack === undefined) return { ok: true, seat, reactionId };
    if (userId === undefined) return refused("reaction_not_owned");
    if (this.owned.get(userId)?.has(pack)) return { ok: true, seat, reactionId };
    return this.sendIfOwned(sender, userId, pack, reactionId);
  }

  private async sendIfOwned(sender: TableSender, userId: string, pack: string, reactionId: ReactionId): Promise<ReactionVerdict> {
    const owned = new Set(await this.listOwned(userId));
    this.owned.set(userId, owned);
    if (!owned.has(pack)) return refused("reaction_not_owned");
    const seat = sender.seatNow();
    return seat === undefined ? refused("not_playing") : { ok: true, seat, reactionId };
  }
}
