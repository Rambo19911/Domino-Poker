"use client";

import type { FriendLists, Letters, PublicKey, social } from "@domino-poker/shared";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

import { isAmong } from "../../lib/friends/isAmong";
import type { OpenedTalk, ReportedTalk } from "../../lib/letters/openedTalk";
import type { LetterTexts } from "../../lib/letters/texts";
import { useLetters } from "../../lib/letters/useLetters";
import { EmptyPlace } from "../decor/EmptyPlace";
import type { FriendRowWays } from "../friends/FriendList";
import { NotLoaded } from "../friends/NotLoaded";
import { ListPart } from "./ListPart";
import { MetToday } from "./MetToday";
import { TalkPane } from "./TalkPane";
import { ThreadRow } from "./ThreadRow";
import { WhoMayWrite } from "./WhoMayWrite";

/** They come with this part of the window, and are not in the page's first load. */
export { letterTexts } from "../../lib/letters/texts";
export { ReportWindow } from "./ReportWindow";
/** What of them is on a player's card. */
export { TalkOfTwo } from "../../lib/letters/TalkOfTwo";
export { CardLine } from "../profile/CardLine";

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
  readonly onReport: (talk: ReportedTalk) => void;
  /** Opens the rules. */
  readonly onRules: () => void;
}

/** What is shown of it: nothing with whom the player has blocked, also before the server has said so. */
function withoutBlocked(said: Letters | null, opened: OpenedTalk | null, people: FriendLists | null) {
  const isFree = (person: social.Person): boolean => people === null || !isAmong(people.blocked, person);
  const free = (list: readonly social.ThreadRow[]) => list.filter((thread) => isFree(thread.with));
  return {
    /** Null: not known. */
    shown: said && { threads: free(said.threads), requests: free(said.requests), from: said.from },
    talk: opened && isFree(opened.person) ? opened : null
  } as const;
}
type Shown = ReturnType<typeof withoutBlocked>["shown"];

/** The player's talks beside the one that is open; on a phone one after the other. */
export function LettersTab({ opened, onOpen, lists, onReport, onRules, ...rest }: LettersTabProps) {
  const { token, ways } = rest;
  const { said, hasFailed, refresh } = useLetters(token);
  const { shown, talk } = withoutBlocked(said, opened, lists);
  const openOne = talk?.person.u;
  useOpenTalk(talk, onOpen, ways.isPhone ? undefined : shown?.threads[0]);
  const pane = useGivesFocusBack(openOne, ways.isPhone);

  const press = (go: () => void) => (): void => {
    ways.playClick();
    go();
  };
  const open = (person: social.Person, toWrite: boolean) => press(() => onOpen({ person, toWrite }))();
  return (
    <div ref={pane} className="ltPane">
      <TalkList {...rest} shown={shown} hasFailed={hasFailed} openOne={openOne} people={lists} onAgain={press(refresh)} onOpen={open} onRules={onRules} />
      <Beside {...rest} talk={talk} shown={shown} onBack={press(() => onOpen(null))} onGone={() => onOpen(null)} onReport={onReport} />
    </div>
  );
}

/** What stands in the place of the letters when there are none. */
const NoLetters = ({ shown, t }: { readonly shown: Shown; readonly t: LetterTexts }) => (shown?.threads.length === 0 ? <EmptyPlace place="noWords">{t("empty")}</EmptyPlace> : null);

interface TalkListProps extends Pick<LettersTabProps, "token" | "t" | "ways" | "onRules"> {
  readonly shown: Shown;
  /** The last question was not answered. */
  readonly hasFailed: boolean;
  /** With whom the open one is. */
  readonly openOne: PublicKey | undefined;
  /** Whom the player has to do with; null: not known. */
  readonly people: FriendLists | null;
  readonly onAgain: () => void;
  readonly onOpen: (person: social.Person, toWrite: boolean) => void;
}

