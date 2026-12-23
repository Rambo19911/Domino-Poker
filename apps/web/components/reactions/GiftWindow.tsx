"use client";

import { GIFT_PRICES, type GiftId, type GiftRequest } from "@domino-poker/shared";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";

import type { GiftProblem } from "../../lib/reactions/giftOrder";
import { giftName, GIFTS, mustConfirm, rememberConfirmed } from "../../lib/reactions/gifts";
import type { ReactionSeat } from "../../lib/reactions/seat";
import { CoinsContext } from "../../lib/store/CoinsContext";
import { COIN_PICTURE, giftPath } from "../../lib/store/shopArt";
import type { ShopTexts } from "../../lib/store/texts";
import { formatNumber } from "../../lib/text/format";
import { Countdown } from "../Countdown";
import { Dialog } from "../Dialog";
import { TableClock } from "../profile/TableClock";
import { firstClick, firstPress } from "../shop/ItemOffer";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { useGiftOrder, type useReactions } from "./TableReactions";
import { secondsOf } from "./waiting";

type Reactions = NonNullable<ReturnType<typeof useReactions>>;

const TITLE_ID = "gift-window-title";

const PROBLEMS = {
  short: "giftShort",
  notPlaying: "giftNotNow",
  guest: "giftSignIn",
  notSent: "giftNotSent",
  noAnswer: "giftNoAnswer"
} as const satisfies Record<GiftProblem, string>;

export const giftProblemText = (problem: GiftProblem, text: ShopTexts): string => text(PROBLEMS[problem]);

/** What can be given to one player at the table. It takes the place of that player's window, and is gone once the gift is paid. */
export function GiftWindow({ to, reactions, playClick, onClose }: { readonly to: ReactionSeat; readonly reactions: Reactions; readonly playClick: () => void; readonly onClose: () => void }) {
  const { labels, locale, text, clock, setGiving } = reactions;
  const { signedIn, balance, refresh } = useContext(CoinsContext);
  const [picked, setPicked] = useState<GiftId | null>(null);
  const [asking, setAsking] = useState(false);
  const { sending } = useGiftOrder(reactions);
  useEffect(refresh, [refresh]);
  useEffect(() => {
    setGiving(true);
    return () => setGiving(false);
  }, [setGiving]);
  useClosedOncePaid(reactions, onClose);

  const close = (): void => {
    playClick();
    onClose();
  };
  const pick = (id: GiftId): void => {
    playClick();
    setPicked(id);
    setAsking(false);
  };
  const isDear = (id: GiftId): boolean => balance !== null && GIFT_PRICES[id] > balance;

  return (
    <Dialog ariaLabelledBy={TITLE_ID} className="giftDialog dialogInPlace" onEscape={close}>
      <header>
        <h2 id={TITLE_ID}>{text("giftFor", { name: to.name })}</h2>
        {balance === null ? null : <p className="giftBalance"><Coins amount={formatNumber(locale, balance)} /></p>}
        <IconButton className="giftClose" size="sm" label={labels.close} onClick={close}>
          <CloseIcon />
        </IconButton>
      </header>
      <div className="giftNote">
        <TableClock labels={labels} clock={clock} />
        <p>{text("giftNote")}</p>
      </div>
      <div className="giftChoices">
        {GIFTS.map((id) => {
          const price = formatNumber(locale, GIFT_PRICES[id]);
          return (
            <button key={id} type="button" data-gift={id} data-dear={isDear(id) || undefined} aria-pressed={picked === id} aria-disabled={sending !== null || undefined} aria-label={`${giftName(id)}, ${price}`} onClick={() => (sending === null ? pick(id) : undefined)}>
              <img src={giftPath(id)} alt="" draggable={false} />
              <span className="giftName">{giftName(id)}</span>
              <span className="giftPrice"><Coins amount={price} /></span>
            </button>
          );
        })}
      </div>
      {signedIn ? (
        <Offer to={to} picked={picked} asking={asking} onAsk={setAsking} reactions={reactions} playClick={playClick} />
      ) : (
        <div className="giftFoot"><p>{text("giftSignIn")}</p></div>
      )}
    </Dialog>
  );
}

/** The foot of the window: what stands in the way or what is asked, and the one button. */
function Offer({ to, picked, asking, onAsk, reactions, playClick }: {
  readonly to: ReactionSeat;
  readonly picked: GiftId | null;
  readonly asking: boolean;
  readonly onAsk: (asking: boolean) => void;
  readonly reactions: Reactions;
  readonly playClick: () => void;
}) {
  const { labels, text, order } = reactions;
  const { balance } = useContext(CoinsContext);
  const { sending, waitUntil, problem } = useGiftOrder(reactions);
  const price = picked === null ? 0 : GIFT_PRICES[picked];
  const missing = balance === null ? 0 : Math.max(0, price - balance);
  const isReady = picked !== null && missing === 0 && sending === null && waitUntil === null;

  const send = (): void => {
    if (!isReady) return;
    playClick();
    if (!asking && mustConfirm(picked)) return onAsk(true);
    if (asking) rememberConfirmed();
    onAsk(false);
    order.give({ toSeat: to.seat as GiftRequest["toSeat"], giftId: picked });
  };

  const line = (): ReactNode => {
    if (missing > 0) return <>{text("needMore", { missing })} <Coin /></>;
    if (asking) return text("confirmAsk", { price });
    return problem === null ? null : giftProblemText(problem, text);
  };
  return (
    <div className="giftFoot" onKeyDown={firstPress}>
      <p role="status">{line()}</p>
      <div className="giftButtons">
        {/* It stays the same button, and so keeps the focus, whatever it says. */}
        <Button className="giftSend" aria-disabled={!isReady} onClick={firstClick(send)}><span><SendWord picked={picked} asking={asking} reactions={reactions} /></span></Button>
        {asking ? <Button variant="secondary" onClick={() => onAsk(false)}>{labels.cancel}</Button> : null}
      </div>
    </div>
  );
}

/** What the button says: what pressing it does, or why nothing now. */
function SendWord({ picked, asking, reactions }: { readonly picked: GiftId | null; readonly asking: boolean; readonly reactions: Reactions }) {
  const { text } = reactions;
  const { sending, waitUntil } = useGiftOrder(reactions);
  if (sending !== null) return text("giftSending");
  if (waitUntil !== null) return <Countdown until={waitUntil} now={Date.now}>{(left) => <>{text("reactionsWait", { seconds: secondsOf(left) })}</>}</Countdown>;
  if (picked === null) return text("giftSend");
  const price = GIFT_PRICES[picked];
  return <>{asking ? text("confirm", { price }) : text("giftSendOne", { gift: giftName(picked), price })} <Coin /></>;
}

function useClosedOncePaid(reactions: Reactions, onClose: () => void): void {
  const { sending, problem } = useGiftOrder(reactions);
  const wasSending = useRef(false);
  const isPaid = wasSending.current && sending === null && problem === null;
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
    wasSending.current = sending !== null;
    if (isPaid) latest.current();
  });
}

function Coins({ amount }: { readonly amount: string }) {
  return <>{amount} <Coin /></>;
}

const Coin = () => <img className="shopCoin" src={COIN_PICTURE} alt="" draggable={false} />;
