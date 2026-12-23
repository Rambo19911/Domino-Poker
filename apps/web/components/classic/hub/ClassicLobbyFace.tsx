"use client";

import type { ReactNode } from "react";

import { classicTexts } from "../../../lib/classic/texts";
import type { AppStrings, Locale } from "../../../lib/i18n";
import type { LobbyClassic } from "../../../lib/shell/useClassicStack";
import type { AudioSettings } from "../../../lib/useAudioSettings";
import { ClassicLeaderboardDialog } from "../ClassicLeaderboardDialog";
import { ClassicRulesDialog } from "../ClassicRulesDialog";
import { ClassicSetupDialog } from "../ClassicSetupDialog";
import { ClassicStatsSection } from "../ClassicStatsSection";
import { GameBranch } from "./GameBranch";
import { GameCoin } from "./GameCoin";
import { lobbyFace } from "./lobbyFace";
import type { LobbyParts } from "./lobbyParts";
import { useCoinTurn } from "./useCoinTurn";

/**
 * Classic Domino's side of the lobby. It turns Domino Poker's parts into the
 * parts of the game the coin shows: the coin and the branch that flips it
 * always; Domino Poker's own branches while the coin shows that game; and, while
 * it shows Classic Domino, the arc of points, the two ways into Classic's games,
 * its rules and its own leaderboard. Classic's statistics stand in the profile,
 * and the setup of a match against bots opens over the lobby, whichever game shows.
 */
export function ClassicLobbyFace({
  classic,
  audio,
  labels,
  locale,
  user,
  getToken,
  poker,
  children
}: {
  readonly classic: LobbyClassic;
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  /** The signed-in player: their row and numbers, and their profile beside the wheel. */
  readonly user: { readonly id: string; readonly username: string } | null;
  readonly getToken: () => string | undefined;
  /** Domino Poker's parts, as the lobby draws them without Classic. */
  readonly poker: LobbyParts;
  readonly children: (parts: LobbyParts) => ReactNode;
}) {
  const t = classicTexts(locale);
  // The game the words and controls are for: the coin's, once it has turned.
  const shown = useCoinTurn(classic);
  const own = shown === "classic";
  return children({
    face: lobbyFace(classic, shown, t, () => audio.play("uiClick"), poker.face),
    coin: <GameCoin game={classic.game} flips={classic.flips} />,
    branches: [
      // Domino Poker's own branches leave with its coin, and are back once the wheel is its again.
      ...(own || classic.game === "classic" ? [] : poker.branches),
      {
        id: "game",
        compact: "beside",
        render: (place) => (
          <GameBranch place={place} shown={shown} t={t} besideProfile={user !== null} onSwitch={classic.onSwitch} />
        )
      }
    ],
    rules: own ? (onClose) => <ClassicRulesDialog audio={audio} labels={labels} locale={locale} onClose={onClose} /> : poker.rules,
    leaderboard: own
      ? (onClose) => (
          <ClassicLeaderboardDialog
            audio={audio}
            labels={labels}
            locale={locale}
            viewer={user === null ? null : { id: user.id, name: user.username, getToken }}
            onClose={onClose}
          />
        )
      : poker.leaderboard,
    setup:
      classic.setup === null ? undefined : (
        <ClassicSetupDialog audio={audio} labels={labels} t={t} target={classic.target} onTargetChange={classic.onTargetChange} setup={classic.setup} />
      ),
    moreStatistics: user === null ? undefined : <ClassicStatsSection getToken={getToken} labels={labels} locale={locale} />
  });
}
