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
  type InvitedFriends,
  type PublicKey,
  type social
} from "@domino-poker/shared";

import type { AuthStore } from "../auth/AuthStore.js";
import { failureKind } from "../cup/failureKind.js";
import type { SocialHub } from "../social/SocialHub.js";
import type { FinishedGamesStore } from "../storage/finishedGames.js";
import { FriendStore, type FriendDeed, type FriendPerson } from "../storage/FriendStore.js";
import type { ProfileStore } from "../storage/ProfileStore.js";
import { ReferralStore, type InviteBonus, type Referral } from "../storage/ReferralStore.js";
import type { Script, ScriptRunner } from "../storage/script.js";
import { ReferralService } from "./ReferralService.js";

/** What became of a deed, for the one who did it. */
type Outcome = FriendDeedDone | FriendRefusal;

export interface FriendServiceOptions {
  readonly db: ScriptRunner;
  readonly accounts: Pick<AuthStore, "getUserByUsernameNorm"> & Pick<ProfileStore, "getProfileByKey">;
  readonly games: FinishedGamesStore;
  readonly hub: Pick<SocialHub, "isOnline" | "toUser" | "circleChanged">;
  /** Whether the coins for coming by a link are paid now. */
  readonly isBonusOn: () => boolean;
  /** The coins for coming by a link were paid just now. */
  readonly onPaid: (bonuses: readonly InviteBonus[]) => void;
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
  /** Takes claims while the bonus is switched off. */
  private readonly unpaid: ReferralService;
  /** Done when everybody has been told of all that was done so far. */
  private told: Promise<void> = Promise.resolve();

  constructor(private readonly options: FriendServiceOptions) {
    const { db, games, clock } = options;
    this.friends = new FriendStore(db);
    this.invites = new ReferralStore(db);
    this.referrals = new ReferralService({ store: this.invites, games, clock });
    this.unpaid = new ReferralService({ store: new ReferralStore(withoutCoins(db)), games, clock });
  }

  async lists(userId: string): Promise<FriendLists> {
    const [{ friends, asked, asking, blocked }, code] = await Promise.all([this.friends.list(userId), this.referrals.codeOf(userId)]);
    return { friends: friends.map(publicly), asked: asked.map(publicly), asking: asking.map(publicly), blocked: blocked.map(publicly), code };
  }

  /** The latest who came by the account's link, no more than a list of friends has room for. */
  async invited(userId: string): Promise<InvitedFriends> {
    const { invited } = await this.invites.ofAccount(userId);
    const shown: InvitedFriends["invited"] = [];
    // One after another: the games of each are counted, and the tables need the database too.
    for (const { person, ...invitation } of invited.filter(isThere).slice(-FRIENDS_CONFIG.maxFriends)) {
      shown.push({ player: publicly(person), ...(await this.howFar(person.userId, invitation)) });
    }
    return { invited: shown };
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

  /** `me`, a new account, says by whose link it came. */
  async claim(me: FriendPerson, code: string): Promise<ClaimedFriend | ClaimRefusal> {
    const inviter = await this.invites.ownerOf(code);
    if (inviter === undefined) return "gone";
    const isPaid = this.options.isBonusOn();
    const claim = await (isPaid ? this.referrals : this.unpaid).claim(me.userId, code);
    if (claim.answer !== "claimed") return claim.answer;
    if (isPaid) this.options.onPaid([{ userId: me.userId, coins: INVITE_COINS.joined }]);
    if (claim.friends) this.changed(me, inviter, true);
    return { player: publicly(inviter), friends: claim.friends };
  }

  private async between(me: FriendPerson, player: PublicKey, deed: (other: string, now: number) => Promise<FriendDeed<Outcome>>): Promise<Outcome> {
    const profile = await this.options.accounts.getProfileByKey(player);
    if (profile === undefined) return "gone";
    const { userId, username, avatar, avatarVersion } = profile;
    const { answer, news } = await deed(userId, this.options.clock());
    if (isDone(answer)) this.changed(me, { userId, publicKey: player, name: username, avatar: publicAvatarKey(player, avatar, avatarVersion) }, news !== null);
    return answer;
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

  private async howFar(userId: string, { playedAt, paidAt }: Pick<Referral, "playedAt" | "paidAt">): Promise<Omit<InvitedFriends["invited"][number], "player">> {
    const { inviteGames, inviteDaysPlayed } = FRIENDS_CONFIG;
    if (playedAt !== null) return { games: inviteGames, days: inviteDaysPlayed, online: true, state: paidAt === null ? "waits" : "paid" };
    const { games, days, atServer } = await this.referrals.progress(userId);
    // No further than the bonus asks: how much somebody plays is theirs to show or to hide.
    return { games: Math.min(games, inviteGames), days: Math.min(days, inviteDaysPlayed), online: atServer, state: "plays" };
  }
}

const DONE: ReadonlySet<Outcome> = new Set<Outcome>(FRIEND_DEEDS);
/** Whether the deed was done; else it was refused, and nothing has changed. */
export const isDone = (outcome: Outcome): outcome is FriendDeedDone => DONE.has(outcome);

const publicly = ({ publicKey, name, avatar }: FriendPerson): social.Person => ({ u: publicKey, name, avatar });

const isThere = (invitation: Referral): invitation is Referral & { readonly person: FriendPerson } => invitation.person !== null;

/**
 * `db` for a claim while the bonus is switched off: all of the claim is written but the row of the ledger that pays.
 * That row is missing then, and whoever pays later finds the claim by it. Not for the bonus of a friend who has played:
 * `referrals` would say that it is paid.
 */
function withoutCoins(db: ScriptRunner): ScriptRunner {
  return { runScript: (script, keep) => db.runScript(leavingOutCoins(script), keep) };
}

function* leavingOutCoins<T>(script: Script<T>): Script<T> {
  let step = script.next();
  while (!step.done) {
    step = script.next("ledger" in step.value ? { ok: true, applied: false, balance: 0 } : yield step.value);
  }
  return step.value;
}
