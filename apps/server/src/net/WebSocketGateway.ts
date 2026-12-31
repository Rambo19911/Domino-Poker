import {
  isProtocolCompatible,
  parseClientMessage,
  PROTOCOL_VERSION,
  type ClientMessage,
  type PublicKey,
  type PublicLoadout,
  type ServerEvent,
  type SessionsEnd,
  type TitleId
} from "@domino-poker/shared";

import type { DisplayIdRegistry } from "../identity/DisplayIdRegistry.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import { errorEvent, GATEWAY_CLOSE } from "./gatewayEvents.js";
import type { ConnectionState, GatewayConnection } from "./GatewayConnection.js";
import type { ExtensionLink, GatewayExtension } from "./GatewayExtension.js";
import type { GatewayHub } from "./GatewayHub.js";
import type { MessageRouter } from "./messageRouter.js";
import { limitNewGuests } from "./newGuests.js";
import { createTokenBucket, takeToken, type TokenBucket } from "./tokenBucket.js";
import type { ServerEventBus } from "./ServerEventBus.js";
import type { DurableSessionStore } from "../sessions/DurableSessionStore.js";
import {
  SessionManager,
  type MaybePromise,
  type OpenResult,
  type SeatProfile,
  type SessionIdentity
} from "../sessions/SessionManager.js";

interface ConnectionContext {
  readonly conn: GatewayConnection;
  /** The connections in the order they were opened. */
  readonly nth: number;
  state: ConnectionState;
  /** There from WELCOME on, and so long is the player online over this connection: both begin in `completeHello`. */
  identity: SessionIdentity | undefined;
  /** Pēdējā ienākošā kadra servera laiks (heartbeat liveness pārbaudei). */
  lastSeenAt: number;
  /** The client whose HELLO is being answered (async auth/sesija) — otrs HELLO tikmēr tiek noraidīts. */
  greeting: string | undefined;
  /** Accounts whose sessions have ended since the HELLO, and why: what it was let in with may have been one of them. */
  readonly endedMeanwhile: Map<string, SessionsEnd>;
  /** Ienākošo kadru budžets šim savienojumam. */
  readonly budget: TokenBucket;
  /** Pēc kārtas noraidīto kadru skaits (atiestatās, kad kadrs tiek pieņemts). */
  rejectedInARow: number;
  /** What the client named in HELLO `capabilities`. */
  capabilities: readonly string[];
  /** Each extension the connection is handed over to, in the order they were attached. */
  readonly handovers: Handover[];
}

/** A connection as one extension holds it. */
interface Handover {
  readonly extension: GatewayExtension;
  readonly link: ExtensionLink;
}

/**
 * Ienākošo kadru budžets uz savienojumu. Godīgs klients sūta dažus kadrus sekundē
 * (PING ik 15 s, gājieni, čats); noklusējums atstāj lielu rezervi, bet neļauj vienam
 * socketam aizņemt serveri. Pārsniegums → kadrs tiek izmests; ilgstošs → socket aizvērts.
 */
export interface MessageBudget {
  readonly burst: number;
  readonly refillPerSecond: number;
  readonly closeAfterRejected: number;
}

const DEFAULT_MESSAGE_BUDGET: MessageBudget = {
  burst: 60,
  refillPerSecond: 20,
  closeAfterRejected: 200
};

/** Cik bieži (ms) klients sūta `PING`; serveris pēc tā mēra klusumu. */
const DEFAULT_PING_INTERVAL_MS = 15_000;
/** Cik intervālus klusuma pieļaut, pirms savienojumu uzskata par mirušu. */
const DEFAULT_MISSED_PONG_THRESHOLD = 2;
/** Izejošā bufera robeža (baiti), virs kuras broadcast sūtījumu klientam izlaiž. */
const DEFAULT_SLOW_CLIENT_BUFFER_CAP = 1024 * 1024; // 1 MB
/** Cik bieži (ms) izslaucīt istabas, kurām beidzies TTL (1h). 60s ir pietiekami. */
const ROOM_SWEEP_INTERVAL_MS = 60_000;

/** The last thing a page of the account is told. */
const SESSIONS_ENDED: Readonly<Record<SessionsEnd, ServerEvent>> = {
  banned: errorEvent("FORBIDDEN", "Your account has been banned."),
  deleted: errorEvent("FORBIDDEN", "Your account has been deleted."),
  passwordReset: errorEvent("SESSION_ENDED", "Your session has ended. Log in again.")
};

/** What a page is told whose session was not opened, and how its connection is closed. */
const NOT_OPENED: Readonly<Record<Extract<OpenResult, { ok: false }>["reason"], { readonly told: ServerEvent; readonly code: number; readonly why: string }>> = {
  // reconnectToken nesakrīt ar zināmo clientId → noraidām (neuzdodas par citu).
  token_mismatch: {
    told: errorEvent("FORBIDDEN", "Reconnect token does not match this client."),
    code: GATEWAY_CLOSE.sessionRejected,
    why: "session token mismatch"
  },
  too_many_new: {
    told: errorEvent("RATE_LIMITED", "Too many new guests came from your address."),
    code: GATEWAY_CLOSE.rateLimited,
    why: "too many new guests"
  }
};

