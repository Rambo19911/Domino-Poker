import {
  classic,
  cup,
  league,
  parseServerEvent,
  PROTOCOL_VERSION,
  social,
  update,
  type ClientMessage,
  type GiftRequest,
  type HintDeniedEvent,
  type HintGrantedEvent,
  type ReactionId,
  type RoomVisibility,
  type ServerEvent
} from "@domino-poker/shared";

import { newUuid } from "../newUuid";
import { giftRefusal, isReactionRefusal, type ReactionNews } from "../reactions/news";
import type { EyePress } from "../sp/spTable";
import {
  initialClientView,
  isSeated,
  reduceServerEvent,
  withoutRoom,
  type ClientView,
  type GameSnapshot,
  type RoomLost
} from "./clientView";
import { aheadAfter, onDeviceClock } from "./deviceClock";
import { isClosed, isToLookAgain } from "./watchedRoom";

type TimerHandle = ReturnType<typeof setTimeout>;

/** Transporta-agnostisks socket; reālo `WebSocket` ietin `webSocketAdapter`. */
export interface ClientSocket {
  send(data: string): void;
  close(): void;
}

export interface ClientSocketHandlers {
  readonly onOpen: () => void;
  readonly onMessage: (data: string) => void;
  /** `code` ir WS aizvēršanas kods (ja transports to nodod); lieto superseded detekcijai. */
  readonly onClose: (code?: number) => void;
}

/** Serveris aizvēra šo socketu, jo cits savienojums (cits tabs) pārņēma `clientId`. */
const CLOSE_SUPERSEDED = 4003;

/** Too much came: of one connection too many frames or, before its WELCOME, of its address too many new guests. */
const CLOSE_RATE_LIMITED = 4006;

export type ClientSocketFactory = (url: string, handlers: ClientSocketHandlers) => ClientSocket;

/** Pārlūka signāli, pēc kuriem nav jēgas nosēdēt reconnect aizkavi līdz galam. */
export interface ConnectivityHandlers {
  /** Pārlūks ziņo, ka tīkls ir atpakaļ. */
  readonly onOnline: () => void;
  /** Lapa atkal ir redzama (tabs priekšplānā, telefons atbloķēts). */
  readonly onVisible: () => void;
}

/**
 * Piesaista `ConnectivityHandlers` pārlūka notikumiem un atgriež funkciju, kas tos noņem.
 * Reālo `window`/`document` piesaisti dod `watchBrowserConnectivity`; klase pati pārlūku neaiztiek.
 */
export type ConnectivityWatcher = (handlers: ConnectivityHandlers) => () => void;

/** Gājiena nodoms (UI to nodod; klients pievieno roomId/turnId/requestId). */
export type MoveIntent = Extract<ClientMessage, { type: "SUBMIT_MOVE" }>["move"];
export interface CreateRoomOptions {
  readonly visibility?: RoomVisibility;
  readonly numberOfRounds?: number;
  readonly fillWithBots?: boolean;
  /** Zelta monētu dalības maksa (Fāze 4); 0/izlaists = bezmaksas istaba. */
  readonly entryFee?: number;
}

