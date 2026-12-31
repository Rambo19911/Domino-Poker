import {
  FRIEND_DEEDS,
  FRIENDS_CONFIG,
  INVITE_COINS,
  publicAvatarKey,
  type ClaimedFriend,
  type ClaimRefusal,
  type FoundPlayer,
  type FriendDeedDone,
  type FriendLists,
  type FriendRefusal,
  type InvitedFriend,
  type InvitedFriends,
  type InviteMarks,
  type PublicKey,
  type social
} from "@domino-poker/shared";

import type { AuthStore } from "../auth/AuthStore.js";
import { failureKind } from "../cup/failureKind.js";
import type { Calls } from "../social/Calls.js";
import type { SocialHub } from "../social/SocialHub.js";
import type { FinishedGamesStore } from "../storage/finishedGames.js";
import { FriendStore, type FriendDeed, type FriendPerson } from "../storage/FriendStore.js";
import type { ProfileStore } from "../storage/ProfileStore.js";
import { ReferralStore, type InviteBonus, type Referral } from "../storage/ReferralStore.js";
import type { ScriptRunner } from "../storage/script.js";
import { ReferralService } from "./ReferralService.js";

/** What became of a deed, for the one who did it. */
type Outcome = FriendDeedDone | FriendRefusal;

export interface FriendServiceOptions {
  readonly db: ScriptRunner;
  readonly accounts: Pick<AuthStore, "getUserByUsernameNorm"> & Pick<ProfileStore, "getProfileByKey">;
  readonly games: FinishedGamesStore;
  readonly hub: Pick<SocialHub, "isOnline" | "toUser" | "circleChanged">;
  readonly calls: Pick<Calls, "call">;
  /** Whether the coins for coming by a link are laid ready now. */
  readonly isBonusOn: () => boolean;
  /** The coins for coming by a link were laid ready just now. */
  readonly onLaid: (bonuses: readonly InviteBonus[]) => void;
  /** The first account has blocked the other one just now, or has taken it back. Nobody waits for what is done then, and it may not throw. */
  readonly onBlock: (blocker: string, other: string) => void;
  readonly clock: () => number;
  readonly log: (line: string) => void;
}

/**
 * Friends as the pages see them: people by their public key, and every page of both accounts told what a deed has
 * changed. What may be done, and who is not to know of it, is `FriendStore`'s.
 */
export class FriendService {
  private readonly friends: FriendStore;
  private readonly invites: ReferralStore;
  private readonly referrals: ReferralService;
  /** Done when everybody has been told of all that was done so far. */
  private told: Promise<void> = Promise.resolve();

  constructor(private readonly options: FriendServiceOptions) {
    const { db, games, clock } = options;
    this.friends = new FriendStore(db);
    this.invites = new ReferralStore(db);
    this.referrals = new ReferralService({ store: this.invites, games, clock });
  }

  async lists(userId: string): Promise<FriendLists> {
    const [{ friends, asked, asking, blocked }, code] = await Promise.all([this.friends.list(userId), this.referrals.codeOf(userId)]);
    return { friends: friends.map(publicly), asked: asked.map(publicly), asking: asking.map(publicly), blocked: blocked.map(publicly), code };
  }

  /** The latest who came by the account's link, no more than a list of friends has room for, and what the account has to do itself. */
  async invited(userId: string): Promise<InvitedFriends> {
    const [{ inviter, invited }, played] = await Promise.all([this.invites.ofAccount(userId), this.invites.friendsPlayed(userId)]);
    const own = inviter === null || inviter.playedAt !== null ? null : await this.marksOf(userId);
    const shown: InvitedFriend[] = [];
    // One after another: the games of each are counted, and the tables need the database too.
    for (const { person, ...invitation } of invited.filter(isThere).slice(-FRIENDS_CONFIG.maxFriends)) {
      shown.push({ player: publicly(person), ...(await this.howFar(person.userId, invitation)) });
    }
    return { invited: shown, played, own };
  }

  /** The account with exactly this name. A block is no reason not to be found: it would tell of itself. */
  async find(name: string): Promise<FoundPlayer> {
    // PostgreSQL refuses a text with this sign in it.
    const user = name.includes("\0") ? undefined : await this.options.accounts.getUserByUsernameNorm(name.trim().toLowerCase());
    return { player: user === undefined ? null : { u: user.publicKey, name: user.username, avatar: publicAvatarKey(user.publicKey, user.avatar, user.updatedAt) } };
  }

  async ownerOf(code: string): Promise<FoundPlayer> {
    const owner = await this.invites.ownerOf(code);
    return { player: owner === undefined ? null : publicly(owner) };
  }

  ask(me: FriendPerson, player: PublicKey): Promise<Outcome> {
    return this.between(me, player, (other, now) => this.friends.ask(me.userId, other, now));
  }

  answer(me: FriendPerson, player: PublicKey, accept: boolean): Promise<Outcome> {
    return this.between(me, player, (other, now) => this.friends.answer(me.userId, other, accept, now));
  }

