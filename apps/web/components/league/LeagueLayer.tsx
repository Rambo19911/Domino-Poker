"use client";

import { league } from "@domino-poker/shared";
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";

import { ordinal } from "../../lib/cup/ordinal";
import type { AppStrings, Locale } from "../../lib/i18n";
import { COLUMN, LEAGUE_EMBLEM } from "../../lib/league/leaguePictures";
import { daysShown, gaugeOf, goalOf, weekdayOf, type DayShown, type Goal, type LeagueDay, type OwnWeek } from "../../lib/league/ownWeek";
import { leagueTexts, type LeagueTexts } from "../../lib/league/texts";
import { useLeague, type LeagueNow } from "../../lib/league/useLeague";
import { isFirstTop, useWeekEnd } from "../../lib/league/useWeekEnd";
import { useSwitches } from "../../lib/switches/useSwitches";
import { withNodes } from "../../lib/teams/withNodes";
import { formatNumber } from "../../lib/text/format";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { CoinGif } from "../CoinGif";
import { clockText, Countdown } from "../Countdown";
import { Dialog } from "../Dialog";
import { DominoTileView } from "../DominoTileView";
import { PlayerWindows } from "../profile/PlayerWindows";
import { HelpIcon } from "../RulesDialog";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { Presence } from "../usePresence";
import { Sum } from "./DayResult";
import { FirstTop } from "./FirstTop";
import { LeagueGroup } from "./LeagueGroup";
import { LeagueRulesDialog } from "./LeagueRulesDialog";
import { WeekEnd } from "./WeekEnd";

const { LEAGUE_CONFIG, LEAGUE_LEVELS } = league;

export interface LeagueLayerProps {
  readonly token: string | null;
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  /** Goes to the day's game; undefined: the player has another table to be at. */
  readonly onPlay: (() => void) | undefined;
  readonly onClose: () => void;
}

/** The weekly league: the ten levels as stairs, the player's week under them, and their group beside it. How the last week ended comes first, once. */
export function LeagueLayer({ token, audio, labels, locale, onPlay, onClose }: LeagueLayerProps) {
  const t = useMemo(() => leagueTexts(locale), [locale]);
  const now = useLeague(token);
  const { shown: ended, isAsked, onDone } = useWeekEnd(now, token);
  const [isTopSeen, setIsTopSeen] = useState(false);
  const isTop = ended !== null && isFirstTop(ended.closed) && !isTopSeen;
  const playClick = (): void => audio.play("uiClick");
  const press = (go: () => void) => (): void => {
    playClick();
    go();
  };
  return (
    <PlayerWindows labels={labels} playClick={playClick} inPlace>
      <Presence open={isTop}>
        <FirstTop token={token} playClick={playClick} locale={locale} t={t} onDone={() => setIsTopSeen(true)} />
      </Presence>
      <Presence open={ended !== null && !isTop}>
        {ended && <WeekEnd ended={ended} token={token} playClick={playClick} labels={labels} locale={locale} t={t} onDone={press(onDone)} />}
      </Presence>
      {ended === null ? <League now={now} isAsked={isAsked} press={press} audio={audio} labels={labels} locale={locale} t={t} onPlay={onPlay} onClose={onClose} /> : null}
    </PlayerWindows>
  );
}

interface LeagueProps extends Pick<LeagueLayerProps, "audio" | "labels" | "locale" | "onPlay" | "onClose"> {
  readonly now: LeagueNow;
  /** The end of the last week may have to be shown first. */
  readonly isAsked: boolean;
  /** With the sound of a press. */
  readonly press: (go: () => void) => () => void;
  readonly t: LeagueTexts;
}

