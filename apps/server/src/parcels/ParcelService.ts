import { FRIENDS_CONFIG, parcelThing, type OpenedParcel, type ParcelRefusal, type Parcels, type ParcelWhy } from "@domino-poker/shared";

import type { ProfileService } from "../profile/ProfileService.js";
import { ParcelStore, type OwnedThing } from "../storage/ParcelStore.js";
import type { ScriptRunner } from "../storage/script.js";

export interface ParcelServiceOptions {
  readonly db: ScriptRunner;
  readonly profiles: Pick<ProfileService, "belongings">;
  /** A box was opened: every page of the account is told, for it may be on others too. */
  readonly onOpened: (userId: string, opened: OpenedParcel) => void;
  readonly clock: () => number;
}

/** What the words of a thing say when its name is not enough. */
const EARNED_BY: Readonly<Record<string, ParcelWhy>> = {
  "reward.title.the-host": { of: "friendsPlay", count: FRIENDS_CONFIG.hostSteps.title },
  "reward.frame.open-house": { of: "friendsPlay", count: FRIENDS_CONFIG.hostSteps.frame },
  "trophy.club-host": { of: "friendsPlay", count: FRIENDS_CONFIG.hostSteps.trophy }
};

/** What waits for a player to be opened, whatever earned it. A new thing needs nothing here: it is found among what the player owns. */
export class ParcelService {
  private readonly parcels: ParcelStore;

  constructor(private readonly options: ParcelServiceOptions) {
    this.parcels = new ParcelStore(options.db);
  }

  async waiting(userId: string): Promise<Parcels> {
    const { owned, trophies } = (await this.options.profiles.belongings(userId)) ?? { owned: [], trophies: [] };
    const things = [...owned, ...trophies]
      .filter((id) => parcelThing(id) !== undefined)
      .map((item): OwnedThing => ({ item, why: EARNED_BY[item] ?? { of: "newThing" } }));
    return { parcels: await this.parcels.waiting(userId, things, this.options.clock()) };
  }

  async open(userId: string, ref: string): Promise<OpenedParcel | ParcelRefusal> {
    const outcome = await this.parcels.open(userId, ref, this.options.clock());
    if (typeof outcome !== "string") this.options.onOpened(userId, outcome);
    return outcome;
  }
}