export interface MultiplayerClientOptions {
  readonly url: string;
  readonly clientId: string;
  readonly clientBuild: string;
  readonly socketFactory: ClientSocketFactory;
  readonly onView: (view: ClientView) => void;
  /**
   * "supportHuman" padoma kvotas atbilde (B daļa). Atsevišķi no `onView`, jo tā ir pārejoša
   * RPC atbilde (nevis state) — padoma slānis (useMpHint) to patērē, lai palaistu epic worker
   * (grant) vai atjaunotu skaitītāju/kļūdu (denied). Bez consumer'a — no-op.
   */
  readonly onHintResponse?: (event: HintGrantedEvent | HintDeniedEvent) => void;
  /** A reaction or a gift at the table, or why the player's own was not taken. None is in the view: it is of the moment. */
  readonly onReaction?: (news: ReactionNews) => void;
  /** Saglabātais reconnectToken (Fāze 9); atgriež `undefined`, ja vēl nav. */
  readonly getReconnectToken?: () => string | undefined;
  readonly onReconnectToken?: (token: string) => void;
  /**
   * Opcionālais auth tokens (ielogots lietotājs); atgriež `undefined`, ja anonīms.
   * Tiek sūtīts HELLO; serveris atrisina lietotāju un pārraksta publisko displayId.
   */
  readonly getAuthToken?: () => string | undefined;
  /** The server closed the socket because it restarts for an update. */
  readonly onServerRestart?: () => void;
  readonly now?: () => number;
  readonly setTimeoutFn?: (run: () => void, delayMs: number) => TimerHandle;
  readonly clearTimeoutFn?: (handle: TimerHandle) => void;
  readonly reconnectDelaysMs?: readonly number[];
  /** Nejaušības avots reconnect aizkaves izkliedei, vērtības [0, 1); noklusējums `Math.random`. */
  readonly random?: () => number;
  /** Pārlūka tīkla/redzamības notikumi; bez tā klients paļaujas tikai uz timeriem. */
  readonly watchConnectivity?: ConnectivityWatcher;
  readonly pingIntervalMs?: number;
  /** Close codes after which the client does not come back by itself, as after a session another tab took over. */
  readonly stopOn?: readonly number[];
  /** Named in HELLO: `cup1` asks the server for the Weekly Cup's frames on this socket. */
  readonly capabilities?: readonly string[];
  /**
   * Every frame whose type starts with `CUP_`, as JSON. They are not the game's
   * events: the game's view never sees them. Unchecked: the reader checks them.
   */
  readonly onCupFrame?: (frame: unknown) => void;
  /** Every frame whose type starts with `CLASSIC_`, as JSON, the same way: Classic Domino's reader checks them. */
  readonly onClassicFrame?: (frame: unknown) => void;
  /** Every frame whose type starts with `LEAGUE_`, as JSON, the same way: the weekly league's reader checks them. */
  readonly onLeagueFrame?: (frame: unknown) => void;
  /** Every frame whose type starts with `SOCIAL_`, as JSON, the same way: the social line's reader checks them. */
  readonly onSocialFrame?: (frame: unknown) => void;
}

/** A frame for the Weekly Cup: its live topics and lists, or a table's command. */
export type CupClientFrame = cup.LiveClientMessage | cup.TableClientMessage;

/** Whose the frames are that are not the game's, by the prefix of their type, and who reads them. */
const EXTENSIONS = [
  [cup.CUP_MESSAGE_PREFIX, "onCupFrame"],
  [classic.CLASSIC_MESSAGE_PREFIX, "onClassicFrame"],
  [league.LEAGUE_MESSAGE_PREFIX, "onLeagueFrame"],
  [social.SOCIAL_MESSAGE_PREFIX, "onSocialFrame"]
] as const;

/** The reader of a frame that is not the game's; null: it is the game's. */
function extensionOf(json: unknown, options: MultiplayerClientOptions): ((frame: unknown) => void) | null {
  const type = typeof json === "object" && json !== null ? (json as { readonly type?: unknown }).type : undefined;
  if (typeof type !== "string") return null;
  const extension = EXTENSIONS.find(([prefix]) => type.startsWith(prefix));
  return extension === undefined ? null : (options[extension[1]] ?? ignore);
}

const ignore = (): void => undefined;

/** What an event says of the reactions and gifts at the table; null: it is of something else. `giving`: a gift of the player's waits for its answer. */
function reactionOf(event: ServerEvent, giving: boolean): ReactionNews | null {
  if (event.type === "REACTION_RECEIVED") return { kind: "shown", seat: event.seat, reactionId: event.reactionId };
  if (event.type === "GIFT_RECEIVED") return { kind: "given", gift: { fromSeat: event.fromSeat, toSeat: event.toSeat, giftId: event.giftId } };
  // What a move is refused with names the move.
  const refusal = giving && event.type === "ERROR" && event.requestId === undefined ? giftRefusal(event.code) : null;
  if (refusal !== null) return { kind: "giftRefused", reason: refusal };
  return event.type === "ERROR" && isReactionRefusal(event.code) ? { kind: "refused", reason: event.code } : null;
}

const DEFAULT_RECONNECT_DELAYS_MS = [500, 1_000, 2_000, 4_000, 8_000];
const DEFAULT_PING_INTERVAL_MS = 15_000;
/**
 * Cik ilgi pēc PING gaidām jebkuru servera kadru, pirms socketu uzskatām par mirušu. Īss, lai
 * spēlētājs negaida pie beigta savienojuma; pietiekams lēnam mobilajam tīklam pēc pamošanās.
 */
const PONG_TIMEOUT_MS = 5_000;
/**
 * Cik ilgi viens mēģinājums drīkst gaidīt WELCOME no brīža, kad socket tika izveidots. Starpniekserveris
 * var turēt savienojuma pieprasījumu bez atbildes, un telefons var zaudēt tīklu handshake vidū; pārlūks
 * pats tad gaida minūtēm, un `online`/`visible` handshake neaiztiek. Normāls handshake ilgst < 2 s.
 */
