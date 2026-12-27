"use client";

import type { OpenedParcel } from "@domino-poker/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import { tellOtherTabs, useTakenElsewhere } from "../daily/otherTabs";
import { fetchParcels, openParcel } from "./parcelApi";
import { laidReward, type LaidReward } from "./waiting";

/** What the server has laid ready for the account. A guest has nothing. */
export function useParcels(getToken: () => string | undefined, enabled: boolean) {
  const [parcels, setParcels] = useState<readonly LaidReward[]>([]);
  /** The number of the last question: an older one that is answered later must not write over it. */
  const last = useRef(0);

  const refresh = useCallback(async (): Promise<void> => {
    const nth = ++last.current;
    const next = await laidFor(getToken()).catch(() => null);
    if (next !== null && nth === last.current) setParcels(next);
  }, [getToken]);
  /** Also what is still on its way. */
  const forget = useCallback(() => {
    last.current++;
    setParcels([]);
  }, []);

  useEffect(() => {
    if (enabled) void refresh();
    return forget;
  }, [enabled, refresh, forget]);
  useTakenElsewhere(() => void (enabled && refresh()));

  const open = useCallback(
    async (ref: string): Promise<OpenedParcel | "purse_full" | null> => {
      const token = getToken();
      if (token === undefined) return null;
      const nth = ++last.current;
      const answer = await openParcel(token, ref);
      if (isPaid(answer)) tellOtherTabs();
      if (isPaid(answer) && nth === last.current) setParcels((now) => now.filter(({ id }) => id !== ref));
      else await refresh();
      return answer;
    },
    [getToken, refresh]
  );

  return { parcels, refresh, open };
}

const isPaid = (answer: OpenedParcel | "purse_full" | null): answer is OpenedParcel => answer !== null && answer !== "purse_full";

/** Null: nobody is logged in, the question failed, or the words did not come. */
async function laidFor(token: string | undefined): Promise<readonly LaidReward[] | null> {
  const parcels = token === undefined ? null : await fetchParcels(token);
  if (parcels === null || parcels.length === 0) return parcels as readonly [] | null;
  const { sayingOf } = await import("./saying");
  return parcels.flatMap((parcel) => {
    const says = sayingOf(parcel);
    return says === undefined ? [] : [laidReward(parcel, says)];
  });
}
