"use client";

import type { PyramidDay } from "@domino-poker/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import type { AuthResult } from "../auth/authApi";
import type { UseAuthUser } from "../auth/useAuthUser";
import { reloadGate } from "../pwa/reloadGate";
import { apiOpenPyramid, apiPyramidDay, type OpenedPyramid } from "./api";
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

export interface PyramidDayState extends PyramidToday {
  /**
   * Asks for the tiles of today's pyramid. An account's clock starts with it and can not be stopped, so
   * `prepare` first brings what the game needs, and `isWanted` then says whether the player still waits for it.
   * `null`: the tiles did not come, or are not wanted any more.
   */
  readonly open: (prepare: () => Promise<unknown>, isWanted: () => boolean) => Promise<OpenedPyramid | null>;
}

/**
 * Today's pyramid for whoever is looking, a guest too. The server is asked as the lobby opens, as the
 * layer opens, when the player changes, and at the midnight that ends the day. Lives above the screens.
 */
export function usePyramidDay({ status, user, getToken }: Pick<UseAuthUser, "status" | "user" | "getToken">, inLobby: boolean, layerOpen: boolean): PyramidDayState {
  const [data, setData] = useState<PyramidData>(LOADING);
  const isGuest = status === "anonymous";
  const player = status === "loading" ? null : `${status}:${user?.id ?? ""}`;
  /** How far the server's clock is ahead of this device's. */
  const ahead = useRef(0);
  /** An answer is shown only if nothing was asked after it, and by nobody else. */
  const lastAsked = useRef(0);
  /** What a game needs did not come. Code that failed once is never asked for again by the same page. */
  const needsNewPage = useRef(false);

  const serverNow = useCallback((): number => Date.now() + ahead.current, []);

  /** Shows the answer. `null`: the server gave none; `undefined`: something else was asked for since. */
  const ask = useCallback(
    async <Day extends PyramidDay>(api: (token: string | undefined) => Promise<AuthResult<Day>>): Promise<Day | null | undefined> => {
      const asked = ++lastAsked.current;
      // A page that could not learn whose token it has plays as a guest.
      const answer = await api(isGuest ? undefined : getToken());
      if (asked !== lastAsked.current) return undefined;
      if (!answer.ok) return null;
      const day = answer.data;
      ahead.current = day.serverNow - Date.now();
      setData({ status: "ready", day, guestGame: isGuest ? savedGames(null, day.day).today : null });
      return day;
    },
    [getToken, isGuest]
  );

  const refresh = useCallback(async (): Promise<void> => {
    // What a guest has just done at the table is shown before the server answers.
    setData((shown) => {
      if (shown.status !== "ready" || !isGuest || serverNow() >= shown.day.endsAt) return shown;
      return { ...shown, guestGame: savedGames(null, shown.day.day).today };
    });
    if ((await ask(apiPyramidDay)) !== null) {
      // The connection is back, and the address keeps the layer open.
      if (needsNewPage.current && reloadGate.isOpen()) window.location.reload();
      return;
    }
    // What is shown stays while its day lasts.
    setData((shown) => (shown.status === "ready" && serverNow() < shown.day.endsAt ? shown : { status: "failed" }));
  }, [ask, isGuest, serverNow]);

  const open = useCallback<PyramidDayState["open"]>(
    async (prepare, isWanted) => {
      needsNewPage.current = await prepare().then(
        () => false,
        () => true
      );
      if (!isWanted()) return null;
      const day = needsNewPage.current ? null : await ask(apiOpenPyramid);
      if (day === null) setData({ status: "failed" });
      return day ?? null;
    },
    [ask]
  );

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

  return { data, serverNow, refresh, open };
}
