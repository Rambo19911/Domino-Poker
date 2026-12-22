"use client";

import { useEffect, useRef, useState } from "react";

import type { ClientError } from "../mp/clientView";
import { useUpdateState } from "./UpdateContext";
import { updateTexts } from "./texts";

const NOTE_MS = 6_000;

/** Why no game starts now, in the player's language; `null` while games start as ever. */
export function useHeldNote(): string | null {
  const { startsHeld, locale } = useUpdateState();
  return startsHeld ? updateTexts(locale)("startLater") : null;
}

/**
 * Starting a multiplayer game while an update may hold starts. A start the
 * client knows to be held is explained, not sent. One the server refused makes
 * the client ask about an update at once, and is then explained the same way,
 * in place of the server's own English words.
 */
export function useHeldStart(lastError: ClientError | undefined, lobbyError: string | null) {
  const { checkNow } = useUpdateState();
  const heldNote = useHeldNote();
  const starting = useRef(false);
  const [refused, setRefused] = useState<ClientError | null>(null);
  const [noted, setNoted] = useState(0);

  useEffect(() => {
    if (lastError === undefined || !starting.current) return;
    starting.current = false;
    setRefused(lastError);
    checkNow();
  }, [lastError, checkNow]);
  useEffect(() => {
    if (noted === 0) return;
    const timer = setTimeout(() => setNoted(0), NOTE_MS);
    return () => clearTimeout(timer);
  }, [noted]);

  const explained = noted > 0 || (lobbyError !== null && refused === lastError);
  return {
    /** What the lobby says of the latest refusal: the server's words, or the update's. */
    lobbyError: explained ? (heldNote ?? lobbyError) : lobbyError,
    /** Why a room's Start is kept back now; `null` when it is not. */
    heldNote,
    /** Sends a request that starts a game, or explains why not. */
    start: (send: () => void): void => {
      if (heldNote !== null) {
        setNoted((count) => count + 1);
        return;
      }
      starting.current = true;
      send();
    }
  };
}
