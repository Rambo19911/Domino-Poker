"use client";

import type { cup, CupDonationErrorCode, CupErrorCode } from "@domino-poker/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { UseAuthUser } from "../auth/useAuthUser";

import { fetchCup, sendCupCommand, sendCupDonation, type CupAnswer, type CupCommand, type CupDonation, type CupFailure, type CupLoad } from "./cupApi";
import { donationIds } from "./donationIds";
import { useCupLive, type CupLiveApi } from "./live/useCupLive";
import { liveCupView } from "./live/liveView";
import { playedOf } from "./live/topics";
import { cupModel, serverInstant, type CupModel } from "./model";
import { nextPollDelay, type PollInput } from "./schedule";

/**
 * The cup as the client knows it, kept above the screens: one request loop, one
 * copy of the data, the server's clock, the three commands, and coins given to the prizes.
 *
 * - `loading`: no answer yet.
 * - `absent`: there is no cup here: the server has none, or this client was
 *   not told the cup is on (see `cupSwitch`). Nothing of the cup is drawn.
 * - `failed`: no answer ever came. Nothing is known about a cup.
 * - `ready`: the cup. `stale` names the failure of the latest request, if it
 *   failed: the cup shown may be out of date.
 */
export type CupData =
  | { readonly status: "loading" }
  | { readonly status: "absent" }
  | { readonly status: "failed"; readonly failure: CupFailure }
  | { readonly status: "ready"; readonly cup: CupModel; readonly stale: CupFailure | null };

export type CupResult<Code> =
  | { readonly kind: "done" }
  | { readonly kind: "refused"; readonly code: Code }
  | { readonly kind: "failed"; readonly failure: CupFailure }
  /** Another command is on its way: nothing was sent. */
  | { readonly kind: "busy" };
export type CupCommandResult = CupResult<CupErrorCode>;
export type CupDonationResult = CupResult<CupDonationErrorCode>;

/** What may be on its way to the server. */
export type CupPending = CupCommand | "donate";

export interface CupAuth {
  readonly status: UseAuthUser["status"];
  readonly user: { readonly id: string } | null;
  getToken(): string | undefined;
  applyBalance(next: number): void;
}

export interface UseCup {
  readonly data: CupData;
  /** What is on its way to the server, if anything is. */
  readonly pending: CupPending | null;
  /** The server's clock now. Every countdown of the cup counts by it. */
  serverNow(): number;
  refresh(): void;
  send(command: CupCommand): Promise<CupCommandResult>;
  /** Gives coins to the cup's prizes: one press is one payment, whatever happens to the network. */
  donate(gift: Pick<CupDonation, "cupId" | "amount">): Promise<CupDonationResult>;
  /** The cup's live data over the app's connection; null without one (a client without the cup, a test). */
  readonly live: CupLiveApi | null;
}

