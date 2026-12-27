import { vi } from "vitest";

type SocketEvent = { data?: string; code?: number };

/** The browser's socket, as far as the app's clients use it: what each one sent, and a way to play its server. */
export class StubSocket {
  static readonly OPEN = 1;
  /** Every socket the page has opened since `stubSockets`, in order. */
  static all: StubSocket[] = [];
  readonly sent: { readonly type: string; readonly [key: string]: unknown }[] = [];
  readyState = 0;
  private answersPings = false;
  private readonly listeners = new Map<string, ((event: SocketEvent) => void)[]>();

  constructor(readonly url: string) {
    StubSocket.all.push(this);
  }

  static get last(): StubSocket {
    const socket = StubSocket.all.at(-1);
    if (socket === undefined) throw new Error("no socket was opened");
    return socket;
  }

  addEventListener(type: string, listener: (event: SocketEvent) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  send(data: string): void {
    const frame = JSON.parse(data) as { readonly type: string; readonly clientTime?: number };
    this.sent.push(frame);
    if (this.answersPings && frame.type === "PING") this.emit({ type: "PONG", clientTime: frame.clientTime, serverNow: 1 });
  }

  close(): void {
    this.readyState = 3;
  }

  /** The page has let it go, or its server has. */
  get closed(): boolean {
    return this.readyState === 3;
  }

  fire(type: string, event: SocketEvent = {}): void {
    if (type === "open") this.readyState = StubSocket.OPEN;
    (this.listeners.get(type) ?? []).forEach((listener) => listener(event));
  }

  emit(frame: object): void {
    this.fire("message", { data: JSON.stringify(frame) });
  }

  /** Opened and welcomed; from now on its server answers each PING, or the page would take it for dead. */
  up(): StubSocket {
    this.answersPings = true;
    this.fire("open");
    this.emit({ type: "WELCOME", sessionId: "s", playerId: "p", displayId: "Marta", reconnectToken: "none", serverNow: 1 });
    return this;
  }

  /** Its server closes it. */
  end(code: number): void {
    this.readyState = 3;
    this.fire("close", { code });
  }
}

/** Puts the stand-in where the page finds the browser's socket, with none opened yet. */
export function stubSockets(): void {
  StubSocket.all = [];
  vi.stubGlobal("WebSocket", StubSocket);
}
