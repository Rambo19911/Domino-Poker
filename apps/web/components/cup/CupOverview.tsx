"use client";

import { cup as shared } from "@domino-poker/shared";

import type { CupFormat } from "../../lib/cup/format";
import type { CupModel, LastCup } from "../../lib/cup/model";
import { cancelText } from "../../lib/cup/problemText";
import { stageName, stageRule } from "../../lib/cup/stageText";
import type { CupTexts } from "../../lib/cup/texts";
import { formatNumber } from "../../lib/text/format";
import { CoinGif } from "../CoinGif";
import { Decor } from "../decor/Decor";
import { FlockText } from "../FlockText";
import { CupPatrons } from "./CupPatrons";

import { Countdown } from "../Countdown";

const TROPHY_SRC = "/assets/images/cup-trophy.webp";
const two = (value: number): string => String(value).padStart(2, "0");

interface OverviewProps {
  readonly cup: CupModel;
  readonly t: CupTexts;
  readonly f: CupFormat;
  readonly now: () => number;
}

/** Who looks at the patrons, and the windows of theirs. */
export interface PatronWindows {
  readonly viewerId: string | null;
  readonly onGive: () => void;
  readonly onShowAll: () => void;
}

/** The cup at a glance: when, the prize, the facts, the path to the final, and what is good to know. */
export function CupOverview({ cup, t, f, now, patrons }: OverviewProps & { readonly patrons: PatronWindows }) {
  const cancelled = cup.phase === "cancelled";
  /** So many stages that they reach down to where the cup stands: it steps back behind them. */
  const isLong = cup.stages.length > 2;
  return (
    <div className="cupOverview" data-cancelled={cancelled || undefined}>
      <div className="cupCol">
        <When cup={cup} t={t} f={f} now={now} />
        {cancelled ? null : (
          <>
            <Prizes cup={cup} t={t} f={f} />
            <CupPatrons cup={cup} t={t} f={f} {...patrons} />
          </>
        )}
        <div className="cupSep" />
        <Facts cup={cup} t={t} f={f} />
      </div>
      {cancelled ? null : (
        <div className="cupCol">
          <div>
            <Path cup={cup} t={t} f={f} />
          </div>
          <div className="cupRest">{isLong ? null : <Decor place="cupPodium" full={false} />}</div>
        </div>
      )}
      <div className="cupCol">
        <div>
          <CupLastOutcome last={cup.lastCup} t={t} f={f} />
          <h3>{t("ovGoodToKnow")}</h3>
          <div className="cupKnow">
            <div>
              <b>{t("knowCheckInTitle")}</b>
              {t("knowCheckInText", { window: f.minutes(shared.CUP_CONFIG.checkInWindowMs) })}
            </div>
            <div>
              <b>{t("knowSeatTitle")}</b>
              {t("knowSeatText")}
            </div>
            <div>
              <b>{t("knowPaidTitle")}</b>
              {t("knowPaidText")}
            </div>
          </div>
        </div>
        {cancelled ? null : (
          <div className="cupRest">
            <Decor place="cupKnow" full={isLong} />
          </div>
        )}
      </div>
      {cancelled ? null : (
        <>
          <Decor place="cupPath" full={isLong} />
          <i className="cupCorners" data-frame="corners" aria-hidden="true" />
          <i className="cupCorners" data-frame="corners" aria-hidden="true" />
        </>
      )}
    </div>
  );
}

function When({ cup, t, f, now }: OverviewProps) {
  const before = cup.phase === "registration" || cup.phase === "check_in";
  const pause = f.seconds(shared.CUP_CONFIG.gapMs);
  return (
    <>
      <h3>{before ? t("ovNextCup") : t("ovThisCup")}</h3>
      <div className="cupWhen">
        {f.instant(cup.startsAt, "full")}
        <small>{t("ovLocalTime")}</small>
      </div>
      {cup.phase === "registration" ? (
        <BigClock until={cup.startsAt} now={now} t={t} withDays />
      ) : null}
      {cup.phase === "check_in" ? (
        <>
          <p className="cupPhaseLine">{t("ovDrawIn")}</p>
          <BigClock until={cup.startsAt} now={now} t={t} withDays={false} />
          <p className="cupFine cupFineTight">{t("ovPlayAfterDraw", { pause })}</p>
        </>
      ) : null}
      {cup.phase === "starting" ? (
        <div className="cupPhase" data-live="">
          <p className="cupPhaseTitle">
            <i className="cupLiveDot" />
            {t("ovStarting")}
          </p>
          <p className="cupFine">{t("ovPlayAfterDraw", { pause })}</p>
        </div>
      ) : null}
      {cup.phase === "running" ? (
        <div className="cupPhase" data-live="">
          <p className="cupPhaseTitle">
            <i className="cupLiveDot" />
            {t("ovLive")}
          </p>
          <p className="cupFine">{t("ovStartedAt", { when: f.instant(cup.startsAt, "day") })}</p>
        </div>
      ) : null}
      {cup.phase === "finished" ? (
        <div className="cupPhase cupPhaseOver">
          <img src={TROPHY_SRC} alt="" width={96} height={96} draggable={false} />
          <div>
            <p className="cupPhaseTitle">{t("ovOver")}</p>
            <p className="cupFine">{t("ovOverSub")}</p>
          </div>
        </div>
      ) : null}
      {cup.phase === "cancelled" ? (
        <div className="cupPhase" data-out="">
          <p className="cupPhaseTitle">{t("ovCancelled")}</p>
          <p className="cupFine">{t("ovCancelledSub")}</p>
          <Why reason={cup.cancelReason} t={t} />
        </div>
      ) : null}
    </>
  );
}

