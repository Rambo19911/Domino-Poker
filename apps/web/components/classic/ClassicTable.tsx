"use client";

import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { End, Seat, Tile } from "@domino-poker/core/classic";

import type { AppStrings, Locale } from "../../lib/i18n";
import { classicBotLooks, PLAIN_BOTS } from "../../lib/seatLooks";
import { landedScene, namesOf, type Place, type TableScene } from "../../lib/classic/scene";
import { type SpAction, type SpMatch } from "../../lib/classic/spMatch";
import { places as standingsOf, spScene } from "../../lib/classic/spView";
import { endsWords, verdictWords, type SeatNames } from "../../lib/classic/tableWords";
import { DESKTOP, phonePlaces, type TablePlaces } from "../../lib/classic/tableLayout";
import type { ClassicTexts } from "../../lib/classic/texts";
import type { TutorialPlayer } from "../../lib/classic/tutorial/experience";
import { tutorialUsed } from "../../lib/classic/tutorial/firstMatch";
import { useTutorial, type TableTutorial } from "../../lib/classic/tutorial/useTutorial";
import { isFives, type FivesScene } from "../../lib/fives/scene";
import { classicMoment } from "../../lib/audio/tableMoment";
import { useCueSounds } from "../../lib/audio/useTableSounds";
import { classicPlay } from "../../lib/slam/tablePlay";
import { classicLightning } from "../../lib/slam/strike";
import { openTilesOf, useLanding } from "../../lib/slam/useLanding";
import { EmblemPicture } from "../../lib/store/EmblemPicture";
import { tableEmblem, type TableEmblem } from "../../lib/store/tableEmblem";
import { useVictory, winnerFirst } from "../../lib/victory/useVictory";
import { classicWinner } from "../../lib/victory/winner";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Dialog } from "../Dialog";
import { ExitDialog, ExitIcon } from "../GameDialogs";
import { EndWindow, VictoryFirst } from "../mp/EndWindow";
import { LightningNews } from "../mp/LightningTiles";
import { IconButton } from "../ui/IconButton";
import { Presence } from "../usePresence";
import { WinnerGif } from "../WinnerGif";
import { SlamEffect } from "../SlamEffect";
import { ClassicHand, ClassicVerdict, HandBacks, TurnPill } from "./ClassicMySeat";
import { ClassicLine } from "./ClassicLine";
import { ClassicPanel } from "./ClassicPanel";
import { FivesLine } from "./FivesLine";
import { CLASSIC_EMBLEM_SRC } from "../../lib/classic/brand";
import { box, OpenTiles, OtherSeat, Profile, seatChip, type Person } from "./ClassicSeats";
import { LazyClassicTutorial } from "./tutorial/LazyClassicTutorial";
import { useTableViewport, type TableViewport } from "./useTableViewport";

export { CLASSIC_EMBLEM_SRC };

const STAGE = { width: DESKTOP.width, height: DESKTOP.height };

/** The window, and where everything sits at the table in it: the stage on a computer (`desktop`: a game's own places there), the phone table on a phone. */
export function useTablePlaces(desktop: TablePlaces = DESKTOP): { readonly viewport: TableViewport; readonly at: TablePlaces } {
  const viewport = useTableViewport();
  const at: TablePlaces = useMemo(
    () => (viewport.phone ? phonePlaces(viewport.width, viewport.height) : desktop),
    [viewport.phone, viewport.width, viewport.height, desktop]
  );
  return { viewport, at };
}

/**
 * The Classic Domino table (prototype `classic-table.html`): on a computer the Domino
 * Poker stage with the line snaking across its centre and the score where its info
 * panel is; on an upright phone the prototype's phone table. This is the
 * single-player table: it draws the match and sends what the player does; the
 * match itself is `useClassicSp`'s.
 */
