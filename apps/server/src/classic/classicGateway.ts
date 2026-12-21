import { classic } from "@domino-poker/shared";

import type { ExtensionLink, GatewayExtension } from "../net/GatewayExtension.js";
import { createTokenBucket, takeToken, type TokenBucket } from "../net/tokenBucket.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import { personOf } from "./classicAudience.js";
import type { ClassicRooms } from "./ClassicRooms.js";
import type { PlayerId } from "./room.js";

/**
 * Classic Domino as one of the gateway's extensions (capability `classic1`,
 * prefix `CLASSIC_`). This is where a frame becomes a request: it is parsed
 * once, by the shared schema, and refused with `invalid` if it is not one;
 * past here the rooms trust it. Creating a room and taking or leaving a seat
 * are rate limited per person (07, "Drošība"): each writes ledger rows.
 */

/** A connection with more unsent bytes than this is closed and reconnects; a room view is small. */
export const CLASSIC_SLOW_CLIENT_BYTES = 512 * 1024;

export const CLASSIC_LIMITS = Object.freeze({
  create: { burst: 3, refillMs: 20_000 },
  /** `CLASSIC_SIT` and `CLASSIC_LEAVE` together. */
  seat: { burst: 8, refillMs: 1_500 }
} as const);

type Limit = keyof typeof CLASSIC_LIMITS;
type Message = classic.ClassicClientMessage;
type Handlers = { readonly [K in Message["type"]]: (link: ExtensionLink, message: Extract<Message, { readonly type: K }>) => void };

const LIMITED: Partial<Record<Message["type"], Limit>> = { CLASSIC_CREATE: "create", CLASSIC_SIT: "seat", CLASSIC_LEAVE: "seat" };

function isFull(own: Record<Limit, TokenBucket>, now: number): boolean {
  return (Object.keys(CLASSIC_LIMITS) as Limit[]).every((limit) => {
    const { burst, refillMs } = CLASSIC_LIMITS[limit];
    return own[limit].tokens + (now - own[limit].updatedAt) / refillMs >= burst;
  });
}

export interface ClassicGatewayDeps {
  readonly clock: Clock;
  /** The avatar others are shown for the connection's person; `null` for a guest. */
  readonly avatarOf: (link: ExtensionLink) => string | null;
}

export function classicGateway(rooms: ClassicRooms, deps: ClassicGatewayDeps): GatewayExtension {
  const buckets = new Map<PlayerId, Record<Limit, TokenBucket>>();
  const playerOf = new Map<ExtensionLink, PlayerId>();
  const refuse = (link: ExtensionLink, code: classic.ClassicErrorCode): void => link.send(JSON.stringify({ type: "CLASSIC_ERROR", code }));
  const notPlaying = (link: ExtensionLink, message: { readonly roomId: string }): void =>
    link.send(JSON.stringify({ type: "CLASSIC_ERROR", code: "not_playing", roomId: message.roomId }));

  const handlers: Handlers = {
    CLASSIC_LIST_SUBSCRIBE: (link) => rooms.subscribe(link),
    CLASSIC_LIST_UNSUBSCRIBE: (link) => rooms.unsubscribe(link),
    CLASSIC_CREATE: (link, message) => rooms.create(link, message.target, message.entryFee),
    CLASSIC_VIEW: (link, message) => rooms.view(link, message.roomId),
    CLASSIC_UNVIEW: (link) => rooms.unview(link),
    CLASSIC_SIT: (link, message) => rooms.command(link, message.roomId, { type: "SIT", seat: message.seat }),
    CLASSIC_LEAVE: (link, message) => rooms.command(link, message.roomId, { type: "LEAVE" }),
    CLASSIC_ADD_BOT: (link, message) => rooms.command(link, message.roomId, { type: "ADD_BOT", seat: message.seat }),
    CLASSIC_REMOVE_BOT: (link, message) => rooms.command(link, message.roomId, { type: "REMOVE_BOT", seat: message.seat }),
    CLASSIC_PLAY_AGAIN: (link, message) => rooms.command(link, message.roomId, { type: "PLAY_AGAIN" }),
    // The match at the table and its chat are slice 6c's.
    CLASSIC_PLAY: notPlaying,
    CLASSIC_CHAT: notPlaying
  };

  /** Whether the person may do this now; every request that writes the ledger takes a token. */
  const allowed = (link: ExtensionLink, type: Message["type"]): boolean => {
    const limit = LIMITED[type];
    const playerId = playerOf.get(link);
    if (limit === undefined || playerId === undefined) {
      return true;
    }
    const now = deps.clock();
    const own = buckets.get(playerId) ?? { create: createTokenBucket(CLASSIC_LIMITS.create.burst, now), seat: createTokenBucket(CLASSIC_LIMITS.seat.burst, now) };
    buckets.set(playerId, own);
    return takeToken(own[limit], now, CLASSIC_LIMITS[limit].burst, CLASSIC_LIMITS[limit].refillMs);
  };

  /** With their last connection a person's limits go, once they are full again: a reconnect does not refill them. */
  const forget = (playerId: PlayerId): void => {
    const own = buckets.get(playerId);
    if (own !== undefined && ![...playerOf.values()].includes(playerId) && isFull(own, deps.clock())) {
      buckets.delete(playerId);
    }
  };

  return {
    capability: classic.CLASSIC_CAPABILITY,
    messagePrefix: classic.CLASSIC_MESSAGE_PREFIX,
    maxBufferedBytes: CLASSIC_SLOW_CLIENT_BYTES,
    connected: (link) => {
      const person = personOf(link, deps.avatarOf(link));
      playerOf.set(link, person.player.id);
      rooms.connected(link, person);
    },
    message: (link, raw) => {
      const parsed = classic.classicClientMessageSchema.safeParse(raw);
      if (!parsed.success) {
        return refuse(link, "invalid");
      }
      const message = parsed.data;
      if (!allowed(link, message.type)) {
        return refuse(link, "rate_limited");
      }
      (handlers[message.type] as (link: ExtensionLink, message: Message) => void)(link, message);
    },
    disconnected: (link) => {
      const playerId = playerOf.get(link);
      playerOf.delete(link);
      rooms.disconnected(link);
      if (playerId !== undefined) {
        forget(playerId);
      }
    }
  };
}
