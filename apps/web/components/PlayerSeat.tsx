"use client";

import { tileKey } from "@domino-poker/core";
import type { DominoTile, GameState, Player } from "@domino-poker/core";
import type { PublicLoadout } from "@domino-poker/shared";
import type { CSSProperties } from "react";
import type { AppStrings } from "../lib/i18n";
import { DominoTileView, HiddenTile } from "./DominoTileView";
import { PlayerAvatar, TABLE_AVATAR_SIZE } from "./PlayerAvatar";
import { SeatStats } from "./SeatStats";

const seatLayout = {
  player1ProfileLeft: 80,
  player1ProfileTop: 112,
  player1StatsLeft: 80,
  player1StatsTop: 272,
  player1TilesLeft: 80,
  player1TilesStartTop: 359,
  player1TileSpacing: 88,
  player2ProfileLeft: 965,
  player2ProfileTop: 119,
  player2StatsLeft: 867,
  player2StatsTop: 120,
  player2TilesStartLeft: 244,
  player2TilesTop: 119,
  player2TileSpacing: 89,
  player3ProfileLeft: 1121,
  player3ProfileTop: 824,
  player3StatsLeft: 1120,
  player3StatsTop: 736,
  player3TilesLeft: 1120,
  player3TilesStartTop: 120,
  player3TileSpacing: 88,
  player0ProfileLeft: 240,
  player0ProfileTop: 825,
  player0StatsLeft: 393,
  player0StatsTop: 823,
  player0TilesStartLeft: 493,
  player0TilesTop: 824,
  player0TileSpacing: 90
} as const;

export function PlayerSeat({
  gameState,
  humanAvatarUrl = null,
  humanTitle = null,
  loadout,
  isWinnerGlow,
  labels,
  onTileClick,
  player,
  seatIndex,
  validTileKeys = [],
  recommendedTileKey = null,
  recommendedDeclaredNumber,
  onUseHint,
  hintsRemaining = 0,
  hintEnabled = false,
  hintComputing = false
}: {
  readonly gameState: GameState;
  readonly humanAvatarUrl?: string | null;
  readonly humanTitle?: string | null;
  /** What the player in this seat wears. */
  readonly loadout?: PublicLoadout | undefined;
  readonly isWinnerGlow: boolean;
  readonly labels: AppStrings;
  readonly onTileClick?: (tile: DominoTile) => void;
  readonly player: Player | undefined;
  readonly seatIndex: 0 | 1 | 2 | 3;
  readonly validTileKeys?: readonly string[];
  /** A4: izgaismotais ieteiktais kauliņš (supportHuman padoms); `null` = nav. */
  readonly recommendedTileKey?: string | null;
  /** A4: ieteiktais pieteiktais pips vedumam (rādīts uz ieteiktā kauliņa); undefined = nav. */
  readonly recommendedDeclaredNumber?: number | undefined;
  /** A4: padoma izmantošana (tikai cilvēkam, ja pieder prece); undefined = poga slēpta. */
  readonly onUseHint?: (() => void) | undefined;
  readonly hintsRemaining?: number;
  readonly hintEnabled?: boolean;
  readonly hintComputing?: boolean;
}) {
  if (!player) return null;

  if (seatIndex === 0) {
    return (
      <HumanSeat
        gameState={gameState}
        humanAvatarUrl={humanAvatarUrl}
        humanTitle={humanTitle}
        loadout={loadout}
        isWinnerGlow={isWinnerGlow}
        labels={labels}
        onTileClick={onTileClick}
        player={player}
        validTileKeys={validTileKeys}
        recommendedTileKey={recommendedTileKey}
        recommendedDeclaredNumber={recommendedDeclaredNumber}
        onUseHint={onUseHint}
        hintsRemaining={hintsRemaining}
        hintEnabled={hintEnabled}
        hintComputing={hintComputing}
      />
    );
  }

  return (
    <AiSeat
      gameState={gameState}
      loadout={loadout}
      isWinnerGlow={isWinnerGlow}
      labels={labels}
      player={player}
      seatIndex={seatIndex}
    />
  );
}

function AiSeat({
  gameState,
  loadout,
  isWinnerGlow,
  labels,
  player,
  seatIndex
}: {
  readonly gameState: GameState;
  readonly loadout: PublicLoadout | undefined;
  readonly isWinnerGlow: boolean;
  readonly labels: AppStrings;
  readonly player: Player;
  readonly seatIndex: 1 | 2 | 3;
}) {
  const profileStyle = getProfileStyle(seatIndex);
  const statsStyle = getStatsStyle(seatIndex);

  return (
    <>
      <PlayerProfile
        player={player}
        playerIndex={seatIndex}
        gameState={gameState}
        loadout={loadout}
        isWinnerGlow={isWinnerGlow}
        style={profileStyle}
      />
      <SeatStats
        labels={labels}
        visualSeat={seatIndex}
        bid={player.bid}
        tricksWon={player.tricksWon}
        isDealer={gameState.dealerIndex === seatIndex}
        style={statsStyle}
      />
      {renderAiTiles(player.hand.length, seatIndex, loadout?.back)}
    </>
  );
}

