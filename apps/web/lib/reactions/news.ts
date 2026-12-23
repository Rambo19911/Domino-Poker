import { reactionErrorCodes, type ReactionErrorCode, type ReactionId } from "@domino-poker/shared";

/** Why a player's reaction was not taken. `not_playing`: the match is not on, or not theirs. */
export type ReactionRefusal = ReactionErrorCode | "not_playing";

/** What a table's server says of reactions, in the one form every game's client gives it. */
export type ReactionNews =
  | { readonly kind: "shown"; readonly seat: number; readonly reactionId: ReactionId }
  /** The player's own last one was not taken. */
  | { readonly kind: "refused"; readonly reason: ReactionRefusal };

/** A table's reactions as they come and go. It is the same object for as long as the table is. */
export interface ReactionLine {
  /** False when it could not go: the socket is not open. */
  readonly send: (id: ReactionId) => boolean;
  readonly subscribe: (listener: (news: ReactionNews) => void) => () => void;
}

export function isReactionRefusal(code: string): code is ReactionErrorCode {
  return (reactionErrorCodes as readonly string[]).includes(code);
}