/** Atrisinātā autentifikācija (opcionālais auth slānis); `undefined` = anonīms. */
export interface ResolvedAuthInfo {
  readonly userId: string;
  readonly publicKey: PublicKey;
  readonly username: string;
  readonly avatar: string;
  readonly title: TitleId;
  /** Zelta monētu bilance (Fāze 0), atrisināta kopā ar auth (sk. `index.ts`). */
  readonly goldBalance?: number;
}

/** HELLO `authToken` atrisinātājs (injicē `index.ts` no `AuthService.resolvePublic`). */
export type AuthResolver = (token: string) => Promise<ResolvedAuthInfo | undefined>;

export interface WebSocketGatewayOptions {
  readonly clock: Clock;
  readonly displayIds: DisplayIdRegistry;
  readonly router: MessageRouter;
  readonly createSessionId?: () => string;
  readonly createReconnectToken?: () => string;
  readonly durableSessionStore?: DurableSessionStore;
  readonly eventBus?: ServerEventBus;
  readonly pingIntervalMs?: number;
  readonly missedPongThreshold?: number;
  /** Lēna-klienta backpressure robeža baitos (noklusējums 1 MB). */
  readonly slowClientBufferCap?: number;
  /** Opcionālā autentifikācija: ja dots, HELLO `authToken` tiek atrisināts. */
  readonly resolveAuth?: AuthResolver;
  /**
   * Bana pārbaude (Fāze 3.1, D1(c)): ja dots, autentificēts HELLO ar BANOTU userId tiek
   * NORAIDĪTS (FORBIDDEN + close), NE pazemināts uz anonīmu. Viena DB pārbaude uz handshake
   * (NE uz ziņu). `undefined` = banu nav (vai atspējots).
   */
  readonly isUserBanned?: (userId: string) => Promise<boolean>;
  /** What an account wears, as the others see it. Without it nobody has a look. */
  readonly resolveLoadout?: (userId: string) => Promise<PublicLoadout>;
  /** Ienākošo kadru budžets uz savienojumu (noklusējums: 60 uzreiz, tad 20/s). */
  readonly messageBudget?: MessageBudget;
  /** How many new guests may come from one address in an hour, and how many new sessions of one account (`limitNewGuests`). Without it any number. */
  readonly newGuestsPerHour?: number;
}

/**
 * Pieņem klienta savienojumus un ir vienīgais ienākošo ziņojumu ieejas punkts
 * (6.4). Katram kadram piemēro stingru cauruli:
 *
 *   JSON parse → Zod validē → HELLO handshake (+ protokola versija) →
 *   identitāte piesaistīta → deleģē uz `MessageRouter`.
 *
 * Zelta noteikums: gateway **nesatur** spēles noteikumu loģiku. Nederīgs kadrs
 * dod `INVALID_MESSAGE`; nesakritīga protokola versija dod
 * `PROTOCOL_VERSION_MISMATCH` un savienojuma slēgšanu. Transporta detaļas (`ws`)
 * dzīvo `wsTransport.ts`, tāpēc šī klase ir deterministiski testējama.
 */
export class WebSocketGateway implements GatewayHub {
  private readonly contexts = new Map<string, ConnectionContext>();
  private readonly sessions: SessionManager;
  private readonly clock: Clock;
  private readonly router: MessageRouter;
  private readonly pingIntervalMs: number;
  private readonly missedPongThreshold: number;
  private readonly slowClientBufferCap: number;
  private readonly eventBus: ServerEventBus | undefined;
  private readonly resolveAuth: AuthResolver | undefined;
  private readonly isUserBanned: ((userId: string) => Promise<boolean>) | undefined;
  private readonly resolveLoadout: ((userId: string) => Promise<PublicLoadout>) | undefined;
  /** The newest read of each account's look that has not ended yet. */
  private readonly loadoutReads = new Map<string, symbol>();
  private readonly messageBudget: MessageBudget;
  private readonly mayComeNew: (whose: string | undefined) => boolean;
  private readonly extensions: GatewayExtension[] = [];
  private opened = 0;
  /** The server stops: no connection is served any more. */
  private closing = false;

  constructor(options: WebSocketGatewayOptions) {
    this.clock = options.clock;
    this.router = options.router;
    this.pingIntervalMs = options.pingIntervalMs ?? DEFAULT_PING_INTERVAL_MS;
    this.missedPongThreshold = options.missedPongThreshold ?? DEFAULT_MISSED_PONG_THRESHOLD;
    this.slowClientBufferCap = options.slowClientBufferCap ?? DEFAULT_SLOW_CLIENT_BUFFER_CAP;
    this.eventBus = options.eventBus;
    this.resolveAuth = options.resolveAuth;
    this.isUserBanned = options.isUserBanned;
    this.resolveLoadout = options.resolveLoadout;
    this.messageBudget = options.messageBudget ?? DEFAULT_MESSAGE_BUDGET;
    this.mayComeNew = options.newGuestsPerHour === undefined ? () => true : limitNewGuests(options.newGuestsPerHour, options.clock);
    this.sessions = new SessionManager({
      displayIds: options.displayIds,
      ...(options.createSessionId ? { createSessionId: options.createSessionId } : {}),
      ...(options.createReconnectToken
        ? { createReconnectToken: options.createReconnectToken }
        : {}),
      ...(options.durableSessionStore ? { durableStore: options.durableSessionStore } : {}),
      clock: options.clock
    });
  }

