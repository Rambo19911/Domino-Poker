"use client";

import { useEffect, useRef, type RefObject } from "react";

import type { Locale } from "../../lib/i18n";
import { parcelTexts, type ParcelTexts } from "../../lib/parcels/texts";
import type { WaitingRewards } from "../../lib/parcels/useWaitingRewards";
import type { WaitingReward } from "../../lib/parcels/waiting";
import { Parcel } from "./Parcel";

/** The profile draws the purse, and there is none while the coins are not known. */
const PURSE: RefObject<HTMLElement | null> = {
  get current() {
    return document.querySelector<HTMLElement>(".lobbyProfileBalance");
  }
};

function whyOf(t: ParcelTexts, of: WaitingReward["of"], tasks: number): string {
  if (of === "boss") return t("bossTask");
  if (of === "weekly") return t("weeklyTask");
  return tasks === 1 ? t("dailyTask") : t("dailyTasks", { count: tasks });
}

interface LobbyParcelProps {
  /** The lobby has two places for it, and it stands in one: in the top row, or on a phone beside the purse. */
  readonly place: "row" | "purse";
  readonly rewards: WaitingRewards;
  readonly locale: Locale;
  readonly localeCode: string;
  readonly covered: boolean;
}

/** The first of the rewards that wait. A press on it claims it. */
export function LobbyParcel({ place, rewards, locale, localeCode, covered }: LobbyParcelProps) {
  const { reward, onPhone, more, open, onArrived, onOver } = rewards;
  // Taken off the page in the middle, no coins fly any more.
  const over = useRef(onOver);
  useEffect(() => () => over.current(), []);
  if (reward === undefined || onPhone !== (place === "purse")) return null;
  const t = parcelTexts(locale);
  const { of, kind, tasks, coins } = reward;
  const why = whyOf(t, of, tasks.length);
  return (
    <div className="lobbyParcel">
      <Parcel
        key={reward.id}
        kind={kind}
        reward={{ coins, why }}
        label={t("openReward", { what: why })}
        localeCode={localeCode}
        purse={PURSE}
        more={more}
        covered={covered}
        onPress={async () => {
          const paid = await open(reward);
          return paid && { coins: paid.coins, why: whyOf(t, of, paid.tasks) };
        }}
        onArrived={onArrived}
        onSettled={onOver}
        onGone={onOver}
      />
    </div>
  );
}
