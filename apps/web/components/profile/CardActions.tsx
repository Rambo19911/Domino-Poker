"use client";

import type { PublicKey, social } from "@domino-poker/shared";
import { useId, useState, type ReactNode } from "react";

import { cardOffer, type CardOffer } from "../../lib/friends/cardOffer";
import { saidOf, type Deed } from "../../lib/friends/deeds";
import { keyboardStays, useLeavesFocus } from "../../lib/friends/focus";
import type { FriendTexts } from "../../lib/friends/texts";
import { useDeed } from "../../lib/friends/useDeed";
import { useFriendLists } from "../../lib/friends/useFriendLists";
import { useFriendWords } from "../../lib/friends/useFriendWords";
import { useSteadyHand, useSteadyLists } from "../../lib/friends/useSteadyOrder";
import { useViewer, type Viewer } from "../../lib/friends/viewer";
import type { AppStrings, Locale } from "../../lib/i18n";
import { AskFirst, type AskedDeed } from "../friends/AskFirst";
import { MoreMenu } from "../friends/MoreMenu";
import { OwnLinkWindow, ownShared } from "../friends/OwnLink";
import { Sign } from "../friends/YesNo";
import { ShareSign } from "../share/ShareButton";
import { useShare } from "../share/useShare";
import type { Shared } from "../share/ways";
import { Button, type ButtonVariant } from "../ui/Button";
import { Presence } from "../usePresence";

export interface CardActionsProps {
  readonly labels: AppStrings;
  readonly locale: Locale;
  /** Whose card it is. */
  readonly person: social.Person;
  /** The element with their name. */
  readonly nameId: string;
  /** Of the account that looks at its own card from its profile; undefined anywhere else. */
  readonly ownToken: string | undefined;
  /** The table's own actions stand over these, and are the first. */
  readonly isAtTable: boolean;
  readonly playClick: () => void;
}

/**
 * What a player can do about another one from their card, wherever it opens: ask, answer, remove, block. On their own card
 * it is the own link. `part`: the foot of the card, one line that is kept from the first moment. `window`: what is asked or
 * opened over the card; it goes beside its dialog, not into it. Nothing is asked of the server before there is a card.
 */
export function useCardActions({ labels, locale, person, nameId, ownToken, isAtTable, playClick }: CardActionsProps): { readonly part: ReactNode; readonly window: ReactNode } {
  const { token, key } = useWhoLooks(person.u, ownToken);
  const words = useFriendWords(token !== null, locale);
  const deed = useDeed(token, person);
  const [asked, setAsked] = useState<AskedDeed | null>(null);
  const { lists, hasFailed } = useFriendLists(token);
  const { isBusy, hand } = useSteadyHand();
  // What the player does themselves is seen at once.
  const offer = cardOffer(key, person.u, useSteadyLists(lists, isBusy && !deed.isBusy && asked === null));
  const { share, isOpen, close } = useShare();

  if (offer.is === "nothing") return { part: null, window: null };
  if (words === null) return { part: <div className="cardActions" />, window: null };
  const variant = variantBeside(isAtTable);
  if (offer.is === "ownLink")
    return {
      part: <GiveOwnLink code={offer.code} variant={variant} words={words} playClick={playClick} onShare={share} />,
      window: <OwnLinkWindow isOpen={isOpen} code={offer.code} audio={{ play: playClick }} labels={labels} words={words} onClose={close} />
    };
  return {
    part: (
      <>
        <div className="cardActions" {...hand}>
          {offer.is === "between" ? (
            <Between offer={offer} name={person.name} nameId={nameId} deed={deed} variant={variant} labels={labels} words={words} playClick={playClick} onAsk={setAsked} />
          ) : (
            <p>{hasFailed && words("loadFailed")}</p>
          )}
        </div>
        <Problem offer={offer} deed={deed} name={person.name} words={words} />
      </>
    ),
    window: (
      <Presence open={asked !== null}>
        {asked && <AskFirst deed={asked} person={person} token={token} labels={labels} words={words} playClick={playClick} onClose={() => setAsked(null)} />}
      </Presence>
    )
  };
}

