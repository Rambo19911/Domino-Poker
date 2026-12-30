"use client";

import { useLayoutEffect, useMemo, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { tileEquals } from "@domino-poker/core";
import type { End, fives, MatchState, Rules, Seat, Tile } from "@domino-poker/core/classic";

import type { AppStrings, Locale } from "../../lib/i18n";
import { classicBotLooks, PLAIN_BOTS } from "../../lib/seatLooks";
import { landedScene, namesOf, type Place, type TableScene, type Verdict } from "../../lib/classic/scene";
import { type SpAction, type SpMatch } from "../../lib/classic/spMatch";
import { places as standingsOf, spScene } from "../../lib/classic/spView";
import { endsWords, fivesEndsWords, verdictWords, type SeatNames, type VerdictWords } from "../../lib/classic/tableWords";
import { DESKTOP, FIVES_DESKTOP, phonePlaces, type TablePlaces } from "../../lib/classic/tableLayout";
import type { ClassicTexts } from "../../lib/classic/texts";
import type { TutorialPlayer } from "../../lib/classic/tutorial/experience";
import { tutorialUsed } from "../../lib/classic/tutorial/firstMatch";
import { useTutorial, type TableTutorial } from "../../lib/classic/tutorial/useTutorial";
import { classicBotsOpening } from "../../lib/entrance/opening";
import { placesOf } from "../../lib/fives/choices";
import { FIVES_TABLE_EMBLEM_SRC, gainVerdict, isFives, type FivesScene } from "../../lib/fives/scene";
import { fivesTexts } from "../../lib/fives/texts";
import { fivesVerdictWords, reachedWords } from "../../lib/fives/words";
import { classicMoment } from "../../lib/audio/tableMoment";
import { useCueSounds } from "../../lib/audio/useTableSounds";
import { classicPlay } from "../../lib/slam/tablePlay";
import { classicLightning } from "../../lib/slam/strike";
import { openTilesOf, TileDown, useLanding } from "../../lib/slam/useLanding";
import { EmblemPicture } from "../../lib/store/EmblemPicture";
import { tableEmblem, type TableEmblem } from "../../lib/store/tableEmblem";
import { useSteadyEmblem } from "../../lib/store/useSteadyEmblem";
import { useVictory, winnerFirst } from "../../lib/victory/useVictory";
import { classicWinner } from "../../lib/victory/winner";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { BackgroundMotion } from "../background/BackgroundMotion";
import { Decor } from "../decor/Decor";
import { Dialog } from "../Dialog";
import { Entrances } from "../entrance/Entrances";
import { ExitDialog, ExitIcon } from "../GameDialogs";
import { EndWindow, VictoryFirst } from "../mp/EndWindow";
import { LightningNews } from "../mp/LightningTiles";
import { Atmosphere } from "../season/Atmosphere";
import { ExitButton, TableControls } from "../ui/TableControls";
import { Presence } from "../usePresence";
import { WinnerGif } from "../WinnerGif";
import { SlamEffect } from "../SlamEffect";
import { ClassicHand, ClassicVerdict, HandBacks, TurnPill } from "./ClassicMySeat";
import { ClassicLine } from "./ClassicLine";
import { ClassicPanel } from "./ClassicPanel";
import { ClassicRulesDialog } from "./ClassicRulesDialog";
import { EndsSum } from "./EndsSum";
import { FivesLine } from "./FivesLine";
import { FivesPanel } from "./FivesPanel";
import { HandPoints, LookedHand } from "./HandPoints";
import { CLASSIC_EMBLEM_SRC } from "../../lib/classic/brand";
import { box, OpenTiles, OtherSeat, Profile, seatChip, type Person } from "./ClassicSeats";
import { LazyClassicTutorial } from "./tutorial/LazyClassicTutorial";
import { useTableViewport, type TableViewport } from "./useTableViewport";

export { CLASSIC_EMBLEM_SRC };

const STAGE = { width: DESKTOP.width, height: DESKTOP.height };

/** What each game's table has of its own: its places on a computer and the mark under its tiles. */
const TABLES: Readonly<Record<Rules, { readonly desktop: TablePlaces; readonly mark: string }>> = {
  classic: { desktop: DESKTOP, mark: CLASSIC_EMBLEM_SRC },
  fives: { desktop: FIVES_DESKTOP, mark: FIVES_TABLE_EMBLEM_SRC }
};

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
 * The table of Classic Domino or All Fives against bots (prototype `classic-table.html`): on a computer the Domino
 * Poker stage with the line snaking across its centre and the score where its info
 * panel is; on an upright phone the prototype's phone table. This is the
 * single-player table: it draws the match and sends what the player does; the
 * match itself is `useClassicSp`'s.
 */
export function ClassicTable({
  match,
  act,
  onDown,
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
  readonly match: SpMatch<MatchState>;
  readonly act: (action: SpAction) => void;
  /** Told whether every tile played has hit the table. */
  readonly onDown?: ((down: boolean) => void) | undefined;
  readonly me: Person;
  /** Who plays, for the tutorial of the first game of Classic. */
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
  const { rules } = match.game;
  const table = TABLES[rules];
  const { viewport, at } = useTablePlaces(table.desktop);
  const [leaving, setLeaving] = useState(false);
  const standings = standingsOf(match);
  // Decided once, as the match opens: the bots of the browser's first match of Classic, which may show the tutorial, stay plain to its end.
  const [bots] = useState(() => (rules === "fives" || tutorialUsed() ? classicBotLooks(match.settings.seed, match.settings.level) : PLAIN_BOTS));
  const played = spScene(match, me, bots);
  const moment = classicMoment(played, { result: standings !== null, countdown: null, fromStart: true });
  const looks = played.seats.map(({ person }) => person.loadout);
  const emblem = useSteadyEmblem(tableEmblem(table.mark, me.loadout), match.settings.seed);
  const victory = useVictory(moment, looks.map((look) => look?.victory), classicWinner(played, standings), useCueSounds(audio, moment, looks, emblem.item));
  const landing = useLanding(moment, winnerFirst(classicPlay(played)), victory.onCue, classicLightning(played));
  // Before the pause of the next bot begins, which waits for it.
  useLayoutEffect(() => onDown?.(landing.down), [onDown, landing.down]);
  const scene = landedScene(played, landing);
  // The hints of the first match of the game: until its places are shown.
  const tutorial = useTutorial(standings === null ? scene : null, player, rules);
  const who: SeatNames = { names: namesOf(scene), self: true };
  const winner = standings?.[0];
  const askToLeave = () => {
    audio.play("uiClick");
    if (standings === null) setLeaving(true);
    else onLeave();
  };

  return (
    <TableShell
      viewport={viewport}
      at={at}
      label={rules === "fives" ? fivesTexts(locale)("tableLabel") : t("tableLabel")}
      room="sp"
      decor="table"
      game={{ rules, audio, labels, locale }}
      exitLabel={labels.exit}
      onExit={askToLeave}
      outside={
        <>
          <SlamEffect moment={moment} play={landing.play} live onCue={landing.onCue} />
          <Entrances opening={classicBotsOpening(match.settings.seed, played, viewport.phone)} seats={[1, 2, 3, 0]} />
          <Presence open={leaving}>
            <ExitDialog audio={audio} labels={labels} onCancel={() => setLeaving(false)} onExit={onLeave} />
          </Presence>
          <VictoryFirst victory={victory} winner={classicWinner(scene, standings)} labels={labels}>
            <EndWindow open={standings !== null}>
              <MatchResult
                standings={standings ?? []}
                who={who}
                t={t}
                asking={asking}
                reached={rules === "fives" && winner !== undefined ? reachedWords(winner.seat, match.game.target, locale, who) : undefined}
                onPlayAgain={onPlayAgain}
                onLeave={onLeave}
              />
            </EndWindow>
          </VictoryFirst>
        </>
      }
    >
      <TileDown value={landing.down}>
        <TableContent
          scene={scene}
          at={at}
          t={t}
          locale={locale}
          phone={viewport.phone}
          emblem={emblem}
          tutorial={tutorial}
          onTap={(tile) => act({ type: "tap", tile })}
          onEnd={(end) => act({ type: "end", end })}
          onNext={() => act({ type: "next" })}
        />
      </TileDown>
    </TableShell>
  );
}

/** Whose rules the table's corner opens, and what they and the sound's button need. */
interface CornerGame {
  readonly rules: Rules;
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
}

/**
 * The page a Classic table stands on: the stage scaled to the window on a computer
 * with the buttons in the corner, the phone table with its own leave button on a
 * phone. `room`: the single-player room's background, or the multiplayer one's.
 * `decor`: what lies beside the table, if anything does. `game`: without it the
 * corner has the way out alone. `corner`: a computer's corner of the table's own, in
 * place of both. `outside`: what is drawn over the page, not scaled with the table
 * (dialogs).
 */
export function TableShell({
  viewport,
  at,
  label,
  room,
  decor,
  game,
  corner,
  exitLabel,
  onExit,
  outside,
  children
}: {
  readonly viewport: TableViewport;
  readonly at: TablePlaces;
  readonly label: string;
  readonly room: "sp" | "mp";
  readonly decor?: "waitingRoom" | "table";
  readonly game?: CornerGame;
  readonly corner?: ReactNode;
  readonly exitLabel: string;
  readonly onExit: () => void;
  readonly outside?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <main className={`gameShell ${room === "sp" ? "spRoomBg" : "mpRoomBg"} classicScreen`} data-phone={viewport.phone || undefined} aria-label={label}>
      <BackgroundMotion screen={room === "sp" ? "sp-room" : "mp-room"} />
      <Atmosphere place="table" />
      {decor && <Decor place={decor} full={false} />}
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
          {corner ??
            (game === undefined ? (
              <div className="safeControls">
                <ExitButton label={exitLabel} onExit={onExit} />
              </div>
            ) : (
              <Corner game={game} exitLabel={exitLabel} onExit={onExit} />
            ))}
        </>
      )}
      {outside}
    </main>
  );
}

