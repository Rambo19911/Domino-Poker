"use client";

import { useState, type ReactNode } from "react";

import { hasNeverSignedIn } from "../../lib/auth/useAuthUser";
import type { FriendTexts } from "../../lib/friends/texts";
import { NO_LINK, type FriendLink } from "../../lib/friends/useFriendLink";
import { useFriendWords } from "../../lib/friends/useFriendWords";
import type { AppStrings, Locale } from "../../lib/i18n";
import { useGiftInLobby } from "../../lib/parcels/useGiftInLobby";
import type { InviteWord } from "../../lib/shell/useInviteLink";
import { updateTexts } from "../../lib/update/texts";
import { useUpdateState } from "../../lib/update/UpdateContext";
import { Dialog } from "../Dialog";
import { Button } from "../ui/Button";
import { Presence } from "../usePresence";

/** What the player hears of the table they came for, in any game: why they do not sit at it, and where to play instead. */
export function InviteWindows({
  what,
  title,
  fee,
  purse,
  token,
  friendLink = NO_LINK,
  isOnTheWay,
  labels: t,
  playClick,
  signIn,
  onStay,
  onRooms,
  onLobby,
  onPlayBots
}: {
  /** Null: nothing. */
  readonly what: InviteWord | null;
  /** The game the table is of. */
  readonly title: string;
  /** What a seat at it costs, as far as the player sees it. */
  readonly fee: number;
  /** The coins the player has. */
  readonly purse: number;
  /** The account that plays; null: a guest. */
  readonly token: string | null;
  /** The friend's link the player came by. */
  readonly friendLink?: Pick<FriendLink, "guestOf" | "isClaiming">;
  readonly isOnTheWay: boolean;
  readonly labels: AppStrings;
  readonly playClick: () => void;
  /** The window to sign in, where a guest is told of a fee. Without a tab it is on Log in. */
  readonly signIn?: (onClose: () => void, initialTab?: "register") => ReactNode;
  readonly onStay: () => void;
  readonly onRooms: () => void;
  readonly onLobby: () => void;
  /** Clicks by itself, as every start of a game does. */
  readonly onPlayBots: () => void;
}) {
  const { locale } = useUpdateState();
  const words = useFriendWords(isOnTheWay, locale);
  const [isSignInOpen, setIsSignInOpen] = useState(false);
  const press = (go: () => void) => () => {
    playClick();
    go();
  };
  const { why, gift } = useWhy(what, token, friendLink.isClaiming);
  const isNew = friendLink.guestOf !== null || hasNeverSignedIn();
  const go = { rooms: press(onRooms), bots: onPlayBots, lobby: press(onLobby), signIn: press(() => setIsSignInOpen(true)) };
  return (
    <>
      <OtherTableWindow isOpen={what === "other"} labels={t} onClose={press(onStay)} />
      <Presence open={why !== null && words !== null && !isSignInOpen}>
        {why === null || words === null ? null : <NoSeatWindow why={why} title={title} fee={fee} purse={purse} gift={gift} words={words} locale={locale} signInLabel={isNew ? t.register : t.logIn} go={go} />}
      </Presence>
      <Presence open={isSignInOpen}>{signIn?.(() => setIsSignInOpen(false), isNew ? "register" : undefined)}</Presence>
    </>
  );
}

type NoSeat = Exclude<InviteWord, "other">;

/** Why there is no seat, and the coins that wait in the lobby for who has too few. That is told once both are known: the window's main button would else change under the hand. */
function useWhy(what: InviteWord | null, token: string | null, isClaiming: boolean): { readonly why: NoSeat | null; readonly gift: number | null } {
  const isTooDear = what === "tooDear";
  const gift = useGiftInLobby(token, isTooDear && !isClaiming);
  const isKnown = !isTooDear || gift !== undefined;
  return { why: isKnown && what !== "other" ? what : null, gift: gift ?? null };
}

type Way = "rooms" | "bots" | "lobby" | "signIn";

/** Where the player can go from the table they do not sit at; the last is the main way. */
function waysFrom(why: NoSeat, hasGift: boolean): readonly Way[] {
  if (why === "fee") return ["rooms", "bots", "signIn"];
  if (why !== "tooDear") return ["rooms", "bots"];
  // Among the open rooms there are tables without a fee.
  return hasGift ? ["rooms", "bots", "lobby"] : ["bots", "rooms"];
}

function NoSeatWindow({ why, title, fee, purse, gift, words, locale, signInLabel, go }: {
  readonly why: NoSeat;
  readonly title: string;
  readonly fee: number;
  readonly purse: number;
  /** The coins that wait for the player in the lobby; null: none. */
  readonly gift: number | null;
  readonly words: FriendTexts;
  readonly locale: Locale;
  readonly signInLabel: string;
  readonly go: Readonly<Record<Way, () => void>>;
}) {
  const labels: Readonly<Record<Way, string>> = { rooms: words("openRooms"), bots: words("playBots"), lobby: words("toLobby"), signIn: signInLabel };
  return (
    <Dialog ariaLabelledBy="mp-invite-title" className="alertDialog mpInviteDialog" onEscape={go.rooms}>
      <h2 id="mp-invite-title">{title}</h2>
      <p role="alert">{why === "later" ? updateTexts(locale)("startLater") : TABLE_WORDS[why](words, fee, purse)}</p>
      {gift === null ? null : <p>{words("welcomeCoins", { coins: gift })}</p>}
      <div className="dialogActions">
        {waysFrom(why, gift !== null).map((way, nth, { length }) => (
          <Button key={way} variant={nth === length - 1 ? "primary" : "secondary"} onClick={go[way]}>{labels[way]}</Button>
        ))}
      </div>
    </Dialog>
  );
}

const TABLE_WORDS: Readonly<Record<Exclude<NoSeat, "later">, (words: FriendTexts, fee: number, purse: number) => string>> = {
  fee: (words, fee) => words("tableFee", { count: fee }),
  tooDear: (words, fee, purse) => words("tableTooDear", { count: fee, purse }),
  full: (words) => words("tableFull"),
  begun: (words) => words("tableBegun"),
  gone: (words) => words("tableGone")
};

/** The player has another table, of whichever game: it is behind this window, and they stay at it. */
export function OtherTableWindow({ isOpen, labels: t, onClose }: { readonly isOpen: boolean; readonly labels: AppStrings; readonly onClose: () => void }) {
  const { locale } = useUpdateState();
  const words = useFriendWords(isOpen, locale);
  return (
    <Presence open={isOpen && words !== null}>
      <Dialog ariaLabelledBy="mp-other-title" className="alertDialog" onEscape={onClose}>
        <h2 id="mp-other-title">{t.mpLobbyTitle}</h2>
        <p role="alert">{words?.("tableOther")}</p>
        <div className="dialogActions">
          <Button onClick={onClose}>{t.ok}</Button>
        </div>
      </Dialog>
    </Presence>
  );
}
