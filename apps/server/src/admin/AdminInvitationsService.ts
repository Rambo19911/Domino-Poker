import { FRIENDS_CONFIG, sharedAddresses, type LoginAddress, type SharedAddress } from "@domino-poker/shared";

import { ReferralService } from "../friends/ReferralService.js";
import type { FinishedGamesStore } from "../storage/finishedGames.js";
import { ReferralStore } from "../storage/ReferralStore.js";
import type { ScriptRunner } from "../storage/script.js";
import { coinsGiven, invitationsOf, NO_COINS, type GivenCoins, type InvitationRow } from "./invitationRows.js";

/** The first few of a list, and how many more it has. */
export interface Few {
  readonly first: readonly string[];
  readonly more: number;
}

/**
 * Whether the account logged in from an address the player, the player's inviter or another invited friend did.
 * `own`: from none of theirs. `unknown`: no address of it is known, so nothing can be said.
 */
export type AddressView = "own" | "unknown" | { readonly ips: Few; readonly withPlayer: boolean; /** The names of the others. */ readonly with: Few };

/** An invitation, and the account at its other end. */
interface InvitationView {
  /** Null when that account is deleted. */
  readonly name: string | null;
  readonly banned: boolean;
  readonly address: AddressView;
  readonly createdAt: number;
  /** When the invited one had played enough. */
  readonly playedAt: number | null;
  /** When the inviter's coins for it were given. Null beside a `playedAt`: they wait. */
  readonly paidAt: number | null;
  /** Null when the invited one has played enough, or is deleted. */
  readonly progress: { readonly games: number; readonly days: number; readonly online: boolean } | null;
}

export interface InviterView extends InvitationView {
  /** Null when the account is deleted. */
  readonly id: string | null;
  /** What the player got as the invited friend. */
  readonly coins: GivenCoins;
}

export interface InvitedView extends InvitationView {
  readonly id: string;
  /** What the friend got for coming and for playing. Null when the account is deleted: its gifts went with it. */
  readonly friendCoins: GivenCoins | null;
  /** What the player got for this friend. */
  readonly inviterCoins: GivenCoins;
}

export interface PlayerInvitations {
  /** Null: the player came by nobody's link. */
  readonly inviter: InviterView | null;
  /** All invited friends together. */
  readonly friends: {
    readonly total: number;
    readonly played: number;
    /** So many share an address. */
    readonly sharing: number;
    /** Of so many no address is known, though the account is there. */
    readonly unknown: number;
    readonly coins: GivenCoins;
  };
  /** What a friend has to play before the coins for it are given. */
  readonly needed: { readonly games: number; readonly days: number };
  /** A page of the friends: those who share an address first, then who came last. */
  readonly invited: readonly InvitedView[];
}

export interface AdminInvitationsOptions {
  readonly db: ScriptRunner;
  readonly games: FinishedGamesStore;
  readonly clock: () => number;
}

/** So many addresses and names stand at a mark: of a heap of made-up accounts each shares with all the others. */
const NAMED = 3;

/** Who invited a player, whom the player invited, and what came of it. Only reads. */
export class AdminInvitationsService {
  private readonly referrals: ReferralService;

  constructor(private readonly options: AdminInvitationsOptions) {
    const { db, games, clock } = options;
    this.referrals = new ReferralService({ store: new ReferralStore(db), games, clock });
  }

  async of(playerId: string, limit: number, offset: number): Promise<PlayerInvitations> {
    const { db, clock } = this.options;
    const { inviter, friends, logins, bonuses } = await db.runScript(invitationsOf(playerId, clock()), () => true);
    const addressOf = addressViews(playerId, [...(inviter === null ? [] : [inviter]), ...friends], logins);
    const marked = friends.map((friend) => ({ ...friend, address: addressOf(friend) }));
    const isSharing = ({ address }: { readonly address: AddressView }): boolean => typeof address === "object";
    const page = [...marked.filter(isSharing), ...marked.filter((friend) => !isSharing(friend))].slice(offset, offset + limit);
    const given = await db.runScript(coinsGiven(page.map(({ invitedId }) => invitedId)), () => true);

    const invited: InvitedView[] = [];
    // One after another: the games of each are counted, and the tables need the database too.
    for (const friend of page) {
      invited.push({
        ...(await this.view(friend, friend.address)),
        id: friend.invitedId,
        friendCoins: friend.name === null ? null : (given.get(friend.invitedId) ?? NO_COINS),
        inviterCoins: bonuses.forFriend(friend.invitedId)
      });
    }
    return {
      inviter: inviter && { ...(await this.view(inviter, addressOf(inviter))), id: inviter.personId, coins: bonuses.asInvited },
      friends: {
        total: friends.length,
        played: friends.filter(({ playedAt }) => playedAt !== null).length,
        sharing: marked.filter(isSharing).length,
        unknown: marked.filter(({ name, address }) => name !== null && address === "unknown").length,
        coins: bonuses.asInviter
      },
      needed: { games: FRIENDS_CONFIG.inviteGames, days: FRIENDS_CONFIG.inviteDaysPlayed },
      invited
    };
  }

  private async view(invitation: InvitationRow, address: AddressView): Promise<InvitationView> {
    const { name, banned, createdAt, playedAt, paidAt } = invitation;
    return { name, banned, address, createdAt, playedAt, paidAt, progress: await this.progressOf(invitation) };
  }

  private async progressOf({ invitedId, invitedIsThere, playedAt }: InvitationRow): Promise<InvitationView["progress"]> {
    if (playedAt !== null || !invitedIsThere) return null;
    const { games, days, atServer } = await this.referrals.progress(invitedId);
    // No further than the bonus asks: "12 of 5" says less than "5 of 5".
    return { games: Math.min(games, FRIENDS_CONFIG.inviteGames), days: Math.min(days, FRIENDS_CONFIG.inviteDaysPlayed), online: atServer };
  }
}

/** How each of the `others` stands to the player and to the rest of them, by where they logged in from. */
function addressViews(playerId: string, others: readonly InvitationRow[], logins: readonly LoginAddress[]): (one: InvitationRow) => AddressView {
  const sharedBy = sharedAddresses(logins);
  const known = new Set(logins.map(({ userId }) => userId));
  const names = new Map(others.map(({ personId, name }) => [personId, name]));
  const viewOf = ({ ips, with: others }: SharedAddress): AddressView => ({
    ips: few(ips),
    withPlayer: others.includes(playerId),
    with: few(others.flatMap((id) => names.get(id) ?? []).sort())
  });
  return ({ personId }) => {
    if (personId === null || !known.has(personId)) return "unknown";
    const shared = sharedBy(personId);
    return shared === undefined ? "own" : viewOf(shared);
  };
}

const few = (all: readonly string[]): Few => ({ first: all.slice(0, NAMED), more: Math.max(0, all.length - NAMED) });
