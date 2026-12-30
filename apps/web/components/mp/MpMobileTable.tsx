"use client";

import type { ReactNode } from "react";
import { calculateRoundScore, tileKey } from "@domino-poker/core";
import type { DominoTile } from "@domino-poker/core";
import type { AppStrings } from "../../lib/i18n";
import { avatarUrl } from "../../lib/auth/avatarUrl";
import { titleLabel } from "../../lib/auth/titleLabel";
import { playerLoadout, roundSeen, type MpGameTableView, type MpTableSeat, type MpTrickPlay } from "../../lib/mp/gameTableView";
import { bidWonColor } from "../../lib/mp/bidWon";
import {
  MP_MOBILE_POS,
  MP_MOBILE_SIZE,
  TRICK_SLOT_BY_VISUAL_SEAT,
  centerBox,
  centerPoint
} from "../../lib/mp/mobileLayout";
import { formatTemplate, seatLabel } from "../../lib/mp/seatLabel";
import { playerAt } from "../../lib/mp/tablePlayers";
import { useMobileStageLayout } from "../../lib/mobileStage";
import { PHONE_BUBBLES } from "../../lib/reactions/bubblePlaces";
import { PHONE_BUTTON } from "../../lib/reactions/buttonPlaces";
import { PHONE_GIFTS } from "../../lib/reactions/giftPlaces";
import { eyedAt, type ShownEye } from "../../lib/eye/useShownEye";
import { openTilesOf, type ShownLightning } from "../../lib/slam/useLanding";
import { EmblemPicture } from "../../lib/store/EmblemPicture";
import type { TableEmblem } from "../../lib/store/tableEmblem";
import { PatronBadge } from "../cup/PatronBadge";
import { FrozenDeal } from "../crystal/FrozenDeal";
import { DominoTileView } from "../DominoTileView";
import { FlockText } from "../FlockText";
import { ExitIcon } from "../GameDialogs";
import { MobilePot } from "../MobilePot";
import { MobileRoundCount } from "../MobileRoundCount";
import { BotMark } from "../cup/BotMark";
import { PlayerAvatar } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import type { PlayerOpener } from "../profile/OpenPlayer";
import { usePlayerOpener } from "../profile/PlayerWindows";
import { GiftIcons } from "../reactions/GiftIcons";
import { ReactionBubbles } from "../reactions/ReactionBubbles";
import { ReactionButton } from "../reactions/ReactionButton";
import { AutoPlayMark } from "./AutoPlayMark";
import { EyedTilesOnPhone, OwnEyed } from "./EyeTiles";
import { ChargeMark, OpenTilesOnPhone, ownTile } from "./LightningTiles";
import { SageMark } from "./SageMark";

/**
 * Portrēta (telefonu) izkārtojums MP galdam. Atsevišķs renderēšanas ceļš no
 * desktop `MpGameTable` fiksētās 1920×1080 skatuves; SP zona netiek skarta.
 * Ģeometrija nāk no `mobileLayout.ts` (atvasināta no Photoshop zīmējuma).
 */