/** The big digits to an instant, each with its unit under it. */
function BigClock({
  until,
  now,
  t,
  withDays
}: {
  readonly until: number;
  readonly now: () => number;
  readonly t: CupTexts;
  readonly withDays: boolean;
}) {
  return (
    <div className="cupClock" role="timer">
      <Countdown until={until} now={now}>
        {(parts) => {
          const cells: (readonly [string, string])[] = withDays
            ? [
                [String(parts.days), t("unitDays", { count: parts.days })],
                [two(parts.hours), t("unitHours", { count: parts.hours })],
                [two(parts.minutes), t("unitMinutes")],
                [two(parts.seconds), t("unitSeconds")]
              ]
            : [
                [String(parts.days * 24 * 60 + parts.hours * 60 + parts.minutes), t("unitMinutes")],
                [two(parts.seconds), t("unitSeconds")]
              ];
          return cells.map(([digits, unit], index) => (
            <span key={index}>
              <b>
                <FlockText text={digits} />
              </b>
              <i>{unit}</i>
            </span>
          ));
        }}
      </Countdown>
    </div>
  );
}

/** A sum breaks into lines only before a "+": each number stays with its word. */
const partsWhole = (sum: string): string => sum.replaceAll(" ", "\u00a0").replaceAll("\u00a0+", " +");

function Prizes({ cup, t, f }: Omit<OverviewProps, "now">) {
  return (
    <>
      <h3>{t("ovPrizePool")}</h3>
      <div className="cupPool">
        <CoinGif className="cupCoin" />
        {formatNumber(f.locale, cup.prizePool)}
      </div>
      <div className="cupSplit" aria-hidden="true">
        {cup.prizes.map((prize) => (
          <i key={prize.place} style={{ flexGrow: prize.weight }} />
        ))}
      </div>
      <dl className="cupPay">
        {cup.prizes.map((prize) => (
          <div key={prize.place}>
            <dt>{prize.place === 1 ? t("ovChampion") : t("ovPlace", { place: f.place(prize.place) })}</dt>
            <dd className="cupPayShare">{t("percent", { value: prize.weight })}</dd>
            <dd>{formatNumber(f.locale, prize.amount)}</dd>
          </div>
        ))}
      </dl>
      <p className="cupFine">
        {partsWhole(
          cup.paidIn.patrons === null
            ? t("ovPoolSum", { guarantee: cup.guarantee, fees: cup.paidIn.fees })
            : t("ovPoolSumPatrons", { guarantee: cup.guarantee, fees: cup.paidIn.fees, patrons: cup.paidIn.patrons })
        )}
      </p>
    </>
  );
}

