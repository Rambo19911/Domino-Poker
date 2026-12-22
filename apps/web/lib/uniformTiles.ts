import { useSyncExternalStore } from "react";

import { readLocalStorage, writeLocalStorage } from "./safeStorage";

/** The reader's own choice on this device, kept by the browser. Nobody else sees a difference. */
export interface DeviceSwitch {
  readonly on: () => boolean;
  readonly set: (on: boolean) => void;
  /** `listener` hears of every change, until the returned function is called. */
  readonly subscribe: (listener: () => void) => () => void;
  readonly use: () => boolean;
}

/** `standard`: what it is for a reader who has not chosen. */
export function deviceSwitch(key: string, standard: boolean): DeviceSwitch {
  /** Undefined until read. Kept here too, so that the choice holds where the browser keeps nothing. */
  let chosen: boolean | undefined;
  const listeners = new Set<() => void>();

  const on = (): boolean => (chosen ??= read(key, standard));

  function changed(next: boolean | undefined): void {
    chosen = next;
    for (const listener of listeners) listener();
  }

  /** Another tab changed it; a null key: it cleared everything. Listened to also while nobody asks. */
  if (typeof window !== "undefined") {
    window.addEventListener("storage", (event) => {
      if (event.key === key || event.key === null) changed(undefined);
    });
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }

  function set(next: boolean): void {
    writeLocalStorage(key, next ? "on" : "off");
    changed(next);
  }

  return { on, set, subscribe, use: () => useSyncExternalStore(subscribe, on, () => standard) };
}

function read(key: string, standard: boolean): boolean {
  const kept = readLocalStorage(key);
  return kept === "on" || (kept !== "off" && standard);
}

/** Every tile is drawn as the standard one. */
const uniformTiles = deviceSwitch("domino-poker-uniform-tiles", false);

export const useUniformTiles = uniformTiles.use;
export const setUniformTiles = uniformTiles.set;
