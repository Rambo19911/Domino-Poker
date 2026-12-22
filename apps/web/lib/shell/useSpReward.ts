"use client";

import { useCallback, useRef, useState } from "react";

import type { AuthResult } from "../auth/authApi";
import { retryUnanswered } from "../auth/retryUnanswered";
import { reloadGate } from "../pwa/reloadGate";
import { apiSpComplete, type SpGameResult, type SpStartResponse } from "../sp/spReward";

type StartRequest = Promise<AuthResult<SpStartResponse>>;

export interface SpReward {
  /** The coins the last game earned, shown by its end dialog as "+N"; null: none (yet). */
  readonly award: number | null;
  /** Grows after every recorded game, so the lobby's daily and weekly tasks read their progress again. */
  readonly tasksRefreshSignal: number;
  /** A game starts: the last game's coins are forgotten, and an account asks for its reward token. */
  readonly begin: (ask: (token: string) => StartRequest) => void;
  /** The game ended: a placement of 1 to 4 is recorded once, and its coins shown. */
  readonly finish: (result: SpGameResult) => void;
}

/**
 * The single-player reward (Fāze 2). The /sp/start request itself is kept, so a
 * short game can wait for it at its end even before it has answered. A guest
 * plays without a token and earns nothing.
 *
 * Both requests are sent again while no server answers (an update restarts it),
 * and the page is not reloaded until the reward has its answer. The server
 * counts a game's token once, so a claim that arrived twice pays once.
 */
export function useSpReward(getToken: () => string | undefined): SpReward {
  const startRef = useRef<StartRequest | null>(null);
  const [award, setAward] = useState<number | null>(null);
  // Palielinās PĒC katras veiksmīgas /sp/complete → lobija dienas UN nedēļas uzdevumu progress
  // atsvaidzinās, pat ja ekrāns atgriezās (remontējās) pirms ieraksta pabeigšanas.
  const [tasksRefreshSignal, setTasksRefreshSignal] = useState(0);

  const begin = useCallback(
    (ask: (token: string) => StartRequest): void => {
      setAward(null);
      const token = getToken();
      startRef.current = token ? retryUnanswered(() => ask(token)) : null;
    },
    [getToken]
  );

  // VISIEM placement 1..4 sagaidām /sp/start atbildi un izsaucam `/sp/complete` (reģistrē
  // statistiku + piešķir balvu 1./2. vietai; serveris piespiež grūtību+raundu skaitu+griestus).
  const finish = useCallback(
    (result: SpGameResult): void => {
      const startRequest = startRef.current;
      const token = getToken();
      startRef.current = null; // viena izsaukuma sargs
      if (!startRequest || !token || outsidePlacements(result.placement)) {
        return;
      }
      const release = reloadGate.hold();
      void startRequest
        .then((startRes) => (startRes.ok ? retryUnanswered(() => apiSpComplete(token, completion(startRes.data.gameToken, result))) : null))
        .then((completeRes) => {
          if (!completeRes?.ok) return;
          if (completeRes.data.coinsAwarded > 0) {
            setAward(completeRes.data.coinsAwarded);
          }
          setTasksRefreshSignal((n) => n + 1);
        })
        .finally(release);
    },
    [getToken]
  );

  return { award, tasksRefreshSignal, begin, finish };
}

function outsidePlacements(placement: number): boolean {
  return placement < 1 || placement > 4;
}

function completion(gameToken: string, result: SpGameResult) {
  return {
    gameToken,
    placement: result.placement,
    bidMet: result.bidMet,
    bidExceeded: result.bidExceeded,
    bidMissed: result.bidMissed,
    rounds: result.rounds
  };
}
