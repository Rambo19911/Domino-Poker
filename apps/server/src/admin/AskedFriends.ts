import type { social } from "@domino-poker/shared";

import { failureKind } from "../cup/failureKind.js";
import type { SocialHub } from "../social/SocialHub.js";
import { FriendStore } from "../storage/FriendStore.js";
import type { ScriptRunner } from "../storage/script.js";

/** Asked for each time: the panel's parts are made before the hub is. */
export type AskedFriendsHub = () => Pick<SocialHub, "isOnline" | "toUser"> | undefined;

/**
 * An account that is deleted takes its asks to be friends with it. Who was asked and has a page open is told how many
 * still wait: else the dot of an ask that is nowhere stays there. Their names are gone with the account, so they are
 * read before it goes.
 */
export class AskedFriends {
  private readonly friends: FriendStore;

  constructor(
    db: ScriptRunner,
    private readonly hub: AskedFriendsHub,
    private readonly log: (line: string) => void
  ) {
    this.friends = new FriendStore(db);
  }

  /** To be asked while the account is there. What it gives is for when it is gone, and never fails. */
  async of(userId: string): Promise<() => Promise<void>> {
    const hub = this.hub();
    if (hub === undefined) return () => Promise.resolve();
    const readers: { readonly id: string; readonly player: social.Person }[] = [];
    for (const { userId: id } of (await this.friends.list(userId)).asked) {
      // On the reader's own list: who has blocked the account does not see its ask, and is told nothing.
      const seen = hub.isOnline(id) ? (await this.friends.list(id)).asking.find((one) => one.userId === userId) : undefined;
      if (seen !== undefined) readers.push({ id, player: { u: seen.publicKey, name: seen.name, avatar: seen.avatar } });
    }
    return async () => {
      try {
        for (const { id, player } of readers) {
          hub.toUser(id, { type: "SOCIAL_FRIEND", kind: "gone", player, waiting: (await this.friends.list(id)).asking.length });
        }
      } catch (error) {
        this.log(`[admin] not everybody was told that a deleted account's ask is gone (${failureKind(error)})`);
      }
    };
  }
}
