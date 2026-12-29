"use client";

import { useSwitches } from "../../lib/switches/useSwitches";
import { OverLayer } from "../../lib/teams/overLayer";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { nothingOutText } from "../../lib/teams/refusals";
import { useIncome, type Income } from "../../lib/teams/useIncome";
import { useOneWindow } from "../../lib/teams/useOneWindow";
import { withNodes } from "../../lib/teams/withNodes";
import { formatNumber } from "../../lib/text/format";
import { Button } from "../ui/Button";
import { Presence } from "../usePresence";
import { BankSum, Safe, SafeWithSum } from "./AmountDialog";
import { BankHistoryDialog } from "./BankHistory";
import { GiveDialog } from "./GiveDialog";
import { OwnCoinsDialog, type OwnCoinsProps } from "./OwnCoinsDialog";
import { RequestDialog } from "./RequestDialog";

const TITLE_ID = "teams-bank";

/** The coins of the team, the ways to put own ones to them and to get some out, and the book of all that came and went. `isHeld`: what the crystal has paid waits for greater news of it. */
export function Bank({ isHeld = false, ...props }: PartProps<InTeam> & { readonly isHeld?: boolean }) {
  const { state, t, locale, playClick } = props;
  const { open, nth, openWith, close } = useOneWindow<"deposit" | "request" | "take" | "history">();
  const me = state.members.find(({ isMe }) => isMe);
  const income = useIncome(props, isHeld);
  const pressed = (go: () => void) => (): void => {
    playClick();
    go();
  };
  const turnTo = (window: NonNullable<typeof open>) => pressed(() => openWith(window));
  const window = { ...props, onDone: close, onClose: pressed(close) };
  return (
    <section className="tmBank" aria-labelledby={TITLE_ID}>
      <Safe coins={income.bank} />
      <div>
        <header>
          <h3 id={TITLE_ID}>{t("bank")}</h3>
          <Button variant="text" size="sm" className="tmQuiet" onClick={turnTo("history")}>
            {t("history")}
          </Button>
        </header>
        <BankSum coins={income.bank} t={t} locale={locale} />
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
      <FromCrystal {...income} t={t} locale={locale} />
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

/** What the crystal has paid for yesterday, and what of it is owed to the player's own game. Until it is told the words only keep their place, so that nothing moves away under a hand. */
function FromCrystal({ paid, isTold, t, locale }: Pick<Income, "paid" | "isTold"> & Pick<PartProps<InTeam>, "t" | "locale">) {
  if (paid === null) return null;
  const line = (words: string, coins: number) => <span>{withNodes(words, { coins: <b>{formatNumber(locale, coins)}</b> })}</span>;
  return (
    <p className="tmPaid" role="status" data-told={isTold || undefined}>
      {line(t("crystalPaid"), paid.income)}
      {paid.own > 0 ? line(t("yourGameAdded"), paid.own) : null}
    </p>
  );
}

/** That the bank gives nothing out now, and until when. */
function NothingOut({ state, locale }: PartProps<InTeam>) {
  const isOn = useSwitches().isOn("teamPayouts");
  const isPaused = state.role === "leader" ? !state.may.pay : !isOn;
  return isPaused || state.payoutsFrom !== null ? <p className="tmNothingOut">{nothingOutText(locale, state.payoutsFrom)}</p> : null;
}

/** Own coins for the bank: they are the team's then. */
function DepositDialog(props: OwnCoinsProps) {
  const { state, t, locale } = props;
  return (
    <OwnCoinsDialog
      {...props}
      deed="deposit"
      title={t("depositTitle")}
      picture={<SafeWithSum state={state} t={t} locale={locale} />}
      note={t("depositStays")}
      words={(amount) => (amount === null ? t("deposit") : t("doDeposit", { coins: amount }))}
    />
  );
}
