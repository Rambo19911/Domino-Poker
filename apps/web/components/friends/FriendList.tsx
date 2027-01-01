"use client";

import { FRIENDS_CONFIG, type FriendLists, type social } from "@domino-poker/shared";
import { memo, useId, useLayoutEffect, useMemo, useRef } from "react";

import { feeOf, nearestFirst, nearness, tableAt, whereWords } from "../../lib/friends/places";
import type { Asked } from "../../lib/friends/guestAsks";
import type { FriendTexts } from "../../lib/friends/texts";
import { MenuInListContext, useSteadyHand, useSteadyOrder } from "../../lib/friends/useSteadyOrder";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { Table } from "../../lib/shell/useInviteLink";
import { useSocial } from "../../lib/social/useSocial";
import { formatNumber } from "../../lib/text/format";
import { CoinGif } from "../CoinGif";
import { Decor } from "../decor/Decor";
import { AskField } from "./AskField";
import type { AskedDeed } from "./AskFirst";
import { AskRows } from "./AskRows";
import { CallRows } from "./CallRows";
import { JoinButton } from "./JoinButton";
import { MoreMenu } from "./MoreMenu";
import { PersonRow } from "./PersonRow";
import { WriteSign } from "./WriteSign";

/** What a row needs beside its person. The same object while nothing of it changes: a hundred rows are not drawn again for one. */
export interface FriendRowWays {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly words: FriendTexts;
  readonly token: string | null;
  /** The player's own picture. */
  readonly ownAvatar: string | null;
  readonly isPhone: boolean;
  readonly playClick: () => void;
  /** Undefined: the reader has a table to be at. */
  readonly onJoin: ((table: Table) => void) | undefined;
  /** Asks whether that is to be done. */
  readonly askFirst: (deed: AskedDeed, person: social.Person) => void;
  readonly showBlocked: () => void;
  /** The way to the letters with somebody; null: there are no letters. `label`: with the name in it. */
  readonly letters: { readonly label: (name: string) => string; readonly open: (person: social.Person) => void } | null;
}

export interface FriendListProps {
  readonly lists: FriendLists;
  /** What came of an ask that was made on the way here. */
  readonly askedBefore: Asked | null;
  readonly ways: FriendRowWays;
}

/** A field to ask somebody, those who call, who ask and are asked, and the friends themselves: first those one can join. */
export function FriendList({ lists, askedBefore, ways }: FriendListProps) {
  const { words, token, playClick } = ways;
  const { friends, blocked } = lists;
  const { isBusy, hand, onMenu } = useSteadyHand();
  const rows = useRef<HTMLDivElement>(null);
  // The window may be closed by the time of the answer.
  const toTop = (): void => {
    if (rows.current !== null) rows.current.scrollTop = 0;
  };
  const isEmpty = friends.length === 0;
  return (
    <MenuInListContext.Provider value={onMenu}>
      <AskField token={token} lists={lists} words={words} playClick={playClick} before={askedBefore} onAsked={toTop} />
      <div ref={rows} className="friendsRows" {...hand}>
        <CallRows isBusy={isBusy} ways={ways} />
        <AskRows lists={lists} isBusy={isBusy} ways={ways} />
        {isEmpty && blocked.length === 0 ? null : (
          <div className="friendsCount">
            <h3>{words("friendsOf", { have: friends.length, max: FRIENDS_CONFIG.maxFriends })}</h3>
            {blocked.length === 0 ? null : <MoreMenu label={words("more", { name: words("titleFirst") })} items={[{ label: words("blocked"), onPress: ways.showBlocked }]} playClick={playClick} />}
          </div>
        )}
        {isEmpty ? <NoFriends said={words("empty")} /> : <Friends friends={friends} isBusy={isBusy} ways={ways} />}
      </div>
    </MenuInListContext.Provider>
  );
}

/** A chair that waits for somebody. */
function NoFriends({ said }: { readonly said: string }) {
  return (
    <div className="friendsNobody">
      <div>
        <Decor place="noFriends" full={false} />
      </div>
      <p>{said}</p>
    </div>
  );
}

function Friends({ friends, isBusy, ways }: { readonly friends: readonly social.Person[]; readonly isBusy: boolean; readonly ways: FriendRowWays }) {
  const { locale } = ways;
  const canJoin = ways.onJoin !== undefined;
  const near = useSocial((now) => now && friends.map(({ u }) => nearness(now.online.get(u) ?? null, canJoin)).join(""));
  const wanted = useMemo(() => nearestFirst(friends, near === null ? null : [...near].map(Number), locale), [friends, near, locale]);
  const shown = useSteadyOrder(wanted, isBusy);
  const list = useRef<HTMLUListElement>(null);
  const order = shown.map(({ u }) => u).join();
  // The focus stays on its friend wherever the row goes; the keyboard has to see it too.
  useLayoutEffect(() => {
    const now = document.activeElement;
    if (now !== null && list.current?.contains(now) && now.matches(":focus-visible")) now.scrollIntoView({ block: "nearest" });
  }, [order]);
  return (
    <ul ref={list}>
      {shown.map((friend) => (
        <FriendRow key={friend.u} friend={friend} ways={ways} />
      ))}
    </ul>
  );
}

const FriendRow = memo(function FriendRow({ friend, ways }: { readonly friend: social.Person; readonly ways: FriendRowWays }) {
  const { labels, locale, words, isPhone, onJoin } = ways;
  const feeId = useId();
  // Undefined: nothing is known of anybody, which is not the same as "not online".
  const now = useSocial((line) => (line === null ? undefined : (line.online.get(friend.u) ?? null)));
  const more = (
    <>
      {ways.letters === null ? null : <WriteSign label={ways.letters.label(friend.name)} onPress={() => ways.letters?.open(friend)} />}
      {/* On a phone the name needs the room, and the card the row opens has the same. */}
      {isPhone ? null : <FriendMenu friend={friend} ways={ways} />}
    </>
  );
  if (now === undefined) return <PersonRow person={friend} actions={() => more} />;
  const table = onJoin === undefined ? null : tableAt(now);
  const fee = feeOf(now);
  return (
    <PersonRow
      person={friend}
      // A phone has no room for the seats beside the coins, and the coins matter more.
      line={whereWords(now, words, locale, isPhone && fee !== null)}
      after={fee === null ? null : <TableFee id={feeId} name={labels.mpEntryFee} coins={formatNumber(locale, fee)} />}
      presence={{ isHere: now !== null, said: words(now === null ? "offline" : "online") }}
      actions={(nameId) => (
        <>
          {table === null ? null : <JoinButton label={labels.mpJoin} nameId={nameId} feeId={fee === null ? undefined : feeId} onPress={() => onJoin?.(table)} />}
          {more}
        </>
      )}
    />
  );
});

function FriendMenu({ friend, ways: { words, playClick, askFirst } }: { readonly friend: social.Person; readonly ways: FriendRowWays }) {
  const item = (deed: AskedDeed) => ({ label: words(deed), isDanger: deed === "block", onPress: () => askFirst(deed, friend) });
  return <MoreMenu label={words("more", { name: friend.name })} items={[item("remove"), item("block")]} playClick={playClick} />;
}

/** What a seat at the friend's table costs, before anybody has pressed. */
function TableFee({ id, name, coins }: { readonly id: string; readonly name: string; readonly coins: string }) {
  return (
    <b id={id} className="tableFee" role="img" aria-label={`${name}: ${coins}`}>
      <CoinGif />
      {coins}
    </b>
  );
}
