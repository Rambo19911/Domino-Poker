"use client";

import type { ReactNode } from "react";

import { GAME_BRANDS } from "../../../lib/classic/brand";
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
 * The side of the lobby that Classic Domino and All Fives share. It turns Domino Poker's parts into the
 * parts of the game the coin shows: the coin and the branch that flips it
 * and Domino Poker's own branches always; and, while the coin shows a game of
 * Classic's module, the arc of points, the two ways into Classic's games, its rules and its
 * own leaderboard. Classic's statistics stand in the profile,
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
  const own = shown === "poker" ? null : shown;
  const { setup } = classic;
  return children({
    face: lobbyFace(classic, shown, locale, () => audio.play("uiClick"), poker.face),
    coin: <GameCoin game={classic.game} flips={classic.flips} />,
    branches: [
      ...poker.branches,
      {
        id: "game",
        compact: "beside",
        render: (place) => (
          <GameBranch place={place} shown={shown} t={t} besideProfile={user !== null} onSwitch={classic.onSwitch} />
        )
      }
    ],
    rules: own !== null ? (onClose) => <ClassicRulesDialog audio={audio} labels={labels} locale={locale} rules={own} onClose={onClose} /> : poker.rules,
    leaderboard: own !== null
      ? (onClose) => (
          <ClassicLeaderboardDialog
            audio={audio}
            labels={labels}
            locale={locale}
            viewer={user === null ? null : { id: user.id, name: user.username, getToken }}
            opensOn={own}
            onClose={onClose}
          />
        )
      : poker.leaderboard,
    setup:
      setup === null ? undefined : (
        <ClassicSetupDialog
          audio={audio}
          labels={labels}
          t={t}
          brand={GAME_BRANDS[setup.rules]}
          target={classic.targets[setup.rules]}
          onTargetChange={(target) => classic.onTargetChange(setup.rules, target)}
          setup={setup}
        />
      ),
    moreStatistics: user === null ? undefined : <ClassicStatsSection getToken={getToken} labels={labels} locale={locale} opensOn={own ?? "classic"} />
  });
}
