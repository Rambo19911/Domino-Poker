"use client";

import { Fragment, useEffect, useId, useRef } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { byDays, dayWords, moveWords, useBankHistory, type BankHistory, type Movement } from "../../lib/teams/bankHistory";
import { SAFE } from "../../lib/teams/brand";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { teamMessagesOf } from "../../lib/teams/texts";
import { formatInstant, formatNumber } from "../../lib/text/format";
import { CoinIcon } from "../CoinIcon";
import { Dialog } from "../Dialog";
import { PlayerAvatar } from "../PlayerAvatar";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { Safe } from "./AmountDialog";

type Words = Pick<PartProps<InTeam>, "t" | "locale">;

const FACE = 28;

/** Every coin that came into the bank or left it: who, how much, when and to whom. */
export function BankHistoryDialog({ state, t, labels, locale, playClick, onClose }: PartProps<InTeam> & { readonly onClose: () => void }) {
  const titleId = useId();
  const books = useBankHistory(state.bank);
  const list = useRef<HTMLDivElement>(null);
  const isAll = books.more === null;
  // The button that brought the last of them is gone.
  useEffect(() => {
    if (isAll && document.activeElement === document.body) list.current?.focus({ preventScroll: true });
  }, [isAll]);
  const readOn = (): void => {
    playClick();
    books.more?.();
  };
  return (
    <Dialog ariaLabelledBy={titleId} className="alertDialog cupConfirm tmHistory" onEscape={onClose}>
      <header className="cupDialogHead">
        <Safe coins={state.bank} />
        <h2 id={titleId}>{t("historyTitle")}</h2>
        <p className="tmCoins">
          {formatNumber(locale, state.bank)}
          <CoinIcon />
        </p>
        <IconButton size="sm" label={labels.close} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </header>
      <div ref={list} className="dialogScroll" role="group" aria-labelledby={titleId} aria-busy={books.rows === null && !books.hasFailed} tabIndex={0}>
        <Book rows={books.rows ?? []} t={t} locale={locale} />
        <BookEnd {...books} t={t} retry={labels.leaderboardRetry} onMore={readOn} />
      </div>
    </Dialog>
  );
}

/** What stands under the last row: that no answer came, that there is none yet, or the way to the older ones. */
function BookEnd({ rows, hasFailed, isBusy, more, t, retry, onMore }: BankHistory & Pick<Words, "t"> & { readonly retry: string; readonly onMore: () => void }) {
  if (rows?.length === 0 && !hasFailed) return <p className="tmBookEnd">{t("historyEmpty")}</p>;
  if (more === null || (rows === null && !hasFailed)) return null;
  return (
    <div className="tmBookEnd">
      {hasFailed ? <p role="alert">{t("noConnection")}</p> : null}
      <Button className="cupAction" variant="secondary" aria-busy={isBusy || undefined} onClick={onMore}>
        {hasFailed ? retry : t("showMore")}
      </Button>
    </div>
  );
}

function Book({ rows, t, locale }: Words & { readonly rows: readonly Movement[] }) {
  const now = Date.now();
  return byDays(rows).map((day) => (
    <Fragment key={new Date(day[0].at).toDateString()}>
      <h3>{dayWords(day[0].at, now, locale, t)}</h3>
      <ol>
        {day.map((row) => (
          <Row key={row.at} row={row} t={t} locale={locale} />
        ))}
      </ol>
    </Fragment>
  ));
}

function Row({ row, t, locale }: Words & { readonly row: Movement }) {
  const { at, delta, balance, reason, member, by } = row;
  const coins = formatNumber(locale, Math.abs(delta));
  return (
    <li>
      <time dateTime={new Date(at).toISOString()}>{formatInstant(locale, at, "time")}</time>
      <Face person={reason === "grant" ? by : member} />
      <Move row={row} t={t} locale={locale} />
      <b data-in={delta > 0 || undefined}>{delta > 0 ? `+${coins}` : `\u2212${coins}`}</b>
      <span className="tmAfter" role="img" aria-label={t("bankAfter", { coins: balance })} title={t("bankAfter", { coins: balance })}>
        {formatNumber(locale, balance)}
      </span>
    </li>
  );
}

/** Where there is nobody (any more), it is the bank itself. */
function Face({ person }: { readonly person: Movement["member"] }) {
  if (person === null) return <img className="tmSafe" src={SAFE} alt="" draggable={false} />;
  return <PlayerAvatar place="cup" src={avatarUrl(person.avatar)} loadout={undefined} listSize={FACE} />;
}

/** The names stand out of the words between them, and a long one is cut without those. */
function Move({ row, t, locale }: Words & { readonly row: Movement }) {
  const former = t("formerMember");
  const names: Readonly<Record<string, string>> = { by: row.by?.name ?? former, name: row.member?.name ?? former };
  const parts = templateOf(row, t, locale).split(/\{(\w+)\}/u).map((part, nth) => (nth % 2 === 0 ? part : names[part]!));
  return (
    <span className="tmMove" title={parts.join("")}>
      {parts.map((part, nth) => {
        const Part = nth % 2 === 0 ? "span" : "b";
        return part === "" ? null : <Part key={nth}>{part}</Part>;
      })}
    </span>
  );
}

function templateOf(row: Movement, t: Words["t"], locale: Words["locale"]): string {
  const words = moveWords(row);
  if (words !== null) return teamMessagesOf(locale)[words];
  // A later release may write of what this page does not know: with nobody in it, it is the bank's own.
  return row.reason === "deposit" || row.member !== null ? "{name}" : t("bank");
}
