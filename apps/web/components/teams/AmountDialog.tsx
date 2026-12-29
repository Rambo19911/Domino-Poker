"use client";

import { TEAM_CONFIG, type TeamRefused } from "@domino-poker/shared";
import { useEffect, useId, useRef, useState, type ChangeEvent, type CSSProperties, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";

import { beat, landsIn } from "../../lib/effects/coinFlight";
import type { AppStrings } from "../../lib/i18n";
import { amountIn, cursorIn, mostOf, roundAmounts, takenFrom } from "../../lib/teams/amount";
import { SAFE } from "../../lib/teams/brand";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import type { Limit } from "../../lib/teams/room";
import { formatNumber } from "../../lib/text/format";
import { CoinBalance } from "../CoinBalance";
import { Dialog } from "../Dialog";
import { firstClick, firstPress } from "../shop/ItemOffer";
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

/** The safe of the bank with so many coins in it: dark while there are none, for they light it up. */
export const Safe = ({ coins }: { readonly coins: number }) => <img className="tmSafe" src={SAFE} alt="" draggable={false} data-empty={coins === 0 || undefined} />;

/** The safe as large as there is room for it, and what is in it. */
export function SafeWithSum({ state, t, locale }: Pick<PartProps<InTeam>, "state" | "t" | "locale">) {
  return (
    <>
      <Safe coins={state.bank} />
      <div>
        <span>{t("inTheBank")}</span>
        <BankSum coins={state.bank} t={t} locale={locale} />
      </div>
    </>
  );
}

/** What is in the bank, by the server alone. It counts to another number, and gives a beat with it, or when the coins that are on their way have come. */
export function BankSum({ coins, t, locale }: Pick<PartProps<unknown>, "t" | "locale"> & { readonly coins: number }) {
  return (
    <p ref={useBeat(coins)} className="tmBankSum" style={signs(formatNumber(locale, coins))}>
      <CoinBalance value={coins} label={t("inTheBank")} localeCode={locale} />
    </p>
  );
}

function useBeat(value: number): RefObject<HTMLParagraphElement | null> {
  const line = useRef<HTMLParagraphElement>(null);
  const shown = useRef(value);
  useEffect(() => {
    if (shown.current === value) return;
    shown.current = value;
    beat(line.current, landsIn(document.querySelector(".tmBank > .tmSafe")));
  }, [value]);
  return line;
}

export interface AmountFormProps extends Pick<PartProps<unknown>, "t" | "locale" | "playClick"> {
  /** Where the coins come from. Missing: they are only asked for, so none go yet, and nothing is said of what would be left. */
  readonly from?: string;
  /** How many are there. `null`: that is not known yet. */
  readonly coins: number | null;
  /** What is wrong with an amount for which there are too few. */
  readonly tooFew: (missing: number) => string;
  /** So many get the amount each. */
  readonly times?: number;
  /** What stands before the sum that goes, where it is not plain from the window whose it is then. */
  readonly to?: (amount: number) => string;
  readonly limit?: Limit | undefined;
  /** What it begins with. */
  readonly first?: number;
  /** What is asked besides, and whether that has been answered. */
  readonly children?: ReactNode;
  readonly isWhole?: boolean;
  /** What becomes of the coins. */
  readonly note?: string;
  /** What the button says for an amount, and while there is none. */
  readonly words: (amount: number | null) => string;
  /** The same is on its way already, maybe from a window that was closed since. */
  readonly isBusy: boolean;
  /** Why the last press was not done. */
  readonly problem: string | null;
  /** Whether it was done. */
  readonly onGo: (amount: number) => Promise<boolean>;
}

const NO_LIMIT: Limit = { most: Infinity, says: "" };

/** What an amount comes to, and whether it may go. */
function judge(amount: number, { coins, times, tooFew, limit = NO_LIMIT }: Pick<AmountFormProps, "coins" | "tooFew" | "limit"> & { readonly times: number }) {
  const sum = amount * times;
  const { missing, left } = takenFrom(coins, sum);
  const tooMuch = amount > limit.most ? limit.says : null;
  const wrong = missing > 0 ? tooFew(missing) : tooMuch;
  return { sum, left, wrong, most: Math.min(mostOf(coins ?? 0, times), limit.most), isGood: left !== null && wrong === null && amount > 0 };
}

type Asked = Pick<AmountFormProps, "coins" | "tooFew" | "times" | "limit" | "first" | "isWhole" | "isBusy" | "onGo">;

/** How much, and the press that gives it. */
function useAmount({ coins: now, tooFew, times = 1, limit, first = 0, isWhole = true, isBusy, onGo }: Asked) {
  const [amount, setAmount] = useState(first);
  // From the press on the numbers stay as they were read: the coins go before the window does.
  const [held, setHeld] = useState<number | null>(null);
  const [refused, setRefused] = useState<number | null>(null);

  const coins = held ?? now;
  const { isGood, ...judged } = judge(amount, { coins, times, tooFew, limit });
  const isOnWay = held !== null || isBusy;
  const isReady = isGood && isWhole && !isOnWay;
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
  return { ...judged, amount, coins, isOnWay, isReady, isRefused: refused === amount, choose, go };
}

/** How much. Unless it was asked for nothing is chosen at first, and what is given, what stays and whose it is then stands over the button that does it. */
export function AmountForm({ t, locale, playClick, from, to, children, note, words, problem, ...asked }: AmountFormProps) {
  const { amount, most, wrong, isOnWay, isReady, isRefused, choose, go, ...sums } = useAmount(asked);
  const [sumsId, noteId] = [useId(), useId()];
  const told = [from === undefined ? "" : sumsId, note === undefined ? "" : noteId].filter(Boolean).join(" ");
  const pick = (next: number) => (): void => {
    playClick();
    choose(next);
  };
  return (
    <>
      <Choices most={most} amount={amount} t={t} locale={locale} onPick={pick} />
      <AmountField amount={amount} wrong={wrong} t={t} locale={locale} onType={choose} onAll={pick(most)} />
      {children}
      {from === undefined ? null : <Sums id={sumsId} from={from} to={to?.(amount)} {...sums} t={t} locale={locale} />}
      {note === undefined ? null : (
        <p id={noteId} className="tmNote">
          {note}
        </p>
      )}
      <GoButton isOff={!isReady} isOnWay={isOnWay} toldIn={told} problem={isRefused ? problem : null} onGo={() => void go()}>
        {words(amount === 0 ? null : amount)}
      </GoButton>
    </>
  );
}

/** The press that does it, and over it why the last one was not done. `toldIn`: the elements that say what comes of it. */
function GoButton({ isOff, isOnWay, toldIn, problem, onGo, children }: {
  readonly isOff: boolean;
  readonly isOnWay: boolean;
  readonly toldIn: string;
  readonly problem: string | null;
  readonly onGo: () => void;
  readonly children: string;
}) {
  return (
    <div className="tmGo">
      {problem === null ? null : <p role="alert">{problem}</p>}
      {/* The window may open with an amount in it, and with this button right where it was pressed to come. */}
      <Button aria-disabled={isOff} aria-busy={isOnWay || undefined} aria-describedby={toldIn || undefined} onKeyDown={firstPress} onClick={firstClick(onGo)}>
        {children}
      </Button>
    </div>
  );
}

/** Tells the style sheet how long a number is: as large as there is room for it is how it is written. */
export const signs = (number: string): CSSProperties => ({ "--signs": number.length }) as CSSProperties;

function Choices({ most, amount, t, locale, onPick }: Pick<AmountFormProps, "t" | "locale"> & { readonly most: number; readonly amount: number; readonly onPick: (amount: number) => () => void }) {
  const choices = roundAmounts(most);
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
function AmountField({ amount, wrong, t, locale, onType, onAll }: Pick<AmountFormProps, "t" | "locale"> & {
  readonly amount: number;
  readonly wrong: string | null;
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
      error={wrong ?? undefined}
      trailing={
        <button type="button" className="tmAll" onClick={onAll}>
          {t("all")}
        </button>
      }
    />
  );
}

/** What is there, what goes to whom, and what is left then. */
function Sums({ id, from, to, coins, sum, left, t, locale }: Pick<AmountFormProps, "t" | "locale" | "coins"> & {
  readonly id: string;
  readonly from: string;
  readonly to: string | undefined;
  readonly sum: number;
  readonly left: number | null;
}) {
  return (
    <dl id={id} className="tmSums">
      <Line words={from} coins={coins} locale={locale} />
      {to === undefined ? null : <Line words={to} coins={sum} locale={locale} />}
      <Line words={t("leftAfter")} coins={left} locale={locale} />
    </dl>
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

/** Why, in the player's own words. The sign that would be one too many is not written. */
export function ReasonField({ label, value, t, onType }: Pick<AmountFormProps, "t"> & { readonly label: string; readonly value: string; readonly onType: (value: string) => void }) {
  const max = TEAM_CONFIG.reasonLength;
  // Counted as the server counts, and as a player does: a smiley is one.
  const used = [...value].length;
  return (
    <div className="tmReason">
      <TextField label={label} autoComplete="off" value={value} onChange={({ currentTarget }) => onType([...currentTarget.value].slice(0, max).join(""))} />
      <p className="tmCount">
        <span aria-hidden="true">
          {used} / {max}
        </span>
        <span className="srOnly">{t("charactersOf", { used, max })}</span>
      </p>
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