function Facts({ cup, t, f }: Omit<OverviewProps, "now">) {
  const drawn = cup.phase === "starting" || cup.phase === "running" || cup.phase === "finished";
  const heats = cup.stages[0]?.stage;
  const number = (value: number): string => formatNumber(f.locale, value);
  const rows: (readonly [string, string])[] = [
    [t("ovEntryFee"), number(cup.entryFee)],
    [t("ovRegistered"), number(cup.entries)]
  ];
  if (drawn) {
    rows.push([t("ovPlayers"), number(cup.field)]);
  } else if (cup.checkedIn !== null) {
    rows.push([t("ovCheckedIn"), number(cup.checkedIn)]);
  }
  rows.push([t("ovCheckInWindow"), `${f.instant(cup.checkInOpensAt, "time")} – ${f.instant(cup.startsAt, "time")}`]);
  if (cup.phase !== "cancelled") {
    if (heats !== undefined && heats.rule === "heats") {
      rows.push([t("ovHeatTables"), number(heats.tables)]);
    }
    rows.push([t("ovStages"), number(cup.stages.length)]);
    rows.push([t("ovFinalistTime"), t("about", { duration: f.minutes(cup.finalistMinutes * 60_000) })]);
  }
  return (
    <dl className="cupFacts">
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Path({ cup, t, f }: Omit<OverviewProps, "now">) {
  const drawn = cup.phase === "starting" || cup.phase === "running" || cup.phase === "finished";
  const note = drawn
    ? t("ovPathNoteDrawn", { count: cup.field })
    : cup.missingPlayers > 0
      ? t("ovPathNoteShort", { count: cup.field, min: shared.CUP_CONFIG.minField })
      : t("ovPathNoteOpen", { count: cup.field });
  return (
    <>
      <h3>{t("ovPath")}</h3>
      <p className="cupNote">{note}</p>
      <ol className="cupPath">
        {cup.stages.map(({ stage, minutes, progress }) => (
          <li
            key={stage.index}
            data-final={stage.rule === "final" || undefined}
            data-state={progress?.state}
            aria-current={cup.current === stage.index ? "step" : undefined}
          >
            <b className="cupPathName">
              {stageName(stage, t)}
              {progress?.state === "running" ? <i className="cupPathBadge" data-live="">{t("ovNow")}</i> : null}
              {progress?.state === "complete" ? <i className="cupPathBadge">{t("ovStageDone")}</i> : null}
            </b>
            <span className="cupPathMeta">
              {t("stageRounds", { rounds: stage.rounds })}
              <i aria-hidden="true"> · </i>
              {t("about", { duration: f.minutes(minutes * 60_000) })}
            </span>
            <p>
              {t("stagePlayers", { players: stage.players })} {stageRule(stage, t)}
            </p>
            {progress?.state === "running" ? (
              <p className="cupPathProgress">{t("ovStageProgress", { done: progress.tablesDone, tables: stage.tables })}</p>
            ) : null}
            <span className="cupPathCount">
              <b>{formatNumber(f.locale, stage.tables)}</b>
              {t("tables", { count: stage.tables })}
            </span>
          </li>
        ))}
      </ol>
      <p className="cupFine">{t("ovPathEstimates")}</p>
    </>
  );
}

/**
 * The outcome of the last settled cup. Draws nothing while the server sends
 * none: see `lastCup` in the cup's model.
 */
function Why({ reason, t }: { readonly reason: shared.CupCancelReason | null; readonly t: CupTexts }) {
  const why = cancelText(reason, t);
  return why === null ? null : <p className="cupFine">{why}</p>;
}

const placeName = (place: number, t: CupTexts, f: CupFormat): string =>
  place === 1 ? t("ovChampion") : t("ovPlace", { place: f.place(place) });

/**
 * The cup that was settled last, kept in sight all week: the final of a paid
 * cup with what it meant to the one who looks, or a cancelled cup with its
 * reason. Draws nothing until a cup has been settled.
 */
export function CupLastOutcome({
  last,
  t,
  f
}: {
  readonly last: LastCup | null;
  readonly t: CupTexts;
  readonly f: CupFormat;
}) {
  if (last === null) {
    return null;
  }
  return (
    <section className="cupLast" aria-labelledby="cup-last-title">
      <h3 id="cup-last-title">
        {t("lastCupTitle")}
        {last.week !== null ? <small> · {t("week", { week: String(last.week) })}</small> : null}
      </h3>
      {last.outcome === "paid" ? <LastPaid last={last} t={t} f={f} /> : <LastCancelled last={last} t={t} f={f} />}
      <div className="cupSep" />
    </section>
  );
}

interface LastProps<Outcome extends LastCup["outcome"]> {
  readonly last: Extract<LastCup, { readonly outcome: Outcome }>;
  readonly t: CupTexts;
  readonly f: CupFormat;
}

function LastPaid({ last, t, f }: LastProps<"paid">) {
  const { mine } = last;
  const number = (value: number): string => formatNumber(f.locale, value);
  return (
    <>
      <dl className="cupPlaces">
        {last.places.map((row) => (
          <div key={row.place} data-mine={mine?.kind === "finalist" && mine.place === row.place ? "" : undefined}>
            <dt>{placeName(row.place, t, f)}</dt>
            <dd className="cupPlaceName">{row.name}</dd>
            <dd className={row.place === 1 ? "cupGold" : undefined}>{number(row.prize)}</dd>
          </div>
        ))}
      </dl>
      <dl className="cupFacts cupLastFacts">
        <div>
          <dt>{t("ovPlayers")}</dt>
          <dd>{number(last.fieldSize)}</dd>
        </div>
        <div>
          <dt>{t("ovPrizePool")}</dt>
          <dd>{number(last.prizePool)}</dd>
        </div>
        {mine?.kind === "finalist" ? (
          <>
            <div>
              <dt>{t("lastCupYourPlace")}</dt>
              <dd>{f.place(mine.place)}</dd>
            </div>
            <div>
              <dt>{t("lastCupYourPrize")}</dt>
              <dd className="cupGold">{number(mine.prize)}</dd>
            </div>
          </>
        ) : null}
      </dl>
      {mine?.kind === "eliminated" ? (
        <p className="cupLastWord">{t("youOutStage", { stage: stageName(mine.stage, t) })}</p>
      ) : null}
      {mine?.kind === "no_show" ? <p className="cupLastWord">{t("youNoShowTitle")}</p> : null}
    </>
  );
}

function LastCancelled({ last, t, f }: LastProps<"cancelled">) {
  return (
    <>
      <p className="cupLastWord" data-out="">
        {t("ovCancelled")}
      </p>
      <Why reason={last.reason} t={t} />
      <dl className="cupFacts cupLastFacts">
        <div>
          <dt>{t("ovCheckedIn")}</dt>
          <dd>{formatNumber(f.locale, last.fieldSize)}</dd>
        </div>
      </dl>
      {last.refund !== null ? <p className="cupLastWord">{t("lastCupRefund", { fee: last.refund })}</p> : null}
    </>
  );
}