/** A window has one button that is the first. */
const variantBeside = (isAtTable: boolean): ButtonVariant => (isAtTable ? "secondary" : "primary");

const NOBODY = { token: null, key: null } as const;

/** The account that looks at the card of `key`; nulls: a guest, or not known yet. */
function useWhoLooks(key: PublicKey, ownToken: string | undefined): Viewer | typeof NOBODY {
  const viewer = useViewer();
  return ownToken === undefined ? (viewer ?? NOBODY) : { token: ownToken, key };
}

/** On one's own card. Its place is kept while the code is not known. */
function GiveOwnLink({ code, variant, words, playClick, onShare }: Pick<CardActionsProps, "playClick"> & {
  readonly code: string | null;
  readonly variant: ButtonVariant;
  readonly words: FriendTexts;
  readonly onShare: (shared: Shared) => void;
}) {
  const press = (): void => {
    playClick();
    onShare(ownShared(code, words));
  };
  return (
    <div className="cardActions" inert={code === null}>
      <Button className="shareButton" variant={variant} onClick={press}>
        <ShareSign />
        {words("shareOwn")}
      </Button>
    </div>
  );
}

type Offered = Extract<CardOffer, { readonly is: "between" }>;
type Doing = ReturnType<typeof useDeed>;

/** What is between the two, what one press does about it, and under three dots what is asked about first. */
function Between({ offer: { says, deeds, more }, name, nameId, deed: { send, isBusy }, variant, labels, words, playClick, onAsk }: Pick<CardActionsProps, "nameId" | "labels" | "playClick"> & {
  readonly offer: Offered;
  readonly name: string;
  readonly deed: Doing;
  readonly variant: ButtonVariant;
  readonly words: FriendTexts;
  readonly onAsk: (deed: AskedDeed) => void;
}) {
  const press = (deed: Deed) => (): void => {
    playClick();
    void send(deed);
  };
  const drawn: Readonly<Record<Exclude<Deed, "block">, ReactNode>> = {
    ask: <DeedButton key="ask" variant={variant} label={words("add")} isBusy={isBusy} onPress={press("ask")} />,
    unblock: <DeedButton key="unblock" variant="secondary" label={words("unblock")} isBusy={isBusy} onPress={press("unblock")} />,
    remove: <Sign key="remove" is="no" label={labels.cancel} nameId={nameId} isBusy={isBusy} onPress={press("remove")} />,
    decline: <Sign key="decline" is="no" label={words("decline")} nameId={nameId} isBusy={isBusy} onPress={press("decline")} />,
    accept: <Sign key="accept" is="yes" label={words("accept")} nameId={nameId} isBusy={isBusy} onPress={press("accept")} />
  };
  return (
    <>
      <p role="status">{says && words(says, { name })}</p>
      {deeds.map((each) => drawn[each])}
      {more.length === 0 ? null : (
        <MoreMenu label={words("more", { name })} items={more.map((each) => ({ label: words(each), isDanger: each === "block", onPress: () => onAsk(each) }))} playClick={playClick} />
      )}
    </>
  );
}

/** It goes when it is done, and leaves the keyboard on the card. */
function DeedButton({ variant, label, isBusy, onPress }: { readonly variant: ButtonVariant; readonly label: string; readonly isBusy: boolean; readonly onPress: () => void }) {
  const id = useId();
  useLeavesFocus(id, keyboardStays);
  return (
    <Button id={id} variant={variant} aria-busy={isBusy || undefined} onClick={onPress}>
      {label}
    </Button>
  );
}

/** Why the last press came to nothing, while the same can still be pressed: else the card shows by itself what came of it. */
function Problem({ offer, deed: { deed, problem }, name, words }: { readonly offer: CardOffer; readonly deed: Doing; readonly name: string; readonly words: FriendTexts }) {
  const isOffered = offer.is === "between" && offer.deeds.some((each) => each === deed);
  const said = isOffered && problem !== null ? saidOf(problem, name, words) : null;
  return said === null ? null : <p className="cardProblem" role="alert">{said}</p>;
}
