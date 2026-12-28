import { FRIENDS_CONFIG, parcelThing, type OpenedParcel, type ParcelRefusal, type Parcels, type ParcelWhy } from "@domino-poker/shared";

import { failureKind } from "../cup/failureKind.js";
import type { ProfileService } from "../profile/ProfileService.js";
import { ParcelStore, type OwnedThing } from "../storage/ParcelStore.js";
import type { ScriptRunner } from "../storage/script.js";

export interface ParcelServiceOptions {
  readonly db: ScriptRunner;
  readonly profiles: Pick<ProfileService, "belongings">;
  /** A box was opened: every page of the account is told, for it may be on others too. */
  readonly onOpened: (userId: string, opened: OpenedParcel) => void;
  /** A thing that was earned waits in a new box: every page of the account is told. */
  readonly onLaid: (userId: string) => void;
  readonly clock: () => number;
  readonly log: (line: string) => void;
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
    return { parcels: await this.parcels.waiting(userId, await this.thingsOf(userId), this.options.clock()) };
  }

  /**
   * Something was bought or claimed that may have earned a thing. A page asks for what waits as the lobby opens, and
   * whoever does this has it open already. Nobody waits for the look, so it never fails: what it misses, the next question finds.
   */
  async look(userId: string): Promise<void> {
    try {
      if (await this.parcels.lay(userId, await this.thingsOf(userId), this.options.clock())) this.options.onLaid(userId);
    } catch (error) {
      this.options.log(`[parcels] nobody was told whether a new thing waits (${failureKind(error)})`);
    }
  }

  /** What the account owns that comes in a box. */
  private async thingsOf(userId: string): Promise<readonly OwnedThing[]> {
    const { owned, trophies } = (await this.options.profiles.belongings(userId)) ?? { owned: [], trophies: [] };
    return [...owned, ...trophies].filter((id) => parcelThing(id) !== undefined).map((item) => ({ item, why: EARNED_BY[item] ?? { of: "newThing" } }));
  }

  async open(userId: string, ref: string): Promise<OpenedParcel | ParcelRefusal> {
    const outcome = await this.parcels.open(userId, ref, this.options.clock());
    if (typeof outcome !== "string") this.options.onOpened(userId, outcome);
    return outcome;
  }
}
