import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";

import { WebSocketServer } from "ws";
import type { RawData, WebSocket } from "ws";

import { clientIp } from "../http/httpUtils.js";
import type { GatewayConnection } from "./GatewayConnection.js";
import { errorEvent } from "./gatewayEvents.js";
import type { WebSocketGateway } from "./WebSocketGateway.js";
import { createRefusedOriginLog, isUpgradeOriginAllowed, type OriginAllowList } from "./wsOrigin.js";

/** What the transport needs of whoever stands behind a path. */
export interface SocketEndpoint {
  open(conn: GatewayConnection): void;
  message(conn: GatewayConnection, raw: string): void;
  /** Can come twice for one connection: after an error, and as the socket closes. */
  close(conn: GatewayConnection): void;
}

export interface SocketPath {
  readonly endpoint: SocketEndpoint;
  /**
   * Vienlaicīgo savienojumu griesti no vienas adreses (viens skripts nevar atvērt
   * tūkstošiem socketu). Loopback netiek ierobežots: tur īstā klienta adrese nav zināma
   * (lokāla izstrāde vai proxy bez `trustProxy`), un limits citādi nogrieztu visus
   * spēlētājus uzreiz.
   */
  readonly maxConnectionsPerIp: number;
  readonly sweeps?: readonly Sweep[];
}

/** What an endpoint needs done again and again; it ends with the sockets. */
export interface Sweep {
  readonly everyMs: number;
  run(): void;
}

/**
 * A household or an office behind one address needs 20 at the tables. The social line is
 * open on every page of everybody signed in, and is counted apart: a school full of open
 * lobbies must not cost anybody a place at a table.
 */
export const MAX_CONNECTIONS_PER_IP = { games: 20, social: 60 } as const;

/** What holds for every path. */
export interface SocketOptions {
  /**
   * IP-bana pārbaude (Fāze 3.1, D1(c/d)): ja dots, banots IP tiek noraidīts pie `upgrade`
   * (`socket.destroy`) PIRMS socket pieņemšanas — bez gateway izmaksām. `trustProxy` nosaka,
   * vai ticēt `X-Forwarded-For` (tā pati drošības robeža kā login). DB kļūme → fail-open
   * (atļauj; user-ban handshake + login pārbaudes joprojām piemērojas).
   */
  readonly isIpBanned?: (ip: string) => Promise<boolean>;
  readonly trustProxy?: boolean;
  /**
   * Cross-site WebSocket hijacking guard: if given, an upgrade whose `Origin` header is
   * present but not on the list gets HTTP 403 before the gateway or any limit sees it.
   * No `Origin` header (non-browser client) is allowed. See `wsOrigin.ts`.
   */
  readonly allowedOrigins?: OriginAllowList;
  /** Where refusals are written (default: rate-limited `console.warn`). */
  readonly logRefusedOrigin?: (origin: string) => void;
}

function isLoopback(ip: string): boolean {
  return ip === "::1" || ip.startsWith("127.");
}

/**
 * Maksimālais ienākošā WS kadra izmērs baitos (F4). Visi derīgie klienta→serveris
 * ziņojumi ir mazi (id ≤128, čats ≤1000 zīmes); 16 KiB dod rezervi, bet bloķē
 * vairāku megabaitu kadrus pirms `decode`/`JSON.parse`, mazinot DoS virsmu.
 * Pārsniegumu `ws` aizver ar kodu 1009 un raida `close`/`error` (apstrādāts zemāk).
 */
const MAX_WS_PAYLOAD_BYTES = 16 * 1024;

/**
 * Rezervē vietu adresei sinhroni (pirms async bana pārbaudes, lai vienlaicīgi upgrade
 * nevarētu visi paspēt garām limitam) un atbrīvo to, kad TCP socket aizveras —
 * vienalga, vai pēc spēles, vai pēc neizdevušās upgrade.
 */
