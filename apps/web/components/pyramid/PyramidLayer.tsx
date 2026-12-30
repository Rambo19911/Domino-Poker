"use client";

import { COVERS, LEVELS, type Level } from "@domino-poker/core/pyramid";
import { PYRAMID_CLEAR_COINS, type PublicKey, type PyramidDay } from "@domino-poker/shared";
import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import type { ArenaViewer } from "../../lib/boss/bossArena";
import { piecesOf } from "../../lib/crystal/frozenCrest";
import { cupTexts } from "../../lib/cup/texts";
import type { Locale } from "../../lib/i18n";
import { PYRAMID_EMBLEM_SRC } from "../../lib/pyramid/brand";
import { bestRows, clearedLine, standingOf, type Standing } from "../../lib/pyramid/dayView";
import { clockText as gameClock } from "../../lib/pyramid/hint";
import { pyramidTexts, type PyramidTexts } from "../../lib/pyramid/texts";
import type { PyramidToday } from "../../lib/pyramid/usePyramidDay";
import { useLoadout } from "../../lib/store/LoadoutContext";
import { useWornCrest } from "../../lib/teams/useWornCrest";
import { layerOrigin, useLayerEscape, useTopBarReserve } from "../boss/arenaLayer";
import { clockText, Countdown } from "../Countdown";
import type { ArenaOrigin } from "../cup/CupArena";
import { Decor } from "../decor/Decor";
import { HiddenTile } from "../DominoTileView";
import { Button } from "../ui/Button";
import { PresenceContext } from "../usePresence";
import { WheelDock } from "../WheelDock";
import { BestOfDay, PYRAMID_NAME } from "./PyramidPanel";
import { usePyramidRules } from "./PyramidRulesDialog";

/** What can be played from the layer. A button without its action can not be pressed. */
export interface PyramidActions {
  /** The day's pyramid: to open it, to go on with it, or once more after its result. */
  readonly onPlay?: () => void | Promise<void>;
  readonly onPractice?: (level: Level) => void;
}

interface LayerProps extends PyramidActions {
  readonly locale: Locale;
  readonly viewer: ArenaViewer;
  /** Whose row of the list is marked; `null`: a guest. */
  readonly own: PublicKey | null;
  readonly day: PyramidToday;
  readonly origin: ArenaOrigin;
  readonly onClose: () => void;
}

/** So many of the best can be listed before the list, with a guest's line under it, comes near the row of tiles at the foot of the layer. */
const CLEAR_OF_TILES = 6;

/**
 * The Daily Pyramid's own layer over the lobby, as the cup's is (its look is the cup's `.cupArena`):
 * practice, the day's pyramid, and the best of the day. The lobby's wheel docks into its corner and leads back.
 */
export function PyramidLayer({ locale, viewer, own, day: today, origin, onClose, onPlay, onPractice }: LayerProps) {
  const presence = useContext(PresenceContext);
  const t = useMemo(() => pyramidTexts(locale), [locale]);
  const layer = useMemo(() => cupTexts(locale), [locale]);
  const section = useRef<HTMLElement | null>(null);
  const reserve = useTopBarReserve();
  const [openRules, rules] = usePyramidRules(locale);

  // Focus moves into the layer as it opens, to the way back.
  useEffect(() => section.current?.querySelector<HTMLElement>(".cupDock")?.focus({ preventScroll: true }), []);
  useLayerEscape(onClose);

  const style = { ...layerOrigin(origin), ...(reserve === null ? {} : { "--cup-top-reserve": `${reserve}px` }) } as CSSProperties;
  return (
    <>
      <section ref={section} className="cupArena pyramidLayer" data-state={presence} style={style} aria-labelledby="pyramid-layer-title" inert={presence === "closing"}>
        <WheelDock label={layer("backToLobby")} caption={layer("lobby")} onClick={onClose} />

        <div className="cupStage">
          <div className="cupPanel" data-frame="corners">
            <header className="cupHead bossHead">
              <img src={PYRAMID_EMBLEM_SRC} alt="" width={881} height={881} draggable={false} />
              <h2 id="pyramid-layer-title">{PYRAMID_NAME}</h2>
              <Button className="pyrHow" variant="text" onClick={openRules}>
                {t("howToPlay")}
              </Button>
            </header>

            <div className="cupBody bossBody">
              <div className="pyrPage">
                <Today today={today} viewer={viewer} locale={locale} t={t} onPlay={onPlay} />
                <Practice t={t} onPractice={onPractice} />
                <Best today={today} viewer={viewer} own={own} t={t} />
              </div>
            </div>
            {today.data.status === "ready" ? <Decor place="pyramidLobby" full={bestRows(today.data.day).length > CLEAR_OF_TILES} /> : null}
          </div>
        </div>
      </section>
      {rules}
    </>
  );
}

/** From the easiest, with what a level is in a word. */
const LEVEL_ROWS = [
  ["easy", "easyAbout"],
  ["normal", "normalAbout"],
  ["hard", "hardAbout"]
] as const satisfies readonly (readonly [Level, string])[];

function Practice({ t, onPractice }: { readonly t: PyramidTexts; readonly onPractice: PyramidActions["onPractice"] }) {
  return (
    <section className="pyrPracticeColumn">
      <h3>{t("practice")}</h3>
      <p>{t("practiceAbout")}</p>
      <ul className="pyrLevels">
        {LEVEL_ROWS.map(([level, about]) => (
          <li key={level}>
            <button className="pyrLevel" type="button" disabled={onPractice === undefined} onClick={() => onPractice?.(level)}>
              <b>{t(level)}</b>
              <small>{t(about)}</small>
              <span className="pyrLevelPockets" aria-hidden="true">
                {Array.from({ length: LEVELS[level] }, (_, pocket) => (
                  <i key={pocket} />
                ))}
              </span>
            </button>
            <Decor place="pyramidLevel" full={false} />
          </li>
        ))}
      </ul>
    </section>
  );
}

