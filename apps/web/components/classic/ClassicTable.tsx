"use client";

import { useMemo, useState, type CSSProperties, type ReactNode } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import { layoutLine } from "../../lib/classic/layoutLine";
import { HUMAN, type SpAction, type SpMatch } from "../../lib/classic/spMatch";
import { places as standingsOf, playableTiles, tableView, verdict as verdictOf, type Place } from "../../lib/classic/spView";
import { seatName, verdictWords } from "../../lib/classic/tableWords";
import { DESKTOP, phonePlaces, type TablePlaces } from "../../lib/classic/tableLayout";
import type { ClassicTexts } from "../../lib/classic/texts";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Dialog } from "../Dialog";
import { ExitDialog, ExitIcon } from "../GameDialogs";
import { IconButton } from "../ui/IconButton";
import { Presence } from "../usePresence";
import { WinnerGif } from "../WinnerGif";
import { ClassicHand, ClassicVerdict, TurnPill } from "./ClassicMySeat";
import { ClassicLine } from "./ClassicLine";
import { ClassicPanel } from "./ClassicPanel";
import { BotSeat, box, OpenTiles, Profile, SeatChip, type Person } from "./ClassicSeats";
import { useTableViewport } from "./useTableViewport";

export const CLASSIC_EMBLEM_SRC = "/assets/images/classic-domino.webp";

const STAGE = { width: DESKTOP.width, height: DESKTOP.height };

/**
 * The Classic Domino table (prototype `classic-table.html`): on a computer the Domino
 * Poker stage with the line snaking across its centre and the score where its info
 * panel is; on an upright phone the prototype's phone table. It draws the match and
 * sends what the player does; the match itself is `useClassicSp`'s.
 */
export function ClassicTable({
  match,
  act,
  me,
  t,
  labels,
  locale,
  audio,
  onPlayAgain,
  onLeave
}: {
  readonly match: SpMatch;
  readonly act: (action: SpAction) => void;
  readonly me: Person;
  readonly t: ClassicTexts;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  readonly onPlayAgain: () => void;
  readonly onLeave: () => void;
}) {
  const viewport = useTableViewport();
  const at: TablePlaces = useMemo(
    () => (viewport.phone ? phonePlaces(viewport.width, viewport.height) : DESKTOP),
    [viewport.phone, viewport.width, viewport.height]
  );
  const [leaving, setLeaving] = useState(false);
  const standings = standingsOf(match);
  const askToLeave = () => {
    audio.play("uiClick");
    if (standings === null) setLeaving(true);
    else onLeave();
  };

  const table = <TableContent match={match} act={act} at={at} me={me} t={t} locale={locale} phone={viewport.phone} onLeave={askToLeave} labels={labels} />;
  return (
    <main className="gameShell spRoomBg classicScreen" data-phone={viewport.phone || undefined} aria-label={t("tableLabel")}>
      {viewport.phone ? (
        <div className="classicPhone" style={{ "--k": at.k } as CSSProperties}>
          {table}
        </div>
      ) : (
        <Stage width={viewport.width} height={viewport.height}>
          {table}
        </Stage>
      )}
      {viewport.phone ? null : (
        <div className="safeControls">
          <IconButton className="exitButton" label={labels.exit} onClick={askToLeave}>
            <ExitIcon />
          </IconButton>
        </div>
      )}
      <Presence open={leaving}>
        <ExitDialog audio={audio} labels={labels} onCancel={() => setLeaving(false)} onExit={onLeave} />
      </Presence>
      <Presence open={standings !== null}>
        <MatchResult standings={standings ?? []} me={me.name} t={t} onPlayAgain={onPlayAgain} onLeave={onLeave} />
      </Presence>
    </main>
  );
}

/** The Domino Poker stage: 1920×1080, scaled to fit the window and centred in it. */
function Stage({ width, height, children }: { readonly width: number; readonly height: number; readonly children: ReactNode }) {
  const scale = Math.min(width / STAGE.width, height / STAGE.height);
  return (
    <div className="stageClip">
      <div
        className="fixedStage classicStage"
        style={{
          left: (width - STAGE.width * scale) / 2,
          top: (height - STAGE.height * scale) / 2,
          transform: `scale(${scale})`,
          transformOrigin: "top left"
        }}
      >
        {children}
      </div>
    </div>
  );
}