const HANDSHAKE_TIMEOUT_MS = 10_000;

/**
 * Reconnect aizkaves izkliede (jitter) — formula dzīvo tikai šeit. Pēc servera restarta visi
 * klienti zaudē savienojumu vienā mirklī; ar fiksētām aizkavēm tie arī atgrieztos vienā mirklī.
 * Tāpēc katra aizkave ir vienmērīgi izkliedēta [RECONNECT_JITTER_FLOOR × bāze, bāze): nekad
 * garāka par bāzi (līdzšinējo aizkavi) un nekad 0, ja bāze nav 0. `random` ir no [0, 1).
 */
const RECONNECT_JITTER_FLOOR = 0.5;

/** After a restart everybody comes back within these: at once they would all stand at the new server's door. */
const RESTART_DELAY_MS = { min: 1_000, max: 10_000 };

/** So long at most a guest who was refused at the door waits before they knock again: their address has had too many new ones in the last hour. */
const REFUSED_DELAY_MS = 60_000;

function restartDelay(random: number): number {
  return RESTART_DELAY_MS.min + (RESTART_DELAY_MS.max - RESTART_DELAY_MS.min) * random;
}

/** A snapshot asked for: of a gap in the events, or, right after a new WELCOME, of the room the client was in. */
interface SnapshotRequest {
  readonly roomId: string;
  readonly lastSeq: number;
  /** Set right after a WELCOME: whether the player held a seat before it. */
  readonly resync?: { readonly seated: boolean };
}

/** Whether the server has said with it what the request was for. After that a refusal is of something else the player asked. */
function isAnswerTo({ roomId, lastSeq }: SnapshotRequest, event: ServerEvent): boolean {
  switch (event.type) {
    case "ERROR":
      return true;
    case "STATE_SNAPSHOT":
    case "ROOM_LEFT":
      return event.roomId === roomId;
    case "GAME_EVENT":
      return event.roomId === roomId && event.seq === lastSeq + 1;
    case "ROOM_JOINED":
      // A room that waits has no game to send a snapshot of: the room itself is the answer.
      return event.room.id === roomId && event.room.status !== "IN_GAME";
    default:
      return false;
  }
}

/**
 * Whose room the server says is not there (any more): its player's, or one that was
 * only looked at; `null` when it says no such thing. The one place that knows how the
 * server says it: by a code of its own, whatever its player asked; one from before
 * that code refuses the snapshot asked for on coming back.
 */
function goneRoom(event: ServerEvent, request: SnapshotRequest | undefined, view: ClientView): { readonly seated: boolean } | null {
  if (event.type !== "ERROR") return null;
  const cameBack = request?.resync ?? null;
  if (event.code === "FORBIDDEN") return cameBack;
  if (event.code !== "ROOM_NOT_FOUND") return null;
  return cameBack ?? (isInGoingRoom(view) ? { seated: true } : null);
}

/** A finished game's room is always gone on the server, and its result stays until the player closes it. */
export function isInGoingRoom(view: ClientView): boolean {
  return isSeated(view) && view.game.snapshot?.phase !== "gameEnd";
}

export function jitteredDelay(baseMs: number, random: number): number {
  return baseMs * (RECONNECT_JITTER_FLOOR + (1 - RECONNECT_JITTER_FLOOR) * random);
}

/**
 * MP WebSocket klients (Fāze 8.1). Pārvalda savienojuma dzīves ciklu (HELLO
 * handshake, automātisks reconnect ar backoff, periodisks PING), reducē
 * ienākošos `ServerEvent` uz `ClientView` un sūta izejošos `ClientMessage`.
 *
 * Zelta noteikums: klients **nesatur** spēles noteikumu loģiku — tikai sūta
 * nodomu un renderē servera snapshot. Transporta-agnostisks (`ClientSocket` +
 * injicējami timeri), tāpēc reconnect/handshake ir deterministiski testējami.
 */
export class MultiplayerClient {
  private readonly options: MultiplayerClientOptions;
  private readonly setTimeoutFn: (run: () => void, delayMs: number) => TimerHandle;
  private readonly clearTimeoutFn: (handle: TimerHandle) => void;
  private readonly now: () => number;
  private readonly random: () => number;

