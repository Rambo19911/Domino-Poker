"use client";

import type { ReactNode } from "react";
import { calculateRoundScore, tileKey } from "@domino-poker/core";
import type { DominoTile, GameState } from "@domino-poker/core";
import type { PublicLoadout } from "@domino-poker/shared";

import { eyedAt, NO_SHOWN_EYE, type ShownEye } from "../lib/eye/useShownEye";
import type { AppStrings } from "../lib/i18n";
import type { SeatFaces, SeatLooks } from "../lib/seatLooks";
import { bidWonColor } from "../lib/mp/bidWon";
import type { VisualSeat } from "../lib/mp/gameTableView";
import {
  MP_MOBILE_POS,
  MP_MOBILE_SIZE,
  TRICK_SLOT_BY_VISUAL_SEAT,
  centerBox,
  centerPoint
} from "../lib/mp/mobileLayout";
import { formatTemplate } from "../lib/mp/seatLabel";
import { useMobileStageLayout } from "../lib/mobileStage";
import { openTilesOf, type ShownLightning } from "../lib/slam/useLanding";
import { trickOnTable } from "../lib/sp/spTable";
import { FrozenDeal } from "./crystal/FrozenDeal";
import { DominoTileView } from "./DominoTileView";
import { ExitIcon } from "./GameDialogs";
import { EyedTilesOnPhone } from "./mp/EyeTiles";
import { ChargeMark, OpenTilesOnPhone, ownTile } from "./mp/LightningTiles";
import { MobileRoundCount } from "./MobileRoundCount";
import { BotMark } from "./cup/BotMark";
import { PlayerAvatar } from "./PlayerAvatar";
import { PlayerName } from "./PlayerName";
import type { PlayerOpener } from "./profile/OpenPlayer";
import { EmblemPicture } from "../lib/store/EmblemPicture";
import { spRoundSeen, type TableEmblem } from "../lib/store/tableEmblem";

type SpPlayer = GameState["players"][number];

/**
 * Portrēta (telefonu) izkārtojums vienam spēlētājam (SP) — spoguļo MP `MpMobileTable`,
 * bet lasa lokālo `GameState` un IZLAIŽ visus laika elementus (nav 10s gājiena
 * taimera, nav pirmsspēles atskaites). Ģeometrija (`lib/mp/mobileLayout.ts`) un CSS
 * (`.mpm*`) ir koplietoti ar MP — cilvēks = vizuālā vieta 0 (apakša), AI = 1/2/3.
 */
/** A4: mobilā padoma pogas centrs (apakšā-labajā, brīvā zonā zem tiles/badges). */
const SPM_HINT_POS = { cx: 0.885, cy: 0.902 } as const;

