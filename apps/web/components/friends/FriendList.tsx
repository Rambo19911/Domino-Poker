"use client";

import { FRIENDS_CONFIG, type social } from "@domino-poker/shared";
import { memo, useId, useLayoutEffect, useMemo, useRef } from "react";

import { onlineFirst, tableAt, whereWords } from "../../lib/friends/places";
import type { FriendTexts } from "../../lib/friends/texts";
import { useSteadyOrder } from "../../lib/friends/useSteadyOrder";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { Table } from "../../lib/shell/useInviteLink";
import { useSocial } from "../../lib/social/useSocial";
import { Button } from "../ui/Button";
import { PersonRow } from "./PersonRow";

/** What a row needs beside its friend. The same object while nothing of it changes: a hundred rows are not drawn again for one. */
export interface FriendRowWays {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly words: FriendTexts;
  /** Undefined: the reader has a table to be at. */
  readonly onJoin: ((table: Table) => void) | undefined;
}

/** The friends themselves, under how many they are: who is online first. */
export function FriendList({ friends, ways }: { readonly friends: readonly social.Person[]; readonly ways: FriendRowWays }) {
  const { words, locale } = ways;
  const here = useSocial((now) => now && friends.filter(({ u }) => now.online.has(u)).map(({ u }) => u).join());
  const wanted = useMemo(() => onlineFirst(friends, here === null ? null : new Set(here.split(",")), locale), [friends, here, locale]);
  const { shown, hand } = useSteadyOrder(wanted);
  const list = useRef<HTMLUListElement>(null);
  const order = shown.map(({ u }) => u).join();
  // The focus stays on its friend wherever the row goes; the keyboard has to see it too.
  useLayoutEffect(() => {
    const now = document.activeElement;
    if (now !== null && list.current?.contains(now) && now.matches(":focus-visible")) now.scrollIntoView({ block: "nearest" });
  }, [order]);

  if (friends.length === 0) return <p className="friendsSaid">{words("empty")}</p>;
  return (
    <>
      <h3>{words("friendsOf", { have: friends.length, max: FRIENDS_CONFIG.maxFriends })}</h3>
      <ul ref={list} className="friendsRows" {...hand}>
        {shown.map((friend) => (
          <FriendRow key={friend.u} friend={friend} ways={ways} />
        ))}
      </ul>
    </>
  );
}

const FriendRow = memo(function FriendRow({ friend, ways: { labels, locale, words, onJoin } }: { readonly friend: social.Person; readonly ways: FriendRowWays }) {
  // Undefined: nothing is known of anybody, which is not the same as "not online".
  const now = useSocial((line) => (line === null ? undefined : (line.online.get(friend.u) ?? null)));
  if (now === undefined) return <PersonRow person={friend} />;
  const table = onJoin === undefined ? null : tableAt(now);
  return (
    <PersonRow
      person={friend}
      line={whereWords(now, words, locale)}
      isOnline={now !== null}
      actions={(nameId) => (table === null ? null : <JoinButton label={labels.mpJoin} nameId={nameId} onPress={() => onJoin?.(table)} />)}
    />
  );
});

/** It goes when the seat does, and leaves the keyboard on its friend. */
function JoinButton({ label, nameId, onPress }: { readonly label: string; readonly nameId: string; readonly onPress: () => void }) {
  const id = useId();
  useLayoutEffect(() => {
    const button = document.getElementById(id);
    return () => {
      if (button !== null && button === document.activeElement) button.closest("li")?.querySelector<HTMLElement>(".openPlayer")?.focus({ preventScroll: true });
    };
  }, [id]);
  return (
    <Button id={id} aria-labelledby={`${id} ${nameId}`} onClick={onPress}>
      {label}
    </Button>
  );
}