export function MpMobileTable({
  labels: t,
  table,
  lightning,
  eye,
  trick,
  frozen,
  activeSeatIndex,
  viewerHand,
  isViewerTurn,
  validTileKeys,
  remainingSeconds,
  preGameSeconds,
  errorToast,
  onTileClick,
  onLeave,
  stageOverlay,
  reactionSide = "left",
  asksAt,
  emblem,
  recommendedTileKey = null,
  recommendedDeclaredNumber,
  onUseHint,
  hintsRemaining = 0,
  hintEnabled = false,
  hintComputing = false
}: {
  readonly labels: AppStrings;
  readonly table: MpGameTableView;
  readonly lightning: ShownLightning;
  readonly eye: ShownEye;
  readonly trick: readonly MpTrickPlay[];
  readonly frozen: boolean;
  readonly activeSeatIndex: number | undefined;
  readonly viewerHand: readonly DominoTile[];
  readonly isViewerTurn: boolean;
  readonly validTileKeys: ReadonlySet<string>;
  readonly remainingSeconds: number | undefined;
  readonly preGameSeconds: number | undefined;
  readonly errorToast: string | null;
  readonly onTileClick: (tile: DominoTile) => void;
  readonly onLeave: () => void;
  /** Drawn on the stage over the table, scaled with it: a cup table's moments, chat and notices. */
  readonly stageOverlay?: ReactNode;
  /** Beside the player's own avatar, the side the table leaves free. */
  readonly reactionSide?: "left" | "right" | undefined;
  /** What a press on an avatar does while Crystal Eye is in use; undefined: it opens that player's window. */
  readonly asksAt?: ((seat: number) => PlayerOpener | undefined) | undefined;
  /** The picture in the table's centre. */
  readonly emblem: TableEmblem;
  /** B daļa: "supportHuman" padoma UI (visi undefined/false → poga slēpta, ja nav `onUseHint`). */
  readonly recommendedTileKey?: string | null;
  readonly recommendedDeclaredNumber?: number | undefined;
  readonly onUseHint?: (() => void) | undefined;
  readonly hintsRemaining?: number;
  readonly hintEnabled?: boolean;
  readonly hintComputing?: boolean;
}) {
  const showLeadInfo = !frozen && table.leadTile !== undefined && table.phase === "playing";
  const stage = useMobileStageLayout();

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

      <MpmSummaryTable labels={t} seats={table.seats} activeSeatIndex={activeSeatIndex} />

      <MobileRoundCount labels={t} currentRound={table.currentRound} totalRounds={table.totalRounds} />

      <MobilePot labels={t} pot={table.pot} />

      <section
        className="mpmTable"
        aria-label={t.currentTrickLabel}
        style={centerBox(MP_MOBILE_POS.table, MP_MOBILE_SIZE.tablePx, MP_MOBILE_SIZE.tableAspect)}
      >
        <EmblemPicture className="mpmTableLogo" emblem={emblem} round={roundSeen(table, trick.length > 0)} />
      </section>

      {showLeadInfo && (table.isTrumpLead || table.isAceLead) ? (
        <div
          className={`mpmTableTopLabel ${table.isTrumpLead ? "danger" : "gold"}`}
          style={centerPoint(MP_MOBILE_POS.trumpLabel)}
        >
          {table.isTrumpLead ? t.trump : t.ace}
        </div>
      ) : null}

      {trick.map((play) => (
        <div
          key={`${play.gameSeatIndex}-${play.tile.side1}-${play.tile.side2}`}
          className="mpmTrickTile"
          data-slot={TRICK_SLOT_BY_VISUAL_SEAT[play.visualSeat]}
          style={centerPoint(MP_MOBILE_POS.trick[TRICK_SLOT_BY_VISUAL_SEAT[play.visualSeat]])}
        >
          <DominoTileView tile={play.tile} isPlayable look={playerLoadout(table, play)} />
          {play.declaredNumber !== undefined ? <span className="mpmDeclared">{play.declaredNumber}</span> : null}
        </div>
      ))}

      {table.seats.map((seat) => (
        <MpmSeat
          key={seat.gameSeatIndex}
          labels={t}
          seat={seat}
          open={openTilesOf(lightning, seat.gameSeatIndex)}
          eye={eye}
          asks={asksAt?.(seat.gameSeatIndex)}
          activeSeatIndex={activeSeatIndex}
          remainingSeconds={remainingSeconds}
        />
      ))}

      <FrozenDeal look={table.viewerSeat?.loadout} count={viewerHand.length} />
      {viewerHand.map((tile, index) => {
        const pos = MP_MOBILE_POS.hand[index];
        if (!pos) return null;
        const key = tileKey(tile);
        const isValid = isViewerTurn && validTileKeys.has(key);
        const isRecommended = isViewerTurn && key === recommendedTileKey;
        const { isCharged, eyed, button } = ownTile({ labels: t, tile, lightning, eye });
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
            <DominoTileView tile={tile} isPlayable={isValid} isWaiting={!isViewerTurn || validTileKeys.size === 0} isPicked={isRecommended} look={table.viewerSeat?.loadout} />
            {isCharged ? <ChargeMark /> : null}
            {eyed === undefined ? null : <OwnEyed one={eyed} isCharged={isCharged} />}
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
          style={centerBox(MP_MOBILE_POS.hint, 120, 1)}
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

      {preGameSeconds !== undefined ? (
        <div className="mpPreGameOverlay" role="status" aria-live="polite">
          <div className="mpPreGameCard glass">
            <span className="mpPreGameLabel">{t.mpGameStartsIn}</span>
            <strong className="mpPreGameSeconds">
              <FlockText text={`${preGameSeconds}s`} />
            </strong>
          </div>
        </div>
      ) : null}

      {errorToast ? <div className="toast" role="status">{errorToast}</div> : null}

      <GiftIcons places={PHONE_GIFTS} />
      <ReactionBubbles places={PHONE_BUBBLES[reactionSide]} />
      <ReactionButton place={PHONE_BUTTON[reactionSide]} />

      {stageOverlay}
    </div>
    </div>
  );
}

function MpmSeat({
  labels: t,
  seat,
  open,
  eye,
  asks,
  activeSeatIndex,
  remainingSeconds
}: {
  readonly labels: AppStrings;
  readonly seat: MpTableSeat;
  readonly open: readonly DominoTile[];
  readonly eye: ShownEye;
  readonly asks: PlayerOpener | undefined;
  readonly activeSeatIndex: number | undefined;
  readonly remainingSeconds: number | undefined;
}) {
  const openerOf = usePlayerOpener();
  const pos = MP_MOBILE_POS.seats[seat.visualSeat];
  const isActive = seat.gameSeatIndex === activeSeatIndex;
  const isDisconnected = seat.connectionState === "disconnected" && !seat.isAI;
  const showTimer = seat.isActive && remainingSeconds !== undefined;
  const label = seatLabel(seat.displayId, seat.isAI, seat.gameSeatIndex, t);
  const hasBid = seat.bid >= 0;
  // Tekošā raunda punkti (kopsumma ir augšējā tabulā). Pirms solījuma — "–".
  const roundScore = hasBid ? calculateRoundScore({ bid: seat.bid, tricksWon: seat.tricksWon }) : null;
  // Cipari: zaļi, ja paņemts tieši solītais; sarkani, ja pārņemts; citādi neitrāli.
  const bidWonState = bidWonColor(seat.bid, seat.tricksWon);

  return (
    <>
      <PlayerAvatar
        place="phoneTable"
        src={seat.avatar ? avatarUrl(seat.avatar) : null}
        instead={seat.isAI ? <BotMark atTable /> : null}
        // No name is written here: a title alone would pass a bot off as a person.
        loadout={seat.isAI ? { ...seat.loadout, title: undefined } : seat.loadout}
        rankBadge={seat.rankBadge}
        title={seat.title ? titleLabel(t, seat.title) : null}
        isTurn={isActive}
        isDealer={seat.isDealer}
        tricks={seat.tricksWon}
        isAway={isDisconnected}
        label={seat.note ? `${label}, ${seat.note}` : label}
        wrapClass={`${seat.visualSeat === 1 || seat.visualSeat === 3 ? "mpmSideSeat" : ""} ${asks === undefined ? "" : "eyeAsks"}`.trim()}
        style={centerBox(pos.profile, MP_MOBILE_SIZE.profilePx, 1)}
        {...(asks ?? openerOf(playerAt(seat, t), seat.visualSeat))}
      >
        <AutoPlayMark status={seat.status} />
        <SageMark labels={t} seat={seat} />
      </PlayerAvatar>

      {/* Pieteiktie/paņemtie stiķi (bid/won). Aplis neitrāls; cipari maina krāsu. */}
      <div
        className={`mpmBadge mpmBidWon ${bidWonState}`}
        style={centerBox(pos.bidWon, MP_MOBILE_SIZE.badgePx, 1)}
        aria-label={`${t.tricksBid} / ${t.tricksWon}: ${hasBid ? seat.bid : "?"}/${seat.tricksWon}`}
      >
        {hasBid ? seat.bid : "?"}/{seat.tricksWon}
      </div>

      {/* Tekošā raunda punkti. */}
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
          aria-label={`${seat.handCount}`}
        >
          {seat.handCount}
        </div>
      ) : null}

      {seat.isViewer ? null : (
        <>
          <OpenTilesOnPhone labels={t} name={label} seat={seat.visualSeat} tiles={open} look={seat.loadout} />
          <EyedTilesOnPhone name={label} seat={seat.visualSeat} tiles={eyedAt(eye, seat.gameSeatIndex)} from={open.length} say={eye.say} look={seat.loadout} />
        </>
      )}

      {showTimer ? (
        <div
          className="mpmBadge mpmCountdown"
          style={centerBox(pos.countdown, MP_MOBILE_SIZE.badgePx, 1)}
          aria-label={`${remainingSeconds}s`}
        >
          {remainingSeconds}
        </div>
      ) : null}
    </>
  );
}

