import type { FriendLists, PublicKey, social } from "@domino-poker/shared";

/** What is between the player and somebody who stands over the friends: they ask, they were asked, the two have become friends just now, or nothing is any more. */
export type Between = "asks" | "asked" | "met" | "gone";

export function betweenIn(lists: FriendLists): (person: social.Person) => Between {
  const on = new Map<PublicKey, Between>();
  const put = (people: readonly social.Person[], between: Between): void => people.forEach(({ u }) => on.set(u, between));
  put(lists.friends, "met");
  put(lists.asked, "asked");
  put(lists.asking, "asks");
  return ({ u }) => on.get(u) ?? "gone";
}

/** Who stands over the friends, and the lists that is after. */
export interface AskRows {
  readonly lists: FriendLists;
  readonly rows: readonly social.Person[];
  /** Whose moment of becoming friends has been seen: their row may go. */
  readonly seen: ReadonlySet<PublicKey>;
}

const NOBODY: ReadonlySet<PublicKey> = new Set();

export const firstRows = (lists: FriendLists): AskRows => ({ lists, rows: [...lists.asking, ...lists.asked], seen: NOBODY });

/**
 * The rows once the lists are these. Whoever has a row stays in it, whatever has become of the two, and is gone with the
 * reason for it; who comes is on top, or at the foot if the player has asked them. The same object while nothing changes.
 */
export function rowsAfter(before: AskRows, lists: FriendLists): AskRows {
  if (before.lists === lists && before.seen.size === 0) return before;
  const between = betweenIn(lists);
  const stay = before.rows.filter((person) => {
    const now = between(person);
    return now !== "gone" && !(now === "met" && before.seen.has(person.u));
  });
  const had = new Set(before.rows.map(({ u }) => u));
  const wereFriends = new Set(before.lists.friends.map(({ u }) => u));
  const isNew = ({ u }: social.Person): boolean => !had.has(u);
  const met = lists.friends.filter((person) => isNew(person) && !wereFriends.has(person.u));
  return { lists, rows: [...met, ...lists.asking.filter(isNew), ...stay, ...lists.asked.filter(isNew)], seen: NOBODY };
}