  /**
   * Adds an extension: from here on, connections that name its capability in
   * HELLO are handed to it. Called once per extension as the server is built,
   * before any connection is open. An extension whose capability is taken, or
   * whose prefix would claim another's frames, is refused with an error, so a
   * server that mounts two such never starts.
   */
  attach(extension: GatewayExtension): void {
    const refusal = whyRefused(this.extensions, extension);
    if (refusal !== undefined) {
      throw new Error(`[gateway] cannot attach the extension: ${refusal}`);
    }
    this.extensions.push(extension);
  }

  /** Jauns savienojums (vēl bez identitātes — gaida HELLO). */
  open(conn: GatewayConnection): void {
    if (this.closing) {
      conn.close(GATEWAY_CLOSE.serviceRestart, "server restart");
      return;
    }
    this.contexts.set(conn.id, {
      conn,
      nth: (this.opened += 1),
      state: "connected",
      identity: undefined,
      lastSeenAt: this.clock(),
      greeting: undefined,
      endedMeanwhile: new Map(),
      budget: createTokenBucket(this.messageBudget.burst, this.clock()),
      rejectedInARow: 0,
      capabilities: [],
      handovers: []
    });
  }

  /** Ienākošs (jau par tekstu dekodēts) kadrs no klienta. */
  message(conn: GatewayConnection, raw: string): void {
    const ctx = this.contexts.get(conn.id);
    if (!ctx || ctx.state === "disconnected") {
      return;
    }
    ctx.lastSeenAt = this.clock(); // jebkurš kadrs apliecina liveness
    if (!this.withinBudget(ctx)) {
      return;
    }

    const json = parseJson(raw);
    const handover = ctx.handovers.find(({ extension }) => isFrameOf(extension, json));
    if (handover !== undefined) {
      handover.extension.message(handover.link, json);
      return;
    }

    const parsed = safeParse(json);
    if (!parsed.ok) {
      conn.send(
        errorEvent("INVALID_MESSAGE", "Message is not valid JSON or does not match the protocol.")
      );
      return;
    }
    const message = parsed.message;

    if (message.type === "HELLO") {
      this.handleRouterResult(ctx.conn, this.handleHello(ctx, message));
      return;
    }

    if (!ctx.identity) {
      conn.send(
        errorEvent("INVALID_MESSAGE", "HELLO handshake is required before any other message.")
      );
      return;
    }

    this.handleRouterResult(
      conn,
      this.router.route({ identity: ctx.identity, conn, hub: this, serverNow: this.clock() }, message)
    );
  }

  /**
   * Patērē vienu kadru no savienojuma budžeta PIRMS parsēšanas (lēts noraidījums).
   * Pirmais noraidītais kadrs sērijā saņem `RATE_LIMITED`; pārējie tiek izmesti klusi,
   * lai plūdi neradītu tikpat lielu atbilžu plūsmu. Ilgstoši plūdi aizver socketu.
   */
  private withinBudget(ctx: ConnectionContext): boolean {
    const { burst, refillPerSecond, closeAfterRejected } = this.messageBudget;
    if (takeToken(ctx.budget, this.clock(), burst, 1000 / refillPerSecond)) {
      ctx.rejectedInARow = 0;
      return true;
    }
    ctx.rejectedInARow += 1;
    if (ctx.rejectedInARow === 1) {
      ctx.conn.send(errorEvent("RATE_LIMITED", "You are sending messages too quickly."));
    }
    if (ctx.rejectedInARow >= closeAfterRejected) {
      this.teardown(ctx, {
        closeSocket: true,
        code: GATEWAY_CLOSE.rateLimited,
        reason: "message rate limit exceeded"
      });
    }
    return false;
  }

  /** Savienojums aizvērts transporta pusē (socket jau slēgts) — notīra identitāti. */
  close(conn: GatewayConnection): void {
    const ctx = this.contexts.get(conn.id);
    if (!ctx) {
      return;
    }
    this.teardown(ctx, { closeSocket: false });
  }

  /**
   * The server stops: every connection is closed with the code that means "come
   * back soon", those in their handshake too, and so is any that still opens.
   * Nobody is told of anybody's leaving, and no room hears of a disconnect.
   */
  closeAll(): void {
    this.closing = true;
    for (const ctx of [...this.contexts.values()]) {
      ctx.state = "disconnected";
      this.contexts.delete(ctx.conn.id);
      ctx.conn.close(GATEWAY_CLOSE.serviceRestart, "server restart");
    }
  }

  /**
   * Heartbeat izslaukšana: savienojumi, kas klusē ilgāk par
   * `pingIntervalMs × missedPongThreshold`, tiek uzskatīti par mirušiem un slēgti.
   * Deterministiska (lieto injicēto pulksteni); reālo periodisko izsaukšanu
   * pieslēdz `wsTransport` ar `setInterval`.
   */
  sweepHeartbeats(): void {
    const now = this.clock();
    const silenceLimit = this.pingIntervalMs * this.missedPongThreshold;
    for (const ctx of [...this.contexts.values()]) {
      if (ctx.state === "connected" && now - ctx.lastSeenAt >= silenceLimit) {
        this.teardown(ctx, {
          closeSocket: true,
          code: GATEWAY_CLOSE.heartbeatTimeout,
          reason: "heartbeat timeout"
        });
      }
    }
  }

