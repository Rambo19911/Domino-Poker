import type { PublicKey } from "@domino-poker/shared";

/**
 * A kind of traffic the gateway carries without knowing what it means.
 *
 * A client names a capability in HELLO. A connection that named this one is
 * handed over once its handshake is done; its frames whose `type` starts with
 * `messagePrefix` go to the extension as they were parsed from JSON, and the
 * extension sends it whatever it likes. Everything else on the connection is
 * the room protocol, untouched. A connection that did not name the capability
 * is never handed over, so it is never sent anything of the extension's.
 *
 * The gateway holds a list of them, each with its own capability and a prefix
 * that is not a start of another's, so a frame belongs to one extension at
 * most. The Weekly Cup is one; it is kept behind this so the gateway holds no
 * cup rule and the cup holds no socket.
 */
export interface GatewayExtension {
  readonly capability: string;
  readonly messagePrefix: string;
  /**
   * A connection with more unsent bytes than this is closed when the extension
   * sends to it, with a close code that tells the client to connect again. The
   * rooms skip the message instead, because a room client can ask for what it
   * missed; what an extension sends must not be silently missing.
   */
  readonly maxBufferedBytes: number;
  /** A connection that named the capability finished its handshake. */
  connected(link: ExtensionLink): void;
  /** A frame of the extension's from that connection: parsed JSON, not yet checked. */
  message(link: ExtensionLink, frame: unknown): void;
  /**
   * What others are shown for the connection's player changed; the gateway
   * already answers with the new profile. Only between `connected` and
   * `disconnected`: a change made while the player was away is not told of
   * later, so `connected` has to look at the profile too.
   */
  profileChanged?(link: ExtensionLink): void;
  /** The connection is gone, however it ended. Called once for every `connected`. */
  disconnected(link: ExtensionLink): void;
}

/** One connection, as an extension holds it. The same object from `connected` to `disconnected`. */
export interface ExtensionLink {
  readonly connectionId: string;
  /**
   * The client the connection is: HELLO `clientId`, held by its reconnect token,
   * so it is the same each time that client comes back. It is how a guest is
   * known again. A client picks its own id, so it is never an account's: who
   * the connection signed in as is `userId`.
   */
  readonly clientId: string;
  /** The account the connection signed in as; a guest has none. */
  readonly userId: string | undefined;
  /** What others are told that account by: there whenever `userId` is. */
  readonly publicKey: PublicKey | undefined;
  /**
   * The name others are shown for the connection: its account's username as it
   * was when the connection signed in, or a guest's generated id. A username
   * that changes closes the account's connections, so this is never stale.
   */
  readonly displayId: string;
  /**
   * All the client named in HELLO, the extension's own capability among them:
   * by the rest the extension can tell what more this client can read. A link
   * that does not say is one of a client that reads nothing more.
   */
  readonly capabilities?: readonly string[];
  /**
   * Sends one serialized message down this connection. If the connection is
   * too far behind it is closed instead, and `disconnected` is called before
   * this returns. After the connection ended this does nothing.
   */
  send(payload: string): void;
}
