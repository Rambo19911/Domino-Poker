"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { soundEffects } from "../audio/soundEffects";
import { useTheme } from "../useTheme";
import { loadParcelArt, lookOf } from "./art";
import { isInAir, type Course } from "./course";
import type { ParcelKind } from "./parcelKind";
import { ParcelPlayer, type ParcelScreen, type ParcelTold } from "./player";
import { Turns } from "./turns";

/** Those it stands with, and what all of them stand in. */
export interface ParcelRow {
  readonly turns: Turns;
  readonly element: RefObject<HTMLElement | null>;
}

/** The parts of the page a parcel is played on; null while one is not there. The last two are there only while it is open. */
export interface ParcelParts {
  readonly place: RefObject<HTMLButtonElement | null>;
  readonly small: RefObject<HTMLCanvasElement | null>;
  readonly layer: RefObject<HTMLDivElement | null>;
  readonly air: RefObject<HTMLCanvasElement | null>;
}

/** What it asks and tells; always the newest is used. */
export type ParcelLink = Pick<ParcelScreen, "purse" | "coins" | "stays"> & Pick<ParcelTold, "onSum"> & { readonly [K in "onPress" | "onSettled" | "onOpened" | "onLeaves" | "onArrived" | "onGone"]: ParcelTold[K] | undefined };
type PlayerRef = RefObject<ParcelPlayer | null>;

function screenOf({ place: { current: place }, small: { current: small } }: ParcelParts, row: ParcelRow | undefined, link: RefObject<ParcelLink>): ParcelScreen | null {
  if (place === null || small === null) return null;
  return { place, small, row: () => row?.element.current ?? place, purse: () => link.current.purse(), coins: () => link.current.coins(), stays: () => link.current.stays() };
}

const toldTo = (link: RefObject<ParcelLink>, onCourse: ParcelTold["onCourse"]): ParcelTold => ({
  onCourse,
  onPress: () => link.current.onPress?.(),
  onSettled: () => link.current.onSettled?.(),
  onSum: (coins) => link.current.onSum(coins),
  onOpened: () => link.current.onOpened?.(),
  onLeaves: () => link.current.onLeaves?.(),
  onArrived: (coins) => link.current.onArrived?.(coins),
  onGone: () => link.current.onGone?.()
});

/** It rests while nobody can see it, and measures anew in a window of another size. */
function watchPage(player: ParcelPlayer, isCovered: RefObject<boolean>): () => void {
  const look = (): void => player.rest(isCovered.current || document.hidden);
  const measure = (): void => player.measure();
  look();
  document.addEventListener("visibilitychange", look);
  window.addEventListener("resize", measure);
  return () => {
    document.removeEventListener("visibilitychange", look);
    window.removeEventListener("resize", measure);
  };
}

/** Plays a parcel while it is on the page. `row`: the one it stands in for good; without it, it is alone. `ready`: it can be played. `covered`: a window lies over it. */
export function useParcel(kind: ParcelKind, parts: ParcelParts, row: ParcelRow | undefined, ready: boolean, covered: boolean, link: ParcelLink): { readonly state: Course["is"]; readonly player: PlayerRef } {
  const [state, setState] = useState<Course["is"]>("coming");
  const player = useRef<ParcelPlayer | null>(null);
  const newest = useRef(link);
  newest.current = link;
  const isCovered = useRef(covered);
  isCovered.current = covered;
  // The refs themselves stay the same.
  const [held] = useState(parts);
  const [among] = useState(row);

  useLayoutEffect(() => {
    const screen = ready ? screenOf(held, among, newest) : null;
    if (screen === null) return undefined;
    const played = new ParcelPlayer(kind, screen, toldTo(newest, setState), among?.turns ?? new Turns());
    player.current = played;
    setState("coming");
    soundEffects.loadPlace("parcel");
    const unwatch = watchPage(played, isCovered);
    return () => {
      unwatch();
      played.stop();
      player.current = null;
    };
  }, [kind, ready, held, among]);

  useAir(isInAir({ is: state }), held, player);
  useLayoutEffect(() => {
    player.current?.rest(covered || document.hidden);
    // Its place may have been off the page under what lay over it, or have moved.
    if (!covered) player.current?.measure();
  }, [covered]);
  useDress(kind, ready, held.place, player);
  return { state, player };
}

/** What lies over the window is on the page by now, and the player goes on there. */
function useAir(inAir: boolean, parts: ParcelParts, player: PlayerRef): void {
  useLayoutEffect(() => {
    const [layer, canvas] = [parts.layer.current, parts.air.current];
    if (inAir && layer !== null && canvas !== null) player.current?.rise({ layer, canvas });
  }, [inAir, parts, player]);
}

/** Once for each look: in another one it wears other colours. */
function useDress(kind: ParcelKind, ready: boolean, place: ParcelParts["place"], player: PlayerRef): void {
  const theme = useTheme();
  useEffect(() => {
    if (!ready || place.current === null) return undefined;
    let wanted = true;
    loadParcelArt(kind, lookOf(place.current)).then(
      (art) => {
        if (wanted) player.current?.wear(art);
      },
      // Without its pictures there is no parcel; what is in it can still be had where it was earned.
      () => undefined
    );
    return () => {
      wanted = false;
    };
  }, [kind, ready, place, player, theme]);
}
