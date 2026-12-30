"use client";

import { useEffect, useState } from "react";

import { askFor, isHere } from "./pictures";

/** Whether the picture can be drawn at once. It is asked for as soon as it is wanted. */
export function useHere(address: string, isWanted: boolean): boolean {
  const [here, setHere] = useState(() => isHere(address));
  useEffect(() => {
    if (isWanted) void askFor(address).then(() => setHere(isHere(address)));
  }, [address, isWanted]);
  return here;
}
