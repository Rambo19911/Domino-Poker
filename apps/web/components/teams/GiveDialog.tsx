"use client";

import { useContext, useState, type ReactNode } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { CoinsContext } from "../../lib/store/CoinsContext";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { notDoneText } from "../../lib/teams/refusals";
import { freeCoins, isAnswered, type CoinRequest, type RequestEnd } from "../../lib/teams/requests";
import { roomIn, roomOf } from "../../lib/teams/room";
import { useDeeds, type NotDone } from "../../lib/teams/useDeeds";
import type { Press } from "../../lib/teams/useTeam";
import { formatNumber } from "../../lib/text/format";
import { PlayerAvatar } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import { AmountDialog, AmountForm, SafeWithSum, type AmountFormProps } from "./AmountDialog";
import type { MemberWindowProps } from "./MemberMenu";
import { WhoAsks } from "./RequestDialog";

const isGift = ({ deed }: Press): boolean => deed === "give";

/** The leader gives coins out of the bank without being asked: to this member or to each, and from their own row to themself. */
export function GiveDialog({ mate, onDone, onClose, ...part }: MemberWindowProps) {
  const { state, t, labels, locale, playClick, onWay } = part;
  const [isToEach, setIsToEach] = useState(false);
  const { balance } = useContext(CoinsContext);
  const { notDone, act } = useDeeds(part);
  const { name, u } = mate.player;
  const give = async (amount: number): Promise<boolean> => {
    const isDone = await act("give", { teamId: state.teamId, player: isToEach ? null : u, amount }, isToEach ? "" : name);
    if (isDone) onDone();
    return isDone;
  };
  const choose = (toEach: boolean): void => {
    playClick();
    setIsToEach(toEach);
  };
  const { picture, ...goes } = whoGets(mate.isMe ? "me" : isToEach ? "each" : "mate", { mate, state, t, locale, balance });
  return (
    <AmountDialog title={t(mate.isMe ? "takeTitle" : "giveTitle")} labels={labels} onClose={onClose} picture={picture}>
      {mate.isMe ? null : <ToWhom name={name} isToEach={isToEach} t={t} onChoose={choose} />}
      {/* So much for one was not meant for each. */}
      <Payout key={String(isToEach)} {...part} isIt={isGift} isBusy={onWay.some(isGift)} notDone={notDone} {...goes} words={wordsOf(t, mate.isMe)} onGo={give} />
    </AmountDialog>
  );
}

type Payee = Pick<MemberWindowProps, "mate" | "state" | "t" | "locale"> & { readonly balance: number | null };

/** What is different in the window by who gets the coins. */
function whoGets(who: "me" | "mate" | "each", { mate, state, t, locale, balance }: Payee): Pick<AmountFormProps, "times" | "to" | "limit"> & { readonly picture: ReactNode } {
  const { name } = mate.player;
  const times = state.members.length;
  switch (who) {
    case "me":
      return { picture: <SafeWithSum state={state} t={t} locale={locale} />, limit: roomIn(balance, state, t) };
    case "mate":
      // Nobody here knows what is in the purse of another.
      return { picture: <Receiver mate={mate} />, limit: roomOf(name, 0, t), to: () => name };
    case "each":
      return { picture: <Everybody state={state} />, limit: roomIn(balance, state, t), times, to: (amount) => (amount === 0 ? t("toEach") : `${times} × ${formatNumber(locale, amount)}`) };
  }
}

function ToWhom({ name, isToEach, t, onChoose }: Pick<MemberWindowProps, "t"> & { readonly name: string; readonly isToEach: boolean; readonly onChoose: (toEach: boolean) => void }) {
  return (
    <div className="tmToWhom" role="group" aria-label={t("giveTitle")}>
      <button type="button" aria-pressed={!isToEach} onClick={() => onChoose(false)}>
        {name}
      </button>
      <button type="button" aria-pressed={isToEach} onClick={() => onChoose(true)}>
        {t("toEach")}
      </button>
    </div>
  );
}

const wordsOf = (t: MemberWindowProps["t"], isTaken: boolean): AmountFormProps["words"] => {
  const [none, some] = isTaken ? (["take", "doTake"] as const) : (["giveCoins", "doGive"] as const);
  return (amount) => (amount === null ? t(none) : t(some, { coins: amount }));
};

/** The leader gives what was asked for, or less. */
export function GrantDialog({ request, onDone, onClose, ...part }: PartProps<InTeam> & { readonly request: CoinRequest; readonly onDone: (end: RequestEnd) => void; readonly onClose: () => void }) {
  const { state, t, labels, locale, onWay } = part;
  const { requestId, player, amount: asked } = request;
  const { notDone, act } = useDeeds(part);
  const isIt = (press: Press): boolean => isAnswered(request, [press]);
  const grant = async (amount: number): Promise<boolean> => {
    const isDone = await act("grant", { teamId: state.teamId, items: [{ requestId, amount }] }, player.name);
    if (isDone) onDone({ state: "approved", granted: amount });
    return isDone;
  };
  return (
    <AmountDialog title={t("giveTitle")} labels={labels} onClose={onClose} picture={<WhoAsks request={request} state={state} locale={locale} />}>
      <Payout
        {...part}
        isIt={isIt}
        isBusy={onWay.some(isIt)}
        notDone={notDone}
        first={Math.min(asked, freeCoins(state, onWay))}
        limit={{ most: asked, says: t("refusedMoreThanAsked") }}
        to={() => player.name}
        words={wordsOf(t, false)}
        onGo={grant}
      />
    </AmountDialog>
  );
}

/** Coins out of the bank. `isIt`: whether a press on its way is the one of this window, whose coins it still shows. */
function Payout({ state, t, locale, playClick, onWay, isIt, notDone, ...form }: PartProps<InTeam> & Pick<AmountFormProps, "times" | "to" | "limit" | "first" | "words" | "isBusy" | "onGo"> & {
  readonly isIt: (press: Press) => boolean;
  readonly notDone: NotDone | null;
}) {
  const { labels: _labels, press: _press, ...asked } = form;
  return (
    <AmountForm
      t={t}
      locale={locale}
      playClick={playClick}
      from={t("inTheBank")}
      coins={freeCoins(state, onWay.filter((press) => !isIt(press)))}
      tooFew={(missing) => t("bankMissing", { missing })}
      problem={notDone === null ? null : notDoneText(locale, notDone, state.payoutsFrom)}
      {...asked}
    />
  );
}

function Receiver({ mate: { player, loadout } }: Pick<MemberWindowProps, "mate">) {
  return (
    <>
      <PlayerAvatar place="lobby" src={avatarUrl(player.avatar)} loadout={loadout} />
      <div className="tmGets">
        <PlayerName as="strong" variant="full" loadout={loadout}>
          {player.name}
        </PlayerName>
      </div>
    </>
  );
}

/** As wide as a face is among them (teams.css). */
const FACE = 52;

function Everybody({ state }: Pick<PartProps<InTeam>, "state">) {
  return (
    <div className="tmEverybody">
      {state.members.map(({ player, loadout }) => (
        <PlayerAvatar key={player.u} place="cup" src={avatarUrl(player.avatar)} loadout={loadout} listSize={FACE} />
      ))}
    </div>
  );
}