export function ClassicTable({
  match,
  act,
  me,
  player,
  t,
  labels,
  locale,
  audio,
  asking = false,
  onPlayAgain,
  onLeave
}: {
  readonly match: SpMatch;
  readonly act: (action: SpAction) => void;
  readonly me: Person;
  /** Who plays, for the first game's tutorial. */
  readonly player: TutorialPlayer;
  readonly t: ClassicTexts;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly audio: AudioSettings;
  /** The next match is on its way: "Play again" waits. */
  readonly asking?: boolean;
  readonly onPlayAgain: () => void;
  readonly onLeave: () => void;
}) {
  const { viewport, at } = useTablePlaces();
  const [leaving, setLeaving] = useState(false);
  const standings = standingsOf(match);
  // Decided once, as the match opens: the bots of the browser's first match, which may show the tutorial, stay plain to its end.
  const [bots] = useState(() => (tutorialUsed() ? classicBotLooks(match.settings.seed, match.settings.level) : PLAIN_BOTS));
  const played = spScene(match, me, bots);
  const moment = classicMoment(played, { result: standings !== null, countdown: null, fromStart: true });
  const victory = useVictory(moment, played.seats.map(({ person }) => person.loadout?.victory), useCueSounds(audio));
  const landing = useLanding(moment, winnerFirst(classicPlay(played)), victory.onCue, classicLightning(played));
  const scene = landedScene(played, landing);
  // The first game's hints: for the match until its places are shown.
  const tutorial = useTutorial(standings === null ? scene : null, player);
  const askToLeave = () => {
    audio.play("uiClick");
    if (standings === null) setLeaving(true);
    else onLeave();
  };

  return (
    <TableShell
      viewport={viewport}
      at={at}
      label={t("tableLabel")}
      room="sp"
      exitLabel={labels.exit}
      onExit={askToLeave}
      outside={
        <>
          <SlamEffect moment={moment} play={landing.play} live onCue={landing.onCue} />
          <Presence open={leaving}>
            <ExitDialog audio={audio} labels={labels} onCancel={() => setLeaving(false)} onExit={onLeave} />
          </Presence>
          <VictoryFirst victory={victory} winner={classicWinner(scene, standings)} labels={labels}>
            <EndWindow open={standings !== null}>
              <MatchResult standings={standings ?? []} who={{ names: namesOf(scene), self: true }} t={t} asking={asking} onPlayAgain={onPlayAgain} onLeave={onLeave} />
            </EndWindow>
          </VictoryFirst>
        </>
      }
    >
      <TableContent
        scene={scene}
        at={at}
        t={t}
        locale={locale}
        phone={viewport.phone}
        emblem={tableEmblem(CLASSIC_EMBLEM_SRC, me.loadout)}
        tutorial={tutorial}
        onTap={(tile) => act({ type: "tap", tile })}
        onEnd={(end) => act({ type: "end", end })}
        onNext={() => act({ type: "next" })}
      />
    </TableShell>
  );
}

/**
 * The page a Classic table stands on: the stage scaled to the window on a computer
 * with the exit in the corner, the phone table with its own leave button on a
 * phone. `room`: the single-player room's background, or the multiplayer one's.
 * `outside`: what is drawn over the page, not scaled with the table (dialogs).
 */
