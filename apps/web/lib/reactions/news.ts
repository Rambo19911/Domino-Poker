import { reactionErrorCodes, type GiftRequest, type ReactionErrorCode, type ReactionId, type TableGift } from "@domino-poker/shared";

/** Why a player's reaction was not taken. `not_playing`: the match is not on, or not theirs. */
export type ReactionRefusal = ReactionErrorCode | "not_playing";

/**
 * Why a player's gift was not taken. `again`: it came too soon, or the server could not say
 * whether it was paid; the same request may be sent again and is paid for once. After any
 * other no coins were taken for it.
 */
export type GiftRefusal = "again" | "short" | "notPlaying" | "guest" | "other";

/** What a table's server says of reactions and gifts, in the one form every game's client gives it. */
export type ReactionNews =
  | { readonly kind: "shown"; readonly seat: number; readonly reactionId: ReactionId }
  /** The player's own last one was not taken. */
  | { readonly kind: "refused"; readonly reason: ReactionRefusal }
  | { readonly kind: "given"; readonly gift: TableGift }
  /** The player's own gift is paid. A game without such an answer tells them of the gift. */
  | { readonly kind: "giftTaken" }
  | { readonly kind: "giftRefused"; readonly reason: GiftRefusal };

/** A table's reactions and gifts as they come and go. It is the same object for as long as the table is. */
export interface ReactionLine {
  /** False when it could not go: the socket is not open. */
  readonly send: (id: ReactionId) => boolean;
  /** The same. */
  readonly give: (request: GiftRequest) => boolean;
  readonly subscribe: (listener: (news: ReactionNews) => void) => () => void;
}

export function isReactionRefusal(code: string): code is ReactionErrorCode {
  return (reactionErrorCodes as readonly string[]).includes(code);
}

/** Each game has its own words for some of them. */
const GIFT_REFUSALS: Readonly<Record<string, GiftRefusal>> = {
  gift_rate_limited: "again",
  INTERNAL_ERROR: "again",
  insufficient_coins: "short",
  not_playing: "notPlaying",
  FORBIDDEN: "notPlaying",
  CUP_TABLE_NOT_SEATED: "notPlaying",
  guests_free_only: "guest",
  CUP_TABLE_SIGN_IN_REQUIRED: "guest",
  gift_mismatch: "other",
  invalid: "other"
};

/** Null: no gift is refused with it. Most of them refuse other things as well: ask only while a gift waits for its answer. */
export function giftRefusal(code: string): GiftRefusal | null {
  return GIFT_REFUSALS[code] ?? null;
}
