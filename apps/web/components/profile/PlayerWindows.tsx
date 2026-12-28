"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { defaultLocale, isLocale, type AppStrings } from "../../lib/i18n";
import type { Player } from "../../lib/profile/player";
import { stillOpen, type TablePlay, type TurnClock } from "../../lib/profile/tablePlay";
import type { TableSide } from "../../lib/reactions/bubblePlaces";
import { shopTexts } from "../../lib/store/texts";
import { GiftWindow } from "../reactions/GiftWindow";
import { PlayerActions } from "../reactions/PlayerActions";
import { useReactions } from "../reactions/TableReactions";
import { Presence } from "../usePresence";
import type { PlayerOpener } from "./OpenPlayer";
import { PlayerCardDialog } from "./PlayerCardDialog";
import { PlayerNoteDialog } from "./PlayerNoteDialog";

/** `at`: where the player sits, for one at the table around. */
type OpenerOf = (player: Player | null, at?: TableSide) => PlayerOpener | undefined;

const Openers = createContext<OpenerOf>(() => undefined);

/**
 * Gives what opens a player's window, for an avatar or a name of theirs. Undefined, and
 * so no button, outside `PlayerWindows` (every game against the computer), for a bot or
 * a guest away from a table, and for whoever is not known by a key.
 */
export const usePlayerOpener = (): OpenerOf => useContext(Openers);

/** A button that opens somebody's window: the same person may have more than one in a dialog, in two lists of it. */
interface OpenedBy {
  readonly label: string;
  /** Which of those that are called so. */
  readonly nth: number;
}

const buttonsCalled = (label: string, within: ParentNode | null): readonly HTMLElement[] =>
  [...(within?.querySelectorAll<HTMLElement>(".openPlayer") ?? [])].filter((each) => each.getAttribute("aria-label") === label);

interface Opened {
  readonly player: Player;
  readonly at: TableSide | undefined;
  /** What can be given to them is shown instead of who they are. */
  readonly gifts: boolean;
  readonly by: OpenedBy;
  /** The table's moment it was opened in; null away from a table. */
  readonly from: TablePlay | null;
}

export interface PlayerWindowsProps {
  readonly labels: AppStrings;
  readonly playClick: () => void;
  /** At a table: the window gives way to the game, repeats its clock, and a bot and a guest have one too. */
  readonly table?: { readonly play: TablePlay; readonly clock: TurnClock | null };
  /** The children are a dialog: a card takes its place, and gives it back. */
  readonly inPlace?: boolean;
  readonly children: ReactNode;
}

/** A screen whose avatars and names open their players' windows, and the window that is open. */
export function PlayerWindows({ labels, playClick, table, inPlace = false, children }: PlayerWindowsProps) {
  const locale = isLocale(labels.localeCode) ? labels.localeCode : defaultLocale;
  const [opened, setOpened] = useState<Opened | null>(null);
  /** What the last card was opened by: the dialog is drawn anew, and the focus goes back there. */
  const [cameBackTo, setCameBackTo] = useState<OpenedBy | null>(null);

  const play = table?.play ?? null;
  const from = opened === null || opened.from === null || play === null ? null : stillOpen(opened.from, play);
  const mustClose = opened !== null && play !== null && from === null;
  useEffect(() => {
    if (mustClose) setOpened(null);
    else if (from !== null) setOpened((now) => (now === null || now.from === from ? now : { ...now, from }));
  }, [mustClose, from]);

  const latest = useRef({ play, playClick });
  latest.current = { play, playClick };
  const atTable = play !== null;
  const over = play?.over === true;
  const openerOf = useCallback<OpenerOf>(
    (player, at) => {
      if (player === null || over || (player.kind !== "account" && !atTable)) return undefined;
      const openLabel = shopTexts(locale)("cardProfileOf", { name: player.name });
      return {
        openLabel,
        onOpen: (button) => {
          latest.current.playClick();
          const by = { label: openLabel, nth: buttonsCalled(openLabel, button.closest('[role="dialog"]')).indexOf(button) };
          setOpened({ player, at, gifts: false, by, from: latest.current.play });
        }
      };
    },
    [atTable, over, locale]
  );

  const close = (): void => {
    if (inPlace && opened !== null) setCameBackTo(opened.by);
    setOpened(null);
  };
  const reactions = useReactions();
  const windowOf = ({ player, at, gifts }: Opened): ReactNode => {
    const to = reactions?.seats.find((seat) => seat.at === at);
    if (gifts && reactions !== null && to !== undefined) return <GiftWindow to={to} reactions={reactions} playClick={playClick} onClose={close} />;
    const openGifts = (): void => {
      playClick();
      setOpened((now) => now && { ...now, gifts: true });
    };
    const actions = atTable ? <PlayerActions player={player} at={at} onGift={openGifts} /> : undefined;
    return player.kind === "account" ? (
      <PlayerCardDialog labels={labels} locale={locale} playerKey={player.key} known={player} ownToken={undefined} inPlace={inPlace} clock={table?.clock} playClick={playClick} actions={actions} onClose={close} />
    ) : (
      <PlayerNoteDialog labels={labels} locale={locale} player={player} clock={table?.clock} playClick={playClick} actions={actions} onClose={close} />
    );
  };

  const shown = cameBackTo === null ? children : <CameBack to={cameBackTo}>{children}</CameBack>;
  return (
    <Openers.Provider value={openerOf}>
      {inPlace && opened !== null ? windowOf(opened) : shown}
      {/* When the game closes it, it is gone at once: nothing of it may be in the way of the turn. */}
      {inPlace || mustClose ? null : <Presence open={opened !== null}>{opened === null ? null : windowOf(opened)}</Presence>}
    </Openers.Provider>
  );
}

/** A dialog that is drawn again where a card stood: the focus, and the list, are back at the button the card was opened by. */
function CameBack({ to, children }: { readonly to: OpenedBy; readonly children: ReactNode }) {
  const dialog = useRef<HTMLDivElement>(null);
  // On being drawn only, and after the dialog inside has taken the focus to its first button.
  useEffect(() => {
    const buttons = buttonsCalled(to.label, dialog.current);
    // One of two may be gone meanwhile.
    const button = buttons[to.nth] ?? buttons[0];
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: "center" });
  }, [to]);
  return <div ref={dialog} className="dialogCameBack">{children}</div>;
}
