import type { FriendLists, PublicKey } from "@domino-poker/shared";

import type { FriendsMessages } from "../locales/friends/types";
import type { Deed } from "./deeds";
import { ownCodeIn } from "./useFriendLists";

/** What is between the reader and whose card it is, and what can be done about it. */
interface Between {
  /** Null: nothing is between them, and the button says what can be. */
  readonly says: Extract<keyof FriendsMessages, "asked" | "wantsToBe" | "areFriends" | "youBlocked"> | null;
  /** Done with one press, in the order they stand. Of who was asked, `remove` takes the ask back. */
  readonly deeds: readonly Exclude<Deed, "block">[];
  /** Asked about first, so these stand under three dots. */
  readonly more: readonly Extract<Deed, "remove" | "block">[];
}

/** What a card offers whoever looks at it. */
export type CardOffer =
  /** They are a guest, or nobody knows yet that they are not. */
  | { readonly is: "nothing" }
  /** They are a guest, and a press leads to an account first. */
  | { readonly is: "register" }
  /** It is their own. `code`: of the own link; null while it is not known. */
  | { readonly is: "ownLink"; readonly code: string | null }
  /** It is not known yet what is between the two. */
  | { readonly is: "unknown" }
  | ({ readonly is: "between" } & Between);

const STRANGER: Between = { says: null, deeds: ["ask"], more: ["block"] };
const ON_LIST = {
  blocked: { says: "youBlocked", deeds: ["unblock"], more: [] },
  friends: { says: "areFriends", deeds: [], more: ["remove", "block"] },
  asking: { says: "wantsToBe", deeds: ["decline", "accept"], more: ["block"] },
  asked: { says: "asked", deeds: ["remove"], more: ["block"] }
} as const satisfies Partial<Record<keyof FriendLists, Between>>;

/**
 * What the card of the account `who` offers the account `viewer`. Somebody the other one has blocked is on none of their own
 * lists for it, so to them it is a stranger's card, or that of somebody who does not answer. `canRegister`: there is no
 * account, and a way to one.
 */
export function cardOffer(viewer: PublicKey | null, who: PublicKey, lists: FriendLists | null, canRegister = false): CardOffer {
  if (viewer === null) return { is: canRegister ? "register" : "nothing" };
  if (viewer === who) return { is: "ownLink", code: ownCodeIn(lists) };
  if (lists === null) return { is: "unknown" };
  const list = (["blocked", "friends", "asking", "asked"] as const).find((each) => lists[each].some(({ u }) => u === who));
  return { is: "between", ...(list === undefined ? STRANGER : ON_LIST[list]) };
}
