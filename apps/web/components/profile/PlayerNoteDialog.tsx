"use client";

import type { ReactNode } from "react";

import { cupTexts } from "../../lib/cup/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { Player } from "../../lib/profile/player";
import type { TurnClock } from "../../lib/profile/tablePlay";
import { BotMark } from "../cup/BotMark";
import { Dialog } from "../Dialog";
import { PlayerAvatar } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { TableClock } from "./TableClock";

const NAME_ID = "player-note-name";

/** The small window of someone at a table who has no card: a bot or a guest. */
export function PlayerNoteDialog({ labels: t, locale, player, clock, playClick, actions, onClose }: {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly player: Player;
  readonly clock?: TurnClock | null | undefined;
  readonly playClick: () => void;
  /** At its foot, as on a card. */
  readonly actions?: ReactNode;
  readonly onClose: () => void;
}) {
  const close = (): void => {
    playClick();
    onClose();
  };
  const what = player.kind === "bot" ? cupTexts(locale)("botLabel") : t.guestLabel;
  return (
    <Dialog ariaLabelledBy={NAME_ID} className="playerNoteDialog" onEscape={close}>
      <IconButton className="playerCardClose" size="sm" label={t.close} onClick={close}>
        <CloseIcon />
      </IconButton>
      <TableClock labels={t} clock={clock} />
      <PlayerAvatar place="lobby" src={player.avatarSrc} instead={<BotMark />} loadout={player.loadout} />
      <PlayerName as="h2" id={NAME_ID} variant="full" loadout={player.loadout} className="noteName">{player.name}</PlayerName>
      {/* A cup's bot has no other name. */}
      {player.name === what ? null : <p className="noteWhat">{what}</p>}
      {actions}
    </Dialog>
  );
}
