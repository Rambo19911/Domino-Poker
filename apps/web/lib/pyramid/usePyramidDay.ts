"use client";

import type { PyramidDay } from "@domino-poker/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import type { UseAuthUser } from "../auth/useAuthUser";
import { apiPyramidDay } from "./api";
import { savedGames, type SavedGame } from "./saved";

export type PyramidData =
  | { readonly status: "loading" }
  /** Nothing is known of today's pyramid. */
  | { readonly status: "failed" }
  | {
      readonly status: "ready";
      readonly day: PyramidDay;
      /** What a guest has done with it: only this browser knows. `null` for an account. */
      readonly guestGame: SavedGame | null;
    };

const LOADING: PyramidData = { status: "loading" };

export interface PyramidToday {
  readonly data: PyramidData;
  /** The server's clock. */
  readonly serverNow: () => number;
  /** Settles once the server has answered, or has not. */
  readonly refresh: () => Promise<void>;
}

/**
 * Today's pyramid for whoever is looking, a guest too. The server is asked as the lobby opens, as the
 * layer opens, when the player changes, and at the midnight that ends the day. Lives above the screens.
 */
export function usePyramidDay({ status, user, getToken }: Pick<UseAuthUser, "status" | "user" | "getToken">, inLobby: boolean, layerOpen: boolean): PyramidToday {
  const [data, setData] = useState<PyramidData>(LOADING);
  const isGuest = status === "anonymous";
  const player = status === "loading" ? null : `${status}:${user?.id ?? ""}`;
  /** How far the server's clock is ahead of this device's. */
  const ahead = useRef(0);
  /** An answer is shown only if nothing was asked after it, and by nobody else. */
  const lastAsked = useRef(0);

  const serverNow = useCallback((): number => Date.now() + ahead.current, []);

  const refresh = useCallback(async (): Promise<void> => {
    const asked = ++lastAsked.current;
    const answer = await apiPyramidDay(getToken());
    if (asked !== lastAsked.current) return;
    if (answer.ok) {
      const day = answer.data;
      ahead.current = day.serverNow - Date.now();
      setData({ status: "ready", day, guestGame: isGuest ? savedGames(null, day.day).today : null });
    } else {
      // What is shown stays while its day lasts.
      setData((shown) => (shown.status === "ready" && serverNow() < shown.day.endsAt ? shown : { status: "failed" }));
    }
  }, [getToken, isGuest, serverNow]);

  useEffect(() => {
    lastAsked.current += 1;
    setData(LOADING);
  }, [player]);

  const asks = player !== null && inLobby;
  const wasOpen = useRef(layerOpen);
  useEffect(() => {
    const isClosing = wasOpen.current && !layerOpen;
    wasOpen.current = layerOpen;
    if (asks && !isClosing) void refresh();
  }, [asks, player, layerOpen, refresh]);

  // Set anew by every answer, for it brings the server's clock.
  useEffect(() => {
    if (!asks || data.status !== "ready") return undefined;
    const timer = window.setTimeout(() => void refresh(), Math.max(0, data.day.endsAt - serverNow()));
    return () => window.clearTimeout(timer);
  }, [asks, data, refresh, serverNow]);

  return { data, serverNow, refresh };
}
