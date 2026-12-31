"use client";

import type { league } from "@domino-poker/shared";
import { useMemo, useState } from "react";

import type { AppStrings } from "../../lib/i18n";
import { roomOpening } from "../../lib/entrance/opening";
import { useRoomEye } from "../../lib/eye/useRoomEye";
import type { ClientError, ClientView } from "../../lib/mp/clientView";
import { hostLoadout, seatedLoadouts, type MpGameTableView, type MpTableSeat } from "../../lib/mp/gameTableView";
import { refusalWords } from "../../lib/mp/refusalWords";
import type { MpHint } from "../../lib/mp/useMpHint";
import type { MoveIntent } from "../../lib/mp/MultiplayerClient";
import type { EyePress } from "../../lib/sp/spTable";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { useUpdateState } from "../../lib/update/UpdateContext";
import { useRatingMove } from "../../lib/profile/useRatingMove";
import { useCountedGame } from "../../lib/visits/useCountedGame";
import { BackgroundMotion } from "../background/BackgroundMotion";
import { CoinGif } from "../CoinGif";
import { Decor } from "../decor/Decor";
import { Entrances } from "../entrance/Entrances";
import { ExitDialog } from "../GameDialogs";
import { PlayerName } from "../PlayerName";
import { PlayerWindows } from "../profile/PlayerWindows";
import { ReactionMenu } from "../reactions/ReactionMenu";
import { TableReactions } from "../reactions/TableReactions";
import { ResultActions, type ResultReview } from "../review/ResultActions";
import { Atmosphere } from "../season/Atmosphere";
import { Dialog } from "../Dialog";
import { Presence } from "../usePresence";
import { WinnerGif } from "../WinnerGif";
import { RulesDialog } from "../RulesDialog";
import { ConnectionBanner } from "./ConnectionBanner";
import { EndWindow } from "./EndWindow";
import { MpPlayStage } from "./MpPlayStage";
import { RatingMoved } from "./RatingMoved";
import { seatLabel } from "../../lib/mp/seatLabel";
import { clockOf, playOf, reactionSeats } from "../../lib/mp/tablePlayers";
import type { ReactionLine } from "../../lib/reactions/news";
import { useTurnErrorToast } from "../../lib/mp/useTurnErrorToast";
import { LOGO_SRC } from "../../lib/site";
import { tableEmblem } from "../../lib/store/tableEmblem";
import { useSteadyEmblem } from "../../lib/store/useSteadyEmblem";
import { numberFor } from "../../lib/text/numberFor";

const noEye = (): undefined => undefined;

/** The same object as long as it is the same refusal: a new one would be shown anew. */
function useInWords(refused: ClientError | undefined): { readonly message: string } | undefined {
  const { locale } = useUpdateState();
  return useMemo(() => refused && { message: refusalWords(refused.code, locale) }, [refused, locale]);
}

export function MpGameTable({
  audio,
  labels: t,
  table,
  view,
  hint,
  ownsBot,
  review,
  room = "",
  reactions = null,
  onSubmitBid,
  onSubmitMove,
  onOpenEye = noEye,
  onExitToLobby,
  onLeaveFinishedGame
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly table: MpGameTableView;
  readonly view: ClientView;
  /** B daļa: "supportHuman" padoma stāvoklis + darbība (no `useMpHint`). */
  readonly hint: MpHint;
  /** B daļa: vai skatītājs pieder botam (poga rādās tikai īpašniekam). */
  readonly ownsBot: boolean;
  readonly review?: ResultReview;
  /** The id of the room. */
  readonly room?: string;
  /** Null: the table has no reactions. */
  readonly reactions?: ReactionLine | null;
  readonly onSubmitBid: (bid: number) => void;
  readonly onSubmitMove: (move: MoveIntent) => void;
  /** Gives the name of the request; undefined when it could not go. */
  readonly onOpenEye?: (press: EyePress) => string | undefined;
  /** Mid-game iziešana (forfeit) — sūta LEAVE_ROOM serverim. */
  readonly onExitToLobby: () => void;
  /** Spēles-beigu "OK" — lokāla atgriešanās lobby (istaba serverī jau iznīcināta). */
  readonly onLeaveFinishedGame: () => void;
}) {
  useCountedGame("online", room, table.phase === "gameEnd");
  const ratingMove = useRatingMove(room, table.phase === "gameEnd");
  const [showRulesDialog, setShowRulesDialog] = useState(false);
  const [showExitDialog, setShowExitDialog] = useState(false);
  // Servera noraidīts gājiens/solījums → īslaicīgs toasts (state nemainās lokāli).
  const eye = useRoomEye(view.lastError, onOpenEye);
  const errorToast = useTurnErrorToast(useInWords(eye.otherError));

  // Skaņa + dialoga atvēršana dalīta starp mobile (onLeave) un desktop vadīklām.
  const openRules = () => {
    audio.play("uiClick");
    setShowRulesDialog(true);
  };
  const openExit = () => {
    audio.play("uiClick");
    setShowExitDialog(true);
  };

  const emblem = useSteadyEmblem(tableEmblem(LOGO_SRC, hostLoadout(table), seatedLoadouts(table)), room);
  const clock = clockOf(table, t);
  return (
    <main className="gameShell mpRoomBg">
      <BackgroundMotion screen="mp-room" />
      <Atmosphere place="table" />
      <Decor place="table" full={false} />
      <TableReactions labels={t} room={room} on={table.phase !== "gameEnd"} seats={reactionSeats(table, t)} line={reactions} clock={clock}>
        <PlayerWindows labels={t} playClick={() => audio.play("uiClick")} table={{ play: playOf(table), clock }}>
          <MpPlayStage
            audio={audio}
            labels={t}
            table={table}
            live={view.connection === "connected"}
            errorToast={errorToast}
            hint={hint}
            ownsBot={ownsBot}
            emblem={emblem}
            showsWinner
            onSubmitBid={onSubmitBid}
            onSubmitMove={onSubmitMove}
            onOpenEye={eye.open}
            eyeRefusal={eye.refusal}
            onShowRules={openRules}
            onShowExit={openExit}
          >
            <EndWindow open={table.phase === "gameEnd"}>
              <MpGameEndDialog
                audio={audio}
                labels={t}
                table={table}
                coinsWon={view.coinsWon}
                ratingMove={ratingMove}
                review={review}
                onClose={onLeaveFinishedGame}
              />
            </EndWindow>
          </MpPlayStage>
        </PlayerWindows>
        <ReactionMenu />
      </TableReactions>
      <Entrances opening={roomOpening(room, table)} seats={table.seats.map(({ visualSeat }) => visualSeat)} />

      <div className="mpGameConnection">
        <ConnectionBanner status={view.connection} floating labels={t} />
      </div>

      <Presence open={showRulesDialog}>
        <RulesDialog audio={audio} labels={t} onClose={() => setShowRulesDialog(false)} />
      </Presence>

      {/* A game that is over cannot be left: the room is gone, and only its result is closed. */}
      <Presence open={showExitDialog && table.phase !== "gameEnd"}>
        <ExitDialog
          audio={audio}
          labels={t}
          onCancel={() => setShowExitDialog(false)}
          onExit={onExitToLobby}
        />
      </Presence>
    </main>
  );
}