  private view: ClientView = initialClientView;
  private socket: ClientSocket | undefined;
  private socketOpen = false;
  private closedByUser = false;
  private welcomed = false;
  private reconnectAttempt = 0;
  private reconnectTimer: TimerHandle | undefined;
  private pingTimer: TimerHandle | undefined;
  private pongTimer: TimerHandle | undefined;
  private handshakeTimer: TimerHandle | undefined;
  private stopWatchingConnectivity: (() => void) | undefined;
  private socketGeneration = 0;
  private snapshotRequest: SnapshotRequest | undefined;
  /** The room that is only looked at and was asked for again; undefined: the answer is there. */
  private lookingAgainAt: string | undefined;
  /** A gift of the player's is on its way, and not answered yet. */
  private giving = false;
  /** Why the room will be gone, if it is: the socket was closed, for a restart or with the session, and the room has not been heard of since. */
  private lostBy: RoomLost["cause"] = "gone";
  /** The server's clock minus this device's; undefined: the server has not told its time yet. */
  private ahead: number | undefined;

  constructor(options: MultiplayerClientOptions) {
    this.options = options;
    this.setTimeoutFn = options.setTimeoutFn ?? ((run, delayMs) => setTimeout(run, delayMs));
    this.clearTimeoutFn = options.clearTimeoutFn ?? ((handle) => clearTimeout(handle));
    this.now = options.now ?? (() => Date.now());
    this.random = options.random ?? Math.random;
  }

  getView(): ClientView {
    return this.view;
  }

  /** Atver savienojumu (un sāk reconnect ciklu, ja tas pārtrūkst). */
  connect(): void {
    this.closedByUser = false;
    this.stopWatchingConnectivity = this.options.watchConnectivity?.({
      onOnline: () => {
        // Tīkla nebija: tikmēr neizdevušos mēģinājumus neskaitām, sākam atkal no īsākās aizkaves.
        this.reconnectAttempt = 0;
        this.wake();
      },
      onVisible: () => this.wake()
    });
    this.openSocket();
  }

  /** Aizver pēc lietotāja gribas — bez reconnect. */
  close(): void {
    this.stop();
    this.socketGeneration += 1;
    this.socket?.close();
    this.socket = undefined;
    this.socketOpen = false;
    this.snapshotRequest = undefined;
  }

  // ---- izejošie ziņojumi ----

  listRooms(): void {
    this.send({ type: "LIST_ROOMS" });
  }

  createRoom(options: CreateRoomOptions = {}): void {
    this.send({
      type: "CREATE_ROOM",
      ...(options.visibility ? { visibility: options.visibility } : {}),
      ...(options.numberOfRounds !== undefined ? { numberOfRounds: options.numberOfRounds } : {}),
      ...(options.fillWithBots !== undefined ? { fillWithBots: options.fillWithBots } : {}),
      ...(options.entryFee !== undefined ? { entryFee: options.entryFee } : {})
    });
  }

  viewRoom(roomId: string | undefined, code?: string): void {
    const normalizedCode = code?.trim().toUpperCase();
    if (normalizedCode) {
      this.send({ type: "VIEW_ROOM", code: normalizedCode });
      return;
    }
    if (roomId) {
      this.send({ type: "VIEW_ROOM", roomId });
    }
  }

  /** Without a `seatIndex` the server finds the seat, and only shows a room with an entry fee. */
  joinRoom(roomId: string | undefined, code: string | undefined, seatIndex?: number): void {
    const normalizedCode = code?.trim().toUpperCase();
    if (normalizedCode) {
      this.send({ type: "JOIN_ROOM", code: normalizedCode, seatIndex });
      return;
    }
    if (roomId) {
      this.send({ type: "JOIN_ROOM", roomId, seatIndex });
    }
  }

  leaveRoom(): void {
    this.send({ type: "LEAVE_ROOM" });
  }

  /**
   * Lokāla atgriešanās lobby pēc partijas beigām (GAME_OVER). Serveris pie GAME_OVER
   * jau iznīcina istabu un izņem spēlētāju (`RoomManager.destroyFinishedRoom`), tāpēc
   * `LEAVE_ROOM` sūtīšana atbildētu ar "is not in a room". Notīram istabas/spēles
   * skatu lokāli, lai UI atgriežas lobby. Mid-game iziešana (forfeit) paliek `leaveRoom`.
   */
  returnToLobby(): void {
    this.view = {
      ...this.view,
      room: undefined,
      game: initialClientView.game,
      lastError: undefined,
      // Fāze 6: notīram pēdējās spēles izmaksu arī šajā lokālajā ceļā (OK pēc spēles
      // beigām neemitē ROOM_LEFT), lai "+N nopelnīts" nepaliek nākamajai sesijai.
      coinsWon: undefined
    };
    this.options.onView(this.view);
  }