  /** Cik bieži (ms) palaist `sweepHeartbeats` (transporta `setInterval` vajadzībām). */
  getPingIntervalMs(): number {
    return this.pingIntervalMs;
  }

  /**
   * Istabu TTL izslaukšana: iznīcina istabas, kurām beidzies laiks, un pārraida
   * jauno LOBBY_STATE. Deterministiska (lieto injicēto pulksteni); reālo periodisko
   * izsaukšanu pieslēdz `wsTransport` ar `setInterval`.
   */
  sweepExpiredRooms(): void {
    this.handleLifecycleResult(this.router.sweepExpiredRooms(this, this.clock()));
  }

  /** Cik bieži (ms) palaist `sweepExpiredRooms` (transporta `setInterval` vajadzībām). */
  getRoomSweepIntervalMs(): number {
    return ROOM_SWEEP_INTERVAL_MS;
  }

  /** Aktīvo (handshake pabeigušo) spēlētāju skaits. */
  onlineCount(): number {
    return this.sessions.onlineCount();
  }

  /** Vai spēlētājam (clientId) ir aktīvs savienojums. */
  isOnline(playerId: string): boolean {
    return this.sessions.hasActiveConnection(playerId);
  }

  /** Autentificētais `userId` aktīvajam `clientId` (vai `undefined`, ja anonīms). */
  getUserId(playerId: string): string | undefined {
    return this.sessions.getUserId(playerId);
  }

  /** Publiskais profils (username/avatar/tituls) seat attēlošanai; pārdzīvo disconnect. */
  getSeatProfile(playerId: string): SeatProfile | undefined {
    return this.sessions.getPublicProfile(playerId);
  }

  /**
   * Atbrīvo durable sesiju (reconnectToken + displayId), kad spēlētājs pilnībā
   * atstājis sistēmu. Aizsargāts ar `hasActiveConnection`, lai NEKAD neatbrīvotu
   * tiešsaistes spēlētāja identitāti (token paliek reconnect grace vajadzībām).
   * Idempotents. Risina `tokens`/displayId neierobežotu augšanu (M3).
   * Whoever is just coming back is about to be told that very session, and keeps it too.
   */
  releaseSession(playerId: string): MaybePromise<void> {
    const isComing = [...this.contexts.values()].some(({ greeting }) => greeting === playerId);
    if (!isComing && !this.sessions.hasActiveConnection(playerId)) {
      return this.sessions.release(playerId);
    }
  }

  /** Ends the sessions nobody has used for a long time (`SessionManager.endUnused`), those of the players connected here never. */
  endUnusedSessions(): Promise<void> {
    return this.sessions.endUnused();
  }

  /**
   * Vienots savienojuma noārdīšanas ceļš (transporta close VAI heartbeat).
   * `closeSocket` true → arī slēdz socketu (heartbeat gadījumā); transporta close
   * to nedara, jo socket jau ir slēgts. Idempotents pret jau noārdītu savienojumu.
   * Whatever ends one connection goes through here: `disconnected` means that its player has been taken off too.
   */
  private teardown(
    ctx: ConnectionContext,
    options: {
      readonly closeSocket: boolean;
      readonly code?: number;
      readonly reason?: string;
      readonly suppressDisconnectedIdentity?: boolean;
    }
  ): void {
    if (ctx.state === "disconnected") {
      return;
    }
    const identity = ctx.identity;
    ctx.state = "disconnected";
    this.sessions.unregister(ctx.conn.id);
    this.contexts.delete(ctx.conn.id);
    if (options.closeSocket) {
      ctx.conn.close(options.code, options.reason);
    }
    for (const { extension, link } of ctx.handovers) {
      extension.disconnected(link);
    }
    // Tikai handshake pabeigušie ietekmē onlineCount → tikai tad izsūtām.
    // Ja spēlētājam vēl ir aktīvs socket (šis tika AIZSTĀTS ar jaunāku), tad viņš
    // nav atvienojies — nepadodam `disconnected`, lai neatzīmētu kā offline.
    if (identity !== undefined) {
      const stillOnline = this.sessions.hasActiveConnection(identity.playerId);
      this.handleLifecycleResult(
        this.router.onDisconnected(
          this,
          this.clock(),
          options.suppressDisconnectedIdentity || stillOnline ? undefined : identity
        )
      );
    }
  }

  /**
   * Sūta eventu visiem handshake pabeigušajiem, aktīvajiem savienojumiem.
   * Serializē VIENREIZ un sūta to pašu virkni visiem (izvairās no N× identiska
   * `JSON.stringify` pie liela fanout — galvenā caurlaidspējas optimizācija 1000+
   * klientiem).
   */
  broadcast(event: ServerEvent): void {
    this.broadcastLocal(event);
    this.publishFanout({ kind: "broadcast", event });
  }

  deliverRemoteBroadcast(event: ServerEvent): void {
    this.broadcastLocal(event);
  }

  private broadcastLocal(event: ServerEvent): void {
    const payload = JSON.stringify(event);
    for (const ctx of this.contexts.values()) {
      if (ctx.identity && ctx.state === "connected") {
        this.deliver(ctx, event, payload);
      }
    }
  }

