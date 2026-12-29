import { createHash } from "node:crypto";

import {
  ownedWithRewards,
  publicAvatarKey,
  publicProfileSchema,
  SHOWCASE_SIZE,
  type OwnProfile,
  type ProfileChoice,
  type PublicKey,
  type PublicProfile,
  type TrophyId
} from "@domino-poker/shared";

import type { ProfileRecord, ProfileStore } from "../storage/ProfileStore.js";
import type { LoadoutService } from "../store/LoadoutService.js";
import { deedsOf, type DeedSources } from "../store/ownedBy.js";
import type { WalletService } from "../wallet/WalletService.js";
import { earnedTrophies } from "./trophies.js";

export interface ProfileServiceOptions extends DeedSources {
  readonly store: ProfileStore;
  readonly wallet: Pick<WalletService, "listOwnedItems" | "listWeeklyTaskClaims" | "bossPoints" | "treeLedger">;
  readonly loadouts: Pick<LoadoutService, "view">;
  /** The switch `teams`: while it is off no card names a team. */
  readonly areTeamsOn?: () => boolean;
}

export interface Belongings {
  readonly owned: readonly string[];
  readonly trophies: readonly TrophyId[];
}

/**
 * Another address for each version of a picture, and nothing more: the version itself is the
 * moment the account last changed. The account's id, which nobody else knows, keeps the
 * number from being tried against dates.
 */
function pictureVersion({ userId, avatarVersion }: ProfileRecord): number {
  return createHash("sha256").update(`${userId}:${avatarVersion}`).digest().readUInt16BE(0);
}

/** Until the player chooses, the first ones earned. A chosen one that is no longer earned is left out. */
function shownTrophies(showcase: ProfileChoice["showcase"], earned: readonly TrophyId[]): TrophyId[] {
  if (showcase === null) return earned.slice(0, SHOWCASE_SIZE);
  return showcase.flatMap((id) => earned.filter((trophy) => trophy === id));
}

/**
 * Players' profiles. Nothing is remembered between two requests: stats that were just hidden,
 * or an account that was just deleted, are gone from the very next answer.
 */
export class ProfileService {
  constructor(private readonly options: ProfileServiceOptions) {}

  /** What anyone may read of the account with this key; `undefined` when there is none. */
  async publicProfile(key: PublicKey): Promise<PublicProfile | undefined> {
    const { store, loadouts, wallet, areTeamsOn = () => true } = this.options;
    const profile = await store.getProfileByKey(key);
    if (profile === undefined) return undefined;
    const { owned, trophies } = await this.belongingsOf(profile);
    const { public: loadout } = await loadouts.view(profile.userId, owned);
    const { steps } = await wallet.treeLedger(profile.userId);
    const { wins, games, classicWins, team } = profile;
    return publicProfileSchema.parse({
      username: profile.username,
      avatar: publicAvatarKey(key, profile.avatar, pictureVersion(profile)),
      loadout,
      // Hidden stats hide no trophy: it was earned, and its owner chooses which are shown.
      trophies: shownTrophies(profile.showcase, trophies),
      ...(profile.patron ? { patron: true } : {}),
      ...(steps.length > 0 ? { tree: steps.length } : {}),
      ...(team !== null && areTeamsOn() ? { team } : {}),
      ...(profile.publicStats ? { stats: { wins, winRate: games === 0 ? 0 : wins / games, games, classicWins } } : {})
    });
  }

  /** What the player chose, and every trophy there is to choose from; `undefined` when the account is gone. */
  async ownProfile(userId: string): Promise<OwnProfile | undefined> {
    const profile = await this.options.store.getProfileOf(userId);
    if (profile === undefined) return undefined;
    const { publicStats, showcase } = profile;
    return { publicStats, showcase, earned: (await this.belongingsOf(profile)).trophies };
  }

  /** Everything the player owns and every trophy they have; `undefined` when the account is gone. */
  async belongings(userId: string): Promise<Belongings | undefined> {
    const profile = await this.options.store.getProfileOf(userId);
    return profile && this.belongingsOf(profile);
  }

  /** Replaces the player's whole choice. `undefined`: one of the trophies is not theirs, and nothing was changed. */
  async save(userId: string, choice: ProfileChoice): Promise<OwnProfile | undefined> {
    const earned = (await this.ownProfile(userId))?.earned ?? [];
    if (!(choice.showcase ?? []).every((id) => earned.some((trophy) => trophy === id))) return undefined;
    await this.options.store.putProfileChoice(userId, choice);
    return { ...choice, earned };
  }

  /** What the player owns, and every trophy they have: told together, so that nothing is asked for twice. */
  private async belongingsOf(profile: ProfileRecord): Promise<Belongings> {
    const { wallet } = this.options;
    const [bought, weeklyTaskClaims, deeds] = await Promise.all([
      wallet.listOwnedItems(profile.userId),
      wallet.listWeeklyTaskClaims(profile.userId),
      deedsOf(this.options, profile.userId)
    ]);
    return { owned: ownedWithRewards(bought, deeds), trophies: earnedTrophies({ ...profile, ...deeds, bought, weeklyTaskClaims }) };
  }
}