export function SpMobileTable({
  labels: t,
  gameState,
  lightning,
  eye = NO_SHOWN_EYE,
  faces,
  humanTitle,
  looks,
  emblem,
  eyeButton,
  asksAt,
  validTileKeys,
  recommendedTileKey = null,
  recommendedDeclaredNumber,
  isViewerTurn,
  onTileClick,
  onLeave,
  onUseHint,
  hintsRemaining = 0,
  hintEnabled = false,
  hintComputing = false
}: {
  readonly labels: AppStrings;
  readonly gameState: GameState;
  readonly lightning: ShownLightning;
  /** What the player has open in the hands of the bots. */
  readonly eye?: ShownEye;
  readonly faces: SeatFaces;
  readonly humanTitle: string | null;
  readonly looks: SeatLooks;
  /** The picture in the table's centre. */
  readonly emblem: TableEmblem;
  /** What the player opens a tile with, drawn over the table. */
  readonly eyeButton?: ReactNode;
  /** What a press on an avatar does while that is in use. */
  readonly asksAt?: (seat: number) => PlayerOpener | undefined;
  readonly validTileKeys: ReadonlySet<string>;
  readonly recommendedTileKey?: string | null;
  /** A4: ieteiktais pieteiktais pips vedumam (rādīts uz ieteiktā kauliņa); undefined = nav. */
  readonly recommendedDeclaredNumber?: number | undefined;
  readonly isViewerTurn: boolean;
  readonly onTileClick: (tile: DominoTile) => void;
  readonly onLeave: () => void;
  /** A4: padoma izmantošana (tikai īpašniekam); undefined = poga slēpta. */
  readonly onUseHint?: (() => void) | undefined;
  readonly hintsRemaining?: number;
  readonly hintEnabled?: boolean;
  readonly hintComputing?: boolean;
}) {
  const stage = useMobileStageLayout();
  const showLeadInfo = gameState.leadTile !== undefined && gameState.phase === "playing";
  const viewerHand = gameState.players[0]?.hand ?? [];

  return (
    <div className="mpmStageClip">
      <div
        className="mpmStage"
        aria-label={t.gameTableLabel}
        style={{ left: stage.left, top: stage.top, transform: `scale(${stage.scale})`, transformOrigin: "top left" }}
      >
        <button
          className="mpmLeaveButton"
          type="button"
          aria-label={t.exit}
          style={centerBox(MP_MOBILE_POS.leave, MP_MOBILE_SIZE.leavePx, MP_MOBILE_SIZE.leaveAspect)}
          onClick={onLeave}
        >
          <ExitIcon />
        </button>

        <SpmSummaryTable
          labels={t}
          players={gameState.players}
          looks={looks}
          activeIndex={gameState.currentPlayerIndex}
          dealerIndex={gameState.dealerIndex}
        />

        <MobileRoundCount labels={t} currentRound={gameState.currentRound} totalRounds={gameState.totalRounds} />

        <section
          className="mpmTable"
          aria-label={t.currentTrickLabel}
          style={centerBox(MP_MOBILE_POS.table, MP_MOBILE_SIZE.tablePx, MP_MOBILE_SIZE.tableAspect)}
        >
          <EmblemPicture className="mpmTableLogo" emblem={emblem} round={spRoundSeen(gameState)} />
        </section>

        {showLeadInfo && (gameState.isTrumpLead || gameState.isAceLead) ? (
          <div
            className={`mpmTableTopLabel ${gameState.isTrumpLead ? "danger" : "gold"}`}
            style={centerPoint(MP_MOBILE_POS.trumpLabel)}
          >
            {gameState.isTrumpLead ? t.trump : t.ace}
          </div>
        ) : null}

        {trickOnTable(gameState).map((play) => {
          const slot = TRICK_SLOT_BY_VISUAL_SEAT[play.playerIndex as VisualSeat];
          return (
            <div
              key={`${play.playerIndex}-${play.tile.side1}-${play.tile.side2}`}
              className="mpmTrickTile"
              data-slot={slot}
              style={centerPoint(MP_MOBILE_POS.trick[slot])}
            >
              <DominoTileView tile={play.tile} isPlayable look={looks[play.playerIndex]} />
              {play.declaredNumber !== undefined ? <span className="mpmDeclared">{play.declaredNumber}</span> : null}
            </div>
          );
        })}

        {gameState.players.map((player, index) => (
          <SpmSeat
            key={player.id}
            labels={t}
            player={player}
            seatIndex={index as VisualSeat}
            open={openTilesOf(lightning, index)}
            eye={eye}
            asks={asksAt?.(index)}
            isActive={gameState.currentPlayerIndex === index}
            isDealer={gameState.dealerIndex === index}
            avatarUrl={faces[index] ?? null}
            title={index === 0 ? humanTitle : null}
            loadout={looks[index]}
          />
        ))}

        <FrozenDeal look={looks[0]} count={viewerHand.length} />
        {viewerHand.map((tile, index) => {
          const pos = MP_MOBILE_POS.hand[index];
          if (!pos) return null;
          const key = tileKey(tile);
          const isValid = isViewerTurn && validTileKeys.has(key);
          const isRecommended = isViewerTurn && key === recommendedTileKey;
          const { isCharged, button } = ownTile({ labels: t, tile, lightning });
          return (
            <button
              className={`mpmTile mpmHandTile ${isValid ? "valid" : ""} ${isRecommended ? "recommended" : ""}`}
              key={`${tile.side1}-${tile.side2}-${index}`}
              type="button"
              {...button}
              disabled={!isValid}
              style={centerPoint(pos)}
              onClick={() => onTileClick(tile)}
            >
              <DominoTileView tile={tile} isPlayable={isValid} isWaiting={!isViewerTurn} isPicked={isRecommended} look={looks[0]} />
              {isCharged ? <ChargeMark /> : null}
              {isRecommended && recommendedDeclaredNumber !== undefined ? (
                <span className="mpmHintDeclare" aria-hidden="true">
                  {recommendedDeclaredNumber}
                </span>
              ) : null}
            </button>
          );
        })}

        {onUseHint ? (
          <button
            type="button"
            className={`mpmHintButton ${hintComputing ? "computing" : ""}`}
            style={centerBox(SPM_HINT_POS, 120, 1)}
            onClick={onUseHint}
            disabled={!hintEnabled}
            aria-label={formatTemplate(t.hintButtonAria, { count: String(hintsRemaining) })}
          >
            <svg className="mpmHintBulb" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.2 1 2.5h6c0-1.3.3-1.8 1-2.5A6 6 0 0 0 12 3z" />
            </svg>
            <span className="mpmHintCount">{hintsRemaining}</span>
          </button>
        ) : null}
        {eyeButton}
      </div>
    </div>
  );
}