function TableContent({
  match,
  act,
  at,
  me,
  t,
  locale,
  phone,
  onLeave,
  labels
}: {
  readonly match: SpMatch;
  readonly act: (action: SpAction) => void;
  readonly at: TablePlaces;
  readonly me: Person;
  readonly t: ClassicTexts;
  readonly locale: Locale;
  readonly phone: boolean;
  readonly onLeave: () => void;
  readonly labels: AppStrings;
}) {
  const view = tableView(match);
  const layout = useMemo(() => layoutLine(view.line, view.first, at.line), [view.line, view.first, at.line]);
  const verdict = verdictOf(match);
  const { beat } = match;
  const myTurn = beat.kind === "turn" && view.turn === HUMAN && match.game.phase.kind === "playing";
  const picked = beat.kind === "turn" ? beat.picked : null;
  const chip = (seat: 0 | 1 | 2 | 3) => <SeatChip seat={seat} passing={view.passing === seat} verdict={verdict} t={t} />;
  return (
    <>
      <img className="classicEmblem" src={CLASSIC_EMBLEM_SRC} alt="" aria-hidden="true" style={box(at.emblem)} />
      <ClassicLine layout={layout} last={view.last} choosing={picked !== null} onEnd={(end) => act({ type: "end", end })} t={t} />
      {([1, 2, 3] as const).map((seat) => (
        <BotSeat key={seat} seat={seat} place={at.seats[seat]} hand={view.hands[seat]} open={view.open} active={view.turn === seat} phone={phone} chip={chip(seat)} />
      ))}
      <Profile person={me} place={at.me} active={view.turn === HUMAN} chip={chip(HUMAN)} count={null} />
      {verdict === null ? (
        <ClassicHand
          hand={view.hands[HUMAN]}
          places={at}
          playable={playableTiles(match)}
          myTurn={myTurn}
          picked={picked}
          onTap={(tile) => act({ type: "tap", tile })}
          t={t}
        />
      ) : (
        <>
          <OpenTiles hand={view.hands[HUMAN]} stack={at.myOpen} />
          <ClassicVerdict
            verdict={verdict}
            words={verdictWords(verdict, t, locale, me.name)}
            places={at}
            last={beat.kind === "matchEnd"}
            onNext={() => act({ type: "next" })}
            t={t}
          />
        </>
      )}
      {myTurn ? <TurnPill places={at} choosing={picked !== null} t={t} /> : null}
      <ClassicPanel match={match} view={view} verdict={verdict} places={at} me={me.name} t={t} />
      {at.roundNo === null ? null : (
        <div className="classicRoundNo" style={box(at.roundNo)} aria-hidden="true">
          {match.game.round}
        </div>
      )}
      {at.leave === null ? null : (
        <button type="button" className="mpmLeaveButton classicLeave" style={box(at.leave)} aria-label={labels.exit} onClick={onLeave}>
          <ExitIcon />
        </button>
      )}
    </>
  );
}

/** The match's places (R12), as the Domino Poker game's end lists them, and what next. */
function MatchResult({
  standings,
  me,
  t,
  onPlayAgain,
  onLeave
}: {
  readonly standings: readonly Place[];
  readonly me: string;
  readonly t: ClassicTexts;
  readonly onPlayAgain: () => void;
  readonly onLeave: () => void;
}) {
  const winner = standings[0];
  return (
    <Dialog ariaLabelledBy="classic-result-title" className="alertDialog summaryDialog classicResult" onEscape={onLeave}>
      <h2 id="classic-result-title">{t("gameOver")}</h2>
      <div className="winnerBanner">{winner === undefined || winner.seat === HUMAN ? t("youWin") : t("wins", { name: seatName(winner.seat, me) })}</div>
      <dl className="finalScores">
        {standings.map((line) => (
          <div className={line.place === 1 ? "winnerRow" : ""} key={line.seat} data-seat={line.seat}>
            <WinnerGif place={line.place} className="finalScorePlace" />
            <dt>{seatName(line.seat, me)}</dt>
            <dd>{line.total}</dd>
          </div>
        ))}
      </dl>
      <div className="dialogActions">
        <button className="textButton" type="button" onClick={onLeave}>
          {t("backToLobby")}
        </button>
        <button className="primaryButton" type="button" onClick={onPlayAgain}>
          {t("playAgain")}
        </button>
      </div>
    </Dialog>
  );
}