  /** The player has read why their room is gone. */
  dismissRoomLost(): void {
    this.view = { ...this.view, roomLost: undefined };
    this.options.onView(this.view);
  }

  /** Host dzēš savu GAIDOŠO istabu (serveris atgriež visus dalībniekus lobby). */
  deleteRoom(): void {
    this.send({ type: "DELETE_ROOM" });
  }

  fillSeatsWithBots(): void {
    this.send({ type: "FILL_SEATS_WITH_BOTS" });
  }

  startGame(): void {
    this.send({ type: "START_GAME" });
  }

  /** False when it could not go, as `sendCup`: the words are still the player's to send. */
  sendChat(text: string): boolean {
    return this.sendWelcomed({ type: "SEND_CHAT", requestId: this.nextRequestId(), text });
  }

  /** Sūta solījumu pašreizējam aktīvajam turnam (no view). No-op, ja nav turna. */
  submitBid(bid: number): void {
    const roomId = this.view.room?.id;
    const turnId = this.view.game.turnId;
    if (roomId === undefined || turnId === undefined) return;
    this.send({ type: "SUBMIT_BID", requestId: this.nextRequestId(), roomId, turnId, bid });
  }

  submitMove(move: MoveIntent): void {
    const roomId = this.view.room?.id;
    const turnId = this.view.game.turnId;
    if (roomId === undefined || turnId === undefined) return;
    this.send({ type: "SUBMIT_MOVE", requestId: this.nextRequestId(), roomId, turnId, move });
  }

  /** Asks to open a back with Crystal Eye. Gives the name of the request, which a refusal of it bears; undefined when it could not go. */
  openEye(press: EyePress): string | undefined {
    const roomId = this.view.room?.id;
    const turnId = this.view.game.turnId;
    if (roomId === undefined || turnId === undefined) return undefined;
    const requestId = this.nextRequestId();
    return this.sendWelcomed({ type: "OPEN_EYE", requestId, roomId, turnId, ...press }) ? requestId : undefined;
  }

  /**
   * Pieprasa "supportHuman" padomu pašreizējam aktīvajam turnam (B daļa). Serveris ir kvotas
   * vārti; atbilde atnāk kā `HINT_GRANTED`/`HINT_DENIED` caur `onHintResponse`. Atgriež
   * `requestId` (vai `undefined`, ja nav aktīva turna), lai izsaucējs var korelēt atbildi un
   * ignorēt novecojušu (D11/D9). No-op, ja nav istabas/turna.
   * Undefined as well when it could not go. `again`: the name of a request whose answer was lost with the line; the server
   * counts it once.
   */
  requestHint(again?: string): string | undefined {
    const roomId = this.view.room?.id;
    const turnId = this.view.game.turnId;
    if (roomId === undefined || turnId === undefined) return undefined;
    const requestId = again ?? this.nextRequestId();
    return this.sendWelcomed({ type: "REQUEST_HINT", requestId, roomId, turnId }) ? requestId : undefined;
  }

  /** Sends a cup frame. False when it could not go: the socket is not open, or the server has not welcomed it yet. */
  sendCup(frame: CupClientFrame): boolean {
    return this.sendWelcomed(frame);
  }

  /** Sends a Classic Domino frame, as `sendCup` does. */
  sendClassic(frame: classic.ClassicClientMessage): boolean {
    return this.sendWelcomed(frame);
  }

  /** Sends a frame of the weekly league, as `sendCup` does. */
  sendLeague(frame: league.ClientMessage): boolean {
    return this.sendWelcomed(frame);
  }

  /** Reacts at the table the player sits at. False when it could not go, as `sendCup`. */
  sendReaction(reactionId: ReactionId): boolean {
    return this.sendWelcomed({ type: "SEND_REACTION", reactionId });
  }

  /** Gives a player at the table a gift. False when it could not go, as `sendCup`. */
  sendGift({ toSeat, giftId, uuid }: GiftRequest): boolean {
    const gone = this.sendWelcomed({ type: "SEND_GIFT", toSeat, giftId, uuid });
    if (gone) this.giving = true;
    return gone;
  }

  private sendWelcomed(frame: CupClientFrame | classic.ClassicClientMessage | league.ClientMessage | Extract<ClientMessage, { type: "SEND_CHAT" | "SEND_REACTION" | "SEND_GIFT" | "OPEN_EYE" | "REQUEST_HINT" }>): boolean {
    if (!this.socket || !this.socketOpen || !this.welcomed) return false;
    this.socket.send(JSON.stringify(frame));
    return true;
  }