  /** Sūta eventu visiem dotā spēlētāja aktīvajiem savienojumiem (mērķtiecīgi). */
  sendToPlayer(playerId: string, event: ServerEvent): void {
    this.sendToLocalPlayer(playerId, event);
    this.publishFanout({ kind: "player", playerId, event });
  }

  /**
   * To every connection of an account, on whatever page or device. Only of this server: like the end of a ban's
   * sessions, it is not told to others, which would write a row for each message.
   */
  sendToAccount(userId: string, event: ServerEvent): void {
    this.sendWhere((identity) => identity.userId === userId, event);
  }

  deliverRemoteToPlayer(playerId: string, event: ServerEvent): void {
    this.sendToLocalPlayer(playerId, event);
  }

  closeRemoteSupersededPlayer(playerId: string): void {
    this.closeQuietly(
      (identity) => identity.playerId === playerId,
      GATEWAY_CLOSE.superseded,
      "superseded by a newer connection on another server instance"
    );
  }

  /**
   * Closes every open connection whose identity matches, without the
   * disconnect path (no PLAYER_DISCONNECT, no forfeit): the player is not gone.
   */
  private closeQuietly(matches: (identity: SessionIdentity) => boolean, code: number, reason: string): void {
    for (const ctx of [...this.contexts.values()]) {
      if (ctx.identity !== undefined && matches(ctx.identity)) {
        this.teardown(ctx, { closeSocket: true, code, reason, suppressDisconnectedIdentity: true });
      }
    }
  }

  private sendToLocalPlayer(playerId: string, event: ServerEvent): void {
    this.sendWhere((identity) => identity.playerId === playerId, event);
  }

  private sendWhere(matches: (identity: SessionIdentity) => boolean, event: ServerEvent): void {
    for (const ctx of this.contexts.values()) {
      if (ctx.identity !== undefined && matches(ctx.identity) && ctx.state === "connected") {
        this.deliver(ctx, event);
      }
    }
  }

  private publishFanout(message: Parameters<ServerEventBus["publish"]>[0]): void {
    if (this.eventBus === undefined) {
      return;
    }
    void this.eventBus.publish(message).catch((error: unknown) => {
      console.error("[gateway] cross-instance fanout failed:", error);
    });
  }

  /**
   * Piegādā vienam savienojumam ar lēna-klienta backpressure aizsardzību: ja
   * izejošais buferis pārsniedz robežu (klients nespēj patērēt plūsmu), sūtījumu
   * IZLAIŽAM, lai servera atmiņa neaugtu neierobežoti pie liela broadcast fanout
   * (1000+ klienti). Izlaistu spēles eventu klients atgūst caur `REQUEST_SNAPSHOT`
   * seq-robu; lobby/čata izlaišana ir nekritiska (nākamais broadcast to izlīdzina).
   *
   * `serialized` (ja padots no `broadcast`) ļauj sūtīt iepriekš serializētu virkni;
   * pretējā gadījumā (mērķtiecīga piegāde) serializē `send(event)`.
   */
  private deliver(ctx: ConnectionContext, event: ServerEvent, serialized?: string): void {
    const buffered = ctx.conn.bufferedAmount?.() ?? 0;
    if (buffered > this.slowClientBufferCap) {
      return;
    }
    if (serialized !== undefined && ctx.conn.sendSerialized) {
      ctx.conn.sendSerialized(serialized);
    } else {
      ctx.conn.send(event);
    }
  }

  private handleHello(
    ctx: ConnectionContext,
    message: Extract<ClientMessage, { type: "HELLO" }>
  ): MaybePromise<void> {
    if (!isProtocolCompatible(message.protocolVersion)) {
      ctx.conn.send(
        errorEvent(
          "PROTOCOL_VERSION_MISMATCH",
          `Server speaks protocol version ${PROTOCOL_VERSION}; client sent ${message.protocolVersion}.`
        )
      );
      this.teardown(ctx, { closeSocket: true, code: GATEWAY_CLOSE.protocolMismatch, reason: "protocol version mismatch" });
      return;
    }

    // Viens handshake uz savienojumu: gan pabeigts, gan vēl procesā esošs (async auth/sesija).
    if (ctx.identity || ctx.greeting !== undefined) {
      ctx.conn.send(
        errorEvent("INVALID_MESSAGE", "Handshake already completed for this connection.")
      );
      return;
    }
    ctx.capabilities = message.capabilities ?? [];

    // Opcionālā autentifikācija: atrisinām paralēli sesijai. Nederīgs/
    // iztrūkstošs tokens → `undefined` → anonīms (NEKAD nebloķē spēli).
    const { resolveAuth } = this;
    const { authToken } = message;
    const signIn = authToken === undefined || resolveAuth === undefined ? undefined : () => resolveAuth(authToken);
    const account = signIn?.();
    const session = this.sessions.open(message.clientId, message.reconnectToken, () => this.mayBegin(ctx, account));
    if (account === undefined && !isPromiseLike(session)) {
      this.completeHello(ctx, session, undefined);
      return;
    }
    ctx.greeting = message.clientId.trim();
    return this.answerHello(ctx, session, account, signIn).finally(() => {
      ctx.greeting = undefined;
    });
  }

