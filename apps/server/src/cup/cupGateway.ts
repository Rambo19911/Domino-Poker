import { cup } from "@domino-poker/shared";

import type { ExtensionLink, GatewayExtension } from "../net/GatewayExtension.js";
import type { CupLive } from "./CupLive.js";
import { CUP_SLOW_CLIENT_BYTES } from "./CupTables.js";

/**
 * The cup as the gateway's one extension: the live tables and the live topics
 * behind the capability `cup1`. A frame of the topics or the lists goes to the
 * topics, every other cup frame to the tables, and both hear every connection
 * come and go. One limit of unsent bytes holds for all a connection is sent.
 */
export function cupGateway(tables: GatewayExtension, live: Pick<CupLive, "connected" | "message" | "disconnected">): GatewayExtension {
  const isLive = (frame: unknown): boolean =>
    typeof frame === "object" && frame !== null && "type" in frame && (cup.LIVE_CLIENT_TYPES as readonly unknown[]).includes(frame.type);
  return {
    capability: cup.CUP_CAPABILITY,
    messagePrefix: cup.CUP_MESSAGE_PREFIX,
    maxBufferedBytes: CUP_SLOW_CLIENT_BYTES,
    // The topics hear of it first: a send of the tables that closes a slow
    // connection then tells both it is gone, and neither keeps it.
    connected: (link: ExtensionLink) => {
      live.connected(link);
      tables.connected(link);
    },
    // The topics carry no looks.
    profileChanged: (link: ExtensionLink) => tables.profileChanged?.(link),
    message: (link: ExtensionLink, frame: unknown) => (isLive(frame) ? live.message(link, frame) : tables.message(link, frame)),
    disconnected: (link: ExtensionLink) => {
      tables.disconnected(link);
      live.disconnected(link);
    }
  };
}
