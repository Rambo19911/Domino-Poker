"use client";

import { useContext, useEffect, type ReactNode } from "react";

import { CoinsContext } from "../../lib/store/CoinsContext";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { refusalText } from "../../lib/teams/refusals";
import type { Refused } from "../../lib/teams/teamsApi";
import { useDeeds } from "../../lib/teams/useDeeds";
import { AmountDialog, AmountForm, Gate, type AmountFormProps } from "./AmountDialog";

export interface OwnCoinsProps extends PartProps<InTeam> {
  readonly onDone: () => void;
  readonly onClose: () => void;
}

/** Own coins for the team: how many, what stays, and what becomes of them; or what the account still needs before it can give any. */
export function OwnCoinsDialog({ deed, title, picture, onDone, onClose, limit, note, words, ...props }: OwnCoinsProps & Pick<AmountFormProps, "limit" | "words"> & {
  readonly deed: "deposit" | "invest";
  readonly title: string;
  readonly picture: ReactNode;
  readonly note: string;
}) {
  const { state, t, labels, locale, playClick } = props;
  const { balance, refresh } = useContext(CoinsContext);
  useEffect(refresh, [refresh]);
  const { notDone, isOnWay, act } = useDeeds(props);
  const refused = notDone?.refused ?? null;
  const needs = state.depositNeeds ?? neededBy(refused);
  const give = async (amount: number): Promise<boolean> => {
    const isDone = await act(deed, { teamId: state.teamId, amount }, state.name);
    if (isDone) onDone();
    return isDone;
  };
  return (
    <AmountDialog title={title} labels={labels} onClose={onClose} picture={picture}>
      {needs === null ? (
        <AmountForm
          t={t}
          locale={locale}
          playClick={playClick}
          from={t("youHave")}
          coins={balance}
          tooFew={(missing) => t("tooMuch", { missing })}
          limit={limit}
          note={note}
          words={words}
          isBusy={isOnWay((press) => press.deed === deed)}
          problem={refused === null ? null : refusalText(locale, deed, refused)}
          onGo={give}
        />
      ) : (
        <Gate needs={needs} t={t} />
      )}
    </AmountDialog>
  );
}

/** The page may not know yet what the server says to the press. */
const neededBy = (refused: Refused | null) => (refused?.error === "not_ready" ? refused.notReady : null);
