"use client";

import { useState, type ReactNode } from "react";

import type { FriendTexts } from "../../lib/friends/texts";
import { useFriendWords } from "../../lib/friends/useFriendWords";
import type { AppStrings } from "../../lib/i18n";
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
  isOnTheWay,
  labels: t,
  playClick,
  signIn,
  onStay,
  onRooms,
  onPlayBots
}: {
  /** Null: nothing. */
  readonly what: InviteWord | null;
  /** The game the table is of. */
  readonly title: string;
  /** What a seat at it costs, as far as the player sees it. */
  readonly fee: number;
  readonly isOnTheWay: boolean;
  readonly labels: AppStrings;
  readonly playClick: () => void;
  /** The window to sign in, where a guest is told of a fee. */
  readonly signIn?: (onClose: () => void) => ReactNode;
  readonly onStay: () => void;
  readonly onRooms: () => void;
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
  const isOther = what === "other";
  const why =
    what === null || isOther || words === null || isSignInOpen ? null : (
      <Dialog ariaLabelledBy="mp-invite-title" className="alertDialog mpInviteDialog" onEscape={press(onRooms)}>
        <h2 id="mp-invite-title">{title}</h2>
        <p role="alert">{what === "later" ? updateTexts(locale)("startLater") : TABLE_WORDS[what](words, t, fee)}</p>
        <div className="dialogActions">
          <Button variant="secondary" onClick={press(onRooms)}>{words("openRooms")}</Button>
          <Button variant={what === "fee" ? "secondary" : "primary"} onClick={onPlayBots}>{words("playBots")}</Button>
          {what === "fee" ? <Button onClick={press(() => setIsSignInOpen(true))}>{t.logIn}</Button> : null}
        </div>
      </Dialog>
    );
  return (
    <>
      <OtherTableWindow isOpen={isOther} labels={t} onClose={press(onStay)} />
      <Presence open={why !== null}>{why}</Presence>
      <Presence open={isSignInOpen}>{signIn?.(() => setIsSignInOpen(false))}</Presence>
    </>
  );
}

const TABLE_WORDS: Readonly<Record<Exclude<InviteWord, "other" | "later">, (words: FriendTexts, t: AppStrings, fee: number) => string>> = {
  fee: (words, _t, fee) => words("tableFee", { count: fee }),
  tooDear: (_words, t) => t.mpEntryFeeTooHigh,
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
