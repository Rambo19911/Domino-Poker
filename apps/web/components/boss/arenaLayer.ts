"use client";

import { useEffect, useState } from "react";

import { frameTop } from "../../lib/appFrame";
import type { ArenaOrigin } from "../cup/CupArena";

/** Where a layer's opening starts, as the custom properties the cup's style sheet animates `.cupArena` from. */
export function layerOrigin({ branch, wheel }: ArenaOrigin): Record<string, string> {
  if (typeof window === "undefined") return {};
  // The layer begins under a bar at the window's top, where there is one.
  const top = frameTop();
  return {
    ...(branch === null
      ? {}
      : {
          "--cup-from": `inset(${px(branch.top - top)} ${px(window.innerWidth - branch.right)} ${px(window.innerHeight - branch.bottom)} ${px(branch.left)} round ${px(branch.width / 2)})`
        }),
    ...(wheel === null
      ? {}
      : {
          "--cup-wheel-x": px(wheel.left + wheel.width / 2),
          "--cup-wheel-y": px(wheel.top - top + wheel.height / 2),
          "--cup-wheel-d": px(wheel.width)
        })
  };
}

const px = (value: number): string => `${Math.max(0, Math.round(value))}px`;

/** Escape closes the layer, unless a dialog is open over it: then it is the dialog's. */
export function useLayerEscape(onClose: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !event.defaultPrevented && document.querySelector('[aria-modal="true"]') === null) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
}

/**
 * The room the lobby's top bar takes from the window's right edge: it stays
 * usable above the layer, so the layer's header keeps clear of it. Measured, for
 * the bar has more buttons for a signed-in account. From its first button: a
 * reward that waits stands before that, and is not drawn over a layer.
 */
export function useTopBarReserve(): number | null {
  const [reserve, setReserve] = useState<number | null>(null);
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>(".lobbyTopBar");
    if (bar === null) return;
    const measure = (): void => {
      const first = bar.querySelector(":scope > button");
      setReserve(first === null ? 0 : Math.max(0, Math.round(window.innerWidth - first.getBoundingClientRect().left)));
    };
    measure();
    const mutations = new MutationObserver(measure);
    mutations.observe(bar, { childList: true });
    window.addEventListener("resize", measure);
    return () => {
      mutations.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return reserve;
}
