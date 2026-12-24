"use client";

import type { PublicKey, PyramidDay } from "@domino-poker/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { AuthResult } from "../auth/authApi";
import type { UseAuthUser } from "../auth/useAuthUser";
import { reloadGate } from "../pwa/reloadGate";
import { apiFinishPyramid, apiOpenPyramid, apiPyramidDay, type OpenedPyramid } from "./api";
import { deliveryOf, type Delivery } from "./endView";
import { forgetGame, savedGames, unsentGames, type SavedGame } from "./saved";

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
   * Brings what a game needs before anything else, for a player who waits for it as long as `isWanted`.
   * `null`: it did not come, and the layer says so.
   */
  readonly bring: <Needed>(load: () => Promise<Needed>, isWanted: () => boolean) => Promise<Needed | null>;
  /** Asks for the tiles of today's pyramid. An account's clock starts with it and can not be stopped. `null`: they did not come. */
  readonly open: () => Promise<OpenedPyramid | null>;
  readonly results: PyramidResults;
}

/** The cleared games of accounts on their way to the server. */
export interface PyramidResults {
  /** By `deliveryKey`. Nothing while the first try is under way. */
  readonly deliveries: Readonly<Record<string, Delivery>>;
  /** Sends at once all that waits, and `game`, just cleared, with it. Settles once each has been tried. */
  readonly send: (player: PublicKey, game?: SavedGame) => Promise<void>;
}

export const deliveryKey = (player: PublicKey, day: string): string => `${player}:${day}`;

/** The waits between the tries, the last one again and again. */
const RETRY_MS = [10_000, 20_000, 40_000, 120_000] as const;

interface Sender {
  readonly owner: PublicKey;
  readonly send: (game?: SavedGame) => Promise<void>;
  readonly stop: () => void;
}

/** Sends one account's cleared games, by its own `token`, until the server has decided on each. */
function createSender(owner: PublicKey, token: string | undefined, onBalance: (balance: number) => void, onDelivery: (day: string, delivery: Delivery) => void): Sender {
  /** What the table gave, for a browser that keeps nothing. */
  const given = new Map<string, SavedGame>();
  const before = new Map<string, Delivery>();
  let isStopped = false;
  let isSending = false;
  let round = Promise.resolve();
  let timer: number | undefined;
  let waits = 0;

  const deliver = async (game: SavedGame): Promise<Delivery> => {
    const answer = await apiFinishPyramid(token, game);
    const delivery = deliveryOf(answer, game, before.get(game.day));
    before.set(game.day, delivery);
    if (delivery.kind !== "waiting") {
      given.delete(game.day);
      forgetGame(owner, game.day);
    }
    if (answer.ok && !isStopped) onBalance(answer.data.balance);
    onDelivery(game.day, delivery);
    return delivery;
  };

  /** The first game that waits and was not tried in this round. */
  const nextOf = (tried: ReadonlySet<string>): SavedGame | undefined => (isStopped ? undefined : [...given.values(), ...unsentGames(owner)].find(({ day }) => !tried.has(day)));

  /** Each game once, also one that is given meanwhile. */
  const sendAll = async (): Promise<void> => {
    isSending = true;
    window.clearTimeout(timer);
    const tried = new Set<string>();
    let isLeft = false;
    for (let game = nextOf(tried); game !== undefined; game = nextOf(tried)) {
      tried.add(game.day);
      const delivery = await deliver(game);
      isLeft ||= delivery.kind === "waiting" && !delivery.loggedOut;
    }
    // At once with the last look: a game given from here on begins a round of its own.
    isSending = false;
    if (isLeft && !isStopped) timer = window.setTimeout(() => void send(), RETRY_MS[Math.min(waits++, RETRY_MS.length - 1)]);
  };

  const send = (game?: SavedGame): Promise<void> => {
    if (game !== undefined) {
      given.set(game.day, game);
      waits = 0;
    }
    if (!isSending) round = sendAll();
    return round;
  };
  const stop = (): void => {
    isStopped = true;
    window.clearTimeout(timer);
  };
  return { owner, send, stop };
}

type Session = Pick<UseAuthUser, "status" | "user" | "getToken" | "applyBalance">;

/** `onDecided`: the server has taken or refused a game. */
function useResults({ status, user, getToken, applyBalance }: Session, onDecided: () => void): PyramidResults {
  const [deliveries, setDeliveries] = useState<PyramidResults["deliveries"]>({});
  const sender = useRef<Sender | null>(null);
  const decided = useRef(onDecided);
  useEffect(() => void (decided.current = onDecided));
  const owner = status === "authenticated" ? (user?.publicKey ?? null) : null;

  const tell = useCallback((player: PublicKey, day: string, delivery: Delivery): void => {
    setDeliveries((all) => ({ ...all, [deliveryKey(player, day)]: delivery }));
    if (delivery.kind !== "waiting") decided.current();
  }, []);

  // As the page opens, and as somebody logs in: what an earlier visit could not send.
  useEffect(() => {
    if (owner === null) return undefined;
    const own = createSender(owner, getToken(), applyBalance, (day, delivery) => tell(owner, day, delivery));
    sender.current = own;
    void own.send();
    return () => {
      own.stop();
      sender.current = null;
    };
  }, [owner, getToken, applyBalance, tell]);

  const send = useCallback<PyramidResults["send"]>(
    async (player, game) => {
      // What became of an earlier game of that day is not said of this one.
      if (game !== undefined) setDeliveries((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== deliveryKey(player, game.day))));
      if (sender.current?.owner === player) return sender.current.send(game);
      // The login has run out, and the page knows it already.
      if (game !== undefined) tell(player, game.day, { kind: "waiting", loggedOut: true, mayBeSaved: false });
    },
    [tell]
  );
  return useMemo(() => ({ deliveries, send }), [deliveries, send]);
}

/**
 * Today's pyramid for whoever is looking, a guest too. The server is asked as the lobby opens, as the
 * layer opens, when the player changes, and at the midnight that ends the day. Lives above the screens.
 */
export function usePyramidDay(session: Session, inLobby: boolean, layerOpen: boolean): PyramidDayState {
  const { status, user, getToken } = session;
  const [data, setData] = useState<PyramidData>(LOADING);
  const isGuest = status === "anonymous";
  const player = status === "loading" ? null : `${status}:${user?.id ?? ""}`;
  /** How far the server's clock is ahead of this device's. */
  const ahead = useRef(0);
  /** An answer is shown only if nothing was asked after it, and by nobody else. */
  const lastAsked = useRef(0);
  /** What a game needs did not come. Code that failed once is never asked for again by the same page. */
  const needsNewPage = useRef(false);
  /** The day is being opened: nothing else may take its answer's place. */
  const isOpening = useRef(false);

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

  const bring = useCallback<PyramidDayState["bring"]>(async (load, isWanted) => {
    try {
      const needed = await load();
      needsNewPage.current = false;
      return needed;
    } catch {
      needsNewPage.current = true;
      if (isWanted()) setData({ status: "failed" });
      return null;
    }
  }, []);

  const open = useCallback(async (): Promise<OpenedPyramid | null> => {
    isOpening.current = true;
    try {
      const day = await ask(apiOpenPyramid);
      if (day === null) setData({ status: "failed" });
      return day ?? null;
    } finally {
      isOpening.current = false;
    }
  }, [ask]);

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

  const results = useResults(session, () => {
    if (asks && !isOpening.current) void refresh();
  });

  return { data, serverNow, refresh, bring, open, results };
}
