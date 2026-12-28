"use client";

import type { social } from "@domino-poker/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { effectsAllowed } from "../../lib/effects/motion";
import { saidOf, type Outcome } from "../../lib/friends/deeds";
import type { FriendTexts } from "../../lib/friends/texts";
import type { FriendLink, Inviter, LinkWord } from "../../lib/friends/useFriendLink";
import { useFriendWords } from "../../lib/friends/useFriendWords";
import type { AppStrings, Locale } from "../../lib/i18n";
import { useSocial } from "../../lib/social/useSocial";
import { formatNumber } from "../../lib/text/format";
import { Dialog } from "../Dialog";
import { PlayerAvatar } from "../PlayerAvatar";
import { Button } from "../ui/Button";
import { Presence } from "../usePresence";
import { MetFaces } from "./MetFaces";

/** The gift the server lays ready for whoever comes by a link: it waits, and its coins are nobody's before it is opened. */
const giftWords = (words: FriendTexts, locale: Locale, coins: number): string => words("welcomeCoins", { coins: formatNumber(locale, coins) });

/** Over the fields to register, in every window to sign in: whom the guest came to, and what waits for them. Undefined: they came by nobody's link. */
export function useLinkReason(guestOf: Inviter | null, locale: Locale): ReactNode {
  const words = useFriendWords(guestOf !== null, locale);
  if (guestOf === null || words === null) return undefined;
  const { person, coins } = guestOf;
  return (
    <span className="linkReason">
      <PlayerAvatar place="cup" src={avatarUrl(person.avatar)} loadout={undefined} listSize={56} />
      <span>
        <b>{words("reasonFriendLink", { name: person.name })}</b>
        {coins === null ? null : <span>{giftWords(words, locale, coins)}</span>}
      </span>
    </span>
  );
}

export interface LinkWindowsProps {
  readonly link: FriendLink;
  /** Nothing else is over the screen, and no game goes on: only then is anything asked or told. */
  readonly isCalm: boolean;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly playClick: () => void;
  /** Opens the window to register, with the reason in it (`useLinkReason`). */
  readonly onAskGuest: () => void;
}

/** What a friend's link comes to, wherever the player is at rest: a window for each word of it, and the one time a guest is asked for an account. */
export function LinkWindows({ link, isCalm, labels, locale, playClick, onAskGuest }: LinkWindowsProps) {
  const { shouldAsk, noteAsked, word } = link;
  const words = useFriendWords(true, locale);
  const canSpeak = isCalm && words !== null;
  useEffect(() => {
    if (!canSpeak || !shouldAsk()) return;
    noteAsked();
    onAskGuest();
  });
  const close = (): void => {
    playClick();
    link.done();
  };
  const isShown = useAfterCalls(canSpeak && word !== null);
  const shown = isShown && words !== null && word !== null ? { word, words } : null;
  return <Presence open={shown !== null}>{shown === null ? null : <WordWindow key={shown.word.is} {...shown} {...{ link, labels, locale, playClick, close }} />}</Presence>;
}

/** Whether a window that `wants` to be there is: a friend's call has half a minute, and it waits. Once open it does not go from under a press. */
function useAfterCalls(wants: boolean): boolean {
  const isCalled = useSocial((now) => now?.calls.some(({ isNew }) => isNew) ?? false);
  const wasShown = useRef(false);
  const isShown = wants && (wasShown.current || !isCalled);
  useEffect(() => {
    wasShown.current = isShown;
  });
  return isShown;
}

interface WordWindowProps extends Pick<LinkWindowsProps, "link" | "labels" | "locale" | "playClick"> {
  readonly word: LinkWord;
  readonly words: FriendTexts;
  readonly close: () => void;
}

function WordWindow({ word, ...rest }: WordWindowProps) {
  const { words, labels, close } = rest;
  if (word.is === "ask") return <AskFriend person={word.person} {...rest} />;
  if (word.is === "met") return <MetWindow inviter={word} {...rest} />;
  return <Told labels={labels} close={close}>{words(word.is === "own" ? "linkOwn" : "linkGone")}</Told>;
}

/** One sentence, read and closed. */
function Told({ picture, labels, close, children }: { readonly picture?: ReactNode; readonly labels: AppStrings; readonly close: () => void; readonly children: ReactNode }) {
  return (
    <Dialog ariaLabelledBy="friend-link-title" className="alertDialog linkDialog" onEscape={close}>
      {picture}
      <h2 id="friend-link-title">{children}</h2>
      <div className="dialogActions">
        <Button onClick={close}>{labels.ok}</Button>
      </div>
    </Dialog>
  );
}

/** What another try may mend: the question stays. */
const TRY_AGAIN: ReadonlySet<Outcome> = new Set<Outcome>(["noConnection", "failed", "tooFast"]);

/** Whoever has an account is asked: opening a link is not yet a wish to be friends. */
function AskFriend({ person, link: { sayYes }, words, labels, playClick, close }: { readonly person: social.Person } & Omit<WordWindowProps, "word">) {
  const [{ isBusy, outcome }, setNow] = useState<{ readonly isBusy: boolean; readonly outcome: Outcome | null }>({ isBusy: false, outcome: null });
  const picture = <PlayerAvatar place="cup" src={avatarUrl(person.avatar)} loadout={undefined} listSize={84} />;
  const said = outcome && saidOf(outcome, person.name, words);
  if (outcome !== null && !TRY_AGAIN.has(outcome)) return <Told {...{ picture, labels, close }}>{said}</Told>;
  const yes = async (): Promise<void> => {
    if (isBusy) return;
    playClick();
    setNow({ isBusy: true, outcome: null });
    setNow({ isBusy: false, outcome: await sayYes() });
  };
  return (
    <Dialog ariaLabelledBy="friend-link-title" className="alertDialog linkDialog" onEscape={close}>
      {picture}
      <h2 id="friend-link-title">{words("addAsk", { name: person.name })}</h2>
      {said === null ? null : <p role="alert">{said}</p>}
      <div className="dialogActions">
        <Button variant="secondary" onClick={close}>{labels.cancel}</Button>
        <Button aria-busy={isBusy || undefined} onClick={() => void yes()}>{words("add")}</Button>
      </div>
    </Dialog>
  );
}

/** The moment two become friends by a link, as the list of friends has it, but large. */
function MetWindow({ inviter: { person, coins }, link: { ownAvatar }, words, labels, locale, close }: { readonly inviter: Inviter } & Omit<WordWindowProps, "word">) {
  const [moves] = useState(effectsAllowed);
  return (
    <Dialog ariaLabelledBy="friend-link-title" className="alertDialog linkDialog" onEscape={close}>
      <div className="metMoment" data-moves={moves || undefined}>
        <MetFaces person={person} ownAvatar={ownAvatar} size={84} />
      </div>
      <h2 id="friend-link-title">{words("nowFriends", { name: person.name })}</h2>
      {coins === null ? null : <p>{giftWords(words, locale, coins)}</p>}
      <div className="dialogActions">
        <Button onClick={close}>{labels.ok}</Button>
      </div>
    </Dialog>
  );
}
