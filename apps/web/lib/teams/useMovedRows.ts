"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";

import { canFly } from "../effects/coinFlight";
import { readLocalStorage, writeLocalStorage } from "../safeStorage";
import { wayFrom } from "./useGlidingRows";

/** The teams in the order in which this browser has last shown them. */
const LAST_LOOK_KEY = "domino-poker-teams-table";
const SLIDE_MS = 320;

/** By the numbers of the places: the own row stays at the edge of the list, and is not where it stands in it. `was` is -1 for a team that is new. */
const slide = (row: HTMLElement, was: number, is: number): Animation | undefined =>
  was < 0 || was === is ? undefined : row.animate?.(wayFrom((was - is) * row.offsetHeight), { duration: SLIDE_MS, easing: "ease-in-out" });

/** For the table of the teams, whose rows are as high as each other: a team that has moved since the player last looked is seen to go to its new place. */
export function useMovedRows<List extends HTMLElement>(teamIds: readonly string[]): RefObject<List | null> {
  const list = useRef<List>(null);
  const [before] = useState(() => readLocalStorage(LAST_LOOK_KEY)?.split(" ") ?? []);
  const order = teamIds.join(" ");
  useLayoutEffect(() => {
    writeLocalStorage(LAST_LOOK_KEY, order);
    if (!canFly()) return undefined;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>("[data-team]") ?? [])];
    const moves = rows.map((row, nth) => slide(row, before.indexOf(row.dataset.team!), nth));
    return () => moves.forEach((move) => move?.cancel());
  }, [order, before]);
  return list;
}
