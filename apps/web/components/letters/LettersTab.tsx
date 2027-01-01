"use client";

import type { FriendLists, Letters, PublicKey, social } from "@domino-poker/shared";
import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

import { isAmong } from "../../lib/friends/isAmong";
import type { OpenedTalk } from "../../lib/letters/openedTalk";
import type { LetterTexts } from "../../lib/letters/texts";
import { useLetters } from "../../lib/letters/useLetters";
import { useSocialNews } from "../../lib/social/useSocial";
import { EmptyPlace } from "../decor/EmptyPlace";
import type { FriendRowWays } from "../friends/FriendList";
import { NotLoaded } from "../friends/NotLoaded";
import { MetToday } from "./MetToday";
import { TalkPane } from "./TalkPane";
import { ThreadRow } from "./ThreadRow";

/** They come with this part of the window, and are not in the page's first load. */
export { letterTexts } from "../../lib/letters/texts";

export interface LettersTabProps {
  readonly token: string;
  /** Null: none is open, or not yet. */
  readonly opened: OpenedTalk | null;
  /** Must stay the same function. */
  readonly onOpen: (talk: OpenedTalk | null) => void;
  /** Whom the player has to do with; null: not known. */
  readonly lists: FriendLists | null;
  readonly t: LetterTexts;
  readonly ways: FriendRowWays;
}

/** What is shown of it: nothing with whom the player has blocked, also before the server has said so. */
function withoutBlocked(said: Letters | null, opened: OpenedTalk | null, lists: FriendLists | null) {
  const isFree = (person: social.Person): boolean => lists === null || !isAmong(lists.blocked, person);
  return {
    /** Null: not known. */
    threads: said && said.threads.filter((thread) => isFree(thread.with)),
    talk: opened && isFree(opened.person) ? opened : null
  } as const;
}

/** The player's talks beside the one that is open; on a phone one after the other. Under the talks stand the people of today's tables. */
export function LettersTab({ token, opened, onOpen, lists, t, ways }: LettersTabProps) {
  const { isPhone, playClick } = ways;
  const { said, hasFailed, refresh } = useLetters(token);
  const { threads, talk } = withoutBlocked(said, opened, lists);
  useOpenTalk(talk, onOpen, isPhone ? null : threads);
  const pane = useGivesFocusBack(talk?.person.u, isPhone);

  const press = (go: () => void) => (): void => {
    playClick();
    go();
  };
  const open = (person: social.Person, toWrite: boolean) => press(() => onOpen({ person, toWrite }))();
  const empty = threads?.length === 0 ? <EmptyPlace place="noWords">{t("empty")}</EmptyPlace> : null;
  return (
    <div ref={pane} className="ltPane">
      <section className="ltList" hidden={isPhone && talk !== null} aria-label={t("allLetters")} aria-busy={threads === null && !hasFailed}>
        <div className="friendsRows ltRows">
          {isPhone ? empty : null}
          <Talks threads={threads} hasFailed={hasFailed} openOne={talk?.person.u} t={t} ways={ways} onAgain={press(refresh)} onOpen={(person) => open(person, false)} />
          <MetToday token={token} lists={lists} t={t} ways={ways} onWrite={(person) => open(person, true)} />
        </div>
      </section>
      <Beside talk={talk} empty={empty} token={token} t={t} ways={ways} onBack={press(() => onOpen(null))} />
    </div>
  );
}

interface BesideProps extends Pick<LettersTabProps, "token" | "t" | "ways"> {
  readonly talk: OpenedTalk | null;
  /** What stands there when nobody has written yet. */
  readonly empty: ReactNode;
  readonly onBack: () => void;
}

/** The open talk; on a phone nothing without one, for there the list has the whole window. */
function Beside({ talk, empty, token, t, ways, onBack }: BesideProps) {
  if (talk === null) return ways.isPhone ? null : <section className="ltTalk">{empty}</section>;
  return <TalkPane key={talk.person.u} token={token} person={talk.person} toWrite={talk.toWrite} t={t} ways={ways} onBack={onBack} />;
}

interface TalksProps {
  /** Null: not known. */
  readonly threads: readonly social.ThreadRow[] | null;
  /** The last question was not answered. */
  readonly hasFailed: boolean;
  /** With whom the open one is. */
  readonly openOne: PublicKey | undefined;
  readonly t: LetterTexts;
  readonly ways: FriendRowWays;
  readonly onAgain: () => void;
  readonly onOpen: (person: social.Person) => void;
}

function Talks({ threads, hasFailed, openOne, t, ways, onAgain, onOpen }: TalksProps) {
  if (threads === null) {
    return hasFailed ? (
      <div className="friendsSaid">
        <NotLoaded said={t("loadFailed")} again={ways.labels.leaderboardRetry} onAgain={onAgain} />
      </div>
    ) : null;
  }
  if (threads.length === 0) return null;
  return (
    <ul>
      {threads.map((thread) => (
        <ThreadRow key={thread.id} thread={thread} isOpen={thread.with.u === openOne} t={t} ways={ways} onOpen={() => onOpen(thread.with)} />
      ))}
    </ul>
  );
}

/** Which talk is open changes by itself too: one that is gone is closed, and where there is room for it the first of the list is opened. `threads`: null where there is none, or while they are not known. */
function useOpenTalk(talk: OpenedTalk | null, onOpen: LettersTabProps["onOpen"], threads: readonly social.ThreadRow[] | null): void {
  const first = threads?.[0]?.with;
  useSocialNews((message) => {
    if (message.type === "SOCIAL_THREAD" && message.thread.state === "gone" && message.thread.with.u === talk?.person.u) onOpen(null);
  });
  useEffect(() => {
    if (talk === null && first !== undefined) onOpen({ person: first, toWrite: false });
  }, [talk, first, onOpen]);
}

/** On a phone the list comes back with the focus on the talk that was open, or on its tab if that stands in no row. */
function useGivesFocusBack(now: PublicKey | undefined, isPhone: boolean) {
  const pane = useRef<HTMLDivElement>(null);
  const before = useRef(now);
  const giveBack = useCallback((u: PublicKey): void => {
    const row = pane.current?.querySelector<HTMLElement>(`[data-with="${u}"]`);
    const tab = pane.current?.closest('[role="dialog"]')?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    (row ?? tab)?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    if (isPhone && now === undefined && before.current !== undefined) giveBack(before.current);
    before.current = now;
  }, [now, isPhone, giveBack]);
  return pane;
}
