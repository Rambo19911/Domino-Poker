"use client";

import type { league } from "@domino-poker/shared";
import { useLayoutEffect, useMemo, useRef } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import type { AppStrings, Locale } from "../../lib/i18n";
import { PEDESTAL } from "../../lib/league/leaguePictures";
import type { LeagueTexts } from "../../lib/league/texts";
import { accountOf } from "../../lib/profile/player";
import { formatNumber } from "../../lib/text/format";
import { BotMark } from "../cup/BotMark";
import { PlayerAvatar } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import { OpenPlayer } from "../profile/OpenPlayer";
import { usePlayerOpener } from "../profile/PlayerWindows";

export interface LeagueGroupProps {
  /** Null: not known yet. Empty: the player has not begun the week. */
  readonly rows: readonly league.LeagueRow[] | null;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly t: LeagueTexts;
}

type Row<Kind extends league.LeagueRow["kind"]> = Extract<league.LeagueRow, { readonly kind: Kind }>;
type Ways = Omit<LeagueGroupProps, "rows">;

/** The people the player spends the week with, and the marked bots between them. */
export function LeagueGroup({ rows, ...ways }: LeagueGroupProps) {
  const { t } = ways;
  const list = useRef<HTMLDivElement>(null);
  const isThere = rows !== null && rows.length > 0;
  // Where the list scrolls, it opens at the player.
  useLayoutEffect(() => {
    if (isThere) showOwn(list.current!);
  }, [isThere]);
  if (rows === null) return <section className="lgGroup" aria-busy="true" />;
  if (!isThere) return <Nobody t={t} />;
  const lastUp = lastUpOf(rows);
  return (
    <section className="lgGroup" role="table" aria-label={t("group")}>
      <GroupHead t={t} />
      <div ref={list} className="lgRows" role="rowgroup">
        {rows.map((row) => (
          <GroupRow key={keyOf(row)} row={row} isLastUp={row === lastUp} {...ways} />
        ))}
      </div>
    </section>
  );
}

/** In a group of several levels those who go up are not always the first ones. */
export const lastUpOf = (rows: readonly league.LeagueRow[]): league.LeagueRow | undefined => rows.filter((row) => row.kind === "person" && row.goesUp).at(-1);

export function GroupHead({ t }: Pick<Ways, "t">) {
  return (
    <div className="lgRow lgRowHead" role="row">
      <span role="columnheader" aria-label="#">#</span>
      <span role="columnheader">{t("group")}</span>
      <span role="columnheader">{t("today")}</span>
      <span role="columnheader">{t("week")}</span>
    </div>
  );
}

export const keyOf = (row: league.LeagueRow): string => (row.kind === "bot" ? row.bot : row.player.u);

/** `isLastUp`: the gold line is under it. */
export function GroupRow({ row, isLastUp, ...ways }: Ways & { readonly row: league.LeagueRow; readonly isLastUp: boolean }) {
  if (row.kind === "bot") return <BotRow row={row} {...ways} />;
  return <PersonRow row={row} cut={isLastUp ? ways.t("bestGoUp") : undefined} {...ways} />;
}

/** The group is drawn with the first game of the week: until then its places wait. */
function Nobody({ t }: Pick<Ways, "t">) {
  return (
    <section className="lgGroup lgNobody" aria-label={t("group")}>
      <h3>{t("group")}</h3>
      <img src={PEDESTAL} alt="" draggable={false} />
      <p>{t("groupWaits")}</p>
    </section>
  );
}

/** The own row, and so many after it, stand over the foot's fade. */
const AND_AFTER = 4;

function showOwn(list: HTMLElement): void {
  const own = list.querySelector<HTMLElement>("[aria-current]");
  if (own === null) return;
  const row = own.offsetHeight;
  // No further than the own row needs, with some after it, and by whole rows: the leaders stay in sight as long as they can.
  list.scrollTop = Math.max(0, Math.ceil((own.offsetTop + AND_AFTER * row - list.clientHeight) / row) * row);
}

function PersonRow({ row: { player, loadout, place, isMe, today, points }, cut, labels, locale, t }: Ways & { readonly row: Row<"person">; readonly cut: string | undefined }) {
  const avatarSrc = avatarUrl(player.avatar);
  const known = useMemo(() => accountOf(player.u, { name: player.name, avatarSrc, loadout }), [player.u, player.name, avatarSrc, loadout]);
  const opener = usePlayerOpener()(known);
  return (
    <div className="lgRow" role="row" aria-current={isMe || undefined} data-cut={cut === undefined ? undefined : ""}>
      <span role="cell">{formatNumber(locale, place)}</span>
      <span className="lgWho" role="cell">
        <PlayerAvatar place="cup" src={avatarSrc} loadout={loadout} listSize={FACE} isOwn={isMe} />
        <PlayerName variant="compact" loadout={loadout} className="lgName">{player.name}</PlayerName>
        {opener === undefined ? null : <OpenPlayer {...opener} />}
      </span>
      <Points today={today} points={points} labels={labels} locale={locale} t={t} />
      {cut === undefined ? null : <span className="lgCut" role="img" aria-label={cut} title={cut} />}
    </div>
  );
}
const FACE = 32;

/** The bots as the settings of a game call them. */
export function botName(bot: Row<"bot">["bot"], labels: AppStrings): string {
  return { medium: labels.difficultyMedium, hard: labels.difficultyHard, epic: labels.difficultyEpic }[bot];
}

/** It takes no place, so it has no number. */
function BotRow({ row: { bot, today, points }, labels, locale, t }: Ways & { readonly row: Row<"bot"> }) {
  return (
    <div className="lgRow" role="row" data-bot="">
      <span role="cell" />
      <span className="lgWho" role="cell">
        <BotMark />
        <span className="lgName">
          {botName(bot, labels)} <small>{t("bot")}</small>
        </span>
      </span>
      <Points today={today} points={points} labels={labels} locale={locale} t={t} />
    </div>
  );
}

function Points({ today, points, locale, t }: Ways & Pick<league.LeagueRow, "today" | "points">) {
  return (
    <>
      <span role="cell">
        <Today today={today} locale={locale} t={t} />
      </span>
      <b role="cell">{formatNumber(locale, points)}</b>
    </>
  );
}

/** Before the own game is over, whoever has played shows a turned tile: their points would tell how good the day's tiles are. */
function Today({ today, locale, t }: Pick<Ways, "locale" | "t"> & Pick<league.LeagueRow, "today">) {
  switch (today.state) {
    case "counted":
      return formatNumber(locale, today.points);
    case "hidden":
      return (
        <span className="lgBack" role="img" aria-label={t("played")} title={t("played")} />
      );
    case "counting":
      return <span role="img" aria-label={t("pointsSoon")} title={t("pointsSoon")}>…</span>;
    case "notPlayed":
      return <span role="img" aria-label={t("notPlayed")} title={t("notPlayed")}>–</span>;
  }
}
