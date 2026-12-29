"use client";

import { useContext, useEffect } from "react";

import { CoinsContext } from "../../lib/store/CoinsContext";
import { useSwitches } from "../../lib/switches/useSwitches";
import { SAFE } from "../../lib/teams/brand";
import { OverLayer } from "../../lib/teams/overLayer";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { nothingOutText, refusalText } from "../../lib/teams/refusals";
import type { Refused } from "../../lib/teams/teamsApi";
import { useDeeds } from "../../lib/teams/useDeeds";
import { useOneWindow } from "../../lib/teams/useOneWindow";
import { Button } from "../ui/Button";
import { Presence } from "../usePresence";
import { AmountDialog, AmountForm, BankSum, Gate, SafeWithSum } from "./AmountDialog";
import { BankHistoryDialog } from "./BankHistory";
import { GiveDialog } from "./GiveDialog";
import { RequestDialog } from "./RequestDialog";

const TITLE_ID = "teams-bank";

/** The coins of the team, the ways to put own ones to them and to get some out, and the book of all that came and went. */
export function Bank(props: PartProps<InTeam>) {
  const { state, t, locale, playClick } = props;
  const { open, nth, openWith, close } = useOneWindow<"deposit" | "request" | "take" | "history">();
  const me = state.members.find(({ isMe }) => isMe);
  const pressed = (go: () => void) => (): void => {
    playClick();
    go();
  };
  const turnTo = (window: NonNullable<typeof open>) => pressed(() => openWith(window));
  const window = { ...props, onDone: close, onClose: pressed(close) };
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
          {state.role === "leader" ? (
            <Button className="cupAction" variant="secondary" disabled={!state.may.pay || state.bank === 0} onClick={turnTo("take")}>
              {t("take")}
            </Button>
          ) : (
            <Button className="cupAction" variant="secondary" disabled={!state.may.request || state.bank === 0} onClick={turnTo("request")}>
              {t("request")}
            </Button>
          )}
        </div>
      </div>
      <NothingOut {...props} />
      <OverLayer>
        <Presence open={open === "deposit"}>
          <DepositDialog key={nth} {...window} />
        </Presence>
        <Presence open={open === "request"}>
          <RequestDialog key={nth} {...window} />
        </Presence>
        <Presence open={open === "take" && me !== undefined}>{me === undefined ? null : <GiveDialog key={nth} {...window} mate={me} />}</Presence>
        <Presence open={open === "history"}>
          <BankHistoryDialog key={nth} {...window} />
        </Presence>
      </OverLayer>
    </section>
  );
}

/** That the bank gives nothing out now, and until when. */
function NothingOut({ state, locale }: PartProps<InTeam>) {
  const isOn = useSwitches().isOn("teamPayouts");
  const isPaused = state.role === "leader" ? !state.may.pay : !isOn;
  return isPaused || state.payoutsFrom !== null ? <p className="tmNothingOut">{nothingOutText(locale, state.payoutsFrom)}</p> : null;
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
          tooFew={(missing) => t("tooMuch", { missing })}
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