  // ---- iekšējais ----

  private send(message: ClientMessage): void {
    if (!this.socket || !this.socketOpen) return;
    this.socket.send(JSON.stringify(message));
  }

  private openSocket(): void {
    this.welcomed = false;
    const generation = (this.socketGeneration += 1);
    // Neviens cits handshake timeris šeit vairs nav: tos atceļ WELCOME, aizvēršana un `stop`.
    this.handshakeTimer = this.setTimeoutFn(() => this.dropSocket(), HANDSHAKE_TIMEOUT_MS);
    this.socket = this.options.socketFactory(this.options.url, {
      onOpen: () => {
        if (this.isCurrentSocket(generation)) this.handleOpen();
      },
      onMessage: (data) => {
        if (this.isCurrentSocket(generation)) this.handleMessage(data);
      },
      onClose: (code) => {
        if (generation === this.socketGeneration) this.handleClose(code);
      }
    });
  }

  private isCurrentSocket(generation: number): boolean {
    return generation === this.socketGeneration && !this.closedByUser;
  }

  private handleOpen(): void {
    this.socketOpen = true;
    const reconnectToken = this.options.getReconnectToken?.();
    const authToken = this.options.getAuthToken?.();
    const hello: Extract<ClientMessage, { type: "HELLO" }> = {
      type: "HELLO",
      protocolVersion: PROTOCOL_VERSION,
      clientBuild: this.options.clientBuild,
      clientId: this.options.clientId,
      ...(reconnectToken !== undefined ? { reconnectToken } : {}),
      ...(authToken !== undefined ? { authToken } : {}),
      ...(this.options.capabilities !== undefined ? { capabilities: [...this.options.capabilities] } : {})
    };
    this.send(hello);
    this.startPing();
  }

  private handleMessage(data: string): void {
    // Jebkurš servera kadrs (ne tikai PONG) pierāda, ka socket ir dzīvs.
    this.pongTimer = this.cancelTimer(this.pongTimer);
    let json: unknown;
    try {
      json = JSON.parse(data);
    } catch {
      return;
    }
    // The frames of the cup, of Classic, of the league and of the social line are not the game's events: they go to their own reader.
    const extension = extensionOf(json, this.options);
    if (extension !== null) {
      extension(json);
      return;
    }
    // Runtime validācija servera boundary: vecs/bojāts/nesaderīgs events nedrīkst
    // salauzt klienta state. Nederīgu nometam ar warning (klients atgūstas caur
    // REQUEST_SNAPSHOT seq-robu), nevis padodam to reducer kā ServerEvent.
    const parsed = parseServerEvent(json);
    if (!parsed.success) {
      console.warn("[mp] dropped invalid server event");
      // Ja bijām snapshot atgūšanas vidū, nomestais events varēja būt tieši gaidītais
      // recovery events — citādi `snapshotRequest` paliktu iestrēdzis un `requestSnapshot`
      // mūžīgi early-return. Atbloķējam un pieprasām snapshot no pēdējā labā seq.
      if (this.snapshotRequest !== undefined) {
        this.snapshotRequest = undefined;
        this.requestSnapshot(this.view.game.seq);
      }
      return;
    }
    this.ahead = aheadAfter(this.ahead, parsed.event, this.now());
    this.applyEvent(onDeviceClock(parsed.event, this.ahead ?? 0));
  }

