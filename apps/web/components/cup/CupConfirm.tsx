"use client";

import type { CupFormat } from "../../lib/cup/format";
import type { CupModel } from "../../lib/cup/model";
import type { CupTexts } from "../../lib/cup/texts";
import { formatNumber } from "../../lib/text/format";
import { CoinGif } from "../CoinGif";
import { Dialog } from "../Dialog";
import { Button } from "../ui/Button";

interface ConfirmProps {
  readonly cup: CupModel;
  readonly t: CupTexts;
  readonly f: CupFormat;
  /** The app's own word for "Cancel". */
  readonly cancelLabel: string;
  /** The command is on its way: the buttons wait. */
  readonly busy: boolean;
  /** Why the command did nothing, in words. */
  readonly problem: string | null;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

/**
 * Asked before the entry fee is taken: what it costs, what is left, when the
 * fee still comes back, and that not checking in loses it. Only the last
 * button sends the registration.
 */
export function CupRegisterConfirm({ cup, t, f, cancelLabel, busy, problem, onConfirm, onCancel }: ConfirmProps) {
  const late = cup.player.code === "not_registered" && cup.player.register.allowed && cup.player.register.checkedInAtOnce;
  const start = f.instant(cup.startsAt, "time");
  return (
    <Dialog ariaLabelledBy="cup-register-title" className="alertDialog cupConfirm" {...(busy ? {} : { onEscape: onCancel })}>
      <div className="dialogScroll">
        <h2 id="cup-register-title">{t("confirmRegisterTitle")}</h2>
        <dl className="cupConfirmSums">
          <div>
            <dt>{t("confirmFee")}</dt>
            <dd>
              <CoinGif className="cupCoin" />
              {formatNumber(f.locale, cup.entryFee)}
            </dd>
          </div>
          {cup.balanceAfterFee !== null ? (
            <div>
              <dt>{t("confirmBalanceAfter")}</dt>
              <dd>
                <CoinGif className="cupCoin" />
                {formatNumber(f.locale, cup.balanceAfterFee)}
              </dd>
            </div>
          ) : null}
        </dl>
        {late ? (
          <ul className="cupConfirmTerms">
            <li data-warn="">{t("confirmLate")}</li>
            <li>{t("confirmLateStart", { time: start })}</li>
          </ul>
        ) : (
          <ul className="cupConfirmTerms">
            <li>{t("confirmRefund", { when: f.instant(cup.checkInOpensAt, "day") })}</li>
            <li data-warn="">{t("confirmNoShow", { from: f.instant(cup.checkInOpensAt, "time"), to: start })}</li>
          </ul>
        )}
        <p className="cupFine">{t("confirmLocalTime")}</p>
        {problem !== null ? (
          <p className="cupProblem" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="dialogActions">
          <Button variant="text" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant="primary" loading={busy} data-autofocus="" onClick={onConfirm}>
            {t("confirmRegisterButton", { fee: cup.entryFee })}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Asked before a place is given up. */
export function CupWithdrawConfirm({ cup, t, busy, problem, onConfirm, onCancel }: Omit<ConfirmProps, "f" | "cancelLabel">) {
  return (
    <Dialog ariaLabelledBy="cup-withdraw-title" className="alertDialog cupConfirm" {...(busy ? {} : { onEscape: onCancel })}>
      <div className="dialogScroll">
        <h2 id="cup-withdraw-title">{t("confirmWithdrawTitle")}</h2>
        <p className="cupConfirmText">{t("confirmWithdrawText", { fee: cup.entryFee })}</p>
        {problem !== null ? (
          <p className="cupProblem" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="dialogActions">
          <Button variant="text" disabled={busy} data-autofocus="" onClick={onCancel}>
            {t("confirmStay")}
          </Button>
          <Button variant="danger" loading={busy} onClick={onConfirm}>
            {t("confirmWithdrawButton")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