interface TodayProps {
  readonly today: PyramidToday;
  readonly viewer: ArenaViewer;
  readonly locale: Locale;
  readonly t: PyramidTexts;
  readonly onPlay: PyramidActions["onPlay"];
}

function Today(props: TodayProps) {
  const { today, t } = props;
  const standing = standingOf(today.data);
  const isCleared = standing.kind === "cleared";
  return (
    <section className="pyrToday">
      <h3>{t(isCleared ? "cleared" : "today")}</h3>
      <p>{isCleared ? clearedLine(standing, t) : t("todayAbout", { tiles: COVERS.length })}</p>
      <div className="pyrHero">
        {isCleared ? <img src={PYRAMID_EMBLEM_SRC} alt="" width={881} height={881} draggable={false} /> : <FaceDown />}
        <Decor place="pyramidToday" full={false} />
      </div>
      {today.data.status === "failed" ? <NotLoaded onRetry={today.refresh} t={t} /> : <ToPlay {...props} day={today.data.status === "ready" ? today.data.day : null} standing={standing} />}
    </section>
  );
}

const PLAY_WORD = { new: "play", open: "continue", cleared: "playAgain" } as const satisfies Record<Standing["kind"], string>;

/** Under the tiles or the emblem: the numbers, the button, and what an account is told before it plays. `day`: `null` until the server has answered. */
function ToPlay({ today, day, standing, viewer, locale, t, onPlay }: TodayProps & { readonly day: PyramidDay | null; readonly standing: Standing }) {
  const kind = standing.kind;
  const [busy, play] = useWaiting(onPlay);
  const isTold = viewer === "account" && kind !== "cleared";
  return (
    <>
      <Figures day={day} standing={standing} t={t} />
      <Button className="cupAction pyrPlay" variant={kind === "cleared" ? "text" : "secondary"} loading={busy} disabled={onPlay === undefined || day === null} onClick={play}>
        {t(PLAY_WORD[kind])}
      </Button>
      {isTold && kind === "new" ? <p className="pyrNext">{t("clockLine")}</p> : null}
      <p className="pyrNext">
        {isTold ? `${t("coinsLine", { coins: PYRAMID_CLEAR_COINS })} ` : null}
        {day === null ? null : <NextIn until={day.endsAt} now={today.serverNow} locale={locale} t={t} />}
      </p>
    </>
  );
}

/** How many tiles lie in each row of the pyramid. */
const ROWS = [1, 2, 3, 4, 5, 6, 7] as const;

/** The day's tiles before they may be seen, with the back the player wears. */
function FaceDown() {
  const worn = useLoadout();
  const crest = useWornCrest(worn)?.code;
  return (
    <div className="pyrFaceDown" aria-hidden="true">
      {ROWS.map((count) => (
        <div key={count}>
          {piecesOf(count).map((piece) => (
            <HiddenTile key={piece} orientation="horizontal" back={worn.back} crest={crest} piece={piece} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** The par's place is kept until it is known. */
function Figures({ day, standing, t }: { readonly day: PyramidDay | null; readonly standing: Standing; readonly t: PyramidTexts }) {
  const parFigure = (
    <span>
      <b>{day?.par ?? "\u00a0"}</b>
      {t("par")}
    </span>
  );
  if (standing.kind !== "cleared") return <div className="pyrPar">{parFigure}</div>;
  return (
    <div className="pyrPar">
      <span>
        <b>{standing.parks}</b>
        {t("yourParks")}
      </span>
      {parFigure}
      <span>
        <b>{gameClock(standing.timeMs)}</b>
        {t("time")}
      </span>
    </div>
  );
}

/** A button's action, and whether what it asked for is still on its way. */
export function useWaiting(action: (() => void | Promise<void>) | undefined): readonly [busy: boolean, run: () => void] {
  const [busy, setBusy] = useState(false);
  const run = async (): Promise<void> => {
    setBusy(true);
    await action?.();
    setBusy(false);
  };
  return [busy, () => void run()];
}

function NextIn({ until, now, locale, t }: { readonly until: number; readonly now: () => number; readonly locale: Locale; readonly t: PyramidTexts }) {
  return (
    <span role="timer">
      <Countdown until={until} now={now}>
        {(parts) => t("nextIn", { time: clockText(parts, (days) => cupTexts(locale)("daysShort", { days })) })}
      </Countdown>
    </span>
  );
}

function NotLoaded({ onRetry, t }: { readonly onRetry: () => Promise<void>; readonly t: PyramidTexts }) {
  const [busy, retry] = useWaiting(onRetry);
  return (
    <>
      <p className="pyrFailed" role="alert">
        {t("loadFailed")}
      </p>
      <Button className="cupAction pyrPlay" variant="secondary" loading={busy} onClick={retry}>
        {t("tryAgain")}
      </Button>
    </>
  );
}

function Best({ today: { data }, viewer, own, t }: { readonly today: PyramidToday; readonly viewer: ArenaViewer; readonly own: PublicKey | null; readonly t: PyramidTexts }) {
  const rows = data.status === "ready" ? bestRows(data.day) : null;
  return (
    <section className="pyrBest">
      {rows === null ? <h3>{t("best")}</h3> : <BestOfDay rows={rows} own={own} t={t} />}
      <p className="pyrBestAbout">{t("bestAbout")}</p>
      {viewer === "guest" ? <p className="pyrGuest">{t("guestLine")}</p> : null}
      <div className="pyrRest">{rows === null ? null : <Decor place="pyramidBest" full={rows.length > 0} />}</div>
    </section>
  );
}
