import process from "node:process";

import { PROTOCOL_VERSION, type ClientMessage, type league, type ServerEvent, type social } from "@domino-poker/shared";
import { WebSocket } from "ws";

export type Frame = ServerEvent | social.ServerMessage | league.ServerMessage;

/** The server a load test talks to, and who somebody is there. */
export interface Who {
  /** `http://host:port` */
  readonly server: string;
  readonly token: string;
  /** Where they come from: the server is told as by the proxy before it, and counts by it. */
  readonly address: string;
  /** What the page can hear beside the rooms, by the names `HELLO` has for it. */
  readonly capabilities?: readonly string[];
}

/** Whoever waits longer than this waits for something that hangs: no computer is so slow. */
export const HANGS_MS = 60_000;

let wires = 0;

/** One connection of an account, to the tables or to the social line, as a page holds it. */
export class Wire {
  messages = 0;
  bytes = 0;
  /** Set once it has ended; the code is the server's, or 1006 when nobody said goodbye. */
  closed: number | undefined;
  private readonly socket: WebSocket;
  private readonly pings: ReturnType<typeof setInterval>;
  private readonly waiting = new Map<Frame["type"], (frame: Frame) => void>();

  constructor(
    { server, token, address, capabilities }: Who,
    private readonly path: string,
    pingMs: number,
    private readonly onFrame: (frame: Frame) => void
  ) {
    const clientId = `load-${process.pid}-${(wires += 1)}`;
    this.socket = new WebSocket(server.replace("http", "ws") + path, { headers: { "x-forwarded-for": address } });
    this.socket.on("open", () => this.say({ type: "HELLO", protocolVersion: PROTOCOL_VERSION, clientBuild: "load-test", clientId, authToken: token, ...(capabilities === undefined ? {} : { capabilities: [...capabilities] }) }));
    this.socket.on("message", (raw: Buffer) => this.take(raw));
    // What went wrong is told by the end that follows.
    this.socket.on("error", () => undefined);
    this.socket.on("close", (code) => {
      this.closed = code;
      clearInterval(this.pings);
    });
    this.pings = setInterval(() => this.say({ type: "PING", clientTime: Date.now() }), pingMs);
  }

  say(message: ClientMessage | league.ClientMessage): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  /** The next message of this type that comes from now on. */
  next<Type extends Frame["type"]>(type: Type): Promise<Extract<Frame, { type: Type }>> {
    return new Promise((resolve, reject) => {
      const hangs = setTimeout(() => reject(new Error(`${this.path}: no ${type} came in ${HANGS_MS / 1_000} s; the line is ${this.closed === undefined ? "open" : `closed with ${this.closed}`}`)), HANGS_MS);
      this.waiting.set(type, (frame) => {
        clearTimeout(hangs);
        resolve(frame as Extract<Frame, { type: Type }>);
      });
    });
  }

  /** Cut, as when the network is gone: nobody says goodbye. */
  cut(): void {
    this.socket.terminate();
  }

  private take(raw: Buffer): void {
    this.messages += 1;
    this.bytes += raw.length;
    const frame = JSON.parse(raw.toString("utf8")) as Frame;
    this.onFrame(frame);
    const resolve = this.waiting.get(frame.type);
    this.waiting.delete(frame.type);
    resolve?.(frame);
  }
}