  /**
   * Answers a HELLO that has to ask first. Until `completeHello` the player is not online by it, so however it ends,
   * refused, failed or with its page gone, there is one thing to undo: a session made for it, whose token nobody was
   * told. Left there, it would shut the same browser out.
   */
  private async answerHello(
    ctx: ConnectionContext,
    opening: MaybePromise<OpenResult>,
    account: ReturnType<AuthResolver> | undefined,
    signIn: (() => ReturnType<AuthResolver>) | undefined
  ): Promise<void> {
    try {
      const [found, session] = await Promise.all([account, opening]);
      await this.admit(ctx, session, found, signIn);
    } finally {
      if (ctx.identity === undefined) {
        await this.releaseUntold(opening);
      }
    }
  }

  /**
   * Whether a session may be made for whoever has none: as long as not too many were made for their account, or for a guest
   * from their address. While nobody can say whether the account is there, none is made: that HELLO fails anyway.
   */
  private mayBegin({ conn }: ConnectionContext, account: ReturnType<AuthResolver> | undefined): MaybePromise<boolean> {
    if (account === undefined) return this.mayComeNew(conn.address);
    return account.then(
      (found) => this.mayComeNew(found === undefined ? conn.address : `account ${found.userId}`),
      () => false
    );
  }

  private async admit(
    ctx: ConnectionContext,
    session: OpenResult,
    found: ResolvedAuthInfo | undefined,
    signIn: (() => ReturnType<AuthResolver>) | undefined
  ): Promise<void> {
    // D1(c): banots autentificēts handshake → HARD reject (NE klusais anonīms downgrade).
    // Viena DB pārbaude uz handshake; tieši pirms WELCOME.
    if (found && this.isUserBanned !== undefined && (await this.isUserBanned(found.userId))) {
      this.rejectHandshake(ctx, errorEvent("FORBIDDEN", "This account is banned."), "banned");
      return;
    }
    // The sessions of the account ended meanwhile: asked again, for this one may be newer than that. Nothing is
    // awaited between the last look here and `completeHello`; from there on `disconnectUser` finds the connection.
    let account = found;
    for (let why = endOf(ctx, account); why !== undefined; why = endOf(ctx, account)) {
      account = await signIn?.();
      if (account === undefined) {
        this.rejectHandshake(ctx, SESSIONS_ENDED[why], why);
        return;
      }
    }
    this.completeHello(ctx, session, account);
  }

  /** Takes back a session that was made for a HELLO which did not end in WELCOME. Never rejects. */
  private async releaseUntold(opening: MaybePromise<OpenResult>): Promise<void> {
    try {
      const session = await opening;
      if (session.ok && !session.isReconnect) {
        await this.sessions.release(session.playerId);
      }
    } catch (error) {
      console.error("[sessions] failed to release the session of an unanswered HELLO:", error);
    }
  }

  /**
   * Noraida autentificētu handshake, kura konts ir banots (D1(c)) vai kura sesijas ir beigušās: nosūta `told`
   * un aizver socketu. Ja savienojums jau aizvērās async pārbaudes laikā, nedara neko.
   */
  private rejectHandshake(ctx: ConnectionContext, told: ServerEvent, reason: string): void {
    if (ctx.state !== "connected") {
      return;
    }
    ctx.conn.send(told);
    this.teardown(ctx, { closeSocket: true, code: GATEWAY_CLOSE.sessionRejected, reason });
  }

  /**
   * Atvieno visas dotā banotā lietotāja aktīvās WS sesijas (Fāze 3.1, D1(b) izpilde). Izsauc
   * `BanService` pēc bana saglabāšanas (push, NE poll). Kombinēts ar handshake pārbaudi un
   * auth tokenu atsaukšanu, banots konts nevar palikt autentificēts. The same for one that is deleted, and for one
   * whose password is reset. Its players leave a room that waits, also those whose page is away just now. In a match
   * the owner of a new password has lost the line like anybody else, and their seat is kept as long.
   */
  disconnectUser(userId: string, why: SessionsEnd): void {
    const players = this.sessions.playersOf(userId);
    for (const ctx of [...this.contexts.values()]) {
      if (ctx.state === "connected" && ctx.identity?.userId === userId) {
        ctx.conn.send(SESSIONS_ENDED[why]);
        this.teardown(ctx, {
          closeSocket: true,
          code: GATEWAY_CLOSE.sessionRejected,
          reason: why,
          suppressDisconnectedIdentity: why !== "passwordReset"
        });
      } else if (ctx.greeting !== undefined) {
        ctx.endedMeanwhile.set(userId, why);
      }
    }
    this.router.onAccountEnded(this, players, why === "deleted");
  }

