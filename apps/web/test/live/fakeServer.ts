import type { ServerEvent } from "@domino-poker/shared";

import { SharedConnection } from "../../lib/live/sharedConnection";
import { MultiplayerClient, type ClientSocket, type ClientSocketHandlers } from "../../lib/mp/MultiplayerClient";

/** A socket the test plays the server of. */
export class FakeSocket implements ClientSocket {
  readonly sent: { readonly type: string; readonly [key: string]: unknown }[] = [];
  closed = false;

  constructor(readonly handlers: ClientSocketHandlers) {}

  send(data: string): void {
    this.sent.push(JSON.parse(data) as { readonly type: string });
  }

  close(): void {
    this.closed = true;
  }

  open(): void {
    this.handlers.onOpen();
  }

  emit(frame: ServerEvent | object): void {
    this.handlers.onMessage(JSON.stringify(frame));
  }

  welcome(): void {
    this.emit({ type: "WELCOME", sessionId: "s", playerId: "c", displayId: "#1", reconnectToken: "t", serverNow: 1 });
  }

  /** Opened and welcomed: what a healthy connection is a moment after it starts. */
  up(): FakeSocket {
    this.open();
    this.welcome();
    return this;
  }

  /** The frames of the cup this socket carried, in order. */
  cupSent(): { readonly type: string; readonly [key: string]: unknown }[] {
    return this.sent.filter((frame) => frame.type.startsWith("CUP_"));
  }

  /** The same of the league. */
  leagueSent(): { readonly type: string; readonly [key: string]: unknown }[] {
    return this.sent.filter((frame) => frame.type.startsWith("LEAGUE_"));
  }
}

/** The app's connection with real game clients over fake sockets; timers wait until the test runs them. */
export function fakeConnection() {
  const sockets: FakeSocket[] = [];
  const tokens: (string | null)[] = [];
  let timers: (() => void)[] = [];
  const connection = new SharedConnection((hooks, token) => {
    tokens.push(token);
    return new MultiplayerClient({
      url: "ws://test/ws",
      clientId: "client-A",
      clientBuild: "test",
      capabilities: ["cup1"],
      socketFactory: (_url, handlers) => {
        const socket = new FakeSocket(handlers);
        sockets.push(socket);
        return socket;
      },
      onView: hooks.onView,
      onCupFrame: hooks.onCupFrame,
      onClassicFrame: hooks.onClassicFrame,
      onLeagueFrame: hooks.onLeagueFrame,
      onSocialFrame: hooks.onSocialFrame,
      onHintResponse: hooks.onHintResponse,
      onReaction: hooks.onReaction,
      onServerRestart: hooks.onServerRestart,
      getAuthToken: () => token ?? undefined,
      setTimeoutFn: (run) => {
        timers.push(run);
        return timers.length as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimeoutFn: () => undefined,
      reconnectDelaysMs: [500],
      random: () => 0
    });
  });
  const runTimers = (): void => {
    const due = timers;
    timers = [];
    for (const run of due) run();
  };
  const last = (): FakeSocket => {
    const socket = sockets.at(-1);
    if (socket === undefined) throw new Error("no socket was opened");
    return socket;
  };
  return { connection, sockets, tokens, runTimers, last };
}
