"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

/** Sets something in `root` in motion while `isOn`, and anew with each other `again`. What `start` gives back is called off at the end. */
export function useMotion(root: RefObject<HTMLElement | null>, isOn: boolean, start: (root: HTMLElement) => readonly (Animation | undefined)[], again?: unknown): void {
  const begin = useRef(start);
  begin.current = start;
  useLayoutEffect(() => {
    if (!isOn) return undefined;
    const motions = begin.current(root.current!);
    return () => motions.forEach((motion) => motion?.cancel());
  }, [root, isOn, again]);
}