function limitPerIp(maxConnections: number): (ip: string, socket: Duplex) => boolean {
  const connectionsByIp = new Map<string, number>();
  return (ip, socket) => {
    if (isLoopback(ip)) {
      return true;
    }
    const open = connectionsByIp.get(ip) ?? 0;
    if (open >= maxConnections) {
      return false;
    }
    connectionsByIp.set(ip, open + 1);
    socket.once("close", () => {
      const remaining = (connectionsByIp.get(ip) ?? 1) - 1;
      if (remaining <= 0) {
        connectionsByIp.delete(ip);
      } else {
        connectionsByIp.set(ip, remaining);
      }
    });
    return true;
  };
}

/** The path a client asks for; empty, which is nobody's path, when the address cannot be read. */
function pathnameOf(request: IncomingMessage): string {
  return URL.parse(request.url ?? "/", "http://localhost")?.pathname ?? "";
}

/** IP-bans (D1(c/d)): noraida banotu IP pirms socket pieņemšanas. DB kļūme → fail-open. */
function unlessBanned(ip: string, isIpBanned: (ip: string) => Promise<boolean>, socket: Duplex, accept: () => void): void {
  void isIpBanned(ip)
    .then((banned) => {
      if (banned) {
        socket.destroy();
      } else {
        accept();
      }
    })
    .catch((error: unknown) => {
      console.error("[gateway] IP ban check failed (allowing connection):", error);
      accept();
    });
}

/**
 * Decision B: WebSocket dzīvo uz tā paša HTTP servera (un porta) caur `upgrade`
 * notikumu — palaidējam (`start-domino-poker.bat`) pietiek ar vienu portu 4000.
 *
 * Šis ir plāns I/O slānis: tas pārvērš `ws` socketu par `GatewayConnection` un
 * pārsūta atver/ziņojums/aizver notikumus uz transporta-agnostisko galapunktu.
 * Visa protokola loģika paliek tur (`WebSocketGateway`).
 *
 * Called once for a server, with all its paths: a path that is not among them is cut, so a
 * second call would cut the sockets of the first.
 */
export function attachSockets(
  httpServer: Server,
  paths: ReadonlyMap<string, SocketPath>,
  options: SocketOptions = {}
): WebSocketServer {
  const isIpBanned = options.isIpBanned;
  const trustProxy = options.trustProxy ?? false;
  const allowedOrigins = options.allowedOrigins;
  const logRefusedOrigin =
    options.logRefusedOrigin ?? createRefusedOriginLog((line) => console.warn(line), Date.now);
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD_BYTES });
  const served = new Map(
    [...paths].map(([path, { endpoint, maxConnectionsPerIp }]) => [path, { endpoint, reserveSlot: limitPerIp(maxConnectionsPerIp) }])
  );

  httpServer.on("upgrade", (request, socket, head) => {
    const path = served.get(pathnameOf(request));
    if (path === undefined) {
      socket.destroy();
      return;
    }
    const origin = request.headers.origin;
    if (allowedOrigins !== undefined && !isUpgradeOriginAllowed(origin, allowedOrigins)) {
      logRefusedOrigin(origin ?? "");
      // Same shape as `ws`'s own handshake refusal: answer, then destroy once written.
      socket.once("finish", () => socket.destroy());
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return;
    }
    const ip = clientIp(request, trustProxy);
    if (!path.reserveSlot(ip, socket)) {
      socket.destroy();
      return;
    }
    const accept = (): void => wss.handleUpgrade(request, socket, head, (ws) => connectTo(path.endpoint, ws, isLoopback(ip) ? undefined : ip));
    if (isIpBanned === undefined) {
      accept();
      return;
    }
    unlessBanned(ip, isIpBanned, socket, accept);
  });

  startSweeps([...paths.values()].flatMap(({ sweeps = [] }) => sweeps), wss);
  return wss;
}

