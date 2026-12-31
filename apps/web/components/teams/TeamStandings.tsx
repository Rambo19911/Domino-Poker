"use client";

import { TEAM_CONFIG, type TeamTable } from "@domino-poker/shared";
import { useMemo } from "react";

import type { AppStrings, Locale } from "../../lib/i18n";
import { TEAMS_NAME } from "../../lib/teams/brand";
import { rulesOfRating } from "../../lib/teams/rulesDoc";
import { teamTexts, type TeamTexts } from "../../lib/teams/texts";
import { useMovedRows } from "../../lib/teams/useMovedRows";
import { formatNumber } from "../../lib/text/format";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { RulesFrame } from "../RulesDialog";
import { HonouredCrest } from "./CrestPicture";

/** The table of the teams, with the words of Teams: code of its own, which comes once somebody opens its tab. */

type Row = Omit<NonNullable<TeamTable["own"]>, "place">;
interface Ways {
  readonly t: TeamTexts;
  readonly labels: AppStrings;
  readonly locale: Locale;
}

/** As wide as a crest is in a row (leaderboard.css). */
const CREST_WIDTH = 40;
/** For a team that is not in the table. */
const NONE = "–";

export function TeamStandings({ table: { teams, own }, isGuest, labels, locale }: { readonly table: TeamTable; readonly isGuest: boolean } & Omit<Ways, "t">) {
  const t = useMemo(() => teamTexts(locale), [locale]);
  const ways = { t, labels, locale };
  return (
    <div className="teamStandings">
      <p className="leaderboardRule">{t("tableAbout")}</p>
      {teams.length === 0 ? (
        <p className="leaderboardStatus">{t("tableEmpty", { members: TEAM_CONFIG.rankedMembers })}</p>
      ) : (
        <Table teams={teams} ownId={own?.teamId} {...ways} />
      )}
      {isGuest ? (
        <div className="leaderboardSelf" role="note">
          {labels.leaderboardAnonymous}
        </div>
      ) : own === null || teams.some(({ teamId }) => teamId === own.teamId) ? null : (
        <div className="leaderboardSelf">
          <span className="leaderboardSelfLabel">{labels.leaderboardYourPosition}</span>
          <div className="leaderboardTable leaderboardSelfTable" role="table" aria-label={labels.leaderboardYourPosition}>
            <TeamRow team={own} place={own.place} isOwn {...ways} />
          </div>
        </div>
      )}
    </div>
  );
}

function Table({ teams, ownId, ...ways }: Ways & Pick<TeamTable, "teams"> & { readonly ownId: string | undefined }) {
  const { t } = ways;
  const list = useMovedRows<HTMLDivElement>(teams.map(({ teamId }) => teamId));
  return (
    <div ref={list} className="leaderboardTable" role="table" aria-label={TEAMS_NAME}>
      <div className="leaderboardRow leaderboardHead" role="row">
        <span className="lbRank" role="columnheader">#</span>
        <span role="columnheader" />
        <span className="lbName" role="columnheader">{t("team")}</span>
        <span className="lbNum" role="columnheader">{t("members")}</span>
        <span className="lbNum" role="columnheader">{t("rating")}</span>
      </div>
      {teams.map((team, above) => (
        <TeamRow key={team.teamId} team={team} place={above + 1} isOwn={team.teamId === ownId} {...ways} />
      ))}
    </div>
  );
}

function TeamRow({ team: { teamId, name, tag, crest, level, members, rating, rank }, place, isOwn, t, locale }: Ways & { readonly team: Row; readonly place: number | null; readonly isOwn: boolean }) {
  const written = (value: number | null): string => (value === null ? NONE : formatNumber(locale, value));
  return (
    <div className={isOwn ? "leaderboardRow self" : "leaderboardRow"} role="row" aria-current={isOwn || undefined} data-team={teamId}>
      <span className="lbRank" role="cell">{written(place)}</span>
      <span className="lbCrest" role="cell">
        <HonouredCrest code={crest} width={CREST_WIDTH} rank={rank} />
      </span>
      <span className="lbTeam" role="cell">
        <span className="lbTeamName" title={name}>
          <span className="lbName">{name}</span> <small>[{tag}]</small>
        </span>
        <small>{t("level", { level })}</small>
      </span>
      <span className="lbNum" role="cell">{written(members)}</span>
      <span className="lbNum" role="cell">{written(rating)}</span>
    </div>
  );
}

/** What the question mark over the table leads to. */
export const ratingName = (locale: Locale): string => teamTexts(locale)("rating");

/** How the teams are ranked. */
export function RatingRulesDialog({ audio, labels, locale, onClose }: Omit<Ways, "t"> & { readonly audio: AudioSettings; readonly onClose: () => void }) {
  const t = teamTexts(locale);
  return (
    <RulesFrame audio={audio} labels={labels} title={ratingName(locale)} onClose={onClose}>
      <section className="rulesSection">
        <p>{rulesOfRating(t)}</p>
      </section>
    </RulesFrame>
  );
}
