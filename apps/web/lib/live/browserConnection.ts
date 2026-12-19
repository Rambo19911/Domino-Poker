import { cup } from "@domino-poker/shared";

import { CUP_ON } from "../cup/cupSwitch";
import { watchBrowserConnectivity } from "../mp/browserConnectivity";
import { getOrCreateClientId } from "../mp/clientId";
import { MultiplayerClient } from "../mp/MultiplayerClient";
import { resolveServerUrl } from "../mp/serverUrl";
import { createBrowserSocket } from "../mp/webSocketAdapter";
import { readLocalStorage, writeLocalStorage } from "../safeStorage";

import { SharedConnection, type ClientFactory } from "./sharedConnection";

const RECONNECT_TOKEN_KEY = "domino-poker-reconnect-token";

/**
 * The game client of one session in this browser: the browser's socket, this
 * browser's client id and reconnect token, and the cup's capability when the
 * client was built with the cup on.
 */
export const browserClient: ClientFactory = (hooks, token) =>
  new MultiplayerClient({
    url: resolveServerUrl({ envUrl: process.env.NEXT_PUBLIC_MP_WS_URL }),
    clientId: getOrCreateClientId(),
    clientBuild: "web",
    socketFactory: createBrowserSocket,
    watchConnectivity: watchBrowserConnectivity,
    onView: hooks.onView,
    onHintResponse: hooks.onHintResponse,
    onCupFrame: hooks.onCupFrame,
    ...(CUP_ON ? { capabilities: [cup.CUP_CAPABILITY] } : {}),
    getReconnectToken: () => readLocalStorage(RECONNECT_TOKEN_KEY) ?? undefined,
    onReconnectToken: (next) => {
      writeLocalStorage(RECONNECT_TOKEN_KEY, next);
    },
    getAuthToken: () => token ?? undefined
  });

export function createBrowserConnection(): SharedConnection {
  return new SharedConnection(browserClient);
}
