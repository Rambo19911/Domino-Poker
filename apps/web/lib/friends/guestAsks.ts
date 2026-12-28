import { FRIENDS_CONFIG, type FriendLists, type social } from "@domino-poker/shared";
import { createContext, useState } from "react";

import { doDeed, type Outcome } from "./deeds";

/** What a guest's press on "Add friend" begins. */
export interface GuestAsks {
  /** `reason`: why there has to be an account. */
  readonly ask: (person: social.Person, reason: string) => void;
  /** The card is still there after it, and shows what came of the ask; else another window tells it. */
  readonly isCardKept: boolean;
}

/**
 * Given where there is a way to an account from: in a lobby. Null: a guest is offered none, as at a table, where a new
 * account starts the connection anew and costs the seat.
 */
export const GuestAsksContext = createContext<GuestAsks | null>(null);

/** What came of an ask. */
export interface Asked {
  readonly outcome: Outcome;
  readonly name: string;
}

/** Where the lists show what came of an ask. What they do not tell of is so for as long as it is read. */
const SEEN_IN: Partial<Readonly<Record<Outcome, "asked" | "friends" | "blocked">>> = { asked: "asked", already_friends: "friends", you_blocked: "blocked" };

/** Whether it is still so between the player and this person. */
export function isStillSo({ outcome, name }: Asked, lists: FriendLists): boolean {
  if (outcome === "own_full") return lists.friends.length >= FRIENDS_CONFIG.maxFriends;
  const list = SEEN_IN[outcome];
  return list === undefined || lists[list].some((person) => person.name === name);
}

/** The ask a guest pressed before there was an account to ask with. `answer`: what came of it; null: nothing was asked, or not yet answered. */
export function useFirstAsk(getToken: () => string | undefined) {
  const [answer, setAnswer] = useState<Asked | null>(null);
  const send = async (person: social.Person | undefined): Promise<void> => {
    setAnswer(null);
    if (person !== undefined) setAnswer({ outcome: await doDeed(getToken() ?? null, "ask", person), name: person.name });
  };
  return { answer, send };
}
