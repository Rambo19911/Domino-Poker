"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { soundEffects } from "../audio/soundEffects";
import { useTheme } from "../useTheme";
import { loadParcelArt, lookOf } from "./art";
import type { Course } from "./course";
import type { ParcelKind } from "./parcelKind";
import { ParcelPlayer, type ParcelScreen, type ParcelTold } from "./player";

/** The parts of the page a parcel is played on; null while one is not there. */
export interface ParcelParts {
  readonly place: RefObject<HTMLButtonElement | null>;
  readonly small: RefObject<HTMLCanvasElement | null>;
  readonly layer: RefObject<HTMLDivElement | null>;
  readonly air: RefObject<HTMLCanvasElement | null>;
}

/** What it asks and tells; always the newest is used. */
export type ParcelLink = Pick<ParcelScreen, "purse" | "coins"> & Pick<ParcelTold, "onSum"> & { readonly [K in "onPress" | "onSettled" | "onOpened" | "onArrived" | "onGone"]: ParcelTold[K] | undefined };
type PlayerRef = RefObject<ParcelPlayer | null>;

function screenOf({ place, small, layer, air }: ParcelParts, link: RefObject<ParcelLink>): ParcelScreen | null {
  if (place.current === null || small.current === null || layer.current === null || air.current === null) return null;
  return { place: place.current, small: small.current, layer: layer.current, air: air.current, purse: () => link.current.purse(), coins: () => link.current.coins() };
}

const toldTo = (link: RefObject<ParcelLink>, onCourse: ParcelTold["onCourse"]): ParcelTold => ({
  onCourse,
  onPress: () => link.current.onPress?.(),
  onSettled: () => link.current.onSettled?.(),
  onSum: (coins) => link.current.onSum(coins),
  onOpened: () => link.current.onOpened?.(),
  onArrived: (coins) => link.current.onArrived?.(coins),
  onGone: () => link.current.onGone?.()
});

/** Plays a parcel while it is on the page. `ready`: all its parts are there. `covered`: a window lies over it. */
export function useParcel(kind: ParcelKind, parts: ParcelParts, ready: boolean, covered: boolean, link: ParcelLink): { readonly state: Course["is"]; readonly player: PlayerRef } {
  const [state, setState] = useState<Course["is"]>("coming");
  const player = useRef<ParcelPlayer | null>(null);
  const newest = useRef(link);
  newest.current = link;
  const isCovered = useRef(covered);
  isCovered.current = covered;
  // The refs themselves stay the same.
  const [held] = useState(parts);

  useLayoutEffect(() => {
    const screen = ready ? screenOf(held, newest) : null;
    if (screen === null) return undefined;
    const played = new ParcelPlayer(kind, screen, toldTo(newest, setState));
    player.current = played;
    setState("coming");
    soundEffects.loadPlace("parcel");
    const look = (): void => played.rest(isCovered.current || document.hidden);
    const measure = (): void => played.measure();
    look();
    document.addEventListener("visibilitychange", look);
    window.addEventListener("resize", measure);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("resize", measure);
      played.stop();
      player.current = null;
    };
  }, [kind, ready, held]);

  useLayoutEffect(() => {
    player.current?.rest(covered || document.hidden);
    // Its place may have been off the page under what lay over it, or have moved.
    if (!covered) player.current?.measure();
  }, [covered]);
  useDress(kind, ready, held.place, player);
  return { state, player };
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
