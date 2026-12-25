"use client";

import { cup as shared } from "@domino-poker/shared";
import { useContext, useEffect, useState } from "react";

import type { CupFormat } from "../../lib/cup/format";
import type { CupModel } from "../../lib/cup/model";
import { donationFailureText, donationRefusalText, donationsClosedText } from "../../lib/cup/problemText";
import type { CupTexts } from "../../lib/cup/texts";
import type { UseCup } from "../../lib/cup/useCup";
import { getAppStrings } from "../../lib/i18n";
import { CoinsContext } from "../../lib/store/CoinsContext";
import { ASK_FIRST_FROM } from "../../lib/store/itemState";
import { COIN_PICTURE, PATRON_SEAL } from "../../lib/store/shopArt";
import { shopTexts } from "../../lib/store/texts";
import { formatNumber } from "../../lib/text/format";
import { Dialog } from "../Dialog";
import { firstClick, firstPress } from "../shop/ItemOffer";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";

const TITLE_ID = "cup-donate-title";

/**
 * Coins given to the prizes: how much, where each half goes, what comes back and what is
 * got for it, all before the button that takes them. It closes once they are given.
 */
export function CupDonateDialog({ cup, t, f, sending, onGive, onClose }: {
  readonly cup: CupModel;
  readonly t: CupTexts;
  readonly f: CupFormat;
  /** On its way: the button waits, also in a window opened again meanwhile. */
  readonly sending: boolean;
  readonly onGive: UseCup["donate"];
  readonly onClose: () => void;
}) {
  const labels = getAppStrings(f.locale);
  const shop = shopTexts(f.locale);
  const coins = useContext(CoinsContext);
  const { refresh } = coins;
  useEffect(refresh, [refresh]);
  const [amount, setAmount] = useState(shared.DONATION_CHOICES[0]!);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const number = (value: number): string => formatNumber(f.locale, value);
  const added = shared.intoFund(amount);
  const balance = coins.balance ?? cup.balance;
  const missing = balance === null ? 0 : Math.max(0, amount - balance);
  const isReady = missing === 0 && !sending;

  const pick = (next: typeof amount): void => {
    setAmount(next);
    setAsking(false);
    setProblem(null);
  };
  const give = async (): Promise<void> => {
    if (!isReady) return;
    setProblem(null);
    if (!asking && amount >= ASK_FIRST_FROM) return setAsking(true);
    setAsking(false);
    const result = await onGive({ cupId: cup.id, amount });
    if (result.kind === "busy") return;
    refresh();
    if (result.kind === "done") return onClose();
    setProblem(result.kind === "refused" ? donationRefusalText(result.code, cup.phase, t, shop) : donationFailureText(result.failure, t));
  };

  const line = (): string | null => {
    if (missing > 0) return shop("needMore", { missing });
    return asking ? t("patAsk", { amount }) : problem;
  };
  return (
    <Dialog ariaLabelledBy={TITLE_ID} className="alertDialog cupConfirm cupDonate" onEscape={onClose}>
      <div className="dialogScroll">
        <header className="cupDialogHead">
          <img src={PATRON_SEAL} alt="" width={44} height={44} draggable={false} />
          <h2 id={TITLE_ID}>{t("patBecome")}</h2>
          {balance === null ? null : (
            <p className="cupDonateBalance">
              {number(balance)} <Coin />
            </p>
          )}
          <IconButton size="sm" label={labels.close} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </header>
        <div className="cupDonateAmounts" role="group" aria-label={t("patAmounts")}>
          {shared.DONATION_CHOICES.map((choice) => (
            <button key={choice} type="button" aria-pressed={choice === amount} aria-disabled={sending || undefined} onClick={() => (sending ? undefined : pick(choice))}>
              {number(choice)}
            </button>
          ))}
        </div>
        <dl className="cupConfirmSums">
          <div>
            <dt>{t("patAdded")}</dt>
            <dd>
              +{number(added)} <Coin />
            </dd>
          </div>
          <div data-gone="">
            <dt>{t("patLeaves")}</dt>
            <dd>
              {number(amount - added)} <Coin />
            </dd>
          </div>
        </dl>
        <ul className="cupConfirmTerms">
          <li>{t("patReturned")}</li>
          <li>{t("patBadge")}</li>
          <li>{t("patKeep")}</li>
        </ul>
        {cup.takesDonations ? (
          <div className="cupDonateFoot" onKeyDown={firstPress}>
            <p role="status">{line()}</p>
            <div>
              {/* It stays the same button, and so keeps the focus, whatever it says. */}
              <Button className="cupDonateGive" aria-disabled={!isReady} onClick={firstClick(() => void give())}>
                {sending ? shop("giftSending") : asking ? shop("confirm", { price: amount }) : t("patGive", { amount })}
              </Button>
              {asking ? (
                <Button variant="secondary" onClick={() => setAsking(false)}>
                  {labels.cancel}
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="cupDonateClosed" role="status">
            {donationsClosedText(cup.phase, t)}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function Coin() {
  return <img className="shopCoin" src={COIN_PICTURE} alt="" draggable={false} />;
}
