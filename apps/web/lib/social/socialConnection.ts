import { social } from "@domino-poker/shared";

import { SharedConnection, type ClientFactory } from "../live/sharedConnection";
import { watchBrowserConnectivity } from "../mp/browserConnectivity";
import { MultiplayerClient } from "../mp/MultiplayerClient";
import { resolveServerUrl } from "../mp/serverUrl";
import { createBrowserSocket } from "../mp/webSocketAdapter";
import { newUuid } from "../newUuid";

/** The server closes a line it has not heard for 100 s, and a browser lets a hidden tab ask only once a minute. */
const PING_MS = 30_000;
/** Nobody waits for this line. A server from before it has none, and is asked once in five minutes at last. */
export const RECONNECT_DELAYS_MS = [1_000, 3_000, 10_000, 60_000, 300_000];

/**
 * The client of the social line. The browser's own client id and its reconnect token belong to the
 * games: with them, a second tab would take over the session of a table in the first. So each line
 * has an id nobody else has, and the token the server gives is not kept.
 */
const socialClient: ClientFactory = (hooks, token) =>
  new MultiplayerClient({
    url: `${resolveServerUrl({ envUrl: process.env.NEXT_PUBLIC_MP_WS_URL })}/social`,
    clientId: newUuid(),
    clientBuild: "web",
    socketFactory: createBrowserSocket,
    watchConnectivity: watchBrowserConnectivity,
    onView: hooks.onView,
    onSocialFrame: hooks.onSocialFrame,
    getAuthToken: () => token ?? undefined,
    stopOn: Object.values(social.FINAL_CLOSE_CODES),
    pingIntervalMs: PING_MS,
    reconnectDelaysMs: RECONNECT_DELAYS_MS
  });

export function createSocialConnection(): SharedConnection {
  return new SharedConnection(socialClient);
}
