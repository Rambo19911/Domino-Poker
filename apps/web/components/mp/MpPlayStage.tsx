"use client";

import { useEffect, useState, type ReactNode } from "react";

import { isTrump, tileKey } from "@domino-poker/core";
import type { DominoTile } from "@domino-poker/core";
import type { Seat } from "@domino-poker/core/classic";
import type { AppStrings } from "../../lib/i18n";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import type { MpHint } from "../../lib/mp/useMpHint";
import type { MoveIntent } from "../../lib/mp/MultiplayerClient";
import { roomMoment } from "../../lib/audio/tableMoment";
import { useCueSounds } from "../../lib/audio/useTableSounds";
import { DESKTOP_EYE, PHONE_EYE } from "../../lib/eye/buttonPlace";
import type { OtherPlayer } from "../../lib/eye/hands";
import type { EyeRefusal } from "../../lib/eye/refusal";
import { useTableEye } from "../../lib/eye/useTableEye";
import { roomLightning } from "../../lib/slam/strike";
import { roomPlay } from "../../lib/slam/tablePlay";
import { TileDown, useLanding } from "../../lib/slam/useLanding";
import { useVictory, winnerFirst } from "../../lib/victory/useVictory";
import { roomWinner } from "../../lib/victory/winner";
import type { EyePress } from "../../lib/sp/spTable";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { EyeControls, eyeAsks } from "../EyeButton";
import { BidDialog, NumberDialog } from "../GameDialogs";
import { SlamEffect } from "../SlamEffect";
import { Presence } from "../usePresence";
import { VictoryFirst } from "./EndWindow";
import { EyeEffect } from "./EyeEffect";
import { EyeNews } from "./EyeTiles";
import { LightningNews } from "./LightningTiles";
import { MpMobileTable } from "./MpMobileTable";
import { MpDesktopTable } from "./MpDesktopTable";
import { useIsPhonePortrait, useMobileStageLayout } from "../../lib/mobileStage";
import { useStageContainLayout } from "../../lib/mp/desktopStage";
import { desktopTablePlace, phoneTablePlace } from "../../lib/mp/tablePlace";
import { seatLabel } from "../../lib/mp/seatLabel";
import { useTrickFreeze } from "../../lib/mp/useTrickFreeze";
import { LOGO_SRC } from "../../lib/site";
import { tableEmblem, type TableEmblem } from "../../lib/store/tableEmblem";

const GAME_MARK = tableEmblem(LOGO_SRC);
const noEye = (): boolean => false;

/**
 * The multiplayer table in play: the stage for a phone or a desktop, the table's
 * effects and sounds, the hold on a finished trick, the move clock, and the bid and number
 * dialogs. Shared by a multiplayer room and a cup table, which add their own
 * frame around it (connection, end of game, leaving).
 */
