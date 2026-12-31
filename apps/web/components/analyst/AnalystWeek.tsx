"use client";

import type { AnalystWeek as Week, AnalystWeekRow, PublicKey } from "@domino-poker/shared";

import type { AnalystTexts } from "../../lib/analyst/texts";
import type { AnalystWeekView } from "../../lib/analyst/useAnalystWeek";
import { formatScore, WINNER_MEDALS } from "../../lib/analyst/week";
import { avatarUrl } from "../../lib/auth/avatarUrl";
import type { AppStrings, Locale } from "../../lib/i18n";
import { badgeAssetPath } from "../../lib/leaderboard/badgeAsset";
import { accountOf } from "../../lib/profile/player";
import { withNodes } from "../../lib/teams/withNodes";
import { formatNumber } from "../../lib/text/format";
import { clockText, Countdown } from "../Countdown";
import { PlayerAvatar } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import { usePlayerOpener } from "../profile/PlayerWindows";

interface Ways {
  readonly t: AnalystTexts;
  readonly labels: AppStrings;
  readonly locale: Locale;
}

/** The ranking of a week: who loses the fewest points in a round. */
export function AnalystWeek({ week, now, show, ...ways }: Ways & Pick<AnalystWeekView, "show"> & { readonly week: Week; readonly now: () => number }) {
  const { t } = ways;
  const { shown, top, me, leastRounds, winners } = week;
  const own = me?.status === "listed" ? me.row : null;
  const isInList = own !== null && top.some(({ publicKey }) => publicKey === own.publicKey);
  // In the table of last week they are its first rows.
  const honoured = shown === "last" ? winners.length : 0;
  return (
    <div className="analystWeek">
      <About week={week} now={now} {...ways} />
      <Weeks week={week} show={show} t={t} />
      {top.length === 0 ? (
        <p className="leaderboardStatus">{t("tableEmpty", { need: leastRounds })}</p>
      ) : (
        <Table name={t(`${shown}Week`)} rows={top} ownKey={own?.publicKey} honoured={honoured} {...ways} />
      )}
      {isInList ? null : <Own me={me} leastRounds={leastRounds} {...ways} />}
    </div>
  );
}

/** `honoured`: so many of the first have a medal, in a column that is there for them. */
function Table({ name, rows, ownKey, honoured, ...ways }: Ways & { readonly name: string; readonly rows: readonly AnalystWeekRow[]; readonly ownKey: PublicKey | undefined; readonly honoured: number }) {
  const { t, labels } = ways;
  return (
    <div className="leaderboardTable" role="table" aria-label={name} data-honoured={honoured > 0 || undefined}>
      <div className="leaderboardRow leaderboardHead" role="row">
        <span className="lbRank" role="columnheader">#</span>
        <span className="lbAvatar" role="columnheader" />
        <span className="lbName" role="columnheader">{labels.leaderboardColPlayer}</span>
        {honoured > 0 ? <span className="lbBadge" role="columnheader" /> : null}
        <span className="lbNum" role="columnheader">{t("lost")}</span>
        <span className="lbNum" role="columnheader">{t("rounds")}</span>
      </div>
      {rows.map((row) => (
        <Row key={row.publicKey} row={row} isOwn={row.publicKey === ownKey} honoured={honoured} {...ways} />
      ))}
    </div>
  );
}

/** What the number means, and how it is with the week. */
function About({ week: { shown, endsAt, isFinal, isPaused }, now, t, locale }: Ways & { readonly week: Week; readonly now: () => number }) {
  const timeLeft = <Countdown until={endsAt} now={now}>{(parts) => clockText(parts, locale)}</Countdown>;
  const isCounting = shown === "last" && !isFinal;
  return (
    <div className="leaderboardRule">
      <p>{shown === "last" ? t("aboutLast") : withNodes(t("about"), { time: <b>{timeLeft}</b> })}</p>
      {isPaused ? <p>{t("paused")}</p> : isCounting ? <p>{t("counting")}</p> : null}
    </div>
  );
}

/** The way to the other week. */
function Weeks({ week: { shown, winners }, show, t }: Pick<Ways, "t"> & Pick<AnalystWeekView, "show"> & { readonly week: Week }) {
  const other = shown === "this" ? "last" : "this";
  return (
    <div className="analystWeeks">
      <button className="leaderboardRetry" type="button" onClick={() => show(other)}>
        {t(`${other}Week`)}
      </button>
      {shown === "this" && winners.length > 0 ? <Winners rows={winners} name={t("lastWeek")} /> : null}
    </div>
  );
}

/** The first three of last week, over the table of this one. */
function Winners({ rows, name }: { readonly rows: readonly AnalystWeekRow[]; readonly name: string }) {
  return (
    <ol className="analystWinners" aria-label={name}>
      {rows.map((row) => (
        <li key={row.publicKey}>
          <Medal place={row.place} />
          <Player row={row} />
        </li>
      ))}
    </ol>
  );
}

const Medal = ({ place }: { readonly place: number }) => <img className="lbBadgeImg top3" src={badgeAssetPath(WINNER_MEDALS[place - 1]!)} alt="" draggable={false} />;

/** The picture and the name, as every list of the leaderboard has them. */
function Player({ row: { publicKey, username, avatar, loadout }, role }: { readonly row: AnalystWeekRow; readonly role?: "cell" }) {
  const avatarSrc = avatarUrl(avatar);
  const opener = usePlayerOpener()(accountOf(publicKey, { name: username, avatarSrc, loadout }));
  return (
    <>
      <span className="lbAvatar" role={role}>
        <PlayerAvatar place="leaderboard" src={avatarSrc} loadout={loadout} {...opener} />
      </span>
      <PlayerName variant="compact" loadout={loadout} className="lbName" role={role} title={username}>
        {username}
      </PlayerName>
    </>
  );
}

function Row({ row, isOwn = false, honoured = 0, locale }: Ways & { readonly row: AnalystWeekRow; readonly isOwn?: boolean; readonly honoured?: number }) {
  return (
    <div className={isOwn ? "leaderboardRow self" : "leaderboardRow"} role="row" aria-current={isOwn || undefined}>
      <span className="lbRank" role="cell">{formatNumber(locale, row.place)}</span>
      <Player row={row} role="cell" />
      {honoured > 0 ? (
        <span className="lbBadge" role="cell">{row.place <= honoured ? <Medal place={row.place} /> : null}</span>
      ) : null}
      <span className="lbNum" role="cell">{formatScore(locale, row.score)}</span>
      <span className="lbNum" role="cell">{formatNumber(locale, row.rounds)}</span>
    </div>
  );
}

/** Where the one who looks stands, when no row of the list says it. */
function Own({ me, leastRounds, ...ways }: Ways & Pick<Week, "me" | "leastRounds">) {
  const { t, labels, locale } = ways;
  if (me === null) {
    return (
      <div className="leaderboardSelf" role="note">
        {labels.leaderboardAnonymous}
      </div>
    );
  }
  return (
    <div className="leaderboardSelf">
      <span className="leaderboardSelfLabel">{labels.leaderboardYourPosition}</span>
      {me.status === "short" ? (
        <strong>{t("roundsOf", { done: formatNumber(locale, me.rounds), need: formatNumber(locale, leastRounds) })}</strong>
      ) : (
        <div className="leaderboardTable leaderboardSelfTable" role="table" aria-label={labels.leaderboardYourPosition}>
          <Row row={me.row} isOwn {...ways} />
        </div>
      )}
    </div>
  );
}
