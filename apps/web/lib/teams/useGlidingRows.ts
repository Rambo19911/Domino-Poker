"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

import { firstLandsIn, glide } from "../effects/coinFlight";
import type { InList } from "./contributions";
import { heart } from "./useFlights";

/** From where it stood to where it stands. One that has to give way is hardly seen as the other passes: their words would lie on each other. */
export const wayFrom = (above: number): Keyframe[] => [{ transform: `translateY(${above}px)` }, ...(above < 0 ? [{ opacity: 0.15, offset: 0.5 }] : []), { transform: "none" }];

/**
 * For the list of who has put how much into the crystal, whose rows are as high as each other: a row that has come to another
 * place is seen to go there, with its bar (`Fill`). In a list that does not tell of coins every row is simply where it is.
 */
export function useGlidingRows<List extends HTMLElement>(rows: readonly InList[]): RefObject<List | null> {
  const list = useRef<List>(null);
  const order = rows.flatMap(({ u, given }) => (given === null ? [] : u)).join(" ");
  const shown = useRef(order);
  useLayoutEffect(() => {
    const before = shown.current.split(" ");
    shown.current = order;
    const lines = [...(list.current?.querySelectorAll<HTMLElement>(":scope > [data-u]") ?? [])];
    const moves = lines.map((line, nth) => {
      const was = before.indexOf(line.dataset.u!);
      const stood = lines[was];
      return stood === undefined || was === nth ? undefined : glide(line, wayFrom(stood.offsetTop - line.offsetTop), firstLandsIn(heart()));
    });
    return () => moves.forEach((move) => move?.cancel());
  }, [order]);
  return list;
}
