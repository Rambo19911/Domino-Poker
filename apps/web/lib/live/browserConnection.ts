import { classic, cup, league } from "@domino-poker/shared";

import { CLASSIC_ON } from "../classic/classicSwitch";
import { CUP_ON } from "../cup/cupSwitch";
import { FIVES_ON } from "../fives/fivesSwitch";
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
 * browser's client id and reconnect token, and the capabilities of the league, and
 * of the cup, of Classic Domino and of All Fives when the client was built with them
 * on. All are named from the socket's start, so going between their screens never
 * restarts it.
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
    onReaction: hooks.onReaction,
    onCupFrame: hooks.onCupFrame,
    onClassicFrame: hooks.onClassicFrame,
    onLeagueFrame: hooks.onLeagueFrame,
    onServerRestart: hooks.onServerRestart,
    ...capabilitiesOf(CUP_ON, CLASSIC_ON, FIVES_ON),
    getReconnectToken: () => readLocalStorage(RECONNECT_TOKEN_KEY) ?? undefined,
    onReconnectToken: (next) => {
      writeLocalStorage(RECONNECT_TOKEN_KEY, next);
    },
    getAuthToken: () => token ?? undefined
  });

/** What HELLO names: the capability of the league, and those of the cup, of Classic and of All Fives, each only when the build has it on. */
export function capabilitiesOf(cupOn: boolean, classicOn: boolean, fivesOn: boolean): { readonly capabilities: readonly string[] } {
  return { capabilities: [...(cupOn ? [cup.CUP_CAPABILITY] : []), ...(classicOn ? [classic.CLASSIC_CAPABILITY] : []), ...(fivesOn ? [classic.FIVES_CAPABILITY] : []), league.LEAGUE_CAPABILITY] };
}

export function createBrowserConnection(): SharedConnection {
  return new SharedConnection(browserClient);
}
