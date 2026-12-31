import { helloSchema, isProtocolCompatible, pingSchema, PROTOCOL_VERSION, social, type PublicKey, type ServerEvent } from "@domino-poker/shared";
import { z } from "zod";

import type { GatewayConnection } from "../net/GatewayConnection.js";
import { errorEvent, GATEWAY_CLOSE } from "../net/gatewayEvents.js";
import { createTokenBucket, takeToken, type TokenBucket } from "../net/tokenBucket.js";
import type { AuthResolver, ResolvedAuthInfo } from "../net/WebSocketGateway.js";
import type { SocketEndpoint } from "../net/wsTransport.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

/** One page of an account on the line. The same object from `connected` to `disconnected`. */
export interface SocialLink {
  readonly id: string;
  /** For the server alone: others are told the public key. */
  readonly userId: string;
  readonly publicKey: PublicKey;
  /** Never stale: an account that takes another name starts its lines anew. */
  readonly name: string;
  /**
   * A page too far behind is closed instead, to connect again and read everything anew, and `disconnected` is
   * called before this returns. After the end of the line it does nothing.
   */
  send(message: social.ServerMessage): void;
}

/** Whoever stands behind the line and knows what to tell. */
export interface SocialListener {
  /** The page has its WELCOME: what is sent now is the first news it reads. */
  connected(link: SocialLink): void;
  /** Once for each `connected`, however the line ended, but for the stop of the server: then nobody is told. */
  disconnected(link: SocialLink): void;
}

export interface SocialGatewayOptions {
  readonly clock: Clock;
  /** Without it the server has no accounts, and nobody gets on the line. */
  readonly resolveAuth?: AuthResolver | undefined;
  readonly isUserBanned?: ((userId: string) => Promise<boolean>) | undefined;
  readonly hub?: SocialListener | undefined;
  /** Asked for each new line; whoever turns the switch off calls `switchOff` for those that are open. */
  readonly isSwitchedOn?: (() => boolean) | undefined;
}

/** A page pings every 30 s, and one in a hidden tab once a minute: browsers slow its timers down. */
const SILENCE_MS = 100_000;
const MESSAGES = { atOnce: 10, refillMs: 1_000 } as const;
const MAX_BUFFERED_BYTES = 256 * 1024;
/**
 * After a break or a restart everybody is back within a second, and each page, once it is let in, asks for what it may
 * have missed. So many are let in at a time, fewer than half the connections to the database: the tables need it too.
 */
const LET_IN_AT_ONCE = 4;

/** A page on this line: beside its own words it hears WELCOME, PONG and ERROR as the games send them. */
export type SocialConnection = GatewayConnection<ServerEvent | social.ServerMessage>;

/** All a page may say. */
const fromPageSchema = z.discriminatedUnion("type", [helloSchema, pingSchema]);
type FromPage = z.infer<typeof fromPageSchema>;
type Hello = Extract<FromPage, { type: "HELLO" }>;

interface Line {
  readonly conn: SocialConnection;
  readonly budget: TokenBucket;
  heardAt: number;
  hasSaidHello: boolean;
  /** Known before the page is let on, so that a ban or a new name in between finds this line too. */
  userId: string | undefined;
  /** Accounts whose sessions have ended while `userId` was not known yet. */
  readonly endedMeanwhile: Set<string>;
  /** There from WELCOME on. */
  link: SocialLink | undefined;
}

/**
 * The gateway of `/ws/social`: lets accounts on the line and keeps it alive. What goes over it is the hub's.
 *
 * It has the games' HELLO and WELCOME, so that a page needs no second kind of client, and nothing else of theirs:
 * no session, no room, no lobby. Each page is a line of its own, and none closes another.
 */
export class SocialGateway implements SocketEndpoint {
  private readonly lines = new Map<string, Line>();
  /** Pages that have said HELLO and wait for their turn, with their tokens; the first first. Some have gone again. */
  private readonly atTheDoor = new Map<Line, string | undefined>();
  /** How many are being let in. */
  private comingIn = 0;
  /** The server stops: no line is opened any more. */
  private closing = false;

  constructor(private readonly options: SocialGatewayOptions) {}

  open(conn: SocialConnection): void {
    if (this.closing) {
      conn.close(GATEWAY_CLOSE.serviceRestart, "server restart");
      return;
    }
    if (this.options.isSwitchedOn?.() === false) {
      conn.close(social.FINAL_CLOSE_CODES.switchedOff, "switched off");
      return;
    }
    const now = this.options.clock();
    this.lines.set(conn.id, {
      conn,
      budget: createTokenBucket(MESSAGES.atOnce, now),
      heardAt: now,
      hasSaidHello: false,
      userId: undefined,
      endedMeanwhile: new Set(),
      link: undefined
    });
  }

  message(conn: SocialConnection, raw: string): void {
    const line = this.lines.get(conn.id);
    if (line === undefined) {
      return;
    }
    const now = this.options.clock();
    line.heardAt = now;
    if (!takeToken(line.budget, now, MESSAGES.atOnce, MESSAGES.refillMs)) {
      this.end(line, GATEWAY_CLOSE.rateLimited, "too many messages");
      return;
    }
    const message = readFromPage(raw);
    if (message?.type === "HELLO" && !line.hasSaidHello) {
      line.hasSaidHello = true;
      this.greet(line, message);
    } else if (message?.type === "PING" && line.link !== undefined) {
      conn.send({ type: "PONG", clientTime: message.clientTime, serverNow: now });
    } else {
      conn.send(errorEvent("INVALID_MESSAGE", "Only one HELLO and then PING are understood here."));
    }
  }

