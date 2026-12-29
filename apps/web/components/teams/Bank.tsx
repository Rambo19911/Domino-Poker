"use client";

import { useContext, useEffect, useRef, useState, type RefObject } from "react";

import { effectsAllowed } from "../../lib/effects/motion";
import { CoinsContext } from "../../lib/store/CoinsContext";
import { SAFE } from "../../lib/teams/brand";
import { OverLayer } from "../../lib/teams/overLayer";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { refusalText } from "../../lib/teams/refusals";
import type { Refused } from "../../lib/teams/teamsApi";
import { useDeeds } from "../../lib/teams/useDeeds";
import { formatNumber } from "../../lib/text/format";
import { CoinBalance } from "../CoinBalance";
import { Button } from "../ui/Button";
import { Presence } from "../usePresence";
import { AmountDialog, AmountForm, Gate, signs } from "./AmountDialog";
import { BankHistoryDialog } from "./BankHistory";

const TITLE_ID = "teams-bank";

/** The coins of the team, the way to put own ones to them, and the book of all that came and went. */
export function Bank(props: PartProps<InTeam>) {
  const { state, t, locale, playClick } = props;
  // Each opening is a window of its own: one that comes while the last still fades begins anew.
  const [{ open, nth }, setOpen] = useState<{ readonly open: "deposit" | "history" | null; readonly nth: number }>({ open: null, nth: 0 });
  // Also when a deposit is done later than its window was closed: another may be open by then.
  const close = (): void => setOpen((now) => (now.nth === nth ? { open: null, nth } : now));
  const pressed = (go: () => void) => (): void => {
    playClick();
    go();
  };
  const turnTo = (window: "deposit" | "history") => pressed(() => setOpen({ open: window, nth: nth + 1 }));
  return (
    <section className="tmBank" aria-labelledby={TITLE_ID} data-empty={state.bank === 0 || undefined}>
      <img className="tmSafe" src={SAFE} alt="" draggable={false} />
      <div>
        <header>
          <h3 id={TITLE_ID}>{t("bank")}</h3>
          <Button variant="text" size="sm" className="tmQuiet" onClick={turnTo("history")}>
            {t("history")}
          </Button>
        </header>
        <BankSum coins={state.bank} t={t} locale={locale} />
        <div className="tmPair">
          <Button className="cupAction" variant="secondary" onClick={turnTo("deposit")}>
            {t("deposit")}
          </Button>
        </div>
      </div>
      <OverLayer>
        <Presence open={open === "deposit"}>
          <DepositDialog key={nth} {...props} onDone={close} onClose={pressed(close)} />
        </Presence>
        <Presence open={open === "history"}>
          <BankHistoryDialog key={nth} {...props} onClose={pressed(close)} />
        </Presence>
      </OverLayer>
    </section>
  );
}

/** What is in the bank, by the server alone. It counts to another number, and gives a beat with it. */
function BankSum({ coins, t, locale }: Pick<PartProps<unknown>, "t" | "locale"> & { readonly coins: number }) {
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
    if (effectsAllowed()) line.current?.animate?.([{ transform: "none" }, { transform: "scale(1.07)", offset: 0.35 }, { transform: "none" }], { duration: 520, easing: "ease-out" });
  }, [value]);
  return line;
}

/** Own coins for the team: how many, what stays, and that they are the team's then; or what the account still needs before it can. */
function DepositDialog({ onDone, onClose, ...props }: PartProps<InTeam> & { readonly onDone: () => void; readonly onClose: () => void }) {
  const { state, t, labels, locale, playClick } = props;
  const { balance, refresh } = useContext(CoinsContext);
  useEffect(refresh, [refresh]);
  const { notDone, isOnWay, act } = useDeeds(props);
  const refused = notDone?.refused ?? null;
  const needs = state.depositNeeds ?? neededBy(refused);
  const deposit = async (amount: number): Promise<boolean> => {
    const isDone = await act("deposit", { teamId: state.teamId, amount }, state.name);
    if (isDone) onDone();
    return isDone;
  };
  return (
    <AmountDialog title={t("depositTitle")} labels={labels} onClose={onClose} picture={<SafeWithSum state={state} t={t} locale={locale} />}>
      {needs === null ? (
        <AmountForm
          t={t}
          locale={locale}
          playClick={playClick}
          from={t("youHave")}
          coins={balance}
          note={t("depositStays")}
          words={(amount) => (amount === null ? t("deposit") : t("doDeposit", { coins: amount }))}
          isBusy={isOnWay(({ deed }) => deed === "deposit")}
          problem={refused === null ? null : refusalText(locale, "deposit", refused)}
          onGo={deposit}
        />
      ) : (
        <Gate needs={needs} t={t} />
      )}
    </AmountDialog>
  );
}

/** The page may not know yet what the server says to the press. */
const neededBy = (refused: Refused | null) => (refused?.error === "not_ready" ? refused.notReady : null);

/** The safe as large as there is room for it, and what is in it. */
function SafeWithSum({ state, t, locale }: Pick<PartProps<InTeam>, "state" | "t" | "locale">) {
  return (
    <>
      <img className="tmSafe" src={SAFE} alt="" draggable={false} />
      <div>
        <span>{t("inTheBank")}</span>
        <BankSum coins={state.bank} t={t} locale={locale} />
      </div>
    </>
  );
}
