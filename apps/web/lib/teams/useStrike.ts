"use client";

import { parseCrest } from "@domino-poker/shared";
import { useEffect, useRef, useState, type RefObject } from "react";

import { soundEffects } from "../audio/soundEffects";
import { effectsAllowed } from "../effects/motion";
import type { Strike } from "../effects/strike";
import type { Measured, Square } from "../effects/strike/stage";
import { useIsPhone } from "./useIsPhone";

/** Its code and its pictures come only to who puts a team together. */
const load = () => import("../effects/strike");

export interface StrikeOfPage {
  /** The scene, ready to be played. `undefined`: it is not known yet whether there will be one; `null`: there is none. */
  readonly strike: Strike | null | undefined;
  /** Where the crest stood when the scene was made ready. */
  readonly stood: RefObject<Square | null>;
}

/**
 * The scene of a founding for the page of a new team. `crest`: the code of the one that is about to be founded; the scene
 * is made ready for it, and given back once that is null again. There is none with less motion, and none on a phone:
 * there the crest is shown as it is, for the scene's pictures are heavy on a paid line, and its marble is small.
 */
export function useStrike(page: RefObject<HTMLElement | null>, crest: string | null): StrikeOfPage {
  const isPlayed = !useIsPhone() && effectsAllowed();
  const [strike, setStrike] = useState<Strike | null>();
  const stood = useRef<Square | null>(null);

  useFiles(isPlayed);
  useEffect(() => {
    if (!isPlayed || crest === null || page.current === null) return undefined;
    let isOver = false;
    let made: Strike | null = null;
    const measured = measure(page.current, null);
    stood.current = measured.art;
    void makeReady(page.current, crest, measured, () => isOver)
      .catch(() => null)
      .then((come) => {
        if (isOver) return come?.close();
        made = come;
        setStrike(come);
      });
    return () => {
      isOver = true;
      made?.close();
      setStrike(undefined);
    };
  }, [isPlayed, crest, page]);
  return { strike: isPlayed ? strike : null, stood };
}

/** `null`: it can not be played here. */
async function makeReady(page: HTMLElement, crest: string, measured: Measured, isOver: () => boolean): Promise<Strike | null> {
  const hall = pictureOfHall(page);
  return hall === null ? null : (await load()).Strike.of(parseCrest(crest)!, hall, measured, isOver);
}

/** What the scene needs whatever the crest is comes as soon as somebody puts a team together. */
function useFiles(isPlayed: boolean): void {
  useEffect(() => {
    if (!isPlayed) return;
    soundEffects.loadPlace("team");
    // Without a connection there is no scene; it is asked for again when it is wanted.
    load().then(({ loadAhead }) => loadAhead()).catch(() => undefined);
  }, [isPlayed]);
}

/** The address of the hall's picture, which each look has its own of. */
function pictureOfHall(page: HTMLElement): string | null {
  const { backgroundImage } = getComputedStyle(page.querySelector(".tmHall")!);
  return /url\("(.+?)"\)/u.exec(backgroundImage)?.[1] ?? null;
}

/** Where all of the page stands that the scene is played on, from the upper left corner of the layer's panel. `from`: where the crest stood until now. */
export function measure(page: HTMLElement, from: Square | null): Measured {
  const frame = page.closest(".cupPanel")!.getBoundingClientRect();
  const boxOf = (part: Element) => {
    const { left, top, width, height } = part.getBoundingClientRect();
    return { x: left - frame.left, y: top - frame.top, width, height };
  };
  const [art, hall] = [boxOf(page.querySelector(".tmArt")!), boxOf(page.querySelector(".tmHall")!)];
  // Where the price is paid: before that there is no such place, and the scene is only rehearsed.
  const price = page.querySelector(".tmPaying");
  const purse = price === null ? { x: frame.width, y: frame.height, width: 0, height: 0 } : boxOf(price);
  return {
    width: frame.width,
    height: frame.height,
    art: { x: art.x, y: art.y, side: art.width },
    from,
    hall,
    hasWalls: page.closest('[data-ground="hall"]') !== null,
    purse: { x: purse.x + purse.width / 2, y: purse.y + purse.height / 2 }
  };
}