function HumanSeat({
  gameState,
  humanAvatarUrl,
  humanTitle,
  loadout,
  isWinnerGlow,
  labels,
  onTileClick,
  player,
  validTileKeys,
  recommendedTileKey,
  recommendedDeclaredNumber,
  onUseHint,
  hintsRemaining,
  hintEnabled,
  hintComputing
}: {
  readonly gameState: GameState;
  readonly humanAvatarUrl: string | null;
  readonly humanTitle: string | null;
  readonly loadout: PublicLoadout | undefined;
  readonly isWinnerGlow: boolean;
  readonly labels: AppStrings;
  readonly onTileClick: ((tile: DominoTile) => void) | undefined;
  readonly player: Player;
  readonly validTileKeys: readonly string[];
  readonly recommendedTileKey: string | null;
  readonly recommendedDeclaredNumber: number | undefined;
  readonly onUseHint: (() => void) | undefined;
  readonly hintsRemaining: number;
  readonly hintEnabled: boolean;
  readonly hintComputing: boolean;
}) {
  const isActive = gameState.currentPlayerIndex === 0;

  return (
    <>
      <PlayerProfile
        player={player}
        playerIndex={0}
        gameState={gameState}
        avatarUrl={humanAvatarUrl}
        title={humanTitle}
        loadout={loadout}
        isWinnerGlow={isWinnerGlow}
        style={{ left: seatLayout.player0ProfileLeft, top: seatLayout.player0ProfileTop }}
      />
      {onUseHint ? (
        <HintButton
          labels={labels}
          remaining={hintsRemaining}
          enabled={hintEnabled}
          computing={hintComputing}
          onUse={onUseHint}
        />
      ) : null}
      <SeatStats
        labels={labels}
        visualSeat={0}
        bid={player.bid}
        tricksWon={player.tricksWon}
        isDealer={gameState.dealerIndex === 0}
        style={{ left: seatLayout.player0StatsLeft, top: seatLayout.player0StatsTop }}
      />
      {isActive && gameState.phase === "playing" ? <YourTurnIndicator labels={labels} /> : null}
      {player.hand.map((tile, index) => {
        const key = tileKey(tile);
        const isValid = validTileKeys.includes(key);
        const isRecommended = key === recommendedTileKey;
        return (
          <button
            className={`humanTileButton ${isValid && isActive ? "valid" : ""} ${
              isRecommended && isActive ? "recommended" : ""
            }`}
            key={`${key}-${index}`}
            type="button"
            aria-label={formatTemplate(labels.playTile, { tile: `${tile.side1}-${tile.side2}` })}
            onClick={() => onTileClick?.(tile)}
            disabled={!isValid || !isActive}
            style={{
              left: seatLayout.player0TilesStartLeft + index * seatLayout.player0TileSpacing,
              top: seatLayout.player0TilesTop
            }}
          >
            <DominoTileView tile={tile} isPlayable={isValid && isActive} isWaiting={!isActive} isPicked={isRecommended && isActive} look={loadout} />
            {isRecommended && isActive && recommendedDeclaredNumber !== undefined ? (
              <span className="hintDeclare" aria-hidden="true">
                {recommendedDeclaredNumber}
              </span>
            ) : null}
          </button>
        );
      })}
    </>
  );
}

/**
 * A4: SupportHuman padoma poga uz cilvēka profila apļa augšējās-labās malas. Rāda atlikušo
 * padomu skaitu; kamēr worker rēķina — pulsē. Redzama tikai preces īpašniekam (`onUse` dots).
 */
function HintButton({
  labels,
  remaining,
  enabled,
  computing,
  onUse
}: {
  readonly labels: AppStrings;
  readonly remaining: number;
  readonly enabled: boolean;
  readonly computing: boolean;
  readonly onUse: () => void;
}) {
  return (
    <button
      type="button"
      className={`hintButton ${computing ? "computing" : ""}`}
      style={{
        left: seatLayout.player0ProfileLeft + TABLE_AVATAR_SIZE - 40,
        top: seatLayout.player0ProfileTop - 8
      }}
      onClick={onUse}
      disabled={!enabled}
      aria-label={formatTemplate(labels.hintButtonAria, { count: String(remaining) })}
      title={computing ? labels.hintComputing : formatTemplate(labels.hintButtonAria, { count: String(remaining) })}
    >
      <BulbIcon />
      <span className="hintCount">{remaining}</span>
    </button>
  );
}

