import type { IncomingMessage, Server } from "node:http";

import { WebSocketServer } from "ws";
import type { RawData, WebSocket } from "ws";

import { clientIp } from "../http/httpUtils.js";
import type { GatewayConnection } from "./GatewayConnection.js";
import { errorEvent } from "./gatewayEvents.js";
import type { WebSocketGateway } from "./WebSocketGateway.js";
import { createRefusedOriginLog, isUpgradeOriginAllowed, type OriginAllowList } from "./wsOrigin.js";

export interface AttachOptions {
  /** WebSocket ceļš uz HTTP servera (noklusējums `/ws`). */
  readonly path?: string;
  /**
   * IP-bana pārbaude (Fāze 3.1, D1(c/d)): ja dots, banots IP tiek noraidīts pie `upgrade`
   * (`socket.destroy`) PIRMS socket pieņemšanas — bez gateway izmaksām. `trustProxy` nosaka,
   * vai ticēt `X-Forwarded-For` (tā pati drošības robeža kā login). DB kļūme → fail-open
   * (atļauj; user-ban handshake + login pārbaudes joprojām piemērojas).
   */
  readonly isIpBanned?: (ip: string) => Promise<boolean>;
  readonly trustProxy?: boolean;
  /**
   * Vienlaicīgo savienojumu griesti no vienas adreses (noklusējums 20 — pietiek mājsaimniecībai
   * vai birojam aiz viena NAT, bet viens skripts nevar atvērt tūkstošiem socketu). Loopback
   * netiek ierobežots: tur īstā klienta adrese nav zināma (lokāla izstrāde vai proxy bez
   * `trustProxy`), un limits citādi nogrieztu visus spēlētājus uzreiz.
   */
  readonly maxConnectionsPerIp?: number;
  /**
   * Cross-site WebSocket hijacking guard: if given, an upgrade whose `Origin` header is
   * present but not on the list gets HTTP 403 before the gateway or any limit sees it.
   * No `Origin` header (non-browser client) is allowed. See `wsOrigin.ts`.
   */
  readonly allowedOrigins?: OriginAllowList;
  /** Where refusals are written (default: rate-limited `console.warn`). */
  readonly logRefusedOrigin?: (origin: string) => void;
}

const DEFAULT_MAX_CONNECTIONS_PER_IP = 20;

function isLoopback(ip: string): boolean {
  return ip === "::1" || ip.startsWith("127.") || ip.startsWith("::ffff:127.");
}

/**
 * Maksimālais ienākošā WS kadra izmērs baitos (F4). Visi derīgie klienta→serveris
 * ziņojumi ir mazi (id ≤128, čats ≤1000 zīmes); 16 KiB dod rezervi, bet bloķē
 * vairāku megabaitu kadrus pirms `decode`/`JSON.parse`, mazinot DoS virsmu.
 * Pārsniegumu `ws` aizver ar kodu 1009 un raida `close`/`error` (apstrādāts zemāk).
 */
const MAX_WS_PAYLOAD_BYTES = 16 * 1024;

/**
 * Decision B: WebSocket dzīvo uz tā paša HTTP servera (un porta) caur `upgrade`
 * notikumu — palaidējam (`start-domino-poker.bat`) pietiek ar vienu portu 4000.
 *
 * Šis ir plāns I/O slānis: tas pārvērš `ws` socketu par `GatewayConnection` un
 * pārsūta atver/ziņojums/aizver notikumus uz transporta-agnostisko gateway.
 * Visa protokola loģika paliek `WebSocketGateway`.
 */
export function attachWebSocketGateway(
  httpServer: Server,
  gateway: WebSocketGateway,
  options: AttachOptions = {}
): WebSocketServer {
  const path = options.path ?? "/ws";
  const isIpBanned = options.isIpBanned;
  const trustProxy = options.trustProxy ?? false;
  const maxConnectionsPerIp = options.maxConnectionsPerIp ?? DEFAULT_MAX_CONNECTIONS_PER_IP;
  const connectionsByIp = new Map<string, number>();
  const allowedOrigins = options.allowedOrigins;
  const logRefusedOrigin =
    options.logRefusedOrigin ?? createRefusedOriginLog((line) => console.warn(line), Date.now);
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD_BYTES });

  /**
   * Rezervē vietu adresei sinhroni (pirms async bana pārbaudes, lai vienlaicīgi upgrade
   * nevarētu visi paspēt garām limitam) un atbrīvo to, kad TCP socket aizveras —
   * vienalga, vai pēc spēles, vai pēc neizdevušās upgrade.
   */
  const reserveSlot = (ip: string, socket: { once(event: "close", fn: () => void): unknown }): boolean => {
    if (isLoopback(ip)) {
      return true;
    }
    const open = connectionsByIp.get(ip) ?? 0;
    if (open >= maxConnectionsPerIp) {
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

  httpServer.on("upgrade", (request, socket, head) => {
    let pathname: string;
    try {
      pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== path) {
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
    if (!reserveSlot(ip, socket)) {
      socket.destroy();
      return;
    }
    const accept = (): void => {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request);
      });
    };
    if (isIpBanned === undefined) {
      accept();
      return;
    }
    // IP-bans (D1(c/d)): noraida banotu IP pirms socket pieņemšanas. DB kļūme → fail-open.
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
  });

  wss.on("connection", (ws: WebSocket, _request: IncomingMessage) => {
    const conn = createConnection(ws);
    gateway.open(conn);
    // Viena kadra apstrādes kļūda nedrīkst nogāzt procesu (un līdz ar to visas
    // atmiņā dzīvojošās istabas): to noķer šeit, pie transporta robežas.
    ws.on("message", (data: RawData) => {
      try {
        gateway.message(conn, decode(data));
      } catch (error) {
        console.error(`[gateway] message handler failed for ${conn.id}:`, error);
        conn.send(errorEvent("INTERNAL_ERROR", "The server could not process this message."));
      }
    });
    ws.on("close", () => gateway.close(conn));
    ws.on("error", () => gateway.close(conn));
  });

  // Periodiska heartbeat izslaukšana (6.8). `unref` ļauj procesam beigties, ja
  // tikai šis timeris paliek aktīvs; tīrām pie wss aizvēršanas.
  const heartbeat = setInterval(() => gateway.sweepHeartbeats(), gateway.getPingIntervalMs());
  heartbeat.unref?.();
  wss.on("close", () => clearInterval(heartbeat));

  // Periodiska istabu TTL izslaukšana: istabas, kurām beidzies laiks, tiek
  // iznīcinātas un noņemtas no lobby (citādi tukša istaba paliek sarakstā mūžīgi).
  const roomSweep = setInterval(() => gateway.sweepExpiredRooms(), gateway.getRoomSweepIntervalMs());
  roomSweep.unref?.();
  wss.on("close", () => clearInterval(roomSweep));

  return wss;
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

function createConnection(ws: WebSocket): GatewayConnection {
  connectionCounter += 1;
  const id = `conn-${connectionCounter}-${globalThis.crypto.randomUUID()}`;
  return {
    id,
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
