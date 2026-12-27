/**
 * Who invited a player and whom the player invited, as `GET /admin/players/<id>/invitations` tells it
 * (`AdminInvitationsService.ts` of the server), and the words of it.
 */
import { amount, utc } from "./format";

/** Coins given as gifts, and those of them whose gift is opened: only they are in a purse. */
export interface GivenCoins {
  readonly given: number;
  readonly opened: number;
}

/** The first few of a list, and how many more it has. */
export interface Few {
  readonly first: readonly string[];
  readonly more: number;
}

/** `own`: nobody else here logged in from an address of this account. `unknown`: no address of it is known. */
export type Address = "own" | "unknown" | { readonly ips: Few; readonly withPlayer: boolean; readonly with: Few };

export interface Invitation {
  /** Of the account at the other end; `null` when it is deleted. */
  readonly name: string | null;
  readonly banned: boolean;
  readonly address: Address;
  readonly createdAt: number;
  /** When the invited one had played enough. */
  readonly playedAt: number | null;
  readonly paidAt: number | null;
  /** `null` when the invited one has played enough, or is deleted. */
  readonly progress: { readonly games: number; readonly days: number; readonly online: boolean } | null;
}

/** The invitation the player came by. */
export interface Inviter extends Invitation {
  readonly id: string | null;
  readonly coins: GivenCoins;
}

export interface InvitedFriend extends Invitation {
  readonly id: string;
  /** `null`: not known any more, the account is deleted. */
  readonly friendCoins: GivenCoins | null;
  readonly inviterCoins: GivenCoins;
}

export interface PlayerInvitations {
  /** `null`: the player came by nobody's link. */
  readonly inviter: Inviter | null;
  readonly friends: { readonly total: number; readonly played: number; readonly sharing: number; readonly unknown: number; readonly coins: GivenCoins };
  readonly needed: { readonly games: number; readonly days: number };
  /** One page of the friends. */
  readonly invited: readonly InvitedFriend[];
}

export function coinsText({ given, opened }: GivenCoins): string {
  if (given === 0) return "none";
  if (opened === 0) return `${amount(given)}, not opened yet`;
  return opened === given ? `${amount(given)}, opened` : `${amount(given)}, of that ${amount(opened)} opened`;
}

/** What the inviter got for a friend. Nothing is given for one who is banned; the others wait when too many came at once. */
export function inviterCoinsText({ inviterCoins, playedAt, banned }: InvitedFriend): string {
  if (inviterCoins.given > 0 || playedAt === null) return coinsText(inviterCoins);
  return banned ? "none while the friend is banned" : "none yet, the friend waits for a turn";
}

export function howFarText({ progress, playedAt }: Invitation, needed: PlayerInvitations["needed"]): string {
  if (playedAt !== null) return `Played enough on ${utc(playedAt)}`;
  if (progress === null) return "Did not play enough";
  return `${progress.games} of ${needed.games} games, on ${progress.days} of ${needed.days} days, ${progress.online ? "online too" : "none online yet"}`;
}

const listText = ({ first, more }: Few, between: string): string => [...first, ...(more === 0 ? [] : [`${amount(more)} more`])].join(between);

/** The mark, in the words of the challenge's page; `null`: there is none. */
export function sharedIpText(address: Address): string | null {
  if (typeof address === "string") return null;
  const others = listText(address.with, "; ");
  return `Shared IP ${listText(address.ips, ", ")} with ${[...(address.withPlayer ? ["this player"] : []), ...(others === "" ? [] : [others])].join("; ")}`;
}
