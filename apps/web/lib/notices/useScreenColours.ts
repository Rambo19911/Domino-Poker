"use client";

import { useLayoutEffect } from "react";

/** The colours each screen has of its own, in every look (tokens.css and the seasons). */
export const SCREEN_COLOURS = ["--primary", "--primary-rgb", "--surface", "--surface-rgb", "--surface-floating", "--surface-floating-rgb", "--felt", "--felt-rgb", "--coin", "--coin-rgb"];

/**
 * Whatever stands beside the screens, over them all, has the colours of the one that is under it now: the update's bar, a
 * friend's call, the notices, the shell's own windows. Each screen has its colours on its own `<main>`, where nothing
 * beside it can read them; so `<body>` has them too.
 */
export function useScreenColours(): void {
  useLayoutEffect(() => {
    const { body, documentElement: page } = document;
    const take = (): void => {
      const screen = body.querySelector(":scope > main");
      // Between two screens the colours of the last one stay.
      if (screen === null) return;
      const own = getComputedStyle(screen);
      for (const name of SCREEN_COLOURS) body.style.setProperty(name, own.getPropertyValue(name));
    };
    take();
    // Told before anything is drawn. The multiplayer screens change between a lobby and a table by themselves.
    const changes = new MutationObserver(take);
    changes.observe(body, { childList: true });
    changes.observe(page, { attributeFilter: ["data-theme"] });
    return () => {
      changes.disconnect();
      SCREEN_COLOURS.forEach((name) => body.style.removeProperty(name));
    };
  }, []);
}
