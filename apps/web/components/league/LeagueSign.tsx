"use client";

import { league } from "@domino-poker/shared";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import type { UseAuthUser } from "../../lib/auth/useAuthUser";
import { ordinal } from "../../lib/cup/ordinal";
import { useKnown } from "../../lib/friends/latestAnswer";
import type { Locale } from "../../lib/i18n";
import { whenIdle } from "../../lib/idle";
import { LEAGUE_EMBLEM, medalOf } from "../../lib/league/leaguePictures";
import type { OwnWeek } from "../../lib/league/ownWeek";
import type { leagueTexts, LeagueTexts } from "../../lib/league/texts";
import { myLeague, useLeague } from "../../lib/league/useLeague";
import { useSwitches } from "../../lib/switches/useSwitches";
import { shortDays, type CountdownParts } from "../../lib/text/format";
import { intlTags } from "../../lib/text/translate";
import { Countdown } from "../Countdown";

/** Where it stands: at the left end of the top row, or on a phone, whose row is full, beside the coins. */
type SignPlace = "bar" | "purse";
const LOOK: Readonly<Record<SignPlace, string>> = { bar: "lobbyLeague lobbyLeagueBar", purse: "lobbyLeague lobbyLeaguePurse" };

/** An account's week. `week`: null while the server is counting, or has not answered. `now`: the server's clock. */
interface OwnNow {
  readonly week: OwnWeek | null;
  readonly now: () => number;
}

/** What the lobby shows of the league. `waiting`: nobody knows yet who looks and how their week stands, so it is an empty place. */
type SignNow = { readonly is: "waiting" } | { readonly is: "guest"; readonly t: LeagueTexts } | ({ readonly is: "player"; readonly t: LeagueTexts } & OwnNow);
const WAITING: SignNow = { is: "waiting" };

/** The league as the lobby shows it, once for both places; null: it is switched off. The window asks for itself while it is open. */
export function useLeagueSign({ status, getToken }: Pick<UseAuthUser, "status" | "getToken">, isWindowOpen: boolean, locale: Locale): SignNow | null {
  const { isSettled, isOn } = useSwitches();
  const isThere = isSettled && isOn("league");
  const own = useOwnNow((isThere && status === "authenticated" && getToken()) || null, isWindowOpen);
  const t = useLeagueWords(isThere, locale);
  if (!isOn("league")) return null;
  if (t === null) return WAITING;
  if (status === "anonymous") return { is: "guest", t };
  return own === null ? WAITING : { is: "player", t, ...own };
}

/** Null: there is no account, or the server is still asked. */
function useOwnNow(token: string | null, isWindowOpen: boolean): OwnNow | null {
  const { hasFailed } = useLeague(isWindowOpen ? null : token);
  const me = useKnown(myLeague, token);
  const ahead = me?.ahead ?? 0;
  const now = useCallback(() => Date.now() + ahead, [ahead]);
  if (token === null || (me === null && !hasFailed && !isWindowOpen)) return null;
  return { week: me?.status === "open" ? me : null, now };
}

/** Once they have come they are kept: the lobby comes back after every game. */
let known: typeof leagueTexts | null = null;

/** All languages of the league come in a file of their own, and nothing of the lobby's first picture waits behind it. */
function useLeagueWords(isWanted: boolean, locale: Locale): LeagueTexts | null {
  const [words, setWords] = useState(() => known);
  useEffect(() => {
    if (!isWanted || words !== null) return undefined;
    return whenIdle(() => {
      import("../../lib/league/texts").then(
        (texts) => {
          known = texts.leagueTexts;
          setWords(() => known);
        },
        // Without a connection the league cannot be opened either.
        () => undefined
      );
    });
  }, [isWanted, words]);
  return isWanted && words !== null ? words(locale) : null;
}

/** The way to the weekly league: the medal of the player's level, their place in the group and the time that is left. */
export function LeagueSign({ place, sign, locale, onOpen }: {
  readonly place: SignPlace;
  readonly sign: SignNow | null;
  readonly locale: Locale;
  readonly onOpen: () => void;
}) {
  if (sign === null) return null;
  const button = { place, onOpen };
  if (sign.is === "waiting") return <SignButton {...button} />;
  const { t } = sign;
  const title = t("sign");
  // A guest has no coins to stand beside.
  if (sign.is === "guest") return place === "purse" ? null : <SignButton {...button} name={title} medal={medalOf(1, "small")}><b>{title}</b></SignButton>;
  const { week, now } = sign;
  if (week === null) return <SignButton {...button} name={title} medal={LEAGUE_EMBLEM} />;
  return (
    <Countdown until={week.weekEndsAt} now={now}>
      {(parts) => <WeekButton {...button} title={title} week={week} left={shortLeft(parts, locale)} locale={locale} t={t} />}
    </Countdown>
  );
}

const { LEAGUE_LEVELS } = league;

/** An account's own week. */
function WeekButton({ week, left, locale, t, ...button }: Pick<SignButtonProps, "place" | "title" | "onOpen"> & { readonly week: OwnWeek; readonly left: string; readonly locale: Locale; readonly t: LeagueTexts }) {
  const { level, standing } = week;
  const place = standing === null ? null : ordinal(locale, standing.place);
  const isToPlay = waitsToday(week);
  const said = [
    ...(place === null ? [] : [t("signSpoken", { tile: LEAGUE_LEVELS[level - 1]!.tile, place, time: left })]),
    ...(isToPlay ? [t("signNotPlayed")] : [])
  ];
  return (
    <SignButton {...button} name={said.join(". ") || t("sign")} medal={medalOf(level, "small")} hasDot={isToPlay}>
      {place === null ? null : <b>{place}</b>}
      <small>{left}</small>
    </SignButton>
  );
}

/** The day's game can be played, or gone on with. */
function waitsToday({ days, today }: OwnWeek): boolean {
  const state = days.find(({ day }) => day === today)?.state;
  return state === "open" || state === "playing";
}

/** The time that is left in the fewest signs: "2d 14h", in the last day "14h", in the last hour "43m". */
function shortLeft({ days, hours, minutes }: CountdownParts, locale: Locale): string {
  const short = (value: number, unit: "hour" | "minute"): string =>
    new Intl.NumberFormat(intlTags(locale), { style: "unit", unit, unitDisplay: "narrow" }).format(value).replace(/\s/gu, "");
  if (days > 0) return [shortDays(locale, days), ...(hours > 0 ? [short(hours, "hour")] : [])].join(" ");
  return hours > 0 ? short(hours, "hour") : short(minutes, "minute");
}

interface SignButtonProps {
  readonly place: SignPlace;
  /** What is read aloud; without it the button is an empty place. */
  readonly name?: string;
  readonly title?: string;
  readonly medal?: string;
  readonly hasDot?: boolean;
  readonly onOpen: () => void;
  readonly children?: ReactNode;
}

function SignButton({ place, name, title = name, medal, hasDot = false, onOpen, children }: SignButtonProps) {
  return (
    <button type="button" className={LOOK[place]} disabled={name === undefined} aria-label={name} title={title} data-dot={hasDot || undefined} onClick={onOpen}>
      <span className="lobbyLeagueMedal">{medal === undefined ? null : <img src={medal} alt="" draggable={false} fetchPriority="low" />}</span>
      <span className="lobbyLeagueWords">{children}</span>
    </button>
  );
}
