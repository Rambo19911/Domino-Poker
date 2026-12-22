"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import { Crumple } from "../lib/effects/crumple";
import { letterPicture } from "../lib/effects/letterPicture";
import { effectsAllowed } from "../lib/effects/motion";

/** `lying`: the letter is on the page; `moving`: its picture is drawn instead; `flying`: the ball is on its way, over a fresh letter; `caught`: the bin has just got it. */
export type CrumpleState = "lying" | "moving" | "flying" | "caught";

const CAUGHT_MS = 420;

/**
 * Throws a letter away: `press` starts crumpling it, `release` throws it or lets
 * it open again, and `discard` throws it at once, from a keyboard. `onDiscard`
 * empties the letter, once it cannot come back. Without the effect it is emptied
 * at once.
 */
export function useCrumple({ letter, bin, onDiscard }: { readonly letter: RefObject<HTMLElement | null>; readonly bin: RefObject<HTMLElement | null>; readonly onDiscard: () => void }) {
  const [state, setState] = useState<CrumpleState>("lying");
  const running = useRef<{ readonly crumple: Crumple; readonly canvas: HTMLCanvasElement } | null>(null);
  const discarded = useRef(onDiscard);
  discarded.current = onDiscard;

  const clear = useCallback((): void => {
    running.current?.crumple.stop();
    running.current?.canvas.remove();
    running.current = null;
  }, []);

  useEffect(() => clear, [clear]);

  useEffect(() => {
    if (state !== "caught") return undefined;
    const timer = window.setTimeout(() => setState("lying"), CAUGHT_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  const press = useCallback((): void => {
    if (running.current !== null || letter.current === null || !effectsAllowed()) return;
    const canvas = overlay();
    const pen = canvas.getContext("2d");
    if (pen === null) return;
    const density = Math.min(window.devicePixelRatio || 1, 2);
    const box = letter.current.getBoundingClientRect();
    const sheet = { left: box.left, top: box.top, width: box.width, height: box.height };
    const end = (next: CrumpleState) => (): void => {
      clear();
      setState(next);
    };
    const crumple = new Crumple(pen, density, sheet, letterPicture(letter.current, sheet, density), () => middleOf(bin.current, sheet), {
      onFlat: end("lying"),
      onGone: () => {
        discarded.current();
        setState("flying");
      },
      onBinned: end("caught")
    });
    document.body.append(canvas);
    running.current = { crumple, canvas };
    setState("moving");
  }, [bin, clear, letter]);

  const release = useCallback((): void => running.current?.crumple.release(), []);

  const discard = useCallback((): void => {
    // The click that ends a press: the press has already said what becomes of the letter.
    if (running.current !== null) return;
    press();
    if (running.current === null) discarded.current();
    else release();
  }, [press, release]);

  return { state, press, release, discard };
}

/** A canvas over the whole window that nothing can press. */
function overlay(): HTMLCanvasElement {
  const density = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement("canvas");
  canvas.className = "crumpleCanvas";
  canvas.setAttribute("aria-hidden", "true");
  canvas.width = Math.round(window.innerWidth * density);
  canvas.height = Math.round(window.innerHeight * density);
  return canvas;
}

function middleOf(element: HTMLElement | null, fallback: { readonly left: number; readonly top: number }): { readonly x: number; readonly y: number } {
  const box = element?.getBoundingClientRect();
  return box === undefined ? { x: fallback.left, y: fallback.top } : { x: box.left + box.width / 2, y: box.top + box.height * 0.4 };
}