function League({ now, isAsked, press, audio, labels, locale, t, onPlay, onClose }: LeagueProps) {
  const [isRulesOpen, setIsRulesOpen] = useState(false);
  const { me } = now;
  const week = me?.status === "open" && !isAsked ? me : null;
  return (
    <>
      <Dialog ariaLabelledBy="league-title" className="leagueDialog" onEscape={press(onClose)}>
        <header className="lgHead">
          <h2 id="league-title">{t("title")}</h2>
          {week === null ? null : <p>{timed(t("endsIn"), week.weekEndsAt, now.now, locale)}</p>}
          <IconButton label={t("rules")} onClick={press(() => setIsRulesOpen(true))}>
            <HelpIcon />
          </IconButton>
          <IconButton label={labels.close} onClick={press(onClose)}>
            <CloseIcon />
          </IconButton>
        </header>
        {week === null ? (
          <Unknown now={now} t={t} retry={<Button variant="secondary" onClick={press(now.refresh)}>{labels.leaderboardRetry}</Button>} />
        ) : (
          <div className="lgPane">
            <Standing week={week} locale={locale} t={t} />
            <Stairs level={week.level} t={t} />
            <section className="lgBand">
              <Points week={week} locale={locale} t={t} />
              <Days week={week} locale={locale} t={t} />
              <Today week={week} now={now.now} labels={labels} locale={locale} t={t} onPlay={onPlay === undefined ? undefined : press(onPlay)} />
            </section>
            <LeagueGroup rows={now.group?.rows ?? null} labels={labels} locale={locale} t={t} />
          </div>
        )}
      </Dialog>
      <Presence open={isRulesOpen}>
        <LeagueRulesDialog audio={audio} labels={labels} locale={locale} t={t} onClose={() => setIsRulesOpen(false)} />
      </Presence>
    </>
  );
}

/** A text with the time that is left in its hole. */
const timed = (text: string, until: number, now: () => number, locale: Locale): ReactNode =>
  withNodes(text, { time: <b><Countdown until={until} now={now}>{(parts) => clockText(parts, locale)}</Countdown></b> });

/** The server is still counting, or has not answered. */
function Unknown({ now: { me, hasFailed }, t, retry }: { readonly now: LeagueNow; readonly t: LeagueTexts; readonly retry: ReactNode }) {
  const isCounting = me?.status === "counting";
  return (
    <div className="lgUnknown" aria-busy={!isCounting && !hasFailed}>
      <img src={LEAGUE_EMBLEM} alt="" draggable={false} />
      {isCounting ? <p role="status">{t("counting")}</p> : null}
      {!isCounting && hasFailed ? (
        <>
          <p role="alert">{t("loadFailed")}</p>
          {retry}
        </>
      ) : null}
    </div>
  );
}

interface PartProps {
  readonly week: OwnWeek;
  readonly locale: Locale;
  readonly t: LeagueTexts;
}

function Standing({ week: { level, standing }, locale, t }: PartProps) {
  return (
    <div className="lgStanding">
      <h3>{t("level", { level })}</h3>
      {standing === null ? null : (
        <p>{standing.people === 1 ? t("onlyOne") : withNodes(t("placeOf", { count: standing.people }), { place: <b>{ordinal(locale, standing.place)}</b> })}</p>
      )}
    </div>
  );
}

const TILES = LEAGUE_LEVELS.map(({ tile }) => {
  const [side1, side2] = tile.split("-").map(Number) as [number, number];
  return { name: tile, tile: { side1, side2 } };
});

function Stairs({ level, t }: { readonly level: number; readonly t: LeagueTexts }) {
  return (
    <ol className="lgStairs" aria-label={t("levels")} style={{ "--own": level - 1, "--column": `url("${COLUMN}")` } as CSSProperties}>
      {TILES.map(({ name, tile }, nth) => (
        <li key={name} aria-label={t("levelTile", { level: nth + 1, tile: name })} aria-current={nth + 1 === level || undefined} data-is={nth + 1 === level ? "own" : nth + 1 < level ? "below" : "above"} style={{ "--n": nth } as CSSProperties}>
          <span className="lgTile" aria-hidden="true">
            <DominoTileView tile={tile} isStill />
          </span>
          <span className="lgColumn" aria-hidden="true" />
          <b aria-hidden="true">{nth + 1}</b>
        </li>
      ))}
    </ol>
  );
}

/** The week's points on the way to the two numbers that count, and what there is to do with them. */
function Points({ week, locale, t }: PartProps) {
  const { points, today, stay, up, afterUp } = gaugeOf(week);
  return (
    <div className="lgGauge">
      <p className="lgPoints">{big(t("points", { count: week.points }), formatNumber(locale, week.points))}</p>
      <GoalWords goal={goalOf(week)} t={t} />
      <div className="lgTrack" aria-hidden="true">
        <span className="lgFill" style={{ width: `${points}%` }}>
          <i style={{ width: `${points === 0 ? 0 : (100 * today) / points}%` }} />
        </span>
        {stay === null ? null : <span className="lgMark" style={{ left: `${stay}%` }} />}
        {up === null ? null : <span className="lgMark" data-up="" style={{ left: `${up}%` }} />}
      </div>
      <div className="lgMarks">
        {stay === null ? null : <span style={{ right: `${100 - stay}%` }}><b>{formatNumber(locale, week.stay!.at)}</b> {t("markStay")}</span>}
        {up === null ? null : <div data-up="" style={{ "--before": `${stay ?? 0}%`, "--after": `${afterUp}%` } as CSSProperties}><span><b>{formatNumber(locale, week.up!.at)}</b> {t("markUp")}</span></div>}
      </div>
    </div>
  );
}

