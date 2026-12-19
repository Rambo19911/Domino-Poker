"use client";

import type { CupFormat } from "../../../lib/cup/format";
import { cancelText } from "../../../lib/cup/problemText";
import { stageName } from "../../../lib/cup/stageText";
import type {
  MatchOutcome,
  RankingRow,
} from "../../../lib/cup/table/matchOutcome";
import type { TableEnding } from "../../../lib/cup/table/tableScreen";
import type { CupTexts } from "../../../lib/cup/texts";
import type { CountdownParts } from "../../../lib/text/format";
import { Dialog } from "../../Dialog";
import { WinnerGif } from "../../WinnerGif";
import { BotMark } from "../BotMark";
import { Countdown } from "../Countdown";

/** This device's clock, for counting to instants already moved onto it. */
export const localNow = (): number => Date.now();

export const secondsOf = (parts: CountdownParts): number =>
  ((parts.days * 24 + parts.hours) * 60 + parts.minutes) * 60 + parts.seconds;

/**
 * How a cup table ended: its result, or that the cup was cancelled, with the
 * time until the screen goes back to the cup by itself (decision 20) and the
 * way back sooner.
 */
export function CupTableEnd({
  ending,
  outcome,
  rows,
  winnerName,
  entryFee,
  backAt,
  t,
  f,
  onBack,
}: {
  readonly ending: TableEnding;
  readonly outcome: MatchOutcome | null;
  readonly rows: readonly RankingRow[];
  readonly winnerName: string | null;
  readonly entryFee: number;
  readonly backAt: number | null;
  readonly t: CupTexts;
  readonly f: CupFormat;
  readonly onBack: () => void;
}) {
  const cancelled = ending.kind === "cancelled";
  return (
    <Dialog
      ariaLabelledBy="cup-table-end-title"
      className="alertDialog summaryDialog cupTableEnd"
      onEscape={onBack}
    >
      {cancelled ? (
        <>
          <h2 id="cup-table-end-title">{t("ttCancelledTitle")}</h2>
          {cancelText(ending.reason, t) !== null ? (
            <p className="cupTableEndLine">{cancelText(ending.reason, t)}</p>
          ) : null}
          <p className="cupTableEndLine">
            {t("youCancelledRefundLine", { fee: entryFee })}
          </p>
        </>
      ) : (
        <>
          <h2 id="cup-table-end-title">{t("ttResultTitle")}</h2>
          {outcome !== null ? (
            <OutcomeWords outcome={outcome} winnerName={winnerName} t={t} />
          ) : null}
          <dl className="finalScores">
            {rows.map((row) => (
              <div className={row.mine ? "winnerRow" : ""} key={row.seat}>
                {row.place !== null ? (
                  <WinnerGif place={row.place} className="finalScorePlace" />
                ) : (
                  <span className="finalScorePlace cupTableEndBot">
                    <BotMark />
                  </span>
                )}
                <dt>
                  {row.name}
                  {row.place === null ? (
                    <span className="cupTableEndNoPlace">
                      {" "}
                      · {t("ttResultBot")}
                    </span>
                  ) : null}
                </dt>
                <dd>{t("ttResultPoints", { count: row.points })}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {backAt !== null ? (
        <p className="cupTableEndBack" role="timer">
          <Countdown until={backAt} now={localNow}>
            {(parts) =>
              t("ttResultBackIn", {
                seconds: f.seconds(secondsOf(parts) * 1000),
              })
            }
          </Countdown>
        </p>
      ) : null}
      <button
        className="primaryButton"
        type="button"
        onClick={onBack}
        autoFocus
      >
        {t("ttResultBackNow")}
      </button>
    </Dialog>
  );
}

function OutcomeWords({
  outcome,
  winnerName,
  t,
}: {
  readonly outcome: MatchOutcome;
  readonly winnerName: string | null;
  readonly t: CupTexts;
}) {
  switch (outcome.kind) {
    case "through":
      return (
        <div className="cupTableEndOutcome" data-tone="good">
          <b>
            {outcome.next === null
              ? t("ttDoneTitle", { place: outcome.place })
              : t("ttThroughTitle", { stage: stageName(outcome.next, t) })}
          </b>
          <span>
            {outcome.minutes === 0
              ? t("ttThroughSoon")
              : t("ttThroughIn", { count: outcome.minutes })}
          </span>
        </div>
      );
    case "race":
      return (
        <div className="cupTableEndOutcome" data-tone="wait">
          <b>{t("ttDoneTitle", { place: outcome.place })}</b>
          <span>
            {t("youRaceTitle")}
            {outcome.race !== null
              ? `. ${t("youRaceLine", { place: outcome.race.place, lucky: outcome.race.lucky })}`
              : ""}
          </span>
        </div>
      );
    case "out":
      return (
        <div className="cupTableEndOutcome" data-tone="out">
          <b>{t("ttDoneTitle", { place: outcome.place })}</b>
          <span>{t("youOutLineNoStage")}</span>
        </div>
      );
    case "final":
      return (
        <div
          className="cupTableEndOutcome"
          data-tone={outcome.place === 1 ? "good" : "plain"}
        >
          <b>
            {outcome.place === 1
              ? t("ttChampionTitle")
              : t("ttFinalTitle", { place: outcome.place })}
          </b>
          {outcome.prize !== null && outcome.prize > 0 ? (
            <span>{t("ttFinalPrize", { prize: outcome.prize })}</span>
          ) : null}
        </div>
      );
    case "done":
      return (
        <div className="cupTableEndOutcome">
          <b>{t("ttDoneTitle", { place: outcome.place })}</b>
          <span>{t("ttDoneLine")}</span>
        </div>
      );
    case "watched":
      return winnerName === null ? null : (
        <div className="cupTableEndOutcome">
          <b>
            {outcome.final
              ? t("ttWatchedChampion", { name: winnerName })
              : t("ttWatchedWinner", { name: winnerName })}
          </b>
        </div>
      );
  }
}