export function MpPlayStage({
  audio,
  labels: t,
  table,
  live = true,
  errorToast,
  hint,
  ownsBot = false,
  stageOverlay,
  reactionSide,
  infoPanelBelow,
  emblem = GAME_MARK,
  showsWinner = false,
  onSubmitBid,
  onSubmitMove,
  onOpenEye = noEye,
  eyeRefusal,
  onShowRules,
  onShowExit,
  children
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly table: MpGameTableView;
  /** The link that brings the table's moves is up; what is missed while it is not makes no sound and has no effect. */
  readonly live?: boolean;
  readonly errorToast: string | null;
  /** The "supportHuman" hint. */
  readonly hint?: MpHint | undefined;
  /** The viewer owns the bot: only then is the hint button shown. */
  readonly ownsBot?: boolean;
  /** Drawn on the stage itself, over the table, scaled with it. */
  readonly stageOverlay?: ReactNode;
  /** Phone only: where the button of the reactions is. */
  readonly reactionSide?: "left" | "right";
  /** Desktop only: drawn under the score panel, from where it ends to the stage's bottom margin. */
  readonly infoPanelBelow?: ReactNode;
  /** The picture in the table's centre: the game's own mark unless the table brings another. */
  readonly emblem?: TableEmblem;
  /** The winner of the match is shown before the window with its result. */
  readonly showsWinner?: boolean;
  readonly onSubmitBid: (bid: number) => void;
  readonly onSubmitMove: (move: MoveIntent) => void;
  /** Opens a tile with Crystal Eye; false: that could not be told to the server. */
  readonly onOpenEye?: (press: EyePress) => boolean;
  /** Why the server has opened nothing. */
  readonly eyeRefusal?: EyeRefusal | undefined;
  readonly onShowRules: () => void;
  readonly onShowExit: () => void;
  /** The windows over the table that tell what its last tile has brought about (`EndWindow`). */
  readonly children?: ReactNode;
}) {
  // Desktop skatuves ģeometriju rēķina BEZNOSACĪJUMA (tāpat kā iepriekš), lai resize
  // klausītāju dzīves cikls nemainās, kad pārslēdzas mobile/desktop ceļš.
  const stageLayout = useStageContainLayout();
  const phoneLayout = useMobileStageLayout();
  const isPhonePortrait = useIsPhonePortrait();
  const [pendingNumberTile, setPendingNumberTile] = useState<DominoTile | null>(null);
  const nowMs = useNowMs(table.deadlineAt !== undefined || table.preGameStartsAt !== undefined);
  const { frozen, displayTrick } = useTrickFreeze(table);

  // A finished trick is known as the table starts to hold it, its winner lit, not once it is let go.
  const moment = roomMoment(table);
  const looks = table.seats.map(({ loadout }) => loadout);
  const winner = roomWinner(table, t);
  const victory = useVictory(showsWinner ? moment : null, looks.map((look) => look?.victory), winner, useCueSounds(audio, moment, looks, emblem.item));
  const frame = roomLightning(table);
  const { down, play, lightning, onCue } = useLanding(moment, showsWinner ? winnerFirst(roomPlay(table)) : roomPlay(table), victory.onCue, frame);
  const nameOf = (seatIndex: number): string | null => {
    const seat = table.seats.find(({ gameSeatIndex }) => gameSeatIndex === seatIndex);
    return seat === undefined || seat.isViewer ? null : seatLabel(seat.displayId, seat.isAI, seatIndex, t);
  };

  const interactive = !frozen;
  const tableEye = useTableEye({
    eye: table.eye,
    me: table.viewerSeat?.gameSeatIndex,
    revealed: table.revealed,
    shown: lightning.revealed,
    looks,
    localeCode: t.localeCode,
    others: othersOf(table, t),
    turn: live && interactive ? table.turnId : undefined,
    refusal: eyeRefusal,
    onOpen: onOpenEye
  });
  const { shown: eye } = tableEye;
  const eyeButton = <EyeControls eye={tableEye} place={isPhonePortrait ? (reactionSide === "right" ? PHONE_EYE.cup : PHONE_EYE.room) : DESKTOP_EYE} />;
  // Izgaismojums = servera aktīvā sēdvieta (currentPlayerIndex). Pēc pabeigta trika
  // tas ir uzvarētājs (viņš vada nākamo) — tāpēc aizturē izgaismojas uzvarētājs.
  const activeSeatIndex = table.seats.find((seat) => seat.isActive)?.gameSeatIndex;
  const validTileKeys = new Set(table.viewerValidTileKeys);

  // Aizver kauliņa-skaitļa dialogu, tiklīdz vairs nav skatītāja gājiena kārta
  // (`turnAction === "move"` ir tikai tad, kad skatītājs drīkst likt). Tas notiek,
  // ja turns beidzās ar servera timeout auto-play, kamēr dialogs bija atvērts —
  // citādi tas paliktu atvērts un vēla izvēle radītu "does not own the current turn".
  useEffect(() => {
    if (pendingNumberTile !== null && table.turnAction !== "move") {
      setPendingNumberTile(null);
    }
  }, [table.turnAction, pendingNumberTile]);

  const handleTileClick = (tile: DominoTile) => {
    if (!interactive) return; // triku-aiztures laikā nepieņemam klikšķus
    if (table.turnAction !== "move") return; // bloķēts, ja nav skatītāja gājiena kārta
    if (!validTileKeys.has(tileKey(tile))) return; // nederīgs kauliņš (serveris arī validē)
    // Vadošais ne-trumpis, ne-dublis → jādeklarē skaitlis (tāpat kā SP).
    if (table.trick.length === 0 && !isTrump(tile) && tile.side1 !== tile.side2) {
      setPendingNumberTile(tile);
      return;
    }
    onSubmitMove({ tile });
  };

  const remainingSeconds =
    table.deadlineAt === undefined ? undefined : Math.max(0, Math.ceil((table.deadlineAt - nowMs) / 1000));
  const preGameSeconds =
    table.preGameStartsAt === undefined
      ? undefined
      : Math.max(0, Math.ceil((table.preGameStartsAt - nowMs) / 1000));

  const hintProps = {
    recommendedTileKey: hint?.recommendedTileKey ?? null,
    recommendedDeclaredNumber: hint?.recommendedDeclaredNumber,
    onUseHint: ownsBot ? hint?.useHint : undefined,
    hintsRemaining: hint?.hintsRemaining ?? 0,
    hintEnabled: hint?.hintEnabled ?? false,
    hintComputing: hint?.hintComputing ?? false
  };

  return (
    <TileDown value={down}>
      {isPhonePortrait ? (
        <MpMobileTable
          labels={t}
          table={table}
          lightning={lightning}
          eye={eye}
          trick={displayTrick}
          frozen={frozen}
          activeSeatIndex={activeSeatIndex}
          viewerHand={table.viewerHand}
          isViewerTurn={table.isViewerTurn && interactive}
          validTileKeys={validTileKeys}
          remainingSeconds={remainingSeconds}
          preGameSeconds={preGameSeconds}
          errorToast={errorToast ?? tableEye.problem}
          onTileClick={handleTileClick}
          onLeave={onShowExit}
          stageOverlay={<>{eyeButton}{stageOverlay}</>}
          reactionSide={reactionSide}
          asksAt={(seat) => eyeAsks(tableEye, seat)}
          emblem={emblem}
          {...hintProps}
        />
      ) : (
        <MpDesktopTable
          audio={audio}
          labels={t}
          table={table}
          lightning={lightning}
          eye={eye}
          stageLayout={stageLayout}
          trick={displayTrick}
          frozen={frozen}
          activeSeatIndex={activeSeatIndex}
          isViewerTurn={table.isViewerTurn && interactive}
          validTileKeys={validTileKeys}
          remainingSeconds={remainingSeconds}
          preGameSeconds={preGameSeconds}
          errorToast={errorToast ?? tableEye.problem}
          onTileClick={handleTileClick}
          onShowRules={onShowRules}
          onShowExit={onShowExit}
          stageOverlay={<>{eyeButton}{stageOverlay}</>}
          infoPanelBelow={infoPanelBelow}
          emblem={emblem}
          {...hintProps}
        />
      )}

      <LightningNews labels={t} revealed={lightning.revealed} nameOf={nameOf} />
      <EyeNews eye={eye} nameOf={nameOf} />
      <SlamEffect moment={moment} play={play} live={live} onCue={onCue} />
      <EyeEffect eye={eye} moment={moment} lightning={{ ...lightning, newest: frame.newest }} live={live} />

      <Presence open={table.turnAction === "bid" && interactive}>
        <BidDialog
          labels={t}
          place={isPhonePortrait ? phoneTablePlace(phoneLayout) : desktopTablePlace(stageLayout)}
          eye={tableEye.use?.state}
          onBid={(bid) => {
            audio.play("bidClick");
            onSubmitBid(bid);
          }}
        />
      </Presence>

      <Presence open={!!pendingNumberTile}>
        <NumberDialog
          tile={pendingNumberTile!}
          audio={audio}
          labels={t}
          onCancel={() => setPendingNumberTile(null)}
          onChoose={(declaredNumber) => {
            const tile = pendingNumberTile;
            setPendingNumberTile(null);
            if (tile) onSubmitMove({ tile, declaredNumber });
          }}
        />
      </Presence>

      {showsWinner ? <VictoryFirst victory={victory} winner={winner} labels={t}>{children}</VictoryFirst> : children}
    </TileDown>
  );
}

function othersOf({ seats }: MpGameTableView, labels: AppStrings): readonly OtherPlayer[] {
  return seats
    .filter(({ isViewer }) => !isViewer)
    .map(({ gameSeatIndex, visualSeat, displayId, isAI, loadout, handCount }) => ({ seat: gameSeatIndex as Seat, side: visualSeat, name: seatLabel(displayId, isAI, gameSeatIndex, labels), look: loadout, count: handCount }));
}

/** Countdown takts: tikšķ tikai kamēr ir aktīvs deadline (citādi nevajadzīgi renderi). */
function useNowMs(active: boolean): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNowMs(Date.now());
    const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [active]);
  return nowMs;
}