function SpmSeat({
  labels: t,
  player,
  seatIndex,
  open,
  eye,
  asks,
  isActive,
  isDealer,
  avatarUrl,
  title,
  loadout
}: {
  readonly labels: AppStrings;
  readonly player: SpPlayer;
  readonly seatIndex: VisualSeat;
  readonly open: readonly DominoTile[];
  readonly eye: ShownEye;
  readonly asks: PlayerOpener | undefined;
  readonly isActive: boolean;
  readonly isDealer: boolean;
  readonly avatarUrl: string | null;
  readonly title: string | null;
  readonly loadout: PublicLoadout | undefined;
}) {
  const pos = MP_MOBILE_POS.seats[seatIndex];
  const hasBid = player.bid >= 0;
  // Tekošā raunda punkti (kopsumma ir augšējā tabulā). Pirms solījuma — "–".
  const roundScore = hasBid ? calculateRoundScore({ bid: player.bid, tricksWon: player.tricksWon }) : null;
  // Cipari: zaļi, ja paņemts tieši solītais; sarkani, ja pārņemts; citādi neitrāli.
  const bidWonState = bidWonColor(player.bid, player.tricksWon);

  return (
    <>
      <PlayerAvatar
        place="phoneTable"
        src={avatarUrl}
        instead={player.isAI ? <BotMark atTable /> : null}
        loadout={loadout}
        title={title}
        isTurn={isActive}
        isDealer={isDealer}
        tricks={player.tricksWon}
        label={player.name}
        wrapClass={asks && "eyeAsks"}
        style={centerBox(pos.profile, MP_MOBILE_SIZE.profilePx, 1)}
        {...asks}
      />

      <div
        className={`mpmBadge mpmBidWon ${bidWonState}`}
        style={centerBox(pos.bidWon, MP_MOBILE_SIZE.badgePx, 1)}
        aria-label={`${t.tricksBid} / ${t.tricksWon}: ${hasBid ? player.bid : "?"}/${player.tricksWon}`}
      >
        {hasBid ? player.bid : "?"}/{player.tricksWon}
      </div>

      <div
        className="mpmBadge mpmPoints"
        style={centerBox(pos.points, MP_MOBILE_SIZE.badgePx, 1)}
        aria-label={`${t.pointsLabel}: ${roundScore ?? "-"}`}
      >
        {roundScore ?? "–"}
      </div>

      {pos.tileCount ? (
        <div
          className="mpmBadge mpmTileCount"
          style={centerBox(pos.tileCount, MP_MOBILE_SIZE.badgePx, 1)}
          aria-label={`${player.hand.length}`}
        >
          {player.hand.length}
        </div>
      ) : null}

      {seatIndex === 0 ? null : (
        <>
          <OpenTilesOnPhone labels={t} name={player.name} seat={seatIndex} tiles={open} look={loadout} />
          <EyedTilesOnPhone name={player.name} seat={seatIndex} tiles={eyedAt(eye, seatIndex)} from={open.length} say={eye.say} look={loadout} />
        </>
      )}
    </>
  );
}

/**
 * Kopējo punktu tabula augšējā zonā (vairāku raundu spēlēm): spēlētāja vārds +
 * kopsumma. Aktīvajam spēlētājam izceļas gan profila aplis, gan rinda šeit.
 */
function SpmSummaryTable({
  labels: t,
  players,
  looks,
  activeIndex,
  dealerIndex
}: {
  readonly labels: AppStrings;
  readonly players: GameState["players"];
  readonly looks: SeatLooks;
  readonly activeIndex: number;
  readonly dealerIndex: number;
}) {
  return (
    <div
      className="mpmSummary"
      aria-label={t.gameStatus}
      style={{
        left: `${MP_MOBILE_POS.summary.cx * 100}%`,
        top: `${MP_MOBILE_POS.summary.cy * 100}%`,
        width: `${MP_MOBILE_SIZE.summaryPx}px`,
        transform: "translate(-50%, -50%)"
      }}
    >
      {players.map((player, index) => (
        <div className={`mpmSummaryRow ${index === activeIndex ? "active" : ""}`} key={player.id}>
          <PlayerName variant="compact" loadout={looks[index]} className="mpmSummaryName">
            <span className="mpmSummaryNameText">{player.name}</span>
          </PlayerName>
          {/* Dīlera kolonna (vienmēr rezervēta, lai ciparu kolonnas izlīdzinās). */}
          <span className="mpmSummaryDealer">
            {index === dealerIndex ? (
              <span className="mpmDealerMark" role="img" aria-label={t.dealer}>D</span>
            ) : null}
          </span>
          {/* Pieteiktie/paņemtie stiķi (bid/won) — dublēts no sēdvietas, jo stiķa
              dialogs pārklāj sānu profilus; krāsa kā `.mpmBidWon` badge. */}
          <span
            className={`mpmSummaryBid ${bidWonColor(player.bid, player.tricksWon)}`}
            aria-label={`${t.tricksBid}/${t.tricksWon}: ${player.bid >= 0 ? player.bid : "?"}/${player.tricksWon}`}
          >
            {player.bid >= 0 ? player.bid : "?"}/{player.tricksWon}
          </span>
          <span className="mpmSummaryScore">{player.totalScore}</span>
        </div>
      ))}
    </div>
  );
}
