import Link from "next/link";
import { useState } from "react";

import { shownOf, type Known } from "@/lib/answer";
import { apiPlayerInvitations } from "@/lib/api";
import { amount, playerHref, utc } from "@/lib/format";
import { coinsText, howFarText, inviterCoinsText, sharedIpText, type Address, type InvitedFriend, type Inviter, type PlayerInvitations } from "@/lib/invitations";
import { useAnswer } from "@/lib/useAnswer";

import { Answered } from "../../Answered";
import { Pager } from "../../Pager";
import { PlayerName } from "../../PlayerName";
import { StackTable } from "../../StackTable";

const PAGE_SIZE = 25;

/** What the server said, and the way to turn its page. */
export interface InvitationsSeen {
  readonly known: Known<PlayerInvitations>;
  readonly page: number;
  readonly onPage: (page: number) => void;
}

/** Asked once for the card and the tab: both tell of the same moment. */
export function useInvitations(id: string): InvitationsSeen {
  const [page, onPage] = useState(0);
  const [known] = useAnswer(`${id} ${page}`, () => apiPlayerInvitations(id, PAGE_SIZE, page * PAGE_SIZE));
  return { known, page, onPage };
}

/** The two lines of the player's card: what is wrong is seen without opening anything. */
export function InvitationFacts({ known }: Pick<InvitationsSeen, "known">) {
  const seen = shownOf(known);
  return (
    <>
      <dt>Invited by</dt>
      <dd>{seen ? <InvitedBy inviter={seen.inviter} /> : absent(seen)}</dd>
      <dt>Invited</dt>
      <dd>{seen ? <InvitedInAll friends={seen.friends} /> : absent(seen)}</dd>
    </>
  );
}

/** On the card, where a dash would be read as none. */
export const NOT_KNOWN = "not known";

const absent = (seen: null | undefined): string => (seen === null ? NOT_KNOWN : "…");

function InvitedBy({ inviter }: Pick<PlayerInvitations, "inviter">) {
  if (inviter === null) return "nobody";
  return (
    <>
      <InviterName inviter={inviter} />
      <SharedIp address={inviter.address} />
    </>
  );
}

/** Of an inviter whose account is deleted nothing is left, not even its id. */
function InviterName({ inviter: { id, name } }: { readonly inviter: Inviter }) {
  return id === null || name === null ? "a deleted account" : <Link href={playerHref(id)}>{name}</Link>;
}

function InvitedInAll({ friends: { total, played, sharing } }: Pick<PlayerInvitations, "friends">) {
  if (total === 0) return "nobody";
  return (
    <>
      {`${amount(total)}, ${amount(played)} played enough`}
      {sharing === 0 ? null : <div className="flag">{`${amount(sharing)} of ${amount(total)} share an IP`}</div>}
    </>
  );
}

function SharedIp({ address }: { readonly address: Address }) {
  const text = sharedIpText(address);
  return text === null ? null : <div className="flag breaks">{text}</div>;
}

export function InvitationsTab({ known, page, onPage }: InvitationsSeen) {
  return (
    <section>
      <Answered known={known}>{(seen) => <Invited {...seen} />}</Answered>
      <Pager page={page} hasNext={known.view !== undefined && (page + 1) * PAGE_SIZE < known.view.friends.total} onPage={onPage} />
    </section>
  );
}

function Invited({ inviter, friends, needed, invited }: PlayerInvitations) {
  return (
    <>
      <h2>Invited by</h2>
      {inviter === null ? <p className="muted">Nobody: the player came without a friend’s link.</p> : <InviterPart inviter={inviter} needed={needed} />}
      <h2>{`Invited friends (${amount(friends.total)})`}</h2>
      {friends.total === 0 ? <p className="muted">None.</p> : <FriendsPart friends={friends} others={inviter === null ? "this player" : "this player, the inviter"} />}
      {invited.length === 0 ? null : <FriendsTable invited={invited} needed={needed} />}
    </>
  );
}

function InviterPart({ inviter, needed }: { readonly inviter: Inviter; readonly needed: PlayerInvitations["needed"] }) {
  return (
    <dl className="kv invitedBy">
      <dt>Player</dt>
      <dd>
        <InviterName inviter={inviter} />
        <SharedIp address={inviter.address} />
      </dd>
      <dt>Came (UTC)</dt>
      <dd>{utc(inviter.createdAt)}</dd>
      <dt>How far</dt>
      <dd>{howFarText(inviter, needed)}</dd>
      <dt>Coins for it</dt>
      <dd>{coinsText(inviter.coins)}</dd>
    </dl>
  );
}

/** `others`: whom a friend is compared with, beside the other friends. */
function FriendsPart({ friends: { total, played, sharing, unknown, coins }, others }: Pick<PlayerInvitations, "friends"> & { readonly others: string }) {
  return (
    <>
      <p className="muted">{`${amount(played)} of ${amount(total)} played enough · coins to this player: ${coinsText(coins)}`}</p>
      {sharing === 0 ? null : (
        <p className="flag">{`${amount(sharing)} of ${amount(total)} share an address with ${others} or another friend. A flag only: nothing is done about it automatically.`}</p>
      )}
      {unknown === 0 ? null : <p className="muted small">{`No address is known of ${amount(unknown)}: they registered before it was written down, and have not logged in since.`}</p>}
    </>
  );
}

function FriendsTable({ invited, needed }: Pick<PlayerInvitations, "invited" | "needed">) {
  return (
    <StackTable
      columns={[
        { label: "Friend", cell: (friend) => <FriendName friend={friend} /> },
        { label: "Came (UTC)", cell: ({ createdAt }) => utc(createdAt) },
        { label: "How far", cell: (friend) => howFarText(friend, needed) },
        { label: "Coins", cell: (friend) => <FriendCoins friend={friend} /> },
        { label: "Flag", cell: ({ name, address }) => (address === "unknown" && name !== null ? <span className="muted">No address known</span> : <SharedIp address={address} />) }
      ]}
      rows={invited}
      keyOf={({ id }) => id}
    />
  );
}

function FriendName({ friend: { id, name, banned } }: { readonly friend: InvitedFriend }) {
  return (
    <span>
      <PlayerName id={id} name={name ?? undefined} />
      {name === null ? <div className="muted small">deleted</div> : null}
      {banned ? <div className="badge">Banned</div> : null}
    </span>
  );
}

function FriendCoins({ friend }: { readonly friend: InvitedFriend }) {
  return (
    <div>
      <div>{`To this player: ${inviterCoinsText(friend)}`}</div>
      <div className="muted">{`To the friend: ${friend.friendCoins === null ? "not known any more" : coinsText(friend.friendCoins)}`}</div>
    </div>
  );
}
