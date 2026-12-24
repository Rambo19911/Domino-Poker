import { classic } from "@domino-poker/shared";

import type { ExtensionLink, GatewayExtension } from "../net/GatewayExtension.js";
import { createTokenBucket, takeToken, type TokenBucket } from "../net/tokenBucket.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import { personOf, type ShownOf } from "./classicAudience.js";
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

/** Each person's tokens, by the person, not the connection: a second tab does not double them. */
export class ClassicLimits {
  private readonly buckets = new Map<PlayerId, Record<Limit, TokenBucket>>();

  constructor(private readonly clock: Clock) {}

  /** Whether the person may send this now; a request that writes the ledger takes a token. */
  allows(playerId: PlayerId, type: Message["type"]): boolean {
    const limit = LIMITED[type];
    if (limit === undefined) {
      return true;
    }
    const now = this.clock();
    const own = this.buckets.get(playerId) ?? { create: createTokenBucket(CLASSIC_LIMITS.create.burst, now), seat: createTokenBucket(CLASSIC_LIMITS.seat.burst, now) };
    this.buckets.set(playerId, own);
    return takeToken(own[limit], now, CLASSIC_LIMITS[limit].burst, CLASSIC_LIMITS[limit].refillMs);
  }

  /** The person's last connection went. Their tokens are forgotten once they are full again, so a reconnect does not refill them. */
  forget(playerId: PlayerId): void {
    const own = this.buckets.get(playerId);
    if (own === undefined) {
      return;
    }
    const now = this.clock();
    const full = (limit: Limit): boolean => own[limit].tokens + (now - own[limit].updatedAt) / CLASSIC_LIMITS[limit].refillMs >= CLASSIC_LIMITS[limit].burst;
    if (full("create") && full("seat")) {
      this.buckets.delete(playerId);
    }
  }
}

export interface ClassicGatewayDeps {
  readonly clock: Clock;
  /** What others are shown for the connection's person besides the name and the key; a guest has no avatar and wears nothing. */
  readonly profileOf: (link: ExtensionLink) => ShownOf;
}

export function classicGateway(rooms: ClassicRooms, deps: ClassicGatewayDeps): GatewayExtension {
  const limits = new ClassicLimits(deps.clock);
  const refuse = (link: ExtensionLink, code: classic.ClassicErrorCode, roomId?: string): void => link.send(JSON.stringify({ type: "CLASSIC_ERROR", code, roomId }));
  const play: Handlers["CLASSIC_PLAY"] = (link, { roomId, turnId, tile, end }) => {
    // Every table here is Classic's, whose line has two ends.
    if (end === "up" || end === "down") {
      return refuse(link, "illegal_play", roomId);
    }
    rooms.play(link, roomId, { turnId, tile, end });
  };

  const handlers: Handlers = {
    CLASSIC_LIST_SUBSCRIBE: (link) => rooms.subscribe(link),
    CLASSIC_LIST_UNSUBSCRIBE: (link) => rooms.unsubscribe(link),
    CLASSIC_CREATE: (link, message) => rooms.create(link, message.target, message.entryFee, message.rules),
    CLASSIC_VIEW: (link, message) => rooms.view(link, message.roomId),
    CLASSIC_UNVIEW: (link) => rooms.unview(link),
    CLASSIC_SIT: (link, message) => rooms.command(link, message.roomId, { type: "SIT", seat: message.seat }),
    CLASSIC_LEAVE: (link, message) => rooms.command(link, message.roomId, { type: "LEAVE" }),
    CLASSIC_ADD_BOT: (link, message) => rooms.command(link, message.roomId, { type: "ADD_BOT", seat: message.seat }),
    CLASSIC_REMOVE_BOT: (link, message) => rooms.command(link, message.roomId, { type: "REMOVE_BOT", seat: message.seat }),
    CLASSIC_PLAY_AGAIN: (link, message) => rooms.command(link, message.roomId, { type: "PLAY_AGAIN" }),
    CLASSIC_PLAY: play,
    CLASSIC_CHAT: (link, message) => rooms.chat(link, message.roomId, message.text),
    CLASSIC_REACTION_SEND: (link, message) => rooms.react(link, message.roomId, message.reactionId),
    CLASSIC_GIFT_SEND: (link, message) => rooms.give(link, message.roomId, message)
  };

  return {
    capability: classic.CLASSIC_CAPABILITY,
    messagePrefix: classic.CLASSIC_MESSAGE_PREFIX,
    maxBufferedBytes: CLASSIC_SLOW_CLIENT_BYTES,
    connected: (link) => rooms.connected(link, personOf(link, deps.profileOf(link))),
    profileChanged: (link) => rooms.profileChanged(link, personOf(link, deps.profileOf(link))),
    message: (link, raw) => {
      const parsed = classic.classicClientMessageSchema.safeParse(raw);
      if (!parsed.success) {
        return refuse(link, "invalid");
      }
      const message = parsed.data;
      if (!limits.allows(personOf(link, { avatar: null }).player.id, message.type)) {
        return refuse(link, "rate_limited");
      }
      (handlers[message.type] as (link: ExtensionLink, message: Message) => void)(link, message);
    },
    disconnected: (link) => {
      const gone = rooms.disconnected(link);
      if (gone !== undefined) {
        limits.forget(gone.player.id);
      }
    }
  };
}