  private applyEvent(event: ServerEvent): void {
    // On coming back the first answer is to the snapshot asked for, and may say that the room is gone.
    const reaction = reactionOf(event, this.giving && this.snapshotRequest?.resync === undefined);
    if (reaction !== null) {
      if (reaction.kind === "giftRefused" || (reaction.kind === "given" && reaction.gift.fromSeat === this.ownSeat())) this.giving = false;
      this.options.onReaction?.(reaction);
      return;
    }
    // seq-pārrāvuma detekcija PIRMS reducēšanas (reduce pārraksta seq).
    const lastGoodSeq = this.view.game.seq;
    const hasGap =
      event.type === "GAME_EVENT" && lastGoodSeq > 0 && event.seq > lastGoodSeq + 1;
    const seated = isSeated(this.view);
    const gone = goneRoom(event, this.snapshotRequest, this.view);
    if (gone !== null) {
      this.leaveGoneRoom(gone.seated);
      return;
    }
    this.trackSnapshotRecovery(event);
    if (this.isLateLook(event)) return;

    if (event.type === "ERROR" && event.code === "SESSION_ENDED" && this.view.room !== undefined) {
      this.lostBy = "signedOut";
    }
    if (event.type === "ERROR" && event.code === "PROTOCOL_VERSION_MISMATCH") {
      // Neatkārtojam savienojumu nesaderīgas versijas gadījumā.
      this.stop();
    }

    this.view = reduceServerEvent(this.view, event);

    if (isToLookAgain(this.view, event)) this.lookAgain();
    if (isClosed(this.view, event)) this.view = { ...this.view, room: undefined };

    // Padoma atbildes ir pārejošas (reducer tās ignorē) — nododam padoma slānim atsevišķi.
    if (event.type === "HINT_GRANTED" || event.type === "HINT_DENIED") {
      this.options.onHintResponse?.(event);
    }

    if (event.type === "WELCOME") {
      this.handshakeTimer = this.cancelTimer(this.handshakeTimer);
      this.reconnectAttempt = 0;
      this.options.onReconnectToken?.(event.reconnectToken);
      if (!this.welcomed) {
        this.welcomed = true;
        this.resyncAfterWelcome(seated);
      }
    } else if (event.type === "ERROR" && event.code === "PROTOCOL_VERSION_MISMATCH") {
      this.view = { ...this.view, connection: "error" };
    } else if (hasGap) {
      this.requestSnapshot(lastGoodSeq);
    }

    this.options.onView(this.view);
  }

  /** Asks for the room that is only looked at once more: once, until the answer. A private one is given only by its code. */
  private lookAgain(): void {
    const { room } = this.view;
    if (room === undefined || room.id === this.lookingAgainAt) return;
    this.lookingAgainAt = room.id;
    this.send(room.isPrivate ? { type: "VIEW_ROOM", code: room.code } : { type: "VIEW_ROOM", roomId: room.id });
  }

  /** Takes note of the answer to `lookAgain`. True: the player has left that room meanwhile, and it must not open again. */
  private isLateLook(event: ServerEvent): boolean {
    const asked = this.lookingAgainAt;
    // Too many codes: the next list asks again. A room that is gone is never asked for again.
    const isRefused = event.type === "ERROR" && event.code === "RATE_LIMITED";
    const isAnswered = event.type === "ROOM_VIEW" && event.room.id === asked;
    if (isRefused || isAnswered) this.lookingAgainAt = undefined;
    return isAnswered && this.view.room?.id !== asked;
  }

  private ownSeat(): number | undefined {
    const { snapshot } = this.view.game;
    return snapshot?.players.find(({ playerId }) => playerId === snapshot.viewerPlayerId)?.seatIndex;
  }

  /** Pēc (atkārtota) WELCOME: ja bijām istabā, pieprasām trūkstošo state. */
  private resyncAfterWelcome(seated: boolean): void {
    // A finished game's room is already gone on the server; its result stays until the player closes it.
    if (this.view.game.snapshot?.phase === "gameEnd") return;
    this.requestSnapshot(this.view.game.seq, { seated });
  }

  /** The room did not live through the lost connection: back to the lobby, and its player is told why. */
  private leaveGoneRoom(seated: boolean): void {
    const view = withoutRoom(this.view, this.lostBy);
    this.view = seated ? view : { ...view, roomLost: undefined };
    this.snapshotRequest = undefined;
    this.lostBy = "gone";
    this.options.onView(this.view);
  }

  private requestSnapshot(lastSeq: number, resync?: SnapshotRequest["resync"]): void {
    const roomId = this.view.room?.id;
    if (roomId === undefined) return;
    if (this.snapshotRequest !== undefined) return;
    this.snapshotRequest = { roomId, lastSeq, ...(resync === undefined ? {} : { resync }) };
    this.send({ type: "REQUEST_SNAPSHOT", roomId, lastSeq });
  }

  private trackSnapshotRecovery(event: ServerEvent): void {
    if (this.snapshotRequest === undefined || !isAnswerTo(this.snapshotRequest, event)) return;
    this.snapshotRequest = undefined;
    this.lostBy = "gone";
  }

  private handleClose(code?: number): void {
    this.socketGeneration += 1;
    this.socketOpen = false;
    this.socket = undefined;
    this.snapshotRequest = undefined;
    this.lookingAgainAt = undefined;
    this.giving = false;
    this.stopPing();
    this.handshakeTimer = this.cancelTimer(this.handshakeTimer);
    if (this.closedByUser) return;
    if (code !== undefined && this.isFinal(code)) {
      this.stop();
      this.view = { ...this.view, connection: "error", endedWith: code };
      this.options.onView(this.view);
      return;
    }
    this.view = { ...this.view, connection: "reconnecting" };
    this.options.onView(this.view);
    if (code === update.SERVICE_RESTART_CLOSE_CODE) {
      this.lostBy = "update";
      this.options.onServerRestart?.();
      this.reconnectIn(restartDelay(this.random()));
    } else if (code === CLOSE_RATE_LIMITED && !this.welcomed) {
      this.reconnectIn(jitteredDelay(REFUSED_DELAY_MS, this.random()));
    } else {
      this.scheduleReconnect();
    }
  }

