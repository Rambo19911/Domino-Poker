import type { classic, HintDeniedEvent, HintGrantedEvent, league, ReactionId } from "@domino-poker/shared";

import { initialClientView, type ClientView } from "../mp/clientView";
import type { CupClientFrame, MultiplayerClient } from "../mp/MultiplayerClient";
import type { ReactionNews } from "../reactions/news";

/**
 * A connection to the game server: one socket, shared by whatever needs it at the
 * moment. A tab has one for its games:
 *
 * - `game`: the multiplayer lobby and its tables, while that screen is shown.
 * - `cup`: the Weekly Cup, while its layer is open or its account is in play.
 * - `classic`: Classic Domino's rooms, while its lobby or a table of it is shown.
 * - `league`: the weekly league, while its player is at its table (`lib/league/`).
 *
 * and, while somebody is signed in, another one with `social` as its only holder
 * (`lib/social/`). Nothing that happens to that one reaches a game.
 *
 * The socket opens when the first holder takes it and closes when the last one
 * lets go. The game keeps the life it always had: when the game lets go while
 * the cup still holds the socket, the socket starts afresh, so the server sees
 * the game's session end and the next visit begins with a fresh view, as when
 * the game had a socket of its own. A new account starts it afresh as well.
 *
 * Every frame of the cup goes to the cup's listeners, every frame of Classic to
 * Classic's and every frame of the league to the league's; the game never sees one.
 */
export type ConnectionHolder = "game" | "cup" | "classic" | "league" | "social";

/**
 * What a holder needs to know of the socket.
 * - `idle`: nobody holds it.
 * - `connecting`: a new socket, not yet welcomed.
 * - `open`: welcomed by the server: frames can go out.
 * - `lost`: it was dropped, and it is being tried again.
 * - `stopped`: it is not tried again until asked (`retry`): another tab or
 *   device took the session over, the server speaks another protocol, or it
 *   closed the social line for good.
 */
export type LinkState = "idle" | "connecting" | "open" | "lost" | "stopped";

export interface ConnectionHooks {
  readonly onView: (view: ClientView) => void;
  readonly onCupFrame: (frame: unknown) => void;
  readonly onClassicFrame: (frame: unknown) => void;
  readonly onLeagueFrame: (frame: unknown) => void;
  readonly onSocialFrame: (frame: unknown) => void;
  readonly onHintResponse: (event: HintGrantedEvent | HintDeniedEvent) => void;
  readonly onReaction: (news: ReactionNews) => void;
  readonly onServerRestart: () => void;
}

/** Makes the game client of one session, signed in with `token` (or as a guest). */
export type ClientFactory = (hooks: ConnectionHooks, token: string | null) => MultiplayerClient;

type Listener<T> = (value: T) => void;

function linkOf(view: ClientView): LinkState {
  switch (view.connection) {
    case "connecting":
      return "connecting";
    case "connected":
      return "open";
    case "reconnecting":
      return "lost";
    case "error":
      return "stopped";
  }
}

export class SharedConnection {
  private readonly createClient: ClientFactory;
  private readonly holds = new Map<ConnectionHolder, number>();
  private client: MultiplayerClient | undefined;
  private token: string | null = null;
  private view: ClientView = initialClientView;
  private state: LinkState = "idle";
  /** Since somebody holds the connection: whether it was ever open, and whether it was lost since then. */
  private wasOpen = false;
  private isLost = false;
  private readonly viewListeners = new Set<Listener<ClientView>>();
  private readonly linkListeners = new Set<Listener<LinkState>>();
  private readonly frameListeners = new Set<Listener<unknown>>();
  private readonly classicListeners = new Set<Listener<unknown>>();
  private readonly leagueListeners = new Set<Listener<unknown>>();
  private readonly socialListeners = new Set<Listener<unknown>>();
  private readonly hintListeners = new Set<Listener<HintGrantedEvent | HintDeniedEvent>>();
  private readonly reactionListeners = new Set<Listener<ReactionNews>>();
  private readonly restartListeners = new Set<Listener<void>>();

  constructor(createClient: ClientFactory) {
    this.createClient = createClient;
  }