export function TableShell({
  viewport,
  at,
  label,
  room,
  exitLabel,
  onExit,
  outside,
  children
}: {
  readonly viewport: TableViewport;
  readonly at: TablePlaces;
  readonly label: string;
  readonly room: "sp" | "mp";
  readonly exitLabel: string;
  readonly onExit: () => void;
  readonly outside?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <main className={`gameShell ${room === "sp" ? "spRoomBg" : "mpRoomBg"} classicScreen`} data-phone={viewport.phone || undefined} aria-label={label}>
      {viewport.phone ? (
        <div className="classicPhone" style={{ "--k": at.k } as CSSProperties}>
          {children}
          {at.leave === null ? null : (
            <button type="button" className="mpmLeaveButton classicLeave" style={box(at.leave)} aria-label={exitLabel} onClick={onExit}>
              <ExitIcon />
            </button>
          )}
        </div>
      ) : (
        <>
          <Stage width={viewport.width} height={viewport.height}>
            {children}
          </Stage>
          <div className="safeControls">
            <IconButton className="exitButton" label={exitLabel} onClick={onExit}>
              <ExitIcon />
            </IconButton>
          </div>
        </>
      )}
      {outside}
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

/**
 * Everything on the table during a match: the emblem and the line, the seats, the
 * player's hand (or a seat's backs for a spectator), the round's result, the side
 * panel. It draws a scene and sends back what the player does. In a player's first
 * match it also draws the tutorial's hint of the moment (`useTutorial`), whose own
 * code is asked for only then.
 */
export function TableContent({
  scene,
  at,
  t,
  locale,
  phone,
  emblem,
  tutorial = null,
  onTap,
  onEnd,
  onNext
}: {
  readonly scene: TableScene | FivesScene;
  readonly at: TablePlaces;
  readonly t: ClassicTexts;
  readonly locale: Locale;
  readonly phone: boolean;
  readonly emblem: TableEmblem;
  /** The first game's tutorial while it runs at this table; `null` at every other table. */
  readonly tutorial?: TableTutorial | null;
  readonly onTap: (tile: Tile) => void;
  readonly onEnd: (end: End) => void;
  readonly onNext: () => void;
}) {
  const { view, verdict, hand, seats, lightning } = scene;
  const who: SeatNames = { names: namesOf(scene), self: scene.self };
  const chip = (seat: 0 | 1 | 2 | 3) =>
    seatChip({ seat, passing: view.passing === seat, verdict, seconds: scene.clock?.seat === seat ? scene.clock.seconds : null, t });
  const bottom = view.hands[0];
  return (
    <>
      <EmblemPicture className="classicEmblem" emblem={emblem} style={box(at.emblem)} />
      <Line scene={scene} at={at} onEnd={onEnd} t={t} />
      {([1, 2, 3] as const).map((seat) => (
        <OtherSeat
          key={seat}
          seat={seat}
          look={seats[seat]}
          places={at}
          hand={view.hands[seat]}
          opened={openTilesOf(lightning, seat)}
          open={view.open}
          active={view.turn === seat}
          phone={phone}
          chip={chip(seat)}
          locale={locale}
        />
      ))}
      <Profile look={seats[0]} at={0} place={at.me} phone={phone} active={view.turn === 0} chip={chip(0)} count={null} />
      {verdict === null ? (
        <BottomHand scene={scene} at={at} t={t} locale={locale} phone={phone} onTap={onTap} />
      ) : (
        <>
          {typeof bottom === "number" ? null : <OpenTiles hand={bottom} stack={at.myOpen} look={seats[0].person.loadout} />}
          <ClassicVerdict
            verdict={verdict}
            words={verdictWords(verdict, t, locale, who)}
            places={at}
            last={scene.lastRound}
            onward={scene.onward}
            onNext={onNext}
            t={t}
          />
        </>
      )}
      {hand.myTurn ? <TurnPill places={at} choosing={hand.picked !== null} t={t} /> : null}
      <Panel scene={scene} at={at} t={t} />
      <LightningNews labels={{ localeCode: locale }} revealed={lightning.revealed} nameOf={(seat) => otherName(who, seat)} />
      {at.roundNo === null ? null : (
        <div className="classicRoundNo" style={box(at.roundNo)} aria-hidden="true">
          {scene.round}
        </div>
      )}
      <Hints tutorial={tutorial} scene={scene} at={at} locale={locale} />
    </>
  );
}

/** The tiles on the table: each game lays its own way. */
function Line({ scene, at, onEnd, t }: { readonly scene: TableScene | FivesScene; readonly at: TablePlaces; readonly onEnd: (end: End) => void; readonly t: ClassicTexts }) {
  if (isFives(scene)) return <FivesLine view={scene.view} box={at.line} seats={scene.seats} />;
  return (
    <>
      {/* The drawn tiles say nothing to a screen reader: what can be played on the line is told here. */}
      <p className="srOnly">{endsWords(scene.view, t)}</p>
      <ClassicLine view={scene.view} box={at.line} seats={scene.seats} choosing={scene.hand.picked !== null} onEnd={onEnd} t={t} />
    </>
  );
}

/** The name of a seat that is not the player's own; `null` for that one. */
const otherName = ({ names, self }: SeatNames, seat: number): string | null => (self && seat === 0 ? null : (names[seat] ?? null));

/** The hand at the bottom while the round goes on: the player's own, or the backs of a seat one watches. */
function BottomHand({
  scene: {
    view: {
      hands: [bottom]
    },
    seats: [{ person }],
    hand,
    lightning
  },
  at,
  t,
  locale,
  phone,
  onTap
}: Pick<Parameters<typeof TableContent>[0], "scene" | "at" | "t" | "locale" | "phone" | "onTap">) {
  return typeof bottom === "number" ? (
    <HandBacks count={bottom} opened={openTilesOf(lightning, 0)} person={person} places={at} phone={phone} locale={locale} />
  ) : (
    <ClassicHand hand={bottom} places={at} playable={hand.playable} myTurn={hand.myTurn} picked={hand.picked} lightning={lightning} look={person.loadout} onTap={onTap} t={t} locale={locale} />
  );
}

/** Classic's side panel. All Fives has none yet. */
function Panel({ scene, at, t }: { readonly scene: TableScene | FivesScene; readonly at: TablePlaces; readonly t: ClassicTexts }) {
  return isFives(scene) ? null : <ClassicPanel scene={scene} places={at} t={t} />;
}

/** The hint of the moment in a player's first match of Classic. */
function Hints({ tutorial, scene, at, locale }: { readonly tutorial: TableTutorial | null; readonly scene: TableScene | FivesScene; readonly at: TablePlaces; readonly locale: Locale }) {
  if (tutorial === null || isFives(scene)) return null;
  return (
    // Announced politely. The region is on the table before the hints' own code has come, so the first hint is new to it.
    <div className="classicTutorial" aria-live="polite">
      <LazyClassicTutorial tutorial={tutorial} scene={scene} at={at} locale={locale} />
    </div>
  );
}

/** A match's places (R12) as the Domino Poker game's end lists them; `paid` adds to a seat's row what the match paid it. */
export function Standings({ standings, who, paid }: { readonly standings: readonly Place[]; readonly who: SeatNames; readonly paid?: (seat: Seat) => ReactNode }) {
  return (
    <dl className="finalScores">
      {standings.map((line) => (
        <div className={line.place === 1 ? "winnerRow" : ""} key={line.seat} data-seat={line.seat}>
          <WinnerGif place={line.place} className="finalScorePlace" />
          <dt>{who.names[line.seat]}</dt>
          {paid?.(line.seat)}
          <dd>{line.total}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Who won the match, as its result's banner says it. */
export function winnerLine(standings: readonly Place[], who: SeatNames, t: ClassicTexts): string {
  const winner = standings[0];
  if (winner === undefined) return t("gameOver");
  return who.self && winner.seat === 0 ? t("youWin") : t("wins", { name: who.names[winner.seat] });
}

/** The single-player match's places, and what next. */
function MatchResult({
  standings,
  who,
  t,
  asking,
  onPlayAgain,
  onLeave
}: {
  readonly standings: readonly Place[];
  readonly who: SeatNames;
  readonly t: ClassicTexts;
  readonly asking: boolean;
  readonly onPlayAgain: () => void;
  readonly onLeave: () => void;
}) {
  return (
    <Dialog ariaLabelledBy="classic-result-title" className="alertDialog summaryDialog classicResult" onEscape={onLeave}>
      <h2 id="classic-result-title">{t("gameOver")}</h2>
      <div className="winnerBanner">{winnerLine(standings, who, t)}</div>
      <Standings standings={standings} who={who} />
      <div className="dialogActions">
        <button className="textButton" type="button" onClick={onLeave}>
          {t("backToLobby")}
        </button>
        <button className="primaryButton" type="button" disabled={asking} aria-busy={asking || undefined} onClick={onPlayAgain}>
          {t("playAgain")}
        </button>
      </div>
    </Dialog>
  );
}