function BulbIcon() {
  return (
    <svg className="hintBulbIcon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.2 1 2.5h6c0-1.3.3-1.8 1-2.5A6 6 0 0 0 12 3z" />
    </svg>
  );
}

/** Told only how many tiles there are: nothing drawn here may tell which ones they are. */
function renderAiTiles(count: number, seatIndex: 1 | 2 | 3, back: string | undefined) {
  if (seatIndex === 1) {
    return Array.from({ length: count }, (_, index) => (
      <HiddenTile
        key={index}
        orientation="horizontal"
        back={back}
        style={{
          left: seatLayout.player1TilesLeft,
          top: seatLayout.player1TilesStartTop + index * seatLayout.player1TileSpacing
        }}
      />
    ));
  }

  if (seatIndex === 2) {
    return Array.from({ length: count }, (_, index) => {
      const rightMostIndex = 6;
      const firstVisibleIndex = rightMostIndex - (count - 1);
      const visualIndex = firstVisibleIndex + index;
      return (
        <HiddenTile
          key={index}
          orientation="vertical"
          back={back}
          style={{
            left: seatLayout.player2TilesStartLeft + visualIndex * seatLayout.player2TileSpacing,
            top: seatLayout.player2TilesTop
          }}
        />
      );
    });
  }

  return Array.from({ length: count }, (_, index) => {
    const bottomIndex = 6;
    const firstVisibleIndex = bottomIndex - (count - 1);
    const visualIndex = firstVisibleIndex + index;
    return (
      <HiddenTile
        key={index}
        orientation="horizontal"
        back={back}
        style={{
          left: seatLayout.player3TilesLeft,
          top: seatLayout.player3TilesStartTop + visualIndex * seatLayout.player3TileSpacing
        }}
      />
    );
  });
}

function getProfileStyle(seatIndex: 1 | 2 | 3): CSSProperties {
  if (seatIndex === 1) {
    return { left: seatLayout.player1ProfileLeft, top: seatLayout.player1ProfileTop };
  }
  if (seatIndex === 2) {
    return { left: seatLayout.player2ProfileLeft, top: seatLayout.player2ProfileTop };
  }
  return { left: seatLayout.player3ProfileLeft, top: seatLayout.player3ProfileTop };
}

function getStatsStyle(seatIndex: 1 | 2 | 3): CSSProperties {
  if (seatIndex === 1) {
    return { left: seatLayout.player1StatsLeft, top: seatLayout.player1StatsTop };
  }
  if (seatIndex === 2) {
    return { left: seatLayout.player2StatsLeft, top: seatLayout.player2StatsTop };
  }
  return { left: seatLayout.player3StatsLeft, top: seatLayout.player3StatsTop };
}

function PlayerProfile({
  player,
  playerIndex,
  gameState,
  avatarUrl = null,
  title = null,
  loadout,
  isWinnerGlow,
  style
}: {
  readonly player: Player;
  readonly playerIndex: number;
  readonly gameState: GameState;
  readonly avatarUrl?: string | null;
  readonly title?: string | null;
  readonly loadout: PublicLoadout | undefined;
  readonly isWinnerGlow: boolean;
  readonly style: CSSProperties;
}) {
  return (
    <PlayerAvatar
      place="table"
      src={avatarUrl}
      loadout={loadout}
      name={player.name}
      title={title}
      isTurn={gameState.currentPlayerIndex === playerIndex}
      isDealer={gameState.dealerIndex === playerIndex}
      isWinner={isWinnerGlow}
      style={{ ...style, width: TABLE_AVATAR_SIZE, height: TABLE_AVATAR_SIZE }}
    />
  );
}

function YourTurnIndicator({ labels }: { readonly labels: AppStrings }) {
  return (
    <div className="yourTurnIndicator">
      <TouchIcon />
      <span>{labels.yourTurn}</span>
    </div>
  );
}

function TouchIcon() {
  return (
    <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 11V5a2 2 0 0 1 4 0v6" />
      <path d="M12 10V8a2 2 0 0 1 4 0v4" />
      <path d="M16 12v-1a2 2 0 0 1 4 0v3c0 4-3 7-7 7h-1a6 6 0 0 1-5.2-3L4 13a2 2 0 0 1 3.5-2l1.5 2" />
    </svg>
  );
}

function formatTemplate(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{${key}}`, value),
    template
  );
}
