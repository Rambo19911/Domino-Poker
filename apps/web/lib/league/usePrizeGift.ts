"use client";

import type { ParcelKind } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import { fetchParcels } from "../parcels/parcelApi";

/** What the prize of this week is wrapped in, while it waits in the lobby. Null: it is not there, for it was opened already or is still on its way, or nobody knows. */
export function usePrizeGift(token: string | null, week: string | null): ParcelKind | null {
  const [kind, setKind] = useState<ParcelKind | null>(null);
  useEffect(() => {
    if (token === null || week === null) return undefined;
    let isOver = false;
    void fetchParcels(token).then((waiting) => {
      const prize = waiting?.find(({ why }) => why.of === "leagueWeek" && why.week === week);
      if (!isOver) setKind(prize?.kind ?? null);
    });
    return () => {
      isOver = true;
    };
  }, [token, week]);
  return kind;
}
