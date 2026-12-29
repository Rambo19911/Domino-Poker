"use client";

import { useContext, useId, useState } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { CoinsContext } from "../../lib/store/CoinsContext";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { notDoneText } from "../../lib/teams/refusals";
import { isAnswered, type CoinRequest, type RequestEnd } from "../../lib/teams/requests";
import { roomIn } from "../../lib/teams/room";
import { useDeeds } from "../../lib/teams/useDeeds";
import { formatNumber } from "../../lib/text/format";
import { CoinIcon } from "../CoinIcon";
import { Dialog } from "../Dialog";
import { PlayerAvatar } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import { firstClick, firstPress } from "../shop/ItemOffer";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { AmountDialog, AmountForm, ReasonField, SafeWithSum } from "./AmountDialog";
import { Question } from "./DisbandDialog";

/** How much somebody asks for, and what for; wherever a request stands. `sumId`: a button beside it says the sum too. */
export function RequestWords({ request, locale, sumId }: Pick<PartProps<unknown>, "locale"> & { readonly request: CoinRequest; readonly sumId?: string }) {
  return (
    <p className="tmAsks">
      <span className="tmCoins">
        <CoinIcon />
        <span id={sumId}>{formatNumber(locale, request.amount)}</span>
      </span>
      <q>{request.reason}</q>
    </p>
  );
}

/** Who asks, and all they have said. */
export function WhoAsks({ request, state, locale }: Pick<PartProps<InTeam>, "state" | "locale"> & { readonly request: CoinRequest }) {
  const { player } = request;
  const loadout = state.members.find((mate) => mate.player.u === player.u)?.loadout;
  return (
    <>
      <PlayerAvatar place="lobby" src={avatarUrl(player.avatar)} loadout={loadout} />
      <div className="tmGets">
        <PlayerName as="strong" variant="full" loadout={loadout}>
          {player.name}
        </PlayerName>
        <RequestWords request={request} locale={locale} />
      </div>
    </>
  );
}

interface WindowProps extends PartProps<InTeam> {
  readonly onClose: () => void;
}

/** A member asks for coins: how many, and what for. */
export function RequestDialog({ onDone, onClose, ...props }: WindowProps & { readonly onDone: () => void }) {
  const { state, t, labels, locale, playClick } = props;
  const [reason, setReason] = useState("");
  const { balance } = useContext(CoinsContext);
  const { notDone, isOnWay, act } = useDeeds(props);
  const ask = async (amount: number): Promise<boolean> => {
    const isDone = await act("request", { teamId: state.teamId, amount, reason: reason.trim() }, state.name);
    if (isDone) onDone();
    return isDone;
  };
  return (
    <AmountDialog title={t("requestTitle")} labels={labels} onClose={onClose} picture={<SafeWithSum state={state} t={t} locale={locale} />}>
      <AmountForm
        t={t}
        locale={locale}
        playClick={playClick}
        coins={state.bank}
        tooFew={(missing) => t("bankMissing", { missing })}
        limit={roomIn(balance, state, t)}
        isWhole={reason.trim() !== ""}
        words={() => labels.mpSend}
        isBusy={isOnWay(({ deed }) => deed === "request")}
        problem={notDone === null ? null : notDoneText(locale, notDone, state.payoutsFrom)}
        onGo={ask}
      >
        <ReasonField label={t("whatFor")} value={reason} t={t} onType={setReason} />
      </AmountForm>
    </AmountDialog>
  );
}

/** The leader's no to a request: it may have a reason, which whoever asked reads. */
export function DeclineDialog({ request, onDone, onClose, ...props }: WindowProps & { readonly request: CoinRequest; readonly onDone: (end: RequestEnd) => void }) {
  const { state, t, labels, locale, onWay } = props;
  const { requestId, player } = request;
  const titleId = useId();
  const [reason, setReason] = useState("");
  const { notDone, act } = useDeeds(props);
  const isBusy = isAnswered(request, onWay);
  const decline = async (): Promise<void> => {
    if (isBusy) return;
    const answer = reason.trim();
    if (await act("decline", { teamId: state.teamId, requestId, ...(answer === "" ? {} : { reason: answer }) }, player.name)) onDone({ state: "declined", answer: answer === "" ? null : answer });
  };
  return (
    <Dialog ariaLabelledBy={titleId} className="alertDialog cupConfirm tmDecline" onEscape={onClose}>
      <div className="dialogScroll">
        <header className="cupDialogHead">
          <Question id={titleId} words={t("declineTitle")} name={player.name} />
          <IconButton size="sm" label={labels.close} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </header>
        <div className="tmWhoAsks">
          <WhoAsks request={request} state={state} locale={locale} />
        </div>
        <ReasonField label={t("declineWhy")} value={reason} t={t} onType={setReason} />
        <div className="tmGo">
          {notDone === null ? null : <p role="alert">{notDoneText(locale, notDone, state.payoutsFrom)}</p>}
          <Button variant="danger" aria-disabled={isBusy || undefined} aria-busy={isBusy || undefined} onKeyDown={firstPress} onClick={firstClick(() => void decline())}>
            {t("decline")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
