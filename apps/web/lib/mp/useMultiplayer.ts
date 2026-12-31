"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { HintDeniedEvent, HintGrantedEvent } from "@domino-poker/shared";

import { useLiveConnection } from "../live/LiveConnection";
import type { ReactionLine, ReactionNews } from "../reactions/news";
import { readLocalStorage, writeLocalStorage } from "../safeStorage";
import type { EyePress } from "../sp/spTable";
import { watchBrowserConnectivity } from "./browserConnectivity";
import { getOrCreateClientId } from "./clientId";
import { initialClientView, type ClientView } from "./clientView";
import { MultiplayerClient, type CreateRoomOptions, type MoveIntent } from "./MultiplayerClient";
import { resolveServerUrl } from "./serverUrl";
import { createBrowserSocket } from "./webSocketAdapter";

const RECONNECT_TOKEN_KEY = "domino-poker-reconnect-token";

export interface MultiplayerActions {
  readonly createRoom: (options?: CreateRoomOptions) => void;
  readonly viewRoom: (roomId: string, code?: string) => void;
  /** Comes to a table by its code or its id, to the seat the server finds; one with an entry fee is only shown. */
  readonly comeTo: (table: { readonly code?: string; readonly roomId?: string }) => void;
  readonly joinRoomSeat: (roomId: string, seatIndex: number, code?: string) => void;
  readonly leaveRoom: () => void;
  /** Lokāla atgriešanās lobby pēc partijas beigām (serveris istabu jau iznīcinājis). */
  readonly returnToLobby: () => void;
  /** The player has read why their room is gone. */
  readonly dismissRoomLost: () => void;
  readonly deleteRoom: () => void;
  readonly fillSeatsWithBots: () => void;
  readonly startGame: () => void;
  /** False when it could not go: there is no connection yet. */
  readonly sendChat: (text: string) => boolean;
  readonly submitBid: (bid: number) => void;
  readonly submitMove: (move: MoveIntent) => void;
  /** Asks to open a back with Crystal Eye; gives the name of the request, or undefined when it could not go. */
  readonly openEye: (press: EyePress) => string | undefined;
  readonly listRooms: () => void;
  /** B daļa: pieprasa "supportHuman" padomu; atgriež `requestId` (vai `undefined` bez turna). */
  readonly requestHint: (again?: string) => string | undefined;
}

/** B daļa: "supportHuman" padoma atbildes apstrādātājs (`undefined` = noņem). */
export type HintResponseHandler =
  | ((event: HintGrantedEvent | HintDeniedEvent) => void)
  | undefined;

export interface MultiplayerApi {
  readonly view: ClientView;
  readonly actions: MultiplayerActions;
  /**
   * B daļa: reģistrē padoma atbilžu (HINT_GRANTED/HINT_DENIED) apstrādātāju. Ref-based, tāpēc
   * to var iestatīt pēc `useMultiplayer` bez WS savienojuma atkārtotas izveides. Padoma slānis
   * (`useMpHint`) to izmanto, jo atbildes ir pārejošas RPC, nevis reducējams `ClientView` state.
   */
  readonly registerHintResponse: (handler: HintResponseHandler) => void;
  /** The reactions and gifts at the table: they are not in the view, so none of them draws the table anew. */
  readonly reactions: ReactionLine;
}

/**
 * React tilts uz `MultiplayerClient`. Pārvalda savienojuma dzīves ciklu (connect
 * uz mount, close uz unmount), `clientId` (safeStorage) un `reconnectToken`
 * (safeStorage), un atklāj `ClientView` + stabilas darbības komponentiem.
 * Visa protokola loģika paliek `MultiplayerClient` (jau testēta).
 */
export interface UseMultiplayerOptions {
  /** Pašreizējais auth tokens (vai `null`). Maiņa (login/logout) → reconnect. */
  readonly authToken?: string | null;
  /** Stabils tokena lasītājs HELLO vajadzībām (lasa jaunāko vērtību). */
  readonly getAuthToken?: () => string | undefined;
}

