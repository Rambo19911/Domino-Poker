"use client";

import { useId } from "react";

import { useSteadyHand, useSteadyOrder } from "../../lib/friends/useSteadyOrder";
import { byContribution, type InList } from "../../lib/teams/contributions";
import type { InTeam, PartProps } from "../../lib/teams/parts";
import { useGlidingRows } from "../../lib/teams/useGlidingRows";
import { MateRow } from "./Members";

type Words = Pick<PartProps<InTeam>, "t" | "locale">;

/** Who has put how much into the crystal, for a phone: there the list of the members is behind another tab. */
export function Contributions({ state, t, locale }: Words & Pick<PartProps<InTeam>, "state">) {
  const rows = byContribution(state.members);
  return rows === null ? null : <Givers rows={rows} t={t} locale={locale} />;
}

function Givers({ rows, t, locale }: Words & { readonly rows: readonly InList[] }) {
  const titleId = useId();
  const { isBusy, hand } = useSteadyHand();
  const shown = useSteadyOrder(rows, isBusy);
  const list = useGlidingRows<HTMLOListElement>(shown);
  return (
    <section className="tmMembers tmGiven" aria-labelledby={titleId}>
      <h3 id={titleId}>{t("contributions")}</h3>
      <ol ref={list} {...hand}>
        {shown.map((listed) => (
          <MateRow key={listed.u} {...listed} t={t} locale={locale} />
        ))}
      </ol>
    </section>
  );
}