export function useCup(options: {
  /** This client was told the cup is on. Without that it has no cup and asks for none. */
  readonly enabled: boolean;
  readonly auth: CupAuth;
  /** The lobby is the screen shown: only then the cup is asked for. */
  readonly lobby: boolean;
  readonly arenaOpen: boolean;
}): UseCup {
  const { enabled, auth, arenaOpen } = options;
  const lobby = enabled && options.lobby;
  const [data, setData] = useState<CupData>({ status: enabled ? "loading" : "absent" });
  const [pending, setPending] = useState<CupPending | null>(null);
  const [visible, setVisible] = useState(true);
  /** Counts settled requests, so the next one is timed even when the answer changed nothing. */
  const [round, setRound] = useState(0);

  /** Who is looking. An answer asked for by someone else is dropped. */
  const identity = auth.status === "loading" ? null : `${auth.status}:${auth.user?.id ?? ""}`;
  const latest = useRef({ auth, identity, data });
  useEffect(() => {
    latest.current = { auth, identity, data };
  });
  const signedIn = auth.status === "authenticated";
  const live = useCupLive({ enabled, identity, signedIn, arenaOpen, inPlay: inPlay(data) });
  const liveState = live?.state ?? null;
  const liveView = useMemo(
    () => (liveState === null ? null : liveCupView(liveState, signedIn, Date.now())),
    [liveState, signedIn]
  );
  /** The socket tells the cup: nothing is asked over HTTP meanwhile. */
  const serving = live?.link === "open" && liveView !== null;
  const played = useRef<cup.PlayedCup | null>(null);
  played.current = liveState === null ? null : playedOf(liveState);
  const clockOffset = useRef(0);
  const requests = useRef({ started: 0, shown: 0 });
  const sending = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const serverNow = useCallback((): number => Date.now() + clockOffset.current, []);

  /** Shows an answer unless a newer one is shown already or the one who asked is gone. */
  const show = useCallback((request: Request, answer: CupLoad): void => {
    if (!alive.current || request.seq < requests.current.shown || request.identity !== latest.current.identity) {
      return;
    }
    requests.current.shown = request.seq;
    const model = answer.kind === "view" ? cupModel(answer.view, played.current) : null;
    if (answer.kind === "view") {
      clockOffset.current = serverInstant(answer.view) - Date.now();
    }
    setData((previous) => nextData(previous, answer, model));
  }, []);

  const begin = useCallback((): Request => {
    requests.current.started += 1;
    return { seq: requests.current.started, identity: latest.current.identity };
  }, []);

  const load = useCallback(async (): Promise<void> => {
    const request = begin();
    const answer = await fetchCup(latest.current.auth.getToken());
    show(request, answer);
    if (alive.current) {
      setRound((count) => count + 1);
    }
  }, [begin, show]);

  // Asks at once: when it is known who looks, when that changes, when the page or
  // the lobby is seen again, and when the arena opens or closes.
  useEffect(() => {
    if (identity !== null && visible && lobby && !serving) {
      void load();
    }
  }, [identity, visible, lobby, arenaOpen, serving, load]);

  // What the socket tells is shown as it comes, as an answer would be.
  useEffect(() => {
    if (liveView !== null) {
      show(begin(), { kind: "view", view: liveView });
    }
  }, [liveView, begin, show]);

  // Asks again later: see `nextPollDelay`.
  useEffect(() => {
    if (identity === null || serving) {
      return;
    }
    const delay = nextPollDelay({ visible, lobby, arenaOpen, now: serverNow(), ...pollFacts(data) });
    if (delay === null) {
      return;
    }
    const timer = setTimeout(() => void load(), delay);
    return () => clearTimeout(timer);
  }, [identity, visible, lobby, arenaOpen, serving, data, round, load, serverNow]);

  useEffect(() => {
    const onChange = (): void => setVisible(document.visibilityState !== "hidden");
    onChange();
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  const ask = useCallback(
    async <Code,>(what: CupPending, request: (cupId: string, token: string) => Promise<CupAnswer<Code>>): Promise<CupResult<Code>> => {
      if (sending.current) {
        return { kind: "busy" };
      }
      const current = latest.current;
      if (current.data.status !== "ready") {
        return { kind: "failed", failure: "server" };
      }
      const token = current.auth.getToken();
      if (token === undefined) {
        return { kind: "failed", failure: "signed_out" };
      }
      sending.current = true;
      setPending(what);
      const started = begin();
      const answer = await request(current.data.cup.id, token);
      sending.current = false;
      if (alive.current) {
        setPending(null);
      }
      switch (answer.kind) {
        case "view": {
          show(started, answer);
          // Also when a newer cup is shown already: the socket tells the cup, not the purse. Never to whoever plays here since.
          const here = latest.current.auth;
          if (answer.view.me !== undefined && here.getToken() === token) {
            here.applyBalance(answer.view.me.balance);
          }
          return { kind: "done" };
        }
        case "refused":
          // The cup is not what this screen thought it was: ask what it is.
          void load();
          return { kind: "refused", code: answer.code };
        case "absent":
          show(started, answer);
          return { kind: "failed", failure: "server" };
        case "failed":
          return { kind: "failed", failure: answer.failure };
      }
    },
    [begin, load, show]
  );

  const send = useCallback(
    (command: CupCommand): Promise<CupCommandResult> => ask(command, (cupId, token) => sendCupCommand(command, cupId, token)),
    [ask]
  );

  const [ids] = useState(donationIds);
  const donate = useCallback<UseCup["donate"]>(
    async (wanted) => {
      const result = await ask("donate", async (_cupId, token) => {
        const gift = { ...wanted, userId: latest.current.identity ?? "" };
        const answer = await sendCupDonation({ ...wanted, donationId: ids.idOf(gift) }, token);
        // Any other answer leaves open whether the coins were taken.
        if (answer.kind === "view" || answer.kind === "refused") ids.settle(gift);
        return answer;
      });
      // It may have arrived all the same: ask the cup.
      if (result.kind === "failed") void load();
      return result;
    },
    [ask, ids, load]
  );

  const refresh = useCallback((): void => {
    if (enabled) {
      void load();
    }
  }, [enabled, load]);

  return { data, pending, serverNow, refresh, send, donate, live };
}

/** The account holds a seat, or is about to: its table must be able to reach it wherever it is in the app. */
export function inPlay(data: CupData): boolean {
  if (data.status !== "ready") return false;
  const { player, phase } = data.cup;
  return (
    player.code === "checked_in" ||
    player.code === "playing" ||
    player.code === "awaiting_table" ||
    (player.code === "finalist" && phase === "running")
  );
}

interface Request {
  readonly seq: number;
  readonly identity: string | null;
}

/** The data after an answer. An unchanged cup keeps its object, so nothing that shows it is drawn again. */
function nextData(previous: CupData, answer: CupLoad, model: CupModel | null): CupData {
  if (answer.kind === "absent") {
    return { status: "absent" };
  }
  if (answer.kind === "failed") {
    return previous.status === "ready"
      ? { status: "ready", cup: previous.cup, stale: answer.failure }
      : { status: "failed", failure: answer.failure };
  }
  if (model === null) {
    return previous;
  }
  if (previous.status !== "ready" || JSON.stringify(previous.cup) !== JSON.stringify(model)) {
    return { status: "ready", cup: model, stale: null };
  }
  return previous.stale === null ? previous : { status: "ready", cup: previous.cup, stale: null };
}

function pollFacts(data: CupData): Pick<PollInput, "cup" | "failure"> {
  switch (data.status) {
    case "loading":
      return { cup: "unknown", failure: null };
    case "absent":
      return { cup: "absent", failure: null };
    case "failed":
      return { cup: "unknown", failure: data.failure };
    case "ready":
      return {
        cup: { phase: data.cup.phase, startsAt: data.cup.startsAt, checkInOpensAt: data.cup.checkInOpensAt },
        failure: data.stale
      };
  }
}
