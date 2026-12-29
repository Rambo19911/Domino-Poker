"use client";

import type { TeamRefused } from "@domino-poker/shared";
import { useId, useState, type ChangeEvent, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";

import type { AppStrings } from "../../lib/i18n";
import { amountIn, cursorIn, mostOf, roundAmounts, takenFrom } from "../../lib/teams/amount";
import type { PartProps } from "../../lib/teams/parts";
import { formatNumber } from "../../lib/text/format";
import { Dialog } from "../Dialog";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { TextField } from "../ui/TextField";

/** The window in which coins change hands. `picture`: what or whom it is about; `children`: what is done, or why it can not be done yet. */
export function AmountDialog({ title, picture, labels, onClose, children }: {
  readonly title: string;
  readonly picture: ReactNode;
  readonly labels: AppStrings;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const titleId = useId();
  return (
    <Dialog ariaLabelledBy={titleId} className="alertDialog cupConfirm tmAmount" onEscape={onClose}>
      <div className="dialogScroll">
        <header className="cupDialogHead">
          <h2 id={titleId}>{title}</h2>
          <IconButton size="sm" label={labels.close} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </header>
        <div className="tmAmountPicture">{picture}</div>
        <div className="tmAmountBody">{children}</div>
      </div>
    </Dialog>
  );
}

export interface AmountFormProps extends Pick<PartProps<unknown>, "t" | "locale" | "playClick"> {
  /** Where the coins come from: its name, and how many are there. `null`: that is not known yet. */
  readonly from: string;
  readonly coins: number | null;
  /** What becomes of them. */
  readonly note: string;
  /** What the button says for an amount, and while there is none. */
  readonly words: (amount: number | null) => string;
  /** The same is on its way already, maybe from a window that was closed since. */
  readonly isBusy: boolean;
  /** Why the last press was not done. */
  readonly problem: string | null;
  /** Whether it was done. */
  readonly onGo: (amount: number) => Promise<boolean>;
}

/** How much, and the press that gives it. */
function useAmount({ coins: now, isBusy, onGo }: Pick<AmountFormProps, "coins" | "isBusy" | "onGo">) {
  const [amount, setAmount] = useState(0);
  // From the press on the numbers stay as they were read: the coins go before the window does.
  const [held, setHeld] = useState<number | null>(null);
  const [refused, setRefused] = useState<number | null>(null);

  const coins = held ?? now;
  const { missing, left } = takenFrom(coins, amount);
  const isOnWay = held !== null || isBusy;
  const isReady = left !== null && amount > 0 && !isOnWay;
  const choose = (next: number): void => {
    if (held === null) setAmount(next);
  };
  const go = async (): Promise<void> => {
    if (!isReady) return;
    setHeld(coins);
    if (await onGo(amount)) return;
    setHeld(null);
    setRefused(amount);
  };
  return { amount, coins, missing, left, isOnWay, isReady, isRefused: refused === amount, choose, go };
}

/** How much. Nothing is chosen at first, and what is given, what stays and whose it is then stands over the button that does it. */
export function AmountForm({ t, locale, playClick, from, note, words, problem, ...asked }: AmountFormProps) {
  const { amount, coins, missing, left, isOnWay, isReady, isRefused, choose, go } = useAmount(asked);
  const [sumsId, noteId] = [useId(), useId()];
  const all = mostOf(coins ?? 0);
  const pick = (next: number) => (): void => {
    playClick();
    choose(next);
  };
  return (
    <>
      <Choices coins={all} amount={amount} t={t} locale={locale} onPick={pick} />
      <AmountField amount={amount} missing={missing} t={t} locale={locale} onType={choose} onAll={pick(all)} />
      <dl id={sumsId} className="tmSums">
        <Line words={from} coins={coins} locale={locale} />
        <Line words={t("leftAfter")} coins={left} locale={locale} />
      </dl>
      <p id={noteId} className="tmNote">
        {note}
      </p>
      <div className="tmGo">
        {isRefused && problem !== null ? <p role="alert">{problem}</p> : null}
        <Button aria-disabled={!isReady} aria-busy={isOnWay || undefined} aria-describedby={`${sumsId} ${noteId}`} onClick={() => void go()}>
          {words(amount === 0 ? null : amount)}
        </Button>
      </div>
    </>
  );
}

/** Tells the style sheet how long a number is: as large as there is room for it is how it is written. */
export const signs = (number: string): CSSProperties => ({ "--signs": number.length }) as CSSProperties;

function Choices({ coins, amount, t, locale, onPick }: Pick<AmountFormProps, "t" | "locale"> & { readonly coins: number; readonly amount: number; readonly onPick: (amount: number) => () => void }) {
  const choices = roundAmounts(coins);
  if (choices.length === 0) return null;
  return (
    <div className="cupDonateAmounts" role="group" aria-label={t("amount")}>
      {choices.map((choice) => {
        const words = formatNumber(locale, choice);
        return (
          <button key={choice} type="button" aria-pressed={choice === amount} style={signs(words)} onClick={onPick(choice)}>
            {words}
          </button>
        );
      })}
    </div>
  );
}

/** The amount is written as numbers are, also while it is typed. */
function AmountField({ amount, missing, t, locale, onType, onAll }: Pick<AmountFormProps, "t" | "locale"> & {
  readonly amount: number;
  readonly missing: number;
  readonly onType: (amount: number) => void;
  readonly onAll: () => void;
}) {
  const type = ({ currentTarget: field }: ChangeEvent<HTMLInputElement>): void => {
    const [typed, cursor] = [field.value, field.selectionStart ?? field.value.length];
    // Written anew the field would have its cursor at the end.
    flushSync(() => onType(amountIn(typed)));
    const place = cursorIn(field.value, typed, cursor);
    field.setSelectionRange(place, place);
  };
  return (
    <TextField
      label={t("amount")}
      inputMode="numeric"
      autoComplete="off"
      placeholder={t("enterAmount")}
      value={amount === 0 ? "" : formatNumber(locale, amount)}
      onChange={type}
      error={missing > 0 ? t("tooMuch", { missing }) : undefined}
      trailing={
        <button type="button" className="tmAll" onClick={onAll}>
          {t("all")}
        </button>
      }
    />
  );
}

/** `null`: there is no such number (yet). */
function Line({ words, coins, locale }: Pick<AmountFormProps, "locale"> & { readonly words: string; readonly coins: number | null }) {
  return (
    <div>
      <dt>{words}</dt>
      <dd>{coins === null ? null : formatNumber(locale, coins)}</dd>
    </div>
  );
}

/** What an account still needs before it can give coins away. */
export function Gate({ needs, t }: Pick<AmountFormProps, "t"> & { readonly needs: Extract<TeamRefused, { readonly error: "not_ready" }>["notReady"] }) {
  const { days, games } = needs;
  return (
    <div className="tmGate">
      <p>{t("notYet")}</p>
      <Step {...days} words={t("gateDays", { done: days.done, days: days.needed })} />
      <Step {...games} words={t("gateGames", { done: games.done, games: games.needed })} />
    </div>
  );
}

function Step({ done, needed, words }: { readonly done: number; readonly needed: number; readonly words: string }) {
  return (
    <div className="tmStep" data-done={done >= needed || undefined}>
      <span aria-hidden="true">{words}</span>
      <div className="tmBar" role="progressbar" aria-label={words} aria-valuemin={0} aria-valuenow={done} aria-valuemax={needed}>
        <i style={{ transform: `scaleX(${done / needed})` }} />
      </div>
    </div>
  );
}