  close(conn: SocialConnection): void {
    const line = this.lines.get(conn.id);
    if (line !== undefined) {
      this.forget(line);
    }
  }

  /** Closes the lines nothing was heard on for too long. */
  sweep(): void {
    const now = this.options.clock();
    this.endAll(GATEWAY_CLOSE.heartbeatTimeout, "silent for too long", ({ heardAt }) => now - heardAt >= SILENCE_MS);
  }

  /** The account is banned or deleted, or its password was reset. */
  disconnectUser(userId: string): void {
    for (const line of this.lines.values()) {
      if (line.hasSaidHello && line.userId === undefined) line.endedMeanwhile.add(userId);
    }
    this.endAll(social.FINAL_CLOSE_CODES.refused, "no account", (line) => line.userId === userId);
  }

  /** The account has another name: its pages connect again and are known by it. */
  refreshUserSessions(userId: string): void {
    this.endAll(GATEWAY_CLOSE.profileRefresh, "profile updated", (line) => line.userId === userId);
  }

  /** The line was switched off: the pages stay away until they learn that it is on again. */
  switchOff(): void {
    this.endAll(social.FINAL_CLOSE_CODES.switchedOff, "switched off", () => true);
  }

  /** The server stops: everybody is told to come back soon, those at the door too, and the hub hears of nobody's leaving. */
  closeAll(): void {
    this.closing = true;
    const open = [...this.lines.values()];
    this.lines.clear();
    for (const { conn } of open) {
      conn.close(GATEWAY_CLOSE.serviceRestart, "server restart");
    }
  }

  /** How many pages are on the line. */
  connections(): number {
    return [...this.lines.values()].filter(({ link }) => link !== undefined).length;
  }

  private greet(line: Line, hello: Hello): void {
    if (!isProtocolCompatible(hello.protocolVersion)) {
      line.conn.send(errorEvent("PROTOCOL_VERSION_MISMATCH", `Server speaks protocol version ${PROTOCOL_VERSION}; client sent ${hello.protocolVersion}.`));
      this.end(line, GATEWAY_CLOSE.protocolMismatch, "protocol version mismatch");
      return;
    }
    this.atTheDoor.set(line, hello.authToken);
    if (this.comingIn < LET_IN_AT_ONCE) {
      void this.letIn();
    }
  }

  /** Never rejects. Whoever comes meanwhile gets their turn too. */
  private async letIn(): Promise<void> {
    this.comingIn += 1;
    for (const [line, token] of this.atTheDoor) {
      this.atTheDoor.delete(line);
      if (this.isOpen(line)) {
        await this.signIn(line, token).catch((error: unknown) => {
          console.error("[social] a page could not be let on the line:", error);
          // Not the code for a refusal: the page has to come again.
          this.end(line, GATEWAY_CLOSE.resync, "try again");
        });
      }
    }
    this.comingIn -= 1;
  }

  private async signIn(line: Line, token: string | undefined): Promise<void> {
    const account = token === undefined ? undefined : await this.options.resolveAuth?.(token);
    if (account !== undefined && line.endedMeanwhile.delete(account.userId)) {
      // Asked again: the session may be one of those that ended, or newer than that.
      return this.signIn(line, token);
    }
    line.userId = account?.userId;
    if (account === undefined || (await this.options.isUserBanned?.(account.userId)) === true) {
      this.end(line, social.FINAL_CLOSE_CODES.refused, "no account");
      return;
    }
    if (this.isOpen(line)) {
      this.welcome(line, account);
    }
  }

  private welcome(line: Line, { userId, publicKey, username, avatar }: ResolvedAuthInfo): void {
    const { conn } = line;
    // Without the account's id, which the games' WELCOME has: nothing on this line names anybody by it.
    conn.send({
      type: "WELCOME",
      sessionId: conn.id,
      playerId: conn.id,
      displayId: username,
      reconnectToken: "none",
      serverNow: this.options.clock(),
      username,
      avatar,
      isRegistered: true
    });
    line.link = { id: conn.id, userId, publicKey, name: username, send: (message) => this.deliver(line, message) };
    this.options.hub?.connected(line.link);
  }

  private deliver(line: Line, message: social.ServerMessage): void {
    if (!this.isOpen(line)) {
      return;
    }
    if ((line.conn.bufferedAmount?.() ?? 0) > MAX_BUFFERED_BYTES) {
      this.end(line, GATEWAY_CLOSE.resync, "resync");
      return;
    }
    line.conn.send(message);
  }

  private isOpen(line: Line): boolean {
    return this.lines.get(line.conn.id) === line;
  }

  private endAll(code: number, reason: string, isMeant: (line: Line) => boolean): void {
    for (const line of [...this.lines.values()].filter(isMeant)) {
      this.end(line, code, reason);
    }
  }

  /** Ends a line from this side; one that has ended already is left alone. */
  private end(line: Line, code: number, reason: string): void {
    if (this.isOpen(line)) {
      line.conn.close(code, reason);
      this.forget(line);
    }
  }

  private forget(line: Line): void {
    this.lines.delete(line.conn.id);
    if (line.link !== undefined) {
      this.options.hub?.disconnected(line.link);
    }
  }
}

function readFromPage(raw: string): FromPage | undefined {
  try {
    return fromPageSchema.safeParse(JSON.parse(raw)).data;
  } catch {
    return undefined;
  }
}
