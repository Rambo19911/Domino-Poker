"use client";

import { useLayoutEffect, useRef } from "react";

import { CATCH_UP_MS } from "../audio/useTableSounds";
import { crystalMoves } from "../crystal/motion";
import { tableEffects } from "../tableEffects";
import type { Moment } from "./moment";
import { isEyeHere } from "./pictures";

/** `instead`: where nothing may be played. */
export type Plays = (act: () => readonly Moment[], instead?: () => void) => void;

/** Whether what a table shows now has just happened before the eyes of this page. `live`: the link that brings its moves is up. */
export function useNews(live: boolean): () => boolean {
  const quietUntil = useRef(0);
  const wasLive = useRef(live);

  useLayoutEffect(() => {
    if (live && !wasLive.current) quietUntil.current = performance.now() + CATCH_UP_MS;
    wasLive.current = live;
  }, [live]);

  useLayoutEffect(() => {
    const look = (): void => {
      if (!document.hidden) quietUntil.current = performance.now() + CATCH_UP_MS;
    };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);

  return () => wasLive.current && !document.hidden && performance.now() >= quietUntil.current;
}

/** Plays the moments of the Eye, and ends them all as the page is hidden or the table is left. */
export function useMoments(): Plays {
  const running = useRef(new Set<Moment>());

  useLayoutEffect(() => {
    const all = running.current;
    const end = (): void => all.forEach((one) => one.end());
    const look = (): void => {
      if (document.hidden) end();
    };
    document.addEventListener("visibilitychange", look);
    const leave = tableEffects.subscribe(end);
    return () => {
      document.removeEventListener("visibilitychange", look);
      leave();
      end();
    };
  }, []);

  const play = (one: Moment): void => {
    running.current.add(one);
    void one.over.then(() => running.current.delete(one));
  };
  return (act, instead) => {
    if (crystalMoves() && tableEffects.on() && isEyeHere()) act().forEach(play);
    else instead?.();
  };
}