  /**
   * Klusi pārstartē lietotāja aktīvās WS sesijas pēc username maiņas (rename ceļš).
   * `displayId`/publiskais profils tiek uzstādīts TIKAI HELLO laikā (`completeHello`),
   * tāpēc dzīva sesija citādi paturētu VECO vārdu — un atbrīvoto vārdu tikmēr var
   * paņemt cits konts (divi vienādi redzami vārdi). In-place keša maiņa nav droša:
   * klients savu sēdvietu/hostu nosaka ar `seat.displayId === selfDisplayId`, un
   * selfDisplayId nāk no vecā WELCOME. Tāpēc: kluss close ar `profileRefresh` (4005)
   * — klients auto-reconnectējas, jaunais HELLO/WELCOME atsvaidzina visu konsekventi.
   * BEZ `FORBIDDEN` eventa (nav soda signāls); `suppressDisconnectedIdentity` kā
   * `closeRemoteSupersededPlayer` — bez PLAYER_DISCONNECT/forfeit blakusefektiem.
   * Kā `disconnectUser`, sniedzas tikai pār ŠĪS instances sesijām (pieņemtais
   * viena-instances ierobežojums; sk. index.ts wiring).
   */
  refreshUserSessions(userId: string): void {
    this.closeQuietly((identity) => identity.userId === userId, GATEWAY_CLOSE.profileRefresh, "profile updated");
  }

  /**
   * Reads what the account wears and shows it wherever the account has a seat, without
   * closing a connection. Called at sign-in, which does not wait for it, and after every
   * change. Only the read that started last counts, so an older one that ends later
   * cannot bring an old look back. Never rejects.
   */
  async refreshLoadout(userId: string): Promise<void> {
    if (this.resolveLoadout === undefined) {
      return;
    }
    const read = Symbol();
    this.loadoutReads.set(userId, read);
    try {
      const loadout = await this.resolveLoadout(userId);
      if (this.loadoutReads.get(userId) === read) {
        const changed = this.sessions.updateLoadoutForUser(userId, loadout);
        this.router.onProfilesChanged(this, changed);
        this.tellExtensions(changed);
      }
    } catch (error) {
      console.error("[gateway] failed to refresh a player's look:", error);
    } finally {
      if (this.loadoutReads.get(userId) === read) {
        this.loadoutReads.delete(userId);
      }
    }
  }

  /** Each extension hears of every connection it holds of these players. */
  private tellExtensions(playerIds: readonly string[]): void {
    for (const ctx of [...this.contexts.values()]) {
      if (ctx.identity === undefined || !playerIds.includes(ctx.identity.playerId)) {
        continue;
      }
      for (const { extension, link } of ctx.handovers) {
        // What one extension sends can close the connection; the rest have then heard it go.
        if (ctx.state === "connected") {
          extension.profileChanged?.(link);
        }
      }
    }
  }

  /** The one place where a player comes online: what begins here, `teardown` ends. */
  private completeHello(
    ctx: ConnectionContext,
    session: OpenResult,
    auth: ResolvedAuthInfo | undefined
  ): void {
    // Savienojums varēja aizvērties, kamēr HELLO gaidīja atbildi: neturpinām handshake uz mirušu socketu.
    if (ctx.state !== "connected") {
      return;
    }

    if (!session.ok) {
      const { told, code, why } = NOT_OPENED[session.reason];
      ctx.conn.send(told);
      this.teardown(ctx, { closeSocket: true, code, reason: why });
      return;
    }

    const active = this.contexts.get(this.sessions.activeConnection(session.playerId) ?? "");
    if (active !== undefined && active.nth > ctx.nth) {
      // Its answer took so long that the player has come over a newer one, which stays.
      this.teardown(ctx, { closeSocket: true, code: GATEWAY_CLOSE.superseded, reason: "superseded by a newer connection" });
      return;
    }

    const bound = this.sessions.bind(ctx.conn.id, session);
    // Ielogotam: pārrakstām publisko displayId ar username un piesaistām userId
    // (citi spēlētāji redz lietotājvārdu; statistika attiecināma — Fāze 3).
    // Anonīmam viss paliek kā šodien (displayId = `#?????`).
    const identity: SessionIdentity = auth
      ? { ...bound.identity, displayId: auth.username, userId: auth.userId, publicKey: auth.publicKey }
      : bound.identity;
    ctx.identity = identity;
    // Fāze 4: kešo publisko profilu (username/avatar/tituls) seat attēlošanai citiem;
    // pārdzīvo atvienojumu līdz `release` (atvienota spēlētāja sēdvieta saglabā profilu).
    if (auth) {
      // Piesaista userId sesijas identitātei (`byConnection`), lai `getUserId` strādā —
      // to lasa statistikas attiecināšana (match-start) UN seat ranga badge (Leaderboard).
      // Citādi userId paliktu tikai uz `ctx.identity`, un `getUserId` atgrieztu undefined.
      this.sessions.attachUserId(identity.connectionId, auth.userId);
      this.sessions.setPublicProfile(identity.playerId, auth.userId, {
        publicKey: auth.publicKey,
        username: auth.username,
        avatar: auth.avatar,
        title: auth.title
      });
      void this.refreshLoadout(auth.userId);
    } else {
      // Signed out in the same browser: the guest must not be shown as that account.
      this.sessions.clearPublicProfile(identity.playerId);
    }
    ctx.conn.send({
      type: "WELCOME",
      sessionId: identity.sessionId,
      playerId: identity.playerId,
      displayId: identity.displayId,
      reconnectToken: identity.reconnectToken,
      serverNow: this.clock(),
      ...(auth
        ? {
            userId: auth.userId,
            username: auth.username,
            avatar: auth.avatar,
            isRegistered: true,
            ...(auth.goldBalance !== undefined ? { goldBalance: auth.goldBalance } : {})
          }
        : {})
    });
    // Jauns lobby dalībnieks: čata vēsture + onlineCount push pārējiem.
    if (session.isReconnect || bound.replacedConnectionId !== undefined) {
      this.publishFanout({ kind: "supersede", playerId: identity.playerId });
    }
    this.handleRouterResult(
      ctx.conn,
      this.router.onConnected({ identity, conn: ctx.conn, hub: this, serverNow: this.clock() })
    );

    // Before the client's older connection goes: the extension never sees the client gone in between.
    this.handOver(ctx, identity);

    // Viens aktīvs socket: aizveram veco savienojumu, ja šis clientId jau bija tiešsaistē.
    if (bound.replacedConnectionId !== undefined) {
      const replaced = this.contexts.get(bound.replacedConnectionId);
      if (replaced) {
        this.teardown(replaced, {
          closeSocket: true,
          code: GATEWAY_CLOSE.superseded,
          reason: "superseded by a newer connection"
        });
      }
    }
  }