  /**
   * After a session taken over (another tab has this clientId now) coming back would take it over again,
   * and the two tabs would do so to each other without end.
   */
  private isFinal(code: number): boolean {
    return [CLOSE_SUPERSEDED, ...(this.options.stopOn ?? [])].includes(code);
  }

  /** Galīga apstāšanās: bez reconnect, bez timeriem un bez pārlūka notikumu klausītājiem. */
  private stop(): void {
    this.closedByUser = true;
    this.clearTimers();
    this.stopWatchingConnectivity?.();
  }

  /**
   * Tīkls vai lapa ir atpakaļ. Ja gaidījām reconnect — savienojamies tūlīt (timeris tiek atcelts,
   * tāpēc otrs socket vēlāk neatveras). Ja socket apgalvo, ka ir atvērts — pārbaudām to tūlīt:
   * kamēr lapa gulēja, PING nesūtījās un serveris savienojumu varēja jau aizvērt. Handshake
   * laikā neko nedarām (PING pirms WELCOME serveris noraida ar kļūdu).
   */
  private wake(): void {
    if (this.reconnectTimer !== undefined) {
      this.reconnectTimer = this.cancelTimer(this.reconnectTimer);
      this.openSocket();
    } else if (this.socketOpen && this.welcomed) {
      this.probe();
    }
  }

  private scheduleReconnect(): void {
    const delays = this.options.reconnectDelaysMs ?? DEFAULT_RECONNECT_DELAYS_MS;
    const delay = delays[Math.min(this.reconnectAttempt, delays.length - 1)] ?? 1_000;
    this.reconnectAttempt += 1;
    this.reconnectIn(jitteredDelay(delay, this.random()));
  }

  private reconnectIn(delayMs: number): void {
    this.reconnectTimer = this.setTimeoutFn(() => {
      this.reconnectTimer = undefined;
      this.openSocket();
    }, delayMs);
  }

  private startPing(): void {
    this.stopPing();
    const interval = this.options.pingIntervalMs ?? DEFAULT_PING_INTERVAL_MS;
    const tick = (): void => {
      this.probe();
      this.pingTimer = this.setTimeoutFn(tick, interval);
    };
    this.pingTimer = this.setTimeoutFn(tick, interval);
  }

  /**
   * Dzīvības noteikums — dzīvo tikai šeit: sūtām PING un gaidām `PONG_TIMEOUT_MS`. Ja tikmēr no
   * servera nepienāk neviens kadrs, socket ir miris, lai ko tas pats par sevi apgalvotu
   * (pārlūks pusatvērtu TCP savienojumu var turēt "atvērtu" minūtēm ilgi).
   */
  private probe(): void {
    // Gaidīšanu skaita no pirmā neatbildētā PING: atkārtota pārbaude termiņu neatliek.
    this.pongTimer ??= this.setTimeoutFn(() => this.dropSocket(), PONG_TIMEOUT_MS);
    this.send({ type: "PING", clientTime: this.now() });
  }

  /** Mirušu socketu aizveram paši un ejam parasto zaudēta savienojuma ceļu (reconnect). */
  private dropSocket(): void {
    this.socket?.close();
    this.handleClose();
  }

  private stopPing(): void {
    this.pingTimer = this.cancelTimer(this.pingTimer);
    this.pongTimer = this.cancelTimer(this.pongTimer);
  }

  private clearTimers(): void {
    this.stopPing();
    this.handshakeTimer = this.cancelTimer(this.handshakeTimer);
    this.reconnectTimer = this.cancelTimer(this.reconnectTimer);
  }

  /** Atceļ timeri, ja tāds ir; atgriež `undefined`, ko ierakstīt atpakaļ timera laukā. */
  private cancelTimer(handle: TimerHandle | undefined): undefined {
    if (handle !== undefined) this.clearTimeoutFn(handle);
    return undefined;
  }

  /** Never one used before: the server knows the ids of the whole match, also those from before a reload of the page. */
  private nextRequestId(): string {
    return newUuid();
  }
}

export type { ClientView, GameSnapshot };