/** Strangers' requests, the talks, the people of today's tables, and under them the choice who may write. */
function TalkList({ shown, hasFailed, openOne, people, token, t, ways, onAgain, onOpen, onRules }: TalkListProps) {
  const { isPhone } = ways;
  return (
    <section className="ltList" hidden={isPhone && openOne !== undefined} aria-label={t("allLetters")} aria-busy={shown === null && !hasFailed}>
      <div className="friendsRows ltRows">
        {isPhone && shown?.requests.length === 0 ? <NoLetters shown={shown} t={t} /> : null}
        <Talks shown={shown} hasFailed={hasFailed} openOne={openOne} t={t} ways={ways} onAgain={onAgain} onOpen={(person) => onOpen(person, false)} />
        <MetToday token={token} lists={people} t={t} ways={ways} onWrite={(person) => onOpen(person, true)} />
      </div>
      {shown && <WhoMayWrite token={token} from={shown.from} t={t} ways={ways} onRules={onRules} />}
    </section>
  );
}

interface BesideProps extends Pick<LettersTabProps, "token" | "t" | "ways" | "onReport"> {
  readonly talk: OpenedTalk | null;
  readonly shown: Shown;
  readonly onBack: () => void;
  /** It has left the player's list. */
  readonly onGone: () => void;
}

/** The open talk; on a phone nothing without one, for there the list has the whole window. */
function Beside({ talk, shown, ...rest }: BesideProps) {
  if (talk === null) {
    return rest.ways.isPhone ? null : (
      <section className="ltTalk">
        <NoLetters shown={shown} t={rest.t} />
      </section>
    );
  }
  const { person, toWrite } = talk;
  const thread = shown && [...shown.requests, ...shown.threads].find((each) => each.with.u === person.u);
  return <TalkPane key={person.u} person={person} thread={thread ?? undefined} toWrite={toWrite} {...rest} />;
}

interface TalksProps extends Pick<TalkListProps, "shown" | "hasFailed" | "openOne" | "t" | "ways" | "onAgain"> {
  readonly onOpen: (person: social.Person) => void;
}

function Talks({ shown, hasFailed, openOne, t, ways, onAgain, onOpen }: TalksProps) {
  if (shown === null) {
    return hasFailed ? (
      <div className="friendsSaid">
        <NotLoaded said={t("loadFailed")} again={ways.labels.leaderboardRetry} onAgain={onAgain} />
      </div>
    ) : null;
  }
  const rows = (threads: readonly social.ThreadRow[]) => (
    <ul>
      {threads.map((thread) => (
        <ThreadRow key={thread.id} thread={thread} isOpen={thread.with.u === openOne} t={t} ways={ways} onOpen={() => onOpen(thread.with)} />
      ))}
    </ul>
  );
  const { requests, threads } = shown;
  if (requests.length === 0) return threads.length === 0 ? null : rows(threads);
  return (
    <>
      <ListPart title={t("requests")}>{rows(requests)}</ListPart>
      {threads.length === 0 ? null : <ListPart title={t("tab")}>{rows(threads)}</ListPart>}
    </>
  );
}

/** Where there is room for it the first letters of the list are open without a press. Never a request: it would count as read. */
function useOpenTalk(talk: OpenedTalk | null, onOpen: LettersTabProps["onOpen"], thread: social.ThreadRow | undefined): void {
  const first = thread?.with;
  useEffect(() => {
    if (talk === null && first !== undefined) onOpen({ person: first, toWrite: false });
  }, [talk, first, onOpen]);
}

/**
 * On a phone the list comes back with the focus on the talk that was open, or on its tab if that stands in no row. A talk that
 * goes by what was pressed in it takes the focus with it on a computer too.
 */
function useGivesFocusBack(now: PublicKey | undefined, isPhone: boolean) {
  const pane = useRef<HTMLDivElement>(null);
  const before = useRef(now);
  const giveBack = useCallback((u: PublicKey): void => {
    const row = pane.current?.querySelector<HTMLElement>(`[data-with="${u}"]`);
    const tab = pane.current?.closest('[role="dialog"]')?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    (row ?? tab)?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    const [closed, isLost] = [now === undefined ? before.current : undefined, document.activeElement === document.body];
    if (closed !== undefined && (isPhone || isLost)) giveBack(closed);
    before.current = now;
  }, [now, isPhone, giveBack]);
  return pane;
}