  /** Holds the connection open until the returned function is called. Calling it twice lets go once. */
  hold(holder: ConnectionHolder): () => void {
    this.holds.set(holder, (this.holds.get(holder) ?? 0) + 1);
    if (this.client === undefined) {
      this.start();
    }
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.release(holder);
    };
  }

  /** The account the connection speaks for. A change starts the socket afresh, if one is open. */
  setAuthToken(token: string | null): void {
    if (token === this.token) return;
    this.token = token;
    if (this.client !== undefined) {
      this.restart();
    }
  }

  /** While the socket is lost or stopped: try again now. */
  retry(): void {
    if (this.client !== undefined && (this.state === "lost" || this.state === "stopped")) {
      this.restart();
    }
  }

  link(): LinkState {
    return this.state;
  }

  /** A line that was open is lost and not back yet: what a player calls reconnecting. The first one still being opened is not. */
  isDropped = (): boolean => this.isLost;

  /** The game's client of the session, while there is one. */
  game(): MultiplayerClient | undefined {
    return this.client;
  }

  gameView(): ClientView {
    return this.view;
  }

  sendCup(frame: CupClientFrame): boolean {
    return this.client?.sendCup(frame) ?? false;
  }

  onGameView(listener: Listener<ClientView>): () => void {
    return subscribe(this.viewListeners, listener);
  }

  onLink(listener: Listener<LinkState>): () => void {
    return subscribe(this.linkListeners, listener);
  }

  onCupFrame(listener: Listener<unknown>): () => void {
    return subscribe(this.frameListeners, listener);
  }

  sendClassic(frame: classic.ClassicClientMessage): boolean {
    return this.client?.sendClassic(frame) ?? false;
  }

  onClassicFrame(listener: Listener<unknown>): () => void {
    return subscribe(this.classicListeners, listener);
  }

  sendLeague(frame: league.ClientMessage): boolean {
    return this.client?.sendLeague(frame) ?? false;
  }

  onLeagueFrame(listener: Listener<unknown>): () => void {
    return subscribe(this.leagueListeners, listener);
  }

  onSocialFrame(listener: Listener<unknown>): () => void {
    return subscribe(this.socialListeners, listener);
  }

  onHint(listener: Listener<HintGrantedEvent | HintDeniedEvent>): () => void {
    return subscribe(this.hintListeners, listener);
  }

  /** Reacts at the multiplayer table. False when it could not go. */
  sendReaction(id: ReactionId): boolean {
    return this.client?.sendReaction(id) ?? false;
  }

  /** The reactions at the multiplayer table; Classic's and the cup's come in their own frames. */
  onReaction(listener: Listener<ReactionNews>): () => void {
    return subscribe(this.reactionListeners, listener);
  }

  /** Told when the server closes the socket because it restarts for an update. */
  onServerRestart(listener: () => void): () => void {
    return subscribe(this.restartListeners, listener);
  }

  private release(holder: ConnectionHolder): void {
    const left = (this.holds.get(holder) ?? 0) - 1;
    if (left > 0) {
      this.holds.set(holder, left);
      return;
    }
    this.holds.delete(holder);
    if (this.holds.size === 0) {
      this.stop();
    } else if (holder === "game") {
      this.restart();
    }
  }

  private start(): void {
    const session: { client?: MultiplayerClient } = {};
    const own = <T>(act: (value: T) => void): ((value: T) => void) => this.whileCurrent(session, act);
    const client = this.createClient(
      {
        onView: own((view: ClientView) => this.setView(view)),
        onCupFrame: own((frame: unknown) => this.frameListeners.forEach((listener) => listener(frame))),
        onClassicFrame: own((frame: unknown) => this.classicListeners.forEach((listener) => listener(frame))),
        onLeagueFrame: own((frame: unknown) => this.leagueListeners.forEach((listener) => listener(frame))),
        onSocialFrame: own((frame: unknown) => this.socialListeners.forEach((listener) => listener(frame))),
        onHintResponse: own((event: HintGrantedEvent | HintDeniedEvent) => this.hintListeners.forEach((listener) => listener(event))),
        onReaction: own((news: ReactionNews) => this.reactionListeners.forEach((listener) => listener(news))),
        onServerRestart: own<void>(() => this.restartListeners.forEach((listener) => listener()))
      },
      this.token
    );
    session.client = client;
    this.client = client;
    this.setView(initialClientView);
    client.connect();
  }

  /** A hook of one socket's client: what it tells reaches no one once another client, or none, is the session's. */
  private whileCurrent<T>(session: { readonly client?: MultiplayerClient }, act: (value: T) => void): (value: T) => void {
    return (value) => {
      if (this.client === session.client) act(value);
    };
  }

  private stop(): void {
    const client = this.client;
    this.client = undefined;
    client?.close();
    this.setView(initialClientView);
    this.setLink("idle");
  }

  private restart(): void {
    const client = this.client;
    this.client = undefined;
    client?.close();
    this.start();
  }

  private setView(view: ClientView): void {
    this.view = view;
    this.viewListeners.forEach((listener) => listener(view));
    if (this.client !== undefined) {
      this.setLink(linkOf(view));
    }
  }

  private setLink(state: LinkState): void {
    if (state === this.state) return;
    this.state = state;
    if (state === "open" || state === "idle") {
      this.wasOpen = state === "open";
      this.isLost = false;
    } else if (state !== "connecting") {
      this.isLost = this.wasOpen;
    }
    this.linkListeners.forEach((listener) => listener(state));
  }
}

function subscribe<T>(listeners: Set<Listener<T>>, listener: Listener<T>): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
