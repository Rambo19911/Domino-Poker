"use client";

import { useEffect, useState } from "react";

import { getAppStrings, type Locale } from "../i18n";
import type { ClientError } from "./clientView";
import { refusalWords } from "./refusalWords";

export interface LobbyTransientErrors {
  /** Izgaistoša čata kļūda (rate-limit/nederīga ziņa) — TIKAI čata konteinerā (4 s). */
  readonly chatError: string | null;
  /** Izgaistoša vispārēja kļūda — augšējā lobby joslā (6 s). */
  readonly lobbyError: string | null;
}

/**
 * Visas MP lobby kļūdas ir IZGAISTOŠAS (transient), lai tās nekad nepaliek "iestrēgušas"
 * lobby (piem. spēles kļūda "does not own current turn" pēc spēles beigām).
 *   - Čata kļūdas (rate-limit/nederīga) → čata konteinerā (4 s).
 *   - Pārējās → augšējā lobby josla (6 s).
 * `lastError` atsauce mainās uz katru jaunu ERROR → efekts pārstartē taimeri.
 * Kad `lastError` tiek notīrīts (piem. ROOM_LEFT), abas joslas nodziest uzreiz.
 * Pretējais grozs NETIEK tīrīts uz jaunu kļūdu; cleanup notīra tikai šī tipa taimeri.
 */
export function useLobbyTransientErrors(lastError: ClientError | undefined, locale: Locale): LobbyTransientErrors {
  const [chatError, setChatError] = useState<string | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);

  useEffect(() => {
    if (!lastError) {
      setChatError(null);
      setLobbyError(null);
      return;
    }
    const chatText = chatErrorText(lastError, locale);
    if (chatText !== undefined) {
      setChatError(chatText);
      const timeout = window.setTimeout(() => setChatError(null), 4000);
      return () => window.clearTimeout(timeout);
    }
    setLobbyError(refusalWords(lastError.code, locale));
    const timeout = window.setTimeout(() => setLobbyError(null), 6000);
    return () => window.clearTimeout(timeout);
  }, [lastError, locale]);

  return { chatError, lobbyError };
}

/**
 * Why a line of the chat was not taken; undefined: what was refused is no line of the chat. Of all that the lobby sends
 * only such a line has a name (`requestId`), and its refusal bears it: haste with rooms has the same code, without one.
 */
export function chatErrorText({ code, requestId }: ClientError, locale: Locale): string | undefined {
  if (requestId === undefined) return undefined;
  if (code === "RATE_LIMITED") return getAppStrings(locale).mpChatRateLimited;
  if (code === "INVALID_MESSAGE") return getAppStrings(locale).mpChatInvalid;
  return undefined;
}