function startSweeps(sweeps: readonly Sweep[], wss: WebSocketServer): void {
  for (const { everyMs, run } of sweeps) {
    // `unref` ļauj procesam beigties, ja tikai šis timeris paliek aktīvs.
    const timer = setInterval(run, everyMs).unref();
    wss.on("close", () => clearInterval(timer));
  }
}

/** Tells the endpoint everything that happens on one socket. */
function connectTo(endpoint: SocketEndpoint, ws: WebSocket, address: string | undefined): void {
  const conn = createConnection(ws, address);
  endpoint.open(conn);
  // Viena kadra apstrādes kļūda nedrīkst nogāzt procesu (un līdz ar to visas
  // atmiņā dzīvojošās istabas): to noķer šeit, pie transporta robežas.
  ws.on("message", (data: RawData) => {
    try {
      endpoint.message(conn, decode(data));
    } catch (error) {
      console.error(`[gateway] message handler failed for ${conn.id}:`, error);
      conn.send(errorEvent("INTERNAL_ERROR", "The server could not process this message."));
    }
  });
  ws.on("close", () => endpoint.close(conn));
  ws.on("error", () => endpoint.close(conn));
}

/** The games as they stand behind `/ws`. */
export function gameSockets(
  gateway: WebSocketGateway,
  maxConnectionsPerIp: number = MAX_CONNECTIONS_PER_IP.games
): SocketPath {
  return {
    endpoint: gateway,
    maxConnectionsPerIp,
    sweeps: [
      // Periodiska heartbeat izslaukšana (6.8).
      { everyMs: gateway.getPingIntervalMs(), run: () => gateway.sweepHeartbeats() },
      // Periodiska istabu TTL izslaukšana: istabas, kurām beidzies laiks, tiek
      // iznīcinātas un noņemtas no lobby (citādi tukša istaba paliek sarakstā mūžīgi).
      { everyMs: gateway.getRoomSweepIntervalMs(), run: () => gateway.sweepExpiredRooms() }
    ]
  };
}

export interface AttachOptions extends SocketOptions {
  readonly maxConnectionsPerIp?: number;
}

/** A server with the games' socket alone. */
export function attachWebSocketGateway(
  httpServer: Server,
  gateway: WebSocketGateway,
  { maxConnectionsPerIp, ...options }: AttachOptions = {}
): WebSocketServer {
  return attachSockets(httpServer, new Map([["/ws", gameSockets(gateway, maxConnectionsPerIp)]]), options);
}

/**
 * After `gateway.closeAll`: resolves when every socket has closed. A client that
 * does not answer the close within `limitMs` (a phone asleep) is cut off; it has
 * been sent the code. Ends the transport's own timers.
 */
export async function drainWebSockets(wss: WebSocketServer, limitMs: number): Promise<void> {
  const open = [...wss.clients];
  const cutOff = setTimeout(() => open.forEach((socket) => socket.terminate()), limitMs);
  await Promise.all(open.map((socket) => new Promise((resolve) => (socket.readyState === socket.CLOSED ? resolve(undefined) : socket.once("close", resolve)))));
  clearTimeout(cutOff);
  wss.close();
}

let connectionCounter = 0;

function createConnection(ws: WebSocket, address: string | undefined): GatewayConnection {
  connectionCounter += 1;
  const id = `conn-${connectionCounter}-${globalThis.crypto.randomUUID()}`;
  return {
    id,
    address,
    send(event): void {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(event));
      }
    },
    sendSerialized(payload): void {
      if (ws.readyState === ws.OPEN) {
        ws.send(payload);
      }
    },
    close(code, reason): void {
      ws.close(code, reason);
    },
    bufferedAmount(): number {
      return ws.bufferedAmount;
    }
  };
}

function decode(data: RawData): string {
  if (Buffer.isBuffer(data)) {
    return data.toString("utf8");
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString("utf8");
  }
  return Buffer.from(data).toString("utf8");
}
