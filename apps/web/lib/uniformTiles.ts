import { useSyncExternalStore } from "react";

import { readLocalStorage, writeLocalStorage } from "./safeStorage";

/** The reader's own choice on this device: every tile is drawn as the standard one. Nobody else sees a difference. */
const KEY = "domino-poker-uniform-tiles";

/** Undefined until read. Kept here too, so that the choice holds where the browser keeps nothing. */
let chosen: boolean | undefined;
const listeners = new Set<() => void>();

const get = (): boolean => (chosen ??= readLocalStorage(KEY) === "on");

function changed(next: boolean | undefined): void {
  chosen = next;
  for (const listener of listeners) listener();
}

/** Another tab changed it; a null key: it cleared everything. Listened to also while no tile is drawn. */
if (typeof window !== "undefined") {
  window.addEventListener("storage", ({ key }) => {
    if (key === KEY || key === null) changed(undefined);
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useUniformTiles(): boolean {
  return useSyncExternalStore(subscribe, get, () => false);
}

export function setUniformTiles(on: boolean): void {
  writeLocalStorage(KEY, on ? "on" : "off");
  changed(on);
}
