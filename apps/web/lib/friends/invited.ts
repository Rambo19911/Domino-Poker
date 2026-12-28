import { FRIENDS_CONFIG, parcelThing, type InvitedFriend, type ParcelThing } from "@domino-poker/shared";

const { hostSteps } = FRIENDS_CONFIG;

/** What friends who play bring, and how many of them it takes. */
const HOST_THINGS = [
  { id: "reward.title.the-host", need: hostSteps.title },
  { id: "reward.frame.open-house", need: hostSteps.frame },
  { id: "trophy.club-host", need: hostSteps.trophy }
] as const;

export interface HostThing {
  readonly thing: ParcelThing;
  /** Null: the player has it, and there is nothing after it. */
  readonly need: number | null;
}

/** The next thing for a player with so many friends who play; after the last one that stays. */
export function hostThing(played: number): HostThing {
  const next = HOST_THINGS.find(({ need }) => played < need);
  return { thing: parcelThing((next ?? HOST_THINGS.at(-1)!).id)!, need: next?.need ?? null };
}

const ORDER = { plays: 0, waits: 1, paid: 2 } as const satisfies Record<InvitedFriend["state"], number>;

/** First those from whom something is still to come. Within that the first stay the first. */
export const stillToCome = (invited: readonly InvitedFriend[]): readonly InvitedFriend[] => [...invited].sort((one, other) => ORDER[one.state] - ORDER[other.state]);
