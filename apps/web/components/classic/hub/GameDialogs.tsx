"use client";

import type { ReactNode } from "react";

import type { LobbyGame } from "../../../lib/classic/lobbyGame";
import type { AppStrings, Locale } from "../../../lib/i18n";
import type { LobbyClassic } from "../../../lib/shell/useClassicStack";
import type { AudioSettings } from "../../../lib/useAudioSettings";
import { LeaderboardDialog } from "../../LeaderboardDialog";
import { RulesDialog } from "../../RulesDialog";
import { ClassicLeaderboardDialog } from "../ClassicLeaderboardDialog";
import { ClassicRulesDialog } from "../ClassicRulesDialog";
import { ClassicStatsSection } from "../ClassicStatsSection";

/**
 * What the lobby's top bar opens for the game its centre shows: each game has
 * its own rules and its own leaderboard, and neither is mixed with the other's.
 */
interface GameDialogProps {
  readonly game: LobbyGame;
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly onClose: () => void;
}

export function GameRulesDialog({ game, audio, labels, locale, onClose }: GameDialogProps) {
  return game === "classic" ? (
    <ClassicRulesDialog audio={audio} labels={labels} locale={locale} onClose={onClose} />
  ) : (
    <RulesDialog audio={audio} labels={labels} onClose={onClose} />
  );
}

export function GameLeaderboardDialog({
  game,
  audio,
  labels,
  locale,
  user,
  getToken,
  onClose
}: GameDialogProps & {
  /** The signed-in player, for their own row and numbers. */
  readonly user: { readonly id: string; readonly username: string } | null;
  readonly getToken: () => string | undefined;
}) {
  return game === "classic" ? (
    <ClassicLeaderboardDialog audio={audio} labels={labels} locale={locale} viewer={user === null ? null : { id: user.id, name: user.username }} onClose={onClose} />
  ) : (
    <LeaderboardDialog audio={audio} labels={labels} getToken={getToken} onClose={onClose} />
  );
}

/** Classic Domino's part of the profile's statistics: only with Classic's switch, and only for an account. */
export function classicStatistics(classic: LobbyClassic | null, user: { readonly id: string } | null, labels: AppStrings, locale: Locale): ReactNode | undefined {
  if (classic === null || user === null) return undefined;
  return <ClassicStatsSection userId={user.id} labels={labels} locale={locale} />;
}
