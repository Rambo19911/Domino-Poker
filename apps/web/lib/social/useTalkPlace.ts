"use client";

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { afterMissed, goTo, isSeen, placeOf, readTo, shown, showWhole, type Place } from "./talkPlace";
import { ReadReports } from "./ReadReports";

export interface Numbers {
  /** Of the last line, drawn or not. */
  readonly last: number;
  /** Of the lines that are new to the reader until they are seen, in order. */
  readonly news: readonly number[];
  /** Of those and the ones this page can not draw, which the server counts as well. */
  readonly toRead: readonly number[];
  /** Another one when a line may have become higher or lower by itself. */
  readonly shape: string;
}

export interface TalkPlace {
  readonly feed: RefObject<HTMLDivElement | null>;
  /** The line "New" stands over; undefined: over none. */
  readonly firstNew: number | undefined;
  /** How many new lines are below what has been seen. */
  readonly below: number;
  readonly onScroll: () => void;
  readonly toEnd: () => void;
  readonly onGrown: (line: HTMLElement) => void;
}

/**
 * Keeps the reader of a talk where they are. It opens at the first line they have not read, or at the end. Whoever is
 * at the end stays there as lines come, unless nobody can see them: then it waits at the first one they have not seen.
 * For everybody else no line moves, whatever comes, goes or changes its size.
 */
export function useTalkPlace({ last, news, toRead, shape }: Numbers, readSeq: number, onRead: (seq: number) => void): TalkPlace {
  const feed = useRef<HTMLDivElement>(null);
  const place = useRef<Place>("news");
  const seen = useRef(readSeq);
  const known = useRef(last);
  const [firstNew, setFirstNew] = useState(() => news.find((seq) => seq > readSeq));
  const [below, setBelow] = useState(0);
  const reports = useReports(readSeq, onRead);

  const look = (view: HTMLElement): void => {
    if (isSeen(view)) seen.current = Math.max(seen.current, readTo(view, place.current, known.current));
    setBelow(news.filter((seq) => seq > seen.current).length);
    reports.saw(toRead.filter((seq) => seq <= seen.current).at(-1) ?? 0);
  };
  const onScroll = (): void => {
    const view = shown(feed.current);
    if (view === null) return;
    place.current = placeOf(view);
    look(view);
  };
  /** After anything but the reader themself has changed what is in the feed, or its size. */
  const settle = (): void => {
    const view = shown(feed.current);
    if (view !== null) goTo(view, place.current);
    onScroll();
  };
  const toEnd = (): void => {
    place.current = "end";
    settle();
  };

  const onLines = useEffectEvent((): void => {
    const before = known.current;
    known.current = last;
    const isWatched = place.current === "end" && isSeen(feed.current);
    if (!isWatched) {
      const missed = afterMissed(place.current, news, seen.current, before);
      place.current = missed.place;
      // Drawn once more, with "New" in its new place, before anything is measured.
      if (missed.firstNew !== undefined) return setFirstNew(missed.firstNew);
    }
    settle();
  });
  useLayoutEffect(() => onLines(), [last, news, firstNew, shape]);

  const onSize = useEffectEvent(() => settle());
  const onVisible = useEffectEvent(() => onScroll());
  useEffect(() => {
    const sizes = new ResizeObserver(() => onSize());
    sizes.observe(feed.current!);
    const onChange = (): void => onVisible();
    document.addEventListener("visibilitychange", onChange);
    return () => {
      sizes.disconnect();
      document.removeEventListener("visibilitychange", onChange);
    };
  }, []);

  // The same for as long as the talk is open: the lines hold it.
  const onGrown = useCallback((line: HTMLElement): void => showWhole(feed.current!, line), []);
  return { feed, firstNew, below, onScroll, toEnd, onGrown };
}

function useReports(readSeq: number, onRead: (seq: number) => void): ReadReports {
  const tell = useRef(onRead);
  useEffect(() => {
    tell.current = onRead;
  }, [onRead]);
  const [reports] = useState(() => new ReadReports(readSeq, (seq) => tell.current(seq)));
  useEffect(() => () => reports.close(), [reports]);
  return reports;
}
