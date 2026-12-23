"use client";

import { useEffect, useRef } from "react";

import { whenIdle } from "../idle";
import { PHONE_PORTRAIT_QUERY } from "../mobileStage";
import { deviceSeason } from "../store/season";
import { NOTHING_WORN } from "../store/LoadoutContext";
import type { UsePlayerStore } from "../store/usePlayerStore";
import { assetsAhead } from "./assetsAhead";
import { drawnPictures } from "./drawnPictures";
import { createFetchAhead, fetchFromBrowser } from "./fetchAhead";

const MB = 1024 * 1024;
/** More than all there is to load now (about 5 MB): it is there for what will be added. */
const COMPUTER_BUDGET = 10 * MB;
/** Everything but the end of the list: stickers, gifts and sounds, which a table loads by itself. */
const PHONE_BUDGET = 4 * MB;
/** The lobby has shown itself, and has the server's answers. */
const SETTLE_MS = 2_000;

/** What Chrome tells of the network; other browsers tell nothing. */
interface NetworkInformation {
  readonly saveData?: boolean;
  readonly effectiveType?: string;
}

/** The player pays for each byte, or waits for it: then only what they look at is loaded. */
function networkIsScarce(): boolean {
  const { connection } = navigator as Navigator & { readonly connection?: NetworkInformation };
  return connection?.saveData === true || ["slow-2g", "2g", "3g"].includes(connection?.effectiveType ?? "");
}

const createAhead = () => createFetchAhead(fetchFromBrowser, window.matchMedia(PHONE_PORTRAIT_QUERY).matches ? PHONE_BUDGET : COMPUTER_BUDGET);

/**
 * Loads what the player will see and hear next while the lobby is at rest; stops when a game
 * begins, and goes on after it. `loadCode`: the game's own code, which comes with the tables.
 */
export function useAssetsAhead({ worn, season, status }: Pick<UsePlayerStore, "worn" | "season" | "status">, inLobby: boolean, loadCode: () => Promise<unknown>): void {
  const ahead = useRef<ReturnType<typeof createAhead> | null>(null);
  const known = status !== "loading";
  const seasonId = season?.id;
  useEffect(() => {
    // The development server would compile the game for it, and has no worker that keeps the files.
    if (!inLobby || !known || process.env.NODE_ENV === "development") return undefined;
    let stop: (() => void) | undefined;
    let cancel: (() => void) | undefined;
    const begin = (): void => {
      cancel = whenIdle(() => {
        if (networkIsScarce()) return;
        ahead.current ??= createAhead();
        stop = ahead.current.start(assetsAhead({ worn: worn?.public ?? NOTHING_WORN, sound: worn?.loadout.sound, season: seasonId ?? deviceSeason().id, drawn: drawnPictures() }));
        void loadCode().catch(() => undefined);
      }, SETTLE_MS);
    };
    // Nothing competes with the first show.
    if (document.readyState === "complete") begin();
    else window.addEventListener("load", begin, { once: true });
    return () => {
      window.removeEventListener("load", begin);
      cancel?.();
      stop?.();
    };
  }, [inLobby, known, worn, seasonId, loadCode]);
}
