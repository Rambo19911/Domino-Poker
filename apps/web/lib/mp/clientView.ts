import type {
  ChatMessage,
  RoomSummary,
  RoomView,
  ServerEvent,
  WelcomeEvent
} from "@domino-poker/shared";

/** Savienojuma stāvoklis (UI `ConnectionBanner` patērē). */
export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "error";

/** Spēles snapshot tips izriet no `STATE_SNAPSHOT` eventa (core, caur shared). */
export type GameSnapshot = Extract<ServerEvent, { type: "STATE_SNAPSHOT" }>["snapshot"];

/** Identitāte no `WELCOME` (privātais `clientId` šeit neparādās). */
export interface ClientIdentity {
  readonly sessionId: string;
  readonly playerId: string;
  readonly displayId: string;
  readonly reconnectToken: string;
}

export interface LobbyView {
  readonly rooms: readonly RoomSummary[];
  readonly onlineCount: number;
  readonly chat: readonly ChatMessage[];
}

export interface GameView {
  readonly snapshot: GameSnapshot | undefined;
  /** Pēdējais redzētais room-eventu seq (reconnect `REQUEST_SNAPSHOT(lastSeq)`). */
  readonly seq: number;
  /** Pēdējā `TURN_STARTED` turnId (UI to sūta atpakaļ `SUBMIT_BID`/`SUBMIT_MOVE`). */
  readonly turnId: string | undefined;
  /** Pirms-spēles atskaites beigas (šīs ierīces pulkstenis, sk. `deviceClock.ts`); `undefined`, kad solījumi sākušies. */
  readonly startsAt: number | undefined;
}

/** What the server refused. Its own sentence is English and stays out of the view: the words are the page's (`refusalWords`). */
export interface ClientError {
  readonly code: string;
  readonly requestId?: string;
}

/**
 * Viss, ko UI renderē — atvasināts TIKAI no servera ziņojumiem. Klients nesatur
 * autoritatīvu spēles noteikumu loģiku: `game.snapshot` ir servera patiesība.
 */
/** Zelta monētu maks (Fāze 4): ielogota lietotāja bilance; `undefined` anonīmam. */
export interface WalletView {
  readonly balance: number;
}

/**
 * A room the player held a seat in and the server no longer has: closed for an
 * update, left with the session of the account, or simply gone. `paid`: its entry
 * fee came back with it.
 */
export interface RoomLost {
  readonly cause: "update" | "signedOut" | "gone";
  readonly paid: boolean;
}

export interface ClientView {
  readonly connection: ConnectionStatus;
  /** With what code the server closed the connection for good, if it did. */
  readonly endedWith?: number;
  readonly identity: ClientIdentity | undefined;
  readonly lobby: LobbyView;
  readonly room: RoomView | undefined;
  readonly game: GameView;
  readonly lastError: ClientError | undefined;
  /**
   * Zelta bilance (Fāze 4): no `WELCOME goldBalance` (ielogots) un atjaunota live ar
   * `WALLET_UPDATED` (maksas darbības). `undefined` anonīmam (nav maka). UI to rāda
   * maksas istabas izveides formā un atjaunina bez lapas pārlādes.
   */
  readonly wallet: WalletView | undefined;
  /**
   * Pēdējās poda izmaksas summa (Fāze 6) — spēles beigu summary rāda "+N nopelnīts".
   * Iestata `WALLET_UPDATED.coinsWon`; notīra pie jaunas spēles (`GAME_STARTING`) un
   * iziešanas (`ROOM_LEFT`), lai nepaliek "iestrēdzis" no iepriekšējās spēles.
   */
  readonly coinsWon: number | undefined;
  /** Why the player is back in the lobby without having left; until they have read it, or are in another room. */
  readonly roomLost: RoomLost | undefined;
}

/** Cik čata ziņas paturēt klienta atmiņā (serveris sūta ~50 vēsturē). */
const CHAT_VIEW_LIMIT = 100;

