"use client";

import { cup as shared } from "@domino-poker/shared";

import type { CupFormat } from "../../lib/cup/format";
import type { CupModel, LastCupOutcome } from "../../lib/cup/model";
import { stageName, stageRule } from "../../lib/cup/stageText";
import type { CupTexts } from "../../lib/cup/texts";
import { formatNumber } from "../../lib/text/format";
import { CoinGif } from "../CoinGif";

import { Countdown } from "./Countdown";

const TROPHY_SRC = "/assets/images/cup-trophy.webp";
const two = (value: number): string => String(value).padStart(2, "0");

interface OverviewProps {
  readonly cup: CupModel;
  readonly t: CupTexts;
  readonly f: CupFormat;
  readonly now: () => number;
}

/** The cup at a glance: when, the prize, the facts, the path to the final, and what is good to know. */
export function CupOverview({ cup, t, f, now }: OverviewProps) {
  const cancelled = cup.phase === "cancelled";
  return (
    <div className="cupOverview" data-cancelled={cancelled || undefined}>
      <div className="cupCol">
        <When cup={cup} t={t} f={f} now={now} />
        {cancelled ? null : <Prizes cup={cup} t={t} f={f} />}
        <div className="cupSep" />
        <Facts cup={cup} t={t} f={f} />
      </div>
      {cancelled ? null : (
        <div className="cupCol">
          <Path cup={cup} t={t} f={f} />
        </div>
      )}
      <div className="cupCol">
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
        <CupLastOutcome outcome={cup.lastCup} t={t} locale={f.locale} />
      </div>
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
          <p className="cupFine">{t("ovCancelledWhy", { min: shared.CUP_CONFIG.minField })}</p>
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
              <b>{digits}</b>
              <i>{unit}</i>
            </span>
          ));
        }}
      </Countdown>
    </div>
  );
}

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
            <dt>{prize.place === 1 ? t("ovChampion") : t("ovPlace", { place: String(prize.place) })}</dt>
            <dd className="cupPayShare">{t("percent", { value: prize.weight })}</dd>
            <dd>{formatNumber(f.locale, prize.amount)}</dd>
          </div>
        ))}
      </dl>
      <p className="cupFine">{t("ovPoolFormula", { guarantee: cup.guarantee, fee: cup.entryFee })}</p>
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
        {cup.stages.map(({ stage, minutes }) => (
          <li key={stage.index} data-final={stage.rule === "final" || undefined}>
            <b className="cupPathName">{stageName(stage, t)}</b>
            <span className="cupPathMeta">
              {t("stageRounds", { rounds: stage.rounds })}
              <i aria-hidden="true"> · </i>
              {t("about", { duration: f.minutes(minutes * 60_000) })}
            </span>
            <p>
              {t("stagePlayers", { players: stage.players })} {stageRule(stage, t)}
            </p>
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
export function CupLastOutcome({
  outcome,
  t,
  locale
}: {
  readonly outcome: LastCupOutcome | null;
  readonly t: CupTexts;
  readonly locale: CupFormat["locale"];
}) {
  if (outcome === null) {
    return null;
  }
  return (
    <section className="cupLast" aria-labelledby="cup-last-title">
      <div className="cupSep" />
      <h3 id="cup-last-title">
        {t("lastCupTitle")}
        {outcome.week !== null ? <small> · {t("week", { week: String(outcome.week) })}</small> : null}
      </h3>
      <dl className="cupFacts">
        <div>
          <dt>{t("ovChampion")}</dt>
          <dd>{outcome.champion}</dd>
        </div>
        {outcome.myPlace !== null ? (
          <div>
            <dt>{t("lastCupYourPlace")}</dt>
            <dd>{String(outcome.myPlace)}</dd>
          </div>
        ) : null}
        {outcome.myPrize !== null ? (
          <div>
            <dt>{t("lastCupYourPrize")}</dt>
            <dd className="cupGold">{formatNumber(locale, outcome.myPrize)}</dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}
