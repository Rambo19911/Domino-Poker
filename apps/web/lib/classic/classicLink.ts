"use client";

import { useEffect, useState } from "react";

import { CLASSIC_HASH, CLASSIC_ROOMS_HASH } from "./classicAddress";
import { CLASSIC_ON } from "./classicSwitch";

/**
 * Classic Domino follows the address: `#classic` is a match against bots, from
 * its setup over the lobby to its table (`#classic=<seed>` deals a known one;
 * the end-to-end test plays it), and `#classic-rooms` the open rooms. The
 * lobby's wheel opens them by these addresses, and the system's Back leaves
 * them. A reload keeps the rooms; a match against bots lives in the page only,
 * so a reload, like the bare address, finds its setup over the lobby
 * (`useClassicStack`). Only when the build has `NEXT_PUBLIC_CLASSIC_MODE=on`;
 * without it the addresses mean nothing and the lobby shows as always.
 */
export { CLASSIC_HASH, CLASSIC_ROOMS_HASH };

export type ClassicLink =
  /** A match against bots; `seed` from the address, `null` for a random one. */
  | { readonly kind: "bots"; readonly seed: string | null }
  /** The open rooms: their lobby and tables. */
  | { readonly kind: "rooms" };

/** What an address asks of Classic: nothing, the open rooms, or a match against bots (with its seed, if it gives one). */
export function readClassicLink(hash: string, on: boolean): ClassicLink | null {
  if (!on) return null;
  if (hash === CLASSIC_ROOMS_HASH) return { kind: "rooms" };
  if (hash === CLASSIC_HASH) return { kind: "bots", seed: null };
  const marker = `${CLASSIC_HASH}=`;
  if (!hash.startsWith(marker) || hash.length === marker.length) return null;
  const seed = decoded(hash.slice(marker.length));
  return seed === null ? null : { kind: "bots", seed };
}

/** A typed or pasted address can be malformed (`%E0%A4%A`): it then names no match. */
function decoded(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** Marks the history entry this module added, so leaving knows it may go back over it. */
const OWN_ENTRY = "classicScreen";

type HistoryPort = Pick<History, "state" | "pushState" | "replaceState" | "back">;
type LocationPort = Pick<Location, "pathname" | "search">;

/** Opens a Classic address from the lobby: one new entry, so the system's Back returns to the lobby. */
export function enterClassic(history: HistoryPort, hash: string): void {
  history.pushState({ [OWN_ENTRY]: true }, "", hash);
}

/**
 * Leaves a Classic screen by its own control. An entry this module added is
 * taken away as Back would; a screen opened by its address has no entry of ours
 * to go back over, so only the address is cleared.
 */
export function leaveClassic(history: HistoryPort, location: LocationPort): void {
  if (isOwnEntry(history.state)) {
    history.back();
  } else {
    history.replaceState(history.state, "", location.pathname + location.search);
  }
}

function isOwnEntry(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as Record<string, unknown>)[OWN_ENTRY] === true;
}

const HASHES = { bots: CLASSIC_HASH, rooms: CLASSIC_ROOMS_HASH } as const satisfies Record<ClassicLink["kind"], string>;

export interface ClassicLinkState {
  readonly link: ClassicLink | null;
  /** Opens a Classic screen from the lobby. */
  readonly open: (kind: ClassicLink["kind"]) => void;
  /** Leaves the screen: the address goes back to the lobby's. */
  readonly close: () => void;
}

/** The Classic link the page is on, and the ways to open one and to leave it. */
export function useClassicLink(on: boolean = CLASSIC_ON): ClassicLinkState {
  const [link, setLink] = useState<ClassicLink | null>(null);
  useEffect(() => {
    if (!on) return undefined;
    const read = () => setLink(readClassicLink(window.location.hash, on));
    read();
    window.addEventListener("hashchange", read);
    window.addEventListener("popstate", read);
    return () => {
      window.removeEventListener("hashchange", read);
      window.removeEventListener("popstate", read);
    };
  }, [on]);
  const open = (kind: ClassicLink["kind"]) => {
    enterClassic(window.history, HASHES[kind]);
    setLink(readClassicLink(HASHES[kind], on));
  };
  const close = () => {
    leaveClassic(window.history, window.location);
    setLink(null);
  };
  return { link, open, close };
}
