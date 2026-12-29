"use client";

import { useCallback, useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";

import { loadClip, picturesMove } from "../../lib/live/clips";
import { usePageSeen } from "../../lib/notices/usePageSeen";

export interface FilmProps {
  readonly className?: string | undefined;
  /** A moving AVIF on clear ground, which plays once and lies still on its last picture. */
  readonly src: string;
  /** That last picture by itself. It is not shown before a film: what the film ends with would flash up. */
  readonly poster: string;
  /** How long one showing is, whether it moves or not. */
  readonly lasts: number;
  /** Not to move at all, and never to be over: nobody can look now. */
  readonly stands?: boolean;
  /** Its first picture is on the screen in the next frame. `moves`: it is the film, and not the last picture alone. */
  readonly onBegin: (moves: boolean) => void;
  readonly onEnd: () => void;
}

/** All films are of this size. */
const SIZE = { width: 1280, height: 720 };
/** A film that has not come by then is not waited for any longer, nor is a last picture. */
const WAIT_MS = 1_200;
/** A phone shows no films, however it is held. */
const PHONE = "(max-width: 820px), (max-height: 500px)";

/** Films are shown here: pictures move, and it is no phone. */
export const filmsPlay = (): boolean => picturesMove() && !window.matchMedia(PHONE).matches;

/**
 * One showing of a film, from its first picture to its last; for another one give it another `key`. Where nothing may
 * move, and where the file does not come in time or at all, its last picture stands there instead, for as long.
 */
export function Film({ className, src, poster, lasts, stands = false, onBegin, onEnd }: FilmProps) {
  const [waitsUntil] = useState(() => performance.now() + WAIT_MS);
  const { address, giveUp } = useAddress(src, poster, stands, waitsUntil);
  const [hasBegun, setHasBegun] = useState(false);
  const isPoster = address === poster;

  const begin = (): void => {
    if (hasBegun) return;
    setHasBegun(true);
    onBegin(!isPoster);
  };
  const beginWithout = useEffectEvent(begin);
  useEffect(() => {
    if (!isPoster) return undefined;
    const late = setTimeout(beginWithout, waitsUntil - performance.now());
    return () => clearTimeout(late);
  }, [isPoster, waitsUntil]);

  const end = useEffectEvent(onEnd);
  useEffect(() => {
    if (!hasBegun || stands) return undefined;
    const over = setTimeout(end, lasts);
    return () => clearTimeout(over);
  }, [hasBegun, stands, lasts]);

  if (address === null) return null;
  return <img {...SIZE} className={className} src={address} alt="" aria-hidden="true" draggable={false} onLoad={begin} onError={giveUp} />;
}

/** Where the picture is taken from: the film once it is here, null while one waits for it, and else its last picture. */
function useAddress(src: string, poster: string, stands: boolean, waitsUntil: number): { readonly address: string | null; readonly giveUp: () => void } {
  const [plays] = useState(() => !stands && filmsPlay());
  const [address, setAddress] = useState(plays ? null : poster);
  const giveUp = useCallback((): void => setAddress(poster), [poster]);
  useEffect(() => {
    if (!plays) return undefined;
    let own: string | null = null;
    let isWaiting = true;
    const come = (blob: Blob | null): void => {
      if (!isWaiting) return;
      isWaiting = false;
      if (blob === null) return giveUp();
      // An address of its own makes it begin at its first picture: one address has one clock.
      own = URL.createObjectURL(blob);
      setAddress(own);
    };
    void loadClip(src).then(come);
    const late = setTimeout(() => come(null), waitsUntil - performance.now());
    return () => {
      isWaiting = false;
      clearTimeout(late);
      if (own !== null) URL.revokeObjectURL(own);
    };
  }, [plays, src, waitsUntil, giveUp]);
  return { address, giveUp };
}

/**
 * Whether anybody can look at a film on a screen: the page is in front, and no window lies over it. Whoever shows films
 * lets them stand while nobody can.
 */
export function useFilmsSeen(): boolean {
  const isPageSeen = usePageSeen();
  return !useSyncExternalStore(whenWindowsOpen, isUnderWindow) && isPageSeen;
}

const isUnderWindow = (): boolean => document.querySelector('[aria-modal="true"]') !== null;

function whenWindowsOpen(changed: () => void): () => void {
  const watch = new MutationObserver(changed);
  watch.observe(document.body, { childList: true, subtree: true });
  return () => watch.disconnect();
}