/** The corner of a game's table, and the rules it opens. They hold nothing up: the game goes on under them. */
function Corner({ game: { rules, audio, labels, locale }, exitLabel, onExit }: { readonly game: CornerGame; readonly exitLabel: string; readonly onExit: () => void }) {
  const [reading, setReading] = useState(false);
  return (
    <>
      <TableControls
        audio={audio}
        labels={labels}
        onRules={() => {
          audio.play("uiClick");
          setReading(true);
        }}
        exitLabel={exitLabel}
        onExit={onExit}
      />
      <Presence open={reading}>
        <ClassicRulesDialog rules={rules} audio={audio} labels={labels} locale={locale} onClose={() => setReading(false)} />
      </Presence>
    </>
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

interface TableProps<Scene extends TableScene | FivesScene> {
  readonly scene: Scene;
  readonly at: TablePlaces;
  readonly t: ClassicTexts;
  readonly locale: Locale;
  readonly phone: boolean;
  readonly emblem: TableEmblem;
  /** The first game's tutorial while it runs at this table; `null` at every other table. */
  readonly tutorial?: TableTutorial | null;
  readonly onTap: (tile: Tile) => void;
  /** The end chosen for the picked tile: one of the ends the scene's game has. */
  readonly onEnd: (end: Scene extends FivesScene ? fives.Arm : End) => void;
  readonly onNext: () => void;
}

/** The table of either game. */
type AnyTable = TableProps<TableScene> | TableProps<FivesScene>;

const isFivesTable = (table: AnyTable): table is TableProps<FivesScene> => isFives(table.scene);

/**
 * Everything on the table during a match: the emblem and the line, the seats, the
 * player's hand (or a seat's backs for a spectator), the round's result, the side
 * panel. It draws a scene and sends back what the player does. In a player's first
 * match it also draws the tutorial's hint of the moment (`useTutorial`), whose own
 * code is asked for only then.
 */
export function TableContent<Scene extends TableScene | FivesScene>(table: TableProps<Scene>): ReactElement;
export function TableContent(table: AnyTable) {
  const { scene, at, t, locale, phone, emblem, tutorial = null, onTap, onNext } = table;
  /** The tile of the hand that the mouse or the keyboard is on, at an All Fives table. */
  const [looked, setLooked] = useState<Tile | null>(null);
  const { view, hand, seats, lightning } = scene;
  const verdict = gainVerdict(scene.verdict);
  const who: SeatNames = { names: namesOf(scene), self: scene.self };
  const chip = (seat: 0 | 1 | 2 | 3) =>
    seatChip({ seat, passing: view.passing === seat, verdict, seconds: scene.clock?.seat === seat ? scene.clock.seconds : null, t });
  return (
    <>
      <EmblemPicture className="classicEmblem" emblem={emblem} style={box(at.emblem)} round={{ isOver: scene.verdict !== null }} />
      <Line table={table} looked={looked} />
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
        <BottomHand scene={scene} at={at} t={t} locale={locale} phone={phone} onTap={onTap} onLook={setLooked} />
      ) : (
        <RoundEnd scene={scene} verdict={verdict} who={who} at={at} t={t} locale={locale} onNext={onNext} />
      )}
      {hand.myTurn ? <TurnPill places={at} choosing={hand.picked !== null} t={t} /> : null}
      {isFives(scene) && !view.open ? <EndsSum laid={scene.view.laid} places={at} phone={phone} t={fivesTexts(locale)} /> : null}
      <Panel scene={scene} at={at} t={t} locale={locale} />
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
function Line({ table, looked }: { readonly table: AnyTable; readonly looked: Tile | null }) {
  if (isFivesTable(table)) return <FivesTiles table={table} looked={looked} />;
  const { scene, at, onEnd, t } = table;
  return (
    <>
      {/* The drawn tiles say nothing to a screen reader: what can be played on the line is told here. */}
      <p className="srOnly">{endsWords(scene.view, t)}</p>
      <ClassicLine view={scene.view} box={at.line} seats={scene.seats} choosing={scene.hand.picked !== null} onEnd={onEnd} t={t} />
    </>
  );
}

/** All Fives' tiles, and where the picked tile can go, or else the one the player looks at. */
function FivesTiles({ table: { scene, at, locale, onEnd }, looked }: { readonly table: TableProps<FivesScene>; readonly looked: Tile | null }) {
  const { view, seats, hand } = scene;
  const t = fivesTexts(locale);
  const shown = hand.picked ?? looked;
  const tilePlaces = shown !== null && hand.playable.some((tile) => tileEquals(tile, shown)) ? placesOf(shown, view.laid) : [];
  return (
    <>
      <p className="srOnly">{fivesEndsWords(view, t)}</p>
      <FivesLine view={view} box={at.line} seats={seats} tilePlaces={tilePlaces} choosing={hand.picked !== null} onEnd={onEnd} t={t} />
    </>
  );
}

/** The name of a seat that is not the player's own; `null` for that one. */
const otherName = ({ names, self }: SeatNames, seat: number): string | null => (self && seat === 0 ? null : (names[seat] ?? null));

/** The hand at the bottom while the round goes on: the player's own, or the backs of a seat one watches. */
function BottomHand({
  scene,
  at,
  t,
  locale,
  phone,
  onTap,
  onLook
}: Pick<TableProps<TableScene | FivesScene>, "scene" | "at" | "t" | "locale" | "phone" | "onTap"> & { readonly onLook: (tile: Tile | null) => void }) {
  const {
    view: {
      hands: [bottom]
    },
    seats: [{ person }],
    hand,
    lightning
  } = scene;
  if (typeof bottom === "number") return <HandBacks count={bottom} opened={openTilesOf(lightning, 0)} person={person} places={at} phone={phone} locale={locale} isTurn={scene.view.turn === 0} />;
  const tiles = (
    <ClassicHand hand={bottom} places={at} playable={hand.playable} myTurn={hand.myTurn} picked={hand.picked} lightning={lightning} look={person.loadout} onTap={onTap} t={t} locale={locale} />
  );
  if (!isFives(scene)) return tiles;
  return (
    <LookedHand hand={bottom} onLook={onLook}>
      {tiles}
      <HandPoints hand={bottom} laid={scene.view.laid} play={hand} charged={lightning.charged} places={at} phone={phone} />
    </LookedHand>
  );
}

/** The round's result in the hand's place, and the tiles the player was left with. */
function RoundEnd({
  scene,
  verdict,
  who,
  at,
  t,
  locale,
  onNext
}: Pick<TableProps<TableScene | FivesScene>, "scene" | "at" | "t" | "locale" | "onNext"> & { readonly verdict: Verdict; readonly who: SeatNames }) {
  const [bottom] = scene.view.hands;
  const words = roundEndWords(scene, t, locale, who);
  return (
    <>
      {typeof bottom === "number" ? null : <OpenTiles hand={bottom} stack={at.myOpen} look={scene.seats[0].person.loadout} />}
      {words === null ? null : (
        <ClassicVerdict verdict={verdict} words={words} fives={isFives(scene)} places={at} last={scene.lastRound} onward={scene.onward} onNext={onNext} t={t} />
      )}
    </>
  );
}

/** How the round ended, in the words of its game; `null` while it is played. */
function roundEndWords(scene: TableScene | FivesScene, t: ClassicTexts, locale: Locale, who: SeatNames): VerdictWords | null {
  if (isFives(scene)) return scene.verdict === null ? null : fivesVerdictWords(scene.verdict, scene.target, t, locale, who);
  return scene.verdict === null ? null : verdictWords(scene.verdict, t, locale, who);
}

/** The side panel of either game. */
function Panel({ scene, at, t, locale }: { readonly scene: TableScene | FivesScene; readonly at: TablePlaces; readonly t: ClassicTexts; readonly locale: Locale }) {
  return isFives(scene) ? <FivesPanel scene={scene} places={at} t={t} locale={locale} /> : <ClassicPanel scene={scene} places={at} t={t} />;
}

/** The hint of the moment in a player's first match of the game. */
function Hints({ tutorial, scene, at, locale }: { readonly tutorial: TableTutorial | null; readonly scene: TableScene | FivesScene; readonly at: TablePlaces; readonly locale: Locale }) {
  if (tutorial === null) return null;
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

/** The single-player match's places, and what next. `reached`: All Fives says under the winner that they reached the target. */
export function MatchResult({
  standings,
  who,
  t,
  asking,
  reached,
  onPlayAgain,
  onLeave
}: {
  readonly standings: readonly Place[];
  readonly who: SeatNames;
  readonly t: ClassicTexts;
  readonly asking: boolean;
  readonly reached?: string | undefined;
  readonly onPlayAgain: () => void;
  readonly onLeave: () => void;
}) {
  return (
    <Dialog ariaLabelledBy="classic-result-title" className="alertDialog summaryDialog classicResult" onEscape={onLeave}>
      <h2 id="classic-result-title">{t("gameOver")}</h2>
      <div className="winnerBanner">
        {winnerLine(standings, who, t)}
        {reached === undefined ? null : <span className="fivesReached">{reached}</span>}
      </div>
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