export const initialClientView: ClientView = {
  connection: "connecting",
  identity: undefined,
  lobby: { rooms: [], onlineCount: 0, chat: [] },
  room: undefined,
  game: { snapshot: undefined, seq: 0, turnId: undefined, startsAt: undefined },
  lastError: undefined,
  wallet: undefined,
  coinsWon: undefined,
  roomLost: undefined
};

/** The view's player holds a seat in the room shown. */
export function isSeated(view: Pick<ClientView, "room" | "identity">): boolean {
  const own = view.identity?.displayId;
  return own !== undefined && (view.room?.seats.some((seat) => seat.kind === "human" && seat.displayId === own) ?? false);
}

/** The view with the room as it is now. What was refused before the player came to it, or got a seat in it, is over. */
function inRoom(view: ClientView, room: RoomView): ClientView {
  const next = { ...view, room, roomLost: undefined };
  const isThere = view.room?.id === room.id && isSeated(view) === isSeated(next);
  return isThere ? next : { ...next, lastError: undefined };
}

/** The view back in the lobby, its room lost to its player. */
export function withoutRoom(view: ClientView, cause: RoomLost["cause"]): ClientView {
  return { ...view, room: undefined, game: initialClientView.game, lastError: undefined, coinsWon: undefined, roomLost: { cause, paid: (view.room?.entryFee ?? 0) > 0 } };
}

/**
 * Tīra reducēšana: servera `ServerEvent` → jauns `ClientView`. Bez blakusefektiem,
 * bez noteikumu loģikas — tikai attēlošanai vajadzīgā transformācija.
 */
