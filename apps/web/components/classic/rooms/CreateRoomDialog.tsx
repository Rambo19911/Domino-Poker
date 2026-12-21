"use client";

import { useState, type FormEvent } from "react";
import { CLASSIC_CONFIG } from "@domino-poker/core/classic";

import { TARGETS } from "../../../lib/classic/targets";
import type { ClassicTexts } from "../../../lib/classic/texts";
import { Dialog } from "../../Dialog";

/** The fee as typed: a whole number of coins from 0; anything else is 0. */
function feeOf(input: string): number {
  const fee = Number.parseInt(input, 10);
  return Number.isFinite(fee) && fee > 0 ? fee : 0;
}

/**
 * A new room (design 05, "Gaita" 3): the points to win and the entry fee, 0 for a
 * free room. The fee may not be more than the coins the player has; the server
 * decides in the end.
 */
export function CreateRoomDialog({
  balance,
  busy,
  t,
  onCreate,
  onCancel
}: {
  readonly balance: number | null;
  /** The room is being made: the dialog waits for the server. */
  readonly busy: boolean;
  readonly t: ClassicTexts;
  readonly onCreate: (target: number, entryFee: number) => void;
  readonly onCancel: () => void;
}) {
  const [target, setTarget] = useState<number>(CLASSIC_CONFIG.target.default);
  const [feeInput, setFeeInput] = useState("0");
  const fee = feeOf(feeInput);
  const tooHigh = fee > (balance ?? 0);
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!tooHigh && !busy) onCreate(target, fee);
  };

  return (
    <Dialog ariaLabelledBy="classic-create-title" className="alertDialog classicCreateDialog" onEscape={onCancel}>
      <form onSubmit={submit}>
        <h2 id="classic-create-title">{t("createTitle")}</h2>
        <fieldset className="classicChoice targets">
          <legend>{t("createTarget")}</legend>
          {TARGETS.map((one) => (
            <button key={one} type="button" aria-pressed={target === one} onClick={() => setTarget(one)}>
              {one}
            </button>
          ))}
        </fieldset>
        <div className="mpNumberField classicFeeField">
          <label htmlFor="classic-create-fee">{t("createFee")}</label>
          <input
            id="classic-create-fee"
            type="number"
            inputMode="numeric"
            min={0}
            max={balance ?? 0}
            step={1}
            value={feeInput}
            aria-invalid={tooHigh || undefined}
            onChange={(event) => setFeeInput(event.currentTarget.value)}
            onBlur={() => setFeeInput(String(fee))}
          />
          <small>
            {fee > 0 ? t("createFeeHint") : t("createFeeNone")} · {t("createBalance", { coins: t("balance", { count: balance ?? 0 }) })}
          </small>
          {tooHigh ? (
            <small className="mpDialogWarning" role="alert">
              {t("createFeeTooHigh")}
            </small>
          ) : null}
        </div>
        <p className="classicCreateNote">{t("createNote")}</p>
        <div className="dialogActions">
          <button className="textButton" type="button" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button className="primaryButton" type="submit" disabled={tooHigh || busy} aria-busy={busy || undefined}>
            {t("create")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