  /**
   * Hands a connection to each extension whose capability it named, in the
   * order they were attached. A link sends raw frames, so a transport that
   * cannot is left out. An extension that closes the connection as it is
   * handed over (a send over its limit) ends the hand over: the extensions
   * after it are never told of a connection already gone.
   */
  private handOver(ctx: ConnectionContext, identity: SessionIdentity): void {
    const sendSerialized = ctx.conn.sendSerialized?.bind(ctx.conn);
    if (sendSerialized === undefined) {
      return;
    }
    for (const extension of this.extensions) {
      if (ctx.state === "connected" && ctx.capabilities.includes(extension.capability)) {
        this.handOverTo(ctx, identity, extension, sendSerialized);
      }
    }
  }

  private handOverTo(
    ctx: ConnectionContext,
    identity: SessionIdentity,
    extension: GatewayExtension,
    sendSerialized: (payload: string) => void
  ): void {
    const link: ExtensionLink = {
      connectionId: ctx.conn.id,
      clientId: identity.playerId,
      userId: identity.userId,
      publicKey: identity.publicKey,
      displayId: identity.displayId,
      capabilities: ctx.capabilities,
      send: (payload) => {
        if (ctx.state !== "connected") {
          return;
        }
        if ((ctx.conn.bufferedAmount?.() ?? 0) > extension.maxBufferedBytes) {
          this.teardown(ctx, { closeSocket: true, code: GATEWAY_CLOSE.resync, reason: "resync" });
          return;
        }
        sendSerialized(payload);
      }
    };
    ctx.handovers.push({ extension, link });
    extension.connected(link);
  }

  private handleRouterResult(conn: GatewayConnection, result: void | Promise<void>): void {
    if (!isPromiseLike(result)) {
      return;
    }
    void result.catch((error: unknown) => {
      console.error("[gateway] router failed:", error);
      conn.send(errorEvent("INTERNAL_ERROR", "Server failed to handle the message."));
    });
  }

  private handleLifecycleResult(result: void | Promise<void>): void {
    if (!isPromiseLike(result)) {
      return;
    }
    void result.catch((error: unknown) => {
      console.error("[gateway] lifecycle router hook failed:", error);
    });
  }
}

type ParseResult =
  | { readonly ok: true; readonly message: ClientMessage }
  | { readonly ok: false };

/** The frame as JSON. A frame that is not JSON is `undefined`, which JSON never parses to and no message is. */
function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function safeParse(json: unknown): ParseResult {
  const result = parseClientMessage(json);
  return result.success ? { ok: true, message: result.message } : { ok: false };
}

/** Why the account's sessions have ended since the HELLO, or since this was last asked; `undefined` if they have not. */
function endOf({ endedMeanwhile }: ConnectionContext, account: ResolvedAuthInfo | undefined): SessionsEnd | undefined {
  if (account === undefined) return undefined;
  const why = endedMeanwhile.get(account.userId);
  endedMeanwhile.delete(account.userId);
  return why;
}

/**
 * Why the extension cannot join those attached, or `undefined` if it can. A
 * frame goes to the one extension whose prefix its `type` starts with, so no
 * prefix may be empty or a start of another; a capability names one extension.
 */
function whyRefused(attached: readonly GatewayExtension[], candidate: GatewayExtension): string | undefined {
  if (candidate.messagePrefix === "") {
    return `${candidate.capability} has no message prefix`;
  }
  for (const other of attached) {
    if (other.capability === candidate.capability) {
      return `the capability ${candidate.capability} is already attached`;
    }
    if (other.messagePrefix.startsWith(candidate.messagePrefix) || candidate.messagePrefix.startsWith(other.messagePrefix)) {
      return `the prefix "${candidate.messagePrefix}" overlaps "${other.messagePrefix}" of ${other.capability}`;
    }
  }
  return undefined;
}

/** Whether a parsed frame is the extension's to read: an object whose `type` starts with its prefix. */
function isFrameOf(extension: GatewayExtension, json: unknown): boolean {
  const type = typeof json === "object" && json !== null ? (json as { readonly type?: unknown }).type : undefined;
  return typeof type === "string" && type.startsWith(extension.messagePrefix);
}

function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
  return typeof (value as { readonly then?: unknown } | undefined)?.then === "function";
}