  remove(me: FriendPerson, player: PublicKey): Promise<Outcome> {
    return this.between(me, player, (other, now) => this.friends.remove(me.userId, other, now));
  }

  block(me: FriendPerson, player: PublicKey): Promise<Outcome> {
    return this.between(me, player, (other, now) => this.friends.block(me.userId, other, now));
  }

  unblock(me: FriendPerson, player: PublicKey): Promise<Outcome> {
    return this.between(me, player, (other, now) => this.friends.unblock(me.userId, other, now));
  }

  /** `me` calls a friend to the room they sit in. Of nobody else it is told why they can not be called. */
  async call(me: FriendPerson, player: PublicKey, room: string): Promise<ReturnType<Calls["call"]>> {
    const [other, friends] = await Promise.all([this.personOf(player), this.friends.friendsOf(me.userId)]);
    return other !== undefined && friends.includes(other.userId) ? this.options.calls.call(me, other, room) : "offline";
  }

  /** `me`, a new account, says by whose link it came. */
  async claim(me: FriendPerson, code: string): Promise<ClaimedFriend | ClaimRefusal> {
    const inviter = await this.invites.ownerOf(code);
    if (inviter === undefined) return "gone";
    const isBonusOn = this.options.isBonusOn();
    const claim = await this.referrals.claim(me.userId, code, isBonusOn);
    if (claim.answer !== "claimed") return claim.answer;
    if (isBonusOn) this.options.onLaid([{ userId: me.userId, coins: INVITE_COINS.joined }]);
    if (claim.friends) this.changed(me, inviter, true);
    return { player: publicly(inviter), friends: claim.friends };
  }

  private async between(me: FriendPerson, player: PublicKey, deed: (other: string, now: number) => Promise<FriendDeed<Outcome>>): Promise<Outcome> {
    const other = await this.personOf(player);
    if (other === undefined) return "gone";
    const { answer, news } = await deed(other.userId, this.options.clock());
    if (isDone(answer)) this.changed(me, other, news !== null);
    if (answer === "blocked" || answer === "unblocked") this.options.onBlock(me.userId, other.userId);
    return answer;
  }

  private async personOf(publicKey: PublicKey): Promise<FriendPerson | undefined> {
    const profile = await this.options.accounts.getProfileByKey(publicKey);
    return profile && { userId: profile.userId, publicKey, name: profile.username, avatar: publicAvatarKey(publicKey, profile.avatar, profile.avatarVersion) };
  }

  /** Nobody waits for the telling: an answer that took longer for it would say that the other one is online, or has not blocked `me`. */
  private changed(me: FriendPerson, other: FriendPerson, otherHears: boolean): void {
    this.options.hub.circleChanged(me.userId);
    this.tell(me.userId, other);
    if (otherHears) this.tell(other.userId, me);
  }

  /** One after another, for the number that is told last has to be the newest. */
  private tell(reader: string, about: FriendPerson): void {
    this.told = this.told
      .then(() => this.say(reader, about))
      .catch((error: unknown) => this.options.log(`[friends] somebody was not told of a friendship (${failureKind(error)})`));
  }

  /** What `reader` is told is read from their own list, so it says nothing the list does not. */
  private async say(reader: string, about: FriendPerson): Promise<void> {
    const { hub } = this.options;
    if (!hub.isOnline(reader)) return;
    const lists = await this.friends.list(reader);
    const isOn = (people: readonly FriendPerson[]): boolean => people.some(({ userId }) => userId === about.userId);
    const kind = isOn(lists.friends) ? "accepted" : isOn(lists.asking) ? "asked" : isOn(lists.asked) ? "waits" : "gone";
    hub.toUser(reader, { type: "SOCIAL_FRIEND", kind, player: publicly(about), waiting: lists.asking.length });
  }

  private async howFar(userId: string, { playedAt, paidAt }: Pick<Referral, "playedAt" | "paidAt">): Promise<Omit<InvitedFriend, "player">> {
    if (playedAt === null) return { ...(await this.marksOf(userId)), state: "plays" };
    return { games: FRIENDS_CONFIG.inviteGames, days: FRIENDS_CONFIG.inviteDaysPlayed, online: true, state: paidAt === null ? "waits" : "paid" };
  }

  /** No further than the bonus asks: how much somebody plays is theirs to show or to hide. */
  private async marksOf(userId: string): Promise<InviteMarks> {
    const { games, days, atServer } = await this.referrals.progress(userId);
    return { games: Math.min(games, FRIENDS_CONFIG.inviteGames), days: Math.min(days, FRIENDS_CONFIG.inviteDaysPlayed), online: atServer };
  }
}

const DONE: ReadonlySet<Outcome> = new Set<Outcome>(FRIEND_DEEDS);
/** Whether the deed was done; else it was refused, and nothing has changed. */
export const isDone = (outcome: Outcome): outcome is FriendDeedDone => DONE.has(outcome);

const publicly = ({ publicKey, name, avatar }: FriendPerson): social.Person => ({ u: publicKey, name, avatar });

const isThere = (invitation: Referral): invitation is Referral & { readonly person: FriendPerson } => invitation.person !== null;
