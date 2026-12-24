import { createHash } from "node:crypto";

import {
  publicAvatarKey,
  publicProfileSchema,
  SHOWCASE_SIZE,
  type OwnProfile,
  type ProfileChoice,
  type PublicKey,
  type PublicProfile,
  type TrophyId
} from "@domino-poker/shared";

import type { PatronStore } from "../storage/PatronStore.js";
import type { ProfileRecord, ProfileStore } from "../storage/ProfileStore.js";
import type { LoadoutService } from "../store/LoadoutService.js";
import type { WalletService } from "../wallet/WalletService.js";
import { earnedTrophies } from "./trophies.js";

export interface ProfileServiceOptions {
  readonly store: ProfileStore;
  readonly wallet: Pick<WalletService, "listOwnedItems" | "listWeeklyTaskClaims" | "bossPoints" | "treeLedger">;
  readonly loadouts: Pick<LoadoutService, "view">;
  /** Without it nobody gave to a cup. */
  readonly patrons?: PatronStore | undefined;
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
    const { store, loadouts, wallet } = this.options;
    const profile = await store.getProfileByKey(key);
    if (profile === undefined) return undefined;
    const earned = await this.earnedBy(profile);
    const { public: loadout } = await loadouts.view(profile.userId);
    const { steps } = await wallet.treeLedger(profile.userId);
    const { wins, games, classicWins } = profile;
    return publicProfileSchema.parse({
      username: profile.username,
      avatar: publicAvatarKey(key, profile.avatar, pictureVersion(profile)),
      loadout,
      // Hidden stats hide no trophy: it was earned, and its owner chooses which are shown.
      trophies: shownTrophies(profile.showcase, earned),
      ...(profile.patron ? { patron: true } : {}),
      ...(steps.length > 0 ? { tree: steps.length } : {}),
      ...(profile.publicStats ? { stats: { wins, winRate: games === 0 ? 0 : wins / games, games, classicWins } } : {})
    });
  }

  /** What the player chose, and every trophy there is to choose from; `undefined` when the account is gone. */
  async ownProfile(userId: string): Promise<OwnProfile | undefined> {
    const profile = await this.options.store.getProfileOf(userId);
    if (profile === undefined) return undefined;
    const { publicStats, showcase } = profile;
    return { publicStats, showcase, earned: await this.earnedBy(profile) };
  }

  /** Replaces the player's whole choice. `undefined`: one of the trophies is not theirs, and nothing was changed. */
  async save(userId: string, choice: ProfileChoice): Promise<OwnProfile | undefined> {
    const earned = (await this.ownProfile(userId))?.earned ?? [];
    if (!(choice.showcase ?? []).every((id) => earned.some((trophy) => trophy === id))) return undefined;
    await this.options.store.putProfileChoice(userId, choice);
    return { ...choice, earned };
  }

  private async earnedBy(profile: ProfileRecord): Promise<readonly TrophyId[]> {
    const { wallet, patrons } = this.options;
    const [bought, weeklyTaskClaims, bossPoints, clubPatron] = await Promise.all([
      wallet.listOwnedItems(profile.userId),
      wallet.listWeeklyTaskClaims(profile.userId),
      wallet.bossPoints(profile.userId),
      patrons?.isClubPatron(profile.userId) ?? false
    ]);
    return earnedTrophies({ ...profile, bought, weeklyTaskClaims, bossPoints, clubPatron });
  }
}
