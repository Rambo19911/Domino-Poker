import type { cup } from "@domino-poker/shared";

import type { LinkState, SharedConnection } from "../../live/sharedConnection";

import { parseCupFrame, type CupFrame } from "./frames";
import { EMPTY_LIVE, keepOnly, receive, versions, type LiveState } from "./liveState";

/**
 * The cup's side of the app's one connection: which topics it follows, what
 * it holds of them, the lists it asks for, and the frames of the tables.
 *
 * - `follow(topics)` names the topics wanted from now on. They are asked for
 *   whenever the server welcomes a socket, with the versions held, so after a
 *   short drop only what was missed comes back.
 * - A delta that does not fit asks for its topic again: the topic is dropped
 *   from the subscription and added back, so the server sends it whole.
 * - `players` and `champions` ask for a list; the answer is promised.
 * - `table` is for slice 5d: the frames of the cup's tables, and a way to send
 *   to them.
 */
export interface CupLiveSnapshot {
  readonly link: LinkState;
  readonly state: LiveState;
}

export type ListAnswer<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: cup.LiveErrorCode | "offline" };

export interface PlayersQuery {
  readonly q?: string;
  readonly filter?: "all" | "in" | "out";
  readonly cursor?: string;
}

export interface PlayersPage {
  readonly rows: readonly cup.PlayerRow[];
  readonly next: string | null;
}

/** For slice 5d: the cup's tables on the same socket. */
export interface TableChannel {
  /** Every frame of a cup table, checked; returns the way to stop. */
  subscribe(listener: (message: cup.TableServerMessage) => void): () => void;
  /** False when it could not go: the socket is not open. */
  send(message: cup.TableClientMessage): boolean;
}

type Waiting = (frame: Extract<CupFrame, { kind: "players" | "champions" | "error" }> | null) => void;

/** How long a rate-limited subscription waits before it is sent again. */
const RESEND_MS = 1_000;

export interface CupLiveOptions {
  readonly now?: () => number;
  readonly setTimeoutFn?: (run: () => void, ms: number) => unknown;
}

export class CupLive {
  private readonly connection: SharedConnection;
  private readonly now: () => number;
  private readonly setTimeoutFn: (run: () => void, ms: number) => unknown;
  private topics: readonly cup.LiveTopic[] = [];
  private snapshot: CupLiveSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly tableListeners = new Set<(message: cup.TableServerMessage) => void>();
  private readonly waiting = new Map<string, Waiting>();
  private requestSeq = 0;
  private resendPlanned = false;

  readonly table: TableChannel = {
    subscribe: (listener) => {
      this.tableListeners.add(listener);
      return () => {
        this.tableListeners.delete(listener);
      };
    },
    send: (message) => this.connection.sendCup(message)
  };

  constructor(connection: SharedConnection, options: CupLiveOptions = {}) {
    this.connection = connection;
    this.now = options.now ?? Date.now;
    this.setTimeoutFn = options.setTimeoutFn ?? ((run, ms) => setTimeout(run, ms));
    this.snapshot = { link: connection.link(), state: EMPTY_LIVE };
    connection.onLink((link) => this.onLink(link));
    connection.onCupFrame((json) => this.onFrame(json));
  }

  getSnapshot = (): CupLiveSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The topics wanted from now on. The same list again sends nothing. */
  follow(topics: readonly cup.LiveTopic[]): void {
    if (sameTopics(topics, this.topics)) return;
    this.topics = [...topics];
    this.update({ state: keepOnly(this.snapshot.state, topics) });
    this.sendSubscription(this.topics);
  }

  /** Forgets the account's own topic: the connection speaks for someone else now. */
  forgetMe(): void {
    if (this.snapshot.state.me !== null || this.snapshot.state.guest) {
      this.update({ state: { ...this.snapshot.state, me: null, guest: false } });
    }
  }

  players(query: PlayersQuery): Promise<ListAnswer<PlayersPage>> {
    return this.ask({ type: "CUP_PLAYERS", ...query }, (frame) =>
      frame.kind === "players" ? { ok: true, value: { rows: frame.rows, next: frame.next } } : null
    );
  }

  champions(): Promise<ListAnswer<cup.LiveChampionsList["rows"]>> {
    return this.ask({ type: "CUP_CHAMPIONS" }, (frame) => (frame.kind === "champions" ? { ok: true, value: frame.rows } : null));
  }

  private ask<T>(
    request: { readonly type: "CUP_PLAYERS"; readonly q?: string; readonly filter?: "all" | "in" | "out"; readonly cursor?: string } | { readonly type: "CUP_CHAMPIONS" },
    read: (frame: Extract<CupFrame, { kind: "players" | "champions" }>) => ListAnswer<T> | null
  ): Promise<ListAnswer<T>> {
    this.requestSeq += 1;
    const requestId = `cup-${this.requestSeq}`;
    return new Promise((resolve) => {
      if (!this.connection.sendCup({ ...request, requestId })) {
        resolve({ ok: false, code: "offline" });
        return;
      }
      this.waiting.set(requestId, (frame) => {
        if (frame === null) return resolve({ ok: false, code: "offline" });
        if (frame.kind === "error") return resolve({ ok: false, code: frame.code });
        resolve(read(frame) ?? { ok: false, code: "CUP_LIVE_BAD_REQUEST" });
      });
    });
  }

  private onLink(link: LinkState): void {
    this.update({ link });
    if (link === "open") {
      this.sendSubscription(this.topics);
    } else {
      // An answer on a socket that is gone never comes.
      const waiting = [...this.waiting.values()];
      this.waiting.clear();
      waiting.forEach((answer) => answer(null));
    }
  }

  private onFrame(json: unknown): void {
    const frame = parseCupFrame(json);
    if (frame === null) return;
    if (frame.kind === "table") {
      this.tableListeners.forEach((listener) => listener(frame.message));
      return;
    }
    if ((frame.kind === "players" || frame.kind === "champions" || frame.kind === "error") && frame.requestId !== null) {
      const answer = this.waiting.get(frame.requestId);
      this.waiting.delete(frame.requestId);
      answer?.(frame);
      return;
    }
    if (frame.kind === "error" && frame.code === "CUP_LIVE_RATE_LIMITED") {
      this.resendLater();
      return;
    }
    const { state, resync } = receive(this.snapshot.state, frame, this.now());
    if (state !== this.snapshot.state) this.update({ state });
    // A topic is held only while followed (`follow` lets go of the rest), so a resync is always of a followed one.
    if (resync !== null) {
      this.sendSubscription(this.topics.filter((topic) => topic !== resync));
      this.sendSubscription(this.topics, resync);
    }
  }

  /** `without`: a topic held at a version that is no use; it is asked for whole. Not sent while the link is down: `sendCup` refuses. */
  private sendSubscription(topics: readonly cup.LiveTopic[], without?: cup.LiveTopic): void {
    const have = versions(this.snapshot.state);
    if (without !== undefined) delete have[without];
    const held = Object.fromEntries(Object.entries(have).filter(([topic]) => (topics as readonly string[]).includes(topic)));
    this.connection.sendCup({
      type: "CUP_SUBSCRIBE",
      topics: [...topics],
      ...(Object.keys(held).length > 0 ? { have: held } : {})
    });
  }

  private resendLater(): void {
    if (this.resendPlanned) return;
    this.resendPlanned = true;
    this.setTimeoutFn(() => {
      this.resendPlanned = false;
      this.sendSubscription(this.topics);
    }, RESEND_MS);
  }

  private update(change: Partial<CupLiveSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }
}

function sameTopics(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((topic) => b.includes(topic));
}
