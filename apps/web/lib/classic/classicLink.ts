"use client";

import { useEffect, useState } from "react";

import { CLASSIC_ON } from "./classicSwitch";

/**
 * The temporary ways in to Classic Domino until the lobby's wheel has them (slice 7):
 * the address `#classic`, or `#classic=<seed>` to deal a known match against bots
 * (the end-to-end test plays one), and `#classic-rooms` for the open rooms' lobby.
 * Only when the build has `NEXT_PUBLIC_CLASSIC_MODE=on`; without it the addresses
 * mean nothing and the lobby shows as always.
 */
export const CLASSIC_HASH = "#classic";
export const CLASSIC_ROOMS_HASH = "#classic-rooms";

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

/** The Classic link the page is on, and a way to leave it (the address goes back to the lobby's). */
export function useClassicLink(on: boolean = CLASSIC_ON): { readonly link: ClassicLink | null; readonly close: () => void } {
  const [link, setLink] = useState<ClassicLink | null>(null);
  useEffect(() => {
    if (!on) return undefined;
    const read = () => setLink(readClassicLink(window.location.hash, on));
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [on]);
  const close = () => {
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    setLink(null);
  };
  return { link, close };
}