export function useMultiplayer(options: UseMultiplayerOptions = {}): MultiplayerApi {
  const { authToken = null, getAuthToken } = options;
  const [view, setView] = useState<ClientView>(initialClientView);
  const clientRef = useRef<{ readonly game: () => MultiplayerClient | undefined } | undefined>(undefined);
  // Ref, lai HELLO vienmēr lasa jaunāko tokenu bez efekta atkārtotas palaišanas.
  const getAuthTokenRef = useRef(getAuthToken);
  getAuthTokenRef.current = getAuthToken;
  // B daļa: padoma atbilžu apstrādātājs (ref → nepārveido savienojumu, kad padoma slānis mainās).
  const hintHandlerRef = useRef<HintResponseHandler>(undefined);
  const reactionListeners = useRef(new Set<(news: ReactionNews) => void>());

  // Inside the app the lobby plays on the app's one connection; that connection
  // follows the account itself, so the token is not this effect's business then.
  const shared = useLiveConnection();
  const sessionKey = shared ?? authToken;

  // `authToken` atkarībā: login/logout maiņa pārveido savienojumu ar svaigu HELLO.
  useEffect(() => {
    const onReaction = (news: ReactionNews): void => reactionListeners.current.forEach((listener) => listener(news));
    if (shared !== null) {
      const release = shared.hold("game");
      const stopView = shared.onGameView(setView);
      const stopHint = shared.onHint((event) => hintHandlerRef.current?.(event));
      const stopReactions = shared.onReaction(onReaction);
      setView(shared.gameView());
      clientRef.current = shared;
      return () => {
        stopView();
        stopHint();
        stopReactions();
        release();
        clientRef.current = undefined;
      };
    }
    const client = new MultiplayerClient({
      url: resolveServerUrl({ envUrl: process.env.NEXT_PUBLIC_MP_WS_URL }),
      clientId: getOrCreateClientId(),
      clientBuild: "web",
      socketFactory: createBrowserSocket,
      watchConnectivity: watchBrowserConnectivity,
      onView: setView,
      getReconnectToken: () => readLocalStorage(RECONNECT_TOKEN_KEY) ?? undefined,
      onReconnectToken: (token) => {
        writeLocalStorage(RECONNECT_TOKEN_KEY, token);
      },
      getAuthToken: () => getAuthTokenRef.current?.(),
      onHintResponse: (event) => hintHandlerRef.current?.(event),
      onReaction
    });
    clientRef.current = { game: () => client };
    client.connect();
    return () => {
      client.close();
      clientRef.current = undefined;
    };
  }, [sessionKey, shared]);

  // Stabilas darbības, kas vienmēr deleģē uz pašreizējo klientu.
  const actions = useMemo<MultiplayerActions>(
    () => ({
      createRoom: (options) => clientRef.current?.game()?.createRoom(options),
      viewRoom: (roomId, code) => clientRef.current?.game()?.viewRoom(roomId, code),
      comeTo: ({ roomId, code }) => clientRef.current?.game()?.joinRoom(roomId, code),
      joinRoomSeat: (roomId, seatIndex, code) => clientRef.current?.game()?.joinRoom(roomId, code, seatIndex),
      leaveRoom: () => clientRef.current?.game()?.leaveRoom(),
      returnToLobby: () => clientRef.current?.game()?.returnToLobby(),
      dismissRoomLost: () => clientRef.current?.game()?.dismissRoomLost(),
      deleteRoom: () => clientRef.current?.game()?.deleteRoom(),
      fillSeatsWithBots: () => clientRef.current?.game()?.fillSeatsWithBots(),
      startGame: () => clientRef.current?.game()?.startGame(),
      sendChat: (text) => clientRef.current?.game()?.sendChat(text) ?? false,
      submitBid: (bid) => clientRef.current?.game()?.submitBid(bid),
      submitMove: (move) => clientRef.current?.game()?.submitMove(move),
      openEye: (press) => clientRef.current?.game()?.openEye(press),
      listRooms: () => clientRef.current?.game()?.listRooms(),
      requestHint: (again) => clientRef.current?.game()?.requestHint(again)
    }),
    []
  );

  const registerHintResponse = useCallback((handler: HintResponseHandler) => {
    hintHandlerRef.current = handler;
  }, []);

  const reactions = useMemo<ReactionLine>(
    () => ({
      send: (id) => clientRef.current?.game()?.sendReaction(id) ?? false,
      give: (request) => clientRef.current?.game()?.sendGift(request) ?? false,
      subscribe: (listener) => {
        const listeners = reactionListeners.current;
        listeners.add(listener);
        return () => void listeners.delete(listener);
      }
    }),
    []
  );

  return { view, actions, registerHintResponse, reactions };
}