/**
 * Kopējo punktu tabula augšējā zonā (vairāku raundu spēlēm): spēlētāju vārds +
 * kopsumma. Aktīvajam spēlētājam izceļas gan profila aplis, gan rinda šeit.
 * Secība = spēles secībā. (Tekošā raunda punkti ir pie profila.)
 */
function MpmSummaryTable({
  labels: t,
  seats,
  activeSeatIndex
}: {
  readonly labels: AppStrings;
  readonly seats: readonly MpTableSeat[];
  readonly activeSeatIndex: number | undefined;
}) {
  const ordered = [...seats].sort((a, b) => a.gameSeatIndex - b.gameSeatIndex);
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
      {ordered.map((seat) => {
        const isActive = seat.gameSeatIndex === activeSeatIndex;
        const isDisconnected = seat.connectionState === "disconnected" && !seat.isAI;
        const bidWonState = bidWonColor(seat.bid, seat.tricksWon);
        return (
          <div
            className={`mpmSummaryRow ${isActive ? "active" : ""} ${isDisconnected ? "disconnected" : ""}`}
            key={seat.gameSeatIndex}
          >
            <PlayerName variant="compact" loadout={seat.loadout} className="mpmSummaryName">
              {seat.isHost ? <span className="mpHostMark" aria-label={t.mpHost}>★</span> : null}
              <span className="mpmSummaryNameText">
                {seatLabel(seat.displayId, seat.isAI, seat.gameSeatIndex, t)}
              </span>
              {seat.patron ? <PatronBadge localeCode={t.localeCode} /> : null}
            </PlayerName>
            {/* Dīlera kolonna (vienmēr rezervēta, lai ciparu kolonnas izlīdzinās). */}
            <span className="mpmSummaryDealer">
              {seat.isDealer ? <span className="mpmDealerMark" role="img" aria-label={t.dealer}>D</span> : null}
            </span>
            {/* Pieteiktie/paņemtie stiķi (bid/won) — dublēts no sēdvietas, jo stiķa
                dialogs pārklāj sānu profilus; krāsa kā `.mpmBidWon` badge. */}
            <span
              className={`mpmSummaryBid ${bidWonState}`}
              aria-label={`${t.tricksBid}/${t.tricksWon}: ${seat.bid >= 0 ? seat.bid : "?"}/${seat.tricksWon}`}
            >
              {seat.bid >= 0 ? seat.bid : "?"}/{seat.tricksWon}
            </span>
            <span className="mpmSummaryScore">{seat.totalScore}</span>
          </div>
        );
      })}
    </div>
  );
}
