"use client";

import { useEffect, useState } from "react";

import { fetchParcels } from "./parcelApi";

/**
 * The coins of the largest gift that waits for this account in the lobby, asked for anew each time `isAsked` begins.
 * Null: none waits, or nobody knows. Undefined: the answer is on its way, or nothing is asked.
 */
export function useGiftInLobby(token: string | null, isAsked: boolean): number | null | undefined {
  const [gift, setGift] = useState<number | null>();
  useEffect(() => {
    if (!isAsked) return undefined;
    let isOver = false;
    void largestGift(token).then((coins) => {
      if (!isOver) setGift(coins);
    });
    return () => {
      isOver = true;
      setGift(undefined);
    };
  }, [token, isAsked]);
  return gift;
}

async function largestGift(token: string | null): Promise<number | null> {
  const parcels = token === null ? null : await fetchParcels(token);
  return Math.max(0, ...(parcels ?? []).map(({ coins }) => coins)) || null;
}