export function reduceServerEvent(view: ClientView, event: ServerEvent): ClientView {
  switch (event.type) {
    case "WELCOME":
      return {
        ...view,
        connection: "connected",
        identity: identityFrom(event),
        // Katrs WELCOME atspoguļo PAŠREIZĒJO auth stāvokli: derīgs auth tokens vienmēr
        // nes goldBalance; anonīms / beidzies tokens to NENES → maks jānotīra (citādi
        // reconnect kā anonīmam paturētu veco bilanci un maksas istabas lauku).
        wallet: event.goldBalance !== undefined ? { balance: event.goldBalance } : undefined
      };
    case "ROOM_LIST":
      return { ...view, lobby: { ...view.lobby, rooms: event.rooms } };
    case "LOBBY_STATE":
      return {
        ...view,
        lobby: { ...view.lobby, rooms: event.rooms, onlineCount: event.onlineCount }
      };
    case "ROOM_CREATED":
    case "ROOM_JOINED":
    case "ROOM_VIEW":
      return inRoom(view, event.room);
    case "ROOM_LEFT": {
      if (event.reason !== undefined && view.room?.id === event.roomId) return withoutRoom(view, event.reason);
      // Atgriežoties lobby, notīrām jebkuru gaistošu spēles kļūdu (citādi tā paliktu
      // "iestrēgusi" lobby — piem. "does not own current turn" pēc spēles beigām).
      const room = view.room?.id === event.roomId ? undefined : view.room;
      // The game goes with its room: another one that is looked at while it plays has none to show.
      const game = view.room === room ? view.game : initialClientView.game;
      return { ...view, room, game, lastError: undefined, coinsWon: undefined };
    }
    case "GAME_STARTING":
      // Pirms-spēles atskaite: galds jau redzams, solījumi sāksies `startsAt`.
      // Notīram iepriekšējās spēles izmaksu, lai jaunās spēles beigās rāda tikai jauno.
      return { ...view, game: { ...view.game, startsAt: event.startsAt }, coinsWon: undefined };
    case "STATE_SNAPSHOT":
      // Snapshot satur aktīvo turnId (vajadzīgs pēc reconnect, kad nav TURN_STARTED);
      // ja nav (vecāks snapshot/tests), saglabājam pēdējo no TURN_STARTED.
      return {
        ...view,
        game: {
          ...view.game,
          snapshot: event.snapshot,
          seq: event.seq,
          turnId: event.snapshot.turnId ?? view.game.turnId
        }
      };
    case "GAME_EVENT":
      // Snapshot paliek autoritatīvs; eventi virza `seq` un izceļ aktīvo turnId.
      // TURN_STARTED beidz pirms-spēles atskaiti (solījumi sākušies).
      return {
        ...view,
        game: {
          ...view.game,
          seq: Math.max(view.game.seq, event.seq),
          turnId: event.event.type === "TURN_STARTED" ? event.event.turn.turnId : view.game.turnId,
          startsAt: event.event.type === "TURN_STARTED" ? undefined : view.game.startsAt
        }
      };
    case "CHAT_HISTORY":
      return { ...view, lobby: { ...view.lobby, chat: event.messages.slice(-CHAT_VIEW_LIMIT) } };
    case "CHAT_MESSAGE":
      return { ...view, lobby: { ...view.lobby, chat: appendChat(view.lobby.chat, event) } };
    case "ERROR":
      return { ...view, lastError: errorFrom(event) };
    case "PONG":
      return view; // latence varētu tikt izsekota vēlāk
    case "WALLET_UPDATED":
      // Fāze 4: live bilances atjauninājums pēc maksas darbības (debets/refund/payout)
      // — bez lapas pārlādes. Fāze 6: `coinsWon` (tikai poda izmaksā) → summary "+N";
      // balance-only atjauninājumi (debets/refund) to NEPĀRRAKSTA (paliek iepriekšējais).
      return {
        ...view,
        wallet: { balance: event.balance },
        ...(event.coinsWon !== undefined ? { coinsWon: event.coinsWon } : {})
      };
    case "HINT_GRANTED":
    case "HINT_DENIED":
    case "REACTION_RECEIVED":
    case "GIFT_RECEIVED":
      // A reaction is of the moment, and no part of what the table shows; a gift is shown by the room that comes after it.
      // B daļa: "supportHuman" padoma kvotas atbildes ir pārejošas RPC atbildes uz
      // REQUEST_HINT, ko apstrādā padoma pieprasījuma slānis (B2/B3), NE state reducer.
      // Skats paliek nemainīts (kā PONG); skaidri uzskaitītas, lai `never` sargs turpina
      // ķert patiesi nezināmus nākotnes eventus.
      return view;
    default:
      // Forward-compat (F12): nezināmu servera notikumu IGNORĒJAM (atgriežam `view`
      // nemainītu), nevis metam izņēmumu — jaunāks serveris saderīgā protokola
      // versijā nedrīkst sabojāt klienta skatu.
      return ignoreUnknownServerEvent(event, view);
  }
}

function identityFrom(event: WelcomeEvent): ClientIdentity {
  return {
    sessionId: event.sessionId,
    playerId: event.playerId,
    displayId: event.displayId,
    reconnectToken: event.reconnectToken
  };
}

function errorFrom(event: Extract<ServerEvent, { type: "ERROR" }>): ClientError {
  return {
    code: event.code,
    ...(event.requestId !== undefined ? { requestId: event.requestId } : {})
  };
}

function appendChat(
  chat: readonly ChatMessage[],
  event: Extract<ServerEvent, { type: "CHAT_MESSAGE" }>
): readonly ChatMessage[] {
  const message: ChatMessage = {
    id: event.id,
    authorDisplayId: event.authorDisplayId,
    publicKey: event.publicKey,
    text: event.text,
    serverNow: event.serverNow
  };
  return [...chat, message].slice(-CHAT_VIEW_LIMIT);
}

/**
 * Tipu-līmeņa izsmeļamības pārbaude: ja `shared` pievieno jaunu `ServerEvent` tipu
 * un `reduceServerEvent` to neapstrādā, `_event: never` parametrs lauž `tsc`.
 * IZPILDLAIKĀ nezināmu notikumu ignorē — atgriež `view` nemainītu (forward-compat, F12).
 */
function ignoreUnknownServerEvent(_event: never, view: ClientView): ClientView {
  return view;
}