function MpGameEndDialog({
  audio,
  labels: t,
  table,
  coinsWon,
  ratingMove,
  review,
  onClose
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly table: MpGameTableView;
  /** Fāze 6: skatītāja šajā spēlē nopelnītās monētas (poda izmaksa); rāda "+N", ja > 0. */
  readonly coinsWon: number | undefined;
  readonly ratingMove: league.RatingMove | null;
  readonly review: ResultReview;
  readonly onClose: () => void;
}) {
  // Rangs no AUTORITATĪVĀ `standingsSeatOrder` (core getStandings: totalScore → bid →
  // tricksWon → dīleris) — tas pats avots, ko `winnerSeatIndex` (= order[0]), tāpēc
  // 1. vietas GIF nekad nav pretrunā ar izcelto uzvarētāju, arī neizšķirtā. Fallback uz
  // sēdvietu secību, ja saraksts tukšs (praksē šis dialogs rādās tikai `gameEnd`).
  const ranked =
    table.standingsSeatOrder.length > 0
      ? table.standingsSeatOrder
          .map((seatIndex) => table.seats.find((seat) => seat.gameSeatIndex === seatIndex))
          .filter((seat): seat is MpTableSeat => seat !== undefined)
      : [...table.seats];
  const winner = table.seats.find((seat) => seat.gameSeatIndex === table.winnerSeatIndex);
  // The room does not say when its game ended: this window comes with the end.
  const [finishedAt] = useState(Date.now);
  const place = table.standingsSeatOrder.indexOf(ranked.find(({ isViewer }) => isViewer)?.gameSeatIndex ?? -1) + 1;
  return (
    <Dialog ariaLabelledBy="mp-game-end-title" className="alertDialog summaryDialog" onEscape={onClose}>
      <h2 id="mp-game-end-title">{t.gameOver}</h2>
      <div className="winnerBanner">
        {t.winner}: {winner ? seatLabel(winner.displayId, winner.isAI, winner.gameSeatIndex, t) : ""}
      </div>
      {typeof coinsWon === "number" && coinsWon > 0 ? (
        <div className="gameEndReward" aria-label={`${t.coinsEarned}: ${coinsWon}`}>
          <CoinGif className="gameEndRewardIcon" />
          <span className="gameEndRewardValue">+{numberFor(t, coinsWon)}</span>
        </div>
      ) : null}
      <dl className="finalScores">
        {ranked.map((seat, index) => (
          <div className={seat.gameSeatIndex === table.winnerSeatIndex ? "winnerRow" : ""} key={seat.gameSeatIndex}>
            <WinnerGif place={index + 1} className="finalScorePlace" />
            <PlayerName as="dt" variant="compact" loadout={seat.loadout}>{seatLabel(seat.displayId, seat.isAI, seat.gameSeatIndex, t)}</PlayerName>
            <dd>{seat.totalScore} {t.pointsLabel}</dd>
          </div>
        ))}
      </dl>
      <RatingMoved labels={t} move={ratingMove} />
      <ResultActions
        audio={audio}
        labels={t}
        review={review && { ...review, played: place === 0 ? undefined : { finishedAt, placement: place, isLast: true } }}
        onClose={() => {
          audio.play("uiClick");
          onClose();
        }}
      />
    </Dialog>
  );
}