/** A text with its number large. */
function big(text: string, number: string): ReactNode {
  const [before, ...after] = text.split(number);
  return <>{before}<b>{number}</b>{after.join(number)}</>;
}

function GoalWords({ goal: { next, best }, t }: { readonly goal: Goal; readonly t: LeagueTexts }) {
  return (
    <div className="lgGoal">
      {next === null ? null : <p>{"missing" in next ? t(next.is, { missing: next.missing }) : t(next.is, { best: LEAGUE_CONFIG.bestUp })}</p>}
      {best === null ? null : <p>{best.is === "beaten" ? t("newBestWeek") : t("bestWeek", { points: best.points })}</p>}
    </div>
  );
}

/** The seven days, and the coins that enough of them bring. */
function Days({ week, locale, t }: PartProps) {
  const { days, today, prize } = week;
  const shown = daysShown(week);
  return (
    <div className="lgDays">
      <ol>
        {days.map(({ day }, nth) => (
          <li key={day} aria-current={day === today || undefined} aria-label={spoken(shown[nth]!, weekdayOf(locale, day, "long"), t)} data-is={shown[nth]!.is}>
            <span>{weekdayOf(locale, day, "narrow")}</span>
            <b>{written(shown[nth]!, locale)}</b>
          </li>
        ))}
      </ol>
      <p className="lgPrize" role="group" aria-label={t("prize")}>
        <span className="lgCoins"><CoinGif />{formatNumber(locale, prize.whole)}</span>
        <span>{t("daysDone", { done: prize.done, days: prize.days })}</span>
      </p>
    </div>
  );
}

function spoken(shown: DayShown, day: string, t: LeagueTexts): string | undefined {
  if (shown.is === "points") return t("dayPoints", { day, count: shown.points });
  return shown.is === "missed" ? t("dayMissed", { day }) : undefined;
}

function written(shown: DayShown, locale: Locale): string {
  if (shown.is === "points") return formatNumber(locale, shown.points);
  return shown.is === "missed" ? "–" : "·";
}

interface TodayProps extends PartProps {
  readonly now: () => number;
  readonly labels: AppStrings;
  readonly onPlay: (() => void) | undefined;
}

/** The day's game: the way to it, or what it has brought. */
function Today({ week, now, labels, locale, t, onPlay }: TodayProps) {
  const { isOn } = useSwitches();
  const day = week.days.find((one) => one.day === week.today);
  if (day === undefined) return null;
  const till = (key: "endsIn" | "nextGame"): ReactNode => <p className="lgNext">{timed(t(key), week.dayEndsAt, now, locale)}</p>;
  switch (day.state) {
    case "counted":
      return (
        <div className="lgToday">
          <p className="lgResult">{withNodes(t("todayResult"), { points: <b>{formatNumber(locale, day.points)}</b> })}</p>
          <Sum day={day} labels={labels} locale={locale} t={t} />
          {till("nextGame")}
        </div>
      );
    case "counting":
      return (
        <div className="lgToday">
          <p role="status">{t("pointsSoon")}</p>
          {till("nextGame")}
        </div>
      );
    default: {
      const refused = whyNot(day, isOn("league"), onPlay !== undefined);
      return (
        <div className="lgToday">
          {refused === null ? <Button onClick={onPlay}>{day.state === "playing" ? t("goOn", { round: day.round }) : t("play", { rounds: LEAGUE_CONFIG.rounds })}</Button> : <p>{t(refused)}</p>}
          {till("endsIn")}
        </div>
      );
    }
  }
}

/** A game that has begun is finished also while the league is switched off. */
function whyNot({ state }: LeagueDay, isOn: boolean, isFree: boolean): "leagueOff" | "otherTable" | null {
  if (state === "off" || (state === "open" && !isOn)) return "leagueOff";
  return isFree ? null : "otherTable";
}
